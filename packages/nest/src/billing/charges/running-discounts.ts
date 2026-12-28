// The discounts of a subscription as its account runs them: agreed in which
// contract, counted from which plan period, moved whole to which one where the
// rhythm changed. Pure. The account charges by it (`charge-derivation.ts`), and
// a contract written while the subscription runs counts by it which of its
// discounts are left (`discounts-carried.ts`).

import {
    dayOfMonthInZone,
    neverInForce,
    type BillingCycle,
    type ContractLineItemRecord,
    type NewSubscriberCharge,
} from '@saasicat/core';

import { advanceOneCycle, type BillingCalendar } from '../billing-period.js';
import { agreementEndOf, isSameEnd } from './agreements.js';
import {
    PERIOD_ORIGINS,
    byEffectiveFrom,
    isWholePlanPeriod,
    lineById,
    sameInstant,
    type AccountEntry,
    type ContractCharged,
} from './charge-entries.js';
import type { ChargePeriod } from './charge-derivation.js';
import { contractAgreedFor, contractsAsPriced, lateContracts } from './contracts-as-priced.js';
import {
    MAX_CYCLES,
    bookedKeyOf,
    discountInPeriod,
    discountKeysOf,
    discountLeftAt,
    partsByItem,
    withDiscountsKept,
    type DiscountParts,
    type PricedLine,
} from './discount-terms.js';

export type Rhythm = 'monthly' | 'yearly';

/** A whole plan period, written or about to be, with the rhythm it is priced in. */
export interface PlanPeriod {
    charge: Pick<NewSubscriberCharge, 'contractId' | 'periodStart' | 'periodEnd'>;
    rhythm: Rhythm;
}

/**
 * A discount line with those of its discounts that were agreed on it first, the
 * contract that names it, and when the agreement it is part of ends.
 */
export interface AgreedDiscount extends DiscountParts {
    readonly contract: ContractCharged;
    readonly line: ContractLineItemRecord;
    /** What its entries are written under: no other line of the agreement has it (`bookedKeyOf`). */
    readonly bookedKey: string;
    readonly endsAt: Date | null;
}

/** From when a discount counts, and in which rhythm. */
export interface DiscountRun {
    /** The start of the first plan period the agreement applies to, which durations count from. */
    readonly first: Date;
    /** The rhythm it was agreed in: its amount was resolved for a period of that length. */
    readonly cycle: BillingCycle;
    readonly calendar: BillingCalendar;
    /** When the plan first left that rhythm; null while it has not. */
    readonly rhythmChangedAt: Date | null;
}

/** A discount line as the account runs it, until the agreement it is part of ends. */
export interface RunningDiscount extends AgreedDiscount, DiscountRun {}

/** The whole plan periods the journal holds, with the rhythm each was priced in. */
export function writtenPlanPeriods(
    written: readonly AccountEntry[],
    contracts: readonly ContractCharged[],
    subscriptionId: string,
): PlanPeriod[] {
    return written.flatMap((charge) => {
        if (!isWholePlanPeriod(charge, written, subscriptionId)) return [];
        const line = lineById(contracts, charge.contractLineItemId);
        return line ? [{ charge, rhythm: line.billingCycle }] : [];
    });
}

/**
 * Every discount agreed that applies to one of the plan's `periods`, the
 * earliest agreement first.
 *
 * Each is read from the contract it was agreed in — the earliest that records
 * it — not from the one in force: a contract written later names it as long as
 * it runs, and the discount runs for the duration it was agreed with
 * (`SC-PROMO-015`). A discount is agreed where an offer is concluded, or where
 * a code redeemed at onboarding is recorded in the first contract after it
 * (`SC-PROMO-033`); one carried forward into the contracts after it still counts
 * from where it first appeared. It ends with the agreement it is part of
 * (`SC-PRIC-123`).
 */
