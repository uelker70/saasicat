// The discounts a contract was concluded with, as one written after it repeats
// them: beside a plan that may cost less, or without an add-on that went.
//
// An offer is concluded with a discount line that takes no more than what the
// discount is on costs, and with the promotions and the code behind it in full.
// A contract that repeats them is held to the same, so its total never falls
// below zero. What the promotions and the code were agreed at stays on the line
// as it was: the account reads the discount of each period from there, and
// beside a plan that costs enough again it takes all of itself.

import {
    dayOfMonthInZone,
    toCents,
    type BillingCycle,
    type SubscriptionBundleRecord,
} from '@saasicat/core';

import {
    timesDueInOnePeriod,
    withTakenOff,
    withoutMoney,
    withoutTakenOff,
    type PricedContractLineItem,
    type TakenOffInContractPeriod,
} from '../subscription-contract/contract-line-item-money.js';
import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { advanceOneCycle } from './billing-period.js';
import { bundleNextPeriodEnd, type PlanCycles } from './bundle-period.js';
import { periodDays } from './charges/account-periods.js';
import type { ChargePeriod, WithdrawalDays } from './charges/charge-derivation.js';
import { addOnHoldOf, isRecord, planKeyOf, type AddOnHold } from './charges/charge-entries.js';
import {
    MAX_CYCLES,
    discountInAddOnPeriod,
    discountInPeriod,
    discountKeysOf,
    discountLeftAt,
    lineNaming,
    partsByItem,
    withDiscountsKept,
    type DiscountParts,
    type PricedLine,
} from './charges/discount-terms.js';
import { discountNaming } from './charges/discount-titles.js';
import {
    cycleOf,
    discountOffPlan,
    type AgreedDiscount,
    type DiscountRun,
    type DiscountsCounted,
} from './charges/running-discounts.js';
import {
    costByDay,
    daysWithout,
    takenOffDays,
    type CostByDay,
    type LineGrants,
} from './charges/withdrawal-days.js';
import { withdrawalReductionOf, type WithdrawalReductionMark } from './feature-withdrawal-lines.js';

type Cycle = PricedContractLineItem['billingCycle'];

/** The key of the plan's price beside those of the add-ons, which go by their `sourceKey`. */
const PLAN = Symbol('plan');
type PricedAs = string | typeof PLAN;

const CENTS = 100;

/** The plan a contract is written for, as a discount beside it is asked about. */
export interface PlanBeside {
    readonly planKey: string;
    /** Null where the installation binds no version. */
    readonly planVersionId: string | null;
    readonly billingCycle: BillingCycle;
}

/**
 * Whether the discount `line` of a contract that was in force on no day is due
 * in the one that takes its place as well, for `plan` beside `bookings`. What
 * was agreed is, and so is a line that names nothing it was derived from. What
 * the platform derived is due where the line it was derived from runs on, as
 * the account reads it: a price held, on the version it is held on and, where
 * the plan's switch holds it, beside the plan switched to; and a
 * reduction for a feature withdrawn, on the plan or the booking in its rhythm.
 */
export function isDueBeside(
    line: PricedContractLineItem,
    plan: PlanBeside,
    bookings: readonly SubscriptionBundleRecord[],
): boolean {
    const isInRhythmOf = (cycle: BillingCycle) =>
        line.billingCycle === (cycle === 'YEARLY' ? 'yearly' : 'monthly');
    const bookingInRhythm = (id: string) =>
        bookings.find(
            (booking) =>
                booking.id === id && isInRhythmOf(booking.billingCycle ?? plan.billingCycle),
        );
    const hold = addOnHoldOf(line);
    if (hold) {
        const booking = bookingInRhythm(hold.subscriptionBundleId);
        return (
            booking?.bundleVersionId === hold.bundleVersionId && isHeldBeside(hold, plan.planKey)
        );
    }
    const heldOn = planVersionHeldBy(line);
    if (heldOn !== null) return heldOn === plan.planVersionId;
    const reduction = withdrawalReductionOf(line);
    if (!reduction) return true;
    return reduction.subscriptionBundleId === null
        ? reduction.key === plan.planKey && isInRhythmOf(plan.billingCycle)
        : bookingInRhythm(reduction.subscriptionBundleId) !== undefined;
}

