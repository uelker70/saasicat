import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    ERROR_MESSAGES_DE,
    ERROR_MESSAGES_EN,
    catalogueSentenceFor,
    formatErrorMessage,
    writeDayParams,
} from '@saasicat/core';

import {
    BUNDLE_VERSION_WINDOW_CODES,
    PLAN_VERSION_WINDOW_CODES,
    resolveValidityWindow,
} from '../dist/catalog/index.js';

// The six refusals a published version's window can meet, tested where they
// are now decided.
//
// They used to live twice — once in `BundlesService`, once in
// `PlanVersionsService` — and the tests followed that shape: three of the six
// refusals were exercised on the bundle side, two on the plan side, and
// `VALID_FROM_INVALID` and `VALID_UNTIL_INVALID` on neither. A rule that is
// covered on one caller and not the other is covered by accident, because
// nothing said the two were the same rule.

/** The `code` a refusal carries, or `null` when the call was accepted. */
function refusalOf(publishMeta, draft, previous, codes = BUNDLE_VERSION_WINDOW_CODES) {
    try {
        resolveValidityWindow(publishMeta, draft, previous, codes);
        return null;
    } catch (err) {
        return err.getResponse?.().code ?? null;
    }
}

const CODES = BUNDLE_VERSION_WINDOW_CODES;

// @requirement SC-PLAN-011 — A published version says which day it applies from
// @requirement SC-PLAN-012 — There is no gap and no overlap between two versions of a plan
describe('the window a version is published with', () => {
    test('the publish call wins over the draft for the start', () => {
        const { validFrom } = resolveValidityWindow(
            { validFrom: '2026-03-01' },
            { validFrom: '2026-01-01' },
            null,
            CODES,
        );

        assert.equal(validFrom.toISOString().slice(0, 10), '2026-03-01');
    });

    test('the draft carries the start when the call does not', () => {
        const { validFrom } = resolveValidityWindow({}, { validFrom: '2026-01-01' }, null, CODES);

        assert.equal(validFrom.toISOString().slice(0, 10), '2026-01-01');
    });

    test('an explicit null end means unbounded, not "ask the draft"', () => {
        // The one asymmetry in this function, and the reason it does not use
        // `??` for both fields: a caller who says `validUntil: null` is saying
        // the version does not end, and reading the draft's end there would
        // publish a window the caller refused.
        const { validUntil } = resolveValidityWindow(
            { validFrom: '2026-01-01', validUntil: null },
            { validFrom: '2026-01-01', validUntil: '2026-06-30' },
            null,
            CODES,
        );

        assert.equal(validUntil, null);
    });

    test('a silent call still takes the draft’s end', () => {
        const { validUntil } = resolveValidityWindow(
            { validFrom: '2026-01-01' },
            { validFrom: '2026-01-01', validUntil: '2026-06-30' },
            null,
            CODES,
        );

        assert.equal(validUntil?.toISOString().slice(0, 10), '2026-06-30');
    });
});

