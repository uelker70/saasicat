// An invoice somebody can pay on a page opened from its payment link, or whose
// payment there is on its way, is collected no other way: not by the run, not
// by paying now, and nothing that would follow a failure of it is decided. The
// page is in the way only until the gateway said that it is over, which the run
// asks once its time has passed, since a page nobody paid on ends without a
// report; then what was held back happens in that same run.
//
// Over an installation in memory whose pages, attempts and payments are kept as
// the persistence contract holds both adapters to keep them.

import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { toCents } from '@saasicat/core';

import { InvoicePaymentPageInquiry } from '../dist/billing/index.js';
import { PaymentCallbackService } from '../dist/payments/index.js';
import { FakeTenantAccessHoldRepository, FakeTransactionRunner } from '../dist/testing/index.js';
import {
    FIRST_RUN,
    after,
    anInvoiceToCollect,
    clockAt,
    clockFrom,
    entriesOf,
    paymentMethodOf,
    quietLog,
} from './helpers/invoice-collection.js';
import {
    PAGE_URL,
    aPageOf,
    anInvoiceWithAPage,
    paidByCard,
    recordedLog,
} from './helpers/invoice-paid-on-a-page.js';
import {
    invoicesUnder,
    invoicingPlatform,
    refusal,
    started,
    wiredInvoices,
} from './helpers/invoicing-platform.js';
import { collectionReported, reversalReported } from './helpers/money-events.js';
import { MAIN_ACCOUNT, hanging, signedCallback } from './helpers/payments.js';

afterEach(() => mock.restoreAll());

/** The first run after the page of `anInvoiceWithAPage` can no longer be paid on. */
const PAGE_OVER = after(FIRST_RUN, { days: 1 });
const NEXT_RUN = after(PAGE_OVER, { minutes: 15 });
/** The first run that asks again about a page `PAGE_OVER` asked about. */
const AN_HOUR_ON = after(PAGE_OVER, { minutes: 60 });
/** When the page of `anInvoiceWithAPage` stops counting as open though nobody says what became of it. */
const GIVEN_UP = after(PAGE_OVER, { days: 7 });
/** 09:00 in Berlin on the day the February invoice is collected by direct debit, and due. */
const DEBIT_DAY = new Date('2026-02-15T08:00:00.000Z');

const ENDED = { status: 'ended' };
const REFUSED_FOR_NOW = {
    status: 'failed',
    paymentRef: 'pi_short',
    reason: 'insufficient-funds',
    gatewayCode: 'insufficient_funds',
};

/** What of a run's or a tenant's start was not zero. */
const countedIn = (counts) => Object.fromEntries(Object.entries(counts).filter(([, n]) => n !== 0));

const runAt = (installation, at) => installation.collect(clockAt(at));

const statusesOf = ({ collections }) => collections.attempts.map((each) => each.status);

