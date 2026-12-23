import { dayOfMonthInZone, monthsAfterInZone, type BillingCycle } from '@saasicat/core';

// Period-boundary calculations for subscriptions.
//
// A billing window counts its periods in a calendar: a time zone and the day
// of the month it is billed on. Each step reads the day and the time of day a
// clock in that zone shows, moves the month there, and finds the moment again
// (`monthsAfterInZone`), so a subscription that opened at half past midnight
// on 31 January in Berlin is billed at half past midnight in Berlin on
// 28 February and on 31 March, summer and winter alike. Counted in UTC the
// same window would be billed on the 30th, and an hour earlier or later on
// the clock whenever the clocks change.
//
// The calendar is the window's own — the installation's zone at the moment the
// window was opened, recorded on its row with the day it is billed on — and
// never the one the installation reads its days in now: boundaries already
// stored are facts that charges and invoices stand on, and the chain of
// periods is recomputed from them and compared to the millisecond. A window
// counted in one zone and walked on in another stops meeting its own
// boundaries at the next change of clocks.
//
// Where a step lands in the hour the clocks skip, it lands at the moment the
// clock jumps to — three o'clock for half past two — and the window runs on at
// three o'clock from there: the time of day is not stored, only read from the
// boundary before. In UTC every step is the arithmetic on UTC fields, to the
// millisecond.

/**
 * The calendar a billing window counts its periods in.
 *
 * Zone and day belong together: the day of the month a subscription is billed
 * on is a day in one zone, and the same moment can be the 31st in one and the
 * 30th in another.
 */
export interface BillingCalendar {
    /** The IANA zone its days and times of day are read in. */
    readonly timeZone: string;
    /** The day of the month it is billed on, or null where none is recorded. */
    readonly anchorDay: number | null;
}

/**
 * The zone a window is counted in when its row records none: the boundaries
 * such a row stores were counted in UTC, and a window keeps meeting its
 * stored boundaries only in the calendar they were counted in.
 */
const ZONE_OF_A_WINDOW_THAT_RECORDS_NONE = 'UTC';

const MONTHS_PER_YEAR = 12;

/** The columns of a subscription row that name the calendar of its window. */
export interface BillingCalendarColumns {
    readonly billingTimeZone: string | null;
    readonly billingAnchorDay?: number | null;
}

/**
 * The calendar the window of `row` counts its periods in: the zone it
 * records, or UTC where it records none, and its anchor where that can be a
 * day of a month (`usableAnchor`).
 */
export function billingCalendarOf(row: BillingCalendarColumns): BillingCalendar {
    return {
        timeZone: row.billingTimeZone || ZONE_OF_A_WINDOW_THAT_RECORDS_NONE,
        anchorDay: usableAnchor(row.billingAnchorDay),
    };
}

/**
 * One period onwards, on the calendar's anchor day where the month has one.
 *
 * The anchor is the day the subscription is billed on, and it survives months
 * that are too short for it. Without one, this function has to read the day
 * from its own input — and its own input is the previous clamped result, so a
 * February eats the anchor and never gives it back: 31 January became 28
 * February and then 28 March, 28 April, 28 May, for the rest of the
 * subscription's life. Three days lost once, invisibly, and every later date
 * measured from the wrong one.
 *
 * Clamping applies to the step's OUTPUT, never to the next step's input. A
 * subscription anchored on the 31st is billed on the 28th in February and on
 * the 31st again in March; one anchored on the 30th is billed on the 30th in
 * October, not the 31st. The anchor is a day number, not "the end of the
 * month".
 *
 * A calendar without an anchor reads the day `d` shows in its zone, which is
 * right wherever a caller has only one step to take and `d` is itself the
 * anchor. The time of day is the one `d` shows in the zone.
 */
export function advanceOneCycle(d: Date, cycle: BillingCycle, calendar: BillingCalendar): Date {
    return stepCycles(d, cycle === 'YEARLY' ? MONTHS_PER_YEAR : 1, calendar);
}

