import { dayInZone, dayOfMonthInZone, monthsAfterInZone, type BillingCycle } from '@saasicat/core';

import {
    advanceOneCycle,
    billingCalendarOf,
    periodEndAfter,
    periodRunningAt,
    retreatOneCycle,
    withAnchorFrom,
    type BillingCalendar,
} from './billing-period.js';
import { momentToRollUpTo } from './roll-up-to-an-end.js';

// When a bundle's periods begin and end.
//
// A bundle hangs off the plan that pays for it, and the two have to end on the
// same day — otherwise a plan cancellation leaves a bundle running with nothing
// to grant, or a bundle has to be trimmed and somebody is owed the difference.
// Aligning at booking means the trimming case never arises, which is the whole
// reason to do it here rather than at the end.
//
// The alignment is one rule: **a bundle's periods end on the day the plan's
// do.** The first one is short, from the booking to the next occurrence of that
// day, and is charged pro rata for exactly that stretch. Every one after it ends
// on the plan's next day, in step with the plan for as long as both live.
//
//   plan ends 31.07, bundle booked monthly on 21.02
//     → 21.02–28.02, then 31.03, 30.04, 31.05, 30.06, and 31.07 with the plan
//
//   plan ends 17.07, bundle booked monthly on 21.02
//     → 21.02–17.03, then 17.04, 17.05, 17.06, and 17.07 with the plan
//
// A plan change can move the plan's day while a period of the bundle is running.
// That period is paid for and ends where it was to end. The one after it is
// short again, up to the plan's new day, and whole cycles follow
// (`bundleNextPeriodEnd`).
//
//   plan billed on the 1st, from 16.11 on the 16th, bundle paid to 01.12
//     → 01.12–16.12 for its share of the month, then 16.01, 16.02 with the plan
//
// A yearly bundle cannot be aligned by a day alone — its period is a year, so
// it has to land on the plan's own boundary, month and day together. That also
// makes a yearly bundle on a monthly plan impossible rather than merely
// discouraged: there is no yearly boundary to meet.
//
// Days and times of day are those of the plan window's calendar
// (`BillingCalendar`): a bundle that counted in another would meet the plan's
// boundaries only until the clocks change.

const MONTHS_PER_YEAR = 12;
/** Where a calendar day, `YYYY-MM-DD`, keeps its year and its month. */
const YEAR_END = 4;
const MONTH_START = 5;
const MONTH_END = 7;

/**
 * `day` in the month `reference` falls in, at the time of day `timeOfDay`
 * shows, clamped where that month is shorter — all in the calendar's zone.
 *
 * The time comes from `timeOfDay` — the plan's own boundary — and not from
 * midnight. A plan whose periods end at 14:00 has to be read as ending at
 * 14:00: read as midnight, a bundle booked at 10:00 on the boundary day sees a
 * boundary that has already passed, takes the next month instead, and is paid
 * through a date after its plan has stopped granting it. Midnight is only the
 * right answer where the plan's boundaries are at midnight, and nothing
 * guarantees that.
 */
function onDayOfMonth(reference: Date, day: number, timeOfDay: Date, timeZone: string): Date {
    const months = monthIndexInZone(reference, timeZone) - monthIndexInZone(timeOfDay, timeZone);
    return monthsAfterInZone(timeOfDay, months, day, timeZone);
}

/** Months since the year 0 to the month `at` falls in, in `timeZone`. */
function monthIndexInZone(at: Date, timeZone: string): number {
    const day = dayInZone(at, timeZone);
    return (
        Number(day.slice(0, YEAR_END)) * MONTHS_PER_YEAR +
        Number(day.slice(MONTH_START, MONTH_END)) -
        1
    );
}

/** What a caller knows about the plan's billing rhythm, before resolving it. */
export interface PlanCalendarSource {
    /** The stored anchor, where the subscription has one. */
    billingAnchorDay?: number | null;
    /** The zone the plan's window counts its periods in, or null for UTC. */
    billingTimeZone: string | null;
    /** When the plan's current period began, and when it ends. */
    currentPeriodStart?: Date | null;
    currentPeriodEnd?: Date | null;
    /** What opened it before the first window was written. */
    startedAt?: Date | null;
}

