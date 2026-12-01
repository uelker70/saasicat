import type { BillingCycle } from '@saasicat/core';

import { billingAnchorDay, type BillingCalendar } from './billing-period.js';

/**
 * The rhythm a scheduled change lands in: the one it names, or monthly for a
 * change written without one, which is what the materialization applies.
 * Everything that looks ahead to a scheduled change reads it here, so the
 * subscription it expects is the one the change brings.
 */
export function rhythmTheChangeLandsIn(change: {
    readonly pendingBillingCycle: string | null;
}): BillingCycle {
    return (change.pendingBillingCycle ?? 'MONTHLY') as BillingCycle;
}

/**
 * The calendar of a window opened at `at` in `timeZone`, the installation's:
 * billed on the day it opens there, as `columnsOfPeriodOpened` records it.
 * Every window still to be opened — the first paid one at the end of a trial,
 * the one a scheduled change opens — is counted in it, never in the calendar
 * the row records for the window running now.
 */
export function calendarOpenedAt(at: Date, timeZone: string): BillingCalendar {
    return { timeZone, anchorDay: billingAnchorDay(at, timeZone) };
}

/** The window a scheduled change opens when it lands. */
export interface WindowAChangeOpens {
    readonly at: Date;
    readonly cycle: BillingCycle;
    readonly calendar: BillingCalendar;
}

/**
 * The window the change scheduled on `sub` opens, in `timeZone`, the
 * installation's, or null where nothing is scheduled. Every change that comes
 * due opens one — to another plan, another rhythm or another version of this
 * one — at the moment it was scheduled for, however late the run that makes it
 * comes (`PendingPlanMaterializationService`). Only a contract written after
 * that moment, while the change was due, moves it to the run.
 */
export function windowOpenedBy(
    sub: {
        readonly pendingPlan: string | null;
        readonly pendingBillingCycle: string | null;
        readonly pendingEffectiveAt: Date | null;
    },
    timeZone: string,
): WindowAChangeOpens | null {
    if (!sub.pendingPlan || !sub.pendingEffectiveAt) return null;
    return {
        at: sub.pendingEffectiveAt,
        cycle: rhythmTheChangeLandsIn(sub),
        calendar: calendarOpenedAt(sub.pendingEffectiveAt, timeZone),
    };
}
