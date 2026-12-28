// Whether a booking's own move at its date — onto the version it took for the
// end of its term (`SC-BUN-081`), or onto the replacement of a retirement it
// was told of (`SC-BUN-080`) — would land on a version that the plan of that
// day and the other add-ons already hold whole. Moved, the booking would be
// paid for twice from then on; ended, it takes nothing away, since the plan
// and those add-ons bring every feature of it. So it ends at its date instead
// (`SC-BUN-095`), asked of the plan the subscription is on that day
// (`planOnTheDate`) rather than the one it happens to be bound to when the run
// comes, and of each other add-on on the version it runs on that day rather
// than the one it is on when the run comes.
//
// The bookings due to move by that day are weighed together
// (`addOnsADateEnds`): of two whose versions hold each other with the plan,
// the dearer ends and the other moves, as a change of plan decides it
// (`SC-CHG-039`). Each run asks for the one booking it makes the step of, so
// the runs of one day end the same bookings whichever comes first: one an
// earlier run ended is gone from what is read, and one it moved runs on the
// version it was weighed on, now with no step due, and holds what it held.
// Bookings not due by then never end here; they hold features for those due —
// unless a change of plan scheduled for that very moment is still to be made:
// its run weighs every booking (`SC-CHG-039`), so the booking is weighed as it
// will be. Every booking, due or not, holds for another only what it keeps
// past the date (`featuresKeptPast`): a feature it moves on without
// afterwards would be lost then, had another ended for it.
//
// A version that adds to a quota is never held here, as no change ends an
// add-on that adds to one (`addsToAQuota`): the booking moves, and keeps the
// quota it pays for.

