// The development gateway stands in for a provider and keeps nothing about a
// customer but the reference it handed out. Forgetting one — what a reduction
// of a subscriber asks of every gateway — is therefore done as soon as it is
// asked, for a customer it made, for one it is asked about again, and for one
// it never knew; and what it collected stays where it was.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { DevPaymentGateway } from '../dist/payments/index.js';

const SETUP = {
    subject: { kind: 'subscriber', subscriberId: 'subscriber-1' },
    holder: {
        customerRef: null,
        name: 'Muster GmbH',
        email: 'billing@muster.example',
        address: {
            addressLine1: null,
            addressLine2: null,
            postalCode: null,
            city: null,
            country: 'DE',
        },
    },
    methods: ['card'],
    successUrl: 'https://app.example.com/payment/done',
    cancelUrl: 'https://app.example.com/payment/cancelled',
};

test('a customer it made is forgotten, and again where it is asked again', async () => {
    const gateway = new DevPaymentGateway();
    const session = await gateway.startPaymentMethodSetup(SETUP);
    const event = await gateway.readCallback(session.immediateCallback);
    const forget = {
        customerRef: session.customerRef,
        paymentMethodRefs: [event.paymentMethod.paymentMethodRef],
    };

    assert.equal(await gateway.forgetCustomer(forget), undefined);
    assert.equal(await gateway.forgetCustomer(forget), undefined);
});

test('a customer it never knew is forgotten all the same, with no payment method', async () => {
    const gateway = new DevPaymentGateway();

    assert.equal(
        await gateway.forgetCustomer({ customerRef: 'cus_unknown', paymentMethodRefs: [] }),
        undefined,
    );
});

test('what it collected for the customer is still found afterwards', async () => {
    const gateway = new DevPaymentGateway();
    const collected = await gateway.collect({
        attemptKey: 'saasicat:collect:invoice-1:1',
        invoiceId: 'invoice-1',
        invoiceNumber: 'EX-2026-000001',
        amountCents: 5831,
        currency: 'EUR',
        customerRef: 'dev_cus_1',
        paymentMethodRef: 'dev_pm_1',
        type: 'card',
    });

    await gateway.forgetCustomer({ customerRef: 'dev_cus_1', paymentMethodRefs: ['dev_pm_1'] });

    assert.deepEqual(
        await gateway.findCollection({
            attemptKey: 'saasicat:collect:invoice-1:1',
            customerRef: 'dev_cus_1',
            paymentRef: collected.paymentRef,
            submittedAt: new Date('2026-02-01T05:30:00.000Z'),
        }),
        collected,
    );
});
