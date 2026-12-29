// A change of plan or version, the add-ons it ends and its contract are
// written on one transaction, under the lock on the subscription, with the
// contract composed before it. So whatever another request writes in between,
// and wherever a store fails, the tenant has the change with its contract or
// has none of it — and pays accordingly.
//
// Who changes: the tenant, on the plan route, by taking a version offered, and
// by switching early to the replacement of a version that is retired; and the
// run, making a scheduled change on its date.
//
// | in between, or failing                                   | the tenant           | the run           |
// | -------------------------------------------------------- | -------------------- | ----------------- |
// | a booking, a cancellation, before the lock               | SUBSCRIPTION_CHANGED | decides again     |
// | another change scheduled, before the lock                | SUBSCRIPTION_CHANGED | leaves it due     |
// | a contract written again, before or under the lock       | SUBSCRIPTION_CHANGED | decides again     |
// | the tax rate moved, a code redeemed, before the lock     | SUBSCRIPTION_CHANGED | decides again     |
// | an add-on booked that the plan covers, while it composes | SUBSCRIPTION_CHANGED | ends it, too      |
// | the billing run                                          | makes the change     | makes the change  |
// | a booking, while the lock is held                        | the booking waits    | the booking waits |
// | the store of the change, an end, its record, the         | nothing stands, 503  | nothing stands,   |
// | contract or the commit                                   |                      | due, reason named |
//
// The tenant is on STANDARD at 49, or on BUSINESS at 99, from 1 November 2026
// (thirty days), which is charged. DMS costs 15 and is part of BUSINESS and of
// version 2 of STANDARD at 47 and version 5 at 52; Signing costs 12 and Storage 5
// beside any plan. The version retired ends on 1 February 2027, and a dearer
// replacement costs what it did until then.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';

