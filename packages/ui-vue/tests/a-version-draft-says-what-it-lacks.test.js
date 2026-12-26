// What keeps a version's draft from being saved or published, and what the
// server's check of it says, in the operator's words.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    describeStrictModeHint,
    SA_MESSAGES,
    FIELD_OF_DRAFT_PROBLEM,
    problemsOfPublishing,
    problemsOfSaving,
    strictModeWarningsIn,
} from '../dist/index.js';

const complete = {
    monthlyNet: '19.90',
    yearlyNet: '199.00',
    validFrom: '2099-03-01',
    validUntil: null,
    changeNote: 'Dearer',
};

describe('publishing', () => {
    test('a complete draft lacks nothing', () => {
        assert.deepEqual(problemsOfPublishing(complete), []);
    });

    for (const [name, change, expected] of [
        ['an unreadable monthly price', { monthlyNet: 'x' }, ['monthly-price-unreadable']],
        ['an unreadable yearly price', { yearlyNet: 'x' }, ['yearly-price-unreadable']],
        ['no price at all, which the server judges', { monthlyNet: null, yearlyNet: null }, []],
        ['no first day', { validFrom: null }, ['valid-from-missing']],
        ['no note', { changeNote: '' }, ['change-note-missing']],
        ['a note of blanks', { changeNote: ' \n ' }, ['change-note-missing']],
        [
            'a last day before the first',
            { validUntil: '2099-02-28' },
            ['valid-until-not-after-valid-from'],
        ],
        [
            'a last day on the first',
            { validUntil: '2099-03-01' },
            ['valid-until-not-after-valid-from'],
        ],
        ['a last day after the first', { validUntil: '2099-03-02' }, []],
        [
            'everything at once, in the order of the form',
            { monthlyNet: 'x', yearlyNet: 'y', validFrom: null, changeNote: '' },
            [
                'monthly-price-unreadable',
                'yearly-price-unreadable',
                'valid-from-missing',
                'change-note-missing',
            ],
        ],
    ]) {
        test(name, () => {
            assert.deepEqual(problemsOfPublishing({ ...complete, ...change }), expected);
        });
    }
});

describe('saving', () => {
    test('a draft may lack its first day and its note', () => {
        assert.deepEqual(problemsOfSaving({ ...complete, validFrom: null, changeNote: '' }), []);
    });

    test('a version that is published already may not', () => {
        assert.deepEqual(problemsOfSaving({ ...complete, validFrom: null, changeNote: '' }, true), [
            'valid-from-missing',
            'change-note-missing',
        ]);
    });

    test('nothing unreadable is saved', () => {
        assert.deepEqual(problemsOfSaving({ ...complete, monthlyNet: 'x' }), [
            'monthly-price-unreadable',
        ]);
    });
});

test('every problem has its field and its sentence', () => {
    const { problems } = SA_MESSAGES.de.versionDraft;
    assert.deepEqual(Object.keys(FIELD_OF_DRAFT_PROBLEM).sort(), Object.keys(problems).sort());
});

describe('what the check of a version found', () => {
    const { hints } = SA_MESSAGES.de.versionDraft;
    const labels = {
        features: { export: 'Export', seats: 'Plätze buchen' },
        quotas: { seats: 'Plätze' },
        plans: { PRO: 'Professional' },
    };
    const said = (code, value) =>
        describeStrictModeHint({ code, message: 'for the developer', value }, hints, labels);

    test('names what it is about as the catalogue does', () => {
        assert.match(said('BUNDLE_FEATURE_UNKNOWN', 'export'), /„Export“/);
        assert.match(said('BUNDLE_PLAN_KEY_UNKNOWN', 'PRO'), /„Professional“/);
    });

    test('a feature and a quota of the same key keep their own names', () => {
        assert.match(said('PLAN_FEATURE_NOT_APPROVED', 'seats'), /„Plätze buchen“/);
        assert.match(said('QUOTA_NOT_APPROVED', 'seats'), /„Plätze“/);
    });

    test('names the key where there is no other name', () => {
        assert.match(said('QUOTA_MISSING', 'gone'), /„gone“/);
        assert.match(
            describeStrictModeHint({ code: 'QUOTA_MISSING', message: 'm', value: 'gone' }, hints),
            /„gone“/,
        );
    });

    test('a code nobody wrote a sentence for keeps the server’s', () => {
        assert.equal(said('SOMETHING_NEW', 'x'), 'for the developer');
        assert.equal(said('toString', 'x'), 'for the developer');
        assert.equal(said('QUOTA_MISSING', undefined), 'for the developer');
    });

    test('is read from the answer that refused the version', () => {
        const warning = { code: 'QUOTA_MISSING', message: 'm', value: 'x' };
        const refusal = (body) => Object.assign(new Error('refused'), { status: 422, body });
        assert.deepEqual(strictModeWarningsIn(refusal({ warnings: [warning] })), [warning]);
        assert.deepEqual(strictModeWarningsIn(refusal({ warnings: [null, 'x', {}] })), []);
        assert.deepEqual(strictModeWarningsIn(refusal({ warnings: 'x' })), []);
        assert.deepEqual(strictModeWarningsIn(refusal({})), []);
        assert.deepEqual(strictModeWarningsIn(new Error('offline')), []);
    });
});
