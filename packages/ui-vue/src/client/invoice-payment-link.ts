// A payment link sent from the subscriber's record, as the operator reads it
// (`SC-ADM-069`): at which invoices it is offered, whom its mail goes to, which
// refusal says that its mail did not go out, and what became of each link sent
// and each page opened for an invoice.
//
// The platform decides every refusal; the record offers the sending only where
// the server would accept it as far as the record can tell. A payment on its way
// for an invoice this one replaced, and a currency the gateway account does not
// take, are the server's to say.

import {
    INVOICE_ERROR_CODES,
    PAYMENT_PAGE_OPENING_LEASE_MS,
    toCents,
    type AdminInvoicePaymentLink,
    type AdminInvoicePaymentPage,
    type AdminSubscriberInvoice,
    type CalendarDay,
    type PaymentMethodType,
} from '@saasicat/core';

import { toAdminError } from './admin-error.js';
import { formatMessage } from './i18n/format.js';

/**
 * Whether `invoice` can be paid by a link, as far as its row says: it still
 * owes something that is pursued, and no payment made on a page of it is on its
 * way, which a second one would double.
 */
export function isPayableByLink(
    invoice: Pick<AdminSubscriberInvoice, 'owed' | 'paymentPages'>,
): boolean {
    return (
        toCents(invoice.owed) > 0 && !invoice.paymentPages.some((page) => page.status === 'PENDING')
    );
}

/**
 * Whether `err` says that a link was written and its mail did not go out: the
 * record lists that link, and nobody has it.
 */
export function isPaymentLinkNotSent(err: unknown): boolean {
    return toAdminError(err).code === INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT;
}

/**
 * The sentences that say whom a link is mailed to, each naming the invoice email
 * of the subscriber's record as `{email}` where it is used.
 */
export interface PaymentLinkRecipientMessages {
    toRecord: string;
    toGiven: string;
    toGivenOrRecord: string;
    toNobody: string;
}

/**
 * Whom the link of `invoice` is mailed to, worded: the invoice email of the
 * subscriber's record. A replacement goes to the address given with the
 * cancellation that issued it, where one was; the record does not say whether
 * one was, so the sentence names both.
 */
export function paymentLinkRecipientOf(
    { correction }: Pick<AdminSubscriberInvoice, 'correction'>,
    invoiceEmail: string | null,
    messages: PaymentLinkRecipientMessages,
): string {
    if (invoiceEmail === null) return correction ? messages.toGiven : messages.toNobody;
    return formatMessage(correction ? messages.toGivenOrRecord : messages.toRecord, {
        email: invoiceEmail,
    });
}

/** What became of a link's mail. */
export type PaymentLinkMailState = 'mailed' | 'not-mailed';

/**
 * What became of a page, as the operator needs to know it. It differs from what
 * is stored where the store has not heard yet: a page whose opening was never
 * answered counts as not opened, and one whose time is over as `unanswered`
 * until the gateway says what became of it.
 */
export type PaymentPageState =
    | 'opening'
    | 'open'
    | 'unanswered'
    | 'under-way'
    | 'paid'
    | 'payment-failed'
    | 'ended'
    | 'not-opened';

export type PaymentWayState = PaymentLinkMailState | PaymentPageState;

/** What became of `page` at `now`. */
export function paymentPageStateOf(
    page: Pick<
        AdminInvoicePaymentPage,
        'status' | 'openedAt' | 'payableUntil' | 'paymentMethodType'
    >,
    now: Date,
): PaymentPageState {
    switch (page.status) {
        case 'OPENING':
            return now.getTime() - Date.parse(page.openedAt) < PAYMENT_PAGE_OPENING_LEASE_MS
                ? 'opening'
                : 'not-opened';
        case 'OPEN':
            return page.payableUntil !== null && now.getTime() >= Date.parse(page.payableUntil)
                ? 'unanswered'
                : 'open';
        case 'PENDING':
            return 'under-way';
        case 'PAID':
            return 'paid';
        case 'ENDED':
            return page.paymentMethodType === null ? 'ended' : 'payment-failed';
        case 'FAILED':
            return 'not-opened';
    }
}

