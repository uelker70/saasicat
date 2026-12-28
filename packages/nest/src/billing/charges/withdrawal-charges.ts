// What a feature withdrawal changes in a subscriber's account. Pure, beside
// `charge-derivation.ts`, which hands it everything the account holds and
// everything due in the same derivation.
//
// One rule for the reduction: for every period of a line the withdrawal
// reduces, the account holds exactly the reduction for the days of that period
// without the feature, off each no more than that day costs — and what it holds
// is moved to that figure by one entry whenever what is known changes. Charged
// together with its period, the reduction is part of that charge. A period
// charged before the withdrawal takes effect is credited from its date
// (`credit`). Where the days shrink — the feature came back, or the line ended
// at once, or a change opened a plan period of its own inside the period — what
// was reduced for the days after is taken back from the moment they end
// (`reductionTakenBack`). A reduction never takes a day below nothing: it is
// held to what each day still costs after the other discounts, after what
// cancellations took back of them and after the reductions before it
// (`takenOffDays`), and what it holds is read as owed too. A cancellation
// leaves a reduction on its invoice at its amount and lowers it only to what is
// left there (`lineCorrectionsOf`); where the period comes to cost less than a
// reduction holds — on another invoice, or for fewer days than the period — the
// next run takes the rest back from the reduction's first day, or from the end
// of its days where that comes first, and where it comes to cost more, the
// reduction grows from that first day. Those two move as often as the period's
// cost does, each move an entry of its own (`moveRefOf`). Until its days end, a
// reduction keeps what it was granted for the days after their end where it was
// granted them before that end was known; what it holds beyond even that goes
// back at once. Until then those days are taken for the other reductions of the
// period too, so that together they never hold more than it costs.
//
// What ends with its unused rest credited — at once, or because something now
// holds a booking whole — is credited by `unused-rest-credits.ts`, and the
// reduction of the line that ended is taken back from that moment, under the
// line the end is credited under.

import type { ContractLineItemRecord, NewSubscriberCharge } from '@saasicat/core';

import {
    withdrawalReductionOf,
    type WithdrawalReductionMark,
} from '../feature-withdrawal-lines.js';
import { agreementEndOf, isSameEnd } from './agreements.js';
import {
    asOwed,
    belongsTo,
    bookingPeriods,
    earliestOf,
    endOfPlanPeriod,
    laterOf,
    owedOfOthers,
    planPeriods,
    restCreditsOf,
    sumInCents,
    type LinePeriod,
} from './account-periods.js';
import type { ChargeDerivationInput } from './charge-derivation.js';
import {
    chargeOf,
    entryKeyOf,
    isMoveOf,
    lineById,
    moveRefOf,
    sameInstant,
    type AccountEntry,
    type ContractCharged,
} from './charge-entries.js';
import { contractAgreedFor } from './contracts-as-priced.js';
import {
    creditedUnderOf,
    endingOf,
    unusedRestCredits,
    type CreditedUnder,
    type EndedAt,
} from './unused-rest-credits.js';
import {
    costByDay,
    daysWithout,
    grantsByItsSnapshot,
    takenOffDays,
    type CostByDay,
    type DaysWithout,
} from './withdrawal-days.js';

const CENTS = 100;

/** An entry as the account holds it or is about to: written, or due in this derivation. */
type Entry = AccountEntry;

/** A reduction line, read from the earliest contract of its agreement that records it. */
interface ReductionLine {
    /** When the agreement it is part of ends; null where it runs on. */
    readonly agreementEndsAt: Date | null;
    readonly contract: ContractCharged;
    readonly line: ContractLineItemRecord;
    readonly mark: WithdrawalReductionMark;
}

/**
 * The entries a withdrawal gives rise to and the account does not hold yet:
 * the reductions and their corrections, and the unused rest of what ended at
 * once.
 */
export function deriveWithdrawalCharges(
    input: ChargeDerivationInput,
    due: readonly NewSubscriberCharge[],
): NewSubscriberCharge[] {
    // What is due may hold what the account has already: the period an
    // upgrade into a longer rhythm opens is derived again on every run inside
    // it, and the account keeps it once. Counted twice, it would be two periods.
    const written = new Set(input.written.map(entryKeyOf));
    const fresh = due.filter((entry) => !written.has(entryKeyOf(entry)));
    const entries: Entry[] = [...input.written, ...fresh];
    const dueSet = new Set<Entry>(fresh);
    const charges = reductionMoves(input, entries, dueSet, null);
    charges.push(...unusedRestCredits(input, [...entries, ...charges], dueSet));
    return charges;
}

