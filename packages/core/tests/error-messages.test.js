// @requirement SC-LANG-008 — A refusal is identified by a stable code; only its wording may change
// @requirement SC-LANG-013 — A message says what to do next, not only what went wrong

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    ERROR_MESSAGES_DE,
    ERROR_MESSAGES_EN,
    FEATURE_NOT_LICENSED,
    PLATFORM_ERROR_CODES,
    formatErrorMessage,
    catalogueSentenceFor,
    resolveErrorMessage,
} from '../dist/index.js';

// The shipped texts are what a consumer shows before translating anything, and
// for the 21 codes thrown as a bare `{ code }` they are the only readable text
// that exists. A code added without a text would therefore surface as
// `PLAN_VERSION_SUPERSEDED` in someone's UI.
//
// The key half of that is the compiler's, not this file's. Both catalogues are
// `Record<PlatformErrorCode, string>` over a closed union, so a missing code is
// a TS2741 and a text for a code that no longer exists is a TS2561 — in either
// catalogue, before any test runs. The cases below re-state it at runtime,
// which costs nothing and keeps the failure legible if the type is ever
// widened.
//
// What the type cannot see is what the texts SAY, and that is the case worth
// having: two catalogues can carry the same keys and interpolate different
// values, and then the German sentence renders `{waitSeconds}` at the reader.

const SHIPPED_LOCALES = { en: ERROR_MESSAGES_EN, de: ERROR_MESSAGES_DE };

/**
 * Every code that can reach a client.
 *
 * Read off `PLATFORM_ERROR_CODES` alone. `FEATURE_NOT_LICENSED` is declared in
 * `upsell.types.ts` and re-exported into `BILLING_ERROR_CODES` for exactly this
 * reason, so naming it a second time here would suggest the map is incomplete
 * when it is not.
 */
const ALL_CODES = Object.values(PLATFORM_ERROR_CODES);

const placeholders = (template) => new Set([...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));

describe('shipped error messages', () => {
    test('the code map carries the one code declared in another file', () => {
        // The premise `ALL_CODES` rests on. If `FEATURE_NOT_LICENSED` were ever
        // dropped from `BILLING_ERROR_CODES`, every check below would quietly
        // stop covering it — and the union would stop requiring a text for it
        // in the same edit, so nothing else would notice.
        assert.ok(
            ALL_CODES.includes(FEATURE_NOT_LICENSED),
            'FEATURE_NOT_LICENSED is no longer reachable through PLATFORM_ERROR_CODES',
        );
    });

    for (const [locale, catalogue] of Object.entries(SHIPPED_LOCALES)) {
        test(`${locale} has a text for every error code`, () => {
            const missing = ALL_CODES.filter((code) => !catalogue[code]);
            assert.deepEqual(missing, [], `${locale} is missing: ${missing.join(', ')}`);
        });

        test(`${locale} has no text for an unknown code`, () => {
            const known = new Set(ALL_CODES);
            const orphans = Object.keys(catalogue).filter((code) => !known.has(code));
            assert.deepEqual(orphans, [], `${locale} has orphaned texts: ${orphans.join(', ')}`);
        });
    }

    test('no text names a currency of its own: an installation sells in the one of its settings', () => {
        for (const [locale, catalogue] of Object.entries(SHIPPED_LOCALES)) {
            const naming = Object.keys(catalogue).filter((code) =>
                /\p{Sc}|\beuros?\b|\bEUR\b/iu.test(catalogue[code]),
            );
            assert.deepEqual(naming, [], locale);
        }
    });

    test('every locale interpolates the same placeholders per code', () => {
        const [reference, ...others] = Object.entries(SHIPPED_LOCALES);
        for (const [locale, catalogue] of others) {
            for (const code of ALL_CODES) {
                assert.deepEqual(
                    [...placeholders(catalogue[code])].sort(),
                    [...placeholders(reference[1][code])].sort(),
                    `${locale}.${code} interpolates different values than ${reference[0]}`,
                );
            }
        }
    });
});

describe('formatErrorMessage', () => {
    test('substitutes named values', () => {
        assert.equal(
            formatErrorMessage('Plan {planId} not found', { planId: 'p1' }),
            'Plan p1 not found',
        );
    });

    test('leaves an unknown placeholder visible rather than dropping it', () => {
        assert.equal(formatErrorMessage('Plan {planId} not found', {}), 'Plan {planId} not found');
    });

    test('leaves the placeholder for a value without a text of its own', () => {
        assert.equal(
            formatErrorMessage('Field {field} refused', { field: { name: 'x' } }),
            'Field {field} refused',
        );
        assert.equal(
            formatErrorMessage('Missing: {missing}', { missing: ['a', { b: 1 }] }),
            'Missing: {missing}',
        );
    });

    test('reads text, numbers, booleans, dates and lists of them as before', () => {
        const date = new Date('2026-10-14T00:00:00Z');
        assert.equal(
            formatErrorMessage('{a} {b} {c} {d}', { a: 'x', b: 1.5, c: false, d: 12n }),
            'x 1.5 false 12',
        );
        assert.equal(formatErrorMessage('{d}', { d: date }), String(date));
        // The tax refusals pass what is missing as a list.
        assert.equal(
            formatErrorMessage('Missing: {missing}', { missing: ['buyer.vatId', 2] }),
            'Missing: buyer.vatId,2',
        );
    });

    test('treats null like a missing value', () => {
        assert.equal(formatErrorMessage('{a} and {b}', { a: 0, b: null }), '0 and {b}');
    });
});

