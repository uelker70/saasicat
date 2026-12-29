// The tenant's billing routes as `TenantBillingModule` composes them, over the
// ports a test names: the controller, and the cancellation service it projects
// and declares cancellations through, built from the same ports.

import {
    AddOnsBesideAChangeService,
    OnboardingAddOnsService,
    SubscriptionCancellationService,
    TenantBillingController,
} from '../../dist/billing/index.js';
import { bookingLockOver } from './subscription-bundle-routes.js';

/**
 * The cancellation service over `ports`, each named as the module provides it.
 * A port left out is absent, as where the application wires none;
 * `noticeDays` left out is no notice period. Declared under
 * `ports.bookingLock`, or the lock `bookingLockOver(ports)` builds;
 * `ports.dueChanges` is the run that makes scheduled changes, `ports.dueMoves`
 * the one that makes the moves of retired versions, and `ports.dueAddOnSteps` the
 * one that makes what is due on the add-ons.
 */
export function cancellationsOver(ports) {
    return new SubscriptionCancellationService(
        ports.subscriptionUsage,
        ports.subscriptionWrite,
        ports.noticeDays,
        ports.contractFreeze,
        ports.auditService,
        ports.retirements,
        ports.contracts,
        ports.settings,
        ports.subscriptionEnds,
        ports.bookingLock ?? bookingLockOver(ports),
        ports.dueChanges,
        ports.bookings,
        ports.charges,
        ports.dueMoves,
        ports.dueAddOnSteps,
        ports.notices,
    );
}

/**
 * What books the add-ons chosen at onboarding, over `ports` as the module
 * provides it where tenant billing reads bookings: under `ports.bookingLock`,
 * or the lock `bookingLockOver(ports)` builds, through `ports.subscriptionBundles`
 * and `ports.addOnBookings`. `ports.onboardingAddOns` where a test names its
 * own, `null` where none is provided.
 */
export function onboardingAddOnsOver(ports) {
    if (ports.onboardingAddOns !== undefined) return ports.onboardingAddOns;
    return new OnboardingAddOnsService(
        ports.bookingLock ?? bookingLockOver(ports),
        ports.subscriptionUsage,
        ports.addOnBookings ?? new AddOnsBesideAChangeService(),
        ports.subscriptionBundles ?? null,
    );
}

/**
 * The controller over `ports`, as `cancellationsOver` and
 * `onboardingAddOnsOver` read them, and over `ports.cancellations` where a
 * test holds the service it projects and declares through. Its changes of
 * plan are written under `ports.bookingLock`, or the lock
 * `bookingLockOver(ports)` builds; `ports.contracts` is the contract store an
 * activation reads, `ports.dueChanges` the run that makes scheduled changes,
 * `ports.dueMoves` the one that makes the moves of retirements,
 * `ports.dueAddOnSteps` the one that makes what is due on the add-ons, and
 * `ports.notices` the store an activation records its contract as due in.
 */
export function tenantBillingRoutes(ports) {
    const cancellations = ports.cancellations ?? cancellationsOver(ports);
    return new TenantBillingController(
        ports.entitlements,
        ports.planPreview,
        ports.subscriptionUsage,
        ports.usageSnapshot,
        ports.subscriptionWrite,
        ports.tenantIdResolver,
        ports.userIdResolver,
        ports.blockedPlans,
        ports.promoCodes,
        ports.auditService,
        ports.userEmailResolver,
        ports.auditContextResolver,
        onboardingAddOnsOver(ports),
        ports.contractFreeze,
        ports.trialProjection,
        ports.charges,
        ports.versionOffers,
        ports.versionSwitches,
        ports.retirementSwitches,
        ports.settings,
        cancellations,
        ports.coveredAddOnEnds,
        ports.bookingLock ?? bookingLockOver(ports),
        ports.contracts,
        ports.dueChanges,
        ports.dueMoves,
        ports.dueAddOnSteps,
        ports.notices,
    );
}