/**
 * What the reductions move once a plan period of its own opens at `at` inside
 * the one that holds it, before the account holds the new period: that one's
 * reductions end there and take back what they took off the days after
 * (`replacedAt`), as the derivation that charges the new period writes them.
 * Read by what the new period sets off of the old one (`period-set-off.ts`).
 */
export function reductionMovesWhereAPeriodOpens(
    input: ChargeDerivationInput,
    entries: readonly Entry[],
    at: Date,
): NewSubscriberCharge[] {
    return reductionMoves({ ...input, now: laterOf(input.now, at) }, entries, new Set(), at);
}

/**
 * What the next run would move of the reductions over the account as `entries`
 * hold it. Read by a cancellation, which moves them itself: no run may follow
 * the end of a subscription (`SC-PRIC-136`).
 */
export function reductionMovesOver(
    input: ChargeDerivationInput,
    entries: readonly Entry[],
): NewSubscriberCharge[] {
    return reductionMoves(input, entries, new Set(), null);
}

/**
 * The entries that bring every reduction to what it takes off its period:
 * written, or due in `dueSet`, with a plan period about to open at `opensAt`
 * counted as though the account held it.
 */
function reductionMoves(
    input: ChargeDerivationInput,
    entries: readonly Entry[],
    dueSet: ReadonlySet<Entry>,
    opensAt: Date | null,
): NewSubscriberCharge[] {
    const charges: NewSubscriberCharge[] = [];
    const slices = reductionSlices(input, entries, dueSet, opensAt);
    const madeAt = madeAtOf(input);
    // The moments a reduction of a period stops: where another reduction of
    // the same period grows after it was credited — the days the first gave
    // back are the second's again — the growth is booked at the moment that
    // freed them, rather than beside its own first credit.
    const endsOf = new Map<string, Date[]>();
    for (const slice of slices) {
        if (slice.to < slice.period.end) {
            endsOf.set(slice.periodKey, [...(endsOf.get(slice.periodKey) ?? []), slice.to]);
        }
    }
    const costs = new Map<string, PeriodCost>();
    const held = new Map<string, number>();
    const moves = slices.map((slice) => {
        const { period, periodKey, to } = slice;
        const cost = costs.get(periodKey) ?? costOf(owedOfOthers(period, entries, input), period);
        // With the other withdrawals of the line, no more than the period: each
        // is rounded to the cent, and two halves of one are one too many.
        const room = Math.max(0, cost.netCents - cost.reducedCents);
        const roomUntilTheyEnd = Math.max(0, cost.netCents - cost.reducedUntilTheyEndCents);
        const inTheEnd = reductionFor(slice, to, cost.inTheEnd);
        const targetCents = Math.max(inTheEnd.cents, -room);
        // What it can take now, beside those that keep their days.
        const growsToCents = Math.max(
            reductionFor(slice, to, cost.untilTheyEnd).cents,
            -roomUntilTheyEnd,
        );
        const keepsPastItsEnd = keepsTheDaysPastItsEnd(slice, entries, madeAt);
        const keptCents = keepsPastItsEnd
            ? Math.max(reductionFor(slice, period.end, cost.untilTheyEnd).cents, -roomUntilTheyEnd)
            : growsToCents;
        const isKeeping = keepsPastItsEnd && to > input.now;
        costs.set(periodKey, {
            netCents: cost.netCents,
            reducedCents: cost.reducedCents - targetCents,
            reducedUntilTheyEndCents:
                cost.reducedUntilTheyEndCents - (isKeeping ? keptCents : growsToCents),
            inTheEnd: inTheEnd.left,
            untilTheyEnd: reductionFor(slice, isKeeping ? period.end : to, cost.untilTheyEnd).left,
        });
        const heldCents = asOwed(writtenFor(slice, entries), entries);
        held.set(periodKey, (held.get(periodKey) ?? 0) - heldCents);
        return {
            slice,
            netCents: cost.netCents,
            heldCents,
            targetCents,
            growsToCents,
            keptCents,
        };
    });
    const move = (slice: ReductionSlice, difference: number, entryFor: MoveOf) => {
        const entry = entryFor({
            input,
            slice,
            difference,
            // A reduction lifted from its own first day gives back both parts
            // from that moment, in one run.
            entries: [...entries, ...charges],
            endsInPeriod: endsOf.get(slice.periodKey) ?? [],
        });
        if (!entry) return;
        charges.push(entry);
        held.set(slice.periodKey, (held.get(slice.periodKey) ?? 0) - difference);
    };
    // What a reduction gives back is written first: what even the days it
    // keeps until their end no longer cover at once, the rest once those days
    // have ended. A reduction grows only into what its days still cost once it
    // is, and no further than the period has room for: one lifted from a date
    // ahead keeps its days until that date, and another reduction of the period
    // takes them when they are free, not before.
    for (const { slice, heldCents, targetCents, keptCents } of moves) {
        if (heldCents < keptCents) move(slice, keptCents - heldCents, takenBackAsCostLess);
        const daysEnded = targetCents - Math.max(heldCents, keptCents);
        if (daysEnded > 0) move(slice, daysEnded, takenBackAsDaysEnd);
    }
    for (const { slice, netCents, heldCents, growsToCents } of moves) {
        const difference = growsToCents - heldCents;
        if (difference >= 0) continue;
        const room = Math.max(0, netCents - (held.get(slice.periodKey) ?? 0));
        const growth = Math.max(difference, -room);
        if (growth < 0) move(slice, growth, credited);
    }
    return charges;
}

