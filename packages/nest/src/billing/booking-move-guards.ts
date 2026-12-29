// What both runs that move a booking on its date — a retirement's move, and a
// switch taken for the end of its term — ask of a booking that ended first: the
// periods the journal held back for the move are charged at the version it ran
// on, asked for by the run that finds it so. The move itself is written with its
// contract or not at all (`makeTheStepOfAnAddOn`).

import type { Logger } from '@nestjs/common';
import type { SubscriptionUsagePort } from '@saasicat/core';

import type { SubscriberChargeService } from './charges/subscriber-charge.service.js';

/** A booking a move was due for, and whose it is. */
export interface UnmovedBooking {
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly subscriptionBundleId: string;
}

/**
 * Asks the journal for the periods of a booking that ran past the moment it
 * was to move and ended before a run moved it. They waited for the move while
 * the booking ran, and wait no more now that it has ended; nothing else need
 * ask for them again where the subscription has ended too.
 *
 * `unreachable` where the tenant is on another subscription now: the journal
 * charges the one it is on, and cannot reach the booking's periods. `failed`
 * where a store failed, for the run to ask again: it never throws, so the run
 * goes on with the other bookings. A trial is charged nothing.
 */
export async function chargeWhatItRanOn(
    subscriptions: Pick<SubscriptionUsagePort, 'findForTenant'>,
    charges: Pick<SubscriberChargeService, 'recordDueCharges'> | null,
    logger: Logger,
    booking: UnmovedBooking,
): Promise<'charged' | 'unreachable' | 'failed'> {
    try {
        const sub = await subscriptions.findForTenant(booking.tenantId);
        if (sub?.id !== booking.subscriptionId) {
            logger.warn(
                `Booking ${booking.subscriptionBundleId} of tenant ${booking.tenantId} ended ` +
                    `before it moved, on subscription ${booking.subscriptionId}, which the ` +
                    'tenant is no longer on. Its periods from the moment it was to move are not ' +
                    'charged from here.',
            );
            return 'unreachable';
        }
        if (sub.status === 'TRIAL' || !charges) return 'charged';
        await charges.recordDueCharges(booking.tenantId);
        return 'charged';
    } catch (error) {
        logger.error(
            `Recording the charges of booking ${booking.subscriptionBundleId}, which ended ` +
                `before it moved (tenant ${booking.tenantId}), failed: ${String(error)}`,
        );
        return 'failed';
    }
}
