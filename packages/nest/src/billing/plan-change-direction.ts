// Which way a change of plan goes: to a higher plan or a lower one, to a
// longer rhythm or a shorter one. Pure, and the one answer to it: the plan
// change decides with it what starts today and what waits for the term to end,
// and a return what it may go to while a period charged still runs.

import type { PlanCatalog } from '@saasicat/core';

/** Where the target plan sits against the running one in the catalog order. */
export type PlanDirection = 'UP' | 'DOWN' | 'SAME';

/**
 * Whether the target billing period is longer, shorter or the same.
 *
 * Its own answer, deliberately. `changeType` collapses "a better plan" and "a
 * shorter commitment" into one word, and the two have opposite consequences: a
 * higher plan may start today, a shorter period may not — it would end a term
 * the customer is still inside. Asked as one question, moving from a yearly
 * STARTER to a monthly PRO reads as `UPGRADE`, applies immediately, and ends
 * the yearly commitment early. That is the case this split exists for.
 */
export type CycleDirection = 'LONGER' | 'SHORTER' | 'SAME';

/** Catalog order decides which plan is higher; equal keys are `SAME`. */
export function planDirectionOf(
    catalog: PlanCatalog,
    currentPlan: string,
    targetPlan: string,
): PlanDirection {
    if (currentPlan === targetPlan) return 'SAME';
    return planRank(catalog, targetPlan) > planRank(catalog, currentPlan) ? 'UP' : 'DOWN';
}

/**
 * YEARLY is the longer commitment; anything else is compared against it.
 *
 * Written as a comparison rather than a pair of equality checks so a third
 * cycle — quarterly is the one that keeps being asked for — orders itself
 * instead of falling into `SAME` and quietly becoming immediate.
 */
export function cycleDirectionOf(currentCycle: string, targetCycle: string): CycleDirection {
    const rank = (cycle: string): number => (cycle === 'YEARLY' ? 1 : 0);
    const [from, to] = [rank(currentCycle), rank(targetCycle)];
    if (to === from) return 'SAME';
    return to > from ? 'LONGER' : 'SHORTER';
}

/** Catalog order = rank. Non-marketed plans go to the end, in catalog order among themselves. */
function planRank(catalog: PlanCatalog, planId: string): number {
    const plans = catalog.plans ?? [];
    const idx = plans.findIndex((p) => p.id === planId);
    if (idx === -1) return Number.POSITIVE_INFINITY;
    const plan = plans[idx]!;
    if (plan.marketed === false) return plans.length + idx;
    return idx;
}
