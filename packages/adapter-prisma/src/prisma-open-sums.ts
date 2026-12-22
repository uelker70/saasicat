// What of an invoice is still pursued, as the signed sums `owedByInvoice` and
// `stillPursuedOf` in `@saasicat/core` compute it — in SQL, for every raw
// query that asks whether an invoice still owes something: the run that
// collects it, the open items and their totals. The signs are the core's,
// passed as parameters, so the rule is decided there alone. Exact in the
// database's numeric arithmetic. Each piece reads the invoice a query names
// `i` in `subscription_invoices`.
//
// What money can still settle of an invoice is not this: a payment that
// arrives after a write-off settles the invoice as far as its settlements
// leave it owing (`owedBy`), whatever stands written off.

import { REOPENING_SETTLEMENT_KINDS, RESTORING_WRITE_OFF_KINDS } from '@saasicat/core';
import { sql } from './sql-piece.js';

/** The settlement kinds that add back to what an invoice owes, as a parameter of the sum below. */
const REOPENING = [...REOPENING_SETTLEMENT_KINDS];

/** The entry kinds that take back what stands written off, as a parameter of the sum below. */
const RESTORING = [...RESTORING_WRITE_OFF_KINDS];

/**
 * What is still pursued of invoice `i`: its total less what is settled
 * against it, each settlement signed, and less what stands written off of it,
 * each entry signed. Nothing or less where it is paid, written off for all it
 * owes, or brought money beyond what was pursued.
 */
export const PURSUED = sql`(i."totalGross"
    - COALESCE((
          SELECT SUM(CASE WHEN s."kind" = ANY(${REOPENING}) THEN -s."amount" ELSE s."amount" END)
            FROM "subscription_invoice_settlements" s
           WHERE s."invoiceId" = i."id"
      ), 0)
    - COALESCE((
          SELECT SUM(CASE WHEN w."kind" = ANY(${RESTORING}) THEN -w."amount" ELSE w."amount" END)
            FROM "subscription_invoice_write_offs" w
           WHERE w."invoiceId" = i."id"
      ), 0))`;

/** Whether invoice `i` is neither cancelled nor a cancellation invoice: either owes nothing. */
export const NOT_CANCELLED = sql`NOT EXISTS (
    SELECT 1 FROM "subscription_invoice_cancellations" x
     WHERE x."cancelledInvoiceId" = i."id" OR x."cancellationInvoiceId" = i."id"
)`;

/** Whether something of invoice `i` is still pursued: above nothing, and it is not cancelled. */
export const STILL_PURSUED = sql`${PURSUED} > 0 AND ${NOT_CANCELLED}`;
