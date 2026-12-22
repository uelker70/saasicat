// What the gateway reports of a page an invoice is paid on: a payment made on
// it is recorded like a collected one — once, whatever the page stood at, for
// the method it was made with, taking back what was written off —, a refund and
// a reversal of it reach it by the page's key, and a payment that comes to
// nothing leaves the invoice open and is told to nobody.
//
// Over an installation in memory whose pages, attempts and payments are kept as
// the persistence contract holds both adapters to keep them, and the callback
// route's own service.

import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { reversalPeriodOf, toCents } from '@saasicat/core';

import {
    FIRST_RUN,
    after,
    aCollectingInstallation,
    anInvoiceToCollect,
    clockAt,
    clockFrom,
    entriesOf,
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
    collectionReported,
    refundReported,
    reversalReported,
    succeeded,
} from './helpers/money-events.js';
import { MAIN_ACCOUNT, REVERSAL_DAYS, signedCallback } from './helpers/payments.js';
import { reversibleUntilOf } from './helpers/subscriber-payments.js';

afterEach(() => mock.restoreAll());

/** The last moment before which a payment recorded now, reversible for `days`, can be reversed. */
const reversibleFor = (days) => reversalPeriodOf(new Date(), days, 'Europe/Berlin').reversibleUntil;

const paidInFull = (invoice, paymentRef = 'pi_page') =>
    paidByCard(paymentRef, toCents(invoice.totalGross));

const declinedLater = {
    status: 'failed',
    paymentRef: 'pi_page',
    reason: 'insufficient-funds',
    gatewayCode: 'insufficient_funds',
};

const OVER_UNPAID = {
    status: 'failed',
    paymentRef: null,
    reason: 'other',
    gatewayCode: null,
};

/** `amount` of `invoice` written off now, as an entry of the store. */
const writtenOff = ({ payments }, invoice, amount) =>
    payments.recordWriteOffEntry({
        kind: 'WRITE_OFF',
        invoiceId: invoice.id,
        amount,
        day: '2026-02-01',
        reason: 'Insolvency proceedings opened.',
        occasion: null,
        joinId: null,
        settlementId: null,
        recordedBy: 'operator:anna',
        recordedAt: new Date(),
    });

