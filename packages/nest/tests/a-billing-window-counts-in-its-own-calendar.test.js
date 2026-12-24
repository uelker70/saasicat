// A billing window counts its periods in the calendar its row records: a zone
// and the day of the month it is billed on.
//
// An installation in Berlin sells a subscription at half past midnight on
// 31 January. It is billed on the 31st, or on the last day of a shorter month,
// at half past midnight in Berlin, summer and winter alike. Counted in UTC the
// same window would be billed on the 30th, and at half past eleven the evening
// before once the clocks went forward. A window whose row records no zone is
// counted in UTC, as it always was: its stored boundaries are UTC-stable and
// the chain must keep meeting them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    advanceOneCycle,
    billingCalendarOf,
    bundleFirstPeriodEnd,
    bundleFirstPeriodStart,
    bundleNextPeriodEnd,
    bundleRetirementReach,
    computeNextBundlePeriod,
    computeNextPeriod,
    decideCancellation,
    decideCancellationFor,
    periodEndAfter,
    periodEndWithMinLead,
    resolvePlanCalendar,
    retirementReach,
    retreatOneCycle,
    termEndOf,
} from '../dist/billing/index.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);
const isoOf = (d) => d.toISOString();
const berlin = (anchorDay = null) => ({ timeZone: BERLIN, anchorDay });
const utc = (anchorDay = null) => ({ timeZone: 'UTC', anchorDay });

// Half past midnight in Berlin at each month end of 2026, as UTC moments. The
// clocks go forward on 29 March and back on 25 October.
const BOUNDARY = {
    jan31: '2026-01-30T23:30:00.000Z',
    feb28: '2026-02-27T23:30:00.000Z',
    mar31: '2026-03-30T22:30:00.000Z',
    apr30: '2026-04-29T22:30:00.000Z',
    may31: '2026-05-30T22:30:00.000Z',
    sep30: '2026-09-29T22:30:00.000Z',
    oct31: '2026-10-30T23:30:00.000Z',
    nov30: '2026-11-29T23:30:00.000Z',
};