export function runningDiscounts(
    subscription: { billingCycle: BillingCycle; calendar: BillingCalendar },
    contracts: readonly ContractCharged[],
    periods: readonly PlanPeriod[],
    beside: readonly PricedLine[] = [],
): RunningDiscount[] {
    return discountsWhereAgreed(contracts, beside).flatMap((agreed) => {
        const rhythm = agreed.line.billingCycle;
        // Counted from the first plan period the agreement applies to,
        // whichever contract prices it: an offer concluded during a trial is
        // discounted from the first period that is paid, and a contract
        // written in between — an add-on booked in the trial — does not take
        // the discount with it.
        const first = firstPeriodConcludedFor(agreed, periods, contracts);
        if (!first) return [];
        // The first change of rhythm after it was agreed ends it: what was
        // left moves to that period, once, and a later return to its rhythm
        // does not bring it back. Where the first period it applies to is
        // already of the other rhythm — the rhythm changed in a trial — that
        // period is the change, and all of it moves there.
        const beganInItsRhythm = periods.some(
            (period) => period.rhythm === rhythm && sameInstant(period.charge.periodStart, first),
        );
        const rhythmChangedAt = beganInItsRhythm
            ? firstPeriodStart(
                  periods.filter(
                      (period) => period.rhythm !== rhythm && period.charge.periodStart > first,
                  ),
              )
            : first;
        // The subscription's calendar is the one it was agreed in until then: a
        // plan back in the rhythm counts from the day it came back on.
        const { timeZone } = subscription.calendar;
        const isInItsRhythm = rhythm === rhythmOf(subscription.billingCycle);
        const calendar: BillingCalendar =
            isInItsRhythm && !rhythmChangedAt
                ? subscription.calendar
                : { timeZone, anchorDay: dayOfMonthInZone(first, timeZone) };
        return [
            {
                ...agreed,
                first,
                cycle: cycleOf(rhythm),
                calendar,
                rhythmChangedAt,
            },
        ];
    });
}

/**
 * What `discount` takes off the plan's period from `start`: its part on the plan
 * in a period of its rhythm, what is left of that whole in the plan's first
 * period of the other rhythm, and nothing after.
 */
export function discountOffPlan(
    discount: DiscountRun & Pick<DiscountParts, 'onPlan'>,
    start: Date,
): number {
    const { onPlan, first, cycle, calendar, rhythmChangedAt } = discount;
    if (!onPlan) return 0;
    if (sameInstant(start, rhythmChangedAt)) {
        return discountLeftAt(onPlan, first, start, cycle, calendar);
    }
    if (rhythmChangedAt && start > rhythmChangedAt) return 0;
    return discountInPeriod(onPlan, first, start, cycle, calendar);
}

/**
 * Whether `charge`, made since `discount` counts, was priced in the other
 * rhythm than the discount was agreed in.
 */
export function isInTheOtherRhythm(
    charge: AccountEntry,
    { first, line }: Pick<RunningDiscount, 'first' | 'line'>,
    contracts: readonly ContractCharged[],
): boolean {
    const priced = lineById(contracts, charge.contractLineItemId);
    return (
        charge.periodStart >= first && priced !== null && priced.billingCycle !== line.billingCycle
    );
}

/** A contract about to be written while its subscription runs. */
export interface ContractWritten {
    readonly cycle: Rhythm;
    /** When it begins. */
    readonly from: Date;
    readonly timeZone: string;
    /** Its lines, which may be the first to name the add-on a promotion is on. */
    readonly lines: readonly PricedLine[];
}

/** How the discounts of a contract count that is written while its subscription runs. */
export interface DiscountsCounted {
    /** The start of the first plan period the contract prices. */
    readonly from: Date;
    readonly calendar: BillingCalendar;
    readonly running: readonly RunningDiscount[];
    /** Whether an add-on's first charge in the other rhythm took what was left of the discount on it. */
    readonly isRestTaken: (discount: RunningDiscount, addOnKey: string) => boolean;
}

/**
 * How the discounts of `contract` count in a contract that continues it from
 * `from` on, in the rhythm of `cycle`: from the periods in `written`, the
 * charges of the account, and the next one the account opens. That is the one
 * after the last charged, or the one that opens at `from` where the rhythm
 * changes; the periods before it are another contract's to state. Where nothing
 * was charged under the agreement of `contract` yet, the account charges the
 * plan's period `running` next, or has charged it under the agreement before.
 * Null where none runs, as in a trial: its discounts then count from the
 * contract's own beginning.
 */
