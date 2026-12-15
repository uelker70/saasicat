// What the account gives back of a period a line does not use to its end: the
// unused rest of that period. Pure, beside `charge-derivation.ts`.
//
// One rule for every end that credits — the subscription or a booking ended at
// once while a feature was withdrawn, and a booking ended because something
// now holds every feature of it: the unused rest of each period charged is
// credited, net of the discounts it carried and of what a cancelled invoice
// took back, rounded to the cent per entry and never more than the period
// still costs. A period that was charged and starts at the end or later is
// credited whole. Where the end is credited decides only the contract and the
// line the credit is written under, never how much.
//
// The same rest is what a plan period opened inside one already charged sets
// off — an upgrade into a longer rhythm, or a return while the period ran —
// once, and less whatever of it was credited already (`SC-PRIC-116`).

import type {
    ContractLineItemRecord,
    NewSubscriberCharge,
    SubscriptionContractRecord,
} from '@saasicat/core';
import { prorate } from '@saasicat/core';

import {
    belongsTo,
    bookingPeriods,
    cents,
    correctionsOf,
    endOfPlanPeriod,
    laterOf,
    othersOf,
    planPeriods,
    remainingDays,
    withdrawalReductionsIn,
    type LinePeriod,
} from './account-periods.js';
import type { ChargeDerivationInput } from './charge-derivation.js';
import { chargeOf, lineById, type AccountEntry } from './charge-entries.js';

const CENTS = 100;

/** The subscription (null) or a booking, ended at `at` with its unused rest credited. */
export interface EndedAt {
    subscriptionBundleId: string | null;
    at: Date;
    /**
     * The contract line the end is credited under — the line a change writes
     * into its contract for the booking it ends, so that the credit is on the
     * invoice of the change. Absent where it is credited under the line that
     * charged the period, as an end at once is, or where nothing is written.
     */
    creditedUnder?: { contractId: string; lineId: string };
}

/** Where an end is credited, read from the account's contracts. */
export interface CreditedUnder {
    readonly contract: SubscriptionContractRecord;
    readonly line: ContractLineItemRecord;
}

/**
 * How the subscription (null) or a booking ended with its rest credited, where
 * the account is told so and the end is the one recorded: the subscription's
 * end, or the booking's. A booking ends with its subscription as well, and the
 * earlier of the two is its end.
 */
export function endingOf(
    input: ChargeDerivationInput,
    subscriptionBundleId: string | null,
): EndedAt | null {
    const ended = input.ended ?? [];
    const subscriptionEnd =
        ended.find(
            (one) =>
                one.subscriptionBundleId === null &&
                input.subscription.endsAt?.getTime() === one.at.getTime(),
        ) ?? null;
    if (subscriptionBundleId === null) return subscriptionEnd;
    const booking = input.bookings.find((one) => one.id === subscriptionBundleId);
    const bookingEnd =
        ended.find(
            (one) =>
                one.subscriptionBundleId === subscriptionBundleId &&
                booking?.canceledEffectiveAt?.getTime() === one.at.getTime(),
        ) ?? null;
    if (!subscriptionEnd || !bookingEnd) return subscriptionEnd ?? bookingEnd;
    return bookingEnd.at < subscriptionEnd.at ? bookingEnd : subscriptionEnd;
}

/**
 * The contract line an end is credited under where it names one in `currency`,
 * or null — then it is credited under the line that charged the period. A
 * line in another currency than the period was charged in cannot carry it: an
 * invoice is in one currency.
 */
export function creditedUnderOf(
    input: ChargeDerivationInput,
    ending: EndedAt,
    currency: string,
): CreditedUnder | null {
    const named = ending.creditedUnder;
    if (!named) return null;
    const contract = input.contracts.find((one) => one.id === named.contractId);
    const line = contract?.lineItems.find((one) => one.id === named.lineId);
    if (!contract || !line || line.currency !== currency) return null;
    return { contract, line };
}

/**
 * Credits the unused rest of each period a line that ended cuts short: the
 * plan and every booking where the subscription ended, the booking alone
 * where only it did. Net of every discount the period carried but a
 * withdrawal's reduction, which takes back its own days.
 */
export function unusedRestCredits(
    input: ChargeDerivationInput,
    entries: readonly AccountEntry[],
    dueSet: ReadonlySet<AccountEntry>,
): NewSubscriberCharge[] {
    const lines: Array<{ periods: LinePeriod[]; ending: EndedAt | null }> = [
        { periods: planPeriods(input, entries, dueSet), ending: endingOf(input, null) },
        ...input.bookings.map((booking) => ({
            periods: bookingPeriods(input, entries, dueSet, booking.id),
            ending: endingOf(input, booking.id),
        })),
    ];
    const credits: NewSubscriberCharge[] = [];
    for (const { periods, ending } of lines) {
        if (!ending) continue;
        for (const period of periodsCutShort(periods, ending.at)) {
            const credit = restOf(period, ending.at, entries, input);
            if (credit > 0) credits.push(...creditEntry(input, period, ending, credit));
        }
    }
    return credits;
}

