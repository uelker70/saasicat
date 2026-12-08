// What a subscriber pays for their plan in the period they are in, as a
// change made now is priced against it.

import type { SubscriptionContractRepository } from '@saasicat/core';

/**
 * The net price of the plan line in the contract in force, when it is for
 * `plan` billed in `cycle` — what the customer pays for the period they are
 * in. Null without contracts, or where the line is for another plan or
 * rhythm: a freeze is optional and does not stop the change it follows when
 * it fails, so the contract in force can still describe the plan before.
 * The caller then prices from the catalogue.
 */
export async function planPricePaid(
    contracts: Pick<SubscriptionContractRepository, 'findActiveByTenantId'> | null,
    tenantId: string,
    plan: string,
    cycle: string,
    now: Date,
): Promise<number | null> {
    const contract = await contracts?.findActiveByTenantId(tenantId, now);
    const planLine = contract?.lineItems.find((line) => line.kind === 'plan');
    if (!planLine || planLine.sourceKey !== plan) return null;
    if (planLine.billingCycle !== cycle.toLowerCase()) return null;
    return planLine.priceNet;
}
