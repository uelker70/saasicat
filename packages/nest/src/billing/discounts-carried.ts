// The discounts a contract was concluded with, as one written after it repeats
// them: beside a plan that may cost less, or without an add-on that went.
//
// An offer is concluded with a discount line that takes no more than what the
// discount is on costs, and with the promotions and the code behind it in full.
// A contract that repeats them is held to the same, so its total never falls
// below zero. What the promotions and the code were agreed at stays on the line
// as it was: the account reads the discount of each period from there, and
// beside a plan that costs enough again it takes all of itself.

import { toCents } from '@saasicat/core';

import {
    timesDueInOnePeriod,
    type PricedContractLineItem,
} from '../subscription-contract/contract-line-item-money.js';
import { isRecord, numberOr0 } from './charges/charge-entries.js';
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

/**
 * `discounts` as a contract in `contractCycle` repeats them beside `lines`: its
 * plan, its add-ons, and a code it takes off the plan before them. A promotion
 * on an add-on takes no more than that add-on costs, and nothing where `lines`
 * no longer name it; everything else takes no more than what the discounts
 * before it leave of the plan. The two are told apart by the lines the discounts
 * were agreed beside, and then by `lines` (`addOnOfPromotion`).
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
    const take = (on: PricedAs, cents: number): number => {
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
        // One nothing says more about than its amount.
        if (parts.length === 0) taken = take(PLAN, -times * toCents(discount.priceNet));
        return takingOff(discount, Math.floor(taken / times) / CENTS);
    });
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
