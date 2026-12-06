// What is still left between a subscriber and the operator, and so whether a
// subscriber with no live tenant still keeps its contact data and payment
// methods. Decided once, for the run that reduces the subscriber and for the
// record that shows why it has not: a record that phrased the rule a second
// time would one day call a subscriber due that the run keeps.
//
// A claim is left while a charge is not yet on an invoice, while an invoice
// still owes, while the subscriber is still to be refunded, while a refund is
// not settled at the gateway and while a payment can still be reversed. A
// refund pays its credits out as soon as it is reported and gives them back
// only if it fails or is canceled, so while it is pending no credit shows what
// may still come back: the refund holds by itself until the gateway settles
// it. Each payment holds until the end of its own period,
// so an older direct debit with a long period holds after a newer card payment
// with a short one has ended. The reading errs towards keeping the data a
// little longer rather than losing a claim: whatever is reported later, after
// the data is gone, is the operator's to reconcile.

import type { InvoiceStanding, StandingInvoice } from './invoice-standing.js';
import type { SubscriberChargeRecord } from './subscriber-ledger.types.js';
import type {
    SubscriberCreditStanding,
    SubscriberRefundRecord,
} from './subscriber-payment.types.js';
import { invoiceGroupsOf } from './subscription-invoice-draft.js';

/** One thing that keeps a subscriber's contact data and payment methods. */
export type SubscriberClaim =
    /** Charges booked at one moment that no invoice names yet; an invoice will. */
    | {
          readonly kind: 'charge-to-invoice';
          readonly subscriptionId: string;
          readonly bookedAt: Date;
      }
    /** An invoice that still owes `owed`, of `currency`. */
    | {
          readonly kind: 'invoice-owed';
          readonly invoiceId: string;
          readonly number: string;
          readonly owed: number;
          readonly currency: string;
      }
    /** An invoice whose total is negative, before the credit it gives rise to is recorded. */
    | { readonly kind: 'invoice-to-refund'; readonly invoiceId: string; readonly number: string }
    /** A credit of which `open` is still to be paid out. */
    | {
          readonly kind: 'credit-to-refund';
          readonly creditId: string;
          readonly open: number;
          readonly currency: string;
      }
    /** A refund of `amount`, of `currency`, that the gateway has not settled yet. */
    | {
          readonly kind: 'refund-pending';
          readonly refundId: string;
          readonly amount: number;
          readonly currency: string;
      }
    /** A payment that can be reversed before `until` (`reversalPeriodOf`). */
    | { readonly kind: 'payment-reversible'; readonly paymentId: string; readonly until: Date };

/** A payment with the first moment it can no longer be reversed (`reversalPeriodOf`). */
export interface ReversiblePayment {
    readonly id: string;
    readonly reversibleUntil: Date;
}

/** What the claims of one subscriber are read from. */
export interface SubscriberClaimInputs {
    /** Every charge of the subscriber's that no invoice names yet. */
    readonly uninvoicedCharges: readonly SubscriberChargeRecord[];
    /**
     * Every invoice of the subscriber's with its standing, as
     * `invoiceStandingsOf` reads it — cancellation invoices and replacements
     * among them. The number and the currency are the invoice's own.
     */
    readonly invoices: readonly {
        readonly invoice: Pick<StandingInvoice, 'id' | 'number'> & { readonly currency: string };
        readonly standing: InvoiceStanding;
    }[];
    /** Every credit of the subscriber's with what is still open of it. */
    readonly credits: readonly SubscriberCreditStanding[];
    /** Every refund of the subscriber's payments, with where it stands at the gateway. */
    readonly refunds: readonly Pick<
        SubscriberRefundRecord,
        'id' | 'amount' | 'currency' | 'status'
    >[];
    /** Every payment of the subscriber's. */
    readonly payments: readonly ReversiblePayment[];
    readonly now: Date;
}

