// The period of a subscription is over and the application's renewal job has
// not come yet. A tenant who cancels then, the subscription or one add-on,
// leaves on the day they would leave had the job come on time, owes the same
// notice and pays the same. Every case is lived twice, with the job before the
// cancellation and after it, and once more with the job only after the end. On
// the day the period ended, and until the job opens the next, the tenant still
// leaves with the one that ended.
//
// STANDARD costs 49 a month or 490 a year, Warehouse 5 a month beside it. The
// routes, the projections and the account are the platform's own
// (`helpers/a-change-through-its-routes.js`).

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { computeNextPeriod, decideCancellationFor } from '../dist/billing/index.js';
import { WAREHOUSE } from './helpers/a-change-composed-ahead.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { utc } from './helpers/charge-journal.js';
import { SOLD, chargedFor } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const JANUARY = utc('2027-01-01');
const THE_TENTH = utc('2026-12-10');
const at = (iso) => new Date(iso);
const DAY = 86_400_000;

/**
 * When the job comes: before the cancellation, right after it, or not until a
 * day after it has taken effect, whatever the renewal wrote before.
 */
const ORDERS = {
    'the renewal first': { before: true, after: true },
    'the renewal after it': { before: false, after: true },
    'the renewal only once it has taken effect': { before: false, after: false },
};

const ordersWhere = (picked) =>
    Object.fromEntries(Object.entries(ORDERS).filter(([, order]) => picked(order)));
const THE_RENEWAL_FIRST = ordersWhere(({ before }) => before);
const THE_RENEWAL_LATER = ordersWhere(({ before }) => !before);

/** The tenant on STANDARD since 1 November, who does `act` at `now`, met by the job in `order`. */
async function leaving(t, { now = THE_TENTH, act, ends, ...options }, order) {
    const tenant = await aTenantChangingItsPlan(t, {
        startedAt: NOVEMBER,
        onSale: SOLD,
        heals: true,
        noticeDays: 0,
        ...options,
    });
    const { account } = tenant;
    tenant.at(now);
    if (order.before) await account.renew(now);
    const landed = await act(tenant);
    if (order.after) await account.renew(now);
    // Every period begins on the first: the job comes on each until the end,
    // unless it stood still, and on the day after the end in any case.
    const last = new Date(ends.getTime() + DAY);
    if (order.after) {
        for (
            let day = new Date(now.getTime() + DAY);
            day < last;
            day = new Date(day.getTime() + DAY)
        ) {
            tenant.at(day);
            await account.renew(day);
        }
    }
    tenant.at(last);
    await account.renew(last);
    return { landed, account };
}

/** Cancels the subscription for the day its page shows, and answers the day it ends. */
const cancelling = async (tenant) => {
    const shown = await tenant.wouldCancelTo();
    const { canceledEffectiveAt } = await tenant.cancels(shown.toISOString());
    assert.deepEqual(canceledEffectiveAt, shown);
    return canceledEffectiveAt;
};

/** A booking from before add-ons had periods: billed with the plan, as `Object.assign` writes it. */
const WITHOUT_A_PERIOD = { billingCycle: null, currentPeriodStart: null, currentPeriodEnd: null };

/** Cancels the add-on for the day its page shows, and answers the day it ends. */
const endingTheAddOn = async (tenant) => {
    const { effectiveAt } = await tenant.previewOfEnding(WAREHOUSE);
    await tenant.endsAddOn(WAREHOUSE, effectiveAt.toISOString());
    const { canceledEffectiveAt } = tenant.account.bookings[0];
    assert.deepEqual(canceledEffectiveAt, new Date(effectiveAt));
    return canceledEffectiveAt;
};

