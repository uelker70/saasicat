// The day a tenant's page names as the last day to cancel counts in full.
//
// A notice period is counted in calendar days in the installation's zone: the
// term's last day less the days of notice is the last day a cancellation is in
// time, at any hour of it. On the next day it is too late, and it lands at the
// first later period end whose own last day to cancel has not passed — the
// same question asked again for that end. In Berlin, a monthly term ending at
// 14:00 on 1 November with thirty days of notice can be left until midnight
// after 2 October; a term ending at midnight before 1 November, until
// midnight after 1 October, though the clocks went back in between.

// @requirement SC-CANC-035 — The last day to cancel counts in full
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { dayInZone, withUsageDays } from '@saasicat/core';

import { decideCancellation, decideCancellationFor } from '../dist/billing/index.js';
import { cancellationsOver, tenantBillingRoutes } from './helpers/tenant-billing-routes.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);
const isoOf = (d) => d.toISOString();

/** A window opened in Berlin and billed on the 1st. */
const ON_THE_FIRST_IN_BERLIN = { timeZone: BERLIN, anchorDay: 1 };

/** A monthly term in Berlin ending at `termEndsAt`, cancelled at `now` with `days` of notice. */
function decide(termEndsAt, now, days, overrides = {}) {
    return decideCancellation({
        now: at(now),
        currentPeriodEnd: at(termEndsAt),
        minimumTermUntil: null,
        billingCycle: 'MONTHLY',
        noticePeriodDays: days,
        timeZone: BERLIN,
        calendar: ON_THE_FIRST_IN_BERLIN,
        windowAChangeOpens: null,
        ...overrides,
    });
}

/** Where a cancellation at each moment lands, as ISO text. */
function landings(termEndsAt, days, moments, overrides) {
    return moments.map((now) => isoOf(decide(termEndsAt, now, days, overrides).effectiveAt));
}

// 14:00 on 1 November and on 1 December, winter time.
const NOV_1_AT_TWO = '2026-11-01T13:00:00.000Z';
const DEC_1_AT_TWO = '2026-12-01T13:00:00.000Z';
// Midnight before 1 November, 1 December, 1 January, winter time.
const NOV_1 = '2026-10-31T23:00:00.000Z';
const DEC_1 = '2026-11-30T23:00:00.000Z';
const JAN_1 = '2026-12-31T23:00:00.000Z';

// @requirement SC-CANC-009 — A missed notice deadline moves the cancellation to the end of the next period
describe('the last day to cancel is in time at any hour', () => {
    test('a term ending at 14:00: the whole of 2 October, and not 3 October', () => {
        assert.deepEqual(
            landings(NOV_1_AT_TWO, 30, [
                '2026-10-01T22:00:00.000Z', // 2 October, 00:00 summer time
                '2026-10-02T13:00:00.000Z', // 15:00, past the hour the term ends at
                '2026-10-02T21:59:59.999Z', // the last moment of 2 October
                '2026-10-02T22:00:00.000Z', // 3 October, 00:00
            ]),
            [NOV_1_AT_TWO, NOV_1_AT_TWO, NOV_1_AT_TWO, DEC_1_AT_TWO],
        );
        const late = decide(NOV_1_AT_TWO, '2026-10-02T22:00:00.000Z', 30);
        assert.equal(late.afterNoticeDeadline, true);
        assert.equal(isoOf(late.noticeDeadline), '2026-10-02T22:00:00.000Z');
    });

    test('a term ending at midnight across the autumn change: the whole of 1 October, and not 2 October', () => {
        assert.deepEqual(
            landings(NOV_1, 30, [
                '2026-10-01T21:59:59.999Z', // the last moment of 1 October, summer time
                '2026-10-01T22:00:00.000Z', // 2 October, 00:00
                '2026-10-02T08:00:00.000Z', // 2 October, 10:00
            ]),
            [NOV_1, DEC_1, DEC_1],
        );
    });

    test('a term ending at midnight across the spring change: the whole of 1 March, and not 2 March', () => {
        // Midnight before 1 April, summer time; the next term ends at midnight
        // before 1 May.
        const APR_1 = '2026-03-31T22:00:00.000Z';
        const MAY_1 = '2026-04-30T22:00:00.000Z';
        assert.deepEqual(
            landings(APR_1, 30, [
                '2026-03-01T22:30:00.000Z', // 1 March, 23:30 winter time
                '2026-03-01T23:00:00.000Z', // 2 March, 00:00
            ]),
            [APR_1, MAY_1],
        );
    });

    test('a day of notice: the day before the term’s last day', () => {
        assert.deepEqual(
            landings(NOV_1, 1, ['2026-10-30T22:59:59.999Z', '2026-10-30T23:00:00.000Z']),
            [NOV_1, DEC_1],
        );
    });

    test('a yearly term into the year before, and a year later when missed', () => {
        assert.deepEqual(
            landings(JAN_1, 14, ['2026-12-17T22:59:59.999Z', '2026-12-17T23:00:00.000Z'], {
                billingCycle: 'YEARLY',
            }),
            [JAN_1, '2027-12-31T23:00:00.000Z'],
        );
    });

    test('a minimum term past the period: the days count back from the commitment', () => {
        assert.deepEqual(
            landings(JAN_1, 30, ['2026-12-01T22:59:59.999Z', '2026-12-01T23:00:00.000Z'], {
                currentPeriodEnd: at(NOV_1),
                minimumTermUntil: at(JAN_1),
            }),
            [JAN_1, '2027-01-31T23:00:00.000Z'],
        );
    });

    test('no notice: in time until the term ends, with no deadline', () => {
        const decision = decide(NOV_1_AT_TWO, '2026-11-01T12:59:59.999Z', 0);
        assert.equal(isoOf(decision.effectiveAt), NOV_1_AT_TWO);
        assert.equal(decision.noticeDeadline, null);
        assert.equal(decision.afterNoticeDeadline, false);
    });
});

