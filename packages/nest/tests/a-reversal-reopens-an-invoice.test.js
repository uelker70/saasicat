// A payment the gateway takes back — a direct debit the bank returned, a
// chargeback — and the gateway giving it back: recorded against what the
// payment brought, the credit first; the attempt marked reversed where its
// invoice is open again; the subscriber told by the next run, and the invoice
// collected again only with another payment method; a dispute won taking the
// reversal back, what was paid meanwhile a credit.
//
// Over an installation in memory whose attempts and payments are kept as the
// persistence contract holds both adapters to keep them, a gateway whose
// answers each test writes, and the callback route's own service.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Logger } from '@nestjs/common';
import { movedPaymentParts, toCents } from '@saasicat/core';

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
import { reversibleUntilOf } from './helpers/subscriber-payments.js';
import { aMailbox } from './helpers/invoice-documents.js';
import {
    collectionReported,
    refundReported,
    reversalReported,
    succeeded,
} from './helpers/money-events.js';
import { MAIN_ACCOUNT, lostAfter, signedCallback } from './helpers/payments.js';
import { SubscriberJoinService } from '../dist/subscriber/index.js';
import {
    FakeSubscriberJoinRepository,
    FakeTenantAccessHoldRepository,
    FakeTransactionRunner,
} from '../dist/testing/index.js';

const LATER = after(FIRST_RUN, { days: 30 });

/**
 * An invoice paid at the first run, by a payment that brought `beyond` more
 * than it owed, and a way to deliver what the gateway reports.
 */
async function aPaidInvoice({ beyond = 0, method = 'card', mail, holds } = {}) {
    const installation = await anInvoiceToCollect(method, { mail, holds });
    const { invoice, gateway } = installation;
    const brought = (toCents(invoice.totalGross) + toCents(beyond)) / 100;
    gateway.answers.push(succeeded(invoice, 'pi_1', brought));
    await installation.collect(FIRST_RUN);
    const [attempt] = installation.collections.attempts;
    assert.equal(attempt.status, 'SUCCEEDED', 'the premise: paid');
    const deliver = (event) => installation.callbacks.handle(MAIN_ACCOUNT, signedCallback(event));
    /** A reversal of the payment, withdrawn and given back so far, in euros. */
    const reversal = (eventId, withdrawn, reinstated = 0) =>
        reversalReported(eventId, attempt.attemptKey, {
            reversalRef: 'du_1',
            paymentRef: 'pi_1',
            withdrawnCents: toCents(withdrawn),
            reinstatedCents: toCents(reinstated),
        });
    return { ...installation, attempt, brought, deliver, reversal };
}

/** Runs the quarter-hourly run at `at`, with the clock there. */
async function runAt(installation, at) {
    clockAt(at);
    return installation.collect(at);
}

// @requirement SC-PRIC-084 — A returned debit or a chargeback is recorded, and what the payment settled opens again
describe('a reversal the gateway reports', () => {
    clockFrom(FIRST_RUN);

    test('opens the invoice again, marks the attempt reversed, and is recorded and audited once', async () => {
        quietLog();
        const { deliver, reversal, payments, collections, audits, invoice, attempt } =
            await aPaidInvoice();

        assert.equal(await deliver(reversal('evt_d1', invoice.totalGross)), 'handled');
        await deliver(reversal('evt_d2', invoice.totalGross));

        assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);
        assert.equal(collections.attempts[0].status, 'REVERSED');
        assert.deepEqual(entriesOf(audits, 'SUBSCRIBER_REVERSAL_RECORDED'), [
            {
                reversalRef: 'du_1',
                paymentRef: 'pi_1',
                currency: 'EUR',
                withdrawn: invoice.totalGross,
                credits: [],
                covering: [],
                invoices: [{ invoiceId: invoice.id, amount: invoice.totalGross }],
                uncovered: [],
                unmatched: 0,
            },
        ]);
        assert.equal(attempt.attemptKey, collections.attempts[0].attemptKey);
    });

    test('that only shrinks a credit leaves the attempt and the invoice as they were', async () => {
        quietLog();
        const { deliver, reversal, payments, collections, subscriber, invoice } =
            await aPaidInvoice({ beyond: 5 });

        await deliver(reversal('evt_d1', 5));

        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.equal(collections.attempts[0].status, 'SUCCEEDED');
        const [credit] = await payments.listCredits(subscriber.id);
        assert.equal(credit.open, 0);
    });

    test('of an attempt this installation does not hold records nothing', async () => {
        quietLog();
        const { deliver, payments, audits, invoice } = await aPaidInvoice();

        await deliver(
            reversalReported('evt_d1', 'saasicat:collect:elsewhere:1', {
                reversalRef: 'du_1',
                paymentRef: 'pi_1',
                withdrawnCents: toCents(invoice.totalGross),
            }),
        );

        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.deepEqual(entriesOf(audits, 'SUBSCRIBER_REVERSAL_RECORDED'), []);
    });

    test('of a payment not recorded yet is refused, and recorded when the gateway delivers it again', async () => {
        quietLog();
        const installation = await anInvoiceToCollect();
        const { invoice, gateway, payments } = installation;
        gateway.answers.push(lostAfter(succeeded(invoice, 'pi_1')));
        await installation.collect(FIRST_RUN);
        const [attempt] = installation.collections.attempts;
        const deliver = (event) =>
            installation.callbacks.handle(MAIN_ACCOUNT, signedCallback(event));
        const reversed = reversalReported('evt_d1', attempt.attemptKey, {
            reversalRef: 'du_1',
            paymentRef: 'pi_1',
            withdrawnCents: toCents(invoice.totalGross),
        });

        await assert.rejects(deliver(reversed));
        await deliver(
            collectionReported('evt_paid', attempt.attemptKey, succeeded(invoice, 'pi_1')),
        );
        assert.equal(await deliver(reversed), 'handled');

        assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);
    });

    // @requirement SC-ADM-039 — The operator reconciles what no credit matched, and finds each case in the record
    test('that meets a credit already refunded opens a case, audited for the operator', async () => {
        quietLog();
        const { deliver, reversal, payments, audits, attempt, brought } = await aPaidInvoice({
            beyond: 20,
        });
        await deliver(
            refundReported('evt_r1', attempt.attemptKey, {
                refundRef: 're_1',
                paymentRef: 'pi_1',
                amountCents: 2000,
                status: 'succeeded',
            }),
        );

        await deliver(reversal('evt_d1', brought));

        const [opened] = await payments.listCases({ state: 'open' }, { limit: 10 });
        assert.deepEqual(
            [opened?.kind, opened?.amount, opened?.gatewayRef],
            ['REVERSAL_UNMATCHED', 20, 'du_1'],
        );
        assert.deepEqual(entriesOf(audits, 'SUBSCRIBER_REVERSAL_UNMATCHED'), [
            {
                reversalRef: 'du_1',
                paymentRef: 'pi_1',
                currency: 'EUR',
                unmatched: 20,
                caseId: opened.id,
            },
        ]);
    });
});