// @requirement SC-CANC-044 — A cancellation declared before a late renewal lands where it would after one on time
// @requirement SC-CANC-005 — There is no notice period until an installation names one
describe('a subscription cancelled before a late renewal', () => {
    const FOURTEEN_DAYS = { noticeDays: 14 };
    const THIRTY_DAYS = { noticeDays: 30 };
    const A_YEAR = { cycle: 'YEARLY' };
    const AT_TWO = { startedAt: at('2026-11-01T14:00:00.000Z') };

    for (const [when, given, ends, plan, orders = ORDERS] of [
        ['a day before the month ends', { now: utc('2026-11-30') }, DECEMBER, 49],
        [
            'a millisecond before the month ends',
            { now: at('2026-11-30T23:59:59.999Z') },
            DECEMBER,
            49,
        ],
        ['as the month ends', { now: DECEMBER }, JANUARY, 98],
        ['a day after the month ended', { now: utc('2026-12-02') }, JANUARY, 98],
        ['nine days after the month ended', {}, JANUARY, 98],
        ['two whole months later', { now: utc('2027-02-10') }, utc('2027-03-01'), 4 * 49],
        [
            'nine days after the year ended',
            { ...A_YEAR, now: utc('2027-11-10') },
            utc('2028-11-01'),
            980,
        ],
        [
            'with fourteen days of notice, on the last day in time',
            { ...FOURTEEN_DAYS, now: at('2026-12-17T23:59:59.999Z') },
            JANUARY,
            98,
        ],
        [
            'with fourteen days of notice, a day late',
            { ...FOURTEEN_DAYS, now: utc('2026-12-18') },
            utc('2027-02-01'),
            3 * 49,
        ],
        [
            'with thirty days of notice in a month of 31, which are over by then',
            THIRTY_DAYS,
            utc('2027-02-01'),
            3 * 49,
        ],
        [
            'with thirty days of notice in the second year, owed to its end',
            { ...A_YEAR, ...THIRTY_DAYS, now: utc('2027-11-10') },
            utc('2028-11-01'),
            980,
        ],
        [
            'under a commitment that runs longer',
            { subscription: { minimumTermUntil: utc('2027-03-01') } },
            utc('2027-03-01'),
            4 * 49,
            THE_RENEWAL_LATER,
        ],
        [
            'under a commitment that ran longer until the renewal wrote its own',
            { subscription: { minimumTermUntil: utc('2027-03-01') } },
            JANUARY,
            98,
            THE_RENEWAL_FIRST,
        ],
        [
            'under a commitment that ended with the month',
            { subscription: { minimumTermUntil: DECEMBER } },
            JANUARY,
            98,
        ],
        // A renewal that came on the day itself has opened the next period, which
        // then runs and counts.
        [
            'on the day its month ends at two in the afternoon, in the morning',
            { ...AT_TWO, now: at('2026-12-01T10:00:00.000Z') },
            at('2026-12-01T14:00:00.000Z'),
            49,
        ],
        [
            'on the day its month ended at two in the afternoon, an hour later',
            { ...AT_TWO, now: at('2026-12-01T15:00:00.000Z') },
            at('2027-01-01T14:00:00.000Z'),
            98,
            THE_RENEWAL_FIRST,
        ],
        [
            'on the day its year ended at two in the afternoon, an hour later',
            { ...AT_TWO, ...A_YEAR, now: at('2027-11-01T15:00:00.000Z') },
            at('2028-11-01T14:00:00.000Z'),
            980,
            THE_RENEWAL_FIRST,
        ],
    ]) {
        for (const [name, order] of Object.entries(orders)) {
            test(`${when}, ${name}: ends on ${ends.toISOString().slice(0, 10)}, ${plan}`, async (t) => {
                const life = { ...given, act: cancelling, ends };
                const { landed, account } = await leaving(t, life, order);

                assert.deepEqual(landed, ends);
                assert.deepEqual(chargedFor(account), { plan });
            });
        }
    }

    for (const [name, order] of Object.entries(ORDERS)) {
        test(`with an add-on beside it, ${name}: both pay the month that runs, once`, async (t) => {
            const life = { act: cancelling, ends: JANUARY, addOns: [WAREHOUSE] };
            const { landed, account } = await leaving(t, life, order);

            assert.deepEqual(landed, JANUARY);
            assert.deepEqual(chargedFor(account), { plan: 98, 'bv-warehouse': 10 });
        });
    }
});

// @requirement SC-CANC-044 — A cancellation declared before a late renewal lands where it would after one on time
// @requirement SC-CANC-045 — Where nothing is left to run, the cancellation lands now, not on a day gone by
describe('cancelled an hour after the date of a change asked for in between', () => {
    const THE_CHANGE_IS_DUE = at('2027-01-01T14:00:00.000Z');
    const AN_HOUR_LATER = at('2027-01-01T15:00:00.000Z');
    const THE_NIGHT_AFTER = at('2027-01-02T03:00:00.000Z');

    for (const [what, options, [plan, cycle], charged] of [
        ['BUSINESS to STANDARD', { planVersionId: 'pv-business' }, ['STANDARD'], { plan: 198 }],
        [
            'STANDARD by the month to the year, an add-on beside it',
            { addOns: [WAREHOUSE] },
            ['STANDARD', 'YEARLY'],
            { plan: 98, 'bv-warehouse': 10 },
        ],
    ]) {
        for (const [when, renewedOn] of [
            ['the renewal on time', utc('2026-12-02')],
            ['the renewal after the change was asked for', utc('2026-12-11')],
            ['the renewal only once it has ended', null],
        ]) {
            test(`${what}, ${when}: ends on that date, December paid once`, async (t) => {
                const tenant = await aTenantChangingItsPlan(t, {
                    startedAt: at('2026-11-01T14:00:00.000Z'),
                    onSale: SOLD,
                    heals: true,
                    noticeDays: 0,
                    ...options,
                });
                const { account } = tenant;
                const renews = async (now) => {
                    tenant.at(now);
                    await account.renew(now);
                };
                if (renewedOn && renewedOn < THE_TENTH) await renews(renewedOn);
                tenant.at(THE_TENTH);
                const { pendingEffectiveAt } = await tenant.change(plan, cycle);
                assert.deepEqual(pendingEffectiveAt, THE_CHANGE_IS_DUE);
                if (renewedOn && renewedOn > THE_TENTH) await renews(renewedOn);

                tenant.at(AN_HOUR_LATER);
                assert.deepEqual(await cancelling(tenant), THE_CHANGE_IS_DUE);
                for (const night of [THE_NIGHT_AFTER, utc('2027-01-20')]) {
                    await renews(night);
                    await tenant.run(night);
                }

                assert.deepEqual(tenant.changesWritten, []);
                assert.deepEqual(chargedFor(account), charged);
            });
        }
    }
});

