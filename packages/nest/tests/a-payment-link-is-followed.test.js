// Where a mailed payment link leads whoever follows it: to the one page the
// gateway holds open for its invoice, or to the installation's return page with
// what to say there. Followed often, by two at once, late, after the invoice was
// settled another way, while the gateway does not answer — and never to a page
// the database does not hold open, nor to an error.
//
// Over an installation in memory whose invoices, attempts, payments, links and
// pages are kept as the persistence contract holds both adapters to keep them.
// The races against PostgreSQL are the persistence's own, and what the route
// answers is `the-route-a-payment-link-leads-to`'s.

import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import {
    PAYMENT_PAGE_ASK_INTERVAL_MS,
    PAYMENT_PAGE_GIVEN_UP_AFTER_MS,
    PAYMENT_PAGE_OPENING_LEASE_MS,
    PAYMENT_PAGE_OPEN_TIMEOUT_MS,
    PAYMENT_PAGE_RETRY_AFTER_MS,
    toCents,
} from '@saasicat/core';

import { PAYMENT_LINK_ANSWER_TIMEOUT_MS } from '../dist/billing/index.js';
import { MaintenanceService } from '../dist/index.js';
import { clockAt, clockFrom, quietLog } from './helpers/invoice-collection.js';
import {
    PAGE_URL,
    aPageOf,
    anyLineLogged,
    paidByCard,
    recordedLog,
} from './helpers/invoice-paid-on-a-page.js';
import {
    PAYMENT_LINK,
    SENT_AT,
    USABLE_UNTIL,
    anInvoiceLeftOpen,
    digestOf,
    linkUsesOver,
    noMailHandedOn,
    replaced,
    returnedWith,
    tokenMailed,
} from './helpers/invoice-payment-links.js';
import { OPERATOR, REASON, writeOffsOver } from './helpers/invoice-write-offs.js';
import { FakeMaintenanceWindowPort, OPERATOR as DEPLOYER } from './helpers/maintenance-windows.js';
import { collectionReported, reversalReported, succeeded } from './helpers/money-events.js';
import { MAIN_ACCOUNT, hanging, providerRefusal, signedCallback } from './helpers/payments.js';
import { BYPASS, frame, visibleTo } from './helpers/row-level-policy.js';

const DAY_MS = 24 * 60 * 60_000;

/** `SENT_AT` and `ms` milliseconds. */
const later = (ms) => new Date(SENT_AT.getTime() + ms);

/** The address of the `n`th page the scripted gateway opened. */
const PAGE = (n) => `https://gateway.example/pay/cs_page_${n}`;

/** An invoice left open and a link mailed for it, followed over what `over` names. */
async function aLinkMailed({ before, over, kept } = {}) {
    const installation = await anInvoiceLeftOpen('card', before, kept);
    const token = await tokenMailed(installation);
    const uses = linkUsesOver(installation, over);
    return { ...installation, token, uses, follow: (each = token) => uses.follow(each) };
}

/** Waits until the gateway is being asked for a page, and whoever else came has seen it opened. */
async function untilAsked({ gateway }) {
    while (gateway.pagesOpened.length === 0) await pause(5);
    await pause(50);
}

const statusesOf = ({ pages }) => pages.rows.map((row) => row.status);

/** What the gateway reports of money, handed to the callback route. */
const reported = ({ callbacks }, event) => callbacks.handle(MAIN_ACCOUNT, signedCallback(event));

/** 20 of the invoice paid by card, by a collection before the deletion. */
const twentyPaid = async (at) => {
    at.gateway.answers.push(succeeded(at.invoice, 'pi_1', 20));
    await at.collect(new Date());
};

/** What is still pursued of the invoice written off, its link not handed on as far as is known. */
const writtenOff = async (at) => {
    noMailHandedOn(at);
    return writeOffsOver(at).writeOff(
        at.invoice.id,
        { reason: REASON, shownOwed: await at.payments.owedBy(at.invoice.id) },
        OPERATOR,
        new Date(),
    );
};

const cancelled = ({ cancellation, invoice }) =>
    cancellation.cancel(invoice.id, { reason: REASON }, OPERATOR, new Date());

/** The subscriber's customer again, as a join leaves it. */
const returned = ({ subscriberRepository, subscriber }) =>
    subscriberRepository.linkTenant(subscriber.id, 't2');