/** Whether `hold` comes off beside the plan `planKey` (`AddOnHold.besidePlan`). */
function isHeldBeside({ besidePlan }: Pick<AddOnHold, 'besidePlan'>, planKey: string | null) {
    return besidePlan === null || besidePlan === planKey;
}

/** The plan version a retirement's switch holds the price of on `line`; null for any other line. */
function planVersionHeldBy({ metadata }: PricedContractLineItem): string | null {
    const hold = isRecord(metadata) ? metadata.priceHold : null;
    return isRecord(hold) && typeof hold.planVersionId === 'string' ? hold.planVersionId : null;
}

/** The contract discounts are priced for: its rhythm, and when it begins, on the clocks of `timeZone`. */
export interface ContractPriced {
    readonly cycle: Cycle;
    readonly from: Date;
    readonly timeZone: string;
    /** How the account counts its discounts, where it is written while they run (`discountsCounted`). */
    readonly counted?: DiscountsCounted | null;
    /**
     * The bookings of the subscription, ended ones included: a price is held,
     * and an add-on reduced, for one of them.
     */
    readonly bookings?: readonly SubscriptionBundleRecord[];
    /**
     * What the reductions for a feature withdrawn count by. Without it they
     * take nothing off, as the account takes none where it knows no withdrawal.
     */
    readonly reductions?: ReductionsCounted;
}

/** What a reduction for a feature withdrawn counts by: the days without the feature. */
export interface ReductionsCounted {
    /** The first period the contract prices whole, as the account opens it. */
    readonly opens: PeriodsOpen;
    /** The withdrawals on record, each with its end as far as it is known. */
    readonly withdrawals: readonly WithdrawalDays[];
    readonly lineGrants: LineGrants;
}

/** A contract, and a day the cycles of its plan end on where that is not the `from` it is counted from. */
interface ContractCountedFrom extends ContractPriced {
    readonly planOpens?: Date;
}

/** From when the periods a contract prices are counted, and on which calendar. */
export type PeriodsOpen = Pick<DiscountsCounted, 'from' | 'calendar'>;

/**
 * `discounts` as `contract` names them beside `lines`: its plan, its add-ons,
 * and a code it takes off the plan before them. Promotions, codes, prices held
 * and reductions for a feature withdrawn share one limit, as they do in the
 * account: what is on an add-on takes no more than that add-on costs, and
 * nothing where `lines` do not name it; everything else takes no more than what
 * the discounts before it leave of the plan.
 *
 * Each counts as often as the account takes it off in one period of the
 * contract, the first it prices: for as long as it was agreed for, in the rhythm
 * of what it is on, and whole at once where that is charged in another rhythm
 * than the discount (`SC-PRIC-132`). A short period of an add-on counts as a
 * whole one for what comes off it, as it does for its price
 * (`contractTotalsOf`, `SC-BUN-104`): an add-on that costs nothing is stated at
 * nothing. A reduction counts for the days the feature is missing, as far as
 * they are known. The line keeps the amount agreed for a period of its own
 * rhythm, and records what comes off where that differs
 * (`TakenOffInContractPeriod`).
 *
 * The reductions come last, whatever their place among the lines: each takes no
 * more than the days without the feature cost after the other discounts.
 *
 * The promotions are told apart by the lines the discounts were agreed beside,
 * and then by `lines` (`addOnOfPromotion`).
 */