// @requirement SC-CANC-044 — A cancellation declared before a late renewal lands where it would after one on time
// @requirement SC-BUN-103 — An add-on can be cancelled at any time and ends with the period it is in
describe('an add-on cancelled before a late renewal', () => {
    for (const [when, given, ends, addOn, plan] of [
        [
            'a millisecond before its month ends',
            { now: at('2026-11-30T23:59:59.999Z') },
            DECEMBER,
            5,
            98,
        ],
        ['as its month ends', { now: DECEMBER }, JANUARY, 10, 3 * 49],
        ['nine days after its month ended', {}, JANUARY, 10, 3 * 49],
        ['two whole months later', { now: utc('2027-02-10') }, utc('2027-03-01'), 20, 5 * 49],
        ['beside a plan paid by the year', { cycle: 'YEARLY' }, JANUARY, 10, 490],
    ]) {
        for (const [name, order] of Object.entries(ORDERS)) {
            test(`${when}, ${name}: ends on ${ends.toISOString().slice(0, 10)}, ${addOn}`, async (t) => {
                const life = { ...given, act: endingTheAddOn, ends, addOns: [WAREHOUSE] };
                const { landed, account } = await leaving(t, life, order);

                assert.deepEqual(landed, ends);
                assert.deepEqual(chargedFor(account), { plan, 'bv-warehouse': addOn });
            });
        }
    }

    test('one that records no period of its own ends with the plan’s that runs', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, {
            startedAt: NOVEMBER,
            onSale: SOLD,
            addOns: [WAREHOUSE],
        });
        Object.assign(tenant.account.bookings[0], WITHOUT_A_PERIOD);
        tenant.at(THE_TENTH);

        assert.deepEqual(await endingTheAddOn(tenant), JANUARY);
    });

    test('and with the day the renewal counts from, where the row records no billing day', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, {
            startedAt: utc('2027-01-31'),
            onSale: SOLD,
            addOns: [WAREHOUSE],
        });
        const { subscription, bookings } = tenant.account;
        assert.deepEqual(subscription.currentPeriodEnd, utc('2027-02-28'), 'premise');
        subscription.billingAnchorDay = null;
        Object.assign(bookings[0], WITHOUT_A_PERIOD);
        const inMarch = utc('2027-03-05');
        tenant.at(inMarch);

        const endsOn = await endingTheAddOn(tenant);

        assert.deepEqual(endsOn, utc('2027-03-28'));
        assert.deepEqual(computeNextPeriod(subscription, inMarch).currentPeriodEnd, endsOn);
    });
});

/** A period from 14:00 on 1 November in Berlin, where the days are counted. */
const IN_BERLIN = {
    startedAt: at('2026-11-01T13:00:00.000Z'),
    onSale: SOLD,
    heals: true,
    noticeDays: 0,
    timeZone: 'Europe/Berlin',
    subscription: { billingAnchorDay: 1, billingTimeZone: 'Europe/Berlin' },
};
const inBerlin = ({ subscription, ...options } = {}) => ({
    ...IN_BERLIN,
    ...options,
    subscription: { ...IN_BERLIN.subscription, ...subscription },
});
const DECEMBER_AT_TWO = at('2026-12-01T13:00:00.000Z');
const JANUARY_AT_TWO = at('2027-01-01T13:00:00.000Z');
const BY_THE_YEAR = { cycle: 'YEARLY' };
const THE_YEARS_END = at('2027-11-01T13:00:00.000Z');

/** The add-on booked in `rhythm`, null for the plan's, over the window its plan has. */
const bookedIn = (rhythm, options = {}) => ({
    ...options,
    prepare: ({ bookings, subscription }) =>
        Object.assign(bookings[0], {
            billingCycle: rhythm,
            currentPeriodStart: subscription.currentPeriodStart,
            currentPeriodEnd: subscription.currentPeriodEnd,
        }),
});

