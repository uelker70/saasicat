// A run reads an account without the lock on the subscription. A tenant who
// takes a newer plan version while it does leaves it with a subscription of
// before the change beside contracts of after it, and the run would write a
// contract over the one the change has just written: a second confirmation, and
// a price held until a date lost with the contract that records it. So what is
// missing is read again under the lock and written there, or not at all, and
// the account is charged from what stands then.
//
// STANDARD costs 49 a month, its version 2 costs 47 and its version 5 52,
// BUSINESS 99; DMS 15, Signing 12, Storage 5. Paid since 1 November, and the
// changes come on 16 November.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    NOVEMBER,
    ON_SALE,
    SIGNING,
    WAREHOUSE,
} from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import {
    BILLING_RUNS,
    aMomentLater,
    chargedAround,
} from './helpers/billing-runs-beside-a-change.js';
import { anAccount, line, utc } from './helpers/charge-journal.js';
import { ADD_ONS, refusedWith } from './helpers/covered-add-ons.js';

const { dms: DMS, storage: STORAGE } = ADD_ONS;
const FEBRUARY = utc('2027-02-01');
const MONTHS = [NOVEMBER, DECEMBER, JANUARY, FEBRUARY];

/** What a subscription says of its next change once that is made. */
const NOTHING_SCHEDULED = {
    pendingPlan: null,
    pendingBillingCycle: null,
    pendingEffectiveAt: null,
    pendingChangeVersionId: null,
    pendingAgreement: null,
};

/** The errors the platform logs while a test runs. */
function errorsLogged(t) {
    const logged = t.mock.method(Logger.prototype, 'error', () => {});
    return () => logged.mock.calls.map(({ arguments: [message] }) => String(message));
}

const contractsOf = ({ account }) => [...account.contracts.byId.values()];
const planLineOf = ({ lineItems }) => lineItems.find(({ kind }) => kind === 'plan');
const addOnsNamed = ({ lineItems }) =>
    lineItems.filter(({ kind }) => kind === 'bundle').map(({ sourceVersionId: id }) => id);
const planCharged = ({ account }) =>
    account.ledger.rows
        .filter(({ source }) => source === 'plan')
        .map(({ periodStart, amountNet }) => [periodStart, Number(amountNet)]);

/** Books `version` in the rows alone, as a booking does whose contract the store failed to write. */
function booksWithoutItsContract({ account }, version) {
    const now = new Date();
    account.book({
        bundleVersionId: version.id,
        startedAt: now,
        currentPeriodStart: now,
        currentPeriodEnd: DECEMBER,
        createdAt: now,
    });
}

/** The tenant on 16 November, with Signing booked and no contract that names it. */
async function aTenantMissingAContract(t, options = {}) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true, ...options });
    tenant.at(CHANGE);
    booksWithoutItsContract(tenant, SIGNING);
    aMomentLater(tenant);
    return tenant;
}

/**
 * Has `work` done each time the lock on the subscription is about to be taken,
 * told which time it is, and answers how often it was.
 */
function beforeEachLock({ transactions }, work = async () => {}) {
    const run = transactions.run.bind(transactions);
    let locks = 0;
    let isWorking = false;
    transactions.run = async (write) => {
        if (!isWorking) {
            locks += 1;
            isWorking = true;
            await work(locks).finally(() => (isWorking = false));
        }
        return run(write);
    };
    return () => locks;
}

/** What a tenant does while a run holds rows of before it, and what the months then cost. */
const CHANGES = {
    'a newer version of the plan taken': {
        options: { onSale: { ...ON_SALE, STANDARD: 'pv-standard-2' } },
        make: (tenant) => tenant.takeTheOffer(),
        binds: 'pv-standard-2',
        costs: [49, 47, 47, 47],
    },
    'an early switch to BUSINESS': {
        options: { addOns: [DMS] },
        replacement: 'pv-business',
        make: (tenant) => tenant.switchesEarly('pv-business'),
        binds: 'pv-business',
        costs: [56.5, 49, 49, 99],
    },
    'an early switch to version 5': {
        options: { addOns: [DMS] },
        replacement: 'pv-standard-5',
        make: (tenant) => tenant.switchesEarly('pv-standard-5'),
        binds: 'pv-standard-5',
        costs: [56.5, 49, 49, 52],
    },
    'a change to BUSINESS': {
        options: { addOns: [DMS] },
        make: (tenant) => tenant.change('BUSINESS'),
        binds: 'pv-business',
        costs: [81.5, 99, 99, 99],
    },
    'a change to BUSINESS by the year': {
        options: { addOns: [DMS] },
        make: (tenant) => tenant.change('BUSINESS', 'YEARLY'),
        binds: 'pv-business',
        costs: [1022, 0, 0, 0],
    },
};