export function discountsCounted(
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
    written: readonly AccountEntry[],
    running: ChargePeriod | null,
    successor: ContractWritten,
): DiscountsCounted | null {
    const own = written.filter(({ contractId }) => contracts.some(({ id }) => id === contractId));
    const subscriptionId = own.at(-1)?.subscriptionId;
    const periods =
        subscriptionId === undefined ? [] : writtenPlanPeriods(own, contracts, subscriptionId);
    const last = periods.at(-1);
    const pricedBy = last && contractAgreedFor(last.charge, contracts);
    const endsAt = agreementEndOf(contract, contracts);
    if (!pricedBy || !isSameEnd(agreementEndOf(pricedBy, contracts), endsAt)) {
        return running && countedAfterRunning(running, contract, contracts, successor);
    }
    return countedAfter(periods, contract, contracts, successor, (discount, addOnKey) =>
        own.some(
            (charge) =>
                PERIOD_ORIGINS.includes(charge.origin) &&
                lineById(contracts, charge.contractLineItemId)?.sourceKey === addOnKey &&
                isInTheOtherRhythm(charge, discount, contracts),
        ),
    );
}

/**
 * The same where no account is kept: each discount counts from the contract it
 * was agreed in, or from `trialEndsAt` where that is later, with one plan period
 * after another from the day its rhythm was agreed. Null where the contract
 * written begins no later than that. After an agreement that ended, the day
 * counts for nothing: a return is paid from its first day, while the trial it
 * follows keeps on record when it would have ended.
 */
export function discountsCountedAsAgreed(
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
    trialEndsAt: Date | null,
    successor: ContractWritten,
): DiscountsCounted | null {
    const endsAt = agreementEndOf(contract, contracts);
    const isOfTheAgreement = (one: ContractCharged) =>
        isSameEnd(agreementEndOf(one, contracts), endsAt);
    const ofTheAgreement = new Set(contracts.filter(isOfTheAgreement).map(({ id }) => id));
    // The periods are those the contracts price, which for one made late begin
    // before it does.
    const own = contractsAsPriced(contracts)
        .filter((one) => !neverInForce(one) && one.effectiveFrom < successor.from)
        .filter(({ id }) => ofTheAgreement.has(id))
        .sort(byEffectiveFrom);
    const isAReturn = contracts.some((one) => {
        const ended = agreementEndOf(one, contracts);
        return ended !== null && ended <= contract.effectiveFrom;
    });
    return countedAfter(
        periodsAsAgreed(own, isAReturn ? null : trialEndsAt, successor),
        contract,
        contracts,
        successor,
        namesInTheOtherRhythm(own, successor.from),
    );
}

/**
 * How the discounts of `contract` count after the plan's period `running`, which
 * the contract in force as it opened prices, or the first to begin in it. Null
 * where the period does not open before the contract written.
 */
function countedAfterRunning(
    { start, end }: ChargePeriod,
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
    successor: ContractWritten,
): DiscountsCounted | null {
    if (start >= successor.from) return null;
    const pricedBy = contractsAsPriced(contracts)
        .filter((one) => one.status !== 'scheduled' && !neverInForce(one))
        .filter(({ effectiveUntil }) => effectiveUntil === null || effectiveUntil > start)
        .sort(byEffectiveFrom)[0];
    const rhythm = pricedBy?.lineItems.find(({ kind }) => kind === 'plan')?.billingCycle;
    if (!pricedBy || !rhythm) return null;
    const period = {
        charge: { contractId: pricedBy.id, periodStart: start, periodEnd: end },
        rhythm,
    };
    const isRestTaken = namesInTheOtherRhythm([pricedBy], successor.from);
    return countedAfter([period], contract, contracts, successor, isRestTaken);
}

/**
 * Whether one of `contracts` names the add-on in the other rhythm than the
 * discount was agreed in, and was in force between the day the discount counts
 * from and `until`.
 */
function namesInTheOtherRhythm(
    contracts: readonly ContractCharged[],
    until: Date,
): DiscountsCounted['isRestTaken'] {
    return ({ first, line }, addOnKey) =>
        first < until &&
        contracts
            .filter(({ effectiveUntil }) => effectiveUntil === null || effectiveUntil > first)
            .some(({ lineItems }) =>
                lineItems.some(
                    ({ sourceKey, billingCycle }) =>
                        sourceKey === addOnKey && billingCycle !== line.billingCycle,
                ),
            );
}

