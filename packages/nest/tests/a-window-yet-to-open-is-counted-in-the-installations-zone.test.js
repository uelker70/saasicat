// A retirement takes effect at the end of a term, and the terms it counts are
// those of the window the subscription will be billed in by then.
//
// The window running now is counted in the calendar its row records, UTC where
// it records none. A window that is still to be opened — the first paid one at
// the end of a trial, the one a scheduled change opens when it lands — is
// opened in the installation's zone, on the day it opens there, and its terms
// are counted there. An installation in Berlin whose yearly subscription moves
// to monthly at half past midnight on 1 February is billed on the 1st of every
// month at half past midnight in Berlin from then on; a retirement counted on
// the 31st in UTC would name a day inside a month already paid for.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    bundleRetirementReach,
    decideCancellationFor,
    retirementReach,
} from '../dist/billing/index.js';
import { plansAheadListing } from './helpers/add-on-retirement-fixtures.js';
import { cancellationsOver } from './helpers/tenant-billing-routes.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);
const isoOf = (d) => d.toISOString();

// Half past midnight on 1 February in Berlin, which UTC reads as 31 January.
const FIRST_OF_FEBRUARY = '2026-01-31T23:30:00.000Z';
// Told on New Year's Day: three months on in Berlin is 1 April at one in the
// morning, 31 March at eleven in the evening in UTC.
const TOLD_AT = at('2026-01-01T00:00:00.000Z');
// The first month end in Berlin at least three months on: 1 May at half past
// midnight, summer time.
const FIRST_OF_MAY = '2026-04-30T22:30:00.000Z';
// The term end a window counted on the 31st in UTC has there. For a window
// opened in Berlin on the 1st it lies inside the month that began on 1 April.
const MARCH_31_IN_UTC = '2026-03-31T23:30:00.000Z';

/** A yearly subscription whose row records no zone, its window counted in UTC on the 31st. */
const legacyYearly = (overrides = {}) => ({
    plan: 'STANDARD',
    status: 'ACTIVE',
    billingCycle: 'YEARLY',
    trialEndsAt: null,
    startedAt: at('2025-01-31T23:30:00.000Z'),
    currentPeriodStart: at('2025-01-31T23:30:00.000Z'),
    currentPeriodEnd: at(FIRST_OF_FEBRUARY),
    billingAnchorDay: 31,
    billingTimeZone: null,
    minimumTermUntil: null,
    canceledAt: null,
    canceledEffectiveAt: null,
    pendingPlan: null,
    pendingBillingCycle: null,
    pendingEffectiveAt: null,
    pendingChangeVersionId: null,
    planVersion: { id: 'pv-1', features: [] },
    ...overrides,
});

const toMonthly = {
    pendingPlan: 'STANDARD',
    pendingBillingCycle: 'MONTHLY',
    pendingEffectiveAt: at(FIRST_OF_FEBRUARY),
};

/** A monthly add-on whose period ends with the plan's year. */
const monthlyBooking = {
    billingCycle: 'MONTHLY',
    currentPeriodEnd: at(FIRST_OF_FEBRUARY),
    canceledAt: null,
    canceledEffectiveAt: null,
    pendingVersionEffectiveAt: null,
};

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
// @requirement SC-SUB-046 — A retirement's last day to cancel without notice is the installation's day
describe('a retirement in Berlin counted past the window running now', () => {
    test('after a change of rhythm scheduled on a row with no zone, in Berlin from the day it lands', () => {
        const reach = retirementReach(legacyYearly(toMonthly), TOLD_AT, BERLIN);
        assert.equal(isoOf(reach.effectiveAt), FIRST_OF_MAY);
        assert.equal(reach.lastDayToCancel, '2026-04-30');
        assert.equal(reach.billingCycle, 'MONTHLY');
    });

    test('after the same change on a row that records another zone', () => {
        const reach = retirementReach(
            legacyYearly({ ...toMonthly, billingTimeZone: 'UTC' }),
            TOLD_AT,
            BERLIN,
        );
        assert.equal(isoOf(reach.effectiveAt), FIRST_OF_MAY);
    });

    test('after a trial, from the day the first paid window opens in Berlin', () => {
        const reach = retirementReach(
            legacyYearly({
                status: 'TRIAL',
                billingCycle: 'MONTHLY',
                trialEndsAt: at(FIRST_OF_FEBRUARY),
                currentPeriodStart: null,
                currentPeriodEnd: null,
                billingAnchorDay: null,
            }),
            TOLD_AT,
            BERLIN,
        );
        assert.equal(isoOf(reach.effectiveAt), FIRST_OF_MAY);
    });

    test('for an add-on billed with the plan, at the plan’s term end in Berlin', () => {
        const sub = legacyYearly(toMonthly);
        const reach = bundleRetirementReach(
            { ...monthlyBooking, billingCycle: null, currentPeriodEnd: null },
            sub,
            TOLD_AT,
            BERLIN,
            plansAheadListing(sub),
        );
        assert.equal(isoOf(reach.effectiveAt), FIRST_OF_MAY);
    });

    test('for an add-on billed with the plan, after a change to another plan in the same rhythm', () => {
        const monthly = legacyYearly({
            billingCycle: 'MONTHLY',
            currentPeriodStart: at('2025-12-31T23:30:00.000Z'),
            pendingPlan: 'PREMIUM',
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: at(FIRST_OF_FEBRUARY),
        });
        const reach = bundleRetirementReach(
            { ...monthlyBooking, billingCycle: null, currentPeriodEnd: null },
            monthly,
            TOLD_AT,
            BERLIN,
            plansAheadListing(monthly),
        );
        assert.equal(isoOf(reach.effectiveAt), FIRST_OF_MAY);
        assert.equal(reach.plan.planKey, 'PREMIUM');
    });

    test('for an add-on in its own rhythm, at its period end in Berlin once the plan’s new window runs', () => {
        const sub = legacyYearly(toMonthly);
        const reach = bundleRetirementReach(
            monthlyBooking,
            sub,
            TOLD_AT,
            BERLIN,
            plansAheadListing(sub),
        );
        assert.equal(isoOf(reach.effectiveAt), FIRST_OF_MAY);
    });
});