/**
 * The calendar the plan is billed in, its day of the month resolved once for
 * everybody.
 *
 * Every caller that quotes a bundle and every caller that books one has to
 * reach the same answer, or the preview describes a different contract from the
 * one written — and the day is the field that decides the difference: a
 * preview that reads the day from the window start beside a booking that reads
 * the window END quotes a period ending on the 31st for a 31 January to
 * 28 February window while the booking stores the 28th, and the two then renew
 * on different days forever.
 *
 * The order is authority, not convenience. The stored anchor is the answer
 * where it exists. Failing that, the later of the days the window begins and
 * ends on, in the window's zone: either can have been through the clamp of a
 * short month, which only ever moves a day back, and of two months in a row
 * one is always long enough. Reading a clamped day is how a subscription billed
 * on the 31st ends up billed on the 28th for the rest of its life. A year from
 * 28 February to 28 February shows no other day, and is billed on the 28th.
 * Without a window, the day the subscription started; null where nothing is
 * known.
 */
export function resolvePlanCalendar(source: PlanCalendarSource): BillingCalendar {
    const calendar = billingCalendarOf(source);
    if (calendar.anchorDay !== null) return calendar;
    const { timeZone } = calendar;
    const opened = source.currentPeriodStart ?? source.startedAt;
    if (!opened) return calendar;
    const openedOn = dayOfMonthInZone(opened, timeZone);
    const ends = source.currentPeriodStart ? source.currentPeriodEnd : null;
    return {
        timeZone,
        anchorDay: ends ? Math.max(openedOn, dayOfMonthInZone(ends, timeZone)) : openedOn,
    };
}

export interface BundleFirstPeriodInput {
    /** When the bundle was booked. */
    startedAt: Date;
    /** The bundle's own cycle — never longer than the plan's. */
    cycle: BillingCycle;
    /**
     * When the plan's current period began, if it has one. A booking inside
     * that period counts the plan's days on from here.
     */
    planPeriodStart: Date | null;
    /** When the plan's current period ends, if it has one. */
    planPeriodEnd: Date | null;
    /** The calendar the plan is billed in, its day where that is known (`resolvePlanCalendar`). */
    planCalendar: BillingCalendar;
}

/**
 * The end of a bundle's first period: short, and landing on the plan's day.
 *
 * Null where the plan has no period to align to — a trial, or a subscription
 * still waiting for sales. A bundle booked there has no period of its own
 * either, rather than one invented from the booking date.
 *
 * Booked inside the plan's current period, it ends on the first of the plan's
 * days after the booking, counted on from the start of that period, and at the
 * latest where the period ends. Counted on, because a boundary takes its time
 * of day from the boundary before it: the end of a period whose day falls in
 * the hour the clocks skip shows the hour they jumped to, which no earlier day
 * of that period had — half past two to three o'clock in Berlin, read back
 * onto the plan's day a month before, is a boundary a quarter of an hour into
 * a period that began at half past two.
 */
export function bundleFirstPeriodEnd(input: BundleFirstPeriodInput): Date | null {
    const { startedAt, cycle, planPeriodStart, planPeriodEnd, planCalendar } = input;
    // `== null`, so a caller that omits the field says the same thing as one
    // that passes null. The type asks for `Date | null`, but this is reached
    // from JavaScript too, and "no period" is one statement however it arrives.
    if (planPeriodEnd == null) return null;

    // A yearly bundle has to meet the plan's own boundary, month and day
    // together — a day of the month says nothing about which month. Once that
    // boundary is over, the one the plan's year ends on by the booking.
    if (cycle === 'YEARLY') {
        return planPeriodEnd > startedAt
            ? planPeriodEnd
            : periodRunningAt(planPeriodEnd, 'YEARLY', startedAt, planCalendar).end;
    }

    // Monthly: the next occurrence of the plan's billing day. Taken from the
    // plan's anchor rather than from its period end, because the period end may
    // itself have been clamped by a short month and would then hand on the
    // wrong day — the drift the anchor exists to stop.
    const calendar = withAnchorFrom(planCalendar, planPeriodEnd);
    // `!= null` for the reason the period end's check above gives.
    if (planPeriodStart != null && planPeriodStart <= startedAt && startedAt < planPeriodEnd) {
        const next = periodEndAfter(planPeriodStart, 'MONTHLY', startedAt, calendar);
        return next < planPeriodEnd ? next : planPeriodEnd;
    }
    // Booked outside the period the plan is in, or without its start: the
    // plan's day in the month of the booking, at the time of day its period
    // ends.
    const thisMonth = onDayOfMonth(startedAt, calendar.anchorDay, planPeriodEnd, calendar.timeZone);
    if (thisMonth > startedAt) return thisMonth;
    return advanceOneCycle(thisMonth, 'MONTHLY', calendar);
}

