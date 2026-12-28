// @requirement SC-ENTL-018 — An offer shown alongside a refusal is one the tenant could actually buy

import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { CatalogBundleUpsellResolver, givenPlanCatalogSource } from '../dist/billing/index.js';
import { FakeBundleRepository } from '../dist/testing/index.js';
import {
    catalogueWhere,
    discoveryWhere,
    planCatalogWhere,
} from './helpers/features-of-the-code.js';

// CatalogBundleUpsellResolver (#36) — default implementation of the
// UpsellOfferResolver port against published+marketed catalog bundles.
// Ranking: coverage (feature + uncovered requires, #35) before price.

let bundleRepo;

beforeEach(() => {
    bundleRepo = new FakeBundleRepository();
});

async function createLiveBundle({ bundleKey, features, monthlyNet, marketed = true }) {
    const bundle = await bundleRepo.create({ bundleKey, label: bundleKey });
    const draft = await bundleRepo.createDraft({
        bundleId: bundle.id,
        features,
        monthlyNet,
        compatibility: {},
        marketed,
    });
    return bundleRepo.publishDraft(draft.id, {
        publishedByUserId: null,
        publishedChanges: [],
        nonRegressive: true,
        validFrom: new Date('2026-01-01T00:00:00Z'),
        validUntil: null,
    });
}

describe('CatalogBundleUpsellResolver', () => {
    test('returns published+marketed bundles that contain the missing feature', async () => {
        const live = await createLiveBundle({
            bundleKey: 'TURNIERE',
            features: ['TOURNAMENT_MANAGEMENT'],
            monthlyNet: '7.90',
        });
        await createLiveBundle({
            bundleKey: 'FINANZEN',
            features: ['RECEIVABLES'],
            monthlyNet: '12.00',
        });

        const resolver = new CatalogBundleUpsellResolver(bundleRepo);
        const offers = await resolver.resolveOffers(['TOURNAMENT_MANAGEMENT'], 't1');

        assert.deepEqual(offers, [
            {
                bundleKey: 'TURNIERE',
                bundleVersionId: live.id,
                priceMonthlyNet: 7.9,
                currency: 'EUR',
                label: 'TURNIERE',
            },
        ]);
    });

    test('non-marketed and draft bundles are not offers', async () => {
        await createLiveBundle({
            bundleKey: 'INTERN',
            features: ['TOURNAMENT_MANAGEMENT'],
            monthlyNet: '1.00',
            marketed: false,
        });
        const stem = await bundleRepo.create({
            bundleKey: 'DRAFT_ONLY',
            label: 'Draft',
        });
        await bundleRepo.createDraft({
            bundleId: stem.id,
            features: ['TOURNAMENT_MANAGEMENT'],
            monthlyNet: '2.00',
            compatibility: {},
            marketed: true,
        });

        const resolver = new CatalogBundleUpsellResolver(bundleRepo);
        assert.deepEqual(await resolver.resolveOffers(['TOURNAMENT_MANAGEMENT'], 't1'), []);
    });

    test('without requires data the cheaper price wins', async () => {
        await createLiveBundle({
            bundleKey: 'TEUER',
            features: ['TOURNAMENT_MANAGEMENT'],
            monthlyNet: '14.90',
        });
        await createLiveBundle({
            bundleKey: 'GUENSTIG',
            features: ['TOURNAMENT_MANAGEMENT'],
            monthlyNet: '7.90',
        });

        const resolver = new CatalogBundleUpsellResolver(bundleRepo);
        const offers = await resolver.resolveOffers(['TOURNAMENT_MANAGEMENT'], 't1');
        assert.deepEqual(
            offers.map((o) => o.bundleKey),
            ['GUENSTIG', 'TEUER'],
        );
    });

    test('requires known (#35): combo bundle with dependency ranks before cheaper single bundle', async () => {
        // TOURNAMENT_MANAGEMENT requires RESOURCE_MANAGEMENT. SPORTPLATZ covers
        // both (14.90), TURNIERE only the feature (7.90) — SPORTPLATZ is the
        // better offer despite the higher price.
        await createLiveBundle({
            bundleKey: 'TURNIERE',
            features: ['TOURNAMENT_MANAGEMENT'],
            monthlyNet: '7.90',
        });
        await createLiveBundle({
            bundleKey: 'SPORTPLATZ',
            features: ['TOURNAMENT_MANAGEMENT', 'RESOURCE_MANAGEMENT', 'TRAINING_PLANNER'],
            monthlyNet: '14.90',
        });

        const resolver = new CatalogBundleUpsellResolver(
            bundleRepo,
            catalogueWhere({ TOURNAMENT_MANAGEMENT: ['RESOURCE_MANAGEMENT'] }),
        );
        const offers = await resolver.resolveOffers(['TOURNAMENT_MANAGEMENT'], 't1');
        assert.deepEqual(
            offers.map((o) => o.bundleKey),
            ['SPORTPLATZ', 'TURNIERE'],
        );
    });

    test('bundle that contains only the dependency (not the feature) is not an offer', async () => {
        await createLiveBundle({
            bundleKey: 'NUR_RESSOURCEN',
            features: ['RESOURCE_MANAGEMENT'],
            monthlyNet: '5.00',
        });

        const resolver = new CatalogBundleUpsellResolver(
            bundleRepo,
            catalogueWhere({ TOURNAMENT_MANAGEMENT: ['RESOURCE_MANAGEMENT'] }),
        );
        assert.deepEqual(await resolver.resolveOffers(['TOURNAMENT_MANAGEMENT'], 't1'), []);
    });

    test('currency comes from the optional currency token, default EUR', async () => {
        await createLiveBundle({
            bundleKey: 'TURNIERE',
            features: ['TOURNAMENT_MANAGEMENT'],
            monthlyNet: '7.90',
        });
        const resolver = new CatalogBundleUpsellResolver(bundleRepo, null, 'CHF');
        const offers = await resolver.resolveOffers(['TOURNAMENT_MANAGEMENT'], 't1');
        assert.equal(offers[0].currency, 'CHF');
    });

    test('priceless bundle (pricing override only) yields priceMonthlyNet null and ranks last', async () => {
        await createLiveBundle({
            bundleKey: 'OVERRIDE_ONLY',
            features: ['TOURNAMENT_MANAGEMENT'],
            monthlyNet: null,
        });
        await createLiveBundle({
            bundleKey: 'TURNIERE',
            features: ['TOURNAMENT_MANAGEMENT'],
            monthlyNet: '7.90',
        });

        const resolver = new CatalogBundleUpsellResolver(bundleRepo);
        const offers = await resolver.resolveOffers(['TOURNAMENT_MANAGEMENT'], 't1');
        assert.deepEqual(
            offers.map((o) => [o.bundleKey, o.priceMonthlyNet]),
            [
                ['TURNIERE', 7.9],
                ['OVERRIDE_ONLY', null],
            ],
        );
    });

    test('empty featureKeys → no offers, no repo access', async () => {
        const resolver = new CatalogBundleUpsellResolver(bundleRepo);
        assert.deepEqual(await resolver.resolveOffers([], 't1'), []);
    });
});

