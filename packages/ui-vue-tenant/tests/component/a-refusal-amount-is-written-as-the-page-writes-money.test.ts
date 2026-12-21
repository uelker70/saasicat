// @requirement SC-UI-033 — Every amount a refusal names is written in its currency, as the page writes money

import { describe, expect, test } from 'vitest';

import { DEFAULT_I18N_DE, DEFAULT_I18N_EN } from '../../src/default-i18n.js';
import { hookFailureMessage, refusalMessage } from '../../src/refusal-of.js';

// A refusal that names an amount names its currency beside it and says which
// of its values are amounts; the page writes exactly those with the
// application's formatter, handed that currency, as it writes every other
// amount.

const formatDate = (iso: string): string => iso;
const formatCurrency = (amount: number, currency: string): string =>
    `${amount.toFixed(2).replace('.', ',')} ${currency === 'EUR' ? '€' : currency}`;

const refused = (body: unknown) => Object.assign(new Error('422'), { body });

/** A discount that would add money, which a contract refuses. */
const NEGATIVE = {
    code: 'SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE',
    message:
        'A subscription contract states a discount of -0.01 EUR at priceSnapshot.discountNet; a discount takes money off and is never negative.',
    params: { field: 'priceSnapshot.discountNet', amount: -0.01, currency: 'EUR' },
    moneyParams: ['amount'],
};

describe('a refusal that names an amount', () => {
    test('writes it as the application writes money, in the currency the refusal names', () => {
        expect(
            refusalMessage(refused(NEGATIVE), DEFAULT_I18N_DE, formatDate, formatCurrency),
        ).toContain('einen Rabatt von -0,01 €');
    });

    test('hands the application the currency the refusal names', () => {
        const inFrancs = { ...NEGATIVE, params: { ...NEGATIVE.params, currency: 'CHF' } };
        expect(
            refusalMessage(refused(inFrancs), DEFAULT_I18N_EN, formatDate, formatCurrency),
        ).toContain('a discount of -0,01 CHF at');
    });

    test('and only the values it names as amounts', () => {
        const unnamed = { ...NEGATIVE, moneyParams: [] };
        expect(
            refusalMessage(refused(unnamed), DEFAULT_I18N_EN, formatDate, formatCurrency),
        ).toContain('a discount of -0.01 at');
    });

    test('a hook that failed with such a refusal says it the same way', () => {
        expect(
            hookFailureMessage(refused(NEGATIVE), DEFAULT_I18N_DE, formatDate, formatCurrency),
        ).toContain('einen Rabatt von -0,01 €');
    });
});
