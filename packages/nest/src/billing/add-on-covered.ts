import {
    BILLING_ERROR_CODES,
    resolveBundleCoverage,
    type BundleCoverage,
    type BundleVersionRow,
} from '@saasicat/core';

import { sameAddOn } from './add-on-already-booked.js';
import type { PlanBeside } from './add-on-fits-plan.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';

/** Something that covers an add-on's features and is named for it: another add-on. */
interface Named {
    readonly label: string;
}

/**
 * What `version` would duplicate beside `plan` and the add-ons `running` on
 * the subscription: the plan's features — of the version the subscription is
 * bound to, never a plan granted over it — and those of every running add-on
 * other than `version`'s own. A booking of the same add-on is not "another"
 * one: it is the booking itself where a cancellation is undone, and a second
 * booking of it is refused for being one (`addOnAlreadyBooked`).
 */
export function addOnCoverage(
    version: BundleVersionRow,
    plan: Pick<PlanBeside, 'features'>,
    running: readonly BundleVersionRow[],
): BundleCoverage<BundleVersionRow> {
    const others = running.filter((held) => !sameAddOn(held, version));
    return resolveBundleCoverage(version, plan.features, others);
}

/**
 * The refusal for an add-on named `bundleName` that `coverage` says is covered
 * beside the plan `planKey`: one sentence naming what covers it — the plan
 * first, where it holds any of the features, then each add-on holding the
 * rest. The names are joined by commas rather than words, because the value
 * is filled into every locale's sentence.
 */
export function coveredRefusal(
    bundleName: string,
    planKey: string,
    coverage: Pick<BundleCoverage<Named>, 'byPlan' | 'byBundles'>,
): BundleBookingRefusal {
    const coveredBy = [
        ...(coverage.byPlan ? [planKey] : []),
        ...coverage.byBundles.map((bundle) => bundle.label),
    ].join(', ');
    return {
        code: BILLING_ERROR_CODES.BUNDLE_ALREADY_COVERED,
        message:
            `Every feature of ${bundleName} is already included in ${coveredBy}. ` +
            'Booking it would mean paying for them twice.',
        params: { bundleName, coveredBy },
    };
}

/**
 * The refusal for booking `version` beside `plan` and the add-ons `running`,
 * or null where it would add something — one answer for a booking, for
 * undoing a cancellation and for the preview, so none of them lets through
 * what another refuses.
 */
export function addOnCovered(
    version: BundleVersionRow,
    plan: PlanBeside,
    running: readonly BundleVersionRow[],
): BundleBookingRefusal | null {
    const coverage = addOnCoverage(version, plan, running);
    return coverage.covered ? coveredRefusal(version.label, plan.planKey, coverage) : null;
}
