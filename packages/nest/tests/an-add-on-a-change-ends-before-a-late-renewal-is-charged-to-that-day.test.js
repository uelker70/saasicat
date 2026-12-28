// The period of a subscription is over and the application's renewal job has
// not come yet. Whoever moves in the rhythm they are billed in then, to a
// dearer plan or to a dearer version of theirs that includes an add-on they
// pay for, ends that add-on, and no renewal comes any more for its days. So the
// change charges them first, the preview or the offer says what they come to,
// and their unused rest is credited, as where the renewal had come on time. The
// plan, and an add-on that runs on, wait for the renewal as ever.
//
// STANDARD at 49 a month and DMS at 15, both paid to 1 December, to BUSINESS at
// 99 or to version 5 of STANDARD at 52, each of which includes DMS, on
// 21 December at nine in the morning: 11 of 31 days are left. Every amount is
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
import { ADD_ONS } from './helpers/covered-add-ons.js';
import { chargedFor } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const JANUARY = utc('2027-01-01');
const FEBRUARY = utc('2027-02-01');
const at9 = (day) => new Date(`${day}T09:00:00.000Z`);
const NOW = at9('2026-12-21');

const { dms: DMS, calendar: CALENDAR, storage: STORAGE } = ADD_ONS;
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
];

/** `account.entries()` in one order, whichever of two entries of one moment was written first. */
const entriesOf = (account) => account.entries().map(String).sort();

// @requirement SC-CHG-046 — A change made at once names what is still charged for the time before
// @requirement SC-CHG-020 — An immediate upgrade in the same rhythm runs inside the period already paid
// @requirement SC-PRIC-151 — Every period of a subscription is charged, at the price in force when it starts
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
 * Both ways of ending DMS within the period that runs: what is left to pay beside
 * its 15 (`due`), and what that is where no account credits its rest.
 */
const WAYS = [
    { way: 'an upgrade', act: toBusiness(), due: 12.42, withoutAccount: 17.74, options: {} },
    {
        way: 'a newer version of the plan',
        act: toTheNewerVersion,
        due: -4.26,
        withoutAccount: 1.06,
        options: DMS_IN_THE_NEWER_VERSION,
    },
];
/** The tenant on 21 December, its month over and no renewal come. */
async function pastTheMonth(t, options = {}, now = NOW) {
    const tenant = await aTenantChangingItsPlan(t, { heals: true, addOns: [DMS], ...options });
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

// @requirement SC-CHG-046 — A change made at once names what is still charged for the time before
// @requirement SC-PRIC-148 — A change that opens a billing window first charges what came before it
// @requirement SC-PRIC-151 — Every period of a subscription is charged, at the price in force when it starts
for (const { way, act, due, withoutAccount, options } of WAYS) {
    describe(`${way} that ends an add-on once its period is over`, () => {
        test('charges the add-on itself and leaves the plan to the renewal', async (t) => {
            const tenant = await pastTheMonth(t, options);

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
                { cycle: 'MONTHLY', now: NOW, options: { addOns: [DMS], ...options } },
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
            const tenant = await pastTheMonth(t, options);
            tenant.failAt('change', new Error('the store is down'));

            await assert.rejects(act(tenant));
            assert.equal(tenant.account.bookings[0].canceledAt, null);
            assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
            await tenant.account.renew(NOW);

            assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
            assert.equal(owedOf(tenant.account), 128);
        });

        test('made again after that: nothing is named any more, and it costs the same', async (t) => {
            const tenant = await pastTheMonth(t, options);
            tenant.failAt('change', new Error('the store is down'));
            await assert.rejects(act(tenant));

            const shown = await act(tenant);
            await tenant.account.renew(NOW);

            assert.equal(shown.openPeriods, null);
            assert.equal(shown.dueNet - shown.creditToAccountNet, due);
            assert.deepEqual(decemberOfDms(tenant), CHARGED_ONCE);
        });

        test('a renewal that comes while it is decided: refused as changed, the month charged once, and made then', async (t) => {
            const tenant = await pastTheMonth(t, options);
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
            const tenant = await pastTheMonth(t, options);
            const { ledger } = tenant.account;
            t.mock.method(ledger, 'recordCharges', async () => {
                throw new Error('the ledger is down');
            });
            const before = await tenant.stands();

            await assert.rejects(act(tenant), /the ledger is down/);

            assert.deepEqual(await tenant.stands(), before);
        });

        test('in a trial nothing is named and nothing charged: the add-on ends', async (t) => {
            const tenant = await pastTheMonth(t, {
                ...options,
                charged: false,
                subscription: { status: 'TRIAL', trialEndsAt: JANUARY },
            });

            const shown = await act(tenant);

            assert.deepEqual([shown.openPeriods, shown.creditToAccountNet], [null, 0]);
            assert.deepEqual(tenant.account.entries(), []);
            assert.equal(tenant.account.bookings[0].canceledEffectiveAt.getTime(), NOW.getTime());
        });

        test('an installation that keeps no account names nothing and credits nothing', async (t) => {
            const tenant = await pastTheMonth(t, { ...options, keepsAnAccount: false });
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
                const tenant = await pastTheMonth(
                    t,
                    {
                        ...options,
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

// @requirement SC-CHG-046 — A change made at once names what is still charged for the time before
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
