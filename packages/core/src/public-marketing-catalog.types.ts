// PublicMarketingCatalog — auth-free marketing projection for the website
// (pricing page). Merges marketed Plans + MarketingProjection + active
// promotions into fully rendered plan cards.
//
// Unlike `/billing/plans` (bare plan list), this wire format carries the
// marketing data maintained in the SuperAdmin: badge, teaser, top features,
// highlight, CTA, trial — plus the currently active promotion with an
// already-computed discount price.

import type { MarketingTopFeature } from './catalog-entry.types.js';
import type { PaymentMethodType } from './payment-gateway.types.js';
import type { PromotionType } from './promotion.types.js';

/** Active promotion of a plan card — discount already computed. */
export interface PublicMarketingPromo {
    type: PromotionType;
    /** Locale-resolved badge (e.g. "Spring offer"). */
    badge: string;
    /** Locale-resolved fineprint below the CTA. */
    fineprint: string;
    /** UI accent color (ribbon). */
    color: string;
    /** Discounted net monthly price; null if not applicable. */
    discountedMonthlyNet: number | null;
    /** Discounted net yearly price; null if not applicable. */
    discountedYearlyNet: number | null;
}

/** A fully marketed plan card. */
export interface PublicMarketingPlan {
    planKey: string;
    label: string;
    /** Live PlanVersion ID — for the CheckoutOffer on click. */
    planVersionId: string;
    monthlyNet: number | null;
    yearlyNet: number | null;
    /** Editorial badge (empty = no badge). */
    badge: string;
    /** Teaser / description text. */
    description: string;
    /**
     * The recommended plan, and at most one card in a catalogue carries it —
     * see `keepOneRecommended`, which decides it per language served.
     */
    highlight: boolean;
    /**
     * Formatted pricing tag from the MarketingProjection (#47, e.g.
     * "€ 9.90 / month" or "on request"). null/missing = frontends
     * format automatically from monthlyNet/yearlyNet.
     */
    priceTag?: string | null;
    /** CTA override; null = automatic text. */
    ctaLabel: string | null;
    trialEnabled: boolean;
    trialDays: number;
    topFeatures: MarketingTopFeature[];
    /** Sort priority DESC. */
    priority: number;
    /** Currently active promotion or null. */
    promo: PublicMarketingPromo | null;
    /** Feature keys included in the plan — for the comparison matrix. */
    features: string[];
    /** Quota limits of the plan (`-1` = unlimited) — for the matrix. */
    quotas: Record<string, number>;
}

/**
 * What an add-on costs beside one plan of the catalogue, as a contract for that
 * plan takes it: the add-on billed in the plan's own rhythm, at the price the
 * add-on carries for that plan (its override where there is one), and the
 * promotion on that price.
 *
 * `null` means the add-on cannot be had beside the plan in that rhythm — no
 * price for the combination, or the plan itself is not sold in it — never that
 * it is free.
 */
export interface PublicBundlePlanPrice {
    planKey: string;
    monthlyNet: number | null;
    yearlyNet: number | null;
    /** The monthly price after the add-on's promotion; null where none lowers it. */
    discountedMonthlyNet: number | null;
    /** The yearly price after the add-on's promotion; null where none lowers it. */
    discountedYearlyNet: number | null;
}

/**
 * A marketed bundle card for the public catalog (P11.7.3 +
 * P11.7.4). Bundles are offered as standalone add-ons to plans;
 * `compatiblePlanKeys` lists the plans in which the bundle may be
 * booked (empty = all plans allowed).
 */