// @requirement SC-PRIC-129 — A reversal is told once, and what it was paid with collects nothing again
describe('after a reversal opened an invoice again', () => {
    clockFrom(FIRST_RUN);

    test('the subscriber is told once, asked to replace the payment method, and nothing is collected from it again', async () => {
        quietLog();
        const installation = await aPaidInvoice();
        const { deliver, reversal, mail, gateway, invoice, subscriber } = installation;
        await deliver(reversal('evt_d1', invoice.totalGross));

        for (const days of [0, 1, 7, 14]) {
            await runAt(installation, after(LATER, { days, minutes: 15 }));
        }

        const told = mail.told.filter((each) => each.notice.kind === 'collection-reversed');
        assert.equal(told.length, 1);
        assert.equal(told[0].to, subscriber.invoiceEmail);
        assert.deepEqual(
            [told[0].notice.invoiceNumber, told[0].notice.owed, told[0].notice.next],
            [invoice.number, invoice.totalGross, { action: 'replace-payment-method' }],
        );
        assert.equal(gateway.collections.length, 1, 'collected again with the reversed card');
    });

    test('with another payment method in use, before the due date, the subscriber is told so and the invoice is collected with it', async () => {
        quietLog();
        const installation = await aPaidInvoice();
        const { deliver, reversal, mail, gateway, invoice, subscriber, paymentMethods, payments } =
            installation;
        await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', { paymentMethodRef: 'pm_card_new' }),
        );
        await deliver(reversal('evt_d1', invoice.totalGross));

        for (const minutes of [15, 30, 45]) {
            await runAt(installation, after(FIRST_RUN, { days: 2, minutes }));
        }

        const [told] = mail.told.filter((each) => each.notice.kind === 'collection-reversed');
        assert.deepEqual(
            [told.notice.next, told.notice.readOnlyFrom],
            [{ action: 'collected-with-payment-method-in-use' }, null],
        );
        assert.deepEqual(
            gateway.collections.map((each) => each.paymentMethodRef),
            [`pm_card_${subscriber.id}`, 'pm_card_new'],
        );
        assert.equal(await payments.owedBy(invoice.id), 0);
    });

    test('with another payment method in use, followed up in the last run of the due date, is collected in that run as its notice says', async () => {
        quietLog();
        const installation = await aPaidInvoice({ holds: new FakeTenantAccessHoldRepository() });
        const { deliver, reversal, mail, gateway, invoice, subscriber, paymentMethods, payments } =
            installation;
        await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', { paymentMethodRef: 'pm_card_new' }),
        );
        // 23:40 and 23:45 in Berlin on the due date, then the first run of the next day.
        clockAt(new Date('2026-02-15T22:40:00.000Z'));
        await deliver(reversal('evt_d1', invoice.totalGross));
        await runAt(installation, new Date('2026-02-15T22:45:00.000Z'));
        await runAt(installation, new Date('2026-02-15T23:00:00.000Z'));

        const [told] = mail.told.filter((each) => each.notice.kind === 'collection-reversed');
        assert.deepEqual(
            [told.notice.next, told.notice.readOnlyFrom],
            [{ action: 'collected-with-payment-method-in-use' }, null],
        );
        assert.equal(gateway.collections.at(-1)?.paymentMethodRef, 'pm_card_new');
        assert.equal(await payments.owedBy(invoice.id), 0);
    });

    test('with another payment method in use, past the due date, nothing is collected of its own: the subscriber is asked to pay it, read-only until then', async () => {
        quietLog();
        const installation = await aPaidInvoice({ holds: new FakeTenantAccessHoldRepository() });
        const { deliver, reversal, mail, gateway, invoice, subscriber, paymentMethods, payments } =
            installation;
        await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', { paymentMethodRef: 'pm_card_new' }),
        );
        await deliver(reversal('evt_d1', invoice.totalGross));

        for (const minutes of [15, 30, 45]) {
            await runAt(installation, after(LATER, { minutes }));
        }

        const [told] = mail.told.filter((each) => each.notice.kind === 'collection-reversed');
        assert.deepEqual(
            [told.notice.next, told.notice.readOnlyFrom],
            [{ action: 'pay-now' }, '2026-03-03'],
        );
        assert.equal(gateway.collections.length, 1, 'collected of its own past the due date');

        const started = await installation.collection.payNow(
            't1',
            clockAt(after(LATER, { minutes: 60 })),
        );

        assert.equal(started.collected, 1);
        assert.equal(gateway.collections.at(-1).paymentMethodRef, 'pm_card_new');
        assert.equal(await payments.owedBy(invoice.id), 0);
    });

    test('a direct debit the subscriber starts with another payment method waits until they heard of the reversal', async () => {
        quietLog();
        const mail = aMailbox({ tellFailures: 10, tellFailing: 'collection-reversed' });
        const installation = await aPaidInvoice({ mail });
        const { deliver, reversal, gateway, invoice, subscriber, paymentMethods, audits, attempt } =
            installation;
        await paymentMethods.recordConfirmed(paymentMethodOf(subscriber.id, 'sepa_debit'));
        await deliver(reversal('evt_d1', invoice.totalGross));
        await runAt(installation, after(LATER, { minutes: 15 }));

        await installation.collection.payNow('t1', clockAt(after(LATER, { minutes: 20 })));
        for (const minutes of [30, 45]) {
            await runAt(installation, after(LATER, { minutes }));
        }

        assert.equal(gateway.collections.length, 1);
        assert.ok(
            entriesOf(audits, 'SUBSCRIPTION_INVOICE_COLLECTION_WAITING').some(
                (entry) =>
                    entry.code === 'SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD' &&
                    entry.params.attemptKey === attempt.attemptKey,
            ),
            'the announcement went out before the reversal was told',
        );
    });

    test('a reversal given back before the run follows it up tells nobody', async () => {
        quietLog();
        const installation = await aPaidInvoice();
        const { deliver, reversal, mail, gateway, invoice, collections } = installation;
        await deliver(reversal('evt_d1', invoice.totalGross));
        await deliver(reversal('evt_d2', invoice.totalGross, invoice.totalGross));

        await runAt(installation, after(LATER, { minutes: 15 }));

        assert.deepEqual(
            mail.told.filter((each) => each.notice.kind === 'collection-reversed'),
            [],
        );
        assert.ok(collections.attempts[0].followedUpAt, 'the reversal was not followed up');
        assert.equal(gateway.collections.length, 1);
    });
});

