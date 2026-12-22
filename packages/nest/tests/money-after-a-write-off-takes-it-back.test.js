// Money the gateway brings for an invoice after it was written off — a payment
// reported late, a reversal it gives back — settles the invoice as far as it
// owes, and what it brings beyond what is still pursued takes the write-off
// back by an entry naming the settlement, up to what stands written off
// (`SC-PRIC-125`). The entry is written on the money's own transaction, so the
// two stand or fall together, and audited once that committed.
//
// Over an installation in memory whose invoices, attempts and payments are kept
// as the persistence contract holds both adapters to keep them; that the entry
// waits for and is waited for by a write-off in the invoice's turn is held
// against PostgreSQL by `a-write-off-beside-another.integration.test.js`.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { toCents } from '@saasicat/core';

import { SubscriberCreditService, SubscriberReconciliationService } from '../dist/billing/index.js';
import {
    COLLECTING_SETTINGS,
    FIRST_RUN,
    after,
    clockAt,
    clockFrom,
    entriesOf,
    quietLog,
} from './helpers/invoice-collection.js';
import {
    OPERATOR,
    REASON,
    WRITTEN_OFF_AT,
    anInvoiceOfAFormerCustomer,
    writeOffsOver,
} from './helpers/invoice-write-offs.js';
import {
    collectionReported,
    refundReported,
    reversalReported,
    succeeded,
} from './helpers/money-events.js';
import { MAIN_ACCOUNT, signedCallback } from './helpers/payments.js';

/** Ten o'clock in Berlin on 28 March, when the money arrives late. */
const LATE = new Date('2026-03-28T09:00:00.000Z');
const LATE_DAY = '2026-03-28';
const TAKEN_BACK = 'SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK';

/** `total` less `paid`, in the currency's units, counted in cents. */
const less = (total, paid) => (toCents(total) - toCents(paid)) / 100;

const failedAs = (paymentRef) => ({
    status: 'failed',
    paymentRef,
    reason: 'insufficient-funds',
    gatewayCode: 'insufficient_funds',
});

/** `invoice` as the subscriber's record lists it: what is still pursued and where it stands. */
async function inTheRecord({ payments, store, subscriberRepository }, invoice) {
    const record = new SubscriberReconciliationService(
        payments,
        store,
        subscriberRepository,
        COLLECTING_SETTINGS,
    );
    const { invoices } = await record.paymentsOf(invoice.subscriberId);
    const listed = invoices.find((each) => each.id === invoice.id);
    return { owed: listed.owed, payment: listed.payment };
}

/** What stands against the invoice, as `[kind, amount, occasion]`. */
async function entriesAgainst({ payments }, invoice) {
    return (await payments.listWriteOffs([invoice.id])).map((each) => [
        each.kind,
        each.amount,
        each.occasion,
    ]);
}

/** Writes off what `invoice` owes now, as the operator is shown it. */
async function writtenOff(installation, invoice, at = WRITTEN_OFF_AT) {
    const shownOwed = (await inTheRecord(installation, invoice)).owed;
    await writeOffsOver(installation).writeOff(
        invoice.id,
        { reason: REASON, shownOwed },
        OPERATOR,
        at,
    );
}

/**
 * `t1`'s February invoice, its card declined while `t1` was live, and all of
 * it written off once `t1` was not.
 */
async function declinedAndWrittenOff() {
    quietLog();
    const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
        at.gateway.answers.push(failedAs('pi_1'));
        await at.collect(FIRST_RUN);
    });
    await writtenOff(installation, installation.invoice);
    return installation;
}

/** The gateway reporting, as `eventId`, that the declined collection brought `amount` after all. */
async function aLateSuccess(installation, amount, eventId = 'evt_late') {
    clockAt(LATE);
    const [declined] = installation.collections.attempts;
    return installation.callbacks.handle(
        MAIN_ACCOUNT,
        signedCallback(
            collectionReported(
                eventId,
                declined.attemptKey,
                succeeded(installation.invoice, 'pi_1', amount),
            ),
        ),
    );
}

/**
 * `t1`'s February invoice, 20 of it paid by card while `t1` was live, the rest
 * written off, the 20 taken back by the bank — and, with `writeOffAgain`,
 * what that opened written off as well.
 */
