import {
    BILLING_ERROR_CODES,
    buildFeatureRequiresIndex,
    collectUnsatisfiedRequires,
    type BundleFeatureShape,
    type CatalogEntryRepository,
    type FeatureRequiresIndex,
} from '@saasicat/core';

import type {
    EntitlementService,
    GrantsBesideThePlan,
} from '../entitlement/entitlement.service.js';
import type { PlanBeside } from './add-on-fits-plan.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';

/** What an add-on can take a feature it needs from: the plan, and the other add-ons it runs beside. */
export interface SuppliersOfFeatures {
    readonly plan: Pick<PlanBeside, 'features'>;
    readonly addOns: readonly Pick<BundleFeatureShape, 'features'>[];
}

/** What decides, beside the plan and the add-ons, whether an add-on has the features it needs. */
export interface FeatureNeeds extends GrantsBesideThePlan {
    /** What each feature needs, as the catalogue says it. */
    readonly requires: FeatureRequiresIndex;
    /** `features` with those that replaced one of them. */
    readonly withReplacements: (features: ReadonlySet<string>) => ReadonlySet<string>;
}

/** Where the needs of an add-on read what a tenant is granted. */
export type GrantsOfTenants = Pick<
    EntitlementService,
    'withReplacements' | 'grantsBesideThePlanOf'
>;

const NOTHING_NEEDED: FeatureNeeds = {
    requires: new Map(),
    agreed: [],
    asGranted: (features) => features,
    withReplacements: (features) => features,
};

/**
 * The needs an add-on of `tenantId` is judged by. No feature needs any where the
 * installation keeps no catalogue of them. Read on no transaction, so whoever
 * decides under a lock reads it before. Without a tenant, none is agreed.
 */
export async function featureNeedsOf(
    tenantId: string | null,
    entries: Pick<CatalogEntryRepository, 'listFeatures'> | null,
    grants: GrantsOfTenants | null,
): Promise<FeatureNeeds> {
    const requires = buildFeatureRequiresIndex(entries ? await entries.listFeatures({}) : []);
    if (requires.size === 0) return NOTHING_NEEDED;
    if (grants === null) return { ...NOTHING_NEEDED, requires };
    return {
        ...(await grants.grantsBesideThePlanOf(tenantId)),
        requires,
        withReplacements: (features) => grants.withReplacements(features),
    };
}

/**
 * The features `addOn` needs that the tenant would not be granted beside it,
 * sorted: neither by it, nor by `beside`, nor by what was agreed for the tenant.
 * An add-on cancelled for later still brings its own until it ends.
 *
 * Both sides are read by the names of today. A feature that was replaced needs
 * what its successors need, since its own needs stay in the catalogue after its
 * code is gone, and one needed by its old name is its successors.
 */
export function missingDependenciesOf(
    addOn: Pick<BundleFeatureShape, 'features'>,
    beside: SuppliersOfFeatures,
    { requires, agreed, asGranted, withReplacements }: FeatureNeeds,
): string[] {
    if (requires.size === 0) return [];
    const byTheirNamesToday = (features: readonly string[]): string[] =>
        [...withReplacements(new Set(features))].filter(
            (key) => withReplacements(new Set([key])).size === 1,
        );
    const granted = asGranted(
        new Set([
            ...addOn.features,
            ...beside.plan.features,
            ...agreed,
            ...beside.addOns.flatMap((other) => other.features),
        ]),
    );
    const brings = byTheirNamesToday(addOn.features).filter((key) => granted.has(key));
    return byTheirNamesToday(collectUnsatisfiedRequires(brings, requires))
        .filter((key) => !granted.has(key))
        .sort((a, b) => a.localeCompare(b));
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
    needs: FeatureNeeds,
): ReadonlyMap<T, readonly string[]> {
    const lacking = new Map<T, readonly string[]>();
    let kept = [...chosen];
    for (;;) {
        const suppliers = { ...beside, addOns: [...beside.addOns, ...kept] };
        const falling = kept.flatMap((addOn) => {
            const missing = missingDependenciesOf(addOn, suppliers, needs);
            return missing.length > 0 ? [[addOn, missing] as const] : [];
        });
        if (falling.length === 0) return lacking;
        for (const [addOn, missing] of falling) lacking.set(addOn, missing);
        kept = kept.filter((addOn) => !lacking.has(addOn));
    }
}