/**
 * The start of the full cycle that the first period is a part of.
 *
 * Not the booking date: the first period is short, and a short period is
 * charged pro rata against a **whole** cycle. That whole cycle ends where the
 * first period ends and begins one cycle before it — so a monthly bundle
 * booked on 21 February against a plan anchored on the 31st is charged for
 * 7 of the 28 days between 31 January and 28 February, not for 7 of 31, and
 * not for the 160 days left of the plan's own yearly period.
 *
 * Prorating against the plan's period was the shape this used to have, and it
 * is wrong by the width of the difference between the two cycles: a monthly
 * bundle on a yearly plan was charged a fraction of a *year* at a monthly
 * price.
 */
export function bundleFirstPeriodStart(
    firstPeriodEnd: Date,
    cycle: BillingCycle,
    planCalendar: BillingCalendar,
): Date {
    return retreatOneCycle(firstPeriodEnd, cycle, planCalendar);
}

/** What says where the cycles of a plan end: its calendar, and the end of its window. */
export interface PlanCycles {
    readonly calendar: BillingCalendar;
    readonly currentPeriodEnd: Date | null;
}

/** The cycles of the plan `source` describes, its day resolved (`resolvePlanCalendar`). */
export function planCyclesOf(source: PlanCalendarSource): PlanCycles {
    return {
        calendar: resolvePlanCalendar(source),
        currentPeriodEnd: source.currentPeriodEnd ?? null,
    };
}

/**
 * From when a whole cycle ending with `period` counts, so that the period's
 * days are their share of it: what a period of an add-on is charged against.
 *
 * A period that ends on a boundary of the plan ends a whole cycle, however late
 * it began (`bundleFirstPeriodStart`). One that ends on another day was cut by
 * the end of the booking or of its plan. It ends no cycle, so it is measured by
 * the length of the cycle it lies in: ten days from the 16th are ten of the
 * thirty to the next 16th, not of the forty-one since the 16th before.
 *
 * `plan` is the plan as it was billed when the period began (`planCyclesAt`). Its
 * day may have moved since, and the caller may know only the one it is billed on
 * now: where the account holds no period of the plan there. Then a whole cycle
 * that ends on another day is told by its length and stays one. Two are measured
 * by a cycle of up to three days more or fewer: a short first one, by the cycle
 * around it, and never as longer than that; and a whole one that ends on a day of
 * the plan's now, 31 May to 30 June where the 31st became the 30th, which reads as
 * begun a day late.
 */
export function wholeCycleStart(
    period: { readonly start: Date; readonly end: Date },
    cycle: BillingCycle,
    plan: PlanCycles,
): Date {
    const { start, end } = period;
    // Without a recorded day, or a window, the end is all that tells the plan's.
    const calendar = withAnchorFrom(plan.calendar, end);
    const boundary = plan.currentPeriodEnd ?? end;
    const { anchorDay, timeZone } = calendar;
    const cycleMonths = cycle === 'YEARLY' ? MONTHS_PER_YEAR : 1;
    const monthsToABoundary = (at: Date) => {
        const months = monthIndexInZone(boundary, timeZone) - monthIndexInZone(at, timeZone);
        return ((months % cycleMonths) + cycleMonths) % cycleMonths;
    };
    const boundaryAhead = (at: Date) =>
        monthsAfterInZone(at, monthsToABoundary(at), anchorDay, timeZone);
    const isSameDay = (a: Date, b: Date) => dayInZone(a, timeZone) === dayInZone(b, timeZone);

    if (isSameDay(boundaryAhead(end), end)) return retreatOneCycle(end, cycle, calendar);
    const onItsOwnDay = { timeZone, anchorDay: dayOfMonthInZone(start, timeZone) };
    if (
        !isSameDay(boundaryAhead(start), start) &&
        isSameDay(advanceOneCycle(start, cycle, onItsOwnDay), end)
    ) {
        return start;
    }
    const next = bundleNextPeriodEnd(start, cycle, { calendar, currentPeriodEnd: boundary });
    const length = next.getTime() - retreatOneCycle(next, cycle, calendar).getTime();
    return new Date(Math.min(start.getTime(), end.getTime() - length));
}

