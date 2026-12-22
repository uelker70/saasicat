// What the payment repository and its reversals and cases share: the narrow
// view of the client over the eight tables of fragment 24, and the reads and
// writes each of them takes its turn with.

import { randomUUID } from 'node:crypto';
import type {
    CanonicalInvoiceSettlementRow,
    CanonicalInvoiceWriteOffRow,
    CanonicalReconciliationCaseRow,
    CanonicalSubscriberCreditEntryRow,
    CanonicalSubscriberCreditRow,
    CanonicalSubscriberPaymentRow,
    CanonicalSubscriberRefundRow,
    CanonicalSubscriberReversalRow,
    SubscriberCreditRecord,
} from '@saasicat/core';
import {
    columnAmountOf,
    openOfCredit,
    owedByInvoice,
    settledAmountOf,
    toDecimalString,
    toSubscriberCreditEntryRecord,
    toSubscriberCreditRecord,
} from '@saasicat/core';
import type { PrismaModelDelegateLike } from './prisma-client-token.js';
import { type ChainPrisma, correctedStateOf, lockChainOf } from './prisma-invoice-chain.js';

/** A settlement as the turn reads it: what it is, for which invoice and payment, and how much. */
export interface SettlementRow extends CanonicalInvoiceSettlementRow {
    invoiceId: string;
    paymentId: string;
    reversalId: string | null;
    cancellationId: string | null;
    recordedAt: Date;
}