// @requirement SC-PRIC-029 — A payment is recorded against its invoice once the gateway has confirmed it
describe('a payment made on a page', () => {
    clockFrom(FIRST_RUN);

    test('settles its invoice, names the page and no attempt, and is audited once, without the address of the page', async () => {
        const log = recordedLog();
        const { reported, pageNow, payments, collections, audits, invoice, page } =
            await anInvoiceWithAPage();

        assert.equal(await reported(paidInFull(invoice)), 'handled');

        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.deepEqual(
            payments.payments.map((each) => [each.paymentPageId, each.collectionId, each.provider]),
            [[page.id, null, 'stripe']],
        );
        const { status, paymentRef, paymentMethodType, resolvedAt } = await pageNow();
        assert.deepEqual(
            { status, paymentRef, paymentMethodType, resolvedAt },
            {
                status: 'PAID',
                paymentRef: 'pi_page',
                paymentMethodType: 'card',
                resolvedAt: FIRST_RUN,
            },
        );
        assert.deepEqual(entriesOf(audits, 'SUBSCRIPTION_INVOICE_PAYMENT_RECORDED'), [
            {
                number: invoice.number,
                page: 1,
                paymentRef: 'pi_page',
                amount: invoice.totalGross,
                currency: 'EUR',
                settled: invoice.totalGross,
            },
        ]);
        assert.deepEqual(collections.attempts, []);
        assert.ok(
            log.some((line) => line.includes(`${invoice.number} was paid (payment page 1)`)),
            log.join('\n'),
        );
        assert.ok(!`${log.join('\n')}${JSON.stringify(audits)}`.includes(PAGE_URL));
    });

    for (const status of ['OPENING', 'OPEN', 'PENDING', 'PAID', 'ENDED', 'FAILED']) {
        test(`is recorded once where the page stood ${status}, and reported again changes nothing`, async () => {
            quietLog();
            const { reported, pageNow, payments, audits, invoice } = await anInvoiceWithAPage({
                status,
            });

            await reported(paidInFull(invoice));
            assert.equal(await payments.owedBy(invoice.id), 0);
            await reported(paidInFull(invoice));

            assert.equal(await payments.owedBy(invoice.id), 0);
            assert.equal(payments.payments.length, 1);
            assert.equal(payments.credits.length, 0);
            assert.equal((await pageNow()).status, 'PAID');
            assert.equal(entriesOf(audits, 'SUBSCRIPTION_INVOICE_PAYMENT_RECORDED').length, 1);
        });
    }

    test('that ran out is recorded, and leaves the page opened after it as it stands', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage({ status: 'ENDED' });
        const { reported, pageNow, pages, payments, invoice, page, subscriber } = installation;
        const second = await aPageOf(installation, invoice);

        await reported(paidInFull(invoice));

        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.equal((await pageNow()).status, 'PAID');
        assert.equal((await pages.findPageByKey(second.attemptKey)).status, 'OPEN');

        await reported(paidInFull(invoice, 'pi_second'), second.attemptKey);

        assert.deepEqual(
            payments.payments.map((each) => [each.paymentPageId, each.gatewayRef]),
            [
                [page.id, 'pi_page'],
                [second.id, 'pi_second'],
            ],
        );
        const [credit] = await payments.listCredits(subscriber.id);
        assert.equal(credit.open, invoice.totalGross);
    });

    test('with a second card after one was refused is recorded, the page open all the while', async () => {
        quietLog();
        const { deliver, reported, pageNow, payments, invoice } = await anInvoiceWithAPage();

        const refused = await deliver({
            kind: 'unhandled',
            eventId: 'evt_refused',
            occurredAt: FIRST_RUN.toISOString(),
        });

        assert.equal(refused, 'unhandled');
        assert.equal((await pageNow()).status, 'OPEN');
        assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);

        await reported(paidInFull(invoice));

        assert.equal((await pageNow()).status, 'PAID');
        assert.equal(await payments.owedBy(invoice.id), 0);
    });

    test('reported twice at the same moment is recorded once', async () => {
        quietLog();
        const { reported, payments, invoice } = await anInvoiceWithAPage();

        await Promise.all([reported(paidInFull(invoice)), reported(paidInFull(invoice))]);

        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.equal(payments.payments.length, 1);
    });

    // @requirement SC-PRIC-086 — A dispute won takes its reversal back, and what was paid meanwhile becomes a credit
    test('of more than the invoice still owes leaves the rest as a credit', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { reported, payments, subscriber, invoice, page } = installation;
        await payments.recordPayment({
            invoiceId: invoice.id,
            paymentPageId: page.id,
            gatewayAccount: MAIN_ACCOUNT,
            provider: 'stripe',
            gatewayRef: 'pi_earlier',
            amount: 20,
            currency: 'EUR',
            at: new Date(),
            reversibleUntil: reversibleUntilOf(new Date()),
        });

        await reported(paidInFull(invoice));

        assert.equal(await payments.owedBy(invoice.id), 0);
        const [credit] = await payments.listCredits(subscriber.id);
        assert.equal(credit.open, 20);
    });

    // @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
    test('takes back what was written off of the invoice, as a collected one does', async () => {
        quietLog();
        const installation = await anInvoiceWithAPage();
        const { reported, payments, audits, invoice } = installation;
        await writtenOff(installation, invoice, invoice.totalGross);
        assert.equal(payments.pursuedBy(invoice.id), 0, 'the premise: written off');

        await reported(paidInFull(invoice));

        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.deepEqual(
            payments.writeOffs.map((entry) => [entry.kind, entry.occasion, Number(entry.amount)]),
            [
                ['WRITE_OFF', null, invoice.totalGross],
                ['TAKEN_BACK', 'PAID', invoice.totalGross],
            ],
        );
        assert.equal(entriesOf(audits, 'SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK').length, 1);
    });
});

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('the reversal period of a payment made on a page', () => {
    clockFrom(FIRST_RUN);

    for (const [type, days] of Object.entries(REVERSAL_DAYS)) {
        test(`is that of what was paid with (${type}), not of the payment method in use`, async () => {
            quietLog();
            const other = type === 'card' ? 'sepa_debit' : 'card';
            const { reported, payments, invoice } = await anInvoiceWithAPage({ method: other });

            await reported({ ...paidInFull(invoice), paymentMethodType: type });

            assert.deepEqual(payments.payments[0].reversibleUntil, reversibleFor(days));
        });
    }

    test('begins when a direct debit arrives, not when it was made', async () => {
        quietLog();
        const { reported, pageNow, payments, invoice } = await anInvoiceWithAPage();
        const debit = { paymentRef: 'pi_page', paymentMethodType: 'sepa_debit' };
        await reported({ status: 'pending', ...debit });
        assert.equal((await pageNow()).status, 'PENDING');
        assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);
        clockAt(after(FIRST_RUN, { days: 5 }));

        await reported({ ...paidInFull(invoice), ...debit });

        assert.equal((await pageNow()).status, 'PAID');
        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.deepEqual(
            payments.payments.map((each) => each.reversibleUntil),
            [reversibleFor(REVERSAL_DAYS.sepa_debit)],
        );
    });

    test('is the longest there is where SaaSiCat does not know what was paid with, and the log says so', async () => {
        const log = recordedLog();
        const { reported, payments, pageNow, invoice } = await anInvoiceWithAPage();

        await reported({ ...paidInFull(invoice), paymentMethodType: null });

        assert.deepEqual(
            payments.payments[0].reversibleUntil,
            reversibleFor(REVERSAL_DAYS.sepa_debit),
        );
        assert.equal((await pageNow()).paymentMethodType, null);
        assert.ok(
            log.some(
                (line) =>
                    line.startsWith('warn') &&
                    line.includes('keeps the longest reversal period, 397 days'),
            ),
            log.join('\n'),
        );
    });

    test('of a collection stays that of the payment method it was collected with', async () => {
        quietLog();
        const { collect, payments, gateway, invoice } = await anInvoiceToCollect('card', {
            keepsPages: true,
        });
        gateway.answers.push({ ...succeeded(invoice, 'pi_1'), paymentMethodType: 'sepa_debit' });

        await collect(FIRST_RUN);

        assert.deepEqual(payments.payments[0].reversibleUntil, reversibleFor(REVERSAL_DAYS.card));
    });
});

