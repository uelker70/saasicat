// Whether the operator may have a payment link mailed, and until when it can be
// used: 59.00 € open, the subscriber's tenant deleted, the installation's zone
// Berlin.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    INVOICE_ERROR_CODES,
    dayInZone,
    invoicePaymentPageKeyOf,
    pageVerdict,
    paymentLinkPeriodOf,
    paymentLinkSendRefusal,
    reversalPeriodOf,
    toInvoicePaymentLinkNoticeContent,
} from '../dist/index.js';

const BERLIN = 'Europe/Berlin';
const NOW = new Date('2026-12-15T09:00:00.000Z');
const HOUR = 60 * 60_000;

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link can be used', () => {
    for (const [what, sentAt, usableThrough, usableUntil] of [
        [
            'to the end of the fourteenth day after it was sent',
            '2026-12-15T09:00:00.000Z',
            '2026-12-29',
            '2026-12-29T23:00:00.000Z',
        ],
        [
            'from the day the installation’s zone has begun, not the day of UTC',
            '2026-12-15T23:30:00.000Z',
            '2026-12-30',
            '2026-12-30T23:00:00.000Z',
        ],
        [
            'into the next month and year',
            '2026-12-18T09:00:00.000Z',
            '2027-01-01',
            '2027-01-01T23:00:00.000Z',
        ],
        [
            'to midnight across the change to summer time',
            '2027-03-20T09:00:00.000Z',
            '2027-04-03',
            '2027-04-03T22:00:00.000Z',
        ],
        [
            'to midnight across the change to winter time',
            '2027-10-24T09:00:00.000Z',
            '2027-11-07',
            '2027-11-07T23:00:00.000Z',
        ],
    ]) {
        test(`${what}: through ${usableThrough}`, () => {
            assert.deepEqual(paymentLinkPeriodOf(new Date(sentAt), BERLIN), {
                usableThrough,
                usableUntil: new Date(usableUntil),
            });
        });
    }

    test('through a whole last day, as a reversal period of as many days ends', () => {
        const { usableThrough, usableUntil } = paymentLinkPeriodOf(NOW, BERLIN);
        assert.equal(dayInZone(new Date(usableUntil.getTime() - 1), BERLIN), usableThrough);
        assert.deepEqual(reversalPeriodOf(NOW, 14, BERLIN), {
            lastDay: usableThrough,
            reversibleUntil: usableUntil,
        });
    });

    test('to the last moment before its end, and not at it', () => {
        const { usableUntil: linkUsableUntil } = paymentLinkPeriodOf(NOW, BERLIN);
        const state = {
            linkUsableUntil,
            invoice: { id: 'invoice-1', cancelled: false, owed: 59 },
            writeOffs: [],
            deletionUnderWay: false,
            tenantLive: false,
            collectionUnderWay: false,
            pages: [],
            foundOpen: null,
        };
        assert.deepEqual(pageVerdict(state, new Date(linkUsableUntil.getTime() - 1)), {
            kind: 'open',
            amount: 59,
            abandoned: null,
        });
        assert.deepEqual(pageVerdict(state, linkUsableUntil), {
            kind: 'state',
            state: 'not-payable',
        });
    });
});

/** A page of `invoiceId`, opened an hour ago and payable for a day. */
const page = (invoiceId, fields) => ({
    id: `page-of-${invoiceId}`,
    invoiceId,
    seq: 1,
    attemptKey: invoicePaymentPageKeyOf(invoiceId, 1),
    gatewayAccount: 'stripe-main',
    provider: 'stripe',
    amount: 59,
    currency: 'EUR',
    status: 'OPEN',
    openedAt: new Date(NOW.getTime() - HOUR),
    askedAt: null,
    paymentRef: null,
    paymentMethodType: null,
    pageRef: 'cs_1',
    url: 'https://pay.example/cs_1',
    payableUntil: new Date(NOW.getTime() + 23 * HOUR),
    resolvedAt: null,
    ...fields,
});
const pendingPageOf = (invoiceId) =>
    page(invoiceId, { status: 'PENDING', paymentRef: 'pi_1', paymentMethodType: 'sepa_debit' });

const OPEN = { number: 'R-2026-00412', owed: 59, currency: 'EUR' };