/**
 * The plan periods `contracts` name from the end of a trial until `from`, each
 * priced by the one in force as it opens.
 */
function periodsAsAgreed(
    contracts: readonly ContractCharged[],
    trialEndsAt: Date | null,
    { from, timeZone }: ContractWritten,
): PlanPeriod[] {
    const periods: PlanPeriod[] = [];
    let anchorDay = 0;
    for (const [index, { id, effectiveFrom, lineItems }] of contracts.entries()) {
        const rhythm = lineItems.find(({ kind }) => kind === 'plan')?.billingCycle;
        if (!rhythm) continue;
        const begins = trialEndsAt && trialEndsAt > effectiveFrom ? trialEndsAt : effectiveFrom;
        const last = periods.at(-1);
        const isRunningOn = last?.rhythm === rhythm;
        if (!isRunningOn) anchorDay = dayOfMonthInZone(begins, timeZone);
        const cycle = cycleOf(rhythm);
        const until = contracts[index + 1]?.effectiveFrom ?? from;
        let opens = isRunningOn ? last.charge.periodEnd : begins;
        for (let step = 0; step < MAX_CYCLES && opens < until; step++) {
            const closes = advanceOneCycle(opens, cycle, { timeZone, anchorDay });
            periods.push({
                charge: { contractId: id, periodStart: opens, periodEnd: closes },
                rhythm,
            });
            opens = closes;
        }
    }
    return periods;
}

/** How the discounts of `contract` count in its `successor`, once `periods` were priced; null after none. */
function countedAfter(
    periods: readonly PlanPeriod[],
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
    { cycle, from, timeZone, lines }: ContractWritten,
    isRestTaken: DiscountsCounted['isRestTaken'],
): DiscountsCounted | null {
    const last = periods.at(-1);
    if (!last) return null;
    const { periodEnd } = last.charge;
    const opensAnew = last.rhythm !== cycle && from < periodEnd;
    const calendar = opensAnew
        ? { timeZone, anchorDay: dayOfMonthInZone(from, timeZone) }
        : calendarOf(last, timeZone);
    const billingCycle = cycleOf(cycle);
    let opens = opensAnew ? from : periodEnd;
    // A period that opened before the contract began is priced by the one before it.
    for (let step = 0; step < MAX_CYCLES && opens < from; step++) {
        opens = advanceOneCycle(opens, billingCycle, calendar);
    }
    const next = {
        charge: {
            contractId: contract.id,
            periodStart: opens,
            periodEnd: advanceOneCycle(opens, billingCycle, calendar),
        },
        rhythm: cycle,
    };
    return {
        from: opens,
        calendar,
        running: runningDiscounts(
            { billingCycle, calendar },
            contracts,
            [...periods, next],
            lines,
        ).filter(({ endsAt }) => isSameEnd(endsAt, agreementEndOf(contract, contracts))),
        isRestTaken,
    };
}

/** The calendar the plan `period` was charged on. */
export function calendarOf(
    { charge }: { readonly charge: Pick<NewSubscriberCharge, 'periodStart' | 'periodEnd'> },
    timeZone: string,
): BillingCalendar {
    // A month too short for the day the plan is billed on is beside one that has it.
    const days = [charge.periodStart, charge.periodEnd];
    return {
        timeZone,
        anchorDay: Math.max(...days.map((day) => dayOfMonthInZone(day, timeZone))),
    };
}

/**
 * The discounts of the agreement `contract` is part of, each where it was
 * agreed first: those a contract that continues it may still name. `beside` are
 * the lines of that contract.
 */
export function discountsOfTheAgreement(
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
    beside: readonly PricedLine[],
): AgreedDiscount[] {
    const agreementEnds = agreementEndOf(contract, contracts);
    return discountsWhereAgreed(contracts, beside).filter(({ endsAt }) =>
        isSameEnd(endsAt, agreementEnds),
    );
}