/** What comes after the cancellation, of the job and of the deletion. */
const AFTERWARDS = {
    async 'the renewal every night from then on'({ tenant, now, until }) {
        const night = new Date(now);
        night.setUTCHours(26, 0, 0, 0);
        for (; night <= until; night.setTime(night.getTime() + DAY)) {
            tenant.at(new Date(night));
            await tenant.account.renew(new Date(night));
        }
    },
    async 'the renewal only weeks later'({ tenant, until }) {
        tenant.at(until);
        await tenant.account.renew(until);
    },
    async 'no renewal, and then the deletion'({ tenant, until }) {
        tenant.at(until);
        await tenant.account.service.recordChargesBeforeErasing('t1', until);
    },
};

// @requirement SC-CANC-035 — The last day to cancel counts in full
// @requirement SC-CANC-044 — A cancellation declared before a late renewal lands where it would after one on time
// @requirement SC-CANC-045 — Where nothing is left to run, the cancellation lands now, not on a day gone by
describe('a subscription cancelled on the last day of a period no renewal has followed', () => {
    const A_COMMITMENT = (until) => ({ subscription: { minimumTermUntil: until } });

    for (const [what, options, now, ends, plan] of [
        ['at 13:59', {}, '2026-12-01T12:59:00.000Z', DECEMBER_AT_TWO, 49],
        ['at 15:00', {}, '2026-12-01T14:00:00.000Z', DECEMBER_AT_TWO, 49],
        ['at its last moment', {}, '2026-12-01T22:59:59.999Z', DECEMBER_AT_TWO, 49],
        ['on the next day', {}, '2026-12-01T23:00:00.000Z', JANUARY_AT_TWO, 98],
        ['a year, at 13:59', BY_THE_YEAR, '2027-11-01T12:59:00.000Z', THE_YEARS_END, 490],
        ['a year, at 15:00', BY_THE_YEAR, '2027-11-01T14:00:00.000Z', THE_YEARS_END, 490],
        ['a year, at its last moment', BY_THE_YEAR, '2027-11-01T22:59:59.999Z', THE_YEARS_END, 490],
        [
            'a year, on the next day',
            BY_THE_YEAR,
            '2027-11-01T23:00:00.000Z',
            at('2028-11-01T13:00:00.000Z'),
            980,
        ],
        ['a month skipped, at 15:00', {}, '2027-01-01T14:00:00.000Z', JANUARY_AT_TWO, 98],
        [
            'a month skipped, on the next day',
            {},
            '2027-01-01T23:00:00.000Z',
            at('2027-02-01T13:00:00.000Z'),
            3 * 49,
        ],
        [
            'that ended at midnight, the moment before',
            { startedAt: at('2026-10-31T23:00:00.000Z') },
            '2026-11-30T22:59:59.999Z',
            at('2026-11-30T23:00:00.000Z'),
            49,
        ],
        [
            'that ended at midnight, from then on',
            { startedAt: at('2026-10-31T23:00:00.000Z') },
            '2026-11-30T23:00:00.000Z',
            at('2026-12-31T23:00:00.000Z'),
            98,
        ],
        [
            'under a commitment that ended with it',
            A_COMMITMENT(DECEMBER_AT_TWO),
            '2026-12-01T14:00:00.000Z',
            DECEMBER_AT_TWO,
            49,
        ],
        [
            'under a commitment that runs on',
            A_COMMITMENT(at('2027-03-01T13:00:00.000Z')),
            '2026-12-01T14:00:00.000Z',
            at('2027-03-01T13:00:00.000Z'),
            4 * 49,
        ],
        [
            'with fourteen days of notice',
            { noticeDays: 14 },
            '2026-12-01T14:00:00.000Z',
            JANUARY_AT_TWO,
            98,
        ],
    ]) {
        for (const [after, happens] of Object.entries(AFTERWARDS)) {
            test(`${what}, ${after}: ${ends.toISOString().slice(0, 10)}, ${plan}`, async (t) => {
                const tenant = await aTenantChangingItsPlan(t, inBerlin(options));
                tenant.at(at(now));

                assert.deepEqual(await cancelling(tenant), ends);
                const until = new Date(ends.getTime() + 40 * DAY);
                await happens({ tenant, now: at(now), until });

                assert.deepEqual(chargedFor(tenant.account), { plan });
            });
        }
    }

    test('after a downgrade asked for that same afternoon: the period that ended, and the change is never made', async (t) => {
        const tenant = await aTenantChangingItsPlan(
            t,
            inBerlin({ planVersionId: 'pv-business', agreedNotice: { monthly: 0, yearly: 0 } }),
        );
        tenant.at(at('2026-12-01T14:00:00.000Z'));
        const { pendingEffectiveAt } = await tenant.change('STANDARD');
        assert.deepEqual(pendingEffectiveAt, JANUARY_AT_TWO, 'premise');

        tenant.at(at('2026-12-01T15:00:00.000Z'));
        assert.deepEqual(await cancelling(tenant), DECEMBER_AT_TWO);
        const later = utc('2027-01-20');
        await tenant.run(later);
        await tenant.account.renew(later);

        assert.deepEqual(tenant.changesWritten, []);
        assert.deepEqual(chargedFor(tenant.account), { plan: 99 });
    });

    // An add-on booked after the period ended is charged at once, for a period of
    // its own: the subscription cannot have been over before it. Nothing of an
    // upgrade is charged before the period it is made in opens.
    const books = (tenant) => tenant.booksPastWhatIsDue(WAREHOUSE);
    const AN_HOUR_AFTER = (end) => new Date(end.getTime() + 3_600_000);
    const HALF_AN_HOUR_AFTER = (end) => new Date(end.getTime() + 1_800_000);
    for (const { what, options, ended = DECEMBER_AT_TWO, does = books, ends, charged } of [
        {
            what: 'an add-on was booked',
            ends: AN_HOUR_AFTER(DECEMBER_AT_TWO),
            charged: { plan: 49, 'bv-warehouse': 5 },
        },
        {
            what: 'an add-on was booked beside a year',
            options: BY_THE_YEAR,
            ended: THE_YEARS_END,
            ends: AN_HOUR_AFTER(THE_YEARS_END),
            charged: { plan: 490, 'bv-warehouse': 5 },
        },
        {
            // December stays uncharged, as before any end made at once.
            what: 'an add-on was booked, a month skipped',
            ended: JANUARY_AT_TWO,
            ends: AN_HOUR_AFTER(JANUARY_AT_TWO),
            charged: { plan: 49, 'bv-warehouse': 5 },
        },
        {
            // Landing later would make the change and buy its year.
            what: 'an add-on was booked while a change into the year was due',
            does: async (tenant) => {
                tenant.schedule({
                    plan: 'STANDARD',
                    cycle: 'YEARLY',
                    names: 'pv-standard',
                    at: DECEMBER_AT_TWO,
                });
                await books(tenant);
            },
            ends: DECEMBER_AT_TWO,
            charged: { plan: 49 },
        },
        {
            what: 'the plan was upgraded',
            does: (tenant) => tenant.change('BUSINESS'),
            ends: DECEMBER_AT_TWO,
            charged: { plan: 49 },
        },
    ]) {
        test(`${what} since the period ended: ${ends.toISOString()}, ${JSON.stringify(charged)}`, async (t) => {
            const tenant = await aTenantChangingItsPlan(
                t,
                inBerlin({ ...options, agreedNotice: { monthly: 0, yearly: 0 } }),
            );
            tenant.at(HALF_AN_HOUR_AFTER(ended));
            await does(tenant);
            tenant.at(AN_HOUR_AFTER(ended));

            assert.deepEqual(await cancelling(tenant), ends);
            const later = new Date(ended.getTime() + 40 * DAY);
            await tenant.run(later);
            await tenant.account.renew(later);

            assert.deepEqual(chargedFor(tenant.account), charged);
            const [last] = [...tenant.account.contracts.byId.values()].slice(-1);
            assert.deepEqual(last.effectiveUntil > last.effectiveFrom, ends > ended);
        });
    }
});

