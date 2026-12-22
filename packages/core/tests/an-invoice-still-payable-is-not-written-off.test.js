// Which way of paying an invoice by a mailed link keeps it from being written
// off, until when, and which of several is named: 59.00 € open, the
// subscriber's tenant deleted, the installation's zone Berlin.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    INVOICE_ERROR_CODES,
    PAYMENT_PAGE_ASK_INTERVAL_MS,
    PAYMENT_PAGE_OPENING_LEASE_MS,
    invoicePaymentPageKeyOf,
    invoiceWriteOffRefusal,
    isPagePaymentUnderWay,
    linksUsableThrough,
    openPagePeriodOf,
    paymentLinkPeriodOf,
} from '../dist/index.js';

const BERLIN = 'Europe/Berlin';
const NOW = new Date('2026-12-22T09:00:00.000Z');
const HOUR = 60 * 60_000;

/** The moment `ms` after `moment`, or before it. */
const after = (moment, ms) => new Date(moment.getTime() + ms);

/** A link sent at `sentAt`, usable as long as one sent then is. */
const linkSentAt = (sentAt) => ({
    sentAt: new Date(sentAt),
    usableUntil: paymentLinkPeriodOf(new Date(sentAt), BERLIN).usableUntil,
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('the last day a payment link of an invoice can be used', () => {
    const FIRST = linkSentAt('2026-12-15T09:00:00.000Z');
    const SECOND = linkSentAt('2026-12-18T09:00:00.000Z');

    test('is that of its one link', () => {
        assert.equal(linksUsableThrough([FIRST], NOW, BERLIN), '2026-12-29');
    });

    test('is that of the link usable longest, in whatever order they are read', () => {
        for (const links of [
            [FIRST, SECOND],
            [SECOND, FIRST],
        ]) {
            assert.equal(linksUsableThrough(links, NOW, BERLIN), '2027-01-01');
        }
    });

    test('is not that of the last one sent where an earlier one is usable longer', () => {
        const longer = { ...FIRST, usableUntil: after(SECOND.usableUntil, 11 * HOUR) };
        assert.equal(linksUsableThrough([longer, SECOND], NOW, BERLIN), '2027-01-02');
    });

    test('is named to the last moment before its end, and is none at it', () => {
        const { usableUntil } = FIRST;
        assert.equal(linksUsableThrough([FIRST], after(usableUntil, -1), BERLIN), '2026-12-29');
        assert.equal(linksUsableThrough([FIRST], usableUntil, BERLIN), null);
    });

    test('is none where no link was mailed', () => {
        assert.equal(linksUsableThrough([], NOW, BERLIN), null);
    });
});

/** A page of `invoiceId`, opened an hour before `NOW` and payable for a day. */
const page = (status, fields = {}, invoiceId = 'invoice-1') => ({
    id: `page-of-${invoiceId}`,
    invoiceId,
    seq: 1,
    attemptKey: invoicePaymentPageKeyOf(invoiceId, 1),
    gatewayAccount: 'stripe-main',
    provider: 'stripe',
    amount: 59,
    currency: 'EUR',
    status,
    openedAt: after(NOW, -HOUR),
    askedAt: null,
    paymentRef: null,
    paymentMethodType: null,
    pageRef: 'cs_1',
    url: 'https://pay.example/cs_1',
    payableUntil: after(NOW, 23 * HOUR),
    resolvedAt: null,
    ...fields,
});
const opening = (openedAt) =>
    page('OPENING', { openedAt, pageRef: null, url: null, payableUntil: null });

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('until when a page of an invoice is open', () => {
    const periodOf = (...pages) => openPagePeriodOf(pages, NOW, BERLIN);

    test('is the end of its time, and the day of the last moment before it', () => {
        assert.deepEqual(periodOf(page('OPEN')), {
            until: new Date('2026-12-23T08:00:00.000Z'),
            through: '2026-12-23',
        });
    });

    for (const [what, payableUntil, through] of [
        ['at midnight in the installation’s zone', '2026-12-22T23:00:00.000Z', '2026-12-22'],
        ['a moment after midnight there', '2026-12-22T23:00:00.001Z', '2026-12-23'],
    ]) {
        test(`${what}, is through ${through}`, () => {
            const period = periodOf(page('OPEN', { payableUntil: new Date(payableUntil) }));
            assert.equal(period.through, through);
        });
    }

    test('of several in the chain, is that of the one open longest', () => {
        const longer = page('OPEN', { payableUntil: after(NOW, 24 * HOUR) }, 'invoice-0');
        for (const pages of [
            [page('OPEN'), longer],
            [longer, page('OPEN')],
        ]) {
            assert.deepEqual(periodOf(...pages).until, longer.payableUntil);
        }
    });

    test('its time over and the gateway asked about it, is when it may be asked again', () => {
        const askedAt = after(NOW, -20_000);
        const over = page('OPEN', { payableUntil: after(NOW, -HOUR), askedAt });
        assert.deepEqual(periodOf(over).until, after(askedAt, PAYMENT_PAGE_ASK_INTERVAL_MS));
    });

    test('its time over, is not over before the gateway said what became of it', () => {
        assert.notEqual(periodOf(page('OPEN', { payableUntil: NOW })), null);
    });

    test('being opened, is when its opening counts as given up, and none from then on', () => {
        const openedAt = after(NOW, 1 - PAYMENT_PAGE_OPENING_LEASE_MS);
        assert.deepEqual(periodOf(opening(openedAt)).until, after(NOW, 1));
        assert.equal(periodOf(opening(after(openedAt, -1))), null);
    });

    for (const status of ['PENDING', 'PAID', 'ENDED', 'FAILED']) {
        test(`is none for one that is ${status}`, () => {
            assert.equal(periodOf(page(status)), null);
        });
    }
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment made on a page is on its way', () => {
    test('while a page of the invoice, or of another of its chain, is pending', () => {
        assert.equal(
            isPagePaymentUnderWay([page('ENDED'), page('PENDING', {}, 'invoice-0')]),
            true,
        );
    });

    test('on none that is open, being opened or settled', () => {
        const others = ['OPENING', 'OPEN', 'PAID', 'ENDED', 'FAILED'].map((each) => page(each));
        assert.equal(isPagePaymentUnderWay(others), false);
        assert.equal(isPagePaymentUnderWay([]), false);
    });
});

const NOTHING_OPEN = { pagePaymentUnderWay: false, linkUsableThrough: null, pageOpen: null };
const LINK = { linkUsableThrough: '2027-01-01' };
const PAGE = { pageOpen: { until: new Date('2026-12-30T21:00:00.000Z'), through: '2026-12-30' } };
const PAYMENT = { pagePaymentUnderWay: true };

/** Why R-1, which owes 59 and nothing else holds, is not written off beside `payable`. */
const refusalBeside = (payable, { shown = 59, ...over } = {}) =>
    invoiceWriteOffRefusal(
        {
            invoice: { number: 'R-1', owed: 59, currency: 'EUR' },
            writeOffs: [],
            deletionUnderWay: false,
            tenantLive: false,
            collectionUnderWay: false,
            stillPayable: payable && { ...NOTHING_OPEN, ...payable },
            ...over,
        },
        shown,
    );

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('an invoice that can still be paid by a link is not written off', () => {
    test('while a link can be used, naming the last day', () => {
        assert.deepEqual(refusalBeside(LINK), {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE,
            params: { number: 'R-1', through: '2027-01-01' },
            dayParams: ['through'],
        });
    });

    test('while a page is open, naming the day and the moment', () => {
        assert.deepEqual(refusalBeside(PAGE), {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN,
            params: {
                number: 'R-1',
                through: '2026-12-30',
                until: '2026-12-30T21:00:00.000Z',
            },
            dayParams: ['through'],
        });
    });

    test('while a payment made on a page is on its way', () => {
        assert.deepEqual(refusalBeside(PAYMENT), {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY,
            params: { number: 'R-1' },
        });
    });

    for (const [what, payable] of [
        ['once none of them is', {}],
        ['where the installation keeps no payment links', null],
    ]) {
        test(`${what}, it is`, () => {
            assert.equal(refusalBeside(payable), null);
        });
    }

    for (const [what, payable, over, code] of [
        [
            'an invoice that owes nothing, before a link',
            LINK,
            { invoice: { number: 'R-1', owed: 0, currency: 'EUR' } },
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
        ],
        [
            'a live tenant, before a page',
            PAGE,
            { tenantLive: true },
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
        ],
        [
            'a collection, before a payment on a page',
            PAYMENT,
            { collectionUnderWay: true },
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY,
        ],
        [
            'a payment on a page, before a link and an open page',
            { ...PAYMENT, ...LINK, ...PAGE },
            {},
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY,
        ],
        [
            'a link, before an open page',
            { ...LINK, ...PAGE },
            {},
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE,
        ],
        [
            'an open page, before the amount shown',
            PAGE,
            { shown: 20 },
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN,
        ],
    ]) {
        test(`for more than one reason, it names the first: ${what}`, () => {
            assert.equal(refusalBeside(payable, over).code, code);
        });
    }
});
