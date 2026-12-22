import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, gt, inArray, isNull, lte, ne, or } from 'drizzle-orm';
import type {
    InvoicePaymentLinkRecord,
    InvoicePaymentLinkRepository,
    InvoicePaymentPageRecord,
    InvoicePaymentPageResolution,
    InvoicePaymentPageStatus,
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
import { DRIZZLE_DB_TOKEN, resolveDb, type DrizzleClient } from './client.js';
import {
    subscriptionInvoicePaymentLinks as links,
    subscriptionInvoicePaymentPages as pages,
    subscriptionInvoices,
} from './schema.js';

/** Page `id`, where it stands in one of `statuses`. */
const standingIn = (id: string, statuses: readonly InvoicePaymentPageStatus[]) =>
    and(eq(pages.id, id), inArray(pages.status, [...statuses]));

/**
 * `InvoicePaymentLinkRepository` against `subscription_invoice_payment_links`
 * and `subscription_invoice_payment_pages`.
 *
 * Every write of a page but its first is one conditional `UPDATE` of its own
 * row, naming the statuses it may leave, so of two writers one wins and the
 * other is told; none takes the turn of the invoice's chain.
 */
@Injectable()
export class DrizzleInvoicePaymentLinkRepository implements InvoicePaymentLinkRepository {
    constructor(@Inject(DRIZZLE_DB_TOKEN) private readonly db: DrizzleClient) {}

    async recordLink(
        link: NewInvoicePaymentLink,
        tx: TransactionContext,
    ): Promise<InvoicePaymentLinkRecord> {
        const row = { id: randomUUID(), ...invoicePaymentLinkColumns(link) };
        await resolveDb(this.db, tx).insert(links).values(row);
        return toInvoicePaymentLinkRecord(row);
    }

    async findLinkByTokenHash(
        tokenHash: string,
        tx?: TransactionContext,
    ): Promise<InvoicePaymentLinkRecord | null> {
        const [row] = await resolveDb(this.db, tx)
            .select()
            .from(links)
            .where(eq(links.tokenHash, tokenHash));
        return row ? toInvoicePaymentLinkRecord(row) : null;
    }

    async listLinks(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<InvoicePaymentLinkRecord[]> {
        if (invoiceIds.length === 0) return [];
        const rows = await resolveDb(this.db, tx)
            .select()
            .from(links)
            .where(inArray(links.invoiceId, [...invoiceIds]))
            .orderBy(asc(links.invoiceId), asc(links.sentAt), asc(links.id));
        return rows.map(toInvoicePaymentLinkRecord);
    }

    async openPage(
        page: NewInvoicePaymentPage,
        tx: TransactionContext,
    ): Promise<InvoicePaymentPageRecord | null> {
        const db = resolveDb(this.db, tx);
        const { invoiceId } = page;
        const [invoice] = await db
            .select({ id: subscriptionInvoices.id })
            .from(subscriptionInvoices)
            .where(eq(subscriptionInvoices.id, invoiceId));
        if (!invoice) throw new Error(`Invoice ${invoiceId} does not exist.`);
        const earlier = await db
            .select({ seq: pages.seq, status: pages.status })
            .from(pages)
            .where(eq(pages.invoiceId, invoiceId));
        const seq = nextPaymentPageSeq(earlier);
        if (seq === null) return null;
        // Without a target, so any of the unique indexes turns a page opened
        // meanwhile into no row rather than an error that would end the
        // caller's transaction.
        const [row] = await db
            .insert(pages)
            .values({ id: randomUUID(), ...invoicePaymentPageColumns(page, seq) })
            .onConflictDoNothing()
            .returning();
        return row ? toInvoicePaymentPageRecord(row) : null;
    }

    async recordOpened(
        id: string,
        opened: OpenedInvoicePaymentPage,
        tx?: TransactionContext,
    ): Promise<boolean> {
        const db = resolveDb(this.db, tx);
        const { pageRef, url, payableUntil } = opened;
        const [page] = await db
            .select({ gatewayAccount: pages.gatewayAccount })
            .from(pages)
            .where(eq(pages.id, id));
        if (!page) return false;
        const { gatewayAccount } = page;
        const [other] = await db
            .select({ id: pages.id })
            .from(pages)
            .where(
                and(
                    eq(pages.gatewayAccount, gatewayAccount),
                    eq(pages.pageRef, pageRef),
                    ne(pages.id, id),
                ),
            );
        if (other) throw sharedPageRefError({ id, pageRef, gatewayAccount }, other.id);
        const written = await db
            .update(pages)
            .set({ status: 'OPEN', pageRef, url, payableUntil })
            .where(standingIn(id, PAYMENT_PAGE_STATUSES_BEFORE.OPEN))
            .returning({ id: pages.id });
        return written.length === 1;
    }

    async recordFailed(id: string, at: Date, tx?: TransactionContext): Promise<boolean> {
        const written = await resolveDb(this.db, tx)
            .update(pages)
            .set({ status: 'FAILED', resolvedAt: at })
            .where(standingIn(id, PAYMENT_PAGE_STATUSES_BEFORE.FAILED))
            .returning({ id: pages.id });
        return written.length === 1;
    }

    async recordAsked(
        id: string,
        lastAskedAt: Date | null,
        at: Date,
        tx?: TransactionContext,
    ): Promise<boolean> {
        const written = await resolveDb(this.db, tx)
            .update(pages)
            .set({ askedAt: at })
            .where(
                and(
                    standingIn(id, ASKABLE_PAYMENT_PAGE_STATUSES),
                    lastAskedAt === null ? isNull(pages.askedAt) : eq(pages.askedAt, lastAskedAt),
                ),
            )
            .returning({ id: pages.id });
        return written.length === 1;
    }

    async recordGivenUp(id: string, at: Date, tx?: TransactionContext): Promise<boolean> {
        const written = await resolveDb(this.db, tx)
            .update(pages)
            .set({ status: 'ENDED', resolvedAt: at })
            .where(standingIn(id, ['OPEN']))
            .returning({ id: pages.id });
        return written.length === 1;
    }

    async resolvePage(
        id: string,
        resolution: InvoicePaymentPageResolution,
        at: Date,
        tx: TransactionContext,
    ): Promise<boolean> {
        const written = await resolveDb(this.db, tx)
            .update(pages)
            .set(paymentPageResolutionColumns(resolution, at))
            .where(standingIn(id, PAYMENT_PAGE_STATUSES_BEFORE[resolution.status]))
            .returning({ id: pages.id });
        return written.length === 1;
    }

    async findPageByKey(
        attemptKey: string,
        tx?: TransactionContext,
    ): Promise<InvoicePaymentPageRecord | null> {
        const [row] = await resolveDb(this.db, tx)
            .select()
            .from(pages)
            .where(eq(pages.attemptKey, attemptKey));
        return row ? toInvoicePaymentPageRecord(row) : null;
    }

    async listUnsettled(
        due: { now: Date; openedBefore: Date; askedBefore: Date },
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]> {
        const notAskedSince = or(isNull(pages.askedAt), lte(pages.askedAt, due.askedBefore));
        const rows = await resolveDb(this.db, tx)
            .select({ attemptKey: pages.attemptKey })
            .from(pages)
            .where(
                and(
                    gt(pages.attemptKey, page.after ?? ''),
                    or(
                        and(eq(pages.status, 'OPENING'), lte(pages.openedAt, due.openedBefore)),
                        and(
                            eq(pages.status, 'OPEN'),
                            lte(pages.payableUntil, due.now),
                            notAskedSince,
                        ),
                        and(eq(pages.status, 'PENDING'), notAskedSince),
                    ),
                ),
            )
            .orderBy(asc(pages.attemptKey))
            .limit(page.limit);
        return rows.map((row) => row.attemptKey);
    }

    async listPages(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<InvoicePaymentPageRecord[]> {
        if (invoiceIds.length === 0) return [];
        const rows = await resolveDb(this.db, tx)
            .select()
            .from(pages)
            .where(inArray(pages.invoiceId, [...invoiceIds]))
            .orderBy(asc(pages.invoiceId), asc(pages.seq));
        return rows.map(toInvoicePaymentPageRecord);
    }

    async accountsInUse(tx?: TransactionContext): Promise<string[]> {
        const rows = await resolveDb(this.db, tx)
            .selectDistinct({ gatewayAccount: pages.gatewayAccount })
            .from(pages)
            .where(inArray(pages.status, [...LIVE_PAYMENT_PAGE_STATUSES]))
            .orderBy(asc(pages.gatewayAccount));
        return rows.map((row) => row.gatewayAccount);
    }
}