describe('a payment on a page that is on its way, or comes to nothing', () => {
    clockFrom(FIRST_RUN);

    test('leaves the invoice owing while it is on its way, and the page says so', async () => {
        quietLog();
        const { reported, pageNow, payments, audits, invoice } = await anInvoiceWithAPage();

        await reported({
            status: 'pending',
            paymentRef: 'pi_page',
            paymentMethodType: 'sepa_debit',
        });

        assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);
        const { status, paymentRef, paymentMethodType } = await pageNow();
        assert.deepEqual(
            [status, paymentRef, paymentMethodType],
            ['PENDING', 'pi_page', 'sepa_debit'],
        );
        assert.deepEqual(audits, []);
    });

    test('ends the page where the bank refuses it later, is audited, and told to nobody', async () => {
        const log = recordedLog();
        const { reported, pageNow, payments, audits, mail, notices, invoice } =
            await anInvoiceWithAPage({ status: 'PENDING' });

        await reported(declinedLater);
        await reported(declinedLater);

        assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);
        const { status, paymentRef } = await pageNow();
        assert.deepEqual([status, paymentRef], ['ENDED', 'pi_page']);
        assert.deepEqual(entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_FAILED'), [
            {
                number: invoice.number,
                page: 1,
                reason: 'insufficient-funds',
                gatewayCode: 'insufficient_funds',
            },
        ]);
        assert.equal(
            log.filter((line) => line.includes('was not paid (payment page 1)')).length,
            1,
        );
        assert.deepEqual([mail.told, notices.rows.size], [[], 0]);
    });

    test('ends the page where a payment on it is refused for good, and the page names that payment', async () => {
        quietLog();
        const { reported, pageNow } = await anInvoiceWithAPage();

        await reported(declinedLater);

        const { status, paymentRef } = await pageNow();
        assert.deepEqual([status, paymentRef], ['ENDED', 'pi_page']);
    });

    test('ends the page where nobody paid on it, which the audit trail does not keep', async () => {
        const log = recordedLog();
        const { reported, pageNow, audits, invoice } = await anInvoiceWithAPage();

        await reported(OVER_UNPAID);

        const { status, paymentRef } = await pageNow();
        assert.deepEqual([status, paymentRef], ['ENDED', null]);
        assert.deepEqual(audits, []);
        assert.ok(
            log.some((line) =>
                line.includes(`Payment page 1 of invoice ${invoice.number} is over`),
            ),
            log.join('\n'),
        );
    });

    for (const [what, outcome] of [
        [
            'on its way',
            { status: 'pending', paymentRef: 'pi_page', paymentMethodType: 'sepa_debit' },
        ],
        ['refused', declinedLater],
        ['over unpaid', OVER_UNPAID],
    ]) {
        test(`reported as ${what} after it arrived leaves the page paid`, async () => {
            quietLog();
            const { reported, pageNow, payments, audits, invoice } = await anInvoiceWithAPage();
            await reported(paidInFull(invoice));
            const recorded = audits.length;

            assert.equal(await reported(outcome), 'handled');

            assert.equal((await pageNow()).status, 'PAID');
            assert.equal(await payments.owedBy(invoice.id), 0);
            assert.equal(audits.length, recorded);
        });
    }
});

