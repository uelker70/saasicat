// The discounts a contract in force hands on, in one written while the
// subscription runs: what the account still takes off, not what they were
// agreed at.

import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    FeatureWithdrawalRepository,
    SubscriberLedgerRepository,
    SubscriptionBundleRecord,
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
import type { ChargePeriod } from './charges/charge-derivation.js';
import type { ContractsAmong } from './contracts-composed-among.js';
import { discountKeysOf, partsByItem, withDiscountsKept } from './charges/discount-terms.js';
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
    /** The discounts it names of its own accord, in the order they come off. */
    readonly added: readonly PricedContractLineItem[];
    /** Whether it continues the contract in force as it begins, or is an agreement of its own. */
    readonly continues: boolean;
    /**
     * The bookings of the subscription as the change the contract is for leaves
     * them, ended ones included. Handed over, because a contract composed
     * before its change is written would find them on record as they were: an
     * add-on on the version it leaves, and a price held for it on none.
     */
    readonly bookings: readonly SubscriptionBundleRecord[];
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
     * `lines` of a contract that continues `contract` from `from` on, line for
     * line but for its discounts. Those are what the account still takes off
     * where `contract` was in force, whether it names them or not, and then the
     * ones `lines` add to it (`inContractComposed`). One replaced from its
     * first day agreed to nothing its successor does not say, so its successor
     * repeats every discount of `lines`, counted from the first period it
     * prices. Read on `tx` where the caller holds one.
     */
    async inSuccessorOf(
        contract: SubscriptionContractRecord,
        lines: readonly PricedContractLineItem[],
        from: Date,
        tx?: TransactionContext,
    ): Promise<readonly PricedContractLineItem[]> {
        const { billingCycle: cycle } = contract.priceSnapshot;
        const discounts = lines.filter(({ kind }) => kind === 'discount');
        if (contract.effectiveFrom < from) {
            const beside = lines.filter(({ kind }) => kind !== 'discount');
            const isRepeated = ({ sourceKey }: PricedContractLineItem) =>
                contract.lineItems.some(
                    (line) => line.kind === 'discount' && line.sourceKey === sourceKey,
                );
            const added = discounts.filter((line) => !isRepeated(line));
            const named = await this.inPlaceOf(
                contract,
                contract.tenantId,
                { beside, added },
                { cycle, from },
                tx,
            );
            return [...beside, ...named.runningOn, ...named.added];
        }
        if (discounts.length === 0) return lines;
        const timeZone = this.contracts.installationZone;
        const written = { cycle, from, timeZone, lines };
        const contracts = await this.contractsBeside(contract, tx);
        const subscription = await this.subscriptions.findForTenant(contract.tenantId, tx);
        const counted = await this.countedAfter(contract, contracts, { written, subscription }, tx);
        return withDiscountsBeside(
            lines,
            contracts.flatMap(({ lineItems }) => lineItems),
            {
                ...written,
                counted,
                ...(await this.ofTheSubscription(subscription, lines, { from, counted }, tx)),
            },
        );
    }

    /**
     * The discounts of a contract of `tenantId` composed anew, in place of the
     * one in force as it begins: those of the agreement it continues that the
     * account still takes off, whichever contract named them last, and then
     * those it adds. The account takes them off in that order, and as much of
     * each in the first period the contract prices, which for the contract of
     * a change made late begins before the contract does (`pricesFrom`). Its
     * bookings are those handed over, not those on record, and the tenant's
     * contracts those of `among`.
     */
    async inContractComposed(
        tenantId: string,
        { continues, ...discounts }: DiscountsComposed,
        {
            cycle,
            from,
            pricesFrom = from,
            among = this.contracts,
        }: Pick<ContractWritten, 'cycle' | 'from'> & {
            readonly pricesFrom?: Date;
            readonly among?: ContractsAmong;
        },
    ): Promise<DiscountsNamed> {
        const replaced = continues ? await among.findActiveByTenantId(tenantId, from) : null;
        return this.inPlaceOf(replaced, tenantId, discounts, { cycle, from: pricesFrom, among });
    }

    /**
     * `inContractComposed` for a contract that takes the place of `replaced`,
     * or of none; without `bookings`, beside those on record.
     */
    private async inPlaceOf(
        replaced: SubscriptionContractRecord | null,
        tenantId: string,
        { beside, added, bookings }: DiscountsInPlace,
        {
            cycle,
            from,
            among,
        }: Pick<ContractWritten, 'cycle' | 'from'> & { readonly among?: ContractsAmong },
        tx?: TransactionContext,
    ): Promise<DiscountsNamed> {
        const timeZone = this.contracts.installationZone;
        const written = { cycle, from, timeZone, lines: beside };
        const contracts = replaced ? await this.contractsBeside(replaced, tx, among) : [];
        const priced = contracts.flatMap(({ lineItems }) => lineItems);
        const isAdded = keyIn(added, [...priced, ...beside]);
        const agreed = (
            replaced ? discountsOfTheAgreement(replaced, contracts, beside) : []
        ).flatMap((one) => {
            const others = withDiscountsKept(one, (key) => !isAdded(key));
            return discountKeysOf(others).length > 0 ? [{ ...one, ...others }] : [];
        });
        if (agreed.length === 0 && added.length === 0) return { runningOn: [], added };
        const subscription = await this.subscriptions.findForTenant(tenantId, tx);
        const counted = replaced
            ? await this.countedAfter(replaced, contracts, { written, subscription }, tx)
            : null;
        const lines = [...agreed.map(({ line }) => line), ...added];
        const contract: ContractPriced = {
            ...written,
            counted,
            ...(await this.ofTheSubscription(subscription, lines, { from, counted, bookings }, tx)),
        };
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
        among: ContractsAmong = this.contracts,
    ): Promise<readonly SubscriptionContractRecord[]> {
        return [contract, ...(await among.list({ tenantId: contract.tenantId }, tx))];
    }

    /** How the account counts what `contract`, one of `contracts`, names in one `written` after it. */
    private async countedAfter(
        contract: SubscriptionContractRecord,
        contracts: readonly SubscriptionContractRecord[],
        {
            written,
            subscription,
        }: { written: ContractWritten; subscription: SubscriptionUsageRecord | null },
        tx?: TransactionContext,
    ): Promise<DiscountsCounted | null> {
        if (!this.ledger) {
            if (subscription?.status === 'TRIAL') return null;
            const trialEndsAt = subscription?.trialEndsAt ?? null;
            return discountsCountedAsAgreed(contract, contracts, trialEndsAt, written);
        }
        const charges = [];
        for (const subscriberId of new Set(contracts.map((one) => one.subscriberId))) {
            charges.push(...(await this.ledger.listBySubscriber(subscriberId, tx)));
        }
        charges.sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
        return discountsCounted(
            contract,
            contracts,
            charges,
            runningPeriodOf(subscription),
            written,
        );
    }

    /** The bookings of `subscription`, ended ones included; none where the installation reads none. */
    private async bookingsOnRecord(
        subscription: SubscriptionUsageRecord | null,
        tx?: TransactionContext,
    ): Promise<readonly SubscriptionBundleRecord[]> {
        if (!subscription?.id || !this.bookings) return [];
        return this.bookings.listBySubscription(subscription.id, tx);
    }

    /**
     * What the prices held and the reductions among `lines` count by beside
     * the durations of discounts (`counted`): the bookings, those on record
     * where none are handed over, and the features withdrawn.
     */
    private async ofTheSubscription(
        subscription: SubscriptionUsageRecord | null,
        lines: readonly PricedContractLineItem[],
        {
            from,
            counted,
            bookings: handedOver,
        }: Pick<DiscountsInPlace, 'bookings'> & { from: Date; counted: DiscountsCounted | null },
        tx?: TransactionContext,
    ): Promise<Pick<ContractPriced, 'bookings' | 'reductions'>> {
        const bookings = handedOver ?? (await this.bookingsOnRecord(subscription, tx));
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

/** The lines of `DiscountsComposed`, and the bookings where they are handed over. */
type DiscountsInPlace = Pick<DiscountsComposed, 'beside' | 'added'> &
    Partial<Pick<DiscountsComposed, 'bookings'>>;

/** Whether a discount is one that `lines` name, by its key; `priced` say what each promotion is on. */
function keyIn(
    lines: readonly PricedContractLineItem[],
    priced: readonly PricedContractLineItem[],
): (key: string) => boolean {
    const keys = new Set(lines.flatMap((line) => discountKeysOf(partsByItem(line, priced))));
    return (key) => keys.has(key);
}

/** The plan's current period, which the account charges; null in a trial, whatever window it names. */
function runningPeriodOf(subscription: SubscriptionUsageRecord | null): ChargePeriod | null {
    if (!subscription || subscription.status === 'TRIAL') return null;
    const { currentPeriodStart: start, currentPeriodEnd: end } = subscription;
    return start && end ? { start, end } : null;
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
