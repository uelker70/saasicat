import type { BillingCycle } from '@saasicat/core';

import { billingCalendarOf } from './billing-period.js';
import { isSettledByItsCancellation } from './scheduled-change.js';

/** A subscription with the plan change scheduled on it, as a roll up to an end reads both. */
export interface ChangeBesideAnEnd {
    readonly billingCycle: BillingCycle;
    readonly billingTimeZone: string | null;
    /** When the subscription ends, or null while it runs on. */
    readonly endsAt: Date | null;
    /** When a scheduled plan change is due, null for none; undefined where nobody said. */
    readonly pendingEffectiveAt?: Date | null;
    /** The rhythm that change lands in, null for one that names none; undefined where nobody said. */
    readonly pendingBillingCycle?: string | null;
}

/** What a row says about an end that is over, for a roll that comes after it. */
export interface EndToRollUpTo {
    /** When it took effect. */
    readonly endsAt: Date;
    /** When it was declared, or null where the row does not say. */
    readonly declaredAt: Date | null | undefined;
    /** Where the window of the row ends, or null for a row without one. */
    readonly windowEnd: Date | null;
    /** The subscription, which can be another row's than the end: a booking ends on its own too. */
    readonly subscription: ChangeBesideAnEnd;
}

/**
 * The moment whose period a row left before its end is rolled to — the last one
 * before the end — or null where the row stays where it is.
 *
 * It is rolled only where a job on time would have written the same periods:
 *
 * - The end was not made at once, which writes one moment as both dates: such
 *   an end may have a credit reckoned from what was charged by then, and a
 *   period charged afterwards would stand beside it. A cancellation gives
 *   nothing back. It leaves at the end of the period that runs, also of one no
 *   job had opened yet, or, on the day a period ended, at that end a few hours
 *   before it was declared (`SC-CANC-044`).
 * - No plan change was due before the end. The run that makes it opens the last
 *   period itself, also after the end, and charges those from its date at its
 *   price; rolled meanwhile, they would stand at the price it replaces wherever
 *   the account does not wait for that run. A change the end of the subscription
 *   settles (`isSettledByItsCancellation`) is no such change: no run makes it, so
 *   nobody else would open the period.
 *
 * Where nobody says, it stays: a late job may charge less than one on time, and
 * never more.
 *
 * An add-on's own move to another version is no such reason. Where the run that
 * makes it did not come before the end either, the booking is charged at the
 * version it ran on by a job on time as well (`SC-BUN-050`, `SC-BUN-081`), and
 * that run clears what was scheduled, so the row could not say it for long.
 */
export function momentToRollUpTo({
    endsAt,
    declaredAt,
    windowEnd,
    subscription,
}: EndToRollUpTo): Date | null {
    if (!declaredAt || windowEnd === null) return null;
    const wasMadeAtOnce = declaredAt.getTime() === endsAt.getTime();
    if (wasMadeAtOnce) return null;
    const { pendingEffectiveAt } = subscription;
    if (pendingEffectiveAt === undefined) return null;
    const isDueFirst = pendingEffectiveAt !== null && pendingEffectiveAt < endsAt;
    if (isDueFirst && !isSettled(subscription, pendingEffectiveAt)) return null;
    return new Date(endsAt.getTime() - 1);
}

/**
 * Whether the end of `subscription` settles its change due on `dueAt`; not where
 * the rhythm of that change is unsaid. The first year of the change is counted
 * in the zone of the row, the only one a caller hands over. Where the
 * installation's is another, the two can be apart by the hour the clocks change
 * by, or by the last day of a February, and only an end between them is read
 * differently here than by the run that makes the change.
 */
function isSettled(subscription: ChangeBesideAnEnd, dueAt: Date): boolean {
    const { billingCycle, pendingBillingCycle, endsAt } = subscription;
    if (pendingBillingCycle === undefined) return false;
    return isSettledByItsCancellation(
        { billingCycle, pendingBillingCycle, canceledAt: endsAt, canceledEffectiveAt: endsAt },
        dueAt,
        billingCalendarOf(subscription).timeZone,
    );
}