/**
 * Where the period of a bundle that begins at `boundary` ends: on the next day a
 * cycle of the plan ends on. A whole cycle where `boundary` is such a day, and
 * less where the plan's day moved while the period before was running. Never
 * more, so no month pays for days of a second one.
 *
 * Monthly, that is the plan's day of the month; yearly, its day and month.
 *
 * A later day, not a later moment: a boundary at midnight beside a plan whose
 * window opened at 22:00 on that day would otherwise be followed by a period of
 * 22 hours. The time of day is the one the plan's window ends at, so that the
 * two end together. Past that window it is carried from step to step, as the
 * plan's own is where the clocks skip an hour.
 */
export function bundleNextPeriodEnd(
    boundary: Date,
    cycle: BillingCycle,
    { calendar, currentPeriodEnd }: PlanCycles,
): Date {
    const planEnd = currentPeriodEnd ?? boundary;
    const anchored = withAnchorFrom(calendar, planEnd);
    const { anchorDay, timeZone } = anchored;
    const cycleMonths = cycle === 'YEARLY' ? MONTHS_PER_YEAR : 1;
    const months = monthIndexInZone(boundary, timeZone) - monthIndexInZone(planEnd, timeZone);
    const paidUpTo = dayInZone(boundary, timeZone);
    const inTheWindow = (cycles: number) =>
        monthsAfterInZone(planEnd, cycles * cycleMonths, anchorDay, timeZone);
    let cycles = Math.min(0, Math.floor(months / cycleMonths));
    let end = inTheWindow(cycles);
    while (dayInZone(end, timeZone) <= paidUpTo) {
        cycles += 1;
        end = cycles <= 0 ? inTheWindow(cycles) : advanceOneCycle(end, cycle, anchored);
    }
    return end;
}

/**
 * Whether a bundle may be billed on `bundleCycle` beside a plan on `planCycle`.
 *
 * A bundle may run in a shorter rhythm than its plan, never a longer one. A
 * yearly bundle on a monthly plan has no boundary to meet — the plan's periods
 * end twelve times before the bundle's first one does, and every one of those
 * ends is a moment the plan could stop and leave the bundle committed with
 * nothing to grant.
 *
 * The shorter direction is fine and is the interesting case: a monthly bundle
 * on a yearly plan simply lands on the plan's day every month, and on the
 * plan's own boundary in the month the plan ends.
 */
/**
 * How long a booking commits the tenant when nobody says otherwise: **not at
 * all**.
 *
 * An add-on can be cancelled at any time up to the moment its next period
 * begins, and the cancellation takes effect at the end of the period it is in.
 * The tenant pays for the period they are in, it ends normally, and nothing
 * has to be paid back — which is the whole reason the rule is shaped this way.
 *
 * It was 12 until 2026-08-27, applied to every booking without an operator
 * doing anything, and it made that rule impossible: a cancellation lands at
 * `max(currentPeriodEnd, minimumTermEndsAt)`, so a monthly add-on booked today
 * could not be cancelled to next month. On a yearly plan the term even
 * outlasted the bundle's own last period. An operator who wants a commitment
 * configures one; nobody gets one by default.
 */
export const DEFAULT_BUNDLE_MINIMUM_TERM_MONTHS = 0;

export function bundleCycleFitsPlan(bundleCycle: BillingCycle, planCycle: BillingCycle): boolean {
    return !(bundleCycle === 'YEARLY' && planCycle === 'MONTHLY');
}

