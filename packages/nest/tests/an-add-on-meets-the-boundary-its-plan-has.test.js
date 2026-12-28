// An add-on booked inside a plan's period ends its first period on a boundary
// the plan's period actually has.
//
// An installation in Berlin bills a plan on the 29th. Its period runs from
// 28 February 2026 at half past two — February has no 29th — to 29 March, the
// day the clocks skip from two to three, so that boundary is at three
// o'clock. A monthly add-on booked at a quarter to three on 28 February runs
// to 29 March at three, the end of the plan's period. Read from the end of the
// period backwards, the plan's day in February at three o'clock looked like a
// boundary a quarter of an hour after the booking: the add-on would have been
// given a first period of fifteen minutes and charged a whole month again
// before the plan renewed. No period of the plan ever began at three o'clock
// in February; the time of day a boundary shows is the one of the boundary
// before it, except where the clocks skipped it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    SubscriptionBundlePreviewService,
    SubscriptionBundlesService,
    bundleFirstPeriodEnd,
    bundleFirstPeriodStart,
    computeNextBundlePeriod,
    computeProration,
} from '../dist/billing/index.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);
const isoOf = (d) => (d === null ? null : d.toISOString());
const berlin = (anchorDay) => ({ timeZone: BERLIN, anchorDay });
const utc = (anchorDay) => ({ timeZone: 'UTC', anchorDay });

// A monthly plan billed on the 29th in Berlin: the period that began on
// 28 February at half past two in winter time ends on 29 March at three in
// summer time, the clocks having skipped from two to three that night.
const MONTHLY_PLAN = {
    start: '2026-02-28T01:30:00.000Z',
    end: '2026-03-29T01:00:00.000Z',
};
// Three o'clock on 28 February in Berlin: the boundary the end of the period,
// read backwards, puts into the middle of it.
const NEVER_A_BOUNDARY = '2026-02-28T02:00:00.000Z';

// A yearly plan billed on the 29th in Berlin, opened on 29 March 2025 at half
// past two, a day before the clocks went forward that year; a year on is the
// night they skip half past two, so it ends at three.
const YEARLY_PLAN = {
    start: '2025-03-29T01:30:00.000Z',
    end: '2026-03-29T01:00:00.000Z',
};

function firstEnd(plan, startedAt, cycle = 'MONTHLY', planPeriodStart = plan.start) {
    return bundleFirstPeriodEnd({
        startedAt: at(startedAt),
        cycle,
        planPeriodStart: planPeriodStart === null ? null : at(planPeriodStart),
        planPeriodEnd: at(plan.end),
        planCalendar: berlin(29),
    });
}

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('an add-on booked inside a plan period whose end the clocks moved to three', () => {
    test('a quarter to three on 28 February runs to the end of the plan’s period', () => {
        assert.equal(isoOf(firstEnd(MONTHLY_PLAN, '2026-02-28T01:45:00.000Z')), MONTHLY_PLAN.end);
    });

    test('booked the moment the plan’s period began, it runs the whole period', () => {
        assert.equal(isoOf(firstEnd(MONTHLY_PLAN, MONTHLY_PLAN.start)), MONTHLY_PLAN.end);
    });

    test('booked a minute after it began, it runs to the same end', () => {
        assert.equal(isoOf(firstEnd(MONTHLY_PLAN, '2026-02-28T01:31:00.000Z')), MONTHLY_PLAN.end);
    });

    test('is quoted the whole period, at the whole price', async () => {
        const preview = await previewAt('2026-02-28T01:45:00.000Z');
        assert.equal(isoOf(preview.proration.periodEnd), MONTHLY_PLAN.end);
        assert.equal(preview.proration.daysRemainingInPeriod, preview.proration.daysInPeriod);
        assert.equal(preview.proration.prorataDeltaNet, 29);
    });

    test('is booked with the window the preview quoted', async () => {
        const booked = await bookAt('2026-02-28T01:45:00.000Z');
        assert.equal(isoOf(booked.currentPeriodStart), '2026-02-28T01:45:00.000Z');
        assert.equal(isoOf(booked.currentPeriodEnd), MONTHLY_PLAN.end);
    });

    test('a booking made before the plan had a period joins it for the whole period', () => {
        const window = computeNextBundlePeriod(
            {
                currentPeriodEnd: null,
                billingCycle: 'MONTHLY',
                canceledAt: null,
                canceledEffectiveAt: null,
            },
            {
                billingCycle: 'MONTHLY',
                billingAnchorDay: 29,
                billingTimeZone: BERLIN,
                endsAt: null,
                currentPeriodStart: at(MONTHLY_PLAN.start),
                currentPeriodEnd: at(MONTHLY_PLAN.end),
            },
            at('2026-02-28T01:45:00.000Z'),
        );
        assert.deepEqual(
            { start: isoOf(window.currentPeriodStart), end: isoOf(window.currentPeriodEnd) },
            { start: MONTHLY_PLAN.start, end: MONTHLY_PLAN.end },
        );
    });

    test('a whole cycle measured back from that end holds as many days as the real one', () => {
        // The whole cycle a first period is prorated against is measured back
        // from its end, which lands at three on 28 February rather than at half
        // past two. Half an hour rounds away: the same days, the same price.
        const end = at(MONTHLY_PLAN.end);
        const now = at('2026-02-28T01:45:00.000Z');
        const prorate = (periodStart) =>
            computeProration({
                periodStart,
                periodEnd: end,
                now,
                currentPriceNet: 0,
                targetPriceNet: 29,
            });
        const measuredBack = bundleFirstPeriodStart(end, 'MONTHLY', berlin(29));
        assert.equal(isoOf(measuredBack), NEVER_A_BOUNDARY);
        const fromTheRealStart = prorate(at(MONTHLY_PLAN.start));
        const fromMeasuredBack = prorate(measuredBack);
        assert.deepEqual(
            [
                fromMeasuredBack.daysInPeriod,
                fromMeasuredBack.daysRemainingInPeriod,
                fromMeasuredBack.prorataDeltaNet,
            ],
            [
                fromTheRealStart.daysInPeriod,
                fromTheRealStart.daysRemainingInPeriod,
                fromTheRealStart.prorataDeltaNet,
            ],
        );
    });
});

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
describe('a monthly add-on on a yearly plan whose end the clocks moved to three', () => {
    test('booked in its last month, runs to the end of the plan’s period', () => {
        assert.equal(isoOf(firstEnd(YEARLY_PLAN, '2026-02-28T01:45:00.000Z')), YEARLY_PLAN.end);
    });

    test('booked in summer, ends on the plan’s day at the time the plan’s period began', () => {
        // Half past two on 29 July, as every month of the plan's year counts
        // from half past two on 29 March; three o'clock belongs to the end of
        // the year alone.
        assert.equal(
            isoOf(firstEnd(YEARLY_PLAN, '2025-07-10T10:00:00.000Z')),
            '2025-07-29T00:30:00.000Z',
        );
    });

    test('a yearly add-on runs to the end of the plan’s period', () => {
        assert.equal(
            isoOf(firstEnd(YEARLY_PLAN, '2025-07-10T10:00:00.000Z', 'YEARLY')),
            YEARLY_PLAN.end,
        );
    });
});