export function discountsBeside(
    discounts: readonly PricedContractLineItem[],
    lines: readonly PricedContractLineItem[],
    agreedBeside: readonly PricedLine[],
    contract: ContractPriced,
): PricedContractLineItem[] {
    const charged = chargedInOnePeriod(lines, contract);
    const priced = [...agreedBeside, ...lines];
    const isReduction = (discount: PricedContractLineItem) =>
        withdrawalReductionOf(discount) !== null;
    const inTheirTurn = [
        ...discounts.filter((discount) => !isReduction(discount)),
        ...discounts.filter(isReduction),
    ];
    const beside = inTheirTurn.map((discount) => {
        let agreed = 0;
        let atOnce = 0;
        const monthly: number[] = [];
        for (const { on, takes, perPeriod } of comingOff(discount, lines, priced, contract)) {
            const item = charged.get(on);
            if (!item) continue;
            const taken = takes.map((takenOff, index) => {
                const charge = item.charges[index] ?? NOTHING;
                const { cents, leftOfDays = null } = takenOff(charge);
                item.charges[index] = { left: charge.left - cents, leftOfDays };
                return cents;
            });
            agreed += Math.min(perPeriod, sumOf(taken));
            if (item.cycle === contract.cycle) atOnce += sumOf(taken);
            else taken.forEach((cents, month) => (monthly[month] = (monthly[month] ?? 0) + cents));
        }
        const isSaidByItsPrice =
            discount.billingCycle === contract.cycle
                ? atOnce === agreed && sumOf(monthly) === 0
                : atOnce === 0 &&
                  monthly.length === timesDueInOnePeriod(contract.cycle, discount.billingCycle) &&
                  monthly.every((cents) => cents === agreed);
        return takingOff(
            discount,
            agreed / CENTS,
            isSaidByItsPrice || atOnce + sumOf(monthly) === 0
                ? null
                : {
                      atOnceNet: atOnce / CENTS,
                      monthlyNet: monthly.map((cents) => cents / CENTS),
                  },
        );
    });
    return discounts.map((discount) => beside[inTheirTurn.indexOf(discount)] ?? discount);
}

/**
 * The lines of those discounts among `agreed` that run on in `contract` beside
 * `lines`: what the account still takes something off for in a period that
 * opens once the contract has begun, whether the plan's or an add-on's. A line
 * of which a part ran out, or is on nothing `lines` name, names the rest. Each
 * is written as it was agreed, under the key the account books it by, and called
 * what of it runs on; what it takes off `discountsBeside` says.
 */
export function discountsRunningOn(
    agreed: readonly AgreedDiscount[],
    lines: readonly PricedContractLineItem[],
    agreedBeside: readonly (PricedLine & Pick<PricedContractLineItem, 'titleSnapshot'>)[],
    contract: ContractPriced,
): PricedContractLineItem[] {
    const priced = [...agreedBeside, ...lines];
    const plan = lines.find(({ kind }) => kind === 'plan');
    return agreed.flatMap((one) => {
        const line = { ...withoutTakenOff(withoutMoney(one.line)), sourceKey: one.bookedKey };
        const reduction = withdrawalReductionOf(line);
        if (reduction) return isReducedOn(line, reduction, lines, contract) ? [line] : [];
        const isTakenOffAnew = (key: string): boolean => {
            const alone = lineNaming(
                line,
                withDiscountsKept(one, (other) => other === key),
            );
            const offItems = (opens: Date) =>
                comingOff(alone, lines, priced, openingAt(opens, contract));
            return offItems(opensNext(plan, contract)).some(({ on, takes }) => {
                const addOn = lines.find(
                    ({ kind, sourceKey }) => kind === 'bundle' && sourceKey === on,
                );
                const next = addOn
                    ? offItems(opensNext(addOn, contract)).filter((item) => item.on === on)
                    : [{ takes }];
                return next.some((item) =>
                    item.takes.some((takenOff) => takenOff(UNBOUNDED).cents > 0),
                );
            });
        };
        // The account takes a line that holds the price of a plan version off that version alone.
        const heldOn = planVersionHeldBy(line);
        const onPlan = heldOn === null || heldOn === plan?.sourceVersionId ? one.onPlan : null;
        const parts = withDiscountsKept({ ...one, onPlan }, isTakenOffAnew);
        return discountKeysOf(parts).length > 0
            ? [discountNaming(line, parts, [...one.contract.lineItems, ...priced])]
            : [];
    });
}

