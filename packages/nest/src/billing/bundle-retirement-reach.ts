// Whether an add-on retirement reaches a booking, and when it takes effect there.
//
// The booking's own period sets the date: the first end of it that lies at
// least three calendar months after the notice reached the subscriber, never
// inside a period the customer has paid for — the lead and the notice are the
// plan retirement's (`retirementReach`). A booking's periods end on the plan's
// billing day in the booking's own rhythm (`bundleNextPeriodEnd`); one without a rhythm or a period of
// its own is billed with the plan, so it ends with the plan's terms. Both are
// counted in the calendar of the plan's window, and from the day a scheduled
// change opens the plan a new one, in the calendar that window opens in, the
// installation's (`effectiveDate`).
//
// What the replacement has to run beside is the plan as it stands on that
// date — a change scheduled to land by then, and a retirement of the plan's
// version told to take effect by then, included — and every plan the
// subscription is already set to move to after it, since the booking meets
// each of those on the version it continues on.

import {
    calendarMonthsAfterInZone,
    type BillingCycle,
    type BundleRetirementSkipReason,
    type CalendarDay,
    type SubscriptionBundleRecord,
} from '@saasicat/core';

import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import type { PlanInRhythm, PlanInRhythmAhead } from './add-on-fits-plan.js';
import { advanceOneCycle } from './billing-period.js';
import { bundleNextPeriodEnd, planCyclesOf, type PlanCycles } from './bundle-period.js';
import {
    RETIREMENT_LEAD_MONTHS,
    effectiveDate,
    lastDayBefore,
    rhythmAt,
    type RetiringSubscription,
} from './retirement-reach.js';
import { rhythmTheChangeLandsIn, windowOpenedBy } from './scheduled-change.js';

/** What an add-on retirement means for one booking, or why it does not reach it. */
export type BundleRetirementReach =
    | {
          readonly reached: true;
          /** When it continues on the replacement: an end of its period, at least the lead after `toldAt`. */
          readonly effectiveAt: Date;
          /**
           * The last whole day before it takes effect in the installation's zone:
           * the last day to cancel without the minimum term.
           */
          readonly lastDayToCancel: CalendarDay;
          /** The plan the add-on runs beside on that day, and the rhythm that plan is billed in. */
          readonly plan: PlanInRhythm;
          /** The plans the subscription is set to move to after that day, before it ends. */
          readonly plansAfter: readonly PlanInRhythmAhead[];
          /** The rhythm the booking is billed in. */
          readonly billingCycle: BillingCycle;
      }
    | { readonly reached: false; readonly reason: BundleRetirementSkipReason };

/** The booking dates the decision reads. */
export type RetiringBooking = Pick<
    SubscriptionBundleRecord,
    | 'billingCycle'
    | 'currentPeriodEnd'
    | 'canceledAt'
    | 'canceledEffectiveAt'
    | 'pendingVersionEffectiveAt'
>;

/**
 * Whether an add-on retirement whose notice reaches the subscription of
 * `booking` at `toldAt` reaches the booking, and when it takes effect; its
 * last day to cancel is a day in `timeZone`, the installation's. `ahead` are
 * the plans the subscription is set to move to (`plansInRhythmAheadOf`).
 */
export function bundleRetirementReach(
    booking: RetiringBooking,
    sub: RetiringSubscription,
    toldAt: Date,
    timeZone: string,
    ahead: readonly PlanInRhythmAhead[],
): BundleRetirementReach {
    // A booking whose cancellation has landed is over, like a subscription
    // that has ended; the version still names it, nothing else does.
    if (sub.status === 'CANCELED' || bookingEndsBy(booking, toldAt)) {
        return { reached: false, reason: 'ended' };
    }
    const earliest = calendarMonthsAfterInZone(toldAt, RETIREMENT_LEAD_MONTHS, timeZone);
    const at = bookingPeriodEndOf(booking, sub, earliest, timeZone);
    if (!at) return { reached: false, reason: 'no-term' };
    // A booking ends with the subscription that pays for it, and with its own
    // cancellation: either by the date, and nothing is left to move.
    const subscriptionEnds = cancellationLandsAt(sub);
    if ((subscriptionEnds !== null && subscriptionEnds <= at) || bookingEndsBy(booking, at)) {
        return { reached: false, reason: 'cancelled-before' };
    }
    // A switch to a newer version the booking took for the end of its term,
    // landing by then, takes it off this version first — as a scheduled change
    // takes a subscription off its plan version (`changes-before`).
    const switchLands = booking.pendingVersionEffectiveAt;
    if (switchLands && switchLands <= at) return { reached: false, reason: 'changes-before' };
    const plan = planAt(sub, at, ahead);
    return {
        reached: true,
        effectiveAt: at,
        lastDayToCancel: lastDayBefore(at, timeZone),
        plan,
        plansAfter: plansMetAfter(ahead, at, sub),
        billingCycle: (booking.billingCycle as BillingCycle | null) ?? plan.billingCycle,
    };
}

