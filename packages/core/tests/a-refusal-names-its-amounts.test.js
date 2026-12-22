// The values of a refusal that are amounts, written the way the reading page
// writes money in the currency the refusal names — exactly the ones it names,
// and nothing it does not —, and as the server's own sentence names them.

// @requirement SC-UI-033 — Every amount a refusal names is written in its currency, as the page writes money

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { moneyInFixedForm, writeMoneyParams } from '../dist/index.js';

const write = (amount, currency) => `<${amount} ${currency}>`;

describe('the amounts a refusal names', () => {
    test('are written by the page in the currency the refusal names, each one it names', () => {
        assert.deepEqual(
            writeMoneyParams(
                { number: 'R-2026-00412', owed: 19, standsAt: 59.5, currency: 'CHF' },
                ['owed', 'standsAt'],
                write,
            ),
            {
                number: 'R-2026-00412',
                owed: '<19 CHF>',
                standsAt: '<59.5 CHF>',
                currency: 'CHF',
            },
        );
    });

    test('and nothing it does not name, though it is a number', () => {
        assert.deepEqual(writeMoneyParams({ count: 3, currency: 'EUR' }, ['owed'], write), {
            count: 3,
            currency: 'EUR',
        });
    });

    for (const [what, value] of [
        ['text', '19.00'],
        ['not finite', Number.NaN],
        ['absent', undefined],
    ]) {
        test(`leave a named value that is ${what} as it is`, () => {
            assert.deepEqual(writeMoneyParams({ owed: value, currency: 'EUR' }, ['owed'], write), {
                owed: value,
                currency: 'EUR',
            });
        });
    }

    test('are none where the refusal names no currency', () => {
        assert.deepEqual(writeMoneyParams({ owed: 19 }, ['owed'], write), { owed: 19 });
        assert.deepEqual(writeMoneyParams({ owed: 19, currency: 978 }, ['owed'], write), {
            owed: 19,
            currency: 978,
        });
    });

    for (const [what, moneyParams] of [
        ['nothing', undefined],
        ['a text rather than a list', 'owed'],
        ['a list of anything but names', [7, null, { owed: true }]],
    ]) {
        test(`are none where the refusal says ${what}`, () => {
            assert.deepEqual(writeMoneyParams({ owed: 19, currency: 'EUR' }, moneyParams, write), {
                owed: 19,
                currency: 'EUR',
            });
        });
    }

    test('leave the refusal they were read from as it was', () => {
        const params = { owed: 19, currency: 'EUR' };
        writeMoneyParams(params, ['owed'], write);
        assert.deepEqual(params, { owed: 19, currency: 'EUR' });
    });
});

describe('an amount as the server’s own sentence names it', () => {
    for (const [amount, text] of [
        [19, '19.00 EUR'],
        [19.1, '19.10 EUR'],
        [0.01, '0.01 EUR'],
        [0, '0.00 EUR'],
        [-0.01, '-0.01 EUR'],
        [-119, '-119.00 EUR'],
        [1234567.89, '1234567.89 EUR'],
    ]) {
        test(`${amount} is ${text}`, () => {
            assert.equal(moneyInFixedForm(amount, 'EUR'), text);
        });
    }

    test('names the currency it is given', () => {
        assert.equal(moneyInFixedForm(5, 'CHF'), '5.00 CHF');
    });
});
