// The discounts a contract was concluded with, as one written after it repeats
// them: beside a plan that may cost less, or without an add-on that went.
//
// An offer is concluded with a discount line that takes no more than what the
// discount is on costs, and with the promotions and the code behind it in full.
// A contract that repeats them is held to the same, so its total never falls
// below zero. What the promotions and the code were agreed at stays on the line
// as it was: the account reads the discount of each period from there, and
// beside a plan that costs enough again it takes all of itself.

import { toCents, type BillingCycle, type SubscriptionBundleRecord } from '@saasicat/core';

import {
    timesDueInOnePeriod,
    type PricedContractLineItem,
} from '../subscription-contract/contract-line-item-money.js';
import { addOnHoldOf, isRecord, numberOr0 } from './charges/charge-entries.js';
import { withdrawalReductionOf } from './feature-withdrawal-lines.js';
import { addOnOfPromotion } from './promotion-target.js';

type Cycle = PricedContractLineItem['billingCycle'];

/** The key of the plan's price beside those of the add-ons, which go by their `sourceKey`. */
const PLAN = Symbol('plan');
type PricedAs = string | typeof PLAN;

const CENTS = 100;

/** Whether `line` was agreed as a promotion or a code, and not derived, as a price held is. */
export function isAgreedDiscount(line: PricedContractLineItem): boolean {
    return line.kind === 'discount' && agreedParts(line).length > 0;
}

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
 * the account reads it: a price held, on the version it is held on, and a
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
        return booking?.bundleVersionId === hold.bundleVersionId;
    }
    const heldOn = planVersionHeldBy(line);
    if (heldOn !== null) return heldOn === plan.planVersionId;
    const reduction = withdrawalReductionOf(line);
    if (!reduction) return true;
    return reduction.subscriptionBundleId === null
        ? reduction.key === plan.planKey && isInRhythmOf(plan.billingCycle)
        : bookingInRhythm(reduction.subscriptionBundleId) !== undefined;
}

/** The plan version a retirement's switch holds the price of on `line`; null for any other line. */
function planVersionHeldBy({ metadata }: PricedContractLineItem): string | null {
    const hold = isRecord(metadata) ? metadata.priceHold : null;
    return isRecord(hold) && typeof hold.planVersionId === 'string' ? hold.planVersionId : null;
}

/**
 * `discounts` as a contract in `contractCycle` repeats them beside `lines`: its
 * plan, its add-ons, and a code it takes off the plan before them. What is on
 * an add-on, a promotion or what was derived from its line, takes no more than
 * that add-on costs, and nothing where `lines` no longer name it; everything
 * else takes no more than what the discounts before it leave of the plan. The
 * promotions are told apart by the lines the discounts were agreed beside, and
 * then by `lines` (`addOnOfPromotion`).
 */
export function discountsBeside(
    discounts: readonly PricedContractLineItem[],
    lines: readonly PricedContractLineItem[],
    contractCycle: Cycle,
    agreedBeside: Parameters<typeof addOnOfPromotion>[1],
): PricedContractLineItem[] {
    // In cents over one period of the contract, as its totals count its lines.
    const left = new Map<PricedAs, number>();
    for (const line of lines) {
        const on = line.kind === 'bundle' ? line.sourceKey : PLAN;
        const times = timesDueInOnePeriod(contractCycle, line.billingCycle);
        left.set(on, (left.get(on) ?? 0) + times * toCents(line.priceNet));
    }
    const take = (on: PricedAs | undefined, cents: number): number => {
        if (on === undefined) return 0;
        const room = Math.max(0, left.get(on) ?? 0);
        const taken = Math.min(cents, room);
        left.set(on, room - taken);
        return taken;
    };
    const priced = [...agreedBeside, ...lines];
    return discounts.map((discount) => {
        const times = timesDueInOnePeriod(contractCycle, discount.billingCycle);
        const parts = agreedParts(discount);
        let taken = 0;
        for (const { snapshot, amountNet } of parts) {
            const on = addOnOfPromotion(snapshot, priced) ?? PLAN;
            taken += take(on, times * toCents(amountNet));
        }
        if (parts.length === 0) {
            const { on, amountNet } = derivedPart(discount, lines);
            taken = take(on, times * toCents(amountNet));
        }
        return takingOff(discount, Math.floor(taken / times) / CENTS);
    });
}

/**
 * What a line nobody agreed to takes off, and off which line: one derived from
 * an add-on, off that add-on, where `lines` name it; any other off the plan.
 */
function derivedPart(
    discount: PricedContractLineItem,
    lines: readonly PricedContractLineItem[],
): { on: PricedAs | undefined; amountNet: number } {
    const hold = addOnHoldOf(discount);
    if (hold) {
        const held = lines.find(({ sourceVersionId }) => sourceVersionId === hold.bundleVersionId);
        return { on: held?.sourceKey, amountNet: hold.amountNet };
    }
    const reduction = withdrawalReductionOf(discount);
    if (!reduction) return { on: PLAN, amountNet: -discount.priceNet };
    const { line, key, amountNet } = reduction;
    return { on: line === 'bundle' ? key : PLAN, amountNet };
}

/**
 * What a generated discount line was agreed as: each promotion and the code at
 * their full amounts, which the line's price may be less than.
 */
function agreedParts({
    metadata,
}: PricedContractLineItem): { snapshot: unknown; amountNet: number }[] {
    if (!isRecord(metadata) || metadata.generated !== true) return [];
    const promotions: readonly unknown[] = Array.isArray(metadata.promotionSnapshots)
        ? metadata.promotionSnapshots
        : [];
    return [...promotions, metadata.promoCodeSnapshot]
        .filter(isRecord)
        .map((snapshot) => ({ snapshot, amountNet: numberOr0(snapshot.resolvedAmountNet) }));
}

/** `line` taking `amountNet` off, which its own record of the amount says as well. */
function takingOff(line: PricedContractLineItem, amountNet: number): PricedContractLineItem {
    if (toCents(line.priceNet) === -toCents(amountNet)) return line;
    const priceNet = amountNet === 0 ? 0 : -amountNet;
    if (!isRecord(line.metadata)) return { ...line, priceNet };
    // The gross is recorded on the line with the contract's money.
    const { discountGross: _gross, ...metadata } = line.metadata;
    return { ...line, priceNet, metadata: { ...metadata, discountNet: amountNet } };
}
