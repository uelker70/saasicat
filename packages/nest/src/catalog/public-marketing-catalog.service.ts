// PublicMarketingCatalogService — auth-free marketing projection for the
// website (pricing page). Merges marketed plans + live PlanVersion pricing
// + MarketingProjection (locale) + active promotions + comparison matrix.
//
// Top-feature labels with a `key` reference are locale-resolved here
// (`FeatureCatalogEntry`/`QuotaCatalogEntry` i18n) — the card stays
// language-reactive.

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    promotionOnPrice,
    promotionTextsFor,
    translatedText,
    type BundleRepository,
    type BundleRow,
    type BundleVersionRow,
    type CatalogEntryRepository,
    type DiscoverySnapshot,
    type MarketingProjectionRepository,
    type MarketingProjectionRow,
    type MarketingTopFeature,
    type PlanRepository,
    type PromotionRepository,
    type PromotionRow,
    type PublicComparisonRow,
    type PublicMarketingBundle,
    type PublicMarketingCatalogResponse,
    keepOneRecommended,
    type PaymentMethodType,
    type PublicBundlePlanPrice,
    type PublicMarketingPlan,
    type PublicMarketingPromo,
    type PublicNewPaymentMethods,
} from '@saasicat/core';

import {
    BUNDLE_REPOSITORY_TOKEN,
    CATALOG_ENTRY_REPOSITORY_TOKEN,
    MARKETING_PROJECTION_REPOSITORY_TOKEN,
    NEW_PAYMENT_METHODS_SOURCE_TOKEN,
    PLAN_REPOSITORY_TOKEN,
    PROMOTION_REPOSITORY_TOKEN,
} from './catalog.tokens.js';
import {
    missingInSelection,
    needsOnAPublicPage,
    type FeatureNeeds,
} from '../billing/add-on-dependencies.js';
import { addOnMisfits } from '../billing/add-on-fits-plan.js';
import { resolveBundlePriceNet } from '../billing/bundle-price.js';
import { PLAN_CATALOG_SOURCE_TOKEN } from '../billing/plan-catalog.module.js';
import type { PlanCatalogSource } from '../billing/plan-catalog-source.js';
import { versionOnSale } from '../billing/version-on-sale.js';
import { DISCOVERY_SNAPSHOT_TOKEN } from '../discovery/discovery.tokens.js';
import { standingNamesOf } from '../entitlement/feature-aliases.js';
import { TAX_TREATMENTS_TOKEN } from '../tax/tax.tokens.js';
import type { TaxTreatments } from '../tax/tax-treatments.js';

const DEFAULT_LOCALE = 'de';

/**
 * What the catalogue needs of whatever knows the payment accounts: the account
 * new payment methods are taken at, or `null` where none takes them.
 * `PaymentGatewayRegistry` satisfies it; the shape keeps this module free of a
 * dependency on the payments module.
 */
export interface NewPaymentMethodsSource {
    forNewPaymentMethods(): { methods: readonly PaymentMethodType[] } | null;
}

function toNumber(decimal: string | null): number | null {
    if (decimal === null) return null;
    const n = Number.parseFloat(decimal);
    return Number.isFinite(n) ? n : null;
}

interface FeatureMeta {
    label: string;
    sortOrder: number;
    /** Code-discovered feature dependencies (#35) from the FeatureCatalogEntry. */
    requires: string[];
    /** Marked by the operator as advertised, without code yet. */
    plannedOnly: boolean;
}
interface QuotaMeta {
    label: string;
    unit: string;
    sortOrder: number;
}
interface LabelMeta {
    features: Map<string, FeatureMeta>;
    quotas: Map<string, QuotaMeta>;
}

/** An add-on with its version on sale: the texts are the stem's, the offer is the version's. */
interface AddOnOnSale {
    stem: BundleRow;
    version: BundleVersionRow;
}

/** What every bundle card of one catalogue request is built from. */
interface BundleCardContext {
    /** The plan cards of the same response, in their order. */
    plans: PublicMarketingPlan[];
    promotions: PromotionRow[];
    locale: string;
    asOf: Date;
    /** Whether a day was asked for, rather than what is on sale at this moment. */
    dayAskedFor: boolean;
    needs: FeatureNeeds;
    labelMeta: LabelMeta;
}

