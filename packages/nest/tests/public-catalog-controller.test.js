// Smoke tests for PublicCatalogController. Direct instantiation instead of
// a full NestJS bootstrap — the controller is a pure mapping layer over
// PlanCatalog + FeatureUiRegistry, no side effects, no request lifecycle
// needed.

// @requirement SC-MKT-001 — A pricing page reads the published catalogue rather than computing prices
// @requirement SC-MKT-012 — The public catalogue answers even when something behind it is unavailable

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { PublicCatalogController, givenPlanCatalogSource } from '../dist/billing/index.js';
import { FakeBundleRepository } from '../dist/testing/index.js';
import {
    catalogueWhere,
    discoveryWhere,
    planCatalogWhere,
} from './helpers/features-of-the-code.js';
import { publishingCatalogue } from './helpers/publishing-catalogue.js';

const CATALOG = {
    schemaVersion: 1,
    app: { name: 'Test App' },
    currency: 'EUR',
    vatRate: 19,
    features: [
        { key: 'CORE_IDENTITY', label: 'Mitglieder', tier: 'CORE' },
        { key: 'WHATSAPP', label: 'WhatsApp', tier: 'ADVANCED' },
        { key: 'BUNDLE_FEATURE_A', label: 'A', tier: 'PRO' },
        { key: 'BUNDLE_FEATURE_B', label: 'B', tier: 'PRO' },
        { key: 'PLANNED', label: 'Spaeter', plannedOnly: true },
    ],
    plans: [
        {
            id: 'STARTER',
            name: 'Starter',
            tagline: 'Klein',
            marketed: true,
            monthlyNet: 19,
            yearlyNet: 190,
            quotas: { users: 3, members: 250, storageGb: 2 },
            features: ['CORE_IDENTITY'],
        },
        {
            id: 'STANDARD',
            name: 'Standard',
            tagline: 'Mittel',
            marketed: true,
            popular: true,
            monthlyNet: 49,
            yearlyNet: 490,
            quotas: { users: 8, members: 1000, storageGb: 10 },
            features: ['CORE_IDENTITY', 'WHATSAPP'],
        },
        {
            id: 'ENTERPRISE',
            name: 'Enterprise',
            tagline: 'Sondervertrag',
            marketed: false,
            monthlyNet: null,
            yearlyNet: null,
            quotas: { users: -1, members: -1, storageGb: 500 },
            features: ['CORE_IDENTITY', 'WHATSAPP'],
        },
    ],
};

const REGISTRY = {
    CORE_IDENTITY: { label: 'Mitglieder', description: 'Stammdaten', icon: 'groups' },
    WHATSAPP: { label: 'WhatsApp', description: 'Messenger', icon: 'chat' },
    BUNDLE_FEATURE_A: { label: 'A', description: 'Bundle-A', icon: 'star' },
    BUNDLE_FEATURE_B: { label: 'B', description: 'Bundle-B', icon: 'star' },
    PLANNED: { label: 'Spaeter', description: 'Geplant', icon: 'schedule' },
};

// @requirement SC-PRIC-011 — A plan that is not marketed has no list price
test('listPlans returns only marketed plans in the generic format', async () => {
    const ctrl = new PublicCatalogController(givenPlanCatalogSource(CATALOG), REGISTRY);
    const plans = await ctrl.listPlans();

    assert.equal(plans.length, 2, 'ENTERPRISE must not be in the self-service list');
    const starter = plans.find((p) => p.id === 'STARTER');
    assert.deepEqual(starter.quotas, { users: 3, members: 250, storageGb: 2 });
    assert.equal(starter.popular, false);
    const standard = plans.find((p) => p.id === 'STANDARD');
    assert.equal(standard.popular, true);
    assert.equal(standard.monthlyNet, 49);
    assert.deepEqual(standard.features, ['CORE_IDENTITY', 'WHATSAPP']);

    assert.equal(
        plans.some((plan) => plan.id === 'ENTERPRISE'),
        false,
    );
});

// @requirement SC-PLAN-026 — A version is sold from the moment it is published, not from the next start
test('a plan published after the controller was built is listed at once, and a retired one is gone', async () => {
    const operator = publishingCatalogue(CATALOG);
    const ctrl = new PublicCatalogController(operator.source, REGISTRY);
    assert.deepEqual(
        (await ctrl.listPlans()).map((plan) => plan.id),
        ['STARTER', 'STANDARD'],
    );
    operator.publish({
        id: 'PREMIUM',
        name: 'Premium',
        tagline: '',
        marketed: true,
        monthlyNet: 99,
        yearlyNet: 990,
        quotas: {},
        features: [],
    });
    operator.retire('STARTER');

    const plans = await ctrl.listPlans();
    assert.deepEqual(
        plans.map((plan) => plan.id),
        ['STANDARD', 'PREMIUM'],
    );
});

