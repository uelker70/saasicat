// What the operator reads of a subscriber once its tenants are gone: whether
// a claim still keeps its contact data and payment methods and which, whether
// it is due, held, under way or reduced, and every reduction recorded of it.
// Decided by what the run decides by, so the record never calls a subscriber
// due that the run keeps; a claim is named by the invoice and the day, never
// by an identifier.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { NotFoundException } from '@nestjs/common';
import { dayInZone, installationZoneOf } from '@saasicat/core';

import { InstallationMarkService, SubscriberShrinkReadingService } from '../dist/billing/index.js';
import { THIS_INSTALLATION } from './helpers/installation-mark.js';
import { COLLECTING_SETTINGS, FIRST_RUN, after, clockFrom } from './helpers/invoice-collection.js';
import { MAIN_ACCOUNT } from './helpers/payments.js';
import { paidASecondTime, refundOfAll } from './helpers/subscriber-payments.js';
import { LATER, OLD_ACCOUNT, aFormerCustomer } from './helpers/subscriber-shrinks.js';

const ZONE = installationZoneOf(COLLECTING_SETTINGS);

/** What the record reads of `customer` at `now`, over the stores the run works on. */
function readAt(customer, now = LATER, subscriberId = customer.id) {
    const reading = new SubscriberShrinkReadingService(
        customer.claims,
        customer.shrinks,
        new InstallationMarkService(customer.marks, THIS_INSTALLATION, null),
        COLLECTING_SETTINGS,
        customer.registry,
    );
    return reading.ofSubscriber(subscriberId, now);
}

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('what a subscriber without a tenant still keeps, as the operator reads it', () => {
    clockFrom(FIRST_RUN);

    test('is kept by a payment that can still be reversed, named by the last whole day of its period', async () => {
        const customer = await aFormerCustomer();
        const end = customer.payment.reversibleUntil;

        // The period ends at midnight in the installation's zone, so its
        // last moment lies on its last day.
        const lastMoment = new Date(end.getTime() - 1);

        const read = await readAt(customer, lastMoment);

        assert.deepEqual(read, {
            status: {
                kind: 'held',
                claims: [{ kind: 'payment-reversible', lastDay: dayInZone(lastMoment, ZONE) }],
            },
            records: [],
        });
    });

    test('is kept by an invoice that still owes, named by its number, what it owes and its currency', async () => {
        const customer = await aFormerCustomer({ paid: false });

        const { status } = await readAt(customer);

        assert.equal(status.kind, 'held');
        const [claim] = status.claims;
        assert.deepEqual(
            [claim.kind, claim.number, claim.currency, claim.owed > 0],
            ['invoice-owed', customer.invoice.number, customer.invoice.currency, true],
        );
        assert.deepEqual(Object.keys(claim).sort(), ['currency', 'kind', 'number', 'owed']);
    });

    test('is kept by a refund the gateway has not settled, named by its amount and currency', async () => {
        const customer = await aFormerCustomer();
        const twice = await paidASecondTime(customer, customer, after(FIRST_RUN, { minutes: 45 }));
        await customer.payments.recordRefund(
            refundOfAll(twice, 'PENDING', after(FIRST_RUN, { hours: 1 })),
        );

        const read = await readAt(customer);

        assert.deepEqual(read.status, {
            kind: 'held',
            claims: [{ kind: 'refund-pending', amount: twice.amount, currency: twice.currency }],
        });
    });

    test('is due from the moment the last reversal period ends, as the run reads it', async () => {
        const customer = await aFormerCustomer();
        const end = customer.payment.reversibleUntil;

        assert.equal((await readAt(customer, end)).status.kind, 'due');
        assert.deepEqual(await customer.run(end), {
            shrunk: 1,
            held: 0,
            halted: 0,
            failed: 0,
            abandoned: 0,
        });
    });

    test('says what was forgotten once the run reduced it, in numbers and with no reference', async () => {
        const customer = await aFormerCustomer();
        await customer.run();

        const read = await readAt(customer, after(LATER, { minutes: 15 }));

        const forgotten = {
            contact: ['addressLine1', 'postalCode', 'city', 'invoiceEmail'],
            paymentMethods: 1,
            paymentMethodSetups: 0,
            notices: 1,
            gatewayCustomers: [{ gatewayAccount: MAIN_ACCOUNT, count: 1 }],
        };
        assert.equal(read.status.kind, 'shrunk');
        assert.deepEqual(read.status.forgotten, forgotten);
        assert.equal(read.records.length, 1);
        assert.deepEqual(
            [read.records[0].outcome, read.records[0].forgotten, read.records[0].closedAt],
            ['shrunk', forgotten, read.status.closedAt],
        );
        assert.ok(!JSON.stringify(read).includes('cus_'), 'a gateway reference is handed out');
    });

    test('is held in a database that is not marked as the installation’s, as the run holds it', async () => {
        const customer = await aFormerCustomer({ marked: false });

        assert.deepEqual((await readAt(customer)).status, {
            kind: 'halted',
            halt: 'installation-unmarked',
        });
    });

    test('is held where a customer is at an account the installation no longer names', async () => {
        const customer = await aFormerCustomer({ accounts: [MAIN_ACCOUNT] });
        await customer.anOlderMethod();

        assert.deepEqual((await readAt(customer)).status, {
            kind: 'halted',
            halt: 'gateway-account-unconfigured',
        });
    });

    test('is under way after a run a gateway failed in: since when, what is left, and the failure by its code', async () => {
        const customer = await aFormerCustomer({
            answers: {
                [OLD_ACCOUNT]: async () => {
                    throw Object.assign(new Error('unreachable'), { code: 'api_connection_error' });
                },
            },
        });
        await customer.anOlderMethod();
        await customer.run();

        const read = await readAt(customer, after(LATER, { minutes: 5 }));

        assert.deepEqual(
            [read.status.kind, read.status.customersLeft, read.status.lastFailure.code],
            ['running', 1, 'api_connection_error'],
        );
        assert.equal(read.status.startedAt, read.records[0].startedAt);
        assert.deepEqual(
            [read.records[0].closedAt, read.records[0].outcome, read.records[0].attempts],
            [null, null, 1],
        );
    });

    test('says nothing is kept where nothing is', async () => {
        const customer = await aFormerCustomer();
        customer.subscriberRepository.forgetContact(customer.id, LATER);
        customer.paymentMethods.rows = [];

        assert.deepEqual(await readAt(customer), { status: { kind: 'nothing-held' }, records: [] });
    });

    test('says a subscriber with a tenant is live, whatever it holds', async () => {
        const customer = await aFormerCustomer();
        customer.subscriberRepository.linkTenant(customer.id, 't1-again', LATER);

        assert.deepEqual((await readAt(customer)).status, { kind: 'live' });
    });

    test('refuses a subscriber there is not, by code', async () => {
        const customer = await aFormerCustomer();

        await assert.rejects(
            () => readAt(customer, LATER, 'nobody'),
            (error) => {
                assert.ok(error instanceof NotFoundException);
                assert.equal(error.getResponse().code, 'SUBSCRIBER_NOT_FOUND');
                return true;
            },
        );
    });
});
