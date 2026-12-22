// The gateway's page a subscriber pays one invoice on, itself present, where
// nothing collects it: its tenant is deleted, so no run does (`SC-ADM-069`).
//
// A payment link leads to such a page, and following the link opens it. Of an
// invoice at most one page is live — being opened, open, or with a payment on
// its way —, so two people who follow its links pay on the same page rather
// than twice. A page is written before the gateway is asked to open it, under a
// key the gateway keeps with whatever is paid on it, so a payment finds its
// page however late it is reported.
//
// A page names its invoice and nothing else of the subscriber: a join that
// moves the invoice moves its pages with it, and the gateway is given no
// customer to show the address or the payment methods of.

import type { PaymentMethodType } from './payment-gateway.types.js';

/**
 * Where a page stands: `OPENING` once it is written, before the gateway is
 * asked, and until its answer is recorded; `OPEN` while it can be paid on, and
 * after that until the gateway said what became of it; `PENDING` while a
 * payment made on it is on its way, as a direct debit is for days; `PAID` once
 * a payment on it arrived; `ENDED` where nobody can pay on it any more — it ran
 * out, or its payment failed; `FAILED` where the gateway never opened it.
 */
export type InvoicePaymentPageStatus = 'OPENING' | 'OPEN' | 'PENDING' | 'PAID' | 'ENDED' | 'FAILED';

interface InvoicePaymentPageBase {
    id: string;
    invoiceId: string;
    /** From 1, per invoice. */
    seq: number;
    /** `invoicePaymentPageKeyOf(invoiceId, seq)`: what the gateway keeps with a payment on it. */
    attemptKey: string;
    /** The account in `config/saas.yaml#payments.accounts` it is opened at. */
    gatewayAccount: string;
    provider: string;
    /** What it asks for, of `currency`: what was still pursued of the invoice when it was opened. */
    amount: number;
    currency: string;
    /** When it was written as `OPENING`, before the gateway was asked. */
    openedAt: Date;
    /** When the gateway was last asked what became of it; `null` until it was. */
    askedAt: Date | null;
}

/** Where a page is that the gateway opened. */
interface PageAddress {
    /** The gateway's reference to the page, unique within its account. */
    pageRef: string;
    /** The gateway's page, where the person is sent. */
    url: string;
    /** The first moment the gateway no longer takes a payment on it. */
    payableUntil: Date;
}

/** A page the gateway did not open, or whose answer was not recorded. */
interface NoPageAddress {
    pageRef: null;
    url: null;
    payableUntil: null;
}

/** The payment made on a page: on its way, arrived or failed. */
interface PagePayment {
    /** The gateway's reference to it. */
    paymentRef: string;
    /** What it was made with; `null` for a kind SaaSiCat does not know. */
    paymentMethodType: PaymentMethodType | null;
}

interface NoPagePayment {
    paymentRef: null;
    paymentMethodType: null;
}

/**
 * A page as a store reads it back, in the one shape its status takes: an open
 * one always names where it is and until when it can be paid on, one with a
 * payment names it, and one that is settled names when it was. An `ENDED` page
 * that names a payment is one whose payment failed; one that names none ran out.
 */
export type InvoicePaymentPageRecord = InvoicePaymentPageBase &
    (
        | ({ status: 'OPENING'; resolvedAt: null } & NoPageAddress & NoPagePayment)
        | ({ status: 'OPEN'; resolvedAt: null } & PageAddress & NoPagePayment)
        | ({ status: 'PENDING'; resolvedAt: null } & (PageAddress | NoPageAddress) & PagePayment)
        | ({ status: 'PAID'; resolvedAt: Date } & (PageAddress | NoPageAddress) & PagePayment)
        | ({ status: 'ENDED'; resolvedAt: Date } & (PageAddress | NoPageAddress) &
              (PagePayment | NoPagePayment))
        | ({ status: 'FAILED'; resolvedAt: Date } & NoPageAddress & NoPagePayment)
    );

/**
 * A page to write as `OPENING`, before the gateway is asked: at `gatewayAccount`,
 * for `amount` of `currency`, at `at`. Its number and its key are the store's
 * to give, in the invoice's turn.
 */
export interface NewInvoicePaymentPage {
    invoiceId: string;
    gatewayAccount: string;
    provider: string;
    /** What is still pursued of the invoice, above nothing. */
    amount: number;
    currency: string;
    at: Date;
}

/** What became of a page, as the gateway said it. */
export type InvoicePaymentPageResolution =
    | {
          /** A payment made on it is on its way, or arrived. */
          status: 'PENDING' | 'PAID';
          paymentRef: string;
          /** `null` for a kind SaaSiCat does not know. */
          paymentMethodType: PaymentMethodType | null;
      }
    | {
          /** Nobody can pay on it any more. */
          status: 'ENDED';
          /**
           * The payment that failed on it. `null` names none, and leaves the
           * one the page was `PENDING` with: that is the payment that failed.
           */
          paymentRef: string | null;
      };

/**
 * How long a page may stay `OPENING`: after it the process that asked for it is
 * taken to be gone, and the next one to follow a link opens another. Longer
 * than asking the gateway may take (`PAYMENT_PAGE_OPEN_TIMEOUT_MS`), so a page
 * is never given up while its answer is still awaited.
 */
export const PAYMENT_PAGE_OPENING_LEASE_MS = 5 * 60_000;

/**
 * How long the gateway may take over a page before its answer counts as lost:
 * somebody who follows a link waits this long for it to open the page, whether
 * they asked for it or found it being opened, and for it to say what became of
 * one.
 */
export const PAYMENT_PAGE_OPEN_TIMEOUT_MS = 20_000;

/**
 * How often somebody who waits for the answer — by a link, or by paying now —
 * has the gateway asked what became of one page; the run asks as often as it
 * asks about a collection (`INVOICE_COLLECTION_ASK_EVERY_MS`). Every use of a link
 * would ask otherwise, and one link followed over and over would use up what
 * the account may ask of its provider, which every collection there needs too.
 */
export const PAYMENT_PAGE_ASK_INTERVAL_MS = 60_000;

/**
 * How long past the end of its time a page nobody can find out about counts as
 * open: after it the page is taken to have ended, as every gateway's page has
 * by then, so an account whose gateway no longer knows the page does not keep
 * its invoice from being paid any other way. Longer than a gateway goes on
 * delivering a report, and a payment reported later still is recorded.
 */
export const PAYMENT_PAGE_GIVEN_UP_AFTER_MS = 7 * 24 * 60 * 60_000;

/** How long after a page the gateway did not open the next one is asked for. */
export const PAYMENT_PAGE_RETRY_AFTER_MS = 60_000;

const PAGE_KEY_PREFIX = 'saasicat:page:';

/**
 * The key a page is opened under and that the gateway keeps with a payment on
 * it: `saasicat:page:<invoice>:<seq>`. No collection attempt's key begins like
 * it, so what the gateway reports says by its key whether an attempt or a page
 * brought it.
 */
export function invoicePaymentPageKeyOf(invoiceId: string, seq: number): string {
    if (!Number.isInteger(seq) || seq < 1) {
        throw new RangeError(`A payment page counts from 1; ${seq} is not one.`);
    }
    return `${PAGE_KEY_PREFIX}${invoiceId}:${seq}`;
}

/** Whether `key` is a payment page's rather than a collection attempt's. */
export function isInvoicePaymentPageKey(key: string): boolean {
    return key.startsWith(PAGE_KEY_PREFIX);
}
