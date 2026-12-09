import {
    BILLING_ERROR_CODES,
    dayInZone,
    type BillingCycle,
    type BundleRepository,
    type BundleVersionRow,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
} from '@saasicat/core';

import { addOnCoverage, holdersNamed } from './add-on-covered.js';
import { bundleCycleFitsPlan } from './bundle-period.js';
import { bookingOverBy } from './bundle-retirement-reach.js';
import { resolveBundlePriceNet } from './bundle-price.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';

/**
 * Why an add-on cannot run beside a plan:
 *
 * - `not-allowed` — it is restricted to other plans (`SC-BUN-025`).
 * - `not-priced` — it has no price for that plan in the rhythm it is billed in.
 *   Publishing checks that a version has some price, not every combination of
 *   plan and rhythm a tenant can be in, so this is asked where both are known.
 * - `longer-rhythm` — it is billed yearly beside a monthly plan, and would still
 *   be committed on every day the plan could end (`SC-BUN-004`).
 */
export type AddOnMisfit = 'not-allowed' | 'not-priced' | 'longer-rhythm';

/**
 * A plan an add-on runs beside, as far as whether it can run there: its key
 * and the rhythm it is billed in (`addOnMisfits`).
 */
export interface PlanInRhythm {
    readonly planKey: string;
    readonly billingCycle: BillingCycle;
}

/** A plan an add-on runs beside: its key, the rhythm it is billed in, and what it holds. */
export interface PlanBeside extends PlanInRhythm {
    /**
     * The features of the version the subscription is bound to beside the
     * add-on — or, for a plan it is not on yet, of the version it would be
     * bound to: an add-on whose features the plan already holds would be paid
     * for twice. Never the features a trial, a pilot or a wait on sales grants
     * over the plan booked.
     *
     * Required rather than optional: a caller that did not name them would
     * have every add-on measured against an empty plan.
     */
    readonly features: readonly string[];
}

/** A plan a subscription is already set to move to, in its rhythm, and when it moves there. */
export interface PlanInRhythmAhead extends PlanInRhythm {
    readonly from: Date;
    /** What moves it there: a change it scheduled itself, or a retirement it was told of. */
    readonly by?: 'change' | 'retirement';
}

/** A plan a subscription is already set to move to, with what it holds, and when it moves there. */
export interface PlanAhead extends PlanBeside, PlanInRhythmAhead {}

/**
 * Every reason `version`, billed in `addOnCycle`, cannot run beside `plan`, in
 * the order above; empty where it can.
 *
 * One rule wherever an add-on and a plan meet: a booking and its preview,
 * checkout, a plan change and a retirement. Asked in parts, the parts drift
 * apart: a check of the rhythm alone lets an add-on restricted to one plan run
 * on after a move to another.
 */
export function addOnMisfits(
    version: BundleVersionRow,
    plan: PlanInRhythm,
    addOnCycle: BillingCycle,
): AddOnMisfit[] {
    const misfits: AddOnMisfit[] = [];
    const allowed = version.compatibility?.planIds ?? [];
    if (allowed.length > 0 && !allowed.includes(plan.planKey)) misfits.push('not-allowed');
    if (resolveBundlePriceNet(version, plan.planKey, addOnCycle) === null) {
        misfits.push('not-priced');
    }
    if (!bundleCycleFitsPlan(addOnCycle, plan.billingCycle)) misfits.push('longer-rhythm');
    return misfits;
}

/**
 * Whether `version` can be booked to run beside each of `plans` in one rhythm:
 * monthly, or yearly where they are all billed yearly. Asked where the rhythm
 * of a booking not made yet is open; a booking keeps its rhythm, so one rhythm
 * has to serve every plan it meets.
 */
export function bookableBeside(version: BundleVersionRow, plans: readonly PlanInRhythm[]): boolean {
    return (['MONTHLY', 'YEARLY'] as const).some((cycle) =>
        plans.every((plan) => addOnMisfits(version, plan, cycle).length === 0),
    );
}

/**
 * What a booking says, and its preview shows, for `misfit` beside the plan the
 * subscription is on.
 */
