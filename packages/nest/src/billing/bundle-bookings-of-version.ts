import type {
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionUsagePort,
    TenantSubscriptionUsage,
} from '@saasicat/core';

import { subscriptionsById } from './subscriptions-by-id.js';

/** The bookings on one add-on version by id, and their subscriptions by id. */
export interface BookingsOnVersion {
    readonly bookings: Map<string, SubscriptionBundleRecord>;
    readonly owners: Map<string, TenantSubscriptionUsage>;
}

/**
 * Every booking of the add-on version `bundleVersionId`, in every tenant and
 * whatever its state, and the subscription each belongs to — read inside the
 * caller's RLS bypass. A booking whose subscription cannot be read has no
 * owner here.
 *
 * Both ports are optional on their interfaces; what reads this is refused at
 * start-up without them, or not started.
 */
export async function bookingsOfVersion(
    bookings: Pick<SubscriptionBundleRepository, 'listOfVersion'>,
    subscriptions: Pick<SubscriptionUsagePort, 'listByIds'>,
    bundleVersionId: string,
): Promise<BookingsOnVersion> {
    const rows = await bookings.listOfVersion!(bundleVersionId);
    return {
        bookings: new Map(rows.map((row) => [row.id, row])),
        owners: await ownersOf(subscriptions, rows),
    };
}

/** The subscription each of `rows` belongs to, by id, read inside the caller's RLS bypass. */
export async function ownersOf(
    subscriptions: Pick<SubscriptionUsagePort, 'listByIds'>,
    rows: readonly SubscriptionBundleRecord[],
): Promise<Map<string, TenantSubscriptionUsage>> {
    return subscriptionsById(
        subscriptions,
        rows.map((row) => row.subscriptionId),
    );
}
