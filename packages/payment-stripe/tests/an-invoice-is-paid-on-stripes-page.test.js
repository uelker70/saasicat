// The Stripe side of a page an invoice is paid on by whoever is sent there:
// the checkout session it opens and what that shows of the subscriber, what
// Stripe's reports about a payment on it say, and what became of a page when
// asked. The person is present and may try again, so a refused card or a bank
// that still waits for a confirmation is no outcome while the page is open.
//
// Run against a local server standing in for Stripe's API, so the requests are
// read as they go over the wire, with callbacks signed as Stripe signs them.

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { invoicePaymentPageKeyOf } from '@saasicat/core';

import { StripePaymentGateway } from '../dist/index.js';
import { chargeBy, fakeStripe, reply, signedCallback } from './support/fake-stripe.js';

const WEBHOOK_SECRET = 'whsec_test_pages';
const KEY = invoicePaymentPageKeyOf('invoice-1', 1);
const EXPIRES_AT = 1_789_086_400;

const INPUT = {
    attemptKey: KEY,
    invoiceId: 'invoice-1',
    invoiceNumber: 'R-2026-00412',
    amountCents: 5900,
    currency: 'EUR',
    methods: ['card', 'sepa_debit'],
    successUrl: 'https://app.example.com/payment?state=completed',
    cancelUrl: 'https://app.example.com/payment?state=cancelled',
};

/** The payment intent of a page, as Stripe answers it now. */
const intent = (status, overrides = {}) => ({
    id: 'pi_1',
    object: 'payment_intent',
    status,
    amount: 5900,
    amount_received: status === 'succeeded' ? 5900 : 0,
    currency: 'eur',
    metadata: { saasicat_attempt: KEY, saasicat_invoice: 'invoice-1' },
    last_payment_error: null,
    latest_charge: null,
    cancellation_reason: null,
    ...overrides,
});

const DECLINED = {
    last_payment_error: { code: 'card_declined', decline_code: 'insufficient_funds' },
};

/** The page's session, as Stripe answers it now. Its intent exists once somebody tried to pay. */
const session = (status, paymentIntent = null, overrides = {}) => ({
    id: 'cs_1',
    object: 'checkout.session',
    mode: 'payment',
    status,
    url: status === 'open' ? 'https://checkout.stripe.com/c/pay/cs_1' : null,
    expires_at: EXPIRES_AT,
    metadata: { saasicat_attempt: KEY, saasicat_invoice: 'invoice-1' },
    payment_intent: paymentIntent,
    ...overrides,
});

const listOf = (...data) => ({
    object: 'list',
    data,
    has_more: false,
    url: '/v1/checkout/sessions',
});

const open = [];
afterEach(async () => {
    for (const server of open.splice(0)) await server.close();
});

async function gatewayOver(routes) {
    const server = await fakeStripe(routes);
    open.push(server);
    return {
        ...server,
        gateway: new StripePaymentGateway({
            secretKey: 'sk_test_unused',
            webhookSecret: WEBHOOK_SECRET,
            currency: 'EUR',
            client: server.client,
        }),
    };
}

/** What the gateway reads of an event about `object`, delivered as Stripe signs it. */
const read = (ctx, type, object) =>
    ctx.gateway.readCallback(
        signedCallback(
            { id: 'evt_1', object: 'event', type, created: 1_789_000_000, data: { object } },
            WEBHOOK_SECRET,
        ),
    );

const pathsOf = (ctx) => ctx.requests.map((request) => `${request.method} ${request.path}`);

