// The record of a subscriber's reduction is the proof of what was forgotten.
// Both adapters read its row back through one mapping, which names every
// column, reads the two JSON columns member by member, and stops at a value
// the platform does not write — naming the table and the row — rather than
// showing an operator a reduction that says something else than its row.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    gatewayCustomersColumn,
    toSubscriberShrinkRecord,
    withCustomerForgotten,
} from '../dist/index.js';

const at = (iso) => new Date(iso);
const STARTED = at('2027-03-08T02:15:00.000Z');
const FORGOTTEN_AT = at('2027-03-08T02:15:04.000Z');

/** A customer at the gateway a reduction sets out to forget. */
const customer = (overrides = {}) => ({
    gatewayAccount: 'stripe-main',
    customerRef: 'cus_1',
    paymentMethodRefs: ['pm_1', 'pm_2'],
    forgottenAt: null,
    ...overrides,
});

/** The row of a reduction under way, with one customer to forget. */
const row = (overrides = {}) => ({
    id: 'shrink-1',
    subscriberId: 'subscriber-1',
    startedAt: STARTED,
    claimedAt: null,
    closedAt: null,
    outcome: null,
    abandonedBecause: null,
    customers: gatewayCustomersColumn([customer()]),
    forgotten: null,
    attempts: 0,
    lastFailureCode: null,
    lastFailureAt: null,
    ...overrides,
});

const FORGOTTEN = {
    contact: ['addressLine1', 'postalCode', 'city', 'invoiceEmail'],
    paymentMethods: 2,
    paymentMethodSetups: 1,
    notices: 7,
    gatewayCustomers: [{ gatewayAccount: 'stripe-main', count: 1 }],
};

describe('the row of a reduction under way', () => {
    test('reads back with its customers still to forget, and nothing it has not yet', () => {
        assert.deepEqual(toSubscriberShrinkRecord(row()), {
            id: 'shrink-1',
            subscriberId: 'subscriber-1',
            startedAt: STARTED,
            closedAt: null,
            outcome: null,
            abandonedBecause: null,
            customers: [customer()],
            forgotten: null,
            attempts: 0,
            claimedAt: null,
            lastFailure: null,
        });
    });

    test('reads the moment a customer was forgotten back as a moment', () => {
        const written = gatewayCustomersColumn([
            customer({ forgottenAt: FORGOTTEN_AT }),
            customer({ customerRef: 'cus_2', paymentMethodRefs: [] }),
        ]);
        assert.equal(written[0].forgottenAt, '2027-03-08T02:15:04.000Z');

        assert.deepEqual(toSubscriberShrinkRecord(row({ customers: written })).customers, [
            customer({ forgottenAt: FORGOTTEN_AT }),
            customer({ customerRef: 'cus_2', paymentMethodRefs: [] }),
        ]);
    });

    test('reads the run that holds it and the failure it met last', () => {
        const claimedAt = at('2027-03-08T02:30:00.000Z');
        const record = toSubscriberShrinkRecord(
            row({
                claimedAt,
                attempts: 3,
                lastFailureCode: 'gateway-unreachable',
                lastFailureAt: claimedAt,
            }),
        );

        assert.deepEqual(
            [record.claimedAt, record.attempts, record.lastFailure],
            [claimedAt, 3, { code: 'gateway-unreachable', at: claimedAt }],
        );
    });
});

describe('the row of a reduction that closed', () => {
    const closedAt = at('2027-03-08T02:16:00.000Z');

    test('as shrunk reads back what it forgot, in numbers, and no customer', () => {
        const record = toSubscriberShrinkRecord(
            row({ closedAt, outcome: 'shrunk', customers: [], forgotten: FORGOTTEN }),
        );

        assert.deepEqual(
            [record.closedAt, record.outcome, record.abandonedBecause, record.customers],
            [closedAt, 'shrunk', null, []],
        );
        assert.deepEqual(record.forgotten, FORGOTTEN);
    });

    for (const because of ['tenant-linked', 'claim-arose']) {
        test(`as abandoned reads back why: ${because}`, () => {
            const record = toSubscriberShrinkRecord(
                row({ closedAt, outcome: 'abandoned', abandonedBecause: because, customers: [] }),
            );

            assert.deepEqual(
                [record.outcome, record.abandonedBecause, record.forgotten],
                ['abandoned', because, null],
            );
        });
    }
});