describe('what is offered where a feature was replaced', () => {
    /** The add-ons offered to a tenant refused for `missing`, where NEW replaces OLD. */
    async function offeredFor(missing, { entries = null, discovery, planCatalogs = null } = {}) {
        const resolver = new CatalogBundleUpsellResolver(
            bundleRepo,
            entries,
            null,
            discovery === undefined ? discoveryWhere({ NEW: 'OLD' }) : discovery,
            planCatalogs,
        );
        return (await resolver.resolveOffers([missing], 't1')).map((offer) => offer.bundleKey);
    }

    beforeEach(async () => {
        await createLiveBundle({ bundleKey: 'HOLDS_OLD', features: ['OLD'], monthlyNet: '5.00' });
        await createLiveBundle({ bundleKey: 'OTHER', features: ['EXPORT'], monthlyNet: '1.00' });
    });

    test('an add-on on sale under the old name is offered for the new feature', async () => {
        assert.deepEqual(await offeredFor('NEW'), ['HOLDS_OLD']);
    });

    test('an add-on on sale under the old name is offered for the old name too', async () => {
        assert.deepEqual(await offeredFor('OLD'), ['HOLDS_OLD']);
    });

    test('it is not offered where nothing says what was replaced', async () => {
        assert.deepEqual(await offeredFor('NEW', { discovery: null }), []);
    });

    test('none is offered for a feature planned only, which buying it would not grant', async () => {
        const entries = catalogueWhere({}, ['EXPORT']);
        assert.deepEqual(await offeredFor('EXPORT', { entries }), []);
    });

    for (const [who, inCatalogue, inEntries, offered] of [
        ['the plan catalogue alone', ['EXPORT'], [], []],
        ['the operator’s entry alone', [], ['EXPORT'], ['OTHER']],
        ['both', ['EXPORT'], ['EXPORT'], []],
    ]) {
        test(`beside a plan catalogue, a feature marked as planned only by ${who}: ${offered.length} offered`, async () => {
            assert.deepEqual(
                await offeredFor('EXPORT', {
                    entries: catalogueWhere({}, inEntries),
                    planCatalogs: givenPlanCatalogSource(planCatalogWhere(inCatalogue)),
                }),
                offered,
            );
        });
    }

    test('one that brings what the new feature needs under its old name ranks first', async () => {
        await createLiveBundle({
            bundleKey: 'BRINGS_BOTH',
            features: ['OLD', 'OLD_X'],
            monthlyNet: '9.00',
        });
        const offered = await offeredFor('NEW', {
            entries: catalogueWhere({ NEW: ['X'] }),
            discovery: discoveryWhere({ NEW: 'OLD', X: 'OLD_X' }),
        });
        assert.deepEqual(offered, ['BRINGS_BOTH', 'HOLDS_OLD']);
    });
});
