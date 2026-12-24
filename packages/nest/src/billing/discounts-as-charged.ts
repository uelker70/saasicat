// The discounts a contract in force hands on, in one written while the
// subscription runs: what the account still takes off, not what they were
// agreed at.

import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    FeatureWithdrawalRepository,
    SubscriberLedgerRepository,
    SubscriptionBundleRepository,
    SubscriptionContractRecord,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TransactionContext,
} from '@saasicat/core';

import type { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import type { PricedContractLineItem } from '../subscription-contract/contract-line-item-money.js';
import { SubscriptionContractService } from '../subscription-contract/subscription-contract.service.js';
import {
    discountsCounted,
    type DiscountsCounted,
    type Rhythm,
} from './charges/running-discounts.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from './charges/subscriber-charge.tokens.js';
import { lineGrantsOf, withdrawalDaysOf } from './charges/withdrawal-days.js';
import { opensAt, withDiscountsBeside, type ContractPriced } from './discounts-carried.js';
import { withdrawalReductionOf } from './feature-withdrawal-lines.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    FEATURE_WITHDRAWAL_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
} from './tenant-billing.tokens.js';

/** A contract as its discounts are counted in it: its rhythm, and when it begins. */
interface ContractWritten {
    readonly cycle: Rhythm;
    readonly from: Date;
}

/** Counts the discounts a contract repeats by what the account of its tenant is charged by. */
@Injectable()
export class DiscountsAsCharged {
    constructor(
        @Inject(SubscriptionContractService)
        private readonly contracts: Pick<
            SubscriptionContractService,
            'list' | 'findActiveByTenantId' | 'installationZone'
        >,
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
        // Optional: where no feature is withdrawn, nothing is reduced.
        @Optional()
        @Inject(FEATURE_WITHDRAWAL_REPOSITORY_TOKEN)
        private readonly withdrawals: Pick<FeatureWithdrawalRepository, 'list'> | null = null,
        // Whether a line grants a withdrawn feature through a `replaces` chain.
        @Optional()
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: Pick<EntitlementService, 'withReplacements'> | null = null,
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
        const written = { cycle: contract.priceSnapshot.billingCycle, from };
        const { counted, contracts } = await this.countedAfter(contract, written, tx);
        return withDiscountsBeside(
            lines,
            contracts.flatMap(({ lineItems }) => lineItems),
            {
                ...written,
                timeZone: this.contracts.installationZone,
                counted,
                ...(await this.ofTheSubscription(contract.tenantId, lines, { from, counted }, tx)),
            },
        );
    }

    /**
     * What the reductions among `lines` count by in a contract of `tenantId`
     * composed anew, in place of the one in force as it begins: for the first
     * period it prices, as the account takes them off there.
     */
    async ofReductionsIn(
        tenantId: string,
        lines: readonly PricedContractLineItem[],
        written: ContractWritten,
    ): Promise<Pick<ContractPriced, 'bookings' | 'reductions'>> {
        if (!lines.some(withdrawalReductionOf)) return {};
        const replaced = await this.contracts.findActiveByTenantId(tenantId, written.from);
        const { counted } = replaced
            ? await this.countedAfter(replaced, written)
            : { counted: null };
        return this.ofTheSubscription(tenantId, lines, { from: written.from, counted });
    }

    /** How the account counts what `contract` names in one `written` after it, and the contracts read for that. */
    private async countedAfter(
        contract: SubscriptionContractRecord,
        written: ContractWritten,
        tx?: TransactionContext,
    ): Promise<{
        counted: DiscountsCounted | null;
        contracts: readonly SubscriptionContractRecord[];
    }> {
        const { tenantId } = contract;
        const contracts = [contract, ...(await this.contracts.list({ tenantId }, tx))];
        const charges = [];
        for (const subscriberId of new Set(contracts.map((one) => one.subscriberId))) {
            charges.push(...((await this.ledger?.listBySubscriber(subscriberId, tx)) ?? []));
        }
        charges.sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
        const counted = discountsCounted(contract, contracts, charges, {
            ...written,
            timeZone: this.contracts.installationZone,
        });
        return { counted, contracts };
    }

    /**
     * What the prices held and the reductions among `lines` count by beside
     * the durations of discounts (`counted`): the bookings, and the features
     * withdrawn.
     */
    private async ofTheSubscription(
        tenantId: string,
        lines: readonly PricedContractLineItem[],
        { from, counted }: { from: Date; counted: DiscountsCounted | null },
        tx?: TransactionContext,
    ): Promise<Pick<ContractPriced, 'bookings' | 'reductions'>> {
        const subscription = await this.subscriptions.findForTenant(tenantId, tx);
        const bookings = subscription?.id
            ? ((await this.bookings?.listBySubscription(subscription.id, tx)) ?? [])
            : [];
        if (!this.withdrawals || !lines.some(withdrawalReductionOf)) return { bookings };
        const { installationZone } = this.contracts;
        return {
            bookings,
            reductions: {
                opens: counted ?? opensAt(paidFrom(subscription, from), installationZone),
                withdrawals: (await this.withdrawals.list(tx)).map(withdrawalDaysOf),
                lineGrants: lineGrantsOf(this.entitlements),
            },
        };
    }
}

/**
 * From when a subscription nothing was charged for pays under a contract that
 * begins at `from`: its first period, or the end of its trial, where that is
 * still ahead.
 */
function paidFrom(subscription: SubscriptionUsageRecord | null, from: Date): Date {
    const paid =
        subscription?.status === 'TRIAL'
            ? subscription.trialEndsAt
            : subscription?.currentPeriodStart;
    return paid && paid > from ? paid : from;
}