export function misfitRefusal(
    misfit: AddOnMisfit,
    version: BundleVersionRow,
    plan: PlanInRhythm,
    addOnCycle: BillingCycle,
): BundleBookingRefusal {
    switch (misfit) {
        case 'not-allowed': {
            const allowedPlanKeys = (version.compatibility?.planIds ?? []).join(', ');
            return {
                code: BILLING_ERROR_CODES.BUNDLE_INCOMPATIBLE_WITH_PLAN,
                message:
                    `BundleVersion '${version.id}' is not compatible with plan ` +
                    `'${plan.planKey}'. Allowed: [${allowedPlanKeys}].`,
                params: { bundleVersionId: version.id, planKey: plan.planKey, allowedPlanKeys },
            };
        }
        case 'not-priced':
            return {
                code: BILLING_ERROR_CODES.BUNDLE_NOT_PRICED_FOR_THIS_PLAN,
                message:
                    `This bundle has no ${addOnCycle.toLowerCase()} price for the ` +
                    `${plan.planKey} plan, so it cannot be booked from here.`,
                params: { billingCycle: addOnCycle, planKey: plan.planKey },
            };
        case 'longer-rhythm':
            return {
                code: BILLING_ERROR_CODES.BUNDLE_CYCLE_EXCEEDS_PLAN,
                message:
                    'A yearly bundle cannot run beside a monthly plan: it would still be ' +
                    'committed on every day the plan could end.',
                params: { billingCycle: addOnCycle, planCycle: plan.billingCycle },
            };
    }
}

/** A plan a subscription is set to move to, by the name a subscriber knows it by too. */
export interface PlanAheadNamed extends PlanAhead {
    readonly name: string;
}

/** What a booking meets once the subscription moves on, and until when it runs at all. */
export interface WhatLiesAhead {
    readonly plans: readonly PlanAheadNamed[];
    /**
     * The add-ons that still run, and hold features, on the day of every move:
     * those no cancellation is declared for (`stayingBundleVersions`). One
     * cancelled holds nothing there, whether it ends before the move or after
     * — as the run that makes a scheduled change weighs it.
     */
    readonly staying: readonly BundleVersionRow[];
    /** When the subscription itself ends, or null while it runs on. */
    readonly parentEndsAt: Date | null;
}

/**
 * The refusals for booking `version`, billed in `addOnCycle`, on a subscription
 * already set to move to the plans `ahead.plans`: one for each of them it
 * cannot run on, or that holds every feature of it at the version the move
 * binds, together with the add-ons that stay — from that day the add-on would
 * be paid for twice. Where a plan ahead does both, that it cannot run there is
 * the reason given.
 *
 * The add-ons that stay count because a scheduled change ends, on its day,
 * every add-on its plan holds whole together with them: measured against the
 * plan alone, an add-on held whole only with them could be booked anew, or its
 * cancellation undone, and it would be paid for twice from that day, or end
 * with the change the moment after it was sold.
 *
 * A booking runs until it is cancelled, so it meets every one of those moves,
 * except one that comes no earlier than the end of the subscription itself
 * (`parentEndsAt`), which nothing then moves. Asking only about the plan of
 * today would let a booking made after a change was scheduled land on a plan
 * it was never sold for, since the change itself lands without looking at
 * add-ons.
 */
export function plansAheadRefusals(
    version: BundleVersionRow,
    addOnCycle: BillingCycle,
    ahead: WhatLiesAhead,
    timeZone: string,
): BundleBookingRefusal[] {
    const refusals: BundleBookingRefusal[] = [];
    for (const plan of ahead.plans) {
        if (ahead.parentEndsAt !== null && plan.from >= ahead.parentEndsAt) continue;
        const [misfit] = addOnMisfits(version, plan, addOnCycle);
        if (misfit) {
            refusals.push(upcomingRefusal(misfit, plan, timeZone));
            continue;
        }
        const coverage = addOnCoverage(version, plan, ahead.staying);
        if (coverage.covered) {
            const coveredBy = holdersNamed(plan.name, coverage);
            refusals.push(coveredAheadRefusal(version.label, coveredBy, plan, timeZone));
        }
    }
    return refusals;
}

/**
 * What a booking of the add-on named `bundleName` is told where `coveredBy` —
 * the plan ahead, then each add-on that stays — hold every feature of it from
 * the day that plan takes effect in `timeZone`.
 */