// @requirement SC-PRIC-127 — An invoice is collected as it says, and no other way while a page can still pay it
describe('the run, beside a page the invoice can be paid on', () => {
    clockFrom(FIRST_RUN);

    for (const status of ['OPENING', 'OPEN', 'PENDING']) {
        test(`collects nothing while the page is ${status}`, async () => {
            quietLog();
            const installation = await anInvoiceWithAPage({ status });

            await runAt(installation, after(FIRST_RUN, { minutes: 1 }));

            assert.deepEqual(installation.collections.attempts, []);
            assert.deepEqual(installation.gateway.collections, []);
        });
    }

    for (const status of ['ENDED', 'FAILED']) {
        test(`collects the invoice once the page is ${status}`, async () => {
            quietLog();
            const installation = await anInvoiceWithAPage({ status });

            await runAt(installation, FIRST_RUN);

            assert.deepEqual(statusesOf(installation), ['SUCCEEDED']);
        });
    }

    test('collects the invoice once a direct debit made on the page was refused', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { reported, pageNow, payments, invoice } = installation;
        await reported({
            status: 'pending',
            paymentRef: 'pi_page',
            paymentMethodType: 'sepa_debit',
        });
        await runAt(installation, FIRST_RUN);
        assert.deepEqual(installation.collections.attempts, [], 'collected beside the debit');

        await reported({ ...REFUSED_FOR_NOW, paymentRef: 'pi_page' });
        await runAt(installation, after(FIRST_RUN, { minutes: 15 }));

        const { status, paymentRef } = await pageNow();
        assert.deepEqual([status, paymentRef], ['ENDED', 'pi_page']);
        assert.deepEqual(statusesOf(installation), ['SUCCEEDED']);
        assert.equal(await payments.owedBy(invoice.id), 0);
    });

    test('sends a direct debit whose day has come only once the page is over', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('sepa_debit', { keepsPages: true });
        const { invoice, gateway, collections } = installation;
        gateway.answers.push(REFUSED_FOR_NOW);
        // Refused on its day, a second one is announced for a later day.
        await runAt(installation, DEBIT_DAY);
        await installation.paymentMethods.recordConfirmed(
            paymentMethodOf(invoice.subscriberId, 'sepa_debit', { paymentMethodRef: 'pm_other' }),
        );
        await installation.collection.payNow('t1', clockAt(after(DEBIT_DAY, { minutes: 5 })));
        const planned = collections.attempts.at(-1);
        assert.equal(planned.status, 'SCHEDULED', 'the premise: announced for a later day');
        const day = new Date(`${planned.collectOn}T08:00:00.000Z`);
        clockAt(after(day, { minutes: -30 }));
        const page = await aPageOf(installation, invoice);

        await runAt(installation, day);
        assert.equal(collections.attempts.at(-1).status, 'SCHEDULED');

        gateway.pageAnswers.set(page.pageRef, ENDED);
        await runAt(installation, after(day, { days: 1 }));
        assert.equal(collections.attempts.at(-1).status, 'SUCCEEDED');
        assert.equal(await installation.payments.owedBy(invoice.id), 0);
    });

    test('decides and tells what follows a failure only once the page is over', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('card', { keepsPages: true });
        const { gateway, mail, invoice, collections } = installation;
        gateway.answers.push(REFUSED_FOR_NOW);
        const { collect } = installation.gateway;
        // The page is opened between the refusal and what follows it.
        gateway.collect = async function (input) {
            const answer = await collect.call(this, input);
            gateway.collect = collect;
            await aPageOf(installation, invoice);
            return answer;
        };

        await runAt(installation, FIRST_RUN);
        assert.deepEqual([statusesOf(installation), mail.told], [['FAILED'], []]);

        gateway.pageAnswers.set(
            (await installation.pages.listPages([invoice.id]))[0].pageRef,
            ENDED,
        );
        await runAt(installation, PAGE_OVER);
        assert.equal(collections.attempts[0].followedUpAt.getTime(), PAGE_OVER.getTime());
        assert.deepEqual(
            mail.told.map((each) => each.notice.kind),
            ['collection-failed'],
        );
    });

    test('announces no direct debit planned before the page was opened, until the page is over', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('sepa_debit', { keepsPages: true });
        const { invoice, gateway, collections, mail, method } = installation;
        const { gatewayAccount, customerRef, paymentMethodRef } = method;
        await collections.plan({
            invoiceId: invoice.id,
            after: 0,
            collectOn: '2026-02-01',
            gatewayAccount,
            paymentMethodId: method.id,
            paymentMethodType: method.type,
            customerRef,
            paymentMethodRef,
            invoiceNumber: invoice.number,
            currency: invoice.currency,
        });
        const page = await aPageOf(installation, invoice);

        await runAt(installation, FIRST_RUN);
        assert.deepEqual([collections.attempts[0].announcedAt, mail.told], [null, []]);

        gateway.pageAnswers.set(page.pageRef, ENDED);
        await runAt(installation, PAGE_OVER);
        assert.deepEqual(
            mail.told.map((each) => each.notice.kind),
            ['collection-announced'],
        );
    });

    test('collects no replacement of a cancelled invoice while a page of the cancelled one is open', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { store, invoice } = installation;
        store.invoices.push({ ...invoice, id: 'invoice-2', number: 'AHP-2026-000002' });
        store.documents.set('invoice-2', { ...store.documents.get(invoice.id) });
        store.cancellations.push({ cancelledInvoiceId: invoice.id });

        await runAt(installation, FIRST_RUN);
        const answer = await installation.collection.payNow('t1', FIRST_RUN);

        assert.deepEqual(installation.collections.attempts, []);
        assert.deepEqual(countedIn(answer), { paymentMethod: true, payableOnPage: 1 });
    });

    test('collects with a payment method entered meanwhile only once the page is over', async () => {
        quietLog();
        let confirmed;
        const installation = await anInvoiceWithAPage({
            paymentMethodChanges: { afterConfirming: (listener) => (confirmed = listener) },
        });
        const { invoice, page, gateway, paymentMethods } = installation;
        await paymentMethods.recordConfirmed(
            paymentMethodOf(invoice.subscriberId, 'card', { paymentMethodRef: 'pm_entered' }),
        );

        await confirmed(invoice.subscriberId);
        await runAt(installation, after(FIRST_RUN, { minutes: 15 }));
        assert.deepEqual(installation.collections.attempts, [], 'collected beside the page');

        gateway.pageAnswers.set(page.pageRef, ENDED);
        await runAt(installation, PAGE_OVER);
        assert.deepEqual(
            gateway.collections.map((each) => each.paymentMethodRef),
            ['pm_entered'],
        );
    });

    test('collects nothing where a page is opened after it looked and before it charged', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('card', { keepsPages: true });
        const { store, invoice, gateway } = installation;
        const { holdChain } = store;
        store.holdChain = async (...args) => {
            store.holdChain = holdChain;
            await aPageOf(installation, invoice);
            return holdChain.apply(store, args);
        };

        await runAt(installation, FIRST_RUN);

        assert.deepEqual(installation.collections.attempts, []);
        assert.deepEqual(gateway.collections, []);
    });
});