/** What a renewal job reads from a booking to decide whether to roll it on. */
export interface BundlePeriodRollInput {
    /**
     * Null in two different situations, and the difference decides everything:
     * a booking made before these columns existed, and one whose plan had no
     * period to align to yet — a trial, or a subscription awaiting sales.
     *
     * `billingCycle` is what tells them apart. The booking route always writes
     * it, so a row that has one but no window is the second case and is waiting
     * for a window; a row with neither is the first and is billed with the plan.
     */
    currentPeriodEnd: Date | null;
    /** Null only on a booking made before bundles had a rhythm of their own. */
    billingCycle: BillingCycle | null;
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
}

/** The plan the booking hangs off, as the same job reads it. */
export interface BundlePlanContext {
    billingCycle: BillingCycle;
    billingAnchorDay: number | null;
    /** The zone the plan's window counts its periods in, or null for UTC (`billingCalendarOf`). */
    billingTimeZone: string | null;
    /** When the plan ends, or null while it runs on. */
    endsAt: Date | null;
    /**
     * When the plan's end was declared, and when a scheduled plan change is due
     * or null for none: the subscription's columns of the same names. Read only
     * once an end is over, to roll a booking still before it up to that end.
     * Left out, such a booking stays where it is.
     */
    canceledAt?: Date | null;
    pendingEffectiveAt?: Date | null;
    /**
     * The rhythm that change lands in, or null where it names none, for the
     * reason `PeriodRollInput` gives.
     */
    pendingBillingCycle?: string | null;
    /**
     * The plan's own window: `currentPeriodStart` and `currentPeriodEnd` of its
     * subscription, both null while it has no paid period.
     *
     * Every roll reads them. A booking still waiting for a window joins this
     * one, and waits on where it is null. A booking that has one is rolled to
     * the plan's next day, and only the end of the plan's window says in which
     * month a year of the plan ends: without it, a yearly booking beside a plan
     * that was opened anew in another month runs past the plan's year.
     */
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
}

/** The window a roll opens. */
export interface BundlePeriodWindow {
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
}

/**
 * The window a booking should hold now, or `null` for nothing to do.
 *
 * The bundle counterpart of `computeNextPeriod`, and the same division of
 * labour: the platform decides, the consumer's cron reads, writes and audits.
 * Without it the columns written at booking would never move again, and "a
 * bundle's periods end on the day the plan's do" would be a claim nothing keeps.
 *
 * It answers two questions the job cannot tell apart from the outside, because
 * both look like a booking whose window is not current:
 *
 * - **Opening the first window.** A bundle booked while its plan had no period —
 *   during a trial, or before sales finished — was stored without one, because
 *   there was nothing to align to. Once the plan has a paid period the booking
 *   joins it. Left undone, a monthly bundle on a yearly trial kept granting its
 *   features and never acquired a window to bill them in.
 * - **Rolling the next one.** The ordinary case, to the plan's next day.
 *
 * It declines in four:
 *
 * - **A booking billed with the plan** — written before these columns existed,
 *   recognisable by having no rhythm of its own either. Giving it a window would
 *   start billing it a second time.
 * - **The plan has no paid period yet**, so there is still nothing to align to.
 * - **The period is still running.** The job's filter should not have offered it.
 * - **The booking's own cancellation has landed.** A declared one changes
 *   nothing, exactly as for a subscription. Nor does a landed one, or an ended
 *   plan, stop the last roll of a booking still before that end because no job
 *   ran in between: it gets the last period up to the end, on the terms of
 *   `momentToRollUpTo`, and nothing from the next call on.
 * - **The plan has ended, or ends before the new period could open.** This is
 *   the rule the alignment exists for: the bundle ends with the plan, without a
 *   cancellation of its own.
 *
 * Where the plan ends *inside* the new period — which only happens when someone
 * ends it off-anchor — the window is cut back to the plan's end rather than
 * allowed to outlive it. A bundle committed past its plan is the one state this
 * whole arrangement is built to prevent.
 */
