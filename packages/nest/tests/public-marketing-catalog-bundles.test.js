import { describe, test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import {
    PublicMarketingCatalogService,
    buildPublicMarketingCatalogController,
} from '../dist/catalog/index.js';
import { FakeBundleRepository, FakePlanRepository } from '../dist/testing/index.js';
import { catalogueWhere, discoveryWhere } from './helpers/features-of-the-code.js';

// PublicMarketingCatalogService — bundles path (P11.7.3 + P11.7.4).
// The service returns one `PublicMarketingBundle` entry per live
// BundleVersion with `compatiblePlanKeys`. The filter (which bundles a
// tenant can buy) runs client-side in the tenant self-service UI; the
// backend returns them all.

const NOOP_PROMOTION_REPO = {
    list: async () => [],
};

class FakePromotionRepo {
    constructor(rows = []) {
        this.rows = rows;
    }
    async list() {
        return this.rows;
    }
}

class FakeMarketingProjectionRepo {
    constructor() {
        this.rows = [];
    }
    async findByTarget(targetType, targetVersionId, locale) {
        return (
            this.rows.find(
                (r) =>
                    r.targetType === targetType &&
                    r.targetVersionId === targetVersionId &&
                    r.locale === locale,
            ) ?? null
        );
    }
    set({
        targetType,
        targetVersionId,
        locale,
        displayLabel,
        description,
        visible = true,
        priceTag = null,
    }) {
        this.rows.push({
            targetType,
            targetVersionId,
            locale,
            displayLabel,
            description,
            visible,
            priceTag,
        });
    }
}

let bundleRepo;
let planRepo;
let marketingRepo;
let service;

beforeEach(() => {
    bundleRepo = new FakeBundleRepository();
    planRepo = new FakePlanRepository();
    marketingRepo = new FakeMarketingProjectionRepo();
    service = new PublicMarketingCatalogService(
        planRepo,
        marketingRepo,
        NOOP_PROMOTION_REPO,
        null, // catalogEntryRepo
        bundleRepo,
    );
});

async function createLiveBundle({ bundleKey, stem = {}, ...version } = {}) {
    const bundle = await bundleRepo.create({
        bundleKey,
        label: bundleKey,
        ...stem,
    });
    return publishVersion(bundle.id, version);
}

async function publishVersion(
    bundleId,
    {
        features = ['F'],
        monthlyNet = '9.90',
        marketed = true,
        compatibility = {},
        changeNote = '',
        validFrom = new Date('2026-01-01T00:00:00Z'),
        validUntil = null,
    } = {},
) {
    const draft = await bundleRepo.createDraft({
        bundleId,
        features,
        monthlyNet,
        compatibility,
        marketed,
        changeNote,
    });
    return bundleRepo.publishDraft(draft.id, {
        publishedByUserId: null,
        publishedChanges: [],
        nonRegressive: true,
        validFrom,
        validUntil,
    });
}

describe('PublicMarketingCatalogService — Bundles', () => {
    test('getCatalog returns empty bundles[] without a BundleRepository', async () => {
        const svc = new PublicMarketingCatalogService(
            planRepo,
            marketingRepo,
            NOOP_PROMOTION_REPO,
            null,
            null, // no BundleRepository
        );
        const cat = await svc.getCatalog('de', 'EUR', 19);
        assert.deepEqual(cat.bundles, []);
    });

    test('getCatalog returns published live bundles with compatiblePlanKeys', async () => {
        await createLiveBundle({
            bundleKey: 'COMMUNICATION_PRO',
            features: ['CAMPAIGNS', 'WHATSAPP'],
            monthlyNet: '15.00',
            compatibility: { planIds: ['PRO'] },
        });
        await createLiveBundle({
            bundleKey: 'FINANCE_PLUS',
            features: ['RECEIVABLES'],
            monthlyNet: '12.00',
            compatibility: { planIds: ['STANDARD', 'PRO'] },
        });

        const cat = await service.getCatalog('de', 'EUR', 19);
        assert.equal(cat.bundles.length, 2);
        const comm = cat.bundles.find((b) => b.bundleKey === 'COMMUNICATION_PRO');
        assert.ok(comm);
        assert.equal(comm.monthlyNet, 15);
        assert.deepEqual(comm.features, ['CAMPAIGNS', 'WHATSAPP']);
        assert.deepEqual(comm.compatiblePlanKeys, ['PRO']);

        const fin = cat.bundles.find((b) => b.bundleKey === 'FINANCE_PLUS');
        assert.deepEqual(fin.compatiblePlanKeys, ['STANDARD', 'PRO']);
    });

    test('requiresFeatures (#35): uncovered requires of the bundle features from the FeatureCatalogEntries', async () => {
        await createLiveBundle({ bundleKey: 'TURNIERE', features: ['TOURNAMENT_MANAGEMENT'] });
        await createLiveBundle({
            bundleKey: 'SPORTPLATZ',
            features: ['TOURNAMENT_MANAGEMENT', 'RESOURCE_MANAGEMENT'],
        });
        const catalogEntryRepo = {
            listFeatures: async () => [
                {
                    featureKey: 'TOURNAMENT_MANAGEMENT',
                    requires: ['RESOURCE_MANAGEMENT'],
                    label: 'Turniere',
                    sortOrder: 0,
                    i18n: {},
                },
            ],
            listQuotas: async () => [],
        };
        const svc = new PublicMarketingCatalogService(
            planRepo,
            marketingRepo,
            NOOP_PROMOTION_REPO,
            catalogEntryRepo,
            bundleRepo,
        );

        const cat = await svc.getCatalog('de', 'EUR', 19);
        const turniere = cat.bundles.find((b) => b.bundleKey === 'TURNIERE');
        assert.deepEqual(turniere.requiresFeatures, ['RESOURCE_MANAGEMENT']);
        const sportplatz = cat.bundles.find((b) => b.bundleKey === 'SPORTPLATZ');
        assert.deepEqual(sportplatz.requiresFeatures, [], 'combo bundle is self-contained');
    });

    test('requiresFeatures without a CatalogEntryRepository: empty (graceful)', async () => {
        await createLiveBundle({ bundleKey: 'TURNIERE', features: ['TOURNAMENT_MANAGEMENT'] });
        const cat = await service.getCatalog('de', 'EUR', 19);
        assert.deepEqual(cat.bundles[0].requiresFeatures, []);
    });

    // @requirement SC-MKT-037 — A pricing page shows a plan by its marketing entry, an add-on by its version's mark
    test('getCatalog filters out non-marketed bundles', async () => {
        await createLiveBundle({ bundleKey: 'INTERN_ONLY', marketed: false });
        await createLiveBundle({ bundleKey: 'PUBLIC', marketed: true });

        const cat = await service.getCatalog('de', 'EUR', 19);
        assert.equal(cat.bundles.length, 1);
        assert.equal(cat.bundles[0].bundleKey, 'PUBLIC');
    });

    test('getCatalog filters out bundles with MarketingProjection visible=false', async () => {
        const hidden = await createLiveBundle({ bundleKey: 'HIDDEN_BUNDLE' });
        await createLiveBundle({ bundleKey: 'PUBLIC_BUNDLE' });
        marketingRepo.set({
            targetType: 'BUNDLE',
            targetVersionId: hidden.id,
            locale: 'de',
            displayLabel: 'Hidden',
            description: 'Nicht sichtbar',
            visible: false,
        });

        const cat = await service.getCatalog('de', 'EUR', 19);
        assert.deepEqual(
            cat.bundles.map((b) => b.bundleKey),
            ['PUBLIC_BUNDLE'],
        );
    });

    test('getCatalog ignores drafts (only live = published+not-superseded)', async () => {
        const bundle = await bundleRepo.create({
            bundleKey: 'DRAFT_ONLY',
            label: 'D',
        });
        await bundleRepo.createDraft({ bundleId: bundle.id, features: ['X'] });

        const cat = await service.getCatalog('de', 'EUR', 19);
        assert.deepEqual(cat.bundles, []);
    });

    test('i18n: MarketingProjection overrides label + fills description (matching locale)', async () => {
        const bv = await createLiveBundle({ bundleKey: 'COMMUNICATION_PRO' });
        marketingRepo.set({
            targetType: 'BUNDLE',
            targetVersionId: bv.id,
            locale: 'en',
            displayLabel: 'Communication Pro',
            description: 'Campaigns, WhatsApp, correspondence for active communities.',
        });
        marketingRepo.set({
            targetType: 'BUNDLE',
            targetVersionId: bv.id,
            locale: 'de',
            displayLabel: 'Communication Pro DE',
            description: 'Kampagnen, WhatsApp und Korrespondenz für aktive Vereine.',
        });

        const en = await service.getCatalog('en', 'EUR', 19);
        assert.equal(en.bundles[0].label, 'Communication Pro');
        assert.equal(
            en.bundles[0].description,
            'Campaigns, WhatsApp, correspondence for active communities.',
        );

        const de = await service.getCatalog('de', 'EUR', 19);
        assert.equal(de.bundles[0].label, 'Communication Pro DE');
    });

    // @requirement SC-MKT-005 — Marketing text falls back to the default language rather than appearing empty
    test('i18n: falls back to DE projection when locale is missing', async () => {
        const bv = await createLiveBundle({ bundleKey: 'FINANCE_PLUS', monthlyNet: '12.00' });
        marketingRepo.set({
            targetType: 'BUNDLE',
            targetVersionId: bv.id,
            locale: 'de',
            displayLabel: 'Finance Plus DE',
            description: 'Erweiterte Finanzfunktionen.',
        });
        // No `tr` projection — should fall back to DE.
        const tr = await service.getCatalog('tr', 'EUR', 19);
        assert.equal(tr.bundles[0].label, 'Finance Plus DE');
        assert.equal(tr.bundles[0].description, 'Erweiterte Finanzfunktionen.');
    });

    test('bundle promotions are resolved with targetType=BUNDLE', async () => {
        await createLiveBundle({ bundleKey: 'FINANCE_PLUS', monthlyNet: '12.00' });
        const promoRepo = new FakePromotionRepo([
            {
                id: 'promo-bundle',
                internalLabel: 'Bundle Promo',
                type: 'percent',
                value: 50,
                appliesTo: ['FINANCE_PLUS'],
                targetType: 'BUNDLE',
                billingCycle: 'both',
                validFrom: '2026-01-01',
                validTo: '2026-12-31',
                priority: 10,
                onlyLocales: null,
                requiresCoupon: false,
                codes: [],
                color: '#118866',
                i18n: { de: { badge: 'Bundle Deal', fineprint: 'Nur kurze Zeit' } },
                createdAt: '2026-01-01T00:00:00.000Z',
                updatedAt: '2026-01-01T00:00:00.000Z',
            },
        ]);
        const svc = new PublicMarketingCatalogService(
            planRepo,
            marketingRepo,
            promoRepo,
            null,
            bundleRepo,
        );

        const cat = await svc.getCatalog('de', 'EUR', 19, new Date('2026-06-01'));
        assert.equal(cat.bundles[0].promo.badge, 'Bundle Deal');
        assert.equal(cat.bundles[0].promo.discountedMonthlyNet, 6);

        // The fine print may state a condition of the price, so an English reader
        // reads the German one rather than none.
        promoRepo.rows[0].i18n.en = { badge: 'Add-on deal' };
        const english = await svc.getCatalog('en', 'EUR', 19, new Date('2026-06-01'));
        assert.equal(english.bundles[0].promo.badge, 'Add-on deal');
        assert.equal(english.bundles[0].promo.fineprint, 'Nur kurze Zeit');
    });

    // @requirement SC-MKT-010 — Exactly one promotion applies to a given plan, language and rhythm
    describe('a promotion the price it meets cannot bear', () => {
        async function promoOn(type, value) {
            await createLiveBundle({ bundleKey: 'FINANCE_PLUS', monthlyNet: '12.00' });
            const promoRepo = new FakePromotionRepo([
                {
                    id: 'promo-bundle',
                    internalLabel: 'Bundle Promo',
                    type,
                    value,
                    appliesTo: ['FINANCE_PLUS'],
                    targetType: 'BUNDLE',
                    billingCycle: 'both',
                    validFrom: '2026-01-01',
                    validTo: '2026-12-31',
                    priority: 10,
                    onlyLocales: null,
                    requiresCoupon: false,
                    codes: [],
                    color: '#118866',
                    i18n: { de: { badge: 'Bundle Deal' } },
                    createdAt: '2026-01-01T00:00:00.000Z',
                    updatedAt: '2026-01-01T00:00:00.000Z',
                },
            ]);
            const svc = new PublicMarketingCatalogService(
                planRepo,
                marketingRepo,
                promoRepo,
                null,
                bundleRepo,
            );
            const cat = await svc.getCatalog('de', 'EUR', 19, new Date('2026-06-01'));
            return cat.bundles[0].promo;
        }

        test('a percentage above 100 shows the add-on free, never at a negative price', async () => {
            assert.equal((await promoOn('percent', 150)).discountedMonthlyNet, 0);
        });

        test('an intro price above the price shows no promotion at all', async () => {
            assert.equal(await promoOn('intro', { price: 20, months: 1 }), null);
        });
    });
});

// What an operator writes at an add-on, in German with an English translation,
// and what a marketing entry of its version says in place of it.
const ADD_ON = { label: 'Kampagnen', description: 'Rundschreiben an alle Mitglieder.' };
const ADD_ON_EN = { label: 'Campaigns', description: 'Newsletters to every member.' };
const ENTRY_DE = { label: 'Kampagnen Plus', description: 'Rundschreiben, jetzt mit Vorlagen.' };
const ENTRY_EN = { label: 'Campaigns Plus', description: 'Newsletters, now with templates.' };

async function sellCampaigns({ i18n = {}, entries = {}, ...stem } = {}) {
    const version = await createLiveBundle({
        bundleKey: 'CAMPAIGNS',
        stem: { ...ADD_ON, i18n, ...stem },
    });
    for (const [locale, { label, ...entry }] of Object.entries(entries)) {
        marketingRepo.set({
            targetType: 'BUNDLE',
            targetVersionId: version.id,
            locale,
            displayLabel: label,
            ...entry,
        });
    }
    return version;
}

async function readsOf(locale, day) {
    const [card] = (await service.getCatalog(locale, 'EUR', 19, day)).bundles;
    return { label: card.label, description: card.description };
}

// @requirement SC-MKT-038 — An add-on's name and description on a pricing page are in the reader's language first
describe('the name and the description of an add-on', () => {
    const BLANK = { label: ' ', description: '' };

    for (const [what, locale, { i18n, entries }, reads] of [
        [
            'the entry in their language, before the translation',
            'en',
            { i18n: { en: ADD_ON_EN }, entries: { de: ENTRY_DE, en: ENTRY_EN } },
            ENTRY_EN,
        ],
        [
            'the translation, before an entry in German',
            'en',
            { i18n: { en: ADD_ON_EN }, entries: { de: ENTRY_DE } },
            ADD_ON_EN,
        ],
        [
            'a translated name beside the description of the German entry',
            'en',
            { i18n: { en: { label: ADD_ON_EN.label } }, entries: { de: ENTRY_DE } },
            { label: ADD_ON_EN.label, description: ENTRY_DE.description },
        ],
        [
            'a translated description below the name of the German entry',
            'en',
            { i18n: { en: { description: ADD_ON_EN.description } }, entries: { de: ENTRY_DE } },
            { label: ENTRY_DE.label, description: ADD_ON_EN.description },
        ],
        [
            'the German entry where the translation is blank',
            'en',
            { i18n: { en: BLANK }, entries: { de: ENTRY_DE } },
            ENTRY_DE,
        ],
        ['the translation where there is no entry', 'en', { i18n: { en: ADD_ON_EN } }, ADD_ON_EN],
        [
            'a translated name beside the German description',
            'en',
            { i18n: { en: { label: ADD_ON_EN.label } } },
            { label: ADD_ON_EN.label, description: ADD_ON.description },
        ],
        [
            'a translated description below the German name',
            'en',
            { i18n: { en: { description: ADD_ON_EN.description } } },
            { label: ADD_ON.label, description: ADD_ON_EN.description },
        ],
        ['the German texts where the translation is blank', 'en', { i18n: { en: BLANK } }, ADD_ON],
        ['the German texts where nothing is translated', 'en', {}, ADD_ON],
        [
            'the translation for what an entry in their language leaves blank',
            'en',
            { i18n: { en: ADD_ON_EN }, entries: { en: BLANK } },
            ADD_ON_EN,
        ],
        [
            'in German the German entry',
            'de',
            { i18n: { en: ADD_ON_EN }, entries: { de: ENTRY_DE, en: ENTRY_EN } },
            ENTRY_DE,
        ],
        [
            'in German the add-on’s own texts, whatever is written in English',
            'de',
            { i18n: { en: ADD_ON_EN }, entries: { en: ENTRY_EN } },
            ADD_ON,
        ],
        [
            'in German the texts the operator edits, not a translation no form shows',
            'de',
            { i18n: { de: { label: 'Alt', description: 'Aus einem Import' } } },
            ADD_ON,
        ],
        [
            'in a language nobody wrote in, the German entry',
            'tr',
            { i18n: { en: ADD_ON_EN }, entries: { de: ENTRY_DE, en: ENTRY_EN } },
            ENTRY_DE,
        ],
        [
            'in a language nobody wrote in, the German texts rather than the English ones',
            'tr',
            { i18n: { en: ADD_ON_EN }, entries: { en: ENTRY_EN } },
            ADD_ON,
        ],
    ]) {
        test(`a prospect reads ${what}`, async () => {
            await sellCampaigns({ i18n, entries });
            assert.deepEqual(await readsOf(locale), reads);
        });
    }

    test('an add-on nobody described has an empty description, in every language', async () => {
        await sellCampaigns({ description: null });
        assert.equal((await readsOf('de')).description, '');
        assert.equal((await readsOf('en')).description, '');
    });

    test('the price tag stays that of the entry shown, whichever text stands beside it', async () => {
        await sellCampaigns({
            i18n: { en: ADD_ON_EN },
            entries: { de: { ...ENTRY_DE, priceTag: 'ab 9 €' } },
        });
        const [card] = (await service.getCatalog('en', 'EUR', 19, ASOF)).bundles;
        assert.equal(card.label, ADD_ON_EN.label);
        assert.equal(card.priceTag, 'ab 9 €');
    });

    test('are read with the add-ons, and only a day asked for reads what is on sale now', async () => {
        await sellCampaigns({ i18n: { en: ADD_ON_EN } });
        await createLiveBundle({ bundleKey: 'STORAGE' });
        let reads = {};
        const counted = (repo) =>
            new Proxy(repo, {
                get(target, name) {
                    const member = target[name];
                    if (typeof member !== 'function') return member;
                    return (...args) => {
                        reads[name] = (reads[name] ?? 0) + 1;
                        return member.apply(target, args);
                    };
                },
            });
        const svc = new PublicMarketingCatalogService(
            planRepo,
            counted(marketingRepo),
            NOOP_PROMOTION_REPO,
            null,
            counted(bundleRepo),
        );
        await svc.getCatalog('en', 'EUR', 19);
        assert.deepEqual(reads, { list: 1, findActiveBundleVersion: 2, findByTarget: 4 });
        reads = {};
        await svc.getCatalog('en', 'EUR', 19, ASOF);
        assert.deepEqual(reads, { list: 1, findActiveBundleVersion: 4, findByTarget: 8 });
    });
});

// Anybody may ask for any day, and the texts of an add-on carry none: what is
// written last stands on the card of every version the add-on ever had.
// @requirement SC-MKT-038 — An add-on's name and description on a pricing page are in the reader's language first
describe('what an operator writes at an add-on, asked for by a day', () => {
    const PAST = new Date('2026-02-01T00:00:00Z');
    const COMING = new Date('2999-02-01T00:00:00Z');
    const written = { stem: { ...ADD_ON, i18n: { en: ADD_ON_EN } }, bundleKey: 'CAMPAIGNS' };
    const NAME_ALONE = { label: ADD_ON.label, description: '' };
    const entry = (versionId, locale, texts) =>
        marketingRepo.set({
            targetType: 'BUNDLE',
            targetVersionId: versionId,
            locale,
            displayLabel: texts.label,
            ...texts,
        });

    for (const [what, day, sell] of [
        [
            'a past day of a version whose sale ended',
            PAST,
            () => createLiveBundle({ ...written, validUntil: new Date('2026-02-28T00:00:00Z') }),
        ],
        [
            'a past day of an add-on whose next version is not offered publicly',
            PAST,
            async () => {
                const first = await createLiveBundle(written);
                await publishVersion(first.bundleId, {
                    marketed: false,
                    validFrom: new Date('2026-03-01T00:00:00Z'),
                });
            },
        ],
        [
            'a coming day of an add-on not on sale yet',
            COMING,
            () => createLiveBundle({ ...written, validFrom: new Date('2999-01-01T00:00:00Z') }),
        ],
        [
            'a past day of an add-on whose version of today an entry hides',
            PAST,
            async () => {
                const first = await createLiveBundle(written);
                const next = await publishVersion(first.bundleId, {
                    validFrom: new Date('2026-03-01T00:00:00Z'),
                });
                entry(next.id, 'de', { ...ENTRY_DE, visible: false });
            },
        ],
    ]) {
        test(`is not answered for ${what}`, async () => {
            await sell();
            assert.deepEqual(await readsOf('de', day), NAME_ALONE);
            assert.deepEqual(await readsOf('en', day), NAME_ALONE);
        });
    }

    test('is answered for any day while the add-on is offered today', async () => {
        const first = await createLiveBundle(written);
        await publishVersion(first.bundleId, { validFrom: new Date('2999-01-01T00:00:00Z') });
        for (const day of [PAST, undefined, COMING]) {
            assert.deepEqual(await readsOf('de', day), ADD_ON);
            assert.deepEqual(await readsOf('en', day), ADD_ON_EN);
        }
    });

    test('is not answered through the route, whose ?asOf= anybody may set', async () => {
        await createLiveBundle({ ...written, validFrom: new Date('2999-01-01T00:00:00Z') });
        const Controller = buildPublicMarketingCatalogController([], 'EUR', 19);
        const ask = async (...query) =>
            (await new Controller(service).getCatalog('de', undefined, ...query)).bundles.map(
                (card) => card.description,
            );
        assert.deepEqual(await ask('2999-02-01'), ['']);
        assert.deepEqual(await ask('no day'), []);
        assert.deepEqual(await ask(), []);
    });

    test('leaves the entry of the version of that day, which is written for it', async () => {
        const version = await createLiveBundle({
            ...written,
            validFrom: new Date('2999-01-01T00:00:00Z'),
        });
        entry(version.id, 'de', ENTRY_DE);
        assert.deepEqual(await readsOf('de', COMING), ENTRY_DE);
        assert.deepEqual(await readsOf('en', COMING), ENTRY_DE);
    });
});

// The texts of an add-on are public through its card alone.
// @requirement SC-MKT-037 — A pricing page shows a plan by its marketing entry, an add-on by its version's mark
describe('what an operator writes at an add-on that is not offered', () => {
    const WRITTEN = { label: 'Pilot', description: 'Nur für Haus Meier, nicht nennen.' };
    const EN = { label: 'Pilot EN', description: 'For the Meier house only.' };
    const stem = { ...WRITTEN, i18n: { en: EN } };
    const hide = (versionId, locale) =>
        marketingRepo.set({
            targetType: 'BUNDLE',
            targetVersionId: versionId,
            locale,
            displayLabel: 'x',
            description: 'x',
            visible: false,
        });

    for (const [what, version] of [
        ['whose version is not offered publicly', { marketed: false }],
        [
            'whose first version is on sale only later',
            { validFrom: new Date('2026-07-01T00:00:00Z') },
        ],
    ]) {
        test(`${what} is nowhere in the catalogue`, async () => {
            await createLiveBundle({ bundleKey: 'PILOT', stem, ...version });
            await nowhereInTheCatalogue();
        });
    }

    test('that has only a draft is nowhere in the catalogue', async () => {
        const bundle = await bundleRepo.create({ bundleKey: 'PILOT', ...stem });
        await bundleRepo.createDraft({ bundleId: bundle.id, features: ['F'], marketed: true });
        await nowhereInTheCatalogue();
    });

    test('that was deleted is nowhere in the catalogue', async () => {
        const version = await createLiveBundle({ bundleKey: 'PILOT', stem });
        await bundleRepo.softDelete(version.bundleId);
        await nowhereInTheCatalogue();
    });

    test('that an entry hides is nowhere in the catalogue, translated or not', async () => {
        const version = await createLiveBundle({ bundleKey: 'PILOT', stem });
        hide(version.id, 'de');
        await nowhereInTheCatalogue();
    });

    test('that an entry hides in one language is hidden in that one', async () => {
        const version = await createLiveBundle({ bundleKey: 'PILOT', stem });
        hide(version.id, 'en');
        assert.deepEqual((await service.getCatalog('en', 'EUR', 19, ASOF)).bundles, []);
        assert.equal((await readsOf('de')).label, WRITTEN.label);
    });

    async function nowhereInTheCatalogue() {
        for (const locale of ['de', 'en']) {
            const catalogue = JSON.stringify(await service.getCatalog(locale, 'EUR', 19, ASOF));
            for (const text of [...Object.values(WRITTEN), ...Object.values(EN)]) {
                assert.ok(!catalogue.includes(text), `${locale}: ${text}`);
            }
        }
    }
});

// @requirement SC-MKT-037 — A pricing page shows a plan by its marketing entry, an add-on by its version's mark
test('a plan is shown with a marketing entry, and hidden by one that says so', async () => {
    for (const planKey of ['SHOWN', 'WITHOUT_ENTRY', 'HIDDEN']) {
        planRepo.seed({ id: planKey, planKey, label: planKey, deletedAt: null });
        seedPlanVersion(planRepo, { id: `pv-${planKey}`, planKey, validFrom: null });
    }
    for (const [planKey, visible] of [
        ['SHOWN', true],
        ['HIDDEN', false],
    ]) {
        marketingRepo.set({
            targetType: 'PLAN',
            targetVersionId: `pv-${planKey}`,
            locale: 'de',
            displayLabel: planKey,
            description: planKey,
            visible,
        });
    }
    const { plans } = await service.getCatalog('de', 'EUR', 19, ASOF);
    assert.deepEqual(
        plans.map((plan) => plan.planKey),
        ['SHOWN'],
    );
});

// @requirement SC-MKT-038 — An add-on's name and description on a pricing page are in the reader's language first
test('the card of an add-on names nothing else the operator keeps at it', async () => {
    await createLiveBundle({
        bundleKey: 'CAMPAIGNS',
        changeNote: 'Preis nach Kündigungen gesenkt',
        stem: { ...ADD_ON, icon: 'campaign', sortOrder: 4711, i18n: { en: ADD_ON_EN } },
    });
    const [card] = (await service.getCatalog('de', 'EUR', 19, ASOF)).bundles;
    assert.deepEqual(Object.keys(card).sort(), [
        'bundleKey',
        'bundleVersionId',
        'compatiblePlanKeys',
        'description',
        'featureLabels',
        'features',
        'label',
        'monthlyNet',
        'planPrices',
        'priceTag',
        'promo',
        'quotas',
        'requiresFeatures',
        'yearlyNet',
    ]);
    const served = JSON.stringify(card);
    for (const kept of ['Kündigungen', 'campaign', '4711', ADD_ON_EN.description]) {
        assert.ok(!served.includes(kept), kept);
    }
});

// PlanVersion path: validFrom NULL tolerance (legacy data without a start date, published
// before the §4.2 publish requirement). Such live versions must not drop out of the
// public catalog. `validFrom IS NULL` = "valid since forever", but sorts
// behind dated versions (fallback, not an override).
const ASOF = new Date('2026-06-03T12:00:00Z');

function seedPlanVersion(
    repo,
    {
        id,
        planKey,
        version = 1,
        validFrom,
        validUntil = null,
        publishedAt = '2026-05-29T08:00:00Z',
    },
) {
    repo.seedVersion({
        id,
        planId: planKey,
        version,
        features: ['F'],
        quotas: {},
        monthlyNet: '49.90',
        yearlyNet: '499.00',
        marketed: true,
        publishedAt,
        supersededAt: null,
        validFrom,
        validUntil,
        endsAt: null,
        changeNote: '',
        nonRegressive: true,
    });
}

// @requirement SC-PLAN-011 — A published version says which day it applies from
// @requirement SC-PLAN-018 — The version that applies is the one valid on the day of the purchase
describe('PublicMarketingCatalogService — Plans (validFrom tolerance)', () => {
    test('live plan version with validFrom=NULL appears in the catalog', async () => {
        planRepo.seed({
            id: 'plan-pro',
            planKey: 'PROFESSIONAL',
            label: 'Professional',
            deletedAt: null,
        });
        seedPlanVersion(planRepo, { id: 'pv-pro', planKey: 'PROFESSIONAL', validFrom: null });
        marketingRepo.set({
            targetType: 'PLAN',
            targetVersionId: 'pv-pro',
            locale: 'de',
            displayLabel: 'Professional',
            description: 'Aktive Händler',
            visible: true,
        });

        const cat = await service.getCatalog('de', 'EUR', 19, ASOF);
        assert.deepEqual(
            cat.plans.map((p) => p.planKey),
            ['PROFESSIONAL'],
        );
        assert.equal(cat.plans[0].planVersionId, 'pv-pro');
    });

    test('findActivePlanVersion returns the NULL-validFrom version when it is the only live one', async () => {
        seedPlanVersion(planRepo, { id: 'pv-only', planKey: 'BASIC', validFrom: null });
        const active = await planRepo.findActivePlanVersion('BASIC', ASOF);
        assert.equal(active?.id, 'pv-only');
    });

    test('dated version wins over NULL-validFrom (fallback, not an override)', async () => {
        seedPlanVersion(planRepo, {
            id: 'pv-null',
            planKey: 'STANDARD',
            version: 1,
            validFrom: null,
        });
        seedPlanVersion(planRepo, {
            id: 'pv-dated',
            planKey: 'STANDARD',
            version: 2,
            validFrom: '2026-05-29T00:00:00Z',
        });
        const active = await planRepo.findActivePlanVersion('STANDARD', ASOF);
        assert.equal(active?.id, 'pv-dated');
    });
});

// validUntil day semantics: a version is still active on its own last day
// (validUntil = today) — otherwise a "dead day" would gape open at the succession
// cutoff (predecessor validUntil=today already dark, successor only from tomorrow).
// ASOF = 2026-06-03T12:00:00Z.
// @requirement SC-PLAN-013 — A version is still valid on its own last day
// @requirement SC-PLAN-016 — A version can be given an end date, and it lies in the future
describe('PublicMarketingCatalogService — Plans (validUntil day-inclusive)', () => {
    test('single-day version (validFrom=validUntil=today) is active today', async () => {
        seedPlanVersion(planRepo, {
            id: 'pv-today',
            planKey: 'BASIC',
            validFrom: '2026-06-03T00:00:00Z',
            validUntil: '2026-06-03T00:00:00Z',
        });
        const active = await planRepo.findActivePlanVersion('BASIC', ASOF);
        assert.equal(active?.id, 'pv-today');
    });

    test('validUntil = yesterday → dark today', async () => {
        seedPlanVersion(planRepo, {
            id: 'pv-yesterday',
            planKey: 'BASIC',
            validFrom: '2026-06-01T00:00:00Z',
            validUntil: '2026-06-02T00:00:00Z',
        });
        const active = await planRepo.findActivePlanVersion('BASIC', ASOF);
        assert.equal(active, null);
    });

    test('succession without a dead day: v1 (…–today) active today, v2 (tomorrow–) not yet', async () => {
        planRepo.seed({
            id: 'plan-basic',
            planKey: 'BASIC',
            label: 'Basic',
            deletedAt: null,
        });
        seedPlanVersion(planRepo, {
            id: 'pv1',
            planKey: 'BASIC',
            version: 1,
            validFrom: '2026-06-03T00:00:00Z',
            validUntil: '2026-06-03T00:00:00Z',
        });
        seedPlanVersion(planRepo, {
            id: 'pv2',
            planKey: 'BASIC',
            version: 2,
            validFrom: '2026-06-04T00:00:00Z',
        });
        marketingRepo.set({
            targetType: 'PLAN',
            targetVersionId: 'pv1',
            locale: 'de',
            displayLabel: 'Basic',
            description: '',
            visible: true,
        });

        const active = await planRepo.findActivePlanVersion('BASIC', ASOF);
        assert.equal(active?.id, 'pv1');

        const cat = await service.getCatalog('de', 'EUR', 19, ASOF);
        assert.deepEqual(
            cat.plans.map((p) => p.planVersionId),
            ['pv1'],
        );
    });
});

// Staircase sorting of the comparison matrix: frontends render the rows in
// payload order — so the staircase (widest coverage on top, then leading
// columns, then label) has to be produced here in the service.
// @requirement SC-PLAN-024 — The order plans appear in is set by moving them, not by typing numbers
describe('PublicMarketingCatalogService — comparison matrix (staircase sorting)', () => {
    test('feature rows: widest coverage first, on a tie the leading plan column', async () => {
        planRepo.seed({
            id: 'plan-basis',
            planKey: 'BASIS',
            label: 'Basis',
            deletedAt: null,
        });
        planRepo.seed({
            id: 'plan-pro',
            planKey: 'PRO',
            label: 'Pro',
            deletedAt: null,
        });
        planRepo.seedVersion({
            id: 'pv-basis',
            planId: 'BASIS',
            version: 1,
            features: ['CORE', 'NUR_BASIS'],
            quotas: {},
            monthlyNet: '9.90',
            yearlyNet: '99.00',
            marketed: true,
            publishedAt: '2026-05-29T08:00:00Z',
            validFrom: '2026-05-01T00:00:00Z',
            validUntil: null,
        });
        planRepo.seedVersion({
            id: 'pv-pro',
            planId: 'PRO',
            version: 1,
            features: ['CORE', 'NUR_PRO'],
            quotas: {},
            monthlyNet: '19.90',
            yearlyNet: '199.00',
            marketed: true,
            publishedAt: '2026-05-29T08:00:00Z',
            validFrom: '2026-05-01T00:00:00Z',
            validUntil: null,
        });
        for (const [versionId, label] of [
            ['pv-basis', 'Basis'],
            ['pv-pro', 'Pro'],
        ]) {
            marketingRepo.set({
                targetType: 'PLAN',
                targetVersionId: versionId,
                locale: 'de',
                displayLabel: label,
                description: label,
                visible: true,
            });
        }

        const cat = await service.getCatalog('de', 'EUR', 19, ASOF);
        assert.equal(cat.plans.length, 2);

        // Derive the expected staircase from the actual column order
        // (plan sorting is not the subject of this test).
        const firstOnly = cat.plans[0].planKey === 'BASIS' ? 'NUR_BASIS' : 'NUR_PRO';
        const secondOnly = firstOnly === 'NUR_BASIS' ? 'NUR_PRO' : 'NUR_BASIS';
        assert.deepEqual(
            cat.comparison.features.map((r) => r.key),
            ['CORE', firstOnly, secondOnly],
        );
    });
});

describe('PublicMarketingCatalogService — priceTag (#47) + featureLabels (#48)', () => {
    test('priceTag of the bundle MarketingProjection lands in the payload', async () => {
        const bv = await createLiveBundle({ bundleKey: 'FINANCE_PLUS', monthlyNet: '12.00' });
        marketingRepo.set({
            targetType: 'BUNDLE',
            targetVersionId: bv.id,
            locale: 'de',
            displayLabel: 'Finance Plus',
            description: 'Erweiterte Finanzfunktionen.',
            priceTag: 'ab 12 € / Monat',
        });

        const cat = await service.getCatalog('de', 'EUR', 19);
        assert.equal(cat.bundles[0].priceTag, 'ab 12 € / Monat');
    });

    test('priceTag is null without a MarketingProjection (backward compatible)', async () => {
        await createLiveBundle({ bundleKey: 'FINANCE_PLUS' });
        const cat = await service.getCatalog('de', 'EUR', 19);
        assert.equal(cat.bundles[0].priceTag, null);
    });

    test('featureLabels (#48): labels for bundle features ∪ requiresFeatures from the FeatureCatalogEntries (incl. i18n)', async () => {
        await createLiveBundle({ bundleKey: 'TURNIERE', features: ['TOURNAMENT_MANAGEMENT'] });
        const catalogEntryRepo = {
            listFeatures: async () => [
                {
                    featureKey: 'TOURNAMENT_MANAGEMENT',
                    requires: ['RESOURCE_MANAGEMENT'],
                    label: 'Turniere',
                    sortOrder: 0,
                    i18n: { en: { label: 'Tournaments' } },
                },
                {
                    featureKey: 'RESOURCE_MANAGEMENT',
                    requires: [],
                    label: 'Ressourcen-Modul',
                    sortOrder: 0,
                    i18n: { en: { label: 'Resource management' } },
                },
            ],
            listQuotas: async () => [],
        };
        const svc = new PublicMarketingCatalogService(
            planRepo,
            marketingRepo,
            NOOP_PROMOTION_REPO,
            catalogEntryRepo,
            bundleRepo,
        );

        const de = await svc.getCatalog('de', 'EUR', 19);
        assert.deepEqual(de.bundles[0].featureLabels, {
            TOURNAMENT_MANAGEMENT: 'Turniere',
            RESOURCE_MANAGEMENT: 'Ressourcen-Modul',
        });

        const en = await svc.getCatalog('en', 'EUR', 19);
        assert.deepEqual(en.bundles[0].featureLabels, {
            TOURNAMENT_MANAGEMENT: 'Tournaments',
            RESOURCE_MANAGEMENT: 'Resource management',
        });
    });

    test('featureLabels: non-curated keys are missing, empty without a CatalogEntryRepository (graceful)', async () => {
        await createLiveBundle({ bundleKey: 'TURNIERE', features: ['TOURNAMENT_MANAGEMENT'] });
        const cat = await service.getCatalog('de', 'EUR', 19);
        assert.deepEqual(cat.bundles[0].featureLabels, {});
    });
});

// @requirement SC-MKT-040 — The public catalogue names a feature as it is granted today
describe('what the marketing catalogue calls a feature that was replaced', () => {
    /** The catalogue where NEW replaces OLD, unless `replacing` says otherwise. */
    const catalogueOf = ({
        needs = {},
        planned = [],
        replacing = { NEW: 'OLD' },
        planCatalogs = null,
    }) =>
        new PublicMarketingCatalogService(
            planRepo,
            marketingRepo,
            NOOP_PROMOTION_REPO,
            {
                ...catalogueWhere(needs, planned),
                listFeatures: async () => [
                    ...(await catalogueWhere(needs, planned).listFeatures()),
                    { featureKey: 'NEWLY', label: 'The new one' },
                ],
            },
            bundleRepo,
            null,
            null,
            replacing && discoveryWhere(replacing),
            planCatalogs,
        ).getCatalog('de', 'EUR', 19);

    async function sellPlan(features) {
        await planRepo.create({ planKey: 'BASIC', label: 'Basic' });
        planRepo.seedVersion({
            id: 'pv-basic',
            planId: 'BASIC',
            version: 1,
            publishedAt: '2026-01-01T00:00:00Z',
            supersededAt: null,
            validFrom: '2026-01-01',
            validUntil: null,
            features,
            quotas: {},
            monthlyNet: '49.00',
            yearlyNet: '490.00',
            marketed: true,
        });
        marketingRepo.set({ targetType: 'PLAN', targetVersionId: 'pv-basic', locale: 'de' });
    }

    test('a plan and its row of the comparison carry the new name and its label', async () => {
        await sellPlan(['OLD']);
        const { plans, comparison } = await catalogueOf({ replacing: { NEWLY: 'OLD' } });
        assert.deepEqual(plans[0].features, ['NEWLY']);
        assert.deepEqual(comparison.features, [{ key: 'NEWLY', label: 'The new one' }]);
    });

    for (const [what, features, names, setup = {}] of [
        ['holding both names shows the new one once', ['OLD', 'NEW'], ['NEW']],
        [
            'holding one that was split shows both parts',
            ['OLD'],
            ['A', 'B'],
            { replacing: { A: 'OLD', B: 'OLD' } },
        ],
        [
            'keeps the old name while the new one has no code',
            ['OLD'],
            ['OLD'],
            { planned: ['NEW'] },
        ],
        [
            'keeps its names where nothing says what was replaced',
            ['OLD'],
            ['OLD'],
            { replacing: null },
        ],
        [
            'keeps its names while the plan catalogue cannot be read',
            ['OLD'],
            ['OLD'],
            {
                planCatalogs: {
                    current: async () => {
                        throw new Error('the database does not answer');
                    },
                },
            },
        ],
    ]) {
        test(`a plan ${what}`, async () => {
            await sellPlan(features);
            assert.deepEqual((await catalogueOf(setup)).plans[0].features, names);
        });
    }

    for (const [what, features, requiresFeatures, needs] of [
        [
            'that holds what it needs under the old name needs nothing',
            ['OLD', 'SIGN'],
            [],
            { SIGN: ['NEW'] },
        ],
        ['under the old name needs what the new feature needs', ['OLD'], ['X'], { NEW: ['X'] }],
    ]) {
        test(`an add-on ${what}`, async () => {
            await createLiveBundle({ bundleKey: 'ADD_ON', features });
            const [bundle] = (await catalogueOf({ needs })).bundles;
            assert.deepEqual(bundle.requiresFeatures, requiresFeatures);
            assert.equal(bundle.features[0], 'NEW');
        });
    }
});
