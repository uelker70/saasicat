// The period of a subscription is over and the application's renewal job has
// not come yet. Whoever moves in the rhythm they are billed in then, to a
// dearer plan, to a dearer version of theirs or early to the replacement of a
// retired one, that includes an add-on they pay for, ends that add-on, and no
// renewal comes any more for its days. So the change charges them first, the
// preview, the offer or the card says what they come to, and their unused rest
// is credited, as where the renewal had come on time. The plan, and an add-on
// that runs on, wait for the renewal as ever.
//
// STANDARD at 49 a month and DMS at 15, both paid to 1 December, to BUSINESS at
// 99 or to version 5 of STANDARD at 52, each of which includes DMS, on
// 21 December at nine in the morning: 11 of 31 days are left. The early switch
// costs nothing itself: the plan stays at 49 until 1 March. Every amount is
// worked out by hand, and every case is lived twice, with the renewal before
// the change and after it: the account holds the same entries. The routes, the
// previews and the account are the platform's own
// (`helpers/a-change-through-its-routes.js`).

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import {
    CHANGE_FIRST,
    EITHER_ORDER,
    actingAt,
    owedOf,
} from './helpers/a-change-beside-a-late-renewal.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { agreed, dmsHeld, onDms, onPlan } from './helpers/a-contract-written-again.js';
import { line, utc } from './helpers/charge-journal.js';
import { ADD_ONS, LATER_VERSIONS } from './helpers/covered-add-ons.js';
import { nextOf } from './helpers/an-add-on-step-on-its-date.js';
import { chargedFor } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const A_YEAR_BEFORE = utc('2026-01-01');
const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const JANUARY = utc('2027-01-01');
const FEBRUARY = utc('2027-02-01');
const RETIRED_FROM = utc('2027-03-01');
const at9 = (day) => new Date(`${day}T09:00:00.000Z`);
const NOW = at9('2026-12-21');

const { dms: DMS, calendar: CALENDAR, storage: STORAGE } = ADD_ONS;
const { dmsByTheYear: DMS_BY_THE_YEAR } = LATER_VERSIONS;
/** Where version 5 of STANDARD is the one on sale. */
const DMS_IN_THE_NEWER_VERSION = { onSale: { STANDARD: 'pv-standard-5', BUSINESS: 'pv-business' } };

const toBusiness =
    (cycle = 'MONTHLY') =>
    async (tenant) => {
        const shown = await tenant.preview('BUSINESS', cycle);
        const { immediate } = await tenant.change('BUSINESS', cycle);
        assert.equal(immediate, true, 'premise: the upgrade is made at once');
        return shown;
    };
const toTheNewerVersion = async (tenant) => {
    const shown = await tenant.offer();
    await tenant.takeTheOffer();
    return shown;
};

/** The version the tenant is on is retired for `replacement` on 1 March, and it was told. */
const toldOf = (replacement) => (tenant) =>
    tenant.tellsOfTheRetirement('pv-standard', replacement, RETIRED_FROM);
const toTheReplacement =
    (replacement = 'pv-standard-5') =>
    async (tenant) => {
        const shown = await tenant.cardOfTheRetirement();
        await tenant.switchesEarly(replacement);
        return shown;
    };
/** The early switch to version 5 of STANDARD, as a case of its own. */
const EARLY = { act: toTheReplacement(), earlier: toldOf('pv-standard-5') };

/** What nobody has charged for the add-ons `named` from `from` to `until`. */
const open = (net, from, until, ...named) => ({ net, from, until, addOns: named });
const DECEMBER_OF_DMS = open(15, DECEMBER, JANUARY, 'DMS');

/** `openPeriods` as a preview or an offer states it, without its days. */
const named = (openPeriods) =>
    openPeriods && {
        net: openPeriods.net,
        from: new Date(openPeriods.from),
        until: new Date(openPeriods.until),
        addOns: openPeriods.addOns,
    };

/** The reduction a withdrawal of DMS took off the booking of it: 6 a month. */
const DMS_REDUCED = line('discount', 'feature-withdrawal:fw-1:booking-1', -6, {
    metadata: {
        generated: true,
        source: 'feature-withdrawal',
        reduction: {
            withdrawalId: 'fw-1',
            line: 'bundle',
            key: 'DMS',
            subscriptionBundleId: 'booking-1',
            amountNet: 6,
        },
    },
});

