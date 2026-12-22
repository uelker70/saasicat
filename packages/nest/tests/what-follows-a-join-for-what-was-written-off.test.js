// What follows a join for an invoice that stood written off. One the join took
// back is collected with the payment method the returning customer brought,
// even one entered before what last opened the invoice was decided, and holds
// the tenant back until it is paid. One the operator kept written off asks
// nothing of the tenant, never tells it why, and is not cancelled; what a
// reversal opens beside it is owed as any reversal's is.
//
// The join is played as its adapter leaves the rows: the subscriber live for
// the returning customer's tenant again, the payment method it brought in use,
// and an entry taking back what stood written off unless the operator kept it.
// What the join itself decides and writes is held by
// `a-join-names-and-keeps-what-is-written-off.test.js` and the persistence
// contract; a late payment after a join that kept the invoice runs through the
// shipped adapters (`a-join-beside-another.js`).
//
// Over an installation in memory whose invoices, attempts and payments are kept
// as the persistence contract holds both adapters to keep them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { INVOICE_ERROR_CODES, toCents } from '@saasicat/core';

import { TenantInvoiceService } from '../dist/billing/index.js';
import { FakeTenantAccessHoldRepository } from '../dist/testing/index.js';
import {
    COLLECTING_SETTINGS,
    FIRST_RUN,
    ISSUED,
    aCollectingInstallation,
    after,
    anInvoiceToCollect,
    clockAt,
    clockFrom,
    paymentMethodOf,
    quietLog,
} from './helpers/invoice-collection.js';
import { OPERATOR, REASON, WRITTEN_OFF_AT, writeOffsOver } from './helpers/invoice-write-offs.js';
import { aMailbox } from './helpers/invoice-documents.js';
import { collectionReported, reversalReported, succeeded } from './helpers/money-events.js';
import { MAIN_ACCOUNT, signedCallback } from './helpers/payments.js';

/** When `t1`'s tenant was deleted. */
const LEFT = new Date('2026-03-10T09:00:00.000Z');

/** When the returning customer signed up again and entered a payment method. */
const SIGNED_UP = new Date('2026-03-12T10:00:00.000Z');

/** When the bank took back what the card paid, and the run after it. */
const REVERSED_AT = new Date('2026-03-15T08:00:00.000Z');
const FOLLOWED_UP = after(REVERSED_AT, { minutes: 15 });

/** When the operator joined the returning customer into the earlier subscriber, and the run after it. */
const JOINED_AT = new Date('2026-03-22T09:00:00.000Z');
const RUN_AFTER = after(JOINED_AT, { minutes: 15 });

/** Why the operator keeps an invoice written off at the join. */
const KEPT_BECAUSE = 'Discharge of residual debt granted, AG Köln, 12 IN 345/27.';

const CANCELLATION = { reason: 'The billing address was wrong.' };

/** `total` less `paid`, in the currency's units, counted in cents. */
const less = (total, paid) => (toCents(total) - toCents(paid)) / 100;

/** The coded answer an operator reads, as its status and code; fails where it was not refused. */
async function refusalOf(attempt) {
    try {
        await attempt;
    } catch (error) {
        return [error.getStatus?.(), error.getResponse?.()?.code];
    }
    throw new Error('it was not refused');
}

/** The payment methods the gateway was asked to collect with, in turn. */
const collectedWith = ({ gateway }) => gateway.collections.map((each) => each.paymentMethodRef);

const toldOf = ({ mail }, kind) =>
    mail.told.filter((each) => each.notice.kind === kind).map((each) => each.notice);

/** The bank taking back `cents` of what the card collected first, as the gateway reports it. */
async function reversed(installation, cents) {
    quietLog();
    const [paid] = installation.collections.attempts;
    await installation.callbacks.handle(
        MAIN_ACCOUNT,
        signedCallback(
            reversalReported(`evt_r${cents}`, paid.attemptKey, {
                reversalRef: `du_${cents}`,
                paymentRef: 'pi_1',
                withdrawnCents: cents,
            }),
        ),
    );
}

/**
 * `t1`'s February invoice, paid by card while `t1` was live, its tenant
 * deleted since; the payment reversed after that and the reversal decided
 * on, and the invoice written off for all it owes. `holds` is where an unpaid
 * invoice holds its tenant back.
 */