// @requirement SC-PRIC-084 — A returned debit or a chargeback is recorded, and what the payment settled opens again
describe('money given back of a payment made on a page', () => {
    clockFrom(FIRST_RUN);

    /** An invoice paid on a page, and a reversal of `amount` of that payment to deliver. */
    async function anInvoicePaidOnAPage(brought) {
        const installation = await anInvoiceWithAPage();
        const { invoice, page } = installation;
        const amount = brought ?? invoice.totalGross;
        await installation.reported(paidByCard('pi_page', toCents(amount)));
        const reversal = (eventId, attemptKey = page.attemptKey) =>
            reversalReported(eventId, attemptKey, {
                reversalRef: 'du_1',
                paymentRef: 'pi_page',
                withdrawnCents: toCents(amount),
            });
        return { ...installation, reversal };
    }

    // @requirement SC-PRIC-083 — A credit is paid out by the operator, and never offset against a later invoice
    test('as a refund is taken from the credit it left', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('card', { keepsPages: true });
        const { invoice, payments, subscriber } = installation;
        const page = await aPageOf(installation, invoice);
        const deliver = (event) =>
            installation.callbacks.handle(MAIN_ACCOUNT, signedCallback(event));
        await deliver(
            collectionReported(
                'evt_1',
                page.attemptKey,
                paidByCard('pi_page', toCents(invoice.totalGross) + 2000),
            ),
        );

        const answer = await deliver(
            refundReported('evt_2', page.attemptKey, {
                refundRef: 're_1',
                paymentRef: 'pi_page',
                amountCents: 2000,
                status: 'succeeded',
            }),
        );

        assert.equal(answer, 'handled');
        const [credit] = await payments.listCredits(subscriber.id);
        assert.equal(credit.open, 0);
        assert.deepEqual(
            payments.refunds.map((each) => [each.gatewayRef, each.amount]),
            [['re_1', 20]],
        );
    });

    test('as a reversal opens the invoice again, leaves the page as paid, and is told to nobody', async () => {
        quietLog();
        const { deliver, reversal, pageNow, payments, audits, notices, mail, invoice, collect } =
            await anInvoicePaidOnAPage();

        await deliver(reversal('evt_d1'));
        await deliver(reversal('evt_d2'));
        await collect(clockAt(after(FIRST_RUN, { minutes: 15 })));

        assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);
        assert.equal((await pageNow()).status, 'PAID');
        assert.equal(entriesOf(audits, 'SUBSCRIBER_REVERSAL_RECORDED').length, 1);
        assert.deepEqual([mail.told, notices.rows.size], [[], 0]);
    });

    test('as a reversal opens what was paid of an invoice whose rest is written off, and leaves that so', async () => {
        quietLog();
        const installation = await anInvoicePaidOnAPage(20);
        const { deliver, reversal, payments, invoice } = installation;
        const rest = (toCents(invoice.totalGross) - 2000) / 100;
        await writtenOff(installation, invoice, rest);

        await deliver(reversal('evt_d1'));

        assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);
        assert.equal(payments.pursuedBy(invoice.id), 20);
    });

    test('of a payment not recorded yet is refused, and recorded when it is delivered again', async () => {
        quietLog();
        const { deliver, reported, payments, invoice, page } = await anInvoiceWithAPage();
        const reversed = reversalReported('evt_d1', page.attemptKey, {
            reversalRef: 'du_1',
            paymentRef: 'pi_page',
            withdrawnCents: toCents(invoice.totalGross),
        });

        await assert.rejects(
            deliver(reversed),
            /of payment page saasicat:page:.* not recorded yet/s,
        );
        await reported(paidInFull(invoice));
        assert.equal(await deliver(reversed), 'handled');

        assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);
    });
});

