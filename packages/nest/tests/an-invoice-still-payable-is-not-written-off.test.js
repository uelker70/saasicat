// An invoice somebody can still pay without the operator is not written off: by
// a payment link that was mailed for it, or on a page at the gateway a link led
// to. Until when is named, the gateway is asked about a page whose time is over
// before anything is decided on it, and nothing is written off while it does
// not answer (`SC-ADM-069`).
//
// Over an installation in memory whose invoices, attempts, payments, links and
// pages are kept as the persistence contract holds both adapters to keep them,
// and a gateway whose answers each test writes. The races against PostgreSQL
// are the persistence's own, and which reason is named first is core's.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { Test } from '@nestjs/testing';
import {
    INVOICE_ERROR_CODES,
    PAYMENT_ERROR_CODES,
    PAYMENT_PAGE_ASK_INTERVAL_MS,
    PAYMENT_PAGE_GIVEN_UP_AFTER_MS,
    PAYMENT_PAGE_OPENING_LEASE_MS,
    toCents,
} from '@saasicat/core';

import {
    INVOICE_COLLECTION_REPOSITORY_TOKEN,
    InvoiceWriteOffService,
    SUBSCRIBER_LEDGER_REPOSITORY_TOKEN,
    SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN,
    SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    TENANT_DELETION_RECORD_PORT_TOKEN,
} from '../dist/billing/index.js';
import { SaaSiCatModule } from '../dist/platform/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { CONTRACT_TRANSACTION_RUNNER_TOKEN } from '../dist/subscription-contract/index.js';
import { clockAt, clockFrom, quietLog } from './helpers/invoice-collection.js';
import { aPageOf, paidByCard } from './helpers/invoice-paid-on-a-page.js';
import {
    SENT_AT,
    USABLE_THROUGH,
    USABLE_UNTIL,
    anInvoiceLeftOpen,
    paymentLinksOver,
} from './helpers/invoice-payment-links.js';
import { aMailbox } from './helpers/invoice-documents.js';
import { OPERATOR, REASON, writeOffsOver } from './helpers/invoice-write-offs.js';
import { invoicingPlatform } from './helpers/invoicing-platform.js';
import { RollbackRunner } from './helpers/payments.js';
import { BYPASS, frame } from './helpers/row-level-policy.js';

const DAY_MS = 24 * 60 * 60_000;

/** `SENT_AT` and `ms` milliseconds. */
const later = (ms) => new Date(SENT_AT.getTime() + ms);

/** The write-off of `invoice` now, over what `over` names instead of the installation's. */
const writeOff = async (at, { invoice = at.invoice, over, reason = REASON, shownOwed } = {}) =>
    writeOffsOver(at, over).writeOff(
        invoice.id,
        { reason, shownOwed: shownOwed ?? (await at.payments.owedBy(invoice.id)) },
        OPERATOR,
        new Date(),
    );

/** What the write-off answers an operator with, nothing written off. */
async function refused(at, options) {
    const before = at.payments.writeOffs.length;
    const answer = await writeOff(at, options).then(
        () => assert.fail('it was written off'),
        (error) => {
            const body = error.getResponse?.();
            if (!body) throw error;
            return { status: error.getStatus(), ...body };
        },
    );
    assert.equal(at.payments.writeOffs.length, before, 'a refused write-off wrote something');
    return answer;
}

/** Whether what `invoice` owes was written off now. */
async function assertWrittenOff(at, options = {}) {
    const { invoice = at.invoice } = options;
    const owed = await at.payments.owedBy(invoice.id);
    assert.equal((await writeOff(at, options)).entry.amount, owed);
}

const linkUsable = (invoice, through) => [
    409,
    INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE,
    { number: invoice.number, through },
];
const pageOpen = (invoice, through, until) => [
    409,
    INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN,
    { number: invoice.number, through, until: until.toISOString() },
];
const inShort = ({ status, code, params }) => [status, code, params];

/** `at`'s invoice cancelled now, and the one issued in its place. */
const replacedNow = (at) =>
    at.cancellation.cancel(at.invoice.id, { reason: REASON }, OPERATOR, new Date());

