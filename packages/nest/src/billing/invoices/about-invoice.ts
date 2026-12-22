import type { SubscriptionInvoiceRecord } from '@saasicat/core';

/** What every notice told about an invoice says of it. */
export function aboutInvoice(invoice: SubscriptionInvoiceRecord) {
    return {
        tenantId: invoice.tenantId,
        subscriptionId: invoice.subscriptionId,
        subscriberId: invoice.subscriberId,
        invoiceId: invoice.id,
        invoiceNumber: invoice.number,
        amount: invoice.totalGross,
        currency: invoice.currency,
    };
}
