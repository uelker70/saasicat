// An add-on version as a subscriber compares it with another: the side a
// retirement's notice, its reminder, the early switch and an offer each read,
// priced beside one plan, and the differences between two of them.

import {
    classifyBundleVersionDiff,
    type BillingCycle,
    type BundleVersionFields,
    type BundleVersionSide,
    type BundleVersionRetiredNotice,
    type BundleVersionRow,
    type VersionChange,
} from '@saasicat/core';

import type { StandingNames } from '../entitlement/feature-aliases.js';
import { resolveBundlePriceNet } from './bundle-price.js';

/**
 * One version as a subscriber compares it, priced beside `planKey` —
 * `pricingOverrides` included — or at its own prices where no plan is named.
 * Its features go by today's names, so a version that renames one is not read
 * as taking it away (`SC-BUN-102`).
 */
export function bundleVersionSide(
    standingNames: StandingNames,
    version: BundleVersionRow,
    planKey: string | null,
): BundleVersionSide {
    const priced = planKey === null ? { ...version, pricingOverrides: [] } : version;
    return {
        bundleVersionId: version.id,
        bundleKey: version.bundleKey,
        label: version.label,
        version: version.version,
        features: standingNames(version.features),
        quotas: { ...version.quotas },
        monthlyNet: resolveBundlePriceNet(priced, planKey ?? '', 'MONTHLY'),
        yearlyNet: resolveBundlePriceNet(priced, planKey ?? '', 'YEARLY'),
    };
}

/**
 * What the catalogue's diff compares of a side: what it grants, and its price
 * in each rhythm — or, with `inRhythm`, in that rhythm alone, the other left
 * out of the comparison.
 */
export function comparedFieldsOfSide(
    side: BundleVersionSide,
    inRhythm?: BillingCycle,
): BundleVersionFields {
    return {
        features: [...side.features],
        quotas: { ...side.quotas },
        monthlyNet: inRhythm === 'YEARLY' ? null : side.monthlyNet,
        yearlyNet: inRhythm === 'MONTHLY' ? null : side.yearlyNet,
    };
}

/** Every difference, from one version to the other, as the catalogue's diff states it. */
export function bundleVersionChanges(
    from: BundleVersionSide,
    to: BundleVersionSide,
): VersionChange[] {
    return classifyBundleVersionDiff(comparedFieldsOfSide(from), comparedFieldsOfSide(to)).changes;
}

/**
 * A told notice's two versions as they compare beside `planKey` now: each
 * priced for that plan as the catalogue holds it (`retired`, `replacement`),
 * and the differences between them. Where a version cannot be read, the
 * side the notice recorded stands, its features by today's names too.
 */
export function bundleRetirementSidesFor(
    standingNames: StandingNames,
    told: Pick<BundleVersionRetiredNotice, 'retired' | 'replacement'>,
    planKey: string,
    retired: BundleVersionRow | null,
    replacement: BundleVersionRow | null,
): Pick<BundleVersionRetiredNotice, 'planKey' | 'retired' | 'replacement' | 'changes'> {
    const sideOf = (version: BundleVersionRow | null, recorded: BundleVersionSide) =>
        version
            ? bundleVersionSide(standingNames, version, planKey)
            : { ...recorded, features: standingNames(recorded.features) };
    const retiredSide = sideOf(retired, told.retired);
    const replacementSide = sideOf(replacement, told.replacement);
    return {
        planKey,
        retired: retiredSide,
        replacement: replacementSide,
        changes: bundleVersionChanges(retiredSide, replacementSide),
    };
}