/** A card the gateway refuses for good. */
const UNUSABLE = {
    status: 'failed',
    paymentRef: 'pi_stolen',
    reason: 'payment-method-unusable',
    gatewayCode: 'stolen_card',
};

// @requirement SC-PRIC-144 — A failed or reversed payment nobody is left to tell of is recorded as told to nobody
describe('a notice of a subscriber without an invoice email', () => {
    clockFrom(FIRST_RUN);

    const REVERSED = 'collection-reversed';
    const FAILED = 'collection-failed';

    /**
     * The subscriber's record keeps no invoice email from now on, and with
     * 'tenant and address' no tenant either; nothing changes without `loses`.
     */
    async function loses(what, { subscriberRepository, subscriber }) {
        if (!what) return;
        await subscriberRepository.updateContact(subscriber.id, { invoiceEmail: null });
        if (what === 'tenant and address') {
            await subscriberRepository.unlinkTenant('t1', new Date());
        }
    }

    /**
     * The operator joins the subscriber, a customer who returned as tenant t1,
     * into the one it had before (`SC-ADM-027`), and answers that one. The join
     * moves the subscriber's rows here; the invoices in memory follow by hand,
     * as an adapter moves them.
     */
    async function joinedIntoTheEarlier({ subscriberRepository, subscriber, store }) {
        const earlier = await subscriberRepository.createForTenant({
            tenantId: 't-before',
            legalName: subscriber.legalName,
        });
        await subscriberRepository.unlinkTenant('t-before', new Date());
        const joins = new SubscriberJoinService(
            new FakeSubscriberJoinRepository(subscriberRepository),
            new FakeTransactionRunner(),
            subscriberRepository,
        );
        await joins.join(
            subscriber.id,
            earlier.id,
            { kind: 'same-entity', reason: 'Returning customer, confirmed by phone' },
            'web:anna@ops.example:admin',
        );
        for (const invoice of store.invoices) {
            if (invoice.subscriberId === subscriber.id) invoice.subscriberId = earlier.id;
        }
        const left = await subscriberRepository.findById(subscriber.id);
        assert.deepEqual([left.tenantId, left.invoiceEmail], [null, null], 'the premise: emptied');
        return earlier;
    }

    /** The one notice of `kind` as it is recorded. */
    function noticeOf(installation, kind) {
        const rows = [...installation.notices.rows.values()].filter((row) => row.kind === kind);
        assert.equal(rows.length, 1);
        return rows[0];
    }

    /** What a payment taken back comes to: the reversal delivered, and nothing run yet. */
    async function takenBack({ loses: lost, mail } = {}) {
        const installation = await aPaidInvoice({ mail });
        await loses(lost, installation);
        await installation.deliver(
            installation.reversal('evt_d1', installation.invoice.totalGross),
        );
        return installation;
    }

    /** What a refused card comes to: the attempt still to be made by the first run. */
    async function refused({ loses: lost, mail } = {}) {
        const installation = await anInvoiceToCollect('card', { mail });
        installation.gateway.answers.push(UNUSABLE);
        await loses(lost, installation);
        return installation;
    }

    for (const [what, happened, kind] of [
        ['a payment taken back', takenBack, REVERSED],
        ['a collection that failed', refused, FAILED],
    ]) {
        test(`${what}, with no tenant left: recorded once as told to nobody, and neither sent, counted nor tried again`, async (t) => {
            quietLog();
            const installation = await happened({ loses: 'tenant and address' });
            const errors = t.mock.method(Logger.prototype, 'error', () => {});
            const warnings = t.mock.method(Logger.prototype, 'warn', () => {});

            const runs = [];
            for (const minutes of [15, 30, 45]) {
                runs.push(await runAt(installation, after(FIRST_RUN, { minutes })));
            }

            assert.deepEqual(installation.mail.told, []);
            assert.deepEqual(noticeOf(installation, kind).delivery, {
                recipients: [],
                channel: 'email',
            });
            assert.deepEqual(
                noticeOf(installation, kind).deliveredAt,
                after(FIRST_RUN, { minutes: 15 }),
            );
            assert.deepEqual(
                runs.map((run) => run.told),
                [0, 0, 0],
            );
            assert.equal(errors.mock.callCount(), 0);
            const toNobody = warnings.mock.calls
                .map((call) => String(call.arguments[0]))
                .filter((line) => /nobody|no one/i.test(line));
            assert.equal(toNobody.length, 1);
            const [said] = toNobody;
            assert.ok(said.includes(installation.invoice.number), said);
            assert.match(said, /no tenant/);
            assert.match(said, /no invoice email/);
            assert.doesNotMatch(said, /application/i);
        });

        test(`${what}, with a tenant that can still enter an address: waits for it, and is then told`, async () => {
            quietLog();
            const installation = await happened({ loses: 'address' });
            const { subscriberRepository, subscriber, mail } = installation;

            await runAt(installation, after(FIRST_RUN, { minutes: 15 }));
            assert.equal(noticeOf(installation, kind).deliveredAt, null);

            await subscriberRepository.updateContact(subscriber.id, {
                invoiceEmail: 'new@t1.example',
            });
            const run = await runAt(installation, after(FIRST_RUN, { minutes: 30 }));

            assert.deepEqual(
                mail.told.map((each) => [each.notice.kind, each.to]),
                [[kind, 'new@t1.example']],
            );
            assert.equal(run.told, 1);
            assert.deepEqual(noticeOf(installation, kind).delivery.recipients, ['new@t1.example']);
        });

        test(`${what}, not told before the subscriber was joined into another: goes to the address of the one it was joined into`, async () => {
            quietLog();
            const mail = aMailbox({ tellFailures: 1, tellFailing: kind });
            const installation = await happened({ mail });

            await runAt(installation, after(FIRST_RUN, { minutes: 15 }));
            assert.equal(noticeOf(installation, kind).deliveredAt, null, 'the premise: still open');
            await joinedIntoTheEarlier(installation);
            const run = await runAt(installation, after(FIRST_RUN, { minutes: 30 }));

            assert.deepEqual(
                mail.told.map((each) => [each.notice.kind, each.to]),
                [[kind, 'billing@t1.example']],
            );
            assert.equal(run.told, 1);
        });

        test(`${what}, of a subscriber joined into one without an address: waits for it, and is then told`, async () => {
            quietLog();
            const installation = await happened({ loses: 'address' });
            const { subscriberRepository, mail } = installation;

            await runAt(installation, after(FIRST_RUN, { minutes: 15 }));
            const earlier = await joinedIntoTheEarlier(installation);
            const waiting = await runAt(installation, after(FIRST_RUN, { minutes: 30 }));
            assert.equal(noticeOf(installation, kind).deliveredAt, null);
            assert.equal(waiting.told, 0);

            await subscriberRepository.updateContact(earlier.id, {
                invoiceEmail: 'new@t1.example',
            });
            const run = await runAt(installation, after(FIRST_RUN, { minutes: 45 }));

            assert.deepEqual(
                mail.told.map((each) => [each.notice.kind, each.to]),
                [[kind, 'new@t1.example']],
            );
            assert.equal(run.told, 1);
        });
    }

    test('about a replacement goes to the address its cancellation was given, with no tenant and no address of the subscriber left', async () => {
        quietLog();
        const installation = await takenBack({ loses: 'tenant and address' });
        const { store, invoice, mail } = installation;
        const stored = store.invoices.find((each) => each.id === invoice.id);
        stored.correction = { of: { invoiceId: 'inv-corrected' } };
        store.findCancellation = async (invoiceId) =>
            invoiceId === 'inv-corrected' ? { deliverTo: 'accounts@t1.example' } : null;

        const run = await runAt(installation, after(FIRST_RUN, { minutes: 15 }));

        assert.deepEqual(
            mail.told.map((each) => [each.notice.kind, each.to]),
            [[REVERSED, 'accounts@t1.example']],
        );
        assert.equal(run.told, 1);
    });

    // @requirement SC-PRIC-028 — A direct debit is announced before it is collected
    test('announcing a direct debit, with no tenant left: never counts as announced, and nothing is collected', async () => {
        quietLog();
        // Mailed too late for the day it named, so the debit is announced first.
        const installation = await anInvoiceToCollect('sepa_debit', {
            mailedAt: new Date('2026-02-15T05:15:00.000Z'),
        });
        await loses('tenant and address', installation);

        for (const days of [15, 16, 30, 45]) {
            const run = await runAt(installation, after(FIRST_RUN, { days }));
            assert.deepEqual([run.announced, run.told, run.collected, run.pending], [0, 0, 0, 0]);
        }

        assert.equal(installation.collections.attempts.length, 1, 'the premise: planned');
        assert.equal(installation.collections.attempts[0].announcedAt, null);
        assert.equal(noticeOf(installation, 'collection-announced').deliveredAt, null);
        assert.deepEqual(installation.gateway.collections, []);
        assert.deepEqual(installation.mail.told, []);
    });
});