function coveredAheadRefusal(
    bundleName: string,
    coveredBy: string,
    plan: PlanAhead,
    timeZone: string,
): BundleBookingRefusal {
    const from = dayInZone(plan.from, timeZone);
    return {
        code: BILLING_ERROR_CODES.BUNDLE_COVERED_ON_UPCOMING_PLAN,
        message:
            `From ${from}, when the subscription changes, every feature of ${bundleName} is ` +
            `included in ${coveredBy}. Booking it would mean paying for them twice.`,
        params: { bundleName, coveredBy, from },
        dayParams: ['from'],
    };
}

/**
 * What a booking is told about a plan ahead it cannot run on. Where that plan
 * books and prices the add-on and only the rhythm is in the way — always the
 * case for a switch of rhythm on the plan the subscription keeps — the
 * sentence names the rhythm: naming the plan would point at the one the
 * subscription is already on. Its cycle words are part of each locale's
 * sentence rather than values filled into it, because only a yearly bundle
 * beside a monthly plan fails the rhythm. The day it names is the day the
 * plan ahead takes effect in `timeZone`.
 */
function upcomingRefusal(
    misfit: AddOnMisfit,
    plan: PlanAhead,
    timeZone: string,
): BundleBookingRefusal {
    const from = dayInZone(plan.from, timeZone);
    if (misfit === 'longer-rhythm') {
        return {
            code: BILLING_ERROR_CODES.BUNDLE_CANNOT_RUN_ON_UPCOMING_CYCLE,
            message:
                'A yearly bundle cannot run beside the monthly billing the subscription moves ' +
                `to with effect from ${from}.`,
            params: { planKey: plan.planKey, billingCycle: plan.billingCycle, from },
            dayParams: ['from'],
        };
    }
    return {
        code: BILLING_ERROR_CODES.BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN,
        message:
            `This bundle cannot run on the ${plan.planKey} plan, which the subscription moves ` +
            `to with effect from ${from}.`,
        params: { planKey: plan.planKey, billingCycle: plan.billingCycle, from },
        dayParams: ['from'],
    };
}

/** A booking still running, with the version it names and the first reason it cannot run beside a plan. */
export interface HeldAddOnMisfit {
    readonly booking: SubscriptionBundleRecord;
    readonly version: BundleVersionRow | null;
    readonly misfit: AddOnMisfit;
    /**
     * The retirement the booking was told of for the version it is on, where
     * there is one: until its date the booking may be cancelled without its
     * minimum term (`SC-BUN-045`).
     */
    readonly retirement?: AddOnAhead | null;
    /**
     * Where `version` is not the one the booking is on but one it continues
     * on: what takes it there, and from when. Cancelled, the booking ends
     * before that date and never reaches it, so the way past is different.
     */
    readonly ahead?: AddOnAhead | null;
}

/**
 * A booking set to continue on another version of its add-on from a date, and
 * that version: one whose version the subscriber was told is being retired
 * (`SC-BUN-044`), or one whose switch to a newer version was taken for the end
 * of its term (`SC-BUN-058`).
 */
export interface AddOnAhead {
    readonly subscriptionBundleId: string;
    readonly retiredBundleVersionId: string;
    readonly replacementBundleVersionId: string;
    /** When the booking continues on the replacement; ISO 8601. */
    readonly effectiveAt: string;
}

/** The switch a booking has scheduled to a newer version, as what it continues on; null where none. */
export function scheduledSwitchOf(booking: SubscriptionBundleRecord): AddOnAhead | null {
    const to = booking.pendingBundleVersionId;
    const at = booking.pendingVersionEffectiveAt;
    if (!to || !at || to === booking.bundleVersionId) return null;
    return {
        subscriptionBundleId: booking.id,
        retiredBundleVersionId: booking.bundleVersionId,
        replacementBundleVersionId: to,
        effectiveAt: at.toISOString(),
    };
}

/** The bookings of a subscription told that their version is being retired (`ADD_ONS_AHEAD_TOKEN`). */
export interface AddOnsAhead {
    of(subscriptionId: string): Promise<readonly AddOnAhead[]>;
}

/** The subscription whose add-ons are asked, and when its cancellation lands. */
export interface AddOnHolder {
    readonly id: string;
    /** Null while no cancellation was declared. */
    readonly endsAt: Date | null;
}