export function computeNextBundlePeriod(
    booking: BundlePeriodRollInput,
    plan: BundlePlanContext,
    now: Date,
): BundlePeriodWindow | null {
    // Two dates end this booking, and neither may be run past: the plan's end,
    // and the booking's own cancellation. The second was missed for as long as
    // only the first was checked — a cancellation declared inside a minimum
    // term lands on a date measured from the booking, while periods land on the
    // plan's anchor, so the two rarely coincide and a renewal opened a whole
    // cycle past the date the cancel API had promised.
    const ownEnd = booking.canceledEffectiveAt ?? booking.canceledAt;
    const endsAt = earliest(plan.endsAt, ownEnd);
    const at =
        endsAt !== null && endsAt <= now
            ? momentToRollUpTo({
                  endsAt,
                  declaredAt: endsAt === ownEnd ? booking.canceledAt : plan.canceledAt,
                  windowEnd: booking.currentPeriodEnd,
                  subscription: plan,
              })
            : now;
    if (at === null) return null;

    const window =
        booking.currentPeriodEnd === null
            ? openFirstWindow(booking, plan, at)
            : rollNextWindow(booking, plan, at);
    if (window === null) return null;
    // However the window was arrived at, it stops where the booking does.
    if (endsAt !== null && endsAt <= window.currentPeriodStart) return null;
    return endsAt !== null && endsAt < window.currentPeriodEnd
        ? { currentPeriodStart: window.currentPeriodStart, currentPeriodEnd: endsAt }
        : window;
}

/** The earlier of two dates, either of which may be absent. */
function earliest(a: Date | null, b: Date | null): Date | null {
    if (a === null) return b;
    if (b === null) return a;
    return a <= b ? a : b;
}

/** A booking that was stored without a window, now that the plan has one. */
function openFirstWindow(
    booking: BundlePeriodRollInput,
    plan: BundlePlanContext,
    now: Date,
): BundlePeriodWindow | null {
    // No rhythm either: written before these columns existed, billed with the
    // plan, and not waiting for anything.
    if (booking.billingCycle === null) return null;
    const { currentPeriodEnd: planPeriodEnd } = plan;
    if (planPeriodEnd === null) return null;

    const planPeriodStart = plan.currentPeriodStart ?? now;
    const firstEnd = bundleFirstPeriodEnd({
        startedAt: planPeriodStart,
        cycle: booking.billingCycle,
        planPeriodStart: plan.currentPeriodStart,
        planPeriodEnd,
        planCalendar: resolvePlanCalendar(plan),
    });
    if (firstEnd === null) return null;
    // The plan's window may have opened months ago while nothing was here to
    // notice — a bundle booked during a trial, a yearly period that began in
    // January, a job that first runs in April. January to February would be a
    // window already over, and the documented integration writes once per
    // booking per run, so the booking joins in the period that runs now.
    if (firstEnd > now) return { currentPeriodStart: planPeriodStart, currentPeriodEnd: firstEnd };
    return windowRunningAt(firstEnd, booking.billingCycle, plan, now);
}

/**
 * The ordinary case: the period is over, the next one runs to the plan's next
 * day.
 *
 * To the period that holds `now`, not the one that follows on. A job that has
 * not run for three months would otherwise hand back a window that ended two
 * months ago, and the integration in the guide writes once per booking per run — so
 * catching up would take as many runs as were missed, and the booking would
 * drift away from the plan it runs in step with, which `computeNextPeriod`
 * moves to the same period.
 */
function rollNextWindow(
    booking: BundlePeriodRollInput,
    plan: BundlePlanContext,
    now: Date,
): BundlePeriodWindow | null {
    const { currentPeriodEnd } = booking;
    if (currentPeriodEnd === null || currentPeriodEnd > now) return null;
    return windowRunningAt(currentPeriodEnd, booking.billingCycle ?? plan.billingCycle, plan, now);
}

/** The period that holds `now` on the chain on from `boundary`, each ending on the plan's next day. */
function windowRunningAt(
    boundary: Date,
    cycle: BillingCycle,
    plan: BundlePlanContext,
    now: Date,
): BundlePeriodWindow {
    // Without a window of the plan the chain itself says its day, once and not
    // step by step: a short month would hand on the day it was clamped to.
    const { calendar, currentPeriodEnd } = planCyclesOf(plan);
    const cycles = { calendar, currentPeriodEnd: currentPeriodEnd ?? boundary };
    let start = boundary;
    let end = bundleNextPeriodEnd(start, cycle, cycles);
    while (end <= now) {
        start = end;
        end = bundleNextPeriodEnd(start, cycle, cycles);
    }
    return { currentPeriodStart: start, currentPeriodEnd: end };
}