describe('a page whose time is over and of which nothing was reported', () => {
    clockFrom(FIRST_RUN);

    test('is asked about by the run, which collects the invoice then', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { gateway, page, pageNow } = installation;
        gateway.pageAnswers.set(page.pageRef, ENDED);

        await runAt(installation, after(PAGE_OVER, { minutes: -1 }));
        assert.deepEqual(gateway.askedPages, [], 'asked while it could be paid on');

        await runAt(installation, PAGE_OVER);

        assert.deepEqual(gateway.askedPages, [
            { pageRef: page.pageRef, attemptKey: page.attemptKey },
        ]);
        assert.equal((await pageNow()).status, 'ENDED');
        assert.deepEqual(statusesOf(installation), ['SUCCEEDED']);
    });

    test('was paid on all the same: the payment is recorded, and nothing collected beside it', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { gateway, page, pageNow, payments, audits, invoice } = installation;
        gateway.pageAnswers.set(page.pageRef, paidByCard('pi_page', toCents(invoice.totalGross)));

        await runAt(installation, PAGE_OVER);

        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.equal((await pageNow()).status, 'PAID');
        assert.deepEqual(gateway.collections, []);
        assert.equal(entriesOf(audits, 'SUBSCRIPTION_INVOICE_PAYMENT_RECORDED')[0].page, 1);
    });

    for (const [what, answer] of [
        ['still open', { status: 'open' }],
        ['of nothing, since the gateway does not answer', new Error('503')],
    ]) {
        test(`is ${what}: nothing is collected, and the run an hour later asks again`, async () => {
            const log = recordedLog();
            const installation = await anInvoiceWithAPage();
            const { gateway, page, pageNow } = installation;
            gateway.pageAnswers.set(page.pageRef, answer);

            await runAt(installation, PAGE_OVER);
            assert.deepEqual(installation.collections.attempts, []);
            assert.equal((await pageNow()).status, 'OPEN');
            assert.equal(gateway.askedPages.length, 1);

            gateway.pageAnswers.set(page.pageRef, ENDED);
            await runAt(installation, AN_HOUR_ON);
            assert.deepEqual(statusesOf(installation), ['SUCCEEDED']);
            assert.ok(!log.join('\n').includes(PAGE_URL));
        });
    }

    test('is asked about once an hour by the run', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { gateway } = installation;

        await runAt(installation, PAGE_OVER);
        await runAt(installation, NEXT_RUN);
        await runAt(installation, new Date(AN_HOUR_ON.getTime() - 1));
        assert.equal(gateway.askedPages.length, 1);

        await runAt(installation, AN_HOUR_ON);
        assert.equal(gateway.askedPages.length, 2);
    });

    test('is asked about once a minute by a tenant that pays now', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { gateway, collection } = installation;
        const payNowAt = (at) => collection.payNow('t1', clockAt(at));

        await payNowAt(PAGE_OVER);
        await payNowAt(new Date(PAGE_OVER.getTime() + 59_999));
        assert.equal(gateway.askedPages.length, 1);

        await payNowAt(after(PAGE_OVER, { minutes: 1 }));
        assert.equal(gateway.askedPages.length, 2);
    });

    describe('though its gateway never says', () => {
        /** An installation whose gateway knows nothing of the page, and what it logs. */
        async function aPageNobodyKnows(options) {
            const log = recordedLog();
            const installation = await anInvoiceWithAPage(options);
            installation.gateway.pageAnswers.set(
                installation.page.pageRef,
                new Error('no such page'),
            );
            return { ...installation, log };
        }

        test('counts as open for seven days and not longer, and the log says so', async () => {
            const installation = await aPageNobodyKnows();
            const { pageNow, page, log } = installation;

            await runAt(installation, new Date(GIVEN_UP.getTime() - 1));
            assert.equal((await pageNow()).status, 'OPEN');
            assert.deepEqual(installation.collections.attempts, []);

            await runAt(installation, new Date(GIVEN_UP.getTime() + 60 * 60_000));

            const { status, paymentRef } = await pageNow();
            assert.deepEqual([status, paymentRef], ['ENDED', null]);
            assert.deepEqual(statusesOf(installation), ['SUCCEEDED']);
            assert.ok(
                log.some((line) => line.startsWith('warn') && line.includes(page.attemptKey)),
                log.join('\n'),
            );
        });

        test('is over to the moment seven days on', async () => {
            const { inquiry, page, pageNow } = await aPageNobodyKnows();
            clockAt(GIVEN_UP);

            assert.equal((await inquiry.askByKey(page.attemptKey)).kind, 'recorded');

            assert.equal((await pageNow()).status, 'ENDED');
        });

        test('takes a payment reported later still', async () => {
            const installation = await aPageNobodyKnows();
            const { inquiry, page, pageNow, reported, payments, invoice } = installation;
            clockAt(GIVEN_UP);
            await inquiry.askByKey(page.attemptKey);

            await reported(paidByCard('pi_page', toCents(invoice.totalGross)));

            assert.equal((await pageNow()).status, 'PAID');
            assert.equal(await payments.owedBy(invoice.id), 0);
        });

        test('is never given up with a payment on its way there', async () => {
            const installation = await aPageNobodyKnows({ status: 'PENDING' });

            await runAt(installation, after(GIVEN_UP, { days: 30 }));

            assert.equal((await installation.pageNow()).status, 'PENDING');
            assert.deepEqual(installation.collections.attempts, []);
        });

        test('is left to the payment reported on it while the gateway was asked', async () => {
            const { gateway, inquiry, page, pageNow, reported } = await aPageNobodyKnows();
            clockAt(GIVEN_UP);
            gateway.findInvoicePaymentPage = async () => {
                await reported({
                    status: 'pending',
                    paymentRef: 'pi_page',
                    paymentMethodType: 'sepa_debit',
                });
                throw new Error('no such page');
            };

            assert.equal((await inquiry.askByKey(page.attemptKey)).kind, 'unanswered');

            assert.equal((await pageNow()).status, 'PENDING');
        });
    });

    // @requirement SC-SEC-022 — What crosses the tenant policy is named; a tenant's reach only its subscriber and itself
    test('is asked about past the policy that keeps tenants apart, whoever asks', async () => {
        quietLog();
        const { gateway, gateways, money, pages, page, pageNow } = await anInvoiceWithAPage();
        gateway.pageAnswers.set(page.pageRef, { status: 'open' });
        clockAt(PAGE_OVER);
        const bypass = new AsyncLocalStorage();
        // What a policy does to a statement no tenant was selected for.
        const underPolicy = (target) =>
            new Proxy(target, {
                get:
                    (port, method) =>
                    (...args) => {
                        assert.ok(
                            bypass.getStore(),
                            `${String(method)} was hidden by the tenant policy`,
                        );
                        return port[method](...args);
                    },
            });
        const askedInside = [];
        const answer = gateway.findInvoicePaymentPage.bind(gateway);
        gateway.findInvoicePaymentPage = (input) => {
            askedInside.push(bypass.getStore() === true);
            return answer(input);
        };
        const inquiry = new InvoicePaymentPageInquiry(
            underPolicy(pages),
            underPolicy(money),
            gateways,
            new FakeTransactionRunner(),
            { runWithBypass: (work) => bypass.run(true, work) },
        );

        assert.equal((await inquiry.ask(page)).kind, 'open');

        gateway.pageAnswers.set(page.pageRef, ENDED);
        clockAt(after(PAGE_OVER, { minutes: 1 }));
        assert.equal((await inquiry.askByKey(page.attemptKey)).kind, 'recorded');
        assert.equal((await pageNow()).status, 'ENDED');
        // What a gateway's adapter does while it waits is held to the policy.
        assert.deepEqual(askedInside, [false, false]);
    });

    for (const status of ['OPEN', 'OPENING']) {
        test(`is neither asked about nor given up while ${status} for whoever may write nothing, and is for anybody else`, async () => {
            const { gateway, inquiry, page, pageNow } = await anInvoiceWithAPage({ status });
            if (status === 'OPEN') gateway.pageAnswers.set(page.pageRef, ENDED);
            clockAt(PAGE_OVER);

            assert.deepEqual(await inquiry.ask(page, async () => false), { kind: 'held-back' });
            assert.deepEqual([await pageNow(), gateway.askedPages], [page, []]);

            assert.deepEqual(await inquiry.ask(page), { kind: 'recorded' });
            assert.equal((await pageNow()).status, status === 'OPEN' ? 'ENDED' : 'FAILED');
        });
    }

    test('two runs at the same moment ask about once', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        clockAt(PAGE_OVER);

        await Promise.all([installation.collect(PAGE_OVER), installation.collect(PAGE_OVER)]);

        assert.equal(installation.gateway.askedPages.length, 1);
    });

    test('a payment on its way there is asked about before its time is over', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage({ status: 'PENDING' });
        const { gateway, page, pageNow, payments, invoice } = installation;
        gateway.pageAnswers.set(page.pageRef, paidByCard('pi_page', toCents(invoice.totalGross)));

        await runAt(installation, after(FIRST_RUN, { minutes: 15 }));

        assert.equal((await pageNow()).status, 'PAID');
        assert.equal(await payments.owedBy(invoice.id), 0);
    });

    test('whose opening was never answered is given up after five minutes, and asked of nobody', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage({ status: 'OPENING' });

        await runAt(installation, new Date(FIRST_RUN.getTime() + 5 * 60_000 - 1));
        assert.equal((await installation.pageNow()).status, 'OPENING');

        await runAt(installation, after(FIRST_RUN, { minutes: 5 }));

        assert.equal((await installation.pageNow()).status, 'FAILED');
        assert.deepEqual(installation.gateway.askedPages, []);
        assert.deepEqual(statusesOf(installation), ['SUCCEEDED']);
    });

    test('a gateway that never answers is given up on after twenty seconds', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { gateway, page, inquiry } = installation;
        clockAt(PAGE_OVER);
        gateway.pageAnswers.set(page.pageRef, hanging);
        mock.timers.reset();
        mock.timers.enable({ apis: ['Date', 'setTimeout'], now: PAGE_OVER });

        const asked = inquiry.askByKey(page.attemptKey);
        while (gateway.askedPages.length === 0) {
            await new Promise((resolve) => setImmediate(resolve));
        }
        mock.timers.tick(20_000);

        assert.equal((await asked).kind, 'unanswered');
        assert.equal((await installation.pageNow()).status, 'OPEN');
    });
});