/**
 * The bookings of a subscription still running at `at` whose add-on cannot run
 * beside `plan` — what stands in the way of moving it there.
 *
 * A booking without a rhythm of its own follows the plan's, so it is priced in
 * that plan's and fits its rhythm by construction. Where the version booked
 * cannot be read — a booked version cannot be deleted, so the row is broken —
 * only its rhythm is asked, which needs nothing else.
 *
 * The version a booking is on is asked first, and then every version it
 * continues on, whenever the plan changes, since each runs beside `plan` from
 * its date: the replacement of a retirement it was told of (`SC-BUN-044`), and
 * a newer version it took for the end of its term (`SC-BUN-058`), in the order
 * the booking reaches them (`versionsAheadOf`). One that ends by such a date —
 * or whose subscription does — never reaches that version, nor any after it,
 * and is not asked about them.
 */
export async function heldAddOnMisfits(
    bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription'>,
    bundles: Pick<BundleRepository, 'findVersionById'> | null,
    subscription: AddOnHolder,
    plan: PlanBeside,
    at: Date,
    ahead: readonly AddOnAhead[] = [],
): Promise<HeldAddOnMisfit[]> {
    const held: HeldAddOnMisfit[] = [];
    for (const booking of await bookings.listActiveBySubscription(subscription.id, at)) {
        const addOnCycle = booking.billingCycle ?? plan.billingCycle;
        const version = bundles ? await bundles.findVersionById(booking.bundleVersionId) : null;
        const retirement = toldRetirementOf(booking, ahead);
        const [misfit] = version
            ? addOnMisfits(version, plan, addOnCycle)
            : bundleCycleFitsPlan(addOnCycle, plan.billingCycle)
              ? []
              : (['longer-rhythm'] as const);
        if (misfit) {
            held.push({ booking, version, misfit, retirement });
            continue;
        }
        for (const step of versionsAheadOf(booking, retirement)) {
            if (bookingOverBy(booking, subscription.endsAt, new Date(step.effectiveAt))) break;
            const next = bundles
                ? await bundles.findVersionById(step.replacementBundleVersionId)
                : null;
            const [nextMisfit] = next ? addOnMisfits(next, plan, addOnCycle) : [];
            if (nextMisfit) {
                held.push({ booking, version: next, misfit: nextMisfit, retirement, ahead: step });
                break;
            }
        }
    }
    return held;
}

/**
 * The retirement of the version `booking` is on that it was told of, among
 * `ahead`; null where there is none. One told for a version it has left no
 * longer moves it.
 */
export function toldRetirementOf(
    booking: Pick<SubscriptionBundleRecord, 'id' | 'bundleVersionId'>,
    ahead: readonly AddOnAhead[],
): AddOnAhead | null {
    return (
        ahead.find(
            (one) =>
                one.subscriptionBundleId === booking.id &&
                one.retiredBundleVersionId === booking.bundleVersionId,
        ) ?? null
    );
}

/**
 * The versions a booking continues on, in the order it reaches them, each
 * with what takes it there: the replacement of a retirement it was told of,
 * and a newer version it took for the end of its term. A switch that lands
 * before the retirement's date moves the booking off the version retired, and
 * the retirement never reaches it. One that lands on that date or after it is
 * made from the replacement, since the quarter-hourly run moves a booking a
 * retirement reaches before it makes a switch (`SC-BUN-081`).
 */
export function versionsAheadOf(
    booking: SubscriptionBundleRecord,
    retirement: AddOnAhead | null,
): AddOnAhead[] {
    const switched = scheduledSwitchOf(booking);
    if (!retirement || !switched) {
        return [retirement, switched].filter((one): one is AddOnAhead => one !== null);
    }
    const switchesFirst =
        new Date(switched.effectiveAt).getTime() < new Date(retirement.effectiveAt).getTime();
    return switchesFirst ? [switched] : [retirement, switched];
}

/**
 * What a plan change says about an add-on still booked that cannot run on
 * the plan it moves to: its name, the earliest day it can end
 * (`addOnInTheWay`), and how to get past it.
 *
 * Two things have to hold, and either may be missing: the add-on has to be
 * cancelled, and the change has to take effect once it has ended. So the
 * sentence names both rather than only the cancellation, which the cancel
 * route refuses for a booking already cancelled and which does not by itself
 * clear a change taking effect before that day.
 *
 * The rhythm keeps its own code rather than `BUNDLE_CYCLE_EXCEEDS_PLAN`, which
 * states the same rule for a booking nobody has made yet and advises against
 * booking it. Its two cycle words are written into each locale's sentence
 * rather than interpolated, because the direction is determined:
 * `bundleCycleFitsPlan` refuses only a yearly bundle beside a monthly plan.
 * They stay in `params` as data.
 */
