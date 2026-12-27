import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ConfiguratorCatalogBuilder } from '../dist/billing/index.js';

// ConfiguratorCatalogBuilder — builds the onboarding catalog from live
// PlanVersions + app plan marketing. Since #49 without addon sources:
// only PlanVersions are sold (+ Bundles via the public catalog).

const SOURCES = {
    listLivePlans: async () => [
        {
            planId: 'STARTER',
            version: 3,
            monthlyNet: 19,
            yearlyNet: 190,
            features: ['CORE_IDENTITY'],
            quotas: { members: 250, storageGb: -1 },
            marketed: true,
        },
        {
            planId: 'INTERNAL',
            version: 1,
            monthlyNet: 0,
            yearlyNet: 0,
            features: [],
            quotas: { members: 1 },
            marketed: false,
        },
    ],
};

const MARKETING = {
    getCurrency: () => 'EUR',
    getVatRate: () => 19,
    listPlanMarketing: () => [
        {
            planId: 'STARTER',
            code: 'S',
            name: 'Starter',
            glyph: 'S',
            tagline: 'Klein',
            tags: [],
            popular: true,
        },
    ],
};

// @requirement SC-MKT-002 — Only plans an operator marked as marketed appear in self-service
describe('ConfiguratorCatalogBuilder', () => {
    test('maps marketed live PlanVersions onto models (incl. quota normalization)', async () => {
        const catalog = await new ConfiguratorCatalogBuilder().build({
            sources: SOURCES,
            marketing: MARKETING,
        });

        assert.equal('cycleDiscount' in catalog, false, "the yearly price is each model's own");
        assert.equal(catalog.currency, 'EUR');
        assert.equal(catalog.vatRate, 19);
        assert.equal(catalog.models.length, 1, 'non-marketed plans are dropped');

        const starter = catalog.models[0];
        assert.equal(starter.planId, 'STARTER');
        assert.equal(starter.popular, true);
        assert.deepEqual(starter.includedFeatureKeys, ['CORE_IDENTITY']);
        assert.equal(starter.quotaBase.members, 250);
        assert.equal(starter.quotaBase.storageGb, Number.MAX_SAFE_INTEGER, '-1 → MAX_SAFE_INTEGER');
    });

    // @requirement SC-MKT-037 — A pricing page shows a plan by its marketing entry, an add-on by its version's mark
    test('plan without a marketing entry is hidden', async () => {
        const catalog = await new ConfiguratorCatalogBuilder().build({
            sources: SOURCES,
            marketing: { ...MARKETING, listPlanMarketing: () => [] },
        });
        assert.equal(catalog.models.length, 0);
    });
});
