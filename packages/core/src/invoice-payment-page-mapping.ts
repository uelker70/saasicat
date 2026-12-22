// Canonical row -> record mapping for the gateway pages an invoice is paid on,
// shared by both adapters for the reason `subscription-contract-mapping.ts`
// gives, and which status a page may take after which.
//
// A page says where a person is sent to pay, and whether a payment on it is
// awaited: a row in no shape a page takes stops the read and names itself
// rather than being read as the nearest one.

import { oneOf } from './closed-value.js';
import { columnAmountOf } from './column-amount.js';
import { toDecimalString } from './decimal-string.js';
import {
    invoicePaymentPageKeyOf,
    type InvoicePaymentPageRecord,
    type InvoicePaymentPageResolution,
    type InvoicePaymentPageStatus,
    type NewInvoicePaymentPage,
} from './invoice-payment-page.types.js';
import { toCents } from './money.js';
import type { PaymentMethodType } from './payment-gateway.types.js';
import { PAYMENT_METHOD_TYPES } from './subscriber-payment-method-mapping.js';

const PAGES = 'subscription_invoice_payment_pages';

/** Every status a page can stand in. */
export const INVOICE_PAYMENT_PAGE_STATUSES: readonly InvoicePaymentPageStatus[] = [
    'OPENING',
    'OPEN',
    'PENDING',
    'PAID',
    'ENDED',
    'FAILED',
];

/**
 * The statuses of a page something is still awaited of: its opening, a payment
 * on it, or the payment made. An invoice has one such page at most, which
 * `sql/constraints.postgres.sql` holds as well.
 */
export const LIVE_PAYMENT_PAGE_STATUSES: readonly InvoicePaymentPageStatus[] = [
    'OPENING',
    'OPEN',
    'PENDING',
];

/** The statuses of a page the gateway can be asked about, and has more to say of. */
export const ASKABLE_PAYMENT_PAGE_STATUSES: readonly InvoicePaymentPageStatus[] = [
    'OPEN',
    'PENDING',
];

/**
 * The statuses a page may leave for each. Money that arrives is recorded
 * whatever the page was taken for — it ran out, or its opening was given up —,
 * and nothing takes a page back from `PAID`. A page that ended is not `PENDING`
 * again, since another may have been opened for the invoice meanwhile.
 */
export const PAYMENT_PAGE_STATUSES_BEFORE: Readonly<
    Record<Exclude<InvoicePaymentPageStatus, 'OPENING'>, readonly InvoicePaymentPageStatus[]>
> = {
    OPEN: ['OPENING'],
    FAILED: ['OPENING'],
    PENDING: ['OPENING', 'OPEN'],
    ENDED: ['OPENING', 'OPEN', 'PENDING'],
    PAID: ['OPENING', 'OPEN', 'PENDING', 'ENDED', 'FAILED'],
};

/**
 * A `subscription_invoice_payment_pages` row as either adapter reads it back.
 * `amount` is `unknown` because a Prisma row carries a `Decimal` where a
 * Drizzle row carries a numeric string.
 */
export interface CanonicalInvoicePaymentPageRow {
    id: string;
    invoiceId: string;
    seq: number;
    attemptKey: string;
    gatewayAccount: string;
    provider: string;
    amount: unknown;
    currency: string;
    status: string;
    pageRef: string | null;
    url: string | null;
    payableUntil: Date | null;
    paymentRef: string | null;
    paymentMethodType: string | null;
    openedAt: Date;
    askedAt: Date | null;
    resolvedAt: Date | null;
}

/**
 * The place the next page of an invoice takes among `earlier`, all it has: after
 * its last, from 1; `null` where one of them is live, and no page is opened.
 */
export function nextPaymentPageSeq(
    earlier: readonly { seq: number; status: string }[],
): number | null {
    const live: readonly string[] = LIVE_PAYMENT_PAGE_STATUSES;
    if (earlier.some((page) => live.includes(page.status))) return null;
    return Math.max(0, ...earlier.map((page) => page.seq)) + 1;
}

/**
 * The refusal of a gateway's answer that names `opened` by the reference page
 * `other` of the same account has already: a payment reported on it could not
 * be told apart.
 */
export function sharedPageRefError(
    opened: { id: string; pageRef: string; gatewayAccount: string },
    other: string,
): Error {
    return new Error(
        `The gateway '${opened.gatewayAccount}' answered the opening of payment page ` +
            `${opened.id} with ${opened.pageRef}, which is page ${other}. It has to open a page ` +
            'of its own for every attempt key.',
    );
}

/**
 * The columns `page` is written with as `OPENING`, as the invoice's page `seq`;
 * throws for an amount not above nothing, which nobody can pay.
 */