/** The lines of `contract`, and then those of all `contracts`. */
export function linesFrom(
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
): ContractLineItemRecord[] {
    return [contract, ...contracts].flatMap(({ lineItems }) => lineItems);
}

/**
 * Each discount line of each agreement with the discounts agreed on it first,
 * and the contract that names it. Only one that was in force: one replaced
 * before it began agreed to nothing its successor does not say. A discount an
 * earlier line of the agreement holds is that one, whatever stands beside it on
 * either (`discountKeysOf`), so it runs once, from there; a line that holds
 * nothing else is left out. `beside` are the lines of a contract about to be
 * written, which say what a promotion is on where `contracts` do not.
 */
export function discountsWhereAgreed(
    contracts: readonly ContractCharged[],
    beside: readonly PricedLine[] = [],
): AgreedDiscount[] {
    const agreed: AgreedDiscount[] = [];
    const known = new Set<string>();
    const booked = new Set<string>();
    for (const contract of [...contracts].sort(byEffectiveFrom)) {
        if (neverInForce(contract)) continue;
        const endsAt = agreementEndOf(contract, contracts);
        // The same code agreed again after an end is another discount,
        // counted from its own first period.
        const inThisAgreement = (key: string) => `${endsAt?.getTime() ?? 'runs on'} ${key}`;
        for (const line of contract.lineItems) {
            if (line.kind !== 'discount') continue;
            const parts = withDiscountsKept(
                partsByItem(line, [...linesFrom(contract, contracts), ...beside]),
                (key) => !known.has(inThisAgreement(key)),
            );
            const keys = discountKeysOf(parts);
            if (keys.length === 0) continue;
            for (const key of keys) known.add(inThisAgreement(key));
            const bookedKey = bookedKeyOf(line, parts, (key) => booked.has(inThisAgreement(key)));
            booked.add(inThisAgreement(bookedKey));
            agreed.push({ contract, line, bookedKey, ...parts, endsAt });
        }
    }
    return agreed;
}

/**
 * The start of the first plan period a discount applies to, among those
 * already written and those about to be: one that ends after the contract
 * recording it took effect, and either starts after that or falls under it. A
 * period that began under an earlier contract is that contract's, even where the
 * discount was agreed while it ran. A period under a contract that `concluded`
 * replaced before it began is under the same agreement.
 *
 * What a contract made late records, or one that began while it was due, counts
 * from the date the late one prices from: made on it, that contract would have
 * been the first to record it. It counts in no period of another agreement.
 */
function firstPeriodConcludedFor(
    { contract: concluded, endsAt }: AgreedDiscount,
    periods: readonly PlanPeriod[],
    contracts: readonly ContractCharged[],
): Date | null {
    const { effectiveFrom } = concluded;
    const late = lateContracts(contracts).find(
        ({ contract, pricesFrom }) =>
            pricesFrom <= effectiveFrom && effectiveFrom <= contract.effectiveFrom,
    );
    const at = late?.pricesFrom ?? effectiveFrom;
    const agreement = new Set([
        concluded.id,
        ...contracts
            .filter(
                (other) => neverInForce(other) && sameInstant(other.effectiveFrom, effectiveFrom),
            )
            .map((other) => other.id),
    ]);
    let first: Date | null = null;
    for (const { charge } of periods) {
        if (charge.periodEnd <= at) continue;
        const under = contractAgreedFor(charge, contracts);
        if (charge.periodStart < at && !(under && agreement.has(under.id))) continue;
        if (under && !isSameEnd(agreementEndOf(under, contracts), endsAt)) continue;
        if (!first || charge.periodStart < first) first = charge.periodStart;
    }
    return first;
}

function firstPeriodStart(periods: readonly PlanPeriod[]): Date | null {
    return periods.reduce<Date | null>(
        (first, { charge }) => (!first || charge.periodStart < first ? charge.periodStart : first),
        null,
    );
}

export function rhythmOf(cycle: BillingCycle): Rhythm {
    return cycle === 'YEARLY' ? 'yearly' : 'monthly';
}

export function cycleOf(rhythm: Rhythm): BillingCycle {
    return rhythm === 'yearly' ? 'YEARLY' : 'MONTHLY';
}
