// What cancelling an invoice moves in the account besides the charges it
// corrects (`SC-PRIC-136`). Pure, beside `charge-derivation.ts`, whose rules it
// reads the account by; the cancellation writes what this answers in its own
// transaction.
//
// A correction lowers what a period costs. Four things stand on that figure,
// each possibly on another invoice, and none of them moves by itself: the
// discounts on the charge, the reductions a feature withdrawal took off the
// period, the credit of its unused rest where something ended inside it, and
// the rest a period opened inside it set off. The next run would move the
// reductions, and nothing would move the discounts and the two rests, which
// are written once — and after an end no run need come at all. So the
// cancellation moves all four.
//
// A discount stands under the contract it was agreed in, so on another invoice
// than the charge once a change has written a newer contract. It moves as one
// standing beside its charge does (`lineCorrectionsOf`): in the share the
// charge fell, the remainder its own.
//
// A rest moves by what this cancellation changes of it: the rest as it was
// owed before, less the rest as it is owed after, both by the rule that wrote
// it (`unusedRestOf`, `restToSetOff`). The difference, and not the distance to
// what would be owed, so that a take-back the operator has said is not owed
// stays waived when another invoice of the period is cancelled, and a
// cancellation that corrects nothing writes nothing. It never takes back more
// than the entry it moves still holds, and what two credits of one period both
// reach is moved once.
//
// A period that set off less costs more, so its own rest — credited, or set
// off by a period opened inside it in turn — grows with it; the periods are
// read in the order they began, each with what the ones before it moved.
//
// Everything is booked at the cancellation, so what it moves under one
// contract stands on one invoice of the next run.

import {
    correctionSourceRefOf,
    dayInZone,
    lastDayInZone,
    type AdminAccountMove,
    type ContractLineItemRecord,
    type NewSubscriberCharge,
    type SubscriberChargeRecord,
    type SubscriptionContractRecord,
} from '@saasicat/core';

import {
    asOwed,
    cents,
    chargedBookingPeriods,
    chargedPlanPeriods,
    correctionsOf,
    creditedCentsOf,
    endOfPlanPeriod,
    othersOf,
    restCreditsOf,
    restMovesOf,
    withdrawalReductionsIn,
    type ChargedPeriod,
} from './account-periods.js';
import type { ChargeDerivationInput } from './charge-derivation.js';
import { lineById, type AccountEntry } from './charge-entries.js';
import { chargeTitles, type AccountTitled } from './discount-titles.js';
import { restToSetOff, unusedRestOf } from './unused-rest-credits.js';
import { reductionMovesOver } from './withdrawal-charges.js';

const CENTS = 100;

/** A cancellation about to be written, and the account it is written into. */
export interface CancellationInTheAccount {
    /** The invoice cancelled. */
    invoiceId: string;
    /** The charges its lines stand for: a discount among them moves with its line. */
    invoicedChargeIds: ReadonlySet<string>;
    /** The subscription the invoice was issued for, whose journal this is. */
    subscriptionId: string;
    /** The journal as it stands before the cancellation. */
    journal: readonly SubscriberChargeRecord[];
    /** The counter-entries the cancellation writes. */
    counterEntries: readonly NewSubscriberCharge[];
    /** The contracts the journal names. */
    contracts: readonly SubscriptionContractRecord[];
    /**
     * What a run reads beside the journal, which says how many days a feature
     * was missing and so what its reductions take off; `null` where no run
     * reaches the subscription any more, its tenant deleted. The rests need
     * none of it.
     */
    account: ChargeDerivationInput | null;
    at: Date;
}

/**
 * The entries a cancellation writes beside its counter-entries: for each
 * period it corrects, what the discounts on other invoices, its reductions, the
 * credit of its rest and the rest set off of it move by. Empty where it
 * corrects nothing.
 */
