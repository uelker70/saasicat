// The pure decision behind a renewal: the next billing window of a
// subscription. A renewal keeps the plan version the subscription is bound to;
// a newer one reaches it as an offer, never through the renewal.
//
// Consumers implement the cron-job loop (DB query, transaction, audit, cache
// invalidate) — the platform provides the decision defined here.

import type { BillingCycle } from '@saasicat/core';
import { billingCalendarOf, periodRunningAt } from './billing-period.js';
import { momentToRollUpTo } from './roll-up-to-an-end.js';

/** Input shape for `computeNextPeriod`. */
export interface PeriodRollInput {
    /**
     * The day of the month this subscription is billed on, or null on a row
     * that predates the column. Null falls back to the day of the period end,
     * which is the reading that drifts — so a consumer that stores the anchor
     * gets the correct date and one that does not keeps today's behaviour.
     */
    billingAnchorDay?: number | null;
    /**
     * The zone the window counts its periods in, or null for UTC
     * (`billingCalendarOf`). Required: a window walked on in another calendar
     * than the one that counted it stops meeting its own boundaries.
     */
    billingTimeZone: string | null;
    /** Subscription.currentPeriodEnd. NULL → no period active → SKIP. */
    currentPeriodEnd: Date | null;
    billingCycle: BillingCycle;
    /**
     * When a cancellation was declared — and, on a row written before the two
     * fields parted company, also when it lands.
     *
     * It used to stop the renewal on its own, which was right while it carried
     * both meanings. Since they separated it is normally only "the customer
     * said so": a subscription cancelled in month three of a year still runs,
     * and stopping its renewal would end it nine months early.
     *
     * The exception is the row that predates the split. There `canceledAt`
     * holds the period end the old code computed and `canceledEffectiveAt` is
     * null, so reading only the second would roll a cancelled subscription into
     * another paid term, and the next one, forever.
     */
    canceledAt: Date | null;
    /**
     * When that cancellation lands. This is what stops the renewal.
     *
     * Null while none was declared. A period may still roll onto it: with a
     * notice period configured, a late cancellation lands at the end of the
     * FOLLOWING period, and that period has to exist to end.
     */
    canceledEffectiveAt: Date | null;
    /**
     * When a scheduled plan change is due, or null for none. Read only once a
     * cancellation has landed: a row still before that end is rolled up to it
     * unless a change was due first. Left out, such a row stays where it is.
     */
    pendingEffectiveAt?: Date | null;
    /**
     * The rhythm that change lands in, or null where it names none. Read beside
     * its date: a change into the year that the end settles is never made, so
     * the row is rolled up to the end past it. Left out, such a row stays where
     * it is, and its last periods are not charged.
     */
    pendingBillingCycle?: string | null;
}

/** Result: the next period window or `null` (skip). */
export interface NextPeriodWindow {
    currentPeriodStart: Date;
    currentPeriodEnd: Date;
    /**
     * The renewed commitment, which is the period itself.
     *
     * The minimum term IS the chosen billing period (rule a), it starts at
     * activation (rule c) and it renews with the period unless a cancellation
     * was declared first (rule d). Written on every roll so nothing has to
     * reconstruct it later from a start date and a cycle.
     */
    minimumTermUntil: Date;
}

/**
 * The window the subscription should hold at `now`, or `null` for nothing to
 * do.
 *
 * - `currentPeriodEnd === null` → `null`: a trial, or a subscription awaiting
 *   sales.
 * - `currentPeriodEnd > now` → `null`: the period still runs.
 * - A cancellation that has LANDED → `null`. A declared one has not, unless the
 *   row predates the split and carries its effective date in `canceledAt`.
 * - Unless the row still stands before that end, because no job ran in between:
 *   then the last period before it, whole, as a job on time would have written
 *   it, and `null` from the next call on. Only where the cancellation was
 *   declared while the window of the row still ran and no plan change was due
 *   before the end that a run still makes (`momentToRollUpTo`).
 * - Otherwise the period that holds `now`, one cycle long, and the minimum term
 *   renews with it.
 *
 * It begins at the old end where the job runs on time. After a job that did not
 * run for longer than a period it begins at the last boundary before `now`: a
 * window is one period, which the row states as the running one and the account
 * charges once. The periods in between are written nowhere on the row — the
 * account charges each of them from where it left off (`SC-PRIC-149`).
 */
export function computeNextPeriod(sub: PeriodRollInput, now: Date): NextPeriodWindow | null {
    if (sub.currentPeriodEnd === null) return null;
    if (sub.currentPeriodEnd > now) return null;
    // A declared cancellation does not stop anything; a landed one does.
    //
    // `landedAt` falls back to `canceledAt` for rows written before the two
    // fields separated: there it IS the effective date. A backfill is the other
    // half of this and belongs in the migration guide, but the reading must not
    // depend on every consumer having run it — an unbilled subscription that
    // keeps renewing is not a defect anybody notices from the inside.
    const landedAt = sub.canceledEffectiveAt ?? sub.canceledAt;
    const at =
        landedAt !== null && landedAt <= now
            ? momentToRollUpTo({
                  endsAt: landedAt,
                  declaredAt: sub.canceledAt,
                  windowEnd: sub.currentPeriodEnd,
                  subscription: { ...sub, endsAt: landedAt },
              })
            : now;
    if (at === null || sub.currentPeriodEnd > at) return null;
    // Counted on from the old end with the anchor, not the day of that end — it
    // has already been through a clamp. Reading the day from it is how a
    // subscription billed on the 31st ended up billed on the 28th for the rest
    // of its life after one February.
    const { start, end } = periodRunningAt(
        sub.currentPeriodEnd,
        sub.billingCycle,
        at,
        billingCalendarOf(sub),
    );
    return { currentPeriodStart: start, currentPeriodEnd: end, minimumTermUntil: end };
}
