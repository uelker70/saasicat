// What money takes back of a write-off (`SC-PRIC-125`). A payment the gateway
// reports for an invoice after part of it was written off, or a reversal the
// gateway gives back, settles the invoice as far as it owes after its
// settlements; what it brings beyond what is still pursued takes back what
// stands written off, never more (`takenBackByMoney`), by an entry of its own
// that names the settlement: the money is not a credit while something of the
// invoice stands written off, and nothing of it is pursued below nothing.
//
// Decided here once, for every store: a payment and a reversal given back take
// back through this service, on the transaction the money is recorded on and in
// the turn of the invoice's chain its recording holds. So the money and the
// entry stand or fall together, and a write-off or another report in the same
// turn reads both.

import { Inject, Injectable } from '@nestjs/common';
import {
    dayInZone,
    installationZoneOf,
    takenBackByMoney,
    type InvoiceSettlementRecord,
    type InvoiceWriteOffRecord,
    type PlanCatalogSettings,
    type ReversalReinstatement,
    type SubscriberPaymentRecord,
    type SubscriberPaymentRepository,
    type SubscriberReversalRecord,
    type SubscriptionInvoiceRecord,
    type SubscriptionInvoiceRepository,
    type TransactionContext,
} from '@saasicat/core';

import { platformJobActor } from '../../admin/admin-audit.service.js';
import { actorTagOf } from '../../core/web-audit.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN } from './invoice-collection.tokens.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';

/** Who writes an entry money took back: the gateway, whose report brought it. */
const WRITTEN_BY = actorTagOf(platformJobActor('payment-gateway'));

/** A write-off money took back, to audit once the money's transaction committed. */
export interface WriteOffTakenBackByMoney {
    invoice: Pick<SubscriptionInvoiceRecord, 'id' | 'number' | 'currency'>;
    entry: Extract<InvoiceWriteOffRecord, { occasion: 'PAID' }>;
}

@Injectable()
export class WriteOffTakingBackService {
    constructor(
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: Pick<SubscriptionInvoiceRepository, 'holdChain'>,
        @Inject(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN)
        private readonly payments: Pick<
            SubscriberPaymentRepository,
            'owedBy' | 'listSettlements' | 'listWriteOffs' | 'recordWriteOffEntry'
        >,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
    ) {}

    /**
     * What `payment`, recorded on `tx` at `at`, takes back of the invoice of
     * its chain it settled: the one it was collected for, or the replacement
     * that stands where that one was cancelled meanwhile.
     */
    async takeBackWhatAPaymentBrought(
        payment: SubscriberPaymentRecord,
        at: Date,
        tx: TransactionContext,
    ): Promise<WriteOffTakenBackByMoney[]> {
        const invoices = await this.chainsOf([payment.invoiceId], tx);
        const settlements = await this.payments.listSettlements(
            invoices.map((invoice) => invoice.id),
            tx,
        );
        return this.takeBackWhatMoneyBrought(
            invoices,
            settlements.filter((each) => each.kind === 'PAYMENT' && each.payment.id === payment.id),
            at,
            tx,
        );
    }

    /**
     * What the gateway giving back `reversal` at `at`, recorded on `tx`,
     * takes back of each invoice `reinstatement` settled again.
     */
    async takeBackWhatAGivingBackBrought(
        reversal: SubscriberReversalRecord,
        reinstatement: ReversalReinstatement,
        at: Date,
        tx: TransactionContext,
    ): Promise<WriteOffTakenBackByMoney[]> {
        const settledAgain = [...new Set(reinstatement.invoices.map((part) => part.invoiceId))];
        if (settledAgain.length === 0) return [];
        const invoices = await this.chainsOf(settledAgain, tx);
        const settlements = await this.payments.listSettlements(settledAgain, tx);
        return this.takeBackWhatMoneyBrought(
            invoices,
            settlements.filter(
                (each) =>
                    each.kind === 'REINSTATEMENT' &&
                    each.reversal?.id === reversal.id &&
                    each.recordedAt.getTime() === at.getTime(),
            ),
            at,
            tx,
        );
    }

    /**
     * The seam every recording of money ends in: of each invoice a settlement
     * among `settlements` just settled, what stands written off is taken back
     * as far as the invoice now owes less than stands written off, the entry
     * naming that settlement. A settlement that took back already takes
     * nothing back again.
     */
    private async takeBackWhatMoneyBrought(
        invoices: readonly SubscriptionInvoiceRecord[],
        settlements: readonly InvoiceSettlementRecord[],
        at: Date,
        tx: TransactionContext,
    ): Promise<WriteOffTakenBackByMoney[]> {
        const takenBack: WriteOffTakenBackByMoney[] = [];
        for (const settlement of settlements) {
            const invoice = invoices.find((each) => each.id === settlement.invoiceId);
            const owed = await this.payments.owedBy(settlement.invoiceId, tx);
            if (!invoice || owed === null) {
                throw new Error(
                    `Invoice ${settlement.invoiceId}, which settlement ${settlement.id} settles, ` +
                        'does not exist.',
                );
            }
            const amount = takenBackByMoney(
                owed,
                await this.payments.listWriteOffs([invoice.id], tx),
            );
            if (amount === null) continue;
            const entry = await this.payments.recordWriteOffEntry(
                {
                    kind: 'TAKEN_BACK',
                    reason: null,
                    occasion: 'PAID',
                    joinId: null,
                    settlementId: settlement.id,
                    invoiceId: invoice.id,
                    amount,
                    day: dayInZone(at, installationZoneOf(this.settings)),
                    recordedBy: WRITTEN_BY,
                    recordedAt: at,
                },
                tx,
            );
            if (entry?.occasion === 'PAID') takenBack.push({ invoice, entry });
        }
        return takenBack;
    }

    /** Every invoice of the chains of `invoiceIds`, whose turn the money's recording holds on `tx`. */
    private async chainsOf(
        invoiceIds: readonly string[],
        tx: TransactionContext,
    ): Promise<SubscriptionInvoiceRecord[]> {
        const invoices: SubscriptionInvoiceRecord[] = [];
        for (const invoiceId of invoiceIds) {
            const chain = await this.invoices.holdChain(invoiceId, tx);
            if (!chain) throw new Error(`Invoice ${invoiceId} does not exist.`);
            for (const invoice of chain.invoices) {
                if (!invoices.some((each) => each.id === invoice.id)) invoices.push(invoice);
            }
        }
        return invoices;
    }
}
