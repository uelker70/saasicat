// Calendar months in a time zone.
//
// A subscription that begins at half past midnight on 31 January in Berlin is
// billed on the 31st, or on the last day of a shorter month, at half past
// midnight in Berlin, summer and winter alike. Counted in UTC the same
// subscription would begin on 30 January, and its time of day would move by an
// hour whenever the clocks change. So a step of whole months reads the day and
// the time of day in the zone, moves the month there, and only then finds the
// moment again.

import { firstMomentInZone, localMomentInZone } from './zoned-day.js';

const MONTHS_PER_YEAR = 12;
const MS_PER_SECOND = 1000;
const FIRST_DAY_OF_A_MONTH = 1;
const LAST_DAY_OF_THE_LONGEST_MONTH = 31;
/** Where a local moment, `YYYY-MM-DDTHH:MM:SS`, keeps its year, month and time of day. */
const YEAR_END = 4;
const MONTH_START = 5;
const MONTH_END = 7;
const DAY_START = 8;
const TIME_START = 10;

/**
 * The moment `months` calendar months after `at` — before it where `months`
 * is negative, twelve of them a year — on day `day` of that month, or on its
 * last day where the month is shorter, at the time of day a clock in
 * `timeZone` shows at `at`, milliseconds included.
 *
 * `day` is the day the step lands on, not the day of `at`: a step from
 * 28 February on day 31 lands on 31 March. A month too short for it moves this
 * step's result only, so a run of steps that passes `day` to each keeps it.
 *
 * Where the clocks go forward and the month's day has no such time — half past
 * two on the morning they jump from two to three — the result is the moment
 * the clock jumps to, three o'clock, and its milliseconds are those of that
 * moment, none: it is the first moment the clock shows the time asked for or a
 * later one, as everywhere else, and no moment of that day shows a time
 * between. A step from there reads three o'clock, and keeps it. Where the
 * clocks go back and the day shows the time twice, the result is the first of
 * the two moments.
 *
 * In `UTC` this is the arithmetic of `Date.prototype.setUTCFullYear` with the
 * day clamped to the month. Throws a `RangeError` for no zone, a zone the
 * runtime does not know, a `day` that is not a whole number from 1 to 31, a
 * `months` that is not a whole number, and a result outside the years
 * 1000 to 9999, which a local moment cannot name.
 */
export function monthsAfterInZone(at: Date, months: number, day: number, timeZone: string): Date {
    if (!Number.isInteger(months)) throw new RangeError('Months are counted in whole months.');
    if (
        !Number.isInteger(day) ||
        day < FIRST_DAY_OF_A_MONTH ||
        day > LAST_DAY_OF_THE_LONGEST_MONTH
    ) {
        throw new RangeError(`${day} is no day of a month.`);
    }
    const local = localMomentInZone(at, timeZone);
    const monthIndex =
        Number(local.slice(0, YEAR_END)) * MONTHS_PER_YEAR +
        (Number(local.slice(MONTH_START, MONTH_END)) - 1) +
        months;
    const year = Math.floor(monthIndex / MONTHS_PER_YEAR);
    const month = monthIndex - year * MONTHS_PER_YEAR;
    const target = `${dayOfMonth(year, month, day)}${local.slice(TIME_START)}`;
    const moment = firstMomentInZone(target, timeZone);
    if (localMomentInZone(moment, timeZone) !== target) return moment;
    return new Date(moment.getTime() + millisecondsOf(at));
}

/**
 * The moment `months` calendar months after `at` — before it where `months`
 * is negative — on the day of the month `at` falls on in `timeZone`, or on the
 * last day of a month too short for it, at the same time of day there: three
 * months after 30 November is 28 February, or 29 February in a leap year.
 *
 * The day is read in the zone, not in UTC: half past midnight on 1 March in
 * Berlin is 28 February in UTC, and three months on from it is 1 June there,
 * not 28 May. Refuses what `monthsAfterInZone` refuses.
 */
export function calendarMonthsAfterInZone(at: Date, months: number, timeZone: string): Date {
    return monthsAfterInZone(at, months, dayOfMonthInZone(at, timeZone), timeZone);
}

/**
 * The day of the month, 1 to 31, that a clock in `timeZone` shows at `at`:
 * half past midnight on 1 March in Berlin is the 1st there and the 28th or
 * 29th in UTC. Throws a `RangeError` for no zone and for one the runtime does
 * not know.
 */
export function dayOfMonthInZone(at: Date, timeZone: string): number {
    return Number(localMomentInZone(at, timeZone).slice(DAY_START, TIME_START));
}

/** Day `day` of `month` (0 for January) in `year`, or its last day, as `YYYY-MM-DD`. */
function dayOfMonth(year: number, month: number, day: number): string {
    // Day 0 of the next month is the last day of this one.
    const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const twoDigits = (value: number) => String(value).padStart(2, '0');
    return `${String(year).padStart(YEAR_END, '0')}-${twoDigits(month + 1)}-${twoDigits(Math.min(day, lastDay))}`;
}

/** The milliseconds `at` lies past its whole second, before 1970 as after. */
function millisecondsOf(at: Date): number {
    return ((at.getTime() % MS_PER_SECOND) + MS_PER_SECOND) % MS_PER_SECOND;
}
