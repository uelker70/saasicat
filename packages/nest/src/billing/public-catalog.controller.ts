import { Controller, Get, Inject, Optional, Query } from '@nestjs/common';
import {
    FEATURE_WITHDRAWAL_MOMENTS,
    installationZoneOf,
    withDays,
    withdrawnFeaturesOf,
    type BundleRepository,
    type BundleVersionRow,
    type CatalogEntryRepository,
    type DiscoverySnapshot,
    type FeatureCatalogEntryRow,
    type FeatureUiRegistry,
    type FeatureWithdrawalMark,
    type FeatureWithdrawalRepository,
    type MarketingProjectionRepository,
    type MarketingProjectionRow,
    type MarketingTopFeature,
    type PlanCatalogSettings,
} from '@saasicat/core';
import {
    missingInSelection,
    needsBeforeATenant,
    type FeatureNeeds,
} from './add-on-dependencies.js';
import { PLAN_CATALOG_SETTINGS_TOKEN, PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { BILLING_FEATURE_UI_REGISTRY_TOKEN } from './feature-ui-registry.tokens.js';
import {
    PUBLIC_CATALOG_BUNDLE_REPOSITORY_TOKEN,
    PUBLIC_CATALOG_CATALOG_ENTRY_REPOSITORY_TOKEN,
    PUBLIC_CATALOG_MARKETING_REPOSITORY_TOKEN,
} from './public-catalog.tokens.js';
import { SaaSiCatPublicRoute } from '../core/public-route.js';
import { DISCOVERY_SNAPSHOT_TOKEN } from '../discovery/discovery.tokens.js';
import {
    buildReplacedByIndex,
    featuresAsGranted,
    standingNamesOf,
} from '../entitlement/feature-aliases.js';
import { FEATURE_WITHDRAWAL_REPOSITORY_TOKEN } from './tenant-billing.tokens.js';
import { getMarketedPlans, isFeaturePlannedOnly } from './plan-helpers.js';

// PublicCatalogController — auth-free readable catalog for marketing,
// onboarding and tenant self-service UIs.
//
//   - GET /billing/plans?locale=de: marketing merge optional (if a
//     MarketingProjection repo is configured)
//   - GET /billing/bundles?locale=de: NEW (M6 Pack 2c)

interface MarketingFields {
    displayLabel?: string;
    description?: string;
    visible?: boolean;
    badge?: string;
    topFeatures?: MarketingTopFeature[];
    trialEnabled?: boolean;
    trialDays?: number;
    priceTag?: string | null;
    ctaLabel?: string | null;
    highlight?: boolean;
    priority?: number;
}

interface PlanResponseEntry {
    id: string;
    name: string;
    tagline: string;
    monthlyNet: number | null;
    yearlyNet: number | null;
    popular: boolean;
    quotas: Record<string, number>;
    features: string[];
    /** — optional, present if a MarketingProjection exists. */
    marketing?: MarketingFields;
}

interface PublicBundleEntry {
    bundleVersionId: string;
    bundleKey: string;
    label: string;
    description: string | null;
    features: string[];
    quotas: Record<string, number>;
    monthlyNet: string | null;
    yearlyNet: string | null;
    /**
     * What the bundle needs and is not granted by itself, by the names of
     * today: what an offer of it is refused for where neither the plan nor
     * another bundle brings it. The configurator greys out the bundle if these
     * keys are neither in the plan nor in the current selection. Empty without
     * a CatalogEntryRepository (no requires data available).
     */
    requiresFeatures: string[];
    marketing?: MarketingFields;
}

@Controller('billing')
@SaaSiCatPublicRoute()
export class PublicCatalogController {
    constructor(
        @Inject(PLAN_CATALOG_SOURCE_TOKEN) private readonly planCatalogs: PlanCatalogSource,
        @Inject(BILLING_FEATURE_UI_REGISTRY_TOKEN)
        private readonly featureRegistry: FeatureUiRegistry,
        @Optional()
        @Inject(PUBLIC_CATALOG_MARKETING_REPOSITORY_TOKEN)
        private readonly marketingRepo: MarketingProjectionRepository | null = null,
        @Optional()
        @Inject(PUBLIC_CATALOG_BUNDLE_REPOSITORY_TOKEN)
        private readonly bundleRepo: BundleRepository | null = null,
        @Optional()
        @Inject(PUBLIC_CATALOG_CATALOG_ENTRY_REPOSITORY_TOKEN)
        private readonly catalogEntryRepo: CatalogEntryRepository | null = null,
        @Optional()
        @Inject(FEATURE_WITHDRAWAL_REPOSITORY_TOKEN)
        private readonly featureWithdrawals: FeatureWithdrawalRepository | null = null,
        // The zone the days of a withdrawal are read in; UTC where the file
        // names none, or where a test builds the controller without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // What the code replaces each feature by. Without it a plan and a
        // bundle name their features as their version was written.
        @Optional()
        @Inject(DISCOVERY_SNAPSHOT_TOKEN)
        private readonly discovery: Pick<DiscoverySnapshot, 'features'> | null = null,
    ) {}

    @Get('plans')
    async listPlans(
        @Query('lang') lang?: string,
        @Query('locale') localeParam = 'de',
    ): Promise<PlanResponseEntry[]> {
        // — `?lang=XX` is the documented query param,
        // `?locale=XX` remains accepted as an alias.
        const locale = lang || localeParam;
        const catalog = await this.planCatalogs.current();
        const granted = featuresAsGranted(
            buildReplacedByIndex(this.discovery?.features ?? []),
            (key) => isFeaturePlannedOnly(catalog, key),
        );
        const plans = getMarketedPlans(catalog).map((plan) => ({
            id: plan.id,
            name: plan.name ?? plan.id,
            tagline: plan.tagline ?? '',
            monthlyNet: plan.monthlyNet ?? null,
            yearlyNet: plan.yearlyNet ?? null,
            popular: plan.popular ?? false,
            quotas: plan.quotas,
            features: standingNamesOf(plan.features, granted),
        }));
        // Marketing merge: one optional projection per PlanVersion.
        // Currently not possible because plans in the PublicCatalog only carry
        // a planKey, no PlanVersion ID. The marketing lookup for a plan is
        // therefore still a no-op in M6 Pack 2c — once PlanVersion IDs land in
        // the catalog, it will be merged here.
        // (Bundles have version IDs, where it works.)
        void locale;
        return plans;
    }

    /**
     * The feature registry, each feature withdrawn now or from a date ahead
     * marked with why, from when and — where it is lifted — until when, each
     * date with its days in the installation's zone (`SC-UI-028`). Unlike the
     * icon overlay, a failure to read the withdrawals is not answered with the
     * registry as it stands: that would show a withdrawn feature as available
     * to somebody about to buy it.
     */
    @Get('feature-registry')
    async listFeatureRegistry(): Promise<FeatureUiRegistry> {
        const registry = await this.registryWithIcons();
        if (!this.featureWithdrawals) return registry;
        const withdrawn = withdrawnFeaturesOf(await this.featureWithdrawals.list(), new Date());
        if (withdrawn.length === 0) return registry;
        const zone = installationZoneOf(this.settings);
        const byFeature = new Map<string, FeatureWithdrawalMark[]>();
        for (const { featureKey, reason, effectiveFrom, liftedFrom } of withdrawn) {
            const marks = byFeature.get(featureKey) ?? [];
            const mark = withDays(
                { reason, effectiveFrom, liftedFrom },
                FEATURE_WITHDRAWAL_MOMENTS,
                zone,
            );
            byFeature.set(featureKey, [...marks, mark]);
        }
        const marked: FeatureUiRegistry = { ...registry };
        for (const [featureKey, marks] of byFeature) {
            const meta = marked[featureKey];
            if (meta) marked[featureKey] = { ...meta, withdrawn: marks };
        }
        return marked;
    }

    private async registryWithIcons(): Promise<FeatureUiRegistry> {
        // Overlay (#13): the editable FeatureCatalogEntry.icon from the DB
        // wins over the static registry icon; label/description stay from the
        // registry (auto-sync sets label=featureKey fallback). DB errors must
        // not break the auth-free endpoint → fall back to the registry.
        if (!this.catalogEntryRepo) return this.featureRegistry;
        let rows;
        try {
            rows = await this.catalogEntryRepo.listFeatures({});
        } catch {
            return this.featureRegistry;
        }
        const byKey = new Map(rows.map((r) => [r.featureKey, r]));
        const merged: FeatureUiRegistry = {};
        for (const [key, meta] of Object.entries(this.featureRegistry)) {
            const dbIcon = byKey.get(key)?.icon;
            merged[key] = dbIcon ? { ...meta, icon: dbIcon } : meta;
        }
        // add discovered-only keys (in the DB, not in the static registry)
        for (const row of rows) {
            if (merged[row.featureKey]) continue;
            merged[row.featureKey] = {
                label: row.label || row.featureKey,
                description: row.description ?? '',
                icon: row.icon ?? '',
                ...(row.plannedOnly ? { plannedOnly: true } : {}),
            };
        }
        return merged;
    }

    /**
     * — public catalog endpoint for bundles
     * (stem list with the version of each on sale now). If a `MarketingProjection` with
     * `targetType=BUNDLE` + matching locale exists, it is merged in.
     */
    @Get('bundles')
    async listBundles(
        @Query('lang') lang?: string,
        @Query('locale') localeParam = 'de',
    ): Promise<PublicBundleEntry[]> {
        const locale = lang || localeParam;
        if (!this.bundleRepo) return [];
        const stems = await this.bundleRepo.list({});
        const needs = await this.featureNeeds();
        const out: PublicBundleEntry[] = [];
        const now = new Date();
        for (const stem of stems) {
            const live = await this.bundleRepo.findActiveBundleVersion(stem.id, now);
            if (!live) continue;
            const marketing = await this.lookupMarketing('BUNDLE', live.id, locale);
            out.push(this.toBundleEntry(stem.bundleKey, live, marketing, needs));
        }
        return out;
    }

    /**
     * What each feature needs, and how it reads as a grant. This endpoint needs
     * no account and answers while a source behind it does not (`SC-MKT-012`):
     * without the entries no feature needs any, and without the plan catalogue,
     * which knows what is planned only, each feature keeps the name its version
     * holds.
     */
    private async featureNeeds(): Promise<FeatureNeeds> {
        const [entries, catalog] = await Promise.all([
            this.featureEntries(),
            this.planCatalogs.current().catch(() => null),
        ]);
        if (!catalog) return needsBeforeATenant(entries, null, () => false);
        return needsBeforeATenant(entries, this.discovery, (key) =>
            isFeaturePlannedOnly(catalog, key),
        );
    }

    private async featureEntries(): Promise<FeatureCatalogEntryRow[]> {
        if (!this.catalogEntryRepo) return [];
        try {
            return await this.catalogEntryRepo.listFeatures({});
        } catch {
            return [];
        }
    }

    private async lookupMarketing(
        targetType: 'PLAN' | 'BUNDLE',
        targetVersionId: string,
        locale: string,
    ): Promise<MarketingFields | undefined> {
        if (!this.marketingRepo) return undefined;
        const rows = await this.marketingRepo.list({
            targetType,
            targetVersionId,
            locale,
        });
        const row: MarketingProjectionRow | undefined = rows[0];
        if (!row) return undefined;
        return {
            displayLabel: row.displayLabel,
            description: row.description,
            visible: row.visible,
            badge: row.badge,
            topFeatures: row.topFeatures,
            trialEnabled: row.trialEnabled,
            trialDays: row.trialDays,
            priceTag: row.priceTag,
            ctaLabel: row.ctaLabel,
            highlight: row.highlight,
            priority: row.priority,
        };
    }

    private toBundleEntry(
        bundleKey: string,
        live: BundleVersionRow,
        marketing: MarketingFields | undefined,
        needs: FeatureNeeds,
    ): PublicBundleEntry {
        const features = live.features as string[];
        return {
            bundleVersionId: live.id,
            bundleKey,
            label: live.label,
            description: null,
            features: standingNamesOf(features, needs),
            quotas: live.quotas as Record<string, number>,
            monthlyNet: live.monthlyNet,
            yearlyNet: live.yearlyNet,
            requiresFeatures: missingInSelection(features, needs),
            marketing,
        };
    }
}

export type { PlanResponseEntry, PublicBundleEntry, MarketingFields };