/**
 * What is still left between the subscriber and the operator at `now`:
 * charges first, then invoices, credits, refunds and payments, each in the
 * order given. An invoice whose total is negative counts by its own amount until
 * the credit it gives rise to is recorded, and by that credit afterwards,
 * never both. A cancelled invoice, a cancellation invoice and an invoice of
 * nothing owe nothing.
 */
export function subscriberClaimsOf(inputs: SubscriberClaimInputs): SubscriberClaim[] {
    const credited = new Set(
        inputs.credits.flatMap(({ credit: { origin } }) =>
            origin.kind === 'invoice' ? [origin.invoiceId] : [],
        ),
    );
    return [
        ...invoiceGroupsOf(inputs.uninvoicedCharges).map((group): SubscriberClaim => ({
            kind: 'charge-to-invoice',
            // A group holds at least one charge that is not zero, and its
            // charges share one contract, and so one subscription.
            subscriptionId: group.charges[0].subscriptionId,
            bookedAt: group.bookedAt,
        })),
        ...inputs.invoices.flatMap(({ invoice, standing }) =>
            invoiceClaimsOf(invoice, standing, credited),
        ),
        ...inputs.credits.flatMap(({ credit, open }): SubscriberClaim[] =>
            open > 0
                ? [
                      {
                          kind: 'credit-to-refund',
                          creditId: credit.id,
                          open,
                          currency: credit.currency,
                      },
                  ]
                : [],
        ),
        ...inputs.refunds.flatMap(({ id, amount, currency, status }): SubscriberClaim[] =>
            status === 'PENDING'
                ? [{ kind: 'refund-pending', refundId: id, amount, currency }]
                : [],
        ),
        ...inputs.payments.flatMap(({ id, reversibleUntil }): SubscriberClaim[] =>
            inputs.now.getTime() < reversibleUntil.getTime()
                ? [{ kind: 'payment-reversible', paymentId: id, until: reversibleUntil }]
                : [],
        ),
    ];
}

function invoiceClaimsOf(
    invoice: SubscriberClaimInputs['invoices'][number]['invoice'],
    standing: InvoiceStanding,
    credited: ReadonlySet<string>,
): SubscriberClaim[] {
    const payment = standing.payment;
    if ((payment?.kind === 'open' || payment?.kind === 'reversed') && payment.owed > 0) {
        return [
            {
                kind: 'invoice-owed',
                invoiceId: invoice.id,
                number: invoice.number,
                owed: payment.owed,
                currency: invoice.currency,
            },
        ];
    }
    if (payment?.kind === 'to-be-refunded' && !credited.has(invoice.id)) {
        return [{ kind: 'invoice-to-refund', invoiceId: invoice.id, number: invoice.number }];
    }
    return [];
}

/** Whether a subscriber is to be reduced now, and if not, why. */
export type SubscriberShrinkVerdict =
    /** It has a live tenant: it is not reduced. */
    | { readonly kind: 'live' }
    /** It holds no contact data, payment method or gateway customer to forget. */
    | { readonly kind: 'nothing-to-forget' }
    /** A claim keeps what it holds; never empty. */
    | { readonly kind: 'held'; readonly claims: readonly SubscriberClaim[] }
    /** Nothing keeps what it holds any longer. */
    | { readonly kind: 'due' };

/**
 * Whether a subscriber is to be reduced. A live tenant keeps everything,
 * claims or none; with nothing left to forget there is nothing a claim could
 * keep either.
 */
export function subscriberShrinkVerdict(input: {
    readonly hasLiveTenant: boolean;
    readonly holdsSomething: boolean;
    readonly claims: readonly SubscriberClaim[];
}): SubscriberShrinkVerdict {
    if (input.hasLiveTenant) return { kind: 'live' };
    if (!input.holdsSomething) return { kind: 'nothing-to-forget' };
    if (input.claims.length > 0) return { kind: 'held', claims: input.claims };
    return { kind: 'due' };
}
