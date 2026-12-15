// What a feature withdrawal changes in a subscriber's account. Pure, beside
// `charge-derivation.ts`, which hands it everything the account holds and
// everything due in the same derivation.
//
// One rule for the reduction: for every period of a line the withdrawal
// reduces, the account holds exactly the reduction for the days of that
// period without the feature — and what it holds is moved to that figure by
// one entry whenever what is known changes. Charged together with its period,
// the reduction is part of that charge. A period charged before the
// withdrawal takes effect is credited from its date (`credit`). Where the days
// shrink — the feature came back, or the line ended at once, or a change
// opened a plan period of its own inside the period — what was reduced for the
// days after is taken back (`reductionTakenBack`). A reduction never takes a
// period below nothing: it is held to what the period still costs after its
// other discounts and after what cancellations took back of them, and what it
// holds is read as owed too. A cancellation leaves a reduction on its invoice
// at its amount and lowers it only to what is left there (`lineCorrectionsOf`);
// one that leaves the period costing less than a reduction holds — on another
// invoice, or for fewer days than the period — has the rest taken back by the
// next run.
//
// What ends with its unused rest credited — at once, or because something now
// holds a booking whole — is credited by `unused-rest-credits.ts`, and the
// reduction of the line that ended is taken back from that moment, under the
// line the end is credited under.

import type {
    ContractLineItemRecord,
    NewSubscriberCharge,
    SubscriptionContractRecord,
} from '@saasicat/core';
import { prorate } from '@saasicat/core';

import {
    withdrawalReductionOf,
    type WithdrawalReductionMark,
} from '../feature-withdrawal-lines.js';
import {
    asOwed,
    belongsTo,
    bookingPeriods,
    cents,
    earliestOf,
    endOfPlanPeriod,
    laterOf,
    netOfOthers,
    periodDays,
    planPeriods,
    remainingDays,
    restCreditsOf,
    type LinePeriod,
} from './account-periods.js';
import type { ChargeDerivationInput } from './charge-derivation.js';
import {
    chargeOf,
    entryKeyOf,
    lineById,
    sameInstant,
    type AccountEntry,
} from './charge-entries.js';
import {
    creditedUnderOf,
    endingOf,
    unusedRestCredits,
    type CreditedUnder,
    type EndedAt,
} from './unused-rest-credits.js';

const CENTS = 100;

/** An entry as the account holds it or is about to: written, or due in this derivation. */
type Entry = AccountEntry;

/** A reduction line, read from the earliest contract that records it. */
interface ReductionLine {
    readonly contract: SubscriptionContractRecord;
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
    // What the reductions take off each period in the end, and what the
    // account holds for them once this run is written.
    const reducedSoFar = new Map<string, number>();
    const held = new Map<string, number>();
    const moves = slices.map((slice) => {
        const { reduction, period, days, periodKey } = slice;
        const netCents = netOfOthers(period, entries, input);
        const targetCents = -Math.min(
            cents(prorate(reduction.mark.amountNet, days, period.cycleDays)),
            // No more than the days without the feature cost …
            cents(prorate(netCents / CENTS, days, Math.max(1, periodDays(period)))),
            // … and, with the other withdrawals of the line, no more than the period.
            Math.max(0, netCents - (reducedSoFar.get(periodKey) ?? 0)),
        );
        reducedSoFar.set(periodKey, (reducedSoFar.get(periodKey) ?? 0) - targetCents);
        const writtenCents = asOwed(writtenFor(slice, entries), entries);
        held.set(periodKey, (held.get(periodKey) ?? 0) - writtenCents);
        return { slice, netCents, difference: targetCents - writtenCents };
    });
    const move = (slice: ReductionSlice, difference: number) => {
        const entry = reductionEntry(
            input,
            slice,
            difference,
            entries,
            endsOf.get(slice.periodKey) ?? [],
        );
        if (!entry) return;
        charges.push(entry);
        held.set(slice.periodKey, (held.get(slice.periodKey) ?? 0) - difference);
    };
    // What a reduction gives back is written first. A reduction grows only
    // into what the period still has room for once it is: one lifted from a
    // date ahead keeps its days until that date, and another reduction of the
    // period takes them when they are free, not before.
    for (const { slice, difference } of moves) {
        if (difference > 0) move(slice, difference);
    }
    for (const { slice, netCents, difference } of moves) {
        if (difference >= 0) continue;
        const room = Math.max(0, netCents - (held.get(slice.periodKey) ?? 0));
        const growth = Math.max(difference, -room);
        if (growth < 0) move(slice, growth);
    }
    return charges;
}

