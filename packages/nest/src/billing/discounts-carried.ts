// The discounts a contract was concluded with, as the contract that takes its
// place from its first day repeats them beside a plan that may cost less.
//
// An offer is concluded with a discount line that takes no more than what the
// discount is on costs, and with the promotions and the code behind it in full.
// A contract that repeats them is held to the same, so its total never falls
// below zero. What the promotions and the code were agreed at stays on the line
// as it was: the account reads the discount of each period from there, and
// beside a plan that costs enough again it takes all of itself.

import { toCents, type ContractLineItemRecord } from '@saasicat/core';

import {
    timesDueInOnePeriod,
    withoutMoney,
    type PricedContractLineItem,
} from '../subscription-contract/contract-line-item-money.js';
import { isRecord, numberOr0 } from './charges/charge-entries.js';

type Cycle = PricedContractLineItem['billingCycle'];

/** The key of the plan's price beside those of the add-ons, which go by their `sourceKey`. */
const PLAN = Symbol('plan');
type PricedAs = string | typeof PLAN;

const CENTS = 100;

/**
 * `discounts` as a contract in `contractCycle` repeats them beside `lines`: its
 * plan, its add-ons, and a code it takes off the plan before them. A promotion
 * on an add-on `lines` names takes no more than that add-on costs; everything
 * else takes no more than what the discounts before it leave of the plan.
 */
export function discountsBeside(
    discounts: readonly ContractLineItemRecord[],
    lines: readonly PricedContractLineItem[],
    contractCycle: Cycle,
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
    return discounts.map((discount) => {
        const times = timesDueInOnePeriod(contractCycle, discount.billingCycle);
        let onThePlan = -times * toCents(discount.priceNet);
        let taken = 0;
        for (const { addOn, amountNet } of promotionsOnAddOns(discount, left)) {
            const agreed = times * toCents(amountNet);
            onThePlan -= agreed;
            taken += take(addOn, agreed);
        }
        taken += take(PLAN, Math.max(0, onThePlan));
        return takingOff(withoutMoney(discount), Math.floor(taken / times) / CENTS);
    });
}

/** The promotions of `discount` on an add-on among `priced`, each with what it was agreed at. */
function promotionsOnAddOns(
    { metadata }: ContractLineItemRecord,
    priced: ReadonlyMap<PricedAs, number>,
): { addOn: string; amountNet: number }[] {
    const promotions: readonly unknown[] =
        isRecord(metadata) && Array.isArray(metadata.promotionSnapshots)
            ? metadata.promotionSnapshots
            : [];
    return promotions.flatMap((promotion) => {
        if (!isRecord(promotion) || !Array.isArray(promotion.appliesTo)) return [];
        const appliesTo: readonly unknown[] = promotion.appliesTo;
        const addOn = appliesTo.find((key) => typeof key === 'string' && priced.has(key));
        return typeof addOn === 'string'
            ? [{ addOn, amountNet: numberOr0(promotion.resolvedAmountNet) }]
            : [];
    });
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
