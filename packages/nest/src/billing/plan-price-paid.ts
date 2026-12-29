// What a subscriber pays for their plan in the period they are in, as a
// change made now is priced against it.

import type { SubscriptionContractRepository } from '@saasicat/core';

import { netLeftBehind, type MissedMove } from './charges/a-move-that-comes-no-more.js';

/** The plan a subscriber is on as a change reads it, at the moment of the change. */
export interface PlanInARhythm {
    readonly tenantId: string;
    readonly plan: string;
    readonly cycle: string;
    readonly now: Date;
}

/** How a change made now leaves the plan version the subscriber is on. */
export interface PlanVersionLeft {
    /** The due move of a retirement the change takes the place of; null where none is. */
    readonly move: MissedMove | null;
    /** When the period the change is made in began. */
    readonly periodStart: Date;
    /** The version the change binds; null where nothing reads versions. */
    readonly targetVersionId: string | null;
}

/**
 * The net price of the plan line in the contract in force, when it is for
 * `plan` billed in `cycle` — what the customer pays for the period they are
 * in. Null without contracts, or where the line is for another plan or
 * rhythm: a freeze is optional and does not stop the change it follows when
 * it fails, so the contract in force can still describe the plan before.
 * The caller then prices from the catalogue.
 *
 * Where the change takes the place of a retirement's move that was due, the plan
 * counts at what the subscriber was told it costs from the date on, by the rule the
 * account charges the difference by (`netLeftBehind`).
 */
export async function planPricePaid(
    contracts: Pick<SubscriptionContractRepository, 'findActiveByTenantId'> | null,
    { tenantId, plan, cycle, now }: PlanInARhythm,
    { move, periodStart, targetVersionId }: PlanVersionLeft,
): Promise<number | null> {
    const contract = await contracts?.findActiveByTenantId(tenantId, now);
    const planLine = contract?.lineItems.find((line) => line.kind === 'plan');
    if (!contract || !planLine || planLine.sourceKey !== plan) return null;
    if (planLine.billingCycle !== cycle.toLowerCase()) return null;
    return netLeftBehind(
        move ? [move] : [],
        { contract, line: planLine, start: periodStart },
        { line: { sourceVersionId: targetVersionId }, at: now },
    );
}