/** Walks `steps` periods from `from` in `calendar`. */
function walk(from, cycle, steps, calendar) {
    const seen = [];
    let boundary = at(from);
    for (let step = 0; step < steps; step++) {
        boundary = advanceOneCycle(boundary, cycle, calendar);
        seen.push(isoOf(boundary));
    }
    return seen;
}

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a window counted in Berlin', () => {
    test('is billed on the 31st, or the last day of a shorter month, at half past midnight there', () => {
        assert.deepEqual(walk(BOUNDARY.jan31, 'MONTHLY', 4, berlin(31)), [
            BOUNDARY.feb28,
            BOUNDARY.mar31,
            BOUNDARY.apr30,
            BOUNDARY.may31,
        ]);
    });

    test('keeps the time of day across the change to summer time, forwards and backwards', () => {
        const march = at('2026-03-15T08:00:00.000Z'); // 09:00 in Berlin, winter time
        const april = advanceOneCycle(march, 'MONTHLY', berlin(15));
        assert.equal(isoOf(april), '2026-04-15T07:00:00.000Z'); // 09:00 in summer time
        assert.equal(isoOf(retreatOneCycle(april, 'MONTHLY', berlin(15))), isoOf(march));
    });

    test('keeps the time of day across the change back to winter time, forwards and backwards', () => {
        const october = at(BOUNDARY.sep30);
        const next = advanceOneCycle(october, 'MONTHLY', berlin(31));
        assert.equal(isoOf(next), BOUNDARY.oct31);
        assert.equal(isoOf(advanceOneCycle(next, 'MONTHLY', berlin(31))), BOUNDARY.nov30);
        assert.equal(isoOf(retreatOneCycle(next, 'MONTHLY', berlin(31))), BOUNDARY.sep30);
    });

    test('steps backwards as the mirror of forwards, also after a clamped month', () => {
        const february = retreatOneCycle(at(BOUNDARY.mar31), 'MONTHLY', berlin(31));
        assert.equal(isoOf(february), BOUNDARY.feb28);
        assert.equal(isoOf(retreatOneCycle(february, 'MONTHLY', berlin(31))), BOUNDARY.jan31);
    });

    test('yearly from a leap day, on the 28th in ordinary years and the 29th when one comes round', () => {
        // 10:00 in Berlin, winter time, every year.
        assert.deepEqual(walk('2028-02-29T09:00:00.000Z', 'YEARLY', 4, berlin(29)), [
            '2029-02-28T09:00:00.000Z',
            '2030-02-28T09:00:00.000Z',
            '2031-02-28T09:00:00.000Z',
            '2032-02-29T09:00:00.000Z',
        ]);
    });

    test('a step into the hour the clocks skip lands at three, and the window runs on at three', () => {
        // Half past two on the 29th: in winter time in January and February;
        // on 29 March the clock jumps from two to three.
        assert.deepEqual(walk('2026-01-29T01:30:00.000Z', 'MONTHLY', 3, berlin(29)), [
            '2026-02-28T01:30:00.000Z',
            '2026-03-29T01:00:00.000Z', // 03:00 in summer time
            '2026-04-29T01:00:00.000Z', // 03:00 again, not half past two
        ]);
        // Backwards into the same hour lands at three as well.
        const april = at('2026-04-29T00:30:00.000Z'); // 02:30 in summer time
        assert.equal(
            isoOf(retreatOneCycle(april, 'MONTHLY', berlin(29))),
            '2026-03-29T01:00:00.000Z',
        );
    });

    test('a step onto the hour the clocks repeat takes its first occurrence', () => {
        assert.deepEqual(walk('2026-09-25T00:30:00.000Z', 'MONTHLY', 2, berlin(25)), [
            '2026-10-25T00:30:00.000Z', // 02:30 in summer time, before the clocks go back
            '2026-11-25T01:30:00.000Z', // 02:30 in winter time
        ]);
    });

    test('without an anchor, reads the day the boundary shows in Berlin, not in UTC', () => {
        // 31 January in Berlin is 30 January in UTC.
        assert.equal(
            isoOf(advanceOneCycle(at(BOUNDARY.jan31), 'MONTHLY', berlin())),
            BOUNDARY.feb28,
        );
        assert.equal(
            isoOf(
                periodEndAfter(at(BOUNDARY.jan31), 'MONTHLY', at('2026-05-15T00:00:00Z'), berlin()),
            ),
            BOUNDARY.may31,
        );
    });

    test('finds the next boundary after a moment, and the first one a lead of days away', () => {
        assert.equal(
            isoOf(
                periodEndAfter(
                    at(BOUNDARY.jan31),
                    'MONTHLY',
                    at('2026-04-15T00:00:00Z'),
                    berlin(31),
                ),
            ),
            BOUNDARY.apr30,
        );
        // 31 March is 10 days away and 30 April 40: 31 May is the first with 42.
        assert.equal(
            isoOf(
                periodEndWithMinLead(
                    at(BOUNDARY.jan31),
                    'MONTHLY',
                    at('2026-03-20T00:00:00Z'),
                    berlin(31),
                ),
            ),
            BOUNDARY.may31,
        );
    });

    test('the end of a term with no period end recorded is counted in the row’s zone', () => {
        const term = termEndOf(
            {
                status: 'ACTIVE',
                trialEndsAt: null,
                currentPeriodEnd: null,
                minimumTermUntil: null,
                startedAt: at(BOUNDARY.jan31),
                currentBillingCycle: 'MONTHLY',
                billingTimeZone: BERLIN,
            },
            at('2026-04-15T00:00:00Z'),
        );
        assert.equal(isoOf(term), BOUNDARY.apr30);
    });

    test('a renewal rolls the window on to the next boundary in Berlin', () => {
        const next = computeNextPeriod(
            {
                currentPeriodEnd: at(BOUNDARY.feb28),
                billingCycle: 'MONTHLY',
                billingAnchorDay: 31,
                billingTimeZone: BERLIN,
                canceledAt: null,
                canceledEffectiveAt: null,
            },
            at('2026-03-01T12:00:00Z'),
        );
        assert.equal(isoOf(next.currentPeriodStart), BOUNDARY.feb28);
        assert.equal(isoOf(next.currentPeriodEnd), BOUNDARY.mar31);
    });
});

describe('the calendar a row names', () => {
    test('is its zone and its anchor', () => {
        assert.deepEqual(billingCalendarOf({ billingTimeZone: BERLIN, billingAnchorDay: 31 }), {
            timeZone: BERLIN,
            anchorDay: 31,
        });
    });

    // @requirement SC-SUB-052 — A billing window keeps the calendar it was opened in
    test('is UTC where the row records no zone', () => {
        assert.deepEqual(billingCalendarOf({ billingTimeZone: null, billingAnchorDay: 31 }), {
            timeZone: 'UTC',
            anchorDay: 31,
        });
    });

    test('has no anchor where the row’s cannot be a day of a month', () => {
        for (const stored of [null, undefined, 0, 32, 1.5]) {
            assert.equal(
                billingCalendarOf({ billingTimeZone: BERLIN, billingAnchorDay: stored }).anchorDay,
                null,
                `stored ${stored}`,
            );
        }
    });

    test('for a plan without a stored anchor, takes the day its window opened in the zone', () => {
        const calendar = resolvePlanCalendar({
            billingAnchorDay: null,
            billingTimeZone: BERLIN,
            currentPeriodStart: at(BOUNDARY.jan31),
        });
        assert.deepEqual(calendar, { timeZone: BERLIN, anchorDay: 31 });
    });
});

