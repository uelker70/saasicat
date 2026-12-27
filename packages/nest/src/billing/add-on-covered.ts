import {
    BILLING_ERROR_CODES,
    featuresHeldForOthers,
    type BundleCoverage,
    type BundleFeatureShape,
    type BundleRepository,
    type BundleStanding,
    type BundleVersionRow,
    type SelectableBundleShape,
    type SubscriptionBundleRepository,
} from '@saasicat/core';

import type { StandingNames } from '../entitlement/feature-aliases.js';
import { sameAddOn, stayingBundleVersions } from './add-on-already-booked.js';
import type { AddOnsAhead, PlanAhead, PlanAheadNamed, PlanBeside } from './add-on-fits-plan.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';
import {
    coveredBundlesInSelection,
    resolveBundleCoverage,
    selectChargeableBundles,
} from './coverage-by-todays-names.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { findPlan } from './plan-helpers.js';

/** Something that covers an add-on's features and is named for it: another add-on. */
export interface Named {
    readonly label: string;
}

/**
 * A plan an add-on is judged beside: the name a subscriber knows it by, which
 * a refusal names it by (`planNamed`), and the features of the version the
 * subscription is bound to (`PlanBeside.features`).
 */
export interface PlanNamed extends Pick<PlanBeside, 'features'> {
    readonly name: string;
}

/**
 * The name a subscriber knows the plan `planKey` by — its name in the
 * catalogue as it stands, which the plan-change preview, the contract's plan
 * line and the checkout name it by too — or its key where no catalogue is
 * bound or the catalogue gives it no name. A refusal and a hint that named the
 * same plan by two words would read as two plans.
 */
export async function planNamed(
    catalogs: PlanCatalogSource | null,
    planKey: string,
): Promise<string> {
    if (!catalogs) return planKey;
    return findPlan(await catalogs.current(), planKey)?.name ?? planKey;
}

/** The plans `ahead`, each by the name a subscriber knows it by (`planNamed`). */
export async function plansAheadNamed(
    catalogs: PlanCatalogSource | null,
    ahead: readonly PlanAhead[],
): Promise<PlanAheadNamed[]> {
    return Promise.all(
        ahead.map(async (plan) => ({ ...plan, name: await planNamed(catalogs, plan.planKey) })),
    );
}

/** An add-on of a selection judged together, named for a refusal. */
export interface ChosenAddOn extends SelectableBundleShape, Named {}

/** An add-on that stands beside a selection whatever is chosen, named for a refusal. */
export interface AddOnBeside extends BundleFeatureShape, Named {}

/**
 * What `version` would duplicate beside `plan` and the add-ons `running` on
 * the subscription: the plan's features — of the version the subscription is
 * bound to, never a plan granted over it — and those every running add-on
 * other than `version`'s own holds for it: what it keeps where that was read
 * (`StayingVersion`), otherwise its features. A booking of the same add-on is
 * not "another" one: it is the booking itself where a cancellation is undone,
 * and a second booking of it is refused for being one (`addOnAlreadyBooked`).
 * Both sides are read by `standingNames`, and so is the feature a hint names.
 */
export function addOnCoverage(
    standingNames: StandingNames,
    version: BundleVersionRow,
    plan: Pick<PlanBeside, 'features'>,
    running: readonly (BundleVersionRow & { readonly keeps?: readonly string[] })[],
): BundleCoverage<BundleVersionRow> {
    const others = running.filter((held) => !sameAddOn(held, version));
    return resolveBundleCoverage(
        standingNames,
        version,
        plan.features,
        others,
        featuresHeldForOthers,
    );
}

/**
 * How much of `version`, a version a booking of the subscription
 * `subscriptionId` would move to at `asOf`, the plan holding `plan.features`
 * and the add-ons that stay hold already (`addOnCoverage`): those running then
 * that no cancellation is declared for, each on the version it runs on at
 * `asOf` (`stayingBundleVersions`) — a switch of its own, or a retirement it
 * was told of (`stores.addOnsAhead`, where add-on versions are retired), that
 * lands by then moves it — and holding only what it keeps past that moment,
 * since a feature it moves on without would be lost then. One cancelled for
 * later holds nothing, since the version moved to runs on past its end; one
 * ended holds nothing either. Asked of a newer version offered beside a
 * booking, and of a retirement's replacement taken early or announced: one
 * held whole would be paid for twice.
 */