describe('a report of a page that is not this installation’s to act on', () => {
    clockFrom(FIRST_RUN);

    const ELSEWHERE = 'saasicat:page:elsewhere:1';
    /** Every kind of report about money, for the page `attemptKey`. */
    const reportsOf = (attemptKey, invoice) => [
        collectionReported('evt_1', attemptKey, paidInFull(invoice)),
        collectionReported('evt_2', attemptKey, OVER_UNPAID),
        refundReported('evt_3', attemptKey, {
            refundRef: 're_1',
            paymentRef: 'pi_page',
            amountCents: 100,
        }),
        reversalReported('evt_4', attemptKey, {
            reversalRef: 'du_1',
            paymentRef: 'pi_page',
            withdrawnCents: 100,
        }),
    ];
    const nothingRecorded = ({ payments, audits }) =>
        assert.deepEqual(
            [payments.payments, payments.refunds, payments.reversals, audits],
            [[], [], [], []],
        );

    test('since another installation at the same account opened it, records nothing and says so', async () => {
        const log = recordedLog();
        const installation = await anInvoiceWithAPage();

        for (const event of reportsOf(ELSEWHERE, installation.invoice)) {
            await installation.deliver(event);
        }

        nothingRecorded(installation);
        assert.equal((await installation.pageNow()).status, 'OPEN');
        const said = log.filter((line) =>
            line.includes(`of payment page ${ELSEWHERE}, which this installation does not hold`),
        );
        assert.equal(said.length, 4, log.join('\n'));
    });

    test('since the page was opened at another account, records nothing and says so', async () => {
        const log = recordedLog();
        const installation = await anInvoiceWithAPage();
        installation.pages.rows[0].gatewayAccount = 'stripe-old';

        for (const event of reportsOf(installation.page.attemptKey, installation.invoice)) {
            await installation.deliver(event);
        }

        nothingRecorded(installation);
        assert.equal((await installation.pageNow()).status, 'OPEN');
        assert.equal(log.filter((line) => line.includes('sent to another account')).length, 4);
    });

    test('since it keeps no pages, records nothing and says so', async () => {
        const log = recordedLog();
        const installation = aCollectingInstallation();
        await installation.aPayingSubscriber('t1', 'card');
        const invoice = { totalGross: 59 };

        for (const event of reportsOf(ELSEWHERE, invoice)) {
            await installation.callbacks.handle(MAIN_ACCOUNT, signedCallback(event));
        }

        nothingRecorded(installation);
        assert.equal(log.filter((line) => line.includes('does not hold')).length, 4);
    });
});