// @requirement SC-PRIC-128 — A subscriber pays what is open now, except what a page can still pay
describe('a tenant that pays now, beside a page the invoice can be paid on', () => {
    clockFrom(FIRST_RUN);

    test('is told that the page is still open, and nothing is collected', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();

        const answer = await installation.collection.payNow('t1', FIRST_RUN);

        assert.deepEqual(countedIn(answer), { paymentMethod: true, payableOnPage: 1 });
        assert.deepEqual(installation.gateway.collections, []);
    });

    test('is told that a payment there is on its way', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage({ status: 'PENDING' });

        const answer = await installation.collection.payNow('t1', FIRST_RUN);

        assert.deepEqual(countedIn(answer), { paymentMethod: true, onTheirWay: 1 });
    });

    test('pays at once where the page turns out to be over', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { gateway, page, payments, invoice } = installation;
        gateway.pageAnswers.set(page.pageRef, ENDED);
        clockAt(PAGE_OVER);

        const answer = await installation.collection.payNow('t1', PAGE_OVER);

        assert.deepEqual(countedIn(answer), { paymentMethod: true, collected: 1 });
        assert.equal(await payments.owedBy(invoice.id), 0);
    });

    test('starts nothing where the page turns out to be paid', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { gateway, page, payments, invoice } = installation;
        gateway.pageAnswers.set(page.pageRef, paidByCard('pi_page', toCents(invoice.totalGross)));
        clockAt(PAGE_OVER);

        const answer = await installation.collection.payNow('t1', PAGE_OVER);

        assert.deepEqual(countedIn(answer), { paymentMethod: true });
        assert.deepEqual(gateway.collections, []);
        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.deepEqual(payments.credits, []);
    });
});