/** Narrow view of the client and of a transaction client, which carry the same delegates. */
export interface PaymentPrisma {
    subscriberPayment: PrismaModelDelegateLike<CanonicalSubscriberPaymentRow>;
    subscriptionInvoiceSettlement: PrismaModelDelegateLike<SettlementRow>;
    subscriberCredit: PrismaModelDelegateLike<CanonicalSubscriberCreditRow>;
    subscriberCreditEntry: PrismaModelDelegateLike<CanonicalSubscriberCreditEntryRow>;
    subscriberRefund: PrismaModelDelegateLike<CanonicalSubscriberRefundRow>;
    subscriberReversal: PrismaModelDelegateLike<CanonicalSubscriberReversalRow>;
    subscriberReconciliationCase: PrismaModelDelegateLike<CanonicalReconciliationCaseRow>;
    subscriptionInvoiceWriteOff: PrismaModelDelegateLike<CanonicalInvoiceWriteOffRow>;
    subscriptionInvoice: PrismaModelDelegateLike<LockedInvoice>;
    subscriptionInvoiceCancellation: ChainPrisma['subscriptionInvoiceCancellation'];
    $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

/** What the turn reads of an invoice. */
export interface LockedInvoice {
    id: string;
    subscriberId: string;
    tenantId: string;
    totalGross: unknown;
    currency: string;
    chainId: string;
}

/**
 * Takes the turn of the invoice's chain and reads what a payment against it
 * needs; throws where it does not exist.
 */
export async function lockInvoice(db: PaymentPrisma, invoiceId: string): Promise<LockedInvoice> {
    await lockChainOf(db, invoiceId);
    const row = await readInvoice(db, invoiceId);
    if (!row) throw new Error(`Invoice ${invoiceId} does not exist.`);
    return row;
}

export function readInvoice(db: PaymentPrisma, invoiceId: string): Promise<LockedInvoice | null> {
    return db.subscriptionInvoice.findUnique({
        where: { id: invoiceId },
        select: {
            id: true,
            subscriberId: true,
            tenantId: true,
            totalGross: true,
            currency: true,
            chainId: true,
        },
    });
}

export function grossOf(invoice: LockedInvoice): number {
    return columnAmountOf(invoice.totalGross, {
        table: 'subscription_invoices',
        column: 'totalGross',
        id: invoice.id,
    });
}

/**
 * What `invoice` owes after every settlement against it: nothing where it is
 * cancelled or is a cancellation invoice (`owedByInvoice`).
 */
export async function owedOf(db: PaymentPrisma, invoice: LockedInvoice): Promise<number> {
    const settled = await db.subscriptionInvoiceSettlement.findMany({
        where: { invoiceId: invoice.id },
        select: { id: true, kind: true, amount: true },
    });
    return owedByInvoice(
        grossOf(invoice),
        settled.map(settledAmountOf),
        await correctedStateOf(db, invoice.id),
    );
}

/** The part of a client what several invoices owe is read with. */
export type OwedPrisma = Pick<
    PaymentPrisma,
    'subscriptionInvoice' | 'subscriptionInvoiceSettlement' | 'subscriptionInvoiceCancellation'
>;

/**
 * What each of `invoiceIds` owes after every settlement against it, in one
 * read of each table: nothing where it is cancelled or is a cancellation
 * invoice (`owedByInvoice`). An id that names no invoice is left out.
 */
export async function owedByInvoicesIn(
    db: OwedPrisma,
    invoiceIds: readonly string[],
): Promise<{ invoiceId: string; owed: number }[]> {
    if (invoiceIds.length === 0) return [];
    const invoices = await db.subscriptionInvoice.findMany({
        where: { id: { in: [...invoiceIds] } },
        select: {
            id: true,
            subscriberId: true,
            tenantId: true,
            totalGross: true,
            currency: true,
            chainId: true,
        },
    });
    const settled = await db.subscriptionInvoiceSettlement.findMany({
        where: { invoiceId: { in: [...invoiceIds] } },
        select: { id: true, invoiceId: true, kind: true, amount: true },
    });
    const corrections = await db.subscriptionInvoiceCancellation.findMany({
        where: {
            OR: [
                { cancelledInvoiceId: { in: [...invoiceIds] } },
                { cancellationInvoiceId: { in: [...invoiceIds] } },
            ],
        },
        select: { cancelledInvoiceId: true, cancellationInvoiceId: true },
    });
    const cancelled = new Set(corrections.map((row) => row.cancelledInvoiceId));
    const cancellations = new Set(corrections.map((row) => row.cancellationInvoiceId));
    return invoices.map((invoice) => ({
        invoiceId: invoice.id,
        owed: owedByInvoice(
            grossOf(invoice),
            settled.filter((row) => row.invoiceId === invoice.id).map(settledAmountOf),
            {
                cancelled: cancelled.has(invoice.id),
                isCancellation: cancellations.has(invoice.id),
            },
        ),
    }));
}

/** Holds every credit of the subscriber, in one order, before anything of them is read. */
export async function holdCredits(db: PaymentPrisma, subscriberId: string): Promise<void> {
    await db.$queryRaw`
        SELECT "id" FROM "subscriber_credits"
         WHERE "subscriberId" = ${subscriberId}
         ORDER BY "id"
           FOR UPDATE`;
}

/** What the credit `creditId` still owes. */
export async function openOf(db: PaymentPrisma, creditId: string): Promise<number> {
    const row = await db.subscriberCredit.findUnique({ where: { id: creditId } });
    if (!row) throw new Error(`Credit ${creditId} does not exist.`);
    const credit = toSubscriberCreditRecord(row);
    const entries = await db.subscriberCreditEntry.findMany({ where: { creditId } });
    return openOfCredit(credit.amount, entries.map(toSubscriberCreditEntryRecord));
}

/** Where a credit comes from, as its columns name it. */
export type CreditOriginColumns =
    | { originPaymentId: string }
    | { originInvoiceId: string }
    | { originReversalId: string }
    | { originPaymentId: string; originCancellationId: string };

/**
 * Writes a credit for the subscriber `invoice` names. One from a payment or an
 * invoice is written once for its origin, which the database holds; one from a
 * reversal is written once per give-back, which its reversal's turn holds.
 */
export async function createCredit(
    db: PaymentPrisma,
    invoice: Pick<LockedInvoice, 'subscriberId' | 'tenantId' | 'currency'>,
    amount: number,
    origin: CreditOriginColumns,
    at: Date,
): Promise<SubscriberCreditRecord | null> {
    const [row] = await db.subscriberCredit.createManyAndReturn({
        data: [
            {
                id: randomUUID(),
                subscriberId: invoice.subscriberId,
                tenantId: invoice.tenantId,
                amount: toDecimalString(amount),
                currency: invoice.currency,
                originPaymentId: 'originPaymentId' in origin ? origin.originPaymentId : null,
                originInvoiceId: 'originInvoiceId' in origin ? origin.originInvoiceId : null,
                originReversalId: 'originReversalId' in origin ? origin.originReversalId : null,
                originCancellationId:
                    'originCancellationId' in origin ? origin.originCancellationId : null,
                createdAt: at,
            },
        ],
        skipDuplicates: true,
    });
    return row ? toSubscriberCreditRecord(row) : null;
}
