// What the subscriber's record lists beside an invoice once a payment link was
// mailed for it: each link with when it was sent, the last day it can be used
// and whether its mail went out, and each page opened for the invoice — the
// token, its digest and a page's address in none of it.
//
// Over an installation in memory whose invoices, links and pages are kept as
// the persistence contract holds both adapters to keep them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SubscriberReconciliationService } from '../dist/billing/index.js';
import { FIRST_RUN, clockAt, clockFrom, quietLog } from './helpers/invoice-collection.js';
import { aMailbox } from './helpers/invoice-documents.js';
import { PAGE_URL, aPageOf } from './helpers/invoice-paid-on-a-page.js';
import {
    LINK_SETTINGS,
    SENT_AT,
    USABLE_THROUGH,
    anInvoiceLeftOpen,
    paymentLinksOver,
} from './helpers/invoice-payment-links.js';
import { OPERATOR } from './helpers/invoice-write-offs.js';

/** The record of `installation`'s subscriber, over `links` and `notices`. */
const recordOf = (
    { payments, store, subscriberRepository, pages, notices, subscriber },
    { links = pages, told = notices } = {},
) =>
    new SubscriberReconciliationService(
        payments,
        store,
        subscriberRepository,
        LINK_SETTINGS,
        links,
        told,
    ).paymentsOf(subscriber.id);

const listed = ({ invoices }) =>
    invoices.map(({ id, paymentLinks, paymentPages }) => ({ id, paymentLinks, paymentPages }));

/** `port`, counting how often each of its methods is asked. */
function counted(port) {
    const asked = {};
    const over = new Proxy(port, {
        get(target, name) {
            const own = target[name];
            if (typeof own !== 'function') return own;
            return (...args) => {
                asked[name] = (asked[name] ?? 0) + 1;
                return own.apply(target, args);
            };
        },
    });
    return { asked, over };
}

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('the subscriber’s record of an invoice a payment link was mailed for', () => {
    clockFrom(FIRST_RUN);

    test('lists each link, whether its mail went out, and nothing it could be used by', async () => {
        quietLog();
        const mail = aMailbox({ tellFailures: 1 });
        const installation = await anInvoiceLeftOpen('card', undefined, { mail });
        const { invoice, pages } = installation;
        const links = paymentLinksOver(installation);
        await links.send(invoice.id, OPERATOR, SENT_AT);
        await links.send(invoice.id, OPERATOR, new Date('2026-03-21T09:00:00.000Z'));

        const record = await recordOf(installation);

        assert.deepEqual(listed(record), [
            {
                id: invoice.id,
                paymentLinks: [
                    {
                        id: 'link-1',
                        sentAt: '2026-03-20T09:00:00.000Z',
                        usableThrough: USABLE_THROUGH,
                        delivered: false,
                    },
                    {
                        id: 'link-2',
                        sentAt: '2026-03-21T09:00:00.000Z',
                        usableThrough: '2026-04-04',
                        delivered: true,
                    },
                ],
                paymentPages: [],
            },
        ]);
        const text = JSON.stringify(record);
        for (const link of pages.links) assert.ok(!text.includes(link.tokenHash));
    });

    test('goes on saying a mail went out once whom it went to is forgotten', async () => {
        const installation = await anInvoiceLeftOpen();
        await paymentLinksOver(installation).send(installation.invoice.id, OPERATOR, SENT_AT);
        await installation.notices.forgetRecipients('t1', new Date('2026-05-01T09:00:00.000Z'));

        const [invoice] = (await recordOf(installation)).invoices;

        assert.deepEqual(
            invoice.paymentLinks.map((each) => each.delivered),
            [true],
        );
    });

    test('lists each page opened for it, the earlier one that ended with it, and no address of one', async () => {
        const installation = await anInvoiceLeftOpen();
        const { invoice } = installation;
        clockAt(SENT_AT);
        await aPageOf(installation, invoice, 'ENDED');
        clockAt(new Date('2026-03-22T09:00:00.000Z'));
        await aPageOf(installation, invoice, 'PENDING');

        const record = await recordOf(installation);

        const [{ paymentPages }] = record.invoices;
        assert.deepEqual(paymentPages, [
            {
                id: 'page-1',
                status: 'ENDED',
                amount: invoice.totalGross,
                currency: 'EUR',
                paymentMethodType: null,
                openedAt: '2026-03-20T09:00:00.000Z',
                payableUntil: '2026-03-21T09:00:00.000Z',
                resolvedAt: '2026-03-20T09:00:00.000Z',
            },
            {
                id: 'page-2',
                status: 'PENDING',
                amount: invoice.totalGross,
                currency: 'EUR',
                paymentMethodType: 'card',
                openedAt: '2026-03-22T09:00:00.000Z',
                payableUntil: '2026-03-23T09:00:00.000Z',
                resolvedAt: null,
            },
        ]);
        assert.ok(!JSON.stringify(record).includes(PAGE_URL));
    });

    test('names neither where none was mailed or opened, and where the installation keeps none', async () => {
        const installation = await anInvoiceLeftOpen();
        const none = [{ id: installation.invoice.id, paymentLinks: [], paymentPages: [] }];

        assert.deepEqual(listed(await recordOf(installation)), none);
        assert.deepEqual(listed(await recordOf(installation, { links: null, told: null })), none);
    });

    test('names each invoice its own, in as many queries for two invoices as for one', async () => {
        const installation = await anInvoiceLeftOpen('card', async (at) => {
            const { replacement } = await at.cancellation.cancel(
                at.invoice.id,
                { reason: 'The billing address was wrong.' },
                OPERATOR,
                new Date('2026-03-05T09:00:00.000Z'),
            );
            at.replacement = replacement;
        });
        const { invoice, replacement, pages, notices } = installation;
        const links = paymentLinksOver(installation);
        await aPageOf(installation, invoice, 'ENDED');
        for (const day of ['20', '21', '22']) {
            await links.send(replacement.id, OPERATOR, new Date(`2026-03-${day}T09:00:00.000Z`));
        }
        const store = counted(pages);
        const told = counted(notices);

        const record = await recordOf(installation, { links: store.over, told: told.over });

        const of = (id) => record.invoices.find((each) => each.id === id);
        assert.equal(record.invoices.length, 3);
        assert.deepEqual(
            [of(invoice.id), of(replacement.id)].map((each) => [
                each.paymentLinks.length,
                each.paymentPages.length,
            ]),
            [
                [0, 1],
                [3, 0],
            ],
        );
        assert.deepEqual(
            [store.asked, told.asked],
            [{ listLinks: 1, listPages: 1 }, { listForSubscription: 1 }],
        );
    });
});
