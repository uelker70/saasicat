import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    coveredBundlesInSelection,
    resolveBundleCoverage,
    selectChargeableBundles,
} from '../dist/index.js';

// An add-on is covered when the plan or another booking already holds every
// one of its features; the answer names what holds them, so a refusal can say
// "already included in BUSINESS and Premium".

const PLAN = ['DMS', 'CALENDAR'];
const AUDIT = { bundleKey: 'AUDIT', features: ['AUDIT_TRAIL'] };
const ARCHIVE = { bundleKey: 'ARCHIVE', features: ['ARCHIVE', 'AUDIT_TRAIL'] };

const holderNames = (coverage) => [
    ...(coverage.byPlan ? ['plan'] : []),
    ...coverage.byBundles.map((bundle) => bundle.bundleKey),
];
const attribution = (coverage) =>
    coverage.heldFeatures.map(({ featureKey, heldBy }) => [
        featureKey,
        heldBy.kind === 'plan' ? 'plan' : heldBy.bundle.bundleKey,
    ]);

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('resolveBundleCoverage — one add-on beside the plan and the other bookings', () => {
    test('covered by the plan alone, which is named', () => {
        const coverage = resolveBundleCoverage({ features: ['DMS', 'CALENDAR'] }, PLAN, [AUDIT]);
        assert.equal(coverage.covered, true);
        assert.deepEqual(holderNames(coverage), ['plan']);
        assert.deepEqual(attribution(coverage), [
            ['DMS', 'plan'],
            ['CALENDAR', 'plan'],
        ]);
    });

    test('covered by another booking alone, which is named and the plan is not', () => {
        const coverage = resolveBundleCoverage({ features: ['AUDIT_TRAIL'] }, PLAN, [AUDIT]);
        assert.equal(coverage.covered, true);
        assert.deepEqual(holderNames(coverage), ['AUDIT']);
        assert.equal(coverage.byPlan, false);
    });

    test('covered by the plan and a booking together, both named', () => {
        const coverage = resolveBundleCoverage(
            { features: ['DMS', 'CALENDAR', 'AUDIT_TRAIL'] },
            PLAN,
            [AUDIT],
        );
        assert.equal(coverage.covered, true);
        assert.deepEqual(holderNames(coverage), ['plan', 'AUDIT']);
        assert.deepEqual(attribution(coverage), [
            ['DMS', 'plan'],
            ['CALENDAR', 'plan'],
            ['AUDIT_TRAIL', 'AUDIT'],
        ]);
    });

    test('a feature the plan and a booking both hold is the plan’s', () => {
        const coverage = resolveBundleCoverage({ features: ['DMS'] }, PLAN, [
            { bundleKey: 'DOCS', features: ['DMS'] },
        ]);
        assert.deepEqual(attribution(coverage), [['DMS', 'plan']]);
        assert.deepEqual(holderNames(coverage), ['plan']);
    });

    test('a feature two bookings hold is the first one’s; bookings are named in the order given', () => {
        const coverage = resolveBundleCoverage(
            { features: ['ARCHIVE', 'AUDIT_TRAIL'] },
            [],
            [AUDIT, ARCHIVE],
        );
        assert.deepEqual(attribution(coverage), [
            ['ARCHIVE', 'ARCHIVE'],
            ['AUDIT_TRAIL', 'AUDIT'],
        ]);
        assert.deepEqual(holderNames(coverage), ['AUDIT', 'ARCHIVE']);
    });

    test('every feature but one held elsewhere is not covered, and names what overlaps', () => {
        const coverage = resolveBundleCoverage(
            { features: ['DMS', 'CALENDAR', 'AUDIT_TRAIL', 'EXPORT'] },
            PLAN,
            [AUDIT],
        );
        assert.equal(coverage.covered, false);
        assert.deepEqual(holderNames(coverage), ['plan', 'AUDIT']);
        assert.deepEqual(
            coverage.heldFeatures.map((held) => held.featureKey),
            ['DMS', 'CALENDAR', 'AUDIT_TRAIL'],
        );
    });

    test('nothing in common is not covered and names nothing', () => {
        const coverage = resolveBundleCoverage({ features: ['EXPORT'] }, PLAN, [AUDIT]);
        assert.equal(coverage.covered, false);
        assert.deepEqual(coverage.heldFeatures, []);
        assert.deepEqual(holderNames(coverage), []);
    });

    test('an add-on without features — quotas only — is never covered', () => {
        const quotasOnly = { features: [], limits: { users: 5 } };
        const coverage = resolveBundleCoverage(quotasOnly, PLAN, [
            { bundleKey: 'SEATS', features: [], limits: { users: 5 } },
        ]);
        assert.equal(coverage.covered, false);
        assert.deepEqual(holderNames(coverage), []);
    });

    test('a feature listed twice is named once', () => {
        const coverage = resolveBundleCoverage({ features: ['DMS', 'DMS'] }, PLAN, []);
        assert.deepEqual(attribution(coverage), [['DMS', 'plan']]);
    });
});