/** What a period costs after its other discounts, and what the reductions so far leave of its days. */
interface PeriodCost {
    readonly netCents: number;
    /** What the reductions so far take off in the end. */
    readonly reducedCents: number;
    /** What they take off as `untilTheyEnd` counts them. */
    readonly reducedUntilTheyEndCents: number;
    /** With each reduction for its own days. */
    readonly inTheEnd: CostByDay;
    /** With each that keeps the days after its end, until that has come, for those too. */
    readonly untilTheyEnd: CostByDay;
}

function costOf(owed: readonly Entry[], period: LinePeriod): PeriodCost {
    const byDay = costByDay(period, owed);
    return {
        netCents: sumInCents(owed),
        reducedCents: 0,
        reducedUntilTheyEndCents: 0,
        inTheEnd: byDay,
        untilTheyEnd: byDay,
    };
}

/** What a reduction takes off its days until `to`, in cents and negative, and what it leaves of `cost`. */
function reductionFor(
    { reduction, period, from }: ReductionSlice,
    to: Date,
    cost: CostByDay,
): { readonly cents: number; readonly left: CostByDay } {
    const { amountNet } = reduction.mark;
    const { cycleDays } = period;
    const { cents, left } = takenOffDays({ amountNet, cycleDays }, { from, to }, period, cost);
    return { cents: 0 - cents, left };
}

/**
 * Whether a reduction keeps, until its days end, what it was granted for the
 * days after their end: it was charged or credited before that end was known,
 * and nothing has taken those days back yet. What it holds beyond its days
 * otherwise is what the period no longer covers.
 *
 * A return is recorded ahead of its day, and a run reads it whatever moment it
 * charges up to. So a grant written before the lift was recorded was made not
 * knowing the return, and one written after it — or due in this derivation —
 * knowing it, whichever day either is booked for (`madeAt`).
 *
 * Any other end reaches a run only once the run charges up to it, and the run
 * that charges up to the moment a change takes effect writes after that moment
 * (`recordChargesBefore`): when a grant was written does not say whether it
 * knew. A grant booked before such an end is read as made not knowing it. By
 * the time a run knows such an end it has come, so the reading changes neither
 * how much goes back nor when — only whether it is booked from the end or from
 * the reduction's first day.
 */
function keepsTheDaysPastItsEnd(
    slice: ReductionSlice,
    entries: readonly Entry[],
    madeAt: (entry: Entry) => Date,
): boolean {
    const { to, period, liftRecordedAt } = slice;
    if (to >= period.end) return false;
    const written = writtenFor(slice, entries);
    const takenBack = (entry: Entry) => entry.origin === 'reductionTakenBack';
    if (written.some((entry) => takenBack(entry) && sameInstant(entry.periodStart, to))) {
        return false;
    }
    const madeNotKnowingTheEnd = liftRecordedAt
        ? (entry: Entry) => madeAt(entry) < liftRecordedAt
        : (entry: Entry) => entry.bookedAt < to;
    return written.some((entry) => !takenBack(entry) && madeNotKnowingTheEnd(entry));
}

/** When the account got an entry: one it holds, when it was written; one due in this derivation, now. */
function madeAtOf(input: ChargeDerivationInput): (entry: Entry) => Date {
    const writtenAt = new Map(input.written.map((entry) => [entryKeyOf(entry), entry.createdAt]));
    return (entry) => writtenAt.get(entryKeyOf(entry)) ?? input.now;
}

