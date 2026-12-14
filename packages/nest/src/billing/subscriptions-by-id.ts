import type { SubscriptionUsagePort, TenantSubscriptionUsage } from '@saasicat/core';

/** How many subscriptions one read asks for: a query binds a bounded number of values. */
const IDS_PER_READ = 1000;

/**
 * The subscriptions `subscriptionIds`, in whichever tenant, each by its id;
 * one that names none is absent. Read inside the caller's RLS bypass, in as
 * few reads as the number of ids allows. Whoever asks on behalf of one tenant
 * checks whose each is: the port answers across tenants.
 *
 * `listByIds` is optional on its interface; what reads this is refused at
 * start-up without it, or not started.
 */
export async function subscriptionsById(
    subscriptions: Pick<SubscriptionUsagePort, 'listByIds'>,
    subscriptionIds: readonly string[],
): Promise<Map<string, TenantSubscriptionUsage>> {
    const ids = [...new Set(subscriptionIds)];
    const found: TenantSubscriptionUsage[] = [];
    for (let start = 0; start < ids.length; start += IDS_PER_READ) {
        found.push(...(await subscriptions.listByIds!(ids.slice(start, start + IDS_PER_READ))));
    }
    return new Map(found.map((usage) => [usage.subscription.id, usage]));
}