/** A card short of funds: a reason that can pass, so the card is charged again a week later. */
const FUNDS_SHORT = {
    status: 'failed',
    paymentRef: 'pi_short',
    reason: 'insufficient-funds',
    gatewayCode: 'insufficient_funds',
};

/** The day the card is charged again, at midnight in Berlin. */
const RETRY_DAY = new Date('2026-02-07T23:00:00.000Z');

/**
 * An invoice whose first attempt failed and whose second, a week later, is on
 * its way — `second` is what the gateway made of it, for the invoice —, when
 * the gateway reports the first attempt's payment after all.
 */
async function aLatePaymentBesideAnother(second) {
    const installation = await anInvoiceToCollect();
    const { gateway, invoice, collections } = installation;
    gateway.answers.push(FUNDS_SHORT, second(invoice));
    await runAt(installation, FIRST_RUN);
    await runAt(installation, RETRY_DAY);
    const [first, retry] = collections.attempts;
    assert.deepEqual([first.status, retry?.status], ['FAILED', 'SUBMITTED'], 'the premise');
    const deliver = (event) => installation.callbacks.handle(MAIN_ACCOUNT, signedCallback(event));
    // The same payment the failure named, as a gateway reports a success that came after all.
    await deliver(
        collectionReported(
            'evt_late',
            first.attemptKey,
            succeeded(invoice, FUNDS_SHORT.paymentRef),
        ),
    );
    assert.equal(collections.attempts[0].status, 'FAILED', 'the premise: paid late, left failed');
    /** A reversal of the late payment, withdrawn so far, in euros. */
    const reversal = (eventId, withdrawn) =>
        reversalReported(eventId, first.attemptKey, {
            reversalRef: 'du_1',
            paymentRef: FUNDS_SHORT.paymentRef,
            withdrawnCents: toCents(withdrawn),
        });
    return { ...installation, deliver, reversal };
}

