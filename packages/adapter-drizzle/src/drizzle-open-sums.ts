// What of an invoice is still pursued and what a credit still holds, as the
// signed sums `owedByInvoice`, `stillPursuedOf` and `openOfCredit` in
// `@saasicat/core` compute them — in SQL, for the queries that ask whether an
// invoice still owes something or read many at once. The signs are the
// core's, passed as parameters, so the rule is decided there alone. Exact in
// the database's numeric arithmetic.
//
// What money can still settle of an invoice is not what is pursued of it: a
// payment that arrives after a write-off settles the invoice as far as its
// settlements leave it owing, whatever stands written off — `owedBy` reads
// that from the rows, and `owedAfterSettlements` states it here.

import { inArray, sql } from 'drizzle-orm';
import {
    GIVING_BACK_CREDIT_ENTRY_KINDS,
    REOPENING_SETTLEMENT_KINDS,
    RESTORING_WRITE_OFF_KINDS,
} from '@saasicat/core';

import {
    subscriberCreditEntries,
    subscriberCredits,
    subscriptionInvoiceCancellations,
    subscriptionInvoiceSettlements,
    subscriptionInvoiceWriteOffs,
    subscriptionInvoices,
} from './schema.js';

/** What is settled against the invoice a query reads, each settlement signed. */
export const settledOnInvoice = sql`COALESCE((
    SELECT SUM(CASE WHEN ${inArray(subscriptionInvoiceSettlements.kind, [...REOPENING_SETTLEMENT_KINDS])}
                    THEN -${subscriptionInvoiceSettlements.amount}
                    ELSE ${subscriptionInvoiceSettlements.amount} END)
      FROM ${subscriptionInvoiceSettlements}
     WHERE ${subscriptionInvoiceSettlements.invoiceId} = ${subscriptionInvoices.id}
), 0)`;

/** What stands written off of the invoice a query reads, each taking back counted against it. */
const writtenOffOnInvoice = sql`COALESCE((
    SELECT SUM(CASE WHEN ${inArray(subscriptionInvoiceWriteOffs.kind, [...RESTORING_WRITE_OFF_KINDS])}
                    THEN -${subscriptionInvoiceWriteOffs.amount}
                    ELSE ${subscriptionInvoiceWriteOffs.amount} END)
      FROM ${subscriptionInvoiceWriteOffs}
     WHERE ${subscriptionInvoiceWriteOffs.invoiceId} = ${subscriptionInvoices.id}
), 0)`;

/**
 * What the invoice a query reads owes after its settlements — what money can
 * still settle of it —, before what stands written off and before its
 * cancellation is asked about.
 */
const owedAfterSettlements = sql`(${subscriptionInvoices.totalGross} - ${settledOnInvoice})`;

/**
 * What is still pursued of the invoice a query reads: what it owes after its
 * settlements less what stands written off of it, before its cancellation is
 * asked about. Nothing or less where it is paid, written off for all it owes,
 * or brought money beyond what was pursued.
 */
export const owedOnInvoice = sql`(${owedAfterSettlements} - ${writtenOffOnInvoice})`;

/**
 * Whether something of the invoice a query reads is still pursued: what
 * `owedOnInvoice` reads is above nothing, and it is neither cancelled nor a
 * cancellation invoice.
 */
export const stillOwes = sql`${owedOnInvoice} > 0
AND NOT EXISTS (
    SELECT 1 FROM ${subscriptionInvoiceCancellations}
     WHERE ${subscriptionInvoiceCancellations.cancelledInvoiceId} = ${subscriptionInvoices.id}
        OR ${subscriptionInvoiceCancellations.cancellationInvoiceId} = ${subscriptionInvoices.id}
)`;

/** What was paid out of the credit a query reads, an entry that gives back counted against it. */
export const paidOutOfCredit = sql`COALESCE((
    SELECT SUM(CASE WHEN ${inArray(subscriberCreditEntries.kind, [...GIVING_BACK_CREDIT_ENTRY_KINDS])}
                    THEN -${subscriberCreditEntries.amount}
                    ELSE ${subscriberCreditEntries.amount} END)
      FROM ${subscriberCreditEntries}
     WHERE ${subscriberCreditEntries.creditId} = ${subscriberCredits.id}
), 0)`;

/** What the credit a query reads still holds. */
export const openOfCreditSql = sql`(${subscriberCredits.amount} - ${paidOutOfCredit})`;