import {
    CHANGE,
    DECEMBER,
    JANUARY,
    NOVEMBER,
    ON_SALE,
    SIGNING,
} from './helpers/a-change-composed-ahead.js';
import { PLACES, aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import { assertWaited, race } from './helpers/row-locks.js';

Logger.overrideLogger(false);

const { dms: DMS, calendar: CALENDAR, storage: STORAGE } = ADD_ONS;
const MONTHS = [NOVEMBER, DECEMBER, JANUARY];
const RETIRED_FROM = utc('2027-02-01');
const QUARTER_PAST = new Date('2026-12-01T00:15:00.000Z');
const SIX_DAYS_LATE = new Date('2026-12-06T04:20:00.000Z');
const STORE_DOWN = new Error('connection reset');

/** The version of STANDARD at 47 on sale, which includes DMS. */
const OFFERED = { ...ON_SALE, STANDARD: 'pv-standard-2' };
const UPGRADE = { plan: 'BUSINESS', names: 'pv-business', at: DECEMBER };
const DOWNGRADE = { plan: 'STANDARD', names: 'pv-standard', at: DECEMBER };

/**
 * The ways a change is made, each on a tenant with DMS booked, which it ends:
 * `make` makes it, `binds` the version it leaves the tenant on, and `charges`
 * what November, December and January cost. `replacedBy` is what the tenant was
 * told their version is replaced by.
 */
const BY_THE_TENANT = {
    'a plan change': {
        make: (tenant) => tenant.change('BUSINESS'),
        binds: 'pv-business',
        // 64, half of the 50 between the plans, half of DMS back.
        charges: [81.5, 99, 99],
    },
    'a plan change into yearly billing': {
        make: (tenant) => tenant.change('BUSINESS', 'YEARLY'),
        binds: 'pv-business',
        // 64, half of it back, and the year.
        charges: [1022, 0, 0],
    },
    'a version switch': {
        make: (tenant) => tenant.takeTheOffer(),
        world: { onSale: OFFERED },
        binds: 'pv-standard-2',
        // 64, half of DMS back; the plan's 2 a month less from December.
        charges: [56.5, 47, 47],
    },
    'an early switch to a replacement on another plan': {
        replacedBy: 'pv-business',
        make: (tenant) => tenant.switchesEarly('pv-business'),
        binds: 'pv-business',
        // 64, half of DMS back; the 99 held at 49.
        charges: [56.5, 49, 49],
    },
    'an early switch to a newer version of the plan': {
        replacedBy: 'pv-standard-5',
        make: (tenant) => tenant.switchesEarly('pv-standard-5'),
        binds: 'pv-standard-5',
        charges: [56.5, 49, 49],
    },
};
const BY_THE_RUN = {
    'a scheduled change': {
        schedules: UPGRADE,
        binds: 'pv-business',
        charges: [64, 99, 99],
    },
    'a scheduled change into yearly billing': {
        schedules: { ...UPGRADE, cycle: 'YEARLY' },
        binds: 'pv-business',
        charges: [64, 990, 0],
    },
    'a version taken for the end of the term': {
        schedules: { plan: 'STANDARD', names: 'pv-standard-2', at: DECEMBER },
        binds: 'pv-standard-2',
        charges: [64, 47, 47],
    },
};

/** The tenant about to make the change of `way`, at its moment. */
async function about(t, way, options = {}) {
    const tenant = await aTenantChangingItsPlan(t, { addOns: [DMS], ...way.world, ...options });
    if (way.schedules) tenant.schedule(way.schedules);
    if (way.replacedBy) {
        await tenant.tellsOfTheRetirement('pv-standard', way.replacedBy, RETIRED_FROM);
    }
    tenant.at(way.schedules ? QUARTER_PAST : CHANGE);
    return tenant;
}

const refusedWith = (code) => (error) => {
    assert.equal(error.getResponse?.().code, code, String(error));
    return true;
};

/** What the plan and the add-ons of the contract in force now cost a month or a year. */
async function pricesNow(tenant) {
    const contract = await tenant.contractAt(new Date());
    return Object.fromEntries(
        contract.lineItems
            .filter((item) => item.kind !== 'discount' && Number(item.priceNet) > 0)
            .map((item) => [item.sourceKey, Number(item.priceNet)]),
    );
}

/** That the tenant is on `binds`, under a contract that names it, with DMS ended and nothing scheduled. */
async function assertMade(tenant, { binds }) {
    const { subscription, bookings } = tenant.account;
    assert.equal(subscription.planVersion.id, binds);
    assert.equal(subscription.pendingPlan, null);
    const contract = await tenant.contractAt(new Date());
    assert.equal(contract.originalPlanVersionId, binds, 'the contract names another version');
    assert.notEqual(bookings[0].canceledEffectiveAt, null, 'DMS runs on');
}

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('where a store fails, nothing of a change stands', () => {
    for (const [name, way] of Object.entries(BY_THE_TENANT)) {
        for (const place of PLACES) {
            test(`${name}, failing at the ${place}: refused, and made when it is asked for again`, async (t) => {
                const tenant = await about(t, way);
                const before = await tenant.stands();
                tenant.failAt(place, STORE_DOWN);

                await assert.rejects(
                    way.make(tenant),
                    refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'),
                );

                assert.deepEqual(await tenant.stands(), before);

                tenant.at(CHANGE);
                await way.make(tenant);
                await assertMade(tenant, way);
                assert.deepEqual(await tenant.chargedBy(MONTHS), way.charges);
            });
        }
    }

    const REASONS = {
        change: 'failed',
        end: 'add-ons-not-ended',
        record: 'add-ons-not-ended',
        contract: 'contract-not-written',
        commit: 'failed',
    };
    for (const [name, way] of Object.entries(BY_THE_RUN)) {
        for (const place of PLACES) {
            // @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
            test(`${name}, failing at the ${place}: due, recorded as '${REASONS[place]}', and made by the next run`, async (t) => {
                const tenant = await about(t, way);
                const before = await tenant.stands();
                tenant.failAt(place, STORE_DOWN);

                assert.deepEqual(await tenant.run(QUARTER_PAST), { applied: 0 });

                assert.deepEqual(await tenant.stands(), before);
                assert.equal(tenant.audited.length, 1);
                const { reason, error } = tenant.audited[0].changes;
                assert.deepEqual([reason, error], [REASONS[place], String(STORE_DOWN)]);

                const nextRun = new Date('2026-12-01T00:30:00.000Z');
                assert.deepEqual(await tenant.run(nextRun), { applied: 1 });
                await assertMade(tenant, way);
                assert.deepEqual(await tenant.chargedBy(MONTHS), way.charges);
            });
        }
    }
});

/** The contract in force written again as it stands, as an operator's refresh does, holding no lock. */
async function writtenAgain(tenant) {
    const now = new Date();
    const running = await tenant.account.contracts.findActiveByTenantId('t1', now);
    const { effectiveUntil } = running;
    const parties = {
        subscriberId: running.subscriberId,
        subscriber: running.subscriber,
        issuer: running.issuer,
    };
    await tenant.account.contracts.supersede(running.id, {
        tenantId: 't1',
        at: now,
        readEffectiveUntil: effectiveUntil,
    });
    await tenant.account.contracts.create({
        ...running,
        parties,
        status: 'active',
        effectiveFrom: now,
    });
}

/** DMS cancelled for the end of its period, as the tenant does in another tab. */
const cancelsDms = async (tenant) => {
    const [dms] = tenant.account.bookings;
    await tenant.platform.bookings.cancel(dms.id, {
        canceledAt: new Date(),
        canceledEffectiveAt: dms.currentPeriodEnd,
    });
};
/** 10 off for three months, redeemed now. */
const redeemsACode = async (tenant) =>
    tenant.redeems({
        code: 'WELCOME',
        valueType: 'ABSOLUTE',
        value: 10,
        durationType: 'MONTHS',
        durationValue: 3,
        redeemedAt: new Date(),
    });
const BEFORE_THE_LOCK = {
    'Signing booked': (tenant) => tenant.booksPastWhatIsDue(SIGNING),
    'DMS cancelled': cancelsDms,
    'the contract written again': writtenAgain,
    'a code redeemed': redeemsACode,
};

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('what another request writes between the decision and the lock', () => {
    for (const [name, way] of Object.entries(BY_THE_TENANT)) {
        for (const [what, intrudes] of Object.entries(BEFORE_THE_LOCK)) {
            test(`${name}, ${what}: refused as changed, with nothing of it written, and made when it is asked for again`, async (t) => {
                const tenant = await about(t, way);
                let between;
                tenant.beforeTheLock(async (attempt) => {
                    if (attempt > 1) return;
                    tenant.at(new Date(Date.now() + 5));
                    await intrudes(tenant);
                    between = await tenant.stands();
                });

                await assert.rejects(way.make(tenant), refusedWith('SUBSCRIPTION_CHANGED'));

                assert.deepEqual(await tenant.stands(), between);

                tenant.at(new Date(Date.now() + 5));
                await way.make(tenant);
                await assertMade(tenant, way);
            });
        }

        test(`${name}, another change scheduled: refused as changed, with the other one standing`, async (t) => {
            const tenant = await about(t, way);
            tenant.beforeTheLock(() => tenant.schedule(UPGRADE));

            await assert.rejects(way.make(tenant), refusedWith('SUBSCRIPTION_CHANGED'));

            const { subscription } = tenant.account;
            assert.deepEqual(
                [subscription.planVersion.id, subscription.pendingPlan],
                ['pv-standard', 'BUSINESS'],
            );
        });

        test(`${name}, the billing run: moves nothing, and each month costs what it does without`, async (t) => {
            const tenant = await about(t, way);
            tenant.beforeTheLock(() => tenant.account.charge(new Date()));

            await way.make(tenant);

            await assertMade(tenant, way);
            assert.deepEqual(await tenant.chargedBy(MONTHS), way.charges);
        });
    }

    test('Signing booked beside an upgrade costs what it does once the upgrade is asked for again', async (t) => {
        const way = BY_THE_TENANT['a plan change'];
        const tenant = await about(t, way);
        tenant.beforeTheLock((attempt) =>
            attempt === 1 ? tenant.booksPastWhatIsDue(SIGNING) : null,
        );
        await assert.rejects(way.make(tenant), refusedWith('SUBSCRIPTION_CHANGED'));

        tenant.at(new Date(CHANGE.getTime() + 1));
        await way.make(tenant);

        assert.deepEqual(await pricesNow(tenant), { BUSINESS: 99, SIGNING: 12 });
        // 81.50 and half of Signing.
        assert.deepEqual(await tenant.chargedBy(MONTHS), [87.5, 111, 111]);
    });

    for (const [what, intrudes] of Object.entries(BEFORE_THE_LOCK)) {
        // @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
        test(`the run, ${what}: decided again in the same run, and made`, async (t) => {
            const way = BY_THE_RUN['a scheduled change'];
            const tenant = await about(t, way, { addOns: [DMS] });
            tenant.beforeTheLock(async (attempt) => {
                tenant.at(new Date(Date.now() + 5));
                if (attempt === 1) await intrudes(tenant);
            });

            assert.deepEqual(await tenant.run(QUARTER_PAST), { applied: 1 });

            assert.equal(tenant.attempts(), 2);
            assert.deepEqual(tenant.audited, []);
            tenant.at(new Date(Date.now() + 5));
            assert.equal(tenant.account.subscription.planVersion.id, 'pv-business');
            assert.equal((await pricesNow(tenant)).BUSINESS, 99);
        });
    }

    test('the run, another change scheduled: that one is no failure, and waits for its own run', async (t) => {
        const tenant = await about(t, BY_THE_RUN['a scheduled change']);
        tenant.beforeTheLock(() => tenant.schedule({ ...UPGRADE, cycle: 'YEARLY', at: JANUARY }));

        assert.deepEqual(await tenant.run(QUARTER_PAST), { applied: 0 });

        const { subscription } = tenant.account;
        assert.deepEqual(
            [subscription.plan, subscription.pendingEffectiveAt, tenant.audited],
            ['STANDARD', JANUARY, []],
        );
    });
});

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('what the lock does not compare is read again on its transaction', () => {
    test('a code redeemed is not lost: the contract asked for again takes it off', async (t) => {
        const way = BY_THE_TENANT['a plan change'];
        const tenant = await about(t, way);
        tenant.beforeTheLock((attempt) => (attempt === 1 ? redeemsACode(tenant) : null));
        await assert.rejects(way.make(tenant), refusedWith('SUBSCRIPTION_CHANGED'));

        tenant.at(new Date(CHANGE.getTime() + 1));
        await way.make(tenant);

        const contract = await tenant.contractAt(new Date());
        // 10 with the tax of 19 % in it.
        assert.equal(Number(contract.priceSnapshot.totalNet), 90.6);
    });

    test('a subscriber whose move changes their tax rate: refused, then agreed at the new one', async (t) => {
        const way = BY_THE_TENANT['a plan change'];
        const tenant = await about(t, way, { taxAdapter: true });
        tenant.beforeTheLock(async (attempt) => {
            if (attempt === 1) await movesHome(tenant);
        });
        await assert.rejects(way.make(tenant), refusedWith('SUBSCRIPTION_CHANGED'));
        assert.equal(tenant.account.subscription.planVersion.id, 'pv-standard');

        tenant.at(new Date(CHANGE.getTime() + 1));
        await way.make(tenant);

        const contract = await tenant.contractAt(new Date());
        assert.equal(contract.priceSnapshot.vatRate, 19);
    });

    test('the run decides such a change again, at the new rate', async (t) => {
        const tenant = await about(t, BY_THE_RUN['a scheduled change'], { taxAdapter: true });
        tenant.beforeTheLock(async (attempt) => {
            if (attempt === 1) await movesHome(tenant);
        });

        assert.deepEqual(await tenant.run(QUARTER_PAST), { applied: 1 });

        const contract = await tenant.contractAt(new Date());
        assert.deepEqual([tenant.attempts(), contract.priceSnapshot.vatRate], [2, 19]);
    });
});

/** The subscriber in Austria, charged in reverse, moves to Germany, where the issuer is. */
async function movesHome(tenant) {
    const { subscribers } = tenant.platform;
    const subscriber = await subscribers.findByTenantId('t1');
    await subscribers.updateContact(subscriber.id, { country: 'DE' }, 'admin@example.com');
}

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('a contract written again while a change holds the lock, by a request that takes none', () => {
    for (const [name, way] of Object.entries(BY_THE_TENANT)) {
        test(`${name}: refused as changed, and that contract stands alone`, async (t) => {
            const tenant = await about(t, way);
            const [before] = [...tenant.account.contracts.byId.keys()];
            const toldBefore = [...tenant.account.told];
            tenant.whileItWrites((beside) => beside(() => writtenAgain(tenant)));

            await assert.rejects(way.make(tenant), refusedWith('SUBSCRIPTION_CHANGED'));

            const { subscription, bookings, told, contracts } = tenant.account;
            assert.equal(subscription.planVersion.id, 'pv-standard');
            assert.equal(bookings[0].canceledEffectiveAt, null);
            assert.deepEqual(told, toldBefore);
            assert.deepEqual(
                [...contracts.byId.values()].map((one) => [one.id === before, one.status]),
                [
                    [true, 'superseded'],
                    [false, 'active'],
                ],
            );
        });
    }

    test('the run decides again in the same run, and makes the change', async (t) => {
        const way = BY_THE_RUN['a scheduled change'];
        const tenant = await about(t, way);
        tenant.whileItWrites((beside) => {
            tenant.at(new Date(Date.now() + 5));
            return beside(() => writtenAgain(tenant));
        });
        tenant.beforeTheLock(() => tenant.at(new Date(Date.now() + 5)));

        assert.deepEqual(await tenant.run(QUARTER_PAST), { applied: 1 });

        assert.equal(tenant.attempts(), 2);
        tenant.at(new Date(Date.now() + 5));
        await assertMade(tenant, way);
    });
});

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('an add-on the plan covers, booked while the change composes its contract', () => {
    test('is no refusal of the change: the tenant is asked to look again', async (t) => {
        const tenant = await about(t, BY_THE_TENANT['a plan change']);
        tenant.beforeItComposes(() => tenant.booksPastWhatIsDue(CALENDAR));

        await assert.rejects(tenant.change('BUSINESS'), refusedWith('SUBSCRIPTION_CHANGED'));

        tenant.at(new Date(CHANGE.getTime() + 1));
        await tenant.change('BUSINESS');
        assert.deepEqual(await pricesNow(tenant), { BUSINESS: 99 });
    });

    test('ends with the change the run makes', async (t) => {
        const tenant = await about(t, BY_THE_RUN['a scheduled change']);
        tenant.beforeItComposes(() => tenant.booksPastWhatIsDue(CALENDAR));
        tenant.beforeTheLock(() => tenant.at(new Date(Date.now() + 5)));

        assert.deepEqual(await tenant.run(QUARTER_PAST), { applied: 1 });

        tenant.at(new Date(Date.now() + 5));
        assert.deepEqual(await pricesNow(tenant), { BUSINESS: 99 });
        assert.deepEqual(
            tenant.account.bookings.map((one) => one.canceledEffectiveAt !== null),
            [true, true],
        );
    });
});

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('a booking made while a change holds the lock', () => {
    // Each month with Signing at 12 beside it, and half of it in November.
    for (const [name, charges] of [
        ['a plan change', [87.5, 111, 111]],
        ['an early switch to a replacement on another plan', [62.5, 61, 61]],
    ]) {
        test(`beside ${name}: waits, and is written into its contract`, async (t) => {
            const way = BY_THE_TENANT[name];
            const tenant = await about(t, way);

            const settled = await race(
                tenant.locks,
                { who: 'change', run: () => way.make(tenant) },
                { who: 'booking', run: () => tenant.booksPastWhatIsDue(SIGNING) },
            );

            assert.deepEqual(
                settled.map((one) => one.status),
                ['fulfilled', 'fulfilled'],
                String(settled.map((one) => one.reason)),
            );
            assertWaited(tenant.locks, 'booking', 'change');
            tenant.at(new Date(Date.now() + 5));
            assert.deepEqual(await pricesNow(tenant), { BUSINESS: 99, SIGNING: 12 });
            assert.deepEqual(await tenant.chargedBy(MONTHS), charges);
        });
    }
});

// Storage at 5 is booked between the run's decision and its lock, on the day
// the run comes: on the date itself at a quarter past midnight, or six days
// late, when 26 of the 31 days of December are left (4.19). The contract of
// that booking began after the date, so the contract of the late change begins
// with the run; the plan is billed from the date all the same (`SC-PRIC-155`),
// and Storage from January on by the month.
// @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
describe('Storage booked while the run makes a scheduled change', () => {
    const CASES = [
        ['BUSINESS to STANDARD on its date', DOWNGRADE, QUARTER_PAST, [99, 54, 54]],
        ['BUSINESS to STANDARD six days late', DOWNGRADE, SIX_DAYS_LATE, [99, 53.19, 54]],
        ['STANDARD to BUSINESS on its date', UPGRADE, QUARTER_PAST, [49, 104, 104]],
        ['STANDARD to BUSINESS six days late', UPGRADE, SIX_DAYS_LATE, [49, 103.19, 104]],
    ];
    for (const [name, change, at, charges] of CASES) {
        test(`${name}: made in the same run, each month at the new plan and Storage`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t, {
                planVersionId: change === DOWNGRADE ? 'pv-business' : 'pv-standard',
            });
            tenant.schedule(change);
            tenant.beforeTheLock(async (attempt) => {
                if (attempt === 1) await tenant.booksPastWhatIsDue(STORAGE);
                tenant.at(new Date(Date.now() + 5));
            });

            assert.deepEqual(await tenant.run(at), { applied: 1 });

            assert.equal(tenant.attempts(), 2, 'the second decision reads the time it is then');
            tenant.at(new Date(Date.now() + 5));
            assert.deepEqual(await tenant.chargedBy(MONTHS), charges);
        });
    }
});