// @requirement SC-BUN-075 — A covered add-on is refused, and one that overlaps in part is sold with a warning
describe('coveredBundlesInSelection — a selection measured against the plan and the rest of it', () => {
    const ids = (entries) => entries.map((entry) => entry.bundle.bundleVersionId);

    test('drops exactly the members selectChargeableBundles leaves out', () => {
        const selection = [
            { bundleVersionId: 'a', bundleKey: 'A', features: ['DMS'] },
            { bundleVersionId: 'b', bundleKey: 'B', features: ['EXPORT'] },
            { bundleVersionId: 'c', bundleKey: 'C', features: ['EXPORT', 'AUDIT_TRAIL'] },
        ];
        const kept = selectChargeableBundles(PLAN, selection).map((b) => b.bundleVersionId);
        const dropped = ids(coveredBundlesInSelection(PLAN, selection));
        assert.deepEqual(kept, ['c']);
        assert.deepEqual(dropped, ['a', 'b']);
    });

    test('under mutual coverage the earlier one in the selection order falls, named by the later', () => {
        const first = { bundleVersionId: 'y', bundleKey: 'Y', features: ['AUDIT_TRAIL'] };
        const second = { bundleVersionId: 'z', bundleKey: 'Z', features: ['AUDIT_TRAIL'] };
        for (const selection of [
            [first, second],
            [second, first],
        ]) {
            const [covered, ...rest] = coveredBundlesInSelection([], selection);
            assert.deepEqual(rest, []);
            assert.equal(covered.bundle.bundleVersionId, 'y');
            assert.equal(covered.coverage.covered, true);
            assert.deepEqual(holderNames(covered.coverage), ['Z']);
        }
    });

    test('sortOrder decides which of two mutually covering members falls', () => {
        const first = { bundleVersionId: 'z', bundleKey: 'Z', features: ['C'], sortOrder: 1 };
        const second = { bundleVersionId: 'y', bundleKey: 'Y', features: ['C'], sortOrder: 2 };
        const dropped = coveredBundlesInSelection([], [second, first]);
        assert.deepEqual(ids(dropped), ['z']);
    });

    test('a member is named against the kept members only, not one dropped before it', () => {
        const x = { bundleVersionId: 'x', bundleKey: 'X', features: ['C'] };
        const y = { bundleVersionId: 'y', bundleKey: 'Y', features: ['C', 'D'] };
        const z = { bundleVersionId: 'z', bundleKey: 'Z', features: ['C', 'D', 'E'] };
        const dropped = coveredBundlesInSelection([], [x, y, z]);
        assert.deepEqual(ids(dropped), ['x', 'y']);
        for (const entry of dropped) assert.deepEqual(holderNames(entry.coverage), ['Z']);
    });

    test('a member covered by the plan and a kept member names both', () => {
        const covered = { bundleVersionId: 'a', bundleKey: 'A', features: ['DMS', 'AUDIT_TRAIL'] };
        const kept = { bundleVersionId: 'b', bundleKey: 'B', features: ['AUDIT_TRAIL', 'EXPORT'] };
        const [entry] = coveredBundlesInSelection(PLAN, [covered, kept]);
        assert.equal(entry.bundle, covered);
        assert.deepEqual(holderNames(entry.coverage), ['plan', 'B']);
    });

    test('a partly overlapping member stays, and a selection without cover drops nothing', () => {
        const partly = { bundleVersionId: 'a', bundleKey: 'A', features: ['DMS', 'EXPORT'] };
        const quotasOnly = { bundleVersionId: 'b', bundleKey: 'B', features: [] };
        assert.deepEqual(coveredBundlesInSelection(PLAN, [partly, quotasOnly]), []);
        assert.deepEqual(coveredBundlesInSelection(PLAN, []), []);
    });
});