/**
 * One period backwards, on the calendar's anchor day where the month has one.
 *
 * The mirror of `advanceOneCycle`, and it exists for one question: how long is
 * the full period that ends here? A short first period is charged pro rata
 * against a whole cycle, and a whole cycle is only measurable from both of its
 * ends. Reading its length from the calendar month instead is wrong wherever
 * the anchor is not the 1st — a period ending on 28 February with an anchor of
 * 31 runs from 31 January, which is 28 days, not the 31 that February's
 * neighbour would suggest.
 *
 * The same clamp rule applies, and applies to this step's output: from 31
 * March backwards on anchor 31 is 28 February, and from there backwards again
 * is 31 January, not 28 January. The anchor is never consumed.
 */
export function retreatOneCycle(d: Date, cycle: BillingCycle, calendar: BillingCalendar): Date {
    return stepCycles(d, cycle === 'YEARLY' ? -MONTHS_PER_YEAR : -1, calendar);
}

/** `months` calendar months from `d`, on the anchor or the day `d` shows. */
function stepCycles(d: Date, months: number, calendar: BillingCalendar): Date {
    const day = usableAnchor(calendar.anchorDay) ?? dayOfMonthInZone(d, calendar.timeZone);
    return monthsAfterInZone(d, months, day, calendar.timeZone);
}

/**
 * The day of the month a subscription is billed on, in the zone its window is
 * counted in.
 *
 * Read from whichever date opened the current run of periods — the start of the
 * window, not the end of the last one, because the end has already been through
 * a clamp. Read as a clock in `timeZone` shows it: a window opened at half past
 * midnight on 31 January in Berlin is billed on the 31st, which in UTC is still
 * the 30th. An application that opens a window on its own path writes this day
 * and `timeZone` together (`columnsOfPeriodOpened`).
 */
export function billingAnchorDay(windowStart: Date, timeZone: string): number {
    return dayOfMonthInZone(windowStart, timeZone);
}

/**
 * An anchor that can be a day of a month, or nothing.
 *
 * A value outside 1–31 is treated as absent rather than clamped into range,
 * because a number that cannot be a day is not a day and guessing which one it
 * meant would be inventing a billing date. The column is a plain nullable
 * integer that a consumer's own backfill fills, and zero is what an `EXTRACT`
 * over a missing date can leave behind; handed on, it would make every step
 * of the window refuse to count.
 */
function usableAnchor(anchorDay: number | null | undefined): number | null {
    if (anchorDay === null || anchorDay === undefined) return null;
    if (!Number.isInteger(anchorDay) || anchorDay < 1 || anchorDay > 31) return null;
    return anchorDay;
}

/**
 * Finds the next period boundary that lies strictly **after** `after`.
 * Iterates from `startedAt` (fallback: `after`) by +1 cycle each time, until
 * the result is greater than `after`, in `calendar`.
 */
export function periodEndAfter(
    startedAt: Date | null,
    cycle: BillingCycle,
    after: Date,
    calendar: BillingCalendar,
): Date {
    const start = new Date(startedAt ?? after);
    // A subscription that starts in the future: the first period boundary is
    // the start itself.
    if (start > after) return start;
    return periodRunningAt(start, cycle, after, calendar).end;
}

/**
 * The period that holds `at` on the chain of periods running on from
 * `boundary`, which lies at or before `at`: one cycle, however many of them
 * lie between the two.
 */
export function periodRunningAt(
    boundary: Date,
    cycle: BillingCycle,
    at: Date,
    calendar: BillingCalendar,
): { start: Date; end: Date } {
    // Every step measures from the anchor rather than from the step before it:
    // a step without one reads the day of the boundary before, which a short
    // month has already clamped, and every later boundary carries the loss.
    // Resolved once, here, rather than inside every step, where each would fall
    // back to its own candidate's day. An anchor that cannot be a day is
    // absent, and absent means the day the window opened, read in its zone.
    const anchored = withAnchorFrom(calendar, boundary);
    let start = boundary;
    let end = advanceOneCycle(start, cycle, anchored);
    while (end <= at) {
        start = end;
        end = advanceOneCycle(start, cycle, anchored);
    }
    return { start, end };
}