export function heldMisfitRefusal(
    misfit: AddOnMisfit,
    held: HeldUntil,
    target: { planName: string; billingCycle: BillingCycle },
): BundleBookingRefusal {
    const { bundleName, until, lastDay } = held;
    if (misfit === 'longer-rhythm') {
        return {
            code: BILLING_ERROR_CODES.BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE,
            message:
                `${bundleName} is billed yearly and runs until ${lastDay} at the earliest, which ` +
                'a monthly plan cannot carry. Once it is cancelled, a change that takes effect on ' +
                `or after ${until} goes through — or keep the yearly cycle.`,
            params: {
                billingCycle: 'yearly',
                planCycle: target.billingCycle.toLowerCase(),
                until,
                lastDay,
                bundleName,
            },
            dayParams: HELD_DAYS,
        };
    }
    return {
        code: BILLING_ERROR_CODES.BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN,
        message:
            `${bundleName} cannot run on ${target.planName} and runs until ${lastDay} at the ` +
            `earliest. Once it is cancelled, a change that takes effect on or after ${until} ` +
            'goes through — or choose another plan.',
        params: { bundleName, planName: target.planName, until, lastDay },
        dayParams: HELD_DAYS,
    };
}

/**
 * What the early switch to a retirement's replacement says about an add-on
 * running today that cannot run beside the replacement's plan. The switch
 * moves today and has no other plan to offer, so the way past it is the
 * add-on ending: cancelled, the switch can be made from the day it ends.
 */
export function heldBlocksTheSwitch(held: HeldUntil, planName: string): BundleBookingRefusal {
    const { bundleName, until, lastDay } = held;
    return {
        code: BILLING_ERROR_CODES.RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW,
        message:
            `${bundleName} cannot run on ${planName} and runs until ${lastDay} at the earliest. ` +
            `Once it is cancelled, the switch can be made from ${until}.`,
        params: { bundleName, planName, until, lastDay },
        dayParams: HELD_DAYS,
    };
}

/**
 * A booking in the way, by its name and the days around the earliest moment
 * it can end: `lastDay`, the last day it runs, and `until`, the first day it
 * no longer does (`addOnInTheWay`).
 */
interface HeldUntil {
    readonly bundleName: string;
    readonly until: string;
    readonly lastDay: string;
}

/** The values of a refusal about a booking in the way that are days. */
const HELD_DAYS: readonly string[] = ['until', 'lastDay'];

/**
 * A version a booking continues on from a later date — a retirement's, or a
 * switch's it took — and the day it does (`YYYY-MM-DD`), in the installation's
 * zone.
 */
export interface ContinuesOn {
    readonly version: number;
    readonly from: string;
}

/**
 * What a plan change says where only a version a booking continues on from a
 * later date cannot run beside the target plan. The version it is on can, so
 * the way past is cancelling it: the booking then ends before that date, never
 * reaches the version, and the change goes through whenever it lands.
 */
export function continuationMisfitRefusal(
    held: { bundleName: string; continuesOn: ContinuesOn },
    target: { planName: string },
): BundleBookingRefusal {
    const { bundleName } = held;
    const version = String(held.continuesOn.version);
    const { from } = held.continuesOn;
    const { planName } = target;
    return {
        code: BILLING_ERROR_CODES.BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN,
        message:
            `${bundleName} continues on version ${version} from ${from}, which cannot run on ` +
            `${planName}. Cancel it, and the change goes through — or choose another plan.`,
        params: { bundleName, version, from, planName },
        dayParams: ['from'],
    };
}

/**
 * What the early switch says where only the version an add-on continues on
 * cannot run beside the replacement's plan: cancelled, the add-on ends before
 * it reaches that version, and the switch can be made.
 */
export function continuationBlocksTheSwitch(
    held: { bundleName: string; continuesOn: ContinuesOn },
    planName: string,
): BundleBookingRefusal {
    const { bundleName } = held;
    const version = String(held.continuesOn.version);
    const { from } = held.continuesOn;
    return {
        code: BILLING_ERROR_CODES.RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW,
        message:
            `${bundleName} continues on version ${version} from ${from}, which cannot run on ` +
            `${planName}. Once it is cancelled, the switch can be made.`,
        params: { bundleName, version, from, planName },
        dayParams: ['from'],
    };
}
