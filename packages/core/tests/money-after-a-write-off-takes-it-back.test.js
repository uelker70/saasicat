// Money the gateway brings for an invoice after it was written off settles the
// invoice as far as it owes, and what it brings beyond what is still pursued
// takes the write-off back by an entry of its own, up to what stands written
// off (`SC-PRIC-125`): it never becomes a credit while something stands
// written off, and nothing is pursued below nothing. Once that entry is
// written, every reading of the invoice holds the state — the standing the
// record and the tenant's list show, the account, the claims that keep a
// subscriber's data, the write-off's own rule.
//
// The invoice is R-1 over 59.00, due on 2026-12-01; every day is Berlin's. The
// rows are those of the write-off's matrix where money arrives after it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    INVOICE_ERROR_CODES,
    invoiceStandingsOf,
    invoiceWriteOffRefusal,
    stillPursuedOf,
    subscriberClaimsOf,
    takenBackByMoney,
    tenantAccountOf,
} from '../dist/index.js';

const CLOCK = { today: '2026-12-29', timeZone: 'Europe/Berlin' };

const INVOICE = {
    id: '1',
    number: 'R-1',
    totalGross: 59,
    dueDate: '2026-12-01',
    correction: null,
    currency: 'EUR',
};

function settlement(kind, amount, at, paymentId = 'pay-1') {
    return { invoiceId: '1', kind, amount, recordedAt: new Date(at), payment: { id: paymentId } };
}

const writtenOff = (amount, day) => ({ invoiceId: '1', kind: 'WRITE_OFF', amount, day });
const takenBack = (amount, day) => ({ invoiceId: '1', kind: 'TAKEN_BACK', amount, day });

const PAID_20 = settlement('PAYMENT', 20, '2026-12-01T09:00:00Z');
const REVERSED_20 = settlement('REVERSAL', 20, '2026-12-20T09:00:00Z');
const LATE = '2026-12-28T09:00:00Z';
const LATE_DAY = '2026-12-28';

const ROWS = [
    {
        row: 13,
        what: 'a reversal given back after what it opened was written off as well',
        settlements: [PAID_20, REVERSED_20, settlement('REINSTATEMENT', 20, LATE)],
        writeOffs: [writtenOff(39, '2026-12-10'), writtenOff(20, '2026-12-21')],
        takesBack: 20,
        standing: { kind: 'written-off', on: '2026-12-21', amount: 39 },
    },
    {
        row: 14,
        what: 'a payment of part of it after all of it was written off',
        settlements: [settlement('PAYMENT', 20, LATE)],
        writeOffs: [writtenOff(59, '2026-12-10')],
        takesBack: 20,
        standing: { kind: 'written-off', on: '2026-12-10', amount: 39 },
    },
    {
        // A payment of 70.00 settles the same 59.00 and leaves the rest a
        // credit, which no settlement names: row 16 reads as this one.
        row: 15,
        what: 'a payment of all of it after all of it was written off',
        settlements: [settlement('PAYMENT', 59, LATE)],
        writeOffs: [writtenOff(59, '2026-12-10')],
        takesBack: 59,
        standing: { kind: 'paid', on: LATE_DAY },
    },
    {
        row: 17,
        what: 'a payment beyond what a reversal opened, after the rest was written off',
        settlements: [PAID_20, REVERSED_20, settlement('PAYMENT', 30, LATE, 'pay-2')],
        writeOffs: [writtenOff(39, '2026-12-10')],
        takesBack: 10,
        standing: { kind: 'written-off', on: '2026-12-10', amount: 29 },
    },
];

/** What a settlement takes off what R-1 owes; a reversal adds to it. */
const signed = ({ kind, amount }) => (kind === 'REVERSAL' ? -amount : amount);