/** A booking made while the plan had no period to join: it waits for one. */
const waitsForItsFirstPeriod = (account) =>
    Object.assign(account.bookings[0], { currentPeriodStart: null, currentPeriodEnd: null });

/**
 * Each case: what the change costs (`due`), what the credits leave over
 * (`credited`), what is named beside it where the change comes first
 * (`before`), and all the account holds after it (`owed`).
 */
const CASES = [
    {
        when: 'twenty days after the month ended: 17.74 less 5.32 of the 15 charged first',
        due: 12.42,
        before: DECEMBER_OF_DMS,
        owed: 140.42,
    },
    {
        when: 'a month later: both months charged, 22 of the 31 days of January left',
        now: at9('2027-01-10'),
        due: 24.83,
        before: open(30, DECEMBER, FEBRUARY, 'DMS'),
        owed: 216.83,
    },
    {
        when: 'a millisecond before the month ends, nothing is open',
        now: new Date(DECEMBER.getTime() - 1),
        due: 0,
        before: null,
        owed: 64,
    },
    {
        // The other order is left out: a renewal takes time, so no change after
        // one is made in the very millisecond the period began.
        when: 'as the month ends, nothing is open: DMS ends with it',
        now: DECEMBER,
        orders: [CHANGE_FIRST],
        due: 50,
        before: null,
        owed: 163,
    },
    {
        when: 'a millisecond after the month ended, the whole month is charged and credited',
        now: new Date(DECEMBER.getTime() + 1),
        due: 35,
        before: DECEMBER_OF_DMS,
        owed: 163,
    },
    {
        when: 'two add-ons end: both are named',
        options: { addOns: [DMS, CALENDAR] },
        due: 8.87,
        before: open(25, DECEMBER, JANUARY, 'DMS', 'Calendar'),
        owed: 156.87,
    },
    {
        when: 'two add-ons end, one of them renewed and charged: the other alone is named',
        options: { addOns: [DMS, CALENDAR] },
        async earlier({ account, at }) {
            Object.assign(account.bookings[1], {
                currentPeriodStart: DECEMBER,
                currentPeriodEnd: JANUARY,
            });
            at(DECEMBER);
            await account.charge(DECEMBER);
        },
        due: 8.87,
        before: DECEMBER_OF_DMS,
        owed: 156.87,
    },
    {
        when: 'an add-on that runs on beside it is not named: the renewal charges it',
        options: { addOns: [DMS, STORAGE] },
        due: 12.42,
        before: DECEMBER_OF_DMS,
        owed: 150.42,
    },
    {
        when: 'a promotion of 5 on the add-on counts, for its month and for its rest',
        options: { lines: [agreed(onDms(5, 12))] },
        due: 14.19,
        before: open(10, DECEMBER, JANUARY, 'DMS'),
        owed: 132.19,
    },
    {
        when: 'a promotion on the plan beside it is the renewal’s to charge',
        options: { lines: [agreed(onPlan(10, 12), onDms(5, 12))] },
        due: 14.19,
        before: open(10, DECEMBER, JANUARY, 'DMS'),
        owed: 112.19,
    },
    {
        when: 'a price held 3 lower for the add-on counts as well',
        options: { lines: [dmsHeld(3, '2027-06-01')] },
        due: 13.48,
        before: open(12, DECEMBER, JANUARY, 'DMS'),
        owed: 135.48,
    },
    {
        when: 'a feature of it withdrawn on 1 December: what is taken off its days counts',
        options: {
            lines: [DMS_REDUCED],
            prepare: (account) =>
                account.toldOfWithdrawal({
                    id: 'fw-1',
                    featureKey: 'DMS',
                    effectiveFrom: DECEMBER,
                    liftedFrom: null,
                }),
        },
        due: 14.55,
        before: open(9, DECEMBER, JANUARY, 'DMS'),
        owed: 136.55,
    },
    {
        when: 'beside a plan paid by the year, which runs on: 315 of its 365 days are left',
        cycle: 'YEARLY',
        due: 426.19,
        before: DECEMBER_OF_DMS,
        owed: 946.19,
    },
    {
        when: 'an account that holds nothing yet: November and December of the add-on',
        options: { charged: false },
        due: 12.42,
        before: open(30, NOVEMBER, JANUARY, 'DMS'),
        owed: 140.42,
    },
    {
        when: 'cancelled for the end of December: it ends sooner, and costs the same',
        options: {
            prepare: ({ bookings }) =>
                Object.assign(bookings[0], {
                    canceledAt: utc('2026-11-20'),
                    canceledEffectiveAt: JANUARY,
                }),
        },
        due: 12.42,
        before: DECEMBER_OF_DMS,
        owed: 140.42,
    },
    {
        when: 'in an installation that makes no scheduled changes, one is due: it costs what it cost',
        options: { scheduledChangesAreMade: false },
        earlier: (tenant) => tenant.schedule({ plan: 'ECO', names: 'pv-eco', at: DECEMBER }),
        due: 12.42,
        before: DECEMBER_OF_DMS,
        owed: 140.42,
    },
    {
        // Its first period is the plan's, which it joins.
        when: 'booked while the plan had no period, and charged for none since',
        options: { charged: false, prepare: waitsForItsFirstPeriod },
        due: 12.42,
        before: open(30, NOVEMBER, JANUARY, 'DMS'),
        owed: 140.42,
    },
    {
        when: 'version 5 of STANDARD: 1.06 of the 3 it is dearer, and 4.26 left over',
        act: toTheNewerVersion,
        options: DMS_IN_THE_NEWER_VERSION,
        due: 0,
        credited: 4.26,
        before: DECEMBER_OF_DMS,
        owed: 123.74,
    },
    {
        when: 'version 5 of STANDARD, two months behind: 2.13 less 10.65 of 30',
        act: toTheNewerVersion,
        now: at9('2027-01-10'),
        options: DMS_IN_THE_NEWER_VERSION,
        due: 0,
        credited: 8.52,
        before: open(30, DECEMBER, FEBRUARY, 'DMS'),
        owed: 183.48,
    },
    {
        when: 'early to the replacement: the 15 of December, less 5.32',
        ...EARLY,
        due: 0,
        credited: 5.32,
        before: DECEMBER_OF_DMS,
        owed: 122.68,
    },
    {
        when: 'early, a month later: both months charged, 22 of the 31 days of January credited',
        ...EARLY,
        now: at9('2027-01-10'),
        due: 0,
        credited: 10.65,
        before: open(30, DECEMBER, FEBRUARY, 'DMS'),
        owed: 181.35,
    },
    {
        when: 'early, a millisecond before the month ends: nothing is open',
        ...EARLY,
        now: new Date(DECEMBER.getTime() - 1),
        due: 0,
        before: null,
        owed: 64,
    },
    {
        when: 'early, as the month ends: nothing is open, and DMS ends with it',
        ...EARLY,
        now: DECEMBER,
        orders: [CHANGE_FIRST],
        due: 0,
        before: null,
        owed: 113,
    },
    {
        when: 'early, a millisecond after the month ended: the whole month charged and credited',
        ...EARLY,
        now: new Date(DECEMBER.getTime() + 1),
        due: 0,
        credited: 15,
        before: DECEMBER_OF_DMS,
        owed: 113,
    },
    {
        when: 'early to BUSINESS, which includes both add-ons: both are named',
        act: toTheReplacement('pv-business'),
        earlier: toldOf('pv-business'),
        options: { addOns: [DMS, CALENDAR] },
        due: 0,
        credited: 8.87,
        before: open(25, DECEMBER, JANUARY, 'DMS', 'Calendar'),
        owed: 139.13,
    },
    {
        when: 'early, with an add-on the replacement does not include: the renewal charges that one',
        ...EARLY,
        options: { addOns: [DMS, STORAGE] },
        due: 0,
        credited: 5.32,
        before: DECEMBER_OF_DMS,
        owed: 132.68,
    },
    {
        when: 'early, with a promotion of 5 on the add-on: it counts for its month and its rest',
        ...EARLY,
        options: { lines: [agreed(onDms(5, 12))] },
        due: 0,
        credited: 3.55,
        before: open(10, DECEMBER, JANUARY, 'DMS'),
        owed: 114.45,
    },
    {
        when: 'early, beside a plan paid by the year, which runs on',
        ...EARLY,
        cycle: 'YEARLY',
        due: 0,
        credited: 5.32,
        before: DECEMBER_OF_DMS,
        owed: 514.68,
    },
    {
        when: 'early, with the add-on by the year too: 345 of the 365 days of its second year left',
        act: toTheReplacement(),
        async earlier(tenant) {
            tenant.at(new Date(A_YEAR_BEFORE.getTime() + 1000));
            await tenant.book(DMS_BY_THE_YEAR, 'YEARLY');
            await toldOf('pv-standard-5')(tenant);
        },
        now: at9('2027-01-21'),
        cycle: 'YEARLY',
        options: { addOns: [], alsoSold: [DMS_BY_THE_YEAR], startedAt: A_YEAR_BEFORE },
        due: 0,
        credited: 141.78,
        before: open(150, JANUARY, utc('2028-01-01'), 'DMS'),
        owed: 1138.22,
    },
    {
        when: 'early, booked while the plan had no period, and charged for none since',
        ...EARLY,
        options: { charged: false, prepare: waitsForItsFirstPeriod },
        due: 0,
        credited: 5.32,
        before: open(30, NOVEMBER, JANUARY, 'DMS'),
        owed: 122.68,
    },
    {
        when: 'early, an account that holds nothing yet: November and December of the add-on',
        ...EARLY,
        options: { charged: false },
        due: 0,
        credited: 5.32,
        before: open(30, NOVEMBER, JANUARY, 'DMS'),
        owed: 122.68,
    },
];

