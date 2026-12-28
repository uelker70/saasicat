// What becomes of a contract that is concluded and has not begun when an
// add-on is booked, cancelled or moved beside it — a checkout offer concluded
// in a trial, whose contract takes effect when the trial ends.
//
// Such a contract is what the customer agreed to, and the offer it came from
// prices it: its plan, its discounts, its promotion and its code are in no
// catalogue the platform could compose it from again. So it is continued line
// for line, and only its add-ons follow the bookings: one that runs when the
// contract begins has a line, one that ended before then has none, and a line
// the offer named without a booking stays as it was agreed.
//
// A booking can move without its contract: a run moves one in a trial, where it
// writes none, and a cancellation stands where its contract could not be
// written. A contract that began meanwhile is then continued the same way from
// the moment that is found (`isOutOfStep`).

import type {
    BundleVersionRow,
    ContractLineItemRecord,
    EffectiveLimitsSnapshot,
    SubscriptionBundleRecord,
    SubscriptionContractRecord,
} from '@saasicat/core';
import { addsToAQuota } from '@saasicat/core';

import type { StandingNames } from '../entitlement/feature-aliases.js';
import {
    withoutMoney,
    type PricedContractLineItem,
} from '../subscription-contract/contract-line-item-money.js';
import { coveredRefusal } from './add-on-covered.js';
import { addOnMisfits, misfitRefusal, type PlanInRhythm } from './add-on-fits-plan.js';
import {
    contractLineOfABooking,
    markedAsMovedBy,
    markedForAddOnSwitch,
} from './booked-add-on-line.js';
import type { BundleBookingRefusal } from './bundle-version-not-on-sale.js';
import type { RetiredBundleVersion } from './charges/charge-derivation.js';
import type { AddOnSwitchContractTerms } from './contract-freeze.tokens.js';
import { grantMovedTo, leftOutOf, names, without } from './contract-grant.js';
import { resolveBundleCoverage } from './coverage-by-todays-names.js';

/** A booking of the subscription, ended ones included, and the version it is on. */
export interface BookingBesideTheContract {
    readonly booking: Pick<
        SubscriptionBundleRecord,
        | 'bundleVersionId'
        | 'billingCycle'
        | 'minimumTermEndsAt'
        | 'canceledAt'
        | 'canceledEffectiveAt'
    >;
    readonly version: BundleVersionRow;
    /** The retirement that moved the booking onto this version, whose mark its line carries. */
    readonly movedBy?: string;
}

/** How a contract is continued, beyond its bookings. */
export interface Continuation {
    /** When what it says takes effect: its own start, or for one that has begun, now. */
    readonly from?: Date;
    /** Marks the line of a booking that moves to another version now. */
    readonly addOnSwitch?: AddOnSwitchContractTerms['addOnSwitch'];
    /** The lines the unused rest of add-ons a booking ended is credited under. */
    readonly credited?: readonly PricedContractLineItem[];
}

/** What a contract says once it follows the bookings. */
export interface ContractContinued {
    readonly lineItems: readonly PricedContractLineItem[];
    /** The add-ons agreed to from the start, in the version they are named in now; the lines say what came since. */
    readonly bundleVersionIds: readonly string[];
    readonly entitlementSnapshot: EffectiveLimitsSnapshot;
}

/** The plan `contract` agrees to, and the rhythm it is billed in. */
export function planOfTheContract(contract: SubscriptionContractRecord): PlanInRhythm {
    return {
        planKey: planLineOf(contract).sourceKey,
        billingCycle: contract.priceSnapshot.billingCycle === 'yearly' ? 'YEARLY' : 'MONTHLY',
    };
}

/**
 * Why `version`, billed in `cycle`, cannot be booked beside `contract`, which
 * begins later: it cannot run beside the contract's plan, or the plan and the
 * contract's other add-ons hold every feature of it and it would be paid for
 * twice from the day the contract begins. Null where it can.
 */
export function refusalBesideTheContract(
    standingNames: StandingNames,
    contract: SubscriptionContractRecord,
    version: BundleVersionRow,
    cycle: PlanInRhythm['billingCycle'],
): BundleBookingRefusal | null {
    const plan = planOfTheContract(contract);
    const [misfit] = addOnMisfits(version, plan, cycle);
    if (misfit) return misfitRefusal(misfit, version, plan, cycle);
    const coverage = coverageBeside(standingNames, contract.lineItems, version);
    return coverage.covered
        ? coveredRefusal(version.label, planLineOf(contract).titleSnapshot, coverage)
        : null;
}

