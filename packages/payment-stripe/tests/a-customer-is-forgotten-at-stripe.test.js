// The Stripe side of reducing a subscriber to what its documents need: every
// payment method that is still the customer's is detached, then the customer
// is deleted. What is gone already is done — a run that stopped halfway, or an
// answer that was lost, is repeated —, a payment method that is no longer this
// customer's is left alone, and anything Stripe cannot confirm is thrown, so
// nothing is forgotten on the platform's side for a customer that may still be
// there.
//
// Run against a local server standing in for Stripe's API, so the requests are
// read as they go over the wire.

import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';

import Stripe from 'stripe';

import { StripePaymentGateway } from '../dist/index.js';
import { fakeStripe, reply } from './support/fake-stripe.js';

const open = [];
afterEach(async () => {
    for (const server of open.splice(0)) await server.close();
});

/** A gateway over a local Stripe, with the routes a test needs. */
async function gatewayOver(routes) {
    const server = await fakeStripe(routes);
    open.push(server);
    const gateway = new StripePaymentGateway({
        secretKey: 'sk_test_unused',
        webhookSecret: 'whsec_test_secret',
        currency: 'EUR',
        client: server.client,
    });
    return { ...server, gateway, asked: () => server.requests.map(askedOf) };
}

const askedOf = ({ method, path }) => `${method} ${path}`;

/** A payment method as Stripe answers it, attached to `customer` or to none. */
const method = (id, customer = 'cus_1') => ({
    id,
    object: 'payment_method',
    type: 'card',
    customer,
});

/** Stripe's answer for an id it does not know. */
const GONE = reply(404, {
    error: { type: 'invalid_request_error', code: 'resource_missing', message: 'No such resource' },
});
const DELETED = { id: 'cus_1', object: 'customer', deleted: true };

/** The routes of a customer with the two payment methods `pm_card` and `pm_debit`. */
const aCustomerWithTwoMethods = (overrides = {}) => ({
    'GET /v1/payment_methods/pm_card': method('pm_card'),
    'POST /v1/payment_methods/pm_card/detach': method('pm_card', null),
    'GET /v1/payment_methods/pm_debit': method('pm_debit'),
    'POST /v1/payment_methods/pm_debit/detach': method('pm_debit', null),
    'DELETE /v1/customers/cus_1': DELETED,
    ...overrides,
});

const TWO = { customerRef: 'cus_1', paymentMethodRefs: ['pm_card', 'pm_debit'] };

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a customer is forgotten at Stripe', () => {
    test('each payment method is detached, then the customer is deleted', async () => {
        const ctx = await gatewayOver(aCustomerWithTwoMethods());

        await ctx.gateway.forgetCustomer(TWO);

        assert.deepEqual(ctx.asked(), [
            'GET /v1/payment_methods/pm_card',
            'POST /v1/payment_methods/pm_card/detach',
            'GET /v1/payment_methods/pm_debit',
            'POST /v1/payment_methods/pm_debit/detach',
            'DELETE /v1/customers/cus_1',
        ]);
    });

    test('a customer with no payment method is deleted all the same', async () => {
        const ctx = await gatewayOver({ 'DELETE /v1/customers/cus_1': DELETED });

        await ctx.gateway.forgetCustomer({ customerRef: 'cus_1', paymentMethodRefs: [] });

        assert.deepEqual(ctx.asked(), ['DELETE /v1/customers/cus_1']);
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('what is gone already is done', () => {
    test('a payment method Stripe no longer knows is passed over', async () => {
        const ctx = await gatewayOver(
            aCustomerWithTwoMethods({ 'GET /v1/payment_methods/pm_card': GONE }),
        );

        await ctx.gateway.forgetCustomer(TWO);

        assert.deepEqual(ctx.asked(), [
            'GET /v1/payment_methods/pm_card',
            'GET /v1/payment_methods/pm_debit',
            'POST /v1/payment_methods/pm_debit/detach',
            'DELETE /v1/customers/cus_1',
        ]);
    });

    test('a payment method that vanished between the read and the detaching is passed over', async () => {
        const ctx = await gatewayOver(
            aCustomerWithTwoMethods({ 'POST /v1/payment_methods/pm_card/detach': GONE }),
        );

        await ctx.gateway.forgetCustomer(TWO);

        assert.equal(ctx.asked().at(-1), 'DELETE /v1/customers/cus_1');
    });

    test('a customer deleted already resolves, as a repeat after a lost answer finds it', async () => {
        const ctx = await gatewayOver({
            'GET /v1/payment_methods/pm_card': GONE,
            'GET /v1/payment_methods/pm_debit': GONE,
            'DELETE /v1/customers/cus_1': GONE,
        });

        await ctx.gateway.forgetCustomer(TWO);

        assert.equal(ctx.asked().at(-1), 'DELETE /v1/customers/cus_1');
    });

    test('a run that stopped after the first payment method does the rest', async () => {
        const ctx = await gatewayOver(
            aCustomerWithTwoMethods({ 'GET /v1/payment_methods/pm_card': method('pm_card', null) }),
        );

        await ctx.gateway.forgetCustomer(TWO);

        assert.deepEqual(ctx.asked(), [
            'GET /v1/payment_methods/pm_card',
            'GET /v1/payment_methods/pm_debit',
            'POST /v1/payment_methods/pm_debit/detach',
            'DELETE /v1/customers/cus_1',
        ]);
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a payment method that is no longer this customer’s', () => {
    for (const [what, attachedTo] of [
        ['detached already', null],
        ['attached to another customer', 'cus_other'],
        ['attached to another customer, read with the customer expanded', { id: 'cus_other' }],
    ]) {
        test(`is not detached where it is ${what}`, async () => {
            const ctx = await gatewayOver(
                aCustomerWithTwoMethods({
                    'GET /v1/payment_methods/pm_card': method('pm_card', attachedTo),
                }),
            );

            await ctx.gateway.forgetCustomer(TWO);

            assert.equal(ctx.asked().includes('POST /v1/payment_methods/pm_card/detach'), false);
            assert.equal(ctx.asked().includes('POST /v1/payment_methods/pm_debit/detach'), true);
            assert.equal(ctx.asked().at(-1), 'DELETE /v1/customers/cus_1');
        });
    }
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('what Stripe cannot confirm is thrown, and the customer is not reported gone', () => {
    const FAILED = reply(500, { error: { type: 'api_error', message: 'Something went wrong' } });
    const REFUSED = reply(404, {
        error: {
            type: 'invalid_request_error',
            code: 'account_invalid',
            message: 'No such account',
        },
    });

    for (const [what, routes, last] of [
        [
            'reading a payment method fails',
            { 'GET /v1/payment_methods/pm_card': FAILED },
            'GET /v1/payment_methods/pm_card',
        ],
        [
            'detaching a payment method fails',
            { 'POST /v1/payment_methods/pm_debit/detach': FAILED },
            'POST /v1/payment_methods/pm_debit/detach',
        ],
        [
            'deleting the customer fails',
            { 'DELETE /v1/customers/cus_1': FAILED },
            'DELETE /v1/customers/cus_1',
        ],
        [
            'a 404 says something else than that it is gone',
            { 'DELETE /v1/customers/cus_1': REFUSED },
            'DELETE /v1/customers/cus_1',
        ],
    ]) {
        test(`where ${what}, with nothing asked after it`, async () => {
            const ctx = await gatewayOver(aCustomerWithTwoMethods(routes));

            await assert.rejects(
                ctx.gateway.forgetCustomer(TWO),
                (error) => error instanceof Stripe.errors.StripeError,
            );

            assert.equal(ctx.asked().at(-1), last);
        });
    }
});
