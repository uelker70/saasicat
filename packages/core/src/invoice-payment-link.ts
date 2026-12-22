// Until when a payment link can be used, whether the operator may have one
// mailed now, and how the operator's record lists links and pages. Where a use
// of a link leads is `pageVerdict`'s.

import { INVOICE_ERROR_CODES, type PlatformErrorCode } from './error-codes.js';
import { isPaymentUnderWay, isUsablePaymentLink } from './invoice-payment-page.js';
import type { InvoicePaymentPageRecord } from './invoice-payment-page.types.js';
import {
    PAYMENT_LINK_USABLE_DAYS,
    type AdminInvoicePaymentLink,
    type AdminInvoicePaymentPage,
    type InvoicePaymentLinkRecord,
} from './invoice-payment-link.types.js';
import { stillPursuedOf, type WriteOffAmount } from './invoice-write-off.js';
import { daysCountedFrom, lastDayInZone, type CalendarDay } from './zoned-day.js';

/** The end of the time a link can be used, as a day and as the moment after it. */
export interface PaymentLinkPeriod {
    /** The last day it can be used, in the installation's zone: what its mail and the record name. */
    usableThrough: CalendarDay;
    /** The first moment of the day after `usableThrough` there: from it on the link leads nowhere. */
    usableUntil: Date;
}

/** Until when a link sent at `sentAt` can be used, counted in `timeZone` from the day it was sent. */
export function paymentLinkPeriodOf(sentAt: Date, timeZone: string): PaymentLinkPeriod {
    const { lastDay, until } = daysCountedFrom(sentAt, PAYMENT_LINK_USABLE_DAYS, timeZone);
    return { usableThrough: lastDay, usableUntil: until };
}

/** The last day `link` can be used, in `timeZone`. */
function lastUsableDayOf(
    { sentAt, usableUntil }: Pick<InvoicePaymentLinkRecord, 'sentAt' | 'usableUntil'>,
    timeZone: string,
): CalendarDay {
    return lastDayInZone({ from: sentAt, until: usableUntil }, timeZone);
}

/**
 * The last day any of `links` can still be used, in `timeZone`; `null` where
 * none can at `now`. The one that can be used longest names it, which need not be
 * the last one sent: the installation's zone may have changed between two.
 */
export function linksUsableThrough(
    links: readonly Pick<InvoicePaymentLinkRecord, 'sentAt' | 'usableUntil'>[],
    now: Date,
    timeZone: string,
): CalendarDay | null {
    const [longest] = links
        .filter((link) => isUsablePaymentLink(link.usableUntil, now))
        .sort((a, b) => b.usableUntil.getTime() - a.usableUntil.getTime());
    return longest ? lastUsableDayOf(longest, timeZone) : null;
}

/** What the sending of a payment link is decided on, read in the turn of the invoice's chain. */
export interface PaymentLinkSendState {
    invoice: {
        number: string;
        /**
         * What it owes after its settlements (`owedByInvoice`): nothing for an
         * invoice cancelled and for a cancellation invoice, less than nothing
         * for one whose total is negative.
         */
        owed: number;
        /** ISO 4217. */
        currency: string;
    };
    /** Every entry written against it so far. */
    writeOffs: readonly WriteOffAmount[];
    /** Whether the deletion of one of its subscriber's tenants has begun, or is held, and is not complete. */
    deletionUnderWay: boolean;
    /** Whether its subscriber has a live tenant. */
    tenantLive: boolean;
    /** Whether a collection of it, or of an invoice of its chain it replaced, is on its way. */
    collectionUnderWay: boolean;
    /** Every page opened for it, or for another invoice of its chain. */
    pages: readonly InvoicePaymentPageRecord[];
    /**
     * Where the link would be mailed: the address given with the cancellation
     * that issued the invoice, or else the invoice email the subscriber keeps;
     * `null` where there is neither.
     */
    deliverTo: string | null;
    /** The one currency the gateway accounts take, `config/saas.yaml#currency`. */
    accountCurrency: string;
}

/** The sending of a payment link refused, with its code and the values a screen names it by. */
export interface PaymentLinkSendRefusal {
    code: PlatformErrorCode;
    params: Record<string, string>;
}

/**
 * Why no payment link of the invoice is mailed now, or `null` where one is.
 * Asked in a fixed order — the invoice, its subscriber, a payment on its way,
 * the address, the currency — and the first that holds is the answer. A
 * deletion under way comes before the live tenant it is the deletion of: the
 * operator is told to continue it rather than that the subscriber is a customer.
 *
 * What does not refuse: an earlier link that can still be used, a collection
 * only planned, and a page that can be paid on, whichever invoice of the chain
 * it is of. A page is open for a day and the link for fourteen, so the link is
 * of use once the page is over (`pageVerdict`).
 */
export function paymentLinkSendRefusal(state: PaymentLinkSendState): PaymentLinkSendRefusal | null {
    const { number, owed, currency } = state.invoice;
    const refused = (code: PlatformErrorCode, params: Record<string, string> = {}) => ({
        code,
        params: { number, ...params },
    });
    if (stillPursuedOf(owed, state.writeOffs) <= 0) {
        return refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING);
    }
    if (state.deletionUnderWay) {
        return refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY);
    }
    if (state.tenantLive) {
        return refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE);
    }
    if (isPaymentUnderWay(state)) {
        return refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_PAYMENT_UNDER_WAY);
    }
    if (state.deliverTo === null) {
        return refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS);
    }
    if (currency !== state.accountCurrency) {
        return refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY, {
            currency,
            accountCurrency: state.accountCurrency,
        });
    }
    return null;
}

/**
 * A link as the operator reads it, `delivered` where its mail was handed on;
 * its last day is read in `timeZone`. Nothing of its token goes with it.
 */
export function adminInvoicePaymentLinkOf(
    link: InvoicePaymentLinkRecord,
    delivered: boolean,
    timeZone: string,
): AdminInvoicePaymentLink {
    return {
        id: link.id,
        sentAt: link.sentAt.toISOString(),
        usableThrough: lastUsableDayOf(link, timeZone),
        delivered,
    };
}

/** A page as the operator reads it: without its address, which anybody who has it can pay on. */
export function adminInvoicePaymentPageOf(page: InvoicePaymentPageRecord): AdminInvoicePaymentPage {
    return {
        id: page.id,
        status: page.status,
        amount: page.amount,
        currency: page.currency,
        paymentMethodType: page.paymentMethodType,
        openedAt: page.openedAt.toISOString(),
        payableUntil: page.payableUntil?.toISOString() ?? null,
        resolvedAt: page.resolvedAt?.toISOString() ?? null,
    };
}