/** The runs of the two weeks after `from`, a day apart. */
async function aFortnightOfRuns(installation, from) {
    for (let day = 0; day <= 14; day += 1) {
        await runAt(installation, after(from, { days: day, minutes: 15 }));
    }
}

const toldOf = (mail, kind) => mail.told.filter((each) => each.notice.kind === kind);

// @requirement SC-PRIC-129 — A reversal is told once, and what it was paid with collects nothing again
describe('a payment that arrived late beside another attempt, reversed', () => {
    clockFrom(FIRST_RUN);

    test('is told once, and the invoice is collected with no payment method it was reversed on', async () => {
        quietLog();
        const installation = await aLatePaymentBesideAnother(() => lostAfter(FUNDS_SHORT));
        const { deliver, reversal, mail, gateway, invoice, subscriber, collections } = installation;
        await runAt(installation, after(RETRY_DAY, { days: 1 }));
        assert.equal(collections.attempts[1].status, 'FAILED', 'the premise: the second failed');

        await deliver(reversal('evt_d1', invoice.totalGross));
        assert.equal(collections.attempts[0].status, 'REVERSED');
        await aFortnightOfRuns(installation, after(RETRY_DAY, { days: 2 }));

        const told = toldOf(mail, 'collection-reversed');
        assert.equal(told.length, 1);
        assert.deepEqual(told[0].notice.next, { action: 'replace-payment-method' });
        assert.equal(gateway.collections.length, 2, 'collected again with the reversed card');

        await installation.paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', {
                paymentMethodRef: 'pm_card_new',
                confirmedAt: after(RETRY_DAY, { days: 19 }),
            }),
        );
        await runAt(installation, after(RETRY_DAY, { days: 20 }));
        assert.deepEqual(
            gateway.collections.map((each) => each.paymentMethodRef).at(-1),
            'pm_card_new',
        );
    });

    test('waits while the attempt beside it is on its way, and tells nobody once that one paid', async () => {
        quietLog();
        const installation = await aLatePaymentBesideAnother((invoice) =>
            lostAfter(succeeded(invoice, 'pi_2')),
        );
        const { deliver, reversal, mail, invoice, payments } = installation;
        await deliver(reversal('evt_d1', invoice.totalGross));

        // Within the lease the second attempt is not asked about yet.
        await runAt(installation, after(RETRY_DAY, { minutes: 5 }));
        await aFortnightOfRuns(installation, after(RETRY_DAY, { days: 1 }));

        assert.deepEqual(toldOf(mail, 'collection-reversed'), []);
        assert.equal(await payments.owedBy(invoice.id), 0);
    });

    test('while the attempt beside it never left, that one is not sent with the reversed card, and one notice tells the subscriber', async () => {
        quietLog();
        const installation = await aLatePaymentBesideAnother(
            () => new Error('the request never arrived'),
        );
        const { deliver, reversal, mail, gateway, invoice, collections } = installation;

        await deliver(reversal('evt_d1', invoice.totalGross));
        await aFortnightOfRuns(installation, after(RETRY_DAY, { days: 1 }));

        assert.equal(gateway.collections.length, 2, 'the attempt that never left was sent again');
        assert.deepEqual(
            [collections.attempts[1].status, collections.attempts[1].failureCode],
            ['FAILED', 'saasicat_payment_method_reversed'],
        );
        assert.equal(toldOf(mail, 'collection-reversed').length, 1);
        assert.equal(toldOf(mail, 'collection-failed').length, 1, 'the first failure alone');
    });
});