async function aReversedInvoiceWrittenOff({ holds = null } = {}) {
    const installation = await anInvoiceToCollect('card', { holds });
    await installation.collect(FIRST_RUN);
    await installation.subscriberRepository.unlinkTenant('t1', LEFT);
    clockAt(REVERSED_AT);
    await reversed(installation, toCents(installation.invoice.totalGross));
    await installation.collect(clockAt(FOLLOWED_UP));
    clockAt(WRITTEN_OFF_AT);
    await writeOffsOver(installation).writeOff(
        installation.invoice.id,
        { reason: REASON, shownOwed: installation.invoice.totalGross },
        OPERATOR,
        WRITTEN_OFF_AT,
    );
    return installation;
}

/**
 * The join of the returning customer into `installation`'s subscriber at
 * `at`, as the adapter leaves it: the subscriber live for `t2`, the payment
 * method of `type` it brought in use, entered when it signed up again
 * (`confirmedAt`), and what stands written off of the invoice taken back
 * unless the operator `keep`s it.
 */
async function joined(
    installation,
    { type = 'card', at = JOINED_AT, confirmedAt = SIGNED_UP, keep = false } = {},
) {
    const { invoice, subscriber, payments, paymentMethods, subscriberRepository } = installation;
    clockAt(at);
    subscriberRepository.linkTenant(subscriber.id, 't2', at);
    await paymentMethods.recordConfirmed(
        paymentMethodOf(subscriber.id, type, {
            customerRef: 'cus_returning',
            paymentMethodRef: `pm_${type}_returning`,
            confirmedAt,
        }),
    );
    if (keep) return;
    const writtenOff = (await payments.listWriteOffs([invoice.id])).reduce(
        (sum, entry) => sum + toCents(entry.amount),
        0,
    );
    await payments.recordWriteOffEntry({
        invoiceId: invoice.id,
        kind: 'TAKEN_BACK',
        reason: null,
        occasion: 'JOINED',
        joinId: 'join-1',
        settlementId: null,
        amount: writtenOff / 100,
        day: '2026-03-22',
        recordedBy: OPERATOR,
        recordedAt: at,
    });
}

/** The tenant's list and account, as `t2` reads them. */
function tenantsOf({ subscriberRepository, store, payments }) {
    return new TenantInvoiceService(
        subscriberRepository,
        store,
        null,
        payments,
        null,
        null,
        COLLECTING_SETTINGS,
    );
}

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('an invoice a join took back', () => {
    clockFrom(FIRST_RUN);

    test('is collected by card in the next run with the payment method the customer brought, though entered before the reversal was decided', async () => {
        const installation = await aReversedInvoiceWrittenOff();
        await joined(installation);

        await installation.collect(clockAt(RUN_AFTER));

        assert.deepEqual(collectedWith(installation), [
            `pm_card_${installation.subscriber.id}`,
            'pm_card_returning',
        ]);
        assert.equal(installation.payments.stillOwes(installation.invoice.id), false);
    });

    test('is announced as a direct debit and collected on the day the announcement names', async () => {
        const installation = await aReversedInvoiceWrittenOff();
        await joined(installation, { type: 'sepa_debit' });

        await installation.collect(clockAt(RUN_AFTER));
        const announced = toldOf(installation, 'collection-announced');
        await installation.collect(clockAt(new Date('2026-04-05T07:15:00.000Z')));

        assert.deepEqual(
            announced.map((each) => [each.subscriberId, each.amount, each.collectOn]),
            [[installation.subscriber.id, installation.invoice.totalGross, '2026-04-05']],
        );
        assert.deepEqual(collectedWith(installation), [
            `pm_card_${installation.subscriber.id}`,
            'pm_sepa_debit_returning',
        ]);
    });

    test('holds the tenant back from the next run until it is paid, and lets it go once it is', async () => {
        const holds = new FakeTenantAccessHoldRepository();
        const installation = await aReversedInvoiceWrittenOff({ holds });
        await joined(installation);

        await installation.overdue.holdBackDue(JOINED_AT);
        const heldBefore = (await holds.listOpen('t2')).length;
        await installation.collect(clockAt(RUN_AFTER));

        assert.deepEqual([heldBefore, (await holds.listOpen('t2')).length], [1, 0]);
    });

    test('is collected where it was issued without a payment method and the one the customer brought is older than the invoice', async () => {
        const installation = aCollectingInstallation();
        const subscriber = await installation.aSubscriber('t1', {
            invoiceEmail: 'billing@t1.example',
        });
        const contract = await installation.aContract(subscriber);
        installation.charge(contract, 'plan');
        installation.charge(contract, 'discount');
        const invoice = await installation.anInvoiceMailed(subscriber.id, ISSUED);
        await installation.collect(FIRST_RUN);
        await installation.subscriberRepository.unlinkTenant('t1', LEFT);
        clockAt(WRITTEN_OFF_AT);
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );
        await joined(
            { ...installation, invoice, subscriber },
            { confirmedAt: new Date('2026-01-15T09:00:00.000Z') },
        );

        await installation.collect(clockAt(RUN_AFTER));

        assert.deepEqual(collectedWith(installation), ['pm_card_returning']);
        assert.equal(installation.payments.stillOwes(invoice.id), false);
    });

    test('is not collected of its own where the reversal was decided at the moment of the join or after it', async () => {
        quietLog();
        const installation = await anInvoiceToCollect('card');
        await installation.collect(FIRST_RUN);
        await installation.subscriberRepository.unlinkTenant('t1', LEFT);
        clockAt(REVERSED_AT);
        await reversed(installation, toCents(installation.invoice.totalGross));
        clockAt(WRITTEN_OFF_AT);
        await writeOffsOver(installation).writeOff(
            installation.invoice.id,
            { reason: REASON, shownOwed: installation.invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );
        // The reversal is decided on in the run of the join's moment, which
        // tells the customer what follows; that decision stands.
        await joined(installation, { at: RUN_AFTER });
        await installation.collect(RUN_AFTER);

        await installation.collect(clockAt(after(RUN_AFTER, { minutes: 15 })));

        assert.deepEqual(collectedWith(installation), [`pm_card_${installation.subscriber.id}`]);
    });

    // @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
    test('is not written off again while the tenant is live', async () => {
        const installation = await aReversedInvoiceWrittenOff();
        await joined(installation);

        assert.deepEqual(
            await refusalOf(
                writeOffsOver(installation).writeOff(
                    installation.invoice.id,
                    { reason: REASON, shownOwed: installation.invoice.totalGross },
                    OPERATOR,
                    RUN_AFTER,
                ),
            ),
            [409, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE],
        );
    });

    test('is cancelled as any open invoice is', async () => {
        const installation = await aReversedInvoiceWrittenOff();
        installation.mailed(installation.invoice.id, FIRST_RUN);
        await joined(installation);

        const cancelled = await installation.cancellation.cancel(
            installation.invoice.id,
            CANCELLATION,
            OPERATOR,
            RUN_AFTER,
        );

        assert.equal(cancelled.cancellationInvoice.subscriberId, installation.subscriber.id);
    });
});