export function invoicePaymentPageColumns(
    page: NewInvoicePaymentPage,
    seq: number,
): Omit<CanonicalInvoicePaymentPageRow, 'id' | 'amount'> & { amount: string } {
    if (toCents(page.amount) <= 0) {
        throw new RangeError(
            `A page to pay invoice ${page.invoiceId} on needs an amount above nothing, ` +
                `not ${page.amount}.`,
        );
    }
    return {
        invoiceId: page.invoiceId,
        seq,
        attemptKey: invoicePaymentPageKeyOf(page.invoiceId, seq),
        gatewayAccount: page.gatewayAccount,
        provider: page.provider,
        amount: toDecimalString(page.amount),
        currency: page.currency,
        status: 'OPENING',
        pageRef: null,
        url: null,
        payableUntil: null,
        paymentRef: null,
        paymentMethodType: null,
        openedAt: page.at,
        askedAt: null,
        resolvedAt: null,
    };
}

/** The columns `resolution` sets at `at`; `PENDING` leaves the page live, the others settle it. */
export function paymentPageResolutionColumns(
    resolution: InvoicePaymentPageResolution,
    at: Date,
): {
    status: InvoicePaymentPageStatus;
    paymentRef?: string;
    paymentMethodType?: PaymentMethodType | null;
    resolvedAt: Date | null;
} {
    if (resolution.status === 'ENDED') {
        const { status, paymentRef } = resolution;
        const ended = { status, resolvedAt: at };
        return paymentRef === null ? ended : { ...ended, paymentRef };
    }
    const { status, paymentRef, paymentMethodType } = resolution;
    return {
        status,
        paymentRef,
        paymentMethodType,
        resolvedAt: status === 'PENDING' ? null : at,
    };
}

/**
 * The page a row holds, in the shape its status takes, as the table's checks
 * hold it. A row of another shape — written by a later release or by hand —
 * stops the read and names itself: read on, it would send a person nowhere, or
 * leave a payment out.
 */
export function toInvoicePaymentPageRecord(
    row: CanonicalInvoicePaymentPageRow,
): InvoicePaymentPageRecord {
    const where = (column: string) => ({ table: PAGES, column, id: row.id });
    const amount = columnAmountOf(row.amount, where('amount'));
    if (toCents(amount) <= 0) {
        throw new Error(
            `${PAGES} row '${row.id}' holds the amount ${amount}, which is not above nothing.`,
        );
    }
    const base = {
        id: row.id,
        invoiceId: row.invoiceId,
        seq: row.seq,
        attemptKey: row.attemptKey,
        gatewayAccount: row.gatewayAccount,
        provider: row.provider,
        amount,
        currency: row.currency,
        openedAt: row.openedAt,
        askedAt: row.askedAt,
    };
    const status = oneOf(INVOICE_PAYMENT_PAGE_STATUSES, row.status, where('status'));
    const address = addressOf(row);
    const payment = paymentOn(row);
    const { resolvedAt } = row;
    if (resolvedAt === null) {
        if (status === 'OPENING' && address.pageRef === null && payment.paymentRef === null) {
            return { ...base, status, resolvedAt, ...address, ...payment };
        }
        if (status === 'OPEN' && address.pageRef !== null && payment.paymentRef === null) {
            return { ...base, status, resolvedAt, ...address, ...payment };
        }
        if (status === 'PENDING' && payment.paymentRef !== null) {
            return { ...base, status, resolvedAt, ...address, ...payment };
        }
    } else {
        if (status === 'PAID' && payment.paymentRef !== null) {
            return { ...base, status, resolvedAt, ...address, ...payment };
        }
        if (status === 'ENDED') return { ...base, status, resolvedAt, ...address, ...payment };
        if (status === 'FAILED' && address.pageRef === null && payment.paymentRef === null) {
            return { ...base, status, resolvedAt, ...address, ...payment };
        }
    }
    throw new Error(
        `${PAGES} row '${row.id}' is ${status} ${withOrWithout(address.pageRef)} a page at the ` +
            `gateway, ${withOrWithout(payment.paymentRef)} a payment and ` +
            `${withOrWithout(resolvedAt)} the moment it was settled, which no page is.`,
    );
}

/** Where the page is, whole or not at all. */
function addressOf(row: CanonicalInvoicePaymentPageRow) {
    const { pageRef, url, payableUntil } = row;
    if (pageRef !== null && url !== null && payableUntil !== null) {
        return { pageRef, url, payableUntil };
    }
    if (pageRef === null && url === null && payableUntil === null) {
        return { pageRef, url, payableUntil };
    }
    throw new Error(
        `${PAGES} row '${row.id}' names only part of pageRef, url and payableUntil; ` +
            'the gateway answers them together.',
    );
}

/** The payment made on the page, with what it was made with, or neither. */
function paymentOn(row: CanonicalInvoicePaymentPageRow) {
    const { paymentRef } = row;
    const paymentMethodType =
        row.paymentMethodType === null
            ? null
            : oneOf(PAYMENT_METHOD_TYPES, row.paymentMethodType, {
                  table: PAGES,
                  column: 'paymentMethodType',
                  id: row.id,
              });
    if (paymentRef !== null) return { paymentRef, paymentMethodType };
    if (paymentMethodType === null) return { paymentRef, paymentMethodType };
    throw new Error(
        `${PAGES} row '${row.id}' names a paymentMethodType without the payment made with it.`,
    );
}

function withOrWithout(value: unknown): string {
    return value === null ? 'without' : 'with';
}