// @requirement SC-BUN-103 — An add-on can be cancelled at any time and ends with the period it is in
// @requirement SC-CANC-044 — A cancellation declared before a late renewal lands where it would after one on time
describe('an add-on cancelled on the last day of a period no renewal has followed', () => {
    const ITS_OWN_MONTH = bookedIn('MONTHLY');
    const ITS_OWN_YEAR = bookedIn('YEARLY', BY_THE_YEAR);
    const IN_STEP = bookedIn(null);
    const IN_STEP_BY_THE_YEAR = bookedIn(null, BY_THE_YEAR);
    const committedTo =
        (until) =>
        ({ bookings }) =>
            Object.assign(bookings[0], { minimumTermEndsAt: until });

    for (const [what, options, now, ends] of [
        ['its own month, at 13:59', ITS_OWN_MONTH, '2026-12-01T12:59:00.000Z', DECEMBER_AT_TWO],
        ['its own month, at 15:00', ITS_OWN_MONTH, '2026-12-01T14:00:00.000Z', DECEMBER_AT_TWO],
        [
            'its own month, at its last moment',
            ITS_OWN_MONTH,
            '2026-12-01T22:59:59.999Z',
            DECEMBER_AT_TWO,
        ],
        [
            'its own month, on the next day',
            ITS_OWN_MONTH,
            '2026-12-01T23:00:00.000Z',
            JANUARY_AT_TWO,
        ],
        [
            'its own month, one skipped, at 15:00',
            ITS_OWN_MONTH,
            '2027-01-01T14:00:00.000Z',
            JANUARY_AT_TWO,
        ],
        ['its own year, at 15:00', ITS_OWN_YEAR, '2027-11-01T14:00:00.000Z', THE_YEARS_END],
        [
            'its own year, on the next day',
            ITS_OWN_YEAR,
            '2027-11-01T23:00:00.000Z',
            at('2028-11-01T13:00:00.000Z'),
        ],
        ['the plan’s month, at 15:00', IN_STEP, '2026-12-01T14:00:00.000Z', DECEMBER_AT_TWO],
        ['the plan’s month, on the next day', IN_STEP, '2026-12-01T23:00:00.000Z', JANUARY_AT_TWO],
        [
            'the plan’s month, one skipped, at 15:00',
            IN_STEP,
            '2027-01-01T14:00:00.000Z',
            JANUARY_AT_TWO,
        ],
        [
            'the plan’s year, at 15:00',
            IN_STEP_BY_THE_YEAR,
            '2027-11-01T14:00:00.000Z',
            THE_YEARS_END,
        ],
        [
            'under a minimum term that ended with it',
            { prepare: committedTo(DECEMBER_AT_TWO) },
            '2026-12-01T14:00:00.000Z',
            DECEMBER_AT_TWO,
        ],
        [
            'under a minimum term into the next month',
            { prepare: committedTo(at('2026-12-10T13:00:00.000Z')) },
            '2026-12-01T14:00:00.000Z',
            JANUARY_AT_TWO,
        ],
    ]) {
        for (const [after, happens] of Object.entries(AFTERWARDS)) {
            test(`${what}, ${after}: ${ends.toISOString().slice(0, 10)}`, async (t) => {
                const tenant = await aTenantChangingItsPlan(
                    t,
                    inBerlin({ ...options, addOns: [WAREHOUSE], charged: false }),
                );
                const { account } = tenant;
                await account.charge(IN_BERLIN.startedAt);
                tenant.at(at(now));

                assert.deepEqual(await endingTheAddOn(tenant), ends);
                const until = new Date(ends.getTime() + 40 * DAY);
                await happens({ tenant, now: at(now), until });

                // Charged up to its end without a gap, and never past it.
                const charged = account.ledger.rows
                    .filter(({ source }) => source === 'bundle')
                    .map(({ periodStart, periodEnd }) => [periodStart, periodEnd]);
                assert.deepEqual(charged[0][0], IN_BERLIN.startedAt);
                assert.deepEqual(charged.at(-1)[1], ends);
                for (const [nth, [start]] of charged.slice(1).entries()) {
                    assert.deepEqual(start, charged[nth][1]);
                }
            });
        }
    }

    for (const [when, now, ends] of [
        ['at 15:00', '2026-12-01T14:00:00.000Z', DECEMBER_AT_TWO],
        ['on the next day', '2026-12-01T23:00:00.000Z', JANUARY_AT_TWO],
        ['a month skipped, at 15:00', '2027-01-01T14:00:00.000Z', JANUARY_AT_TWO],
    ]) {
        test(`one without a period of its own, ${when}: with the plan’s, ${ends.toISOString().slice(0, 10)}`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t, inBerlin({ addOns: [WAREHOUSE] }));
            Object.assign(tenant.account.bookings[0], WITHOUT_A_PERIOD);
            tenant.at(at(now));

            assert.deepEqual(await endingTheAddOn(tenant), ends);
        });
    }

    test('whose next month a renewal opened that same afternoon ends with that one', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, inBerlin({ addOns: [WAREHOUSE] }));
        await tenant.account.renew(at('2026-12-01T13:30:00.000Z'));
        tenant.at(at('2026-12-01T14:00:00.000Z'));

        assert.deepEqual(await endingTheAddOn(tenant), JANUARY_AT_TWO);
    });

    for (const [name, cancels] of [
        ['with the subscription', cancelling],
        [
            'by itself, the subscription after it',
            async (tenant) => {
                assert.deepEqual(await endingTheAddOn(tenant), DECEMBER_AT_TWO);
                return cancelling(tenant);
            },
        ],
    ]) {
        test(`${name}: neither pays for the month after`, async (t) => {
            const tenant = await aTenantChangingItsPlan(t, inBerlin({ addOns: [WAREHOUSE] }));
            tenant.at(at('2026-12-01T14:00:00.000Z'));

            assert.deepEqual(await cancels(tenant), DECEMBER_AT_TWO);
            await tenant.account.renew(utc('2027-01-20'));

            assert.deepEqual(chargedFor(tenant.account), { plan: 49, 'bv-warehouse': 5 });
        });
    }
});