/** One reduction over one period of its line: from when to when the feature is missing. */
interface ReductionSlice extends DaysWithout {
    readonly reduction: ReductionLine;
    readonly period: LinePeriod;
    readonly periodKey: string;
    /** How the line ended where it did, cutting the days short; null where it runs on. */
    readonly ending: EndedAt | null;
    /** When the return the days end at was recorded; null where they end otherwise. */
    readonly liftRecordedAt: Date | null;
}

/** Each reduction over each period of the line it reduces, in the order they are capped. */
function reductionSlices(
    input: ChargeDerivationInput,
    entries: readonly Entry[],
    dueSet: ReadonlySet<Entry>,
    opensAt: Date | null,
): ReductionSlice[] {
    const withdrawals = new Map((input.withdrawals ?? []).map((one) => [one.id, one]));
    const slices: ReductionSlice[] = [];
    for (const reduction of reductionLines(input.contracts)) {
        const withdrawal = withdrawals.get(reduction.mark.withdrawalId);
        if (!withdrawal) continue;
        const periods =
            reduction.mark.subscriptionBundleId === null
                ? planPeriods(input, entries, dueSet)
                : bookingPeriods(input, entries, dueSet, reduction.mark.subscriptionBundleId);
        const ending = endingOf(input, reduction.mark.subscriptionBundleId);
        for (const period of periods) {
            const priced = lineById(input.contracts, period.charge.contractLineItemId);
            if (!priced || !reduces(reduction, priced, withdrawal.featureKey, input)) continue;
            if (!isPricedUnder(reduction, period, input.contracts)) continue;
            // An end whose rest was credited cuts the days short for good: a
            // return after it does not give the reduction those days again.
            const until = earliestOf(
                withdrawal.liftedFrom,
                ending?.at ?? null,
                restCreditedFrom(period, entries),
                replacedAt(period, periods, reduction, opensAt),
            );
            const without = daysWithout(period, withdrawal.effectiveFrom, until);
            const periodKey = `${reduction.mark.subscriptionBundleId ?? 'plan'}@${period.start.getTime()}`;
            const liftRecordedAt = sameInstant(without.to, withdrawal.liftedFrom)
                ? withdrawal.liftedAt
                : null;
            slices.push({ reduction, period, ...without, periodKey, ending, liftRecordedAt });
        }
    }
    return slices;
}

/** The entries that already move this reduction in this period. */
function writtenFor(slice: ReductionSlice, entries: readonly Entry[]): Entry[] {
    return entries.filter(
        (entry) =>
            entry.source === 'discount' &&
            isMoveOf(entry.sourceRef, slice.reduction.line.sourceKey) &&
            belongsTo(entry, slice.period),
    );
}

/** What an entry that moves a period's reduction by `difference` cents is made of. */
interface Move {
    readonly input: ChargeDerivationInput;
    readonly slice: ReductionSlice;
    readonly difference: number;
    /** What the account holds, what is due in this derivation, and the moves before this one. */
    readonly entries: readonly Entry[];
    /** The moments another reduction of the period stops. */
    readonly endsInPeriod: readonly Date[];
}

/** The entry for a move, or null where it is not due yet. */
type MoveOf = (move: Move) => NewSubscriberCharge | null;

/**
 * A reduction that grows: charged with the period where the period is charged
 * now, else credited from the withdrawal's date. A credit after its first is
 * booked from the latest moment another reduction of the period stopped by
 * now, whose days it takes, or else from the withdrawal's date again.
 */
function credited(move: Move): NewSubscriberCharge | null {
    const { input, slice, entries, endsInPeriod } = move;
    const { period, from } = slice;
    if (period.due) return entryOf(move, period.charge.origin, period.start);
    if (from > input.now) return null;
    const creditedAt = (at: Date) =>
        writtenFor(slice, entries).some(
            (entry) => entry.origin === 'credit' && sameInstant(entry.periodStart, at),
        );
    if (!creditedAt(from)) return entryOf(move, 'credit', from);
    const freed = endsInPeriod
        .filter((end) => end > from && end <= input.now && !creditedAt(end))
        .sort((a, b) => b.getTime() - a.getTime())[0];
    return entryOf(move, 'credit', freed ?? from);
}

/**
 * What the period no longer covers of a reduction, taken back from its first
 * day as soon as that has come. Where its days ended before they began — a
 * change opened a period of its own, or an end credited the rest — that first
 * day never comes, and it goes back from that end.
 */
function takenBackAsCostLess(move: Move): NewSubscriberCharge | null {
    const { input, slice } = move;
    const at = slice.to < slice.from ? slice.to : slice.from;
    return at <= input.now ? entryOf(move, 'reductionTakenBack', at) : null;
}

