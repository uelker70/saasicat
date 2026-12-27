// The preview a plan change is answered with, as the server answers it: with
// the days of the moment it takes effect (`answered`).

import type { OpenPeriodsWithDays } from '@saasicat/core';
import type {
    AddOnEndingShape,
    PlanChangePreviewIssueShape,
    PlanChangePreviewShape,
    PlanSnapshotShape,
} from '@saasicat/ui-vue';

import { answered } from './server-days.js';

const plan = (id: string, name: string, monthlyNet: number, users: number): PlanSnapshotShape => ({
    id,
    name,
    monthlyNet,
    yearlyNet: monthlyNet * 10,
    quotas: { users },
    features: [],
});

/**
 * A yearly Basic subscriber choosing monthly Pro: the plan goes up, the period
 * gets shorter, and the shorter period defers the change to the end of the year.
 */
export const DEFERRED_UPGRADE: PlanChangePreviewShape = {
    changeType: 'UPGRADE',
    planDirection: 'UP',
    cycleDirection: 'SHORTER',
    current: { plan: plan('pl-1', 'Basic', 10, 5), billingCycle: 'YEARLY' },
    target: { plan: plan('pl-2', 'Pro', 20, 50), billingCycle: 'MONTHLY', planVersionId: null },
    isImmediate: false,
    ...answered({ effectiveAt: '2027-01-01T00:00:00.000Z', projectedTrialEndsAt: null }, [
        'effectiveAt',
        'projectedTrialEndsAt',
    ]),
    proration: null,
    limitsCheck: {},
    featuresGained: [],
    featuresLost: [],
    blockers: [],
    warnings: [],
};

/**
 * Example A of the add-on credit: a monthly Standard subscriber moving to
 * Business on day 15 of 30, charged the difference of 25.00 for the rest of
 * the period. Nothing ends until a test says what does.
 */
export const IMMEDIATE_UPGRADE: PlanChangePreviewShape = {
    changeType: 'UPGRADE',
    planDirection: 'UP',
    cycleDirection: 'SAME',
    current: { plan: plan('pl-1', 'Standard', 49, 5), billingCycle: 'MONTHLY' },
    target: {
        plan: plan('pl-2', 'Business', 99, 50),
        billingCycle: 'MONTHLY',
        planVersionId: 'plv-2',
    },
    isImmediate: true,
    ...answered({ effectiveAt: null, projectedTrialEndsAt: null }, [
        'effectiveAt',
        'projectedTrialEndsAt',
    ]),
    proration: {
        basis: 'difference',
        remainderNet: 0,
        daysRemainingInPeriod: 15,
        daysInPeriod: 30,
        periodStart: '2026-11-01T00:00:00.000Z',
        periodEnd: '2026-12-01T00:00:00.000Z',
        currentPriceNet: 49,
        targetPriceNet: 99,
        prorataDeltaNet: 25,
    },
    limitsCheck: {},
    featuresGained: [],
    featuresLost: [],
    blockers: [],
    warnings: [],
    addOnsEnding: [],
    addOnsOverlapping: [],
    creditCurrency: null,
    dueNet: 25,
    creditToAccountNet: 0,
};

/**
 * `net` nobody has charged yet for December, a month from midnight to midnight
 * in the installation's zone, `addOns` naming whose it is where it is not the
 * whole subscription's.
 */
export const openForDecember = (
    net: number,
    addOns: readonly string[] | null = null,
): OpenPeriodsWithDays =>
    answered({ net, from: '2026-11-30T23:00:00.000Z', until: '2026-12-31T23:00:00.000Z', addOns }, [
        'from',
        'until',
    ]);

/** An add-on the change ends, as the preview names it. */
export function addOnEnding(bundleName: string, creditNet: number): AddOnEndingShape {
    return {
        subscriptionBundleId: `booking-${bundleName}`,
        bundleName,
        coveredBy: 'Business',
        endsAt: '2026-11-16T00:00:00.000Z',
        creditNet,
    };
}

/** The hint the server sends beside an ending add-on, in its English. */
export function endsWithChange(bundleName: string, creditNet: string): PlanChangePreviewIssueShape {
    return {
        code: 'ADD_ON_ENDS_WITH_CHANGE',
        message: `${bundleName} is included in Business. Your add-on ends with this change, and we credit you ${creditNet} EUR of what you paid for it.`,
        params: { bundleName, coveredBy: 'Business', creditNet, currency: 'EUR' },
    };
}
