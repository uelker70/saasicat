import type { BillingCycle } from '@saasicat/core';

import {
    cancellationHasLanded,
    cancellationLandsAt,
    type CancellationDates,
} from '../entitlement/landed-cancellation.js';
import { advanceOneCycle, billingAnchorDay, type BillingCalendar } from './billing-period.js';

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

/** The window a scheduled change opens when it lands: where its periods are counted from, and how. */
export interface WindowAChangeOpens {
    readonly at: Date;
    readonly cycle: BillingCycle;
    readonly calendar: BillingCalendar;
}

/**
 * The window the change scheduled on `sub` opens, in `timeZone`, the
 * installation's, or null where nothing is scheduled. Every change that comes
 * due opens one — to another plan, another rhythm or another version of this
 * one — and its periods are counted, and priced, from the moment it was
 * scheduled for, however late the run that makes it comes; that run leaves the
 * subscription in the one that runs by then (`PendingPlanMaterializationService`).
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
 * Whether a cancellation takes effect by `scheduledFor`, the date of a
 * scheduled change, so that no day of the change is left. What a cancellation
 * being declared asks: any other makes the change that is due first, and lands
 * where that leaves the subscription, as after a run that came on time.
 */
export function takesEffectByTheChange(
    cancellation: CancellationDates,
    scheduledFor: Date,
): boolean {
    return cancellationHasLanded(cancellation, scheduledFor);
}

/** What tells whether the cancellation on record settles the change scheduled on a subscription. */
export interface CancelledBesideAChange extends CancellationDates {
    readonly billingCycle: string;
    readonly pendingBillingCycle: string | null;
}

/**
 * Whether the cancellation on record settles the change `sub` schedules for
 * `scheduledFor`, which is then never made: one that takes effect by that
 * moment, and, where the change moves the subscription into a longer rhythm,
 * one that takes effect before the first period of it would end. Nobody buys a
 * year to leave within it, and a subscriber whose cancellation could make the
 * change first leaves at the end of that year. Any other cancellation settles
 * nothing, even where it has taken effect by the time the run comes: the days
 * in between are the new plan's, as the subscriber was shown.
 *
 * That first period is counted in `timeZone`, the installation's, as the window
 * the change opens is (`windowOpenedBy`) and with it the end a cancellation
 * buys. The zone the row counts its running window in can be another, and a
 * year counted there may end an hour after the one the subscriber bought.
 */
export function isSettledByItsCancellation(
    sub: CancelledBesideAChange,
    scheduledFor: Date,
    timeZone: string,
): boolean {
    if (takesEffectByTheChange(sub, scheduledFor)) return true;
    const landsAt = cancellationLandsAt(sub);
    const cycle = rhythmTheChangeLandsIn(sub);
    if (!landsAt || cycle !== 'YEARLY' || sub.billingCycle !== 'MONTHLY') return false;
    return landsAt < advanceOneCycle(scheduledFor, cycle, calendarOpenedAt(scheduledFor, timeZone));
}

/**
 * The moment the change scheduled on `sub` was due, where it is due at `now`
 * and a run is still to make it, or null. Not in a trial, whose change the
 * conversion makes. `timeZone` is the installation's.
 */
export function dueChangeOf(
    sub: CancelledBesideAChange & {
        readonly status: string;
        readonly pendingPlan: string | null;
        readonly pendingEffectiveAt: Date | null;
    },
    now: Date,
    timeZone: string,
): Date | null {
    const { status, pendingPlan, pendingEffectiveAt: scheduledFor } = sub;
    if (status === 'TRIAL' || !pendingPlan || !scheduledFor || scheduledFor > now) return null;
    return isSettledByItsCancellation(sub, scheduledFor, timeZone) ? null : scheduledFor;
}
