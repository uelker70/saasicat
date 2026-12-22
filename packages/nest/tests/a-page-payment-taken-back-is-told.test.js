// A payment made on a page at the gateway and taken back opens its invoice
// again, and no attempt is left for a run to follow up. Its subscriber is told
// once, with the notice a reversed collection has, where they have a live
// tenant to pay in; one whose tenant is deleted is told nothing. Nothing is
// collected of its own with a payment method that was in use before, whatever
// else stood planned for the invoice.
//
// Over an installation in memory whose pages, attempts and payments are kept as
// the persistence contract holds both adapters to keep them, and the callback
// route's own service.

import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { toCents } from '@saasicat/core';

import { FakeTenantAccessHoldRepository } from '../dist/testing/index.js';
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
import { aMailbox } from './helpers/invoice-documents.js';
import { aPageOf, paidByCard, recordedLog } from './helpers/invoice-paid-on-a-page.js';
import {
    collectionReported,
    refundReported,
    reversalReported,
    succeeded,
} from './helpers/money-events.js';
import { MAIN_ACCOUNT, signedCallback } from './helpers/payments.js';

afterEach(() => mock.restoreAll());

/** The February invoice is due on the 15th, so nothing planned after this day reaches it in time. */
const TAKEN_BACK = after(FIRST_RUN, { days: 1 });
const NEXT_RUN = after(TAKEN_BACK, { minutes: 15 });
const PAST_THE_DUE_DATE = after(FIRST_RUN, { days: 40 });

const FUNDS_SHORT = {
    status: 'failed',
    paymentRef: 'pi_short',
    reason: 'insufficient-funds',
    gatewayCode: 'insufficient_funds',
};

/**
 * An invoice mailed to `t1`, and how what the gateway reports is delivered:
 * `pays(page, ref, type)` a payment of the whole invoice made on a page, and
 * `takesBack(key, ref, euros)` a reversal of it, given back as far as `givenBack`.
 */
async function anInvoice({ method = 'card', mail, holds } = {}) {
    const installation = await anInvoiceToCollect(method, { mail, holds, keepsPages: true });
    const { invoice } = installation;
    let events = 0;
    const deliver = (event) => installation.callbacks.handle(MAIN_ACCOUNT, signedCallback(event));
    const nextId = () => `evt_${(events += 1)}`;
    return {
        ...installation,
        deliver,
        pays: (page, paymentRef = 'pi_page', type = 'card') =>
            deliver(
                collectionReported(nextId(), page.attemptKey, {
                    ...paidByCard(paymentRef, toCents(invoice.totalGross)),
                    paymentMethodType: type,
                }),
            ),
        takesBack: (
            { attemptKey },
            { paymentRef = 'pi_page', euros = invoice.totalGross, givenBack = 0 } = {},
        ) =>
            deliver(
                reversalReported(nextId(), attemptKey, {
                    reversalRef: `du_${paymentRef}`,
                    paymentRef,
                    withdrawnCents: toCents(euros),
                    reinstatedCents: toCents(givenBack),
                }),
            ),
    };
}

/** An invoice paid on a page, its payment not taken back yet, and the clock a day later. */
async function anInvoicePaidOnAPage(options = {}) {
    const installation = await anInvoice(options);
    const page = await aPageOf(installation, installation.invoice);
    await installation.pays(page, 'pi_page', options.paidBy);
    assert.equal(await installation.payments.owedBy(installation.invoice.id), 0);
    clockAt(TAKEN_BACK);
    return { ...installation, page };
}

const runAt = (installation, at) => installation.collect(clockAt(at));

const toldOf = ({ mail }) =>
    mail.told.map((each) => each.notice).filter((notice) => notice.kind === 'collection-reversed');

const tenantDeleted = async ({ subscriberRepository }) =>
    assert.equal(await subscriberRepository.unlinkTenant('t1', FIRST_RUN), true);

/** A payment method that replaced the one in use before anything was taken back. */
const replacedBefore = ({ paymentMethods, invoice }, type = 'card') =>
    paymentMethods.recordConfirmed(
        paymentMethodOf(invoice.subscriberId, type, { paymentMethodRef: 'pm_replacing' }),
    );

