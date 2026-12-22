// The reason an operator writes on an invoice — for a cancellation, for a
// write-off — is one line its documents, its record and the export can carry
// as written, of at most `INVOICE_CANCELLATION_REASON_MAX_LENGTH` characters
// as JavaScript counts them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    INVOICE_CANCELLATION_REASON_MAX_LENGTH,
    INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    writtenReasonOf,
    writtenReasonProblem,
} from '../dist/index.js';

const judged = (value) => writtenReasonProblem(writtenReasonOf(value));

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
// @requirement SC-ADM-059 — A cancellation's reason and delivery address are judged by the platform alone
describe('a reason written on an invoice', () => {
    test('is kept trimmed', () => {
        assert.equal(
            writtenReasonOf('  Insolvency proceedings opened \n'),
            'Insolvency proceedings opened',
        );
        assert.equal(judged('  Insolvency proceedings opened \n'), null);
    });

    for (const [what, value] of [
        ['nothing', undefined],
        ['null', null],
        ['a number', 42],
        ['an empty text', ''],
        ['only spaces and line breaks', ' \n\t '],
    ]) {
        test(`is missing where ${what} is given`, () => {
            assert.equal(judged(value), 'missing');
        });
    }

    test('of a write-off has the bound a cancellation has', () => {
        assert.equal(INVOICE_WRITE_OFF_REASON_MAX_LENGTH, INVOICE_CANCELLATION_REASON_MAX_LENGTH);
    });

    for (const [length, problem] of [
        [INVOICE_CANCELLATION_REASON_MAX_LENGTH, null],
        [INVOICE_CANCELLATION_REASON_MAX_LENGTH + 1, 'too-long'],
    ]) {
        test(`of ${length} characters is ${problem ?? 'kept'}`, () => {
            assert.equal(judged('x'.repeat(length)), problem);
        });
    }

    test('counts a character outside the basic plane as two, as a cancellation always has', () => {
        const half = INVOICE_CANCELLATION_REASON_MAX_LENGTH / 2;
        assert.equal(judged('🧾'.repeat(half)), null);
        assert.equal(judged('🧾'.repeat(half + 1)), 'too-long');
    });

    for (const [what, inside] of [
        ['a line feed', '\n'],
        ['a carriage return', '\r'],
        ['a tab', '\t'],
        ['a control character', '\u0001'],
        ['a lone surrogate', '\uD800'],
    ]) {
        test(`holding ${what} is not one line`, () => {
            assert.equal(judged(`Insolvency${inside}proceedings`), 'not-one-line');
        });
    }
});
