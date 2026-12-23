// The discounts a contract in force hands on, in one written while the
// subscription runs: what the account still takes off, not what they were
// agreed at.

import type {
    SubscriberLedgerRepository,
    SubscriptionContractRecord,
    TransactionContext,
} from '@saasicat/core';

import type { PricedContractLineItem } from '../subscription-contract/contract-line-item-money.js';
import type { SubscriptionContractService } from '../subscription-contract/subscription-contract.service.js';
import { discountsCounted } from './charges/running-discounts.js';
import { withDiscountsBeside } from './discounts-carried.js';

/** Where the charges of the account are read; null in an installation that keeps none. */
export type AccountRead = Pick<SubscriberLedgerRepository, 'listBySubscriber'> | null;

/**
 * `lines` of a contract that continues `contract` from `from` on, the discounts
 * among them taking off what the account takes off the first period it prices.
 * Without an account, or before it charged a period, they count from `from`.
 */
export async function withDiscountsAsCharged(
    contracts: Pick<SubscriptionContractService, 'list' | 'installationZone'>,
    account: AccountRead,
    contract: SubscriptionContractRecord,
    lines: readonly PricedContractLineItem[],
    from: Date,
    tx?: TransactionContext,
): Promise<readonly PricedContractLineItem[]> {
    if (!lines.some((line) => line.kind === 'discount')) return lines;
    const { tenantId, priceSnapshot } = contract;
    const all = [contract, ...(await contracts.list({ tenantId }, tx))];
    const written = [];
    for (const subscriberId of new Set(all.map((one) => one.subscriberId))) {
        written.push(...((await account?.listBySubscriber(subscriberId, tx)) ?? []));
    }
    written.sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
    const priced = {
        cycle: priceSnapshot.billingCycle,
        from,
        timeZone: contracts.installationZone,
    };
    return withDiscountsBeside(
        lines,
        all.flatMap(({ lineItems }) => lineItems),
        { ...priced, counted: discountsCounted(contract, all, written, priced) },
    );
}
