// Puts the reductions of a feature withdrawal into a subscription's contract.
//
// The announcement writes them at once, into a successor of the contract in
// force: the same contract, line for line, with the reduction lines added and
// the parties kept — what was agreed does not change, a reduction is added to
// it. A contract written afterwards for another reason — a trial converting, a
// booking, a plan change — carries the reductions its agreement records nowhere
// yet, which is how a subscription reached in its trial gets them. And the journal,
// before it charges, writes any the announcement could not, so a reduction is
// charged however late its contract is written.

import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    FeatureWithdrawalRepository,
    FeatureWithdrawnNotice,
    NewContractLineItemData,
    SubscriptionBundleRepository,
    SubscriptionContractRecord,
    SubscriptionEndPort,
    SubscriptionNoticeRepository,
    SubscriptionUsagePort,
} from '@saasicat/core';

import { EntitlementService } from '../entitlement/entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import {
    contractTotalsOf,
    recordComposedLinesMoney,
    withoutMoney,
    type PricedContractLineItem,
} from '../subscription-contract/contract-line-item-money.js';
import {
    SUCCESSOR_ATTEMPTS,
    SubscriptionContractService,
    withComposedLines,
} from '../subscription-contract/subscription-contract.service.js';
import { contractTaxPeriod } from '../tax/tax-treatments.js';
import { agreementAt } from './charges/agreements.js';
import { DiscountsAsCharged } from './discounts-as-charged.js';
import type { ContractPriced } from './discounts-carried.js';
import { withdrawalReductionLines, type WithdrawalTold } from './feature-withdrawal-lines.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import {
    FEATURE_WITHDRAWAL_REPOSITORY_TOKEN,
    SUBSCRIPTION_END_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
} from './tenant-billing.tokens.js';

/** What writing the reductions into the contract in force did. */
export type ReductionsRecorded =
    /** A successor carrying them was written. */
    | 'written'
    /** Nothing to write: no contract in force, no reduction, or every one recorded already. */
    | 'nothing'
    /** The contract in force moved on every attempt; the next caller tries again. */
    | 'moved';

@Injectable()
export class FeatureWithdrawalContractService {
    constructor(
        @Inject(FEATURE_WITHDRAWAL_REPOSITORY_TOKEN)
        private readonly withdrawals: FeatureWithdrawalRepository,
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: SubscriptionUsagePort,
        @Inject(SubscriptionContractService)
        private readonly contracts: SubscriptionContractService,
        @Inject(ENTITLEMENT_SERVICE_TOKEN) private readonly entitlements: EntitlementService,
        @Inject(DiscountsAsCharged) private readonly discounts: DiscountsAsCharged,
        // Optional: without bookings there is no add-on line to reduce.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository | null = null,
        // Optional: without recorded ends only an earlier contract says that a
        // subscription ended.
        @Optional()
        @Inject(SUBSCRIPTION_END_PORT_TOKEN)
        private readonly ends: Pick<SubscriptionEndPort, 'listEndsOfTenant'> | null = null,
    ) {}

    /**
     * The reduction lines a contract of the tenant written with `lines` adds:
     * for each line its subscription was told of with a reduction, that the
     * contract still carries and that no contract of its agreement records
     * yet. The contract runs from `from` on, which says what it is part of.
     * What was concluded after an end is reduced for the withdrawals announced
     * since then: one announced before was shown to whoever concluded.
     */
    async linesFor(
        tenantId: string,
        lines: readonly Pick<
            NewContractLineItemData,
            'kind' | 'sourceKey' | 'sourceVersionId' | 'billingCycle' | 'priceNet'
        >[],
        from: Date,
    ): Promise<PricedContractLineItem[]> {
        const subscription = await this.subscriptions.findForTenant(tenantId);
        if (!subscription?.id) return [];
        const everTold = await this.toldOf(subscription.id);
        if (everTold.length === 0) return [];
        const [contracts, ends] = await Promise.all([
            this.contracts.list({ tenantId }),
            this.ends?.listEndsOfTenant(tenantId) ?? [],
        ]);
        const ended = ends
            .filter(({ subscriptionId }) => subscriptionId === subscription.id)
            .map(({ endsAt }) => endsAt);
        const agreement = agreementAt(contracts, from, ended);
        const { concludedAt } = agreement;
        const told = everTold.filter(
            ({ announcedAt }) => concludedAt === null || announcedAt >= concludedAt,
        );
        const recorded = new Set(
            agreement.contracts.flatMap(({ lineItems }) => lineItems.map((line) => line.sourceKey)),
        );
        const bookingVersions = await this.bookingVersionsOf(subscription.id);
        return withdrawalReductionLines(lines, told, recorded, bookingVersions);
    }

