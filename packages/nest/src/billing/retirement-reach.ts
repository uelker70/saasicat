// Whether a retirement reaches a subscription, and when it takes effect there.
//
// A retirement reaches running contracts, so it comes with notice: it takes
// effect at the first end of one of the subscription's terms that lies at least
// three calendar months after the notice reached the subscriber — the
// announcement where it was sent with it, the later moment it was sent where it
// could not be then (`SC-SUB-046`) — never inside a term, where the customer has
// paid for the version they are on. A term is the period of the
// subscription's rhythm; a subscription still in its trial counts its terms
// from the end of the trial, and one with a change scheduled counts them in
// the rhythm it lands in from the day it lands.
//
// The terms of the window running now are counted in the calendar its row
// records (`billingCalendarOf`). A window still to be opened — the first paid
// one at the end of a trial, the one a scheduled change opens — is opened in
// the installation's zone and billed on the day it opens there, so its terms
// are counted in that calendar: counted on in the row's, they would name a day
// inside a period already paid for wherever the two zones read the day or the
// time apart.

import {
    addDaysToDay,
    calendarMonthsAfterInZone,
    dayInZone,
    type BillingCycle,
    type CalendarDay,
    type RetirementSkipReason,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import {
    advanceOneCycle,
    billingCalendarOf,
    periodEndAfter,
    withAnchorFrom,
    type BillingCalendar,
} from './billing-period.js';
import { resolvePlanCalendar } from './bundle-period.js';
import { calendarOpenedAt, rhythmTheChangeLandsIn, windowOpenedBy } from './scheduled-change.js';

/** Calendar months between a notice reaching the subscriber and the earliest effective date. */
export const RETIREMENT_LEAD_MONTHS = 3;

/** A subscription is reached by a retirement at most once in this many calendar months. */
export const RETIREMENT_REPEAT_MONTHS = 12;

/** What a retirement means for one subscription, or why it does not reach it. */
export type RetirementReach =
    | {
          readonly reached: true;
          /** When it continues on the replacement: a term end, at least the lead after `toldAt`. */
          readonly effectiveAt: Date;
          /**
           * The last day it may be cancelled without notice: the last whole day
           * before it takes effect in the installation's zone, which is the day
           * before the effective day — a term ends at the moment it was booked,
           * not at midnight.
           */
          readonly lastDayToCancel: CalendarDay;
          /** The rhythm it is billed in when the retirement takes effect. */
          readonly billingCycle: BillingCycle;
      }
    | { readonly reached: false; readonly reason: RetirementSkipReason };

/**
 * The subscription dates the decision reads, with the version it is on and the
 * one a scheduled change binds, where an adapter passes them.
 */
export type RetiringSubscription = Pick<
    SubscriptionUsageRecord,
    | 'plan'
    | 'status'
    | 'billingCycle'
    | 'trialEndsAt'
    | 'startedAt'
    | 'currentPeriodStart'
    | 'currentPeriodEnd'
    | 'billingAnchorDay'
    | 'billingTimeZone'
    | 'canceledAt'
    | 'canceledEffectiveAt'
    | 'pendingPlan'
    | 'pendingBillingCycle'
    | 'pendingEffectiveAt'
    | 'pendingChangeVersionId'
> & { readonly planVersion?: { readonly id: string } | null };

/**
 * Whether a retirement whose notice reaches `sub` at `toldAt` reaches it, and
 * when it takes effect: the announcement for the notice sent with it, the
 * moment of sending for one sent later. Its last day to cancel is a day in
 * `timeZone`, the installation's.
 */
export function retirementReach(
    sub: RetiringSubscription,
    toldAt: Date,
    timeZone: string,
): RetirementReach {
    if (sub.status === 'CANCELED') return { reached: false, reason: 'ended' };
    const effective = effectiveDate(
        sub,
        calendarMonthsAfterInZone(toldAt, RETIREMENT_LEAD_MONTHS, timeZone),
        timeZone,
    );
    if (!effective) return { reached: false, reason: 'no-term' };
    const effectiveAt = effective.at;
    const landsAt = cancellationLandsAt(sub);
    if (landsAt !== null && landsAt <= effectiveAt) {
        return { reached: false, reason: 'cancelled-before' };
    }
    if (leavesTheVersionBy(sub, effectiveAt)) {
        return { reached: false, reason: 'changes-before' };
    }
    return {
        reached: true,
        effectiveAt,
        lastDayToCancel: lastDayBefore(effectiveAt, timeZone),
        billingCycle: effective.billingCycle,
    };
}

/**
 * The last whole day before `at` in `timeZone`: the day before the day `at`
 * falls on there — a term ends at the moment it was booked, not at midnight.
 */
export function lastDayBefore(at: Date, timeZone: string): CalendarDay {
    return addDaysToDay(dayInZone(at, timeZone), -1);
}

/**
 * Whether a scheduled change takes the subscription off the version it is on by
 * `at`: to another plan, or to another version of this one — a newer version it
 * took for the end of its term is scheduled on the same plan and in the same
 * rhythm, so only the version it binds tells the two apart.
 */
export function leavesTheVersionBy(
    sub: Pick<
        RetiringSubscription,
        'plan' | 'planVersion' | 'pendingPlan' | 'pendingEffectiveAt' | 'pendingChangeVersionId'
    >,
    at: Date,
): boolean {
    if (sub.pendingEffectiveAt === null || sub.pendingEffectiveAt > at) return false;
    if (sub.pendingPlan !== null && sub.pendingPlan !== sub.plan) return true;
    const next = sub.pendingChangeVersionId;
    return Boolean(next && sub.planVersion && next !== sub.planVersion.id);
}

/** What `rhythmAt` reads of a subscription. */
type RhythmOf = Pick<
    RetiringSubscription,
    'plan' | 'billingCycle' | 'pendingPlan' | 'pendingBillingCycle' | 'pendingEffectiveAt'
>;

/** The rhythm the subscription is billed in at `at`: a change of rhythm scheduled by then included. */
export function rhythmAt(sub: RhythmOf, at: Date): BillingCycle {
    const change = scheduledRhythm(sub);
    return change && change.at <= at ? change.cycle : (sub.billingCycle as BillingCycle);
}

/**
 * A change of rhythm scheduled on the plan the subscription keeps, or null. Its
 * rhythm is the one the change lands in (`rhythmTheChangeLandsIn`).
 */
function scheduledRhythm(sub: RhythmOf): { at: Date; cycle: BillingCycle } | null {
    if (sub.pendingPlan !== sub.plan || !sub.pendingEffectiveAt) return null;
    const cycle = rhythmTheChangeLandsIn(sub);
    if (cycle === sub.billingCycle) return null;
    return { at: sub.pendingEffectiveAt, cycle };
}

/**
 * The first term end at or after `earliest`, counted the way the subscription
 * is billed — in the rhythm a scheduled change lands in from the day it lands,
 * and in `timeZone`, the installation's, for every window still to be opened —
 * and the rhythm it is billed in from then. An add-on billed with the plan
 * ends with these terms too (`bundleRetirementReach`).
 */
export function effectiveDate(
    sub: RetiringSubscription,
    earliest: Date,
    timeZone: string,
): { at: Date; billingCycle: BillingCycle } | null {
    const cycle = sub.billingCycle as BillingCycle;
    // Where the terms are counted from, and in which calendar: the end of the
    // trial, which opens the first paid window; otherwise the end of the
    // period running now, in the calendar of its window.
    const start =
        sub.status === 'TRIAL' && sub.trialEndsAt !== null
            ? { first: sub.trialEndsAt, calendar: calendarOpenedAt(sub.trialEndsAt, timeZone) }
            : runningTerms(sub, cycle, earliest);
    if (!start) return null;
    const opens = windowOpenedBy(sub, timeZone);
    let { calendar } = start;
    let rhythm = cycle;
    let opened = false;
    let boundary = new Date(start.first);
    while (boundary < earliest) {
        // A scheduled change lands at the end of a term and opens a window
        // there, whose terms run in the rhythm it lands in, counted from that
        // day.
        if (opens && !opened && boundary >= opens.at) {
            boundary = new Date(opens.at);
            rhythm = opens.cycle;
            calendar = opens.calendar;
            opened = true;
            if (boundary >= earliest) break;
        }
        boundary = advanceOneCycle(boundary, rhythm, calendar);
    }
    return { at: boundary, billingCycle: rhythmAt(sub, boundary) };
}

/**
 * The end of the period running now and the calendar of its window, its day
 * the stored anchor, else the one its window shows (`resolvePlanCalendar`), else
 * the day of that end.
 */
function runningTerms(
    sub: RetiringSubscription,
    cycle: BillingCycle,
    earliest: Date,
): { first: Date; calendar: BillingCalendar } | null {
    const calendar = billingCalendarOf(sub);
    const first =
        sub.currentPeriodEnd ??
        (sub.startedAt ? periodEndAfter(sub.startedAt, cycle, earliest, calendar) : null);
    if (!first) return null;
    return {
        first,
        calendar: withAnchorFrom(resolvePlanCalendar({ ...sub, startedAt: null }), first),
    };
}