export function movesOfCancellation(cancellation: CancellationInTheAccount): NewSubscriberCharge[] {
    const { journal, counterEntries, subscriptionId } = cancellation;
    if (counterEntries.length === 0) return [];
    const reductions = reductionMovesAt(cancellation);
    const before: AccountEntry[] = [...journal, ...reductions(journal)];
    const moves: NewSubscriberCharge[] = [];
    const after = (): AccountEntry[] => [...journal, ...counterEntries, ...moves];

    const plan = chargedPlanPeriods(subscriptionId, journal);
    // Only a plan period's rest is ever set off; what is left of an add-on's
    // period is credited, though a plan period may open inside it as well.
    const periods = [
        ...plan.map((period) => ({ period, opened: periodOpenedInside(period, plan) })),
        ...bookingPeriodsIn(journal).map((period) => ({ period, opened: null })),
    ];
    for (const { period, opened } of periods) {
        if (!isMoved(period, cancellation, moves)) continue;
        moves.push(...movesOfDiscountsElsewhere(period, cancellation));
        moves.push(
            ...withdrawalReductionsIn(period, reductions(after()), cancellation).map((move) => ({
                ...move,
                bookedAt: cancellation.at,
            })),
        );
        const rest = { period, before, after: after(), cancellation };
        moves.push(...movesOfItsCredits(rest));
        if (opened) moves.push(...moveOfTheRestSetOff(rest, opened));
    }
    return moves;
}

/**
 * `moves` as the operator reads them: named and dated as the invoice names and
 * dates the line of each.
 */
export function movesAsInvoiced(
    moves: readonly NewSubscriberCharge[],
    account: AccountTitled,
): AdminAccountMove[] {
    const titleOf = chargeTitles(account);
    const { timeZone } = account;
    return moves.map((move) => ({
        title: titleOf(move) ?? chargedLineOf(move, account.contracts).titleSnapshot,
        origin: move.origin,
        source: move.source,
        periodFrom: dayInZone(move.periodStart, timeZone),
        periodUntil: lastDayInZone({ from: move.periodStart, until: move.periodEnd }, timeZone),
        amountNet: move.amountNet,
    }));
}

/** The contract line `entry` stands on, which its subscriber's contracts hold for good. */
function chargedLineOf(
    entry: NewSubscriberCharge,
    contracts: readonly SubscriptionContractRecord[],
): ContractLineItemRecord {
    const line = lineById(contracts, entry.contractLineItemId);
    if (!line) {
        throw new Error(
            `The ${entry.origin} entry from ${entry.periodStart.toISOString()} of subscription ` +
                `${entry.subscriptionId} names a contract line that is not there.`,
        );
    }
    return line;
}

/** A period the journal charged. */
type JournalPeriod = ChargedPeriod<SubscriberChargeRecord>;

/** A period whose cost the cancellation moves, read as the account stood and as it stands after. */
interface MovedRest {
    readonly period: ChargedPeriod;
    readonly before: readonly AccountEntry[];
    readonly after: readonly AccountEntry[];
    readonly cancellation: CancellationInTheAccount;
}

/** What the next run would move of the reductions, over any state of the account; nothing without one. */
function reductionMovesAt({
    account,
    journal,
    at,
}: CancellationInTheAccount): (entries: readonly AccountEntry[]) => NewSubscriberCharge[] {
    if (!account) return () => [];
    const input = { ...account, written: journal, now: at };
    return (entries) => reductionMovesOver(input, entries);
}

/** The whole periods of every booking the journal charged. */
function bookingPeriodsIn(journal: readonly SubscriberChargeRecord[]): JournalPeriod[] {
    const bookings = new Set(
        journal.filter((entry) => entry.origin === 'bundleBooking').map((entry) => entry.sourceRef),
    );
    return [...bookings].flatMap((id) => chargedBookingPeriods(id, journal));
}

/** Whether the cancellation moves what `period` costs: one of its entries corrected, or its set-off moved. */
function isMoved(
    period: ChargedPeriod,
    cancellation: CancellationInTheAccount,
    moves: readonly NewSubscriberCharge[],
): boolean {
    const { journal, counterEntries } = cancellation;
    const own = [
        ...othersOf(period, journal, cancellation),
        ...withdrawalReductionsIn(period, journal, cancellation),
    ];
    return (
        correctionsOf(own, counterEntries).length > 0 ||
        restMovesOf([period.charge], moves).length > 0
    );
}

/**
 * What each discount on the period's charge that stands on another invoice
 * moves by: the share of it the charge fell by. The difference a change inside
 * the period added carries no discount (`SC-PRIC-132`), so where it alone is
 * corrected nothing moves.
 */