// @requirement SC-BUN-002 — An add-on's periods end on the day the plan's do
describe('an add-on counted from where its plan’s period began', () => {
    // Where no boundary falls in an hour the clocks skip, counting on from the
    // start of the plan's period finds the boundaries counting back from its
    // end did.
    const cases = [
        {
            name: 'monthly on a yearly plan on the 31st',
            plan: { start: '2025-07-31', end: '2026-07-31', anchor: 31 },
            startedAt: '2026-02-21',
            end: '2026-02-28',
        },
        {
            name: 'monthly on a yearly plan on the 17th',
            plan: { start: '2025-07-17', end: '2026-07-17', anchor: 17 },
            startedAt: '2026-02-21',
            end: '2026-03-17',
        },
        {
            name: 'booked on the plan’s day',
            plan: { start: '2025-07-17', end: '2026-07-17', anchor: 17 },
            startedAt: '2026-02-17',
            end: '2026-03-17',
        },
        {
            name: 'booked the day before it',
            plan: { start: '2025-07-17', end: '2026-07-17', anchor: 17 },
            startedAt: '2026-02-16',
            end: '2026-02-17',
        },
        {
            name: 'monthly on a monthly plan, on its first day',
            plan: { start: '2026-02-21', end: '2026-03-21', anchor: 21 },
            startedAt: '2026-02-21',
            end: '2026-03-21',
        },
        {
            name: 'monthly on a monthly plan, on its last day',
            plan: { start: '2026-02-21', end: '2026-03-21', anchor: 21 },
            startedAt: '2026-03-20',
            end: '2026-03-21',
        },
        {
            name: 'yearly on a yearly plan',
            plan: { start: '2025-07-17', end: '2026-07-17', anchor: 17 },
            startedAt: '2026-02-21',
            end: '2026-07-17',
            cycle: 'YEARLY',
        },
    ];
    const day = (iso) => at(`${iso}T00:00:00.000Z`);

    for (const { name, plan, startedAt, end, cycle = 'MONTHLY' } of cases) {
        test(`${name}, with the period’s start and without it`, () => {
            for (const planPeriodStart of [day(plan.start), null]) {
                const first = bundleFirstPeriodEnd({
                    startedAt: day(startedAt),
                    cycle,
                    planPeriodStart,
                    planPeriodEnd: day(plan.end),
                    planCalendar: utc(plan.anchor),
                });
                assert.equal(isoOf(first), isoOf(day(end)), `start ${isoOf(planPeriodStart)}`);
            }
        });
    }

    test('a period ending at two in the afternoon is met at two in the afternoon', () => {
        const first = bundleFirstPeriodEnd({
            startedAt: at('2026-02-15T10:00:00.000Z'),
            cycle: 'MONTHLY',
            planPeriodStart: at('2026-01-15T14:00:00.000Z'),
            planPeriodEnd: at('2026-02-15T14:00:00.000Z'),
            planCalendar: utc(15),
        });
        assert.equal(isoOf(first), '2026-02-15T14:00:00.000Z');
    });

    test('a booking a minute before the plan’s period began ends where that period begins', () => {
        // 31 January at half past midnight in Berlin to 28 February: the
        // booking belongs to the period before, which ends as this one begins.
        const first = bundleFirstPeriodEnd({
            startedAt: at('2026-01-30T23:29:00.000Z'),
            cycle: 'MONTHLY',
            planPeriodStart: at('2026-01-30T23:30:00.000Z'),
            planPeriodEnd: at('2026-02-27T23:30:00.000Z'),
            planCalendar: berlin(31),
        });
        assert.equal(isoOf(first), '2026-01-30T23:30:00.000Z');
    });

    test('however the plan’s day is stored, never past the end of the plan’s period', () => {
        // A window opened on the 15th whose row still names the 20th: the
        // add-on's first period ends with the plan's, not on 20 February.
        const first = bundleFirstPeriodEnd({
            startedAt: day('2026-01-21'),
            cycle: 'MONTHLY',
            planPeriodStart: day('2026-01-15'),
            planPeriodEnd: day('2026-02-15'),
            planCalendar: utc(20),
        });
        assert.equal(isoOf(first), isoOf(day('2026-02-15')));
    });

    test('a booking after the plan’s period ended takes the next month', () => {
        const first = bundleFirstPeriodEnd({
            startedAt: day('2026-03-22'),
            cycle: 'MONTHLY',
            planPeriodStart: day('2026-02-21'),
            planPeriodEnd: day('2026-03-21'),
            planCalendar: utc(21),
        });
        assert.equal(isoOf(first), isoOf(day('2026-04-21')));
    });
});

