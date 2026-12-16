// The periods of a subscriber's account as the withdrawal and the unused-rest
// derivations read them: which whole periods a line was charged for, which
// entries move each period, what it still costs, and how many days are left of
// it. Pure, beside `charge-derivation.ts`.

import type { BillingCycle, ContractLineItemRecord } from '@saasicat/core';
import { toCents } from '@saasicat/core';

import { bundleFirstPeriodStart } from '../bundle-period.js';
import { coveredAddOnOf } from '../covered-add-on-lines.js';
import { withdrawalReductionOf } from '../feature-withdrawal-lines.js';
import type { ChargeDerivationInput, ChargePeriod } from './charge-derivation.js';
import {
    addOnHoldOf,
    isMoveOf,
    isWholePlanPeriod,
    lineById,
    type AccountEntry,
} from './charge-entries.js';

const DAY_MS = 86_400_000;

/** An entry as the account holds it or is about to: written, or due in this derivation. */
type Entry = AccountEntry;

/** A whole period of one line, and the charge that priced it. */
export interface LinePeriod extends ChargePeriod {
    readonly charge: Entry;
    /** Whether the charge is due in this derivation rather than already written. */
    readonly due: boolean;
    /** The days of the whole cycle the period is a share of, which a reduction is a share of too. */
    readonly cycleDays: number;
}

/**
 * Whether an entry moves `period`: it starts inside the period and runs to
 * its end, as every entry of the period does. An entry of the period a change
 * into a longer rhythm replaced starts inside the new one too, and ends with
 * the old.
 */
export function belongsTo(entry: Entry, period: ChargePeriod): boolean {
    return (
        entry.periodStart >= period.start &&
        entry.periodStart < period.end &&
        entry.periodEnd.getTime() === period.end.getTime()
    );
}

/**
 * Where a whole plan period ends as the subscription's own: at the start of
 * the first period of its own that a change opened inside it — an upgrade into
 * a longer rhythm, or a return while it still ran — which replaced the rest of
 * it, or else at its own end. Nothing opened after that replaces it again, and
 * the periods after the change run on from the one the change opened.
 * `opensAt` is the start of a period about to open that `periods` does not
 * hold yet, counted as one of them.
 */
export function endOfPlanPeriod(
    period: ChargePeriod,
    periods: readonly ChargePeriod[],
    opensAt: Date | null = null,
): Date {
    const starts = periods.map((other) => other.start);
    return [...starts, ...(opensAt ? [opensAt] : [])].reduce(
        (end, start) => (start > period.start && start < end ? start : end),
        period.end,
    );
}