/**
 * What a reduction kept for the days after its days end, taken back from that
 * moment once it has come. Where the line ended, it is written under the line
 * that end is credited under, so that it stands beside the credit it belongs
 * with.
 */
function takenBackAsDaysEnd(move: Move): NewSubscriberCharge | null {
    const { input, slice } = move;
    const { reduction, to, ending } = slice;
    if (to > input.now) return null;
    const endedHere =
        ending && sameInstant(to, ending.at)
            ? creditedUnderOf(input, ending, reduction.line.currency)
            : null;
    return entryOf(move, 'reductionTakenBack', to, endedHere ?? reduction);
}

/**
 * The entry that moves a reduction from `start`, under the next number its
 * moves of `origin` from there leave free (`moveRefOf`).
 */
function entryOf(
    move: Move,
    origin: NewSubscriberCharge['origin'],
    start: Date,
    under: CreditedUnder = move.slice.reduction,
): NewSubscriberCharge {
    const { input, slice, difference, entries } = move;
    const key = slice.reduction.line.sourceKey;
    const taken = new Set(
        entries
            .filter(
                (entry) =>
                    entry.source === 'discount' &&
                    entry.origin === origin &&
                    sameInstant(entry.periodStart, start) &&
                    isMoveOf(entry.sourceRef, key),
            )
            .map((entry) => entry.sourceRef),
    );
    let n = 0;
    while (taken.has(moveRefOf(key, n))) n += 1;
    return chargeOf(input, under.contract, under.line, {
        origin,
        source: 'discount',
        sourceRef: moveRefOf(key, n),
        period: { start, end: slice.period.end },
        amountNet: difference / CENTS,
        bookedAt: start,
    });
}

/** Where the account credited the unused rest of `period`, or null where it credited none. */
function restCreditedFrom(period: LinePeriod, entries: readonly Entry[]): Date | null {
    return earliestOf(...restCreditsOf(period, entries).map((entry) => entry.periodStart));
}

/** Each reduction line of each agreement, with the earliest contract that records it. */
function reductionLines(contracts: readonly ContractCharged[]): ReductionLine[] {
    const found = new Map<string, ReductionLine>();
    for (const contract of [...contracts].sort(
        (a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime(),
    )) {
        const agreementEndsAt = agreementEndOf(contract, contracts);
        for (const line of contract.lineItems) {
            const mark = withdrawalReductionOf(line);
            const key = `${agreementEndsAt?.getTime() ?? 'runs on'} ${line.sourceKey}`;
            if (!mark || found.has(key)) continue;
            found.set(key, { contract, line, mark, agreementEndsAt });
        }
    }
    return [...found.values()];
}

/**
 * Whether `period` falls under the reduction's own agreement. What is
 * concluded after an end is concluded with the feature missing, at its price.
 */
function isPricedUnder(
    { agreementEndsAt }: ReductionLine,
    { charge }: LinePeriod,
    contracts: readonly ContractCharged[],
): boolean {
    const under = contractAgreedFor(charge, contracts);
    return under !== null && isSameEnd(agreementEndOf(under, contracts), agreementEndsAt);
}

/**
 * Whether the line that priced a period is the one the reduction reduces: the
 * plan it names in the rhythm it was agreed in, or the booking's in that
 * rhythm — on whichever version of them, as long as that version grants the
 * feature.
 */
function reduces(
    reduction: ReductionLine,
    priced: ContractLineItemRecord,
    featureKey: string,
    input: ChargeDerivationInput,
): boolean {
    if (priced.billingCycle !== reduction.line.billingCycle) return false;
    if (reduction.mark.subscriptionBundleId === null) {
        if (priced.kind !== 'plan' || priced.sourceKey !== reduction.mark.key) return false;
    } else if (priced.kind !== 'bundle') {
        return false;
    }
    return (input.lineGrants ?? grantsByItsSnapshot)(priced, featureKey);
}

/**
 * The moment a plan period stopped being the subscription's own
 * (`endOfPlanPeriod`): a change opened a period of its own inside it — or is
 * about to, at `opensAt` — and set off what is left of this one, so this one's
 * reduction ends there too.
 */
function replacedAt(
    period: LinePeriod,
    periods: readonly LinePeriod[],
    reduction: ReductionLine,
    opensAt: Date | null,
): Date | null {
    if (reduction.mark.subscriptionBundleId !== null) return null;
    const end = endOfPlanPeriod(period, periods, opensAt);
    return end < period.end ? end : null;
}
