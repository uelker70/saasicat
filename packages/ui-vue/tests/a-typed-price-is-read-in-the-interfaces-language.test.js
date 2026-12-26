// An amount as an operator types it and as the platform stores it. A misread
// one goes on sale, so what cannot be read for certain is not read at all.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { isStoredPrice, isZeroPrice, readPrice, storedPrice, writePrice } from '../dist/index.js';

const amount = (typed, locale) => {
    const reading = readPrice(typed, locale);
    return reading.readable ? reading.amount : 'unreadable';
};

// @requirement SC-UI-038 — A price of an add-on is typed and read in the language of the interface
describe('reading what was typed', () => {
    for (const [locale, typed, stored] of [
        ['de-DE', '19,90', '19.90'],
        ['de-DE', '19,9', '19.90'],
        ['de-DE', '199', '199.00'],
        ['de-DE', '12.345,67', '12345.67'],
        ['de-DE', '1.234.567,89', '1234567.89'],
        ['de-DE', '12345,67', '12345.67'],
        // Three places after a point are a group in German, and no price in English.
        ['de-DE', '12.345', '12345.00'],
        ['en-US', '12.345', 'unreadable'],
        // One or two places after the other language's point can only be meant as cents.
        ['de-DE', '9.90', '9.90'],
        ['en-US', '9,90', '9.90'],
        ['en-US', '19.90', '19.90'],
        ['en-US', '12,345.67', '12345.67'],
        // Copied from elsewhere, with the spaces some languages group with.
        ['de-DE', ' 12 345,67 ', '12345.67'],
        ['de-DE', '12 345,67', '12345.67'],
        ['de-DE', '12\u00a0345,67', '12345.67'],
        ['de-DE', '1\u202f234\u202f567', '1234567.00'],
        ['en-US', '12 345.67', '12345.67'],
        ['de-DE', ' 9,90 ', '9.90'],
        ['de-DE', '0', '0.00'],
        ['de-DE', '0,00', '0.00'],
        ['de-DE', '007,50', '7.50'],
        ['de-DE', '', null],
        ['de-DE', '   ', null],
    ]) {
        test(`${locale}: "${typed}" is ${stored}`, () => {
            assert.equal(amount(typed, locale), stored);
        });
    }

    for (const typed of [
        '19,999',
        '-5',
        '19,90 €',
        'free',
        ',',
        ',50',
        '19,',
        '1.23.456',
        '1,2,3',
        // A space where no group of three follows may be a comma missed.
        '19 90',
        '1 50',
        '19 ,90',
        '19, 90',
        '19,9 0',
        '12.345 678',
        '1  234',
    ]) {
        test(`"${typed}" is not guessed at`, () => {
            assert.equal(amount(typed, 'de-DE'), 'unreadable');
        });
    }

    test('a text of a hundred thousand spaces is read at once', () => {
        const began = performance.now();
        assert.equal(amount(`${' '.repeat(100_000)}x`, 'de-DE'), 'unreadable');
        assert.ok(performance.now() - began < 1_000);
    });
});

// @requirement SC-UI-038 — A price of an add-on is typed and read in the language of the interface
describe('writing a stored amount', () => {
    for (const [locale, stored, shown] of [
        ['de-DE', '19.90', '19,90'],
        ['de-DE', '12345.67', '12.345,67'],
        ['en-US', '12345.67', '12,345.67'],
        ['de-DE', '199.00', '199,00'],
        ['de-DE', null, ''],
        // What nobody can read stays for the operator to correct.
        ['de-DE', '19,90 or so', '19,90 or so'],
    ]) {
        test(`${locale}: ${stored} shows "${shown}"`, () => {
            assert.equal(writePrice(stored, locale), shown);
        });
    }

    test('what is written is read back as the same amount', () => {
        for (const locale of ['de-DE', 'en-US', 'fr-FR', 'tr-TR', 'de-CH']) {
            for (const stored of ['0.01', '9.90', '999.99', '1000.00', '12345.67', '1234567.89']) {
                assert.equal(
                    amount(writePrice(stored, locale), locale),
                    stored,
                    `${locale} ${stored}`,
                );
            }
        }
    });
});

test('a stored amount has one form, whichever the server wrote', () => {
    assert.equal(storedPrice('19.9'), '19.90');
    assert.equal(storedPrice('199'), '199.00');
    assert.equal(storedPrice('12345.67'), '12345.67');
    assert.equal(storedPrice(null), null);
    assert.equal(storedPrice('?'), '?');
});

test('an amount, none, and something nobody can read are told apart', () => {
    assert.equal(isStoredPrice('19.90'), true);
    assert.equal(isStoredPrice(null), true);
    assert.equal(isStoredPrice('19,90'), false);
    assert.equal(isStoredPrice(''), false);
});

test('a price of zero is not the same as none', () => {
    assert.equal(isZeroPrice('0.00'), true);
    assert.equal(isZeroPrice('0.01'), false);
    assert.equal(isZeroPrice(null), false);
    assert.equal(isZeroPrice(''), false);
});
