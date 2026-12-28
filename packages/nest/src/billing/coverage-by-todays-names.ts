// What an add-on duplicates, weighed by the names features go by today
// (`SC-BUN-102`). `@saasicat/core` decides which add-on is held whole and which
// ends, and compares the keys it is given; it knows of no replacement. A plan
// version keeps the key a feature had when it was written, so its keys and an
// add-on's say the same only once both are read by today's names. Every
// comparison of the platform goes through here, so that a booking and a plan
// change never judge one add-on differently
// (`tests/coverage-is-weighed-by-todays-names.test.js`).
//
// Each function takes the names first and without a default: a caller that
// left them out would compare what the versions were written with. Each
// answers with the objects it was given, since callers tell their add-ons
// apart by identity.

import {
    addOnsABookingEnds as bookingEndsByKey,
    addOnsAChangeEnds as changeEndsByKey,
    addOnsAChangeKeepsForTheirQuota as changeKeepsByKey,
    addOnsADateEnds as dateEndsByKey,
    addOnsAnOfferEnds as offerEndsByKey,
    coveredBundlesInSelection as coveredByKey,
    resolveBundleCoverage as coverageByKey,
    selectChargeableBundles as chargeableByKey,
    type AddOnEnding,
    type AddOnKeptForItsQuota,
    type BundleCoverage,
    type BundleFeatureShape,
    type CoveredBundleInSelection,
    type RunningAddOn,
    type SelectableBundleShape,
} from '@saasicat/core';

import type { EntitlementService } from '../entitlement/entitlement.service.js';
import { namesAsWritten, type StandingNames } from '../entitlement/feature-aliases.js';

/** Where the names features go by today are read. */
export type NamesOfFeatures = Pick<EntitlementService, 'standingNames'>;

/** The names features go by today; as written in a service built without the entitlements. */
export async function standingNamesFrom(
    entitlements: NamesOfFeatures | null,
): Promise<StandingNames> {
    return entitlements ? entitlements.standingNames() : namesAsWritten;
}

/** `resolveBundleCoverage` of `@saasicat/core`, by today's names. */
export function resolveBundleCoverage<B extends BundleFeatureShape>(
    standingNames: StandingNames,
    bundle: BundleFeatureShape,
    planFeatures: readonly string[],
    otherBundles: readonly B[],
    featuresHeldBy: (other: B) => readonly string[] = (other) => other.features,
): BundleCoverage<B> {
    return coverageByKey(
        { ...bundle, features: standingNames(bundle.features) },
        standingNames(planFeatures),
        otherBundles,
        (other) => standingNames(featuresHeldBy(other)),
    );
}

/** `coveredBundlesInSelection` of `@saasicat/core`, by today's names. */
export function coveredBundlesInSelection<T extends SelectableBundleShape>(
    standingNames: StandingNames,
    planFeatures: readonly string[],
    selectedBundles: readonly T[],
): CoveredBundleInSelection<T>[] {
    return coveredByKey(
        standingNames(planFeatures),
        selectedBundles.map((bundle) => renamed(standingNames, bundle)),
    ).map(({ bundle, coverage }) => ({
        bundle: bundle.original,
        coverage: ofTheOriginals(coverage),
    }));
}

/** `selectChargeableBundles` of `@saasicat/core`, by today's names. */
export function selectChargeableBundles<T extends SelectableBundleShape>(
    standingNames: StandingNames,
    planFeatures: readonly string[],
    selectedBundles: readonly T[],
): T[] {
    return chargeableByKey(
        standingNames(planFeatures),
        selectedBundles.map((bundle) => renamed(standingNames, bundle)),
    ).map(({ original }) => original);
}

/** A change of plan, as it is weighed against the add-ons `running`. */
interface ChangeWeighed<A> {
    readonly target: { readonly features: readonly string[] };
    readonly keepsVersion: boolean;
    readonly running: readonly A[];
}

/** `addOnsAChangeEnds` of `@saasicat/core`, by today's names. */
export function addOnsAChangeEnds<A extends RunningAddOn>(
    standingNames: StandingNames,
    change: ChangeWeighed<A>,
): AddOnEnding<A>[] {
    return changeEndsByKey(renamedChange(standingNames, change)).map(ofTheOriginal);
}