const sent = (at, invoice = at.invoice, now = new Date()) =>
    paymentLinksOver(at).send(invoice.id, OPERATOR, now);

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('an invoice whose payment link can still be used is not written off', () => {
    clockFrom(SENT_AT);

    test('and the refusal names the last day, as a day a page writes its own way', async () => {
        const at = await anInvoiceLeftOpen();
        await sent(at);

        const { status, code, params, dayParams, message } = await refused(at);

        assert.deepEqual([status, code, params], linkUsable(at.invoice, USABLE_THROUGH));
        assert.deepEqual(dayParams, ['through']);
        assert.ok(message.includes(at.invoice.number) && message.includes(USABLE_THROUGH), message);
    });

    test('to the last moment of that day, and is from the next one on', async () => {
        const at = await anInvoiceLeftOpen();
        await sent(at);

        clockAt(new Date(USABLE_UNTIL.getTime() - 1));
        assert.deepEqual(inShort(await refused(at)), linkUsable(at.invoice, USABLE_THROUGH));

        clockAt(USABLE_UNTIL);
        await assertWrittenOff(at);
    });

    test('to the last day of the link usable longest, where several were mailed', async () => {
        const at = await anInvoiceLeftOpen();
        await sent(at);
        clockAt(later(5 * DAY_MS));
        await sent(at);

        assert.deepEqual(inShort(await refused(at)), linkUsable(at.invoice, '2026-04-08'));
    });

    test('whatever is mailed for the invoice of another subscriber', async () => {
        const at = await anInvoiceLeftOpen();
        const other = await at.aPayingSubscriber('t9');
        const others = await at.anInvoiceMailed(other.subscriber.id, SENT_AT);
        await at.subscriberRepository.unlinkTenant('t9', SENT_AT);
        await sent(at, others);

        await assertWrittenOff(at);
        assert.deepEqual(
            inShort(await refused(at, { invoice: others })),
            linkUsable(others, USABLE_THROUGH),
        );
    });

    test('while the link of an invoice it replaced, which leads nowhere, does not count, its mail on record or not', async () => {
        for (const over of [{}, { notices: null }]) {
            const at = await anInvoiceLeftOpen();
            await sent(at);
            const { replacement } = await replacedNow(at);

            await assertWrittenOff(at, { invoice: replacement, over });
        }
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link nobody was mailed keeps no invoice from being written off', () => {
    clockFrom(SENT_AT);

    test('its mail having failed', async () => {
        quietLog();
        const at = await anInvoiceLeftOpen();
        const mail = aMailbox({ tellFailures: 1 });
        const { delivered } = await paymentLinksOver(at, { mail }).send(
            at.invoice.id,
            OPERATOR,
            new Date(),
        );
        assert.equal(delivered, false, 'the premise');

        await assertWrittenOff(at);
    });

    test('its mail still on its way, and does once it went out', async () => {
        const at = await anInvoiceLeftOpen();
        const handedOver = Promise.withResolvers();
        const answered = Promise.withResolvers();
        const mail = {
            tell: () => {
                handedOver.resolve();
                return answered.promise;
            },
        };
        const anotherAmount = { shownOwed: 1 };

        const sending = paymentLinksOver(at, { mail }).send(at.invoice.id, OPERATOR, new Date());
        await handedOver.promise;
        const meanwhile = await refused(at, anotherAmount);
        answered.resolve();
        await sending;
        const afterwards = await refused(at, anotherAmount);

        assert.equal(
            meanwhile.code,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED,
        );
        assert.deepEqual(inShort(afterwards), linkUsable(at.invoice, USABLE_THROUGH));
    });

    test('beside an earlier one that was, whose last day is named', async () => {
        const at = await anInvoiceLeftOpen();
        await sent(at);
        clockAt(later(5 * DAY_MS));
        const undelivered = await sent(at);
        const [notice] = [...at.notices.rows.values()].filter(
            (row) => row.subject === undelivered.link.id,
        );
        notice.deliveredAt = null;

        assert.deepEqual(inShort(await refused(at)), linkUsable(at.invoice, USABLE_THROUGH));
    });
});

/** The first moment a page opened when `SENT_AT` says can no longer be paid on. */
const PAGE_OVER = later(DAY_MS);

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('an invoice somebody has a payment page of is not written off', () => {
    clockFrom(SENT_AT);

    /** `t1`'s invoice, and a page of it in `status`. */
    async function aPageOpened(status) {
        const at = await anInvoiceLeftOpen();
        return { ...at, page: await aPageOf(at, at.invoice, status) };
    }

    test('while it can be paid on, naming the day and the moment, and asking nobody', async () => {
        const at = await aPageOpened('OPEN');

        const answer = await refused(at);

        assert.deepEqual(inShort(answer), pageOpen(at.invoice, '2026-03-21', PAGE_OVER));
        assert.deepEqual(answer.dayParams, ['through']);
        assert.deepEqual(at.gateway.askedPages, []);
    });

    test('while a payment made on it is on its way', async () => {
        const at = await aPageOpened('PENDING');

        assert.deepEqual(inShort(await refused(at)), [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY,
            { number: at.invoice.number },
        ]);
        assert.deepEqual(at.gateway.askedPages, []);
    });

    test('while it is being opened, and is once its opening is given up', async () => {
        const at = await aPageOpened('OPENING');
        const givenUp = later(PAYMENT_PAGE_OPENING_LEASE_MS);

        assert.deepEqual(inShort(await refused(at)), pageOpen(at.invoice, '2026-03-20', givenUp));

        clockAt(new Date(givenUp.getTime() + 1));
        await assertWrittenOff(at);
        assert.deepEqual(at.gateway.askedPages, []);
    });

    test('though it is a page of the invoice it replaced', async () => {
        const at = await anInvoiceLeftOpen();
        const { replacement } = await replacedNow(at);
        await aPageOf(at, at.invoice);

        assert.deepEqual(
            inShort(await refused(at, { invoice: replacement })),
            pageOpen(replacement, '2026-03-21', PAGE_OVER),
        );
    });

    for (const status of ['FAILED', 'ENDED']) {
        test(`and is where the page is ${status}`, async () => {
            await assertWrittenOff(await aPageOpened(status));
        });
    }
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('the gateway is asked about a page whose time is over before the invoice is written off', () => {
    clockFrom(SENT_AT);

    /** `t1`'s invoice, its page over since now, the gateway saying `answer` of it. */
    async function aPageThatRanOut(answer) {
        const at = await anInvoiceLeftOpen();
        const page = await aPageOf(at, at.invoice);
        if (answer) at.gateway.pageAnswers.set(page.pageRef, answer);
        clockAt(PAGE_OVER);
        return {
            ...at,
            page,
            pageNow: () => at.pages.findPageByKey(page.attemptKey),
        };
    }

    test('which is written off once it said that nobody paid', async () => {
        const at = await aPageThatRanOut({ status: 'ended' });

        await assertWrittenOff(at);

        assert.equal(at.gateway.askedPages.length, 1);
        assert.equal((await at.pageNow()).status, 'ENDED');
    });

    test('which owes nothing where it knows of a payment nobody reported', async () => {
        const at = await aPageThatRanOut();
        const { totalGross } = at.invoice;
        at.gateway.pageAnswers.set(at.page.pageRef, paidByCard('pi_page', toCents(totalGross)));

        const { status, code } = await refused(at, { shownOwed: totalGross });

        assert.deepEqual(
            [status, code],
            [409, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING],
        );
        assert.equal(await at.payments.owedBy(at.invoice.id), 0);
        assert.equal((await at.pageNow()).status, 'PAID');
    });

    test('which is written off over no more than what is left after such a payment', async () => {
        const at = await aPageThatRanOut(paidByCard('pi_page', 2000));
        const { totalGross } = at.invoice;

        const { code, params } = await refused(at, { shownOwed: totalGross });

        assert.equal(code, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED);
        assert.equal(params.owed, (toCents(totalGross) - 2000) / 100);
    });

    test('which stays while it still takes a payment there, until it can be asked again', async () => {
        const at = await aPageThatRanOut({ status: 'open' });
        const askedAgain = new Date(PAGE_OVER.getTime() + PAYMENT_PAGE_ASK_INTERVAL_MS);
        const stillOpen = pageOpen(at.invoice, '2026-03-21', askedAgain);

        assert.deepEqual(inShort(await refused(at)), stillOpen);
        clockAt(new Date(askedAgain.getTime() - 1));
        assert.deepEqual(inShort(await refused(at)), stillOpen);
        assert.equal(at.gateway.askedPages.length, 1);

        at.gateway.pageAnswers.set(at.page.pageRef, { status: 'ended' });
        clockAt(askedAgain);
        await assertWrittenOff(at);
        assert.equal(at.gateway.askedPages.length, 2);
    });

    test('which stays with a refusal of its own where it does not say', async () => {
        quietLog();
        const at = await aPageThatRanOut(new Error('the gateway is down'));

        const { status, code } = await refused(at);

        assert.deepEqual([status, code], [502, PAYMENT_ERROR_CODES.PAYMENT_GATEWAY_FAILED]);
        assert.equal((await at.pageNow()).status, 'OPEN');
    });

    test('which is written off where it has not said for seven days', async () => {
        quietLog();
        const at = await aPageThatRanOut(new Error('the gateway is down'));
        clockAt(new Date(PAGE_OVER.getTime() + PAYMENT_PAGE_GIVEN_UP_AFTER_MS));

        await assertWrittenOff(at);
    });

    test('and not where something else keeps it from being written off', async () => {
        const live = await aPageThatRanOut({ status: 'ended' });
        live.subscriberRepository.linkTenant(live.subscriber.id, 't2');
        const linked = await aPageThatRanOut({ status: 'ended' });
        await sent(linked);

        for (const [at, code] of [
            [live, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE],
            [linked, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE],
        ]) {
            assert.equal((await refused(at)).code, code);
            assert.deepEqual(at.gateway.askedPages, []);
        }
    });

    test('outside every transaction, and what it said is read in the turn that writes', async () => {
        const at = await aPageThatRanOut({ status: 'ended' });
        const steps = [];
        const turns = new RollbackRunner([at.payments]);
        let open = false;
        const transactions = {
            run: (work) =>
                turns.run(async (tx) => {
                    open = true;
                    try {
                        return await work(tx);
                    } finally {
                        open = false;
                    }
                }),
        };
        const links = {
            listPages: (ids, tx) => {
                steps.push(['pages', tx.transaction]);
                return at.pages.listPages(ids);
            },
            listLinks: (ids, tx) => {
                steps.push(['links', tx.transaction]);
                return at.pages.listLinks(ids);
            },
        };
        const findPage = at.gateway.findInvoicePaymentPage.bind(at.gateway);
        at.gateway.findInvoicePaymentPage = (input) => {
            steps.push(['asked', open ? 'inside' : 'outside']);
            return findPage(input);
        };

        await assertWrittenOff(at, { over: { transactions, links } });

        assert.deepEqual(steps, [
            ['pages', 1],
            ['links', 1],
            ['asked', 'outside'],
            ['pages', 2],
            ['links', 2],
        ]);
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('what an installation keeps says how an invoice can still be paid', () => {
    clockFrom(SENT_AT);

    test('nothing where it keeps no payment links: it is written off as ever', async () => {
        const at = await anInvoiceLeftOpen();
        await sent(at);
        await aPageOf(at, at.invoice);

        await assertWrittenOff(at, { over: { waysToPay: null } });
    });

    test('every link as mailed where it keeps no record of its mails', async () => {
        const at = await anInvoiceLeftOpen();
        const mail = aMailbox({ tellFailures: 1 });
        quietLog();
        await paymentLinksOver(at, { mail }).send(at.invoice.id, OPERATOR, new Date());

        assert.deepEqual(
            inShort(await refused(at, { over: { notices: null } })),
            linkUsable(at.invoice, USABLE_THROUGH),
        );
    });

    test('on the transaction of the invoice’s turn, whether a link was mailed included', async () => {
        const at = await anInvoiceLeftOpen();
        await sent(at);
        const readOn = [];
        const notices = {
            listForSubscription: (subscriptionId, tx) => {
                readOn.push(tx?.transaction);
                return at.notices.listForSubscription(subscriptionId);
            },
        };

        await refused(at, { over: { notices } });

        assert.deepEqual(readOn, [1]);
    });

    // @requirement SC-SEC-022 — What crosses the tenant policy is named; a tenant's reach only its subscriber and itself
    test('past the policy that keeps tenants apart', async () => {
        const at = await anInvoiceLeftOpen();
        await sent(at);
        const seen = [];
        const behindThePolicy = (target) =>
            new Proxy(target, {
                get:
                    (port, method) =>
                    (...args) => {
                        seen.push([method, frame.getStore()?.acrossTenants === true]);
                        return port[method](...args);
                    },
            });

        await refused(at, {
            over: {
                rlsBypass: BYPASS,
                links: behindThePolicy(at.pages),
                notices: behindThePolicy(at.notices),
            },
        });

        assert.deepEqual(seen, [
            ['listPages', true],
            ['listLinks', true],
            ['listForSubscription', true],
        ]);
    });

    /** The write-off as the whole platform composes it over `at`, which keeps `links`. */
    async function writeOffOfThePlatform(t, at, links) {
        const options = invoicingPlatform();
        options.persistence.entitlement.invoicePaymentLinkRepository = links;
        const building = Test.createTestingModule({ imports: [SaaSiCatModule.forRoot(options)] });
        for (const [token, value] of [
            [SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN, at.store],
            [SUBSCRIBER_LEDGER_REPOSITORY_TOKEN, at.ledger],
            [SubscriberService, at.subscribers],
            [SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN, at.payments],
            [INVOICE_COLLECTION_REPOSITORY_TOKEN, at.collections],
            [SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN, at.notices],
            [CONTRACT_TRANSACTION_RUNNER_TOKEN, new RollbackRunner([at.payments])],
            [TENANT_DELETION_RECORD_PORT_TOKEN, { findForSubscriber: async () => [] }],
        ]) {
            building.overrideProvider(token).useValue(value);
        }
        const moduleRef = await building.compile();
        t.after(() => moduleRef.close());
        const service = moduleRef.get(InvoiceWriteOffService, { strict: false });
        return service.writeOff(
            at.invoice.id,
            { reason: REASON, shownOwed: at.invoice.totalGross },
            OPERATOR,
            new Date(),
        );
    }

    test('to the write-off the platform composes, wherever a repository of links is wired', async (t) => {
        const at = await anInvoiceLeftOpen();
        await sent(at);

        await assert.rejects(writeOffOfThePlatform(t, at, at.pages), (error) => {
            assert.equal(
                error.getResponse().code,
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE,
            );
            return true;
        });
        const written = await writeOffOfThePlatform(t, at, undefined);
        assert.equal(written.entry.amount, at.invoice.totalGross);
    });
});
