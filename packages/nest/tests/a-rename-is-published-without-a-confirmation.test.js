// Publishing a version asks to be confirmed where it takes something away. A
// version that writes a feature with the key that replaced its old one does not:
// whoever holds it is granted the feature by the new key either way. So the two
// versions are weighed by the names features go by today, read from the code's
// snapshot and the catalogue, and the rename is written down as what it is.
// Which feature has no code yet is said by the catalogue's entries and by the
// plan catalogue the grants are read from; either is enough for a loss.
//
// The same table is what the administration's dialog is held to
// (`packages/ui-vue/tests/component/a-rename-needs-no-confirmation.test.ts`).

import 'reflect-metadata';

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { Test } from '@nestjs/testing';

import { PlanCatalogModule } from '../dist/billing/index.js';
import {
    BundlesService,
    CatalogModule,
    PlanVersionsService,
    PlansService,
} from '../dist/catalog/index.js';
import { DISCOVERY_SNAPSHOT_TOKEN } from '../dist/discovery/index.js';
import { FakeBundleRepository, FakePlanRepository } from '../dist/testing/index.js';
import {
    VERSIONS_THAT_RENAME,
    cataloguing,
    changesNamed,
    declaring,
    namedIn,
    sidesOf,
} from '../../ui-vue/tests/support/versions-that-rename.mjs';

const OPERATOR = { publishedByUserId: 'op-1' };
const WARN_ONLY = { strictModeCheckMode: 'warn-only' };

/** What the code declares, as the catalogue module reads it. */
const snapshotOf = (replacing) => ({ features: declaring(replacing), quotas: [] });
/** The entries of the catalogue, in which `planned` have no code yet. */
const entriesOf = (planned) => ({
    listFeatures: async () => cataloguing(planned),
    listQuotas: async () => [],
});
/** The plan catalogue the grants are read from, in which `planned` have no code yet. */
const planCatalogOf = (planned = []) => ({
    currency: 'EUR',
    vatRate: 19,
    plans: [],
    features: planned.map((key) => ({ key, plannedOnly: true })),
});
const sourceOf = (planned) => ({ current: async () => planCatalogOf(planned) });

/** A plan with `previous` on sale and `draft` after it, and how the draft is published. */
async function planWith(sides, { snapshot, entries, catalogs = null }) {
    const repo = new FakePlanRepository();
    const service = new PlanVersionsService(
        repo,
        snapshot,
        WARN_ONLY,
        ...Array(2).fill(null),
        entries,
        ...Array(2).fill(null),
        catalogs,
    );
    return planOf(service, repo, sides);
}

async function planOf(service, repo, { previous, draft }) {
    const plan = await new PlansService(repo).createPlan({ planKey: 'PRO', label: 'Pro' });
    const put = async (version) =>
        (await service.createPlanDraft({ planId: plan.id, ...version })).planVersion.id;
    const publish = async (id, options) =>
        (await service.publishPlanVersion(id, { ...OPERATOR, ...options })).planVersion;
    await publish(await put(previous), { validFrom: '2026-01-01' });
    const id = await put(draft);
    return (options = {}) => publish(id, { validFrom: '2026-06-01', ...options });
}

/** The same for an add-on. */
async function addOnWith(sides, { snapshot, entries, catalogs = null }) {
    const service = new BundlesService(
        new FakeBundleRepository(),
        snapshot,
        WARN_ONLY,
        ...Array(3).fill(null),
        entries,
        ...Array(2).fill(null),
        catalogs,
    );
    return addOnOf(service, sides);
}

async function addOnOf(service, { previous, draft }) {
    const addOn = await service.createBundle({ bundleKey: 'EXTRA', label: 'Extra' });
    const put = async (version) =>
        (await service.createBundleDraft({ bundleId: addOn.id, ...version })).bundleVersion.id;
    const publish = async (id, options) =>
        (await service.publishBundleVersion(id, { ...OPERATOR, ...options })).bundleVersion;
    await publish(await put(previous), { validFrom: '2026-01-01' });
    const id = await put(draft);
    return (options = {}) => publish(id, { validFrom: '2026-06-01', ...options });
}

/** What the platform answers where `publish` is not confirmed: the version, or its refusal. */
const answerOf = (publish) =>
    publish().then(
        (version) => ({ version }),
        (error) => ({ refusal: error.getResponse() }),
    );

