// The last day a cancellation can be declared and still end a term on time.
//
// A page names the notice deadline as a day ("the notice period ended on
// 1 October"), so the day it names is the rule: a cancellation declared on it
// is in time at any hour, and one declared the next day is not. Counted in
// hours instead — N times 24 back from the term end — the deadline is a moment
// inside the day the page names: for a term ending at 14:00 the named day
// closes at 14:00, and across a change of clocks it can close an hour after it
// began.
//
// The days are calendar days in the installation's zone, the zone every day a
// tenant is shown is read in (`SC-UI-028`). Decision and display ask this one
// file, so the day a tenant is told is the day the decision applies.

import { addDaysToDay, daysAround, startOfDayInZone, type CalendarDay } from './zoned-day.js';

/**
 * The last day a cancellation owed `noticeDays` of notice is in time for a
 * term ending at `termEndsAt`, in `timeZone`: the term's last day less
 * `noticeDays` calendar days. The term's last day is the day before the one
 * `termEndsAt` falls on where it ends at midnight there, and that day
 * otherwise — a term ending at 14:00 on 1 November still runs on it.
 *
 * Without notice it is the term's last day itself.
 */
export function lastDayToCancelFor(
    termEndsAt: Date,
    noticeDays: number,
    timeZone: string,
): CalendarDay {
    if (!Number.isInteger(noticeDays) || noticeDays < 0) {
        throw new RangeError('Notice is counted in whole days, none or more.');
    }
    return addDaysToDay(daysAround(termEndsAt, timeZone).until, -noticeDays);
}

/**
 * The moment a cancellation owed `noticeDays` of notice becomes too late for
 * a term ending at `termEndsAt`: the first moment of the day after
 * `lastDayToCancelFor`, in `timeZone`. A cancellation declared before it is in
 * time; its `until` day (`daysAround`) is the last day to cancel.
 */
export function noticeClosesAt(termEndsAt: Date, noticeDays: number, timeZone: string): Date {
    return startOfDayInZone(
        addDaysToDay(lastDayToCancelFor(termEndsAt, noticeDays, timeZone), 1),
        timeZone,
    );
}
