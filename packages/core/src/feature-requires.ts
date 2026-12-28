// Pure helpers around code-discovered feature dependencies (#35).
//
// A selection (plan features, bundle features, configurator selection)
// is "dependency-covered" when every `requires` feature of the contained
// features is also part of the selection. What is missing is returned by
// `collectUnsatisfiedRequires` — public catalog endpoints expose it, by the
// names features go by today, as `requiresFeatures` so configurator UIs can
// grey out incompatible bundles, and the upsell resolver (#36) uses it to rank
// combo bundles higher.
//
// Deliberately here in the types package (like `pickActivePromo`): backend AND
// frontend compute with the same function — the client checks "are the
// requiresFeatures covered by plan + current selection?" using the same
// index format.

/** Feature key → its `requires` keys (from Discovery/FeatureCatalogEntry). */
export type FeatureRequiresIndex = ReadonlyMap<string, readonly string[]>;

interface FeatureRequiresSource {
    featureKey: string;
    requires?: readonly string[] | null;
}

/**
 * Builds the lookup index from snapshot features (`DiscoveredFeature`) or
 * catalog entries (`FeatureCatalogEntryRow`) — both carry
 * `featureKey` + `requires`. Self-references are ignored.
 */
export function buildFeatureRequiresIndex(
    features: readonly FeatureRequiresSource[],
): FeatureRequiresIndex {
    const index = new Map<string, readonly string[]>();
    for (const feature of features) {
        const requires = (feature.requires ?? []).filter((key) => key !== feature.featureKey);
        if (requires.length > 0) index.set(feature.featureKey, requires);
    }
    return index;
}

/**
 * Union of the `requires` of all `selected` features minus the features that
 * `selected` itself contains — i.e. exactly the dependencies that must be
 * covered outside the selection. Sorted, deduplicated; an empty result
 * = the selection is self-contained (e.g. combo bundle SPORTPLATZ).
 */
export function collectUnsatisfiedRequires(
    selected: readonly string[],
    index: FeatureRequiresIndex,
): string[] {
    const own = new Set(selected);
    const unsatisfied = new Set<string>();
    for (const featureKey of selected) {
        for (const required of index.get(featureKey) ?? []) {
            if (!own.has(required)) unsatisfied.add(required);
        }
    }
    return [...unsatisfied].sort((a, b) => a.localeCompare(b));
}

/**
 * Bookability state of a bundle relative to the already covered
 * features (plan ∪ already selected/booked bundles):
 * - `covered`     — all bundle features are already covered → would be sold
 *                   twice; the UI shows "already included" and it doesn't count.
 * - `missing-requires` — at least one `requiresFeatures` is uncovered → grey out.
 * - `bookable`    — selectable.
 */
export type BundleAvailabilityState = 'bookable' | 'covered' | 'missing-requires';

/** Feature carrier of a bundle for the bookability derivation. */
export interface BundleFeatureShape {
    features: readonly string[];
    requiresFeatures?: readonly string[] | null;
}

/**
 * Uncovered `requiresFeatures` of a bundle relative to the coverage. Sorted,
 * deduplicated; an empty result = all prerequisites covered.
 */
export function missingRequiresFor(
    bundle: BundleFeatureShape,
    coveredFeatures: ReadonlySet<string>,
): string[] {
    const missing = (bundle.requiresFeatures ?? []).filter((key) => !coveredFeatures.has(key));
    return [...new Set(missing)].sort((a, b) => a.localeCompare(b));
}

/**
 * Unified status derivation for configurator and bundle-store UIs (#22/#35).
 * Order is deliberate: full coverage beats missing requires (a fully
 * covered bundle is never bookable, no matter which requires are open).
 * Quotas don't count — they act additively.
 */
export function resolveBundleAvailability(
    bundle: BundleFeatureShape,
    coveredFeatures: ReadonlySet<string>,
): BundleAvailabilityState {
    if (bundle.features.length > 0 && bundle.features.every((f) => coveredFeatures.has(f))) {
        return 'covered';
    }
    if (missingRequiresFor(bundle, coveredFeatures).length > 0) return 'missing-requires';
    return 'bookable';
}

/** Bundle with features + identifying version ID for the redundancy derivation. */
export interface SelectableBundleShape extends BundleFeatureShape {
    bundleVersionId: string;
    /**
     * Optional sort position. Makes the choice of the kept bundle
     * predictable under mutual coverage (`selectChargeableBundles`).
     * Missing = sorted to the end, then by `bundleVersionId`.
     */
    sortOrder?: number;
}

