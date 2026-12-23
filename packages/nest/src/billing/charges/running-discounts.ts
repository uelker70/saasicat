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
import { addOnDiscountKeyOf } from '../promotion-target.js';
import {
    PERIOD_ORIGINS,
    isRecord,
    isWholePlanPeriod,
    lineById,
    sameInstant,
    type AccountEntry,
    type ContractCharged,
} from './charge-entries.js';
import {
    MAX_CYCLES,
    discountInPeriod,
    discountLeftAt,
    partsByItem,
    type DiscountParts,
} from './discount-terms.js';

export type Rhythm = 'monthly' | 'yearly';

/** A whole plan period, written or about to be, with the rhythm it is priced in. */
export interface PlanPeriod {
    charge: Pick<NewSubscriberCharge, 'contractId' | 'periodStart' | 'periodEnd'>;
    rhythm: Rhythm;
}

/** A discount line, the contract it was agreed in, and when the agreement it is part of ends. */
export interface AgreedDiscount {
    readonly contract: ContractCharged;
    readonly line: ContractLineItemRecord;
    /**
     * The keys of the lines a later contract may name it on: the line's own,
     * and for each of its promotions on an add-on that of a line for it alone.
     */
    readonly keys: readonly string[];
    readonly endsAt: Date | null;
}

/** From when a discount counts, in which rhythm, and what of it comes off what. */
export interface DiscountRun extends DiscountParts {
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
 * it — not from the one in force: a contract written again later carries no
 * discount line, and the discount runs for the duration it was agreed with
 * (`SC-PROMO-015`). A discount is agreed where an offer is concluded, or where
 * a code redeemed at onboarding is recorded in the first contract after it
 * (`SC-PROMO-025`); one an application carries forward into contracts it writes
 * itself still counts from where it first appeared. It ends with the agreement
 * it is part of (`SC-PRIC-123`).
 */
export function runningDiscounts(
    subscription: { billingCycle: BillingCycle; calendar: BillingCalendar },
    contracts: readonly ContractCharged[],
    periods: readonly PlanPeriod[],
): RunningDiscount[] {
    return discountsWhereAgreed(contracts).flatMap((agreed) => {
        const rhythm = agreed.line.billingCycle;
        // Counted from the first plan period the agreement applies to,
        // whichever contract prices it: an offer concluded during a trial is
        // discounted from the first period that is paid, and a contract
        // written in between — an add-on booked in the trial — does not take
        // the discount with it.
        const first = firstPeriodConcludedFor(agreed.contract, periods, contracts);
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
                cycle: rhythm === 'yearly' ? 'YEARLY' : 'MONTHLY',
                calendar,
                rhythmChangedAt,
                ...partsByItem(agreed.line, linesFrom(agreed.contract, contracts)),
            },
        ];
    });
}

/**
 * What `discount` takes off the plan's period from `start`: its part on the plan
 * in a period of its rhythm, what is left of that whole in the plan's first
 * period of the other rhythm, and nothing after.
 */
