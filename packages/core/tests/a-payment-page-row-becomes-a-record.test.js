// The gateway page an invoice is paid on, between its row and its record: a row
// is read in the one shape its status takes, or not at all, and which status
// may follow which is one table both adapters write by.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
    ASKABLE_PAYMENT_PAGE_STATUSES,
    INVOICE_PAYMENT_PAGE_STATUSES,
    LIVE_PAYMENT_PAGE_STATUSES,
    PAYMENT_PAGE_STATUSES_BEFORE,
    invoicePaymentPageColumns,
    nextPaymentPageSeq,
    paymentPageResolutionColumns,
    toInvoicePaymentPageRecord,
} from '../dist/index.js';

const OPENED_AT = new Date('2026-12-18T13:02:00.000Z');
const UNTIL = new Date('2026-12-19T13:02:00.000Z');
const SETTLED_AT = new Date('2026-12-18T13:05:00.000Z');

const page = {
    invoiceId: 'invoice-1',
    gatewayAccount: 'stripe-main',
    provider: 'stripe',
    amount: 59,
    currency: 'EUR',
    at: OPENED_AT,
};
const ADDRESS = { pageRef: 'cs_1', url: 'https://pay.example/cs_1', payableUntil: UNTIL };
const PAYMENT = { paymentRef: 'pi_1', paymentMethodType: 'card' };
const SETTLED = { resolvedAt: SETTLED_AT };

/** A row as the store holds it: a page as it is written, and what `over` changes of it. */
const row = (over = {}) => ({ id: 'page-1', ...invoicePaymentPageColumns(page, 1), ...over });

describe('a page as it is written', () => {
    test('is being opened, under the key of its place, with nothing known of it yet', () => {
        assert.deepEqual(invoicePaymentPageColumns(page, 2), {
            invoiceId: 'invoice-1',
            seq: 2,
            attemptKey: 'saasicat:page:invoice-1:2',
            gatewayAccount: 'stripe-main',
            provider: 'stripe',
            amount: '59',
            currency: 'EUR',
            status: 'OPENING',
            pageRef: null,
            url: null,
            payableUntil: null,
            paymentRef: null,
            paymentMethodType: null,
            openedAt: OPENED_AT,
            askedAt: null,
            resolvedAt: null,
        });
    });

    test('is of an amount above nothing: nobody can pay nothing', () => {
        assert.equal(invoicePaymentPageColumns({ ...page, amount: 0.01 }, 1).amount, '0.01');
        for (const amount of [0, -0.01]) {
            assert.throws(() => invoicePaymentPageColumns({ ...page, amount }, 1), RangeError);
        }
    });

    test('takes the place after the last of its invoice, whatever became of that, and none beside a live one', () => {
        const settled = [
            { seq: 3, status: 'ENDED' },
            { seq: 1, status: 'FAILED' },
            { seq: 2, status: 'PAID' },
        ];
        assert.equal(nextPaymentPageSeq([]), 1);
        assert.equal(nextPaymentPageSeq(settled), 4);
        for (const status of LIVE_PAYMENT_PAGE_STATUSES) {
            assert.equal(nextPaymentPageSeq([...settled, { seq: 4, status }]), null, status);
        }
    });
});