const [RENAMED] = VERSIONS_THAT_RENAME;
const NOT_BUILT_YET = VERSIONS_THAT_RENAME.find(({ planned }) => planned?.includes('NEW'));

for (const [kind, given, code] of [
    ['a plan', planWith, 'PLAN_VERSION_REGRESSION'],
    ['an add-on', addOnWith, 'BUNDLE_VERSION_REGRESSION'],
]) {
    // @requirement SC-PLAN-032 — A version that only renames a feature is published without a confirmation
    describe(`publishing a version of ${kind} that names features by other keys`, () => {
        for (const version of VERSIONS_THAT_RENAME) {
            test(`${version.what}: ${version.asks ? 'refused until confirmed' : 'published, and written down'}`, async () => {
                const publish = await given(sidesOf(version), {
                    snapshot: snapshotOf(version.replacing),
                    entries: entriesOf(version.planned),
                });

                const { version: published, refusal } = await answerOf(publish);

                assert.equal(refusal?.code, version.asks ? code : undefined);
                const said = version.asks ? refusal.changes : published.publishedChanges;
                assert.deepEqual(namedIn(said), changesNamed(version));

                if (version.asks) {
                    const confirmed = await publish({ forceRegressive: true });
                    assert.deepEqual(namedIn(confirmed.publishedChanges), changesNamed(version));
                }
            });
        }

        test('without a snapshot of the code the keys are compared as written', async () => {
            const publish = await given(sidesOf(RENAMED), {
                snapshot: null,
                entries: entriesOf([]),
            });

            const { refusal } = await answerOf(publish);

            assert.equal(refusal?.code, code);
        });

        for (const [what, entries] of [
            ['of an installation without entries', null],
            ['beside entries that do not say it', entriesOf([])],
        ]) {
            test(`the plan catalogue ${what} says that the new key has no code yet: refused`, async () => {
                const publish = await given(sidesOf(NOT_BUILT_YET), {
                    snapshot: snapshotOf(NOT_BUILT_YET.replacing),
                    entries,
                    catalogs: sourceOf(NOT_BUILT_YET.planned),
                });

                const { refusal } = await answerOf(publish);

                assert.equal(refusal?.code, code);
                assert.deepEqual(namedIn(refusal.changes), changesNamed(NOT_BUILT_YET));
            });
        }

        test('where nothing says that the new key has no code, it is a rename', async () => {
            const publish = await given(sidesOf(RENAMED), {
                snapshot: snapshotOf(RENAMED.replacing),
                entries: null,
                catalogs: null,
            });

            const { version } = await answerOf(publish);

            assert.deepEqual(namedIn(version.publishedChanges), changesNamed(RENAMED));
        });

        test('features that replace each other in a circle are refused with the circle', async () => {
            const publish = await given(sidesOf(RENAMED), {
                snapshot: snapshotOf({ NEW: ['OLD'], OLD: ['NEW'] }),
                entries: entriesOf([]),
            });

            const { refusal } = await answerOf(() => publish({ forceRegressive: true }));

            assert.equal(refusal?.code, 'FEATURE_REPLACES_CYCLE');
            assert.deepEqual(refusal.params, { cycle: 'OLD → NEW → OLD' });
        });
    });
}

// @requirement SC-PLAN-032 — A version that only renames a feature is published without a confirmation
test('an application wired without catalogue entries reads the plan catalogue it grants by', async () => {
    const plans = new FakePlanRepository();
    const application = await Test.createTestingModule({
        imports: [
            PlanCatalogModule.forRootWithCatalog(planCatalogOf(NOT_BUILT_YET.planned)),
            CatalogModule.forRoot({
                bundleRepository: new FakeBundleRepository(),
                planRepository: plans,
                ...WARN_ONLY,
                extraProviders: [
                    {
                        provide: DISCOVERY_SNAPSHOT_TOKEN,
                        useValue: snapshotOf(NOT_BUILT_YET.replacing),
                    },
                ],
            }),
        ],
    }).compile();

    const sides = sidesOf(NOT_BUILT_YET);
    const plan = await planOf(application.get(PlanVersionsService), plans, sides);
    const addOn = await addOnOf(application.get(BundlesService), sides);

    assert.equal((await answerOf(plan)).refusal?.code, 'PLAN_VERSION_REGRESSION');
    assert.equal((await answerOf(addOn)).refusal?.code, 'BUNDLE_VERSION_REGRESSION');
});