/** The arithmetic on UTC fields that counted every window before a row could name a zone. */
function onUtcFields(d, months, anchorDay) {
    const usable = Number.isInteger(anchorDay) && anchorDay >= 1 && anchorDay <= 31;
    const monthIndex = d.getUTCFullYear() * 12 + d.getUTCMonth() + months;
    const year = Math.floor(monthIndex / 12);
    const month = monthIndex - year * 12;
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const out = new Date(d);
    out.setUTCFullYear(year, month, Math.min(usable ? anchorDay : d.getUTCDate(), lastDay));
    return out;
}

const RHYTHMS = [
    { cycle: 'MONTHLY', months: 1 },
    { cycle: 'YEARLY', months: 12 },
];

// @requirement SC-SUB-052 — A billing window keeps the calendar it was opened in
describe('a window whose row records no zone', () => {
    test('is counted to the millisecond as on UTC fields, on every anchor, in both rhythms', () => {
        const anchors = [null, ...Array.from({ length: 31 }, (_, index) => index + 1)];
        let compared = 0;
        for (let month = 0; month < 24; month++) {
            for (const day of [1, 28, 29, 30, 31]) {
                const from = new Date(Date.UTC(2027, month, day, 13, 45, 12, 345));
                for (const anchorDay of anchors) {
                    const unrecorded = billingCalendarOf({
                        billingTimeZone: null,
                        billingAnchorDay: anchorDay,
                    });
                    for (const { cycle, months } of RHYTHMS) {
                        for (const calendar of [unrecorded, utc(anchorDay)]) {
                            assert.equal(
                                isoOf(advanceOneCycle(from, cycle, calendar)),
                                isoOf(onUtcFields(from, months, anchorDay)),
                            );
                            assert.equal(
                                isoOf(retreatOneCycle(from, cycle, calendar)),
                                isoOf(onUtcFields(from, -months, anchorDay)),
                            );
                            compared += 2;
                        }
                    }
                }
            }
        }
        assert.ok(compared > 10_000, `only ${compared} steps were compared`);
    });

    test('meets the UTC-stable boundaries it stored over both changes of the clocks', () => {
        const stored = [
            '2026-02-28T00:30:00.000Z',
            '2026-03-31T00:30:00.000Z',
            '2026-04-30T00:30:00.000Z',
            '2026-05-31T00:30:00.000Z',
            '2026-06-30T00:30:00.000Z',
            '2026-07-31T00:30:00.000Z',
            '2026-08-31T00:30:00.000Z',
            '2026-09-30T00:30:00.000Z',
            '2026-10-31T00:30:00.000Z',
            '2026-11-30T00:30:00.000Z',
        ];
        const calendar = billingCalendarOf({ billingTimeZone: null, billingAnchorDay: 31 });
        assert.deepEqual(walk('2026-01-31T00:30:00.000Z', 'MONTHLY', 10, calendar), stored);
    });
});