// @requirement SC-PRIC-011 — A plan that is not marketed has no list price
test('a plan sold by negotiation is left out even when a figure is on file', async () => {
    // The fixture above prices ENTERPRISE at null, so its omission could be
    // read as "there was nothing to show". This one puts a real figure on it:
    // the plan is still absent, and no page can invent a price for something
    // it was never handed.
    const priced = {
        ...CATALOG,
        plans: CATALOG.plans.map((plan) =>
            plan.id === 'ENTERPRISE' ? { ...plan, monthlyNet: 999, yearlyNet: 9990 } : plan,
        ),
    };
    const plans = await new PublicCatalogController(
        givenPlanCatalogSource(priced),
        REGISTRY,
    ).listPlans();

    assert.equal(
        plans.some((plan) => plan.id === 'ENTERPRISE'),
        false,
        'a plan sold by negotiation reached a self-service list',
    );
    assert.equal(
        JSON.stringify(plans).includes('999'),
        false,
        'its figure reached the payload by another route',
    );
});

test('listFeatureRegistry returns the injected registry 1:1 without a CatalogEntry repo', async () => {
    const ctrl = new PublicCatalogController(givenPlanCatalogSource(CATALOG), REGISTRY);
    const reg = await ctrl.listFeatureRegistry();
    assert.equal(reg, REGISTRY);
});

test('listFeatureRegistry overlays the DB icon over the static registry icon (#13)', async () => {
    const fakeRepo = {
        async listFeatures() {
            return [
                // edited icon wins
                {
                    featureKey: 'MEMBERS',
                    icon: 'mdi-account-group',
                    label: 'MEMBERS',
                    description: null,
                    plannedOnly: false,
                },
                // icon=null → registry icon stays
                {
                    featureKey: 'SEPA',
                    icon: null,
                    label: 'SEPA',
                    description: null,
                    plannedOnly: false,
                },
                // discovered-only key (not in the static registry)
                {
                    featureKey: 'EXTRA',
                    icon: 'mdi-star',
                    label: 'Extra',
                    description: 'x',
                    plannedOnly: false,
                },
            ];
        },
    };
    const baseReg = {
        MEMBERS: { label: 'Mitglieder', description: 'd', icon: 'groups' },
        SEPA: { label: 'SEPA', description: 'd', icon: 'account_balance' },
    };
    // Constructor args: catalog, registry, marketingRepo, bundleRepo, catalogEntryRepo
    const ctrl = new PublicCatalogController(
        givenPlanCatalogSource(CATALOG),
        baseReg,
        null,
        null,
        fakeRepo,
    );
    const reg = await ctrl.listFeatureRegistry();
    assert.equal(reg.MEMBERS.icon, 'mdi-account-group'); // DB icon wins
    assert.equal(reg.MEMBERS.label, 'Mitglieder'); // label stays from registry
    assert.equal(reg.SEPA.icon, 'account_balance'); // icon=null → registry icon
    assert.equal(reg.EXTRA.icon, 'mdi-star'); // discovered-only key added
});

// requiresFeatures (#35): listBundles returns per bundle the uncovered
// dependencies (union of the requires of the contained features minus the
// bundle's own features) from the FeatureCatalogEntries.
async function createLiveBundle(bundleRepo, { bundleKey, features }) {
    const bundle = await bundleRepo.create({
        bundleKey,
        label: bundleKey,
    });
    const draft = await bundleRepo.createDraft({
        bundleId: bundle.id,
        features,
        monthlyNet: '9.90',
        compatibility: {},
        marketed: true,
    });
    return bundleRepo.publishDraft(draft.id, {
        publishedByUserId: null,
        publishedChanges: [],
        nonRegressive: true,
        validFrom: new Date('2026-01-01T00:00:00Z'),
        validUntil: null,
    });
}

