// The platform's contract freeze over what a test hands it by name, with the
// lock on the subscription a tenant's first contract is written under.

import { BookingLock, SubscriptionContractFreezeService } from '../../dist/billing/index.js';

/** An installation the platform finds no subscription of the tenant in. */
const NO_SUBSCRIPTION = async () => null;

/** Each transaction by itself, for a test in which nothing else writes. */
const ONE_AT_A_TIME = { run: (work) => work({}) };

/**
 * The freeze over the parts named. `subscriptionOf` answers the subscription
 * of a tenant as the lock reads it, and as it is read before the lock; a store
 * that tells the two apart comes as `subscriptionRows`, with the `transactions`
 * its lock is held on.
 */
export function aContractFreeze({
    catalogs,
    entitlements,
    contracts,
    source,
    discounts,
    writes,
    subscriptions,
    promoCodes,
    reductions,
    plans,
    notices,
    bookings,
    addOnVersions,
    subscriptionOf = NO_SUBSCRIPTION,
    subscriptionRows = { findByTenantId: subscriptionOf, findByTenantIdLocked: subscriptionOf },
    transactions = ONE_AT_A_TIME,
}) {
    const lock = new BookingLock(transactions, subscriptionRows, null, { invalidateTenant() {} });
    return new SubscriptionContractFreezeService(
        catalogs,
        entitlements,
        contracts,
        source,
        discounts,
        writes,
        subscriptions,
        promoCodes,
        reductions,
        plans,
        notices,
        bookings,
        lock,
        addOnVersions,
        subscriptionRows,
    );
}