    /**
     * What the reductions among `lines` count by in a contract of the tenant
     * composed anew in the rhythm of `cycle` from `from` on.
     */
    countedIn(
        tenantId: string,
        lines: readonly PricedContractLineItem[],
        written: Pick<ContractPriced, 'cycle' | 'from'>,
    ): Promise<Pick<ContractPriced, 'bookings' | 'reductions'>> {
        return this.discounts.ofReductionsIn(tenantId, lines, written);
    }

    /**
     * Writes the reductions the contract in force at `now` lacks into a
     * successor of it from `now`: a copy of it, line for line, with the
     * reduction lines added and its money recorded at the rate decided for the
     * subscriber now, between the same parties. The reductions and the
     * discounts it repeats take no more together than what they are on costs,
     * and a discount that has run out by then takes nothing.
     */
    async recordReductions(tenantId: string, now: Date): Promise<ReductionsRecorded> {
        for (let attempt = 0; attempt < SUCCESSOR_ATTEMPTS; attempt++) {
            const inForce = await this.contracts.findActiveByTenantId(tenantId, now);
            if (!inForce) return 'nothing';
            const added = await this.linesFor(tenantId, inForce.lineItems, now);
            if (added.length === 0) return 'nothing';
            const successor = await this.successorOf(inForce, added, now);
            const written = await this.contracts.writeSuccessor(
                inForce,
                successor,
                now,
                withComposedLines({
                    keepParties: true,
                    agreement: 'kept',
                }),
            );
            if (written) {
                this.entitlements.invalidateTenant(tenantId);
                return 'written';
            }
        }
        return 'moved';
    }

    /**
     * The withdrawals the subscription was told of, when each was announced, and
     * whether it ever took anything away.
     */
    private async toldOf(
        subscriptionId: string,
    ): Promise<(WithdrawalTold & { readonly announcedAt: Date })[]> {
        const notices = (await this.notices.listForSubscription(subscriptionId))
            .filter((record) => record.kind === 'feature-withdrawn')
            .map((record) => record.content as FeatureWithdrawnNotice);
        if (notices.length === 0) return [];
        const withdrawals = new Map(
            (await this.withdrawals.list()).map((withdrawal) => [withdrawal.id, withdrawal]),
        );
        return notices.flatMap((notice) => {
            const withdrawal = withdrawals.get(notice.withdrawalId);
            if (!withdrawal) return [];
            const everInEffect =
                withdrawal.liftedFrom === null || withdrawal.effectiveFrom < withdrawal.liftedFrom;
            return [{ notice, everInEffect, announcedAt: withdrawal.announcedAt }];
        });
    }

    /** The version each booking of the subscription is on, by booking. */
    private async bookingVersionsOf(subscriptionId: string): Promise<Map<string, string>> {
        if (!this.bookings) return new Map();
        const bookings = await this.bookings.listBySubscription(subscriptionId);
        return new Map(bookings.map((booking) => [booking.id, booking.bundleVersionId]));
    }

    private async successorOf(
        inForce: SubscriptionContractRecord,
        added: readonly PricedContractLineItem[],
        now: Date,
    ) {
        const data = this.contracts.dataOf(inForce);
        const cycle = inForce.priceSnapshot.billingCycle;
        const taxRate =
            (await this.contracts.contractTaxRateFor(
                { tenantId: inForce.tenantId },
                contractTaxPeriod(
                    {
                        effectiveFrom: now,
                        effectiveUntil: inForce.effectiveUntil,
                        billingCycle: cycle,
                    },
                    this.contracts.installationZone,
                ),
            )) ?? inForce.priceSnapshot.vatRate;
        const lineItems = recordComposedLinesMoney(
            await this.discounts.inSuccessorOf(
                inForce,
                [...inForce.lineItems.map(withoutMoney), ...added],
                now,
            ),
            { currency: inForce.priceSnapshot.currency, taxRate },
        );
        return {
            ...data,
            status: 'active' as const,
            effectiveFrom: now,
            lineItems,
            priceSnapshot: {
                ...data.priceSnapshot,
                ...contractTotalsOf(lineItems, cycle),
                vatRate: taxRate,
            },
        };
    }
}
