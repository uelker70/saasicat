// A subscription whose activation is still without its contract as it ends: the
// end stands, since nothing holds up who leaves, and what comes after it writes
// that contract first, from the day of the activation to the end (`SC-CHG-057`).
// So the time before the end is charged once, whether the account, a return, an
// offer or the deletion comes first, and none of them passes it over.
//
// STANDARD costs 49 a month. Activated on 1 November and ended at once on the
// 16th, half of November is owed: 24.50.

import { Logger } from '@nestjs/common';
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { CHANGE, NOVEMBER } from './helpers/a-change-composed-ahead.js';
import { ACTOR, theReturnOf } from './helpers/a-return-beside-a-due-change.js';
import {
    MONTHS,
    STORE_DOWN,
    aTenantWithoutAContract,
    anActivation,
    contractsOf,
    refusedWith,
} from './helpers/an-activation-without-its-contract.js';
import { endsAtOnceUnder } from './helpers/an-end-under-a-withdrawal.js';
import { anOfferBesideADueChange } from './helpers/an-offer-beside-a-due-change.js';
import { utc } from './helpers/charge-journal.js';
import { DAY, DELETES_ON, endedAt, recordOf, setUp } from './helpers/tenant-deletion.js';

Logger.overrideLogger(false);

const BACK = new Date('2026-11-20T09:00:00.000Z');

/** Activated on 1 November without its contract, and ended at once on the 16th while the store was still down. */
async function endedWithoutAContract(t, { isLate = true } = {}) {
    const tenant = await anActivation(t, { at: NOVEMBER, isLate });
    tenant.at(CHANGE);
    tenant.store.isDown = isLate;
    await endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: CHANGE }).endsIt();
    tenant.store.isDown = false;
    return tenant;
}

const HALF_OF_NOVEMBER = [24.5, 0, 0];
const THE_FIRST_CONTRACT = ['2026-11-01', '2026-11-16', 'terminated', [['pv-standard', 49]]];
const TO_STANDARD = { plan: 'STANDARD', billingCycle: 'MONTHLY', planVersionId: 'pv-standard' };

