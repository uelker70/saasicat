// Whether a booking an add-on retirement reaches would pay twice on the
// replacement: the plan its subscription is on at the date, together with the
// other add-ons that stay, holds every feature of it already. The preview
// counts such bookings as a blocker of their own, a notice to one waits, and a
// booking the retirement never reached is not told to book the replacement.

import type {
    BundleRepository,
    BundleVersionRow,
    PlanRepository,
    SubscriptionBundleRepository,
    SubscriptionUsageRecord,
    VersionRetiredNotice,
} from '@saasicat/core';

import { coverageOfAVersionMovedTo } from './add-on-covered.js';
import type { UnreadPlans } from './bundle-version-offer.service.js';
import { featuresTheChangeBinds } from './features-the-change-binds.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { planFeaturesAt, plansAheadOf, plansInRhythmAheadOf } from './plans-ahead.js';

/** A subscription asked about at a date: what its plan holds then, beside the add-ons it holds. */
export interface PlanAtTheDate {
    readonly subscriptionId: string;
    readonly subscription: SubscriptionUsageRecord;
    /** The retirements of its plan version it was told of (`retirementsOfItsVersion`). */
    readonly told: readonly VersionRetiredNotice[];
    readonly at: Date;
}

/** Where the answer is read: the bookings and add-on versions, and the plan version a change binds. */
export interface HeldWholeSources {
    readonly bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription'>;
    readonly bundles: Pick<BundleRepository, 'findVersionById'>;
    readonly plans: Pick<PlanRepository, 'findVersionById' | 'findActivePlanVersion'> | null;
    readonly catalogs: PlanCatalogSource | null;
}

/**
 * Whether the plan the subscription `asked` is on at `asked.at`, together with
 * the other add-ons running at `asOf` that no cancellation is declared for,
 * holds every feature of `version` already (`coverageOfAVersionMovedTo`), so
 * moving or booking onto it would mean paying for them twice; `'unread'` where
 * what that plan holds cannot be read, the subscription named in `unread`.
 */
export async function replacementHeldWhole(
    asked: PlanAtTheDate,
    version: BundleVersionRow,
    asOf: Date,
    sources: HeldWholeSources,
    unread: UnreadPlans,
): Promise<boolean | 'unread'> {
    const features = await planFeaturesOn(asked, sources, unread);
    if (features === null) return 'unread';
    const coverage = await coverageOfAVersionMovedTo(
        sources,
        asked.subscriptionId,
        version,
        { features },
        asOf,
    );
    return coverage.covered;
}

/**
 * What the plan the subscription `asked` is on at `asked.at` holds
 * (`planFeaturesAt`): the version it is bound to, unless a move lands by then —
 * a plan retirement it was told of, whose notice names what the replacement
 * holds, or a change it scheduled, whose version is read
 * (`featuresTheChangeBinds`). Null where that cannot be read, the subscription
 * named in `unread`.
 */
async function planFeaturesOn(
    { subscription, told, at }: PlanAtTheDate,
    sources: HeldWholeSources,
    unread: UnreadPlans,
): Promise<readonly string[] | null> {
    const ahead = plansInRhythmAheadOf(subscription, told);
    if (!ahead.some((plan) => plan.from <= at)) return subscription.planVersion.features;
    try {
        const changeFeatures = await featuresTheChangeBinds(subscription, sources);
        return planFeaturesAt(subscription, plansAheadOf(subscription, told, changeFeatures), at);
    } catch (error) {
        unread.set(
            subscription.id ?? '(without an id)',
            error instanceof Error ? error.message : String(error),
        );
        return null;
    }
}

/**
 * What the log says of the subscriptions `unread` whose plan at the date of an
 * add-on retirement could not be read, each with why: whether their plan and
 * add-ons hold the replacement already is not known.
 */
export function unreadPlanAtTheDateMessage(unread: UnreadPlans): string {
    const named = [...unread].map(([id, reason]) => `${id} (${reason})`).join('; ');
    return (
        'Whether the plan and add-ons of these subscriptions already hold the replacement of an ' +
        'add-on retirement is not known, because what their plan holds at the date cannot be ' +
        'read. A preview does not count them as holding it, and a notice to them still to go ' +
        `out waits: ${named}`
    );
}
