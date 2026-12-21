// The write-off of what an invoice still owes, as the subscriber's record asks
// for it (`SC-ADM-064`): at which invoices it is offered, the request the
// operator's input makes, the amount a refusal says the invoice owes now, what
// open credit the subscriber holds beside it, and where the invoice's payment
// stands with each entry the record lists beside it (`SC-PRIC-125`).
//
// The platform decides every refusal; the record offers the write-off only
// where the server would accept it as far as the record can tell — something
// still pursued, and no live tenant —, so the operator is not sent into a
// dialog that can only end in a refusal. A collection on its way and a deletion
// under way are the server's to say.

import {
    INVOICE_ERROR_CODES,
    toCents,
    type AdminInvoiceWriteOff,
    type AdminSubscriberCredits,
    type AdminSubscriberInvoice,
    type InvoiceWriteOffOccasion,
    type InvoiceWriteOffRequest,
} from '@saasicat/core';

import { toAdminError } from './admin-error.js';
import { formatMessage } from './i18n/format.js';
import {
    invoicePaymentOf,
    type InvoicePaymentMessages,
    type InvoicePaymentWriters,
} from './invoice-standing.js';

/** Whether `invoice` still owes something that is pursued, so it can be written off. */
export function isWriteOffable(invoice: Pick<AdminSubscriberInvoice, 'owed'>): boolean {
    return toCents(invoice.owed) > 0;
}

/** What the operator has entered. */
export interface InvoiceWriteOffDraft {
    reason: string;
}

/** A draft with nothing entered. */
export function emptyWriteOffDraft(): InvoiceWriteOffDraft {
    return { reason: '' };
}

/** Whether `draft` says why, which the platform asks of every write-off. */
export function isWriteOffAskable(draft: InvoiceWriteOffDraft): boolean {
    return draft.reason.trim() !== '';
}

/** The request `draft` makes, confirmed against `shownOwed`, the amount the dialog showed. */
export function writeOffRequestOf(
    draft: InvoiceWriteOffDraft,
    shownOwed: number,
): InvoiceWriteOffRequest {
    return { reason: draft.reason.trim(), shownOwed };
}

/**
 * What the invoice owes now, as a refusal says it where the amount moved since
 * it was shown; `null` for any other failure.
 */
export function movedOwedOf(err: unknown): number | null {
    const failure = toAdminError(err);
    if (failure.code !== INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED) {
        return null;
    }
    const body: unknown = failure.body;
    if (typeof body !== 'object' || body === null || !('params' in body)) return null;
    const params: unknown = body.params;
    if (typeof params !== 'object' || params === null || !('owed' in params)) return null;
    const owed: unknown = params.owed;
    return typeof owed === 'number' && Number.isFinite(owed) ? owed : null;
}

/**
 * What the subscriber's credits still hold open in `currency`, counted in
 * cents; nothing where none is open or the credits are not read. A write-off
 * leaves a credit as it is: paying it out stays the operator's to do.
 */
export function openCreditOf(credits: AdminSubscriberCredits | null, currency: string): number {
    const cents = (credits?.credits ?? [])
        .filter((credit) => credit.currency === currency)
        .reduce((sum, credit) => sum + toCents(credit.open), 0);
    return cents / 100;
}

/**
 * The sentences an entry is worded from: `{amount}` and `{day}` as the page
 * writes them, a write-off with its `{reason}`, a taking back with its
 * `{occasion}`.
 */
export interface InvoiceWriteOffEntryMessages {
    entryWrittenOff: string;
    entryTakenBack: string;
    occasion: Record<InvoiceWriteOffOccasion, string>;
}

/** Where an invoice's payment stands, and each entry listed beside it, the earliest first. */
export interface InvoicePaymentCell {
    payment: string;
    entries: string[];
}

/**
 * Where `invoice`'s payment stands and each entry of its write-offs, worded.
 * An invoice written off by its one entry is said once, by that entry with its
 * reason: the standing would name the same amount and day a second time.
 */
export function invoicePaymentCellOf(
    invoice: Pick<AdminSubscriberInvoice, 'payment' | 'totalGross' | 'writeOffs'>,
    messages: InvoicePaymentMessages & InvoiceWriteOffEntryMessages,
    write: InvoicePaymentWriters,
): InvoicePaymentCell {
    const [only, ...more] = invoice.writeOffs;
    if (invoice.payment?.kind === 'written-off' && only && more.length === 0) {
        return { payment: writeOffEntryOf(only, messages, write), entries: [] };
    }
    return {
        payment: invoicePaymentOf(invoice, messages, write),
        entries: invoice.writeOffs.map((entry) => writeOffEntryOf(entry, messages, write)),
    };
}

function writeOffEntryOf(
    entry: AdminInvoiceWriteOff,
    messages: InvoiceWriteOffEntryMessages,
    write: InvoicePaymentWriters,
): string {
    const amount = write.money(entry.amount);
    const day = write.day(entry.day);
    if (entry.kind === 'WRITE_OFF') {
        return formatMessage(messages.entryWrittenOff, { amount, day, reason: entry.reason ?? '' });
    }
    const occasion = entry.occasion ? messages.occasion[entry.occasion] : '';
    return formatMessage(messages.entryTakenBack, { amount, day, occasion });
}