// @requirement SC-PRIC-129 — A reversal is told once, and what it was paid with collects nothing again
describe('an invoice whose payment on a page was taken back', () => {
    clockFrom(FIRST_RUN);

    /** An invoice paid on a page, and that payment reversed a day later. */
    async function anInvoiceOpenAgain() {
        const installation = await anInvoiceWithAPage({
            holds: new FakeTenantAccessHoldRepository(),
        });
        const { invoice, page, reported, deliver } = installation;
        await reported(paidByCard('pi_page', toCents(invoice.totalGross)));
        clockAt(PAGE_OVER);
        await deliver(
            reversalReported('evt_d1', page.attemptKey, {
                reversalRef: 'du_1',
                paymentRef: 'pi_page',
                withdrawnCents: toCents(invoice.totalGross),
            }),
        );
        assert.equal(await installation.payments.owedBy(invoice.id), invoice.totalGross);
        return installation;
    }

    test('is not collected with a payment method that was in use before', async () => {
        quietLog();
        const installation = await anInvoiceOpenAgain();

        await runAt(installation, NEXT_RUN);

        assert.deepEqual(installation.collections.attempts, []);
    });

    test('is collected with one the subscriber enters afterwards', async () => {
        quietLog();
        const installation = await anInvoiceOpenAgain();
        const { invoice, paymentMethods } = installation;
        await paymentMethods.recordConfirmed(
            paymentMethodOf(invoice.subscriberId, 'card', {
                paymentMethodRef: 'pm_new',
                confirmedAt: after(PAGE_OVER, { minutes: 5 }),
            }),
        );

        await runAt(installation, NEXT_RUN);

        assert.equal(await installation.payments.owedBy(invoice.id), 0);
    });

    test('is paid by the subscriber now with the one in use', async () => {
        quietLog();
        const installation = await anInvoiceOpenAgain();

        const answer = await installation.collection.payNow('t1', clockAt(NEXT_RUN));

        assert.deepEqual(countedIn(answer), { paymentMethod: true, collected: 1 });
    });
});

