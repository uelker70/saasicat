import { computeNextPeriod, type PeriodRollInput } from './version-renewal.js';

/** A subscription's row, as the period it is in is read off it. */
export interface PeriodOfARow extends PeriodRollInput {
    readonly currentPeriodStart: Date | null;
    readonly startedAt: Date | null;
}

/**
 * The period `sub` is in at `now`, or null while it has none: the one its row
 * names while that runs, and once it is over the one the renewal opens
 * (`computeNextPeriod`), whether or not the job has come. The account charges
 * a change made in between for what is left of that period, so whatever quotes
 * one reads its period here.
 *
 * A subscription that has ended is in none that runs: the period named is over
 * at `now`, and no day of it is left.
 */
export function periodRunningNow(sub: PeriodOfARow, now: Date): { start: Date; end: Date } | null {
    if (sub.currentPeriodEnd === null) return null;
    const next = computeNextPeriod(sub, now);
    return next
        ? { start: next.currentPeriodStart, end: next.currentPeriodEnd }
        : { start: sub.currentPeriodStart ?? sub.startedAt ?? now, end: sub.currentPeriodEnd };
}

/**
 * Whether the renewal that opens the period `sub` is in at `now` is still to
 * come. A change made until then in the same rhythm is charged together with
 * that period, on one invoice, so no gross of its own can be named beside its
 * net.
 */
export function awaitsItsRenewal(sub: Pick<PeriodOfARow, 'currentPeriodEnd'>, now: Date): boolean {
    return sub.currentPeriodEnd !== null && sub.currentPeriodEnd <= now;
}