/** `contract` as if the first period it prices opened at `opens`. */
function openingAt(opens: Date, contract: ContractPriced): ContractCountedFrom {
    const { counted } = contract;
    return {
        ...contract,
        from: opens,
        counted: counted && { ...counted, from: opens },
        planOpens: opensIn(contract).from,
    };
}

/** From when the periods `contract` prices are counted, and the cycles of its plan. */
function opensIn({ counted, from, timeZone, planOpens }: ContractCountedFrom): {
    readonly from: Date;
    readonly plan: PlanCycles;
} {
    const opens = counted ?? opensAt(from, timeZone);
    const { calendar } = counted ?? opensAt(planOpens ?? from, timeZone);
    return {
        from: opens.from,
        plan: { calendar, currentPeriodEnd: planOpens ?? opens.from },
    };
}

/**
 * When the next period opens that `contract` prices for `line`: the plan's as
 * the account opens it, an add-on's as its booking has it, which may be months
 * before a plan by the year.
 */
function opensNext(line: PricedContractLineItem | undefined, contract: ContractCountedFrom): Date {
    const { from, bookings = [] } = contract;
    const { from: opens, plan } = opensIn(contract);
    if (line?.kind !== 'bundle') return opens;
    const cycle = cycleOf(line.billingCycle);
    const [first = opens, ...others] = runningOn(line.sourceVersionId, bookings, from).flatMap(
        ({ currentPeriodStart: start, currentPeriodEnd: end }) => {
            if (start && start >= from) return [start];
            let next = end;
            for (let step = 0; next && next < from && step < MAX_CYCLES; step++) {
                next = bundleNextPeriodEnd(next, cycle, plan);
            }
            return next ? [next] : [];
        },
    );
    return others.reduce((earliest, next) => (next < earliest ? next : earliest), first);
}

/** `lines` in their order, the discounts among them as `contract` names them beside the others. */
export function withDiscountsBeside(
    lines: readonly PricedContractLineItem[],
    agreedBeside: readonly PricedLine[],
    contract: ContractPriced,
): PricedContractLineItem[] {
    const isDiscount = (line: PricedContractLineItem) => line.kind === 'discount';
    const discounts = lines.filter(isDiscount);
    const others = lines.filter((line) => !isDiscount(line));
    const beside = discountsBeside(discounts, others, agreedBeside, contract);
    return lines.map((line) => beside[discounts.indexOf(line)] ?? line);
}

/** What is charged for the plan or an add-on in one period of a contract. */
interface ChargedItem {
    readonly cycle: Cycle;
    readonly charges: OneCharge[];
}

/** One charge for an item, in cents. */
interface OneCharge {
    /** Less all discounts so far. */
    readonly left: number;
    /** What a reduction for a feature withdrawn left of each of its days; null before the first. */
    readonly leftOfDays: CostByDay | null;
}

const NOTHING: OneCharge = { left: 0, leftOfDays: null };

/** A charge no discount is too much for, which says what one takes off by itself. */
const UNBOUNDED: OneCharge = { left: Infinity, leftOfDays: null };

function chargedInOnePeriod(
    lines: readonly PricedContractLineItem[],
    contract: ContractCountedFrom,
): Map<PricedAs, ChargedItem> {
    const charged = new Map<PricedAs, ChargedItem>();
    for (const line of lines) {
        const on = line.kind === 'bundle' ? line.sourceKey : PLAN;
        const before = charged.get(on)?.charges ?? [];
        charged.set(on, {
            cycle: line.billingCycle,
            charges: periodsCharged(line, contract).map((_period, index) => {
                const { left } = before[index] ?? NOTHING;
                return { left: left + toCents(line.priceNet), leftOfDays: null };
            }),
        });
    }
    return charged;
}

/** What a discount takes off the plan or an add-on. */
interface ComingOff {
    readonly on: PricedAs;
    /** Off each of its charges in one period of the contract, the first one first. */
    readonly takes: readonly TakenOff[];
    /** As it was agreed, for one period of the discount's rhythm. */
    readonly perPeriod: number;
}