// A direct debit is announced only once the subscriber heard of a failure
// before it. One followed up while its invoice stood written off is told to
// nobody, and there is nothing to wait for once the join takes it back.
// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
// @requirement SC-PRIC-128 — A subscriber pays what is open now, except what a page can still pay
describe('an invoice a join took back whose direct debit failed before it was written off', () => {
    /** The day the invoice announced, and the bank's answer once the tenant is gone. */
    const COLLECTED = new Date('2026-02-15T05:00:00.000Z');
    const FAILED_AT = new Date('2026-03-15T08:00:00.000Z');
    clockFrom(COLLECTED);

    /**
     * `t1`'s February invoice collected by direct debit, its tenant deleted
     * since and the debit returned unpaid after that; `mail` is what carries
     * the notices.
     */
    async function aFailedDebitOfAFormerCustomer(mail = aMailbox()) {
        quietLog();
        const installation = await anInvoiceToCollect('sepa_debit', { mail });
        installation.gateway.answers.push({ status: 'pending', paymentRef: 'pi_1' });
        await installation.collect(COLLECTED);
        await installation.subscriberRepository.unlinkTenant('t1', LEFT);
        clockAt(FAILED_AT);
        await installation.callbacks.handle(
            MAIN_ACCOUNT,
            signedCallback(
                collectionReported('evt_f1', installation.collections.attempts[0].attemptKey, {
                    status: 'failed',
                    paymentRef: 'pi_1',
                    reason: 'payment-method-unusable',
                    gatewayCode: 'debit_not_authorized',
                }),
            ),
        );
        return installation;
    }

    /** All the invoice owes written off by the operator. */
    async function writtenOff(installation) {
        const { invoice } = installation;
        clockAt(WRITTEN_OFF_AT);
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );
    }

    const kindsTold = ({ mail }) => mail.told.map((each) => each.notice.kind);

    /** That debit failed, its invoice written off, and the run after it, which tells nobody. */
    async function followedUpWrittenOff() {
        const installation = await aFailedDebitOfAFormerCustomer();
        await writtenOff(installation);
        await installation.collect(clockAt(after(WRITTEN_OFF_AT, { minutes: 15 })));
        assert.notEqual(installation.collections.attempts[0].followedUpAt, null, 'the premise');
        assert.deepEqual(kindsTold(installation), [], 'the premise');
        return installation;
    }

    test('is announced by the next run and collected on the day the announcement names', async () => {
        const installation = await followedUpWrittenOff();
        await joined(installation, { type: 'sepa_debit' });

        await installation.collect(clockAt(RUN_AFTER));
        const told = kindsTold(installation);
        await installation.collect(clockAt(new Date('2026-04-05T07:15:00.000Z')));

        assert.deepEqual(told, ['collection-announced']);
        assert.deepEqual(collectedWith(installation), [
            `pm_sepa_debit_${installation.subscriber.id}`,
            'pm_sepa_debit_returning',
        ]);
        assert.equal(installation.payments.stillOwes(installation.invoice.id), false);
    });

    test('is announced at once where the tenant pays now', async () => {
        const installation = await followedUpWrittenOff();
        await joined(installation, { type: 'sepa_debit' });

        const started = await installation.collection.payNow('t2', clockAt(RUN_AFTER));

        assert.deepEqual([started.announced, started.waiting], [1, 0]);
        assert.deepEqual(kindsTold(installation), ['collection-announced']);
    });

    test('waits for the failure no run followed up yet, and is announced after the subscriber heard of it', async () => {
        const installation = await aFailedDebitOfAFormerCustomer();
        await writtenOff(installation);
        await joined(installation, { type: 'sepa_debit' });

        const started = await installation.collection.payNow('t2', clockAt(RUN_AFTER));
        const toldBefore = kindsTold(installation);
        await installation.collect(clockAt(after(RUN_AFTER, { minutes: 15 })));

        assert.deepEqual([started.announced, started.waiting], [0, 1]);
        assert.deepEqual(toldBefore, []);
        assert.deepEqual(kindsTold(installation), ['collection-failed', 'collection-announced']);
    });

    test('waits for the notice of the failure that is recorded and not delivered yet', async () => {
        let refuses = true;
        const mail = aMailbox({
            tellRefuses: (notice) => refuses && notice.kind === 'collection-failed',
        });
        const installation = await aFailedDebitOfAFormerCustomer(mail);
        await installation.collect(clockAt(after(FAILED_AT, { minutes: 15 })));
        assert.notEqual(installation.collections.attempts[0].followedUpAt, null, 'the premise');
        await writtenOff(installation);
        await joined(installation, { type: 'sepa_debit' });

        await installation.collect(clockAt(RUN_AFTER));
        const toldBefore = kindsTold(installation);
        refuses = false;
        await installation.collect(clockAt(after(RUN_AFTER, { minutes: 15 })));

        assert.deepEqual(toldBefore, []);
        assert.deepEqual(kindsTold(installation), ['collection-failed', 'collection-announced']);
    });
});