/** `account.entries()` in one order, whichever of two entries of one moment was written first. */
const entriesOf = (account) => account.entries().map(String).sort();

// @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
// @requirement SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid
// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('an add-on a change in the same rhythm ends once its period is over', () => {
    for (const { when, orders = EITHER_ORDER, due, credited = 0, before, owed, ...one } of CASES) {
        const { act = toBusiness(one.cycle), now = NOW, cycle = 'MONTHLY', earlier } = one;
        const options = { addOns: [DMS], ...one.options };
        test(when, async (t) => {
            const entries = [];
            for (const order of orders) {
                const { shown, account } = await actingAt(
                    t,
                    { cycle, now, options, before: earlier },
                    order,
                    act,
                );
                t.mock.timers.reset();

                assert.deepEqual([shown.dueNet, shown.creditToAccountNet], [due, credited], order);
                assert.deepEqual(named(shown.openPeriods), order === CHANGE_FIRST ? before : null);
                assert.equal(owedOf(account), owed, order);
                entries.push(entriesOf(account));
            }
            assert.deepEqual(entries.at(-1), entries[0]);
        });
    }
});

/**
 * Every way of ending DMS within the period that runs: what is left to pay beside
 * its 15 (`due`), and what that is where no account credits its rest. `earlier` is
 * what the tenant lived before it, and `takesTrials` whether one on trial may.
 */
