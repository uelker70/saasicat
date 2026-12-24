// The bookings of a subscription as a change leaves them, for the contract
// composed before the change is written. Pure: the caller reads the bookings
// with the versions they are on, and says which of them the change ends.
//
// Two readings of the same bookings, because a contract may begin before it is
// written: a change made late takes effect on the day it was scheduled for. A
// line stands for each booking that runs as the contract is written — one that
// ended in between is charged under the contract before. What the contract
// grants is counted on the day it begins, where that booking still ran.

import type { SubscriptionBundleRecord } from '@saasicat/core';

import type { CoveredAddOnEnd } from './covered-add-on-lines.js';
import { endOf, type CoveredAddOn } from './end-covered-add-ons.js';
import { runsPast, type BookingToConvert } from './trial-conversion.js';

/** A booking a contract is composed beside, and the version it is on. */
export type BookingOnItsVersion = Pick<BookingToConvert, 'booking' | 'version' | 'movedBy'>;

/** The bookings of a subscription once a change has ended those it ends. */
export interface BookingsLeft {
    /** Those that run as the contract is written: it carries a line for each. */
    readonly billed: readonly BookingOnItsVersion[];
    /** Those that run as the contract takes effect: it grants what they bring. */
    readonly granted: readonly BookingOnItsVersion[];
}

/**
 * `bookings` as a change that takes effect at `at` leaves them once it has
 * ended those `ending` names: each of these ended as the change writes it, at
 * that moment or when it began, where that is later (`endOf`).
 */
export function endedByTheChange(
    bookings: readonly SubscriptionBundleRecord[],
    ending: ReadonlySet<string>,
    at: Date,
): SubscriptionBundleRecord[] {
    return bookings.map((booking) => {
        if (!ending.has(booking.id)) return booking;
        const endedAt = endOf(booking, at);
        return { ...booking, canceledAt: endedAt, canceledEffectiveAt: endedAt };
    });
}

/** Which of `bookings` a contract from `effectiveFrom`, written at `now`, names and which it grants. */
export function bookingsLeft(
    bookings: readonly BookingOnItsVersion[],
    effectiveFrom: Date,
    now: Date,
): BookingsLeft {
    const running = (at: Date) => bookings.filter(({ booking }) => runsPast(booking, at));
    return { billed: running(now), granted: running(effectiveFrom) };
}

/**
 * The ends of `addOns` as the change will record them, read from `bookings` as
 * it leaves them. One whose booking is not among them gives none: no change
 * ends it.
 */
export function endsTheChangeRecords(
    addOns: readonly CoveredAddOn[],
    bookings: readonly SubscriptionBundleRecord[],
): CoveredAddOnEnd[] {
    return addOns.flatMap(({ subscriptionBundleId, bundleName, coveredBy }) => {
        const booking = bookings.find((one) => one.id === subscriptionBundleId);
        if (!booking?.canceledEffectiveAt) return [];
        const { bundleVersionId, canceledEffectiveAt: endedAt } = booking;
        return [{ subscriptionBundleId, bundleVersionId, bundleName, coveredBy, endedAt }];
    });
}
