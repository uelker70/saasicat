import {
    BILLING_ERROR_CODES,
    buildFeatureRequiresIndex,
    collectUnsatisfiedRequires,
    type BundleFeatureShape,
    type CatalogEntryRepository,
    type DiscoverySnapshot,
    type FeatureCatalogEntryRow,
    type FeatureRequiresIndex,
    type PlanCatalog,
} from '@saasicat/core';

import type {
    EntitlementService,
    GrantsBesideThePlan,
} from '../entitlement/entitlement.service.js';
import {
    buildReplacedByIndex,
    featuresAsGranted,
    namesAsWritten,
    standingNamesBy,
    type StandingNames,
} from '../entitlement/feature-aliases.js';
import { codedError } from '../errors/coded-error.js';
import type { PlanBeside } from './add-on-fits-plan.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { isFeaturePlannedOnly } from './plan-helpers.js';

/** What an add-on can take a feature it needs from: the plan, and the other add-ons it runs beside. */
export interface SuppliersOfFeatures {
    readonly plan: Pick<PlanBeside, 'features'>;
    readonly addOns: readonly Pick<BundleFeatureShape, 'features'>[];
}

/** What decides, beside the plan and the add-ons, whether an add-on has the features it needs. */
export interface FeatureNeeds extends GrantsBesideThePlan {
    /** What each feature needs, as the catalogue says it. */
    readonly requires: FeatureRequiresIndex;
}

/** Where the needs of an add-on read what a tenant is granted. */
export type GrantsOfTenants = Pick<EntitlementService, 'grantsBesideThePlanOf'>;

const NOTHING_NEEDED: FeatureNeeds = {
    requires: new Map(),
    agreed: [],
    asGranted: (features) => features,
    namesOfToday: (key) => [key],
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
    return { ...(await grants.grantsBesideThePlanOf(tenantId)), requires };
}

/** An entry of the feature catalogue, as far as what a feature needs and whether it is built. */
export type FeatureEntry = Pick<FeatureCatalogEntryRow, 'featureKey' | 'requires' | 'plannedOnly'>;

/**
 * Which features have no code yet, before a tenant is known. Said by the plan
 * catalogue the grants are read from, so that what a page shows as available is
 * what an offer accepts and a tenant is granted. The mark at an operator's
 * entry decides only in an installation that wires no plan catalogue.
 */
function plannedOnlyBy(
    catalog: PlanCatalog | null,
    entries: readonly Pick<FeatureEntry, 'featureKey' | 'plannedOnly'>[],
): (key: string) => boolean {
    if (catalog) return (key) => isFeaturePlannedOnly(catalog, key);
    const planned = new Set(
        entries.filter((entry) => entry.plannedOnly).map((entry) => entry.featureKey),
    );
    return (key) => planned.has(key);
}

/**
 * The needs a selection is judged by before a tenant is known: as `entries` say
 * them, with nothing agreed, and each feature granted as the code in `discovery`
 * replaces it. Read there rather than from the entitlements, which an
 * installation that only sells may run without. Without a snapshot no feature is
 * replaced. `catalog` is the plan catalogue, null where none is wired.
 */
export function needsBeforeATenant(
    entries: readonly FeatureEntry[],
    discovery: Pick<DiscoverySnapshot, 'features'> | null,
    catalog: PlanCatalog | null,
): FeatureNeeds {
    return {
        requires: buildFeatureRequiresIndex(entries),
        agreed: [],
        ...featuresAsGranted(
            buildReplacedByIndex(discovery?.features ?? []),
            plannedOnlyBy(catalog, entries),
        ),
    };
}

/**
 * `needsBeforeATenant` for a page that needs no account and answers while the
 * plan catalogue behind it does not (`SC-MKT-012`): each feature then keeps the
 * name its version holds, since what the catalogue marks as planned only is not
 * known.
 */
export async function needsOnAPublicPage(
    entries: readonly FeatureEntry[],
    discovery: Pick<DiscoverySnapshot, 'features'> | null,
    catalogs: Pick<PlanCatalogSource, 'current'> | null,
): Promise<FeatureNeeds> {
    let catalog: PlanCatalog | null;
    try {
        catalog = catalogs ? await catalogs.current() : null;
    } catch {
        return { ...NOTHING_NEEDED, requires: buildFeatureRequiresIndex(entries) };
    }
    return needsBeforeATenant(entries, discovery, catalog);
}

/**
 * The names a selection is weighed by before a tenant is known, as
 * `needsBeforeATenant` reads them. Neither source is read where the code
 * replaced no feature, nor the entries where a plan catalogue is wired.
 */
export async function standingNamesBeforeATenant(
    discovery: Pick<DiscoverySnapshot, 'features'> | null,
    entries: Pick<CatalogEntryRepository, 'listFeatures'> | null,
    catalogs: Pick<PlanCatalogSource, 'current'> | null,
): Promise<StandingNames> {
    const replacedBy = buildReplacedByIndex(discovery?.features ?? []);
    if (replacedBy.size === 0) return namesAsWritten;
    const catalog = catalogs ? await catalogs.current() : null;
    const marked = catalog || !entries ? [] : await entries.listFeatures({});
    return standingNamesBy(replacedBy, plannedOnlyBy(catalog, marked));
}

/**
 * The features `addOn` needs that the tenant would not be granted beside it,
 * sorted: neither by it, nor by `beside`, nor by what was agreed for the tenant.
 * An add-on cancelled for later still brings its own until it ends.
 *
 * What it brings and what that needs are both read by the names of today, since
 * the needs of a replaced feature stay in the catalogue after its code is gone.
 */
export function missingDependenciesOf(
    addOn: Pick<BundleFeatureShape, 'features'>,
    beside: SuppliersOfFeatures,
    { requires, agreed, asGranted, namesOfToday }: FeatureNeeds,
): string[] {
    if (requires.size === 0) return [];
    const granted = asGranted(
        new Set([
            ...addOn.features,
            ...beside.plan.features,
            ...agreed,
            ...beside.addOns.flatMap((other) => other.features),
        ]),
    );
    const brings = [...asGranted(new Set(addOn.features))].flatMap(namesOfToday);
    const needed = collectUnsatisfiedRequires(brings, requires).flatMap(namesOfToday);
    return [...new Set(needed)]
        .filter((key) => !granted.has(key))
        .sort((a, b) => a.localeCompare(b));
}

/**
 * The features that `features`, taken together, need and are not granted,
 * sorted: what an offer of them is refused for, and what a catalogue says an
 * add-on needs from outside itself.
 */
export function missingInSelection(features: readonly string[], needs: FeatureNeeds): string[] {
    return missingDependenciesOf({ features }, { plan: { features: [] }, addOns: [] }, needs);
}

/**
 * The refusal of an add-on that needs the features `missing`, or null where it
 * needs none — one answer for the preview, a booking, the undoing of a
 * cancellation and a selection.
 */
export function dependencyRefusal(missing: readonly string[]): BundleBookingRefusal | null {
    if (missing.length === 0) return null;
    const features = missing.join(', ');
    return codedError(BILLING_ERROR_CODES.BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED, { features });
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