export function discountOffPlan(discount: DiscountRun, start: Date): number {
    const { onPlan, first, cycle, calendar, rhythmChangedAt } = discount;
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
 * changes; the periods before it are another contract's to state. Null where
 * nothing was charged under the agreement of `contract` yet: its discounts then
 * count from the contract's own beginning.
 */
export function discountsCounted(
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
    written: readonly AccountEntry[],
    { cycle, from, timeZone }: { cycle: Rhythm; from: Date; timeZone: string },
): DiscountsCounted | null {
    const own = written.filter(({ contractId }) => contracts.some(({ id }) => id === contractId));
    // The plan's charges name the subscription they are for.
    const subscriptionId = own.filter(({ source }) => source === 'plan').at(-1)?.sourceRef;
    if (subscriptionId === undefined) return null;
    const periods = writtenPlanPeriods(own, contracts, subscriptionId);
    const last = periods.at(-1);
    const pricedBy = contracts.find(({ id }) => id === last?.charge.contractId);
    if (!last || !pricedBy) return null;
    const endsAt = agreementEndOf(contract, contracts);
    if (!isSameEnd(agreementEndOf(pricedBy, contracts), endsAt)) return null;

    const { periodStart, periodEnd } = last.charge;
    const opensAnew = last.rhythm !== cycle && from < periodEnd;
    // A month too short for the day the plan is billed on is beside one that has it.
    const days = opensAnew ? [from] : [periodStart, periodEnd];
    const calendar = {
        timeZone,
        anchorDay: Math.max(...days.map((day) => dayOfMonthInZone(day, timeZone))),
    };
    const billingCycle = cycle === 'yearly' ? 'YEARLY' : 'MONTHLY';
    let opens = opensAnew ? from : periodEnd;
    let closes = advanceOneCycle(opens, billingCycle, calendar);
    for (let step = 0; step < MAX_CYCLES && closes <= from; step++) {
        opens = closes;
        closes = advanceOneCycle(opens, billingCycle, calendar);
    }
    const next = {
        charge: { contractId: contract.id, periodStart: opens, periodEnd: closes },
        rhythm: cycle,
    };
    return {
        from: opens,
        calendar,
        running: runningDiscounts({ billingCycle, calendar }, contracts, [...periods, next]).filter(
            (discount) => isSameEnd(discount.endsAt, endsAt),
        ),
        isRestTaken: (discount, addOnKey) =>
            own.some(
                (charge) =>
                    PERIOD_ORIGINS.includes(charge.origin) &&
                    lineById(contracts, charge.contractLineItemId)?.sourceKey === addOnKey &&
                    isInTheOtherRhythm(charge, discount, contracts),
            ),
    };
}

function isSameEnd(a: Date | null, b: Date | null): boolean {
    return a === b || (a !== null && sameInstant(a, b));
}

/** The lines of `contract`, and then those of all `contracts`. */
export function linesFrom(
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
): ContractLineItemRecord[] {
    return [contract, ...contracts].flatMap(({ lineItems }) => lineItems);
}

/**
 * Each discount line of each agreement, with the earliest contract of it that
 * was in force and records the line: one replaced before it began agreed to
 * nothing its successor does not say. A discount an earlier line of the
 * agreement holds is that one, whether it stood there alone or beside others:
 * one line may hold the discounts of the plan and of every add-on.
 */
export function discountsWhereAgreed(contracts: readonly ContractCharged[]): AgreedDiscount[] {
    const agreed: AgreedDiscount[] = [];
    const known = new Set<string>();
    for (const contract of [...contracts].sort(byEffectiveFrom)) {
        if (neverInForce(contract)) continue;
        const endsAt = agreementEndOf(contract, contracts);
        for (const line of contract.lineItems) {
            // The same code agreed again after an end is another discount,
            // counted from its own first period.
            const inThisAgreement = (key: string) => `${endsAt?.getTime() ?? 'runs on'} ${key}`;
            if (line.kind !== 'discount' || known.has(inThisAgreement(line.sourceKey))) continue;
            const keys = [
                line.sourceKey,
                ...partsByItem(line, linesFrom(contract, contracts)).onAddOns.flatMap(ownKeysOf),
            ];
            for (const key of keys) known.add(inThisAgreement(key));
            agreed.push({ contract, line, keys, endsAt });
        }
    }
    return agreed;
}

/** The key each promotion of `part`, on the add-on `key`, has on a line of its own. */
function ownKeysOf({ key, part: { metadata } }: DiscountParts['onAddOns'][number]): string[] {
    const promotions: unknown = isRecord(metadata) ? metadata.promotionSnapshots : null;
    if (!Array.isArray(promotions)) return [];
    return promotions.flatMap((promotion: unknown) =>
        isRecord(promotion) && typeof promotion.id === 'string'
            ? [addOnDiscountKeyOf(promotion.id, key)]
            : [],
    );
}

/**
 * When the agreement `contract` is part of ends: where it, or the last of the
 * contracts that replaced it, reaches an end of its own. Null where it runs
 * on. A contract that was replaced is `superseded` and ends nothing — a plan
 * change, a newer version, an offer taken while the subscription runs, an end
 * taken back before its day. One that ended by its date has no successor, and
 * a subscription started again after it is under another agreement, even from
 * that same moment (`agreementFromAnOffer` reads it the same).
 */
function agreementEndOf(
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
): Date | null {
    let endsAt: Date | null = null;
    for (const { status, effectiveUntil: end } of contracts) {
        if (status === 'superseded' || end === null || end <= contract.effectiveFrom) continue;
        if (endsAt === null || end < endsAt) endsAt = end;
    }
    return endsAt;
}

/**
 * The start of the first plan period an agreement applies to, among those
 * already written and those about to be: one that ends after the contract
 * recording it took effect, and either starts after that or is priced by it. A
 * period that began under an earlier contract and is priced by it is that
 * contract's, even where the agreement was made while it ran. A period priced
 * by a contract that `concluded` replaced before it began is priced by the same
 * agreement.
 */
function firstPeriodConcludedFor(
    concluded: ContractCharged,
    periods: readonly PlanPeriod[],
    contracts: readonly ContractCharged[],
): Date | null {
    const at = concluded.effectiveFrom;
    const agreement = new Set([
        concluded.id,
        ...contracts
            .filter((other) => neverInForce(other) && sameInstant(other.effectiveFrom, at))
            .map((other) => other.id),
    ]);
    let first: Date | null = null;
    for (const { charge } of periods) {
        if (charge.periodEnd <= at) continue;
        if (charge.periodStart < at && !agreement.has(charge.contractId)) continue;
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

export function byEffectiveFrom(a: ContractCharged, b: ContractCharged): number {
    return a.effectiveFrom.getTime() - b.effectiveFrom.getTime();
}