/** What R-1 owes after `settlements`, in its currency, counted in cents. */
const owedAfter = (settlements) =>
    (5900 - settlements.reduce((cents, each) => cents + Math.round(signed(each) * 100), 0)) / 100;

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('money after a write-off takes the write-off back', () => {
    for (const { row, what, settlements, writeOffs, takesBack, standing } of ROWS) {
        describe(`row ${row}: ${what}`, () => {
            const owed = owedAfter(settlements);
            const entries = [...writeOffs, takenBack(takesBack, LATE_DAY)];
            const standings = invoiceStandingsOf(
                { invoices: [INVOICE], settlements, credits: [], writeOffs: entries },
                CLOCK,
            );

            test(`takes back ${takesBack}, what the money brought beyond what was pursued`, () => {
                assert.equal(stillPursuedOf(owed, writeOffs), -takesBack);
                assert.equal(takenBackByMoney(owed, writeOffs), takesBack);
            });

            test('is pursued for nothing once taken back, and takes nothing back again', () => {
                assert.equal(stillPursuedOf(owed, entries), 0);
                assert.equal(takenBackByMoney(owed, entries), null);
            });

            test('stands as what is left written off, or paid where nothing is', () => {
                assert.deepEqual(standings[0].standing.payment, standing);
            });

            test('counts in the account as neither owed nor a credit', () => {
                assert.deepEqual(tenantAccountOf(standings, []).balances, []);
            });

            test('keeps no claim on the subscriber', () => {
                const claims = subscriberClaimsOf({
                    uninvoicedCharges: [],
                    invoices: standings,
                    credits: [],
                    refunds: [],
                    payments: [],
                    now: new Date('2026-12-29T12:00:00Z'),
                });
                assert.deepEqual(claims, []);
            });

            test('is written off no further, as an invoice that owes nothing', () => {
                const refusal = invoiceWriteOffRefusal(
                    {
                        invoice: { number: 'R-1', owed, currency: 'EUR' },
                        writeOffs: entries,
                        deletionUnderWay: false,
                        tenantLive: false,
                        collectionUnderWay: false,
                    },
                    0,
                );
                assert.deepEqual(refusal, {
                    code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
                    params: { number: 'R-1' },
                });
            });
        });
    }
});

/**
 * What an invoice of `gross` owes once a payment of `money` arrived: the
 * payment settles what it owes and no more, the rest is a credit of its own.
 */
const owedAfterPaying = (gross, money) =>
    (Math.round(gross * 100) - Math.min(Math.round(money * 100), Math.round(gross * 100))) / 100;

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('what a payment takes back of a write-off, at the cent', () => {
    // [gross, written off, payment, taken back]: of each written-off amount,
    // the payment at what is pursued, a cent below and above it, at the gross
    // and a cent beyond. What goes beyond the gross is a credit and takes
    // nothing more back.
    for (const [gross, written, money, expected] of [
        [59, 0, 58.99, null],
        [59, 0, 59, null],
        [59, 0, 59.01, null],
        [0.01, 0, 0.01, null],
        [0, 0, 0.01, null],
        [59, 0.01, 58.98, null],
        [59, 0.01, 58.99, null],
        [59, 0.01, 59, 0.01],
        [59, 0.01, 59.01, 0.01],
        [59, 58.99, 0.01, null],
        [59, 58.99, 0.02, 0.01],
        [59, 58.99, 59, 58.99],
        [59, 58.99, 59.01, 58.99],
        [59, 59, 0.01, 0.01],
        [59, 59, 58.99, 58.99],
        [59, 59, 59, 59],
        [59, 59, 59.01, 59],
        [0.01, 0.01, 0.01, 0.01],
        [0.01, 0.01, 0.02, 0.01],
    ]) {
        test(`of ${gross} with ${written} written off, a payment of ${money} takes back ${expected}`, () => {
            const entries = written > 0 ? [writtenOff(written, '2026-12-10')] : [];
            assert.equal(takenBackByMoney(owedAfterPaying(gross, money), entries), expected);
        });
    }

    test('takes back no more than stands written off, where the invoice owes less than nothing', () => {
        assert.equal(takenBackByMoney(-0.01, [writtenOff(59, '2026-12-10')]), 59);
    });

    test('takes back only what still stands written off after an earlier taking back', () => {
        const entries = [writtenOff(59, '2026-12-10'), takenBack(20, '2026-12-20')];
        assert.equal(takenBackByMoney(0, entries), 39);
        assert.equal(takenBackByMoney(19, entries), 20);
    });

    test('adds in cents what binary fractions would not', () => {
        const entries = [writtenOff(0.1, '2026-12-10'), writtenOff(0.2, '2026-12-10')];
        assert.equal(takenBackByMoney(0, entries), 0.3);
    });

    test('takes nothing back of an invoice whose total is negative and that nothing is written off of', () => {
        assert.equal(takenBackByMoney(-12, []), null);
    });
});