// @requirement SC-BUN-103 — An add-on can be cancelled at any time and ends with the period it is in
// @requirement SC-OPS-016 — A request that loses a race reads what the check says, not a server error
describe('an add-on cancelled on that afternoon while its next month is opened', () => {
    const AT_THREE = at('2026-12-01T14:00:00.000Z');
    const INTO_THE_YEAR = async (tenant) => {
        const { immediate } = await tenant.change('BUSINESS', 'YEARLY');
        assert.equal(immediate, true, 'premise');
    };

    /** The tenant at 15:00, its month over since 14:00 and nothing opened since. */
    async function thatAfternoon(t, booking = {}) {
        const tenant = await aTenantChangingItsPlan(t, inBerlin({ addOns: [WAREHOUSE] }));
        Object.assign(tenant.account.bookings[0], booking);
        tenant.at(AT_THREE);
        return tenant;
    }

    /** What each period of the add-on was charged, by its end. */
    const paidFor = ({ ledger }) =>
        ledger.rows
            .filter(({ source }) => source === 'bundle')
            .map(({ periodEnd, amountNet }) => [periodEnd, Number(amountNet)]);

    /** Asserts that cancelling the add-on is refused with `status` and `code`. */
    const refusedWith = (tenant, status, code) =>
        assert.rejects(tenant.endsAddOn(WAREHOUSE), (error) => {
            assert.deepEqual([error.getStatus(), error.getResponse().code], [status, code]);
            return true;
        });

    for (const [what, meanwhile, booking] of [
        ['a change into a year charges it', INTO_THE_YEAR],
        ['a renewal on time opens it', ({ account }) => account.renew(AT_THREE)],
        [
            'a change opens its first period',
            INTO_THE_YEAR,
            { currentPeriodStart: null, currentPeriodEnd: null },
        ],
    ]) {
        test(`${what}: refused as changed, and asked again it ends with the month paid`, async (t) => {
            const tenant = await thatAfternoon(t, booking);
            const [read] = structuredClone(tenant.account.bookings);
            tenant.beforeAnAddOnEnds(() => meanwhile(tenant));

            await refusedWith(tenant, 409, 'SUBSCRIPTION_CHANGED');

            const [standing] = tenant.account.bookings;
            assert.notDeepEqual(standing.currentPeriodEnd, read.currentPeriodEnd, 'premise');
            assert.deepEqual([standing.canceledAt, standing.canceledEffectiveAt], [null, null]);

            assert.deepEqual(await endingTheAddOn(tenant), JANUARY_AT_TWO);
            await tenant.account.renew(utc('2027-01-20'));
            assert.deepEqual(paidFor(tenant.account), [
                [DECEMBER_AT_TWO, 5],
                [JANUARY_AT_TWO, 5],
            ]);
        });
    }

    test('one without a period of its own, beside a change into a year: ends at 14:00, and December is not charged', async (t) => {
        const tenant = await thatAfternoon(t, WITHOUT_A_PERIOD);
        tenant.beforeAnAddOnEnds(() => INTO_THE_YEAR(tenant));

        assert.deepEqual(await endingTheAddOn(tenant), DECEMBER_AT_TWO);
        await tenant.account.renew(utc('2027-01-20'));
        assert.deepEqual(paidFor(tenant.account), [[DECEMBER_AT_TWO, 5]]);
    });

    test('nothing opens it: ends at 14:00, and that month is the last one paid', async (t) => {
        const tenant = await thatAfternoon(t);
        tenant.beforeAnAddOnEnds(async () => {});

        assert.deepEqual(await endingTheAddOn(tenant), DECEMBER_AT_TWO);
        await tenant.account.renew(utc('2027-01-20'));
        assert.deepEqual(paidFor(tenant.account), [[DECEMBER_AT_TWO, 5]]);
    });

    test('another tab cancels it first: said to be cancelled, on the day that one named', async (t) => {
        const tenant = await thatAfternoon(t);
        tenant.beforeAnAddOnEnds(() => tenant.endsAddOn(WAREHOUSE));

        await refusedWith(tenant, 422, 'SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED');

        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, DECEMBER_AT_TWO);
    });
});