/** A price as the catalogue names it, in both rhythms. */
interface PriceInBothRhythms {
    monthlyNet: number | null;
    yearlyNet: number | null;
}

/** One rhythm in the spellings the price rule, a promotion and the catalogue's fields use. */
const RHYTHMS = [
    {
        cycle: 'MONTHLY',
        promotionCycle: 'monthly',
        field: 'monthlyNet',
        discountedField: 'discountedMonthlyNet',
    },
    {
        cycle: 'YEARLY',
        promotionCycle: 'yearly',
        field: 'yearlyNet',
        discountedField: 'discountedYearlyNet',
    },
] as const;

/** The first of `texts` that says something, in the order given; empty where none does. */
function firstWritten(...texts: ReadonlyArray<string | null | undefined>): string {
    return texts.find((text) => text?.trim()) ?? '';
}

@Injectable()
export class PublicMarketingCatalogService {
    constructor(
        @Inject(PLAN_REPOSITORY_TOKEN)
        private readonly planRepo: PlanRepository,
        @Inject(MARKETING_PROJECTION_REPOSITORY_TOKEN)
        private readonly marketingRepo: MarketingProjectionRepository,
        @Inject(PROMOTION_REPOSITORY_TOKEN)
        private readonly promotionRepo: PromotionRepository,
        // Optional — supplies readable, translated feature/quota labels for
        // top features + matrix. If the adapter is missing, falls back to the keys.
        @Optional()
        @Inject(CATALOG_ENTRY_REPOSITORY_TOKEN)
        private readonly catalogEntryRepo: CatalogEntryRepository | null = null,
        // P11.7.3 + P11.7.4 — bundle display in the public catalog. Optional;
        // without the adapter, `bundles: []` remains (plan-only marketing).
        @Optional()
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundleRepo: BundleRepository | null = null,
        // Not optional: the module always provides it, `null` included, so a
        // catalogue that publishes the answer cannot be wired without one. An
        // `@Optional()` here would make "payments are not wired" and "the
        // registry is out of this module's scope" the same answer, and the
        // second one publishes "no payment method" while a form asks for one.
        @Inject(NEW_PAYMENT_METHODS_SOURCE_TOKEN)
        private readonly newPaymentMethodsSource: NewPaymentMethodsSource | null,
        @Optional()
        @Inject(TAX_TREATMENTS_TOKEN)
        private readonly taxes: TaxTreatments | null = null,
        // What the code replaces each feature by. Without it a plan and an
        // add-on name their features as their version was written.
        @Optional()
        @Inject(DISCOVERY_SNAPSHOT_TOKEN)
        private readonly discovery: Pick<DiscoverySnapshot, 'features'> | null = null,
        // Which features have no code yet, said where the grants are read from,
        // as an offer and `/billing/bundles` read it; without it the entries
        // say so.
        @Optional()
        @Inject(PLAN_CATALOG_SOURCE_TOKEN)
        private readonly planCatalogs: Pick<PlanCatalogSource, 'current'> | null = null,
    ) {}

    /**
     * The rate the page shows: the one the application passes, or where
     * config/saas.yaml names a tax adapter, its rate for a subscriber in the
     * issuer's country, said to be that country's.
     */
    private shownRate(
        vatRate: number | null,
        asOf: Date,
    ): { rate: number; shownFor: string | null } {
        if (vatRate !== null) {
            // One source of the rate: the start rule refuses this where
            // `SaaSiCatModule` composes the catalogue, and a `CatalogModule`
            // mounted on its own meets it here.
            if (this.taxes?.adapter) {
                throw new Error(
                    'catalog.publicMarketingCatalog.vatRate names a rate beside the tax adapter config/saas.yaml names. The adapter is the one source of the rate: remove vatRate.',
                );
            }
            return { rate: vatRate, shownFor: null };
        }
        if (!this.taxes) {
            throw new Error(
                'The public marketing catalogue has no vatRate and no tax adapter to take one from.',
            );
        }
        return { rate: this.taxes.shown(asOf, 'monthly').rate, shownFor: this.taxes.shownFor };
    }

    /** What a new payment method is taken with here, for the page that offers the plans. */
    private newPaymentMethods(): PublicNewPaymentMethods {
        const account = this.newPaymentMethodsSource?.forNewPaymentMethods() ?? null;
        if (!account) return { taken: false, methods: [] };
        return { taken: true, methods: [...account.methods] };
    }