// @requirement SC-CHG-037 — A scheduled plan change is made with its contract in one step, or stays due
describe('what the subscriber agreed to when they scheduled a change', () => {
    const AGREED = {
        termsVersion: '2026-10',
        cancellationNoticeDays: 30,
        agreedAt: utc('2026-11-20'),
    };
    const agreedTo = async (tenant) => {
        const { termsVersion, cancellationNoticeDays, agreedAt } = await tenant.contractAt(
            new Date(),
        );
        return { termsVersion, cancellationNoticeDays, agreedAt };
    };
    const BETWEEN = {
        'nothing in between': () => null,
        'the contract written again in between': writtenAgain,
    };
    for (const [what, intrudes] of Object.entries(BETWEEN)) {
        test(`is in the contract the run writes, ${what}`, async (t) => {
            const tenant = await about(t, BY_THE_RUN['a scheduled change']);
            tenant.schedule({ ...UPGRADE, agreement: AGREED });
            tenant.beforeTheLock(async (attempt) => {
                if (attempt === 1) await intrudes(tenant);
                tenant.at(new Date(Date.now() + 5));
            });

            assert.deepEqual(await tenant.run(QUARTER_PAST), { applied: 1 });

            tenant.at(new Date(Date.now() + 5));
            assert.deepEqual(await agreedTo(tenant), AGREED);
        });
    }

    test('is still theirs to agree to where the run failed and the next one makes it', async (t) => {
        const tenant = await about(t, BY_THE_RUN['a scheduled change']);
        tenant.schedule({ ...UPGRADE, agreement: AGREED });
        tenant.failAt('commit', STORE_DOWN);
        assert.deepEqual(await tenant.run(QUARTER_PAST), { applied: 0 });

        assert.deepEqual(await tenant.run(new Date('2026-12-01T00:30:00.000Z')), { applied: 1 });

        assert.deepEqual(await agreedTo(tenant), AGREED);
    });
});

