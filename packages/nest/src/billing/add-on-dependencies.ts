import {
    BILLING_ERROR_CODES,
    buildFeatureRequiresIndex,
    collectUnsatisfiedRequires,
    type BundleFeatureShape,
    type CatalogEntryRepository,
    type FeatureRequiresIndex,
} from '@saasicat/core';

import type { PlanBeside } from './add-on-fits-plan.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';

/** What an add-on can take a feature it needs from: the plan, and the other add-ons it runs beside. */
export interface SuppliersOfFeatures {
    readonly plan: Pick<PlanBeside, 'features'>;
    readonly addOns: readonly Pick<BundleFeatureShape, 'features'>[];
}

/**
 * What each feature needs, as `entries` says it; nothing needs any where the
 * installation keeps no such catalogue. The catalogue is read on no
 * transaction, so whoever decides under a lock reads it before.
 */
export async function featureRequiresIn(
    entries: Pick<CatalogEntryRepository, 'listFeatures'> | null,
): Promise<FeatureRequiresIndex> {
    return buildFeatureRequiresIndex(entries ? await entries.listFeatures({}) : []);
}

/**
 * The features `addOn` needs that neither it nor `beside` brings, sorted. An
 * add-on cancelled for later still brings its own until it ends.
 */
export function missingDependenciesOf(
    addOn: Pick<BundleFeatureShape, 'features'>,
    beside: SuppliersOfFeatures,
    requires: FeatureRequiresIndex,
): string[] {
    const brought = new Set(beside.plan.features);
    for (const other of beside.addOns) {
        for (const feature of other.features) brought.add(feature);
    }
    return collectUnsatisfiedRequires(addOn.features, requires).filter((key) => !brought.has(key));
}

/**
 * The refusal of an add-on that needs the features `missing`, or null where it
 * needs none — one answer for the preview, a booking, the undoing of a
 * cancellation and a selection.
 */
export function dependencyRefusal(missing: readonly string[]): BundleBookingRefusal | null {
    if (missing.length === 0) return null;
    const features = missing.join(', ');
    return {
        code: BILLING_ERROR_CODES.BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED,
        message:
            `The bundle requires [${features}] — present neither in the plan ` +
            'nor in the active bundles.',
        params: { features },
    };
}

/**
 * The add-ons of `chosen`, booked together or not at all, that need a feature
 * nothing brings, each with what it lacks: neither `beside` nor another of
 * them that can be booked itself. One that cannot brings nothing, so an add-on
 * that needed it falls with it. In whatever order they were chosen, and where
 * two need each other, both can be booked.
 */
export function lackingInSelection<T extends Pick<BundleFeatureShape, 'features'>>(
    chosen: readonly T[],
    beside: SuppliersOfFeatures,
    requires: FeatureRequiresIndex,
): ReadonlyMap<T, readonly string[]> {
    const lacking = new Map<T, readonly string[]>();
    let kept = [...chosen];
    for (;;) {
        const suppliers = { ...beside, addOns: [...beside.addOns, ...kept] };
        const falling = kept.flatMap((addOn) => {
            const missing = missingDependenciesOf(addOn, suppliers, requires);
            return missing.length > 0 ? [[addOn, missing] as const] : [];
        });
        if (falling.length === 0) return lacking;
        for (const [addOn, missing] of falling) lacking.set(addOn, missing);
        kept = kept.filter((addOn) => !lacking.has(addOn));
    }
}
