// A link to pay an invoice by, mailed by the operator once its subscriber has
// no live tenant: written with the digest of its token and its last day, then
// mailed to whom the invoice went, with what is still open — and every case it
// is refused in, with its code and the values a screen names it by, nothing
// written and nothing mailed then.
//
// Over an installation in memory whose invoices, attempts, payments, links and
// pages are kept as the persistence contract holds both adapters to keep them.
// The races against PostgreSQL are the persistence's own.

import { describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { INVOICE_ERROR_CODES, toCents } from '@saasicat/core';

import { PAYMENT_LINK_MAIL_TIMEOUT_MS } from '../dist/billing/index.js';
import {
    FIRST_RUN,
    anInvoiceToCollect,
    clockAt,
    clockFrom,
    quietLog,
} from './helpers/invoice-collection.js';
import { aMailbox } from './helpers/invoice-documents.js';
import { aPageOf } from './helpers/invoice-paid-on-a-page.js';
import {
    LINK_SETTINGS,
    PAYMENT_LINK,
    SENT_AT,
    USABLE_THROUGH,
    USABLE_UNTIL,
    anInvoiceLeftOpen,
    digestOf,
    paymentLinksOver,
    tokenIn,
} from './helpers/invoice-payment-links.js';
import { OPERATOR, REASON, WRITTEN_OFF_AT, writeOffsOver } from './helpers/invoice-write-offs.js';
import { reversalReported, succeeded } from './helpers/money-events.js';
import { MAIN_ACCOUNT, signedCallback } from './helpers/payments.js';

/** The coded answer an operator reads, as its status, code and values. */
async function refusalOf(attempt) {
    try {
        await attempt;
    } catch (error) {
        const body = error.getResponse?.();
        if (!body) throw error;
        return [error.getStatus?.(), body.code, body.params];
    }
    throw new Error('it was not refused');
}

/** `total` less `paid`, in the currency's units, counted in cents. */
const less = (total, paid) => (toCents(total) - toCents(paid)) / 100;

/** Where the notice of each link stands: delivered or not, by the link's id. */
const mailedLinks = ({ notices }) =>
    [...notices.rows.values()]
        .filter((row) => row.kind === 'invoice-payment-link')
        .map((row) => [row.subject, row.deliveredAt !== null]);

/** `invoice` cancelled and replaced while its subscriber was still a customer, `request` naming what else. */
const replaced = (request) => async (at) => {
    const { replacement } = await at.cancellation.cancel(
        at.invoice.id,
        { reason: 'The billing address was wrong.', ...request },
        OPERATOR,
        new Date('2026-03-05T09:00:00.000Z'),
    );
    at.replacement = replacement;
};

/** 20 of the invoice paid by card, by `collect` before the deletion. */
const twentyPaid = async (at) => {
    at.gateway.answers.push(succeeded(at.invoice, 'pi_1', 20));
    await at.collect(FIRST_RUN);
};

/** A collection of `invoice` planned for a later day, as the run plans one. */
const planned = ({ collections, method, invoice }) =>
    collections.plan({
        invoiceId: invoice.id,
        after: 0,
        gatewayAccount: MAIN_ACCOUNT,
        paymentMethodId: method.id,
        paymentMethodType: 'card',
        customerRef: method.customerRef,
        paymentMethodRef: method.paymentMethodRef,
        invoiceNumber: invoice.number,
        amount: invoice.totalGross,
        currency: 'EUR',
        collectOn: '2026-03-25',
    });

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('the operator mails a link for an invoice its deleted tenant left open', () => {
    clockFrom(FIRST_RUN);

    test('to the invoice email the subscriber keeps, with what is open and the last day it can be used', async () => {
        const installation = await anInvoiceLeftOpen();
        const { invoice, subscriber, mail, pages } = installation;

        const sent = await paymentLinksOver(installation).send(invoice.id, OPERATOR, SENT_AT);

        const [link] = pages.links;
        assert.deepEqual(
            [sent.invoice.id, sent.link.id, sent.usableThrough, sent.delivered],
            [invoice.id, link.id, USABLE_THROUGH, true],
        );
        const [message] = mail.told;
        assert.deepEqual(message, {
            notice: {
                kind: 'invoice-payment-link',
                tenantId: 't1',
                subscriptionId: invoice.subscriptionId,
                subscriberId: subscriber.id,
                invoiceId: invoice.id,
                invoiceNumber: invoice.number,
                amount: invoice.totalGross,
                currency: 'EUR',
                linkId: link.id,
                owed: invoice.totalGross,
                usableThrough: USABLE_THROUGH,
                url: message.notice.url,
            },
            to: 'billing@t1.example',
        });
        assert.equal(mail.told.length, 1);
        assert.deepEqual(mailedLinks(installation), [[link.id, true]]);
    });

    // @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
    test('with a token of 256 random bits below the configured address, kept as its digest alone', async () => {
        const installation = await anInvoiceLeftOpen();
        const { invoice, mail, pages } = installation;

        await paymentLinksOver(installation).send(invoice.id, OPERATOR, SENT_AT);

        const [message] = mail.told;
        const token = tokenIn(message);
        assert.equal(message.notice.url, `${PAYMENT_LINK.url}/${token}`);
        assert.equal(Buffer.from(token, 'base64url').length, 32);
        assert.match(token, /^[\w-]{43}$/);
        assert.deepEqual(pages.links, [
            {
                id: 'link-1',
                invoiceId: invoice.id,
                tokenHash: digestOf(token),
                sentAt: SENT_AT,
                usableUntil: USABLE_UNTIL,
                sentBy: OPERATOR,
            },
        ]);
    });

    test('at the configured address as a URL writes it', async () => {
        const installation = await anInvoiceLeftOpen();
        const settings = {
            ...LINK_SETTINGS,
            payments: {
                ...LINK_SETTINGS.payments,
                invoicePaymentLink: {
                    ...PAYMENT_LINK,
                    url: 'https://BÜRO.example/über uns/public/payment-links',
                },
            },
        };

        await paymentLinksOver(installation, { settings }).send(
            installation.invoice.id,
            OPERATOR,
            SENT_AT,
        );

        const [message] = installation.mail.told;
        assert.equal(
            message.notice.url,
            `https://xn--bro-hoa.example/%C3%BCber%20uns/public/payment-links/${tokenIn(message)}`,
        );
    });

    test('partly paid, for what is still open', async () => {
        const installation = await anInvoiceLeftOpen('card', twentyPaid);
        const { invoice, mail } = installation;

        await paymentLinksOver(installation).send(invoice.id, OPERATOR, SENT_AT);

        const [{ notice }] = mail.told;
        assert.deepEqual(
            [notice.amount, notice.owed],
            [invoice.totalGross, less(invoice.totalGross, 20)],
        );
    });

    test('written off in part, for what is not: what a reversal opened again', async () => {
        quietLog();
        const installation = await anInvoiceLeftOpen('card', twentyPaid);
        const { invoice, mail } = installation;
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: less(invoice.totalGross, 20) },
            OPERATOR,
            WRITTEN_OFF_AT,
        );
        await installation.callbacks.handle(
            MAIN_ACCOUNT,
            signedCallback(
                reversalReported('evt_r1', installation.collections.attempts[0].attemptKey, {
                    reversalRef: 'du_1',
                    paymentRef: 'pi_1',
                    withdrawnCents: 2000,
                }),
            ),
        );
        mail.told.length = 0;

        await paymentLinksOver(installation).send(invoice.id, OPERATOR, SENT_AT);

        assert.equal(await installation.payments.owedBy(invoice.id), invoice.totalGross);
        assert.deepEqual(
            mail.told.map((each) => each.notice.owed),
            [20],
        );
    });

    test('while a collection of it is only planned, which stays planned', async () => {
        const installation = await anInvoiceLeftOpen();
        await planned(installation);

        const sent = await paymentLinksOver(installation).send(
            installation.invoice.id,
            OPERATOR,
            SENT_AT,
        );

        assert.equal(sent.delivered, true);
        assert.deepEqual(
            installation.collections.attempts.map((each) => each.status),
            ['SCHEDULED'],
        );
    });

    test('while a page of it can be paid on', async () => {
        const installation = await anInvoiceLeftOpen();
        await aPageOf(installation, installation.invoice, 'OPEN');

        const sent = await paymentLinksOver(installation).send(
            installation.invoice.id,
            OPERATOR,
            SENT_AT,
        );

        assert.equal(sent.delivered, true);
    });

    test('again, as another link with an end of its own, the earlier one left as it was', async () => {
        const installation = await anInvoiceLeftOpen();
        const { invoice, mail, pages } = installation;
        const links = paymentLinksOver(installation);
        await links.send(invoice.id, OPERATOR, SENT_AT);
        const earlier = structuredClone(pages.links[0]);

        const again = await links.send(
            invoice.id,
            'operator:ben',
            new Date('2026-03-25T09:00:00.000Z'),
        );

        assert.equal(again.usableThrough, '2026-04-08');
        assert.deepEqual(pages.links[0], earlier);
        assert.equal(pages.links.length, 2);
        assert.notEqual(tokenIn(mail.told[0]), tokenIn(mail.told[1]));
        assert.deepEqual(mailedLinks(installation), [
            [earlier.id, true],
            [again.link.id, true],
        ]);
    });

    test('by two operators at once, as two links in two messages', async () => {
        const installation = await anInvoiceLeftOpen();
        const { invoice, mail, pages } = installation;
        const links = paymentLinksOver(installation);

        const sent = await Promise.all([
            links.send(invoice.id, OPERATOR, SENT_AT),
            links.send(invoice.id, 'operator:ben', SENT_AT),
        ]);

        assert.deepEqual(
            sent.map((each) => each.delivered),
            [true, true],
        );
        assert.deepEqual(
            pages.links.map((each) => each.sentBy),
            [OPERATOR, 'operator:ben'],
        );
        assert.equal(new Set(mail.told.map(tokenIn)).size, 2);
    });

    test('for a replacement, to the address given with the cancellation, though the subscriber keeps another', async () => {
        const installation = await anInvoiceLeftOpen(
            'card',
            replaced({ deliverTo: 'insolvency@admin.example' }),
        );

        await paymentLinksOver(installation).send(installation.replacement.id, OPERATOR, SENT_AT);

        assert.deepEqual(
            installation.mail.told.map((each) => [each.to, each.notice.invoiceId]),
            [['insolvency@admin.example', installation.replacement.id]],
        );
    });

    test('for a replacement whose cancellation gave none, to the invoice email the subscriber keeps', async () => {
        const installation = await anInvoiceLeftOpen('card', replaced({}));

        await paymentLinksOver(installation).send(installation.replacement.id, OPERATOR, SENT_AT);

        assert.deepEqual(
            installation.mail.told.map((each) => each.to),
            ['billing@t1.example'],
        );
    });

    test('decided and written in the turn of the account and of the chain, on one transaction, and mailed after it', async () => {
        const installation = await anInvoiceLeftOpen();
        const { invoice, subscriber, store, pages } = installation;
        const steps = [];
        const recorded = (what, target) => async (id, tx) => {
            steps.push([what, id, tx?.transaction ?? null]);
            return target(id, tx);
        };
        const links = {
            listPages: (ids, tx) => recorded('pages', () => pages.listPages(ids))(ids.length, tx),
            recordLink: (link, tx) =>
                recorded('link', () => pages.recordLink(link))(link.invoiceId, tx),
        };
        const invoices = {
            findById: (id, tx) => store.findById(id, tx),
            holdChain: recorded('chain', (id, tx) => store.holdChain(id, tx)),
            findCancellation: recorded('cancellation', (id) => store.findCancellation(id)),
        };
        const transactions = {
            async run(work) {
                const answer = await work({ transaction: 'the turn' });
                steps.push(['committed', null, null]);
                return answer;
            },
        };
        const mail = { tell: recorded('mailed', async () => {}) };

        await paymentLinksOver(installation, {
            ledger: { holdAccount: recorded('account', async () => {}) },
            invoices,
            links,
            transactions,
            mail: { tell: (message) => mail.tell(message.to) },
        }).send(invoice.id, OPERATOR, SENT_AT);

        assert.deepEqual(steps, [
            ['account', subscriber.id, 'the turn'],
            ['chain', invoice.id, 'the turn'],
            ['pages', 1, 'the turn'],
            ['link', invoice.id, 'the turn'],
            ['committed', null, null],
            ['mailed', 'billing@t1.example', null],
        ]);
    });

    // @requirement SC-SEC-022 — What crosses the tenant policy is named; a tenant's reach only its subscriber and itself
    test('inside the bypass of the tenants’ row-level policy, the message included', async () => {
        const installation = await anInvoiceLeftOpen();
        let bypassed = false;
        const seen = [];
        const rlsBypass = {
            async runWithBypass(work) {
                bypassed = true;
                try {
                    return await work();
                } finally {
                    bypassed = false;
                }
            },
        };
        const invoices = {
            findById: (id) => {
                seen.push(['read', bypassed]);
                return installation.store.findById(id);
            },
            holdChain: (id, tx) => installation.store.holdChain(id, tx),
            findCancellation: (id) => installation.store.findCancellation(id),
        };
        const notices = {
            ...installation.notices,
            confirm: (...args) => {
                seen.push(['recorded', bypassed]);
                return installation.notices.confirm(...args);
            },
        };

        await paymentLinksOver(installation, { rlsBypass, invoices, notices }).send(
            installation.invoice.id,
            OPERATOR,
            SENT_AT,
        );

        assert.deepEqual(seen, [
            ['read', true],
            ['recorded', true],
        ]);
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link refused', () => {
    clockFrom(FIRST_RUN);

    /** The link for `invoice` refused, nothing of it written, recorded or mailed. */
    async function refused(installation, { invoice = installation.invoice, ...options } = {}) {
        installation.mail.told.length = 0;
        const refusal = await refusalOf(
            paymentLinksOver(installation, options).send(invoice.id, OPERATOR, SENT_AT),
        );
        assert.deepEqual(
            [installation.pages.links, mailedLinks(installation), installation.mail.told],
            [[], [], []],
            'a refused link was written, recorded or mailed',
        );
        return refusal;
    }

    const refusedWith = (code, invoice, params = {}) => [
        409,
        code,
        { number: invoice.number, ...params },
    ];

    test('for no such invoice, with 404', async () => {
        const installation = await anInvoiceLeftOpen();

        assert.deepEqual(await refused(installation, { invoice: { id: 'invoice-unknown' } }), [
            404,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NOT_FOUND,
            { invoiceId: 'invoice-unknown' },
        ]);
    });

    test('for an invoice paid', async () => {
        const installation = await anInvoiceLeftOpen('card', async (at) => {
            at.gateway.answers.push(succeeded(at.invoice, 'pi_1'));
            await at.collect(FIRST_RUN);
        });

        assert.deepEqual(
            await refused(installation),
            refusedWith(
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
                installation.invoice,
            ),
        );
    });

    test('for an invoice written off', async () => {
        const installation = await anInvoiceLeftOpen();
        const { invoice } = installation;
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        assert.deepEqual(
            await refused(installation),
            refusedWith(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING, invoice),
        );
    });

    test('for an invoice cancelled, and for its cancellation invoice', async () => {
        const installation = await anInvoiceLeftOpen('card', async (at) => {
            at.cancelled = await at.cancellation.cancel(
                at.invoice.id,
                { reason: 'The billing address was wrong.' },
                OPERATOR,
                new Date('2026-03-05T09:00:00.000Z'),
            );
        });

        for (const invoice of [installation.invoice, installation.cancelled.cancellationInvoice]) {
            assert.deepEqual(
                await refused(installation, { invoice }),
                refusedWith(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING, invoice),
            );
        }
    });

    for (const total of [0, -5]) {
        test(`for an invoice whose total is ${total}`, async () => {
            const installation = await anInvoiceLeftOpen();
            const { invoice, store } = installation;
            store.invoices.find((each) => each.id === invoice.id).totalGross = total;

            assert.deepEqual(
                await refused(installation),
                refusedWith(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING, invoice),
            );
        });
    }

    test('while its subscriber has a live tenant', async () => {
        const installation = await anInvoiceToCollect('card', { keepsPages: true });

        assert.deepEqual(
            await refused(installation),
            refusedWith(
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE,
                installation.invoice,
            ),
        );
    });

    test('where a join moved it, before its turn, to a subscriber with a live tenant', async () => {
        const installation = await anInvoiceLeftOpen();
        const { invoice, subscriber, store } = installation;
        const into = await installation.aPayingSubscriber('t2', 'card');
        const held = [];
        const ledger = {
            async holdAccount(subscriberId) {
                held.push(subscriberId);
                store.invoices.find((each) => each.id === invoice.id).subscriberId =
                    into.subscriber.id;
            },
        };

        assert.deepEqual(
            await refused(installation, { ledger }),
            refusedWith(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE, invoice),
        );
        assert.deepEqual(held, [subscriber.id, into.subscriber.id]);
    });

    for (const [state, halt] of [
        ['begun', null],
        ['held', { code: 'commercial-record-short' }],
    ]) {
        test(`while the deletion of its subscriber’s tenant is ${state}`, async () => {
            const installation = await anInvoiceToCollect('card', { keepsPages: true });
            const deletions = [
                { subscriberId: installation.subscriber.id, tenantId: 't1', closedAt: null, halt },
            ];

            assert.deepEqual(
                await refused(installation, { deletions }),
                refusedWith(
                    INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY,
                    installation.invoice,
                ),
            );
        });
    }

    const underWay = (invoice) =>
        refusedWith(
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_PAYMENT_UNDER_WAY,
            invoice,
        );

    for (const status of ['SUBMITTED', 'PENDING']) {
        test(`while a collection of it is ${status}`, async () => {
            quietLog();
            const installation = await anInvoiceLeftOpen('card', async (at) => {
                at.gateway.answers.push({ status: 'pending', paymentRef: 'pi_1' });
                await at.collect(FIRST_RUN);
                at.collections.attempts[0].status = status;
            });

            assert.deepEqual(await refused(installation), underWay(installation.invoice));
        });
    }

    test('while a payment made on a page of it is on its way', async () => {
        const installation = await anInvoiceLeftOpen();
        await aPageOf(installation, installation.invoice, 'PENDING');

        assert.deepEqual(await refused(installation), underWay(installation.invoice));
    });

    test('for a replacement while a payment made on a page of the invoice it replaced is on its way', async () => {
        const installation = await anInvoiceLeftOpen('card', async (at) => {
            await aPageOf(at, at.invoice, 'PENDING');
            await replaced({})(at);
        });

        assert.deepEqual(
            await refused(installation, { invoice: installation.replacement }),
            underWay(installation.replacement),
        );
    });

    test('for a replacement while a collection of the invoice it replaced is on its way', async () => {
        quietLog();
        const installation = await anInvoiceLeftOpen('sepa_debit', async (at) => {
            at.gateway.answers.push({ status: 'pending', paymentRef: 'pi_debit' });
            await at.collect(clockAt(new Date('2026-02-15T05:00:00.000Z')));
            await replaced({})(at);
        });

        assert.deepEqual(
            await refused(installation, { invoice: installation.replacement }),
            underWay(installation.replacement),
        );
    });

    test('where there is no address to mail it to', async () => {
        const installation = await anInvoiceLeftOpen();
        const subscribers = {
            requireById: async (id, tx) => ({
                ...(await installation.subscribers.requireById(id, tx)),
                invoiceEmail: null,
            }),
        };

        assert.deepEqual(
            await refused({ ...installation, subscribers }),
            refusedWith(
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS,
                installation.invoice,
            ),
        );
    });

    test('for an invoice in another currency than the installation’s', async () => {
        const installation = await anInvoiceLeftOpen();
        const { invoice, store } = installation;
        store.invoices.find((each) => each.id === invoice.id).currency = 'CHF';

        assert.deepEqual(
            await refused(installation),
            refusedWith(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_CURRENCY, invoice, {
                currency: 'CHF',
                accountCurrency: 'EUR',
            }),
        );
    });

    test('where the file names no address for one, saying what is missing', async () => {
        const installation = await anInvoiceLeftOpen();
        const { payments } = LINK_SETTINGS;
        const settings = {
            ...LINK_SETTINGS,
            payments: { ...payments, invoicePaymentLink: undefined },
        };

        await assert.rejects(
            async () =>
                paymentLinksOver(installation, { settings }).send(
                    installation.invoice.id,
                    OPERATOR,
                    SENT_AT,
                ),
            /config\/saas\.yaml#payments\.invoicePaymentLink/,
        );
        assert.deepEqual(installation.pages.links, []);
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link whose mail did not go out', () => {
    clockFrom(FIRST_RUN);

    test('is written and answered as not delivered', async () => {
        quietLog();
        const mail = aMailbox({ tellFailures: 1 });
        const installation = await anInvoiceLeftOpen('card', undefined, { mail });

        const sent = await paymentLinksOver(installation).send(
            installation.invoice.id,
            OPERATOR,
            SENT_AT,
        );

        assert.equal(sent.delivered, false);
        assert.deepEqual(
            installation.pages.links.map((each) => each.id),
            [sent.link.id],
        );
        assert.deepEqual(mailedLinks(installation), [[sent.link.id, false]]);
    });

    test('is mailed by no run, today or once its claim went stale', async () => {
        quietLog();
        const mail = aMailbox({ tellFailures: 1 });
        const installation = await anInvoiceLeftOpen('card', undefined, { mail });
        const sent = await paymentLinksOver(installation).send(
            installation.invoice.id,
            OPERATOR,
            SENT_AT,
        );

        for (const at of [SENT_AT, new Date('2026-03-21T09:00:00.000Z')]) {
            await installation.collect(clockAt(at));
        }

        assert.deepEqual(
            mail.told.filter((each) => each.notice.kind === 'invoice-payment-link'),
            [],
        );
        assert.deepEqual(mailedLinks(installation), [[sent.link.id, false]]);
    });

    test('in time is answered then, and recorded as delivered once the mail answers after all', async () => {
        quietLog();
        const installation = await anInvoiceLeftOpen();
        const { invoice } = installation;
        mock.timers.reset();
        mock.timers.enable({ apis: ['Date', 'setTimeout'], now: SENT_AT });
        let handedOn;
        const asked = new Promise((resolve) => {
            handedOn = { asked: resolve };
        });
        const mail = {
            tell: () =>
                new Promise((resolve) => {
                    handedOn.answer = resolve;
                    handedOn.asked();
                }),
        };
        const sending = paymentLinksOver(installation, { mail }).send(
            invoice.id,
            OPERATOR,
            SENT_AT,
        );
        await asked;
        await new Promise((resolve) => setImmediate(resolve));

        mock.timers.tick(PAYMENT_LINK_MAIL_TIMEOUT_MS - 1);
        const early = await Promise.race([
            sending,
            new Promise((resolve) => setImmediate(() => resolve('waiting'))),
        ]);
        mock.timers.tick(1);
        const sent = await sending;
        const before = mailedLinks(installation);
        handedOn.answer();
        await new Promise((resolve) => setImmediate(resolve));

        assert.equal(early, 'waiting');
        assert.equal(sent.delivered, false);
        assert.deepEqual(before, [[sent.link.id, false]]);
        assert.deepEqual(mailedLinks(installation), [[sent.link.id, true]]);
    });

    test('where the record of it cannot be written, is neither mailed nor said to be', async () => {
        quietLog();
        const installation = await anInvoiceLeftOpen();
        const notices = {
            ...installation.notices,
            claim: async () => {
                throw new Error('the database is away');
            },
        };

        const sent = await paymentLinksOver(installation, { notices }).send(
            installation.invoice.id,
            OPERATOR,
            SENT_AT,
        );

        assert.equal(sent.delivered, false);
        assert.deepEqual(installation.mail.told, []);
    });
});