export async function coverageOfAVersionMovedTo(
    stores: {
        readonly bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription'>;
        readonly bundles: Pick<BundleRepository, 'findVersionById'>;
        readonly addOnsAhead?: AddOnsAhead | null;
        readonly standingNames: StandingNames;
    },
    subscriptionId: string,
    version: BundleVersionRow,
    plan: Pick<PlanBeside, 'features'>,
    asOf: Date,
): Promise<BundleCoverage<BundleVersionRow>> {
    const told = (await stores.addOnsAhead?.of(subscriptionId)) ?? [];
    const staying = await stayingBundleVersions(
        stores.bookings,
        stores.bundles,
        subscriptionId,
        stores.standingNames,
        asOf,
        told,
    );
    return addOnCoverage(stores.standingNames, version, plan, staying);
}

/**
 * The refusal for an add-on named `bundleName` that `coverage` says is covered
 * beside the plan named `planName`: one sentence naming what covers it — the
 * plan first, where it holds any of the features, then each add-on holding the
 * rest (`holdersNamed`).
 */
export function coveredRefusal(
    bundleName: string,
    planName: string,
    coverage: Pick<BundleCoverage<Named>, 'byPlan' | 'byBundles'>,
): BundleBookingRefusal {
    const coveredBy = holdersNamed(planName, coverage);
    return {
        code: BILLING_ERROR_CODES.BUNDLE_ALREADY_COVERED,
        message:
            `Every feature of ${bundleName} is already included in ${coveredBy}. ` +
            'Booking it would mean paying for them twice.',
        params: { bundleName, coveredBy },
    };
}

/**
 * What holds an add-on's features, named: the plan named `planName` first,
 * where it holds any of them, then each add-on's name. The names are joined by
 * commas rather than words, because the value is filled into every locale's
 * sentence. One wording for a refusal, the store and a plan change's hints.
 */
export function holdersNamed(
    planName: string,
    coverage: Pick<BundleCoverage<Named>, 'byPlan' | 'byBundles'>,
): string {
    return [
        ...(coverage.byPlan ? [planName] : []),
        ...coverage.byBundles.map((bundle) => bundle.label),
    ].join(', ');
}

/**
 * How much of `version` the plan and the add-ons `running` hold already, as a
 * tenant's add-on store is told it: the judgement a booking of it meets
 * (`addOnCovered`), from the same coverage and naming the same holders.
 */
export function addOnStanding(
    standingNames: StandingNames,
    version: BundleVersionRow,
    plan: PlanNamed,
    running: readonly BundleVersionRow[],
): BundleStanding {
    const coverage = addOnCoverage(standingNames, version, plan, running);
    if (coverage.heldFeatures.length === 0) return { state: 'bookable' };
    const coveredBy = holdersNamed(plan.name, coverage);
    if (coverage.covered) return { state: 'covered', coveredBy };
    return {
        state: 'overlaps',
        coveredBy,
        features: coverage.heldFeatures.map((held) => held.featureKey),
    };
}

/**
 * The refusal for booking `version` beside `plan` and the add-ons `running`,
 * or null where it would add something — one answer for a booking, for
 * undoing a cancellation and for the preview, so none of them lets through
 * what another refuses.
 */
export function addOnCovered(
    standingNames: StandingNames,
    version: BundleVersionRow,
    plan: PlanNamed,
    running: readonly BundleVersionRow[],
): BundleBookingRefusal | null {
    const coverage = addOnCoverage(standingNames, version, plan, running);
    return coverage.covered ? coveredRefusal(version.label, plan.name, coverage) : null;
}

/**
 * The refusal for the first add-on of `chosen` that the plan named `planName`,
 * with the features `planFeatures`, the other add-ons chosen and the add-ons
 * standing `besides` hold already, or null.
 *
 * The chosen add-ons are judged together, by the rule a browser drops them by
 * (`selectChargeableBundles`): where two cover each other, the one it leaves
 * out is the one named, so a server that refuses it and a browser that drops
 * it agree. An add-on beside the selection never falls, because nothing about
 * it is being chosen; it only covers. The refused one is named against the
 * plan, the chosen add-ons kept and those beside — what would hold its
 * features if it were left out.
 */
export function firstCoveredInSelection(
    standingNames: StandingNames,
    planName: string,
    planFeatures: readonly string[],
    chosen: readonly ChosenAddOn[],
    besides: readonly AddOnBeside[],
): BundleBookingRefusal | null {
    const held = [...planFeatures, ...besides.flatMap((beside) => beside.features)];
    const [first] = coveredBundlesInSelection(standingNames, held, chosen);
    if (!first) return null;
    const kept = selectChargeableBundles(standingNames, held, chosen);
    return coveredRefusal(
        first.bundle.label,
        planName,
        resolveBundleCoverage(standingNames, first.bundle, planFeatures, [...kept, ...besides]),
    );
}