function movesOfDiscountsElsewhere(
    period: JournalPeriod,
    cancellation: CancellationInTheAccount,
): NewSubscriberCharge[] {
    const { journal, counterEntries, invoicedChargeIds } = cancellation;
    const before = asOwed([period.charge], journal);
    const after = asOwed([period.charge], [...journal, ...counterEntries]);
    if (before <= 0 || after === before) return [];
    const others = new Set<AccountEntry>(othersOf(period, journal, cancellation));
    return journal
        .filter((entry) => entry.source === 'discount' && others.has(entry))
        .filter(({ id }) => !invoicedChargeIds.has(id))
        .flatMap((discount) => {
            const size = 0 - asOwed([discount], journal);
            return moveOf(discount, size - Math.round((size * after) / before), cancellation);
        });
}

/**
 * What each credit of the period's unused rest moves by, under the line it
 * stands on. An add-on can be credited twice, once for each of two ends of it:
 * the rest from the earlier day holds the rest from the later one, and that
 * end's credit is only what the other left. So they are read from the latest
 * day back, each moving by what its rest moves less what those after it did.
 */
function movesOfItsCredits({
    period,
    before,
    after,
    cancellation,
}: MovedRest): NewSubscriberCharge[] {
    const credits = restCreditsOf(period, cancellation.journal).sort(
        (a, b) => b.periodStart.getTime() - a.periodStart.getTime(),
    );
    let movedAlready = 0;
    return credits.flatMap((credit) => {
        const restIn = (entries: readonly AccountEntry[]) =>
            Math.max(0, unusedRestOf(period, credit.periodStart, entries, cancellation));
        const tooMuch = restIn(before) - restIn(after) - movedAlready;
        const by = Math.min(tooMuch, creditedCentsOf([credit], before));
        movedAlready += by;
        return moveOf(credit, by, cancellation);
    });
}

/**
 * What the period opened inside this one set off too much of it, charged under
 * its own line: what it costs with the rest as owed now, less what it cost
 * with the rest it set off. Where it cost nothing because the rest outweighed
 * its price, only what the rest no longer covers of that price is asked. Never
 * more than the period set off, and never below nothing. A period the operator
 * has said is not owed at all is asked nothing either.
 */
function moveOfTheRestSetOff(
    { period, before, after, cancellation }: MovedRest,
    opened: JournalPeriod,
): NewSubscriberCharge[] {
    const { charge } = opened;
    if (charge.amountNet > 0 && asOwed([charge], before) === 0) return [];
    const price = cents(chargedLineOf(charge, cancellation.contracts).priceNet);
    const costs = (entries: readonly AccountEntry[]) =>
        Math.max(0, price - restToSetOff(period, opened.start, entries, cancellation));
    const moved = restMovesOf([charge], before);
    const stillSetOff = price - cents(charge.amountNet) - asOwed(moved, before);
    const by = Math.min(costs(after) - costs(before), stillSetOff);
    return moveOf(charge, Math.max(by, -asOwed([charge, ...moved], before)), cancellation);
}

/**
 * The plan period of its own that opened inside the plan period `period` and
 * set off what was left of it, or null where the period ran to its end or
 * ended with nothing following inside it.
 */
function periodOpenedInside(
    period: ChargedPeriod,
    plan: readonly JournalPeriod[],
): JournalPeriod | null {
    const end = endOfPlanPeriod(period, plan);
    if (end.getTime() === period.end.getTime()) return null;
    return plan.find((other) => other.start.getTime() === end.getTime()) ?? null;
}

/**
 * The entry that moves `moved` by `by` cents: taken back where the subscriber
 * was given too much, a discount as what reduced a charge, a rest as a rest;
 * credited where too little. None where nothing moves.
 */
function moveOf(
    moved: SubscriberChargeRecord,
    by: number,
    { invoiceId, at }: CancellationInTheAccount,
): NewSubscriberCharge[] {
    if (by === 0) return [];
    const { subscriberId, tenantId, subscriptionId, contractId, contractLineItemId } = moved;
    const { source, periodStart, periodEnd, currency } = moved;
    const takenBack = source === 'discount' ? 'reductionTakenBack' : 'restTakenBack';
    return [
        {
            subscriberId,
            tenantId,
            subscriptionId,
            contractId,
            contractLineItemId,
            origin: by > 0 ? takenBack : 'credit',
            source,
            sourceRef: correctionSourceRefOf({ invoiceId, chargeId: moved.id }),
            periodStart,
            periodEnd,
            currency,
            amountNet: by / CENTS,
            bookedAt: at,
            correction: null,
        },
    ];
}