/**
 * The plans in `ahead` that something running past `at` still meets: those the
 * subscription moves to after it, before the subscription itself ends.
 */
export function plansMetAfter(
    ahead: readonly PlanInRhythmAhead[],
    at: Date,
    sub: Pick<RetiringSubscription, 'canceledAt' | 'canceledEffectiveAt'>,
): PlanInRhythmAhead[] {
    const ends = cancellationLandsAt(sub);
    return ahead.filter((plan) => plan.from > at && (ends === null || plan.from < ends));
}

/**
 * Whether the booking's cancellation lands by `at`, so it does not run past it:
 * a retirement taking effect then has nothing to move, and nothing to say.
 */
export function bookingEndsBy(
    booking: Pick<SubscriptionBundleRecord, 'canceledAt' | 'canceledEffectiveAt'>,
    at: Date,
): boolean {
    const ends = booking.canceledEffectiveAt ?? booking.canceledAt;
    return ends !== null && ends <= at;
}

/**
 * Whether the booking runs no longer than `at`: its own cancellation, or that
 * of the subscription paying for it (`subscriptionEndsAt`, when that one
 * lands), lands by then.
 *
 * The run that moves bookings and the journal that charges them both ask it
 * at `now`, and must answer alike: a booking the run no longer moves is one
 * whose periods the journal no longer holds back for the move (`SC-BUN-050`).
 */
export function bookingOverBy(
    booking: Pick<SubscriptionBundleRecord, 'canceledAt' | 'canceledEffectiveAt'>,
    subscriptionEndsAt: Date | null,
    at: Date,
): boolean {
    return bookingEndsBy(booking, at) || (subscriptionEndsAt !== null && subscriptionEndsAt <= at);
}

/**
 * The first end of the booking's period at or after `earliest`. Its periods
 * run in its own rhythm and end on the plan's billing day; where it has no
 * rhythm or no period of its own, it is billed with the plan and ends with the
 * plan's terms. Walked from the window the booking holds, so a window the
 * application has not rolled on yet still counts its ends. `timeZone` is the
 * installation's, the one a window the plan has still to open is opened in.
 */
export function bookingPeriodEndOf(
    booking: RetiringBooking,
    sub: RetiringSubscription,
    earliest: Date,
    timeZone: string,
): Date | null {
    const rhythm = booking.billingCycle as BillingCycle | null;
    if (!rhythm || !booking.currentPeriodEnd) {
        return effectiveDate(sub, earliest, timeZone)?.at ?? null;
    }
    // To the days the plan's cycles end on, as the booking is rolled on.
    let plan: PlanCycles = {
        calendar: planCyclesOf({ ...sub, startedAt: null }).calendar,
        currentPeriodEnd: sub.currentPeriodEnd ?? booking.currentPeriodEnd,
    };
    // From its first end at or after the day a scheduled change opens the plan
    // a new window, to the days that window ends on: the booking is rolled on
    // with the plan's row, which the change rewrites. Counted from its end as
    // the roll counts, for a time of day the clocks skip on the way is not the
    // same counted from its start.
    const opens = windowOpenedBy(sub, timeZone);
    let opened = false;
    let boundary = new Date(booking.currentPeriodEnd);
    while (boundary < earliest) {
        if (opens && !opened && boundary >= opens.at) {
            plan = {
                calendar: opens.calendar,
                currentPeriodEnd: advanceOneCycle(opens.at, opens.cycle, opens.calendar),
            };
            opened = true;
        }
        boundary = bundleNextPeriodEnd(boundary, rhythm, plan);
    }
    return boundary;
}

/**
 * The plan the subscription is on at `at`, and the rhythm it is billed in
 * then. A change to another plan it scheduled itself, landing by then, is
 * where it is: landing first, it takes the subscription off the version a
 * retirement would move; landing after a retirement's move, it is carried
 * along by it (`SC-SUB-031`). Otherwise a retirement it was told of that takes
 * effect by then (`ahead`) has moved it to that retirement's plan. The rhythm
 * is the one billed then, a change of rhythm alone included.
 */
export function planAt(
    sub: Pick<
        RetiringSubscription,
        'plan' | 'billingCycle' | 'pendingPlan' | 'pendingBillingCycle' | 'pendingEffectiveAt'
    >,
    at: Date,
    ahead: readonly PlanInRhythmAhead[],
): PlanInRhythm {
    const changeLands = sub.pendingEffectiveAt !== null && sub.pendingEffectiveAt <= at;
    if (sub.pendingPlan && sub.pendingPlan !== sub.plan && changeLands) {
        return { planKey: sub.pendingPlan, billingCycle: rhythmTheChangeLandsIn(sub) };
    }
    const moved = ahead.find((plan) => plan.by === 'retirement' && plan.from <= at);
    return { planKey: moved?.planKey ?? sub.plan, billingCycle: rhythmAt(sub, at) };
}
