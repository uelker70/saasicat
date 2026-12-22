import type {
    SubscriptionInvoiceRecord,
    SubscriptionInvoiceRepository,
    TransactionContext,
} from '@saasicat/core';

/**
 * The address given with the cancellation an invoice is the cancellation
 * invoice or the replacement of, or `null` where it is neither or none was
 * given (`SC-PRIC-094`). Asked of the invoice it corrects, whose own
 * cancellation a store answers first: a replacement cancelled in turn still
 * belongs to the cancellation that issued it. Read on `tx` where one is given.
 */
export async function addressGivenFor(
    invoices: Pick<SubscriptionInvoiceRepository, 'findCancellation'>,
    invoice: SubscriptionInvoiceRecord,
    tx?: TransactionContext,
): Promise<string | null> {
    if (!invoice.correction) return null;
    const cancellation = await invoices.findCancellation(invoice.correction.of.invoiceId, tx);
    return cancellation?.deliverTo ?? null;
}