describe('opening the page', () => {
    test('asks for the amount under the number, and says nothing else of the subscriber', async () => {
        const ctx = await gatewayOver({ 'POST /v1/checkout/sessions': session('open') });

        const opened = await ctx.gateway.openInvoicePaymentPage(INPUT);

        assert.deepEqual(opened, {
            pageRef: 'cs_1',
            url: 'https://checkout.stripe.com/c/pay/cs_1',
            payableUntil: new Date(EXPIRES_AT * 1000),
        });
        assert.equal(ctx.requests.length, 1);
        // Every field, so that a customer, an address to fill in, an end of its
        // own or anything else added to the request shows here.
        assert.deepEqual(ctx.requests[0].body, {
            mode: 'payment',
            'payment_method_types[0]': 'card',
            'payment_method_types[1]': 'sepa_debit',
            'line_items[0][quantity]': '1',
            'line_items[0][price_data][currency]': 'eur',
            'line_items[0][price_data][unit_amount]': '5900',
            'line_items[0][price_data][product_data][name]': 'R-2026-00412',
            'adaptive_pricing[enabled]': 'false',
            success_url: INPUT.successUrl,
            cancel_url: INPUT.cancelUrl,
            'metadata[saasicat_attempt]': KEY,
            'metadata[saasicat_invoice]': 'invoice-1',
            'payment_intent_data[description]': 'R-2026-00412',
            'payment_intent_data[metadata][saasicat_attempt]': KEY,
            'payment_intent_data[metadata][saasicat_invoice]': 'invoice-1',
        });
    });

    test('a request repeated under the same key answers the same page', async () => {
        const byKey = new Map();
        const ctx = await gatewayOver({
            'POST /v1/checkout/sessions': ({ headers }) => {
                const key = headers['idempotency-key'];
                if (!byKey.has(key)) {
                    byKey.set(key, session('open', null, { id: `cs_${byKey.size + 1}` }));
                }
                return byKey.get(key);
            },
        });

        const first = await ctx.gateway.openInvoicePaymentPage(INPUT);
        const again = await ctx.gateway.openInvoicePaymentPage(INPUT);

        assert.deepEqual(again, first);
        assert.deepEqual([...byKey.keys()], [KEY]);
    });

    test("an invoice in another currency than the account's is refused without a request", async () => {
        const ctx = await gatewayOver({});

        await assert.rejects(
            ctx.gateway.openInvoicePaymentPage({ ...INPUT, currency: 'CHF' }),
            /R-2026-00412 is in CHF, and this account takes EUR/,
        );
        assert.deepEqual(ctx.requests, []);
    });

    test('a page without an address, or with one that is not https, is not handed on', async () => {
        for (const [url, sentence] of [
            [null, /without a URL/],
            ['http://checkout.stripe.com/c/pay/cs_1', /not https/],
        ]) {
            const ctx = await gatewayOver({
                'POST /v1/checkout/sessions': session('open', null, { url }),
            });

            await assert.rejects(ctx.gateway.openInvoicePaymentPage(INPUT), sentence);
        }
    });

    test('what Stripe refuses is thrown, as Stripe reported it', async () => {
        const refusal = {
            error: { type: 'invalid_request_error', message: 'No sepa_debit here.' },
        };
        const ctx = await gatewayOver({ 'POST /v1/checkout/sessions': reply(400, refusal) });

        await assert.rejects(ctx.gateway.openInvoicePaymentPage(INPUT), /No sepa_debit here/);
    });
});

