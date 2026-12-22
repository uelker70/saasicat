// What of an invoice is no longer pursued, and what is pursued again: entries
// against the invoice, only ever added (`SC-PRIC-125`). A write-off leaves the
// invoice as it was issued — the claim stands in law, the operator only stops
// collecting it — and is taken back by an entry of its own, never by changing
// the first: what was written off on a day stays readable as it was recorded,
// and an export of an earlier moment reads the same rows it read then.
//
// An entry names no subscriber: its subscriber is the invoice's, so a join that
// moves the invoice moves its entries with it.

import { INVOICE_CANCELLATION_REASON_MAX_LENGTH } from './subscription-invoice.types.js';
import type { CalendarDay } from './zoned-day.js';

/**
 * What an entry does: `WRITE_OFF` stops pursuing part of what the invoice
 * owes, `TAKEN_BACK` pursues part of what was written off again.
 */
export type InvoiceWriteOffKind = 'WRITE_OFF' | 'TAKEN_BACK';

export const INVOICE_WRITE_OFF_KINDS: readonly InvoiceWriteOffKind[] = ['WRITE_OFF', 'TAKEN_BACK'];

/**
 * The entries that add back to what an invoice is pursued for rather than
 * take off it; an adapter that sums entries in SQL passes it as a parameter,
 * so the sign is decided here alone.
 */
export const RESTORING_WRITE_OFF_KINDS: readonly InvoiceWriteOffKind[] = ['TAKEN_BACK'];

/**
 * Why a write-off was taken back: the subscriber has a live tenant again by a
 * join (`JOINED`), or the gateway brought money for the invoice beyond what it
 * still owed (`PAID`).
 */
export type InvoiceWriteOffOccasion = 'JOINED' | 'PAID';

export const INVOICE_WRITE_OFF_OCCASIONS: readonly InvoiceWriteOffOccasion[] = ['JOINED', 'PAID'];

/**
 * What an entry is written for, in the one shape each kind takes: a write-off
 * with the operator's reason; a taking back with its occasion and what caused
 * it — the join, kept as a trace, or the settlement whose money went beyond
 * what the invoice still owed.
 */
export type InvoiceWriteOffCause =
    | {
          kind: 'WRITE_OFF';
          reason: string;
          occasion: null;
          joinId: null;
          settlementId: null;
      }
    | {
          kind: 'TAKEN_BACK';
          reason: null;
          occasion: 'JOINED';
          joinId: string;
          settlementId: null;
      }
    | {
          kind: 'TAKEN_BACK';
          reason: null;
          occasion: 'PAID';
          joinId: null;
          settlementId: string;
      };

/** An entry as it is written. */
export type NewInvoiceWriteOff = InvoiceWriteOffCause & {
    invoiceId: string;
    /** Above nothing, in the invoice's currency; what it does is its kind's. */
    amount: number;
    /** The installation's day it is written on, kept when the zone changes later. */
    day: CalendarDay;
    /** Who wrote it: the operator, or the join's operator for a join. */
    recordedBy: string;
    recordedAt: Date;
};

/** An entry as a store reads it back. */
export type InvoiceWriteOffRecord = NewInvoiceWriteOff & { id: string };

/**
 * The manifest capability that announces the operator's write-off of what an
 * invoice still owes (`SC-ADM-064`). The platform sets it where it serves the
 * route.
 */
export const INVOICE_WRITE_OFF_CAPABILITY = 'invoices.write-off';

/**
 * The longest reason an operator writes for a write-off: the cancellation's
 * bound, because the record and the export show both reasons side by side,
 * and one is not cut where the other is not.
 */
export const INVOICE_WRITE_OFF_REASON_MAX_LENGTH = INVOICE_CANCELLATION_REASON_MAX_LENGTH;

/**
 * What the operator gives a write-off. The reason is settled as a
 * cancellation's is (`writtenReasonProblem`); `shownOwed` is what the record
 * showed the invoice still owes, and the write-off is confirmed against it.
 * Both arrive as any JSON value and are judged by the platform, whatever the
 * route's pipe passed on.
 */
export interface InvoiceWriteOffRequest {
    /** Why the invoice is no longer pursued; the entry and the audit record keep it. */
    reason: string;
    /** What the invoice owed as the record showed it, in its currency. */
    shownOwed: number;
}

/** An entry of an invoice as the operator's record lists it beside the invoice. */
export type AdminInvoiceWriteOff = Pick<
    InvoiceWriteOffRecord,
    'id' | 'kind' | 'amount' | 'day' | 'reason' | 'occasion'
>;

/** What the operator's write-off answers: the invoice it was written for and the entry. */
export interface AdminWrittenOffInvoice {
    invoiceId: string;
    number: string;
    entry: AdminInvoiceWriteOff;
    /** The collections of the invoice's chain that were planned and are not made. */
    withdrawnCollections: number;
}