// @requirement SC-PRIC-157 — The account writes a contract only for what is missing under the lock
// @requirement SC-PRIC-145 — No plan period is charged while the contract names another plan version or rhythm
describe('a run beside a change of the plan writes no contract over the one of the change', () => {
    for (const [what, { options, replacement, make, binds, costs }] of Object.entries(CHANGES)) {
        for (const [run, runs] of Object.entries(BILLING_RUNS)) {
            test(`${what}, ${run}`, async (t) => {
                const errors = errorsLogged(t);
                const tenant = await aTenantChangingItsPlan(t, { heals: true, ...options });
                if (replacement) {
                    await tenant.tellsOfTheRetirement('pv-standard', replacement, FEBRUARY);
                }
                tenant.at(CHANGE);

                await runs(tenant, () => make(tenant));

                const [, ofTheChange, ...more] = contractsOf(tenant);
                assert.deepEqual(more, [], 'a contract nobody agreed to was written');
                assert.equal(planLineOf(ofTheChange).sourceVersionId, binds);
                assert.equal(ofTheChange.status, 'active');
                assert.deepEqual(
                    planLineOf(ofTheChange).metadata,
                    replacement ? { retirementId: 'ret-1' } : null,
                );
                assert.deepEqual(errors(), []);
                assert.deepEqual(await tenant.chargedBy(MONTHS), costs);
            });
        }
    }

    test('it charges the period the change opened in that very run', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, { heals: true });
        const toBusiness = {
            plan: 'BUSINESS',
            binds: 'pv-business',
            cycle: 'MONTHLY',
            effectiveFrom: CHANGE,
            opens: utc('2026-12-16'),
            ends: [],
        };
        tenant.at(CHANGE);

        await chargedAround(tenant, () => tenant.madeWithItsContract(toBusiness), CHANGE);

        // 99 less the 15 of 30 days left of the 49 for November.
        assert.deepEqual(planCharged(tenant), [
            [NOVEMBER, 49],
            [CHANGE, 74.5],
        ]);
        assert.equal(contractsOf(tenant).length, 2);
    });

    test('nor where the change took effect a moment after the run began: the next run charges it', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantChangingItsPlan(t, { addOns: [DMS], heals: true });
        const began = new Date(CHANGE.getTime() - 5);
        tenant.at(CHANGE);

        await chargedAround(tenant, () => tenant.change('BUSINESS'), began);

        assert.equal(contractsOf(tenant).length, 2);
        assert.deepEqual(errors(), []);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [81.5, 99, 99, 99]);
    });

    test('nor does a run that began before the change and reads the account after it', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantChangingItsPlan(t, { addOns: [DMS], heals: true });
        tenant.at(CHANGE);
        await tenant.change('BUSINESS');

        await tenant.account.charge(new Date(CHANGE.getTime() - 5));

        assert.equal(contractsOf(tenant).length, 2);
        assert.deepEqual(errors(), []);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [81.5, 99, 99, 99]);
    });

    test('nor where the change that was due is made before the lock is taken: the time before it is over', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantMissingAContract(t);
        tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: DECEMBER });
        const now = utc('2026-12-05');
        tenant.at(now);
        beforeEachLock(tenant, async (time) => {
            if (time > 1) return;
            await tenant.madeWithItsContract({
                plan: 'BUSINESS',
                binds: 'pv-business',
                cycle: 'MONTHLY',
                effectiveFrom: DECEMBER,
                opens: JANUARY,
                ends: [],
            });
            Object.assign(tenant.account.subscription, NOTHING_SCHEDULED);
        });

        await tenant.account.charge(now);

        assert.deepEqual(
            contractsOf(tenant).map((contract) => planLineOf(contract).sourceVersionId),
            ['pv-standard', 'pv-business'],
        );
        assert.deepEqual(errors(), []);
    });

    test('nor where a run made the change that was due meanwhile: the account is charged up to now', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantMissingAContract(t);
        tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: DECEMBER });
        const now = utc('2026-12-05');
        tenant.at(now);

        await chargedAround(tenant, () => tenant.run(now), now);

        // The run of the change had the one that names Signing written first.
        assert.deepEqual(
            contractsOf(tenant).map((contract) => [
                planLineOf(contract).sourceVersionId,
                addOnsNamed(contract),
            ]),
            [
                ['pv-standard', []],
                ['pv-standard', [SIGNING.id]],
                ['pv-business', [SIGNING.id]],
            ],
        );
        assert.deepEqual(planCharged(tenant), [
            [NOVEMBER, 49],
            [DECEMBER, 99],
        ]);
        assert.deepEqual(errors(), []);
    });
});

