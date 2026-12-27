import { SA_MESSAGES } from '@saasicat/ui-vue';
import { describe, expect, test } from 'vitest';

import { sentencesOf } from '../../../ui-vue/tests/support/catalogue-sentences.mjs';
import {
    NEVER_A_COUNT,
    numbersThatNeedSeveral,
    readsWrongForOne,
} from '../../../ui-vue/tests/support/one-and-many.mjs';
import { defaultTenantPlanSectionI18n } from '../../src/default-i18n';

// A customer with one day of notice, or one feature to lose, reads the same
// sentence as one with thirty. Every sentence of the tenant's catalogue that
// names a number holds for one and for many, in both languages, or is named
// below with the reason its number is never one. How a sentence is read is said
// in `one-and-many.mjs`; the platform's sentences for a refusal,
// `issueMessages`, are read by the administration's test of the same name.

const NEVER_ONE = {
    priceSummaryFeatures: 'one feature has its own sentence, `priceSummaryOneFeature`',
    returnSetOff: 'the days of a whole billing period, a month at least',
};

const ownTextsOf = (locale: 'de' | 'en') =>
    sentencesOf({ ...defaultTenantPlanSectionI18n(locale), issueMessages: {} });

describe.each(['de', 'en'] as const)('%s: a sentence with a number', (locale) => {
    test('reads right for one as well', () => {
        expect(readsWrongForOne(ownTextsOf(locale), locale, NEVER_ONE).wrong).toEqual([]);
    });

    test('is excepted only where it needs to be', () => {
        expect(readsWrongForOne(ownTextsOf(locale), locale, NEVER_ONE).unneeded).toEqual([]);
    });

    test('is among those read', () => {
        const numbered = ownTextsOf(locale).filter(([, text]) => /\{(count|days)\}/.test(text));
        expect(numbered.length).toBeGreaterThan(4);
    });
});

// One list serves both catalogues, and this package is the one that sees both.
test('every name said never to be a count stands before a word somewhere', () => {
    const readAsNumbers = (['de', 'en'] as const).flatMap((locale) =>
        [...sentencesOf(SA_MESSAGES[locale]), ...ownTextsOf(locale)].flatMap(([, text]) =>
            numbersThatNeedSeveral(text, locale, new Set()).map(([name]) => name),
        ),
    );
    const unneeded = [...NEVER_A_COUNT].filter((name) => !readAsNumbers.includes(name));
    expect(unneeded).toEqual([]);
});
