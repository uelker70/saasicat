import type {
    MarketingProjectionRow,
    MarketingTopFeature,
    PlanRow,
    PlanVersionRow,
} from '@saasicat/core';

export type MarketingCatalogTab = 'preview' | 'admin' | 'promos';

/** Resolved marketing values — from the projection or plan defaults. */
export interface ResolvedMarketing {
    /** Locale-specific plan name; empty = fallback to `plan.label` (DE master data). */
    displayLabel: string;
    visible: boolean;
    highlight: boolean;
    badge: string;
    priority: number;
    description: string;
    trialEnabled: boolean;
    trialDays: number;
    ctaLabel: string | null;
    topFeatures: MarketingTopFeature[];
    priceTag: string | null;
}

export interface MarketingRow {
    plan: PlanRow;
    accent: string;
    /** Version currently selected in the UI (default: today-active). */
    liveVersion: PlanVersionRow | null;
    /** Whether the versions of the plan could be read, so that none means there is none. */
    versionsKnown: boolean;
    /** All published versions of the plan, sorted by validFrom asc. */
    publishedVersions: PlanVersionRow[];
    projection: MarketingProjectionRow | null;
    m: ResolvedMarketing;
}

export interface FeatureSuggestion {
    /** Feature/quota key — persisted on the top feature. */
    key: string;
    /** Translated display label (only for the suggestion chip). */
    label: string;
    strong: string;
}

/** The fields of an entry that save themselves when they are left. */
export type MarketingField = 'badge' | 'displayLabel' | 'description' | 'trialDays' | 'ctaLabel';

/** What of an entry is drafted and stored on its own; the top features are one part. */
export type MarketingEntryPart = MarketingField | 'topFeatures';

export interface MarketingFieldEdits {
    /** What the field shows: what is being typed, or else what is stored. */
    textOf: (row: MarketingRow, field: MarketingField) => string;
    /** Why what stands in the field is not stored, or `null`. */
    errorOf: (row: MarketingRow, field: MarketingField) => string | null;
    type: (row: MarketingRow, field: MarketingField, typed: string) => void;
    /** Stores the field, where it says something else than before. */
    commit: (row: MarketingRow, field: MarketingField) => void;
}