/** What was read of an invoice a link may be mailed for. */
const state = (over = {}) => ({
    invoice: OPEN,
    writeOffs: [],
    deletionUnderWay: false,
    tenantLive: false,
    collectionUnderWay: false,
    pages: [],
    deliverTo: 'buchhaltung@autohaus-mueller.example',
    accountCurrency: 'EUR',
    ...over,
});
const refused = (code, params = {}) => ({ code, params: { number: OPEN.number, ...params } });

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('the operator has a payment link mailed', () => {
    for (const [what, over] of [
        ['for an invoice its deleted tenant left open', {}],
        ['for one partly paid', { invoice: { ...OPEN, owed: 39 } }],
        ['for a cent', { invoice: { ...OPEN, owed: 0.01 } }],
        [
            'for what a reversal opened after a write-off',
            { writeOffs: [{ kind: 'WRITE_OFF', amount: 39 }] },
        ],
        [
            'for one whose write-off was taken back',
            {
                writeOffs: [
                    { kind: 'WRITE_OFF', amount: 59 },
                    { kind: 'TAKEN_BACK', amount: 59 },
                ],
            },
        ],
        ['while a page of it can be paid on', { pages: [page('invoice-1')] }],
        [
            'while a page of a cancelled invoice it replaced can be paid on',
            { pages: [page('invoice-0')] },
        ],
        [
            'after a payment made on a page failed',
            {
                pages: [
                    page('invoice-1', { status: 'ENDED', paymentRef: 'pi_1', resolvedAt: NOW }),
                ],
            },
        ],
    ]) {
        test(what, () => {
            assert.equal(paymentLinkSendRefusal(state(over)), null);
        });
    }
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('no payment link is mailed', () => {
    for (const [what, over] of [
        ['paid, cancelled or a cancellation invoice', { invoice: { ...OPEN, owed: 0 } }],
        ['stating a credit', { invoice: { ...OPEN, owed: -10 } }],
        ['written off for all it owes', { writeOffs: [{ kind: 'WRITE_OFF', amount: 59 }] }],
    ]) {
        test(`for an invoice ${what}, which owes nothing`, () => {
            assert.deepEqual(
                paymentLinkSendRefusal(state(over)),
                refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING),
            );
        });
    }

    test('while its subscriber has a live tenant', () => {
        assert.deepEqual(
            paymentLinkSendRefusal(state({ tenantLive: true })),
            refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE),
        );
    });

    test('while the deletion of a tenant of its subscriber is under way', () => {
        assert.deepEqual(
            paymentLinkSendRefusal(state({ deletionUnderWay: true })),
            refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY),
        );
    });

    for (const [what, over] of [
        ['a collection', { collectionUnderWay: true }],
        ['a payment made on a page of it', { pages: [pendingPageOf('invoice-1')] }],
        [
            'a payment made on a page of an invoice it replaced',
            { pages: [page('invoice-1'), pendingPageOf('invoice-0')] },
        ],
    ]) {
        test(`while ${what} is on its way`, () => {
            assert.deepEqual(
                paymentLinkSendRefusal(state(over)),
                refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_PAYMENT_UNDER_WAY),
            );
        });
    }

    test('where neither a cancellation nor the record names an address', () => {
        assert.deepEqual(
            paymentLinkSendRefusal(state({ deliverTo: null })),
            refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS),
        );
    });

    test('for an invoice in a currency the gateway accounts do not take, naming both', () => {
        assert.deepEqual(
            paymentLinkSendRefusal(state({ accountCurrency: 'CHF' })),
            refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY, {
                currency: 'EUR',
                accountCurrency: 'CHF',
            }),
        );
    });

    test('for the first reason in a fixed order, where more than one holds', () => {
        const everything = [
            [{ invoice: { ...OPEN, owed: 0 } }, 'SUBSCRIPTION_INVOICE_OWES_NOTHING'],
            [{ deletionUnderWay: true }, 'SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY'],
            [{ tenantLive: true }, 'SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE'],
            [{ collectionUnderWay: true }, 'SUBSCRIPTION_INVOICE_PAYMENT_LINK_PAYMENT_UNDER_WAY'],
            [{ deliverTo: null }, 'SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS'],
            [{ accountCurrency: 'CHF' }, 'SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY'],
        ];
        for (const [at, [, code]] of everything.entries()) {
            const over = Object.assign({}, ...everything.slice(at).map(([held]) => held));
            assert.equal(paymentLinkSendRefusal(state(over))?.code, code);
        }
    });
});

describe('the record of a payment link’s mail', () => {
    const MAIL = {
        kind: 'invoice-payment-link',
        tenantId: 't1',
        subscriptionId: 'subscription-1',
        subscriberId: 'subscriber-1',
        invoiceId: 'invoice-1',
        invoiceNumber: 'R-2026-00412',
        amount: 59,
        currency: 'EUR',
        linkId: 'link-1',
        owed: 39,
        usableThrough: '2026-12-29',
    };
    const recorded = (over) => JSON.parse(JSON.stringify({ ...MAIL, ...over }));

    test('reads back as it was recorded', () => {
        assert.deepEqual(toInvoicePaymentLinkNoticeContent(recorded(), 'notice-1'), MAIL);
    });

    // @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
    test('reads back without an address that got into it', () => {
        const read = toInvoicePaymentLinkNoticeContent(
            recorded({ url: 'https://app.example/public/payment-links/token' }),
            'notice-1',
        );
        assert.deepEqual(read, MAIL);
    });

    for (const [field, value] of [
        ['usableThrough', '29.12.2026'],
        ['usableThrough', undefined],
        ['linkId', ''],
        ['owed', '39'],
        ['kind', 'collection-failed'],
    ]) {
        test(`stops the read and names its row where ${field} is ${String(value)}`, () => {
            assert.throws(
                () => toInvoicePaymentLinkNoticeContent(recorded({ [field]: value }), 'notice-1'),
                /notice-1/,
            );
        });
    }
});
