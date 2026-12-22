// The payment links mailed for an invoice and the pages it is paid on, in
// memory, as the persistence contract holds both adapters to keep them: of a
// link its token's digest alone, one live page per invoice, each change only
// from the statuses that may lead to it, and a payment never taken back. Each
// method decides in one synchronous step, as the conditional write does.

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

export class MemoryInvoicePaymentPages {
    /** `invoices` is the invoice store's list: a link and a page belong to one of them. */
    constructor(invoices) {
        this.invoices = invoices;
        this.rows = [];
        /** Every link recorded, as its row holds it. */
        this.links = [];
    }

    snapshot() {
        return structuredClone({ rows: this.rows, links: this.links });
    }

    restore(saved) {
        Object.assign(this, saved);
    }

    #change(row, statuses, columns) {
        if (!row || !statuses.includes(row.status)) return false;
        Object.assign(row, columns);
        return true;
    }

    #byId(id) {
        return this.rows.find((row) => row.id === id);
    }

    #mustHold(invoiceId) {
        if (!this.invoices.some((invoice) => invoice.id === invoiceId)) {
            throw new Error(`no invoice ${invoiceId}`);
        }
    }

    async recordLink(link) {
        this.#mustHold(link.invoiceId);
        const row = { id: `link-${this.links.length + 1}`, ...invoicePaymentLinkColumns(link) };
        this.links.push(row);
        return toInvoicePaymentLinkRecord(row);
    }

    async findLinkByTokenHash(tokenHash) {
        const row = this.links.find((each) => each.tokenHash === tokenHash);
        return row ? toInvoicePaymentLinkRecord(row) : null;
    }

    async listLinks(invoiceIds) {
        return this.links
            .filter((row) => invoiceIds.includes(row.invoiceId))
            .sort((a, b) => a.invoiceId.localeCompare(b.invoiceId) || a.sentAt - b.sentAt)
            .map(toInvoicePaymentLinkRecord);
    }

    async openPage(page) {
        this.#mustHold(page.invoiceId);
        const seq = nextPaymentPageSeq(this.rows.filter((row) => row.invoiceId === page.invoiceId));
        if (seq === null) return null;
        const row = { id: `page-${this.rows.length + 1}`, ...invoicePaymentPageColumns(page, seq) };
        this.rows.push(row);
        return toInvoicePaymentPageRecord(row);
    }

    async recordOpened(id, { pageRef, url, payableUntil }) {
        const page = this.#byId(id);
        const other = this.rows.find(
            (row) =>
                row !== page &&
                row.pageRef === pageRef &&
                row.gatewayAccount === page?.gatewayAccount,
        );
        if (other) {
            throw sharedPageRefError(
                { id, pageRef, gatewayAccount: other.gatewayAccount },
                other.id,
            );
        }
        const opened = { status: 'OPEN', pageRef, url, payableUntil };
        return this.#change(page, PAYMENT_PAGE_STATUSES_BEFORE.OPEN, opened);
    }

    async recordFailed(id, at) {
        const failed = { status: 'FAILED', resolvedAt: at };
        return this.#change(this.#byId(id), PAYMENT_PAGE_STATUSES_BEFORE.FAILED, failed);
    }

    async recordAsked(id, lastAskedAt, at) {
        const page = this.#byId(id);
        if (page?.askedAt?.getTime() !== lastAskedAt?.getTime()) return false;
        return this.#change(page, ASKABLE_PAYMENT_PAGE_STATUSES, { askedAt: at });
    }

    async recordGivenUp(id, at) {
        return this.#change(this.#byId(id), ['OPEN'], { status: 'ENDED', resolvedAt: at });
    }

    async resolvePage(id, resolution, at) {
        return this.#change(
            this.#byId(id),
            PAYMENT_PAGE_STATUSES_BEFORE[resolution.status],
            paymentPageResolutionColumns(resolution, at),
        );
    }

    async findPageByKey(attemptKey) {
        const row = this.rows.find((each) => each.attemptKey === attemptKey);
        return row ? toInvoicePaymentPageRecord(row) : null;
    }

    async listUnsettled({ now, openedBefore, askedBefore }, { limit, after = '' }) {
        const notAskedSince = (row) => row.askedAt === null || row.askedAt <= askedBefore;
        return this.rows
            .filter(
                (row) =>
                    (row.status === 'OPENING' && row.openedAt <= openedBefore) ||
                    (row.status === 'OPEN' && row.payableUntil <= now && notAskedSince(row)) ||
                    (row.status === 'PENDING' && notAskedSince(row)),
            )
            .map((row) => row.attemptKey)
            .filter((key) => key > after)
            .sort()
            .slice(0, limit);
    }

    async listPages(invoiceIds) {
        return this.rows
            .filter((row) => invoiceIds.includes(row.invoiceId))
            .sort((a, b) => a.invoiceId.localeCompare(b.invoiceId) || a.seq - b.seq)
            .map(toInvoicePaymentPageRecord);
    }

    async accountsInUse() {
        const live = this.rows.filter((row) => LIVE_PAYMENT_PAGE_STATUSES.includes(row.status));
        return [...new Set(live.map((row) => row.gatewayAccount))].sort();
    }
}