export interface PublicMarketingBundle {
    bundleKey: string;
    /**
     * What the add-on is called, in the language asked for where it is written
     * in it — in the marketing entry of the version, else in the translations of
     * the add-on — and otherwise in the default language, from the same two
     * places. The contract and the invoice call it by the add-on's own name, in
     * the default language.
     */
    label: string;
    /** Live BundleVersion ID — for the `add` request of the tenant self-service. */
    bundleVersionId: string;
    /**
     * The bundle version's own price, before any plan's override. What a
     * prospect pays beside a plan is in `planPrices`.
     */
    monthlyNet: number | null;
    /** The bundle version's own yearly price, before any plan's override. */
    yearlyNet: number | null;
    /**
     * The price beside each plan of this catalogue the add-on can be booked
     * with, in the order of `plans`. A plan it is restricted away from, or has
     * no price for in either rhythm, has no entry; an add-on priced only through
     * one plan's override has that plan's entry alone.
     */
    planPrices: PublicBundlePlanPrice[];
    /**
     * What the operator wrote about the add-on, resolved as `label` is and apart
     * from it: a translated name leaves a missing description in the default
     * language. Empty where none is written anywhere, and where `?asOf=` asks for
     * a day of an add-on that today's catalogue does not show, unless a marketing
     * entry gives one. The same goes for the translated `label`.
     */
    description: string;
    /**
     * Formatted pricing tag from the MarketingProjection (#47) — analogous
     * to `PublicMarketingPlan.priceTag`. null/missing = automatic
     * formatting from monthlyNet/yearlyNet.
     */
    priceTag?: string | null;
    /** Feature keys included in the bundle. */
    features: string[];
    /** Quota top-ups of the bundle (`-1` = unlimited). */
    quotas: Record<string, number>;
    /**
     * The bundle promotion running now, where it lowers the base price or a
     * price in `planPrices`; null otherwise. Its discounted prices are those of
     * the base price, and null where there is none — the discounted price
     * beside a plan is in `planPrices`.
     */
    promo: PublicMarketingPromo | null;
    /**
     * Plan keys the bundle is compatible with. Empty array =
     * universal for all plans. The UI filters the display accordingly.
     */
    compatiblePlanKeys: string[];
    /**
     * What the bundle needs and is not granted by itself, by the names of
     * today: what an offer of it is refused for where neither the plan nor
     * another bundle brings it. The configurator greys out the bundle when these keys lie neither in
     * the selected plan nor in the current selection. Missing/empty =
     * self-contained or no requires data available.
     */
    requiresFeatures?: string[];
    /**
     * Locale-resolved display labels for `features` ∪ `requiresFeatures`
     * (#48). `comparison.features` only covers the plan feature union —
     * bundle-only features (e.g. RESOURCE_MANAGEMENT) would otherwise get no
     * label. Source: curated FeatureCatalogEntries incl. i18n. Only keys
     * with a curated entry are included; frontends fall back to the key
     * itself for missing keys. Missing/empty = no
     * CatalogEntryRepository registered.
     */
    featureLabels?: Record<string, string>;
}

/** A row of the comparison matrix (feature or quota). */
export interface PublicComparisonRow {
    key: string;
    /** Locale-resolved display label. */
    label: string;
    /** Quotas only: display unit. */
    unit?: string;
}

/**
 * What this installation takes a new payment method with, so a page offering the
 * plans can say it before anybody reaches the form.
 *
 * It is the account `config/saas.yaml#payments.newPaymentMethods` names, with the
 * gateway bound for it — the same account a sign-up's payment step and a tenant's
 * own change both go to. Whether an installation runs sign-ups at all is not part
 * of it: that is the application's own wiring, and the application knows it.
 *
 * Which account it is and who keeps the payment method stay inside: a prospect is
 * told that a card or a direct debit will be asked for, not where it is kept.
 */
export interface PublicNewPaymentMethods {
    /** Whether a new payment method is taken here at all. */
    taken: boolean;
    /** The methods the form offers, in the order the installation names them; empty where none is taken. */
    methods: PaymentMethodType[];
}

/** Response of `GET /public/marketing-catalog`. */
export interface PublicMarketingCatalogResponse {
    locale: string;
    currency: string;
    /** VAT rate in percent — for the CheckoutOffer price breakdown. */
    vatRate: number;
    /**
     * The country the rate applies to: the issuer's, where a tax adapter
     * decides and a subscriber elsewhere may be charged another — the page says
     * so (`SC-PRIC-037`). `null` where the one rate of the file applies to all.
     */
    vatRateShownFor: string | null;
    /** What a new payment method is taken with here, if one is taken. */
    newPaymentMethods: PublicNewPaymentMethods;
    /** Visible, marketed plans — sorted by `priority` DESC. */
    plans: PublicMarketingPlan[];
    /**
     * Visible, marketed bundles (P11.7.3 + P11.7.4) — as standalone
     * add-ons to the plans. The tenant self-service UI filters client-side
     * via `compatiblePlanKeys` against its own plan; the backend
     * does not filter here, so the marketing comparison page shows all
     * bundles.
     */
    bundles: PublicMarketingBundle[];
    /**
     * Row definitions of the comparison matrix — union of all
     * feature/quota keys across the visible plans, with labels.
     */
    comparison: {
        features: PublicComparisonRow[];
        quotas: PublicComparisonRow[];
    };
}