describe('a page row', () => {
    const { at: openedAt, ...written } = page;
    const base = {
        ...written,
        id: 'page-1',
        seq: 1,
        attemptKey: 'saasicat:page:invoice-1:1',
        openedAt,
        askedAt: null,
        pageRef: null,
        url: null,
        payableUntil: null,
        paymentRef: null,
        paymentMethodType: null,
        resolvedAt: null,
    };
    const SHAPES = [
        ['being opened', { status: 'OPENING' }],
        ['open', { status: 'OPEN', ...ADDRESS }],
        ['with a payment on its way', { status: 'PENDING', ...ADDRESS, ...PAYMENT }],
        ['with a payment reported before its address', { status: 'PENDING', ...PAYMENT }],
        [
            'paid with a kind SaaSiCat does not know',
            { status: 'PAID', ...ADDRESS, ...PAYMENT, paymentMethodType: null, ...SETTLED },
        ],
        ['paid though it was never recorded as open', { status: 'PAID', ...PAYMENT, ...SETTLED }],
        ['run out', { status: 'ENDED', ...ADDRESS, ...SETTLED }],
        ['whose payment failed', { status: 'ENDED', ...ADDRESS, ...PAYMENT, ...SETTLED }],
        ['the gateway did not open', { status: 'FAILED', ...SETTLED }],
    ];
    for (const [what, over] of SHAPES) {
        test(`one ${what} reads back as it stands, from either adapter’s amount`, () => {
            for (const amount of ['59.00', { toString: () => '59' }]) {
                assert.deepEqual(toInvoicePaymentPageRecord(row({ ...over, amount })), {
                    ...base,
                    ...over,
                });
            }
        });
    }

    test('keeps when the gateway was last asked about it', () => {
        const askedAt = new Date('2026-12-18T13:04:00.000Z');
        const asked = toInvoicePaymentPageRecord(row({ status: 'OPEN', ...ADDRESS, askedAt }));
        assert.equal(asked.askedAt, askedAt);
    });

    const MISSHAPEN = [
        ['a status no release writes', { status: 'LOST' }, /holds status 'LOST'/],
        ['no amount', { amount: '0.00' }, /amount 0, which is not above nothing/],
        ['an amount that is none', { amount: 'abc' }, /amount of page-1 is not an amount/],
        ['being opened, with an address', { ...ADDRESS }, /is OPENING with a page/],
        ['being opened, with a payment', { ...PAYMENT }, /is OPENING .* with a payment/],
        ['being opened, and settled', { ...SETTLED }, /is OPENING .* with the moment/],
        ['open without an address', { status: 'OPEN' }, /is OPEN without a page/],
        [
            'open with a payment',
            { status: 'OPEN', ...ADDRESS, ...PAYMENT },
            /is OPEN .* with a payment/,
        ],
        ['open and settled', { status: 'OPEN', ...ADDRESS, ...SETTLED }, /is OPEN .* with the/],
        [
            'an address without its end',
            { status: 'OPEN', ...ADDRESS, payableUntil: null },
            /names only part of pageRef, url and payableUntil/,
        ],
        [
            'an address without its url',
            { status: 'OPEN', ...ADDRESS, url: null },
            /names only part of pageRef, url and payableUntil/,
        ],
        [
            'an address without its reference',
            { status: 'OPEN', ...ADDRESS, pageRef: null },
            /names only part of pageRef, url and payableUntil/,
        ],
        ['on its way without a payment', { status: 'PENDING', ...ADDRESS }, /PENDING .* without a/],
        [
            'on its way and settled',
            { status: 'PENDING', ...ADDRESS, ...PAYMENT, ...SETTLED },
            /PENDING .* with the moment/,
        ],
        ['paid without a payment', { status: 'PAID', ...ADDRESS, ...SETTLED }, /PAID .* without a/],
        ['paid at no moment', { status: 'PAID', ...ADDRESS, ...PAYMENT }, /PAID .* without the/],
        ['ended at no moment', { status: 'ENDED', ...ADDRESS }, /ENDED .* without the moment/],
        ['not opened, at no moment', { status: 'FAILED' }, /FAILED .* without the moment/],
        [
            'not opened, with an address',
            { status: 'FAILED', ...ADDRESS, ...SETTLED },
            /FAILED with a page/,
        ],
        [
            'not opened, with a payment',
            { status: 'FAILED', ...PAYMENT, ...SETTLED },
            /FAILED .* with a payment/,
        ],
        [
            'a means of payment without its payment',
            { status: 'ENDED', ...ADDRESS, ...SETTLED, paymentMethodType: 'card' },
            /names a paymentMethodType without the payment/,
        ],
        [
            'a means of payment no release writes',
            { status: 'PAID', ...PAYMENT, ...SETTLED, paymentMethodType: 'cash' },
            /holds paymentMethodType 'cash'/,
        ],
    ];
    for (const [what, over, refusal] of MISSHAPEN) {
        test(`one with ${what} is refused, naming the row`, () => {
            assert.throws(
                () => toInvoicePaymentPageRecord(row(over)),
                (error) => {
                    assert.match(error.message, /page-1/);
                    assert.match(error.message, refusal);
                    return true;
                },
            );
        });
    }
});

describe('what became of a page', () => {
    test('a payment on its way is named and settles nothing; one that arrived settles the page', () => {
        assert.deepEqual(
            paymentPageResolutionColumns({ status: 'PENDING', ...PAYMENT }, SETTLED_AT),
            { status: 'PENDING', ...PAYMENT, resolvedAt: null },
        );
        assert.deepEqual(paymentPageResolutionColumns({ status: 'PAID', ...PAYMENT }, SETTLED_AT), {
            status: 'PAID',
            ...PAYMENT,
            resolvedAt: SETTLED_AT,
        });
    });

    test('an end that names no payment leaves the one the page has, and one that names it writes it', () => {
        assert.deepEqual(
            paymentPageResolutionColumns({ status: 'ENDED', paymentRef: null }, SETTLED_AT),
            { status: 'ENDED', resolvedAt: SETTLED_AT },
        );
        assert.deepEqual(
            paymentPageResolutionColumns({ status: 'ENDED', paymentRef: 'pi_1' }, SETTLED_AT),
            { status: 'ENDED', paymentRef: 'pi_1', resolvedAt: SETTLED_AT },
        );
    });
});

describe('which status a page may take after which', () => {
    test('money turns every other status into paid, and nothing leaves paid', () => {
        assert.deepEqual(
            [...PAYMENT_PAGE_STATUSES_BEFORE.PAID].sort(),
            INVOICE_PAYMENT_PAGE_STATUSES.filter((status) => status !== 'PAID').sort(),
        );
        for (const [status, before] of Object.entries(PAYMENT_PAGE_STATUSES_BEFORE)) {
            assert.ok(!before.includes('PAID'), `a paid page becomes ${status}`);
        }
    });

    test('a page that is not live becomes live again by nothing', () => {
        for (const status of LIVE_PAYMENT_PAGE_STATUSES) {
            for (const before of PAYMENT_PAGE_STATUSES_BEFORE[status] ?? []) {
                assert.ok(LIVE_PAYMENT_PAGE_STATUSES.includes(before), `${before} -> ${status}`);
            }
        }
    });

    test('no status is taken by a page that has it', () => {
        for (const [status, before] of Object.entries(PAYMENT_PAGE_STATUSES_BEFORE)) {
            assert.ok(!before.includes(status), `${status} -> ${status}`);
        }
    });

    test('the gateway is asked about a live page it has opened', () => {
        assert.deepEqual(
            ASKABLE_PAYMENT_PAGE_STATUSES,
            LIVE_PAYMENT_PAGE_STATUSES.filter((status) => status !== 'OPENING'),
        );
    });
});