/**
 * `contract` as it stands beside `bookings` — every booking of its
 * subscription — at `from`, or null where it says so already.
 *
 * Its lines are kept as agreed, in their order. An add-on's line goes where none
 * of its bookings runs at `from`, unless the contract agreed to the add-on
 * beyond them (`isAgreedBeyond`); where one runs on another version then, that
 * version's line takes its place, and what was agreed beyond the bookings is
 * agreed of it. A booking running then that no line names gets one, at the price a
 * booking has beside the contract's plan — unless the contract never named the
 * add-on and holds every feature of it, which a conclusion charges nothing for
 * either. A line the offer named without a booking goes where the add-ons that
 * came hold every feature of it, as the booking of such an add-on would end. As
 * there, one that adds to a quota is never held, and one cancelled for later
 * holds nothing, unless the contract agreed to it beyond that booking. What
 * holds a feature is asked by `standingNames`; the lines keep the names they
 * were agreed under.
 */
export function contractContinued(
    standingNames: StandingNames,
    contract: SubscriptionContractRecord,
    bookings: readonly BookingBesideTheContract[],
    { from = contract.effectiveFrom, addOnSwitch, credited = [] }: Continuation = {},
): ContractContinued | null {
    const running = bookings.filter(({ booking }) => runsAt(booking, from));
    const beyond = contract.lineItems.filter((line) =>
        isAgreedBeyond(bookingsOfTheAddOn(line, bookings), contract, line),
    );
    const agreed = contract.lineItems
        .filter((line) => line.kind !== 'bundle' || staysNamed(line, running, beyond))
        .map(withoutMoney);
    const plan = planOfTheContract(contract);
    const cancelled = cancelledAmong(
        running.filter(({ version }) => !beyond.some((line) => isOfTheAddOn(line, version))),
    );
    const booked: PricedContractLineItem[] = [];
    for (const { booking, version, movedBy } of running) {
        const named = [...agreed, ...booked];
        if (named.some((line) => names(line, version.id))) continue;
        const isNew = !contract.lineItems.some((line) => isOfTheAddOn(line, version));
        const isHeld = () =>
            coverageBeside(standingNames, without(named, cancelled), version).covered;
        if (isNew && !addsToAQuota(version) && isHeld()) continue;
        const line = contractLineOfABooking(booking, version, plan);
        booked.push(markedAsMovedBy(markedForAddOnSwitch(line, addOnSwitch), movedBy));
    }
    const came = without(booked, cancelled);
    const staying = without(agreed, cancelled);
    const kept = agreed.filter(
        (line) => !isReplacedBy(standingNames, came, line, staying, running),
    );
    const lineItems = [...kept, ...booked, ...credited];

    const leftOut = cancelled.filter((id) => lineItems.some((line) => names(line, id)));
    const saysSoAlready =
        kept.length === contract.lineItems.length &&
        booked.length === 0 &&
        credited.length === 0 &&
        sameMembers(leftOut, leftOutOf(contract));
    if (saysSoAlready) return null;
    return {
        lineItems,
        bundleVersionIds: bundleVersionIdsOf(contract, lineItems),
        entitlementSnapshot: grantMovedTo(contract, lineItems, leftOut),
    };
}

/**
 * Whether the bookings moved away from `contract` without it, read off the
 * records alone: a booking made by its start runs and no line names its
 * version, a line names an add-on whose booking ended by that start, or the
 * contract grants an add-on whose end was declared since it was agreed, and
 * would grant it past that end. The other way round nothing is missing: an
 * add-on left out that runs on after all is granted by its booking.
 *
 * A line agreed to beyond the bookings of its version may still have lost one
 * that moved to another version and was cancelled there. The records do not say
 * which add-on a version is of, so where any booking was cancelled since the
 * contract was agreed the answer is yes, and `contractContinued`, which reads
 * the versions, changes nothing where there was none.
 *
 * Not a contract with an add-on line that names no version: it comes from a
 * source that names none, the line may be the very booking no line names, and
 * a second one would have the add-on agreed to twice. And not while a booking is on the
 * replacement of a version `retired` later: it switched early, at a price held
 * until that date, which only the contract of the switch can record; until then
 * its periods are priced by the line it left.
 */