// The rule for an invoice never written off is as it was: a payment method
// entered before the invoice's last reversal was decided does not start the
// payment again, and the customer pays it now (`SC-PRIC-127`).
// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('an old invoice of the earlier subscriber, never written off', () => {
    clockFrom(FIRST_RUN);

    test('is not collected of its own with the payment method the customer brought, entered before the reversal was decided', async () => {
        const installation = await anInvoiceToCollect('card');
        await installation.collect(FIRST_RUN);
        await installation.subscriberRepository.unlinkTenant('t1', LEFT);
        clockAt(REVERSED_AT);
        await reversed(installation, toCents(installation.invoice.totalGross));
        await installation.collect(clockAt(FOLLOWED_UP));
        await joined(installation, { keep: true });

        await installation.collect(clockAt(RUN_AFTER));

        assert.deepEqual(collectedWith(installation), [`pm_card_${installation.subscriber.id}`]);
    });
});

// @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('an invoice a join kept written off', () => {
    clockFrom(FIRST_RUN);

    test('asks nothing of the tenant: no run collects it, paying now starts nothing, and nothing holds the tenant back', async () => {
        const holds = new FakeTenantAccessHoldRepository();
        const installation = await aReversedInvoiceWrittenOff({ holds });
        await joined(installation, { keep: true });

        await installation.collect(clockAt(RUN_AFTER));
        await installation.overdue.holdBackDue(RUN_AFTER);
        const started = await installation.collection.payNow('t2', RUN_AFTER);

        assert.deepEqual(collectedWith(installation), [`pm_card_${installation.subscriber.id}`]);
        assert.deepEqual(
            [started.collected, started.pending, started.announced, started.waiting],
            [0, 0, 0, 0],
        );
        assert.deepEqual(await holds.listOpen('t2'), []);
    });

    test('is not cancelled', async () => {
        const installation = await aReversedInvoiceWrittenOff();
        installation.mailed(installation.invoice.id, FIRST_RUN);
        await joined(installation, { keep: true });

        assert.deepEqual(
            await refusalOf(
                installation.cancellation.cancel(
                    installation.invoice.id,
                    CANCELLATION,
                    OPERATOR,
                    RUN_AFTER,
                ),
            ),
            [409, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF],
        );
    });

    // @requirement SC-ADM-067 — An invoice in the record names its replacement and says where its payment stands
    // @requirement SC-UI-024 — A tenant's invoice list says what each invoice stands for
    test('reaches the tenant as one with nothing to pay, and no answer to it names the amount, the day or why', async () => {
        const installation = await aReversedInvoiceWrittenOff();
        await joined(installation, { keep: true });
        const tenants = tenantsOf(installation);

        const page = await tenants.page('t2');
        const account = await tenants.accountOf('t2');
        const started = await installation.collection.payNow('t2', RUN_AFTER);

        const listed = page.invoices.find((each) => each.id === installation.invoice.id);
        assert.deepEqual([listed.payment, account.balances], [{ kind: 'nothing-to-pay' }, []]);
        assert.equal(await tenants.hasOpenInvoice('t2'), false);
        const answered = JSON.stringify([page, account, started]);
        for (const kept of [REASON, KEPT_BECAUSE, '2026-03-20', 'written', 'WRITE_OFF']) {
            assert.ok(!answered.includes(kept), `the tenant reads ${kept}: ${answered}`);
        }
    });
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('what a reversal opens beside what a join kept written off', () => {
    clockFrom(FIRST_RUN);

    /**
     * 20 of `t1`'s February invoice paid by card while `t1` was live, the
     * rest written off once it was not and kept so at the join, and the 20
     * reversed after the join and decided on.
     */
    async function theTwentyReversedAfterAKeepingJoin(holds) {
        const installation = await anInvoiceToCollect('card', { holds });
        installation.gateway.answers.push(succeeded(installation.invoice, 'pi_1', 20));
        await installation.collect(FIRST_RUN);
        await installation.subscriberRepository.unlinkTenant('t1', LEFT);
        clockAt(WRITTEN_OFF_AT);
        await writeOffsOver(installation).writeOff(
            installation.invoice.id,
            { reason: REASON, shownOwed: less(installation.invoice.totalGross, 20) },
            OPERATOR,
            WRITTEN_OFF_AT,
        );
        await joined(installation, { keep: true });
        clockAt(new Date('2026-03-25T08:00:00.000Z'));
        await reversed(installation, 2000);
        await installation.collect(clockAt(new Date('2026-03-25T08:15:00.000Z')));
        return installation;
    }

    test('is owed and holds the tenant back, is not written off while it is live, and is collected with a payment method entered after', async () => {
        const holds = new FakeTenantAccessHoldRepository();
        const installation = await theTwentyReversedAfterAKeepingJoin(holds);
        const { invoice, payments, paymentMethods, subscriber } = installation;

        const owed = payments.pursuedBy(invoice.id);
        await installation.overdue.holdBackDue(new Date('2026-03-25T08:20:00.000Z'));
        const heldBefore = (await holds.listOpen('t2')).length;
        const writtenOff = await refusalOf(
            writeOffsOver(installation).writeOff(
                invoice.id,
                { reason: REASON, shownOwed: 20 },
                OPERATOR,
                new Date('2026-03-25T08:30:00.000Z'),
            ),
        );
        clockAt(new Date('2026-03-26T10:00:00.000Z'));
        await paymentMethods.recordConfirmed(
            paymentMethodOf(subscriber.id, 'card', {
                customerRef: 'cus_returning',
                paymentMethodRef: 'pm_card_entered_again',
                confirmedAt: new Date('2026-03-26T10:00:00.000Z'),
            }),
        );
        await installation.collect(clockAt(new Date('2026-03-26T10:15:00.000Z')));

        assert.deepEqual(
            [owed, heldBefore, writtenOff],
            [20, 1, [409, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE]],
        );
        assert.deepEqual(installation.gateway.collections.at(-1), {
            ...installation.gateway.collections.at(-1),
            paymentMethodRef: 'pm_card_entered_again',
            amountCents: 2000,
        });
        assert.deepEqual(
            [payments.stillOwes(invoice.id), (await holds.listOpen('t2')).length],
            [false, 0],
        );
        assert.deepEqual(
            (await payments.listWriteOffs([invoice.id])).map((each) => [each.kind, each.amount]),
            [['WRITE_OFF', less(invoice.totalGross, 20)]],
        );
    });
});