/** What comes off one charge, in cents: no more than what is left of it. */
type TakenOff = (charge: OneCharge) => {
    readonly cents: number;
    /** What is left of each day, where it comes off the days one by one. */
    readonly leftOfDays?: CostByDay;
};

const atMost =
    (cents: number): TakenOff =>
    ({ left }) => ({ cents: Math.min(cents, Math.max(0, left)) });

function comingOff(
    discount: PricedContractLineItem,
    lines: readonly PricedContractLineItem[],
    priced: readonly PricedLine[],
    contract: ContractCountedFrom,
): ComingOff[] {
    const reduction = withdrawalReductionOf(discount);
    if (reduction) return reductionOff(discount, reduction, lines, contract);
    const { counted } = contract;
    const {
        from,
        plan: { calendar },
    } = opensIn(contract);
    // What was derived from the line of an add-on, for as long as it `applies`.
    const derivedFrom = (
        line: PricedContractLineItem | undefined,
        amountNet: number,
        applies: (start: Date) => boolean = () => true,
    ): ComingOff[] => {
        if (line?.billingCycle !== discount.billingCycle) return [];
        const perPeriod = toCents(amountNet);
        const takes = periodsCharged(line, contract).map(({ start }) =>
            atMost(applies(start) ? perPeriod : 0),
        );
        return [{ on: line.kind === 'bundle' ? line.sourceKey : PLAN, takes, perPeriod }];
    };
    const hold = addOnHoldOf(discount);
    if (hold && !isHeldBeside(hold, planKeyOf({ lineItems: lines }))) return [];
    const isHeld = hold !== null && isBookedAs(hold, contract.bookings ?? [], from);
    const held = hold
        ? derivedFrom(
              lines.find(({ sourceVersionId }) => sourceVersionId === hold.bundleVersionId),
              hold.amountNet,
              (start) => isHeld && start < hold.until,
          )
        : [];
    const heldOn = planVersionHeldBy(discount);
    if (heldOn !== null) {
        const plan = lines.find(({ kind }) => kind === 'plan');
        if (plan?.sourceVersionId !== heldOn) return [];
    }

    // Each discount of the line counts from where the account runs it, which may
    // be on several lines; one the account does not run yet counts from `from`.
    const named = partsByItem(discount, priced);
    const keys = discountKeysOf(named);
    const running = (counted?.running ?? []).map((one) => ({
        ...one,
        ...withDiscountsKept(one, (key) => keys.includes(key)),
        isRestTaken: (key: string) => counted?.isRestTaken(one, key) === true,
    }));
    const runs = new Set(running.flatMap(discountKeysOf));
    const begins = {
        ...withDiscountsKept(named, (key) => !runs.has(key)),
        first: from,
        cycle: cycleOf(discount.billingCycle),
        calendar,
        rhythmChangedAt: discount.billingCycle === contract.cycle ? null : from,
        isRestTaken: () => false,
    };
    const agreed = (on: PricedAs, amounts: readonly number[], perPeriod: number): ComingOff => ({
        on,
        takes: amounts.map((amount) => atMost(toCents(amount))),
        perPeriod: toCents(perPeriod),
    });
    const offAddOn = (
        run: DiscountRun & { isRestTaken: (key: string) => boolean },
        { key, part }: DiscountParts['onAddOns'][number],
    ): ComingOff[] => {
        const line = lines.find((one) => one.kind === 'bundle' && one.sourceKey === key);
        if (!line) return [];
        const { first, cycle } = run;
        const before = priced.find(
            (one) =>
                one.kind === 'bundle' &&
                one.sourceKey === key &&
                cycleOf(one.billingCycle) === cycle,
        );
        // No more than it costs for each period of the discount's rhythm
        // where the discount comes off a charge of the other one.
        const price = before?.priceNet ?? Infinity;
        const inPeriodFrom = (at: Date) =>
            discountInAddOnPeriod(part, first, at, cycle, run.calendar);
        const amounts = () =>
            cycleOf(line.billingCycle) === cycle
                ? periodsCharged(line, contract).map(({ start }) => inPeriodFrom(start))
                : [discountLeftAt(part, first, from, cycle, run.calendar, price)];
        return [
            agreed(
                key,
                run.isRestTaken(key) ? [] : amounts(),
                Math.min(inPeriodFrom(first), price),
            ),
        ];
    };
    const offItems = [...running, begins].flatMap((run) => {
        const { onPlan, onAddOns, first, cycle } = run;
        const offPlan = onPlan && [
            agreed(
                PLAN,
                [discountOffPlan(run, from)],
                discountInPeriod(onPlan, first, first, cycle, run.calendar),
            ),
        ];
        return [...(offPlan ?? []), ...onAddOns.flatMap((onAddOn) => offAddOn(run, onAddOn))];
    });
    return [...offItems, ...held];
}

