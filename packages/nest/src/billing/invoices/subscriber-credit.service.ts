// A subscriber's credits as the operator reads them, and the payout the
// operator records against one where the gateway can no longer refund it — the
// payment past the gateway's own refund period, or the account at the provider
// refunding no more (`SC-PRIC-083`, `SC-PRIC-084`). SaaSiCat pays nothing out
// itself: a payout is recorded once it left, with the reference the operator's
// bank statement names, and never beyond what the credit still owes.

import {
    BadRequestException,
    ConflictException,
    Inject,
    Injectable,
    NotFoundException,
    Optional,
} from '@nestjs/common';
import {
    INVOICE_ERROR_CODES,
    SUBSCRIBER_ERROR_CODES,
    dayInZone,
    type AdminSubscriberCredit,
    type AdminSubscriberCreditEntry,
    type AdminSubscriberCredits,
    type AdminSubscriberPayout,
    type PlanCatalogSettings,
    type SubscriberCreditStanding,
    type SubscriberPaymentRepository,
    type SubscriberRepository,
    type SubscriptionInvoiceRepository,
} from '@saasicat/core';

import { codedError } from '../../errors/coded-error.js';
import { SubscriberService, subscriberNotFound } from '../../subscriber/subscriber.service.js';
import { SUBSCRIBER_REPOSITORY_TOKEN } from '../../subscriber/subscriber.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN } from './invoice-collection.tokens.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';

/** What recording a payout did: the entry it wrote, and the credits as they stand after it. */
export interface RecordedPayout {
    entry: AdminSubscriberCreditEntry;
    credits: AdminSubscriberCredits;
    /** The tenant the subscriber was live for when it was recorded, or `null` where it had none. */
    tenantId: string | null;
}

@Injectable()
export class SubscriberCreditService {
    constructor(
        @Inject(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN)
        private readonly payments: SubscriberPaymentRepository,
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: SubscriptionInvoiceRepository,
        @Inject(SUBSCRIBER_REPOSITORY_TOKEN)
        private readonly subscribers: SubscriberRepository,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: PlanCatalogSettings,
        // Where the installation keeps joins, the subscriber a record belongs
        // to now; without it no subscriber was ever joined.
        @Optional()
        @Inject(SubscriberService)
        private readonly joined: Pick<SubscriberService, 'currentIdOf'> | null = null,
    ) {}

    /** The subscriber's credits, the oldest first; refused where there is no such subscriber. */
    async creditsOf(subscriberId: string): Promise<AdminSubscriberCredits> {
        const subscriber = await this.subscribers.findById(subscriberId);
        if (!subscriber) throw subscriberNotFound(subscriberId);
        return this.viewOf(await this.payments.listCredits(subscriber.id));
    }

