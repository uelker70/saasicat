import type { BillingCycle } from '@saasicat/core';

import { wholeCycleStart, type PlanCycles } from './bundle-period.js';
import { computeProration } from './proration.js';

/**
 * What `period` of an add-on has of an amount named for a whole cycle: all of
 * it where the period is one, and its days' share of it where the period is
 * short (`wholeCycleStart`). The account charges an add-on and takes its
 * discounts off by it, and the preview of a cancellation says by it what is
 * saved, so that the three name one amount. A contract counts every period as a
 * whole one (`discountsBeside`).
 */
export function shareOfWholeCycle(
    wholeNet: number,
    period: { readonly start: Date; readonly end: Date },
    cycle: BillingCycle,
    plan: PlanCycles,
): number {
    return computeProration({
        periodStart: wholeCycleStart(period, cycle, plan),
        periodEnd: period.end,
        now: period.start,
        currentPriceNet: 0,
        targetPriceNet: wholeNet,
    }).prorataDeltaNet;
}
