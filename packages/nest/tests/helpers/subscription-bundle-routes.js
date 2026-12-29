// The tenant's add-on routes as `SubscriptionBundleModule` composes them, over
// the ports a test names, and the lock they book under.

import { BookingLock, buildTenantSubscriptionBundlesController } from '../../dist/billing/index.js';
import { NAMES_AS_WRITTEN } from './features-of-the-code.js';

/** A transaction runner for a store with no connections: the work runs at once, on a context of its own. */
const AT_ONCE = { run: (work) => work({}) };

/** A booking store that holds no booking. */
const NO_BOOKINGS = { listActiveBySubscription: async () => [] };

/** Entitlements nobody caches, so there is nothing to drop, over code that replaced no feature. */
export const NOTHING_CACHED = { invalidateTenant() {}, ...NAMES_AS_WRITTEN };

/**
 * The lock over the subscription the routes read (`ports.subscriptionUsage`),
 * the bookings in `ports.bookings`, or none, and the contracts in
 * `ports.contracts`, or none: a real `BookingLock`, whose
 * transaction excludes nobody, on `ports.transactions` — one that runs the
 * work at once where the test names none — dropping the cache of
 * `ports.entitlements` once a booking commits. A test that races two writers
 * builds its own and hands it in as `ports.bookingLock`.
 */
export function bookingLockOver(ports) {
    // A copy each time, as a database hands one out: a read kept is not
    // moved by a write after it.
    const subscriptionOf = async (tenantId) => {
        const read = await ports.subscriptionUsage.findForTenant(tenantId);
        return read && { ...read };
    };
    return new BookingLock(
        ports.transactions ?? AT_ONCE,
        { findByTenantId: subscriptionOf, findByTenantIdLocked: subscriptionOf },
        ports.bookings ?? NO_BOOKINGS,
        ports.entitlements ?? NOTHING_CACHED,
        ports.contracts ?? null,
    );
}

/**
 * The add-on routes over `ports`, each named as the controller's constructor
 * names it. A port left out is absent, as where the application wires none;
 * the lock, which the module always provides, is `bookingLockOver(ports)`
 * where the test names none.
 */
export function subscriptionBundleRoutes(ports) {
    const Routes = buildTenantSubscriptionBundlesController();
    return new Routes(
        ports.service,
        ports.previewService,
        ports.subscriptionUsage,
        ports.tenantIdResolver,
        ports.contractFreeze,
        ports.charges,
        ports.plansAhead,
        ports.bundleRetirements,
        ports.bundleSwitches,
        ports.versionOffers,
        ports.versionSwitches,
        ports.auditService,
        ports.userIdResolver,
        ports.userEmailResolver,
        ports.auditContextResolver,
        ports.settings,
        ports.addOnBookings,
        ports.listTaxes,
        ports.bookingLock ?? bookingLockOver(ports),
        ports.contractsAhead,
        ports.dueChanges,
        ports.dueMoves,
        ports.dueAddOnSteps,
        ports.planSteps,
    );
}
