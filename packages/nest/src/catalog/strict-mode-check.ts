// Strict mode check — drift between the DB catalog and the discovery snapshot.
//
// Pure functions, no NestJS DI, no side effects. Testable in isolation.
// Called by catalog services before a mutation is persisted.

import type {
    ApprovedCatalogKeys,
    DiscoverySnapshot,
    StrictModeWarning,
    StrictModeWarningCode,
} from '@saasicat/core';

/**
 * Advisory warnings (#35): they inform but never block — not even in
 * `strictModeCheckMode: 'blocking'`, Seed-Gate, or Preflight. Reason: a
 * `requires` feature may be satisfied outside the checked draft
 * (e.g. the Plan covers a Bundle's dependency), which the draft check
 * cannot know without booking context.
 */
export const ADVISORY_STRICT_MODE_CODES: ReadonlySet<StrictModeWarningCode> = new Set([
    'PLAN_FEATURE_DEPENDENCY_UNSATISFIED',
    'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
]);

/** Returns only the warnings that are allowed to gate in blocking paths. */
export function blockingStrictModeWarnings(warnings: StrictModeWarning[]): StrictModeWarning[] {
    return warnings.filter((w) => !ADVISORY_STRICT_MODE_CODES.has(w.code));
}

/**
 * Dependency check (#35): reports `requires` features of a selected
 * feature that are not also part of the selection. Combined drafts
 * (e.g. the SPORTPLATZ bundle) that contain their own dependencies
 * produce no warning.
 */
function dependencyWarnings(
    features: string[],
    snapshot: DiscoverySnapshot,
    code: 'PLAN_FEATURE_DEPENDENCY_UNSATISFIED' | 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED',
): StrictModeWarning[] {
    const warnings: StrictModeWarning[] = [];
    const requiresByFeature = new Map(
        snapshot.features.map((f) => [f.featureKey, f.requires ?? []]),
    );
    const selected = new Set(features);
    features.forEach((feature, index) => {
        for (const required of requiresByFeature.get(feature) ?? []) {
            if (selected.has(required)) continue;
            warnings.push({
                code,
                // Own words: a hint on a draft names the one feature and what it
                // needs; the refusal of a booking lists everything missing.
                message: `Feature '${feature}' requires '${required}', which is missing from this selection. The tenant must cover that dependency some other way (for example through the plan) — otherwise the feature will not work.`,
                field: `features[${index}]`,
                value: required,
            });
        }
    });
    return warnings;
}

/**
 * Validates a Bundle draft definition against the current discovery snapshot.
 * Returns a (possibly empty) list of warnings.
 *
 * Checked:
 * - **Feature existence** (`BUNDLE_FEATURE_UNKNOWN`): every `features[i]`
 *   must exist as a `DiscoveredFeature` in the snapshot. Code is the
 *   source of truth for features (via @ImplementsCapability). Keys in
 *   `marketedOnlyFeatures` are deliberately exempt — marketed
 *   non-code features (e.g. support SLAs) that never have a Capability.
 * - **Quota existence** (`QUOTA_MISSING`): every `quotas` key must exist
 *   as a `DiscoveredQuota` in the snapshot (provided the app uses quotas
 *   at all — empty quotas are allowed).
 * - **Plan key existence** (`BUNDLE_PLAN_KEY_UNKNOWN`, optional via
 *   `knownPlanKeys`): every `compatibility.planIds[i]` must be an
 *   existing PlanKey in the current Project. Called by the
 *   BundlesService once the plan list is available;
 *   `knownPlanKeys = null` skips the check (e.g. when the PlanRepository
 *   is not registered).
 * - **Approved gate** (`BUNDLE_FEATURE_NOT_APPROVED`/`QUOTA_NOT_APPROVED`,
 *   optional via `approved`, #20 Slice 5): only approved features/quotas
 *   (`discoveryStatus = 'approved'`) are sellable. `approved = null`
 *   skips the approval part; marketed-only features are exempt.
 * - **Feature dependencies** (`BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED`, #35,
 *   advisory): `requires` features that are not in the Bundle itself.
 *
 * **Not** checked (belongs in other validations):
 * - Pricing (purely business, no discovery relation)
 */