// @requirement SC-PRIC-029 — A payment is recorded against its invoice once the gateway has confirmed it
describe('what Stripe reports about a payment on the page', () => {
    for (const [paidWith, status, expected] of [
        ['card', 'succeeded', { status: 'succeeded', amountCents: 5900, currency: 'EUR' }],
        ['sepa_debit', 'processing', { status: 'pending' }],
        ['sepa_debit', 'succeeded', { status: 'succeeded', amountCents: 5900, currency: 'EUR' }],
    ]) {
        test(`${status} by ${paidWith} is reported for the page, without asking about its session`, async () => {
            const paid = intent(status, { latest_charge: chargeBy(paidWith) });
            const ctx = await gatewayOver({ 'GET /v1/payment_intents/pi_1': paid });

            const reported = await read(ctx, `payment_intent.${status}`, paid);

            assert.deepEqual(reported, {
                kind: 'collection-reported',
                eventId: 'evt_1',
                occurredAt: new Date(1_789_000_000 * 1000),
                attemptKey: KEY,
                outcome: { ...expected, paymentRef: 'pi_1', paymentMethodType: paidWith },
            });
            assert.deepEqual(pathsOf(ctx), ['GET /v1/payment_intents/pi_1']);
        });
    }

    for (const [name, type, tried] of [
        [
            'a card refused',
            'payment_intent.payment_failed',
            intent('requires_payment_method', DECLINED),
        ],
        [
            "a confirmation the payer's bank waits for",
            'payment_intent.payment_failed',
            intent('requires_action'),
        ],
        [
            'a payment about to be confirmed',
            'payment_intent.payment_failed',
            intent('requires_confirmation'),
        ],
        [
            'a payment about to be captured',
            'payment_intent.payment_failed',
            intent('requires_capture'),
        ],
    ]) {
        test(`${name} while the page is open is no outcome`, async () => {
            const ctx = await gatewayOver({
                'GET /v1/payment_intents/pi_1': tried,
                'GET /v1/checkout/sessions': listOf(session('open', tried)),
            });

            const reported = await read(ctx, type, tried);

            assert.deepEqual(reported, {
                kind: 'unhandled',
                eventId: 'evt_1',
                occurredAt: new Date(1_789_000_000 * 1000),
                type: `${type} (payment intent pi_1 is '${tried.status}', and its page not over)`,
            });
            assert.deepEqual(ctx.requests[1].query, {
                payment_intent: 'pi_1',
                limit: '1',
                'expand[0]': 'data.payment_intent.latest_charge',
            });
        });
    }

    test('a second card that pays after one was refused is reported as the payment', async () => {
        let now = intent('requires_payment_method', DECLINED);
        const ctx = await gatewayOver({
            'GET /v1/payment_intents/pi_1': () => now,
            'GET /v1/checkout/sessions': () => listOf(session('open', now)),
        });
        const refused = await read(ctx, 'payment_intent.payment_failed', now);
        now = intent('succeeded', { latest_charge: chargeBy('card') });

        const paid = await read(ctx, 'payment_intent.succeeded', now);

        assert.equal(refused.kind, 'unhandled');
        assert.deepEqual([paid.kind, paid.outcome.status], ['collection-reported', 'succeeded']);
    });

    test('a payment that arrives between the two reads is reported, not the refusal before it', async () => {
        const paid = intent('succeeded', { latest_charge: chargeBy('card') });
        const ctx = await gatewayOver({
            'GET /v1/payment_intents/pi_1': intent('requires_payment_method', DECLINED),
            'GET /v1/checkout/sessions': listOf(session('complete', paid)),
        });

        const reported = await read(ctx, 'payment_intent.payment_failed', paid);

        assert.equal(reported.outcome.status, 'succeeded');
    });

    test('a direct debit the bank refused, on a page that is over, failed with its reason', async () => {
        const refused = intent('requires_payment_method', {
            latest_charge: { ...chargeBy('sepa_debit'), failure_code: 'account_closed' },
        });
        const ctx = await gatewayOver({
            'GET /v1/payment_intents/pi_1': refused,
            'GET /v1/checkout/sessions': listOf(session('complete', refused)),
        });

        const reported = await read(ctx, 'payment_intent.payment_failed', refused);

        assert.deepEqual(reported.outcome, {
            status: 'failed',
            paymentRef: 'pi_1',
            reason: 'payment-method-unusable',
            gatewayCode: 'account_closed',
        });
    });

    test('a page that ran out is reported as failed, with no payment made on it', async () => {
        const canceled = intent('canceled', DECLINED);
        const ctx = await gatewayOver({
            'GET /v1/payment_intents/pi_1': canceled,
            'GET /v1/checkout/sessions': listOf(session('expired', canceled)),
        });

        const reported = await read(ctx, 'payment_intent.canceled', canceled);

        assert.equal(reported.attemptKey, KEY);
        assert.deepEqual(reported.outcome, {
            status: 'failed',
            paymentRef: null,
            reason: 'other',
            gatewayCode: 'expired',
        });
    });

    test('an intent Stripe lists no session for ends no page, and fails no delivery', async () => {
        const refused = intent('requires_payment_method', DECLINED);
        const ctx = await gatewayOver({
            'GET /v1/payment_intents/pi_1': refused,
            'GET /v1/checkout/sessions': listOf(),
        });

        const reported = await read(ctx, 'payment_intent.payment_failed', refused);

        assert.equal(reported.kind, 'unhandled');
    });

    test("a collection's refusal is reported without asking about a session", async () => {
        const collected = intent('requires_payment_method', {
            ...DECLINED,
            metadata: { saasicat_attempt: 'saasicat:collect:invoice-1:1' },
        });
        const ctx = await gatewayOver({ 'GET /v1/payment_intents/pi_1': collected });

        const reported = await read(ctx, 'payment_intent.payment_failed', collected);

        assert.equal(reported.outcome.status, 'failed');
        assert.deepEqual(pathsOf(ctx), ['GET /v1/payment_intents/pi_1']);
    });

    test('the end of its session needs nothing: the page is asked about', async () => {
        const ctx = await gatewayOver({});

        for (const type of ['checkout.session.completed', 'checkout.session.expired']) {
            const reported = await read(ctx, type, session('complete'));

            assert.equal(reported.kind, 'unhandled');
        }
    });
});