describe('an add-on booked beside a plan counted in Berlin', () => {
    test('ends its first period on the plan’s boundary after the clocks went forward', () => {
        const first = bundleFirstPeriodEnd({
            startedAt: at('2026-03-10T09:00:00Z'),
            cycle: 'MONTHLY',
            planPeriodEnd: at(BOUNDARY.feb28),
            planCalendar: berlin(31),
        });
        assert.equal(isoOf(first), BOUNDARY.mar31);
        // Its whole cycle is the plan's period, and the next one is the plan's next.
        assert.equal(isoOf(bundleFirstPeriodStart(first, 'MONTHLY', berlin(31))), BOUNDARY.feb28);
        const plan = { calendar: berlin(31), currentPeriodEnd: at(BOUNDARY.feb28) };
        assert.equal(isoOf(bundleNextPeriodEnd(first, 'MONTHLY', plan)), BOUNDARY.apr30);
    });

    test('and after they went back', () => {
        const first = bundleFirstPeriodEnd({
            startedAt: at('2026-10-10T09:00:00Z'),
            cycle: 'MONTHLY',
            planPeriodEnd: at(BOUNDARY.sep30),
            planCalendar: berlin(31),
        });
        assert.equal(isoOf(first), BOUNDARY.oct31);
        assert.equal(isoOf(bundleFirstPeriodStart(first, 'MONTHLY', berlin(31))), BOUNDARY.sep30);
    });

    test('without the plan’s anchor, lands on the day the plan’s period end shows in Berlin', () => {
        // 28 February at half past midnight in Berlin is 27 February in UTC.
        const first = bundleFirstPeriodEnd({
            startedAt: at('2026-03-10T09:00:00Z'),
            cycle: 'MONTHLY',
            planPeriodEnd: at(BOUNDARY.feb28),
            planCalendar: berlin(),
        });
        assert.equal(isoOf(first), '2026-03-27T23:30:00.000Z');
    });

    test('with a stored anchor that cannot be a day, takes the day the plan’s window opened in Berlin', () => {
        // 31 January at half past midnight in Berlin is 30 January in UTC.
        for (const billingAnchorDay of [0, 32]) {
            const first = bundleFirstPeriodEnd({
                startedAt: at('2026-03-10T09:00:00Z'),
                cycle: 'MONTHLY',
                planPeriodEnd: at(BOUNDARY.feb28),
                planCalendar: resolvePlanCalendar({
                    billingAnchorDay,
                    billingTimeZone: BERLIN,
                    currentPeriodStart: at(BOUNDARY.jan31),
                }),
            });
            assert.equal(isoOf(first), BOUNDARY.mar31, `anchor ${billingAnchorDay}`);
        }
    });

    test('is rolled on to the plan’s next boundary in Berlin', () => {
        const next = computeNextBundlePeriod(
            {
                currentPeriodEnd: at(BOUNDARY.feb28),
                billingCycle: 'MONTHLY',
                canceledAt: null,
                canceledEffectiveAt: null,
            },
            {
                billingCycle: 'MONTHLY',
                billingAnchorDay: 31,
                billingTimeZone: BERLIN,
                endsAt: null,
            },
            at('2026-03-01T12:00:00Z'),
        );
        assert.equal(isoOf(next.currentPeriodEnd), BOUNDARY.mar31);
    });
});

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a cancellation that misses the notice window of a window counted in Berlin', () => {
    test('lands one period past the term end, on the anchor, at half past midnight there', () => {
        const decision = decideCancellation({
            now: at('2026-02-20T00:00:00Z'),
            currentPeriodEnd: at(BOUNDARY.feb28),
            minimumTermUntil: at(BOUNDARY.feb28),
            billingCycle: 'MONTHLY',
            noticePeriodDays: 14,
            timeZone: BERLIN,
            calendar: berlin(31),
        });
        assert.equal(decision.afterNoticeDeadline, true, 'the case under test did not arise');
        assert.equal(isoOf(decision.effectiveAt), BOUNDARY.mar31);
    });

    test('without a stored anchor, keeps the day its term end shows in Berlin over every step', () => {
        // Two steps: 28 February is 33 days from the declaration, short of 40.
        const decision = decideCancellationFor(
            {
                status: 'ACTIVE',
                billingCycle: 'MONTHLY',
                currentPeriodEnd: at(BOUNDARY.jan31),
                minimumTermUntil: null,
                trialEndsAt: null,
                billingAnchorDay: null,
                billingTimeZone: BERLIN,
            },
            at('2026-01-25T00:00:00Z'),
            40,
            BERLIN,
        );
        assert.equal(isoOf(decision.effectiveAt), BOUNDARY.mar31);
    });

    test('with a stored anchor that cannot be a day, keeps the day its term end shows over every step', () => {
        for (const billingAnchorDay of [0, 32]) {
            const decision = decideCancellationFor(
                {
                    status: 'ACTIVE',
                    billingCycle: 'MONTHLY',
                    currentPeriodEnd: at(BOUNDARY.jan31),
                    minimumTermUntil: null,
                    trialEndsAt: null,
                    billingAnchorDay,
                    billingTimeZone: BERLIN,
                },
                at('2026-01-25T00:00:00Z'),
                40,
                BERLIN,
            );
            assert.equal(isoOf(decision.effectiveAt), BOUNDARY.mar31, `anchor ${billingAnchorDay}`);
        }
    });
});

/** A monthly subscription counted in Berlin since 31 January, in its second period. */
const retiringSubscription = (overrides = {}) => ({
    plan: 'STANDARD',
    status: 'ACTIVE',
    billingCycle: 'MONTHLY',
    trialEndsAt: null,
    startedAt: at(BOUNDARY.jan31),
    currentPeriodStart: at(BOUNDARY.jan31),
    currentPeriodEnd: at(BOUNDARY.feb28),
    billingAnchorDay: 31,
    billingTimeZone: BERLIN,
    canceledAt: null,
    canceledEffectiveAt: null,
    pendingPlan: null,
    pendingBillingCycle: null,
    pendingEffectiveAt: null,
    pendingChangeVersionId: null,
    planVersion: { id: 'pv-1', features: [] },
    ...overrides,
});

