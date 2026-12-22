import type {
    InvoicePaymentLinkRecord,
    SubscriptionInvoiceRecord,
    SubscriptionNoticeRepository,
    TransactionContext,
} from '@saasicat/core';

/** What says of a link whether its mail was handed on: the record of notices. */
export type PaymentLinkMailRecord = Pick<SubscriptionNoticeRepository, 'listForSubscription'>;

/**
 * Those of `links`, by their id, whose mail the application handed on: nobody
 * has any other link. One whose mail is still on its way, or failed, is not
 * among them, and joins them once a late answer says it went out.
 *
 * `invoices` are the invoices the links are of. Their notices are read once for
 * each subscription they were issued for, on `tx` where one is given.
 */
export async function deliveredPaymentLinks(
    notices: PaymentLinkMailRecord,
    invoices: readonly Pick<SubscriptionInvoiceRecord, 'id' | 'subscriptionId'>[],
    links: readonly Pick<InvoicePaymentLinkRecord, 'id' | 'invoiceId'>[],
    tx?: TransactionContext,
): Promise<ReadonlySet<string>> {
    const linked = new Set(links.map((link) => link.invoiceId));
    const subscriptions = new Set(
        invoices.filter(({ id }) => linked.has(id)).map((invoice) => invoice.subscriptionId),
    );
    const sent = new Set(links.map((link) => link.id));
    const delivered = new Set<string>();
    for (const subscriptionId of subscriptions) {
        for (const notice of await notices.listForSubscription(subscriptionId, tx)) {
            if (
                notice.kind === 'invoice-payment-link' &&
                notice.deliveredAt !== null &&
                sent.has(notice.subject)
            ) {
                delivered.add(notice.subject);
            }
        }
    }
    return delivered;
}
