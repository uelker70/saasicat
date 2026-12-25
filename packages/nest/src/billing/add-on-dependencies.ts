import {
    BILLING_ERROR_CODES,
    buildFeatureRequiresIndex,
    collectUnsatisfiedRequires,
    type BundleFeatureShape,
    type CatalogEntryRepository,
    type FeatureRequiresIndex,
} from '@saasicat/core';

import type { EntitlementService } from '../entitlement/entitlement.service.js';
import type { PlanBeside } from './add-on-fits-plan.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';

/** What an add-on can take a feature it needs from: the plan, and the other add-ons it runs beside. */
export interface SuppliersOfFeatures {
    readonly plan: Pick<PlanBeside, 'features'>;
    readonly addOns: readonly Pick<BundleFeatureShape, 'features'>[];
}

/** What decides, beside the plan and the add-ons, whether an add-on has the features it needs. */
export interface FeatureNeeds {
    /** What each feature needs, as the catalogue says it. */
    readonly requires: FeatureRequiresIndex;
    /** The features agreed for the tenant alone, which it has whatever it books. */
    readonly agreed: readonly string[];
    /** `features` as a tenant is granted them: with those that replaced one of them. */
    readonly asGranted: (features: ReadonlySet<string>) => ReadonlySet<string>;
}

/** What the grants of a tenant say of it, as `EntitlementService` answers it. */
export type GrantsBesideThePlan = Pick<
    EntitlementService,
    'withReplacements' | 'featuresAgreedFor'
>;

/**
 * The needs an add-on of `tenantId` is judged by. No feature needs any where the
 * installation keeps no catalogue of them. Read on no transaction, so whoever
 * decides under a lock reads it before. Without a tenant, none is agreed.
 */
export async function featureNeedsOf(
    tenantId: string | null,
    entries: Pick<CatalogEntryRepository, 'listFeatures'> | null,
    grants: GrantsBesideThePlan | null,
): Promise<FeatureNeeds> {
    const requires = buildFeatureRequiresIndex(entries ? await entries.listFeatures({}) : []);
    const asks = requires.size > 0 && grants !== null && tenantId !== null;
    return {
        requires,
        agreed: asks ? await grants.featuresAgreedFor(tenantId) : [],
        asGranted: (features) => grants?.withReplacements(features) ?? features,
    };
}

/**
 * The features `addOn` needs that neither it nor `beside` brings and nobody
 * agreed for the tenant, sorted. An add-on cancelled for later still brings its
 * own until it ends. A feature that was replaced counts as its successor on
 * both sides: it brings it, and needs what it needs — its own needs stay in the
 * catalogue after its code is gone.
 */
export function missingDependenciesOf(
    addOn: Pick<BundleFeatureShape, 'features'>,
    beside: SuppliersOfFeatures,
    { requires, agreed, asGranted }: FeatureNeeds,
): string[] {
    if (requires.size === 0) return [];
    const own = asGranted(new Set(addOn.features));
    const brought = asGranted(
        new Set([
            ...beside.plan.features,
            ...agreed,
            ...beside.addOns.flatMap((other) => other.features),
        ]),
    );
    const notReplaced = [...own].filter((key) => asGranted(new Set([key])).size === 1);
    return collectUnsatisfiedRequires(notReplaced, requires).filter(
        (key) => !own.has(key) && !brought.has(key),
    );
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