describe('a row holding what the platform does not write', () => {
    for (const [what, overrides, named] of [
        ['an outcome it does not know', { outcome: 'erased' }, /outcome 'erased'/],
        [
            'a reason to abandon it does not know',
            { abandonedBecause: 'operator' },
            /abandonedBecause 'operator'/,
        ],
        ['customers that are no list', { customers: { cus_1: true } }, /holds customers/],
        ['a customer that is no object', { customers: ['cus_1'] }, /holds customers/],
        [
            'a customer without its account',
            { customers: [{ ...customer(), gatewayAccount: '' }] },
            /holds customers/,
        ],
        [
            'a customer whose payment methods are no list of references',
            { customers: [{ ...customer(), paymentMethodRefs: [1] }] },
            /holds customers/,
        ],
        [
            'a customer forgotten at no moment',
            { customers: [{ ...customer(), forgottenAt: 'yesterday' }] },
            /holds customers/,
        ],
        ['forgotten that is no object', { forgotten: [] }, /holds forgotten/],
        [
            'forgotten with a count that is none',
            { forgotten: { ...FORGOTTEN, notices: -1 } },
            /holds forgotten/,
        ],
        [
            'forgotten naming a field a reduction keeps',
            { forgotten: { ...FORGOTTEN, contact: ['country'] } },
            /forgotten 'country'/,
        ],
        [
            'forgotten with a gateway count that is no number',
            { forgotten: { ...FORGOTTEN, gatewayCustomers: [{ gatewayAccount: 'main' }] } },
            /holds forgotten/,
        ],
        ['a failure code without its moment', { lastFailureCode: 'x' }, /last failure/],
        ['a failure moment without its code', { lastFailureAt: STARTED }, /last failure/],
    ]) {
        test(`is refused for ${what}, naming the table and the row`, () => {
            assert.throws(
                () => toSubscriberShrinkRecord(row(overrides)),
                (error) => {
                    assert.match(error.message, /subscriber_shrinks row 'shrink-1'/);
                    assert.match(error.message, named);
                    return true;
                },
            );
        });
    }
});

describe('a customer the gateway confirmed gone', () => {
    const customers = [
        customer(),
        customer({ gatewayAccount: 'stripe-old' }),
        customer({ customerRef: 'cus_2' }),
    ];

    test('carries the moment, and no other customer does', () => {
        assert.deepEqual(withCustomerForgotten(customers, 'stripe-main', 'cus_1', FORGOTTEN_AT), [
            customer({ forgottenAt: FORGOTTEN_AT }),
            customer({ gatewayAccount: 'stripe-old' }),
            customer({ customerRef: 'cus_2' }),
        ]);
    });

    test('keeps the first moment where it is confirmed again', () => {
        const once = withCustomerForgotten(customers, 'stripe-main', 'cus_1', FORGOTTEN_AT);

        assert.equal(
            withCustomerForgotten(once, 'stripe-main', 'cus_1', at('2027-03-09T00:00:00.000Z')),
            null,
        );
    });

    test('changes nothing where the reduction names no such customer', () => {
        assert.equal(withCustomerForgotten(customers, 'stripe-main', 'cus_9', FORGOTTEN_AT), null);
        assert.equal(withCustomerForgotten(customers, 'stripe-new', 'cus_1', FORGOTTEN_AT), null);
        assert.equal(withCustomerForgotten([], 'stripe-main', 'cus_1', FORGOTTEN_AT), null);
    });
});