// @requirement SC-CANC-010 — A cancellation lands on the first period end that actually serves the notice
describe('a missed day asks the same question of the next end', () => {
    // Forty-five days on a monthly cycle: the last day for 1 November is
    // 16 September, for 1 December 16 October, for 1 January 16 November.
    test('each end is served exactly when its own last day has not passed', () => {
        assert.deepEqual(
            landings(NOV_1, 45, [
                '2026-09-16T21:59:59.999Z',
                '2026-09-16T22:00:00.000Z',
                '2026-10-16T21:59:59.999Z',
                '2026-10-16T22:00:00.000Z',
            ]),
            [NOV_1, DEC_1, DEC_1, JAN_1],
        );
    });

    test('after a change of rhythm scheduled for the term end, in the window it opens', () => {
        // Yearly to monthly at midnight before 1 January: the next end is
        // 1 February, whose last day with thirty days of notice is 1 January.
        const decision = decideCancellationFor(
            {
                status: 'ACTIVE',
                billingCycle: 'YEARLY',
                currentPeriodEnd: at(JAN_1),
                minimumTermUntil: null,
                trialEndsAt: null,
                billingAnchorDay: 1,
                billingTimeZone: BERLIN,
                pendingPlan: 'STANDARD',
                pendingBillingCycle: 'MONTHLY',
                pendingEffectiveAt: at(JAN_1),
            },
            at('2026-12-01T23:00:00.000Z'),
            30,
            BERLIN,
        );
        assert.equal(decision.afterNoticeDeadline, true);
        assert.equal(isoOf(decision.effectiveAt), '2027-01-31T23:00:00.000Z');
    });
});

/** A month on the 1st in Berlin that ended at 14:00 on 1 November, no renewal yet. */
const NOT_RENEWED = {
    status: 'ACTIVE',
    billingCycle: 'MONTHLY',
    currentPeriodEnd: at(NOV_1_AT_TWO),
    minimumTermUntil: null,
    trialEndsAt: null,
    billingAnchorDay: 1,
    billingTimeZone: BERLIN,
    pendingPlan: null,
    pendingBillingCycle: null,
    pendingEffectiveAt: null,
};
/** Where a cancellation of `sub` declared at `now` lands, as ISO text. */
const landingOf = (sub, now, days = 0) =>
    isoOf(decideCancellationFor({ ...NOT_RENEWED, ...sub }, at(now), days, BERLIN).effectiveAt);