const WAYS = [
    {
        way: 'an upgrade',
        act: toBusiness(),
        due: 12.42,
        withoutAccount: 17.74,
        takesTrials: true,
        options: {},
    },
    {
        way: 'a newer version of the plan',
        act: toTheNewerVersion,
        due: -4.26,
        withoutAccount: 1.06,
        takesTrials: true,
        options: DMS_IN_THE_NEWER_VERSION,
    },
    {
        way: 'the early switch to a retirement’s replacement',
        ...EARLY,
        due: -5.32,
        withoutAccount: 0,
        takesTrials: false,
        options: {},
    },
];
/** The tenant on 21 December, its month over and no renewal come. */
async function pastTheMonth(t, options = {}, { now = NOW, earlier = async () => {} } = {}) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true, addOns: [DMS], ...options });
    await earlier(tenant);
    tenant.at(now);
    return tenant;
}
const decemberOfDms = ({ account }) =>
    account.entries().filter(([start, source]) => start === '2026-12-01' && source === 'bundle');
const CHARGED_ONCE = [['2026-12-01', 'bundle', 'renewal', 15]];
const refusedAs = (code) => (error) => {
    assert.equal(error.getResponse?.().code, code, String(error));
    return true;
};

for (const { way, act, earlier, due, withoutAccount, takesTrials, options } of WAYS) {
    // @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
    // @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
    // @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
    describe(`${way} that ends an add-on once its period is over`, () => {
        /** That tenant, what it lived for this way behind it. */
        const late = (t, own = {}, now = NOW) =>
            pastTheMonth(t, { ...options, ...own }, { now, earlier });

        test('charges the add-on itself and leaves the plan to the renewal', async (t) => {
            const tenant = await late(t);

            await act(tenant);

            assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
            assert.equal(tenant.account.bookings[0].canceledEffectiveAt.getTime(), NOW.getTime());
            assert.deepEqual(
                tenant.account.entries().filter(([start]) => start === '2026-12-01'),
                CHARGED_ONCE,
                'the plan’s December waits for its renewal',
            );
        });

        test('a renewal that comes the day after, twice, writes nothing more than the plan’s month', async (t) => {
            const { account, tenant } = await actingAt(
                t,
                {
                    cycle: 'MONTHLY',
                    now: NOW,
                    options: { addOns: [DMS], ...options },
                    before: earlier,
                },
                CHANGE_FIRST,
                act,
            );
            assert.equal(owedOf(account), (6400 + 4900 + 1500 + Math.round(due * 100)) / 100);
            const before = account.entries();

            for (const hour of ['09', '10']) {
                const now = new Date(`2026-12-22T${hour}:00:00.000Z`);
                tenant.at(now);
                assert.deepEqual(await account.renew(now), []);
            }

            assert.deepEqual(account.entries(), before);
        });

        test('refused by the store after the month was charged: it stands, and no renewal charges it again', async (t) => {
            const tenant = await late(t);
            tenant.failAt('change', new Error('the store is down'));

            await assert.rejects(act(tenant));
            assert.equal(tenant.account.bookings[0].canceledAt, null);
            assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
            await tenant.account.renew(NOW);

            assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
            assert.equal(owedOf(tenant.account), 128);
        });

        test('made again after that: nothing is named any more, and it costs the same', async (t) => {
            const tenant = await late(t);
            tenant.failAt('change', new Error('the store is down'));
            await assert.rejects(act(tenant));

            const shown = await act(tenant);
            await tenant.account.renew(NOW);

            assert.equal(shown.openPeriods, null);
            assert.equal(shown.dueNet - shown.creditToAccountNet, due);
            assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
        });

        test('a renewal that comes while it is decided: refused as changed, the month charged once, and made then', async (t) => {
            const tenant = await late(t);
            tenant.beforeTheLock(async (attempt) => {
                if (attempt === 1) await tenant.account.renew(NOW);
            });

            await assert.rejects(act(tenant), refusedAs('SUBSCRIPTION_CHANGED'));
            assert.equal(tenant.account.bookings[0].canceledAt, null);
            assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);

            const shown = await act(tenant);

            assert.equal(shown.openPeriods, null);
            assert.equal(shown.dueNet - shown.creditToAccountNet, due);
            assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
        });

        test('where the month cannot be charged, it is refused with nothing written', async (t) => {
            const tenant = await late(t);
            const { ledger } = tenant.account;
            t.mock.method(ledger, 'recordCharges', async () => {
                throw new Error('the ledger is down');
            });
            const before = await tenant.stands();

            await assert.rejects(act(tenant), /the ledger is down/);

            assert.deepEqual(await tenant.stands(), before);
        });

        if (takesTrials) {
            test('in a trial nothing is named and nothing charged: the add-on ends', async (t) => {
                const tenant = await late(t, {
                    charged: false,
                    subscription: { status: 'TRIAL', trialEndsAt: JANUARY },
                });

                const shown = await act(tenant);

                assert.deepEqual([shown.openPeriods, shown.creditToAccountNet], [null, 0]);
                assert.deepEqual(tenant.account.entries(), []);
                assert.equal(
                    tenant.account.bookings[0].canceledEffectiveAt.getTime(),
                    NOW.getTime(),
                );
            });
        }

        test('an installation that keeps no account names nothing and credits nothing', async (t) => {
            const tenant = await late(t, { keepsAnAccount: false });
            const { dueNet, openPeriods, creditToAccountNet, addOnsEnding } = await act(tenant);

            assert.equal(dueNet, withoutAccount);
            assert.deepEqual(
                [openPeriods, creditToAccountNet, addOnsEnding.map(({ creditNet }) => creditNet)],
                [null, 0, [0]],
            );
        });

        // The period ended at 14:00. A cancellation declared later that day
        // leaves at that end (`SC-CANC-045`), unless the period after it is
        // charged: then what ends earlier would pay for days it does not have.
        for (const [what, isRefused, ends] of [
            ['nothing asked for before: at the end that day', false, '2026-12-01'],
            [
                'refused before, the month of the add-on charged: with that month',
                true,
                '2027-01-01',
            ],
        ]) {
            const END = new Date(`${ends}T14:00:00.000Z`);
            const lived = async (t) => {
                const tenant = await late(
                    t,
                    {
                        noticeDays: 0,
                        startedAt: new Date('2026-11-01T14:00:00.000Z'),
                    },
                    new Date('2026-12-01T14:30:00.000Z'),
                );
                if (isRefused) {
                    tenant.failAt('change', new Error('the store is down'));
                    await assert.rejects(act(tenant));
                }
                tenant.at(new Date('2026-12-01T15:00:00.000Z'));
                return tenant;
            };

            test(`the add-on cancelled the day its period ended, ${what}`, async (t) => {
                const tenant = await lived(t);

                await tenant.endsAddOn(DMS);
                await tenant.account.renew(new Date('2026-12-02T09:00:00.000Z'));

                assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, END);
                assert.deepEqual(chargedFor(tenant.account), {
                    plan: 98,
                    'bv-dms': isRefused ? 30 : 15,
                });
            });

            test(`the subscription cancelled the day its period ended, ${what}`, async (t) => {
                const tenant = await lived(t);

                const shown = await tenant.wouldCancelTo();
                const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());
                await tenant.account.renew(new Date('2026-12-02T09:00:00.000Z'));

                assert.deepEqual([shown, canceledEffectiveAt], [END, END]);
                const paid = isRefused ? 2 : 1;
                assert.deepEqual(chargedFor(tenant.account), {
                    plan: paid * 49,
                    'bv-dms': paid * 15,
                });
            });
        }
    });
}

