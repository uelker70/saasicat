import {
    noticeClosesAt,
    type BillingCycle,
    type SubscriptionBundleRecord,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { termEndOf } from './billing-period.js';
import { computeNextBundlePeriod, type BundlePeriodWindow } from './bundle-period.js';
import { computeNextPeriod, type PeriodRollInput } from './version-renewal.js';

/** A subscription's row, as the period it is in is read off it. */
export interface PeriodOfARow extends PeriodRollInput {
    readonly currentPeriodStart: Date | null;
    readonly startedAt: Date | null;
}

/**
 * The period `sub` is in at `now`, or null while it has none: the one its row
 * names while that runs, and once it is over the one the renewal opens
 * (`computeNextPeriod`), whether or not the job has come. The account charges
 * a change made in between for what is left of that period, so whatever quotes
 * one reads its period here.
 *
 * A subscription that has ended is in none that runs: the period named is over
 * at `now`, and no day of it is left.
 */
export function periodRunningNow(sub: PeriodOfARow, now: Date): { start: Date; end: Date } | null {
    if (sub.currentPeriodEnd === null) return null;
    const next = computeNextPeriod(sub, now);
    return next
        ? { start: next.currentPeriodStart, end: next.currentPeriodEnd }
        : { start: sub.currentPeriodStart ?? sub.startedAt ?? now, end: sub.currentPeriodEnd };
}

/**
 * Whether the renewal that opens the period `sub` is in at `now` is still to
 * come. A change made until then in the same rhythm is charged together with
 * that period, on one invoice, so no gross of its own can be named beside its
 * net.
 */
export function awaitsItsRenewal(sub: Pick<PeriodOfARow, 'currentPeriodEnd'>, now: Date): boolean {
    return sub.currentPeriodEnd !== null && sub.currentPeriodEnd <= now;
}

/**
 * Whether `now` is a later hour of the last day of what ended at `endedAt`, in
 * `timeZone`, the installation's. That day counts in full (`noticeClosesAt`): a
 * cancellation declared on it leaves with the period that ended, as long as no
 * renewal has opened the next one. A period that ends at midnight had its last
 * day before that midnight, so nothing of the day after belongs to it.
 */
export function endedEarlierToday(endedAt: Date, now: Date, timeZone: string): boolean {
    return endedAt <= now && now < noticeClosesAt(endedAt, 0, timeZone);
}

/** What of a subscription says when its term ends. */
type SubscriptionInATerm = PeriodOfARow &
    Pick<SubscriptionUsageRecord, 'status' | 'trialEndsAt' | 'minimumTermUntil'>;

/**
 * When a change of `sub` that waits for the end of its term takes effect
 * (`termEndOf`), read off the period it is in at `now` rather than off the one
 * its row names: dated to a period that is over, the change would reach back
 * over days the plan it replaces ran.
 */
export function endOfTheTermRunningNow(sub: SubscriptionInATerm, now: Date): Date {
    return termEndOf(
        {
            status: sub.status,
            trialEndsAt: sub.trialEndsAt,
            // A trial has no period a renewal follows.
            currentPeriodEnd:
                sub.status === 'TRIAL'
                    ? sub.currentPeriodEnd
                    : (periodRunningNow(sub, now)?.end ?? null),
            minimumTermUntil: sub.minimumTermUntil ?? null,
            startedAt: sub.startedAt,
            currentBillingCycle: sub.billingCycle,
            billingTimeZone: sub.billingTimeZone,
        },
        now,
    );
}

/** What of a subscription's row says which period an add-on beside it is in. */
export type PlanOfABooking = Pick<
    SubscriptionUsageRecord,
    | 'status'
    | 'billingCycle'
    | 'startedAt'
    | 'billingAnchorDay'
    | 'billingTimeZone'
    | 'currentPeriodStart'
    | 'currentPeriodEnd'
    | 'canceledAt'
    | 'canceledEffectiveAt'
>;

/** The rhythm the plan is billed in. */
function rhythmOf(plan: Pick<PlanOfABooking, 'billingCycle'>): BillingCycle {
    // SAFETY: the usage port types it as a string, but the column behind it is
    // the `BillingCycle` enum in the canonical schema, so the database holds it
    // to the two values.
    return plan.billingCycle as BillingCycle;
}

/** A booking's row, as the period it is in is read off it. */
export type PeriodOfABooking = Pick<SubscriptionBundleRecord, 'billingCycle' | 'currentPeriodEnd'> &
    Partial<Pick<SubscriptionBundleRecord, 'canceledAt' | 'canceledEffectiveAt'>>;

/**
 * `booking` in the period it is in at `now`: once the one its row names is
 * over, the one its renewal opens (`computeNextBundlePeriod`), whether or not
 * the job has come. The account charges a confirmation made in between over
 * that period.
 */
export function bookingInThePeriodRunningNow<Booking extends PeriodOfABooking>(
    booking: Booking,
    plan: PlanOfABooking,
    now: Date,
): Booking {
    if (booking.currentPeriodEnd === null) return booking;
    return { ...booking, ...periodToOpenFor(booking, plan, now) };
}

/** The period the renewal has still to open for `booking` at `now`, or null for none. */
function periodToOpenFor(
    booking: PeriodOfABooking,
    plan: PlanOfABooking,
    now: Date,
): BundlePeriodWindow | null {
    const { canceledAt = null, canceledEffectiveAt = null } = booking;
    const beside = {
        ...plan,
        billingCycle: rhythmOf(plan),
        billingAnchorDay: plan.billingAnchorDay ?? null,
        endsAt: cancellationLandsAt(plan),
    };
    return computeNextBundlePeriod({ ...booking, canceledAt, canceledEffectiveAt }, beside, now);
}

/**
 * When the period `booking` is in at `now` ends: its own, or the plan's for a
 * booking without one, which is billed with the plan. Null while neither has a
 * period. In a trial, what the rows name: no renewal follows it.
 */
export function endOfTheBookingsPeriodNow(
    booking: PeriodOfABooking,
    plan: PlanOfABooking,
    now: Date,
): Date | null {
    const next = plan.status === 'TRIAL' ? null : periodAhead(booking, plan, now);
    return next?.currentPeriodEnd ?? booking.currentPeriodEnd ?? plan.currentPeriodEnd;
}

/**
 * The end of the period of `booking` that ended earlier today, where no renewal
 * has opened the next one yet: a cancellation declared at `now` still leaves
 * with it (`endedEarlierToday`), as the subscription does. Null on any other
 * day, in a trial, and where the booking is committed past that end.
 */
export function periodOfTheBookingEndedToday(
    booking: PeriodOfABooking & Pick<SubscriptionBundleRecord, 'minimumTermEndsAt'>,
    plan: PlanOfABooking,
    now: Date,
    timeZone: string,
): Date | null {
    const next = plan.status === 'TRIAL' ? null : periodAhead(booking, plan, now);
    if (next === null) return null;
    const endedAt = next.currentPeriodStart;
    const { minimumTermEndsAt } = booking;
    if (minimumTermEndsAt !== null && minimumTermEndsAt > endedAt) return null;
    return endedEarlierToday(endedAt, now, timeZone) ? endedAt : null;
}

/**
 * The period a renewal has still to open for `booking` at `now`, its own or the
 * plan's for a booking without one, or null for none.
 */
function periodAhead(
    booking: PeriodOfABooking,
    plan: PlanOfABooking,
    now: Date,
): BundlePeriodWindow | null {
    return booking.currentPeriodEnd === null
        ? computeNextPeriod({ ...plan, billingCycle: rhythmOf(plan) }, now)
        : periodToOpenFor(booking, plan, now);
}
