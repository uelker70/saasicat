// How an invoice written off reads in the operator's record: the amount that
// stands written off and the day the last of it was, in the catalogue's own
// words and with the page's own way of writing a day and an amount.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SA_MESSAGES, invoicePaymentOf } from '../dist/index.js';

const EN = SA_MESSAGES.en.subscribers.payments;
const DE = SA_MESSAGES.de.subscribers.payments;
const WRITE = { day: (day) => `[${day}]`, money: (amount) => amount.toFixed(2) };

describe('an invoice written off', () => {
    const payment = { kind: 'written-off', on: '2026-12-10', amount: 39 };

    test('names what stands written off of it and the day, in both languages', () => {
        assert.equal(
            invoicePaymentOf({ payment, totalGross: 59 }, EN, WRITE),
            '39.00 written off on [2026-12-10]',
        );
        assert.equal(
            invoicePaymentOf({ payment, totalGross: 59 }, DE, WRITE),
            '39.00 ausgebucht am [2026-12-10]',
        );
    });
});