// @requirement SC-SUB-052 — A billing window keeps the calendar it was opened in
describe('a retirement in Berlin counted inside the window running now', () => {
    test('with no change scheduled, on the row’s own calendar', () => {
        // The yearly window on the 31st in UTC: the next term end is a year on.
        const reach = retirementReach(legacyYearly(), TOLD_AT, BERLIN);
        assert.equal(isoOf(reach.effectiveAt), '2027-01-31T23:30:00.000Z');
    });

    test('with a change scheduled after the date, on the row’s own calendar up to it', () => {
        const monthly = legacyYearly({
            billingCycle: 'MONTHLY',
            currentPeriodStart: at('2025-12-31T23:30:00.000Z'),
            currentPeriodEnd: at(FIRST_OF_FEBRUARY),
            pendingPlan: 'STANDARD',
            pendingBillingCycle: 'YEARLY',
            pendingEffectiveAt: at('2026-07-31T23:30:00.000Z'),
        });
        const reach = retirementReach(monthly, TOLD_AT, BERLIN);
        assert.equal(isoOf(reach.effectiveAt), MARCH_31_IN_UTC);
    });

    test('for an add-on in its own rhythm with no change scheduled, on the row’s calendar', () => {
        const reach = bundleRetirementReach(monthlyBooking, legacyYearly(), TOLD_AT, BERLIN, []);
        assert.equal(isoOf(reach.effectiveAt), MARCH_31_IN_UTC);
    });

    test('a row counted in Berlin in an installation in UTC stays in Berlin', () => {
        const reach = retirementReach(
            legacyYearly({
                billingCycle: 'MONTHLY',
                billingTimeZone: BERLIN,
                billingAnchorDay: 1,
                currentPeriodStart: at('2025-12-31T23:30:00.000Z'),
                currentPeriodEnd: at(FIRST_OF_FEBRUARY),
            }),
            TOLD_AT,
            'UTC',
        );
        // Three months on in UTC is 1 April at midnight; the first term end
        // after it is 1 May at half past midnight in Berlin.
        assert.equal(isoOf(reach.effectiveAt), FIRST_OF_MAY);
    });
});

// @requirement SC-SUB-051 — A billing window is opened and billed in the installation's time zone
// @requirement SC-CANC-009 — A missed notice deadline moves the cancellation to the end of the next period
describe('a cancellation in Berlin declared after its notice window closed', () => {
    // Declared on 25 January with sixty days of notice, for a term ending on
    // 1 February: it lands at the first term end at least sixty days on.
    const declaredAt = at('2026-01-25T12:00:00.000Z');
    const noticeDays = 60;

    test('after a change of rhythm scheduled for its term end, at a month end in Berlin', () => {
        // 1 March is thirty-five days on, 1 April at half past midnight in
        // summer time sixty-six.
        const decision = decideCancellationFor(
            legacyYearly(toMonthly),
            declaredAt,
            noticeDays,
            BERLIN,
        );
        assert.equal(isoOf(decision.effectiveAt), '2026-03-31T22:30:00.000Z');
        assert.equal(decision.afterNoticeDeadline, true);
    });

    test('and the account says so, in an installation in Berlin', async () => {
        const cancellations = cancellationsOver({
            noticeDays: { monthly: noticeDays, yearly: noticeDays },
            settings: { timeZone: BERLIN },
        });
        const projection = await cancellations.projectionFor(
            't1',
            { id: 'sub-1', ...legacyYearly(toMonthly) },
            declaredAt,
        );
        assert.equal(isoOf(projection.cancellation.effectiveAt), '2026-03-31T22:30:00.000Z');
    });

    // @requirement SC-SUB-052 — A billing window keeps the calendar it was opened in
    test('with no change scheduled, a year on in the row’s own calendar', () => {
        const decision = decideCancellationFor(legacyYearly(), declaredAt, noticeDays, BERLIN);
        assert.equal(isoOf(decision.effectiveAt), '2027-01-31T23:30:00.000Z');
    });

    test('in a trial, at its end, whatever the notice', () => {
        const decision = decideCancellationFor(
            legacyYearly({
                status: 'TRIAL',
                trialEndsAt: at(FIRST_OF_FEBRUARY),
                currentPeriodStart: null,
                currentPeriodEnd: null,
            }),
            declaredAt,
            noticeDays,
            BERLIN,
        );
        assert.equal(isoOf(decision.effectiveAt), FIRST_OF_FEBRUARY);
    });
});
