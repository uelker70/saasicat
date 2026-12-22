// What stands written off of an invoice is no longer pursued (`SC-PRIC-125`),
// wherever the platform asks what an invoice still owes outside the lists the
// stores answer: the subscriber is told of a reversal for what is pursued
// again, a failure of an invoice written off is followed by nothing, paying now
// leaves it alone, and it holds its tenant back no longer.
//
// The entries are written straight into the store where the subscriber has a
// live tenant: the state a join leaves that keeps an invoice written off
// (`SC-ADM-065`), which the operator's write-off itself refuses.
//
// Over an installation in memory whose invoices, attempts and payments are kept
// as the persistence contract holds both adapters to keep them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { Reflector } from '@nestjs/core';
import { toCents } from '@saasicat/core';

import { TenantAccessService } from '../dist/index.js';
import { FakeTenantAccessHoldRepository } from '../dist/testing/index.js';
import {
    FIRST_RUN,
    ISSUED,
    aCollectingInstallation,
    after,
    anInvoiceToCollect,
    clockAt,
    clockFrom,
    quietLog,
} from './helpers/invoice-collection.js';
import { aMailbox } from './helpers/invoice-documents.js';
import { OPERATOR, REASON, writeOffsOver } from './helpers/invoice-write-offs.js';
import { collectionReported, reversalReported, succeeded } from './helpers/money-events.js';
import { MAIN_ACCOUNT, signedCallback } from './helpers/payments.js';

/** 10:00 in Berlin on 20 March. */
const WRITTEN_OFF_AT = new Date('2026-03-20T09:00:00.000Z');

/** Delivers what the gateway reports about money to the callback route. */
const delivering = (installation) => (event) =>
    installation.callbacks.handle(MAIN_ACCOUNT, signedCallback(event));

/** `amount` of `invoice` written off on 20 March, as an entry of the store. */
const writtenOff = ({ payments }, invoice, amount) =>
    payments.recordWriteOffEntry({
        kind: 'WRITE_OFF',
        invoiceId: invoice.id,
        amount,
        day: '2026-03-20',
        reason: 'Insolvency proceedings opened.',
        occasion: null,
        joinId: null,
        settlementId: null,
        recordedBy: 'operator:anna',
        recordedAt: WRITTEN_OFF_AT,
    });