/** A payment of the whole invoice reported by the gateway for the page `attemptKey` names. */
const paidOn = (at, attemptKey, paymentRef = 'pi_page') =>
    reported(
        at,
        collectionReported(
            `evt_${paymentRef}`,
            attemptKey,
            paidByCard(paymentRef, toCents(at.invoice.totalGross)),
        ),
    );

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link followed', () => {
    clockFrom(SENT_AT);

    test('has the gateway open a page for what is owed, and leads there', async () => {
        const at = await aLinkMailed();

        assert.equal(await at.follow(), PAGE(1));

        const { invoice, gateway } = at;
        assert.deepEqual(gateway.pagesOpened, [
            {
                attemptKey: `saasicat:page:${invoice.id}:1`,
                invoiceId: invoice.id,
                invoiceNumber: invoice.number,
                amountCents: toCents(invoice.totalGross),
                currency: 'EUR',
                methods: ['card', 'sepa_debit'],
                successUrl: returnedWith('completed'),
                cancelUrl: returnedWith('cancelled'),
            },
        ]);
        const [page, ...others] = await at.pages.listPages([invoice.id]);
        assert.deepEqual(
            [page.status, page.gatewayAccount, page.provider, page.amount, page.url, others],
            ['OPEN', MAIN_ACCOUNT, 'stripe', invoice.totalGross, PAGE(1), []],
        );
    });

    test('partly paid, for what is still owed', async () => {
        const at = await aLinkMailed({ before: twentyPaid });

        await at.follow();

        assert.deepEqual(
            at.gateway.pagesOpened.map((page) => page.amountCents),
            [toCents(at.invoice.totalGross) - 2000],
        );
    });

    test('written off in part, for what a reversal opened again', async () => {
        quietLog();
        const at = await aLinkMailed({ before: twentyPaid });
        await writtenOff(at);
        await reported(
            at,
            reversalReported('evt_r1', at.collections.attempts[0].attemptKey, {
                reversalRef: 'du_1',
                paymentRef: 'pi_1',
                withdrawnCents: 2000,
            }),
        );

        await at.follow();

        assert.deepEqual(
            at.gateway.pagesOpened.map((page) => page.amountCents),
            [2000],
        );
    });

    test('a hundred times while its page can be paid on, asks the gateway for nothing more', async () => {
        const at = await aLinkMailed();
        await at.follow();

        for (let use = 0; use < 100; use += 1) assert.equal(await at.follow(), PAGE(1));

        assert.equal(at.gateway.pagesOpened.length, 1);
        assert.deepEqual(at.gateway.askedPages, []);
        assert.equal(at.pages.rows.length, 1);
    });

    test('beside another of the same invoice, leads to the one page', async () => {
        const at = await aLinkMailed();
        const second = await tokenMailed(at);
        assert.notEqual(second, at.token);

        assert.deepEqual([await at.follow(), await at.follow(second)], [PAGE(1), PAGE(1)]);
        assert.equal(at.gateway.pagesOpened.length, 1);
    });

    test('leads to a page of its own invoice, whatever another subscriber owes', async () => {
        const at = await aLinkMailed();
        const other = await at.aPayingSubscriber('t9');
        const others = await at.anInvoiceMailed(other.subscriber.id, SENT_AT);
        await at.subscriberRepository.unlinkTenant('t9', SENT_AT);
        const theirs = await tokenMailed(at, others);

        assert.deepEqual([await at.follow(theirs), await at.follow()], [PAGE(1), PAGE(2)]);
        assert.deepEqual(
            at.gateway.pagesOpened.map((page) => page.invoiceId),
            [others.id, at.invoice.id],
        );
    });

    test('decides in the turn of the account and then of the chain, and has the gateway open the page outside it', async () => {
        const installation = await anInvoiceLeftOpen();
        const token = await tokenMailed(installation);
        const seen = [];
        let open = false;
        const inTurn = (what) => seen.push([what, open]);
        const uses = linkUsesOver(installation, {
            ledger: { holdAccount: async () => inTurn('the account') },
            invoices: new Proxy(installation.store, {
                get: (store, name) =>
                    name === 'holdChain'
                        ? async (...args) => {
                              inTurn('the chain');
                              return store.holdChain(...args);
                          }
                        : store[name],
            }),
            gateways: {
                forNewPaymentMethods: () => ({
                    ...installation.gateways.forNewPaymentMethods(),
                    gateway: {
                        openInvoicePaymentPage: async (input) => {
                            inTurn('the gateway');
                            return installation.gateway.openInvoicePaymentPage(input);
                        },
                    },
                }),
            },
            transactions: {
                run: async (work) => {
                    open = true;
                    return work({}).finally(() => {
                        open = false;
                    });
                },
            },
        });

        await uses.follow(token);

        assert.deepEqual(seen, [
            ['the account', true],
            ['the chain', true],
            ['the gateway', false],
            ['the account', true],
            ['the chain', true],
        ]);
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link followed by two at the same moment', () => {
    clockFrom(SENT_AT);

    for (const [who, processes] of [
        ['in one process', (at) => [at.uses, at.uses]],
        ['in two processes', (at) => [at.uses, linkUsesOver(at)]],
    ]) {
        test(`${who}, opens one page, and leads both there`, async () => {
            const at = await aLinkMailed();
            const second = await tokenMailed(at);
            const answer = Promise.withResolvers();
            at.gateway.openings.push(answer.promise);
            const [one, other] = processes(at);

            const both = [one.follow(at.token), other.follow(second), other.follow(at.token)];
            await untilAsked(at);
            assert.deepEqual(statusesOf(at), ['OPENING']);
            answer.resolve({});

            assert.deepEqual(await Promise.all(both), [PAGE(1), PAGE(1), PAGE(1)]);
            assert.equal(at.gateway.pagesOpened.length, 1);
        });
    }

    test('in one process, holds one turn of the invoice for a hundred of them', async () => {
        const at = await aLinkMailed();
        await at.follow();
        let turns = 0;
        const uses = linkUsesOver(at, { ledger: { holdAccount: async () => (turns += 1) } });

        const answers = await Promise.all(Array.from({ length: 100 }, () => uses.follow(at.token)));

        assert.deepEqual([new Set(answers), turns], [new Set([PAGE(1)]), 1]);
        await uses.follow(at.token);
        assert.equal(turns, 2, 'a later use is decided anew');
    });

    test('is told to try again where the page the other opens is refused', async () => {
        quietLog();
        const at = await aLinkMailed();
        const answer = Promise.withResolvers();
        at.gateway.openings.push(answer.promise);

        const both = [at.follow(), linkUsesOver(at).follow(at.token)];
        await untilAsked(at);
        answer.resolve(providerRefusal());

        assert.deepEqual(await Promise.all(both), [
            returnedWith('unavailable'),
            returnedWith('unavailable'),
        ]);
        assert.deepEqual([at.gateway.pagesOpened.length, statusesOf(at)], [1, ['FAILED']]);
    });
});