export function isOutOfStep(
    contract: SubscriptionContractRecord,
    bookings: readonly SubscriptionBundleRecord[],
    now: Date,
    retired: readonly RetiredBundleVersion[] = [],
): boolean {
    const addOns = contract.lineItems.filter((line) => line.kind === 'bundle');
    if (addOns.some((line) => line.sourceVersionId === null)) return false;
    const { effectiveFrom } = contract;
    const isNamed = (booking: SubscriptionBundleRecord) =>
        addOns.some((line) => names(line, booking.bundleVersionId));
    const at = effectiveFrom > now ? effectiveFrom : now;
    const missed = bookings.filter(
        (booking) => booking.startedAt <= effectiveFrom && runsAt(booking, at) && !isNamed(booking),
    );
    const switchedEarly = missed.some((booking) =>
        retired.some((one) => isMovedBy(one, booking) && one.from > now),
    );
    if (switchedEarly) return false;
    const cancelledSince = bookings.some(
        ({ canceledAt }) => canceledAt !== null && canceledAt > contract.agreedAt,
    );
    return (
        missed.length > 0 ||
        addOns.some((line) => {
            const onIt = bookings.filter((booking) => names(line, booking.bundleVersionId));
            if (isAgreedBeyond(onIt, contract, line)) return cancelledSince;
            return (
                !onIt.some((booking) => runsAt(booking, effectiveFrom)) ||
                (isGranted(contract, line) &&
                    onIt.every((booking) => booking.canceledEffectiveAt !== null))
            );
        })
    );
}

/** Whether `retired` moved `booking` onto the version it is on. */
export function isMovedBy(
    retired: RetiredBundleVersion,
    booking: Pick<SubscriptionBundleRecord, 'id' | 'bundleVersionId'>,
): boolean {
    return (
        retired.subscriptionBundleId === booking.id &&
        retired.replacementBundleVersionId === booking.bundleVersionId
    );
}

function planLineOf(contract: SubscriptionContractRecord) {
    const line = contract.lineItems.find((item) => item.kind === 'plan');
    if (!line) throw new Error(`Contract '${contract.id}' names no plan.`);
    return line;
}

/** Whether `line`, for an add-on nobody booked, is held whole by the lines `staying` once `came` did. */
function isReplacedBy(
    standingNames: StandingNames,
    came: readonly PricedContractLineItem[],
    line: PricedContractLineItem,
    staying: readonly PricedContractLineItem[],
    running: readonly BookingBesideTheContract[],
): boolean {
    if (line.kind !== 'bundle' || came.length === 0) return false;
    if (addsToAQuota({ quotas: line.quotaEffectsSnapshot })) return false;
    if (running.some(({ version }) => names(line, version.id))) return false;
    const others = [...staying, ...came].filter((other) => other !== line);
    return coverageAmong(standingNames, others, line.featuresSnapshot).covered;
}

type NamesAnAddOn = Pick<PricedContractLineItem, 'kind' | 'sourceKey' | 'sourceVersionId'>;

/** Whether `line` is for the add-on of `version`, on whichever version of it. */
export function isOfTheAddOn(line: NamesAnAddOn, version: BundleVersionRow): boolean {
    return line.kind === 'bundle' && line.sourceKey === version.bundleKey;
}

function runsAt(booking: Pick<SubscriptionBundleRecord, 'canceledEffectiveAt'>, at: Date): boolean {
    return booking.canceledEffectiveAt === null || booking.canceledEffectiveAt > at;
}

/** Whether `booking` was cancelled before `agreedAt`: a contract agreed then knew of its end. */
function endedBefore(
    booking: Pick<SubscriptionBundleRecord, 'canceledAt' | 'canceledEffectiveAt'>,
    agreedAt: Date,
): boolean {
    const declared = booking.canceledAt ?? booking.canceledEffectiveAt;
    return declared !== null && declared < agreedAt;
}

/** Whether `contract` grants the add-on of `line` itself, rather than leaving it to its booking. */
function isGranted(contract: SubscriptionContractRecord, line: NamesAnAddOn): boolean {
    return !leftOutOf(contract).some((id) => names(line, id));
}

/**
 * Whether the offer `contract` was concluded from names the add-on of `line`
 * itself. One that ran beside the offer is on a line alone: the versions
 * recorded are of the offer's add-ons, and a contract that is continued adds
 * none of another to them.
 */
function isNamedByTheOffer(contract: SubscriptionContractRecord, line: NamesAnAddOn): boolean {
    return (
        contract.originalOfferId !== null &&
        contract.originalBundleVersionIds.some((id) => names(line, id))
    );
}

