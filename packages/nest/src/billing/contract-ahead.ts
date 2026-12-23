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
    EffectiveLimitsSnapshot,
    SubscriptionBundleRecord,
    SubscriptionContractRecord,
} from '@saasicat/core';
import { addsToAQuota, resolveBundleCoverage } from '@saasicat/core';

import {
    aggregateContractLineItemEntitlements,
    contractLimits,
} from '../entitlement/aggregation.js';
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
    contract: SubscriptionContractRecord,
    version: BundleVersionRow,
    cycle: PlanInRhythm['billingCycle'],
): BundleBookingRefusal | null {
    const plan = planOfTheContract(contract);
    const [misfit] = addOnMisfits(version, plan, cycle);
    if (misfit) return misfitRefusal(misfit, version, plan, cycle);
    const coverage = coverageBeside(contract.lineItems, version);
    return coverage.covered
        ? coveredRefusal(version.label, planLineOf(contract).titleSnapshot, coverage)
        : null;
}

/**
 * `contract` as it stands beside `bookings` — every booking of its
 * subscription — at `from`, or null where it says so already.
 *
 * Its lines are kept as agreed, in their order. An add-on's line goes where the
 * booking it names ended by `from` and none of the add-on runs on then, unless
 * that booking was cancelled before the contract was agreed, which then named
 * the add-on anew; where another version of the add-on runs then, that
 * version's line takes its place. A booking running then that no line names gets one,
 * at the price a booking has beside the contract's plan — unless the contract
 * never named the add-on and holds every feature of it, which a conclusion
 * charges nothing for either. A line the offer named without a booking goes
 * where the add-ons that came hold every feature of it, as the booking of such
 * an add-on would end. As there, one that adds to a quota is never held, and
 * one cancelled for later holds nothing.
 */