// @requirement SC-PRIC-087 — A credit left for the same invoice covers what a reversal would open again
describe('a payment that arrived late while the attempt beside it paid the invoice too, reversed', () => {
    clockFrom(FIRST_RUN);

    test('is covered by the credit the other payment left, and nobody is told', async () => {
        quietLog();
        const installation = await aLatePaymentBesideAnother((invoice) =>
            lostAfter(succeeded(invoice, 'pi_2')),
        );
        const { deliver, reversal, mail, gateway, invoice, subscriber, payments, audits } =
            installation;
        await runAt(installation, after(RETRY_DAY, { days: 1 }));
        const [credit] = await payments.listCredits(subscriber.id);
        assert.equal(credit?.open, invoice.totalGross, 'the premise: the second payment a credit');

        await deliver(reversal('evt_d1', invoice.totalGross));
        await aFortnightOfRuns(installation, after(RETRY_DAY, { days: 2 }));

        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.equal((await payments.listCredits(subscriber.id))[0].open, 0);
        assert.deepEqual(
            entriesOf(audits, 'SUBSCRIBER_REVERSAL_RECORDED').map((each) => [
                each.covering,
                each.invoices,
            ]),
            [[[{ creditId: credit.credit.id, amount: invoice.totalGross }], []]],
        );
        assert.deepEqual(toldOf(mail, 'collection-reversed'), []);
        assert.equal(gateway.collections.length, 2);
    });
});