test('listBundles returns requiresFeatures from the FeatureCatalogEntries (#35)', async () => {
    const bundleRepo = new FakeBundleRepository();
    // TURNIERE needs RESOURCE_MANAGEMENT from outside; SPORTPLATZ covers the
    // dependency itself (combo bundle) → no uncovered requires.
    await createLiveBundle(bundleRepo, {
        bundleKey: 'TURNIERE',
        features: ['TOURNAMENT_MANAGEMENT'],
    });
    await createLiveBundle(bundleRepo, {
        bundleKey: 'SPORTPLATZ',
        features: ['TOURNAMENT_MANAGEMENT', 'RESOURCE_MANAGEMENT'],
    });
    const catalogEntryRepo = {
        async listFeatures() {
            return [
                { featureKey: 'TOURNAMENT_MANAGEMENT', requires: ['RESOURCE_MANAGEMENT'] },
                { featureKey: 'RESOURCE_MANAGEMENT', requires: [] },
            ];
        },
    };
    const ctrl = new PublicCatalogController(
        givenPlanCatalogSource(CATALOG),
        REGISTRY,
        null,
        bundleRepo,
        catalogEntryRepo,
    );

    const bundles = await ctrl.listBundles();
    const turniere = bundles.find((b) => b.bundleKey === 'TURNIERE');
    assert.deepEqual(turniere.requiresFeatures, ['RESOURCE_MANAGEMENT']);
    const sportplatz = bundles.find((b) => b.bundleKey === 'SPORTPLATZ');
    assert.deepEqual(sportplatz.requiresFeatures, [], 'combo bundle is self-contained');
});

test('listBundles without a CatalogEntry repo: requiresFeatures stays empty (graceful)', async () => {
    const bundleRepo = new FakeBundleRepository();
    await createLiveBundle(bundleRepo, {
        bundleKey: 'TURNIERE',
        features: ['TOURNAMENT_MANAGEMENT'],
    });
    const ctrl = new PublicCatalogController(
        givenPlanCatalogSource(CATALOG),
        REGISTRY,
        null,
        bundleRepo,
    );

    const bundles = await ctrl.listBundles();
    assert.deepEqual(bundles[0].requiresFeatures, []);
});

// @requirement SC-MKT-040 — The public catalogue names a feature as it is granted today
describe('what /billing/plans and /billing/bundles call a feature that was replaced', () => {
    /** The two routes, where NEW replaces OLD unless `discovery` says otherwise. */
    function routes({
        planned = [],
        plans = [],
        needs = {},
        bundleRepo = null,
        discovery = discoveryWhere({ NEW: 'OLD' }),
        planCatalogs = givenPlanCatalogSource(planCatalogWhere(planned, plans)),
    }) {
        return new PublicCatalogController(
            planCatalogs,
            REGISTRY,
            null,
            bundleRepo,
            catalogueWhere(needs, planned),
            null,
            null,
            discovery,
        );
    }

    /** The add-on holding `features`, as `/billing/bundles` lists it. */
    async function listed(features, setup) {
        const bundleRepo = new FakeBundleRepository();
        await createLiveBundle(bundleRepo, { bundleKey: 'ADD_ON', features });
        const [bundle] = await routes({ ...setup, bundleRepo }).listBundles();
        return { features: bundle.features, requiresFeatures: bundle.requiresFeatures };
    }

    test('a plan names it by the new name, and keeps one planned only', async () => {
        const [plan] = await routes({
            planned: ['P'],
            plans: [{ id: 'STARTER', features: ['OLD', 'P'], quotas: {} }],
        }).listPlans();
        assert.deepEqual(plan.features, ['NEW', 'P']);
    });

    test('a plan keeps the old name while the new feature is planned only', async () => {
        const [plan] = await routes({
            planned: ['NEW'],
            plans: [{ id: 'STARTER', features: ['OLD'], quotas: {} }],
        }).listPlans();
        assert.deepEqual(plan.features, ['OLD']);
    });

    test('an add-on names it by the new name and needs what the new feature needs', async () => {
        assert.deepEqual(await listed(['OLD'], { needs: { NEW: ['X'], OLD: ['Y'] } }), {
            features: ['NEW'],
            requiresFeatures: ['X'],
        });
    });

    test('an add-on that holds what it needs under the old name needs nothing more', async () => {
        assert.deepEqual(await listed(['OLD', 'SIGN'], { needs: { SIGN: ['NEW'] } }), {
            features: ['NEW', 'SIGN'],
            requiresFeatures: [],
        });
    });

    test('an add-on that names one planned only still needs it', async () => {
        const needs = { SIGN: ['P'] };
        assert.deepEqual(await listed(['P', 'SIGN'], { needs, planned: ['P'] }), {
            features: ['P', 'SIGN'],
            requiresFeatures: ['P'],
        });
    });

    for (const [what, unread] of [
        ['nothing says what was replaced', { discovery: null }],
        [
            'the plan catalogue cannot be read',
            {
                planCatalogs: {
                    origin: 'database',
                    current: async () => {
                        throw new Error('the database does not answer');
                    },
                },
            },
        ],
    ]) {
        test(`${what}: an add-on is listed by the names its version holds`, async () => {
            assert.deepEqual(await listed(['OLD'], { needs: { OLD: ['Y'] }, ...unread }), {
                features: ['OLD'],
                requiresFeatures: ['Y'],
            });
        });
    }
});
