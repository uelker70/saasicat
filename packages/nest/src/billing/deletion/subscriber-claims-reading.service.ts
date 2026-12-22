import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    installationZoneOf,
    subscriberClaimsOf,
    subscriberShrinkVerdict,
    type PlanCatalogSettings,
    type SubscriberChargeRecord,
    type SubscriberClaim,
    type SubscriberLedgerRepository,
    type SubscriberPaymentRepository,
    type SubscriberRepository,
    type SubscriberShrinkRepository,
    type SubscriberShrinkVerdict,
    type SubscriptionInvoiceRepository,
    type TransactionContext,
} from '@saasicat/core';

import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from '../charges/subscriber-charge.tokens.js';
import { SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN } from '../invoices/invoice-collection.tokens.js';
import { subscriberInvoiceStandingsOf } from '../invoices/subscriber-invoice-standings.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from '../invoices/subscription-invoice.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import {
    SUBSCRIBER_SHRINK_REPOSITORY_TOKEN,
    TENANT_DELETION_SUBSCRIBERS_TOKEN,
} from '../tenant-billing.tokens.js';

/** What is left between a subscriber and the operator, and what follows from it. */
export interface SubscriberClaimsReading {
    /** Whether the subscriber is to be reduced now, and if not, why. */
    verdict: SubscriberShrinkVerdict;
    /** Every claim left, whatever the verdict: a subscriber with a live tenant has them too. */
    claims: SubscriberClaim[];
}

/**
 * Reads what the rule of a subscriber's claims is decided from
 * (`subscriberClaimsOf`), for the run that reduces a subscriber and for the
 * record that shows why it has not been: its charges on no invoice yet, its
 * invoices with their standings, its credits, its payments and their refunds.
 *
 * A store the schema does not adopt holds nothing for any subscriber: without
 * a charge journal there is no charge to invoice, without invoices none owes,
 * without payments none can be reversed or refunded.
 */
@Injectable()
export class SubscriberClaimsReadingService {
    constructor(
        @Inject(TENANT_DELETION_SUBSCRIBERS_TOKEN)
        private readonly subscribers: Pick<SubscriberRepository, 'findById'>,
        @Inject(SUBSCRIBER_SHRINK_REPOSITORY_TOKEN)
        private readonly shrinks: Pick<SubscriberShrinkRepository, 'holdsSomethingToForget'>,
        @Optional()
        @Inject(SUBSCRIBER_LEDGER_REPOSITORY_TOKEN)
        private readonly ledger: Pick<SubscriberLedgerRepository, 'listBySubscriber'> | null = null,
        @Optional()
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: Pick<
            SubscriptionInvoiceRepository,
            'listBySubscriber' | 'listUninvoicedCharges'
        > | null = null,
        @Optional()
        @Inject(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN)
        private readonly payments: Pick<
            SubscriberPaymentRepository,
            | 'listSettlements'
            | 'listCredits'
            | 'listWriteOffs'
            | 'listBySubscriber'
            | 'listRefundsByPayments'
        > | null = null,
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
    ) {}

    /**
     * The claims of the subscriber at `now` and the verdict they lead to, or
     * `null` where there is no such subscriber. Every read runs on `tx` where
     * one is given: the close of a reduction decides in its own transaction
     * whether a claim arose since it began.
     */
    async read(
        subscriberId: string,
        now: Date,
        tx?: TransactionContext,
    ): Promise<SubscriberClaimsReading | null> {
        const subscriber = await this.subscribers.findById(subscriberId, tx);
        if (!subscriber) return null;
        const { standings, credits } =
            this.invoices && this.payments
                ? await subscriberInvoiceStandingsOf(
                      { invoices: this.invoices, payments: this.payments },
                      subscriberId,
                      { now, timeZone: installationZoneOf(this.settings) },
                      tx,
                  )
                : { standings: [], credits: [] };
        const payments = (await this.payments?.listBySubscriber(subscriberId, tx)) ?? [];
        const refunds =
            (await this.payments?.listRefundsByPayments(
                payments.map((payment) => payment.id),
                tx,
            )) ?? [];
        const claims = subscriberClaimsOf({
            uninvoicedCharges: await this.uninvoicedChargesOf(subscriberId, tx),
            invoices: standings,
            credits,
            refunds,
            payments,
            now,
        });
        const verdict = subscriberShrinkVerdict({
            hasLiveTenant: subscriber.tenantId !== null,
            holdsSomething: await this.shrinks.holdsSomethingToForget(subscriberId, tx),
            claims,
        });
        return { verdict, claims };
    }

    /**
     * The subscriber's charges no invoice names yet. The invoices answer that
     * per subscription, so each subscription the subscriber was ever charged
     * under is asked — and of what it answers, only the subscriber's own
     * charges count: a subscription's charges are not all one subscriber's
     * where another one was charged under it. Without invoices no charge is
     * ever named by one, so none is left to wait for.
     */
    private async uninvoicedChargesOf(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        if (!this.ledger || !this.invoices) return [];
        const charged = await this.ledger.listBySubscriber(subscriberId, tx);
        const uninvoiced: SubscriberChargeRecord[] = [];
        for (const subscriptionId of new Set(charged.map((charge) => charge.subscriptionId))) {
            const open = await this.invoices.listUninvoicedCharges(subscriptionId, tx);
            uninvoiced.push(...open.filter((charge) => charge.subscriberId === subscriberId));
        }
        return uninvoiced;
    }
}
