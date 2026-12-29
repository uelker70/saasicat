// The writes that move a booking to another version of its add-on, at once or
// scheduled, over bookings a test keeps in memory. Claimed as the adapters
// claim them: only on the version it was read on, with its cancellation as it
// was read. The rows are changed in place, so a transaction runner over them
// (`transactionsOver`) takes a write back.

import { cancellationStandsAsRead } from '@saasicat/core';

/**
 * Those methods over `bookings`, the rows themselves. `write(name)` is called
 * before each write, and what it throws the store throws.
 */
export function movingBookings(bookings, write = () => {}) {
    const claimed = (id, from, whileCancellation) => {
        const booking = bookings.find((one) => one.id === id);
        const stands =
            booking?.bundleVersionId === from &&
            (!whileCancellation || cancellationStandsAsRead(booking, whileCancellation));
        return stands ? booking : null;
    };
    const rows = (matches) => bookings.filter(matches).map((one) => ({ ...one }));
    return {
        async moveToVersion(id, from, to, { whileCancellation } = {}) {
            write('moveToVersion');
            const booking = claimed(id, from, whileCancellation);
            return booking && { ...Object.assign(booking, { bundleVersionId: to }) };
        },
        async scheduleVersion(id, { from, to, effectiveAt, agreement, whileCancellation }) {
            write('scheduleVersion');
            const booking = claimed(id, from, whileCancellation);
            if (!booking || booking.pendingBundleVersionId) return null;
            Object.assign(booking, {
                pendingBundleVersionId: to,
                pendingVersionEffectiveAt: effectiveAt,
                pendingAgreement: agreement,
            });
            return { ...booking };
        },
        async unscheduleVersion(id, to) {
            const booking = bookings.find((one) => one.id === id);
            if (booking?.pendingBundleVersionId !== to) return null;
            Object.assign(booking, {
                pendingBundleVersionId: null,
                pendingVersionEffectiveAt: null,
                pendingAgreement: null,
            });
            return { ...booking };
        },
        listScheduledVersionsDue: async (asOf) =>
            rows((one) => one.pendingBundleVersionId && one.pendingVersionEffectiveAt <= asOf).sort(
                (one, other) => one.pendingVersionEffectiveAt - other.pendingVersionEffectiveAt,
            ),
        listOfVersion: async (versionId) => rows((one) => one.bundleVersionId === versionId),
    };
}