/** Looks at the return and takes it out with the amount the page showed. */
async function looksAndReturns(tenant) {
    const { service } = await theReturnOf(tenant);
    const { dueNet } = await service.preview('t1', TO_STANDARD, new Date());
    return service.takeOut('t1', { ...TO_STANDARD, expectedDueNet: dueNet }, ACTOR, new Date());
}

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
describe('the account after the end', () => {
    // @requirement SC-CANC-019 — Recording a cancellation is never blocked by something that follows it
    test('the end stands, and the account then writes the contract to it and charges the days', async (t) => {
        const tenant = await endedWithoutAContract(t);
        const { status, canceledEffectiveAt } = tenant.account.subscription;
        assert.deepEqual([status, canceledEffectiveAt], ['CANCELED', CHANGE]);
        assert.deepEqual(contractsOf(tenant), []);

        tenant.at(BACK);
        await tenant.account.charge(BACK);

        assert.deepEqual(await tenant.chargedBy(MONTHS), HALF_OF_NOVEMBER);
        assert.deepEqual(contractsOf(tenant), [THE_FIRST_CONTRACT]);
    });

    test('charging fails while the contract cannot be written, and asks for the days once it can', async (t) => {
        const tenant = await endedWithoutAContract(t);
        tenant.at(BACK);
        tenant.store.isDown = true;
        await assert.rejects(tenant.account.charge(BACK), STORE_DOWN);
        tenant.store.isDown = false;

        assert.deepEqual(await tenant.chargedBy(MONTHS), HALF_OF_NOVEMBER);
    });

    test('an activation that took effect as the subscription was over is given none', async (t) => {
        const tenant = await anActivation(t, { at: NOVEMBER, isLate: true });
        Object.assign(tenant.account.subscription, {
            canceledAt: NOVEMBER,
            canceledEffectiveAt: NOVEMBER,
            status: 'CANCELED',
        });

        assert.deepEqual(await tenant.chargedBy(MONTHS), [0, 0, 0]);
        assert.deepEqual(contractsOf(tenant), []);
    });
});

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
// @requirement SC-PRIC-075 — Ending at once under a withdrawal credits the unused rest of what was charged
describe('the question before the end at once, and its answer', () => {
    const SINCE_THE_16TH = {
        since: CHANGE.toISOString(),
        sinceDays: { until: '2026-11-15', from: '2026-11-16' },
    };
    const said = ({ creditNet, openPeriods, stepStillDue }) => [
        creditNet,
        openPeriods?.net ?? null,
        stepStillDue,
    ];
    /**
     * On STANDARD at 49 since 1 November, or on nothing, and activating `plan` on
     * the 16th. While the store writes no contract, it still ends one, unless
     * `endsNone`.
     */
    async function activatesUnwritten(t, plan, { endsNone = false, ...options } = {}) {
        const tenant = await aTenantWithoutAContract(t, options);
        tenant.at(CHANGE);
        tenant.store.isDown = true;
        const { contracts } = tenant.account;
        for (const write of endsNone ? ['supersede', 'terminate'] : []) {
            const writes = contracts[write].bind(contracts);
            contracts[write] = async (...args) => {
                if (tenant.store.isDown) throw STORE_DOWN;
                return writes(...args);
            };
        }
        await tenant.activates(plan);
        return tenant;
    }

    // Once it is written, 99 less the 24.50 left of November, and at 49 the whole
    // month, are charged from the 16th on, and what is left after the end comes back.
    const RUNS = { underAContract: true, charged: true };
    for (const [what, plan, options, end, later] of [
        ['a dearer plan three days earlier', 'BUSINESS', RUNS, '2026-11-19', [74.5, -67.05]],
        [
            'the same, and the store does not end the contract before it either',
            'BUSINESS',
            { ...RUNS, endsNone: true },
            '2026-11-19',
            [74.5, -67.05],
        ],
        ['a dearer plan over a month earlier', 'BUSINESS', RUNS, '2026-12-20', [74.5]],
        ['a first plan three days earlier', 'STANDARD', {}, '2026-11-19', [49, -44.1]],
        ['a first plan over a month earlier', 'STANDARD', {}, '2026-12-20', [49]],
    ]) {
        test(`${what}: names no credit and no amount, but since when the time is open`, async (t) => {
            const tenant = await activatesUnwritten(t, plan, options);
            const ended = utc(end);
            tenant.at(ended);
            const ends = endsAtOnceUnder(tenant, { featureKey: 'EXPORT', from: ended });
            const { rows } = tenant.account.ledger;
            const before = rows.length;

            const shown = await ends.showsIt();
            const answer = await ends.endsIt();

            assert.deepEqual(said(shown), [0, null, SINCE_THE_16TH]);
            assert.deepEqual(said(answer), said(shown));
            assert.equal(rows.length, before, 'and nothing is booked');
            const { charges, awaitingRenewal } =
                await tenant.account.service.workOutDueCharges('t1');
            assert.deepEqual([charges, awaitingRenewal], [[], []], 'nor shown to an operator');

            tenant.store.isDown = false;
            await tenant.account.charge(new Date());
            assert.deepEqual(
                rows.slice(before).map(({ amountNet }) => amountNet),
                later,
            );
        });
    }

    test('one activated at the very moment of the end leaves nothing open', async (t) => {
        const tenant = await activatesUnwritten(t, 'STANDARD');
        tenant.at(CHANGE);
        const shown = await endsAtOnceUnder(tenant, {
            featureKey: 'EXPORT',
            from: CHANGE,
        }).showsIt();

        assert.deepEqual(said(shown), [0, null, null]);
    });
});

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
describe('a return after the end', () => {
    for (const isLate of [false, true]) {
        test(`${isLate ? 'is asked for again once, and then' : 'on time'} charges both periods once`, async (t) => {
            const tenant = await endedWithoutAContract(t, { isLate });
            tenant.at(BACK);
            if (isLate) {
                await assert.rejects(looksAndReturns(tenant), (error) => {
                    const { code, preview } = error.getResponse();
                    assert.deepEqual(
                        [error.getStatus(), code, preview.dueNet, preview.openPeriods.net],
                        [409, 'TENANT_RETURN_DUE_CHANGED', 49, 24.5],
                    );
                    return true;
                });
                assert.deepEqual(tenant.account.subscription.canceledEffectiveAt, CHANGE);
            }

            await looksAndReturns(tenant);

            assert.deepEqual(await tenant.chargedBy(MONTHS), [24.5 + 49, 49, 0]);
            assert.deepEqual(contractsOf(tenant), [
                THE_FIRST_CONTRACT,
                ['2026-11-20', null, 'active', [['pv-standard', 49]]],
            ]);
        });
    }

    test('a page that does not say what it showed is not asked again', async (t) => {
        const tenant = await endedWithoutAContract(t);
        tenant.at(BACK);
        const { service } = await theReturnOf(tenant);

        await service.takeOut('t1', TO_STANDARD, ACTOR, BACK);

        assert.deepEqual(await tenant.chargedBy(MONTHS), [24.5 + 49, 49, 0]);
    });

    test('is refused while the contract cannot be written, with nothing written', async (t) => {
        const tenant = await endedWithoutAContract(t);
        tenant.at(BACK);
        tenant.store.isDown = true;
        const before = await tenant.stands();

        await assert.rejects(
            looksAndReturns(tenant),
            refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN', 503),
        );

        assert.deepEqual(await tenant.stands(), before);
    });

    test('through a checkout offer charges both periods once', async (t) => {
        const tenant = await endedWithoutAContract(t);
        tenant.at(BACK);
        const offer = await anOfferBesideADueChange(tenant);

        await offer.concludes();

        assert.deepEqual(offer.owed, [{ plan: 24.5 }]);
        assert.deepEqual(contractsOf(tenant)[0], THE_FIRST_CONTRACT);
        assert.equal(contractsOf(tenant).length, 2);
    });

    test("through an offer on the application's own transaction leaves the days before uncharged", async (t) => {
        const tenant = await endedWithoutAContract(t);
        tenant.at(BACK);
        const offer = await anOfferBesideADueChange(tenant);

        await tenant.transactions.run((tx) => offer.concludes({ tx }));

        assert.deepEqual(await tenant.chargedBy(MONTHS), [49, 49, 0]);
        assert.equal(contractsOf(tenant).length, 1);
    });
});