/**
 * The texts links and pages are worded from: a link with the day it was `{sent}`
 * and its last day `{through}`, a page with the day it was `{opened}` and the
 * `{amount}` it asks for. Of the states, `open` names the last day it can be paid
 * on (`{until}`), and `paid` and `payment-failed` the day that happened (`{on}`);
 * one a payment was made in is written with its `{method}`.
 */
export interface PaymentWayMessages {
    link: string;
    page: string;
    state: Record<PaymentWayState, string>;
    stateWithMethod: string;
    method: Record<PaymentMethodType, string>;
}

/** How the page writes the days and amounts of links and pages. */
export interface PaymentWayWriters {
    day: (day: CalendarDay) => string;
    /** The day the moment `iso` falls on. */
    dayOf: (iso: string) => string;
    /** The last day an end at `iso` still covers. */
    lastDayBefore: (iso: string) => string;
    money: (amount: number, currency: string) => string;
}

/** A link or a page, worded: what it is, and what became of it. */
export interface PaymentWay {
    id: string;
    text: string;
    state: PaymentWayState;
    stateText: string;
}

/** The links sent and the pages opened for an invoice, each the latest first. */
export interface PaymentWays {
    links: PaymentWay[];
    pages: PaymentWay[];
}

/** The links and pages of `invoice` as they stand at `now`, worded, the latest first. */
export function paymentWaysOf(
    invoice: Pick<AdminSubscriberInvoice, 'paymentLinks' | 'paymentPages'>,
    messages: PaymentWayMessages,
    write: PaymentWayWriters,
    now: Date,
): PaymentWays {
    return {
        links: invoice.paymentLinks.map((link) => linkOf(link, messages, write)).reverse(),
        pages: invoice.paymentPages.map((page) => pageOf(page, messages, write, now)).reverse(),
    };
}

/** How many links, and how many pages, an invoice's row lists before it offers the rest. */
export const PAYMENT_WAYS_IN_A_ROW = 3;

/** The latest of `ways`: at most `PAYMENT_WAYS_IN_A_ROW` links and as many pages. */
export function latestPaymentWaysOf({ links, pages }: PaymentWays): PaymentWays {
    return {
        links: links.slice(0, PAYMENT_WAYS_IN_A_ROW),
        pages: pages.slice(0, PAYMENT_WAYS_IN_A_ROW),
    };
}

/** How many links and pages `ways` holds together. */
export function paymentWayCountOf({ links, pages }: PaymentWays): number {
    return links.length + pages.length;
}

function linkOf(
    link: AdminInvoicePaymentLink,
    messages: PaymentWayMessages,
    write: PaymentWayWriters,
): PaymentWay {
    const state = link.delivered ? 'mailed' : 'not-mailed';
    return {
        id: link.id,
        text: formatMessage(messages.link, {
            sent: write.dayOf(link.sentAt),
            through: write.day(link.usableThrough),
        }),
        state,
        stateText: messages.state[state],
    };
}

function pageOf(
    page: AdminInvoicePaymentPage,
    messages: PaymentWayMessages,
    write: PaymentWayWriters,
    now: Date,
): PaymentWay {
    const state = paymentPageStateOf(page, now);
    const stateText = formatMessage(messages.state[state], {
        until: page.payableUntil === null ? '' : write.lastDayBefore(page.payableUntil),
        on: page.resolvedAt === null ? '' : write.dayOf(page.resolvedAt),
    });
    return {
        id: page.id,
        text: formatMessage(messages.page, {
            opened: write.dayOf(page.openedAt),
            amount: write.money(page.amount, page.currency),
        }),
        state,
        stateText:
            page.paymentMethodType === null
                ? stateText
                : formatMessage(messages.stateWithMethod, {
                      state: stateText,
                      method: messages.method[page.paymentMethodType],
                  }),
    };
}