export function contractContinued(
    contract: SubscriptionContractRecord,
    bookings: readonly BookingBesideTheContract[],
    { from = contract.effectiveFrom, addOnSwitch, credited = [] }: Continuation = {},
): ContractContinued | null {
    const running = bookings.filter(({ booking }) => runsAt(booking, from));
    const agreed = contract.lineItems
        .filter((line) => staysNamed(line, contract.agreedAt, bookings, running))
        .map(withoutMoney);
    const plan = planOfTheContract(contract);
    const cancelled = cancelledAmong(running);
    const booked: PricedContractLineItem[] = [];
    for (const { booking, version, movedBy } of running) {
        const named = [...agreed, ...booked];
        if (named.some((line) => names(line, version.id))) continue;
        const isNew = !contract.lineItems.some((line) => isOfTheAddOn(line, version));
        const isHeld = () => coverageBeside(without(named, cancelled), version).covered;
        if (isNew && !addsToAQuota(version) && isHeld()) continue;
        const line = contractLineOfABooking(booking, version, plan);
        booked.push(markedAsMovedBy(markedForAddOnSwitch(line, addOnSwitch), movedBy));
    }
    const came = without(booked, cancelled);
    const staying = without(agreed, cancelled);
    const kept = agreed.filter((line) => !isReplacedBy(came, line, staying, running));
    const lineItems = [...kept, ...booked, ...credited];

    const leftOut = cancelled.filter((id) => lineItems.some((line) => names(line, id)));
    const leftOutBefore = leftOutOf(contract);
    const saysSoAlready =
        kept.length === contract.lineItems.length &&
        booked.length === 0 &&
        credited.length === 0 &&
        sameMembers(leftOut, leftOutBefore);
    if (saysSoAlready) return null;
    return {
        lineItems,
        bundleVersionIds: bundleVersionIdsOf(contract, kept, lineItems),
        entitlementSnapshot: snapshotOf(contract, lineItems, leftOut, leftOutBefore),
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
    const { effectiveFrom, agreedAt } = contract;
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
    return (
        missed.length > 0 ||
        addOns.some((line) => {
            const onIt = bookings.filter((booking) => names(line, booking.bundleVersionId));
            if (!onIt.some((booking) => !endedBefore(booking, agreedAt))) return false;
            const isGranted = !leftOutOf(contract).some((id) => names(line, id));
            return (
                !onIt.some((booking) => runsAt(booking, effectiveFrom)) ||
                (isGranted && onIt.every((booking) => booking.canceledEffectiveAt !== null))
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
    came: readonly PricedContractLineItem[],
    line: PricedContractLineItem,
    staying: readonly PricedContractLineItem[],
    running: readonly BookingBesideTheContract[],
): boolean {
    if (line.kind !== 'bundle' || came.length === 0) return false;
    if (addsToAQuota({ quotas: line.quotaEffectsSnapshot })) return false;
    if (running.some(({ version }) => names(line, version.id))) return false;
    const others = [...staying, ...came].filter((other) => other !== line);
    return coverageAmong(others, line.featuresSnapshot).covered;
}

/** The add-on versions `contract` names and does not grant, their end being declared. */
function leftOutOf(contract: SubscriptionContractRecord): readonly string[] {
    return contract.entitlementSnapshot?.leftOutBundleVersionIds ?? [];
}

/** `lines` less those that name one of `bundleVersionIds`. */
function without<L extends NamesAnAddOn>(
    lines: readonly L[],
    bundleVersionIds: readonly string[],
): L[] {
    return lines.filter((line) => !bundleVersionIds.some((id) => names(line, id)));
}

type NamesAnAddOn = Pick<PricedContractLineItem, 'kind' | 'sourceKey' | 'sourceVersionId'>;

function names(line: NamesAnAddOn, bundleVersionId: string): boolean {
    return line.kind === 'bundle' && line.sourceVersionId === bundleVersionId;
}

/** Whether `line` is for the add-on of `version`, on whichever version of it. */
function isOfTheAddOn(line: NamesAnAddOn, version: BundleVersionRow): boolean {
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

/** Whether the contract keeps `line`: every line but one of an add-on whose booking ended or moved on. */
function staysNamed(
    line: NamesAnAddOn,
    agreedAt: Date,
    bookings: readonly BookingBesideTheContract[],
    running: readonly BookingBesideTheContract[],
): boolean {
    if (line.kind !== 'bundle') return true;
    const isOnTheLine = ({ version }: BookingBesideTheContract) => names(line, version.id);
    if (running.some(isOnTheLine)) return true;
    const runsOnAnotherVersion = running.some(({ version }) => isOfTheAddOn(line, version));
    if (runsOnAnotherVersion) return false;
    return !bookings.some((one) => isOnTheLine(one) && !endedBefore(one.booking, agreedAt));
}

type HoldsFeatures = Pick<
    PricedContractLineItem,
    'kind' | 'sourceKey' | 'sourceVersionId' | 'titleSnapshot' | 'featuresSnapshot'
>;

/** How much of `version` the plan and the other add-ons among `lines` hold. */
function coverageBeside(lines: readonly HoldsFeatures[], version: BundleVersionRow) {
    const others = lines.filter((line) => !isOfTheAddOn(line, version));
    return coverageAmong(others, version.features);
}

/** How many of `features` the plan and the add-ons among `lines` hold, and which of them does. */
function coverageAmong(lines: readonly HoldsFeatures[], features: readonly string[]) {
    const addOns = lines
        .filter((line) => line.kind === 'bundle')
        .map((line) => ({ label: line.titleSnapshot, features: line.featuresSnapshot }));
    const plan = lines.find((line) => line.kind === 'plan');
    return resolveBundleCoverage({ features }, plan?.featuresSnapshot ?? [], addOns);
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

/** The versions the contract recorded, less those whose line went, with those whose line came. */
function bundleVersionIdsOf(
    contract: SubscriptionContractRecord,
    kept: readonly NamesAnAddOn[],
    lineItems: readonly NamesAnAddOn[],
): string[] {
    const versionsOf = (lines: readonly NamesAnAddOn[]) =>
        lines.flatMap((line) =>
            line.kind === 'bundle' && line.sourceVersionId ? [line.sourceVersionId] : [],
        );
    const stays = new Set(versionsOf(kept));
    const gone = new Set(versionsOf(contract.lineItems).filter((id) => !stays.has(id)));
    return [
        ...new Set([
            ...contract.originalBundleVersionIds.filter((id) => !gone.has(id)),
            ...versionsOf(lineItems),
        ]),
    ];
}

/**
 * What the contract grants from its start: what it recorded, moved by what its
 * lines grant more or less than before. Not the sum of its lines alone — the
 * application may have recorded limits of the tenant's own, which no line says.
 * An add-on whose end is declared is left out and named, since its booking
 * grants it until then and nothing does after.
 */
function snapshotOf(
    contract: SubscriptionContractRecord,
    lineItems: readonly PricedContractLineItem[],
    leftOut: readonly string[],
    leftOutBefore: readonly string[],
): EffectiveLimitsSnapshot {
    const counted = (lines: readonly PricedContractLineItem[], uncounted: readonly string[]) =>
        aggregateContractLineItemEntitlements(without(lines, uncounted));
    const recorded = contractLimits(contract);
    const before = counted(contract.lineItems.map(withoutMoney), leftOutBefore);
    const after = counted(lineItems, leftOut);

    const quotas: Record<string, number> = {};
    for (const key of new Set([...Object.keys(recorded.quotas), ...Object.keys(after.quotas)])) {
        quotas[key] = quotaMoved(
            recorded.quotas[key] ?? 0,
            before.quotas[key] ?? 0,
            after.quotas[key] ?? 0,
        );
    }
    const beyondTheLines = [...recorded.features].filter((key) => !before.features.has(key));
    const snapshot: EffectiveLimitsSnapshot = {
        plan: recorded.plan,
        quotas,
        features: [...new Set([...after.features, ...beyondTheLines])],
    };
    if (leftOut.length > 0) snapshot.leftOutBundleVersionIds = [...leftOut];
    return snapshot;
}

const UNLIMITED = -1;

/**
 * The quota recorded, moved by the difference the lines make; `-1` is
 * unlimited. Never below what the record and the lines both grant: a record
 * that never counted an add-on's line has nothing to give up when it goes.
 */
function quotaMoved(recorded: number, linesBefore: number, linesAfter: number): number {
    if (recorded === UNLIMITED) return linesBefore === UNLIMITED ? linesAfter : UNLIMITED;
    if (linesAfter === UNLIMITED) return UNLIMITED;
    if (linesBefore === UNLIMITED) return recorded;
    return Math.max(recorded + linesAfter - linesBefore, Math.min(recorded, linesAfter));
}

function sameMembers(one: readonly string[], other: readonly string[]): boolean {
    return one.length === other.length && one.every((id) => other.includes(id));
}