async function paidReversedAndWrittenOff({ writeOffAgain }) {
    quietLog();
    const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
        at.gateway.answers.push(succeeded(at.invoice, 'pi_1', 20));
        await at.collect(FIRST_RUN);
    });
    await writtenOff(installation, installation.invoice);
    await theReversal(installation, 'evt_r1', 0, new Date('2026-03-20T12:00:00.000Z'));
    if (writeOffAgain) {
        await writtenOff(installation, installation.invoice, new Date('2026-03-21T09:00:00.000Z'));
    }
    return installation;
}

/**
 * The gateway reporting, as `eventId` at `at`, the reversal of the card
 * payment: `withdrawnCents` taken back so far, `reinstatedCents` given back.
 */
async function theWithdrawal(installation, eventId, withdrawnCents, at, reinstatedCents = 0) {
    clockAt(at);
    const [paid] = installation.collections.attempts;
    await installation.callbacks.handle(
        MAIN_ACCOUNT,
        signedCallback(
            reversalReported(eventId, paid.attemptKey, {
                reversalRef: 'du_1',
                paymentRef: 'pi_1',
                withdrawnCents,
                reinstatedCents,
            }),
        ),
    );
}

/** The reversal of the 20, `reinstatedCents` of it given back, as `eventId` at `at`. */
const theReversal = (installation, eventId, reinstatedCents, at = LATE) =>
    theWithdrawal(installation, eventId, 2000, at, reinstatedCents);

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a payment reported after a write-off', () => {
    clockFrom(FIRST_RUN);

    test('of part of it takes back as much, naming its settlement, on the day it arrived', async () => {
        const installation = await declinedAndWrittenOff();
        const { invoice, payments } = installation;

        await aLateSuccess(installation, 20);

        const [, entry] = await payments.listWriteOffs([invoice.id]);
        const [settlement] = await payments.listSettlements([invoice.id]);
        assert.deepEqual(
            [entry.kind, entry.amount, entry.occasion, entry.day, entry.settlementId],
            ['TAKEN_BACK', 20, 'PAID', LATE_DAY, settlement.id],
        );
        assert.deepEqual(await inTheRecord(installation, invoice), {
            owed: 0,
            payment: {
                kind: 'written-off',
                on: '2026-03-20',
                amount: less(invoice.totalGross, 20),
            },
        });
    });

    test('of all of it takes back all of it, and the invoice is paid', async () => {
        const installation = await declinedAndWrittenOff();
        const { invoice } = installation;

        await aLateSuccess(installation, invoice.totalGross);

        assert.deepEqual(await entriesAgainst(installation, invoice), [
            ['WRITE_OFF', invoice.totalGross, null],
            ['TAKEN_BACK', invoice.totalGross, 'PAID'],
        ]);
        assert.deepEqual(await inTheRecord(installation, invoice), {
            owed: 0,
            payment: { kind: 'paid', on: LATE_DAY },
        });
    });

    test('beyond all of it takes back all of it, and only the rest is a credit', async () => {
        const installation = await declinedAndWrittenOff();
        const { invoice, payments } = installation;

        await aLateSuccess(installation, invoice.totalGross + 11);

        assert.deepEqual(await entriesAgainst(installation, invoice), [
            ['WRITE_OFF', invoice.totalGross, null],
            ['TAKEN_BACK', invoice.totalGross, 'PAID'],
        ]);
        const [credit] = await payments.listCredits(invoice.subscriberId);
        assert.equal(credit.open, 11);
    });

    test('is audited once its transaction committed, with the invoice, the amount and the settlement', async () => {
        const installation = await declinedAndWrittenOff();
        const { invoice, payments, audits } = installation;

        await aLateSuccess(installation, 20);

        const [settlement] = await payments.listSettlements([invoice.id]);
        assert.deepEqual(entriesOf(audits, TAKEN_BACK), [
            {
                number: invoice.number,
                amount: 20,
                currency: 'EUR',
                occasion: 'PAID',
                settlementId: settlement.id,
            },
        ]);
    });

    test('whose transaction fails after the taking back is not audited', async () => {
        const installation = await declinedAndWrittenOff();
        const { invoice, collections, audits } = installation;
        collections.failNextRecord = new Error('database unreachable');

        await assert.rejects(aLateSuccess(installation, 20), /database unreachable/);

        assert.deepEqual(await entriesAgainst(installation, invoice), [
            ['WRITE_OFF', invoice.totalGross, null],
        ]);
        assert.deepEqual(entriesOf(audits, TAKEN_BACK), []);
    });

    test('reported twice takes back once, and is audited once', async () => {
        const installation = await declinedAndWrittenOff();
        const { invoice, audits } = installation;

        await aLateSuccess(installation, 20, 'evt_late');
        await aLateSuccess(installation, 20, 'evt_late_again');

        assert.deepEqual(await entriesAgainst(installation, invoice), [
            ['WRITE_OFF', invoice.totalGross, null],
            ['TAKEN_BACK', 20, 'PAID'],
        ]);
        assert.equal(entriesOf(audits, TAKEN_BACK).length, 1);
    });

    test('takes back nothing of an invoice nothing is written off of', async () => {
        quietLog();
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.gateway.answers.push(failedAs('pi_1'));
            await at.collect(FIRST_RUN);
        });

        await aLateSuccess(installation, 20);

        assert.deepEqual(await entriesAgainst(installation, installation.invoice), []);
        assert.deepEqual(entriesOf(installation.audits, TAKEN_BACK), []);
    });

    test('for an invoice cancelled since takes back of the replacement it settles', async () => {
        quietLog();
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.gateway.answers.push(failedAs('pi_1'));
            await at.collect(FIRST_RUN);
            const { replacement } = await at.cancellation.cancel(
                at.invoice.id,
                { reason: 'The billing address was wrong.' },
                OPERATOR,
                new Date('2026-03-05T09:00:00.000Z'),
            );
            at.replacement = replacement;
        });
        const { invoice, replacement } = installation;
        await writtenOff(installation, replacement);

        await aLateSuccess(installation, 20);

        assert.deepEqual(await entriesAgainst(installation, invoice), []);
        assert.deepEqual(await entriesAgainst(installation, replacement), [
            ['WRITE_OFF', replacement.totalGross, null],
            ['TAKEN_BACK', 20, 'PAID'],
        ]);
    });

    test('whose taking back cannot be written leaves the payment unrecorded, so the gateway reports it again', async () => {
        const installation = await declinedAndWrittenOff();
        const { invoice, payments } = installation;
        const recordWriteOffEntry = payments.recordWriteOffEntry.bind(payments);
        payments.recordWriteOffEntry = async () => {
            throw new Error('database unreachable');
        };

        await assert.rejects(aLateSuccess(installation, 20), /database unreachable/);
        payments.recordWriteOffEntry = recordWriteOffEntry;

        assert.deepEqual(await payments.listPaymentsByInvoice(invoice.id), []);
        assert.deepEqual(await entriesAgainst(installation, invoice), [
            ['WRITE_OFF', invoice.totalGross, null],
        ]);
        await aLateSuccess(installation, 20);
        assert.equal((await payments.listPaymentsByInvoice(invoice.id)).length, 1);
        assert.equal((await entriesAgainst(installation, invoice)).length, 2);
    });
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a reversal the gateway gives back after a write-off', () => {
    clockFrom(FIRST_RUN);

    test('takes nothing back where what it opened is still owed', async () => {
        const installation = await paidReversedAndWrittenOff({ writeOffAgain: false });
        const { invoice } = installation;

        await theReversal(installation, 'evt_r2', 2000);

        assert.deepEqual(await entriesAgainst(installation, invoice), [
            ['WRITE_OFF', less(invoice.totalGross, 20), null],
        ]);
        assert.deepEqual(await inTheRecord(installation, invoice), {
            owed: 0,
            payment: {
                kind: 'written-off',
                on: '2026-03-20',
                amount: less(invoice.totalGross, 20),
            },
        });
    });

    test('takes back what it brings where that was written off too, naming its settlement', async () => {
        const installation = await paidReversedAndWrittenOff({ writeOffAgain: true });
        const { invoice, payments } = installation;

        await theReversal(installation, 'evt_r2', 2000);

        const reinstated = (await payments.listSettlements([invoice.id])).find(
            (each) => each.kind === 'REINSTATEMENT',
        );
        const taken = (await payments.listWriteOffs([invoice.id])).at(-1);
        assert.deepEqual(
            [taken.kind, taken.amount, taken.occasion, taken.settlementId],
            ['TAKEN_BACK', 20, 'PAID', reinstated.id],
        );
        assert.deepEqual(await inTheRecord(installation, invoice), {
            owed: 0,
            payment: {
                kind: 'written-off',
                on: '2026-03-21',
                amount: less(invoice.totalGross, 20),
            },
        });
    });

    test('beyond what is still pursued takes back only what goes beyond it', async () => {
        quietLog();
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.gateway.answers.push(succeeded(at.invoice, 'pi_1', 30));
            await at.collect(FIRST_RUN);
        });
        const { invoice } = installation;
        await writtenOff(installation, invoice);
        await theWithdrawal(installation, 'evt_r1', 1000, new Date('2026-03-20T12:00:00.000Z'));
        await writtenOff(installation, invoice, new Date('2026-03-21T09:00:00.000Z'));
        await theWithdrawal(installation, 'evt_r2', 3000, new Date('2026-03-22T09:00:00.000Z'));
        assert.deepEqual(
            [
                (await inTheRecord(installation, invoice)).owed,
                (await entriesAgainst(installation, invoice)).map(([, amount]) => amount),
            ],
            [20, [less(invoice.totalGross, 30), 10]],
            'the premise: 39 written off, 20 still pursued',
        );

        await theWithdrawal(installation, 'evt_r3', 3000, LATE, 3000);

        assert.deepEqual((await entriesAgainst(installation, invoice)).at(-1), [
            'TAKEN_BACK',
            10,
            'PAID',
        ]);
        assert.deepEqual(await inTheRecord(installation, invoice), {
            owed: 0,
            payment: {
                kind: 'written-off',
                on: '2026-03-21',
                amount: less(invoice.totalGross, 30),
            },
        });
    });

    test('in two parts takes back each part once, each naming its own settlement', async () => {
        const installation = await paidReversedAndWrittenOff({ writeOffAgain: true });
        const { invoice, payments } = installation;

        await theReversal(installation, 'evt_r2', 1000);
        await theReversal(installation, 'evt_r3', 2000);

        const taken = (await payments.listWriteOffs([invoice.id])).filter(
            (each) => each.kind === 'TAKEN_BACK',
        );
        const reinstated = (await payments.listSettlements([invoice.id])).filter(
            (each) => each.kind === 'REINSTATEMENT',
        );
        assert.deepEqual(
            taken.map((each) => each.amount),
            [10, 10],
        );
        assert.deepEqual(
            new Set(taken.map((each) => each.settlementId)),
            new Set(reinstated.map((each) => each.id)),
        );
        assert.equal((await inTheRecord(installation, invoice)).owed, 0);
    });

    test('in a part given back after another names its own settlement, not the earlier one', async () => {
        const installation = await paidReversedAndWrittenOff({ writeOffAgain: false });
        const { invoice, payments } = installation;
        await theReversal(installation, 'evt_r2', 1000, new Date('2026-03-24T09:00:00.000Z'));
        await writtenOff(installation, invoice, new Date('2026-03-25T09:00:00.000Z'));

        await theReversal(installation, 'evt_r3', 2000);

        const [earlier, later] = (await payments.listSettlements([invoice.id])).filter(
            (each) => each.kind === 'REINSTATEMENT',
        );
        const taken = (await payments.listWriteOffs([invoice.id])).filter(
            (each) => each.kind === 'TAKEN_BACK',
        );
        assert.notEqual(earlier.id, later.id, 'the premise: two parts given back');
        assert.deepEqual(
            taken.map((each) => [each.amount, each.settlementId]),
            [[10, later.id]],
        );
    });

    test('reported twice takes back once', async () => {
        const installation = await paidReversedAndWrittenOff({ writeOffAgain: true });
        const { invoice, audits } = installation;

        await theReversal(installation, 'evt_r2', 2000);
        await theReversal(installation, 'evt_r3', 2000);

        assert.deepEqual(
            (await entriesAgainst(installation, invoice)).filter(([kind]) => kind === 'TAKEN_BACK'),
            [['TAKEN_BACK', 20, 'PAID']],
        );
        assert.equal(entriesOf(audits, TAKEN_BACK).length, 1);
    });
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a payment that took a write-off back, reversed in turn', () => {
    clockFrom(FIRST_RUN);

    test('opens the invoice again for all of it, which is written off anew', async () => {
        const installation = await declinedAndWrittenOff();
        const { invoice } = installation;
        await aLateSuccess(installation, invoice.totalGross);
        const [declined] = installation.collections.attempts;
        await installation.callbacks.handle(
            MAIN_ACCOUNT,
            signedCallback(
                reversalReported('evt_r1', declined.attemptKey, {
                    reversalRef: 'du_1',
                    paymentRef: 'pi_1',
                    withdrawnCents: toCents(invoice.totalGross),
                }),
            ),
        );

        const reopened = await inTheRecord(installation, invoice);
        assert.deepEqual([reopened.owed, reopened.payment.kind], [invoice.totalGross, 'reversed']);
        await writtenOff(installation, invoice, new Date('2026-03-29T09:00:00Z'));
        assert.deepEqual(await entriesAgainst(installation, invoice), [
            ['WRITE_OFF', invoice.totalGross, null],
            ['TAKEN_BACK', invoice.totalGross, 'PAID'],
            ['WRITE_OFF', invoice.totalGross, null],
        ]);
    });
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a credit of another invoice beside a write-off', () => {
    clockFrom(FIRST_RUN);

    /**
     * `t1`'s February invoice paid with 11 beyond what it owed, which stand as
     * a credit; its March invoice declined, and written off once `t1` was not
     * live any more. `invoice` is the one written off.
     */
    async function aCreditBesideAWriteOff() {
        quietLog();
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.gateway.answers.push(succeeded(at.invoice, 'pi_1', at.invoice.totalGross + 11));
            await at.collect(FIRST_RUN);
            const march = new Date('2026-02-28T23:00:00.000Z');
            const period = { periodStart: march, periodEnd: new Date('2026-03-31T22:00:00.000Z') };
            at.charge(at.contract, 'plan', period);
            const issuedAt = clockAt(after(march, { minutes: 300 }));
            await at.run(issuedAt);
            at.second = at.store.invoices.at(-1);
            at.mailed(at.second.id, issuedAt);
            at.gateway.answers.push(failedAs('pi_2'));
            await at.collect(clockAt(after(issuedAt, { days: 5 })));
        });
        const { invoice: paid, second, payments } = installation;
        assert.notEqual(second.id, paid.id, 'the premise: two invoices');
        await writtenOff(installation, second);
        const [credit] = await payments.listCredits(second.subscriberId);
        assert.equal(credit.open, 11, 'the premise: a credit of the first');
        return { ...installation, paid, invoice: second, credit: credit.credit };
    }

    /** The write-off as it was made: all of the invoice, nothing of it owed. */
    async function standsAsWritten(installation) {
        const { invoice } = installation;
        assert.deepEqual(await entriesAgainst(installation, invoice), [
            ['WRITE_OFF', invoice.totalGross, null],
        ]);
        assert.deepEqual(await inTheRecord(installation, invoice), {
            owed: 0,
            payment: { kind: 'written-off', on: '2026-03-20', amount: invoice.totalGross },
        });
        assert.deepEqual(entriesOf(installation.audits, TAKEN_BACK), []);
    }

    test('is paid out by the operator, and the write-off stands as it was made', async () => {
        const installation = await aCreditBesideAWriteOff();
        const { invoice, payments, credit, store, subscriberRepository } = installation;
        clockAt(LATE);

        await new SubscriberCreditService(
            payments,
            store,
            subscriberRepository,
            COLLECTING_SETTINGS,
        ).payOut(
            invoice.subscriberId,
            credit.id,
            { amount: 11, reference: 'TRF-1', paidOn: LATE_DAY, note: null },
            OPERATOR,
            LATE,
        );

        assert.equal((await payments.listCredits(invoice.subscriberId))[0].open, 0);
        await standsAsWritten(installation);
    });

    test('is refunded in the gateway, more than it was, and the write-off stands as it was made', async () => {
        const installation = await aCreditBesideAWriteOff();
        const { invoice, payments, collections } = installation;
        clockAt(LATE);

        await installation.callbacks.handle(
            MAIN_ACCOUNT,
            signedCallback(
                refundReported('evt_refund', collections.attempts[0].attemptKey, {
                    refundRef: 're_1',
                    paymentRef: 'pi_1',
                    amountCents: 1500,
                }),
            ),
        );

        assert.equal((await payments.listCredits(invoice.subscriberId))[0].open, 0);
        const cases = await payments.listCases({ state: 'open' }, { limit: 10 });
        assert.deepEqual(
            cases.map((each) => [each.kind, each.amount]),
            [['REFUND_UNMATCHED', 4]],
        );
        await standsAsWritten(installation);
    });
});