/** Lets every step that waits for nothing but the clock run, `ms` of it. */
async function elapse(ms, step = 250) {
    for (let passed = 0; passed < ms; passed += step) {
        await new Promise((resolve) => setImmediate(resolve));
        mock.timers.tick(step);
    }
    await new Promise((resolve) => setImmediate(resolve));
}

/** A test whose clock and timers stand still until it lets them go. */
function timersFrom(at) {
    mock.timers.enable({ apis: ['Date', 'setTimeout'], now: at });
}

// @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
describe('a payment link followed is answered in time', () => {
    test('where the gateway does not answer, and its page is given up', async (t) => {
        t.after(() => mock.timers.reset());
        timersFrom(SENT_AT);
        quietLog();
        const at = await aLinkMailed();
        at.gateway.openings.push(hanging);

        const use = at.follow();
        await elapse(PAYMENT_PAGE_OPEN_TIMEOUT_MS + 1000);

        assert.equal(await use, returnedWith('unavailable'));
        assert.deepEqual(statusesOf(at), ['FAILED']);
    });

    test('where a page another process has opened is answered by nobody', async (t) => {
        t.after(() => mock.timers.reset());
        timersFrom(SENT_AT);
        const at = await aLinkMailed();
        await aPageOf(at, at.invoice, 'OPENING');

        const use = at.follow();
        await elapse(PAYMENT_PAGE_OPEN_TIMEOUT_MS + 1000);

        assert.equal(await use, returnedWith('unavailable'));
        assert.deepEqual([statusesOf(at), at.gateway.pagesOpened], [['OPENING'], []]);
    });

    test('where the database does not answer, and the next use asks it again', async (t) => {
        t.after(() => mock.timers.reset());
        timersFrom(SENT_AT);
        quietLog();
        const at = await aLinkMailed();
        let asked = 0;
        const links = new Proxy(at.pages, {
            get(store, name) {
                if (name !== 'findLinkByTokenHash') return store[name].bind(store);
                return (digest) => {
                    asked += 1;
                    return asked === 1 ? new Promise(() => {}) : store.findLinkByTokenHash(digest);
                };
            },
        });
        const uses = linkUsesOver(at, { links });

        const first = uses.follow(at.token);
        await elapse(PAYMENT_LINK_ANSWER_TIMEOUT_MS, 1000);

        assert.equal(await first, returnedWith('unavailable'));
        assert.equal(await uses.follow(at.token), PAGE(1));
    });

    test('where what it is decided on never settles', async () => {
        quietLog();
        mock.timers.enable({ apis: ['Date'], now: SENT_AT });
        try {
            const at = await aLinkMailed();
            await aPageOf(at, at.invoice);
            clockAt(later(DAY_MS));
            let asked = 0;
            const inquiry = {
                ask: async () => {
                    asked += 1;
                    return { kind: 'recorded' };
                },
            };

            const answer = await linkUsesOver(at, { inquiry }).follow(at.token);

            assert.deepEqual([answer, asked], [returnedWith('unavailable'), 6]);
        } finally {
            mock.timers.reset();
        }
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link followed once the time of its page is over', () => {
    clockFrom(SENT_AT);

    /** A link whose first page ran out a day after it was opened, the gateway saying `answer` of it. */
    async function aPageThatRanOut(answer) {
        const at = await aLinkMailed();
        await at.follow();
        if (answer) at.gateway.pageAnswers.set('cs_page_1', answer);
        clockAt(later(DAY_MS));
        return at;
    }

    test('leads to another page once the gateway said that nobody paid', async () => {
        const at = await aPageThatRanOut({ status: 'ended' });

        assert.equal(await at.follow(), PAGE(2));
        assert.deepEqual(statusesOf(at), ['ENDED', 'OPEN']);
        assert.equal(at.gateway.pagesOpened[1].attemptKey, `saasicat:page:${at.invoice.id}:2`);
    });

    test('says that the invoice is paid where the gateway knows of a payment nobody reported', async () => {
        const at = await aLinkMailed();
        await at.follow();
        at.gateway.pageAnswers.set(
            'cs_page_1',
            paidByCard('pi_unreported', toCents(at.invoice.totalGross)),
        );
        clockAt(later(DAY_MS));

        assert.equal(await at.follow(), returnedWith('paid'));
        assert.equal(await at.payments.owedBy(at.invoice.id), 0);
        assert.deepEqual([statusesOf(at), at.gateway.pagesOpened.length], [['PAID'], 1]);
    });

    test('leads to the same page where the gateway still takes a payment on it', async () => {
        const at = await aPageThatRanOut({ status: 'open' });

        assert.equal(await at.follow(), PAGE(1));
        assert.equal(at.gateway.pagesOpened.length, 1);
    });

    test('says to try again where the gateway does not say, and asks it once a minute', async () => {
        quietLog();
        const at = await aPageThatRanOut(new Error('the gateway is down'));

        for (let use = 0; use < 20; use += 1) {
            assert.equal(await at.follow(), returnedWith('unavailable'));
        }
        assert.equal(at.gateway.askedPages.length, 1);
        clockAt(later(DAY_MS + PAYMENT_PAGE_ASK_INTERVAL_MS));
        await at.follow();

        assert.equal(at.gateway.askedPages.length, 2);
        assert.deepEqual([statusesOf(at), at.gateway.pagesOpened.length], [['OPEN'], 1]);
    });

    test('leads to another page where the gateway has not said for seven days', async () => {
        quietLog();
        const at = await aPageThatRanOut(new Error('the gateway is down'));
        clockAt(later(DAY_MS + PAYMENT_PAGE_GIVEN_UP_AFTER_MS));

        assert.equal(await at.follow(), PAGE(2));
        assert.deepEqual(statusesOf(at), ['ENDED', 'OPEN']);
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a page that did not open', () => {
    clockFrom(SENT_AT);

    for (const [how, answer] of [
        ['is refused by the gateway', providerRefusal()],
        ['is answered without an address', { url: 'nowhere' }],
    ]) {
        test(`since it ${how}, leads to the return page, and is asked for again a minute later`, async () => {
            quietLog();
            const at = await aLinkMailed();
            at.gateway.openings.push(answer);

            for (let use = 0; use < 20; use += 1) {
                assert.equal(await at.follow(), returnedWith('unavailable'));
            }
            assert.deepEqual([at.gateway.pagesOpened.length, statusesOf(at)], [1, ['FAILED']]);
            clockAt(later(PAYMENT_PAGE_RETRY_AFTER_MS));

            assert.equal(await at.follow(), PAGE(2));
            assert.deepEqual(statusesOf(at), ['FAILED', 'OPEN']);
        });
    }

    test('since the process that asked for it is gone, is given up for another', async () => {
        const at = await aLinkMailed();
        await aPageOf(at, at.invoice, 'OPENING');
        clockAt(later(PAYMENT_PAGE_OPENING_LEASE_MS));

        assert.equal(await at.follow(), PAGE(1));
        assert.deepEqual(statusesOf(at), ['FAILED', 'OPEN']);
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a page the gateway opened after something else became of it leads nobody there', () => {
    clockFrom(SENT_AT);

    /** Follows a link, `meanwhile` happening while the gateway opens the page. */
    async function followedWhile(meanwhile, before) {
        const at = await aLinkMailed({ before });
        const answer = Promise.withResolvers();
        at.gateway.openings.push(answer.promise);
        const use = at.follow();
        await untilAsked(at);
        assert.deepEqual(statusesOf(at), ['OPENING'], 'the premise: the gateway is being asked');
        await meanwhile(at);
        answer.resolve({});
        return { at, answer: await use };
    }

    test('its opening given up and another page open: to that one', async () => {
        const logged = recordedLog();
        const { at, answer } = await followedWhile(async (installation) => {
            clockAt(later(PAYMENT_PAGE_OPENING_LEASE_MS));
            assert.equal(await linkUsesOver(installation).follow(installation.token), PAGE(2));
        });

        assert.equal(answer, PAGE(2));
        assert.deepEqual(statusesOf(at), ['FAILED', 'OPEN']);
        assert.ok(logged.some((line) => line.includes('Nobody is sent there')));
    });

    test('and a payment made on it all the same is recorded, once, and settles the invoice', async () => {
        quietLog();
        const { at } = await followedWhile(async ({ pages }) => {
            await pages.recordFailed(pages.rows[0].id, new Date());
        });

        await paidOn(at, at.gateway.pagesOpened[0].attemptKey);

        assert.equal(await at.payments.owedBy(at.invoice.id), 0);
        assert.deepEqual(statusesOf(at), ['PAID']);
        assert.equal(await at.follow(), returnedWith('paid'));
    });

    test('a payment on it reported first: to the return page, the invoice paid', async () => {
        quietLog();
        const { at, answer } = await followedWhile((installation) =>
            paidOn(installation, installation.pages.rows[0].attemptKey),
        );

        assert.equal(answer, returnedWith('paid'));
        assert.deepEqual(statusesOf(at), ['PAID']);
    });

    for (const [what, meanwhile, before, state] of [
        [
            'the invoice paid another way',
            (at) =>
                reported(
                    at,
                    collectionReported(
                        'evt_late',
                        at.collections.attempts[0].attemptKey,
                        paidByCard('pi_1', toCents(at.invoice.totalGross)),
                    ),
                ),
            async (at) => {
                at.gateway.answers.push({
                    status: 'failed',
                    paymentRef: 'pi_1',
                    reason: 'other',
                    gatewayCode: null,
                });
                await at.collect(new Date());
            },
            'paid',
        ],
        ['the invoice cancelled', cancelled, undefined, 'not-payable'],
        [
            // Not before: a page being opened keeps the invoice from being written off.
            'its opening given up and the invoice written off',
            (at) => {
                clockAt(later(PAYMENT_PAGE_OPENING_LEASE_MS));
                return writtenOff(at);
            },
            undefined,
            'not-payable',
        ],
    ]) {
        test(`${what}: to the return page`, async () => {
            quietLog();
            const { answer } = await followedWhile(meanwhile, before);

            assert.equal(answer, returnedWith(state));
        });
    }
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link that leads to no page', () => {
    clockFrom(SENT_AT);

    /** Where the link leads, the gateway not asked for anything. */
    async function withoutTheGateway(at, token = at.token, over = {}) {
        const answer = await linkUsesOver(at, over).follow(token);
        assert.deepEqual([at.gateway.pagesOpened, at.gateway.askedPages], [[], []]);
        return answer;
    }

    test('says that a payment made on a page is on its way', async () => {
        const at = await aLinkMailed();
        await aPageOf(at, at.invoice, 'PENDING');

        assert.equal(await withoutTheGateway(at), returnedWith('pending'));
    });

    for (const status of ['SUBMITTED', 'PENDING']) {
        test(`says that a payment is on its way while a collection is ${status}`, async () => {
            quietLog();
            const at = await aLinkMailed({
                before: async (installation) => {
                    installation.gateway.answers.push({
                        status: 'failed',
                        paymentRef: 'pi_1',
                        reason: 'other',
                        gatewayCode: null,
                    });
                    await installation.collect(new Date());
                },
            });
            at.collections.attempts[0].status = status;

            assert.equal(await withoutTheGateway(at), returnedWith('pending'));
        });
    }

    test('says that the invoice is paid, once a payment on its page arrived', async () => {
        const at = await aLinkMailed();
        const page = await aPageOf(at, at.invoice);
        await paidOn(at, page.attemptKey);

        assert.equal(await withoutTheGateway(at), returnedWith('paid'));
    });

    for (const [what, become] of [
        ['for an invoice cancelled', cancelled],
        ['for an invoice written off', writtenOff],
        ['of a subscriber with a live tenant again', returned],
        ['whose time is over', () => clockAt(USABLE_UNTIL)],
    ]) {
        test(`${what}, says that it does not pay`, async () => {
            const at = await aLinkMailed();
            await become(at);

            assert.equal(await withoutTheGateway(at), returnedWith('not-payable'));
        });
    }

    test('for the invoice that cancels another, says that it does not pay', async () => {
        const at = await aLinkMailed();
        const { cancellationInvoice } = await cancelled(at);
        const token = 'C'.repeat(43);
        await at.pages.recordLink({
            invoiceId: cancellationInvoice.id,
            tokenHash: digestOf(token),
            sentAt: SENT_AT,
            usableUntil: USABLE_UNTIL,
            sentBy: OPERATOR,
        });

        assert.equal(await withoutTheGateway(at, token), returnedWith('not-payable'));
    });

    test('for an invoice cancelled beside its open page, says that it does not pay', async () => {
        const at = await aLinkMailed();
        await aPageOf(at, at.invoice);
        await cancelled(at);

        assert.equal(await withoutTheGateway(at), returnedWith('not-payable'));
    });

    test('while a deletion of its subscriber’s tenant is under way, says that it does not pay', async () => {
        const at = await aLinkMailed();
        const deletions = [
            { subscriberId: at.subscriber.id, tenantId: 't2', closedAt: null, halt: null },
        ];

        assert.equal(
            await withoutTheGateway(at, at.token, { deletions }),
            returnedWith('not-payable'),
        );
    });

    test('for an invoice in another currency than the installation’s, says that it does not pay', async () => {
        const at = await aLinkMailed();
        at.store.invoices.find((each) => each.id === at.invoice.id).currency = 'CHF';

        assert.equal(await withoutTheGateway(at), returnedWith('not-payable'));
        assert.deepEqual(at.pages.rows, []);
    });

    test('is still used a millisecond before its end', async () => {
        const at = await aLinkMailed();
        clockAt(new Date(USABLE_UNTIL.getTime() - 1));

        assert.equal(await at.follow(), PAGE(1));
    });

    test('is told apart from a return page’s own query and fragment', async () => {
        const at = await aLinkMailed();
        const settings = {
            currency: 'EUR',
            payments: {
                invoicePaymentLink: {
                    ...PAYMENT_LINK,
                    returnUrl: 'https://app.example/?tab=1&state=old#/payment',
                },
            },
        };

        assert.equal(
            await withoutTheGateway(at, 'x'.repeat(43), { settings }),
            'https://app.example/?tab=1&state=not-payable#/payment',
        );
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link followed whose own page is open already', () => {
    clockFrom(SENT_AT);

    for (const [who, over, become] of [
        ['of a subscriber with a live tenant again', () => ({}), returned],
        [
            'while a deletion of its subscriber’s tenant is under way',
            ({ subscriber }) => ({
                deletions: [
                    { subscriberId: subscriber.id, tenantId: 't2', closedAt: null, halt: null },
                ],
            }),
            () => {},
        ],
    ]) {
        test(`${who}, still leads there, and to none once it is over`, async () => {
            const at = await aLinkMailed();
            await at.follow();
            become(at);
            const uses = linkUsesOver(at, over(at));

            assert.equal(await uses.follow(at.token), PAGE(1));
            at.gateway.pageAnswers.set('cs_page_1', { status: 'ended' });
            clockAt(later(DAY_MS));

            assert.equal(await uses.follow(at.token), returnedWith('not-payable'));
            assert.equal(at.gateway.pagesOpened.length, 1);
        });
    }
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link for an invoice that replaced another', () => {
    clockFrom(SENT_AT);

    /** A link for the replacement, a page of the replaced invoice standing in `status`. */
    async function besideAPageOfTheOther(status) {
        const at = await anInvoiceLeftOpen('card', async (installation) => {
            await replaced({})(installation);
        });
        const token = await tokenMailed(at, at.replacement);
        const page = await aPageOf(at, at.invoice, status);
        return { ...at, token, page, follow: () => linkUsesOver(at).follow(token) };
    }

    test('says that a payment on the other’s page is on its way', async () => {
        const at = await besideAPageOfTheOther('PENDING');

        assert.equal(await at.follow(), returnedWith('pending'));
        assert.deepEqual(at.gateway.pagesOpened, []);
    });

    for (const status of ['OPEN', 'OPENING']) {
        test(`leads to neither while the other’s page is ${status}`, async () => {
            const at = await besideAPageOfTheOther(status);

            assert.equal(await at.follow(), returnedWith('unavailable'));
            assert.deepEqual([at.gateway.pagesOpened, at.gateway.askedPages], [[], []]);
        });
    }

    test('leads to a page of its own once the gateway said that the other’s is over', async () => {
        const at = await besideAPageOfTheOther('OPEN');
        at.gateway.pageAnswers.set(at.page.pageRef, { status: 'ended' });
        clockAt(later(DAY_MS));

        assert.equal(await at.follow(), PAGE(1));
        assert.deepEqual(
            at.gateway.pagesOpened.map((page) => page.invoiceId),
            [at.replacement.id],
        );
    });

    test('leads to neither where the gateway still takes a payment on the other’s', async () => {
        const at = await besideAPageOfTheOther('OPEN');
        clockAt(later(DAY_MS));

        assert.equal(await at.follow(), returnedWith('unavailable'));
        assert.equal(at.gateway.askedPages.length, 1);
        assert.deepEqual(at.gateway.pagesOpened, []);
    });

    test('leads to its own page while one of the other is open beside it', async () => {
        const at = await besideAPageOfTheOther('OPEN');
        await aPageOf(at, at.replacement);

        assert.equal(await at.follow(), `${PAGE_URL}/page-2`);
    });
});

// @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
describe('what is no token anybody was sent', () => {
    clockFrom(SENT_AT);

    for (const [what, forged] of [
        ['nothing', () => ''],
        ['a character too few', (token) => token.slice(1)],
        ['a character too many', (token) => `${token}A`],
        ['a character base64url has not', (token) => `${token.slice(1)}+`],
        ['a letter beyond ASCII', (token) => `${token.slice(1)}ä`],
        ['a line break at its end', (token) => `${token.slice(1)}\n`],
        ['the digest that is kept of it', (token) => digestOf(token)],
        ['a hundred thousand spaces', () => ' '.repeat(100_000)],
    ]) {
        test(`${what}: does not pay, and nothing is read`, async () => {
            const at = await aLinkMailed();
            const untouched = new Proxy({}, { get: () => assert.fail('something was read') });
            const uses = linkUsesOver(at, {
                links: untouched,
                invoices: untouched,
                ledger: untouched,
                transactions: untouched,
            });

            assert.equal(await uses.follow(forged(at.token)), returnedWith('not-payable'));
        });
    }

    for (const [what, prepare] of [
        ['a token nobody was sent', async (at) => ({ token: 'A'.repeat(43), at })],
        [
            'the token of a link whose time is over',
            async (at) => {
                clockAt(USABLE_UNTIL);
                return { token: at.token, at };
            },
        ],
    ]) {
        test(`${what}: does not pay, one row looked for and no turn taken`, async () => {
            const { token, at } = await prepare(await aLinkMailed());
            const read = [];
            const links = {
                findLinkByTokenHash: async (digest) => {
                    read.push(digest);
                    return at.pages.findLinkByTokenHash(digest);
                },
            };
            const untouched = new Proxy({}, { get: () => assert.fail('a turn was taken') });
            const uses = linkUsesOver(at, {
                links,
                invoices: untouched,
                ledger: untouched,
                transactions: untouched,
            });

            assert.equal(await uses.follow(token), returnedWith('not-payable'));
            assert.deepEqual(read, [digestOf(token)]);
        });
    }
});

// @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
describe('the token of a payment link followed', () => {
    clockFrom(SENT_AT);

    test('reaches neither the gateway nor what is kept, and what goes wrong is logged without it', async () => {
        const logged = anyLineLogged();
        const at = await aLinkMailed();
        await at.follow();
        clockAt(later(DAY_MS));
        at.gateway.pageAnswers.set('cs_page_1', new Error('the gateway is down'));
        await at.follow();
        const failing = {
            ...LINKS_THAT_ANSWER_NOTHING,
            findLinkByTokenHash: async () => {
                throw new Error(`no answer for GET /public/payment-links/${at.token}`);
            },
        };

        assert.equal(
            await linkUsesOver(at, { links: failing }).follow(at.token),
            returnedWith('unavailable'),
        );

        const said = JSON.stringify(logged);
        assert.match(said, /could not be followed/);
        assert.match(said, /no answer for GET/);
        for (const [where, text] of Object.entries({
            'the log': said,
            'what the gateway was sent': JSON.stringify([
                at.gateway.pagesOpened,
                at.gateway.askedPages,
            ]),
            'what is kept': JSON.stringify([at.pages.rows, at.pages.links, at.audits]),
        })) {
            assert.ok(!text.includes(at.token), `the token is in ${where}`);
        }
    });
});

describe('a page at the gateway that could not be written down', () => {
    clockFrom(SENT_AT);

    test('is logged with what went wrong and without its address, which anybody could open', async () => {
        const logged = anyLineLogged();
        const at = await aLinkMailed();
        // A driver names the values of the statement that failed.
        mock.method(at.pages, 'recordOpened', async (_id, { url }) => {
            throw new Error(`Failed query: update pages, params: OPEN,${url}`, {
                cause: new Error(`the connection ended while writing ${url}`),
            });
        });

        assert.equal(await at.follow(), returnedWith('unavailable'));

        const said = JSON.stringify(logged);
        assert.match(said, /Failed query: update pages/);
        assert.match(said, /the connection ended while writing/);
        assert.ok(!said.includes(PAGE(1)), 'the address of the page is in the log');
    });
});

const LINKS_THAT_ANSWER_NOTHING = { listPages: async () => [] };

// @requirement SC-SEC-022 — What crosses the tenant policy is named; a tenant's reach only its subscriber and itself
describe('a payment link followed under a tenant policy', () => {
    clockFrom(SENT_AT);

    /** `store`, each of its methods answering as the policy lets a statement from here see. */
    const underThePolicy = (store, nothing = () => null) =>
        new Proxy(store, {
            get(target, name) {
                const value = target[name];
                if (typeof value !== 'function') return value;
                return async (...args) =>
                    visibleTo('t1') ? value.apply(target, args) : nothing(name);
            },
        });

    const over = (at, rlsBypass) => ({
        links: underThePolicy(at.pages, (name) => (name.startsWith('list') ? [] : null)),
        invoices: underThePolicy(at.store),
        rlsBypass,
    });

    test('is found and leads to its page, whoever is signed in', async () => {
        const at = await aLinkMailed();
        const uses = linkUsesOver(at, over(at, BYPASS));

        const answers = [
            await uses.follow(at.token),
            await frame.run({ tenantId: 't7', acrossTenants: false }, () => uses.follow(at.token)),
        ];

        assert.deepEqual(answers, [PAGE(1), PAGE(1)]);
        assert.deepEqual(statusesOf(at), ['OPEN']);
    });

    test('reads as one nobody was sent without the bypass', async () => {
        const at = await aLinkMailed();

        assert.equal(
            await linkUsesOver(at, over(at, null)).follow(at.token),
            returnedWith('not-payable'),
        );
    });
});

// @requirement SC-OPS-018 — While the lock holds, neither a tenant's request nor a payment link reaches the application
describe('a payment link followed while the application is locked for maintenance', () => {
    clockFrom(SENT_AT);

    test('says to try again, and reads nothing but the lock', async () => {
        const at = await aLinkMailed();
        const windows = new FakeMaintenanceWindowPort();
        const maintenance = new MaintenanceService(windows);
        await maintenance.lock({}, DEPLOYER);
        const untouched = new Proxy({}, { get: () => assert.fail('something was read') });
        const uses = linkUsesOver(at, { links: untouched, transactions: untouched, maintenance });

        for (const token of [at.token, 'A'.repeat(43), 'no token']) {
            assert.equal(await uses.follow(token), returnedWith('unavailable'));
        }
    });

    test('decides no further once the lock begins', async () => {
        const at = await aLinkMailed();
        // Before the link is read, before its page is decided on, once the gateway
        // opened that page, and before the next decision.
        const answers = [false, false, false, true];
        const uses = linkUsesOver(at, { maintenance: { isLocked: async () => answers.shift() } });

        assert.equal(await uses.follow(at.token), returnedWith('unavailable'));
        assert.deepEqual([answers, statusesOf(at)], [[], ['OPEN']]);
    });

    test('reads nothing any more where the lock begins while it waits for another process to open its page', async (t) => {
        t.after(() => mock.timers.reset());
        mock.timers.reset();
        timersFrom(SENT_AT);
        const at = await aLinkMailed();
        await aPageOf(at, at.invoice, 'OPENING');
        const lock = { held: false, isLocked: async () => lock.held };
        const readWhileLocked = [];
        const links = new Proxy(at.pages, {
            get(store, name) {
                if (typeof store[name] !== 'function') return store[name];
                return (...args) => {
                    if (lock.held) readWhileLocked.push(name);
                    return store[name](...args);
                };
            },
        });

        const use = linkUsesOver(at, { links, maintenance: lock }).follow(at.token);
        await elapse(1000);
        lock.held = true;
        await elapse(1000);

        assert.deepEqual(readWhileLocked, []);
        assert.equal(await use, returnedWith('unavailable'));
        assert.deepEqual(statusesOf(at), ['OPENING']);
    });

    test('leads to its page while a window is only announced', async () => {
        const at = await aLinkMailed();
        const maintenance = new MaintenanceService(new FakeMaintenanceWindowPort());
        await maintenance.announce(
            { startsAt: later(DAY_MS), endsAt: later(2 * DAY_MS) },
            DEPLOYER,
        );

        assert.equal(await linkUsesOver(at, { maintenance }).follow(at.token), PAGE(1));
    });

    /**
     * The lock beginning while the gateway of `at` is asked by `method`, as
     * whoever locks the application does not wait for that; `kept` is what was
     * written until then.
     */
    function lockedWhileAsked(at, method) {
        const { gateway } = at;
        const answer = gateway[method].bind(gateway);
        const lock = { held: false, isLocked: async () => lock.held, kept: null };
        gateway[method] = (input) => {
            lock.held = true;
            lock.kept = writtenIn(at);
            return answer(input);
        };
        lock.lift = () => {
            lock.held = false;
            gateway[method] = answer;
        };
        return lock;
    }

    /** What is kept of the pages, the payments and what is told of them. */
    const writtenIn = ({ pages, payments, audits }) =>
        structuredClone([pages.snapshot(), payments.snapshot(), audits]);

    for (const [what, answer] of [
        ['opened the page', []],
        ['refused to open it', [providerRefusal()]],
    ]) {
        test(`writes nothing where the lock began before the gateway ${what}, and opens another page after it`, async () => {
            quietLog();
            const at = await aLinkMailed();
            at.gateway.openings.push(...answer);
            const lock = lockedWhileAsked(at, 'openInvoicePaymentPage');
            const uses = linkUsesOver(at, { maintenance: lock });

            assert.equal(await uses.follow(at.token), returnedWith('unavailable'));
            assert.deepEqual(writtenIn(at), lock.kept);
            assert.deepEqual(statusesOf(at), ['OPENING']);

            lock.lift();
            clockAt(later(PAYMENT_PAGE_OPENING_LEASE_MS + 1));
            assert.equal(await uses.follow(at.token), PAGE(2));
            assert.deepEqual(statusesOf(at), ['FAILED', 'OPEN']);
        });
    }

    for (const [what, overFor, answerOf, led, status] of [
        [
            'of a payment on its page',
            0,
            ({ invoice }) => paidByCard('pi_unreported', toCents(invoice.totalGross)),
            returnedWith('paid'),
            'PAID',
        ],
        ['that nobody paid on its page', 0, () => ({ status: 'ended' }), PAGE(2), 'ENDED'],
        [
            'nothing for the seventh day',
            PAYMENT_PAGE_GIVEN_UP_AFTER_MS,
            () => new Error('the gateway is down'),
            PAGE(2),
            'ENDED',
        ],
    ]) {
        test(`writes nothing where the lock began before the gateway said ${what}, and does after it`, async () => {
            quietLog();
            const at = await aLinkMailed();
            await at.follow();
            at.gateway.pageAnswers.set('cs_page_1', answerOf(at));
            clockAt(later(DAY_MS + overFor));
            const lock = lockedWhileAsked(at, 'findInvoicePaymentPage');
            const uses = linkUsesOver(at, { maintenance: lock });

            assert.equal(await uses.follow(at.token), returnedWith('unavailable'));
            assert.deepEqual(writtenIn(at), lock.kept);
            assert.deepEqual(statusesOf(at), ['OPEN']);

            lock.lift();
            clockAt(later(DAY_MS + overFor + PAYMENT_PAGE_ASK_INTERVAL_MS));
            assert.equal(await uses.follow(at.token), led);
            assert.equal(statusesOf(at)[0], status);
        });
    }

    test('while the operator, who works then, still has the gateway asked and writes off', async () => {
        const at = await aLinkMailed();
        await at.follow();
        at.gateway.pageAnswers.set('cs_page_1', { status: 'ended' });
        clockAt(later(DAY_MS));
        const maintenance = { isLocked: async () => true };

        const { entry } = await writtenOff(at);
        const led = await linkUsesOver(at, { maintenance }).follow(at.token);

        assert.equal(entry.amount, at.invoice.totalGross);
        assert.deepEqual([led, statusesOf(at)], [returnedWith('unavailable'), ['ENDED']]);
    });
});