/**
 * The periods an end at `at` cuts short: the latest one holding the moment —
 * a change into a longer rhythm started one of its own inside the period it
 * replaced — and each charged that starts after it, credited whole.
 */
function periodsCutShort(periods: readonly LinePeriod[], at: Date): LinePeriod[] {
    const holding = periods.filter((one) => one.start <= at && at < one.end).at(-1);
    const after = periods.filter(
        (one) => one.start > at && (holding === undefined || one.start >= holding.end),
    );
    return holding ? [holding, ...after] : after;
}

/**
 * The whole plan period a plan period opened at `at` opens inside, and what
 * it sets off of it, in cents: its unused rest from `at` (`restToSetOff`).
 * Null where the new period follows on from the account instead.
 */
export function setOffOfAPeriodOpenedAt(
    input: ChargeDerivationInput,
    entries: readonly AccountEntry[],
    at: Date,
): { replaced: LinePeriod; restCents: number } | null {
    const periods = planPeriods(input, entries, new Set());
    const replaced = periods.find(
        (period) => period.start < at && at < endOfPlanPeriod(period, periods),
    );
    if (!replaced) return null;
    return { replaced, restCents: restToSetOff(replaced, at, entries, input) };
}

/**
 * What a period opened inside `period` at `at` sets off of it, in cents: the
 * unused rest an end at `at` would credit, less what was credited of the
 * period already — an end at once while a feature was withdrawn gave back
 * the rest from that end. Never below nothing.
 */
function restToSetOff(
    period: LinePeriod,
    at: Date,
    entries: readonly AccountEntry[],
    input: ChargeDerivationInput,
): number {
    const { source, sourceRef } = period.charge;
    const credited = entries
        .filter(
            (entry) =>
                entry.origin === 'credit' &&
                entry.source === source &&
                entry.sourceRef === sourceRef &&
                belongsTo(entry, period),
        )
        .reduce((sum, entry) => sum - cents(entry.amountNet), 0);
    return Math.max(0, restOf(period, at, entries, input) - credited);
}

/** The unused rest of `period` from `at`, in cents, never more than the period still costs. */
function restOf(
    period: LinePeriod,
    at: Date,
    entries: readonly AccountEntry[],
    input: ChargeDerivationInput,
): number {
    const others = othersOf(period, entries, input);
    const rest = [...others, ...correctionsOf(others, entries)].reduce(
        (sum, entry) =>
            sum +
            cents(
                prorate(
                    entry.amountNet,
                    remainingDays(at, { ...period, start: entry.periodStart }),
                    Math.max(1, remainingDays(entry.periodStart, period)),
                ),
            ),
        0,
    );
    // Never more than the period still costs once its reductions — those
    // written and those this derivation takes back — and what cancelled
    // invoices took back are counted: the rest and the reduction are each
    // rounded to the cent, and the two halves of one cent must not credit a
    // cent nobody paid.
    const costs = [...others, ...withdrawalReductionsIn(period, entries, input)];
    const stillCosts = [...costs, ...correctionsOf(costs, entries)].reduce(
        (sum, entry) => sum + cents(entry.amountNet),
        0,
    );
    return Math.min(rest, stillCosts);
}

/**
 * The credit of `credit` cents for `period`, from the end — or from the
 * period's start where it starts after it — booked at the end, under the line
 * the end names or else the one that charged the period.
 */
function creditEntry(
    input: ChargeDerivationInput,
    period: LinePeriod,
    ending: EndedAt,
    credit: number,
): NewSubscriberCharge[] {
    const under =
        creditedUnderOf(input, ending, period.charge.currency) ?? chargedUnder(input, period);
    if (!under) return [];
    return [
        chargeOf(input, under.contract, under.line, {
            origin: 'credit',
            source: period.charge.source,
            sourceRef: period.charge.sourceRef,
            period: { start: laterOf(period.start, ending.at), end: period.end },
            amountNet: -credit / CENTS,
            bookedAt: ending.at,
        }),
    ];
}

function chargedUnder(input: ChargeDerivationInput, period: LinePeriod): CreditedUnder | null {
    const line = lineById(input.contracts, period.charge.contractLineItemId);
    const contract = input.contracts.find((one) => one.id === period.charge.contractId);
    return line && contract ? { contract, line } : null;
}