// @requirement SC-PRIC-090 — Reversals of an invoice end alike in any order, and it is collected again
describe('two payments of one invoice, both no longer there', () => {
    clockFrom(FIRST_RUN);

    /** The late payment beside a second attempt that paid as well, its money left as a credit. */
    async function paidTwiceLate() {
        const installation = await aLatePaymentBesideAnother((invoice) =>
            lostAfter(succeeded(invoice, 'pi_2')),
        );
        await runAt(installation, after(RETRY_DAY, { days: 1 }));
        const { collections, payments, subscriber, invoice, deliver } = installation;
        assert.equal(collections.attempts[1].status, 'SUCCEEDED', 'the premise: paid twice');
        const [{ credit }] = await payments.listCredits(subscriber.id);
        return {
            ...installation,
            takeBackTheFirst: () => deliver(installation.reversal('evt_a', invoice.totalGross)),
            takeBackTheSecond: () =>
                deliver(
                    reversalReported('evt_b', collections.attempts[1].attemptKey, {
                        reversalRef: 'du_2',
                        paymentRef: 'pi_2',
                        withdrawnCents: toCents(invoice.totalGross),
                    }),
                ),
            payOutTheSecond: () =>
                payments.recordPayout({
                    creditId: credit.id,
                    subscriberId: credit.subscriberId,
                    amount: invoice.totalGross,
                    reference: 'TRF-1',
                    paidOn: '2026-02-10',
                    note: null,
                    recordedBy: 'operator-1',
                    at: after(RETRY_DAY, { days: 1, minutes: 30 }),
                }),
        };
    }

    for (const [what, steps] of [
        [
            'the late one charged back first, then the other',
            ['takeBackTheFirst', 'takeBackTheSecond'],
        ],
        [
            'the other charged back first, then the late one',
            ['takeBackTheSecond', 'takeBackTheFirst'],
        ],
        [
            "the other's credit paid out, then the late one charged back",
            ['payOutTheSecond', 'takeBackTheFirst'],
        ],
    ]) {
        test(`${what}: both attempts reversed, told once, collected with a new card only`, async () => {
            quietLog();
            const installation = await paidTwiceLate();
            const { mail, gateway, invoice, subscriber, payments, collections } = installation;
            for (const step of steps) await installation[step]();

            await aFortnightOfRuns(installation, after(RETRY_DAY, { days: 2 }));

            assert.deepEqual(
                collections.attempts.map((each) => each.status),
                ['REVERSED', 'REVERSED'],
            );
            assert.equal(await payments.owedBy(invoice.id), invoice.totalGross);
            assert.deepEqual(await payments.listCases({ state: 'open' }, { limit: 10 }), []);
            const told = toldOf(mail, 'collection-reversed');
            assert.equal(told.length, 1);
            assert.deepEqual(told[0].notice.next, { action: 'replace-payment-method' });
            assert.equal(gateway.collections.length, 2, 'collected again with the card');

            await installation.paymentMethods.recordConfirmed(
                paymentMethodOf(subscriber.id, 'card', {
                    paymentMethodRef: 'pm_card_new',
                    confirmedAt: after(RETRY_DAY, { days: 19 }),
                }),
            );
            await runAt(installation, after(RETRY_DAY, { days: 20 }));
            assert.equal(gateway.collections.at(-1)?.paymentMethodRef, 'pm_card_new');
        });
    }

    test('a cover lifted that a third payment’s credit takes again opens nothing, and leaves both attempts standing', async () => {
        quietLog();
        const installation = await paidTwiceLate();
        const { mail, gateway, invoice, payments, collections } = installation;
        // A third payment for the invoice, after the second one: its credit
        // covers once the second one's is given back.
        await payments.recordPayment({
            invoiceId: invoice.id,
            collectionId: collections.attempts[1].id,
            gatewayAccount: MAIN_ACCOUNT,
            provider: 'stripe',
            gatewayRef: 'pi_3',
            amount: invoice.totalGross,
            currency: 'EUR',
            at: after(RETRY_DAY, { days: 1, minutes: 30 }),
            reversibleUntil: reversibleUntilOf(after(RETRY_DAY, { days: 1, minutes: 30 })),
        });
        await installation.takeBackTheFirst();
        await installation.takeBackTheSecond();

        await aFortnightOfRuns(installation, after(RETRY_DAY, { days: 2 }));

        assert.deepEqual(
            collections.attempts.map((each) => each.status),
            ['FAILED', 'SUCCEEDED'],
        );
        assert.equal(await payments.owedBy(invoice.id), 0);
        assert.deepEqual(toldOf(mail, 'collection-reversed'), []);
        assert.equal(gateway.collections.length, 2, 'collected again while nothing is owed');
    });

    test('a lifted cover that meets a credit of its payment already paid out is the covered reversal’s case, and audited as its', async () => {
        quietLog();
        const installation = await paidTwiceLate();
        const { invoice, payments, audits, store } = installation;
        await installation.takeBackTheFirst();
        // Cancelled since without a replacement: the late payment's share is a
        // credit, and the operator paid it out.
        store.cancellations.push({
            id: 'cancellation-1',
            cancelledInvoiceId: invoice.id,
            cancellationInvoiceId: 'invoice-cancelling',
            replacementInvoiceId: null,
        });
        const moved = movedPaymentParts(await payments.sharesOf(invoice.id), 0);
        const [credit] = await payments.moveShares({
            cancellationId: 'cancellation-1',
            cancelledInvoiceId: invoice.id,
            replacementInvoiceId: null,
            parts: moved,
            at: after(RETRY_DAY, { days: 1, minutes: 30 }),
        });
        await payments.recordPayout({
            creditId: credit.id,
            subscriberId: credit.subscriberId,
            amount: invoice.totalGross,
            reference: 'TRF-2',
            paidOn: '2026-02-11',
            note: null,
            recordedBy: 'operator-1',
            at: after(RETRY_DAY, { days: 1, minutes: 45 }),
        });

        await installation.takeBackTheSecond();

        const [opened] = await payments.listCases({ state: 'open' }, { limit: 10 });
        assert.deepEqual(
            [opened?.gatewayRef, opened?.amount],
            ['du_1', invoice.totalGross],
            'the premise: the lifted cover met the credit paid out',
        );
        assert.deepEqual(entriesOf(audits, 'SUBSCRIBER_REVERSAL_UNMATCHED'), [
            {
                reversalRef: 'du_1',
                paymentRef: 'pi_short',
                currency: 'EUR',
                unmatched: invoice.totalGross,
                caseId: opened.id,
            },
        ]);
    });

    test('a failure followed up before the reversal holds no later direct debit back', async () => {
        quietLog();
        const installation = await anInvoiceToCollect();
        const { gateway, invoice, subscriber, collections, mail, paymentMethods } = installation;
        const deliver = (event) =>
            installation.callbacks.handle(MAIN_ACCOUNT, signedCallback(event));
        const sepaShort = { ...FUNDS_SHORT, paymentRef: 'pi_sepa_short' };
        gateway.answers.push(FUNDS_SHORT, lostAfter(sepaShort));
        await runAt(installation, FIRST_RUN);
        await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'sepa_debit', { paymentMethodRef: 'pm_sepa_first' }),
        );
        // Daily until the direct debit that replaced the card is on its way.
        let day = 0;
        while (collections.attempts.at(-1)?.status !== 'SUBMITTED' && day < 40) {
            day += 1;
            await runAt(installation, after(FIRST_RUN, { days: day }));
        }
        const debit = collections.attempts.at(-1);
        assert.deepEqual([debit?.paymentMethodType, debit?.status], ['sepa_debit', 'SUBMITTED']);
        const [card] = collections.attempts;
        await deliver(
            collectionReported(
                'evt_late',
                card.attemptKey,
                succeeded(invoice, FUNDS_SHORT.paymentRef),
            ),
        );
        await runAt(installation, after(FIRST_RUN, { days: day + 1 }));
        assert.equal(
            collections.attempts.at(-1)?.status,
            'FAILED',
            'the premise: the debit failed',
        );

        await deliver(
            reversalReported('evt_d1', card.attemptKey, {
                reversalRef: 'du_1',
                paymentRef: FUNDS_SHORT.paymentRef,
                withdrawnCents: toCents(invoice.totalGross),
            }),
        );
        await aFortnightOfRuns(installation, after(FIRST_RUN, { days: day + 2 }));
        await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'sepa_debit', {
                paymentMethodRef: 'pm_sepa_second',
                confirmedAt: after(FIRST_RUN, { days: day + 16 }),
            }),
        );
        await aFortnightOfRuns(installation, after(FIRST_RUN, { days: day + 17 }));
        await aFortnightOfRuns(installation, after(FIRST_RUN, { days: day + 32 }));

        const [told] = toldOf(mail, 'collection-reversed');
        // The direct debit in use failed for funds short, which can pass.
        assert.deepEqual(told?.notice.next, { action: 'pay-now' });
        assert.equal(toldOf(mail, 'collection-announced').length, 2);
        assert.equal(gateway.collections.at(-1)?.paymentMethodRef, 'pm_sepa_second');
    });

    test('a failure on the reversed card holds no direct debit back once the reversal was told', async () => {
        quietLog();
        const installation = await aLatePaymentBesideAnother(() => lostAfter(FUNDS_SHORT));
        const { deliver, reversal, mail, gateway, invoice, subscriber, collections } = installation;
        await deliver(reversal('evt_d1', invoice.totalGross));
        await aFortnightOfRuns(installation, after(RETRY_DAY, { days: 1 }));
        assert.equal(collections.attempts[1].status, 'FAILED', 'the premise: the second failed');
        assert.equal(toldOf(mail, 'collection-reversed').length, 1, 'the premise: told');

        await installation.paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'sepa_debit', {
                confirmedAt: after(RETRY_DAY, { days: 15 }),
            }),
        );
        await aFortnightOfRuns(installation, after(RETRY_DAY, { days: 16 }));
        await aFortnightOfRuns(installation, after(RETRY_DAY, { days: 31 }));

        assert.equal(toldOf(mail, 'collection-announced').length, 1);
        const last = collections.attempts.at(-1);
        assert.deepEqual([last?.paymentMethodType, last?.status], ['sepa_debit', 'SUCCEEDED']);
        assert.equal(gateway.collections.length, 3);
    });
});

