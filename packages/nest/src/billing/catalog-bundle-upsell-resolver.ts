// Default UpsellOfferResolver (#36) against the catalog bundles.
//
// Resolves missing feature keys into purchase offers: all published-and-live,
// marketed BundleVersions of the project that grant at least one of the
// missing keys. What a bundle grants and what is missing are both read by the
// names of today, so a bundle still on sale under the old name of a feature is
// offered for the one that replaced it, and none for one planned only.
//
// When `requires` data is available (CatalogEntryRepository, #35), bundles that
// additionally supply the uncovered dependencies of the missing features are
// ranked higher — a combo bundle (e.g. SPORTPLATZ = feature + resource module)
// is the better offer than the feature bundle alone.
//
// Deliberately NOT hard-wired into the FeatureGuard: consumers register the
// class explicitly under `UPSELL_OFFER_RESOLVER_TOKEN` (typically in the same
// module that binds the `PUBLIC_CATALOG_*` tokens):
//
//   { provide: UPSELL_OFFER_RESOLVER_TOKEN, useClass: CatalogBundleUpsellResolver }

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    type BundleRepository,
    type BundleVersionRow,
    type CatalogEntryRepository,
    type DiscoverySnapshot,
    type UpsellOffer,
    type UpsellOfferResolver,
} from '@saasicat/core';
import { DISCOVERY_SNAPSHOT_TOKEN } from '../discovery/discovery.tokens.js';
import {
    missingInSelection,
    needsOnAPublicPage,
    type FeatureNeeds,
} from './add-on-dependencies.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from './plan-catalog.module.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import {
    PUBLIC_CATALOG_BUNDLE_REPOSITORY_TOKEN,
    PUBLIC_CATALOG_CATALOG_ENTRY_REPOSITORY_TOKEN,
} from './public-catalog.tokens.js';
import { UPSELL_OFFER_CURRENCY_TOKEN } from './upsell.tokens.js';

const DEFAULT_CURRENCY = 'EUR';

interface RankedOffer {
    offer: UpsellOffer;
    /** How many of the wanted keys (features + their requires) the bundle covers. */
    coverage: number;
}

@Injectable()
export class CatalogBundleUpsellResolver implements UpsellOfferResolver {
    constructor(
        @Inject(PUBLIC_CATALOG_BUNDLE_REPOSITORY_TOKEN)
        private readonly bundleRepo: BundleRepository,
        @Optional()
        @Inject(PUBLIC_CATALOG_CATALOG_ENTRY_REPOSITORY_TOKEN)
        private readonly catalogEntryRepo: CatalogEntryRepository | null = null,
        @Optional()
        @Inject(UPSELL_OFFER_CURRENCY_TOKEN)
        private readonly currency: string | null = null,
        // What the code replaces each feature by; without it each counts as itself.
        @Optional()
        @Inject(DISCOVERY_SNAPSHOT_TOKEN)
        private readonly discovery: Pick<DiscoverySnapshot, 'features'> | null = null,
        // Which features are planned only, said where the grants are read from;
        // without it the entries say so.
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly planCatalogs: Pick<PlanCatalogSource, 'current'> | null = null,
    ) {}

    async resolveOffers(featureKeys: string[], tenantId: string): Promise<UpsellOffer[]> {
        // Default implementation is tenant-agnostic; the port signature
        // carries the tenantId for tenant-aware custom implementations.
        void tenantId;
        if (featureKeys.length === 0) return [];

        const needs = await this.featureNeeds();
        const missing = new Set(featureKeys.flatMap(needs.namesOfToday));
        const wanted = new Set([...missing, ...missingInSelection(featureKeys, needs)]);

        const ranked: RankedOffer[] = [];
        for (const live of await this.listLiveMarketedBundles()) {
            const features = [...needs.asGranted(new Set(live.features))];
            if (!features.some((key) => missing.has(key))) continue;
            ranked.push({
                offer: this.toOffer(live),
                coverage: features.filter((key) => wanted.has(key)).length,
            });
        }

        return ranked.sort(compareRankedOffers).map((r) => r.offer);
    }

    /**
     * What the missing features need, for the ranking by coverage, and how each
     * feature reads as a grant. Without a CatalogEntryRepository none needs any
     * (the ranking degrades to price).
     */
    private async featureNeeds(): Promise<FeatureNeeds> {
        const entries = this.catalogEntryRepo ? await this.catalogEntryRepo.listFeatures({}) : [];
        return needsOnAPublicPage(entries, this.discovery, this.planCatalogs);
    }

    /** Only the version on sale now, AND marketed — non-marketed bundles are not an offer. */
    private async listLiveMarketedBundles(): Promise<BundleVersionRow[]> {
        const stems = await this.bundleRepo.list({ excludeDeleted: true });
        const out: BundleVersionRow[] = [];
        const now = new Date();
        for (const stem of stems) {
            const live = await this.bundleRepo.findActiveBundleVersion(stem.id, now);
            if (live?.marketed) out.push(live);
        }
        return out;
    }

    private toOffer(live: BundleVersionRow): UpsellOffer {
        return {
            bundleKey: live.bundleKey,
            bundleVersionId: live.id,
            priceMonthlyNet: parsePrice(live.monthlyNet),
            currency: this.currency ?? DEFAULT_CURRENCY,
            label: live.label,
        };
    }
}

/** Prisma decimal wire format (`string | null`) → number; unparsable = null. */
function parsePrice(decimal: string | null): number | null {
    if (decimal === null) return null;
    const n = Number.parseFloat(decimal);
    return Number.isFinite(n) ? n : null;
}

/**
 * Best offer first: highest coverage (feature + dependencies),
 * then cheapest price (priceless overrides last), then bundleKey
 * as a deterministic tie-breaker.
 */
function compareRankedOffers(a: RankedOffer, b: RankedOffer): number {
    if (a.coverage !== b.coverage) return b.coverage - a.coverage;
    const priceA = a.offer.priceMonthlyNet ?? Number.POSITIVE_INFINITY;
    const priceB = b.offer.priceMonthlyNet ?? Number.POSITIVE_INFINITY;
    if (priceA !== priceB) return priceA - priceB;
    return a.offer.bundleKey.localeCompare(b.offer.bundleKey);
}
