// How long a payment can still be reversed: a returned direct debit or a
// chargeback can take it back until the end of the period its payment method
// allows.
//
// A page names the end as a day ("reversible until 5 December 2027"), so the
// day it names is the rule: the payment can be reversed at any hour of it, and
// from the next day on it cannot. Counted in hours instead — N times 24 from
// the moment it was recorded — the end is a moment inside the day the page
// names, and a payment recorded half an hour after midnight in Berlin, still
// the day before in UTC, would end a day earlier than the calendar says.
//
// The days are calendar days in the installation's zone, the zone every day a
// subscriber's record is shown in (`SC-UI-028`), counted from the day the
// payment was recorded on there. Decision and display ask this one file, so
// the day the record names is the day the decision applies.

import { addDaysToDay, dayInZone, startOfDayInZone, type CalendarDay } from './zoned-day.js';

/** The end of a payment's reversal period, as a day and as the moment after it. */
export interface PaymentReversalPeriod {
    /** The last day the payment can be reversed on, in the installation's zone: what a page names. */
    lastDay: CalendarDay;
    /**
     * The first moment of the day after `lastDay` there: the payment can be
     * reversed before it, and not from it on. What a payment keeps, so a later
     * change of the period or the zone leaves its end as it was decided.
     */
    reversibleUntil: Date;
}

/**
 * The end of the reversal period of a payment recorded at `recordedAt`, whose
 * payment method allows `days` calendar days, in `timeZone`: the day it was
 * recorded on there and `days` days more. Without days it is the day it was
 * recorded on.
 */
export function reversalPeriodOf(
    recordedAt: Date,
    days: number,
    timeZone: string,
): PaymentReversalPeriod {
    if (!Number.isInteger(days) || days < 0) {
        throw new RangeError('A reversal period is counted in whole days, none or more.');
    }
    const lastDay = addDaysToDay(dayInZone(recordedAt, timeZone), days);
    return { lastDay, reversibleUntil: startOfDayInZone(addDaysToDay(lastDay, 1), timeZone) };
}