    /**
     * The catalogue in `locale`, of this moment or of the `day` asked for. What
     * an operator writes at an add-on is on its card for either, but only while
     * the catalogue of this moment shows that add-on (`isShownNow`).
     */
    async getCatalog(
        locale: string,
        currency: string,
        vatRate: number | null,
        day?: Date,
    ): Promise<PublicMarketingCatalogResponse> {
        const asOf = day ?? new Date();
        const shown = this.shownRate(vatRate, asOf);
        const empty = { features: [], quotas: [] };
        // A repository that reads no versions has nothing on sale to show.
        if (!this.planRepo.findActivePlanVersion) {
            return {
                locale,
                currency,
                vatRate: shown.rate,
                vatRateShownFor: shown.shownFor,
                newPaymentMethods: this.newPaymentMethods(),
                plans: [],
                bundles: [],
                comparison: empty,
            };
        }
        const [plans, promotions, labelMeta, marketedBundles] = await Promise.all([
            this.planRepo.list({}),
            this.promotionRepo.list(),
            this.loadLabelMeta(locale),
            this.loadMarketedBundles(asOf),
        ]);
        const needs = await needsOnAPublicPage(
            [...labelMeta.features].map(([featureKey, meta]) => ({ ...meta, featureKey })),
            this.discovery,
            this.planCatalogs,
        );
        const out: PublicMarketingPlan[] = [];

        // Which plans were described in the language that was asked for, rather
        // than through the fallback. Read below, where at most one of them may
        // stay the recommended one.
        const inRequestedLocale = new Set<string>();

        for (const plan of plans) {
            const live = await versionOnSale(this.planRepo, plan.planKey, asOf);
            if (!live) continue;

            const own = await this.marketingRepo.findByTarget('PLAN', live.id, locale);
            const marketing =
                own ??
                (locale === DEFAULT_LOCALE
                    ? null
                    : await this.marketingRepo.findByTarget('PLAN', live.id, DEFAULT_LOCALE));
            if (!marketing || marketing.visible === false) continue;
            if (own) inRequestedLocale.add(plan.planKey);

            const monthlyNet = toNumber(live.monthlyNet);
            const yearlyNet = toNumber(live.yearlyNet);

            out.push({
                planKey: plan.planKey,
                label: marketing.displayLabel || plan.label,
                planVersionId: live.id,
                monthlyNet,
                yearlyNet,
                badge: marketing.badge ?? '',
                description: marketing.description ?? '',
                highlight: marketing.highlight ?? false,
                priceTag: marketing.priceTag ?? null,
                ctaLabel: marketing.ctaLabel ?? null,
                trialEnabled: marketing.trialEnabled ?? false,
                trialDays: marketing.trialDays ?? 30,
                topFeatures: (marketing.topFeatures ?? []).map((tf) =>
                    this.resolveTopFeature(tf, labelMeta),
                ),
                priority: marketing.priority ?? 0,
                promo: this.resolvePromo(
                    promotions,
                    { key: plan.planKey, type: 'PLAN' },
                    locale,
                    { monthlyNet, yearlyNet },
                    asOf,
                ),
                features: standingNamesOf(live.features ?? [], needs),
                quotas: { ...live.quotas },
            });
        }

        out.sort((a, b) => b.priority - a.priority);
        // At most one card carries the mark, and the language that was asked
        // for decides which — the rule is in `@saasicat/core` because the
        // SuperAdmin's preview of this page answers the same question.
        keepOneRecommended(out, inRequestedLocale);
        const cardContext: BundleCardContext = {
            plans: out,
            promotions,
            locale,
            asOf,
            dayAskedFor: day !== undefined,
            needs,
            labelMeta,
        };
        const publicBundles = (
            await Promise.all(
                marketedBundles.map((addOn) => this.toPublicBundle(addOn, cardContext)),
            )
        ).filter((bundle): bundle is PublicMarketingBundle => bundle !== null);
        return {
            locale,
            currency,
            vatRate: shown.rate,
            vatRateShownFor: shown.shownFor,
            newPaymentMethods: this.newPaymentMethods(),
            plans: out,
            bundles: publicBundles,
            comparison: this.buildComparison(out, labelMeta),
        };
    }