// @requirement SC-BUN-105 — An add-on ends on the day its page showed, or the tenant is asked again
describe('an add-on cancelled from a dialog left open', () => {
    const AT_FIVE_TO_TWO = at('2026-12-01T12:55:00.000Z');
    const AT_THREE = at('2026-12-01T14:00:00.000Z');
    const A_YEAR_ON = at('2027-12-01T13:00:00.000Z');
    const ITS_YEAR_SINCE_LAST_DECEMBER = bookedIn('YEARLY', {
        ...BY_THE_YEAR,
        startedAt: at('2025-12-01T13:00:00.000Z'),
    });

    for (const [what, options, opened, meanwhile, shown, now] of [
        [
            'while another tab changes into a year',
            {},
            AT_THREE,
            (tenant) => tenant.change('BUSINESS', 'YEARLY'),
            DECEMBER_AT_TWO,
            JANUARY_AT_TWO,
        ],
        [
            'while a renewal charges the next month',
            {},
            AT_FIVE_TO_TWO,
            ({ account }) => account.renew(at('2026-12-01T13:00:30.000Z')),
            DECEMBER_AT_TWO,
            JANUARY_AT_TWO,
        ],
        [
            'while a renewal charges the next year',
            ITS_YEAR_SINCE_LAST_DECEMBER,
            AT_FIVE_TO_TWO,
            ({ account }) => account.renew(at('2026-12-01T13:00:30.000Z')),
            DECEMBER_AT_TWO,
            A_YEAR_ON,
        ],
    ]) {
        test(`${what}: refused as changed, and asked again it ends on the day named then`, async (t) => {
            const tenant = await aTenantChangingItsPlan(
                t,
                inBerlin({ ...options, addOns: [WAREHOUSE] }),
            );
            tenant.at(opened);
            const { effectiveAt } = await tenant.previewOfEnding(WAREHOUSE);
            assert.deepEqual(new Date(effectiveAt), shown, 'premise');
            await meanwhile(tenant);
            tenant.at(at('2026-12-01T14:05:00.000Z'));

            await assert.rejects(
                tenant.endsAddOn(WAREHOUSE, effectiveAt.toISOString()),
                (error) => {
                    assert.equal(error.getStatus(), 409);
                    assert.equal(error.getResponse().code, 'SUBSCRIPTION_CHANGED');
                    return true;
                },
            );
            const [standing] = tenant.account.bookings;
            assert.deepEqual([standing.canceledAt, standing.canceledEffectiveAt], [null, null]);

            assert.deepEqual(await endingTheAddOn(tenant), now);
        });
    }

    test('a page that names no day is not compared: it ends with the month a renewal opened', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, inBerlin({ addOns: [WAREHOUSE] }));
        await tenant.account.renew(at('2026-12-01T13:30:00.000Z'));
        tenant.at(AT_THREE);

        await tenant.endsAddOn(WAREHOUSE);

        assert.deepEqual(tenant.account.bookings[0].canceledEffectiveAt, JANUARY_AT_TWO);
    });
});

