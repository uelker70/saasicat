import type { SubscriptionEnd, SubscriptionUsagePort } from '@saasicat/core';

import { subscriptionsById } from '../subscriptions-by-id.js';

/**
 * Whether the subscription of each of `ends` is a pilot (`SC-PRIV-030`), by the
 * end's id, read inside the caller's RLS bypass. An end is absent where its
 * subscription is not found, or is another tenant's: the port reads across
 * tenants, and whether this tenant is a pilot is not known then.
 */
export async function pilotsAmongEnds(
    subscriptions: Pick<SubscriptionUsagePort, 'listByIds'>,
    ends: readonly Pick<SubscriptionEnd, 'id' | 'tenantId' | 'subscriptionId'>[],
): Promise<Map<string, boolean>> {
    const found = await subscriptionsById(
        subscriptions,
        ends.map((end) => end.subscriptionId),
    );
    const pilots = new Map<string, boolean>();
    for (const end of ends) {
        const usage = found.get(end.subscriptionId);
        if (usage?.tenantId === end.tenantId) pilots.set(end.id, usage.subscription.isPilot);
    }
    return pilots;
}