// @requirement SC-PRIC-157 — The account writes a contract only for what is missing under the lock
describe('a contract that is missing is written once', () => {
    test('from before the date of a change its subscriber withdraws meanwhile, so no period is lost', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantMissingAContract(t);
        tenant.schedule({ plan: 'BUSINESS', names: 'pv-business', at: DECEMBER });
        const now = utc('2026-12-05');
        tenant.at(now);
        beforeEachLock(tenant, async (time) => {
            if (time === 1) Object.assign(tenant.account.subscription, NOTHING_SCHEDULED);
        });

        await tenant.account.charge(now);

        const [, healed, ...more] = contractsOf(tenant);
        assert.deepEqual(more, []);
        assert.deepEqual(addOnsNamed(healed), [SIGNING.id]);
        assert.ok(healed.effectiveFrom < DECEMBER);
        assert.deepEqual(errors(), []);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [55, 61, 61, 61]);
    });

    for (const [how, runs] of Object.entries({
        'by one run after another': async ({ account }) => {
            await account.charge(new Date());
            await account.charge(new Date());
        },
        'by two runs at once': ({ account }) =>
            Promise.all([account.charge(new Date()), account.charge(new Date())]),
        'by two runs at once that began a moment apart': ({ account }) =>
            Promise.all([account.charge(new Date()), account.charge(new Date(Date.now() + 1))]),
    })) {
        test(how, async (t) => {
            const errors = errorsLogged(t);
            const tenant = await aTenantMissingAContract(t);

            await runs(tenant);

            const [, healed, ...more] = contractsOf(tenant);
            assert.deepEqual(more, []);
            assert.deepEqual(addOnsNamed(healed), [SIGNING.id]);
            assert.deepEqual(errors(), []);
            assert.deepEqual(await tenant.chargedBy(MONTHS), [55, 61, 61, 61]);
        });
    }

    test('with an add-on booked before the lock is taken, which it names too', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantMissingAContract(t);
        const locks = beforeEachLock(tenant, async (time) => {
            if (time === 1) booksWithoutItsContract(tenant, STORAGE);
        });

        await tenant.account.charge(new Date());

        assert.equal(locks(), 2);
        const [, healed, ...more] = contractsOf(tenant);
        assert.deepEqual(more, []);
        assert.deepEqual(addOnsNamed(healed), [SIGNING.id, STORAGE.id]);
        assert.deepEqual(errors(), []);
        // Signing and Storage for 15 of the 30 days, 6 and 2.50.
        assert.deepEqual(await tenant.chargedBy(MONTHS), [57.5, 66, 66, 66]);
    });

    test('where the store fails nothing of it stands, and the next run writes it', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantMissingAContract(t);
        const { contracts } = tenant.account;
        const create = contracts.create.bind(contracts);
        contracts.create = async () => {
            contracts.create = create;
            throw new Error('the store is down');
        };

        await tenant.account.charge(new Date());

        const [ofNovember, ...more] = contractsOf(tenant);
        assert.deepEqual([ofNovember.status, more], ['active', []]);
        assert.equal(errors().length, 1);
        assert.match(errors()[0], /the store is down/);
        aMomentLater(tenant);
        await tenant.account.charge(new Date());

        assert.equal(contractsOf(tenant).length, 2);
        assert.deepEqual(await tenant.chargedBy(MONTHS), [55, 61, 61, 61]);
    });
});