// @requirement SC-CHG-057 — An activation whose contract the store failed to write is charged from its first day
// @requirement SC-PRIV-035 — A tenant is not deleted while a change of its plan is due and not made
describe('the deletion of the tenant', () => {
    /** That tenant on its deletion day, with the run that deletes it. */
    async function onItsDeletionDay(t) {
        const tenant = await endedWithoutAContract(t);
        const run = await setUp({ charges: tenant.account.service });
        await endedAt(run, 't1', {
            subscriptionId: 'sub-1',
            endsAt: CHANGE,
            deletesOn: DELETES_ON,
        });
        tenant.at(DAY);
        return { tenant, run };
    }

    test('writes the contract and charges the days before it begins', async (t) => {
        const { tenant, run } = await onItsDeletionDay(t);

        assert.deepEqual(await run.service.deleteDue(DAY), { deleted: 1, halted: 0, failed: 0 });

        assert.deepEqual(contractsOf(tenant), [THE_FIRST_CONTRACT]);
        assert.deepEqual(await tenant.chargedBy(MONTHS), HALF_OF_NOVEMBER);
    });

    test('does not begin while the contract cannot be written, says so, and begins once it can', async (t) => {
        const { tenant, run } = await onItsDeletionDay(t);
        tenant.store.isDown = true;

        assert.deepEqual(await run.service.deleteDue(DAY), { deleted: 0, halted: 0, failed: 1 });

        assert.equal(recordOf(run, 't1'), undefined);
        assert.deepEqual(run.calls, [], 'no store was asked anything');
        assert.match(run.said.error[0], /contract of tenant t1's activation is due/);
        tenant.store.isDown = false;
        const next = new Date(DAY.getTime() + 60_000);
        assert.deepEqual(await run.service.deleteDue(next), { deleted: 1, halted: 0, failed: 0 });
        assert.deepEqual(await tenant.chargedBy(MONTHS), HALF_OF_NOVEMBER);
    });

    for (const [who, by, isHeld] of [
        ['a pilot', 'pilot', ({ subscriptions }) => subscriptions.pilots.add('sub-1')],
        [
            'a suspended tenant',
            'suspended',
            ({ holds }) =>
                holds.record({
                    tenantId: 't1',
                    kind: 'suspended',
                    since: CHANGE,
                    recordedBy: 'operator',
                }),
        ],
    ]) {
        test(`is held for ${who} while the contract cannot be written, and says that and no failure`, async (t) => {
            const { tenant, run } = await onItsDeletionDay(t);
            await isHeld(run);
            tenant.store.isDown = true;

            assert.deepEqual(await run.service.deleteDue(DAY), {
                deleted: 0,
                halted: 1,
                failed: 0,
            });

            assert.deepEqual(run.ends.ends[0].deletionHeld.by, [by]);
            assert.deepEqual(run.said.error, []);
        });
    }

    // @requirement SC-ADM-080 — Before a deletion by hand the operator reads how much is not charged yet
    test('looking at what is not charged yet names none of those days and writes nothing', async (t) => {
        const { tenant } = await onItsDeletionDay(t);
        const before = await tenant.stands();

        const { charges, awaitingRenewal } = await tenant.account.service.workOutDueCharges(
            't1',
            DAY,
        );

        assert.deepEqual([charges, awaitingRenewal], [[], []]);
        assert.deepEqual(await tenant.stands(), before);
    });

    test('is held for a change of plan that was due before the end, the contract written by then', async (t) => {
        const { tenant, run } = await onItsDeletionDay(t);
        run.subscriptions.changes.set('sub-1', {
            pendingPlan: 'ECO',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: new Date('2026-11-10T00:00:00.000Z'),
        });
        run.contracts.list = (...given) => tenant.account.contracts.list(...given);

        assert.deepEqual(await run.service.deleteDue(DAY), { deleted: 0, halted: 1, failed: 0 });

        assert.deepEqual(run.ends.ends[0].deletionHeld.by, ['plan-change-due']);
        assert.deepEqual(contractsOf(tenant), [THE_FIRST_CONTRACT]);
    });
});