/**
 * Coverage of a bundle relative to plan ∪ the *remaining* selected bundles —
 * the bundle itself doesn't count against itself (otherwise every bundle would
 * trivially be "already included"). Shared source for grid greying AND price/
 * payload exclusion: the configurator grid and the subscription draft must see
 * the same coverage, otherwise display and billing drift apart.
 */
export function coverageExcludingSelf(
    selfVersionId: string,
    planFeatures: readonly string[],
    selectedBundles: readonly SelectableBundleShape[],
): Set<string> {
    const covered = new Set(planFeatures);
    for (const bundle of selectedBundles) {
        if (bundle.bundleVersionId === selfVersionId) continue;
        for (const feature of bundle.features) covered.add(feature);
    }
    return covered;
}

/**
 * Is an already selected bundle fully covered (redundant) by plan ∪ the
 * remaining selected bundles? Such bundles get sold twice — they must
 * flow neither into the price total nor into the API payload.
 * Uses the same `resolveBundleAvailability` derivation as the grid.
 */
export function isBundleRedundant(
    bundle: SelectableBundleShape,
    planFeatures: readonly string[],
    selectedBundles: readonly SelectableBundleShape[],
): boolean {
    const covered = coverageExcludingSelf(bundle.bundleVersionId, planFeatures, selectedBundles);
    return resolveBundleAvailability(bundle, covered) === 'covered';
}

/**
 * Who holds one of a bundle's features already: the plan, or another bundle.
 */
export type FeatureHolder<B> =
    { readonly kind: 'plan' } | { readonly kind: 'bundle'; readonly bundle: B };

/** One of a bundle's features that something else already holds. */
export interface HeldFeature<B> {
    readonly featureKey: string;
    readonly heldBy: FeatureHolder<B>;
}

/**
 * What a bundle would duplicate beside a plan and other bundles, and whether
 * it duplicates all of it.
 */
export interface BundleCoverage<B> {
    /**
     * Every feature of the bundle is held by the plan or another bundle, and
     * it has at least one: booking it would buy nothing. The same judgement as
     * `resolveBundleAvailability`'s `covered`.
     */
    readonly covered: boolean;
    /**
     * Each feature held elsewhere, once, in the bundle's own order. A feature
     * the plan holds is the plan's, whatever else holds it too; otherwise it
     * belongs to the first other bundle given that holds it. Empty when
     * nothing overlaps.
     */
    readonly heldFeatures: readonly HeldFeature<B>[];
    /** The plan holds at least one of the bundle's features. */
    readonly byPlan: boolean;
    /** The other bundles named in `heldFeatures`, once each, in the order given. */
    readonly byBundles: readonly B[];
}

/**
 * What a tenant's add-on store is told about one add-on: how much of it the
 * plan the subscription is bound to and the add-ons running beside it hold
 * already. The server judges, by the rule a booking is refused by, so that a
 * store shows that answer rather than reaching its own.
 *
 * - `bookable` — nothing of it is held.
 * - `overlaps` — some of its features are held. It can be booked; `features`
 *   names those the tenant would pay for twice, in the add-on's order.
 * - `covered` — every feature is held, and a booking is refused with
 *   `BUNDLE_ALREADY_COVERED`.
 *
 * `coveredBy` names what holds them as that refusal does: the plan's name in
 * the catalogue — its key where the catalogue names none — where the plan
 * holds any of them, then the name of each add-on holding the rest, joined by
 * commas.
 */
export type BundleStanding =
    | { readonly state: 'bookable' }
    | {
          readonly state: 'overlaps';
          readonly coveredBy: string;
          readonly features: readonly string[];
      }
    | { readonly state: 'covered'; readonly coveredBy: string };

/**
 * Whether a bundle is covered by a plan and other bundles, and by what — the
 * sentence a refusal names ("already included in BUSINESS and Premium") comes
 * from `byPlan` and `byBundles`. `otherBundles` must not contain the bundle
 * itself, or every bundle would cover itself. Quotas do not count: they add up
 * rather than duplicate, so a bundle of quotas alone is never covered.
 *
 * `featuresHeldBy` says which features another bundle holds for this one —
 * all of its own where it is not given. `bundle` is always weighed by every
 * feature it brings.
 */