import {
    addsToAQuota,
    assertBillingCycle,
    type AddOnEndedBy,
    type AddOnEnding,
    type BillingCycle,
    type BundleVersionRow,
    type BundleRepository,
    type PlanRepository,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionNoticeRepository,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import { holdersNamed, planNamed } from './add-on-covered.js';
import type { AddOnsAhead } from './add-on-fits-plan.js';
import { featuresKeptPast } from './add-on-version-at.js';
import { runningAt, runningOf, toldOf, type Running } from './add-ons-running-at.js';
import {
    addOnsAChangeEnds,
    addOnsADateEnds,
    standingNamesFrom,
    type NamesOfFeatures,
} from './coverage-by-todays-names.js';
import type { UnreadPlans } from './bundle-version-offer.service.js';
import { canBringForward, declaredEndOf } from './end-a-booking.js';
import type { CoveredAddOn, CoveredAddOnEndService, EndedBooking } from './end-covered-add-ons.js';
import { scheduledChangeKeepsTheVersion } from './features-the-change-binds.js';
import type { PlanCatalogSource } from './plan-catalog-source.js';
import { planOnTheDate } from './retirement-replacement-held.js';
import { retirementsOfItsVersion, toldRetirementNotices } from './retirement-notices.js';

/** Where the answer is read. */
export interface HeldAtItsDateSources {
    readonly bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription' | 'endNow'>;
    readonly bundles: Pick<BundleRepository, 'findVersionById'>;
    readonly notices: Pick<SubscriptionNoticeRepository, 'listForSubscription'>;
    readonly plans: Pick<PlanRepository, 'findVersionById' | 'findActivePlanVersion'> | null;
    readonly catalogs: PlanCatalogSource | null;
    /**
     * The add-on retirements the subscription was told of, which move its
     * other add-ons by their date; null where add-on versions are not
     * retired, and only a switch of a booking's own moves it.
     */
    readonly addOnsAhead: AddOnsAhead | null;
    /** Where the names features go by today are read. */
    readonly entitlements: NamesOfFeatures;
}

/** A booking's move at its date, as a run is about to make it. */
export interface MoveAtItsDate {
    readonly subscription: SubscriptionUsageRecord;
    readonly booking: SubscriptionBundleRecord;
    /** The version the move binds. */
    readonly to: string;
    /** The date the booking moves at, however late the run comes. */
    readonly at: Date;
}

/**
 * The add-on to end instead of moving it, named as its end is recorded, or
 * null where the booking moves: the version is not held whole, adds to a
 * quota, cannot be read, or the booking is cancelled for a later day that the
 * store cannot bring forward — it runs to that day on the version it moves
 * onto. `'unread'` where whether it is held cannot be read, the booking named
 * in `unread` with why: it then neither moves nor ends, and the next run asks
 * again.
 */
export async function heldAtItsDate(
    sources: HeldAtItsDateSources,
    { subscription, booking, to, at }: MoveAtItsDate,
    unread: UnreadPlans,
): Promise<CoveredAddOn | null | 'unread'> {
    try {
        const target = await sources.bundles.findVersionById(to);
        if (!target || addsToAQuota(target)) return null;
        if (declaredEndOf(booking) && !canBringForward(sources.bookings, booking)) return null;
        const told = subscription.id
            ? retirementsOfItsVersion(
                  toldRetirementNotices(await sources.notices.listForSubscription(subscription.id)),
                  subscription,
              )
            : [];
        const plan = await planOnTheDate({ subscription, told, at }, sources);
        const { billingCycle } = subscription;
        assertBillingCycle(billingCycle, `The subscription of booking ${booking.id}`);
        const ending = await endingOnTheDate(sources, {
            subscription,
            booking,
            target,
            plan,
            billingCycle,
            at,
        });
        if (!ending) return null;
        const own = await sources.bundles.findVersionById(booking.bundleVersionId);
        return {
            subscriptionBundleId: booking.id,
            bundleName: own?.label ?? target.label,
            coveredBy: holdersNamed(
                await planNamed(sources.catalogs, plan.planKey),
                ending.coverage,
            ),
            readOn: {
                bundleVersionId: booking.bundleVersionId,
                pendingBundleVersionId: booking.pendingBundleVersionId,
                pendingVersionEffectiveAt: booking.pendingVersionEffectiveAt,
            },
        };
    } catch (error) {
        unread.set(booking.id, error instanceof Error ? error.message : String(error));
        return 'unread';
    }
}

/**
 * How `booking` ends at `at` instead of moving onto `target`, weighed with the
 * other bookings of its subscription running then: those moving by then on
 * the version they move onto, the rest on the one they are on, each holding
 * for another only what it keeps past `at` and priced beside the plan of the
 * day in its own rhythm. Undefined where it moves.
 *
 * Weighed as the bookings due that day are (`addOnsADateEnds`) — unless the
 * change of plan the subscription scheduled lands at that very moment: the run
 * that makes it weighs every booking running then, one with no step of its own
 * too (`SC-CHG-039`), so the booking is weighed as that run weighs it, and
 * ends whether that run comes first or not.
 */
async function endingOnTheDate(
    sources: HeldAtItsDateSources,
    asked: {
        readonly subscription: SubscriptionUsageRecord;
        readonly booking: SubscriptionBundleRecord;
        readonly target: BundleVersionRow;
        readonly plan: { readonly planKey: string; readonly features: readonly string[] };
        readonly billingCycle: BillingCycle;
        readonly at: Date;
    },
): Promise<AddOnEnding<Running> | undefined> {
    const { booking, plan, at } = asked;
    const beside = {
        id: booking.subscriptionId,
        plan: plan.planKey,
        billingCycle: asked.billingCycle,
    };
    const standingNames = await standingNamesFrom(sources.entitlements);
    const keeps = await featuresKeptPast(sources.bundles, booking, {
        at,
        told: await toldOf(sources, booking.subscriptionId),
        features: asked.target.features,
        standingNames,
    });
    const itself = { ...runningOf(booking, asked.target, beside), keeps, moving: true };
    const others = (
        await runningAt({ ...sources, standingNames }, { subscription: beside, at })
    ).filter((other) => other.subscriptionBundleId !== booking.id);
    const endings = aChangeLandsAt(asked.subscription, at)
        ? addOnsAChangeEnds(standingNames, {
              target: plan,
              keepsVersion: false,
              running: [itself, ...others],
          })
        : addOnsADateEnds(standingNames, {
              plan,
              due: [itself, ...others.filter((other) => other.moving)],
              staying: others.filter((other) => !other.moving),
          });
    return endings.find((ending) => ending.addOn === itself);
}

/**
 * Whether the change of plan `subscription` scheduled, not made yet, takes
 * effect at `at` and binds another version — one that moves the rhythm alone
 * ends nothing.
 */
function aChangeLandsAt(subscription: SubscriptionUsageRecord, at: Date): boolean {
    return (
        subscription.pendingPlan !== null &&
        subscription.pendingEffectiveAt?.getTime() === at.getTime() &&
        !scheduledChangeKeepsTheVersion(subscription)
    );
}

/**
 * What the log says, once a run, of the bookings `unread` whose move at their
 * date was not made because whether the plan and add-ons hold the version
 * they move onto could not be read.
 */
export function unreadAtItsDateMessage(unread: UnreadPlans): string {
    const named = [...unread].map(([id, reason]) => `${id} (${reason})`).join('; ');
    return (
        'These add-on bookings were neither moved nor ended at their date, because whether the ' +
        'plan and the other add-ons already hold the version they move onto cannot be read. They ' +
        `stay on the version they are on, and the next run asks again: ${named}`
    );
}

/**
 * Ends the booking `addOn` names at `at`, recorded where `recorded`, instead
 * of moving it, the end and its record on one transaction
 * (`endAllOrNone`): the bookings ended, to put back where the contract that
 * names the end cannot be written; `'changed'` where the booking moved since
 * the run read it — onto another version, to another switch, or out of the
 * cancellation it was read with — nothing was ended or recorded, and the next
 * run decides afresh; or the failure of a store, with nothing ended or
 * recorded. Never throws.
 *
 * The end is written only while the booking stands on the version and the
 * switch the run decided for (`CoveredAddOn.readOn`): the store's write holds
 * that condition, so a move of the tenant's landing at any moment before it
 * leaves the booking running, with no record of an end.
 */
export async function endInsteadOfMoving(
    addOnEnds: CoveredAddOnEndService,
    asked: {
        readonly tenantId: string;
        readonly subscriptionId: string;
        readonly addOn: CoveredAddOn;
        readonly at: Date;
        readonly by: AddOnEndedBy;
        readonly recorded: boolean;
    },
): Promise<readonly EndedBooking[] | 'changed' | { readonly failed: unknown }> {
    const { ended, changed, stoppedBy } = await addOnEnds.endAllOrNone({
        tenantId: asked.tenantId,
        subscriptionId: asked.subscriptionId,
        addOns: [asked.addOn],
        at: asked.at,
        by: asked.by,
        recorded: asked.recorded,
    });
    if (stoppedBy) return { failed: stoppedBy.error };
    if (changed.length > 0) return 'changed';
    return ended;
}
