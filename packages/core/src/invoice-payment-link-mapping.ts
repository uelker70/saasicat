// Canonical row -> record mapping for the payment links mailed for an invoice,
// shared by both adapters for the reason `subscription-contract-mapping.ts`
// gives, and the shape a link is written and read in.
//
// Whoever holds a link's token can pay with it, so a value that is no digest is
// refused before it reaches the database, whose own refusal repeats the row, and
// is never repeated in the message (`SC-SEC-021`).

import type {
    InvoicePaymentLinkRecord,
    NewInvoicePaymentLink,
} from './invoice-payment-link.types.js';

const LINKS = 'subscription_invoice_payment_links';

/** A SHA-256 digest as it is kept: 64 characters of lower-case hex. */
const TOKEN_DIGEST = /^[0-9a-f]{64}$/;

/** A `subscription_invoice_payment_links` row as either adapter reads it back. */
export interface CanonicalInvoicePaymentLinkRow {
    id: string;
    invoiceId: string;
    tokenHash: string;
    sentAt: Date;
    usableUntil: Date;
    sentBy: string;
}

/** What makes `link` one no link is, or `null`; the table's checks hold the same two. */
function problemOf(link: NewInvoicePaymentLink): string | null {
    if (!TOKEN_DIGEST.test(link.tokenHash)) {
        return 'a tokenHash that is not a SHA-256 digest in lower-case hex (its value is not repeated here)';
    }
    if (!(link.usableUntil > link.sentAt)) {
        return 'an end that is not after the moment it was sent';
    }
    return null;
}

/**
 * The columns `link` is written with; throws for a `tokenHash` that is no
 * digest — the token, or the address it is mailed in — and for an end that is
 * not after it was sent.
 */
export function invoicePaymentLinkColumns(
    link: NewInvoicePaymentLink,
): Omit<CanonicalInvoicePaymentLinkRow, 'id'> {
    const problem = problemOf(link);
    if (problem !== null) {
        throw new RangeError(`A payment link of invoice ${link.invoiceId} has ${problem}.`);
    }
    const { invoiceId, tokenHash, sentAt, usableUntil, sentBy } = link;
    return { invoiceId, tokenHash, sentAt, usableUntil, sentBy };
}

/** The link a row holds; a row no release writes stops the read and names itself. */
export function toInvoicePaymentLinkRecord(
    row: CanonicalInvoicePaymentLinkRow,
): InvoicePaymentLinkRecord {
    const problem = problemOf(row);
    if (problem !== null) throw new Error(`${LINKS} row '${row.id}' holds ${problem}.`);
    const { id, invoiceId, tokenHash, sentAt, usableUntil, sentBy } = row;
    return { id, invoiceId, tokenHash, sentAt, usableUntil, sentBy };
}
