import type { BillingCycle } from '@saasicat/core';

import {
    cancellationHasLanded,
    type CancellationDates,
} from '../entitlement/landed-cancellation.js';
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
 * comes (`PendingPlanMaterializationService`).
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

/**
 * Whether the cancellation of a subscription settles a change scheduled for
 * `scheduledFor`, which is then never made: one that takes effect by that
 * moment, so that no day of the change is left. One that takes effect later
 * settles nothing, even where it has taken effect by the time the run comes:
 * the days in between are the new plan's, as the subscriber was shown.
 */
export function isSettledByItsCancellation(sub: CancellationDates, scheduledFor: Date): boolean {
    return cancellationHasLanded(sub, scheduledFor);
}

/**
 * The moment the change scheduled on `sub` was due, where it is due at `now`
 * and a run is still to make it, or null. Not in a trial, whose change the
 * conversion makes.
 */
export function dueChangeOf(
    sub: CancellationDates & {
        readonly status: string;
        readonly pendingPlan: string | null;
        readonly pendingEffectiveAt: Date | null;
    },
    now: Date,
): Date | null {
    const { status, pendingPlan, pendingEffectiveAt: scheduledFor } = sub;
    if (status === 'TRIAL' || !pendingPlan || !scheduledFor || scheduledFor > now) return null;
    return isSettledByItsCancellation(sub, scheduledFor) ? null : scheduledFor;
}
