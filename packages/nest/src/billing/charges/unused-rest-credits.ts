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
// A period can be credited twice: an add-on ended at once ends sooner still once
// a change made late turns out to have included it from its date. The second
// credit is then what the first left of the rest (`restToSetOff`).
//
// The same rest is what a plan period opened inside one already charged sets
// off — an upgrade into a longer rhythm, or a return while the period ran —
// once, and less whatever of it was credited already (`period-set-off.ts`,
// `SC-PRIC-116`).

import type { ContractLineItemRecord, NewSubscriberCharge } from '@saasicat/core';
import { prorate } from '@saasicat/core';

import { cancellationLandsAt } from '../../entitlement/landed-cancellation.js';
import {
    asOwed,
    chargedDays,
    bookingPeriods,
    cents,
    creditedCentsOf,
    laterOf,
    owedOfOthers,
    planPeriods,
    remainingDays,
    restCreditsOf,
    sumInCents,
    withdrawalReductionsIn,
    type AccountContracts,
    type ChargedPeriod,
    type LinePeriod,
} from './account-periods.js';
import type { ChargeDerivationInput } from './charge-derivation.js';
import {
    chargeOf,
    freeMoveRefOf,
    lineById,
    type AccountEntry,
    type ContractCharged,
} from './charge-entries.js';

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
    readonly contract: ContractCharged;
    readonly line: ContractLineItemRecord;
}

/**
 * How the subscription (null) or a booking ended with its rest credited, where
 * the account is told so and the end is the one recorded: the subscription's
 * end, or the booking's. A booking ends with its subscription as well, and the
 * earlier of the two is its end: one that ended before the subscription did has
 * nothing left for that end to credit.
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
    const endedAt = booking ? cancellationLandsAt(booking) : null;
    if (!subscriptionEnd || (endedAt && endedAt < subscriptionEnd.at)) return bookingEnd;
    return subscriptionEnd;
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
 * withdrawal's reduction, which takes back its own days, and less whatever of it
 * was credited already.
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
            const credit = restToSetOff(period, ending.at, entries, input);
            if (credit > 0) credits.push(...creditEntry(input, period, ending, credit, entries));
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
 * What an end of `period` at `at` still credits, or a period opened inside it
 * sets off of it, in cents: its unused rest from `at`, less what was credited of
 * it already. Never below nothing.
 */
export function restToSetOff(
    period: ChargedPeriod,
    at: Date,
    entries: readonly AccountEntry[],
    input: AccountContracts,
): number {
    const credited = creditedCentsOf(restCreditsOf(period, entries), entries);
    return Math.max(0, unusedRestOf(period, at, entries, input) - credited);
}

/**
 * The unused rest of `period` from `at`, in cents, never more than the period
 * still costs. What was credited of it already is not taken off: an end takes off
 * all of it (`restToSetOff`), a cancellation that moves the credits themselves
 * only what it moved of the others (`movesOfCancellation`).
 */
export function unusedRestOf(
    period: ChargedPeriod,
    at: Date,
    entries: readonly AccountEntry[],
    input: AccountContracts,
): number {
    const others = owedOfOthers(period, entries, input);
    const rest = others.reduce(
        (sum, entry) =>
            sum +
            cents(
                prorate(
                    entry.amountNet,
                    remainingDays(at, { ...period, start: entry.periodStart }),
                    chargedDays(entry.periodStart, period),
                ),
            ),
        0,
    );
    // Never more than the period still costs once its reductions — those
    // written and those this derivation takes back — and what cancelled
    // invoices took back are counted: the rest and the reduction are each
    // rounded to the cent, and the two halves of one cent must not credit a
    // cent nobody paid.
    const reductions = asOwed(withdrawalReductionsIn(period, entries, input), entries);
    return Math.min(rest, sumInCents(others) + reductions);
}

/**
 * The credit of `credit` cents for `period`, from the end — or from the
 * period's start where it starts after it — booked at the end, under the line
 * the end names or else the one that charged the period.
 *
 * The account may hold a credit from that moment already: a change made after
 * the end opens a period inside the one the end credited. Both start at the
 * end, and the account keeps one entry per key (`entryKeyOf`), so each further
 * one is numbered (`freeMoveRefOf`).
 */
function creditEntry(
    input: ChargeDerivationInput,
    period: LinePeriod,
    ending: EndedAt,
    credit: number,
    entries: readonly AccountEntry[],
): NewSubscriberCharge[] {
    const under =
        creditedUnderOf(input, ending, period.charge.currency) ?? chargedUnder(input, period);
    if (!under) return [];
    const { source, sourceRef } = period.charge;
    const start = laterOf(period.start, ending.at);
    return [
        chargeOf(input, under.contract, under.line, {
            origin: 'credit',
            source,
            sourceRef: freeMoveRefOf(sourceRef, { origin: 'credit', source, start }, entries),
            period: { start, end: period.end },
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
