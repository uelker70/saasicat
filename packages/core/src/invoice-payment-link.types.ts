// A payment link: what the operator has mailed so that an invoice nothing
// collects any more — its tenant is deleted — can still be paid (`SC-ADM-069`).
//
// The link is the platform's address, and following it opens or finds the
// gateway's page (`invoice-payment-page.types.ts`). Whoever holds it can pay the
// invoice, so what is kept of it is the digest of its token: neither the token
// nor the address is in any record, and a copy of the database rebuilds no link
// (`SC-SEC-021`). Sending again writes another link beside the earlier ones.

import type { InvoicePaymentPageRecord } from './invoice-payment-page.types.js';
import type { CalendarDay } from './zoned-day.js';

/**
 * The manifest capability that announces the operator's sending of a payment
 * link (`SC-ADM-069`). The platform sets it where it serves the route.
 */
export const INVOICE_PAYMENT_LINK_CAPABILITY = 'invoices.payment-link';

/** How many calendar days after the day it was sent a link can be used, the last one whole. */
export const PAYMENT_LINK_USABLE_DAYS = 14;

/** A link as it is written, before it is mailed. */
export interface NewInvoicePaymentLink {
    invoiceId: string;
    /**
     * SHA-256 of its token, lower-case hex: how a use of the link finds it, and
     * all that is kept of it. A store refuses anything of another form, so a
     * token is written in one no digest has — base64url, not hex.
     */
    tokenHash: string;
    sentAt: Date;
    /**
     * The first moment it can no longer be used (`paymentLinkPeriodOf`), kept
     * so that a later change of the installation's zone leaves the day its
     * mail named as it was.
     */
    usableUntil: Date;
    /** The operator who sent it. */
    sentBy: string;
}

/** A link as a store reads it back. */
export interface InvoicePaymentLinkRecord extends NewInvoicePaymentLink {
    id: string;
}

/** A link as the operator's record lists it beside its invoice. */
export interface AdminInvoicePaymentLink {
    id: string;
    /** ISO 8601. */
    sentAt: string;
    /** The last day it can be used, in the installation's zone: the day its mail names. */
    usableThrough: CalendarDay;
    /** Whether its mail was handed on. */
    delivered: boolean;
}

/**
 * A page the gateway was asked to open for an invoice, as the operator's
 * record lists it. Opened by a use of a link, which a program checking the
 * mail's links makes as well as the person it was sent to.
 */
export interface AdminInvoicePaymentPage extends Pick<
    InvoicePaymentPageRecord,
    'id' | 'status' | 'amount' | 'currency' | 'paymentMethodType'
> {
    /** ISO 8601. */
    openedAt: string;
    /** The first moment nobody can pay on it, ISO 8601; `null` where the gateway named none. */
    payableUntil: string | null;
    /** When it was paid, ended or was given up, ISO 8601; `null` while it is live. */
    resolvedAt: string | null;
}
