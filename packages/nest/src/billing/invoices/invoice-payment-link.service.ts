// A payment link mailed for an invoice its deleted tenant left open
// (`SC-ADM-069`): decided and written in the invoice's turn
// (`inTurnOfTheInvoice`), and mailed once that is committed, so no link is
// mailed that a use of it would not find, and no mail server is waited for
// while the invoice is held.
//
// Whoever holds the link can use it (`SC-SEC-021`). Its token is made here, is
// kept as its digest alone, and leaves in one place: the message handed to
// `InvoiceMailPort.tell`. It is in no log line, no audit entry, no recorded
// notice and no answer, and what the mail says of a failure is cleaned of it
// before anything reads it. A link whose mail failed cannot be mailed again,
// then, and no run tries: the operator sends another.
//
// Platform-wide: the invoice is a former customer's, read and written inside
// `RlsBypassPort`.

import { createHash, randomBytes } from 'node:crypto';
import { ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import {
    INVOICE_ERROR_CODES,
    installationZoneOf,
    paymentLinkPeriodOf,
    paymentLinkSendRefusal,
    stillPursuedOf,
    type CalendarDay,
    type InvoiceCollectionRepository,
    type InvoiceMailPort,
    type InvoicePaymentLinkNoticeContent,
    type InvoicePaymentLinkRecord,
    type InvoicePaymentLinkRepository,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriberLedgerRepository,
    type SubscriberPaymentRepository,
    type SubscriptionInvoiceRecord,
    type SubscriptionInvoiceRepository,
    type SubscriptionNoticeRepository,
    type TenantDeletionRecordPort,
    type TransactionRunner,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { codedError } from '../../errors/coded-error.js';
import { SubscriberService } from '../../subscriber/subscriber.service.js';
import { CONTRACT_TRANSACTION_RUNNER_TOKEN } from '../../subscription-contract/subscription-contract.tokens.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from '../charges/subscriber-charge.tokens.js';
import { NoticeSender } from '../notice-sender.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import {
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    TENANT_DELETION_RECORD_PORT_TOKEN,
} from '../tenant-billing.tokens.js';
import { aboutInvoice } from './about-invoice.js';
import {
    INVOICE_COLLECTION_REPOSITORY_TOKEN,
    INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN,
    SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN,
} from './invoice-collection.tokens.js';
import { addressGivenFor } from './invoice-delivery-address.js';
import { INVOICE_MAIL_PORT_TOKEN } from './invoice-document.tokens.js';
import { inTurnOfTheInvoice, type InvoiceInTurn } from './invoice-in-turn.js';
import { withoutMailSecrets } from './mail-failure.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';

/** The audit action the sending of a payment link is recorded under (`SC-ADM-069`). */
export const INVOICE_PAYMENT_LINK_SENT_AUDIT_ACTION = 'SUBSCRIPTION_INVOICE_PAYMENT_LINK_SENT';

/**
 * How long the application may take to hand a link's message on before the
 * operator, who waits for it, is told it did not go out. Shorter than the minute
 * a proxy commonly waits for an answer, so the operator reads the platform's. An
 * answer that comes later is still recorded.
 */
export const PAYMENT_LINK_MAIL_TIMEOUT_MS = 30_000;

/** The bytes of a token: 256 random bits. */
const TOKEN_BYTES = 32;

/** What the sending of a link came to. */
export interface SentPaymentLink {
    invoice: SubscriptionInvoiceRecord;
    link: InvoicePaymentLinkRecord;
    /** The last day it can be used, in the installation's zone. */
    usableThrough: CalendarDay;
    /** Whether the application handed its message on, in the time it was given. */
    delivered: boolean;
}

/** A link written in the invoice's turn, and what its message says. */
interface WrittenLink {
    readonly sent: Omit<SentPaymentLink, 'delivered'>;
    readonly content: InvoicePaymentLinkNoticeContent;
    readonly deliverTo: string;
}

/**
 * The audit entry of a link sent: the invoice by its number and the tenant it
 * was for, the link by its id, until when it can be used, and whether its
 * message was handed on. Neither the link itself nor whom it was mailed to.
 */
export function invoicePaymentLinkAudit(sent: SentPaymentLink): {
    entity: 'SubscriptionInvoice';
    entityId: string;
    action: typeof INVOICE_PAYMENT_LINK_SENT_AUDIT_ACTION;
    changes: {
        tenantId: string;
        number: string;
        linkId: string;
        usableThrough: string;
        delivered: boolean;
    };
} {
    const { invoice, link, usableThrough, delivered } = sent;
    return {
        entity: 'SubscriptionInvoice',
        entityId: invoice.id,
        action: INVOICE_PAYMENT_LINK_SENT_AUDIT_ACTION,
        changes: {
            tenantId: invoice.tenantId,
            number: invoice.number,
            linkId: link.id,
            usableThrough,
            delivered,
        },
    };
}

@Injectable()
export class InvoicePaymentLinkService {
    constructor(
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: Pick<
            SubscriptionInvoiceRepository,
            'findById' | 'holdChain' | 'findCancellation'
        >,
        @Inject(SUBSCRIBER_LEDGER_REPOSITORY_TOKEN)
        private readonly ledger: Pick<SubscriberLedgerRepository, 'holdAccount'>,
        @Inject(SubscriberService)
        private readonly subscribers: Pick<SubscriberService, 'requireById'>,
        @Inject(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN)
        private readonly payments: Pick<SubscriberPaymentRepository, 'owedBy' | 'listWriteOffs'>,
        @Inject(INVOICE_COLLECTION_REPOSITORY_TOKEN)
        private readonly collections: Pick<InvoiceCollectionRepository, 'listByInvoice'>,
        @Inject(INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN)
        private readonly links: Pick<InvoicePaymentLinkRepository, 'recordLink' | 'listPages'>,
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository,
        @Inject(INVOICE_MAIL_PORT_TOKEN)
        private readonly mail: Pick<InvoiceMailPort, 'tell'>,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone' | 'currency' | 'payments'>,
        // The write-off beside it refuses a start without it.
        @Optional()
        @Inject(CONTRACT_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner | null = null,
        // Absent where no tenant is ever deleted, and so none is being.
        @Optional()
        @Inject(TENANT_DELETION_RECORD_PORT_TOKEN)
        private readonly deletions: Pick<
            TenantDeletionRecordPort,
            'findForSubscriber'
        > | null = null,
        // An operator acts across tenants; where row-level security is on,
        // without it the invoice would read as none.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
    ) {}

    /**
     * Mails a new link to pay invoice `invoiceId` by, for `sentBy`, whichever
     * tenant it was for; every earlier link stays as it is. Refused with
     * `SUBSCRIPTION_INVOICE_NOT_FOUND` (404) for no such invoice, and with `409`
     * as `paymentLinkSendRefusal` decides; nothing is written or mailed then.
     *
     * A message the application did not hand on is no error here: the link is
     * written, and answered with `delivered: false`.
     */
    send(invoiceId: string, sentBy: string, now: Date = new Date()): Promise<SentPaymentLink> {
        const address = this.addressOfTheRoute();
        return readAcrossTenants(this.rlsBypass, async () => {
            const token = randomBytes(TOKEN_BYTES).toString('base64url');
            const written = await inTurnOfTheInvoice(
                {
                    invoices: this.invoices,
                    ledger: this.ledger,
                    subscribers: this.subscribers,
                    payments: this.payments,
                    collections: this.collections,
                    deletions: this.deletions,
                },
                this.runner(),
                invoiceId,
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE,
                (turn) => this.write(turn, digestOf(token), sentBy, now),
            );
            const delivered = await this.mailed(written, token, `${address}/${token}`);
            return { ...written.sent, delivered };
        });
    }

    /** Decides on the invoice in `turn` and writes its link, on the turn's transaction. */
    private async write(
        { invoice, chain, subscriber, standing, tx }: InvoiceInTurn,
        tokenHash: string,
        sentBy: string,
        now: Date,
    ): Promise<WrittenLink> {
        const deliverTo =
            (await addressGivenFor(this.invoices, invoice, tx)) ?? subscriber.invoiceEmail;
        const pages = await this.links.listPages(
            chain.invoices.map((each) => each.id),
            tx,
        );
        const refusal = paymentLinkSendRefusal({
            ...standing,
            pages,
            deliverTo,
            accountCurrency: this.settings.currency,
        });
        if (refusal) throw new ConflictException(codedError(refusal.code, refusal.params));
        if (deliverTo === null) {
            throw new Error(`The payment link of ${invoice.number} has nobody to go to.`);
        }
        const { usableThrough, usableUntil } = paymentLinkPeriodOf(
            now,
            installationZoneOf(this.settings),
        );
        const link = await this.links.recordLink(
            { invoiceId: invoice.id, tokenHash, sentAt: now, usableUntil, sentBy },
            tx,
        );
        return {
            sent: { invoice, link, usableThrough },
            content: {
                kind: 'invoice-payment-link',
                ...aboutInvoice(invoice),
                linkId: link.id,
                owed: stillPursuedOf(standing.invoice.owed, standing.writeOffs),
                usableThrough,
            },
            deliverTo,
        };
    }

    /**
     * Has the application mail the link, and says whether it did in time. The
     * message is recorded without `url`, which only the port is handed; what the
     * port says of a failure is cleaned before the sender logs it, and so is an
     * answer that comes after the time.
     */
    private async mailed(
        { content, deliverTo }: WrittenLink,
        token: string,
        url: string,
    ): Promise<boolean> {
        const sender = new NoticeSender<InvoicePaymentLinkNoticeContent>(
            this.notices,
            {
                deliver: async (recorded) => {
                    try {
                        await this.mail.tell({ notice: { ...recorded, url }, to: deliverTo });
                    } catch (error) {
                        throw withoutMailSecrets(error, { token, address: deliverTo });
                    }
                    return { recipients: [deliverTo], channel: 'email' };
                },
            },
            { sentAgainByARun: false },
        );
        const outcome = await sender.tell(content, content.linkId, PAYMENT_LINK_MAIL_TIMEOUT_MS);
        return outcome === 'told';
    }

    /**
     * Where the platform's route for a link is reached, without the token: the
     * configured address as a URL writes it, which the start has checked.
     */
    private addressOfTheRoute(): string {
        const link = this.settings.payments?.invoicePaymentLink;
        if (!link) {
            throw new Error(
                'A payment link needs config/saas.yaml#payments.invoicePaymentLink, which names ' +
                    'the address it is mailed with.',
            );
        }
        return new URL(link.url).href;
    }

    private runner(): TransactionRunner {
        if (!this.transactions) {
            throw new Error('Sending a payment link needs a transaction runner.');
        }
        return this.transactions;
    }
}

/** All that is kept of a token: its SHA-256, lower-case hex. */
function digestOf(token: string): string {
    return createHash('sha256').update(token).digest('hex');
}