// @requirement SC-PRIC-157 — The account writes a contract only for what is missing under the lock
describe('where nothing is written', () => {
    test('a contract that names what runs has no lock taken', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, { addOns: [DMS], heals: true });
        const locks = beforeEachLock(tenant);

        await tenant.chargedBy(MONTHS);

        assert.equal(locks(), 0);
        assert.equal(contractsOf(tenant).length, 1);
    });

    test('an account that moves before each of three locks waits for the next run, and nothing is an error', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantMissingAContract(t);
        const booked = [STORAGE, WAREHOUSE, DMS];
        const locks = beforeEachLock(tenant, async (time) => {
            if (booked[time - 1]) booksWithoutItsContract(tenant, booked[time - 1]);
        });

        await tenant.account.charge(new Date());

        assert.equal(locks(), 3);
        assert.equal(contractsOf(tenant).length, 1);
        assert.deepEqual(errors(), []);
        aMomentLater(tenant);
        await tenant.account.charge(new Date());

        const [, healed, ...more] = contractsOf(tenant);
        assert.deepEqual(more, []);
        assert.deepEqual(
            addOnsNamed(healed),
            [SIGNING, ...booked].map(({ id }) => id),
        );
        // Half a month of Signing, Storage, Warehouse and DMS: 6, 2.50, 2.50 and 7.50.
        assert.deepEqual(await tenant.chargedBy(MONTHS), [67.5, 86, 86, 86]);
    });

    test('a subscription that ends before the lock is taken gets no contract', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantMissingAContract(t);
        const { account } = tenant;
        beforeEachLock(tenant, async (time) => {
            if (time > 1) return;
            const now = new Date();
            const [ofNovember] = contractsOf(tenant);
            account.endAtOnce(now);
            await account.contracts.terminate(ofNovember.id, {
                tenantId: 't1',
                effectiveUntil: now,
                status: 'terminated',
            });
        });

        await account.charge(new Date());

        assert.deepEqual(
            contractsOf(tenant).map(({ status }) => status),
            ['terminated'],
        );
        assert.deepEqual(errors(), []);
        assert.deepEqual(planCharged(tenant), [[NOVEMBER, 49]]);
    });

    test('nor does one whose contract ran out before the lock is taken: none is concluded for the subscriber', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantMissingAContract(t);
        const { account } = tenant;
        beforeEachLock(tenant, async (time) => {
            if (time > 1) return;
            const [ofNovember] = contractsOf(tenant);
            await account.contracts.terminate(ofNovember.id, {
                tenantId: 't1',
                effectiveUntil: new Date(),
                status: 'terminated',
            });
        });

        await account.charge(new Date());

        assert.equal(contractsOf(tenant).length, 1);
        assert.deepEqual(errors(), []);
    });

    test('nor one bound to a version that cannot be read: its contract would name the one on sale', async (t) => {
        const errors = errorsLogged(t);
        const written = [];
        const account = anAccount({
            freeze: {
                writeContractDue: async () => false,
                composeForAChange: async () => ({
                    next: { originalPlanVersionId: 'pv-on-sale', lineItems: [] },
                }),
                writeOfAChange: async (contract) => Boolean(written.push(contract)),
            },
        });
        await account.contract({
            lineItems: [line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' })],
        });
        account.book();

        await account.charge(utc('2026-01-22'));

        assert.deepEqual(written, []);
        assert.equal(errors().length, 1);
        assert.match(errors()[0], /bound to plan version 'pv-standard'.*name 'pv-on-sale'/);
    });
});

// @requirement SC-PRIC-157 — The account writes a contract only for what is missing under the lock
describe('a change of the plan whose tenant misses a contract', () => {
    test('is refused once, since the account wrote the contract first, and made when it is asked for again', async (t) => {
        const errors = errorsLogged(t);
        const tenant = await aTenantMissingAContract(t);

        await assert.rejects(
            tenant.change('BUSINESS', 'YEARLY'),
            refusedWith('SUBSCRIPTION_CHANGED'),
        );
        const [, healed] = contractsOf(tenant);
        assert.deepEqual(addOnsNamed(healed), [SIGNING.id]);
        aMomentLater(tenant);
        await tenant.change('BUSINESS', 'YEARLY');

        const [, , ofTheYear, ...more] = contractsOf(tenant);
        assert.deepEqual(more, []);
        assert.equal(planLineOf(ofTheYear).sourceVersionId, 'pv-business');
        assert.deepEqual(errors(), []);
    });
});
