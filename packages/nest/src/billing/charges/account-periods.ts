// The periods of a subscriber's account as the withdrawal and the unused-rest
// derivations read them: which whole periods a line was charged for, which
// entries move each period, what it still costs, and how many days are left of
// it. Pure, beside `charge-derivation.ts`.

import type { BillingCycle, ContractLineItemRecord } from '@saasicat/core';
import { dayInZone, monthsAfterInZone, movedChargeIdOf, toCents } from '@saasicat/core';

import { wholeCycleStart, type PlanCycles } from '../bundle-period.js';
import { coveredAddOnOf } from '../covered-add-on-lines.js';
import { withdrawalReductionOf } from '../feature-withdrawal-lines.js';
import type { ChargeDerivationInput, ChargePeriod } from './charge-derivation.js';
import {
    comesOff,
    isMoveOf,
    isWholePlanPeriod,
    lineById,
    type AccountEntry,
} from './charge-entries.js';
import { calendarOf, cycleOf } from './running-discounts.js';

const DAY_MS = 86_400_000;

/** An entry as the account holds it or is about to: written, or due in this derivation. */
type Entry = AccountEntry;

/** The contracts the entries of an account name their lines in: what reading a period takes. */
export type AccountContracts = Pick<ChargeDerivationInput, 'contracts'>;

/** A whole period the account holds of one line, and the charge that priced it. */
export interface ChargedPeriod<Charge extends Entry = Entry> extends ChargePeriod {
    readonly charge: Charge;
}