/** One reduction over one period of its line: from when to when the feature is missing. */
interface ReductionSlice {
    readonly reduction: ReductionLine;
    readonly period: LinePeriod;
    readonly from: Date;
    readonly to: Date;
    readonly days: number;
    readonly periodKey: string;
    /** How the line ended where it did, cutting the days short; null where it runs on. */
    readonly ending: EndedAt | null;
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
            // An end whose rest was credited cuts the days short for good: a
            // return after it does not give the reduction those days again.
            const until = earliestOf(
                withdrawal.liftedFrom,
                ending?.at ?? null,
                restCreditedFrom(period, entries),
                replacedAt(period, periods, reduction, opensAt),
            );
            const from = laterOf(period.start, withdrawal.effectiveFrom);
            const to = until && until < period.end ? until : period.end;
            const days = to > from ? remainingDays(from, period) - remainingDays(to, period) : 0;
            const periodKey = `${reduction.mark.subscriptionBundleId ?? 'plan'}@${period.start.getTime()}`;
            slices.push({ reduction, period, from, to, days, periodKey, ending });
        }
    }
    return slices;
}

/** The entries that already move this reduction in this period. */
function writtenFor(slice: ReductionSlice, entries: readonly Entry[]): Entry[] {
    return entries.filter(
        (entry) =>
            entry.source === 'discount' &&
            entry.sourceRef === slice.reduction.line.sourceKey &&
            belongsTo(entry, slice.period),
    );
}

/**
 * The entry that moves a period's reduction by `difference` cents, or null
 * where it is not due yet: charged with the period where the period is charged
 * now, credited from the withdrawal's date where the period was charged
 * before, taken back from the moment the days without the feature end. A
 * credit that grows after its first is booked from the latest moment another
 * reduction of the period stopped by now: the account keeps one entry per
 * moment, and the first credit already holds the withdrawal's date. Taken
 * back where the line ended, it is written under the line that end is credited
 * under, so that it stands beside the credit it belongs with; taken back
 * because the period came to cost less, from the reduction's first day.
 */
function reductionEntry(
    input: ChargeDerivationInput,
    slice: ReductionSlice,
    difference: number,
    entries: readonly Entry[],
    endsInPeriod: readonly Date[],
): NewSubscriberCharge | null {
    const { reduction, period, from, to, ending } = slice;
    const endedHere =
        ending && sameInstant(to, ending.at)
            ? creditedUnderOf(input, ending, reduction.line.currency)
            : null;
    const charge = (
        origin: NewSubscriberCharge['origin'],
        start: Date,
        under: CreditedUnder = reduction,
    ) =>
        chargeOf(input, under.contract, under.line, {
            origin,
            source: 'discount',
            sourceRef: reduction.line.sourceKey,
            period: { start, end: period.end },
            amountNet: difference / CENTS,
            bookedAt: start,
        });
    if (difference < 0) {
        if (period.due) return charge(period.charge.origin, period.start);
        if (from > input.now) return null;
        const creditedAt = (at: Date) =>
            writtenFor(slice, entries).some(
                (entry) => entry.origin === 'credit' && sameInstant(entry.periodStart, at),
            );
        if (!creditedAt(from)) return charge('credit', from);
        const freed = endsInPeriod
            .filter((end) => end > from && end <= input.now && !creditedAt(end))
            .sort((a, b) => b.getTime() - a.getTime())[0];
        return charge('credit', freed ?? from);
    }
    const takenBackAt = (at: Date) =>
        writtenFor(slice, entries).some(
            (entry) => entry.origin === 'reductionTakenBack' && sameInstant(entry.periodStart, at),
        );
    if (to < period.end && !takenBackAt(to)) {
        return to <= input.now ? charge('reductionTakenBack', to, endedHere ?? reduction) : null;
    }
    // Its days did not shrink, or what they gave back is written: the period
    // came to cost less than the reduction holds, and the rest is taken back as
    // soon as that is known, from its first day. The account keeps one entry
    // per moment, so a further time is one this period has no moment left for.
    return from <= input.now && !takenBackAt(from) ? charge('reductionTakenBack', from) : null;
}

/** Where the account credited the unused rest of `period`, or null where it credited none. */
function restCreditedFrom(period: LinePeriod, entries: readonly Entry[]): Date | null {
    return earliestOf(...restCreditsOf(period, entries).map((entry) => entry.periodStart));
}

/** Each reduction line, with the earliest contract that records it. */
function reductionLines(contracts: readonly SubscriptionContractRecord[]): ReductionLine[] {
    const found = new Map<string, ReductionLine>();
    for (const contract of [...contracts].sort(
        (a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime(),
    )) {
        for (const line of contract.lineItems) {
            const mark = withdrawalReductionOf(line);
            if (!mark || found.has(line.sourceKey)) continue;
            found.set(line.sourceKey, { contract, line, mark });
        }
    }
    return [...found.values()];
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

function grantsByItsSnapshot(line: ContractLineItemRecord, featureKey: string): boolean {
    return line.featuresSnapshot.includes(featureKey);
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
