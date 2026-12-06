// What the operator reads of a subscriber's reduction: the status the run
// decides by, with every claim reduced to what the subscriber's documents
// name — a number, an amount, a day in the installation's zone — and every
// record without the references a gateway knows the subscriber by.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { adminSubscriberShrinkOf } from '../dist/index.js';

const BERLIN = 'Europe/Berlin';
const at = (iso) => new Date(iso);

const FORGOTTEN = {
    contact: ['addressLine1', 'invoiceEmail'],
    paymentMethods: 2,
    paymentMethodSetups: 0,
    notices: 1,
    gatewayCustomers: [{ gatewayAccount: 'stripe-main', count: 1 }],
};

const statusOf = (status) => adminSubscriberShrinkOf(status, [], BERLIN).status;

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a claim, as the operator reads it', () => {
    const claimOf = (claim) => statusOf({ kind: 'held', claims: [claim] }).claims[0];

    test('names an invoice that owes by its number, with what it owes and in which currency', () => {
        assert.deepEqual(
            claimOf({
                kind: 'invoice-owed',
                invoiceId: 'inv-1',
                number: 'RE-2026-0012',
                owed: 119,
                currency: 'EUR',
            }),
            { kind: 'invoice-owed', number: 'RE-2026-0012', owed: 119, currency: 'EUR' },
        );
    });

    test('names an invoice to refund by its number, and a credit by what is open of it', () => {
        assert.deepEqual(
            [
                claimOf({ kind: 'invoice-to-refund', invoiceId: 'inv-2', number: 'RE-2026-0013' }),
                claimOf({ kind: 'credit-to-refund', creditId: 'cr-1', open: 20, currency: 'EUR' }),
            ],
            [
                { kind: 'invoice-to-refund', number: 'RE-2026-0013' },
                { kind: 'credit-to-refund', open: 20, currency: 'EUR' },
            ],
        );
    });

    test('names a refund the gateway has not settled by its amount and currency', () => {
        assert.deepEqual(
            claimOf({ kind: 'refund-pending', refundId: 're-1', amount: 40, currency: 'EUR' }),
            { kind: 'refund-pending', amount: 40, currency: 'EUR' },
        );
    });

    test('names charges on no invoice yet by the day they were booked on, in the installation’s zone', () => {
        assert.deepEqual(
            claimOf({
                kind: 'charge-to-invoice',
                subscriptionId: 'sub-1',
                // Half past midnight on 1 December in Berlin.
                bookedAt: at('2026-11-30T23:30:00.000Z'),
            }),
            { kind: 'charge-to-invoice', bookedOn: '2026-12-01' },
        );
    });

    test('names the last whole day a payment can be reversed on, in the installation’s zone', () => {
        const lastDay = (iso) =>
            claimOf({ kind: 'payment-reversible', paymentId: 'pay-1', until: at(iso) });

        assert.deepEqual(
            [
                // The period ends at midnight in Berlin after 3 May: 3 May counts in full.
                lastDay('2027-05-03T22:00:00.000Z'),
                // A minute earlier 3 May is not held to its end, so 2 May is the last.
                lastDay('2027-05-03T21:59:00.000Z'),
                // An end written in UTC, two in the morning of 4 May in Berlin.
                lastDay('2027-05-04T00:00:00.000Z'),
            ],
            [
                { kind: 'payment-reversible', lastDay: '2027-05-03' },
                { kind: 'payment-reversible', lastDay: '2027-05-02' },
                { kind: 'payment-reversible', lastDay: '2027-05-03' },
            ],
        );
    });

    test('carries no identifier of the platform’s or of a gateway', () => {
        const claims = statusOf({
            kind: 'held',
            claims: [
                { kind: 'charge-to-invoice', subscriptionId: 'sub-1', bookedAt: at('2026-12-01') },
                { kind: 'invoice-owed', invoiceId: 'inv-1', number: 'N', owed: 1, currency: 'EUR' },
                { kind: 'invoice-to-refund', invoiceId: 'inv-2', number: 'M' },
                { kind: 'credit-to-refund', creditId: 'cr-1', open: 1, currency: 'EUR' },
                { kind: 'refund-pending', refundId: 're-1', amount: 1, currency: 'EUR' },
                { kind: 'payment-reversible', paymentId: 'pay-1', until: at('2027-05-03') },
            ],
        }).claims;

        const keys = new Set(claims.flatMap((claim) => Object.keys(claim)));
        for (const key of ['subscriptionId', 'invoiceId', 'creditId', 'refundId', 'paymentId']) {
            assert.equal(keys.has(key), false, `${key} is handed out`);
        }
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('where a reduction stands, as the operator reads it', () => {
    test('is the status as decided, for a status that says nothing more', () => {
        for (const kind of ['live', 'nothing-held', 'due']) {
            assert.deepEqual(statusOf({ kind }), { kind });
        }
        assert.deepEqual(statusOf({ kind: 'halted', halt: 'installation-differs' }), {
            kind: 'halted',
            halt: 'installation-differs',
        });
    });

    test('writes the moments of one under way as text, with its last failure', () => {
        assert.deepEqual(
            statusOf({
                kind: 'running',
                startedAt: at('2027-05-04T02:15:00.000Z'),
                customersLeft: 1,
                lastFailure: { code: 'timeout', at: at('2027-05-04T02:16:00.000Z') },
            }),
            {
                kind: 'running',
                startedAt: '2027-05-04T02:15:00.000Z',
                customersLeft: 1,
                lastFailure: { code: 'timeout', at: '2027-05-04T02:16:00.000Z' },
            },
        );
        assert.equal(
            statusOf({
                kind: 'running',
                startedAt: at('2027-05-04T02:15:00.000Z'),
                customersLeft: 0,
                lastFailure: null,
            }).lastFailure,
            null,
        );
    });

    test('says what a reduced subscriber lost, and when', () => {
        assert.deepEqual(
            statusOf({
                kind: 'shrunk',
                closedAt: at('2027-05-04T02:17:00.000Z'),
                forgotten: FORGOTTEN,
            }),
            { kind: 'shrunk', closedAt: '2027-05-04T02:17:00.000Z', forgotten: FORGOTTEN },
        );
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('the reductions of a subscriber, as the operator reads them', () => {
    const RECORD = {
        id: 'shrink-1',
        subscriberId: 'subscriber-1',
        startedAt: at('2027-05-04T02:15:00.000Z'),
        closedAt: at('2027-05-04T02:17:00.000Z'),
        outcome: 'shrunk',
        abandonedBecause: null,
        customers: [],
        forgotten: FORGOTTEN,
        attempts: 1,
        claimedAt: null,
        lastFailure: { code: 'timeout', at: at('2027-05-04T02:16:00.000Z') },
    };

    test('are handed out in the order given, with their numbers and without a reference', () => {
        const open = {
            ...RECORD,
            id: 'shrink-2',
            closedAt: null,
            outcome: null,
            forgotten: null,
            attempts: 0,
            lastFailure: null,
            customers: [
                {
                    gatewayAccount: 'stripe-main',
                    customerRef: 'cus_1',
                    paymentMethodRefs: ['pm_1'],
                    forgottenAt: null,
                },
            ],
        };

        const { records } = adminSubscriberShrinkOf({ kind: 'live' }, [open, RECORD], BERLIN);

        assert.deepEqual(records, [
            {
                startedAt: '2027-05-04T02:15:00.000Z',
                closedAt: null,
                outcome: null,
                abandonedBecause: null,
                forgotten: null,
                attempts: 0,
                lastFailure: null,
            },
            {
                startedAt: '2027-05-04T02:15:00.000Z',
                closedAt: '2027-05-04T02:17:00.000Z',
                outcome: 'shrunk',
                abandonedBecause: null,
                forgotten: FORGOTTEN,
                attempts: 1,
                lastFailure: { code: 'timeout', at: '2027-05-04T02:16:00.000Z' },
            },
        ]);
        assert.ok(!JSON.stringify(records).includes('cus_1'), 'a gateway reference is handed out');
    });

    test('say why an abandoned one was abandoned', () => {
        const [abandoned] = adminSubscriberShrinkOf(
            { kind: 'live' },
            [{ ...RECORD, outcome: 'abandoned', abandonedBecause: 'tenant-linked' }],
            BERLIN,
        ).records;

        assert.deepEqual(
            [abandoned.outcome, abandoned.abandonedBecause],
            ['abandoned', 'tenant-linked'],
        );
    });
});
