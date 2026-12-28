import { BILLING_ERROR_CODES, CONTRACT_ERROR_CODES } from './error-codes.js';
import type { PersistenceRefusal } from './errors.js';
import { refusal } from './refusal.js';
import type { SubscriptionContractStatus } from './subscription-contract.types.js';

// What a subscription write finds when the subscription is no longer what its
// caller read. The platform reads first and answers these cases itself; an
// adapter meets them when a concurrent request changed the row in between.

/** The tenant has no subscription to write to. */
export function subscriptionGone(tenantId: string): PersistenceRefusal {
    return refusal(BILLING_ERROR_CODES.SUBSCRIPTION_NOT_FOUND, 'gone', { tenantId });
}

/**
 * The plan to bind has no version in effect at `asOf`, named here as its UTC
 * day; the platform names it in the installation's zone when it answers.
 */
export function noActivePlanVersion(planId: string, asOf: Date): PersistenceRefusal {
    return refusal(
        BILLING_ERROR_CODES.NO_ACTIVE_PLAN_VERSION,
        'gone',
        { planId, asOf: asOf.toISOString().slice(0, 10) },
        { asOf },
    );
}

/** The plan to bind is not in the catalogue, or was retired in the meantime. */
export function planNotInCatalog(planKey: string): PersistenceRefusal {
    return refusal(BILLING_ERROR_CODES.PLAN_NOT_IN_CATALOG, 'gone', { planKey });
}

/** The booking to cancel does not exist. */
export function subscriptionBundleGone(subscriptionBundleId: string): PersistenceRefusal {
    return refusal(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_NOT_FOUND, 'gone', {
        subscriptionBundleId,
    });
}

/** The booking to cancel was cancelled first, by another request. */
export function subscriptionBundleAlreadyCancelled(
    subscriptionBundleId: string,
): PersistenceRefusal {
    return refusal(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED, 'moved', {
        subscriptionBundleId,
    });
}

/**
 * The booking to end stands elsewhere than its caller read it: another request
 * moved it to another version or to another period, or scheduled or cleared a
 * switch, first.
 */
export function subscriptionBundleMovedMeanwhile(subscriptionBundleId: string): PersistenceRefusal {
    return refusal(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_VERSION_MOVED, 'moved', {
        subscriptionBundleId,
    });
}

/**
 * The contract to end is over already: terminated, or replaced by a successor
 * — by another caller, where the one that ends it read it still running.
 */
export function subscriptionContractClosed(
    contractId: string,
    status: SubscriptionContractStatus,
): PersistenceRefusal {
    return refusal(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_ALREADY_CLOSED, 'moved', {
        contractId,
        status,
    });
}

/** No contract of the tenant named carries the id. */
export function subscriptionContractGone(contractId: string): PersistenceRefusal {
    return refusal(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_NOT_FOUND, 'gone', { contractId });
}
