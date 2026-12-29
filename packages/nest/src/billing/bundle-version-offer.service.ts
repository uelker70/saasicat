// A newer version of an add-on a booking is on, read as an offer to that
// booking (`SC-BUN-057`).
//
// A booking keeps the version it was made on; a version of the add-on
// published since is offered beside it, never applied. What kind of offer it is
// decides how it can be taken, and it is judged against the version the
// booking is on, at the add-on's prices for the plan the subscription is on, in
// the rhythm the booking is billed in: a price the booking does not pay is not
// one it is offered more or less of. Taking it is `BundleVersionSwitchService`'s;
// this reads what it would be.
//
// The version offered is the one a booking made now would take — on sale by
// its window, as the store sells it — and only where it is newer than the
// version booked. An offer is made only where it could be taken: not on a
// subscription or a booking that has ended, nor on one with a switch already
// scheduled; not while the plan the add-on runs beside or its rhythm is set to
// change, since the price and the fit are that plan's — a step that is due and
// that nobody makes changes neither (`plansStillAheadOf`); not where the version
// cannot run beside the plan in the booking's rhythm; not for an add-on kept
// for special contracts; and not where the booking could not be moved at all.
// Beside a retirement told for the version booked, the replacement is the
// early switch's to offer and one that takes something away waits for the move
// (`leftToTheRetirement`); a newer version that applies at once stands beside
// the notice. A booking that ends by the retirement's date is not reached by
// it, and is offered as any other. While a step of the plan is due that a run is
// still to make (`PlanStepsWaitedForService`), and the plan it leads to and the
// add-ons that stay hold every feature of the version booked, nothing is offered:
// the add-on ends on the date of that step, and a newer version taken in the
// meantime would run on beside what holds the one booked already.
//
// One that takes something away waits for the end of the booking's running
// term: the later of the end of the period it is in and its minimum term,
// never after the subscription ends. It is offered only where it would happen —
// the booking and the subscription still run then, the version is still sold
// then, and something here makes the switch at that moment.
//
// A version the plan of the day it takes effect holds whole together with the
// add-ons that stay is not offered either: it would bring nothing but a second
// charge for the same features. That plan is the version the subscription is
// bound to — in a trial, the plan booked — unless a move onto another version
// of the same plan lands by then: a change it scheduled, or else a retirement
// of its plan version it was told of.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    addsToAQuota,
    classifyVersionOffer,
    type BillingCycle,
    type BundleRepository,
    type BundleRow,
    installationZoneOf,
    withDays,
    type BundleVersionOfferWithDays,
    type BundleVersionRow,
    type PlanCatalogSettings,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import type { StandingNames } from '../entitlement/feature-aliases.js';