export function resolveBundleCoverage<B extends BundleFeatureShape>(
    bundle: BundleFeatureShape,
    planFeatures: readonly string[],
    otherBundles: readonly B[],
    featuresHeldBy: (other: B) => readonly string[] = (other) => other.features,
): BundleCoverage<B> {
    const plan = new Set(planFeatures);
    const heldFeatures: HeldFeature<B>[] = [];
    for (const featureKey of new Set(bundle.features)) {
        const heldBy = holderOf(featureKey, plan, otherBundles, featuresHeldBy);
        if (heldBy !== null) heldFeatures.push({ featureKey, heldBy });
    }
    const holders = heldFeatures.map((held) => held.heldBy);
    const coveredFeatures = new Set(heldFeatures.map((held) => held.featureKey));
    return {
        covered: resolveBundleAvailability(bundle, coveredFeatures) === 'covered',
        heldFeatures,
        byPlan: holders.some((holder) => holder.kind === 'plan'),
        byBundles: otherBundles.filter((other) =>
            holders.some((holder) => holder.kind === 'bundle' && holder.bundle === other),
        ),
    };
}

function holderOf<B extends BundleFeatureShape>(
    featureKey: string,
    plan: ReadonlySet<string>,
    otherBundles: readonly B[],
    featuresHeldBy: (other: B) => readonly string[],
): FeatureHolder<B> | null {
    if (plan.has(featureKey)) return { kind: 'plan' };
    const bundle = otherBundles.find((other) => featuresHeldBy(other).includes(featureKey));
    return bundle === undefined ? null : { kind: 'bundle', bundle };
}

/**
 * Deterministic order for the iterative redundancy removal:
 * `sortOrder` ascending (missing to the end), then `bundleVersionId`. That way
 * it is predictable which bundle gets removed under mutual coverage.
 */
function compareSelectable(a: SelectableBundleShape, b: SelectableBundleShape): number {
    const orderA = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
    const orderB = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    return a.bundleVersionId.localeCompare(b.bundleVersionId);
}

/**
 * Splits a selection into the bundles that are charged and booked and the
 * ones dropped as covered, in the order they were dropped.
 *
 * Iterative rather than one-shot removal: a single
 * `filter(b => !isBundleRedundant(b, plan, all))` over the full selection
 * discards ALL participants under mutual/cyclic coverage (Y={C} and
 * Z={C} cover each other → both filtered → feature C would be lost
 * and neither charged nor booked). Instead, ONE redundant bundle relative
 * to the CURRENTLY kept set is repeatedly removed and re-evaluated.
 * That guarantees that the kept set covers the same feature union
 * (minus plan) as the full selection — under mutual/cyclic coverage
 * exactly ONE bundle remains deterministically, and for a proper subset
 * (Y={C} ⊂ Z={C,D}) Y is discarded and Z is kept.
 */
function partitionSelection<T extends SelectableBundleShape>(
    planFeatures: readonly string[],
    selectedBundles: readonly T[],
): { kept: T[]; dropped: T[] } {
    const kept = [...selectedBundles].sort(compareSelectable);
    const dropped: T[] = [];
    for (;;) {
        const redundantIndex = kept.findIndex((bundle) =>
            isBundleRedundant(bundle, planFeatures, kept),
        );
        if (redundantIndex === -1) return { kept, dropped };
        dropped.push(...kept.splice(redundantIndex, 1));
    }
}

/**
 * Minimally covering subset of the selected bundles: keeps exactly the bundles
 * that get charged/booked, and discards redundant ones (fully covered by
 * plan ∪ the remaining kept bundles). See `partitionSelection` for why the
 * removal is iterative.
 */
export function selectChargeableBundles<T extends SelectableBundleShape>(
    planFeatures: readonly string[],
    selectedBundles: readonly T[],
): T[] {
    return partitionSelection(planFeatures, selectedBundles).kept;
}

/** A bundle of a selection that is dropped as covered, and what covers it. */
export interface CoveredBundleInSelection<T> {
    readonly bundle: T;
    readonly coverage: BundleCoverage<T>;
}

/**
 * The members of a selection (an offer, a first contract, a sign-up) that are
 * covered by the plan and the rest of it, in the order they are dropped —
 * exactly the members `selectChargeableBundles` leaves out, so a server that
 * refuses the first of them and a browser that drops them agree on which one
 * it is. Under mutual coverage the earlier one in that order falls. Each is
 * named against the plan and the bundles that are kept: those cover the same
 * features as the whole selection, and a covering bundle that is itself
 * dropped would point the reader at something that is not booked.
 */
export function coveredBundlesInSelection<T extends SelectableBundleShape>(
    planFeatures: readonly string[],
    selectedBundles: readonly T[],
): CoveredBundleInSelection<T>[] {
    const { kept, dropped } = partitionSelection(planFeatures, selectedBundles);
    return dropped.map((bundle) => ({
        bundle,
        coverage: resolveBundleCoverage(bundle, planFeatures, kept),
    }));
}