    /**
     * Loads the bundle version of each bundle on sale at `asOf` and filters on
     * `marketed === true`. Without a registered `BundleRepository` (apps
     * without the SuperAdmin bundle editor) the list is empty — the public
     * catalog stays plan-only.
     */
    private async loadMarketedBundles(asOf: Date): Promise<AddOnOnSale[]> {
        if (!this.bundleRepo) return [];
        const stems = await this.bundleRepo.list({ excludeDeleted: true });
        const out: AddOnOnSale[] = [];
        for (const stem of stems) {
            const version = await this.bundleRepo.findActiveBundleVersion(stem.id, asOf);
            if (version?.marketed) out.push({ stem, version });
        }
        return out;
    }

    /** The marketing entries of an add-on's version: in `locale`, and in the default language behind it. */
    private async addOnEntries(
        versionId: string,
        locale: string,
    ): Promise<{ own: MarketingProjectionRow | null; inherited: MarketingProjectionRow | null }> {
        const [own, inherited] = await Promise.all([
            this.marketingRepo.findByTarget('BUNDLE', versionId, locale),
            locale === DEFAULT_LOCALE
                ? null
                : this.marketingRepo.findByTarget('BUNDLE', versionId, DEFAULT_LOCALE),
        ]);
        return { own, inherited };
    }

    /**
     * Whether the catalogue of this moment shows the add-on in `locale`.
     *
     * The texts of a stem carry no date: they are what the operator wrote last,
     * whichever version a day asked for selects. Anybody may ask for any day, so
     * without this a note written after the last public version, or ahead of the
     * first, would be readable through that version's day.
     */
    private async isShownNow(bundleId: string, locale: string): Promise<boolean> {
        const version = await this.bundleRepo?.findActiveBundleVersion(bundleId, new Date());
        if (!version?.marketed) return false;
        const { own, inherited } = await this.addOnEntries(version.id, locale);
        return (own ?? inherited)?.visible !== false;
    }

    /**
     * The card of an add-on on sale, or null where its marketing entry hides it.
     *
     * Each text is read on its own, and the reader's language comes first: the
     * marketing entry in it, then the translation at the add-on; after those the
     * default language's entry, and last the add-on's own text, which is written
     * in the default language. An add-on has no marketing entry unless an
     * application writes one — the admin offers none — so its own texts are
     * what a prospect ordinarily reads.
     *
     * Of the stem only these two texts are public, and the description and the
     * translations only while the catalogue of this moment shows the add-on.
     */
    private async toPublicBundle(
        { stem, version: bv }: AddOnOnSale,
        context: BundleCardContext,
    ): Promise<PublicMarketingBundle | null> {
        const { promotions, locale, asOf, needs, labelMeta } = context;
        const { own, inherited } = await this.addOnEntries(bv.id, locale);
        const marketing = own ?? inherited;
        if (marketing?.visible === false) return null;
        const writtenIsPublic = !context.dayAskedFor || (await this.isShownNow(stem.id, locale));
        // `i18n` holds no default language: the text in it is the stem's own, the
        // one the operator edits. A value stored there regardless is not read.
        const translated = (field: 'label' | 'description') =>
            writtenIsPublic && locale !== DEFAULT_LOCALE
                ? translatedText(stem.i18n, locale, field)
                : undefined;
        const features = standingNamesOf(bv.features ?? [], needs);
        const requiresFeatures = missingInSelection(bv.features ?? [], needs);
        const besidePlans = context.plans.flatMap((plan) => {
            const priced = this.priceBesidePlan(bv, plan, context);
            return priced ? [priced] : [];
        });
        return {
            bundleKey: bv.bundleKey,
            label: firstWritten(
                own?.displayLabel,
                translated('label'),
                inherited?.displayLabel,
                stem.label,
            ),
            bundleVersionId: bv.id,
            monthlyNet: toNumber(bv.monthlyNet),
            yearlyNet: toNumber(bv.yearlyNet),
            planPrices: besidePlans.map((priced) => priced.price),
            description: firstWritten(
                own?.description,
                translated('description'),
                inherited?.description,
                writtenIsPublic ? stem.description : null,
            ),
            priceTag: marketing?.priceTag ?? null,
            features,
            requiresFeatures,
            featureLabels: this.resolveBundleFeatureLabels(
                [...features, ...requiresFeatures],
                labelMeta,
            ),
            quotas: { ...bv.quotas },
            promo: this.resolvePromo(
                promotions,
                { key: bv.bundleKey, type: 'BUNDLE' },
                locale,
                { monthlyNet: toNumber(bv.monthlyNet), yearlyNet: toNumber(bv.yearlyNet) },
                asOf,
                besidePlans.find((priced) => priced.promotion !== null)?.promotion ?? null,
            ),
            compatiblePlanKeys: [...(bv.compatibility?.planIds ?? [])],
        };
    }