// @requirement SC-CANC-044 — A cancellation declared before a late renewal lands where it would after one on time
describe('what ends at once in between, as at any other time', () => {
    /** Where a cancellation of that row declared on 10 December lands. */
    const landsAt = (row) =>
        decideCancellationFor(
            {
                status: 'ACTIVE',
                billingCycle: 'MONTHLY',
                currentPeriodEnd: DECEMBER,
                minimumTermUntil: null,
                trialEndsAt: null,
                billingAnchorDay: 1,
                billingTimeZone: null,
                pendingPlan: null,
                pendingBillingCycle: null,
                pendingEffectiveAt: null,
                ...row,
            },
            THE_TENTH,
            0,
            'UTC',
        ).effectiveAt;

    for (const [what, row, expected] of [
        ['a trial that is over', { status: 'TRIAL', trialEndsAt: DECEMBER }, THE_TENTH],
        ['a trial that records no end but a period', { status: 'TRIAL' }, THE_TENTH],
        [
            'a trial that still runs, past the period on its row: at its end',
            { status: 'TRIAL', trialEndsAt: utc('2026-12-20') },
            utc('2026-12-20'),
        ],
        ['a subscription without a period', { currentPeriodEnd: null }, THE_TENTH],
        [
            'one that has ended already',
            { canceledAt: utc('2026-11-20'), canceledEffectiveAt: DECEMBER },
            THE_TENTH,
        ],
        ['for comparison, one whose period is over: at the end of the one that runs', {}, JANUARY],
    ]) {
        test(`${what}`, () => {
            assert.deepEqual(landsAt(row), expected);
        });
    }

    // @requirement SC-PRIC-153 — Every period of a subscription is charged, at the price in force when it starts
    test('one the operator ends under a withdrawal: that moment, and December stays uncharged', async (t) => {
        const tenant = await aTenantChangingItsPlan(t, {
            startedAt: NOVEMBER,
            onSale: SOLD,
            heals: true,
        });
        const { account } = tenant;
        tenant.at(THE_TENTH);
        account.endAtOnce(THE_TENTH);

        await account.renew(JANUARY);

        assert.deepEqual(chargedFor(account), { plan: 49 });
        assert.deepEqual(account.subscription.currentPeriodEnd, DECEMBER);
    });
});