/** The periods of a contract that open at `from`, and on that day of the month from then on. */
export function opensAt(from: Date, timeZone: string): PeriodsOpen {
    return { from, calendar: { timeZone, anchorDay: dayOfMonthInZone(from, timeZone) } };
}

/**
 * The periods of `line` that one period of `contract` prices, from the first it
 * opens: as many as the price of the line is counted for (`contractTotalsOf`),
 * so that a discount is counted for the same.
 *
 * An add-on is charged on its own days, the first of them once the plan's
 * period is open, and each to the plan's next day: after a change that moved
 * the day the first is short.
 */
function periodsCharged(
    line: PricedContractLineItem,
    contract: ContractCountedFrom,
): ChargePeriod[] {
    const { from, plan } = opensIn(contract);
    const cycle = cycleOf(line.billingCycle);
    const isAddOn = line.kind === 'bundle';
    const periodFrom = (start: Date): ChargePeriod => ({
        start,
        end: isAddOn
            ? bundleNextPeriodEnd(start, cycle, plan)
            : advanceOneCycle(start, cycle, plan.calendar),
    });
    const periods = [periodFrom(isAddOn ? opensNext(line, { ...contract, from }) : from)];
    while (periods.length < timesDueInOnePeriod(contract.cycle, line.billingCycle)) {
        periods.push(periodFrom(periods.at(-1)?.end ?? from));
    }
    return periods;
}

/** The line of a contract a reduction takes something off, and the withdrawal it is for. */
interface Reduced {
    readonly line: PricedContractLineItem;
    readonly withdrawal: WithdrawalDays;
    /** The contract, counted from the first period a reduction is taken off in. */
    readonly contract: ContractPriced;
}

/**
 * What the reduction on `discount` reduces in `contract`, as the account does
 * (`deriveWithdrawalCharges`): the line it names in its rhythm, on whichever
 * version, as long as that version grants the feature. Null where none is.
 */
function reducedIn(
    { billingCycle }: PricedContractLineItem,
    { line: kind, key, withdrawalId, subscriptionBundleId }: WithdrawalReductionMark,
    lines: readonly PricedContractLineItem[],
    contract: ContractPriced,
): Reduced | null {
    const { reductions } = contract;
    const reduced = lines.find(
        (line) =>
            line.kind === kind && line.sourceKey === key && line.billingCycle === billingCycle,
    );
    const withdrawal = reductions?.withdrawals.find(({ id }) => id === withdrawalId);
    if (!reductions || !reduced || !withdrawal) return null;
    if (!reductions.lineGrants(reduced, withdrawal.featureKey)) return null;
    if (subscriptionBundleId !== null) {
        const booked = { bundleVersionId: reduced.sourceVersionId, subscriptionBundleId };
        if (!isBookedAs(booked, contract.bookings ?? [], reductions.opens.from)) return null;
    }
    return {
        line: reduced,
        withdrawal,
        contract: contract.counted ? contract : { ...contract, from: reductions.opens.from },
    };
}

/**
 * Whether `reduction` runs on in `contract`: until the feature is back, and so
 * before the day it is withdrawn from too.
 */