    /**
     * Records a payout the operator made against one credit of the
     * subscriber. Refused where the credit is another subscriber's — the
     * record reaches only its own —, where the day it left is still to come in
     * the installation's zone, and where it exceeds what the credit still
     * owes; nothing is written then. Where the subscriber was joined into
     * another — before the record was read, or while the payout waited for
     * the credit —, the credit is the other one's by then, and the payout is
     * refused as every change of a subscriber joined is (`SUBSCRIBER_JOINED`):
     * the operator records it from the record of the subscriber the customer
     * now stands under.
     */
    async payOut(
        subscriberId: string,
        creditId: string,
        payout: AdminSubscriberPayout,
        recordedBy: string,
        now: Date = new Date(),
    ): Promise<RecordedPayout> {
        const subscriber = await this.subscribers.findById(subscriberId);
        if (!subscriber) throw creditNotFound(creditId);
        const own = await this.payments.listCredits(subscriber.id);
        const credit = own.find((standing) => standing.credit.id === creditId)?.credit;
        if (!credit) {
            // A join moves every credit, so a subscriber joined holds none.
            if (await this.wasJoined(subscriber.id)) throw subscriberJoined(subscriber);
            throw creditNotFound(creditId);
        }
        const today = dayInZone(now, this.zone());
        if (payout.paidOn > today) {
            throw new BadRequestException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIBER_PAYOUT_NOT_MADE_YET, {
                    paidOn: payout.paidOn,
                    today,
                }),
            );
        }
        const recorded = await this.payments.recordPayout({
            creditId,
            subscriberId: subscriber.id,
            amount: payout.amount,
            reference: payout.reference.trim(),
            paidOn: payout.paidOn,
            note: payout.note?.trim() || null,
            recordedBy,
            at: now,
        });
        if (recorded.outcome === 'unknown-credit') throw creditNotFound(creditId);
        // The credit was this subscriber's when it was read above, and only a
        // join gives a credit to another subscriber.
        if (recorded.outcome === 'another-subscriber') throw subscriberJoined(subscriber);
        if (recorded.outcome === 'exceeds-open') {
            throw new ConflictException(
                codedError(
                    INVOICE_ERROR_CODES.SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT,
                    { creditId, open: recorded.open, currency: credit.currency },
                    ['open'],
                ),
            );
        }
        return {
            entry: entryViewOf(recorded.entry),
            credits: await this.viewOf(await this.payments.listCredits(subscriber.id)),
            tenantId: subscriber.tenantId,
        };
    }

    /** Whether the subscriber was joined into another (`SC-ADM-027`). */
    private async wasJoined(subscriberId: string): Promise<boolean> {
        if (!this.joined) return false;
        return (await this.joined.currentIdOf(subscriberId)) !== subscriberId;
    }

    /** The credits with where each comes from named as the operator knows it: by invoice number. */
    private async viewOf(standings: SubscriberCreditStanding[]): Promise<AdminSubscriberCredits> {
        const numbers = new Map<string, string | null>();
        const numberOf = async (invoiceId: string): Promise<string | null> => {
            if (!numbers.has(invoiceId)) {
                numbers.set(invoiceId, (await this.invoices.findById(invoiceId))?.number ?? null);
            }
            return numbers.get(invoiceId) ?? null;
        };
        const credits: AdminSubscriberCredit[] = [];
        for (const { credit, entries, open } of standings) {
            const { origin } = credit;
            let shown: AdminSubscriberCredit['origin'];
            if (origin.kind === 'invoice') {
                shown = { kind: 'invoice', invoiceNumber: await numberOf(origin.invoiceId) };
            } else if (origin.kind === 'payment') {
                const payment = await this.payments.findPaymentById(origin.paymentId);
                shown = {
                    kind: 'payment',
                    paymentRef: payment?.gatewayRef ?? origin.paymentId,
                    invoiceNumber: payment ? await numberOf(payment.invoiceId) : null,
                };
            } else if (origin.kind === 'cancellation') {
                const payment = await this.payments.findPaymentById(origin.paymentId);
                const cancellation = await this.invoices.findCancellationById(
                    origin.cancellationId,
                );
                shown = {
                    kind: 'cancellation',
                    paymentRef: payment?.gatewayRef ?? origin.paymentId,
                    invoiceNumber: cancellation
                        ? await numberOf(cancellation.cancelledInvoiceId)
                        : null,
                };
            } else {
                const reversal = await this.payments.findReversalById(origin.reversalId);
                const payment = reversal
                    ? await this.payments.findPaymentById(reversal.paymentId)
                    : null;
                shown = {
                    kind: 'reversal',
                    reversalRef: reversal?.gatewayRef ?? origin.reversalId,
                    invoiceNumber: payment ? await numberOf(payment.invoiceId) : null,
                };
            }
            credits.push({
                id: credit.id,
                amount: credit.amount,
                currency: credit.currency,
                origin: shown,
                createdAt: credit.createdAt.toISOString(),
                open,
                entries: entries.map(entryViewOf),
            });
        }
        return { credits, timeZone: this.zone() };
    }

    /** The installation's time zone, which invoicing requires to start. */
    private zone(): string {
        const zone = this.settings.timeZone;
        if (!zone) {
            throw new Error('Invoicing runs without a time zone, which its start refuses.');
        }
        return zone;
    }
}

function entryViewOf(
    entry: SubscriberCreditStanding['entries'][number],
): AdminSubscriberCreditEntry {
    return {
        kind: entry.kind,
        amount: entry.amount,
        reference: entry.reference,
        paidOn: entry.paidOn,
        note: entry.note,
        recordedAt: entry.recordedAt.toISOString(),
    };
}

/** A payout refused as every change of a subscriber joined into another is. */
function subscriberJoined(subscriber: { customerNumber: string }): ConflictException {
    return new ConflictException(
        codedError(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOINED, {
            customerNumber: subscriber.customerNumber,
        }),
    );
}

function creditNotFound(creditId: string): NotFoundException {
    return new NotFoundException(
        codedError(INVOICE_ERROR_CODES.SUBSCRIBER_CREDIT_NOT_FOUND, { creditId }),
    );
}
