// That the tenant's state moved because of something done on this page, said to
// everything on the page that shows what follows from it: whether and why the
// tenant is held back, its subscription, contracts and add-ons, what it may
// use. Each of them reads on its own clock, or once; a return taken out in the
// banner would otherwise leave the plan page showing the ended subscription,
// and a plan changed there the menu without the features it brings.
//
// The shipped composables follow it by themselves
// (`vue/reread-when-tenant-moves.ts`). An application hears it for what it
// reads itself — a store of entitlements of its own —, and tells it where a
// page of its own moved the state.

type Listener = () => void;

const listeners = new Set<Listener>();

/**
 * Says that the tenant's state moved, or may have: everything on the page that
 * follows it reads again. `except` is the caller's own listener, where it
 * reads again by itself.
 */
export function announceTenantAccessChanged(except?: () => void): void {
    for (const listener of listeners) {
        if (listener !== except) listener();
    }
}

/**
 * Hears every announcement — a subscription taken out again, cancelled or
 * ended at once, its plan or its version changed, an add-on booked, cancelled
 * or taken back, a payment started on this page —; returns what stops hearing
 * it.
 */
export function onTenantAccessChanged(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