function isReducedOn(
    discount: PricedContractLineItem,
    reduction: WithdrawalReductionMark,
    lines: readonly PricedContractLineItem[],
    contract: ContractPriced,
): boolean {
    const reduced = reducedIn(discount, reduction, lines, contract);
    if (!reduced) return false;
    const { effectiveFrom, liftedFrom } = reduced.withdrawal;
    const opens = opensNext(reduced.line, reduced.contract);
    return liftedFrom === null || (liftedFrom > opens && liftedFrom > effectiveFrom);
}

/**
 * What the reduction on `discount` takes off the line it reduces, for the days
 * without the feature. Counted as a whole one, a short period of an add-on
 * spreads what is named for a cycle over its own days, as it does the price.
 */
function reductionOff(
    discount: PricedContractLineItem,
    reduction: WithdrawalReductionMark,
    lines: readonly PricedContractLineItem[],
    contract: ContractPriced,
): ComingOff[] {
    const reduced = reducedIn(discount, reduction, lines, contract);
    if (!reduced) return [];
    const { amountNet } = reduction;
    const { withdrawal, line } = reduced;
    const takes = periodsCharged(line, reduced.contract).map((period): TakenOff => {
        const { start: periodStart } = period;
        const cycleDays = periodDays(period);
        const without = daysWithout(period, withdrawal.effectiveFrom, withdrawal.liftedFrom);
        return ({ left, leftOfDays }) => {
            const cost =
                leftOfDays ?? costByDay(period, [{ periodStart, amountNet: left / CENTS }]);
            const off = takenOffDays({ amountNet, cycleDays }, without, period, cost);
            return { cents: Math.min(off.cents, Math.max(0, left)), leftOfDays: off.left };
        };
    });
    const on = line.kind === 'bundle' ? line.sourceKey : PLAN;
    return [{ on, takes, perPeriod: toCents(amountNet) }];
}

/**
 * Whether the line for `bundleVersionId` stands for the booking a price is held
 * or reduced for: a contract names versions, not bookings, and another booking
 * may run on that version by `at`, which that is not agreed for.
 */
function isBookedAs(
    {
        bundleVersionId,
        subscriptionBundleId,
    }: Pick<AddOnHold, 'subscriptionBundleId'> & { readonly bundleVersionId: string | null },
    bookings: readonly SubscriptionBundleRecord[],
    at: Date,
): boolean {
    const running = runningOn(bundleVersionId, bookings, at);
    return running.length === 0 || running.some(({ id }) => id === subscriptionBundleId);
}

/** Those of `bookings` on `bundleVersionId` that run past `at`. */
function runningOn(
    bundleVersionId: string | null,
    bookings: readonly SubscriptionBundleRecord[],
    at: Date,
): readonly SubscriptionBundleRecord[] {
    return bookings.filter((booking) => {
        const endsAt = cancellationLandsAt(booking);
        return booking.bundleVersionId === bundleVersionId && (endsAt === null || endsAt > at);
    });
}

/**
 * `line` taking `amountNet` off a period of its rhythm, which its own record of
 * the amount says as well, and `taken` off one period of its contract.
 */
function takingOff(
    line: PricedContractLineItem,
    amountNet: number,
    taken: TakenOffInContractPeriod | null,
): PricedContractLineItem {
    const priceNet = amountNet === 0 ? 0 : -amountNet;
    const isAsItWas = toCents(line.priceNet) === toCents(priceNet);
    if (isAsItWas || !isRecord(line.metadata)) {
        const metadata = withTakenOff(line.metadata, taken);
        return { ...line, priceNet: isAsItWas ? line.priceNet : priceNet, metadata };
    }
    // The gross is recorded on the line with the contract's money.
    const { discountGross: _gross, ...metadata } = line.metadata;
    return {
        ...line,
        priceNet,
        metadata: withTakenOff({ ...metadata, discountNet: amountNet }, taken),
    };
}

function sumOf(cents: readonly number[]): number {
    return cents.reduce((sum, one) => sum + one, 0);
}