/** A charged period as the derivation of what is due reads it. */
export interface LinePeriod extends ChargedPeriod {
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

/** The periods `charges` priced, the earliest first. */
function periodsPricedBy<Charge extends Entry>(
    charges: readonly Charge[],
): ChargedPeriod<Charge>[] {
    return charges
        .map((charge) => ({ start: charge.periodStart, end: charge.periodEnd, charge }))
        .sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** The whole periods of the plan of `subscriptionId` among `entries`, the earliest first. */
export function chargedPlanPeriods<Charge extends Entry>(
    subscriptionId: string,
    entries: readonly Charge[],
): ChargedPeriod<Charge>[] {
    return periodsPricedBy(
        entries.filter((entry) => isWholePlanPeriod(entry, entries, subscriptionId)),
    );
}

/** The whole periods of the booking `subscriptionBundleId` among `entries`, the earliest first. */
export function chargedBookingPeriods<Charge extends Entry>(
    subscriptionBundleId: string,
    entries: readonly Charge[],
): ChargedPeriod<Charge>[] {
    return periodsPricedBy(
        entries.filter(
            (entry) =>
                entry.source === 'bundle' &&
                entry.sourceRef === subscriptionBundleId &&
                (entry.origin === 'bundleBooking' || entry.origin === 'renewal'),
        ),
    );
}

/** The whole plan periods the account holds or is about to, the earliest first. */
export function planPeriods(
    input: ChargeDerivationInput,
    entries: readonly Entry[],
    dueSet: ReadonlySet<Entry>,
): LinePeriod[] {
    return chargedPlanPeriods(input.subscription.id, entries).map((period) => ({
        ...period,
        due: dueSet.has(period.charge),
        cycleDays: daysBetween(period.start, period.end),
    }));
}

/**
 * The cycles of the plan a period of an add-on that begins at `at` is cut by:
 * those of the plan period it begins in, among `periods`. A change of the plan
 * may bill it on another day since, and moves no period begun before it. Where
 * none of `periods` holds `at`, those of the plan as it is billed `now`.
 *
 * The days that plan period begins and ends on tell the day it was billed on
 * (`calendarOf`). A year begins and ends in one month, which may be too short
 * for it: a year since 29 February ends on the 28th. The day on record says it
 * where the plan was billed on it from that period to its window now
 * (`isBilledOnTheDayOnRecordSince`).
 */
export function planCyclesAt(
    at: Date,
    periods: readonly PlanPeriodCharged[],
    now: PlanCycles,
): PlanCycles {
    const [holding] = periods
        .filter(({ charge }) => charge.periodStart <= at && at < charge.periodEnd)
        .sort((a, b) => b.charge.periodStart.getTime() - a.charge.periodStart.getTime());
    if (!holding) return now;
    return {
        calendar: isBilledOnTheDayOnRecordSince(holding, periods, now)
            ? now.calendar
            : calendarOf(holding, now.calendar.timeZone),
        currentPeriodEnd: holding.charge.periodEnd,
    };
}

/** A period of the plan, as its charge says it. */
interface PlanPeriodCharged {
    readonly charge: Pick<Entry, 'periodStart' | 'periodEnd'>;
}

/**
 * Whether the plan has been billed on its day on record since `period`: each of
 * its periods from that one on begins where the one before it ends, the last one
 * ends with the plan's window `now`, and all of them do so on that day, or on
 * the last of a shorter month. The two ends of one period alone do not say it:
 * 30 September to 30 September is a year billed on the 30th, and as well one
 * billed on the 31st.
 */
function isBilledOnTheDayOnRecordSince(
    period: PlanPeriodCharged,
    periods: readonly PlanPeriodCharged[],
    { calendar, currentPeriodEnd }: PlanCycles,
): boolean {
    const { timeZone, anchorDay } = calendar;
    if (anchorDay === null || currentPeriodEnd === null) return false;
    const day = (at: Date) => dayInZone(at, timeZone);
    const isOnIt = (at: Date) => day(monthsAfterInZone(at, 0, anchorDay, timeZone)) === day(at);
    const { periodStart, periodEnd } = period.charge;
    if (!isOnIt(periodStart)) return false;
    let billedTo = periodEnd;
    const after = periods
        .map(({ charge }) => charge)
        .filter((charge) => charge.periodStart > periodStart)
        .sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
    for (const next of after) {
        if (!isOnIt(billedTo) || day(next.periodStart) !== day(billedTo)) return false;
        billedTo = next.periodEnd;
    }
    return isOnIt(billedTo) && day(billedTo) === day(currentPeriodEnd);
}

/**
 * The whole periods of one booking the account holds or is about to: its
 * first and any other short one priced as a share of the whole cycle it ends,
 * and each renewal. Each is read in the rhythm of the line that priced it and
 * on the day the plan was billed on as it began: a change since moves neither.
 */
export function bookingPeriods(
    input: ChargeDerivationInput,
    entries: readonly Entry[],
    dueSet: ReadonlySet<Entry>,
    subscriptionBundleId: string,
): LinePeriod[] {
    const booking = input.bookings.find((one) => one.id === subscriptionBundleId);
    if (!booking) return [];
    const { contracts, subscription } = input;
    const plan = chargedPlanPeriods(subscription.id, entries);
    return chargedBookingPeriods(subscriptionBundleId, entries).map((period) => {
        const priced = lineById(contracts, period.charge.contractLineItemId);
        const cycle: BillingCycle = priced
            ? cycleOf(priced.billingCycle)
            : (booking.billingCycle ?? subscription.billingCycle);
        const cycles = planCyclesAt(period.start, plan, subscription);
        return {
            ...period,
            due: dueSet.has(period.charge),
            cycleDays: daysBetween(wholeCycleStart(period, cycle, cycles), period.end),
        };
    });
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
 * The entries of a period other than a withdrawal's: its charge, with what a
 * cancellation moved of the rest it set off (`restMovesOf`), what a change
 * inside it added up to its end, and the discounts that come off it
 * (`comesOff`). As charged: what a cancellation took back of any of them is
 * `correctionsOf` them.
 */
export function othersOf(
    period: ChargedPeriod,
    entries: readonly Entry[],
    input: AccountContracts,
): Entry[] {
    const { source, sourceRef } = period.charge;
    const setOffMoved = new Set(restMovesOf([period.charge], entries));
    return entries.filter((entry) => {
        if (!chargedIn(entry, period)) return false;
        if (setOffMoved.has(entry)) return true;
        if (entry.source === source && entry.sourceRef === sourceRef) {
            // The period's own charge, and what a change inside it added up to
            // its end; never a period of its own, nor a credit.
            return (
                entry === period.charge ||
                ((entry.origin === 'planChange' || entry.origin === 'bundleChange') &&
                    entry.periodStart > period.start)
            );
        }
        // What a cancellation took back of a discount stands on the discount's
        // line and in its period; it is `correctionsOf` that discount.
        if (entry.source !== 'discount' || entry.origin === 'reductionTakenBack') return false;
        const line = discountLineOf(entry, input);
        if (!line || withdrawalReductionOf(line)) return false;
        return comesOff(entry, line, period.charge, entries);
    });
}

/**
 * The corrections that moved one of `moved`: the cancellation of an invoice a
 * charge was not owed on, or not in full, takes that much back, and as much of
 * a discount on it that stands on another invoice (`movesOfCancellation`).
 * Either carries the period of the entry it moves, so it counts over the same
 * days.
 */
export function correctionsOf(moved: readonly Entry[], entries: readonly Entry[]): Entry[] {
    const ids = new Set(moved.flatMap((entry) => idOf(entry) ?? []));
    return entries.filter((entry) => {
        if (entry.correction !== null) return ids.has(entry.correction.chargeId);
        if (entry.source !== 'discount' || entry.origin !== 'reductionTakenBack') return false;
        const taken = movedChargeIdOf(entry.sourceRef);
        return taken !== null && ids.has(taken);
    });
}

/**
 * What cancellations moved of the rests `named` stand for (`SC-PRIC-136`): of
 * the credit of a period's rest, the part the period no longer has; of the
 * charge of a period that set one off, what it set off too much. Each names the
 * entry it moves beside the invoice cancelled, as a correction does
 * (`correctionSourceRefOf`), and stands under the same line and period.
 */
export function restMovesOf(named: readonly Entry[], entries: readonly Entry[]): Entry[] {
    const ids = new Set(named.flatMap((entry) => idOf(entry) ?? []));
    return entries.filter((entry) => {
        if (entry.correction !== null || entry.source === 'discount') return false;
        if (entry.origin !== 'restTakenBack' && entry.origin !== 'credit') return false;
        const moved = movedChargeIdOf(entry.sourceRef);
        return moved !== null && ids.has(moved);
    });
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
    period: ChargedPeriod,
    entries: readonly Entry[],
    input: AccountContracts,
): Entry[] {
    return entries.filter((entry) => {
        if (entry.source !== 'discount' || !chargedIn(entry, period)) return false;
        const line = discountLineOf(entry, input);
        if (!line || !withdrawalReductionOf(line)) return false;
        return comesOff(entry, line, period.charge, entries);
    });
}

/**
 * The discount line a discount entry moves. A reduction taken back as an add-on
 * a change ended is written under the line for that end, so that it stands on
 * the invoice of the change; it is still the reduction's, which its source
 * reference names.
 */
function discountLineOf(entry: Entry, input: AccountContracts): ContractLineItemRecord | null {
    const line = lineById(input.contracts, entry.contractLineItemId);
    if (!line || !coveredAddOnOf(line)) return line;
    for (const contract of input.contracts) {
        const named = contract.lineItems.find((item) => isMoveOf(entry.sourceRef, item.sourceKey));
        if (named) return named;
    }
    return null;
}

/**
 * What a period still costs after its other discounts, entry by entry: as owed,
 * what a cancellation took back of any of them counted.
 */
export function owedOfOthers(
    period: ChargedPeriod,
    entries: readonly Entry[],
    input: AccountContracts,
): Entry[] {
    const others = othersOf(period, entries, input);
    return [...others, ...correctionsOf(others, entries)];
}

/** What `moved` stands at in cents, each with every correction of it. */
export function asOwed(moved: readonly Entry[], entries: readonly Entry[]): number {
    return sumInCents([...moved, ...correctionsOf(moved, entries)]);
}

export function sumInCents(entries: readonly Entry[]): number {
    return entries.reduce((sum, entry) => sum + cents(entry.amountNet), 0);
}

/**
 * The credits of the unused rest of `period` the account holds — an end at
 * once, or an end because something now holds a booking whole — as the end
 * wrote them: what a cancellation moved of one since is `restMovesOf` it.
 */
export function restCreditsOf<Charge extends Entry>(
    period: ChargedPeriod,
    entries: readonly Charge[],
): Charge[] {
    const { source, sourceRef } = period.charge;
    return entries.filter(
        (entry) =>
            entry.origin === 'credit' &&
            entry.source === source &&
            isMoveOf(entry.sourceRef, sourceRef) &&
            belongsTo(entry, period),
    );
}

/** What `credits` of a period's rest still hold, in cents, with what cancellations moved of them. */
export function creditedCentsOf(credits: readonly Entry[], entries: readonly Entry[]): number {
    return 0 - asOwed([...credits, ...restMovesOf(credits, entries)], entries);
}

/** Whole days from `at` to the period's end, as the platform's proration counts them. */
export function remainingDays(at: Date, period: ChargePeriod): number {
    return Math.max(
        0,
        Math.min(periodDays(period), Math.round((period.end.getTime() - at.getTime()) / DAY_MS)),
    );
}

/** The days of `period` an entry that starts at `start` is charged for: one at least. */
export function chargedDays(start: Date, period: ChargePeriod): number {
    return Math.max(1, remainingDays(start, period));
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