// @requirement SC-PRIC-129 — A reversal is told once, and what it was paid with collects nothing again
describe('a payment made on a page and taken back', () => {
    clockFrom(FIRST_RUN);

    test('is told once to the subscriber of a live tenant, however often it is reported', async () => {
        quietLog();
        const installation = await anInvoicePaidOnAPage({
            holds: new FakeTenantAccessHoldRepository(),
        });
        const { takesBack, page, notices, invoice, mail, subscriber } = installation;

        await takesBack(page);
        await takesBack(page);
        assert.deepEqual(mail.told, [], 'sent by the callback, which a run does');
        for (const minutes of [0, 15, 30]) await runAt(installation, after(NEXT_RUN, { minutes }));

        assert.deepEqual(toldOf(installation), [
            {
                kind: 'collection-reversed',
                tenantId: 't1',
                subscriptionId: invoice.subscriptionId,
                subscriberId: invoice.subscriberId,
                invoiceId: invoice.id,
                invoiceNumber: invoice.number,
                amount: invoice.totalGross,
                currency: 'EUR',
                paymentMethodType: 'card',
                owed: invoice.totalGross,
                next: { action: 'pay-now' },
                readOnlyFrom: invoice.dueDate,
            },
        ]);
        assert.equal(mail.told[0].to, subscriber.invoiceEmail);
        assert.deepEqual(
            [...notices.rows.values()].map((row) => row.subject),
            [page.attemptKey],
        );
        assert.deepEqual(installation.gateway.collections, [], 'collected of its own');
    });

    test('names the day it was learned as the read-only day where the due date has passed', async () => {
        quietLog();
        const installation = await anInvoicePaidOnAPage({
            holds: new FakeTenantAccessHoldRepository(),
        });
        clockAt(PAST_THE_DUE_DATE);

        await installation.takesBack(installation.page);
        await runAt(installation, after(PAST_THE_DUE_DATE, { minutes: 15 }));

        assert.deepEqual(
            toldOf(installation).map((notice) => notice.readOnlyFrom),
            [PAST_THE_DUE_DATE.toISOString().slice(0, 10)],
        );
    });

    test('is told to nobody where the tenant is deleted', async () => {
        quietLog();
        const installation = await anInvoicePaidOnAPage();
        await tenantDeleted(installation);

        await installation.takesBack(installation.page);
        await runAt(installation, NEXT_RUN);

        assert.equal(
            await installation.payments.owedBy(installation.invoice.id),
            installation.invoice.totalGross,
        );
        assert.deepEqual([installation.mail.told, installation.notices.rows.size], [[], 0]);
        assert.deepEqual(installation.gateway.collections, []);
    });

    for (const type of ['sepa_debit', null]) {
        test(`says what it was made with (${type ?? 'unknown to SaaSiCat'}), not the payment method in use`, async () => {
            quietLog();
            const installation = await anInvoicePaidOnAPage({ paidBy: type });

            await installation.takesBack(installation.page);
            await runAt(installation, NEXT_RUN);

            assert.deepEqual(
                toldOf(installation).map((notice) => notice.paymentMethodType),
                [type],
            );
        });
    }

    test('asks for a payment method where none is in use', async () => {
        quietLog();
        const installation = await anInvoicePaidOnAPage();
        installation.paymentMethods.findActive = async () => null;

        await installation.takesBack(installation.page);
        await runAt(installation, NEXT_RUN);

        assert.deepEqual(
            toldOf(installation).map((notice) => notice.next),
            [{ action: 'replace-payment-method' }],
        );
    });

    test('asks for another payment method where the one in use was refused for good', async () => {
        quietLog();
        const installation = await anInvoice();
        installation.gateway.answers.push({
            ...FUNDS_SHORT,
            reason: 'expired-card',
            gatewayCode: 'expired_card',
        });
        await installation.collect(FIRST_RUN);
        const page = await aPageOf(installation, installation.invoice);
        await installation.pays(page);
        clockAt(TAKEN_BACK);

        await installation.takesBack(page);
        await runAt(installation, NEXT_RUN);

        assert.deepEqual(
            toldOf(installation).map((notice) => notice.next),
            [{ action: 'replace-payment-method' }],
        );
    });

    test('names what is owed again where only a part was taken back, and the rest later tells nothing more', async () => {
        quietLog();
        const installation = await anInvoicePaidOnAPage();

        await installation.takesBack(installation.page, { euros: 20 });
        await runAt(installation, NEXT_RUN);
        await installation.takesBack(installation.page);
        await runAt(installation, after(NEXT_RUN, { minutes: 15 }));

        assert.deepEqual(
            toldOf(installation).map((notice) => notice.owed),
            [20],
        );
    });

    test('names only what is still pursued, and is told to nobody where that is nothing', async () => {
        for (const [stillPursued, told] of [
            [20, [20]],
            [0, []],
        ]) {
            quietLog();
            const installation = await anInvoicePaidOnAPage();
            const { payments, invoice, takesBack, page } = installation;
            await payments.recordWriteOffEntry({
                kind: 'WRITE_OFF',
                invoiceId: invoice.id,
                amount: (toCents(invoice.totalGross) - toCents(stillPursued)) / 100,
                day: '2026-02-01',
                reason: 'Insolvency proceedings opened.',
                occasion: null,
                joinId: null,
                settlementId: null,
                recordedBy: 'operator:anna',
                recordedAt: new Date(),
            });

            await takesBack(page);
            await runAt(installation, NEXT_RUN);

            assert.deepEqual(
                toldOf(installation).map((notice) => notice.owed),
                told,
            );
            clockAt(FIRST_RUN);
        }
    });

    test('that a credit covers is told to nobody, until what covered it is taken back', async () => {
        quietLog();
        const installation = await anInvoice();
        const { invoice, takesBack, pays, collections, gateway } = installation;
        gateway.answers.push(FUNDS_SHORT);
        await installation.collect(FIRST_RUN);
        const page = await aPageOf(installation, invoice);
        await pays(page);
        // The refused collection brought its money after all: a credit beside the page's.
        const [attempt] = collections.attempts;
        await installation.deliver(
            collectionReported('evt_late', attempt.attemptKey, succeeded(invoice, 'pi_short')),
        );
        clockAt(TAKEN_BACK);

        await takesBack(page);
        await runAt(installation, NEXT_RUN);
        assert.equal(await installation.payments.owedBy(invoice.id), 0);
        assert.deepEqual(toldOf(installation), []);

        await replacedBefore(installation);
        await takesBack(attempt, { paymentRef: 'pi_short' });
        for (const minutes of [15, 30, 45]) await runAt(installation, after(NEXT_RUN, { minutes }));

        assert.equal(await installation.payments.owedBy(invoice.id), invoice.totalGross);
        assert.deepEqual(
            toldOf(installation).map((notice) => [notice.owed, notice.next]),
            [[invoice.totalGross, { action: 'pay-now' }]],
        );
        assert.equal(gateway.collections.length, 1, 'collected of its own');
    });

    test('that covered another page’s payment tells the two once', async () => {
        quietLog();
        const installation = await anInvoice();
        const { invoice, takesBack, pays, pages } = installation;
        const first = await aPageOf(installation, invoice, 'ENDED');
        const second = await aPageOf(installation, invoice);
        await pays(second, 'pi_second');
        await pays(first, 'pi_first');
        assert.equal(pages.rows.length, 2);
        clockAt(TAKEN_BACK);

        await takesBack(second, { paymentRef: 'pi_second' });
        assert.equal(await installation.payments.owedBy(invoice.id), 0, 'the premise: covered');
        await takesBack(first, { paymentRef: 'pi_first' });
        await runAt(installation, NEXT_RUN);

        assert.equal(await installation.payments.owedBy(invoice.id), invoice.totalGross);
        assert.deepEqual(
            toldOf(installation).map((notice) => notice.owed),
            [invoice.totalGross],
        );
    });

    test('is told about the invoice that stands, where the one the page was for is cancelled since', async () => {
        quietLog();
        const installation = await anInvoicePaidOnAPage();
        const cancelledAt = new Date('2026-03-20T09:00:00.000Z');
        const { replacement } = await installation.cancellation.cancel(
            installation.invoice.id,
            { reason: 'The billing address was wrong.' },
            'operator:anna',
            clockAt(cancelledAt),
        );

        await installation.takesBack(installation.page);
        await runAt(installation, after(cancelledAt, { minutes: 15 }));

        assert.deepEqual(
            toldOf(installation).map((notice) => [notice.invoiceNumber, notice.owed]),
            [[replacement.number, replacement.totalGross]],
        );
    });

    test('is told where the mail fails at first, by the run after it', async () => {
        quietLog();
        const mail = aMailbox({ tellFailures: 1, tellFailing: 'collection-reversed' });
        const installation = await anInvoicePaidOnAPage({ mail });

        await installation.takesBack(installation.page);
        await runAt(installation, NEXT_RUN);
        assert.deepEqual(toldOf(installation), []);
        await runAt(installation, after(NEXT_RUN, { minutes: 15 }));

        assert.equal(toldOf(installation).length, 1);
    });

    test('is said in the log where nothing is wired that tells, and is recorded all the same', async () => {
        const log = recordedLog();
        const installation = await anInvoicePaidOnAPage();
        installation.money.afterAPagePaymentWasTakenBack(null);

        assert.equal(await installation.takesBack(installation.page), 'handled');

        assert.equal(
            await installation.payments.owedBy(installation.invoice.id),
            installation.invoice.totalGross,
        );
        assert.equal(
            log.filter((line) => line.includes('nothing is wired that tells the subscriber'))
                .length,
            1,
            log.join('\n'),
        );
    });
});

