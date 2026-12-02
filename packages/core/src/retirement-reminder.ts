// The one reminder a retirement sends (`SC-SUB-034`, and `SC-BUN-056` for an
// add-on): where staying put costs a subscription something, 14 days before
// the retirement takes effect. One answer for the run that sends it and for
// whatever shows it.

import { retirementSwitchTerms, type RetirementPricedSide } from './retirement-switch.js';
import type { VersionChange } from './subscription.types.js';
import { takesSomethingAway } from './version-offer.js';
import type { VersionRetiredNotice } from './version-retirement.types.js';
import { addDaysToDay, dayInZone, startOfDayInZone } from './zoned-day.js';

/** How many days before a retirement takes effect its reminder is due. */
export const RETIREMENT_REMINDER_LEAD_DAYS = 14;

/**
 * When the reminder of a retirement is due: the start of the day 14 calendar
 * days before the day it takes effect on, both days read in `timeZone`, the
 * installation's. Counted in days rather than in hours, because the tenant is
 * told of days, and across a change of clocks 14 times 24 hours is not 14 of
 * them.
 */
export function retirementReminderDueAt(
    notice: Pick<VersionRetiredNotice, 'effectiveAt'>,
    timeZone: string,
): Date {
    const effectiveDay = dayInZone(new Date(notice.effectiveAt), timeZone);
    return startOfDayInZone(addDaysToDay(effectiveDay, -RETIREMENT_REMINDER_LEAD_DAYS), timeZone);
}

/**
 * Whether the reminder is due at `now`: from its day until the retirement
 * takes effect. A run that did not happen on the day is caught up by the next
 * one before the date; after it there is nothing left to remind of.
 */
export function retirementReminderIsDue(
    notice: Pick<VersionRetiredNotice, 'effectiveAt'>,
    now: Date,
    timeZone: string,
): boolean {
    return (
        retirementReminderDueAt(notice, timeZone) <= now &&
        now.getTime() < Date.parse(notice.effectiveAt)
    );
}

/**
 * Whether staying put costs the subscription something when the retirement
 * takes effect (D9): the replacement takes a feature or a quota away, or is
 * dearer in `billingCycle`, the rhythm it is billed in then — or not sold in
 * it. A price that rises only in another rhythm costs it nothing. A plan
 * version's retirement and an add-on version's are judged alike.
 */
export function retirementCostsTheSubscription(
    notice: {
        readonly retired: RetirementPricedSide;
        readonly replacement: RetirementPricedSide;
        readonly changes: readonly VersionChange[];
        readonly lastDayToCancel: string;
    },
    billingCycle: string,
): boolean {
    if (notice.changes.some(takesSomethingAway)) return true;
    const terms = retirementSwitchTerms(notice, billingCycle);
    return terms === null || terms.held !== null;
}
