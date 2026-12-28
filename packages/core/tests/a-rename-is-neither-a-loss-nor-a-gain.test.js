// A version that writes a feature with the key that replaced its old one takes
// nothing away and adds nothing. Two versions are compared by the names features
// go by today, and that a feature is written differently is said on a line of
// its own, which weighs nothing.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    classifyBundleVersionDiff,
    classifyPlanDiff,
    compareFeatures,
    standingNamesOfCatalogue,
} from '../dist/index.js';
import {
    VERSIONS_THAT_RENAME,
    cataloguing,
    changesNamed,
    declaring,
    namedIn,
    sidesOf,
} from '../../ui-vue/tests/support/versions-that-rename.mjs';

const namesFor = ({ replacing, planned }) =>
    standingNamesOfCatalogue(declaring(replacing), cataloguing(planned));

/** What the grants are read from, in which `planned` have no code yet and `built` have. */
const granting = (planned, built = []) => [
    ...planned.map((key) => ({ key, plannedOnly: true })),
    ...built.map((key) => ({ key })),
];

// @requirement SC-PLAN-032 — A version that only renames a feature is published without a confirmation
describe('what a newer version is said to change', () => {
    for (const [kind, classify] of [
        ['a plan', classifyPlanDiff],
        ['an add-on', classifyBundleVersionDiff],
    ]) {
        for (const version of VERSIONS_THAT_RENAME) {
            test(`of ${kind}: ${version.what}`, () => {
                const { previous, draft } = sidesOf(version);

                const { changes, nonRegressive } = classify(previous, draft, namesFor(version));

                assert.deepEqual(namedIn(changes), changesNamed(version));
                assert.equal(nonRegressive, !version.asks);
                for (const { field, direction } of changes) {
                    assert.equal(direction === 'NEUTRAL', field === 'features.renamed', field);
                }
            });
        }
    }

    test('without the names, the keys are compared as they were written', () => {
        assert.deepEqual(compareFeatures(['OLD', 'X'], ['NEW', 'X']), {
            added: ['NEW'],
            removed: ['OLD'],
            renamed: [],
        });
    });

    for (const [what, catalogued, granted] of [
        ['the entries alone', cataloguing(['NEW']), granting([], ['NEW'])],
        ['the plan catalogue’s features alone', cataloguing(), granting(['NEW'])],
        ['both', cataloguing(['NEW']), granting(['NEW'])],
    ]) {
        test(`a new key that ${what} mark as planned only replaces nothing`, () => {
            const names = standingNamesOfCatalogue(
                declaring({ NEW: ['OLD'] }),
                catalogued,
                granted,
            );

            assert.deepEqual(names(['OLD']), ['OLD']);
        });
    }

    test('where nothing is known of the code, a feature goes by the name it was written with', () => {
        const names = standingNamesOfCatalogue([], cataloguing(['P']));

        assert.deepEqual(names(['OLD', 'P']), ['OLD', 'P']);
    });
});
