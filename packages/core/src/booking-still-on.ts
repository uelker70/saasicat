import type { BookingVersionRead } from './subscription.types.js';

/**
 * Whether `booking` still stands where `read` says it was read: on the same
 * version, with the same switch scheduled for the same moment, or none — the
 * condition an end that carries `whileOn` is written under.
 */
export function bookingIsStillOn(booking: BookingVersionRead, read: BookingVersionRead): boolean {
    return (
        booking.bundleVersionId === read.bundleVersionId &&
        (booking.pendingBundleVersionId ?? null) === (read.pendingBundleVersionId ?? null) &&
        (booking.pendingVersionEffectiveAt?.getTime() ?? null) ===
            (read.pendingVersionEffectiveAt?.getTime() ?? null)
    );
}