/** The versions DMS moves to, by its retirement at 20 and by the switch its tenant took at 10. */
const DMS_AT_20 = nextOf(DMS, ['DMS'], 20, { id: 'bv-dms-20' });
const DMS_AT_10 = nextOf(DMS, ['DMS'], 10, { id: 'bv-dms-10', version: 3 });
/** What DMS is to move to on a date, where the store fails to make it do so. */
const STEPS = [
    {
        step: 'its retirement',
        moves: (tenant, date) => tenant.tellsOfTheAddOns(DMS, DMS_AT_20, date),
        whereItLocks: 'beforeAnAddOnMoveLocks',
        price: 20,
    },
    {
        step: 'the switch taken for the end of its term',
        moves: (tenant, date) =>
            Object.assign(tenant.bookingOn(DMS), {
                pendingBundleVersionId: DMS_AT_10.id,
                pendingVersionEffectiveAt: date,
                pendingAgreement: null,
            }),
        whereItLocks: 'beforeAnAddOnSwitchLocks',
        price: 10,
    },
];
/** An upgrade into a longer rhythm charges what the plan owes as well: 49 a month. */
const TO_THE_YEAR = {
    way: 'an upgrade paid by the year',
    act: toBusiness('YEARLY'),
    options: {},
    plan: 49,
};
const creditShown = ({ addOnsEnding }) => addOnsEnding.map(({ creditNet }) => creditNet);

