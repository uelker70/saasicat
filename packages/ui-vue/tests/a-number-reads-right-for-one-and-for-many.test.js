// A small software house retires a version one subscription runs on, and reads
// “1 dieser Abonnements werden …”. A sentence that names a number is written so
// that it holds for one and for many, in every built-in language: the catalogue
// of the administration, and in it the platform's sentences for a refusal, which
// the tenant's screens show as well. The tenant's own sentences are read by the
// test of the same name in `@saasicat/ui-vue-tenant`.
//
// How a sentence is read, and what that does not see, is said in
// `support/one-and-many.mjs`. Where the number can never be one, the sentence is
// named below with the reason.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SA_LOCALES, SA_MESSAGES } from '../dist/index.js';
import { sentencesOf } from './support/catalogue-sentences.mjs';
import { numbersThatNeedSeveral, readsWrongForOne } from './support/one-and-many.mjs';

const FIXED = 'a limit the platform sets, far above one';
const A_WINDOW = 'the whole window of a rate limit, which is minutes';
const A_CODE_OF_ITS_OWN = 'one feature is refused as `FEATURE_LOST`, a sentence of its own';
const OF_SEVERAL = 'one of several: “1 of the features”';

const keptBecause = (reason, keys) => Object.fromEntries(keys.map((key) => [key, reason]));

/** Fixed limits by what they count; “Zeichen” is the same for one and for many. */
const IN_MONTHS = ['errors.codes.SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG'];
const IN_SECONDS = ['maintenance.open.takesEffect', 'maintenance.confirm.locked'];
const IN_CHARACTERS = [
    'errors.codes.SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID',
    'errors.codes.SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID',
    'errors.codes.SUBSCRIBER_JOIN_KEEP_REASON_INVALID',
    'errors.codes.MAINTENANCE_MESSAGE_TOO_LONG',
    'errors.codes.TENANT_DELETION_REASON_TOO_LONG',
    'tenants.detail.deletion.byOperator.reasonLength',
    'subscribers.join.writtenOff.reasonProblem.too-long',
];

const NEVER_ONE = {
    ...keptBecause(FIXED, [...IN_MONTHS, ...IN_SECONDS]),
    ...keptBecause(A_WINDOW, ['errors.codes.RATE_LIMITED']),
    ...keptBecause(A_CODE_OF_ITS_OWN, ['errors.codes.FEATURES_LOST']),
};

const KEPT = {
    de: NEVER_ONE,
    en: {
        ...NEVER_ONE,
        ...keptBecause(FIXED, IN_CHARACTERS),
        ...keptBecause(OF_SEVERAL, ['errors.codes.REDUNDANT_FEATURES']),
    },
};

describe('a sentence with a number reads right for one as well', () => {
    test('in every built-in language', () => {
        assert.deepEqual(Object.keys(KEPT).sort(), [...SA_LOCALES].sort());
    });

    for (const [locale, kept] of Object.entries(KEPT)) {
        const read = () => readsWrongForOne(sentencesOf(SA_MESSAGES[locale]), locale, kept);

        test(`${locale}: every sentence of the catalogue`, () => {
            const { wrong } = read();
            assert.equal(wrong.length, 0, `read with 1 in it:\n${wrong.join('\n')}\n`);
        });

        test(`${locale}: every exception still covers a sentence`, () => {
            assert.deepEqual(read().unneeded, []);
        });
    }
});

describe('what the reading finds', () => {
    for (const [locale, sentence, word] of [
        ['de', 'Erreicht {count} Abonnements', 'Abonnements'],
        ['de', '{count} dieser Buchungen laufen neben einem Plan', 'dieser'],
        ['de', '{count} warten auf ihr Datum', 'warten'],
        ['de', '{erased} von {total} Speichern gelöscht', 'Speichern'],
        ['de', '{count} von den Buchungen laufen weiter', 'von'],
        ['en', 'From {date} you no longer have {count} feature(s).', 'feature'],
        ['en', '{count} of these subscriptions hold an add-on', 'of'],
        ['en', 'Try {days} days for free', 'days'],
        // A word that holds for one does not cover the things named behind it.
        ['en', '{count} new features', 'features'],
        ['en', '{count} selected plans reach their limit', 'plans'],
        ['en', '{count} cancelled subscriptions still run', 'subscriptions'],
        ['de', '{count} noch laufende Abonnements ziehen um', 'laufende'],
        // A name nobody has said anything about is read as a number.
        ['de', '{subscriptions} Abonnements laufen noch', 'Abonnements'],
        ['en', '{tenants} tenants', 'tenants'],
    ]) {
        test(`${locale}: “${sentence}”`, () => {
            assert.deepEqual(
                numbersThatNeedSeveral(sentence, locale).map(([, found]) => found),
                [word],
            );
        });
    }

    for (const [locale, sentence] of [
        ['de', 'Erreichte Abonnements: {count}'],
        ['de', '{count} umgezogen'],
        ['de', '{count} noch nicht fällig'],
        ['de', '{count} mit laufenden Abonnements'],
        ['en', '{count} cancelled, landing before then'],
        ['de', 'Gelöschte Speicher: {erased} von {total}.'],
        ['de', 'Bis zum Ende des {days}. Tages'],
        ['de', '{planKey} Buchungen'],
        ['en', 'Start your {days}-day trial'],
        ['en', '{selected} of {total} selected'],
    ]) {
        test(`${locale}: not “${sentence}”`, () => {
            assert.deepEqual(numbersThatNeedSeveral(sentence, locale), []);
        });
    }

    const wrongIn = (catalogue, kept) =>
        readsWrongForOne(sentencesOf(catalogue), 'en', kept).wrong.length;

    test('a pair of sentences passes, and its one for several alone does not', () => {
        const [noticeOne, noticeMany] = ['{count} plan', '{count} plans'];
        assert.equal(wrongIn({ noticeOne, noticeMany }), 0);
        assert.equal(wrongIn({ trialOne: noticeOne, trial: noticeMany }), 0);
        assert.equal(wrongIn({ noticeMany }), 1);
        assert.equal(wrongIn({ trial: noticeMany }), 1);
    });

    test('it reads the sentence out with 1 in it', () => {
        assert.deepEqual(readsWrongForOne([['page.text', 'Told: {count} plans']], 'en').wrong, [
            'en page.text: “Told: 1 plans”',
        ]);
    });

    test('an exception is kept while its sentence needs it, and reported afterwards', () => {
        const kept = { 'page.text': FIXED };
        const read = (text) => readsWrongForOne([['page.text', text]], 'en', kept);
        assert.deepEqual(read('{count} plans'), { wrong: [], unneeded: [] });
        assert.deepEqual(read('Plans: {count}'), { wrong: [], unneeded: ['page.text'] });
    });
});
