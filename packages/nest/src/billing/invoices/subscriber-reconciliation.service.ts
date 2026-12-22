// What the operator reconciles: the cases the gateway reported and nothing
// matched, on a list of their own and closed with a note, and a tenant's
// invoices with what each still owes beside its open cases (`SC-ADM-039`).
//
// The list is platform-wide, and the operator's routes read it inside
// `RlsBypassPort`, as they read the tenant they are asked about.

import { ConflictException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
    INVOICE_ERROR_CODES,
    adminInvoicePaymentLinkOf,
    adminInvoicePaymentPageOf,
    adminInvoiceWriteOffOf,
    dayInZone,
    installationZoneOf,
    stillPursuedOf,
    type AdminInvoicePaymentLink,
    type AdminInvoicePaymentPage,
    type AdminReconciliationCase,
    type AdminReconciliationCases,
    type AdminSubscriberPayments,
    type InvoicePaymentLinkRepository,
    type PlanCatalogSettings,
    type ReconciliationCaseState,
    type SubscriberPaymentRepository,
    type SubscriberReconciliationCaseRecord,
    type SubscriberRepository,
    type SubscriptionInvoiceRecord,
    type SubscriptionInvoiceRepository,
    writeOffsByInvoice,
} from '@saasicat/core';

import { codedError } from '../../errors/coded-error.js';
import { subscriberNotFound } from '../../subscriber/subscriber.service.js';
import { SUBSCRIBER_REPOSITORY_TOKEN } from '../../subscriber/subscriber.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN } from '../tenant-billing.tokens.js';
import { deliveredPaymentLinks, type PaymentLinkMailRecord } from './delivered-payment-links.js';
import {
    INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN,
    SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN,
} from './invoice-collection.tokens.js';
import { subscriberInvoiceStandingsOf } from './subscriber-invoice-standings.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';

/** How many cases one page of the list holds, and how many open cases a tenant's page shows. */
export const RECONCILIATION_PAGE_SIZE = 50;

/** What closing a case did: the case as it stands, and what it was before. */
export interface ClosedCase {
    case: AdminReconciliationCase;
    record: SubscriberReconciliationCaseRecord;
}

@Injectable()
export class SubscriberReconciliationService {
    constructor(
        @Inject(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN)
        private readonly payments: SubscriberPaymentRepository,
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: SubscriptionInvoiceRepository,
        @Inject(SUBSCRIBER_REPOSITORY_TOKEN)
        private readonly subscribers: SubscriberRepository,
        // The zone the days a refusal and an invoice's standing name are read
        // in; UTC where the file names none, or where a test builds the
        // service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // Without the store of the links none was ever mailed here, and no
        // page opened.
        @Optional()
        @Inject(INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN)
        private readonly links: Pick<
            InvoicePaymentLinkRepository,
            'listLinks' | 'listPages'
        > | null = null,
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: PaymentLinkMailRecord | null = null,
    ) {}

    /** One page of the cases in `state`, the oldest first, after the case `after` names. */
    async cases(state: ReconciliationCaseState, after?: string): Promise<AdminReconciliationCases> {
        const page = await this.payments.listCases(
            { state },
            { limit: RECONCILIATION_PAGE_SIZE + 1, after },
        );
        const shown = page.slice(0, RECONCILIATION_PAGE_SIZE);
        return {
            cases: await this.viewsOf(shown),
            next: page.length > RECONCILIATION_PAGE_SIZE ? (shown.at(-1)?.id ?? null) : null,
        };
    }

