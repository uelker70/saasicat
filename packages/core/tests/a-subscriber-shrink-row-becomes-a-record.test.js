// The record of a subscriber's reduction is the proof of what was forgotten.
// Both adapters read its row back through one mapping, which names every
// column, reads the two JSON columns member by member, and stops at a value
// the platform does not write — naming the table and the row — rather than
// showing an operator a reduction that says something else than its row.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    contactHeldBy,
    forgottenCustomersOf,
    gatewayCustomersColumn,
    gatewayCustomersToForget,
    shrinkForgottenColumn,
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
        test(`as abandoned reads back why — ${because} — and what it had forgotten by then`, () => {
            const hadForgotten = { ...FORGOTTEN, contact: [], notices: 0 };
            const record = toSubscriberShrinkRecord(
                row({
                    closedAt,
                    outcome: 'abandoned',
                    abandonedBecause: because,
                    customers: [],
                    forgotten: hadForgotten,
                }),
            );

            assert.deepEqual(
                [record.outcome, record.abandonedBecause, record.forgotten],
                ['abandoned', because, hadForgotten],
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

describe('the gateway customers a reduction sets out to forget', () => {
    const method = (paymentMethodRef, overrides = {}) => ({
        gatewayAccount: 'stripe-main',
        customerRef: 'cus_1',
        paymentMethodRef,
        ...overrides,
    });
    const setup = (overrides = {}) => ({
        gatewayAccount: 'stripe-main',
        customerRef: 'cus_1',
        ...overrides,
    });

    test('are none where the subscriber has no payment method and no setup', () => {
        assert.deepEqual(gatewayCustomersToForget([], []), []);
    });

    test('name a customer once, with every payment method that is its, none of them forgotten', () => {
        // A card in use and the direct debit it replaced, read in no order.
        assert.deepEqual(gatewayCustomersToForget([method('pm_debit'), method('pm_card')], []), [
            customer({ paymentMethodRefs: ['pm_card', 'pm_debit'] }),
        ]);
    });

    test('name the customer of a setup that led to no payment method, with none', () => {
        assert.deepEqual(
            gatewayCustomersToForget([method('pm_1')], [setup(), setup({ customerRef: 'cus_2' })]),
            [
                customer({ paymentMethodRefs: ['pm_1'] }),
                customer({ customerRef: 'cus_2', paymentMethodRefs: [] }),
            ],
        );
    });

    test('keep a customer reference at two accounts apart, in the order of the accounts', () => {
        assert.deepEqual(
            gatewayCustomersToForget(
                [method('pm_new'), method('pm_old', { gatewayAccount: 'stripe-archive' })],
                [],
            ),
            [
                customer({ gatewayAccount: 'stripe-archive', paymentMethodRefs: ['pm_old'] }),
                customer({ paymentMethodRefs: ['pm_new'] }),
            ],
        );
    });
});

describe('what a reduction forgot, in numbers', () => {
    const customers = [
        customer({ forgottenAt: FORGOTTEN_AT }),
        customer({ customerRef: 'cus_2', forgottenAt: FORGOTTEN_AT }),
        customer({ gatewayAccount: 'stripe-archive', forgottenAt: FORGOTTEN_AT }),
        // Not confirmed gone: it is not counted.
        customer({ gatewayAccount: 'stripe-new', customerRef: 'cus_3' }),
    ];

    test('counts the gateway customers confirmed gone per account, in the order of the accounts', () => {
        assert.deepEqual(
            shrinkForgottenColumn({
                contact: ['city', 'invoiceEmail'],
                paymentMethods: 3,
                paymentMethodSetups: 1,
                notices: 7,
                customers,
            }),
            {
                contact: ['city', 'invoiceEmail'],
                paymentMethods: 3,
                paymentMethodSetups: 1,
                notices: 7,
                gatewayCustomers: [
                    { gatewayAccount: 'stripe-archive', count: 1 },
                    { gatewayAccount: 'stripe-main', count: 2 },
                ],
            },
        );
    });

    test('names no account where no customer was confirmed gone', () => {
        const forgot = shrinkForgottenColumn({
            contact: [],
            paymentMethods: 0,
            paymentMethodSetups: 0,
            notices: 0,
            customers: [customer()],
        });

        assert.deepEqual(forgot.gatewayCustomers, []);
        assert.deepEqual(forgottenCustomersOf([customer()]), []);
        assert.equal(forgottenCustomersOf(customers).length, 3);
    });

    test('reads back through the mapping as it was written', () => {
        const forgotten = shrinkForgottenColumn({
            contact: ['invoiceEmail'],
            paymentMethods: 1,
            paymentMethodSetups: 0,
            notices: 2,
            customers,
        });
        const closedAt = at('2027-03-08T02:16:00.000Z');

        assert.deepEqual(
            toSubscriberShrinkRecord(row({ closedAt, outcome: 'shrunk', customers: [], forgotten }))
                .forgotten,
            forgotten,
        );
    });
});

describe('the contact a reduction empties', () => {
    test('is every field but the country that holds a value, in the order the screens name them', () => {
        assert.deepEqual(
            contactHeldBy({
                invoiceEmail: 'billing@example.com',
                city: 'Berlin',
                postalCode: null,
                addressLine2: null,
                addressLine1: 'Hauptstraße 1',
                country: 'DE',
            }),
            ['addressLine1', 'city', 'invoiceEmail'],
        );
    });

    test('is nothing where every field is empty already', () => {
        assert.deepEqual(
            contactHeldBy({
                addressLine1: null,
                addressLine2: null,
                postalCode: null,
                city: null,
                invoiceEmail: null,
                country: 'DE',
            }),
            [],
        );
    });
});