// An add-on that is to move on a date is charged for no period from it until it
// has moved. A change that ends it calls the move off, and what waited is
// charged at the version it ran on: 15 for December, of which 11 of 31 days
// come back.
for (const { way, act, earlier, options, plan = 0 } of [...WAYS, TO_THE_YEAR]) {
    // @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
    // @requirement SC-BUN-109 — A booking's move and its contract are one, and its periods from the date wait for both
    // @requirement SC-BUN-110 — A switch taken for the end of a booking's term is made at that moment
    describe(`${way} that ends an add-on whose own move is due and cannot be made`, () => {
        /** That tenant, DMS to move by `step` on `date`, and the store failing each time it is to. */
        const due = (t, { moves, whereItLocks }, { date = DECEMBER, now = NOW } = {}) =>
            pastTheMonth(
                t,
                { ...options, alsoSold: [DMS_AT_20, DMS_AT_10] },
                {
                    now,
                    async earlier(tenant) {
                        await earlier?.(tenant);
                        await moves(tenant, date);
                        tenant[whereItLocks](() => {
                            throw new Error('the store is down');
                        });
                    },
                },
            );
        /** The runs that move add-ons, and the renewal after them. */
        const theRunsCome = async (tenant, now) => {
            tenant.at(now);
            await tenant.runsTheMovesOfAddOns(now);
            await tenant.runsTheSwitchesOfAddOns(now);
            await tenant.account.renew(now);
        };

        for (const { step, price, ...made } of STEPS) {
            test(`${step}: names the month and credits its rest, as without it, and charges both`, async (t) => {
                const tenant = await due(t, made);

                const shown = await act(tenant);

                assert.deepEqual([shown.openPeriods.net, creditShown(shown)], [15 + plan, [5.32]]);
                assert.deepEqual(named(shown.openPeriods), {
                    net: 15 + plan,
                    from: DECEMBER,
                    until: JANUARY,
                    addOns: plan === 0 ? ['DMS'] : null,
                });
                assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
                assert.equal(chargedFor(tenant.account)['bv-dms'], 24.68);
            });

            test(`${step} a month later: names the month before it and the one that waits`, async (t) => {
                const tenant = await due(t, made, { date: JANUARY, now: at9('2027-01-10') });

                const shown = await act(tenant);

                assert.deepEqual(
                    [shown.openPeriods.net, creditShown(shown)],
                    [30 + 2 * plan, [10.65]],
                );
                assert.equal(chargedFor(tenant.account)['bv-dms'], 34.35);
            });

            test(`${step}, the change refused by the store: the month waits on, and is named again`, async (t) => {
                const tenant = await due(t, made);
                tenant.failAt('change', new Error('the store is down'));

                await assert.rejects(act(tenant));
                assert.deepEqual(decemberOfDms(tenant), [], 'December still waits for the move');
                const shown = await act(tenant);

                assert.deepEqual([shown.openPeriods.net, creditShown(shown)], [15, [5.32]]);
                assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
                assert.equal(chargedFor(tenant.account)['bv-dms'], 24.68);
            });

            test(`${step}, the change refused and never made: December costs ${price}, once`, async (t) => {
                const tenant = await due(t, made);
                tenant.failAt('change', new Error('the store is down'));
                await assert.rejects(act(tenant));
                tenant[made.whereItLocks](null);

                await theRunsCome(tenant, at9('2026-12-22'));
                await theRunsCome(tenant, at9('2026-12-23'));

                assert.deepEqual(decemberOfDms(tenant), [
                    ['2026-12-01', 'bundle', 'renewal', price],
                ]);
            });
        }
    });
}