// @requirement SC-CANC-005 — There is no notice period until an installation names one
// @requirement SC-CANC-045 — Where nothing is left to run, the cancellation lands now, not on a day gone by
describe('without notice, the last day of a term no renewal has followed yet', () => {
    const YEARLY = { billingCycle: 'YEARLY' };
    const A_YEAR_LATER = '2027-11-01T13:00:00.000Z';
    const JAN_1_AT_TWO = '2027-01-01T13:00:00.000Z';

    for (const [what, sub, now, expected, days] of [
        ['a minute before its end', {}, '2026-11-01T12:59:00.000Z', NOV_1_AT_TWO],
        ['as it ends', {}, NOV_1_AT_TWO, NOV_1_AT_TWO],
        ['an hour after its end', {}, '2026-11-01T14:00:00.000Z', NOV_1_AT_TWO],
        ['the last moment of the day', {}, '2026-11-01T22:59:59.999Z', NOV_1_AT_TWO],
        ['the next day', {}, '2026-11-01T23:00:00.000Z', DEC_1_AT_TWO],
        ['a year, an hour after its end', YEARLY, '2026-11-01T14:00:00.000Z', NOV_1_AT_TWO],
        ['a year, the next day', YEARLY, '2026-11-01T23:00:00.000Z', A_YEAR_LATER],
        ['a month skipped, an hour after the next', {}, '2026-12-01T14:00:00.000Z', DEC_1_AT_TWO],
        ['a month skipped, the day after the next', {}, '2026-12-01T23:00:00.000Z', JAN_1_AT_TWO],
        [
            'ended at midnight, the moment before',
            { currentPeriodEnd: at(NOV_1) },
            '2026-10-31T22:59:59.999Z',
            NOV_1,
        ],
        ['ended at midnight, from then on', { currentPeriodEnd: at(NOV_1) }, NOV_1, DEC_1],
        [
            'under a commitment that ended with it',
            { minimumTermUntil: at(NOV_1_AT_TWO) },
            '2026-11-01T14:00:00.000Z',
            NOV_1_AT_TWO,
        ],
        [
            'under a commitment an hour longer: in the month that runs',
            { minimumTermUntil: at('2026-11-01T14:00:00.000Z') },
            '2026-11-01T15:00:00.000Z',
            DEC_1_AT_TWO,
        ],
        [
            'under a commitment that runs on',
            { minimumTermUntil: at(JAN_1) },
            '2026-11-01T14:00:00.000Z',
            JAN_1,
        ],
        [
            'opened by a renewal that day: in the month it opened',
            { currentPeriodEnd: at(DEC_1_AT_TWO) },
            '2026-11-01T14:00:00.000Z',
            DEC_1_AT_TWO,
        ],
        ['with a day of notice', {}, '2026-11-01T14:00:00.000Z', DEC_1_AT_TWO, 1],
    ]) {
        test(`${what}: ${expected.slice(0, 10)}`, () => {
            assert.equal(landingOf(sub, now, days), expected);
        });
    }
});

// @requirement SC-CANC-045 — Where nothing is left to run, the cancellation lands now, not on a day gone by
describe('the last day of a term a scheduled change was to follow', () => {
    /** Where one declared at `now` lands, the change being due at `changesAt`. */
    const landsAt = (now, { changesAt = NOV_1_AT_TWO, days = 0, ...sub } = {}) =>
        landingOf(
            {
                pendingPlan: 'STANDARD',
                pendingBillingCycle: 'YEARLY',
                pendingEffectiveAt: at(changesAt),
                ...sub,
            },
            now,
            days,
        );
    // 23:59:59.999 on 1 November in Berlin, and the next moment.
    const ITS_LAST_MOMENT = '2026-11-01T22:59:59.999Z';
    const THE_DAY_AFTER = '2026-11-01T23:00:00.000Z';

    test('is in time until midnight, and lands where the term ended; the next day the month that runs counts', () => {
        assert.deepEqual(
            [ITS_LAST_MOMENT, THE_DAY_AFTER].map((now) => landsAt(now)),
            [NOV_1_AT_TWO, DEC_1_AT_TWO],
        );
    });

    test('is not the last day to cancel where notice is owed', () => {
        assert.equal(landsAt(ITS_LAST_MOMENT, { days: 1 }), DEC_1_AT_TWO);
    });

    test('is the term’s own for a change scheduled before its end or past it, and counts in no trial', () => {
        const trial = { status: 'TRIAL', trialEndsAt: at(NOV_1_AT_TWO) };
        assert.equal(landsAt(ITS_LAST_MOMENT, { changesAt: NOV_1 }), NOV_1_AT_TWO);
        assert.equal(landsAt(ITS_LAST_MOMENT, { changesAt: DEC_1_AT_TWO }), NOV_1_AT_TWO);
        assert.equal(landsAt(ITS_LAST_MOMENT, trial), ITS_LAST_MOMENT);
    });
});

