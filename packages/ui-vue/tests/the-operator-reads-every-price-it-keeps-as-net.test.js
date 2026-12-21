// Every price the operator keeps is net: a plan version's prices, an add-on's
// prices, a promotion's fixed amount and its intro price all meet the net
// price of the catalogue (`applyPromo` takes the plan's net price), and tax is
// added on the invoice. The field that takes such a price says so, in every
// language the interface ships, so nobody enters a gross amount and has tax
// added on top of it.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SA_LOCALES, SA_MESSAGES } from '../dist/index.js';

/** The word each shipped language uses for a net amount. */
const NET = { de: 'netto', en: 'net' };

/** The label or unit beside each input that takes a price, by where it stands. */
function priceFieldsOf(messages) {
    return {
        'plan version, price': messages.planEditor.sections.price,
        'add-on, monthly price': messages.bundles.fields.monthlyPrice,
        'add-on, yearly price': messages.bundles.fields.yearlyPrice,
        'promotion, fixed amount': messages.marketing.promotionsTab.amountUnit,
        'promotion, intro price': messages.marketing.promotionsTab.introPriceUnit,
    };
}

// @requirement SC-UI-032 — Every price the operator keeps reads as net
describe('the operator reads every price it keeps as net', () => {
    test('every shipped language has its word for net', () => {
        assert.deepEqual([...SA_LOCALES].sort(), Object.keys(NET).sort());
    });

    for (const locale of SA_LOCALES) {
        for (const [field, text] of Object.entries(priceFieldsOf(SA_MESSAGES[locale]))) {
            test(`${locale}: ${field} says it is net`, () => {
                assert.ok(
                    text.split(/[\s()]/).includes(NET[locale]),
                    `"${text}" does not say "${NET[locale]}"`,
                );
            });
        }
    }
});
