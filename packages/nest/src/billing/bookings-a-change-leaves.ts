// The bookings of a subscription as a change leaves them, for the contract
// composed before the change is written. Pure: the caller reads the bookings
// with the versions they are on, and says which of them the change ends.
//
// Two readings of the same bookings, because a change made late takes effect
// on the day it was scheduled for and its contract may begin after that. A line
// stands for each booking that ran past that day, one that ended since
// included: the contract prices its periods from there (`contractsAsPriced`),
// and without a line they would be charged under none. What the contract grants
// is counted on the day it begins.

import type { SubscriptionBundleRecord } from '@saasicat/core';

import type { ChangeOfAContract } from './contract-freeze.tokens.js';
import type { CoveredAddOnEnd } from './covered-add-on-lines.js';
import { endOf, type CoveredAddOn } from './end-covered-add-ons.js';
import { runsPast, type BookingToConvert } from './trial-conversion.js';

/** A booking a contract is composed beside, and the version it is on. */
export type BookingOnItsVersion = Pick<BookingToConvert, 'booking' | 'version' | 'movedBy'>;

/** The bookings a change ends, by id, and when each does. */
export type EndingBookings = ReadonlyMap<string, Date>;

/** The bookings of a subscription once a change has ended those it ends. */
export interface BookingsLeft {
    /** Those that ran past the moment the change takes effect: the contract carries a line for each. */
    readonly billed: readonly BookingOnItsVersion[];
    /** Those that run as the contract begins: it grants what they bring. */
    readonly granted: readonly BookingOnItsVersion[];
}

/**
 * `bookings` as a change that ends those `ending` names leaves them: each of
 * these ended as the change writes it, at the moment named or when it began,
 * where that is later (`endOf`).
 */
export function endedByTheChange(
    bookings: readonly SubscriptionBundleRecord[],
    ending: EndingBookings,
): SubscriptionBundleRecord[] {
    return bookings.map((booking) => {
        const at = ending.get(booking.id);
        if (!at) return booking;
        const endedAt = endOf(booking, at);
        return { ...booking, canceledAt: endedAt, canceledEffectiveAt: endedAt };
    });
}

/** `bookings` with the one a change moves on the version it moves it `to`; all as they are where it moves none. */
export function movedByTheChange(
    bookings: readonly SubscriptionBundleRecord[],
    moved: ChangeOfAContract['addOnMoved'],
): readonly SubscriptionBundleRecord[] {
    if (!moved) return bookings;
    return bookings.map((booking) =>
        booking.id === moved.subscriptionBundleId
            ? { ...booking, bundleVersionId: moved.to }
            : booking,
    );
}

/** When a change takes effect, and when the contract it ends in begins: then, or later where one began since. */
export interface MomentsOfAChange {
    readonly takesEffectAt: Date;
    readonly contractFrom: Date;
}

/**
 * Which of `bookings` the contract of a change names, less those the change
 * itself ends as it takes effect (`ending`), and which it grants. One the change
 * ends may have begun after the change took effect, and so ended past that moment
 * too; it is still not agreed to beside a plan that includes it. One that ran on
 * until an add-on booked since came to hold it is owed for those days, and named.
 */
export function bookingsLeft(
    bookings: readonly BookingOnItsVersion[],
    ending: EndingBookings,
    { takesEffectAt, contractFrom }: MomentsOfAChange,
): BookingsLeft {
    const running = (at: Date) => bookings.filter(({ booking }) => runsPast(booking, at));
    return {
        billed: running(takesEffectAt).filter(
            ({ booking }) => !ending.has(booking.id) || runsPast(booking, booking.startedAt),
        ),
        granted: running(contractFrom),
    };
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