// @requirement SC-PRIC-129 — A reversal is told once, and what it was paid with collects nothing again
describe('what else stood for an invoice whose payment on a page is taken back', () => {
    clockFrom(FIRST_RUN);

    /**
     * An invoice whose first collection failed and is planned once more, paid
     * on a page before the next run, which would have withdrawn that plan.
     */
    async function aRetryBesideAPagePaid() {
        const installation = await anInvoice();
        installation.gateway.answers.push(FUNDS_SHORT);
        await installation.collect(FIRST_RUN);
        const page = await aPageOf(installation, installation.invoice);
        await installation.pays(page);
        assert.deepEqual(
            installation.collections.attempts.map((each) => each.status),
            ['FAILED', 'SCHEDULED'],
            'the premise: planned once more',
        );
        clockAt(TAKEN_BACK);
        return { ...installation, page };
    }

    for (const deleted of [false, true]) {
        test(`a collection planned before is withdrawn, not sent${deleted ? ', the tenant deleted' : ''}`, async () => {
            quietLog();
            const installation = await aRetryBesideAPagePaid();
            if (deleted) await tenantDeleted(installation);

            await installation.takesBack(installation.page);
            for (const days of [0, 7, 14]) await runAt(installation, after(NEXT_RUN, { days }));

            assert.deepEqual(
                installation.collections.attempts.map((each) => each.status),
                ['FAILED', 'WITHDRAWN'],
            );
            assert.equal(installation.gateway.collections.length, 1, 'collected of its own');
            assert.deepEqual(
                entriesOf(installation.audits, 'SUBSCRIPTION_INVOICE_COLLECTION_WITHDRAWN').map(
                    ({ attempt, because }) => [attempt, because],
                ),
                [[2, 'paid']],
            );
            assert.equal(toldOf(installation).length, deleted ? 0 : 1);
        });
    }

    test('a failure not followed up yet is told by the reversal, and plans nothing', async () => {
        quietLog();
        const installation = await anInvoice({ method: 'sepa_debit' });
        const { invoice, gateway, collections, deliver, mail } = installation;
        gateway.answers.push({ status: 'pending', paymentRef: 'pi_debit' });
        const debitDay = new Date('2026-02-15T08:00:00.000Z');
        await runAt(installation, debitDay);
        const [attempt] = collections.attempts;
        await deliver(
            collectionReported('evt_refused', attempt.attemptKey, {
                ...FUNDS_SHORT,
                paymentRef: 'pi_debit',
            }),
        );
        const page = await aPageOf(installation, invoice);
        await installation.pays(page);

        await installation.takesBack(page);
        for (const minutes of [15, 30]) await runAt(installation, after(debitDay, { minutes }));

        assert.deepEqual(
            mail.told.map((each) => each.notice.kind),
            ['collection-reversed'],
        );
        assert.equal(collections.attempts.length, 1);
    });

    test('an attempt that succeeded beside it is followed up with it, so nobody is told a second time', async () => {
        for (const deleted of [false, true]) {
            quietLog();
            clockAt(FIRST_RUN);
            const installation = await anInvoice();
            const { invoice, collections, deliver, gateway } = installation;
            gateway.answers.push(FUNDS_SHORT);
            await installation.collect(FIRST_RUN);
            const page = await aPageOf(installation, invoice);
            await installation.pays(page);
            await runAt(installation, after(FIRST_RUN, { minutes: 15 }));
            const [attempt] = collections.attempts;
            await deliver(
                collectionReported('evt_late', attempt.attemptKey, succeeded(invoice, 'pi_short')),
            );
            // Paid out, the credit covers nothing any more.
            await deliver(
                refundReported('evt_refund', attempt.attemptKey, {
                    refundRef: 're_1',
                    paymentRef: 'pi_short',
                    amountCents: toCents(invoice.totalGross),
                    status: 'succeeded',
                }),
            );
            if (deleted) await tenantDeleted(installation);
            clockAt(TAKEN_BACK);

            await installation.takesBack(page);
            for (const minutes of [0, 15]) {
                await runAt(installation, after(NEXT_RUN, { minutes }));
            }

            assert.equal(collections.attempts[0].status, 'REVERSED');
            assert.equal(toldOf(installation).length, deleted ? 0 : 1);
            assert.equal(gateway.collections.length, 1);
        }
    });

    test('a direct debit the subscriber starts is announced only once the reversal is told', async () => {
        quietLog();
        const mail = aMailbox({ tellFailures: 1, tellFailing: 'collection-reversed' });
        const installation = await anInvoicePaidOnAPage({ mail });
        await replacedBefore(installation, 'sepa_debit');
        await installation.takesBack(installation.page);

        const started = await installation.collection.payNow('t1', clockAt(TAKEN_BACK));
        assert.deepEqual([started.announced, started.waiting], [0, 1]);
        await runAt(installation, NEXT_RUN);
        assert.deepEqual(mail.told, [], 'announced before the reversal was told');
        await runAt(installation, after(NEXT_RUN, { minutes: 15 }));

        assert.deepEqual(
            mail.told.map((each) => each.notice.kind),
            ['collection-reversed', 'collection-announced'],
        );
        const [waited] = entriesOf(installation.audits, 'SUBSCRIPTION_INVOICE_COLLECTION_WAITING');
        assert.deepEqual(waited.params, { attemptKey: installation.page.attemptKey });
    });

    test('a direct debit the subscriber started since stays planned where more is taken back', async () => {
        quietLog();
        const installation = await anInvoicePaidOnAPage();
        await replacedBefore(installation, 'sepa_debit');
        await installation.takesBack(installation.page, { euros: 20 });
        await runAt(installation, NEXT_RUN);
        const started = await installation.collection.payNow('t1', clockAt(NEXT_RUN));
        assert.equal(started.announced, 1, 'the premise: started by the subscriber');

        await installation.takesBack(installation.page);

        assert.deepEqual(
            installation.collections.attempts.map((each) => each.status),
            ['SCHEDULED'],
        );
    });

    test('a reversal of another invoice holds no direct debit back', async () => {
        quietLog();
        const installation = await anInvoice({ method: 'sepa_debit' });
        const { notices, invoice, mail } = installation;
        await notices.record(
            [
                {
                    tenantId: 't1',
                    subscriptionId: invoice.subscriptionId,
                    kind: 'collection-reversed',
                    subject: 'saasicat:page:another-invoice:1',
                    content: {
                        kind: 'collection-reversed',
                        tenantId: 't1',
                        subscriptionId: invoice.subscriptionId,
                        subscriberId: invoice.subscriberId,
                        invoiceId: 'another-invoice',
                        invoiceNumber: 'AHP-2026-000099',
                        amount: 59,
                        currency: 'EUR',
                        paymentMethodType: 'card',
                        owed: 59,
                        next: { action: 'pay-now' },
                        readOnlyFrom: null,
                    },
                },
            ],
            new Date(),
        );
        await replacedBefore(installation, 'sepa_debit');

        const started = await installation.collection.payNow('t1', clockAt(TAKEN_BACK));

        assert.equal(started.announced, 1);
        assert.deepEqual(
            mail.told.map((each) => each.notice.kind),
            ['collection-announced'],
        );
    });
});