describe('a change that ends in no contract, or keeps no account', () => {
    test('in a trial: made, with no contract written and nothing charged', async (t) => {
        const tenant = await about(t, BY_THE_TENANT['a plan change'], {
            subscription: { status: 'TRIAL', trialEndsAt: DECEMBER },
            charged: false,
        });
        const before = tenant.account.contracts.byId.size;

        await tenant.change('BUSINESS');

        assert.equal(tenant.account.subscription.plan, 'BUSINESS');
        assert.equal(tenant.account.contracts.byId.size, before);
        assert.deepEqual(tenant.account.ledger.rows, []);
    });

    for (const [what, options, make] of [
        [
            'made in a trial',
            { subscription: { status: 'TRIAL', trialEndsAt: DECEMBER }, charged: false },
            (tenant) => tenant.change('BUSINESS'),
        ],
        ['scheduled for the end of the term', {}, (tenant) => tenant.change('ECO')],
    ]) {
        for (const place of ['change', 'commit']) {
            test(`${what}, failing at the ${place}: answered with its code, nothing stands, and made when it is asked for again`, async (t) => {
                const tenant = await about(t, BY_THE_TENANT['a plan change'], options);
                const before = await tenant.stands();
                tenant.failAt(place, STORE_DOWN);

                await assert.rejects(make(tenant), (error) => {
                    assert.equal(error.getStatus?.(), 503, String(error));
                    return refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN')(error);
                });

                assert.deepEqual(await tenant.stands(), before);

                await make(tenant);
                assert.notDeepEqual(await tenant.stands(), before);
            });
        }
    }

    test('without an account: made with its contract', async (t) => {
        const way = BY_THE_TENANT['a plan change'];
        const tenant = await about(t, way, { keepsAnAccount: false });

        await way.make(tenant);

        await assertMade(tenant, way);
        assert.deepEqual(await pricesNow(tenant), { BUSINESS: 99 });
    });

    test('cancelled for the end of the term: the contract ends with the subscription', async (t) => {
        const way = BY_THE_TENANT['a plan change'];
        const tenant = await about(t, way, {
            subscription: { canceledAt: NOVEMBER, canceledEffectiveAt: JANUARY },
        });

        await way.make(tenant);

        const contract = await tenant.contractAt(new Date());
        assert.deepEqual(
            [contract.originalPlanVersionId, contract.effectiveUntil],
            ['pv-business', JANUARY],
        );
    });
});