export function validateBundleDraft(
    draft: {
        features: string[];
        quotas: Record<string, number>;
        compatibility?: { planIds?: string[] };
    },
    snapshot: DiscoverySnapshot,
    knownPlanKeys: Set<string> | null = null,
    marketedOnlyFeatures: ReadonlySet<string> = new Set(),
    approved: ApprovedCatalogKeys | null = null,
): StrictModeWarning[] {
    const warnings: StrictModeWarning[] = [];

    const knownFeatures = new Set(snapshot.features.map((f) => f.featureKey));
    const knownQuotas = new Set(snapshot.quotas.map((q) => q.quotaKey));

    draft.features.forEach((feature, index) => {
        if (marketedOnlyFeatures.has(feature)) return;
        if (knownFeatures.has(feature)) {
            if (approved && !approved.features.has(feature)) {
                warnings.push({
                    code: 'BUNDLE_FEATURE_NOT_APPROVED',
                    message: `Feature '${feature}' is not approved (status != approved). Only approved features are sellable — approve it in the discovery review (#20).`,
                    field: `features[${index}]`,
                    value: feature,
                });
            }
            return;
        }
        warnings.push({
            code: 'BUNDLE_FEATURE_UNKNOWN',
            message: `Feature '${feature}' was not found in the discovery snapshot. Either the code is missing an @ImplementsCapability(..., { feature: '${feature}' }) annotation, or the feature is obsolete.`,
            field: `features[${index}]`,
            value: feature,
        });
    });

    for (const quotaKey of Object.keys(draft.quotas ?? {})) {
        if (!knownQuotas.has(quotaKey)) {
            warnings.push({
                code: 'QUOTA_MISSING',
                message: `Quota '${quotaKey}' was not found in the discovery snapshot. In code, a class must be annotated with @DefinesQuota({ key: '${quotaKey}', ... }).`,
                field: `quotas.${quotaKey}`,
                value: quotaKey,
            });
        } else if (approved && !approved.quotas.has(quotaKey)) {
            warnings.push({
                code: 'QUOTA_NOT_APPROVED',
                message: `Quota '${quotaKey}' is not approved (status != approved). Only approved quotas are sellable — approve it in the discovery review (#20).`,
                field: `quotas.${quotaKey}`,
                value: quotaKey,
            });
        }
    }

    if (knownPlanKeys !== null) {
        const planIds = draft.compatibility?.planIds ?? [];
        planIds.forEach((planKey, index) => {
            if (knownPlanKeys.has(planKey)) return;
            warnings.push({
                code: 'BUNDLE_PLAN_KEY_UNKNOWN',
                message: `Plan '${planKey}' from compatibility.planIds does not exist in the project. Either fix the planKey, or create the plan record first.`,
                field: `compatibility.planIds[${index}]`,
                value: planKey,
            });
        });
    }

    warnings.push(
        ...dependencyWarnings(draft.features, snapshot, 'BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED'),
    );

    return warnings;
}

/**
 * Validates a PlanVersion draft definition against the discovery snapshot
 *. Returns a (possibly empty) list of
 * warnings.
 *
 * Checked:
 * - **Feature existence** (`PLAN_FEATURE_UNKNOWN`): every `features[i]`
 *   must exist as a `DiscoveredFeature` in the snapshot. Code is the
 *   source of truth for features (via @ImplementsCapability). Keys in
 *   `marketedOnlyFeatures` are deliberately exempt — marketed
 *   non-code features (e.g. support SLAs) that never have a Capability.
 * - **Quota existence** (`QUOTA_MISSING`): every `quotas` key must exist
 *   as a `DiscoveredQuota` (via `@DefinesQuota`) in the snapshot.
 * - **Approved gate** (`PLAN_FEATURE_NOT_APPROVED`/`QUOTA_NOT_APPROVED`,
 *   optional via `approved`, #20 Slice 5): only approved features/quotas
 *   are sellable. `approved = null` skips the approval part.
 * - **Feature dependencies** (`PLAN_FEATURE_DEPENDENCY_UNSATISFIED`, #35,
 *   advisory): `requires` features that are not in the Plan itself —
 *   may be covered at the Tenant by booked Bundles.
 *
 * **Not** checked (belongs in other validations):
 * - Pricing (purely business)
 * - Marketing fields (separately in §8.2 item 6)
 */
export function validatePlanDraft(
    draft: { features: string[]; quotas: Record<string, number> },
    snapshot: DiscoverySnapshot,
    marketedOnlyFeatures: ReadonlySet<string> = new Set(),
    approved: ApprovedCatalogKeys | null = null,
): StrictModeWarning[] {
    const warnings: StrictModeWarning[] = [];

    const knownFeatures = new Set(snapshot.features.map((f) => f.featureKey));
    const knownQuotas = new Set(snapshot.quotas.map((q) => q.quotaKey));

    draft.features.forEach((feature, index) => {
        if (marketedOnlyFeatures.has(feature)) return;
        if (knownFeatures.has(feature)) {
            if (approved && !approved.features.has(feature)) {
                warnings.push({
                    code: 'PLAN_FEATURE_NOT_APPROVED',
                    message: `Feature '${feature}' is not approved (status != approved). Only approved features are sellable — approve it in the discovery review (#20).`,
                    field: `features[${index}]`,
                    value: feature,
                });
            }
            return;
        }
        warnings.push({
            code: 'PLAN_FEATURE_UNKNOWN',
            message: `Feature '${feature}' was not found in the discovery snapshot. Either the code is missing an @ImplementsCapability(..., { feature: '${feature}' }) annotation, or the feature is obsolete.`,
            field: `features[${index}]`,
            value: feature,
        });
    });

    for (const quotaKey of Object.keys(draft.quotas ?? {})) {
        if (!knownQuotas.has(quotaKey)) {
            warnings.push({
                code: 'QUOTA_MISSING',
                message: `Quota '${quotaKey}' was not found in the discovery snapshot. In code, a class must be annotated with @DefinesQuota({ key: '${quotaKey}', ... }).`,
                field: `quotas.${quotaKey}`,
                value: quotaKey,
            });
        } else if (approved && !approved.quotas.has(quotaKey)) {
            warnings.push({
                code: 'QUOTA_NOT_APPROVED',
                message: `Quota '${quotaKey}' is not approved (status != approved). Only approved quotas are sellable — approve it in the discovery review (#20).`,
                field: `quotas.${quotaKey}`,
                value: quotaKey,
            });
        }
    }

    warnings.push(
        ...dependencyWarnings(draft.features, snapshot, 'PLAN_FEATURE_DEPENDENCY_UNSATISFIED'),
    );

    return warnings;
}