    /**
     * Closes an open case with the operator's note. Refused where there is no
     * such case, and where it is closed already — by the operator, or by
     * SaaSiCat because the money came back —; nothing is written then.
     */
    async close(caseId: string, note: string, closedBy: string): Promise<ClosedCase> {
        const closed = await this.payments.closeCase({
            caseId,
            note: note.trim(),
            closedBy,
            at: new Date(),
        });
        if (closed.outcome === 'unknown-case') {
            throw new NotFoundException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIBER_RECONCILIATION_CASE_NOT_FOUND, {
                    caseId,
                }),
            );
        }
        if (closed.outcome === 'already-closed') {
            // Named as the day it was closed on in the installation's zone, as
            // the sentence says "on"; said to be a day, for the page to write.
            const closedOn = closed.case.closedAt
                ? dayInZone(closed.case.closedAt, installationZoneOf(this.settings))
                : '';
            throw new ConflictException({
                ...codedError(INVOICE_ERROR_CODES.SUBSCRIBER_RECONCILIATION_CASE_CLOSED, {
                    caseId,
                    closedAt: closedOn,
                }),
                dayParams: ['closedAt'],
            });
        }
        const [view] = await this.viewsOf([closed.case]);
        if (!view) throw new Error(`The case ${caseId} was closed and cannot be read.`);
        return { case: view, record: closed.case };
    }

    /**
     * The subscriber's invoices, the latest first, each with what it still
     * owes and every entry that wrote off part of it, the payment links mailed
     * for it and the pages opened for it, what it corrects, the cancellation
     * invoice that cancelled it and the replacement that took its place, and
     * where its payment stands; and its cases still open, the oldest first —
     * whichever tenant each was for.
     * Refused where there is no such subscriber.
     */
    async paymentsOf(subscriberId: string): Promise<AdminSubscriberPayments> {
        const subscriber = await this.subscribers.findById(subscriberId);
        if (!subscriber) throw subscriberNotFound(subscriberId);
        const { invoices, standings, writeOffs } = await subscriberInvoiceStandingsOf(
            { invoices: this.invoices, payments: this.payments },
            subscriber.id,
            { now: new Date(), timeZone: installationZoneOf(this.settings) },
        );
        const archived = new Set(
            await this.invoices.listArchivedDocuments(invoices.map((invoice) => invoice.id)),
        );
        const owed = new Map(
            (await this.payments.owedByInvoices(invoices.map((invoice) => invoice.id))).map(
                (each) => [each.invoiceId, each.owed],
            ),
        );
        const entries = writeOffsByInvoice(writeOffs);
        const { links, pages } = await this.paymentLinksOf(invoices);
        const open = await this.payments.listCases(
            { state: 'open', subscriberId: subscriber.id },
            { limit: RECONCILIATION_PAGE_SIZE },
        );
        return {
            invoices: standings.map(({ invoice, standing }) => ({
                id: invoice.id,
                number: invoice.number,
                issuedAt: invoice.issuedAt.toISOString(),
                dueDate: invoice.dueDate,
                totalGross: invoice.totalGross,
                currency: invoice.currency,
                owed: stillPursuedOf(
                    owed.get(invoice.id) ?? invoice.totalGross,
                    entries.get(invoice.id) ?? [],
                ),
                writeOffs: (entries.get(invoice.id) ?? []).map(adminInvoiceWriteOffOf),
                paymentLinks: links.get(invoice.id) ?? [],
                paymentPages: pages.get(invoice.id) ?? [],
                correction: invoice.correction
                    ? { kind: invoice.correction.kind, of: invoice.correction.of }
                    : null,
                ...standing,
                testOperation: invoice.testOperation,
                documentArchived: archived.has(invoice.id),
            })),
            openCases: await this.viewsOf(open),
        };
    }

    /**
     * The links mailed for each of `invoices` and the pages opened for it, by
     * the invoice's id, however many there are read in one query each.
     */
    private async paymentLinksOf(invoices: readonly SubscriptionInvoiceRecord[]): Promise<{
        links: ReadonlyMap<string, AdminInvoicePaymentLink[]>;
        pages: ReadonlyMap<string, AdminInvoicePaymentPage[]>;
    }> {
        const ids = invoices.map((invoice) => invoice.id);
        const links = (await this.links?.listLinks(ids)) ?? [];
        const pages = (await this.links?.listPages(ids)) ?? [];
        const delivered = this.notices
            ? await deliveredPaymentLinks(this.notices, invoices, links)
            : new Set<string>();
        const timeZone = installationZoneOf(this.settings);
        return {
            links: byInvoice(links, (link) =>
                adminInvoicePaymentLinkOf(link, delivered.has(link.id), timeZone),
            ),
            pages: byInvoice(pages, adminInvoicePaymentPageOf),
        };
    }

    /**
     * The cases with whom and what each is about named as the operator knows
     * them. A page is short and its cases few; each subscriber, payment and
     * invoice is read once for it.
     */
    private async viewsOf(
        cases: readonly SubscriberReconciliationCaseRecord[],
    ): Promise<AdminReconciliationCase[]> {
        const subscriberOf = once((id: string) => this.subscribers.findById(id));
        const paymentOf = once((id: string) => this.payments.findPaymentById(id));
        const invoiceOf = once((id: string) => this.invoices.findById(id));
        const views: AdminReconciliationCase[] = [];
        for (const each of cases) {
            const subscriber = await subscriberOf(each.subscriberId);
            const payment = await paymentOf(each.paymentId);
            const invoice = payment ? await invoiceOf(payment.invoiceId) : null;
            views.push({
                id: each.id,
                kind: each.kind,
                amount: each.amount,
                currency: each.currency,
                tenantId: each.tenantId,
                subscriber: {
                    id: each.subscriberId,
                    customerNumber: subscriber?.customerNumber ?? '',
                    legalName: subscriber?.legalName ?? '',
                },
                payment: {
                    ref: payment?.gatewayRef ?? each.paymentId,
                    invoiceNumber: invoice?.number ?? null,
                },
                gatewayAccount: each.gatewayAccount,
                reference: each.gatewayRef,
                recordedAt: each.recordedAt.toISOString(),
                closedAt: each.closedAt?.toISOString() ?? null,
                closedBy: each.closedBy,
                note: each.note,
            });
        }
        return views;
    }
}

/** What `viewOf` makes of each of `records`, by the invoice it is of and in their order. */
function byInvoice<R extends { invoiceId: string }, V>(
    records: readonly R[],
    viewOf: (record: R) => V,
): Map<string, V[]> {
    const views = new Map<string, V[]>();
    for (const record of records) {
        const known = views.get(record.invoiceId);
        if (known) known.push(viewOf(record));
        else views.set(record.invoiceId, [viewOf(record)]);
    }
    return views;
}

/** `read`, asked once per id however often it is called with it. */
function once<T>(read: (id: string) => Promise<T>): (id: string) => Promise<T> {
    const seen = new Map<string, Promise<T>>();
    return (id) => {
        const known = seen.get(id);
        if (known) return known;
        const reading = read(id);
        seen.set(id, reading);
        return reading;
    };
}
