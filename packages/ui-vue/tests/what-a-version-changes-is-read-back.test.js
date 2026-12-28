// A refused publish says what the server found the version to change, and a
// rename is only readable with the keys beside the names.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { featuresWithKeys, versionChangesIn } from '../dist/client/index.js';

// @requirement SC-PLAN-032 — A version that only renames a feature is published without a confirmation
describe('what a refused publish found', () => {
    const removed = {
        field: 'features.removed',
        oldValue: ['X'],
        newValue: [],
        direction: 'REGRESSION',
    };
    const renamed = {
        field: 'features.renamed',
        oldValue: ['OLD'],
        newValue: ['NEW'],
        direction: 'NEUTRAL',
    };
    const refusal = (body) => ({ response: { status: 422, data: body } });

    test('is every change it names', () => {
        assert.deepEqual(versionChangesIn(refusal({ changes: [removed, renamed] })), [
            removed,
            renamed,
        ]);
    });

    for (const [what, body] of [
        ['a refusal for another reason', { code: 'PLAN_VERSION_ZERO_PRICE' }],
        ['a refusal without a body', null],
        ['changes that are no list', { changes: 'x' }],
        ['entries that are no change', { changes: [null, 'x', {}, { field: 1, direction: 'x' }] }],
    ]) {
        test(`is nothing in ${what}`, () => {
            assert.deepEqual(versionChangesIn(refusal(body)), []);
        });
    }
});

// @requirement SC-PLAN-032 — A version that only renames a feature is published without a confirmation
describe('the features of a rename', () => {
    const NAMES = { OLD: 'Vehicle search', NEW: 'Vehicle search', PLAIN: 'PLAIN' };

    for (const [what, keys, read] of [
        ['by name and key', ['OLD'], 'Vehicle search (OLD)'],
        ['by the key alone, where nothing names it', ['X'], 'X'],
        ['by the key once, where it is named by its key', ['PLAIN'], 'PLAIN'],
        ['one after the other', ['NEW', 'X'], 'Vehicle search (NEW), X'],
    ]) {
        test(`are read ${what}`, () => {
            assert.equal(
                featuresWithKeys(keys, (key) => NAMES[key]),
                read,
            );
        });
    }
});