describe('a retirement told to a subscription counted in Berlin', () => {
    // Told on 10 February: three months on is 10 May, and the first term end
    // after it is 31 May at half past midnight in Berlin.
    const toldAt = at('2026-02-10T12:00:00Z');

    // @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
    test('takes effect at a term end on the anchor, at half past midnight there', () => {
        const reach = retirementReach(retiringSubscription(), toldAt, BERLIN);
        assert.equal(isoOf(reach.effectiveAt), BOUNDARY.may31);
        assert.equal(reach.lastDayToCancel, '2026-05-30');
    });

    // @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
    test('without a stored anchor, on the day the window opened in Berlin', () => {
        const reach = retirementReach(
            retiringSubscription({ billingAnchorDay: null }),
            toldAt,
            BERLIN,
        );
        assert.equal(isoOf(reach.effectiveAt), BOUNDARY.may31);
    });

    test('with a stored anchor that cannot be a day, on the day the window opened in Berlin', () => {
        for (const billingAnchorDay of [0, 32]) {
            const reach = retirementReach(
                retiringSubscription({ billingAnchorDay }),
                toldAt,
                BERLIN,
            );
            assert.equal(isoOf(reach.effectiveAt), BOUNDARY.may31, `anchor ${billingAnchorDay}`);
        }
    });

    test('after a change into the yearly rhythm, a year on from the day it landed in Berlin', () => {
        // Lands at half past midnight on 31 March in Berlin, the 30th in UTC.
        const reach = retirementReach(
            retiringSubscription({
                pendingPlan: 'STANDARD',
                pendingBillingCycle: 'YEARLY',
                pendingEffectiveAt: at(BOUNDARY.mar31),
            }),
            toldAt,
            BERLIN,
        );
        assert.equal(isoOf(reach.effectiveAt), '2027-03-30T22:30:00.000Z');
    });

    test('takes effect for an add-on at the end of its own period, in the plan’s calendar', () => {
        const booking = {
            billingCycle: 'MONTHLY',
            currentPeriodEnd: at(BOUNDARY.feb28),
            canceledAt: null,
            canceledEffectiveAt: null,
            pendingVersionEffectiveAt: null,
        };
        // An anchor that cannot be a day is none: the day the window opened.
        for (const billingAnchorDay of [31, null, 0, 32]) {
            const reach = bundleRetirementReach(
                booking,
                retiringSubscription({ billingAnchorDay }),
                toldAt,
                BERLIN,
                [],
            );
            assert.equal(isoOf(reach.effectiveAt), BOUNDARY.may31, `anchor ${billingAnchorDay}`);
        }
    });

    // @requirement SC-SUB-004 — A short month does not move the billing day
    test('a window that opened on the last day of February, on a row without a day, keeps the 31st it ends on', () => {
        // What a renewal in March opens for a window that ended on 31 January.
        const sub = retiringSubscription({
            billingAnchorDay: null,
            currentPeriodStart: at(BOUNDARY.feb28),
            currentPeriodEnd: at(BOUNDARY.mar31),
        });
        const booking = {
            billingCycle: 'MONTHLY',
            currentPeriodEnd: at(BOUNDARY.mar31),
            canceledAt: null,
            canceledEffectiveAt: null,
            pendingVersionEffectiveAt: null,
        };
        assert.equal(isoOf(retirementReach(sub, toldAt, BERLIN).effectiveAt), BOUNDARY.may31);
        assert.equal(
            isoOf(bundleRetirementReach(booking, sub, toldAt, BERLIN, []).effectiveAt),
            BOUNDARY.may31,
        );
    });

    // @requirement SC-SUB-052 — A billing window keeps the calendar it was opened in
    test('and one whose row records no zone keeps its UTC-stable term ends', () => {
        const reach = retirementReach(
            retiringSubscription({
                billingTimeZone: null,
                startedAt: at('2026-01-31T00:30:00Z'),
                currentPeriodStart: at('2026-01-31T00:30:00Z'),
                currentPeriodEnd: at('2026-02-28T00:30:00Z'),
            }),
            toldAt,
            BERLIN,
        );
        assert.equal(isoOf(reach.effectiveAt), '2026-05-31T00:30:00.000Z');
    });
});