import { ENTITLEMENT_SERVICE_TOKEN } from '../entitlement/entitlement.tokens.js';
import { cancellationHasLanded, cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import { coverageOfAVersionMovedTo } from './add-on-covered.js';
import {
    addOnMisfits,
    type AddOnsAhead,
    type PlanInRhythm,
    type PlanInRhythmAhead,
} from './add-on-fits-plan.js';
import { bookingOverBy, bookingPeriodEndOf } from './bundle-retirement-reach.js';
import { bundleVersionNotOnSale } from './bundle-version-not-on-sale.js';
import { bundleVersionSide, comparedFieldsOfSide } from './bundle-version-sides.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { standingNamesFrom, type NamesOfFeatures } from './coverage-by-todays-names.js';
import { leftToTheRetirement } from './offer-beside-a-retirement.js';
import { plansStillAheadOf } from './plan-steps-waited-for.js';
import { PlanStepsWaitedForService, type DuePlanSteps } from './plan-steps-waited-for.service.js';
import { planFeaturesAt, type PlansAhead } from './plans-ahead.js';
import {
    SELF_SERVICE_BLOCKED_BUNDLES_TOKEN,
    type SelfServiceBlockedBundles,
} from './self-service-policy.js';
import { resolveBundleCancelEffectiveAt } from './subscription-bundles.service.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { ADD_ONS_AHEAD_TOKEN, PLANS_AHEAD_TOKEN } from './tenant-billing.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';

/**
 * Where a caller that asks for many offers in one run gathers the
 * subscriptions whose plan on the day a switch would take effect could not be
 * read, by id with the reason, to say so once rather than once a booking.
 */
export type UnreadPlans = Map<string, string>;

/** The steps of a plan where none is due. */
const NO_STEP_DUE: DuePlanSteps = { waitedForSince: null, areStillToCome: false };

/**
 * The plan a subscription is on and those it still gets to, with what becomes
 * of its steps that are due at `now`, and where a plan that cannot be read is
 * noted.
 */
interface PlansOfASubscription {
    readonly sub: SubscriptionUsageRecord;
    readonly now: Date;
    readonly due: DuePlanSteps;
    readonly ahead: readonly PlanInRhythmAhead[];
    readonly unread: UnreadPlans | null;
}

@Injectable()
export class BundleVersionOfferService {
    private readonly logger = new Logger(BundleVersionOfferService.name);

    constructor(
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: SubscriptionBundleRepository,
        @Inject(BUNDLE_REPOSITORY_TOKEN)
        private readonly bundles: BundleRepository,
        @Inject(PLANS_AHEAD_TOKEN)
        private readonly plansAhead: PlansAhead,
        @Optional()
        @Inject(SELF_SERVICE_BLOCKED_BUNDLES_TOKEN)
        private readonly blockedBundles: SelfServiceBlockedBundles | null = null,
        // Present where the quarter-hourly run is: without it, nothing would
        // make a switch scheduled for the end of a term, so none is offered.
        @Optional()
        @Inject(BundleVersionSwitchRunService)
        private readonly scheduledSwitches: BundleVersionSwitchRunService | null = null,
        // Present where add-on versions are retired; without it no retirement
        // is told, and none has a way of its own to leave an offer to.
        @Optional()
        @Inject(ADD_ONS_AHEAD_TOKEN)
        private readonly addOnsAhead: AddOnsAhead | null = null,
        // The zone the days beside `takesEffectAt` are read in, so every
        // answer that carries an offer — a refusal included — carries its
        // days; UTC where the file names none, or where a test builds the
        // service without it.
        @Optional()
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'> | null = null,
        // The names the versions are compared by (`standingNamesFrom`). Provided
        // wherever this module is; null only in a service constructed directly.
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: NamesOfFeatures | null = null,
        // Whether a step of the plan is due that a run still makes; the module
        // always provides it.
        @Inject(PlanStepsWaitedForService)
        private readonly planSteps: Pick<PlanStepsWaitedForService, 'dueStepsOf'>,
    ) {}

    /**
     * The offer beside `booking`, of the subscription `sub` of `tenantId`, or
     * null where there is none it could take.
     * Where the plan on the day it would take effect cannot be read, none is
     * made, and the subscription goes into `unread` where one is given;
     * without one, it is logged here.
     */
    async offerFor(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        booking: SubscriptionBundleRecord,
        now: Date,
        unread: UnreadPlans | null = null,
    ): Promise<BundleVersionOfferWithDays | null> {
        if (!this.couldSwitch(sub, booking, now)) return null;
        const { due, ahead } = await this.stepsOf(tenantId, sub, now);
        if (movesToAnotherPlan(sub, ahead)) return null;
        const read = await this.readVersions(booking, now);
        if (!read) return null;
        const { bound, offered, bundle } = read;

        const plan: PlanInRhythm = {
            planKey: sub.plan,
            billingCycle: sub.billingCycle as BillingCycle,
        };
        const rhythm = (booking.billingCycle as BillingCycle | null) ?? plan.billingCycle;
        if (addOnMisfits(offered, plan, rhythm).length > 0) return null;

        const standingNames = await standingNamesFrom(this.entitlements);
        const boundSide = bundleVersionSide(standingNames, bound, plan.planKey);
        const offeredSide = bundleVersionSide(standingNames, offered, plan.planKey);
        const verdict = classifyVersionOffer(
            comparedFieldsOfSide(boundSide, rhythm),
            comparedFieldsOfSide(offeredSide, rhythm),
        );
        if (verdict.class === 'same') return null;
        const told = (await this.addOnsAhead?.of(booking.subscriptionId)) ?? [];
        const subscriptionEndsAt = cancellationLandsAt(sub);
        const replacementsTold = told
            .filter(
                (one) =>
                    one.subscriptionBundleId === booking.id &&
                    one.retiredBundleVersionId === booking.bundleVersionId &&
                    // Over by the date, the booking is neither moved nor let
                    // switch early (`BundleRetirementSwitchService`): the
                    // retirement has no way of its own to leave an offer to.
                    !bookingOverBy(booking, subscriptionEndsAt, new Date(one.effectiveAt)),
            )
            .map((one) => one.replacementBundleVersionId);
        if (leftToTheRetirement({ versionId: offered.id, kind: verdict.class }, replacementsTold)) {
            return null;
        }

        const takesEffectAt =
            verdict.class === 'takes-something-away'
                ? this.scheduledFor(sub, booking, offered, bundle, now)
                : now;
        if (!takesEffectAt) return null;
        const beside = { booking, standingNames, plans: { sub, now, due, ahead, unread } };
        if (!(await this.bringsMoreThanIsHeld(offered, takesEffectAt, beside))) return null;
        // An add-on that adds to a quota runs on beside what holds its features:
        // the step ends nothing of it.
        if (
            !addsToAQuota(bound) &&
            due.waitedForSince !== null &&
            !(await this.bringsMoreThanIsHeld(bound, now, beside))
        ) {
            return null;
        }

        return withDays(
            {
                subscriptionBundleId: booking.id,
                planKey: plan.planKey,
                billingCycle: rhythm,
                bound: boundSide,
                offered: offeredSide,
                class: verdict.class,
                changes: [...verdict.changes],
                takesEffectAt: takesEffectAt.toISOString(),
            },
            ['takesEffectAt'],
            installationZoneOf(this.settings),
        );
    }

    /**
     * What becomes of the steps of the plan of `sub` that are due at `now`, and
     * the plans it still gets to (`plansStillAheadOf`). The first is asked only
     * where a step is due: the list and the notices ask for an offer per booking.
     */
    private async stepsOf(
        tenantId: string,
        sub: SubscriptionUsageRecord,
        now: Date,
    ): Promise<Pick<PlansOfASubscription, 'due' | 'ahead'>> {
        // Key and rhythm are all asked of the plans here, so no plan version is read.
        const onRecord = await this.plansAhead.inRhythmOf(sub);
        if (!onRecord.some(({ from }) => from <= now)) return { due: NO_STEP_DUE, ahead: onRecord };
        const due = await this.planSteps.dueStepsOf(tenantId, sub, now);
        const { ahead } = await plansStillAheadOf(
            (one) => this.plansAhead.inRhythmOf(one),
            sub,
            now,
            due,
        );
        return { due, ahead };
    }

    /**
     * Whether the booking could change its version at all: it and its
     * subscription still run, no switch is scheduled for it, and the store can
     * move it.
     */
    private couldSwitch(
        sub: SubscriptionUsageRecord,
        booking: SubscriptionBundleRecord,
        now: Date,
    ): boolean {
        return (
            booking.subscriptionId === sub.id &&
            !cancellationHasLanded(sub, now) &&
            !cancellationHasLanded(booking, now) &&
            !booking.pendingBundleVersionId &&
            typeof this.bookings.moveToVersion === 'function'
        );
    }

    /**
     * Whether `version` of the add-on of `booking` holds a feature that neither
     * the plan at `at` nor the add-ons that stay do; false as well where that
     * plan cannot be read, so nothing is offered on a guess.
     */
    private async bringsMoreThanIsHeld(
        version: BundleVersionRow,
        at: Date,
        {
            booking,
            standingNames,
            plans,
        }: {
            readonly booking: SubscriptionBundleRecord;
            readonly standingNames: StandingNames;
            readonly plans: PlansOfASubscription;
        },
    ): Promise<boolean> {
        const features = await this.planFeaturesOn({ ...plans, at });
        if (features === null) return false;
        const coverage = await coverageOfAVersionMovedTo(
            {
                bookings: this.bookings,
                bundles: this.bundles,
                addOnsAhead: this.addOnsAhead,
                standingNames,
            },
            booking.subscriptionId,
            version,
            { features },
            at,
        );
        return !coverage.covered;
    }

    /**
     * The features of the plan the subscription is on at `at`
     * (`planFeaturesAt`). Only where a move `ahead` onto another version of
     * the same plan lands by then is what that version holds read; null where
     * it cannot be, the subscription named in `unread` or the log.
     */
    private async planFeaturesOn({
        sub,
        now,
        due,
        at,
        ahead,
        unread,
    }: PlansOfASubscription & { readonly at: Date }): Promise<readonly string[] | null> {
        if (!ahead.some((plan) => plan.from <= at)) return sub.planVersion.features;
        try {
            const { subscription, ahead: holding } = await plansStillAheadOf(
                (one) => this.plansAhead.of(one),
                sub,
                now,
                due,
            );
            return planFeaturesAt(subscription, holding, at);
        } catch (error) {
            const id = sub.id ?? '(without an id)';
            const reason = error instanceof Error ? error.message : String(error);
            if (unread) {
                unread.set(id, reason);
            } else {
                this.logger.warn(unreadPlanMessage([[id, reason]]));
            }
            return null;
        }
    }

    /**
     * The version booked, the one on sale now and the add-on they belong to;
     * null where nothing newer is on sale, or the add-on is kept for special
     * contracts. A booked version the catalogue cannot read is logged: a
     * booked version cannot be deleted.
     */
    private async readVersions(
        booking: SubscriptionBundleRecord,
        now: Date,
    ): Promise<{ bound: BundleVersionRow; offered: BundleVersionRow; bundle: BundleRow } | null> {
        const bound = await this.bundles.findVersionById(booking.bundleVersionId);
        if (!bound) {
            this.logger.warn(
                `Booking ${booking.id} is on add-on version ${booking.bundleVersionId}, which ` +
                    'the catalogue does not read. No newer version is offered to it.',
            );
            return null;
        }
        if (this.blockedBundles?.bundleKeys?.includes(bound.bundleKey)) return null;
        const [offered, bundle] = await Promise.all([
            this.bundles.findActiveBundleVersion(bound.bundleId, now),
            this.bundles.findById(bound.bundleId),
        ]);
        if (!offered || !bundle || offered.bundleId !== bound.bundleId) return null;
        if (offered.version <= bound.version) return null;
        // The repository answers by window already; this holds a repository
        // of the application's own to the same rule, and to the add-on's own
        // deletion, which no window says.
        if (bundleVersionNotOnSale(offered, bundle, now)) return null;
        return { bound, offered, bundle };
    }

    /**
     * When a switch that takes something away would take effect — the end of
     * the booking's running term — or null where it would not happen: the
     * booking or the subscription ends by then, the version is no longer sold
     * then, or nothing could schedule it.
     */
    private scheduledFor(
        sub: SubscriptionUsageRecord,
        booking: SubscriptionBundleRecord,
        offered: BundleVersionRow,
        bundle: BundleRow,
        now: Date,
    ): Date | null {
        if (!this.scheduledSwitches?.canRun()) return null;
        const at = bookingTermEndOf(booking, sub, now, installationZoneOf(this.settings));
        if (!at || bookingOverBy(booking, cancellationLandsAt(sub), at)) return null;
        return bundleVersionNotOnSale(offered, bundle, at) ? null : at;
    }
}

/**
 * Whether the plan the add-on runs beside, or its rhythm, is set to change:
 * by a change scheduled, or by a retirement told that moves the subscription
 * to another plan. A newer version of the same plan in the same rhythm changes
 * neither.
 */
function movesToAnotherPlan(
    sub: SubscriptionUsageRecord,
    ahead: readonly PlanInRhythmAhead[],
): boolean {
    return ahead.some(
        (plan) => plan.planKey !== sub.plan || plan.billingCycle !== sub.billingCycle,
    );
}

/**
 * What the log says of the subscriptions `unread` whose plan on the day a
 * newer add-on version would take effect could not be read, each with why.
 */
export function unreadPlanMessage(unread: Iterable<readonly [string, string]>): string {
    const named = [...unread].map(([id, reason]) => `${id} (${reason})`).join('; ');
    return (
        'No newer add-on version is offered to the bookings of these subscriptions, ' +
        'because what their plan holds on the day it would take effect cannot be read: ' +
        named
    );
}

/**
 * The end of the booking's running term at `now`: the later of the end of the
 * period it is in and its minimum term, never after the subscription ends.
 * A cancellation declared on the last day of a period that is over already
 * leaves with that one instead (`periodOfTheBookingEndedToday`). Null where the
 * booking carries no period an end can be counted from. `timeZone` is the
 * installation's (`bookingPeriodEndOf`).
 */
export function bookingTermEndOf(
    booking: SubscriptionBundleRecord,
    sub: SubscriptionUsageRecord,
    now: Date,
    timeZone: string,
): Date | null {
    // The first end past `now`: at the very moment one period ends, the
    // booking is in the next.
    const periodEnd = bookingPeriodEndOf(booking, sub, new Date(now.getTime() + 1), timeZone);
    if (!periodEnd) return null;
    return resolveBundleCancelEffectiveAt({
        canceledAt: now,
        currentPeriodEnd: periodEnd,
        minimumTermEndsAt: booking.minimumTermEndsAt,
        parentEndsAt: cancellationLandsAt(sub),
    });
}
