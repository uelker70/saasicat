// A payment made on a gateway page of an invoice, recorded by the stores the
// billing tests run on: it settles its invoice as a collected one does, names
// the page, and the page ends paid. That both shipped adapters keep pages and
// payments this way is the persistence contract's to prove.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MemoryInvoicePaymentPages } from './helpers/invoice-payment-pages.js';
import { MemorySubscriberPayments, reversibleUntilOf } from './helpers/subscriber-payments.js';

const AT = new Date('2026-12-18T13:02:00.000Z');

test('a payment made on a page settles its invoice, names the page and leaves it paid', async () => {
    const invoices = [
        {
            id: 'invoice-1',
            subscriberId: 'subscriber-1',
            tenantId: 'tenant-1',
            totalGross: 59,
            currency: 'EUR',
        },
    ];
    const pages = new MemoryInvoicePaymentPages(invoices);
    const payments = new MemorySubscriberPayments(invoices);
    const account = { gatewayAccount: 'stripe-main', provider: 'stripe' };
    const page = await pages.openPage({
        ...account,
        invoiceId: 'invoice-1',
        amount: 59,
        currency: 'EUR',
        at: AT,
    });
    const paid = { status: 'PAID', paymentRef: 'pi_1', paymentMethodType: 'card' };
    const payment = {
        ...account,
        invoiceId: 'invoice-1',
        paymentPageId: page.id,
        gatewayRef: 'pi_1',
        amount: 59,
        currency: 'EUR',
        at: AT,
        reversibleUntil: reversibleUntilOf(AT),
    };

    const recorded = await payments.recordPayment(payment);

    assert.equal(recorded.settled, 59);
    assert.equal(recorded.payment.paymentPageId, page.id);
    assert.equal(recorded.payment.collectionId, null);
    assert.equal(await pages.resolvePage(page.id, paid, AT), true);
    assert.equal(await pages.resolvePage(page.id, paid, AT), false);
    assert.equal(await payments.recordPayment(payment), null);
    assert.equal((await pages.findPageByKey(page.attemptKey)).status, 'PAID');
    await assert.rejects(
        payments.recordPayment({ ...payment, gatewayRef: 'pi_2', paymentPageId: null }),
        /names neither/,
    );
});