// @requirement SC-PRIC-030 — A payment method is entered in the gateway's own form, and SaaSiCat keeps a reference
describe('collecting starts', () => {
    clockFrom(FIRST_RUN);

    test('not while a page not settled is held at an account the file no longer names, which it names', async () => {
        quietLog();
        const { collection, pages, page } = await anInvoiceWithAPage();
        pages.rows[0].gatewayAccount = 'stripe-old';

        await assert.rejects(
            collection.onApplicationBootstrap(),
            /Payment pages not settled are held at 'stripe-old', which config\/saas\.yaml#payments\.accounts no longer names/,
        );

        await pages.resolvePage(page.id, { status: 'ENDED', paymentRef: null }, new Date());
        await collection.onApplicationBootstrap();
    });

    /** The options of an installation whose persistence bundle keeps `pages`. */
    function keeping(pages, invoice) {
        const options = invoicingPlatform({
            invoices: wiredInvoices({
                invoiceRepository: { ...invoicesUnder(), findById: async () => invoice },
            }),
        });
        options.persistence.entitlement.invoicePaymentLinkRepository = pages;
        options.persistence.core.transactionRunner = new FakeTransactionRunner();
        return options;
    }

    test('with the pages the persistence bundle keeps, whose accounts it asks for', async () => {
        const { pages, invoice } = await anInvoiceWithAPage();
        pages.rows[0].gatewayAccount = 'stripe-old';

        assert.match(
            await refusal(keeping(pages, invoice)),
            /Payment pages not settled are held at 'stripe-old'/,
        );
    });

    test('and what the gateway reports of a page the bundle keeps reaches it', async () => {
        quietLog();
        const { pages, page, invoice } = await anInvoiceWithAPage();
        const application = await started(keeping(pages, invoice));
        const over = { status: 'failed', paymentRef: null, reason: 'other', gatewayCode: null };

        await application
            .get(PaymentCallbackService, { strict: false })
            .handle(
                MAIN_ACCOUNT,
                signedCallback(collectionReported('evt_1', page.attemptKey, over)),
            );
        await application.close();

        assert.equal((await pages.findPageByKey(page.attemptKey)).status, 'ENDED');
    });
});
