// A plan or an add-on on sale holds its features by the names its version was
// written with. What a catalogue shows for them are the names they go by today:
// one that was replaced by the ones that replaced it, once those have code.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    buildReplacedByIndex,
    featuresAsGranted,
    replacesCycleIn,
    standingNamesOf,
} from '../dist/index.js';
import { declaring } from '../../ui-vue/tests/support/versions-that-rename.mjs';

const RENAMED = { NEW: ['OLD'] };
const CHAIN = { B: ['A'], C: ['B'] };
const SPLIT = { A: ['OLD'], B: ['OLD'] };

// @requirement SC-MKT-040 — The public catalogue names a feature as it is granted today
describe('the names a catalogue shows features by', () => {
    for (const [what, features, names, { replacing = RENAMED, planned = [] } = {}] of [
        ['a feature that was replaced', ['OLD'], ['NEW']],
        ['a replaced feature beside the one that replaced it', ['OLD', 'NEW'], ['NEW']],
        ['a replaced feature among others, in its place', ['X', 'OLD', 'Y'], ['X', 'NEW', 'Y']],
        ['a feature replaced twice over', ['A'], ['C'], { replacing: CHAIN }],
        [
            'one replaced by way of a name that never had code',
            ['A'],
            ['C'],
            { replacing: CHAIN, planned: ['B'] },
        ],
        [
            'one replaced twice over, the last without code yet',
            ['A'],
            ['B'],
            { replacing: CHAIN, planned: ['C'] },
        ],
        ['one split in two', ['OLD'], ['A', 'B'], { replacing: SPLIT }],
        [
            'one split in two, a part without code yet',
            ['OLD'],
            ['OLD', 'A'],
            { replacing: SPLIT, planned: ['B'] },
        ],
        ['one whose successor has no code yet', ['OLD'], ['OLD'], { planned: ['NEW'] }],
        ['one planned only that the plan names itself', ['P'], ['P'], { planned: ['P'] }],
        ['a feature nothing replaced', ['OLD', 'X'], ['OLD', 'X'], { replacing: {} }],
        ['no feature at all', [], []],
    ]) {
        test(`${what}: named as granted, and the same when named again`, () => {
            const granted = featuresAsGranted(buildReplacedByIndex(declaring(replacing)), (key) =>
                planned.includes(key),
            );

            const named = standingNamesOf(features, granted);

            assert.deepEqual(named, names);
            assert.deepEqual(standingNamesOf(named, granted), names);
        });
    }
});

describe('features that replace each other in a circle', () => {
    for (const [what, replacing, cycle] of [
        ['two that were renamed there and back', { B: ['A'], A: ['B'] }, ['A', 'B', 'A']],
        [
            'three in a row, reached from outside',
            { A: ['OLD', 'C'], B: ['A'], C: ['B'] },
            ['A', 'B', 'C', 'A'],
        ],
        ['a chain', CHAIN, null],
        ['a split that is merged again', { A: ['OLD'], B: ['OLD'], C: ['A', 'B'] }, null],
        ['a feature that names itself', { A: ['A'] }, null],
        ['none at all', {}, null],
    ]) {
        test(`${what}: ${cycle ? 'named, and refused as an index' : 'no circle'}`, () => {
            const declared = declaring(replacing);

            assert.deepEqual(replacesCycleIn(declared), cycle);
            if (cycle) {
                assert.throws(
                    () => buildReplacedByIndex(declared),
                    (error) => error.message.includes(cycle.join(' → ')),
                );
            } else {
                assert.doesNotThrow(() => buildReplacedByIndex(declared));
            }
        });
    }
});