describe('money paid on the page that goes back', () => {
    // @requirement SC-PRIC-083 — A credit is paid out by the operator, and never offset against a later invoice
    test("a refund names the page's key", async () => {
        const ctx = await gatewayOver({
            'GET /v1/refunds/re_1': {
                id: 're_1',
                object: 'refund',
                amount: 900,
                currency: 'eur',
                status: 'succeeded',
                payment_intent: intent('succeeded'),
            },
        });

        const reported = await read(ctx, 'refund.created', { id: 're_1', object: 'refund' });

        assert.equal(reported.attemptKey, KEY);
        assert.deepEqual(reported.refund, {
            refundRef: 're_1',
            paymentRef: 'pi_1',
            amountCents: 900,
            currency: 'EUR',
            status: 'succeeded',
        });
    });

    // @requirement SC-PRIC-084 — A returned debit or a chargeback is recorded, and what the payment settled opens again
    test("a chargeback names the page's key", async () => {
        const ctx = await gatewayOver({
            'GET /v1/disputes/du_1': {
                id: 'du_1',
                object: 'dispute',
                amount: 5900,
                currency: 'eur',
                status: 'needs_response',
                charge: 'ch_1',
                payment_intent: intent('succeeded'),
                balance_transactions: [
                    { id: 'txn_1', object: 'balance_transaction', amount: -5900, currency: 'eur' },
                ],
            },
        });

        const reported = await read(ctx, 'charge.dispute.funds_withdrawn', {
            id: 'du_1',
            object: 'dispute',
        });

        assert.equal(reported.attemptKey, KEY);
        assert.deepEqual(reported.reversal, {
            reversalRef: 'du_1',
            paymentRef: 'pi_1',
            withdrawnCents: 5900,
            reinstatedCents: 0,
            currency: 'EUR',
        });
    });
});

describe('what became of the page', () => {
    const PAGE = { pageRef: 'cs_1', attemptKey: KEY };

    for (const [name, found, expected] of [
        ['open, with nothing tried on it', session('open'), { status: 'open' }],
        [
            'open, with a card refused on it',
            session('open', intent('requires_payment_method', DECLINED)),
            { status: 'open' },
        ],
        [
            "open, while the payer's bank waits for a confirmation",
            session('open', intent('requires_action')),
            { status: 'open' },
        ],
        [
            'open, with a payment about to be confirmed',
            session('open', intent('requires_confirmation')),
            { status: 'open' },
        ],
        ['run out, with nothing tried on it', session('expired'), { status: 'ended' }],
        [
            'run out after a card was refused on it',
            session('expired', intent('canceled', DECLINED)),
            { status: 'ended' },
        ],
        [
            'paid by card',
            session('complete', intent('succeeded', { latest_charge: chargeBy('card') })),
            {
                status: 'succeeded',
                paymentRef: 'pi_1',
                amountCents: 5900,
                currency: 'EUR',
                paymentMethodType: 'card',
            },
        ],
        [
            'paid by a kind SaaSiCat does not know',
            session('complete', intent('succeeded', { latest_charge: chargeBy('klarna') })),
            {
                status: 'succeeded',
                paymentRef: 'pi_1',
                amountCents: 5900,
                currency: 'EUR',
                paymentMethodType: null,
            },
        ],
        [
            'paid, whatever its session says',
            session('expired', intent('succeeded', { latest_charge: chargeBy('card') })),
            {
                status: 'succeeded',
                paymentRef: 'pi_1',
                amountCents: 5900,
                currency: 'EUR',
                paymentMethodType: 'card',
            },
        ],
        [
            'with a direct debit on its way',
            session('complete', intent('processing', { latest_charge: chargeBy('sepa_debit') })),
            { status: 'pending', paymentRef: 'pi_1', paymentMethodType: 'sepa_debit' },
        ],
        [
            'with a direct debit the bank refused',
            session(
                'complete',
                intent('requires_payment_method', {
                    latest_charge: { ...chargeBy('sepa_debit'), failure_code: 'account_closed' },
                }),
            ),
            {
                status: 'failed',
                paymentRef: 'pi_1',
                reason: 'payment-method-unusable',
                gatewayCode: 'account_closed',
            },
        ],
    ]) {
        test(name, async () => {
            const ctx = await gatewayOver({ 'GET /v1/checkout/sessions/cs_1': found });

            assert.deepEqual(await ctx.gateway.findInvoicePaymentPage(PAGE), expected);
            assert.deepEqual(
                ctx.requests.map((request) => request.query),
                [{ 'expand[0]': 'payment_intent.latest_charge' }],
            );
        });
    }

    test('a page with the key of another, or with none, is refused', async () => {
        for (const metadata of [
            { saasicat_attempt: invoicePaymentPageKeyOf('invoice-2', 1) },
            {},
            null,
        ]) {
            const foreign = session('complete', intent('succeeded'), { metadata });
            const ctx = await gatewayOver({ 'GET /v1/checkout/sessions/cs_1': foreign });

            await assert.rejects(
                ctx.gateway.findInvoicePaymentPage(PAGE),
                /cs_1 carries another key than saasicat:page:invoice-1:1/,
            );
        }
    });

    test('a completed page whose payment Stripe does not show is refused rather than guessed', async () => {
        const unread = session('complete', 'pi_1');
        const ctx = await gatewayOver({ 'GET /v1/checkout/sessions/cs_1': unread });

        await assert.rejects(ctx.gateway.findInvoicePaymentPage(PAGE), /cs_1 is complete, and/);
    });
});