/**
 * `calendar` with its anchor, or with the day `opened` shows in its zone where
 * it has none — an anchor that cannot be a day of a month counting as none
 * (`usableAnchor`). For a caller that steps more than once and has to resolve
 * the day once, before the first step, rather than let each step read its own.
 */
export function withAnchorFrom(
    calendar: BillingCalendar,
    opened: Date,
): BillingCalendar & { readonly anchorDay: number } {
    return {
        timeZone: calendar.timeZone,
        anchorDay: usableAnchor(calendar.anchorDay) ?? dayOfMonthInZone(opened, calendar.timeZone),
    };
}

/**
 * Returns the initial period window for a subscription
 * (`currentPeriodStart`/`currentPeriodEnd`), counted in `timeZone` — the
 * installation's zone at the moment the window opens (`installationZoneOf`),
 * which the row then records. `start` is `startedAt`, `end = start + 1 cycle`
 * on the day and at the time of day `startedAt` shows in that zone. We
 * deliberately do not iterate — on a plan change / renewal cron run the value
 * is actively reset.
 */
export function initialPeriodWindow(
    startedAt: Date,
    cycle: BillingCycle,
    timeZone: string,
): { start: Date; end: Date } {
    return {
        start: startedAt,
        end: advanceOneCycle(startedAt, cycle, { timeZone, anchorDay: null }),
    };
}

/**
 * Finds the earliest period boundary that lies **at least `minLeadDays` days**
 * in the future. Used by the notification cron to determine the effective
 * period for upcoming version changes:
 *
 *  - `BillingCycle = YEARLY` with `currentPeriodEnd ∈ [+42d, +43d)`: trivial,
 *    effective date = currentPeriodEnd.
 *  - `BillingCycle = MONTHLY` with `currentPeriodEnd in 16d`: 16d < 42d → the
 *    function jumps to the period after next (≥ 42d lead time).
 *
 * Spec: ROADMAP §2 no. 3 (advance-warning period), §6.1 (time-based selection).
 */
export function periodEndWithMinLead(
    startedAt: Date | null,
    cycle: BillingCycle,
    now: Date,
    calendar: BillingCalendar,
    minLeadDays = 42,
): Date {
    const minLeadMs = minLeadDays * 86_400_000;
    const anchored = withAnchorFrom(calendar, new Date(startedAt ?? now));
    let candidate = periodEndAfter(startedAt, cycle, now, anchored);
    while (candidate.getTime() - now.getTime() < minLeadMs) {
        candidate = advanceOneCycle(candidate, cycle, anchored);
    }
    return candidate;
}

/** What decides when a change that waits for the end of the term takes effect. */
export interface TermEndInput {
    status: string;
    trialEndsAt: Date | null;
    currentPeriodEnd: Date | null;
    minimumTermUntil: Date | null;
    startedAt: Date | null;
    currentBillingCycle: string;
    /** The zone the window counts its periods in, or null for UTC (`billingCalendarOf`). */
    billingTimeZone: string | null;
}

/**
 * When a change that waits for the end of the running term takes effect: the
 * end of a trial, else the later of the period end and the minimum term. A
 * commitment that outlasts the period is what a notice period produces, and a
 * change that landed at the period end would take effect inside it.
 */
export function termEndOf(input: TermEndInput, now: Date): Date {
    if (input.status === 'TRIAL' && input.trialEndsAt) return input.trialEndsAt;
    const periodEnd =
        input.currentPeriodEnd ??
        periodEndAfter(
            input.startedAt,
            // SAFETY: the usage port types the rhythm as a string, but the
            // column behind it is the `BillingCycle` enum in the canonical
            // schema, so the database holds it to the two values.
            input.currentBillingCycle as BillingCycle,
            now,
            billingCalendarOf({ billingTimeZone: input.billingTimeZone, billingAnchorDay: null }),
        );
    if (input.minimumTermUntil && input.minimumTermUntil > periodEnd) return input.minimumTermUntil;
    return periodEnd;
}
