import type {
    BookingCancellationRead,
    BookingPeriodRead,
    BookingVersionRead,
} from './subscription.types.js';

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

/**
 * Whether the period of `booking` still ends when `read` says it did, or there
 * still is none where none was read — the condition a cancellation that carries
 * `whilePeriod` is written under.
 */
export function bookingIsStillInPeriod(
    booking: BookingPeriodRead,
    read: BookingPeriodRead,
): boolean {
    return (
        (booking.currentPeriodEnd?.getTime() ?? null) === (read.currentPeriodEnd?.getTime() ?? null)
    );
}

/**
 * Whether the cancellation of `booking` still stands as `read` says it was
 * read: declared at the same moment and taking effect at the same moment, or
 * none where none was read — the condition a version switch and a first period
 * that carry `whileCancellation` are written under. A booking that ended, was
 * cancelled, or had its cancellation taken back or moved to another day since
 * the read does not.
 */
export function cancellationStandsAsRead(
    booking: BookingCancellationRead,
    read: BookingCancellationRead,
): boolean {
    return (
        (booking.canceledAt?.getTime() ?? null) === (read.canceledAt?.getTime() ?? null) &&
        (booking.canceledEffectiveAt?.getTime() ?? null) ===
            (read.canceledEffectiveAt?.getTime() ?? null)
    );
}
