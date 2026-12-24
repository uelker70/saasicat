// The discounts a contract in force hands on, in one written while the
// subscription runs: what the account still takes off, not what they were
// agreed at.

import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    SubscriberLedgerRepository,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionContractRecord,
    SubscriptionUsagePort,
    TransactionContext,
} from '@saasicat/core';

import type { PricedContractLineItem } from '../subscription-contract/contract-line-item-money.js';
import { SubscriptionContractService } from '../subscription-contract/subscription-contract.service.js';
import { discountsCounted } from './charges/running-discounts.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from './charges/subscriber-charge.tokens.js';
import { withDiscountsBeside } from './discounts-carried.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { SUBSCRIPTION_USAGE_PORT_TOKEN } from './tenant-billing.tokens.js';

/** Counts the discounts a contract repeats by what the account of its tenant is charged by. */
@Injectable()
export class DiscountsAsCharged {
    constructor(
        @Inject(SubscriptionContractService)
        private readonly contracts: Pick<SubscriptionContractService, 'list' | 'installationZone'>,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: Pick<SubscriptionUsagePort, 'findForTenant'>,
        // Optional: without a charge journal no discount has begun to run out.
        @Optional()
        @Inject(SUBSCRIBER_LEDGER_REPOSITORY_TOKEN)
        private readonly ledger: Pick<SubscriberLedgerRepository, 'listBySubscriber'> | null = null,
        // Optional: without bookings no add-on is held at a price.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: Pick<
            SubscriptionBundleRepository,
            'listBySubscription'
        > | null = null,
    ) {}

    /**
     * `lines` of a contract that continues `contract` from `from` on, the
     * discounts among them taking off what the account takes off the first
     * period it prices. Without an account, or before it charged a period, they
     * count from `from`. Read on `tx` where the caller holds one.
     */
    async inSuccessorOf(
        contract: SubscriptionContractRecord,
        lines: readonly PricedContractLineItem[],
        from: Date,
        tx?: TransactionContext,
    ): Promise<readonly PricedContractLineItem[]> {
        if (!lines.some((line) => line.kind === 'discount')) return lines;
        const { tenantId, priceSnapshot } = contract;
        const all = [contract, ...(await this.contracts.list({ tenantId }, tx))];
        const written = [];
        for (const subscriberId of new Set(all.map((one) => one.subscriberId))) {
            written.push(...((await this.ledger?.listBySubscriber(subscriberId, tx)) ?? []));
        }
        written.sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
        const priced = {
            cycle: priceSnapshot.billingCycle,
            from,
            timeZone: this.contracts.installationZone,
        };
        return withDiscountsBeside(
            lines,
            all.flatMap(({ lineItems }) => lineItems),
            {
                ...priced,
                counted: discountsCounted(contract, all, written, priced),
                bookings: await this.bookingsOf(tenantId, tx),
            },
        );
    }

    private async bookingsOf(
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<readonly SubscriptionBundleRecord[]> {
        if (!this.bookings) return [];
        const subscription = await this.subscriptions.findForTenant(tenantId, tx);
        return subscription?.id ? this.bookings.listBySubscription(subscription.id, tx) : [];
    }
}
