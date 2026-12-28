// The two writes that move a booking into a period, over bookings a test keeps
// in memory, claimed as the adapters claim them: only where the booking stands
// in the period it was read in, and its cancellation stands as it was read.

import { cancellationStandsAsRead } from '@saasicat/core';

const at = (moment) => moment?.getTime() ?? null;

/**
 * `openFirstPeriod` and `openNextPeriod` over the bookings `find(id)` answers.
 * `written(write, id, input)` is told each that took.
 */
export function openingPeriodsOf(find, written = () => {}) {
    const opening = (write, stands) => async (id, input) => {
        const booking = find(id);
        if (
            booking?.subscriptionId !== input.subscriptionId ||
            !stands(booking, input) ||
            !cancellationStandsAsRead(booking, input.whileCancellation)
        ) {
            return null;
        }
        booking.currentPeriodStart = input.periodStart;
        booking.currentPeriodEnd = input.periodEnd;
        written(write, id, input);
        return { ...booking };
    };
    return {
        openFirstPeriod: opening(
            'openFirstPeriod',
            ({ currentPeriodStart, currentPeriodEnd }) =>
                currentPeriodStart === null && currentPeriodEnd === null,
        ),
        openNextPeriod: opening(
            'openNextPeriod',
            ({ currentPeriodEnd }, { expectedPeriodEnd }) =>
                at(currentPeriodEnd) === at(expectedPeriodEnd),
        ),
    };
}
