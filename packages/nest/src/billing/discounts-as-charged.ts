// The discounts a contract in force hands on, in one written while the
// subscription runs: what the account still takes off, not what they were
// agreed at.

import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    ContractLineItemRecord,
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
    discountsCountedAsAgreed,
    discountsOfTheAgreement,
    type ContractWritten,
    type DiscountsCounted,
} from './charges/running-discounts.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from './charges/subscriber-charge.tokens.js';
import { lineGrantsOf, withdrawalDaysOf } from './charges/withdrawal-days.js';
import {
    discountsBeside,
    discountsRunningOn,
    opensAt,
    withDiscountsBeside,
    type ContractPriced,
} from './discounts-carried.js';
import { withdrawalReductionOf } from './feature-withdrawal-lines.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    FEATURE_WITHDRAWAL_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
} from './tenant-billing.tokens.js';

/** The lines a contract composed anew has its discounts beside, and those it adds itself. */
export interface DiscountsComposed {
    /** Its plan and its add-ons. */
    readonly beside: readonly PricedContractLineItem[];
    /** The discounts no contract of the agreement names yet, in the order they come off. */
    readonly added: readonly PricedContractLineItem[];
    /** The lines the added ones were agreed beside, where that was another contract. */
    readonly agreedBeside: readonly ContractLineItemRecord[];
    /** Whether it continues the contract in force as it begins, or is an agreement of its own. */
    readonly continues: boolean;
}

/** The discounts of a contract composed anew, as it names them. */
export interface DiscountsNamed {
    /** Those that run on, agreed in a contract before it. */
    readonly runningOn: readonly PricedContractLineItem[];
    readonly added: readonly PricedContractLineItem[];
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
        // Optional: without a charge journal a discount counts from the
        // contract it was agreed in.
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
     * period it prices. Before it charged one they count from `from`, and
     * where no account is kept from the contract they were agreed in. Read on
     * `tx` where the caller holds one.
     */
    async inSuccessorOf(
        contract: SubscriptionContractRecord,
        lines: readonly PricedContractLineItem[],
        from: Date,
        tx?: TransactionContext,
    ): Promise<readonly PricedContractLineItem[]> {
        if (!lines.some((line) => line.kind === 'discount')) return lines;
        const timeZone = this.contracts.installationZone;
        const { billingCycle: cycle } = contract.priceSnapshot;
        const written = { cycle, from, timeZone, lines };
        const contracts = await this.contractsBeside(contract, tx);
        const counted = await this.countedAfter(contract, contracts, written, tx);
        return withDiscountsBeside(
            lines,
            contracts.flatMap(({ lineItems }) => lineItems),
            {
                ...written,
                counted,
                ...(await this.ofTheSubscription(contract.tenantId, lines, { from, counted }, tx)),
            },
        );
    }

    /**
     * The discounts of a contract of `tenantId` composed anew, in place of the
     * one in force as it begins: those of the agreement it continues that the
     * account still takes off, whichever contract named them last, and then
     * those it adds. The account takes them off in that order, and as much of
     * each in the first period the contract prices.
     */
    async inContractComposed(
        tenantId: string,
        { beside, added, agreedBeside, continues }: DiscountsComposed,
        { cycle, from }: Pick<ContractWritten, 'cycle' | 'from'>,
    ): Promise<DiscountsNamed> {
        const timeZone = this.contracts.installationZone;
        const written = { cycle, from, timeZone, lines: beside };
        const replaced = continues
            ? await this.contracts.findActiveByTenantId(tenantId, from)
            : null;
        const contracts = replaced ? await this.contractsBeside(replaced) : [];
        const agreed = replaced ? discountsOfTheAgreement(replaced, contracts, beside) : [];
        if (agreed.length === 0 && added.length === 0) return { runningOn: [], added };
        const counted = replaced ? await this.countedAfter(replaced, contracts, written) : null;
        const lines = [...agreed.map(({ line }) => line), ...added];
        const contract: ContractPriced = {
            ...written,
            counted,
            ...(await this.ofTheSubscription(tenantId, lines, { from, counted })),
        };
        const priced = [...agreedBeside, ...contracts.flatMap(({ lineItems }) => lineItems)];
        const runningOn = discountsRunningOn(agreed, beside, priced, contract);
        const named = discountsBeside([...runningOn, ...added], beside, priced, contract);
        return {
            runningOn: named.slice(0, runningOn.length),
            added: named.slice(runningOn.length),
        };
    }

    /** `contract`, and then every contract of its tenant. */
    private async contractsBeside(
        contract: SubscriptionContractRecord,
        tx?: TransactionContext,
    ): Promise<readonly SubscriptionContractRecord[]> {
        return [contract, ...(await this.contracts.list({ tenantId: contract.tenantId }, tx))];
    }

    /** How the account counts what `contract`, one of `contracts`, names in one `written` after it. */
    private async countedAfter(
        contract: SubscriptionContractRecord,
        contracts: readonly SubscriptionContractRecord[],
        written: ContractWritten,
        tx?: TransactionContext,
    ): Promise<DiscountsCounted | null> {
        if (!this.ledger) return discountsCountedAsAgreed(contract, contracts, written);
        const charges = [];
        for (const subscriberId of new Set(contracts.map((one) => one.subscriberId))) {
            charges.push(...(await this.ledger.listBySubscriber(subscriberId, tx)));
        }
        charges.sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
        return discountsCounted(contract, contracts, charges, written);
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