// @requirement SC-PLAN-016 — A version can be given an end date, and it lies in the future
describe('the window a version is refused for', () => {
    test('no start at all', () => {
        assert.equal(refusalOf({}, {}, null), CODES.validFromRequired);
    });

    test('a start that is not a date', () => {
        assert.equal(refusalOf({ validFrom: 'someday' }, {}, null), CODES.validFromInvalid);
    });

    test('a start with a time of day', () => {
        // Published with 09:00, the predecessor's last day would end the evening
        // before and the morning would sell neither version.
        assert.equal(
            refusalOf({ validFrom: '2026-11-01T09:00:00Z' }, {}, null),
            CODES.validFromInvalid,
        );
        // Midnight somewhere else is a time of day in UTC, and rounding it would
        // start the version a day early.
        assert.equal(
            refusalOf({ validFrom: '2026-11-01T00:00:00+10:00' }, {}, null),
            CODES.validFromInvalid,
        );
    });

    test('but not the first moment of the day, as a stored draft gives it back', () => {
        assert.equal(refusalOf({}, { validFrom: '2026-11-01T00:00:00.000Z' }, null), null);
    });

    test('a start on or before the predecessor’s', () => {
        const previous = { validFrom: '2026-03-01' };

        assert.equal(
            refusalOf({ validFrom: '2026-02-01' }, {}, previous),
            CODES.validFromNotAfterPrevious,
        );
        assert.equal(
            refusalOf({ validFrom: '2026-03-01' }, {}, previous),
            CODES.validFromNotAfterPrevious,
        );
    });

    test('a start that leaves a gap after a predecessor that ends', () => {
        // The predecessor ends on the 31st, so the successor starts on the 1st.
        // A day later is a day with no valid version; a day earlier is a day
        // with two.
        const previous = { validFrom: '2026-01-01', validUntil: '2026-03-31' };

        assert.equal(refusalOf({ validFrom: '2026-04-01' }, {}, previous), null);
        assert.equal(
            refusalOf({ validFrom: '2026-04-02' }, {}, previous),
            CODES.validFromNotGapless,
        );
        // A day INSIDE the predecessor's window is refused by the same rule,
        // not by the ordering one: "strictly after" is measured against the
        // predecessor's start, and the 31st is after the 1st of January. The
        // seam is what catches the overlap.
        assert.equal(
            refusalOf({ validFrom: '2026-03-31' }, {}, previous),
            CODES.validFromNotGapless,
        );
    });

    test('a predecessor without an end imposes no seam', () => {
        const previous = { validFrom: '2026-01-01' };

        assert.equal(refusalOf({ validFrom: '2027-09-09' }, {}, previous), null);
    });

    test('an end that is not a date', () => {
        assert.equal(
            refusalOf({ validFrom: '2026-01-01', validUntil: 'someday' }, {}, null),
            CODES.validUntilInvalid,
        );
    });

    test('an end with a time of day', () => {
        assert.equal(
            refusalOf({ validFrom: '2026-01-01', validUntil: '2026-06-30T18:00:00Z' }, {}, null),
            CODES.validUntilInvalid,
        );
    });

    test('an end on or before the start', () => {
        assert.equal(
            refusalOf({ validFrom: '2026-03-01', validUntil: '2026-03-01' }, {}, null),
            CODES.validUntilBeforeFrom,
        );
    });

    test('the codes come from the caller, so a plan refuses as a plan', () => {
        // The whole point of the parameter: one rule, two vocabularies. A
        // consumer matching on `PLAN_VERSION_*` must not start receiving
        // `BUNDLE_VERSION_*` because the implementation moved.
        assert.equal(
            refusalOf({}, {}, null, PLAN_VERSION_WINDOW_CODES),
            PLAN_VERSION_WINDOW_CODES.validFromRequired,
        );
        assert.notEqual(
            PLAN_VERSION_WINDOW_CODES.validFromRequired,
            BUNDLE_VERSION_WINDOW_CODES.validFromRequired,
        );
    });

    test('every refusal is worded by the catalogue, for a plan as for an add-on', () => {
        const ended = { validFrom: '2026-01-01', validUntil: '2026-03-31' };
        const refused = [
            ['validFromRequired', {}, null],
            ['validFromInvalid', { validFrom: 'someday' }, null],
            ['validFromNotAfterPrevious', { validFrom: '2025-12-31' }, ended],
            ['validFromNotGapless', { validFrom: '2026-05-01' }, ended],
            ['validUntilInvalid', { validFrom: '2026-01-01', validUntil: 'someday' }, null],
            ['validUntilBeforeFrom', { validFrom: '2026-03-01', validUntil: '2026-02-28' }, null],
        ];
        for (const codes of [PLAN_VERSION_WINDOW_CODES, BUNDLE_VERSION_WINDOW_CODES]) {
            for (const [rule, window, previous] of refused) {
                assert.throws(
                    () => resolveValidityWindow(window, {}, previous, codes),
                    (err) => {
                        const { code, message, params = {} } = err.getResponse();
                        assert.equal(code, codes[rule]);
                        assert.equal(message, formatErrorMessage(ERROR_MESSAGES_EN[code], params));
                        assert.doesNotMatch(message, /[{}]/, 'every value is filled in');
                        return true;
                    },
                );
            }
        }
    });

    test('the gapless refusal says which day it wanted', () => {
        // The message is what an operator acts on, and it names the day rather
        // than restating the rule.
        try {
            resolveValidityWindow(
                { validFrom: '2026-05-01' },
                {},
                { validFrom: '2026-01-01', validUntil: '2026-03-31' },
                CODES,
            );
            assert.fail('expected the publish to be refused');
        } catch (err) {
            const body = err.getResponse();
            assert.equal(body.requiredValidFrom, '2026-04-01');
            assert.equal(body.previousValidUntil, '2026-03-31');
            assert.match(body.message, /2026-04-01/);
        }
    });
});

/** What a German reader is told: the days a refusal names, in the sentence of its code. */
function germanSentence(publishMeta, draft, previous, codes = CODES) {
    try {
        resolveValidityWindow(publishMeta, draft, previous, codes);
    } catch (err) {
        const body = err.getResponse();
        const inGerman = (day) => day.split('-').reverse().join('.');
        const params = writeDayParams(body.params, body.dayParams, inGerman);
        return catalogueSentenceFor({ ...body, params }, ERROR_MESSAGES_DE);
    }
    return null;
}

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
describe('the days a refusal names are days, as the stored versions give them back', () => {
    const previous = {
        validFrom: '2026-01-01T00:00:00.000Z',
        validUntil: '2026-03-31T00:00:00.000Z',
    };

    test('a gap after the predecessor', () => {
        assert.equal(
            germanSentence({}, { validFrom: '2026-05-01T00:00:00.000Z' }, previous),
            'Die vorige Version gilt bis 31.03.2026. Die neue muss am Tag danach beginnen, am 01.04.2026. Angegeben ist 01.05.2026.',
        );
    });

    test('a start before the predecessor’s', () => {
        assert.equal(
            germanSentence({}, { validFrom: '2025-12-31T00:00:00.000Z' }, previous),
            '„Gültig ab“ (31.12.2025) muss nach dem „Gültig ab“ der vorigen Version (01.01.2026) liegen.',
        );
    });

    test('an end that is not after the start', () => {
        assert.equal(
            germanSentence(
                {},
                { validFrom: '2026-03-01T00:00:00.000Z', validUntil: '2026-02-28T00:00:00.000Z' },
                null,
            ),
            '„Gültig bis“ (28.02.2026) muss nach „Gültig ab“ (01.03.2026) liegen.',
        );
    });

    test('a plan’s version too, over the same rule', () => {
        const said = germanSentence(
            {},
            { validFrom: '2026-05-01T00:00:00.000Z' },
            previous,
            PLAN_VERSION_WINDOW_CODES,
        );
        for (const day of ['31.03.2026', '01.04.2026', '01.05.2026']) assert.ok(said.includes(day));
        assert.ok(!said.includes('T00:00'));
    });

    test('what is no day at all is quoted as it was given', () => {
        assert.equal(
            germanSentence({ validFrom: 'someday' }, {}, null),
            '„Gültig ab“ (someday) ist kein Datum in der Form JJJJ-MM-TT.',
        );
    });
});