describe('resolveErrorMessage', () => {
    const body = { code: 'PLAN_NOT_FOUND', message: 'Plan p1 not found', params: { planId: 'p1' } };

    test('prefers the consumer override', () => {
        assert.equal(
            resolveErrorMessage(body, { PLAN_NOT_FOUND: 'Kein Plan {planId}' }),
            'Kein Plan p1',
        );
    });

    test('falls back to the shipped default', () => {
        assert.match(resolveErrorMessage(body), /p1/);
    });

    test('falls back to the message when the code has no text', () => {
        assert.equal(
            resolveErrorMessage({ code: 'SOMETHING_NEW', message: 'Backend prose' }, {}, {}),
            'Backend prose',
        );
    });

    test('falls back to the code only when there is no message either', () => {
        assert.equal(resolveErrorMessage({ code: 'SOMETHING_NEW' }, {}, {}), 'SOMETHING_NEW');
    });

    test('reads top-level body fields when a placeholder is not in params', () => {
        assert.equal(
            resolveErrorMessage({ code: 'X', draftCount: 3 }, { X: '{draftCount} drafts' }),
            '3 drafts',
        );
    });

    test('params win over a top-level field of the same name', () => {
        assert.equal(
            resolveErrorMessage({ code: 'X', n: 1, params: { n: 2 } }, { X: 'n={n}' }),
            'n=2',
        );
    });

    test('gives a sentence that names a value the body did not bring way to the message', () => {
        assert.equal(
            resolveErrorMessage(
                { code: 'X', message: 'Booking b1 is cancelled already.', params: {} },
                { X: 'Buchung {bookingId} ist bereits gekündigt.' },
            ),
            'Booking b1 is cancelled already.',
        );
    });

    test('shows the sentence with its hole only where the body brings no message either', () => {
        assert.equal(
            resolveErrorMessage({ code: 'X' }, { X: 'Buchung {bookingId} ist bereits gekündigt.' }),
            'Buchung {bookingId} ist bereits gekündigt.',
        );
    });

    for (const code of ['constructor', 'toString']) {
        test(`reads a code named like an inherited property, \`${code}\`, as unknown`, () => {
            assert.equal(
                resolveErrorMessage({ code, message: 'Not allowed here.' }),
                'Not allowed here.',
            );
        });
    }
});

describe('catalogueSentenceFor', () => {
    const CATALOGUE = {
        NOT_ARCHIVED: 'Rechnung {number} ist noch nicht archiviert.',
        BOTH: '{number} von {count}',
        PLAIN: 'Ohne Werte.',
    };

    test('words a known code in the catalogue, its placeholders filled from params', () => {
        assert.equal(
            catalogueSentenceFor(
                { code: 'NOT_ARCHIVED', message: 'Invoice AHP-1 …', params: { number: 'AHP-1' } },
                CATALOGUE,
            ),
            'Rechnung AHP-1 ist noch nicht archiviert.',
        );
    });

    test('reads a top-level field where params name none, and params win over one', () => {
        assert.equal(
            catalogueSentenceFor(
                { code: 'BOTH', count: 3, number: 'x', params: { number: 'AHP-1' } },
                CATALOGUE,
            ),
            'AHP-1 von 3',
        );
    });

    test('words a sentence without placeholders as it stands', () => {
        assert.equal(catalogueSentenceFor({ code: 'PLAIN' }, CATALOGUE), 'Ohne Werte.');
    });

    for (const [why, body] of [
        ['a code the catalogue does not know', { code: 'SOMETHING_NEW', params: { number: '1' } }],
        ['a body without a code', { params: { number: '1' } }],
        ['a code named like an inherited property, `constructor`', { code: 'constructor' }],
        ['a code named like an inherited property, `toString`', { code: 'toString' }],
        ['one value of two missing', { code: 'BOTH', params: { number: 'AHP-1' } }],
        [
            'a value without a text of its own',
            { code: 'NOT_ARCHIVED', params: { number: { id: 1 } } },
        ],
        ['a body that is no object', 'NOT_ARCHIVED'],
        ['no body at all', null],
    ]) {
        test(`answers nothing for ${why}, so the caller falls back`, () => {
            assert.equal(catalogueSentenceFor(body, CATALOGUE), null);
        });
    }
});
