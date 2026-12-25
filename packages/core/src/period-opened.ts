// What opening a billing window writes. One rule for every adapter, and for
// the platform where it has to know what a plan change left behind.

import { dayOfMonthInZone } from './zoned-month.js';

/** The period columns a write opening a window sets. */
export interface PeriodOpenedColumns {
    readonly currentPeriodStart: Date;
    readonly currentPeriodEnd: Date;
    readonly billingAnchorDay: number;
    readonly billingTimeZone: string;
}

/**
 * The columns a write that opens the window from `periodStart` to `periodEnd`
 * in `timeZone` sets; `null` where it opens none, and the period, the billing
 * day and the zone stay as they are.
 *
 * The window records the calendar it counts its periods in: the zone, and the
 * day of the month `countedFrom` shows there, which it is billed on. That is
 * the moment its periods are counted from: `periodStart`, except where a change
 * made late opens a later period of its rhythm. The start of that one may have
 * been through the clamp of a short month, and read from it, a subscription
 * billed on the 31st would be billed on the 28th from then on. Both are written
 * only when a window is opened: a renewal reading its own previous
 * result is exactly the drift the day exists to stop, and a window counted on
 * in a zone other than the one its boundaries were counted in stops meeting
 * them at the next change of clocks.
 */
export function columnsOfPeriodOpened(
    periodStart: Date | null,
    periodEnd: Date | null,
    timeZone: string,
    countedFrom: Date | null = periodStart,
): PeriodOpenedColumns | null {
    if (!periodStart || !periodEnd) return null;
    return {
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        billingAnchorDay: dayOfMonthInZone(countedFrom ?? periodStart, timeZone),
        billingTimeZone: timeZone,
    };
}
