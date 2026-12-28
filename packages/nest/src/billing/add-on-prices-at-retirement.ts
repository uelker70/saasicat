// What an add-on costs from a retirement's date (`SC-PRIC-154`), as the
// platform says it before the date: to the operator and the subscriber with the
// retirement, in its reminder, and in the preview of an add-on booked since.
//
// Its price can hang on the plan it is booked beside, so a move to another plan
// changes it, dearer or cheaper. The first period that costs the new price is
// the first of the add-on's own that begins on the date or after it: its
// periods need not begin on the day the plan's do.

import {
    dayInZone,
    type AddOnPriceAtRetirement,
    type BillingCycle,
    type BookingPriceAtRetirement,
    type BundleRepository,
    type BundleVersionRow,
    type SubscriptionBundleRecord,
} from '@saasicat/core';

import { momentBefore } from './a-change-a-run-makes.js';
import type { AddOnAhead, PlanAhead } from './add-on-fits-plan.js';
import { versionIdAt } from './add-on-version-at.js';
import { resolveBundlePriceNet } from './bundle-price.js';
import {
    bookingOverBy,
    bookingPeriodEndOf,
    type RetiringBooking,
} from './bundle-retirement-reach.js';
import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { leavesTheVersionBy, rhythmAt, type RetiringSubscription } from './retirement-reach.js';

/** The move a retirement makes, as far as an add-on's price hangs on it. */
export interface MoveToTheReplacement {
    readonly planKey: string;
    /** When the subscription moves. */
    readonly at: Date;
}

/**
 * When the first period of `booking` begins that costs what it costs beside
 * the replacement; null where the booking ends before one does.
 */
export function firstPeriodAtTheNewPrice(
    booking: RetiringBooking,
    sub: RetiringSubscription,
    move: MoveToTheReplacement,
    timeZone: string,
): Date | null {
    const from = bookingPeriodEndOf(booking, sub, move.at, timeZone) ?? move.at;
    return bookingOverBy(booking, cancellationLandsAt(sub), from) ? null : from;
}

/**
 * Each of `bookings` that costs another amount once `sub` has moved, with both
 * prices and the day the new one begins. One that costs the same is left out,
 * as is one that ends before a period at the new price begins, and one whose
 * version cannot be read. Each is priced on the version it runs on by then
 * (`versionIdAt`), `told` the retirements of their own its bookings were told of.
 */
export async function addOnsRepricedBy(
    move: MoveToTheReplacement,
    sub: RetiringSubscription,
    bookings: readonly SubscriptionBundleRecord[],
    {
        versions,
        told,
        timeZone,
    }: {
        readonly versions: Pick<BundleRepository, 'findVersionById'>;
        readonly told: readonly AddOnAhead[];
        readonly timeZone: string;
    },
): Promise<AddOnPriceAtRetirement[]> {
    if (move.planKey === sub.plan) return [];
    const repriced: AddOnPriceAtRetirement[] = [];
    for (const booking of bookings) {
        const from = firstPeriodAtTheNewPrice(booking, sub, move, timeZone);
        if (!from) continue;
        const [held, next] = await Promise.all([
            versions.findVersionById(versionIdAt(booking, momentBefore(move.at), told)),
            versions.findVersionById(versionIdAt(booking, from, told)),
        ]);
        if (!held || !next) continue;
        const billingCycle = booking.billingCycle ?? rhythmAt(sub, move.at);
        const heldNet = resolveBundlePriceNet(held, sub.plan, billingCycle);
        const priceNet = resolveBundlePriceNet(next, move.planKey, billingCycle);
        if (heldNet === null || priceNet === null || heldNet === priceNet) continue;
        repriced.push({
            subscriptionBundleId: booking.id,
            bundleName: held.label,
            billingCycle,
            heldNet,
            priceNet,
            fromDay: dayInZone(from, timeZone),
        });
    }
    return repriced;
}

/** An add-on booked now, as its price from a retirement's date is asked. */
export interface AddOnToBook {
    readonly version: BundleVersionRow;
    readonly billingCycle: BillingCycle;
    /** The end of the first period; null where the plan has none to align to. */
    readonly firstPeriodEnd: Date | null;
    /** What a period costs beside the plan the subscription is on. */
    readonly priceNet: number | null;
}

/**
 * What an add-on booked now beside `sub` costs once a retirement the
 * subscriber was told of has moved it, from `ahead`, the plans it is set to
 * move to. Null where no retirement moves it to another plan, where a change of
 * its own takes it off the version first, where the add-on ends before a period
 * at the new price begins, and where it costs the same.
 */
export function bookingPriceAtRetirement(
    { version, billingCycle, firstPeriodEnd, priceNet: priceNow }: AddOnToBook,
    sub: RetiringSubscription,
    ahead: readonly PlanAhead[],
    timeZone: string,
): BookingPriceAtRetirement | null {
    const replacement = ahead.find(({ by }) => by === 'retirement');
    if (!replacement || replacement.version === undefined) return null;
    const { planKey, from: movesAt } = replacement;
    if (planKey === sub.plan || leavesTheVersionBy(sub, movesAt)) return null;
    const from = firstPeriodAtTheNewPrice(
        {
            billingCycle,
            currentPeriodEnd: firstPeriodEnd,
            canceledAt: null,
            canceledEffectiveAt: null,
            pendingVersionEffectiveAt: null,
        },
        sub,
        { planKey, at: movesAt },
        timeZone,
    );
    const priceNet = resolveBundlePriceNet(version, planKey, billingCycle);
    if (!from || priceNet === null || priceNet === priceNow) return null;
    return {
        planDay: dayInZone(movesAt, timeZone),
        planKey,
        planVersion: replacement.version,
        fromDay: dayInZone(from, timeZone),
        priceNet,
    };
}