/**
 * Whether `contract` agreed to the add-on of `line` beyond the bookings `onIt`.
 * It did where the offer names the add-on and each of them was
 * cancelled before. Where no offer says so, the line may be for the very
 * booking, and it did only where each of them was over before: that the
 * contract was agreed after a cancellation says nothing, since the one that
 * follows a cancellation is too. An add-on left out was not agreed beyond any.
 */
function isAgreedBeyond(
    onIt: readonly BookingBesideTheContract['booking'][],
    contract: SubscriptionContractRecord,
    line: NamesAnAddOn,
): boolean {
    if (!isGranted(contract, line)) return false;
    const { agreedAt } = contract;
    return isNamedByTheOffer(contract, line)
        ? onIt.every((booking) => endedBefore(booking, agreedAt))
        : onIt.every(
              ({ canceledEffectiveAt }) =>
                  canceledEffectiveAt !== null && canceledEffectiveAt < agreedAt,
          );
}

/**
 * Whether the contract keeps the add-on's `line`: a booking runs on its
 * version, or it is among those agreed to `beyond` the bookings and none runs
 * on another version of the add-on.
 */
function staysNamed(
    line: ContractLineItemRecord,
    running: readonly BookingBesideTheContract[],
    beyond: readonly ContractLineItemRecord[],
): boolean {
    const ofTheAddOn = running.filter(({ version }) => isOfTheAddOn(line, version));
    return ofTheAddOn.length === 0
        ? beyond.includes(line)
        : ofTheAddOn.some(({ version }) => names(line, version.id));
}

/** The bookings of the add-on of `line`, on whichever version they are now. */
function bookingsOfTheAddOn(
    line: NamesAnAddOn,
    bookings: readonly BookingBesideTheContract[],
): BookingBesideTheContract['booking'][] {
    return bookings
        .filter(({ version }) => isOfTheAddOn(line, version))
        .map(({ booking }) => booking);
}

type HoldsFeatures = Pick<
    PricedContractLineItem,
    'kind' | 'sourceKey' | 'sourceVersionId' | 'titleSnapshot' | 'featuresSnapshot'
>;

/** How much of `version` the plan and the other add-ons among `lines` hold. */
function coverageBeside(
    standingNames: StandingNames,
    lines: readonly HoldsFeatures[],
    version: BundleVersionRow,
) {
    const others = lines.filter((line) => !isOfTheAddOn(line, version));
    return coverageAmong(standingNames, others, version.features);
}

/** How many of `features` the plan and the add-ons among `lines` hold, and which of them does. */
function coverageAmong(
    standingNames: StandingNames,
    lines: readonly HoldsFeatures[],
    features: readonly string[],
) {
    const addOns = lines
        .filter((line) => line.kind === 'bundle')
        .map((line) => ({ label: line.titleSnapshot, features: line.featuresSnapshot }));
    const plan = lines.find((line) => line.kind === 'plan');
    return resolveBundleCoverage(standingNames, { features }, plan?.featuresSnapshot ?? [], addOns);
}

/** The versions whose bookings all have an end declared: billed until it, granted by the booking. */
function cancelledAmong(running: readonly BookingBesideTheContract[]): string[] {
    const versionIds = new Set(running.map(({ version }) => version.id));
    return [...versionIds].filter((id) =>
        running
            .filter(({ version }) => version.id === id)
            .every(({ booking }) => booking.canceledEffectiveAt !== null),
    );
}

/**
 * The versions the contract recorded, once its lines are `lineItems`: less
 * those whose line went, and with the version whose line took the place of one
 * of the same add-on.
 */
function bundleVersionIdsOf(
    contract: SubscriptionContractRecord,
    lineItems: readonly NamesAnAddOn[],
): string[] {
    const ids = contract.originalBundleVersionIds.flatMap((id) => {
        const line = contract.lineItems.find((one) => names(one, id));
        if (!line || lineItems.some((one) => names(one, id))) return [id];
        const inItsPlace = lineItems.find(
            (one) => one.kind === 'bundle' && one.sourceKey === line.sourceKey,
        );
        return inItsPlace?.sourceVersionId ? [inItsPlace.sourceVersionId] : [];
    });
    return [...new Set(ids)];
}

function sameMembers(one: readonly string[], other: readonly string[]): boolean {
    return one.length === other.length && one.every((id) => other.includes(id));
}