// @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
describe('the days are the installation’s', () => {
    test('a window billed in UTC is told its last day in Berlin, and stepped in its own calendar', () => {
        // Its term ends at midnight in UTC, 01:00 on 1 January in Berlin: the
        // term still runs on 1 January there, so fourteen days leave 18 December.
        const yearEnd = '2027-01-01T00:00:00.000Z';
        const inUtc = { calendar: { timeZone: 'UTC', anchorDay: 1 }, billingCycle: 'YEARLY' };
        assert.deepEqual(
            landings(yearEnd, 14, ['2026-12-18T22:59:59.999Z', '2026-12-18T23:00:00.000Z'], inUtc),
            [yearEnd, '2028-01-01T00:00:00.000Z'],
        );
    });

    test('an installation that names no zone counts in UTC', () => {
        const decision = decide(NOV_1_AT_TWO, '2026-10-02T23:59:59.999Z', 30, {
            timeZone: 'UTC',
            calendar: { timeZone: 'UTC', anchorDay: 1 },
        });
        assert.equal(decision.afterNoticeDeadline, false);
        assert.equal(isoOf(decision.noticeDeadline), '2026-10-03T00:00:00.000Z');
    });

    test('a page is named the last day in the zone the file names, UTC where it names none', async () => {
        // Half past eleven on 30 November in UTC is half past midnight on
        // 1 December in Berlin: the last day of the term differs by one.
        const termEndsAt = at('2030-11-30T23:30:00.000Z');
        const subscription = {
            id: 'sub-t1',
            plan: 'STARTER',
            billingCycle: 'MONTHLY',
            status: 'ACTIVE',
            isPilot: false,
            pilotEndsAt: null,
            trialEndsAt: null,
            startedAt: null,
            currentPeriodStart: null,
            currentPeriodEnd: termEndsAt,
            minimumTermUntil: null,
            canceledAt: null,
            canceledEffectiveAt: null,
            pendingPlan: null,
            pendingBillingCycle: null,
            pendingEffectiveAt: null,
            planVersion: { id: 'pv-1', planId: 'STARTER', version: 1 },
        };
        const named = [];
        for (const settings of [{ timeZone: BERLIN, tenantBilling: {} }, { tenantBilling: {} }]) {
            const usage = await tenantBillingRoutes({
                settings,
                noticeDays: { monthly: 30, yearly: 30 },
                subscriptionUsage: { findForTenant: async () => subscription },
                usageSnapshot: { snapshot: async () => ({}) },
                entitlements: {
                    computeLimits: async () => ({
                        plan: 'STARTER',
                        quotas: {},
                        features: new Set(),
                    }),
                    invalidateTenant() {},
                },
                planPreview: { planPriceNet: async () => 49 },
                tenantIdResolver: () => 't1',
                userIdResolver: () => 'u1',
            }).getUsage({ user: { tenantId: 't1', sub: 'u1' }, headers: {} });
            named.push(usage.cancellation.noticeDeadlineDays.until);
        }
        assert.deepEqual(named, ['2030-11-01', '2030-10-31']);
    });
});

// @requirement SC-UI-028 — Every day a tenant is shown is the installation's day, named by the server
describe('the day a page names is the day the decision applies', () => {
    const HALF_HOUR = 30 * 60 * 1000;
    const DAY = 24 * 60 * 60 * 1000;

    for (const [what, termEndsAt] of [
        ['midnight before 1 November, across autumn', NOV_1],
        ['14:00 on 1 November, across autumn', NOV_1_AT_TWO],
        ['midnight before 1 April, across spring', '2026-03-31T22:00:00.000Z'],
        ['14:00 on 1 April, across spring', '2026-04-01T12:00:00.000Z'],
    ]) {
        for (const days of [1, 30]) {
            test(`${what}, ${days} days of notice`, async () => {
                const cancellations = cancellationsOver({
                    noticeDays: { monthly: days, yearly: days },
                    settings: { timeZone: BERLIN },
                });
                const sub = {
                    id: 'sub-1',
                    status: 'ACTIVE',
                    billingCycle: 'MONTHLY',
                    currentPeriodEnd: at(termEndsAt),
                    minimumTermUntil: null,
                    trialEndsAt: null,
                    billingAnchorDay: 1,
                    billingTimeZone: BERLIN,
                    pendingPlan: null,
                    pendingBillingCycle: null,
                    pendingEffectiveAt: null,
                    canceledAt: null,
                    canceledEffectiveAt: null,
                };
                const named = async (now) => {
                    const { cancellation } = await cancellations.projectionFor('t1', sub, now);
                    const shown = withUsageDays({ cancellation }, BERLIN).cancellation;
                    return { cancellation, lastDay: shown.noticeDeadlineDays.until };
                };
                // The day named does not depend on when the page is read.
                const { lastDay } = await named(at('2026-01-01T00:00:00.000Z'));
                const from = at(termEndsAt).getTime() - (days + 3) * DAY;
                let late = 0;
                for (let moment = from; moment < at(termEndsAt).getTime(); moment += HALF_HOUR) {
                    const now = new Date(moment);
                    const { cancellation, lastDay: namedNow } = await named(now);
                    assert.equal(namedNow, lastDay, `named at ${isoOf(now)}`);
                    assert.equal(
                        cancellation.afterNoticeDeadline,
                        dayInZone(now, BERLIN) > lastDay,
                        `declared at ${isoOf(now)}, last day ${lastDay}`,
                    );
                    if (cancellation.afterNoticeDeadline) late += 1;
                }
                assert.ok(late > 0, 'some declaration was late');
            });
        }
    }
});
