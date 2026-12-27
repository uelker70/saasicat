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

import type { StandingNames } from '../entitlement/feature-aliases.js';
import { coverageOfAVersionMovedTo } from './add-on-covered.js';
import type { AddOnsAhead } from './add-on-fits-plan.js';
import type { UnreadPlans } from './bundle-version-offer.service.js';
import { featuresTheChangeBinds } from './features-the-change-binds.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { planAt, plansAheadOf, plansInRhythmAheadOf } from './plans-ahead.js';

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
    /** The add-on retirements told, which move the other add-ons by their date. */
    readonly addOnsAhead: AddOnsAhead | null;
    /** The names by which the version is weighed against the plan and the other add-ons. */
    readonly standingNames: StandingNames;
}

/**
 * Whether the plan the subscription `asked` is on at `asked.at`, together with
 * the other add-ons that no cancellation is declared for, each on the version
 * it runs on then, holds every feature of `version` already
 * (`coverageOfAVersionMovedTo`), so moving or booking onto it would mean paying
 * for them twice; `'unread'` where what that plan holds cannot be read, the
 * subscription named in `unread`.
 */
export async function replacementHeldWhole(
    asked: PlanAtTheDate,
    version: BundleVersionRow,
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
        asked.at,
    );
    return coverage.covered;
}

/**
 * What the plan the subscription `asked` is on at `asked.at` holds
 * (`planOnTheDate`); null where that cannot be read, the subscription named
 * in `unread`.
 */
async function planFeaturesOn(
    asked: PlanAtTheDate,
    sources: HeldWholeSources,
    unread: UnreadPlans,
): Promise<readonly string[] | null> {
    try {
        return (await planOnTheDate(asked, sources)).features;
    } catch (error) {
        unread.set(
            asked.subscription.id ?? '(without an id)',
            error instanceof Error ? error.message : String(error),
        );
        return null;
    }
}

/**
 * The plan the subscription `asked` is on at `asked.at`, by its key and with
 * what it holds (`planAt`): the version it is bound to, unless a move lands
 * by then — a plan retirement it was told of, whose notice names what the
 * replacement holds, or a change it scheduled, whose version is read
 * (`featuresTheChangeBinds`), and which throws where it cannot be.
 */
export async function planOnTheDate(
    { subscription, told, at }: Omit<PlanAtTheDate, 'subscriptionId'>,
    sources: Pick<HeldWholeSources, 'plans' | 'catalogs'>,
): Promise<{ readonly planKey: string; readonly features: readonly string[] }> {
    const ahead = plansInRhythmAheadOf(subscription, told);
    if (!ahead.some((plan) => plan.from <= at)) {
        return { planKey: subscription.plan, features: subscription.planVersion.features };
    }
    const changeFeatures = await featuresTheChangeBinds(subscription, sources);
    return planAt(subscription, plansAheadOf(subscription, told, changeFeatures), at);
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