// @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
describe('what a page is told of the add-ons still to pay', () => {
    test('an offer names the days of the amount beside its moments', async (t) => {
        const tenant = await pastTheMonth(t, DMS_IN_THE_NEWER_VERSION);

        const { openPeriods } = await tenant.offer();

        assert.deepEqual(openPeriods, {
            net: 15,
            from: '2026-12-01T00:00:00.000Z',
            fromDays: { from: '2026-12-01', until: '2026-11-30' },
            until: '2027-01-01T00:00:00.000Z',
            untilDays: { from: '2027-01-01', until: '2026-12-31' },
            addOns: ['DMS'],
        });
    });

    test('a change refused names nothing: the subscription ended in between', async (t) => {
        const tenant = await pastTheMonth(t, {
            subscription: {
                canceledAt: utc('2026-11-10'),
                canceledEffectiveAt: utc('2026-12-05'),
            },
        });

        const shown = await tenant.preview('BUSINESS', 'MONTHLY');
        await assert.rejects(tenant.change('BUSINESS', 'MONTHLY'));

        assert.notDeepEqual(shown.blockers, []);
        assert.equal(shown.openPeriods, null);
        assert.deepEqual(decemberOfDms(tenant), []);
    });

    // The period from November was opened at version 3 of the plan, at 52, by a
    // write that froze no contract, and nobody has charged it.
    test('a contract the account lacks is written first, once, and the change is made then', async (t) => {
        const tenant = await pastTheMonth(t, { startedAt: utc('2026-10-01') });
        const { subscription, bookings } = tenant.account;
        const inNovember = { currentPeriodStart: NOVEMBER, currentPeriodEnd: DECEMBER };
        Object.assign(subscription, {
            planVersion: { id: 'pv-standard-3', planId: 'STANDARD' },
            ...inNovember,
        });
        Object.assign(bookings[0], inNovember);

        await assert.rejects(toBusiness()(tenant), refusedAs('SUBSCRIPTION_CHANGED'));
        const shown = await toBusiness()(tenant);

        // 11 of 31 days of the 47 more, less those of the 15 for DMS.
        assert.deepEqual([shown.dueNet, shown.openPeriods], [11.36, null]);
        assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
        assert.equal(chargedFor(tenant.account)['bv-dms'], 39.68);
    });
});