// @requirement SC-PRIC-086 — A dispute won takes its reversal back, and what was paid meanwhile becomes a credit
describe('a reversal the gateway gives back', () => {
    clockFrom(FIRST_RUN);

    test('after the invoice was paid again leaves that payment as a credit, audited', async () => {
        quietLog();
        const installation = await aPaidInvoice();
        const { deliver, reversal, invoice, subscriber, paymentMethods, payments, audits } =
            installation;
        await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', { paymentMethodRef: 'pm_card_new' }),
        );
        await deliver(reversal('evt_d1', invoice.totalGross));
        for (const minutes of [15, 30, 45]) {
            await runAt(installation, after(LATER, { minutes }));
        }
        await installation.collection.payNow('t1', clockAt(after(LATER, { minutes: 60 })));
        assert.equal(await payments.owedBy(invoice.id), 0, 'the premise: paid again');

        await deliver(reversal('evt_d2', invoice.totalGross, invoice.totalGross));

        assert.equal(await payments.owedBy(invoice.id), 0);
        const credits = await payments.listCredits(subscriber.id);
        assert.deepEqual(
            credits.map(({ credit, open }) => [credit.origin.kind, credit.amount, open]),
            [['reversal', invoice.totalGross, invoice.totalGross]],
        );
        assert.deepEqual(
            entriesOf(audits, 'SUBSCRIBER_REVERSAL_GIVEN_BACK').map((entry) => entry.givenBack),
            [invoice.totalGross],
        );
        assert.deepEqual(
            entriesOf(audits, 'SUBSCRIBER_CREDIT_RECORDED').map((entry) => entry.origin.kind),
            ['reversal'],
        );
    });

    // @requirement SC-ADM-039 — The operator reconciles what no credit matched, and finds each case in the record
    test('closes the cases it opened, audited as closed because the money came back', async () => {
        quietLog();
        const { deliver, reversal, payments, audits, attempt, brought } = await aPaidInvoice({
            beyond: 20,
        });
        await deliver(
            refundReported('evt_r1', attempt.attemptKey, {
                refundRef: 're_1',
                paymentRef: 'pi_1',
                amountCents: 2000,
                status: 'succeeded',
            }),
        );
        await deliver(reversal('evt_d1', brought));
        const [opened] = await payments.listCases({ state: 'open' }, { limit: 10 });

        await deliver(reversal('evt_d2', brought, 20));

        assert.deepEqual(await payments.listCases({ state: 'open' }, { limit: 10 }), []);
        const [closed] = entriesOf(audits, 'SUBSCRIBER_RECONCILIATION_CASE_CLOSED');
        assert.deepEqual(
            [closed?.caseId, closed?.kind, closed?.amount],
            [opened.id, 'REVERSAL_UNMATCHED', 20],
        );
        assert.ok(closed?.note);
    });
});

// @requirement SC-PRIC-030 — A payment method is entered in the gateway's own form, and SaaSiCat keeps a reference
describe('the start', () => {
    test('is refused while a credit not paid out is held at an account the file no longer names, which it names', async () => {
        quietLog();
        const { payments, money, subscriber } = await aPaidInvoice({ beyond: 5 });
        await money.onApplicationBootstrap();
        payments.payments[0].gatewayAccount = 'stripe-old';

        await assert.rejects(
            money.onApplicationBootstrap(),
            /Credits not paid out are held at 'stripe-old', which config\/saas\.yaml#payments\.accounts no longer names/,
        );

        const [credit] = await payments.listCredits(subscriber.id);
        await payments.recordPayout({
            creditId: credit.credit.id,
            subscriberId: credit.credit.subscriberId,
            amount: 5,
            reference: 'TRF-1',
            paidOn: '2026-02-02',
            note: null,
            recordedBy: 'operator-1',
            at: FIRST_RUN,
        });
        await money.onApplicationBootstrap();
    });
});