/** What the subscriber was told of `kind`, as the notices the mail carried. */
const toldOf = ({ mail }, kind) =>
    mail.told.filter((each) => each.notice.kind === kind).map((each) => each.notice);

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('what stands written off of an invoice', () => {
    clockFrom(FIRST_RUN);

    test('is left out of what a reversal tells the subscriber is owed again', async () => {
        quietLog();
        const installation = await anInvoiceToCollect();
        const { invoice, gateway, collections } = installation;
        gateway.answers.push(succeeded(invoice, 'pi_1', 20));
        await installation.collect(FIRST_RUN);
        const [paid] = collections.attempts;
        const rest = (toCents(invoice.totalGross) - 2000) / 100;
        await writtenOff(installation, invoice, rest);

        await delivering(installation)(
            reversalReported('evt_r1', paid.attemptKey, {
                reversalRef: 'du_1',
                paymentRef: 'pi_1',
                withdrawnCents: 2000,
            }),
        );
        await installation.collect(clockAt(after(WRITTEN_OFF_AT, { days: 1 })));

        assert.deepEqual(
            toldOf(installation, 'collection-reversed').map((notice) => notice.owed),
            [20],
        );
    });

    test('in full leaves a failure of its collection to nobody, and plans no other attempt', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('sepa_debit');
        const { invoice, gateway, collections } = installation;
        gateway.answers.push({ status: 'pending', paymentRef: 'pi_debit' });
        await installation.collect(clockAt(new Date('2026-02-15T05:00:00.000Z')));
        const [attempt] = collections.attempts;
        await delivering(installation)(
            collectionReported('evt_f1', attempt.attemptKey, {
                status: 'failed',
                paymentRef: 'pi_debit',
                reason: 'insufficient-funds',
                gatewayCode: 'insufficient_funds',
            }),
        );
        await writtenOff(installation, invoice, invoice.totalGross);

        await installation.collect(clockAt(new Date('2026-02-15T05:15:00.000Z')));

        assert.deepEqual(toldOf(installation, 'collection-failed'), []);
        assert.deepEqual(
            collections.attempts.map((each) => [each.status, each.followedUpAt !== null]),
            [['FAILED', true]],
        );
    });

    /** `t1` paying by card, its February invoice issued and not handed to the mail yet. */
    async function anInvoiceNotSentYet() {
        const installation = aCollectingInstallation();
        await installation.aPayingSubscriber('t1', 'card');
        await installation.run(ISSUED);
        const [invoice] = installation.store.invoices;
        return { ...installation, invoice };
    }

    const NOTHING_STARTED = {
        paymentMethod: true,
        collected: 0,
        pending: 0,
        failed: 0,
        announced: 0,
        onTheirWay: 0,
        payableOnPage: 0,
        refused: 0,
        waiting: 0,
        notSentYet: 0,
    };

    test('in full is nothing the tenant paying now waits for', async () => {
        quietLog();
        const installation = await anInvoiceNotSentYet();
        await writtenOff(installation, installation.invoice, installation.invoice.totalGross);

        const started = await installation.collection.payNow('t1', clockAt(WRITTEN_OFF_AT));

        assert.deepEqual(started, NOTHING_STARTED);
    });

    test('in all but a cent leaves the cent for the tenant paying now to wait for', async () => {
        quietLog();
        const installation = await anInvoiceNotSentYet();
        const { invoice } = installation;
        await writtenOff(installation, invoice, (toCents(invoice.totalGross) - 1) / 100);

        const started = await installation.collection.payNow('t1', clockAt(WRITTEN_OFF_AT));

        assert.deepEqual(started, { ...NOTHING_STARTED, notSentYet: 1 });
    });

    test('in full lifts the reason its invoice holds the tenant back for', async () => {
        quietLog();
        const holds = new FakeTenantAccessHoldRepository();
        const installation = aCollectingInstallation({ holds });
        const { subscriber } = await installation.aPayingSubscriber('t1', 'card');
        const invoice = await installation.anInvoiceMailed(subscriber.id, ISSUED);
        installation.gateway.answers.push({
            status: 'failed',
            reason: 'payment-method-unusable',
            gatewayCode: 'stolen_card',
        });
        await installation.collect(FIRST_RUN);
        const dueDay = new Date('2026-02-14T23:00:00.000Z');
        await installation.overdue.holdBackDue(clockAt(dueDay));
        const access = new TenantAccessService(holds, new Reflector());
        assert.equal((await access.accessOf('t1')).state, 'read-only', 'the premise');
        await writtenOff(installation, invoice, invoice.totalGross);

        const lifted = await installation.overdue.liftSettled(
            invoice.id,
            WRITTEN_OFF_AT,
            'job:platform:subscription-invoices',
        );

        assert.equal(lifted, 1);
        assert.equal((await access.accessOf('t1')).state, 'open');
    });

    test('in part lifts nothing: what is still pursued holds the tenant back', async () => {
        quietLog();
        const holds = new FakeTenantAccessHoldRepository();
        const installation = aCollectingInstallation({ holds });
        const { subscriber } = await installation.aPayingSubscriber('t1', 'card');
        const invoice = await installation.anInvoiceMailed(subscriber.id, ISSUED);
        installation.gateway.answers.push({
            status: 'failed',
            reason: 'payment-method-unusable',
            gatewayCode: 'stolen_card',
        });
        await installation.collect(FIRST_RUN);
        await installation.overdue.holdBackDue(clockAt(new Date('2026-02-14T23:00:00.000Z')));
        await writtenOff(installation, invoice, (toCents(invoice.totalGross) - 1) / 100);

        const lifted = await installation.overdue.liftSettled(
            invoice.id,
            WRITTEN_OFF_AT,
            'job:platform:subscription-invoices',
        );

        assert.equal(lifted, 0);
    });
});

