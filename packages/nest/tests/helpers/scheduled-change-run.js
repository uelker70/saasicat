// The run that makes a scheduled change on its date, as the tenant-billing
// module composes it, over the ports a test names, and the lock it writes each
// tenant's change under.

import { PendingPlanMaterializationService } from '../../dist/billing/index.js';
import { bookingLockOver } from './subscription-bundle-routes.js';

/** A subscription store that reads none: the lock then stands on no subscription, and nothing moves it. */
const NO_SUBSCRIPTION = { findForTenant: async () => null };

/**
 * The run over `ports`, each named as the constructor names it: `query`,
 * `writes`, `entitlements`, `contractFreeze`, `rlsBypass`, `usage`, `audit`,
 * `settings`, `addOns`, `addOnEnds`, `charges`, `dueMoves` and `dueAddOnSteps`. A
 * port left out is absent, as where the application wires none. The lock, which the module
 * always provides, is `ports.lock`, or else `bookingLockOver` the subscription
 * `usage` reads, the bookings of `bookings`, the contracts of `contracts` and
 * the transactions of `transactions`, dropping the cache of `entitlements`.
 */
export function scheduledChangeRun(ports) {
    return new PendingPlanMaterializationService(
        ports.query,
        ports.writes,
        ports.entitlements,
        ports.contractFreeze ?? null,
        ports.rlsBypass ?? null,
        ports.usage ?? null,
        ports.audit ?? null,
        ports.settings ?? null,
        ports.addOns ?? null,
        ports.addOnEnds ?? null,
        ports.lock ??
            bookingLockOver({
                subscriptionUsage: ports.usage ?? NO_SUBSCRIPTION,
                entitlements: ports.entitlements,
                transactions: ports.transactions,
                bookings: ports.bookings,
                contracts: ports.contracts,
            }),
        ports.charges ?? null,
        ports.dueMoves ?? null,
        ports.dueAddOnSteps ?? null,
    );
}

/**
 * The subscription `record` as the usage port reads it while it schedules the
 * `due` change the run's query found: the run makes a change only where the
 * subscription still schedules it.
 */
export function schedulingThe(due, record = {}) {
    return {
        tenantId: due.tenantId,
        pendingPlan: due.pendingPlan,
        pendingBillingCycle: due.pendingBillingCycle ?? null,
        pendingEffectiveAt: due.pendingEffectiveAt,
        pendingChangeVersionId: due.pendingChangeVersionId ?? null,
        ...record,
    };
}