const ADD_ON = {
    id: 'bv-addon',
    bundleId: 'b-addon',
    publishedAt: at('2025-01-01T00:00:00.000Z'),
    supersededAt: null,
    validFrom: null,
    validUntil: null,
    compatibility: {},
    features: ['F'],
    monthlyNet: '29.00',
    yearlyNet: null,
    pricingOverrides: [],
};
const NO_BOOKINGS = {
    add: async (data) => ({ id: 'sb-1', ...data }),
    listBySubscription: async () => [],
    listActiveBySubscription: async () => [],
    findById: async () => null,
};
const ONE_ADD_ON = {
    findVersionById: async () => ADD_ON,
    findById: async () => ({ id: ADD_ON.bundleId, deletedAt: null }),
};
/** The plan's side of a booking, as both routes read it off the subscription. */
const PLAN_SIDE = {
    planPeriodStart: at(MONTHLY_PLAN.start),
    planPeriodEnd: at(MONTHLY_PLAN.end),
    planCalendar: berlin(29),
    plansAhead: [],
};

function bookAt(startedAt) {
    const svc = new SubscriptionBundlesService(
        NO_BOOKINGS,
        ONE_ADD_ON,
        { defaultMinimumTermMonths: 0 },
        null,
        { timeZone: BERLIN, tenantBilling: {} },
    );
    return svc.addBundleToSubscription({
        subscriptionId: 'sub-1',
        bundleVersionId: ADD_ON.id,
        currentPlanKey: 'STANDARD',
        planFeatures: [],
        startedAt: at(startedAt),
        parentEndsAt: null,
        planCycle: 'MONTHLY',
        ...PLAN_SIDE,
    });
}

function previewAt(now) {
    const svc = new SubscriptionBundlePreviewService(
        NO_BOOKINGS,
        ONE_ADD_ON,
        null,
        null,
        { defaultMinimumTermMonths: 0 },
        { timeZone: BERLIN },
    );
    return svc.previewAdd(
        {
            subscriptionId: 'sub-1',
            currentPlanKey: 'STANDARD',
            planFeatures: [],
            billingCycle: 'MONTHLY',
            status: 'ACTIVE',
            startedAt: at('2025-12-29T01:30:00.000Z'),
            currentPeriodStart: PLAN_SIDE.planPeriodStart,
            currentPeriodEnd: PLAN_SIDE.planPeriodEnd,
            parentEndsAt: null,
            planCalendar: PLAN_SIDE.planCalendar,
            plansAhead: [],
        },
        { bundleVersionId: ADD_ON.id },
        at(now),
    );
}
