import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type {
    CanonicalInvoicePaymentLinkRow,
    CanonicalInvoicePaymentPageRow,
    InvoicePaymentLinkRecord,
    InvoicePaymentLinkRepository,
    InvoicePaymentPageRecord,
    InvoicePaymentPageResolution,
    NewInvoicePaymentLink,
    NewInvoicePaymentPage,
    OpenedInvoicePaymentPage,
    TransactionContext,
} from '@saasicat/core';
import {
    ASKABLE_PAYMENT_PAGE_STATUSES,
    LIVE_PAYMENT_PAGE_STATUSES,
    PAYMENT_PAGE_STATUSES_BEFORE,
    invoicePaymentLinkColumns,
    invoicePaymentPageColumns,
    nextPaymentPageSeq,
    paymentPageResolutionColumns,
    sharedPageRefError,
    toInvoicePaymentLinkRecord,
    toInvoicePaymentPageRecord,
} from '@saasicat/core';
import { PRISMA_CLIENT_TOKEN, type PrismaModelDelegateLike } from './prisma-client-token.js';

/** Narrow view of the client and of a transaction client, which carry the same delegates. */
interface PaymentLinkPrisma {
    subscriptionInvoice: PrismaModelDelegateLike<{ id: string }>;
    subscriptionInvoicePaymentPage: PrismaModelDelegateLike<CanonicalInvoicePaymentPageRow>;
    subscriptionInvoicePaymentLink: PrismaModelDelegateLike<CanonicalInvoicePaymentLinkRow>;
}

/** The root client, as far as this repository asks for it. */
interface PaymentLinkRepositoryClient {
    subscriptionInvoice: unknown;
    subscriptionInvoicePaymentPage: unknown;
    subscriptionInvoicePaymentLink: unknown;
}

/**
 * `InvoicePaymentLinkRepository` against `subscription_invoice_payment_links`
 * and `subscription_invoice_payment_pages`.
 *
 * Every write of a page but its first is one conditional `UPDATE` of its own
 * row, naming the statuses it may leave, so of two writers one wins and the
 * other is told; none takes the turn of the invoice's chain.
 */
@Injectable()
export class PrismaInvoicePaymentLinkRepository implements InvoicePaymentLinkRepository {
    constructor(
        @Inject(PRISMA_CLIENT_TOKEN) private readonly prisma: PaymentLinkRepositoryClient,
    ) {}

    private db(tx?: TransactionContext): PaymentLinkPrisma {
        // SAFETY: the root client and every transaction client it hands out
        // carry these delegates wherever fragment 24 is adopted; the
        // generated-client test compiles this adapter against a client
        // generated from the fragments.
        return (tx ?? this.prisma) as PaymentLinkPrisma;
    }

    async recordLink(
        link: NewInvoicePaymentLink,
        tx: TransactionContext,
    ): Promise<InvoicePaymentLinkRecord> {
        const row = await this.db(tx).subscriptionInvoicePaymentLink.create({
            data: { id: randomUUID(), ...invoicePaymentLinkColumns(link) },
        });
        return toInvoicePaymentLinkRecord(row);
    }

    async findLinkByTokenHash(
        tokenHash: string,
        tx?: TransactionContext,
    ): Promise<InvoicePaymentLinkRecord | null> {
        const row = await this.db(tx).subscriptionInvoicePaymentLink.findUnique({
            where: { tokenHash },
        });
        return row ? toInvoicePaymentLinkRecord(row) : null;
    }