    /**
     * What `bv` costs beside `plan`, as a sign-up for that plan concludes it:
     * billed in the plan's rhythm, priced by the rule every booking, offer and
     * contract takes (`resolveBundlePriceNet`), where the rule for an add-on
     * beside a plan lets it run (`addOnMisfits`), with the promotion checkout
     * applies to that price. Null where it runs beside the plan in neither
     * rhythm the plan is sold in.
     */
    private priceBesidePlan(
        bv: BundleVersionRow,
        plan: PublicMarketingPlan,
        context: BundleCardContext,
    ): { price: PublicBundlePlanPrice; promotion: PromotionRow | null } | null {
        const price: PublicBundlePlanPrice = {
            planKey: plan.planKey,
            monthlyNet: null,
            yearlyNet: null,
            discountedMonthlyNet: null,
            discountedYearlyNet: null,
        };
        let promotion: PromotionRow | null = null;
        for (const rhythm of RHYTHMS) {
            if (plan[rhythm.field] === null) continue;
            // The plan as the catalogue sells it: the version a new customer is bound to.
            const beside = {
                planKey: plan.planKey,
                billingCycle: rhythm.cycle,
                features: plan.features,
            };
            if (addOnMisfits(bv, beside, rhythm.cycle).length > 0) continue;
            const listNet = resolveBundlePriceNet(bv, plan.planKey, rhythm.cycle);
            const promoted = promotionOnPrice(
                context.promotions,
                bv.bundleKey,
                context.locale,
                rhythm.promotionCycle,
                listNet,
                context.asOf,
                'BUNDLE',
            );
            price[rhythm.field] = listNet;
            price[rhythm.discountedField] = promoted ? promoted.result.discounted : null;
            promotion ??= promoted?.promotion ?? null;
        }
        if (price.monthlyNet === null && price.yearlyNet === null) return null;
        return { price, promotion };
    }

    /**
     * Labels for bundle features ∪ their requires (#48): `comparison.features`
     * only covers the plan-feature union — bundle-only features would
     * otherwise get no label in the public payload. Curated keys only;
     * without a CatalogEntryRepository the map stays empty (frontends fall
     * back to the key).
     */
    private resolveBundleFeatureLabels(
        featureKeys: string[],
        meta: LabelMeta,
    ): Record<string, string> {
        const labels: Record<string, string> = {};
        for (const key of featureKeys) {
            const label = meta.features.get(key)?.label;
            if (label) labels[key] = label;
        }
        return labels;
    }

    /** Loads the translated feature/quota labels (+ sortOrder) for a locale. */
    private async loadLabelMeta(locale: string): Promise<LabelMeta> {
        const features = new Map<string, FeatureMeta>();
        const quotas = new Map<string, QuotaMeta>();
        if (!this.catalogEntryRepo) return { features, quotas };

        const [featureRows, quotaRows] = await Promise.all([
            this.catalogEntryRepo.listFeatures({}),
            this.catalogEntryRepo.listQuotas({}),
        ]);
        for (const f of featureRows) {
            features.set(f.featureKey, {
                label: translatedText(f.i18n, locale, 'label') || f.label || f.featureKey,
                sortOrder: f.sortOrder ?? 0,
                requires: f.requires ?? [],
                plannedOnly: f.plannedOnly ?? false,
            });
        }
        for (const q of quotaRows) {
            quotas.set(q.quotaKey, {
                label: translatedText(q.i18n, locale, 'label') || q.label || q.quotaKey,
                unit: translatedText(q.i18n, locale, 'unit') || q.unit || '',
                sortOrder: q.sortOrder ?? 0,
            });
        }
        return { features, quotas };
    }