/** `addOnsAChangeKeepsForTheirQuota` of `@saasicat/core`, by today's names. */
export function addOnsAChangeKeepsForTheirQuota<A extends RunningAddOn>(
    standingNames: StandingNames,
    change: ChangeWeighed<A>,
): AddOnKeptForItsQuota<A>[] {
    return changeKeepsByKey(renamedChange(standingNames, change)).map(ofTheOriginal);
}

function renamedChange<A extends RunningAddOn>(
    standingNames: StandingNames,
    { target, keepsVersion, running }: ChangeWeighed<A>,
) {
    return {
        target: { features: standingNames(target.features) },
        keepsVersion,
        running: running.map((addOn) => renamed(standingNames, addOn)),
    };
}

/** `addOnsABookingEnds` of `@saasicat/core`, by today's names. */
export function addOnsABookingEnds<
    A extends RunningAddOn,
    Z extends BundleFeatureShape & { readonly subscriptionBundleId?: string },
>(
    standingNames: StandingNames,
    booking: {
        readonly plan: { readonly features: readonly string[] };
        readonly added: Z;
        readonly running: readonly A[];
    },
): AddOnEnding<A, A | Z>[] {
    return bookingEndsByKey({
        plan: { features: standingNames(booking.plan.features) },
        added: renamed(standingNames, booking.added),
        running: booking.running.map((addOn) => renamed(standingNames, addOn)),
    }).map((ending) => ofTheOriginal<A, A | Z>(ending));
}

/** `addOnsAnOfferEnds` of `@saasicat/core`, by today's names. */
export function addOnsAnOfferEnds<A extends RunningAddOn, O extends BundleFeatureShape>(
    standingNames: StandingNames,
    offer: {
        readonly plan: { readonly features: readonly string[] };
        readonly offered: readonly O[];
        readonly running: readonly A[];
    },
): AddOnEnding<A, A | O>[] {
    return offerEndsByKey({
        plan: { features: standingNames(offer.plan.features) },
        offered: offer.offered.map((addOn) => renamed(standingNames, addOn)),
        running: offer.running.map((addOn) => renamed(standingNames, addOn)),
    }).map((ending) => ofTheOriginal<A, A | O>(ending));
}

/** `addOnsADateEnds` of `@saasicat/core`, by today's names. */
export function addOnsADateEnds<A extends RunningAddOn>(
    standingNames: StandingNames,
    date: {
        readonly plan: { readonly features: readonly string[] };
        readonly due: readonly A[];
        readonly staying: readonly A[];
    },
): AddOnEnding<A>[] {
    return dateEndsByKey({
        plan: { features: standingNames(date.plan.features) },
        due: date.due.map((addOn) => renamed(standingNames, addOn)),
        staying: date.staying.map((addOn) => renamed(standingNames, addOn)),
    }).map(ofTheOriginal);
}

/** An add-on read by today's names, and the object it was read from. */
interface Renamed<T> {
    readonly original: T;
}

function renamed<T extends BundleFeatureShape & { readonly keeps?: readonly string[] }>(
    standingNames: StandingNames,
    addOn: T,
): T & Renamed<T> {
    return {
        ...addOn,
        features: standingNames(addOn.features),
        ...(addOn.keeps && { keeps: standingNames(addOn.keeps) }),
        original: addOn,
    };
}

function ofTheOriginal<A, H = A>({
    addOn,
    coverage,
}: AddOnEnding<Renamed<A>, Renamed<H>>): AddOnEnding<A, H> {
    return { addOn: addOn.original, coverage: ofTheOriginals(coverage) };
}

function ofTheOriginals<H>(coverage: BundleCoverage<Renamed<H>>): BundleCoverage<H> {
    return {
        ...coverage,
        heldFeatures: coverage.heldFeatures.map(({ featureKey, heldBy }) => ({
            featureKey,
            heldBy:
                heldBy.kind === 'plan'
                    ? heldBy
                    : { kind: 'bundle', bundle: heldBy.bundle.original },
        })),
        byBundles: coverage.byBundles.map(({ original }) => original),
    };
}