// @requirement SC-CHG-053 — A change made at once names what is still charged for the time before
// @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
describe('the early switch to a replacement, beside whatever happens at that moment', () => {
    const switchesEarly = (tenant) => tenant.switchesEarly('pv-standard-5');
    /** That tenant, told of the retirement on STANDARD's version. */
    const told = (t, options = {}) => pastTheMonth(t, options, { earlier: EARLY.earlier });

    test('the card names the days of the amount beside its moments, and none of it is in the rest', async (t) => {
        const tenant = await told(t);

        const { openPeriods, dueNet, creditToAccountNet } = await tenant.cardOfTheRetirement();

        assert.deepEqual([dueNet, creditToAccountNet], [0, 5.32]);
        assert.deepEqual(openPeriods, {
            net: 15,
            from: '2026-12-01T00:00:00.000Z',
            fromDays: { from: '2026-12-01', until: '2026-11-30' },
            until: '2027-01-01T00:00:00.000Z',
            untilDays: { from: '2027-01-01', until: '2026-12-31' },
            addOns: ['DMS'],
        });
        assert.deepEqual(decemberOfDms(tenant), [], 'the card charges nothing');
    });

    test('a page that showed other add-ons ending is refused with the amount in the terms, and nothing is charged', async (t) => {
        const tenant = await told(t);
        const card = await tenant.cardOfTheRetirement();

        await assert.rejects(tenant.switchesEarly('pv-standard-5', []), (error) => {
            const { code, terms } = error.getResponse();
            assert.equal(code, 'RETIREMENT_SWITCH_CHANGED');
            assert.deepEqual(terms.openPeriods, card.openPeriods);
            return true;
        });

        assert.deepEqual(decemberOfDms(tenant), []);
    });

    test('refused as its contract is composed: nothing of the add-on is charged yet', async (t) => {
        const tenant = await told(t);
        const before = await tenant.stands();
        tenant.beforeItComposes(() => {
            throw new Error('no subscriber to name');
        });

        await assert.rejects(switchesEarly(tenant));

        assert.deepEqual(await tenant.stands(), before);
    });

    test('a second click finds nothing to switch, and charges nothing more', async (t) => {
        const tenant = await told(t);
        await switchesEarly(tenant);
        const before = await tenant.stands();

        await assert.rejects(switchesEarly(tenant), refusedAs('RETIREMENT_SWITCH_NOT_PENDING'));

        assert.deepEqual(await tenant.stands(), before);
        assert.equal(chargedFor(tenant.account)['bv-dms'], 24.68);
    });

    test('a billing run right before it and right after it: the same amounts', async (t) => {
        const tenant = await told(t);

        await tenant.account.charge(NOW);
        const shown = await tenant.cardOfTheRetirement();
        await switchesEarly(tenant);
        await tenant.account.charge(new Date(NOW.getTime() + 5));

        assert.equal(shown.openPeriods.net, 15);
        assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
        assert.equal(chargedFor(tenant.account)['bv-dms'], 24.68);
    });

    test('in a trial there is no card and no switch, and nothing is charged', async (t) => {
        const tenant = await told(t, {
            charged: false,
            subscription: { status: 'TRIAL', trialEndsAt: JANUARY },
        });

        assert.equal(await tenant.cardOfTheRetirement(), null);
        await assert.rejects(switchesEarly(tenant), refusedAs('RETIREMENT_SWITCH_IN_TRIAL'));

        assert.deepEqual(tenant.account.entries(), []);
    });

    // The period from November was opened at version 3 of the plan, at 52, by a
    // write that froze no contract, and nobody has charged it.
    test('a contract the account lacks is written first, once, and the switch is made then', async (t) => {
        const tenant = await pastTheMonth(t, { startedAt: utc('2026-10-01') });
        const { subscription, bookings } = tenant.account;
        const inNovember = { currentPeriodStart: NOVEMBER, currentPeriodEnd: DECEMBER };
        Object.assign(subscription, {
            planVersion: { id: 'pv-standard-3', planId: 'STANDARD' },
            ...inNovember,
        });
        Object.assign(bookings[0], inNovember);
        await tenant.tellsOfTheRetirement('pv-standard-3', 'pv-standard-5', RETIRED_FROM);

        await assert.rejects(switchesEarly(tenant), refusedAs('SUBSCRIPTION_CHANGED'));
        assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
        const shown = await tenant.cardOfTheRetirement();
        await switchesEarly(tenant);

        assert.deepEqual([shown.openPeriods, shown.creditToAccountNet], [null, 5.32]);
        assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
        assert.equal(chargedFor(tenant.account)['bv-dms'], 39.68);
    });
});
