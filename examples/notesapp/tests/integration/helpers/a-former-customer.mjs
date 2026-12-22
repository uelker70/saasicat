// A former customer of the notes app that never paid its last invoice: the
// subscriber of a tenant deleted since, as the platform leaves it.

/**
 * The subscriber of `tenantId`, deleted since, with its contact data, the card
 * it was to pay by, and the invoice `invoice.id` over 11.90, the
 * `invoice.sequence`-th of its range, issued at `issued`, nothing was ever paid
 * of. Answers the subscriber's id.
 */
export async function aFormerCustomerWhoNeverPaid(prisma, { tenantId, invoice, issued }) {
    const legalName = 'Ehemals GmbH';
    const subscriber = await prisma.subscriber.create({
        data: {
            legalName,
            addressLine1: 'Hauptstraße 1',
            postalCode: '10115',
            city: 'Berlin',
            country: 'DE',
            invoiceEmail: 'billing@ehemals.example',
            tenants: { create: [{ tenantId, linkedAt: issued, unlinkedAt: issued }] },
        },
    });
    const owned = { subscriberId: subscriber.id, tenantId };
    await prisma.subscriberPaymentMethod.create({
        data: {
            subscriberId: subscriber.id,
            gatewayAccount: 'main',
            provider: 'dev',
            customerRef: `cus_${tenantId}`,
            paymentMethodRef: `pm_${tenantId}`,
            type: 'card',
            last4: '4242',
            confirmedAt: issued,
        },
    });
    const contract = await prisma.subscriptionContract.create({
        data: {
            ...owned,
            subscriberSnapshot: { legalName },
            cancellationNoticeDays: 14,
            agreedAt: issued,
            effectiveFrom: issued,
            priceSnapshot: { currency: 'EUR', totalNet: 10 },
        },
    });
    await prisma.subscriptionInvoice.create({
        data: {
            ...owned,
            id: invoice.id,
            chainId: invoice.id,
            number: `RE-2026-${String(invoice.sequence).padStart(5, '0')}`,
            numberPrefix: 'RE',
            numberYear: 2026,
            numberSequence: invoice.sequence,
            subscriptionId: `sub-${tenantId}`,
            contractId: contract.id,
            issuedAt: issued,
            issueDate: issued,
            dueDate: issued,
            servicePeriodFrom: issued,
            servicePeriodUntil: issued,
            currency: 'EUR',
            issuerParty: { legalName: 'Notes Ltd' },
            subscriberParty: { legalName, customerNumber: 'K-10001' },
            taxTreatment: {
                kind: 'standard',
                rate: 19,
                note: null,
                adapter: { name: 'test', version: '1' },
            },
            taxes: [{ rate: 19, net: 10, tax: 1.9 }],
            totalNet: '10.00',
            totalTax: '1.90',
            totalGross: '11.90',
        },
    });
    return subscriber.id;
}