    async listLinks(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<InvoicePaymentLinkRecord[]> {
        if (invoiceIds.length === 0) return [];
        const rows = await this.db(tx).subscriptionInvoicePaymentLink.findMany({
            where: { invoiceId: { in: [...invoiceIds] } },
            orderBy: [{ invoiceId: 'asc' }, { sentAt: 'asc' }, { id: 'asc' }],
        });
        return rows.map(toInvoicePaymentLinkRecord);
    }

    async openPage(
        page: NewInvoicePaymentPage,
        tx: TransactionContext,
    ): Promise<InvoicePaymentPageRecord | null> {
        const db = this.db(tx);
        const { invoiceId } = page;
        const invoice = await db.subscriptionInvoice.findUnique({
            where: { id: invoiceId },
            select: { id: true },
        });
        if (!invoice) throw new Error(`Invoice ${invoiceId} does not exist.`);
        const earlier = await db.subscriptionInvoicePaymentPage.findMany({
            where: { invoiceId },
            select: { seq: true, status: true },
        });
        const seq = nextPaymentPageSeq(earlier);
        if (seq === null) return null;
        // `ON CONFLICT DO NOTHING` without a target, so any of the unique
        // indexes turns a page opened meanwhile into no row rather than an
        // error that would end the caller's transaction.
        const [row] = await db.subscriptionInvoicePaymentPage.createManyAndReturn({
            data: [{ id: randomUUID(), ...invoicePaymentPageColumns(page, seq) }],
            skipDuplicates: true,
        });
        return row ? toInvoicePaymentPageRecord(row) : null;
    }

    async recordOpened(
        id: string,
        opened: OpenedInvoicePaymentPage,
        tx?: TransactionContext,
    ): Promise<boolean> {
        const { pageRef, url, payableUntil } = opened;
        const pages = this.db(tx).subscriptionInvoicePaymentPage;
        const page = await pages.findUnique({ where: { id }, select: { gatewayAccount: true } });
        if (!page) return false;
        const { gatewayAccount } = page;
        const other = await pages.findFirst({
            where: { gatewayAccount, pageRef, id: { not: id } },
            select: { id: true },
        });
        if (other) throw sharedPageRefError({ id, pageRef, gatewayAccount }, other.id);
        const { count } = await pages.updateMany({
            where: { id, status: { in: [...PAYMENT_PAGE_STATUSES_BEFORE.OPEN] } },
            data: { status: 'OPEN', pageRef, url, payableUntil },
        });
        return count === 1;
    }

    async recordFailed(id: string, at: Date, tx?: TransactionContext): Promise<boolean> {
        const { count } = await this.db(tx).subscriptionInvoicePaymentPage.updateMany({
            where: { id, status: { in: [...PAYMENT_PAGE_STATUSES_BEFORE.FAILED] } },
            data: { status: 'FAILED', resolvedAt: at },
        });
        return count === 1;
    }

    async recordAsked(
        id: string,
        lastAskedAt: Date | null,
        at: Date,
        tx?: TransactionContext,
    ): Promise<boolean> {
        const { count } = await this.db(tx).subscriptionInvoicePaymentPage.updateMany({
            where: {
                id,
                askedAt: lastAskedAt,
                status: { in: [...ASKABLE_PAYMENT_PAGE_STATUSES] },
            },
            data: { askedAt: at },
        });
        return count === 1;
    }

    async recordGivenUp(id: string, at: Date, tx?: TransactionContext): Promise<boolean> {
        const { count } = await this.db(tx).subscriptionInvoicePaymentPage.updateMany({
            where: { id, status: 'OPEN' },
            data: { status: 'ENDED', resolvedAt: at },
        });
        return count === 1;
    }

    async resolvePage(
        id: string,
        resolution: InvoicePaymentPageResolution,
        at: Date,
        tx: TransactionContext,
    ): Promise<boolean> {
        const { count } = await this.db(tx).subscriptionInvoicePaymentPage.updateMany({
            where: {
                id,
                status: { in: [...PAYMENT_PAGE_STATUSES_BEFORE[resolution.status]] },
            },
            data: paymentPageResolutionColumns(resolution, at),
        });
        return count === 1;
    }

    async findPageByKey(
        attemptKey: string,
        tx?: TransactionContext,
    ): Promise<InvoicePaymentPageRecord | null> {
        const row = await this.db(tx).subscriptionInvoicePaymentPage.findUnique({
            where: { attemptKey },
        });
        return row ? toInvoicePaymentPageRecord(row) : null;
    }

    async listUnsettled(
        due: { now: Date; openedBefore: Date; askedBefore: Date },
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]> {
        const notAskedSince = [{ askedAt: null }, { askedAt: { lte: due.askedBefore } }];
        const rows = await this.db(tx).subscriptionInvoicePaymentPage.findMany({
            where: {
                attemptKey: { gt: page.after ?? '' },
                OR: [
                    { status: 'OPENING', openedAt: { lte: due.openedBefore } },
                    { status: 'OPEN', payableUntil: { lte: due.now }, OR: notAskedSince },
                    { status: 'PENDING', OR: notAskedSince },
                ],
            },
            select: { attemptKey: true },
            orderBy: { attemptKey: 'asc' },
            take: page.limit,
        });
        return rows.map((row) => row.attemptKey);
    }

    async listPages(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<InvoicePaymentPageRecord[]> {
        if (invoiceIds.length === 0) return [];
        const rows = await this.db(tx).subscriptionInvoicePaymentPage.findMany({
            where: { invoiceId: { in: [...invoiceIds] } },
            orderBy: [{ invoiceId: 'asc' }, { seq: 'asc' }],
        });
        return rows.map(toInvoicePaymentPageRecord);
    }

    async accountsInUse(tx?: TransactionContext): Promise<string[]> {
        const rows = await this.db(tx).subscriptionInvoicePaymentPage.findMany({
            where: { status: { in: [...LIVE_PAYMENT_PAGE_STATUSES] } },
            select: { gatewayAccount: true },
            distinct: ['gatewayAccount'],
            orderBy: { gatewayAccount: 'asc' },
        });
        return rows.map((row) => row.gatewayAccount);
    }
}
