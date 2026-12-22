// The development gateway's page for an invoice: what an integrator tries a
// payment link out with before any provider is bound. Opening it pays nothing
// and says so to whoever is sent there; `payPage` pays it, as a signed callback
// the application's own webhook route takes. The page is kept in memory.

import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { invoicePaymentPageKeyOf } from '@saasicat/core';

import { DevPaymentGateway } from '../dist/payments/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const KEY = invoicePaymentPageKeyOf('invoice-1', 1);

const INPUT = {
    attemptKey: KEY,
    invoiceId: 'invoice-1',
    invoiceNumber: 'EX-2026-000001',
    amountCents: 5900,
    currency: 'EUR',
    methods: ['card', 'sepa_debit'],
    successUrl: 'http://localhost:5173/?state=completed#/payment',
    cancelUrl: 'http://localhost:5173/?state=cancelled#/payment',
};

/** The page `opened` stands for, as the platform asks about it. */
const asked = (opened, attemptKey = KEY) => ({ pageRef: opened.pageRef, attemptKey });

afterEach(() => mock.timers.reset());

describe('a page of the development gateway', () => {
    test('leads to the return page over plain http, which says nothing was paid', async () => {
        const gateway = new DevPaymentGateway();

        const opened = await gateway.openInvoicePaymentPage(INPUT);

        const url = new URL(opened.url);
        assert.equal(url.origin, 'http://localhost:5173');
        assert.equal(url.searchParams.get('state'), 'cancelled');
        assert.equal(url.searchParams.get('dev_page'), opened.pageRef);
        assert.equal(url.hash, '#/payment');
        assert.deepEqual(await gateway.findInvoicePaymentPage(asked(opened)), { status: 'open' });
    });

    test('is the same one for the same key, and another for another', async () => {
        const gateway = new DevPaymentGateway();

        const first = await gateway.openInvoicePaymentPage(INPUT);

        assert.deepEqual(await gateway.openInvoicePaymentPage(INPUT), first);
        const next = await gateway.openInvoicePaymentPage({
            ...INPUT,
            attemptKey: invoicePaymentPageKeyOf('invoice-1', 2),
        });
        assert.notEqual(next.pageRef, first.pageRef);
    });

    for (const [type, paidWith] of [
        [undefined, 'card'],
        ['sepa_debit', 'sepa_debit'],
    ]) {
        test(`paid ${type ? `by ${type}` : 'with the first it offers'}, reports the payment and is found paid`, async () => {
            const gateway = new DevPaymentGateway();
            const opened = await gateway.openInvoicePaymentPage(INPUT);

            const callback = gateway.payPage(opened.pageRef, type);

            assert.equal(callback.headers['content-type'], 'application/json');
            const event = await gateway.readCallback(callback);
            assert.equal(event.kind, 'collection-reported');
            assert.equal(event.attemptKey, KEY);
            assert.ok(event.occurredAt instanceof Date);
            assert.match(event.outcome.paymentRef, /^dev_pi_/);
            assert.deepEqual(event.outcome, {
                status: 'succeeded',
                paymentRef: event.outcome.paymentRef,
                amountCents: 5900,
                currency: 'EUR',
                paymentMethodType: paidWith,
            });
            assert.deepEqual(await gateway.findInvoicePaymentPage(asked(opened)), event.outcome);
        });
    }

    test('is paid once: paying it again answers the same report', async () => {
        const gateway = new DevPaymentGateway();
        const opened = await gateway.openInvoicePaymentPage(INPUT);

        const first = gateway.payPage(opened.pageRef);

        assert.deepEqual(gateway.payPage(opened.pageRef), first);
    });

    test('a payment altered after it was signed is rejected', async () => {
        const gateway = new DevPaymentGateway();
        const opened = await gateway.openInvoicePaymentPage(INPUT);
        const { body, headers } = gateway.payPage(opened.pageRef);

        await assert.rejects(
            gateway.readCallback({ body: body.replace('5900', '1'), headers }),
            (error) => error.code === 'PAYMENT_CALLBACK_REJECTED',
        );
    });

    test('runs out at its end, and is not paid from then on', async () => {
        mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-15T09:00:00Z') });
        const gateway = new DevPaymentGateway();
        const opened = await gateway.openInvoicePaymentPage(INPUT);
        assert.deepEqual(opened.payableUntil, new Date('2026-12-16T09:00:00Z'));

        mock.timers.setTime(Date.now() + DAY_MS - 1);
        assert.deepEqual(await gateway.findInvoicePaymentPage(asked(opened)), { status: 'open' });

        mock.timers.setTime(Date.now() + 1);
        assert.deepEqual(await gateway.findInvoicePaymentPage(asked(opened)), { status: 'ended' });
        assert.throws(() => gateway.payPage(opened.pageRef), /ran out at 2026-12-16T09:00:00.000Z/);
    });

    test('a page paid before its end is found paid after it', async () => {
        mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-15T09:00:00Z') });
        const gateway = new DevPaymentGateway();
        const opened = await gateway.openInvoicePaymentPage(INPUT);
        gateway.payPage(opened.pageRef);

        mock.timers.setTime(Date.now() + 2 * DAY_MS);

        const found = await gateway.findInvoicePaymentPage(asked(opened));
        assert.equal(found.status, 'succeeded');
    });

    test('of a process that restarted is over, and cannot be paid', async () => {
        const opened = await new DevPaymentGateway().openInvoicePaymentPage(INPUT);
        const restarted = new DevPaymentGateway();

        assert.deepEqual(await restarted.findInvoicePaymentPage(asked(opened)), {
            status: 'ended',
        });
        assert.throws(() => restarted.payPage(opened.pageRef), /holds no page 'dev_page_/);
    });

    test('is not answered for under the key of another', async () => {
        const gateway = new DevPaymentGateway();
        const opened = await gateway.openInvoicePaymentPage(INPUT);

        await assert.rejects(
            gateway.findInvoicePaymentPage(asked(opened, invoicePaymentPageKeyOf('invoice-2', 1))),
            /another key than saasicat:page:invoice-2:1/,
        );
    });

    test('is not paid with what it does not offer', async () => {
        const gateway = new DevPaymentGateway();
        const opened = await gateway.openInvoicePaymentPage({ ...INPUT, methods: ['card'] });

        assert.throws(() => gateway.payPage(opened.pageRef, 'sepa_debit'), /offers card/);
        assert.deepEqual(await gateway.findInvoicePaymentPage(asked(opened)), { status: 'open' });
    });
});
