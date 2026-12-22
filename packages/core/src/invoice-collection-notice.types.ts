// What a subscriber is told about collecting an invoice: that a collection
// failed and what follows, the day a direct debit is collected when it is
// announced again, and that a payment was reversed and its invoice is open
// again (`SC-PRIC-028`, `SC-PRIC-101`, `SC-PRIC-129`); and the link the operator
// has it mailed once no tenant is left to pay it in (`SC-ADM-069`).
//
// Unlike a notice about a subscription's plan, which goes to the tenant's
// administrators, these go to the subscriber's invoice email — where the
// invoice and its first announcement went — through the invoice mail port.
// They are kept with the other notices, so each is sent once.

import type { CollectionFailureReason, PaymentMethodType } from './payment-gateway.types.js';
import type { CalendarDay } from './zoned-day.js';

/** What follows a failed collection. */
export type CollectionFailureNext =
    /** The same card, or the card now in use, is charged on `on`. */
    | { readonly action: 'charged-again'; readonly on: CalendarDay }
    /** A direct debit is announced again, with its own day, in a notice of its own. */
    | { readonly action: 'announced-again' }
    /**
     * Nothing is tried again; the payment method in use can pay it, and the
     * subscriber starts that in the billing area (`SC-PRIC-128`) — or enters
     * another one.
     */
    | { readonly action: 'pay-now' }
    /** Nothing is tried again until the subscriber replaces the payment method. */
    | { readonly action: 'replace-payment-method' };

/** The invoice a collection notice is about, as it was issued. */
interface CollectionNoticeInvoice {
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly subscriberId: string;
    readonly invoiceId: string;
    readonly invoiceNumber: string;
    /** What the invoice asks for, of `currency`. */
    readonly amount: number;
    readonly currency: string;
}

/** A collection failed. Told once per failed attempt. */
export interface CollectionFailedNotice extends CollectionNoticeInvoice {
    readonly kind: 'collection-failed';
    readonly paymentMethodType: PaymentMethodType;
    readonly reason: CollectionFailureReason;
    readonly next: CollectionFailureNext;
    /**
     * The day the tenant is read-only from until the invoice is paid
     * (`SC-PRIC-104`), where nothing that follows collects it by its due
     * date: that day, or the day the failure was learned where it is later.
     * `null` where what follows collects it by then, and where the
     * installation holds no tenant back. A notice recorded before this field
     * existed reads as `null`.
     */
    readonly readOnlyFrom: CalendarDay | null;
}

/**
 * A direct debit announced again, for a day of its own and under the mandate
 * of the payment method it is collected with. Told once per planned attempt;
 * it stands on its own and leaves the invoice as it was issued.
 */
export interface CollectionAnnouncedNotice extends CollectionNoticeInvoice {
    readonly kind: 'collection-announced';
    /** The day the account is debited. */
    readonly collectOn: CalendarDay;
    readonly mandateReference: string;
    /** The last four digits of the account's IBAN. */
    readonly last4: string;
}

/** What follows a reversal that opened an invoice again. */
export type CollectionReversedNext =
    /** It is collected with the payment method now in use, which replaced the reversed one. */
    | { readonly action: 'collected-with-payment-method-in-use' }
    /**
     * Nothing is collected of its own; the payment method now in use, which
     * replaced the reversed one, can pay it, and the subscriber starts that in
     * the billing area (`SC-PRIC-128`).
     */
    | { readonly action: 'pay-now' }
    /** Nothing is collected until the subscriber replaces the payment method. */
    | { readonly action: 'replace-payment-method' };

/**
 * A payment was reversed — a direct debit the bank returned, a chargeback —
 * and its invoice is open again. Told once per reversed attempt, and once per
 * page an invoice was paid on; nothing is collected again with the payment
 * method the payment was made with.
 */
export interface CollectionReversedNotice extends CollectionNoticeInvoice {
    readonly kind: 'collection-reversed';
    /**
     * How the reversed payment was made; `null` for one made on a page at the
     * gateway in a way SaaSiCat does not know.
     */
    readonly paymentMethodType: PaymentMethodType | null;
    /** What the invoice owes again, of `currency`. */
    readonly owed: number;
    readonly next: CollectionReversedNext;
    /** As on a failure's notice: from when the tenant is read-only until it is paid. */
    readonly readOnlyFrom: CalendarDay | null;
}

/** A notice about collecting an invoice. */
export type InvoiceCollectionNotice =
    CollectionFailedNotice | CollectionAnnouncedNotice | CollectionReversedNotice;

/** What a payment link's mail says, but for the address itself. */
interface PaymentLinkMail extends CollectionNoticeInvoice {
    readonly kind: 'invoice-payment-link';
    readonly linkId: string;
    /**
     * What of the invoice was open when the link was sent, of `currency`: less
     * than `amount` where part of it was paid or written off. The page a use of
     * the link leads to asks for what is open then.
     */
    readonly owed: number;
    /** The last day the link can be used, in the installation's zone. */
    readonly usableThrough: CalendarDay;
}

/**
 * A payment link's mail as it is recorded: without the address, which anyone
 * who reads it could use (`SC-SEC-021`). A mail that was not handed on is
 * therefore not sent again from its record; the operator sends another link.
 */
export interface InvoicePaymentLinkNoticeContent extends PaymentLinkMail {
    readonly url?: never;
}

/**
 * The operator sent a link an invoice can be paid by although its tenant is
 * deleted (`SC-ADM-069`). Whoever holds `url` can use it, so it goes into this
 * message and nowhere else: not into a log, and not into a record of your own.
 */
export interface InvoicePaymentLinkNotice extends PaymentLinkMail {
    /** The link, whole, as the subscriber is to follow it. */
    readonly url: string;
}

/** What `InvoiceMailPort.tell` sends: a notice about collecting an invoice, or a payment link. */
export type InvoiceMailNotice = InvoiceCollectionNotice | InvoicePaymentLinkNotice;