// The write-off as the operator makes it, of an invoice whose subscriber is
// live for no tenant any more.
// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a former customer’s invoice the operator wrote off', () => {
    clockFrom(FIRST_RUN);

    /** All that is still pursued of the invoice written off at `at`, 20 March unless told otherwise. */
    async function writtenOffByTheOperator(installation, at = WRITTEN_OFF_AT) {
        const { invoice, payments } = installation;
        clockAt(at);
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: payments.pursuedBy(invoice.id) },
            OPERATOR,
            at,
        );
    }

    // Before the invoice's due date the platform collects of its own, after it nothing.
    // @requirement SC-PRIC-102 — A reversal is told, with read-only, and its payment method collects nothing again
    for (const [when, left, writtenOffAt] of [
        ['before', '2026-02-02T09:00:00.000Z', '2026-02-03T09:00:00.000Z'],
        ['after', '2026-03-10T09:00:00.000Z', '2026-03-20T09:00:00.000Z'],
    ]) {
        test(`is owed only for the part its payment’s reversal opened ${when} the due date, which no run collects with the reversed card`, async () => {
            quietLog();
            const installation = await anInvoiceToCollect('card');
            const { invoice, gateway, collections, payments, subscriberRepository } = installation;
            gateway.answers.push(succeeded(invoice, 'pi_1', 20));
            await installation.collect(FIRST_RUN);
            await subscriberRepository.unlinkTenant('t1', new Date(left));
            const at = new Date(writtenOffAt);
            await writtenOffByTheOperator(installation, at);
            await delivering(installation)(
                reversalReported('evt_r1', collections.attempts[0].attemptKey, {
                    reversalRef: 'du_1',
                    paymentRef: 'pi_1',
                    withdrawnCents: 2000,
                }),
            );

            for (const days of [1, 2, 30]) {
                await installation.collect(clockAt(after(at, { days })));
            }

            assert.deepEqual(
                [payments.stillOwes(invoice.id), payments.pursuedBy(invoice.id)],
                [true, 20],
            );
            assert.deepEqual(
                toldOf(installation, 'collection-reversed').map((notice) => notice.owed),
                [20],
            );
            assert.deepEqual(
                collections.attempts.map((each) => each.status),
                ['REVERSED'],
            );
            assert.equal(gateway.collections.length, 1, 'collected with the reversed card');
        });
    }

    // @requirement SC-PRIC-101 — After a failure, nothing is tried past the due date, and read-only is told
    test('still sends the notice of a failure recorded before the write-off, once', async () => {
        quietLog();
        const mail = aMailbox({ tellFailures: 1, tellFailing: 'collection-failed' });
        const installation = await anInvoiceToCollect('card', { mail });
        installation.gateway.answers.push({
            status: 'failed',
            reason: 'payment-method-unusable',
            gatewayCode: 'stolen_card',
        });
        await installation.collect(FIRST_RUN);
        assert.ok(installation.collections.attempts[0].followedUpAt, 'the premise: recorded');
        assert.deepEqual(mail.told, [], 'the premise: not delivered');
        await installation.subscriberRepository.unlinkTenant(
            't1',
            new Date('2026-03-10T09:00:00.000Z'),
        );
        await writtenOffByTheOperator(installation);

        for (const minutes of [15, 30]) {
            await installation.collect(clockAt(after(WRITTEN_OFF_AT, { minutes })));
        }

        assert.deepEqual(
            mail.told.map((each) => [each.notice.kind, each.notice.invoiceNumber]),
            [['collection-failed', installation.invoice.number]],
        );
    });
});