/** The whole plan periods the account holds or is about to, the earliest first. */
export function planPeriods(
    input: ChargeDerivationInput,
    entries: readonly Entry[],
    dueSet: ReadonlySet<Entry>,
): LinePeriod[] {
    return entries
        .filter((entry) => isWholePlanPeriod(entry, entries, input.subscription.id))
        .map((entry) => ({
            start: entry.periodStart,
            end: entry.periodEnd,
            charge: entry,
            due: dueSet.has(entry),
            cycleDays: daysBetween(entry.periodStart, entry.periodEnd),
        }))
        .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/**
 * The whole periods of one booking the account holds or is about to: its
 * first, short one priced as a share of the whole cycle it ends, and each
 * renewal.
 */
export function bookingPeriods(
    input: ChargeDerivationInput,
    entries: readonly Entry[],
    dueSet: ReadonlySet<Entry>,
    subscriptionBundleId: string,
): LinePeriod[] {
    const booking = input.bookings.find((one) => one.id === subscriptionBundleId);
    if (!booking) return [];
    const cycle: BillingCycle = booking.billingCycle ?? input.subscription.billingCycle;
    return entries
        .filter(
            (entry) =>
                entry.source === 'bundle' &&
                entry.sourceRef === subscriptionBundleId &&
                (entry.origin === 'bundleBooking' || entry.origin === 'renewal'),
        )
        .map((entry) => ({
            start: entry.periodStart,
            end: entry.periodEnd,
            charge: entry,
            due: dueSet.has(entry),
            cycleDays: daysBetween(
                bundleFirstPeriodStart(entry.periodEnd, cycle, input.subscription.calendar),
                entry.periodEnd,
            ),
        }))
        .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/**
 * Whether `entry` is one `period` was charged, changed or discounted by. A
 * correction is not: it moves the entry it names, and `correctionsOf` counts it
 * with that entry. A discount's correction carries the discount's contract
 * line, so read by its line it would pass for the discount itself.
 */
function chargedIn(entry: Entry, period: ChargePeriod): boolean {
    return entry.correction === null && belongsTo(entry, period);
}

/**
 * The entries of a period other than a withdrawal's: its charge, what a change
 * inside it added up to its end, and the discounts it carried — a held add-on
 * price on its booking, every other discount on the plan. As charged: what a
 * cancellation took back of any of them is `correctionsOf` them.
 */
export function othersOf(
    period: LinePeriod,
    entries: readonly Entry[],
    input: ChargeDerivationInput,
): Entry[] {
    const { source, sourceRef } = period.charge;
    return entries.filter((entry) => {
        if (!chargedIn(entry, period)) return false;
        if (entry.source === source && entry.sourceRef === sourceRef) {
            // The period's own charge, and what a change inside it added up to
            // its end; never a period of its own, nor a credit.
            return (
                entry === period.charge ||
                ((entry.origin === 'planChange' || entry.origin === 'bundleChange') &&
                    entry.periodStart > period.start)
            );
        }
        if (entry.source !== 'discount') return false;
        const line = discountLineOf(entry, input);
        if (!line || withdrawalReductionOf(line)) return false;
        const hold = addOnHoldOf(line);
        return source === 'bundle' ? hold?.subscriptionBundleId === sourceRef : !hold;
    });
}

/**
 * The corrections that moved one of `moved`: the cancellation of an invoice a
 * charge was not owed on, or not in full, takes that much back. A correction
 * carries the period of the charge it corrects, so it counts over the same
 * days.
 */
export function correctionsOf(moved: readonly Entry[], entries: readonly Entry[]): Entry[] {
    const ids = new Set(moved.flatMap((entry) => idOf(entry) ?? []));
    return entries.filter(
        (entry) => entry.correction !== null && ids.has(entry.correction.chargeId),
    );
}

/** The id of an entry the journal holds; one due in this derivation has none yet. */
function idOf(entry: Entry): string | null {
    return 'id' in entry && typeof entry.id === 'string' ? entry.id : null;
}

/**
 * The reductions of withdrawals in a period of its line: written, or derived in
 * this run. As charged, like `othersOf`.
 */
export function withdrawalReductionsIn(
    period: LinePeriod,
    entries: readonly Entry[],
    input: ChargeDerivationInput,
): Entry[] {
    const { source, sourceRef } = period.charge;
    return entries.filter((entry) => {
        if (entry.source !== 'discount' || !chargedIn(entry, period)) return false;
        const line = discountLineOf(entry, input);
        const reduction = line ? withdrawalReductionOf(line) : null;
        if (!reduction) return false;
        return source === 'bundle'
            ? reduction.subscriptionBundleId === sourceRef
            : reduction.subscriptionBundleId === null;
    });
}

/**
 * The discount line a discount entry moves. A reduction taken back as an add-on
 * a change ended is written under the line for that end, so that it stands on
 * the invoice of the change; it is still the reduction's, which its source
 * reference names.
 */
function discountLineOf(entry: Entry, input: ChargeDerivationInput): ContractLineItemRecord | null {
    const line = lineById(input.contracts, entry.contractLineItemId);
    if (!line || !coveredAddOnOf(line)) return line;
    for (const contract of input.contracts) {
        const named = contract.lineItems.find((item) => isMoveOf(entry.sourceRef, item.sourceKey));
        if (named) return named;
    }
    return null;
}

/**
 * What a period still costs after its other discounts, in cents: as owed, what
 * a cancellation took back of any of them counted.
 */
export function netOfOthers(
    period: LinePeriod,
    entries: readonly Entry[],
    input: ChargeDerivationInput,
): number {
    return asOwed(othersOf(period, entries, input), entries);
}

/** What `moved` stands at in cents, each with every correction of it. */
export function asOwed(moved: readonly Entry[], entries: readonly Entry[]): number {
    return [...moved, ...correctionsOf(moved, entries)].reduce(
        (sum, entry) => sum + cents(entry.amountNet),
        0,
    );
}

/**
 * The credits of the unused rest of `period` the account holds — an end at
 * once, or an end because something now holds a booking whole.
 */
export function restCreditsOf(period: LinePeriod, entries: readonly Entry[]): Entry[] {
    const { source, sourceRef } = period.charge;
    return entries.filter(
        (entry) =>
            entry.origin === 'credit' &&
            entry.source === source &&
            entry.sourceRef === sourceRef &&
            belongsTo(entry, period),
    );
}

/** Whole days from `at` to the period's end, as the platform's proration counts them. */
export function remainingDays(at: Date, period: ChargePeriod): number {
    return Math.max(
        0,
        Math.min(periodDays(period), Math.round((period.end.getTime() - at.getTime()) / DAY_MS)),
    );
}

export function periodDays(period: ChargePeriod): number {
    return daysBetween(period.start, period.end);
}

function daysBetween(from: Date, to: Date): number {
    return Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY_MS));
}

export function cents(amount: number): number {
    return toCents(amount);
}

export function laterOf(a: Date, b: Date): Date {
    return b > a ? b : a;
}

export function earliestOf(...dates: Array<Date | null>): Date | null {
    return dates.reduce<Date | null>(
        (earliest, date) =>
            date !== null && (earliest === null || date < earliest) ? date : earliest,
        null,
    );
}