    /**
     * Resolves the displayed label of a top feature: the `label` override
     * wins; otherwise the translated label of the referenced `key`.
     */
    private resolveTopFeature(tf: MarketingTopFeature, meta: LabelMeta): MarketingTopFeature {
        let key = tf.key;
        let override = (tf.label ?? '').trim();
        // Migration: legacy entries without a `key` whose `label` is itself a
        // known feature/quota key are treated as key-referenced — so even
        // unmigrated data gets locale-resolved.
        if (!key && override && (meta.features.has(override) || meta.quotas.has(override))) {
            key = override;
            override = '';
        }
        if (override) return { key, label: override, strong: tf.strong ?? '' };
        const resolved =
            (key && (meta.features.get(key)?.label ?? meta.quotas.get(key)?.label)) || key || '';
        return { key, label: resolved, strong: tf.strong ?? '' };
    }

    /** Row definitions of the comparison matrix (feature/quota union + labels). */
    private buildComparison(
        plans: PublicMarketingPlan[],
        meta: LabelMeta,
    ): { features: PublicComparisonRow[]; quotas: PublicComparisonRow[] } {
        const featureKeys = new Set<string>();
        const quotaKeys = new Set<string>();
        for (const plan of plans) {
            for (const f of plan.features) featureKeys.add(f);
            for (const q of Object.keys(plan.quotas)) quotaKeys.add(q);
        }

        // Staircase sort: features with the broadest plan coverage first,
        // on a tie those contained in the leading plan columns first
        // (column order = payload order of the plans), then by label.
        // Frontends render the rows in payload order — producing the same
        // staircase matrix everywhere as in the AdminUI plan comparison.
        const presence = new Map<string, { count: number; mask: string }>();
        for (const key of featureKeys) {
            let count = 0;
            let mask = '';
            for (const plan of plans) {
                const has = plan.features.includes(key);
                mask += has ? '1' : '0';
                if (has) count += 1;
            }
            presence.set(key, { count, mask });
        }
        const featureRows: PublicComparisonRow[] = [...featureKeys]
            .map((key) => ({ key, label: meta.features.get(key)?.label ?? key }))
            .sort((a, b) => {
                const pa = presence.get(a.key)!;
                const pb = presence.get(b.key)!;
                if (pa.count !== pb.count) return pb.count - pa.count;
                if (pa.mask !== pb.mask) return pb.mask.localeCompare(pa.mask);
                return a.label.localeCompare(b.label);
            });
        const quotaRows: PublicComparisonRow[] = [...quotaKeys]
            .map((key) => ({
                key,
                label: meta.quotas.get(key)?.label ?? key,
                unit: meta.quotas.get(key)?.unit ?? '',
            }))
            .sort(
                (a, b) =>
                    (meta.quotas.get(a.key)?.sortOrder ?? 0) -
                        (meta.quotas.get(b.key)?.sortOrder ?? 0) || a.label.localeCompare(b.label),
            );

        return { features: featureRows, quotas: quotaRows };
    }

    /**
     * The promotion a card carries, with the discounted prices of `base`.
     * `lowersElsewhere` is one that lowers another price the same card names —
     * an add-on's price beside a plan — and carries the badge where `base` has
     * no price it lowers.
     */
    private resolvePromo(
        promotions: PromotionRow[],
        target: { key: string; type: 'PLAN' | 'BUNDLE' },
        locale: string,
        base: PriceInBothRhythms,
        asOf: Date,
        lowersElsewhere: PromotionRow | null = null,
    ): PublicMarketingPromo | null {
        const monthly = promotionOnPrice(
            promotions,
            target.key,
            locale,
            'monthly',
            base.monthlyNet,
            asOf,
            target.type,
        );
        const yearly = promotionOnPrice(
            promotions,
            target.key,
            locale,
            'yearly',
            base.yearlyNet,
            asOf,
            target.type,
        );
        // A badge over a price it does not lower would advertise nothing.
        const promo = (monthly ?? yearly)?.promotion ?? lowersElsewhere;
        if (!promo) return null;

        return {
            type: promo.type,
            ...promotionTextsFor(promo, locale),
            color: promo.color,
            discountedMonthlyNet: monthly ? monthly.result.discounted : null,
            discountedYearlyNet: yearly ? yearly.result.discounted : null,
        };
    }
}
