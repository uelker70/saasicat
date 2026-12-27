// The shipped sentences themselves: how they carry a value, what they are when
// a value is missing, and what a few of them must not say.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    BILLING_ERROR_CODES,
    CATALOG_ERROR_CODES,
    CONTRACT_ERROR_CODES,
    ERROR_MESSAGES_DE,
    ERROR_MESSAGES_EN,
    INVOICE_ERROR_CODES,
    catalogueSentenceFor,
    writeValueParams,
} from '../dist/index.js';

const LANGUAGES = { German: ERROR_MESSAGES_DE, English: ERROR_MESSAGES_EN };
const PLACEHOLDER = /\{(\w+)\}/g;
const placeholdersOf = (sentence) => Array.from(sentence.matchAll(PLACEHOLDER), ([, name]) => name);

// @requirement SC-LANG-006 — Text a customer reads carries its values beside its code, not inside a sentence
describe('every shipped sentence', () => {
    for (const [language, sentences] of Object.entries(LANGUAGES)) {
        test(`is not said with a hole where its values are missing (${language})`, () => {
            const wrong = Object.entries(sentences).filter(([code, sentence]) => {
                const expected = placeholdersOf(sentence).length === 0 ? sentence : null;
                return catalogueSentenceFor({ code, params: {} }, sentences) !== expected;
            });
            assert.deepEqual(wrong, []);
        });

        test(`carries a name as it was given, quotation marks and braces included (${language})`, () => {
            const name = 'Archiv „Plus“ "2\' $& {count}';
            const wrong = Object.entries(sentences).flatMap(([code, sentence]) => {
                const names = placeholdersOf(sentence);
                const params = Object.fromEntries(names.map((each) => [each, name]));
                const said = catalogueSentenceFor({ code, params }, sentences);
                return said === sentence.split(/\{\w+\}/).join(name) ? [] : [`${code}: ${said}`];
            });
            assert.deepEqual(wrong, []);
        });
    }

    test('sets a value off in German with German quotation marks', () => {
        const others = Object.entries(ERROR_MESSAGES_DE).filter(([, sentence]) =>
            ["'{", '"{', '“{', '‚{'].some((opening) => sentence.includes(opening)),
        );
        assert.deepEqual(others, []);
    });

    test('calls the second factor’s code what the interface calls it', () => {
        for (const [language, sentences] of Object.entries(LANGUAGES)) {
            const builders = Object.entries(sentences).filter(([, said]) => said.includes('TOTP'));
            assert.deepEqual(builders, [], language);
        }
    });
});

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('a month a refusal names', () => {
    const {
        SUBSCRIPTION_INVOICE_REGISTER_RANGE_REVERSED,
        SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG,
    } = INVOICE_ERROR_CODES;
    const params = { from: '2026-07', until: '2026-05' };

    for (const code of [
        SUBSCRIPTION_INVOICE_REGISTER_RANGE_REVERSED,
        SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG,
    ]) {
        test(`${code}: is handed to the page to write`, () => {
            const month = (value) => `<${value}>`;
            assert.deepEqual(writeValueParams(code, params, { month }), {
                from: '<2026-07>',
                until: '<2026-05>',
            });
            // A reader without a page to write it gets the month as it was asked for.
            assert.deepEqual(writeValueParams(code, params, {}), params);
        });
    }

    test('is one only where the refusal is about months', () => {
        const month = () => assert.fail('a day was handed in as a month');
        const day = { from: '2027-01-01' };
        assert.deepEqual(
            writeValueParams(BILLING_ERROR_CODES.BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN, day, {
                month,
            }),
            day,
        );
    });
});

describe('what a sentence promises and what it leaves out', () => {
    const inBoth = (code) => [ERROR_MESSAGES_DE[code], ERROR_MESSAGES_EN[code]];

    test('a change that loses features says what it does to the data, not what never happens', () => {
        for (const code of [BILLING_ERROR_CODES.FEATURE_LOST, BILLING_ERROR_CODES.FEATURES_LOST]) {
            const [german, english] = inBoth(code);
            assert.match(german, /Der Wechsel löscht keine Daten\./);
            assert.match(english, /The change deletes no data/);
            assert.doesNotMatch(german, /\bnie(mals)?\b/i);
            assert.doesNotMatch(english, /\bnever\b/i);
        }
    });

    test('a version off sale is not said to have a successor: its time may simply be over', () => {
        const [german, english] = inBoth(CATALOG_ERROR_CODES.BUNDLE_VERSION_SUPERSEDED);
        assert.match(german, /nicht mehr verkauft/);
        assert.doesNotMatch(german, /neu|ersetzt|abgelöst/i);
        assert.match(english, /no longer sold/);
        assert.doesNotMatch(english, /newer|superseded|replaced/i);
    });

    test('an offer past its time is refused in one sentence, whatever was to be done with it', () => {
        for (const code of [
            CONTRACT_ERROR_CODES.CHECKOUT_OFFER_EXPIRED,
            CONTRACT_ERROR_CODES.CHECKOUT_OFFER_ALREADY_CONSUMED,
        ]) {
            for (const sentence of inBoth(code))
                assert.deepEqual(placeholdersOf(sentence), ['offerId']);
        }
    });

    test('one feature and several are read with the same words', () => {
        const said = (sentences, code, params) => catalogueSentenceFor({ code, params }, sentences);
        for (const [count, german, english] of [
            [1, '(Anzahl: 1)', 'already includes 1 of the features in this add-on'],
            [2, '(Anzahl: 2)', 'already includes 2 of the features in this add-on'],
        ]) {
            const code = BILLING_ERROR_CODES.REDUNDANT_FEATURES;
            assert.ok(said(ERROR_MESSAGES_DE, code, { count }).includes(german));
            assert.ok(said(ERROR_MESSAGES_EN, code, { count }).includes(english));
        }
        const locked = (featureKeys) =>
            said(ERROR_MESSAGES_DE, BILLING_ERROR_CODES.FEATURE_NOT_LICENSED, { featureKeys });
        assert.equal(locked('Archiv'), 'In Ihrem Paket nicht enthalten: Archiv.');
        assert.equal(locked('Archiv, Export'), 'In Ihrem Paket nicht enthalten: Archiv, Export.');
    });

    // @requirement SC-LANG-013 — A message says what to do next, not only what went wrong
    test('a promotion that is gone is named by no id, and the reader told what to do', () => {
        const [german, english] = inBoth(CATALOG_ERROR_CODES.PROMOTION_NOT_FOUND);
        assert.deepEqual([...placeholdersOf(german), ...placeholdersOf(english)], []);
        assert.match(german, /laden Sie die Seite neu/);
        assert.match(english, /reload the page/);
    });
});
