// Money the gateway brings for an invoice after it was written off settles the
// invoice as far as it owes; what it brings beyond that is meant to take the
// write-off back by an entry of its own (`SC-PRIC-125`). Until such an entry
// is written, what the invoice is pursued for stands below nothing: it owes
// less after its settlements than stands written off of it. Every reading of
// an invoice holds that state — the standing the record and the tenant's list
// show, the account, the claims that keep a subscriber's data, the write-off's
// own rule — and none of them counts it as owed, as a credit or as an error.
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

const PAID_20 = settlement('PAYMENT', 20, '2026-12-01T09:00:00Z');
const REVERSED_20 = settlement('REVERSAL', 20, '2026-12-20T09:00:00Z');
const LATE = '2026-12-28T09:00:00Z';

const ROWS = [
    {
        row: 13,
        what: 'a reversal given back after what it opened was written off as well',
        settlements: [PAID_20, REVERSED_20, settlement('REINSTATEMENT', 20, LATE)],
        writeOffs: [writtenOff(39, '2026-12-10'), writtenOff(20, '2026-12-21')],
        pursued: -20,
        standing: { kind: 'written-off', on: '2026-12-21', amount: 59 },
    },
    {
        row: 14,
        what: 'a payment of part of it after all of it was written off',
        settlements: [settlement('PAYMENT', 20, LATE)],
        writeOffs: [writtenOff(59, '2026-12-10')],
        pursued: -20,
        standing: { kind: 'written-off', on: '2026-12-10', amount: 59 },
    },
    {
        // A payment of 70.00 settles the same 59.00 and leaves the rest a
        // credit, which no settlement names: row 16 reads as this one.
        row: 15,
        what: 'a payment of all of it after all of it was written off',
        settlements: [settlement('PAYMENT', 59, LATE)],
        writeOffs: [writtenOff(59, '2026-12-10')],
        pursued: -59,
        standing: { kind: 'written-off', on: '2026-12-10', amount: 59 },
    },
    {
        row: 17,
        what: 'a payment beyond what a reversal opened, after the rest was written off',
        settlements: [PAID_20, REVERSED_20, settlement('PAYMENT', 30, LATE, 'pay-2')],
        writeOffs: [writtenOff(39, '2026-12-10')],
        pursued: -10,
        standing: { kind: 'written-off', on: '2026-12-10', amount: 39 },
    },
];

/** What a settlement takes off what R-1 owes; a reversal adds to it. */
const signed = ({ kind, amount }) => (kind === 'REVERSAL' ? -amount : amount);

/** What R-1 owes after `settlements`, in its currency, counted in cents. */
const owedAfter = (settlements) =>
    (5900 - settlements.reduce((cents, each) => cents + Math.round(signed(each) * 100), 0)) / 100;

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('money after a write-off, before anything takes the write-off back', () => {
    for (const { row, what, settlements, writeOffs, pursued, standing } of ROWS) {
        describe(`row ${row}: ${what}`, () => {
            const standings = invoiceStandingsOf(
                { invoices: [INVOICE], settlements, credits: [], writeOffs },
                CLOCK,
            );

            test(`is pursued for ${pursued}, below nothing`, () => {
                assert.equal(stillPursuedOf(owedAfter(settlements), writeOffs), pursued);
            });

            test('stands written off for what stands written off', () => {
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
                        invoice: { number: 'R-1', owed: owedAfter(settlements) },
                        writeOffs,
                        deletionUnderWay: false,
                        tenantLive: false,
                        collectionUnderWay: false,
                    },
                    pursued,
                );
                assert.deepEqual(refusal, {
                    code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
                    params: { number: 'R-1' },
                });
            });
        });
    }
});
