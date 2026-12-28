// What converting a trial that ran out into a paid subscription does, decided
// from what was read and nothing else: refused with a code, converted already,
// or the whole of it — from when it is paid, on which plan and rhythm, under
// which contract, and what becomes of each add-on running beside it.
//
// Pure, so one decision serves the read before the lock and the read under it:
// whoever writes it carries it out and settles nothing on its own.
//
// The subscription's row says what is converted. The tenant uses the plan the
// row binds, and a change it scheduled in its trial waits on the row; a
// contract naming another plan is followed by one that names the row's, as
// everywhere the two disagree (`SC-PRIC-145`). Neither date tells which of the
// two the subscriber agreed to last: a contract is agreed to anew when an
// add-on is booked beside it, and a plan change in a trial records no moment.
// So an application that concludes an offer in a trial moves the row to the
// offer's plan with it.

import {
    BILLING_ERROR_CODES,
    assertBillingCycle,
    neverInForce,
    type BillingCycle,
    type BookingVersionRead,
    type BundleVersionRow,
    type ContractLineItemRecord,
    type ConvertTrialInput,
    type OpenFirstPeriodInput,
    type PlatformErrorBody,
    type SubscriptionBundleRecord,
    type SubscriptionContractRecord,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import { cancellationLandsAt, subscriptionHasEnded } from '../entitlement/landed-cancellation.js';
import type { StandingNames } from '../entitlement/feature-aliases.js';
import { codedError } from '../errors/coded-error.js';
import {
    latestAgreementOf,
    type SuccessorAgreement,
} from '../subscription-contract/contract-agreement.js';
import { earliestRunningFrom } from '../subscription-contract/contract-runs-from.js';
import { holdersNamed } from './add-on-covered.js';
import { addOnMisfits, misfitRefusal } from './add-on-fits-plan.js';
import { runningOf } from './add-ons-running-at.js';
import { initialPeriodWindow, type BillingCalendar } from './billing-period.js';
import { compareBookingIds } from './booking-id-order.js';
import { bundleFirstPeriodEnd } from './bundle-period.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';
import { laterOf } from './charges/account-periods.js';
import { contractInForce } from './charges/charge-derivation.js';
import {
    contractContinued,
    planOfTheContract,
    type BookingBesideTheContract,
    type ContractContinued,
} from './contract-ahead.js';
import { names } from './contract-grant.js';
import { addOnsAChangeEnds } from './coverage-by-todays-names.js';
import { isDueBeside } from './discounts-carried.js';
import type { CoveredAddOn } from './end-covered-add-ons.js';
import { scheduledChangeKeepsTheVersion } from './features-the-change-binds.js';
import { calendarOpenedAt, rhythmTheChangeLandsIn } from './scheduled-change.js';

/** A plan version as the conversion weighs it: what it holds, and the name a subscriber knows its plan by. */
export interface PlanVersionToConvertTo {
    /** Null where the installation reads no plan versions, and so binds none. */
    readonly id: string | null;
    readonly name: string;
    readonly features: readonly string[];
}

/** A booking of the subscription and the version it is on. */
export interface BookingToConvert extends BookingBesideTheContract {
    readonly booking: SubscriptionBundleRecord;
    readonly version: BundleVersionRow;
    /** Those of its features it keeps past the conversion (`featuresKeptPast`); all of them where not given. */
    readonly keeps?: readonly string[];
}

/** Everything the decision stands on, as it was read. */
export interface TrialToConvert {
    readonly tenantId: string;
    readonly subscription: SubscriptionUsageRecord | null;
    /** The name of the plan the subscription is on. */
    readonly planName: string;
    /**
     * The version the scheduled change binds when it lands
     * (`versionTheChangeBinds`). Null where none is scheduled, or it moves
     * the rhythm alone and keeps the version bound.
     */
    readonly changeBinds: PlanVersionToConvertTo | null;
    /** Every contract of the tenant, whatever its status; null where the installation keeps none. */
    readonly contracts: readonly SubscriptionContractRecord[] | null;
    /**
     * Every booking of the subscription, ended ones included: one that ended
     * after the trial is paid for until then, and one that ended before takes
     * its line out of a contract that still names it.
     */
    readonly bookings: readonly BookingToConvert[];
    /** The names by which the plan and the add-ons are weighed against each other. */
    readonly standingNames: StandingNames;
    /** Whether the store binds plan versions (`TenantSubscriptionWritePort.bindsPlanVersion`). */
    readonly bindsPlanVersion: boolean;
    /** The installation's zone, which the first period is counted in. */
    readonly timeZone: string;
}

/** When the conversion is asked for, and from when the application wants it paid. */
export interface ConversionAsked {
    /** The start of paid time the application names; the trial's end where it names none. */
    readonly from?: Date;
    readonly now: Date;
}

/** A conversion that cannot be made, as the caller is answered. */
export interface TrialConversionRefused {
    readonly outcome: 'refused';
    readonly as: 'not-found' | 'conflict' | 'unprocessable';
    readonly body: PlatformErrorBody | BundleBookingRefusal;
}

/** A trial converted before: nothing is written, and the caller is answered with what stands. */
export interface TrialConvertedBefore {
    readonly outcome: 'converted-before';
    /** The contract in force, or the one that begins next; null where the tenant has none. */
    readonly contract: SubscriptionContractRecord | null;
}

/** What becomes of the contract. */
export type ContractOfTheConversion =
    /** The installation keeps no contracts. */
    | { readonly kind: 'none' }
    /** It names the plan paid for and every add-on that runs: it stays as agreed. */
    | { readonly kind: 'stays'; readonly contract: SubscriptionContractRecord }
    /**
     * It names the plan paid for, and its add-ons no longer: written again
     * line for line from `from`, with the prices and discounts agreed. Where
     * `from` is the contract's own start, it takes the contract's place from
     * its first day.
     */
    | ({
          readonly kind: 'continued';
          readonly contract: SubscriptionContractRecord;
          readonly from: Date;
          readonly agreement: SuccessorAgreement;
      } & ContractContinued)
    /** It names another plan, version or rhythm: one for the plan paid for follows it from `from`. */
    | ({
          readonly kind: 'succeeded';
          readonly contract: SubscriptionContractRecord;
          /**
           * The discount lines the successor repeats: those of a contract
           * replaced from its first day that are due beside the plan paid for
           * as well (`isDueBeside`). A discount is owed for the periods it
           * was concluded for, whatever contract is in force later
           * (`SC-PRIC-138`). Those of a contract that was in force the account
           * takes off under it, and the successor names what runs on of them;
           * one that never was agrees to them only through its successor.
           */
          readonly discountsCarried: readonly ContractLineItemRecord[];
      } & ContractToCompose)
    /** None runs: the first is written. */
    | ({ readonly kind: 'first' } & ContractToCompose);

/** A contract composed from the plan version bound and the bookings beside it. */
export interface ContractToCompose {
    readonly from: Date;
    /**
     * The bookings it has a line for. One of them can have ended since `from`:
     * the days it ran are charged under that line.
     */
    readonly namesBookings: readonly string[];
    /** What the subscriber agreed to; undefined where nothing recorded it, and the file's now stands. */
    readonly agreement: SuccessorAgreement | undefined;
}

/** The first period of a booking made without one. */
export interface FirstPeriodToOpen {
    readonly subscriptionBundleId: string;
    readonly input: OpenFirstPeriodInput;
}

/** A conversion to carry out, whole or not at all. */
export interface TrialConversionPlan {
    readonly outcome: 'converts';
    /** From when the subscription is paid. */
    readonly start: Date;
    /** The conditional write of the subscription. */
    readonly write: ConvertTrialInput;
    readonly contract: ContractOfTheConversion;
    /** Ordered by booking, as every write of several bookings is (`compareBookingIds`). */
    readonly firstPeriods: readonly FirstPeriodToOpen[];
    /** The add-ons the plan includes whole, which end at `start` and are never charged. */
    readonly addOnsEnding: readonly CoveredAddOn[];
}

export type TrialConversionDecision =
    TrialConversionRefused | TrialConvertedBefore | TrialConversionPlan;

/** The plan, version and rhythm the subscription is paid in. */
interface Target extends PlanVersionToConvertTo {
    readonly planKey: string;
    readonly billingCycle: BillingCycle;
}

type TrialThatRanOut = SubscriptionUsageRecord & { readonly trialEndsAt: Date };

/**
 * What converting the trial of `read` at `now` does.
 *
 * Paid time begins when the trial ended, however late this is asked, or at the
 * later moment up to `now` the application names. Where the contract concluded
 * begins later still, nobody agreed to a price before it: the conversion waits
 * for that day, and is paid from it. Where a contract ended in paid time and
 * none runs, the application says from when.
 */
export function decideTrialConversion(
    read: TrialToConvert,
    { from, now }: ConversionAsked,
): TrialConversionDecision {
    const { subscription, contracts } = read;
    if (!subscription) {
        const body = codedError(BILLING_ERROR_CODES.SUBSCRIPTION_NOT_FOUND, {
            tenantId: read.tenantId,
        });
        return { outcome: 'refused', as: 'not-found', body };
    }
    if (subscription.status !== 'TRIAL') {
        return (
            refusalOfNoTrial(subscription, now) ?? {
                outcome: 'converted-before',
                contract: contracts && earliestRunningFrom(contracts, now),
            }
        );
    }
    const refused = refusalOfTheTrial(subscription, now);
    if (refused) return refused;
    if (!hasAnEnd(subscription)) return stillRunning(null);
    const { trialEndsAt } = subscription;
    if (from && (from < trialEndsAt || from > now)) {
        return conflict(
            codedError(BILLING_ERROR_CODES.TRIAL_CONVERSION_START_OUT_OF_RANGE, {
                from: from.toISOString(),
                earliest: trialEndsAt.toISOString(),
                latest: now.toISOString(),
            }),
        );
    }
    const target = targetOf(read, subscription);
    const start = agreedStart(from ?? trialEndsAt, target, read, now);
    if (start > now) {
        return conflict(
            codedError(BILLING_ERROR_CODES.TRIAL_CONTRACT_NOT_BEGUN, {
                effectiveFrom: start.toISOString(),
            }),
        );
    }
    const agreedUntil = contracts && endOfWhatWasAgreed(contracts, start, now);
    if (agreedUntil) {
        return conflict(
            codedError(BILLING_ERROR_CODES.TRIAL_CONTRACT_ENDED, {
                effectiveUntil: agreedUntil.toISOString(),
            }),
        );
    }
    return convertedFrom(start, target, read, subscription, now);
}

/** Why a subscription in no trial has none to convert, or null where its trial converted before. */
function refusalOfNoTrial(
    subscription: SubscriptionUsageRecord,
    now: Date,
): TrialConversionRefused | null {
    if (subscriptionHasEnded(subscription, now)) {
        return conflict(
            codedError(BILLING_ERROR_CODES.SUBSCRIPTION_ENDED, {
                canceledEffectiveAt: cancellationLandsAt(subscription)?.toISOString() ?? null,
            }),
        );
    }
    // The end of a trial stays on record once it converted, and is what tells
    // a trial converted from a subscription that never was one.
    return subscription.trialEndsAt === null || subscription.status === 'PENDING_SALES'
        ? conflict(codedError(BILLING_ERROR_CODES.SUBSCRIPTION_IS_NO_TRIAL))
        : null;
}

/** Why a trial cannot be converted at `now`, or null where it ran out and nobody cancelled it. */
function refusalOfTheTrial(
    subscription: SubscriptionUsageRecord,
    now: Date,
): TrialConversionRefused | null {
    // Asked before whether it still runs: no later call converts it either.
    const landsAt = cancellationLandsAt(subscription);
    if (landsAt !== null) {
        return conflict(
            codedError(BILLING_ERROR_CODES.TRIAL_CANCELLED, {
                canceledEffectiveAt: landsAt.toISOString(),
            }),
        );
    }
    const { trialEndsAt } = subscription;
    return trialEndsAt !== null && trialEndsAt > now ? stillRunning(trialEndsAt) : null;
}

function hasAnEnd(subscription: SubscriptionUsageRecord): subscription is TrialThatRanOut {
    return subscription.trialEndsAt !== null;
}

function stillRunning(trialEndsAt: Date | null): TrialConversionRefused {
    return conflict(
        codedError(BILLING_ERROR_CODES.TRIAL_STILL_RUNNING, {
            trialEndsAt: trialEndsAt?.toISOString() ?? null,
        }),
    );
}

function conflict(body: PlatformErrorBody): TrialConversionRefused {
    return { outcome: 'refused', as: 'conflict', body };
}

/**
 * The plan the subscription is paid in: the one it is on, or that of the
 * change scheduled. Whatever day that change names, it was scheduled in the
 * trial for the trial's end, which may have moved since; the write clears it.
 */
function targetOf(read: TrialToConvert, subscription: TrialThatRanOut): Target {
    const { pendingPlan, billingCycle, planVersion } = subscription;
    const bound = { id: planVersion.id, name: read.planName, features: planVersion.features };
    if (!pendingPlan) {
        assertBillingCycle(billingCycle, `The subscription of tenant ${read.tenantId}`);
        return { ...bound, planKey: subscription.plan, billingCycle };
    }
    const binds = scheduledChangeKeepsTheVersion(subscription) ? bound : read.changeBinds;
    if (!binds) {
        throw new Error(
            `The change scheduled for tenant ${read.tenantId} to plan '${pendingPlan}' binds a ` +
                'version that was not read.',
        );
    }
    return { ...binds, planKey: pendingPlan, billingCycle: rhythmTheChangeLandsIn(subscription) };
}

/**
 * From when the subscription is paid: `asked`, or the start of the contract
 * that runs where that is later — unless one it replaced was in force at
 * `asked` and agreed to the same plan. An add-on booked beside a contract, or
 * a price an operator refreshed, starts a new one, and what was agreed before
 * is owed from the day it was agreed for.
 */
function agreedStart(
    asked: Date,
    target: Target,
    { contracts, bindsPlanVersion }: TrialToConvert,
    now: Date,
): Date {
    const running = contracts && earliestRunningFrom(contracts, now);
    if (!contracts || !running || running.effectiveFrom <= asked) return asked;
    const before = contractInForce(contracts, asked);
    return before && agreesTo(before.lineItems, target, bindsPlanVersion)
        ? asked
        : running.effectiveFrom;
}

/**
 * When the last contract in force since `start` ended, where none runs at
 * `now`; null where one does, or none was in force since. Its days are agreed
 * to and nobody agreed to any after it, so no contract is written over the
 * first or for the second unasked: the application names the start.
 */
function endOfWhatWasAgreed(
    contracts: readonly SubscriptionContractRecord[],
    start: Date,
    now: Date,
): Date | null {
    if (contractInForce(contracts, now)) return null;
    return contracts
        .filter((contract) => !neverInForce(contract))
        .flatMap(({ effectiveUntil }) => effectiveUntil ?? [])
        .filter((end) => end > start && end <= now)
        .reduce<Date | null>((last, end) => (last === null ? end : laterOf(last, end)), null);
}

/** Whether a contract's plan line is the plan of `target`; a line that names no version compares by plan and rhythm. */
function agreesTo(
    lineItems: SubscriptionContractRecord['lineItems'],
    target: Target,
    bindsPlanVersion: boolean,
): boolean {
    const line = lineItems.find((item) => item.kind === 'plan');
    return (
        line?.sourceKey === target.planKey &&
        line.billingCycle === (target.billingCycle === 'YEARLY' ? 'yearly' : 'monthly') &&
        (!bindsPlanVersion || line.sourceVersionId === null || line.sourceVersionId === target.id)
    );
}

function convertedFrom(
    start: Date,
    target: Target,
    read: TrialToConvert,
    subscription: TrialThatRanOut,
    now: Date,
): TrialConversionPlan | TrialConversionRefused {
    const { timeZone, bindsPlanVersion } = read;
    const running = read.bookings.filter(({ booking }) => runsPast(booking, start));
    const covered = coveredBy(read.standingNames, target, running, start);
    const staying = running.filter(({ booking }) => !covered.has(booking.id));
    const contract = read.contracts && earliestRunningFrom(read.contracts, now);
    const agreed =
        contract && agreesTo(contract.lineItems, target, bindsPlanVersion) ? contract : null;
    const misfit = refusalOfAnAddOn(staying, target, agreed);
    if (misfit) return { outcome: 'refused', as: 'unprocessable', body: misfit };

    const window = initialPeriodWindow(start, target.billingCycle, timeZone);
    const calendar = calendarOpenedAt(start, timeZone);
    return {
        outcome: 'converts',
        start,
        write: {
            trialEndsAt: subscription.trialEndsAt,
            expectedPlanVersionId: bindsPlanVersion ? subscription.planVersion.id : null,
            planId: target.planKey,
            cycle: target.billingCycle,
            planVersionId: bindsPlanVersion ? target.id : null,
            periodStart: window.start,
            periodEnd: window.end,
            timeZone,
        },
        contract: contractOf({
            read,
            subscription,
            target,
            contract,
            agreed,
            staying,
            covered,
            start,
            now,
        }),
        firstPeriods: staying
            .flatMap(({ booking }) => firstPeriodOf(booking, window, calendar) ?? [])
            .sort((a, b) => compareBookingIds(a.subscriptionBundleId, b.subscriptionBundleId)),
        addOnsEnding: running.flatMap(({ booking, version }) => {
            const holders = covered.get(booking.id);
            // One that ended by itself since has no end left to write.
            if (holders === undefined || !runsPast(booking, now)) return [];
            return [
                {
                    subscriptionBundleId: booking.id,
                    bundleName: version.label,
                    coveredBy: holders,
                    readOn: readOn(booking),
                },
            ];
        }),
    };
}

/** Whether `booking` still runs after `at`: one that ends at that very moment does not. */
export function runsPast(booking: SubscriptionBundleRecord, at: Date): boolean {
    const endsAt = cancellationLandsAt(booking);
    return endsAt === null || endsAt > at;
}

function readOn(booking: SubscriptionBundleRecord): BookingVersionRead {
    return {
        bundleVersionId: booking.bundleVersionId,
        pendingBundleVersionId: booking.pendingBundleVersionId,
        pendingVersionEffectiveAt: booking.pendingVersionEffectiveAt,
    };
}

/**
 * The bookings the plan holds whole together with the add-ons that stay, each
 * with what holds it. Asked although the plan may stay the one it was in the
 * trial: until now nothing was charged, and from now on it would be paid twice.
 *
 * Asked at `start` and at each booking since, among those running then: an
 * add-on holds nothing of one that was over before it was booked.
 */
function coveredBy(
    standingNames: StandingNames,
    target: Target,
    bookings: readonly BookingToConvert[],
    start: Date,
): Map<string, string> {
    const beside = { plan: target.planKey, billingCycle: target.billingCycle };
    const covered = new Map<string, string>();
    const moments = bookings.map(({ booking }) => laterOf(booking.startedAt, start));
    for (const at of moments.sort((a, b) => a.getTime() - b.getTime())) {
        const ending = addOnsAChangeEnds(standingNames, {
            target,
            keepsVersion: false,
            running: bookings
                .filter(({ booking }) => booking.startedAt <= at && runsPast(booking, at))
                .filter(({ booking }) => !covered.has(booking.id))
                .map(({ booking, version, keeps }) => ({
                    ...runningOf(booking, version, beside),
                    keeps,
                })),
        });
        for (const { addOn, coverage } of ending) {
            covered.set(addOn.subscriptionBundleId, holdersNamed(target.name, coverage));
        }
    }
    return covered;
}

/**
 * The refusal of the first add-on that cannot run beside the plan and that no
 * line of `agreed` prices: a contract names it at a price the catalogue has to
 * give. One already named was agreed to, whatever the catalogue sells by now.
 */
function refusalOfAnAddOn(
    staying: readonly BookingToConvert[],
    target: Target,
    agreed: SubscriptionContractRecord | null,
): BundleBookingRefusal | null {
    for (const { booking, version } of staying) {
        if (agreed?.lineItems.some((line) => names(line, version.id))) continue;
        const cycle = booking.billingCycle ?? target.billingCycle;
        const [misfit] = addOnMisfits(version, target, cycle);
        if (misfit) return misfitRefusal(misfit, version, target, cycle);
    }
    return null;
}

/** What `contractOf` weighs. */
interface ContractWeighed {
    readonly read: TrialToConvert;
    readonly subscription: TrialThatRanOut;
    readonly target: Target;
    /** The contract in force now, or beginning next. */
    readonly contract: SubscriptionContractRecord | null;
    /** The same, where it agrees to the plan paid for. */
    readonly agreed: SubscriptionContractRecord | null;
    readonly staying: readonly BookingToConvert[];
    readonly covered: ReadonlyMap<string, string>;
    readonly start: Date;
    readonly now: Date;
}

function contractOf(weighed: ContractWeighed): ContractOfTheConversion {
    const { read, subscription, target, contract, agreed, staying, covered, start, now } = weighed;
    if (!read.contracts) return { kind: 'none' };
    // What the subscriber agreed to by scheduling the change, or else by the
    // latest of the bookings the contract names.
    const recorded =
        (subscription.pendingPlan ? subscription.pendingAgreement : null) ??
        latestAgreementOf(staying.map(({ booking }) => booking));
    const composed = { namesBookings: staying.map(({ booking }) => booking.id) };
    if (!contract) return { kind: 'first', from: start, agreement: recorded, ...composed };
    const from = laterOf(contract.effectiveFrom, start);
    if (!agreed) {
        // The days of notice are those of a rhythm, so another one keeps none.
        const isSameRhythm = planOfTheContract(contract).billingCycle === target.billingCycle;
        const keeps = isSameRhythm ? 'kept' : undefined;
        const wasInForce = contract.effectiveFrom < from;
        const { planKey, id: planVersionId, billingCycle } = target;
        const planPaidFor = { planKey, planVersionId, billingCycle };
        const bookings = staying.map(({ booking }) => booking);
        return {
            kind: 'succeeded',
            contract,
            from,
            discountsCarried: wasInForce
                ? []
                : contract.lineItems.filter(
                      (line) =>
                          line.kind === 'discount' && isDueBeside(line, planPaidFor, bookings),
                  ),
            agreement: recorded ?? keeps,
            ...composed,
        };
    }
    // A line that names no version may be for the very booking no line names.
    if (agreed.lineItems.some((line) => line.kind === 'bundle' && line.sourceVersionId === null)) {
        return { kind: 'stays', contract: agreed };
    }
    const asEnded = read.bookings.map((one) =>
        covered.has(one.booking.id)
            ? { ...one, booking: { ...one.booking, canceledAt: now, canceledEffectiveAt: start } }
            : one,
    );
    const continued = contractContinued(read.standingNames, agreed, asEnded, { from });
    if (!continued) return { kind: 'stays', contract: agreed };
    return {
        kind: 'continued',
        contract: agreed,
        from,
        agreement: recorded ?? 'kept',
        ...continued,
    };
}

/**
 * The first period of `booking` beside the plan's first period `plan`: from
 * the start of paid time to the plan's next day, as one booked in a trial
 * joins its plan (`computeNextBundlePeriod`), or from the booking where it was
 * made since, and never past its own end. Null for one that has a period, or
 * is billed with the plan and has no rhythm of its own.
 */
function firstPeriodOf(
    booking: SubscriptionBundleRecord,
    plan: { readonly start: Date; readonly end: Date },
    planCalendar: BillingCalendar,
): FirstPeriodToOpen | null {
    const { billingCycle, startedAt, canceledAt, canceledEffectiveAt } = booking;
    if (billingCycle === null || booking.currentPeriodStart || booking.currentPeriodEnd)
        return null;
    const periodStart = laterOf(startedAt, plan.start);
    const boundary = bundleFirstPeriodEnd({
        startedAt: periodStart,
        cycle: billingCycle,
        planPeriodStart: plan.start,
        planPeriodEnd: plan.end,
        planCalendar,
    });
    if (!boundary || !runsPast(booking, periodStart)) return null;
    const endsAt = cancellationLandsAt(booking);
    return {
        subscriptionBundleId: booking.id,
        input: {
            subscriptionId: booking.subscriptionId,
            whileCancellation: { canceledAt, canceledEffectiveAt },
            periodStart,
            periodEnd: endsAt !== null && endsAt < boundary ? endsAt : boundary,
        },
    };
}
