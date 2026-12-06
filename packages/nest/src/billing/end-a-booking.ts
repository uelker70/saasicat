// Ending a running booking at a moment, and putting it back where what had to
// follow the end could not be written. One way for every path that ends a
// booking before its term: a feature withdrawal's end at once, and a change
// that holds every feature of the add-on.

import type { SubscriptionBundleRecord, SubscriptionBundleRepository } from '@saasicat/core';

/** A booking's cancellation as read before it was ended: none, or one for a later date. */
export interface BookingCancellation {
    readonly subscriptionBundleId: string;
    readonly canceledAt: Date | null;
    readonly canceledEffectiveAt: Date | null;
}

/** What a booking's cancellation was when it was read, to put it back to. */
export function bookingCancellationOf(booking: SubscriptionBundleRecord): BookingCancellation {
    return {
        subscriptionBundleId: booking.id,
        canceledAt: booking.canceledAt,
        canceledEffectiveAt: booking.canceledEffectiveAt,
    };
}

/** When a booking's declared cancellation lands, or null where none is declared. */
export function declaredEndOf(booking: SubscriptionBundleRecord): Date | null {
    return booking.canceledAt === null ? null : (booking.canceledEffectiveAt ?? booking.canceledAt);
}

/**
 * Whether the store can bring the cancellation `booking` was read with
 * forward to an earlier moment: it has `endNow`, and the cancellation names
 * its end in `canceledEffectiveAt`, which that guarded write compares. A
 * booking with no cancellation is ended by `cancel` and needs neither.
 */
export function canBringForward(
    bookings: Pick<SubscriptionBundleRepository, 'endNow'>,
    booking: SubscriptionBundleRecord,
): boolean {
    return typeof bookings.endNow === 'function' && booking.canceledEffectiveAt !== null;
}

/**
 * Ends `booking` at `at`: one with no cancellation is cancelled to that
 * moment; one cancelled for `declared` has that end brought forward, and only
 * while it still lands then. Whether it ended — false where the cancellation
 * moved since it was read, and nothing was written. The caller has asked
 * `canBringForward` for a declared end.
 */
export async function endBookingAt(
    bookings: Pick<SubscriptionBundleRepository, 'cancel' | 'endNow'>,
    booking: SubscriptionBundleRecord,
    declared: Date | null,
    at: Date,
): Promise<boolean> {
    if (declared) {
        const ended = await bookings.endNow!(booking.id, {
            at,
            expectedCanceledEffectiveAt: declared,
        });
        return Boolean(ended);
    }
    await bookings.cancel(booking.id, { canceledAt: at, canceledEffectiveAt: at });
    return true;
}

/**
 * Puts the booking ended at `at` back on the cancellation it was read with:
 * true where that was written, otherwise why not — the store cannot put a
 * booking back, the booking ends otherwise by now, or the write failed.
 */
export async function putBookingBack(
    bookings: Pick<SubscriptionBundleRepository, 'restoreCancellation'> | null,
    { subscriptionBundleId, ...cancellation }: BookingCancellation,
    at: Date,
): Promise<true | string> {
    try {
        const back = await bookings?.restoreCancellation?.(subscriptionBundleId, {
            endedAt: at,
            ...cancellation,
        });
        if (back) return true;
        return back === undefined
            ? 'the booking store cannot put a booking back'
            : 'it ends otherwise by now';
    } catch (error) {
        return String(error);
    }
}
