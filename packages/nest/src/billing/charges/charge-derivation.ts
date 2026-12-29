// Which charges a subscription's records give rise to. Pure: the service reads
// the subscription, its contracts, its bookings and what the journal already
// holds, and this works out what is due and not yet written.
//
// Every charge is derived from records that exist anyway — the contract in
// force prices each line, the billing windows say which periods there are, the
// bookings say which add-ons run — so a charge that was missed, or whose write
// failed, is found again by the next derivation. Nothing here remembers.

import {
    dayInZone,
    monthsAfterInZone,
    neverInForce,
    sumToCents,
    type BillingCycle,
    type ContractLineItemRecord,
    type NewSubscriberCharge,
    type SubscriberChargeRecord,
    type SubscriptionBundleRecord,
} from '@saasicat/core';

import { cancellationLandsAt } from '../../entitlement/landed-cancellation.js';
import { advanceOneCycle, periodRunningAt, type BillingCalendar } from '../billing-period.js';
import { shareOfWholeCycle } from '../bundle-period-share.js';
import { bundleNextPeriodEnd, wholeCycleStart, type PlanCycles } from '../bundle-period.js';
import { bookingOverBy } from '../bundle-retirement-reach.js';
import { coveredAddOnLineOf, type CoveredAddOnEnd } from '../covered-add-on-lines.js';
import { withdrawalReductionOf } from '../feature-withdrawal-lines.js';
import { computeNewPeriodCharge, computeProration, type ProrationDto } from '../proration.js';
import { toCents } from '@saasicat/core';
import { endOfPlanPeriod, planCyclesAt, planPeriods, type LinePeriod } from './account-periods.js';
import {
    missedMovesOf,
    netLeftBehind,
    netSinceTheDate,
    type MissedMove,
    type RetiredPlanVersion,
} from './a-move-that-comes-no-more.js';
import {
    PERIOD_ORIGINS,
    addOnHoldOf,
    addOnPromotionRefOf,
    byEffectiveFrom,
    chargeOf,
    comesOff,
    entryKeyOf,
    isRecord,
    isRetirementLine,
    isWrittenBy,
    lineById,
    planKeyOf,
    sameInstant,
    type AccountEntry,
    type ContractCharged,
} from './charge-entries.js';
import { contractsAsPriced, isAgreedToIn, lateContracts } from './contracts-as-priced.js';
import {
    MAX_CYCLES,
    discountInAddOnPeriod,
    discountLeftAt,
    discountSnapshotsOf,
} from './discount-terms.js';
import {
    cycleOf,
    discountOffPlan,
    discountsWhereAgreed,
    isInTheOtherRhythm,
    linesFrom,
    rhythmOf,
    runningDiscounts,
    writtenPlanPeriods,
    type AgreedDiscount,
    type PlanPeriod,
    type RunningDiscount,
} from './running-discounts.js';
import { setOffOfAPeriodOpenedAt } from './period-set-off.js';
import type { EndedAt } from './unused-rest-credits.js';
import { deriveWithdrawalCharges } from './withdrawal-charges.js';
import type { LineGrants } from './withdrawal-days.js';

/** A billing period, start inclusive, end exclusive. */
export interface ChargePeriod {
    start: Date;
    end: Date;
}

/** The subscription as the derivation needs it. */
export interface ChargedSubscription {
    id: string;
    tenantId: string;
    status: string;
    billingCycle: BillingCycle;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    /**
     * The calendar the plan is billed in: its window's zone, and the day of the
     * month where it is known (`resolvePlanCalendar`). Add-ons count their
     * periods in it too.
     */
    calendar: BillingCalendar;
    /** When the subscription started, where the application records it. */
    startedAt: Date | null;
    /** When a declared cancellation takes effect; no period starting then or later is charged. */
    endsAt: Date | null;
    /**
     * The plan version the subscription is bound to, or null where the store
     * binds none. No plan period is charged while the contract in force names
     * another, or another rhythm than `billingCycle` (`SC-PRIC-145`).
     */
    planVersionId: string | null;
}

export interface ChargeDerivationInput {
    now: Date;
    /**
     * When the records were read, where that is after `now`: the subscription
     * is bound then to what the contract in force then names, and is compared
     * with no other (`contractNamingAnotherPlan`).
     */
    readAt?: Date;
    subscriberId: string;
    subscription: ChargedSubscription;
    /**
     * Every contract of the tenant, whatever its status, as written: in the
     * window it was in force in. That is what says which agreement a contract
     * is part of, and so how long a discount runs. What a period costs is read
     * from them as they price (`contractsAsPriced`).
     */
    contracts: readonly ContractCharged[];
    /** Every booking of the subscription, ended ones included. */
    bookings: readonly SubscriptionBundleRecord[];
    /** What the journal already holds for the subscription. */
    written: readonly SubscriberChargeRecord[];
    /**
     * The plan versions retirements move the subscription off, each with the
     * date the subscriber was told. A plan line of one of them prices no
     * period that starts on that date or later (`SC-PRIC-156`), unless the move
     * comes no more: then it does, at the lower of its price and the announced
     * one (`netSinceTheDate`).
     */
    retired?: readonly RetiredPlanVersion[];
    /**
     * The add-on versions retirements move bookings off, each with the date
     * the subscriber was told. A booking's line of one of them prices no
     * period of that booking that starts on that date or later.
     */
    retiredAddOns?: readonly RetiredBundleVersion[];
    /**
     * The feature withdrawals that reached the subscription: when each took
     * the feature away, and when it gave it back. A contract's reduction line
     * names its withdrawal; its days are these.
     */
    withdrawals?: readonly WithdrawalDays[];
    /**
     * What ended with its unused rest credited — the subscription, as null, or
     * a booking — when, and under which contract line: ended at once while a
     * feature was withdrawn, or a booking ended because something now holds
     * it whole. Counted only where the end is the one the subscription or the
     * booking records.
     */
    ended?: readonly EndedAt[];
    /**
     * What ends right after `now`, before its end is written: a booking, or as
     * null the subscription with all of them. No move comes for such a booking
     * any more, so none of its periods waits for one: they are priced as they
     * will be once it has ended.
     */
    endingNext?: readonly (string | null)[];
    /**
     * Whether a contract line grants a feature, a `replaces` chain included.
     * Where left out, a line grants what its snapshot names.
     */
    lineGrants?: LineGrants;
}

/** The days a feature withdrawal takes its feature away. */
export interface WithdrawalDays {
    id: string;
    featureKey: string;
    effectiveFrom: Date;
    liftedFrom: Date | null;
    /**
     * When the lift was recorded: what the account granted before then was
     * granted not knowing the feature would return.
     */
    liftedAt: Date | null;
}

/** An add-on version a retirement moves one booking off, from the date it was told. */
export interface RetiredBundleVersion {
    subscriptionBundleId: string;
    bundleVersionId: string;
    /** The version the booking continues on from `from`. */
    replacementBundleVersionId: string;
    from: Date;
    /** The retirement, whose mark the contract its move writes carries. */
    retirementId: string;
}

const CENTS = 100;

/**
 * The charges due for a subscription and not yet in its journal: the plan's
 * periods, each add-on's periods, and beside each what comes off it for as long
 * as that was agreed for.
 *
 * Nothing is reconstructed from before the account begins, which is the first
 * plan period it charged — or, before it charged one, the plan's current
 * window. The records do not say where the paid periods began: a contract may
 * be concluded during a trial and priced from its end, and a window and the
 * contract written for it are moments apart, in either order. A guess there
 * charges a trial. Starting from what the subscription says it is in now errs
 * the other way, and only where a window moved before anything charged it.
 */
export function deriveDueCharges(input: ChargeDerivationInput): NewSubscriberCharge[] {
    return deriveDueChargesWithSetOff(input).charges;
}

/**
 * The same charges, with what the plan period among them sets off of the one
 * it opens inside (`SC-PRIC-116`): how a preview says which rest its amount is
 * reduced by. Null where the period sets nothing off.
 */
export function deriveDueChargesWithSetOff(input: ChargeDerivationInput): {
    charges: NewSubscriberCharge[];
    setOff: ProrationDto | null;
} {
    const { subscription, contracts, written } = input;
    const planCharges = derivePlanCharges(input);
    const plansWritten = writtenPlanPeriods(written, contracts, subscription.id);
    const periods = [...plansWritten, ...planCharges.map(({ period }) => period)];
    const discounts = runningDiscounts(subscription, contracts, periodsToDiscount(input, periods));
    const planAt = (at: Date) => planCyclesAt(at, periods, subscription);
    const bundleCharges = deriveBundleCharges(input, accountStart(input), planAt, discounts);
    const due = [
        ...planCharges.map(({ charge }) => charge),
        ...deriveUpgradeDifferences(input, periods),
        ...deriveDiscountCharges(input, planCharges, discounts),
        ...bundleCharges,
    ];
    const setOff = planCharges.map((one) => one.setOff).find((one) => one && one.remainderNet > 0);
    return { charges: [...due, ...deriveWithdrawalCharges(input, due)], setOff: setOff ?? null };
}

/**
 * The contract in force at `now` where its plan line names another version than
 * the one the subscription is bound to, or another rhythm than the one it is
 * billed in — or null.
 *
 * A change of plan, version or rhythm written without its contract leaves
 * exactly that: an onboarding whose store failed after the write, or an
 * application's own write. Priced from it, the journal would charge the plan
 * the tenant left, or find no line for the period and charge none for good; so
 * no plan period is charged while it holds (`SC-PRIC-145`). A subscription
 * bound to no version gives nothing to compare, and no contract could be
 * written for it; a plan line that names no version is compared by its rhythm.
 */
export function contractNamingAnotherPlan(
    contracts: readonly ContractCharged[],
    subscription: { planVersionId: string | null; billingCycle: BillingCycle },
    now: Date,
): ContractCharged | null {
    if (subscription.planVersionId === null) return null;
    const inForce = contractInForce(contracts, now);
    const named = inForce?.lineItems.find((item) => item.kind === 'plan');
    if (!inForce || !named) return null;
    const isOfTheVersion =
        named.sourceVersionId === null || named.sourceVersionId === subscription.planVersionId;
    const isInTheRhythm = named.billingCycle === rhythmOf(subscription.billingCycle);
    return isOfTheVersion && isInTheRhythm ? null : inForce;
}

/**
 * The running bookings the contract in force at `now` does not name — what a
 * contract write that failed after a booking leaves behind. Empty where no
 * contract is in force: a subscription without one gets no charges, and no
 * contract either, from here.
 *
 * Only a booking that started after that contract took effect, and by `now`:
 * the contracts written since may name a later one. A contract
 * frozen after the booking that still does not name it came from a source that
 * does not name bookings (`sourceVersionId`), and freezing it again would write
 * the same contract on every call. One a booking moved away from without its
 * contract is continued instead of frozen (`isOutOfStep`).
 */
export function bookingsTheContractMisses(
    contracts: readonly ContractCharged[],
    bookings: readonly SubscriptionBundleRecord[],
    now: Date,
): SubscriptionBundleRecord[] {
    const inForce = contractInForce(contracts, now);
    if (!inForce) return [];
    return bookings.filter(
        (booking) =>
            inForce.effectiveFrom < booking.startedAt &&
            booking.startedAt <= now &&
            booking.currentPeriodEnd !== null &&
            (booking.canceledEffectiveAt === null || booking.canceledEffectiveAt > now) &&
            !inForce.lineItems.some(
                (item) =>
                    item.kind === 'bundle' && item.sourceVersionId === booking.bundleVersionId,
            ),
    );
}

/**
 * The ends of bookings a change recorded (`ends`) that no contract names
 * although they happened — the booking ended at that moment — after the
 * contract in force at `now` took effect: what a change whose contract could
 * not be written leaves behind. The rest of such a booking is credited under
 * the line a contract names it with, so the journal writes one.
 *
 * Only an end after that contract took effect. A contract written at or
 * after the end that still does not name it came from a freeze that does not
 * write those lines, and writing it again would write the same contract on
 * every call.
 */
export function endsNoContractNames(
    contracts: readonly ContractCharged[],
    bookings: readonly SubscriptionBundleRecord[],
    ends: readonly CoveredAddOnEnd[],
    now: Date,
): CoveredAddOnEnd[] {
    const inForce = contractInForce(contracts, now);
    if (!inForce) return [];
    return ends.filter(
        (end) =>
            inForce.effectiveFrom < end.endedAt &&
            end.endedAt <= now &&
            sameInstant(
                end.endedAt,
                bookings.find((booking) => booking.id === end.subscriptionBundleId)
                    ?.canceledEffectiveAt ?? null,
            ) &&
            !coveredAddOnLineOf(contracts, end.subscriptionBundleId, end.endedAt),
    );
}

// ── The plan ─────────────────────────────────────────────────────────────

/** A plan charge about to be written, and the period it is. */
interface DuePlanCharge {
    charge: NewSubscriberCharge;
    period: PlanPeriod;
    /** What the period costs less the rest of the one it opened inside, where it did. */
    setOff?: ProrationDto;
}

function derivePlanCharges(input: ChargeDerivationInput): DuePlanCharge[] {
    const { subscription, contracts } = input;
    if (subscription.status === 'TRIAL') return [];
    const readAt = input.readAt ?? input.now;
    if (contractNamingAnotherPlan(contracts, subscription, readAt)) return [];
    const window = windowOf(subscription.currentPeriodStart, subscription.currentPeriodEnd);
    if (!window) return [];
    const rhythm = rhythmOf(subscription.billingCycle);
    const isPlanLine = (item: ContractLineItemRecord) =>
        item.kind === 'plan' && item.billingCycle === rhythm;

    const retiredBy = retiredLines(input);
    const from = whereTheCountGoesOn(input, window);
    const periods = periodsToCharge({
        window,
        from,
        nextEnd: (start) =>
            advanceOneCycle(start, subscription.billingCycle, subscription.calendar),
        calendar: subscription.calendar,
        input,
        endsAt: subscription.endsAt,
    });
    // The rest is set off from the moment the new period opens, which a change
    // made late did periods before the window running now.
    const setOff = setOffOfAPeriodOpenedAt(input, accountBefore(from, input), from);
    const [first] = periods;
    const opened =
        setOff && first && sameInstant(first.start, from)
            ? newPeriodAfterChange(input, first, setOff, isPlanLine)
            : null;

    const priced = (opened ? periods.slice(1) : periods).flatMap((period) => {
        const found = lineFor(contractsPricing(input, period), period, isPlanLine, retiredBy);
        return found ? [{ period, ...found }] : [];
    });

    // A period is the subscription's first when it holds the subscription's
    // start or the moment its first contract took effect. Either alone misses
    // a path: a contract concluded during a trial takes effect before the
    // first paid window, and not every application records a start.
    const firstContract = earliest(contractsAsPriced(contracts));
    const opensSubscription = (period: ChargePeriod) =>
        holds(period, subscription.startedAt) ||
        holds(period, firstContract?.effectiveFrom ?? null);
    const missed = missedIn(input);
    const followingOn = priced.map(({ period, contract, line }) => {
        const charge = chargeOf(input, contract, line, {
            origin: opensSubscription(period) ? 'activation' : 'renewal',
            source: 'plan',
            sourceRef: subscription.id,
            period,
            amountNet: netSinceTheDate(missed, { contract, line, start: period.start }),
            bookedAt: period.start,
        });
        return { charge, period: { charge, rhythm } };
    });
    return [...(opened ?? []), ...followingOn];
}

// ── The plan change ──────────────────────────────────────────────────────

/**
 * What the account holds before `at`: what is written, and what an upgrade in
 * the same rhythm that took effect before `at` adds to a period this run
 * writes beside the window — so the rest of a period counts the price in
 * force just before a later change, as the preview counts it. A contract that
 * takes effect at `at` is the change itself, and adds nothing to the rest.
 */
function accountBefore(at: Date, input: ChargeDerivationInput): AccountEntry[] {
    const written = new Set(input.written.map(entryKeyOf));
    const differences = deriveUpgradeDifferences(
        input,
        writtenPlanPeriods(input.written, input.contracts, input.subscription.id),
    ).filter((charge) => charge.periodStart < at && !written.has(entryKeyOf(charge)));
    return [...input.written, ...differences];
}

/**
 * The new period a change opened inside a whole plan period already charged —
 * an upgrade into a longer rhythm (`SC-CHG-021`), or a return while the period
 * still ran: charged in full, less the unused rest of the period it replaces
 * at what that period still costs, and never below nothing (`SC-PRIC-109`,
 * `SC-PRIC-116`). The rest is set off once; the renewals after it run on from
 * its end.
 */
function newPeriodAfterChange(
    input: ChargeDerivationInput,
    opened: ChargePeriod,
    setOff: { replaced: LinePeriod; restCents: number },
    isPlanLine: (item: ContractLineItemRecord) => boolean,
): DuePlanCharge[] {
    const { subscription } = input;
    const contracts = contractsAsPriced(input.contracts);
    const found = lineFor(contracts, opened, isPlanLine, retiredLines(input));
    if (!found) return [];
    const { replaced, restCents } = setOff;
    const proration = computeNewPeriodCharge({
        periodStart: replaced.start,
        periodEnd: replaced.end,
        now: opened.start,
        currentPriceNet: replaced.charge.amountNet,
        targetPriceNet: netSinceTheDate(missedIn(input), { ...found, start: opened.start }),
        remainderNet: restCents / CENTS,
    });
    const charge = chargeOf(input, found.contract, found.line, {
        origin: 'planChange',
        source: 'plan',
        sourceRef: subscription.id,
        period: opened,
        amountNet: proration.prorataDeltaNet,
        bookedAt: opened.start,
    });
    const period = { charge, rhythm: rhythmOf(subscription.billingCycle) };
    return [{ charge, period, setOff: proration }];
}

/**
 * What an immediate upgrade in the same rhythm adds: for each contract that
 * takes effect inside a whole plan period and names a dearer plan line in that
 * period's rhythm than the one before it, the difference for what is left of
 * the period (`SC-CHG-020`). A contract written again at the same price — an
 * add-on booked, a code recorded — adds nothing, and nothing is ever given
 * back (`SC-PRIC-109`).
 */
function deriveUpgradeDifferences(
    input: ChargeDerivationInput,
    periods: readonly PlanPeriod[],
): NewSubscriberCharge[] {
    const { subscription } = input;
    const contracts = contractsAsPriced(input.contracts);
    const missed = missedIn(input);
    const charges: NewSubscriberCharge[] = [];
    const windows = periods.map(({ charge }) => ({
        start: charge.periodStart,
        end: charge.periodEnd,
    }));
    for (const { charge: period, rhythm } of periods) {
        // One a change or a return replaced is the subscription's own only to
        // there: what is left of the period after that is the new one's.
        const replacedFrom = endOfPlanPeriod(
            { start: period.periodStart, end: period.periodEnd },
            windows,
        );
        const isPlanLine = (item: ContractLineItemRecord) =>
            item.kind === 'plan' && item.billingCycle === rhythm;
        for (const contract of contracts) {
            const at = contract.effectiveFrom;
            if (contract.status === 'scheduled' || neverInForce(contract)) continue;
            if (!(period.periodStart < at && at < replacedFrom)) continue;
            if (!isChargeable({ start: at, end: period.periodEnd }, input, subscription.endsAt)) {
                continue;
            }
            const line = contract.lineItems.find(isPlanLine);
            const before = contractInForce(contracts, new Date(at.getTime() - 1));
            const lineBefore = before?.lineItems.find(isPlanLine);
            // A retirement's move, or the switch it offers, is not an upgrade
            // the subscriber chose: the date they were told, and the price held
            // until then, say what it costs (`SC-PRIC-156`, `SC-PRIC-063`).
            if (!line || !before || !lineBefore || isRetirementLine(line)) continue;
            const difference = computeProration({
                periodStart: period.periodStart,
                periodEnd: period.periodEnd,
                now: at,
                currentPriceNet: netLeftBehind(
                    missed,
                    { contract: before, line: lineBefore, start: period.periodStart },
                    { line, at },
                ),
                targetPriceNet: line.priceNet,
            }).prorataDeltaNet;
            if (difference <= 0) continue;
            charges.push(
                chargeOf(input, contract, line, {
                    origin: 'planChange',
                    source: 'plan',
                    sourceRef: subscription.id,
                    period: { start: at, end: period.periodEnd },
                    amountNet: difference,
                    bookedAt: at,
                }),
            );
        }
    }
    return charges;
}

/**
 * Where the account begins: the first plan period it charged, or — before it
 * charged one — the plan's current window. Null in a trial with nothing
 * charged, or without a window: then nothing is charged at all.
 */
function accountStart(input: ChargeDerivationInput): Date | null {
    const { subscription } = input;
    const firstCharged = firstPlanPeriodStart(input.written, subscription.id);
    if (firstCharged) return firstCharged;
    if (subscription.status === 'TRIAL') return null;
    return windowOf(subscription.currentPeriodStart, subscription.currentPeriodEnd)?.start ?? null;
}

// ── The add-ons ──────────────────────────────────────────────────────────

function deriveBundleCharges(
    input: ChargeDerivationInput,
    accountBegins: Date | null,
    planAt: (at: Date) => PlanCycles,
    discounts: readonly RunningDiscount[],
): NewSubscriberCharge[] {
    if (!accountBegins) return [];
    const { subscription } = input;
    const contracts = contractsAsPriced(input.contracts);
    const missed = missedIn(input);
    const charges: NewSubscriberCharge[] = [];
    for (const booking of input.bookings) {
        const window = windowOf(booking.currentPeriodStart, booking.currentPeriodEnd);
        if (!window) continue;
        const endsAt = earlierOf(cancellationLandsAt(booking), subscription.endsAt);
        const lastEnd = lastBookingPeriodEnd(input.written, booking.id);
        // A booking carries its start, so its periods are rebuilt from there —
        // but not from before the account begins: a booking made in a trial
        // runs from the first period the plan is charged for.
        const chainStart = laterOf(booking.startedAt, accountBegins);
        // A booking that moves runs on the version it leaves until the moment
        // and on the version it moves to from then, and its row names only the
        // one it is on now: each period is priced from the line of the version
        // it ran on, and one from the moment waits for the contract the move
        // writes. A retirement moves it at its date (`SC-BUN-109`), as a
        // plan's does (`SC-PRIC-156`), and a switch taken for the end of its
        // term at that end (`SC-BUN-110`).
        //
        // Not where the booking has ended still on the version it was to
        // leave. Nothing moves a booking that has ended, and the source of a
        // contract hands no line for one, so nothing it waited for comes: its
        // periods from the moment are the version it ran on.
        const movesNoMore =
            endsNext(booking, input) || bookingOverBy(booking, subscription.endsAt, input.now);
        const leaves = [
            ...(input.retiredAddOns ?? [])
                .filter((retirement) => retirement.subscriptionBundleId === booking.id)
                .map(leftByRetirement),
            ...switchesOf(booking, contracts),
        ]
            .filter((leave) => !(movesNoMore && leave.bundleVersionId === booking.bundleVersionId))
            // A version is left once: by the first of them, whatever was to
            // take the booking off it later.
            .sort((a, b) => a.from.getTime() - b.from.getTime());
        const versions = new Set([
            booking.bundleVersionId,
            ...leaves.flatMap((leave) => [leave.bundleVersionId, leave.replacementBundleVersionId]),
        ]);
        const retiredBy: LeftBy = (line, period) =>
            leaves.find(
                (leave) =>
                    leave.bundleVersionId === line.sourceVersionId && leave.from <= period.start,
            ) ?? null;
        const isOfTheBooking = (item: ContractLineItemRecord) =>
            item.kind === 'bundle' &&
            item.sourceVersionId !== null &&
            versions.has(item.sourceVersionId);
        // Each period runs in the rhythm agreed as it begins and to the next
        // day the plan was billed on then. A booking runs without a gap, so
        // the one before its window ends where the window begins.
        const nextEnd = (start: Date) => {
            const agreed = contractInForce(contracts, start)?.lineItems.find(isOfTheBooking);
            const cycle = agreed
                ? cycleOf(agreed.billingCycle)
                : (booking.billingCycle ?? subscription.billingCycle);
            const end = bundleNextPeriodEnd(start, cycle, planAt(start));
            return end > window.start ? window.start : end;
        };
        // A row can lag behind the account: a change charged the booking up to
        // the day the plan was billed on, and the row was not moved on with it
        // (`moveBookings`). Rolled by the plan's new day, its window then begins
        // before that charge ends, and only the rest of it is still to charge.
        const from = lastEnd ?? chainStart;
        const beginsInTheWindow = holds(window, from);
        const periods = periodsToCharge({
            window: beginsInTheWindow ? { start: from, end: window.end } : window,
            from,
            nextEnd,
            calendar: subscription.calendar,
            input,
            endsAt,
        });
        const pricedPeriods: ChargePeriod[] = [];
        for (const period of periods) {
            const isFirst = !lastEnd && sameInstant(period.start, chainStart);
            const priced = lineOfABookingsPeriod(input, period, isOfTheBooking, {
                retiredBy,
                leaves,
                bookedAt: isFirst ? booking.startedAt : null,
            });
            if (!priced) continue;
            const { contract, line } =
                lineOfTheRhythmItWasCutIn(contracts, period, isOfTheBooking, {
                    line: priced.line,
                    planAt,
                }) ?? priced;
            // Every period is charged for its share of the whole cycle it
            // ends, which is all of it except for a short one: the first, and
            // one up to a day the plan moved to — the same arithmetic the
            // preview quoted (`SC-BUN-003`, `SC-BUN-104`, `SC-PRIC-002`).
            const shareOf = (wholeNet: number) =>
                shareOfWholeCycle(
                    wholeNet,
                    period,
                    cycleOf(line.billingCycle),
                    planAt(period.start),
                );
            const charge = chargeOf(input, contract, line, {
                origin: isFirst ? 'bundleBooking' : 'renewal',
                source: 'bundle',
                sourceRef: booking.id,
                period,
                amountNet: shareOf(
                    netSinceTheDate(
                        // The first period of a booking made since costs what it showed.
                        missed.filter(({ from }) => !isFirst || booking.startedAt < from),
                        { contract: priced.contract, line, start: period.start },
                    ),
                ),
                bookedAt: period.start,
            });
            charges.push(charge);
            charges.push(
                ...discountsOffAddOn(input, discounts, {
                    booking,
                    charge,
                    line,
                    planKey: planKeyOf(contract),
                    shareOf,
                    charges: [...input.written, ...charges],
                }),
            );
            pricedPeriods.push(period);
        }
        charges.push(
            ...switchDifferences(input, booking, {
                periods: [...wholeBundlePeriods(input.written, booking.id), ...pricedPeriods],
                planAt,
                endsAt,
            }),
        );
    }
    return charges;
}

/** Whether `booking` ends right after the moment the account is derived up to. */
function endsNext({ id }: { id: string }, { endingNext = [] }: ChargeDerivationInput): boolean {
    return endingNext.includes(id) || endingNext.includes(null);
}

/** A charge of a booking's period, and what a discount beside it is worked out from. */
interface AddOnCharged {
    readonly booking: SubscriptionBundleRecord;
    readonly charge: NewSubscriberCharge;
    /** The contract line that priced it. */
    readonly line: ContractLineItemRecord;
    /** The plan that contract is for. */
    readonly planKey: string | null;
    /** What the period has of an amount named for a whole one, as its charge has of the price. */
    readonly shareOf: (wholeNet: number) => number;
    /** The account's charges up to this one, which say what add-on a booking was booked as. */
    readonly charges: readonly AccountEntry[];
}

/**
 * What comes off a booking's charge, written beside it for its period: first
 * the promotions on its add-on, then the price a switch holds, all of them
 * together no more than the charge (`SC-PRIC-138`, `SC-BUN-096`, `SC-BUN-116`).
 */
function discountsOffAddOn(
    input: ChargeDerivationInput,
    discounts: readonly RunningDiscount[],
    addOn: AddOnCharged,
): NewSubscriberCharge[] {
    const { booking, charge } = addOn;
    const promoted = discounts.map((discount) => ({
        contract: discount.contract,
        line: discount.line,
        sourceRef: addOnPromotionRefOf(discount.bookedKey, booking.id),
        amountNet: promotionOffAddOn(input, discount, addOn),
    }));
    const held = discountsWhereAgreed(input.contracts).map((agreed) => ({
        contract: agreed.contract,
        line: agreed.line,
        sourceRef: addOnHoldOf(agreed.line)?.ownKey ?? agreed.bookedKey,
        amountNet: addOn.shareOf(priceHeldOffAddOn(agreed, addOn)),
    }));
    let left = toCents(charge.amountNet);
    return [...promoted, ...held].flatMap(({ contract, line, sourceRef, amountNet }) => {
        const cents = Math.min(toCents(amountNet), left);
        if (cents <= 0) return [];
        left -= cents;
        return [
            chargeOf(input, contract, line, {
                origin: charge.origin,
                source: 'discount',
                sourceRef,
                period: { start: charge.periodStart, end: charge.periodEnd },
                amountNet: -cents / CENTS,
                bookedAt: charge.bookedAt,
            }),
        ];
    });
}

/**
 * What a switch to a dearer replacement holds of its price until the date: the
 * difference comes off each period of the booking that switched, on the
 * replacement, that starts before it, in the rhythm it was agreed in, wherever
 * the contract pricing the period was written (`SC-BUN-096`). What the switch of
 * the plan holds comes off only beside the replacement (`SC-BUN-116`): beside
 * another plan the period is priced as the add-on costs there.
 */
function priceHeldOffAddOn(
    { line: agreed, onPlan }: AgreedDiscount,
    { booking, charge, line, planKey }: AddOnCharged,
): number {
    // What the line says, less a price an earlier line of the agreement holds.
    const hold = onPlan && addOnHoldOf({ ...agreed, ...onPlan });
    if (
        !hold ||
        hold.subscriptionBundleId !== booking.id ||
        hold.bundleVersionId !== line.sourceVersionId ||
        agreed.billingCycle !== line.billingCycle ||
        (hold.besidePlan !== null && hold.besidePlan !== planKey) ||
        charge.periodStart >= hold.until
    ) {
        return 0;
    }
    return hold.amountNet;
}

/**
 * What the promotions of `discount` on the add-on take off the charge: for the
 * months they were agreed for, counted from the first plan period the agreement
 * applies to, and one that states no duration in the periods of the add-on that
 * start within that plan period. An add-on nobody has booked is charged nothing
 * and takes nothing; booked later, it takes what is left of its promotion.
 *
 * It follows the rhythm of the add-on and not the plan's: an add-on that keeps
 * its months beside a year of the plan keeps its promotion in each. The first
 * charge of the add-on in the other rhythm takes what is left, whole, and
 * nothing is taken off it after that (`SC-PRIC-132`).
 */
function promotionOffAddOn(
    input: ChargeDerivationInput,
    discount: RunningDiscount,
    addOn: AddOnCharged,
): number {
    const { first, calendar, cycle, endsAt } = discount;
    const { line, shareOf } = addOn;
    const start = addOn.charge.periodStart;
    if (start < first || (endsAt && start >= endsAt)) return 0;
    const parts = discount.onAddOns.filter(({ key }) => isAddOn(key, addOn.booking, input, addOn));
    if (parts.length === 0 || isTakenWithThePlan(input, discount, start)) return 0;

    const isOfItsRhythm = line.billingCycle === discount.line.billingCycle;
    const cents = parts.map(({ key, part }) => {
        if (isRestTakenBefore(key, discount, input, addOn)) return 0;
        if (!isOfItsRhythm) {
            const price = priceBeforeTheChange(key, discount, input, addOn);
            return toCents(discountLeftAt(part, first, start, cycle, calendar, price));
        }
        return toCents(shareOf(discountInAddOnPeriod(part, first, start, cycle, calendar)));
    });
    return cents.reduce((sum, one) => sum + one, 0) / CENTS;
}

/**
 * Whether `booking` is one of the add-on `key`. One moved to a replacement is
 * the same booking, though its row names a version no line of the add-on does:
 * what it was charged says what it was booked as.
 */
function isAddOn(
    key: string,
    booking: Pick<SubscriptionBundleRecord, 'id' | 'bundleVersionId'>,
    { contracts }: ChargeDerivationInput,
    { charges }: Pick<AddOnCharged, 'charges'>,
): boolean {
    const lines = contracts
        .flatMap(({ lineItems }) => lineItems)
        .filter((item) => item.kind === 'bundle' && item.sourceKey === key);
    return (
        lines.some((line) => line.sourceVersionId === booking.bundleVersionId) ||
        charges.some(
            (charge) =>
                charge.sourceRef === booking.id &&
                lines.some((line) => line.id === charge.contractLineItemId),
        )
    );
}

/** Whether `charge` is one of `booking`'s periods. */
function isPeriodOf({ id }: { id: string }, { sourceRef, origin }: AccountEntry): boolean {
    return sourceRef === id && PERIOD_ORIGINS.includes(origin);
}

/**
 * Whether the add-on `key` was charged in the other rhythm already, whichever
 * booking of it that was: the rest came off that charge, and a later return to
 * the discount's rhythm does not bring it back.
 */
function isRestTakenBefore(
    key: string,
    discount: RunningDiscount,
    input: ChargeDerivationInput,
    addOn: AddOnCharged,
): boolean {
    const bookings = input.bookings.filter((booking) => isAddOn(key, booking, input, addOn));
    const isOfItsRhythm = addOn.line.billingCycle === discount.line.billingCycle;
    return addOn.charges.some((charge) => {
        if (charge === addOn.charge) return false;
        if (isOfItsRhythm && charge.periodStart >= addOn.charge.periodStart) return false;
        return (
            bookings.some((booking) => isPeriodOf(booking, charge)) &&
            isInTheOtherRhythm(charge, discount, input.contracts)
        );
    });
}

/**
 * What a period of the discount's rhythm cost of the add-on `key`: as its
 * booking was charged last, or as the agreement names it where it never was.
 * No limit where neither says.
 */
function priceBeforeTheChange(
    key: string,
    { line: agreed, contract }: RunningDiscount,
    { contracts }: ChargeDerivationInput,
    { booking, charges }: AddOnCharged,
): number {
    const charged = charges
        .filter((charge) => isPeriodOf(booking, charge))
        .map((charge) => lineById(contracts, charge.contractLineItemId));
    const named = linesFrom(contract, contracts).filter(
        (item) => item.kind === 'bundle' && item.sourceKey === key,
    );
    const inItsRhythm = [...charged.reverse(), ...named].find(
        (one) => one?.billingCycle === agreed.billingCycle,
    );
    return inItsRhythm?.priceNet ?? Infinity;
}

/**
 * Whether the account holds `discount` with its promotions on add-ons in one
 * entry on the plan, for the plan period `at` falls in or as the rest of it all
 * at the plan's change of rhythm: where the entry takes more off the plan than
 * its part on the plan does. Such an entry has given the add-on its promotion
 * already.
 */
function isTakenWithThePlan(
    input: ChargeDerivationInput,
    discount: RunningDiscount,
    at: Date,
): boolean {
    const { line, bookedKey, rhythmChangedAt } = discount;
    const plan = { source: 'plan', sourceRef: input.subscription.id } as const;
    return input.written.some((entry) => {
        const { source, correction, sourceRef, origin, periodStart, periodEnd } = entry;
        if (source !== 'discount' || correction !== null || sourceRef !== bookedKey) {
            return false;
        }
        // An agreement that ended in this period may have booked one under the same key.
        if (entry.contractLineItemId !== line.id) return false;
        const isTheRest = sameInstant(periodStart, rhythmChangedAt);
        if (at < periodStart || (at >= periodEnd && !isTheRest)) return false;
        const leftForIt = input.written
            .filter(
                (one) =>
                    one !== entry &&
                    one.origin === origin &&
                    sameInstant(one.periodStart, periodStart),
            )
            .reduce((cents, one) => {
                if (one.source === 'plan') return cents + toCents(one.amountNet);
                const agreed = lineById(input.contracts, one.contractLineItemId);
                if (one.source !== 'discount' || !agreed || withdrawalReductionOf(agreed)) {
                    return cents;
                }
                return comesOff(one, agreed, plan, input.written)
                    ? cents + toCents(one.amountNet)
                    : cents;
            }, 0);
        const part = toCents(discountOffPlan(discount, periodStart));
        return -toCents(entry.amountNet) > Math.min(part, Math.max(0, leftForIt));
    });
}

/**
 * A booking leaving one add-on version for another from a moment: a
 * retirement's move, or a switch to a newer version the subscriber took. It is
 * also what a period starting from that moment waits for: the line the move's
 * contract marks.
 */
interface BookingLeaves extends AwaitedLine {
    /** The version it leaves. */
    readonly bundleVersionId: string;
    /** The version it continues on. */
    readonly replacementBundleVersionId: string;
    readonly from: Date;
}

function leftByRetirement(retirement: RetiredBundleVersion): BookingLeaves {
    return {
        bundleVersionId: retirement.bundleVersionId,
        replacementBundleVersionId: retirement.replacementBundleVersionId,
        from: retirement.from,
        marks: (line) => isWrittenBy(line, retirement.retirementId),
    };
}

/**
 * The switches the booking took to newer versions of its add-on: each one a
 * contract recorded, read off the line it marks, and the one scheduled on the
 * booking that no contract has recorded yet (`SC-BUN-107`).
 */
function switchesOf(
    booking: SubscriptionBundleRecord,
    contracts: readonly ContractCharged[],
): BookingLeaves[] {
    const switches = new Map<string, BookingLeaves>();
    const add = (from: string, to: string, at: Date) => {
        const key = `${from}>${to}@${at.toISOString()}`;
        if (switches.has(key)) return;
        switches.set(key, {
            bundleVersionId: from,
            replacementBundleVersionId: to,
            from: at,
            marks: (line) => isSwitchedTo(line, booking.id, to, at),
        });
    };
    for (const contract of contracts) {
        for (const line of contract.lineItems) {
            const mark = switchMarkOf(line);
            if (mark?.subscriptionBundleId === booking.id && line.sourceVersionId !== null) {
                add(mark.fromBundleVersionId, line.sourceVersionId, mark.effectiveAt);
            }
        }
    }
    const scheduled = booking.pendingBundleVersionId;
    const at = booking.pendingVersionEffectiveAt;
    // A booking already on it has been switched, and its contract says so.
    if (scheduled && at && scheduled !== booking.bundleVersionId) {
        add(booking.bundleVersionId, scheduled, at);
    }
    return [...switches.values()];
}

/**
 * What a booking's switch to a dearer version adds: the difference between
 * the line its contract marks and the booking's line in force just before it,
 * for the rest of the period the switch falls in (`SC-BUN-107`) — and nothing
 * where the new line is not dearer, since nothing is paid back
 * (`SC-PRIC-109`). A switch at the start of a period adds nothing: that period
 * is priced from the new line whole. Where the early switch of the plan holds the
 * price of the add-on and what it holds moved along, the difference is the one
 * between the prices held, as the whole periods beside it cost (`SC-BUN-116`).
 */
function switchDifferences(
    input: ChargeDerivationInput,
    booking: SubscriptionBundleRecord,
    chain: {
        /** The booking's whole periods, written and due. */
        periods: readonly ChargePeriod[];
        /** The cycles of the plan a period of the booking is cut by, from its start. */
        planAt: (start: Date) => PlanCycles;
        endsAt: Date | null;
    },
): NewSubscriberCharge[] {
    const charges: NewSubscriberCharge[] = [];
    const missed = missedIn(input);
    const seen = new Set<number>();
    const priced = contractsAsPriced(input.contracts);
    for (const contract of [...priced].sort(byEffectiveFrom)) {
        if (contract.status === 'scheduled') continue;
        for (const line of contract.lineItems) {
            const mark = switchMarkOf(line);
            if (mark?.subscriptionBundleId !== booking.id) continue;
            const at = mark.effectiveAt;
            // Recorded once, by the earliest contract that marks it.
            if (seen.has(at.getTime())) continue;
            seen.add(at.getTime());
            const period = chain.periods.find((one) => one.start < at && at < one.end);
            if (!period || !isChargeable({ start: at, end: period.end }, input, chain.endsAt)) {
                continue;
            }
            const namedBefore = (contracts: readonly ContractCharged[]) => {
                const inForce = contractInForce(contracts, new Date(at.getTime() - 1));
                const left = inForce?.lineItems.find(
                    (item) =>
                        item.kind === 'bundle' && item.sourceVersionId === mark.fromBundleVersionId,
                );
                return inForce && left ? { contract: inForce, line: left } : null;
            };
            // A contract that prices from before the switch, and was written
            // after it, names only the version switched to.
            const before = namedBefore(priced) ?? namedBefore(input.contracts);
            if (!before || before.line.billingCycle !== line.billingCycle) continue;
            const cycle = cycleOf(line.billingCycle);
            const pricePaid = (one: PricedInAContract, agreements: readonly ContractCharged[]) =>
                mark.holdMovesAlong
                    ? priceLessTheHold(one, agreements, booking.id, at)
                    : netSinceTheDate(missed, { ...one, start: period.start });
            const difference = computeProration({
                periodStart: wholeCycleStart(period, cycle, chain.planAt(period.start)),
                periodEnd: period.end,
                now: at,
                currentPriceNet: pricePaid(
                    before,
                    // One the switch of the plan wrote later held nothing yet.
                    input.contracts.filter(({ effectiveFrom }) => effectiveFrom <= at),
                ),
                targetPriceNet: pricePaid({ contract, line }, input.contracts),
            }).prorataDeltaNet;
            if (difference <= 0) continue;
            charges.push(
                chargeOf(input, contract, line, {
                    origin: 'bundleChange',
                    source: 'bundle',
                    sourceRef: booking.id,
                    period: { start: at, end: period.end },
                    amountNet: difference,
                    bookedAt: at,
                }),
            );
        }
    }
    return charges;
}

/** A contract, and the line of it that prices an add-on. */
interface PricedInAContract {
    readonly contract: ContractCharged;
    readonly line: ContractLineItemRecord;
}

/**
 * What the add-on `line` prices costs `bookingId` for a period that runs at
 * `at`, less what the early switch of the plan holds of it beside the plan of
 * `contract` (`SC-BUN-116`). Each of `agreements` is asked: one written once no
 * further period begins before the date names the price held no more, which
 * still runs.
 */
function priceLessTheHold(
    { contract, line }: PricedInAContract,
    agreements: readonly ContractCharged[],
    bookingId: string,
    at: Date,
): number {
    const planKey = planKeyOf(contract);
    const agreedLines = agreements
        .filter((agreement) => !neverInForce(agreement))
        .flatMap(({ lineItems }) => lineItems);
    for (const agreed of agreedLines) {
        const hold = addOnHoldOf(agreed);
        if (
            hold?.subscriptionBundleId === bookingId &&
            hold.bundleVersionId === line.sourceVersionId &&
            hold.besidePlan !== null &&
            hold.besidePlan === planKey &&
            agreed.billingCycle === line.billingCycle &&
            at < hold.until
        ) {
            return sumToCents(line.priceNet, -hold.amountNet);
        }
    }
    return line.priceNet;
}

/** The whole periods the journal holds for a booking: its first one, and each renewal. */
function wholeBundlePeriods(
    written: readonly SubscriberChargeRecord[],
    subscriptionBundleId: string,
): ChargePeriod[] {
    return written
        .filter(
            (charge) =>
                charge.source === 'bundle' &&
                charge.sourceRef === subscriptionBundleId &&
                (charge.origin === 'bundleBooking' || charge.origin === 'renewal'),
        )
        .map((charge) => ({ start: charge.periodStart, end: charge.periodEnd }));
}

/** The switch a booking's add-on line was written for, or null for any other line. */
function switchMarkOf(line: ContractLineItemRecord): {
    subscriptionBundleId: string;
    fromBundleVersionId: string;
    effectiveAt: Date;
    /** Whether the price held for the version left moved along (`markedForAddOnSwitch`). */
    holdMovesAlong: boolean;
} | null {
    if (line.kind !== 'bundle' || !isRecord(line.metadata)) return null;
    const mark = line.metadata.addOnSwitch;
    if (
        !isRecord(mark) ||
        typeof mark.subscriptionBundleId !== 'string' ||
        typeof mark.fromBundleVersionId !== 'string' ||
        typeof mark.effectiveAt !== 'string'
    ) {
        return null;
    }
    const effectiveAt = new Date(mark.effectiveAt);
    if (Number.isNaN(effectiveAt.getTime())) return null;
    return {
        subscriptionBundleId: mark.subscriptionBundleId,
        fromBundleVersionId: mark.fromBundleVersionId,
        effectiveAt,
        holdMovesAlong: mark.holdMovesAlong === true,
    };
}

/** Whether `line` is the one a switch of the booking to `to` at `at` marks. */
function isSwitchedTo(
    line: ContractLineItemRecord,
    subscriptionBundleId: string,
    to: string,
    at: Date,
): boolean {
    const mark = switchMarkOf(line);
    return (
        mark !== null &&
        line.sourceVersionId === to &&
        mark.subscriptionBundleId === subscriptionBundleId &&
        mark.effectiveAt.getTime() === at.getTime()
    );
}

// ── The discount ─────────────────────────────────────────────────────────

/**
 * The plan periods a discount counts from: those charged, or — where the plan
 * waits for its contract (`contractNamingAnotherPlan`) and its add-ons do
 * not — the window it will be charged for.
 */
function periodsToDiscount(
    input: ChargeDerivationInput,
    charged: readonly PlanPeriod[],
): readonly PlanPeriod[] {
    const { subscription } = input;
    const window = windowOf(subscription.currentPeriodStart, subscription.currentPeriodEnd);
    if (charged.length > 0 || subscription.status === 'TRIAL' || !window) return charged;
    const rhythm = rhythmOf(subscription.billingCycle);
    const priced = lineFor(
        contractsAsPriced(input.contracts),
        window,
        (item) => item.kind === 'plan' && item.billingCycle === rhythm,
    );
    if (!priced) return [];
    const charge = {
        contractId: priced.contract.id,
        periodStart: window.start,
        periodEnd: window.end,
    };
    return [{ charge, rhythm }];
}

/**
 * What was agreed to be taken off the plan, charged beside each plan period it
 * applies to. What was agreed to be taken off an add-on is charged beside the
 * add-on (`discountsOffAddOn`).
 *
 * Which periods that is follows from the snapshot on the line: a promo code
 * for its duration — once, a number of months, or a number of billing cycles —
 * an `intro` or `freeMonths` promotion for its months, and a `percent` or
 * `amount` promotion, which states no duration, for the first period only.
 *
 * All discounts together take no more off a period than the plan charged there
 * costs, whichever plan that is by then, and no more than a rest set off left
 * of it (`SC-PRIC-116`): an invoice asks nothing rather than less than nothing.
 */
function deriveDiscountCharges(
    input: ChargeDerivationInput,
    due: readonly DuePlanCharge[],
    discounts: readonly RunningDiscount[],
): NewSubscriberCharge[] {
    const charges: NewSubscriberCharge[] = [];
    // What a plan charge asks, in cents, less the discounts taken off it so far.
    const leftOf = new Map(due.map(({ charge }) => [charge, toCents(charge.amountNet)]));
    for (const discount of discounts) {
        const { contract, line: agreed, bookedKey, endsAt } = discount;
        // A price held by a retirement's switch is held on the version
        // switched to: a period priced on any other has no part of it.
        const heldOn = discountSnapshotsOf(agreed)?.priceHold?.planVersionId ?? null;
        const isHeldOn = (charge: Pick<NewSubscriberCharge, 'contractLineItemId'>) =>
            heldOn === null ||
            lineById(input.contracts, charge.contractLineItemId)?.sourceVersionId === heldOn;
        for (const { charge: planCharge } of due) {
            // A period begun once the agreement has ended is another's, even
            // where it falls on this one's days.
            if (endsAt && planCharge.periodStart >= endsAt) continue;
            if (!isHeldOn(planCharge)) continue;
            const { periodStart: start, periodEnd: end } = planCharge;
            const left = leftOf.get(planCharge) ?? 0;
            const cents = Math.min(toCents(discountOffPlan(discount, start)), left);
            if (cents <= 0) continue;
            leftOf.set(planCharge, left - cents);
            charges.push(
                chargeOf(input, contract, agreed, {
                    origin: planCharge.origin,
                    source: 'discount',
                    sourceRef: bookedKey,
                    period: { start, end },
                    amountNet: -cents / CENTS,
                    bookedAt: planCharge.bookedAt,
                }),
            );
        }
    }
    return charges;
}

// ── Periods ──────────────────────────────────────────────────────────────

/**
 * The periods of one source still to charge: from `from` — where the journal
 * left off, or where the source's chain begins — up to and including the
 * window it is in now, each to where `nextEnd` says one from its start ends.
 * None that starts after `now`, or at or after `endsAt`, and none nobody agreed
 * to pay for (`isAgreedToIn`).
 *
 * A window a renewal skipped ahead of is walked period by period. A walk that
 * does not land on the window's start — the window was opened afresh, as a
 * plan change into a longer rhythm does — stops short rather than inventing a
 * period of a length nobody agreed to. Landing on the window's day is landing
 * on it: where the clocks skip the hour of a boundary, the walk goes on from
 * the later hour shown there, and the window may keep the earlier one.
 */
function periodsToCharge(args: {
    window: ChargePeriod;
    from: Date;
    nextEnd: (start: Date) => Date;
    calendar: BillingCalendar;
    input: ChargeDerivationInput;
    endsAt: Date | null;
}): ChargePeriod[] {
    const { window, from, nextEnd, calendar, input, endsAt } = args;
    const isSameDay = (a: Date, b: Date) =>
        dayInZone(a, calendar.timeZone) === dayInZone(b, calendar.timeZone);
    const periods: ChargePeriod[] = [];
    let start = from;
    for (let step = 0; step < MAX_CYCLES && start < window.start; step++) {
        const next = nextEnd(start);
        const lands = next > window.start && isSameDay(next, window.start);
        const end = lands ? window.start : next;
        if (end > window.start) break;
        periods.push({ start, end });
        start = end;
    }
    if (from <= window.start) periods.push(window);
    return periods.filter(
        (period) => isChargeable(period, input, endsAt) && isAgreedToIn(input.contracts, period),
    );
}

function isChargeable(
    period: ChargePeriod,
    input: ChargeDerivationInput,
    endsAt: Date | null,
): boolean {
    return (
        period.start < period.end && period.start <= input.now && (!endsAt || period.start < endsAt)
    );
}

/**
 * The plan period charged last, up to where it stopped being the subscription's
 * own (`endOfPlanPeriod`): a period a change replaced the rest of ends where the
 * change opened its own.
 */
function lastPlanPeriod(input: ChargeDerivationInput): ChargePeriod | null {
    const periods = planPeriods(input, input.written, new Set());
    return periods.reduce<ChargePeriod | null>((last, period) => {
        const end = endOfPlanPeriod(period, periods);
        return !last || end > last.end ? { start: period.start, end } : last;
    }, null);
}

/**
 * Where the plan's periods not charged yet begin: at `window` where none was
 * charged, and else where the last charged one ends, unless a contract says
 * that the periods leading to `window` are counted from where it begins to
 * price.
 *
 * - Inside the last charged period: a change made late opened its first period
 *   there, periods before the window running now. A pause since then breaks the
 *   count: the window is the return's, whichever day it opened on. `window`
 *   itself may open there too, by an upgrade into a longer rhythm or a return.
 * - After it, where no contract was in force at some moment up to `window`: the
 *   tenant came back after a pause, and nothing is owed for the pause. Nor is
 *   anything of a period that ran into it from the last charged one on: one
 *   that is owed for the time before is charged before the next contract is
 *   concluded or a window of its own opened (`recordChargesBefore`), whether the
 *   subscription ended or only its contract did, and an end at once owes none.
 *
 * How near a boundary comes to the end of the last period says neither: a
 * return may open its window on any day, and the periods counted back from it
 * reach into the days before the end.
 */
function whereTheCountGoesOn(input: ChargeDerivationInput, window: ChargePeriod): Date {
    const last = lastPlanPeriod(input);
    if (!last) return window.start;
    if (window.start <= last.start) return last.end;
    const contracts = contractsAsPriced(input.contracts);
    const { billingCycle, calendar } = input.subscription;
    const rhythm = rhythmOf(billingCycle);
    const isInTheRhythm = (item: ContractLineItemRecord) =>
        item.kind === 'plan' && item.billingCycle === rhythm;
    const starts = [...contracts]
        .sort(byEffectiveFrom)
        .filter(({ status, lineItems }) => status !== 'scheduled' && lineItems.some(isInTheRhythm))
        .filter((contract) => !neverInForce(contract))
        .map(({ effectiveFrom }) => effectiveFrom)
        .filter((start) => last.start < start && start <= window.start);
    // A contract written within a period begins none: counted from there, the
    // day the subscription is billed on would cut its first period short.
    const leadsToTheWindow = (start: Date) =>
        isOnABillingDay(start, calendar) &&
        sameInstant(
            periodRunningAt(start, billingCycle, window.start, calendar).start,
            window.start,
        );
    const inside = starts.find(
        (start) =>
            start <= last.end &&
            leadsToTheWindow(start) &&
            inForceThroughout(contracts, start, window.start),
    );
    if (inside) return inside;
    if (window.start <= last.end) return window.start;
    if (inForceThroughout(contracts, last.end, window.start)) return last.end;
    const next = starts.find(
        (start) => start > last.end && inForceThroughout(contracts, start, window.start),
    );
    return next && leadsToTheWindow(next) ? next : last.end;
}

/**
 * Whether `at` lies on the day `calendar` bills on, or on the last of a month
 * too short for it. Days are compared rather than moments: a cycle on and back
 * again ends at another hour where the clocks change on it.
 */
function isOnABillingDay(at: Date, { anchorDay, timeZone }: BillingCalendar): boolean {
    if (anchorDay === null) return true;
    const billedOn = monthsAfterInZone(at, 0, anchorDay, timeZone);
    return dayInZone(billedOn, timeZone) === dayInZone(at, timeZone);
}

/** Whether a contract was in force at every moment from `from` up to `to`. */
function inForceThroughout(contracts: readonly ContractCharged[], from: Date, to: Date): boolean {
    let at = from;
    while (at < to) {
        const inForce = contractInForce(contracts, at);
        if (!inForce) return false;
        if (inForce.effectiveUntil === null) return true;
        at = inForce.effectiveUntil;
    }
    return true;
}

/** The end of the latest whole period charged for one booking. */
function lastBookingPeriodEnd(
    written: readonly SubscriberChargeRecord[],
    subscriptionBundleId: string,
): Date | null {
    let last: Date | null = null;
    for (const charge of written) {
        if (charge.source !== 'bundle' || charge.sourceRef !== subscriptionBundleId) continue;
        if (!PERIOD_ORIGINS.includes(charge.origin)) continue;
        if (!last || charge.periodEnd > last) last = charge.periodEnd;
    }
    return last;
}

/** The start of the earliest whole plan period the journal holds. */
function firstPlanPeriodStart(
    written: readonly SubscriberChargeRecord[],
    subscriptionId: string,
): Date | null {
    let first: Date | null = null;
    for (const charge of written) {
        if (charge.source !== 'plan' || charge.sourceRef !== subscriptionId) continue;
        if (!PERIOD_ORIGINS.includes(charge.origin)) continue;
        if (!first || charge.periodStart < first) first = charge.periodStart;
    }
    return first;
}

// ── Contracts ────────────────────────────────────────────────────────────

/**
 * The line a period is priced from: in the contract in force when the period
 * starts, or — where that contract does not name it — in the first contract
 * that takes effect within the period and does.
 *
 * The second case is the ordinary one at the start of something: a window is
 * opened and the contract for it is written a moment later, and an add-on is
 * booked before the contract that takes it in. A contract taking effect after
 * the period has ended prices nothing in it, and neither does one that was in
 * force on no day: the contract that replaced it before it began does.
 *
 * Except where a move has taken that line off the subscription, or off the
 * booking, by the time the period starts (`retiredBy`): a retirement's, or a
 * booking's switch taken for the end of its term. The period is the new
 * version's from that moment, and the move to it is written by a run that comes
 * some time after: only the contract that move writes — marked with it — prices
 * the period, however late it came, and the period stays uncharged until it
 * exists. Where the version moved to was left by then as well — a booking moved
 * late by a retirement, and switched after it for a moment that has come too —,
 * the period waits for that move in turn. Any other contract written in between
 * prices from its own start only, so a change the subscriber makes weeks later
 * does not reach back over time they spent on the version being left.
 */
function lineFor(
    contracts: readonly ContractCharged[],
    period: ChargePeriod,
    matches: (line: ContractLineItemRecord) => boolean,
    retiredBy: LeftBy = () => null,
): { contract: ContractCharged; line: ContractLineItemRecord } | null {
    const inForce = contractInForce(contracts, period.start);
    const inForceLine = inForce?.lineItems.find(matches);
    let awaited = inForceLine ? retiredBy(inForceLine, period) : null;
    if (inForce && inForceLine && !awaited) return { contract: inForce, line: inForceLine };
    for (const contract of [...contracts].sort(byEffectiveFrom)) {
        if (contract.status === 'scheduled' || neverInForce(contract)) continue;
        if (contract.effectiveFrom < period.start) continue;
        if (!awaited && contract.effectiveFrom >= period.end) continue;
        const line = contract.lineItems.find(matches);
        if (!line) continue;
        if (awaited && !awaited.marks(line)) continue;
        const left = retiredBy(line, period);
        if (!left) return { contract, line };
        // Left by then as well: the version this move led to, or the one named by
        // the contract that took effect within the period.
        awaited = left;
    }
    return null;
}

/**
 * The contracts that may price `period`, each in the window it prices in.
 *
 * A period that began before the date a retirement was told for stays at the
 * version retired, whenever it is charged. The contract of a move made late may
 * price from within such a period: from the first contract after the date,
 * where none was in force before. It prices none of that period, so the
 * contract the tenant concluded there does.
 */
function contractsPricing(
    { contracts, retired = [] }: ChargeDerivationInput,
    period: ChargePeriod,
): readonly ContractCharged[] {
    const toCome = retired.filter(({ from }) => period.start < from);
    const isOfAMoveToCome = ({ lineItems }: ContractCharged) =>
        lineItems.some(
            (line) =>
                line.kind === 'plan' &&
                toCome.some(({ retirementId }) => isWrittenBy(line, retirementId)),
        );
    return contractsAsPriced(contracts, (late) => !isOfAMoveToCome(late));
}

/**
 * The line a period of a booking is priced from (`lineFor`), which a change made
 * late does not reach in three cases, though its contract prices the days
 * (`contractsAsPriced`): the period is then priced by the contract in force as
 * it began.
 *
 * - The first period of a booking made since the change was due (`bookedAt`)
 *   costs what the booking showed. The periods after it cost what the add-on
 *   costs beside the new plan.
 * - The late contract names the version the booking moved to later than the
 *   period began, not the one it ran on.
 * - It names none the period could be priced from: the move of a retirement
 *   wrote that line, and marked it, in a contract that began in between.
 *
 * The second holds as well where the contract of the change begins on its date,
 * though written later: once the subscription was ended at once, none is in
 * force that it would have to begin after.
 */
function lineOfABookingsPeriod(
    input: ChargeDerivationInput,
    period: ChargePeriod,
    matches: (line: ContractLineItemRecord) => boolean,
    {
        retiredBy,
        leaves,
        bookedAt,
    }: {
        readonly retiredBy: LeftBy;
        readonly leaves: readonly BookingLeaves[];
        /** When the booking was made, for its first period; null for a later one. */
        readonly bookedAt: Date | null;
    },
): { contract: ContractCharged; line: ContractLineItemRecord } | null {
    const { contracts } = input;
    const priced = lineFor(contractsPricing(input, period), period, matches, retiredBy);
    const late = lateContracts(contracts).find(
        ({ contract, pricesFrom }) =>
            pricesFrom <= period.start && period.start < contract.effectiveFrom,
    );
    const isReachedLater = ({ sourceVersionId }: ContractLineItemRecord) => {
        const ledTo = leaves.filter(
            (leave) =>
                leave.replacementBundleVersionId === sourceVersionId &&
                leave.bundleVersionId !== sourceVersionId,
        );
        // Two may lead there, a switch and the move of a retirement: the
        // booking runs on it from the first of them.
        return ledTo.length > 0 && ledTo.every(({ from }) => from > period.start);
    };
    const isBookedSince = late && bookedAt !== null && bookedAt >= late.pricesFrom;
    if (priced && !isBookedSince && !isReachedLater(priced.line)) return priced;
    if (late) return lineFor(contracts, period, matches, retiredBy);
    if (!priced) return null;
    const others = contracts.filter(({ id }) => id !== priced.contract.id);
    const ranOn = lineFor(others, period, matches, retiredBy);
    return ranOn && !isReachedLater(ranOn.line) ? ranOn : priced;
}

/**
 * The line of a booking's period that begins on the day its plan changed its
 * rhythm, a few hours before it did, where the period was cut in the new one; or
 * null, and then the line in force as it began prices it.
 *
 * A booking billed with its plan follows it into the new rhythm. No period of a
 * few hours is opened up to the moment of the change (`bundleNextPeriodEnd`), so
 * where the change comes before the renewal, the next period begins on the line
 * of the old rhythm and runs in the new. The period says so itself: it ends
 * where one of the new rhythm does beside the plan as changed, or — cut short by
 * an end — before that and later than one of the old would.
 */
function lineOfTheRhythmItWasCutIn(
    contracts: readonly ContractCharged[],
    period: ChargePeriod,
    matches: (line: ContractLineItemRecord) => boolean,
    inForce: {
        readonly line: ContractLineItemRecord;
        readonly planAt: (at: Date) => PlanCycles;
    },
): { contract: ContractCharged; line: ContractLineItemRecord } | null {
    const { line, planAt } = inForce;
    const dayOf = (at: Date) => dayInZone(at, planAt(period.start).calendar.timeZone);
    const endsIn = ({ billingCycle }: ContractLineItemRecord, plan: PlanCycles) =>
        dayOf(bundleNextPeriodEnd(period.start, cycleOf(billingCycle), plan));
    const ends = dayOf(period.end);
    for (const contract of [...contracts].sort(byEffectiveFrom)) {
        if (contract.status === 'scheduled' || neverInForce(contract)) continue;
        if (contract.effectiveFrom <= period.start) continue;
        if (dayOf(contract.effectiveFrom) !== dayOf(period.start)) continue;
        const changed = contract.lineItems.find(matches);
        if (!changed || changed.billingCycle === line.billingCycle) continue;
        const changedEnds = endsIn(changed, planAt(contract.effectiveFrom));
        const isCutShort = endsIn(line, planAt(period.start)) < ends && ends < changedEnds;
        if (ends === changedEnds || isCutShort) return { contract, line: changed };
    }
    return null;
}

/**
 * What a period waits for where the line in force was left by its start: the
 * line that prices it from then, written by the move that left it.
 */
interface AwaitedLine {
    readonly marks: (line: ContractLineItemRecord) => boolean;
}

/** Whether a line in force has been left by the start of a period, and for what. */
type LeftBy = (line: ContractLineItemRecord, period: ChargePeriod) => AwaitedLine | null;

/** The retirements of `input` whose move comes no more, and that no contract was written for. */
function missedIn({ retired = [], contracts }: ChargeDerivationInput): MissedMove[] {
    return missedMovesOf(retired, contracts);
}

/**
 * The retirement that takes a plan line off the subscription by the start of a
 * period, or null: also where its move comes no more, and the line prices on.
 */
function retiredLines(input: ChargeDerivationInput): LeftBy {
    const missed = missedIn(input);
    const retired = (input.retired ?? []).filter(
        ({ retirementId }) => !missed.some((one) => one.retirementId === retirementId),
    );
    return (line, period) => {
        if (line.kind !== 'plan') return null;
        const by = retired.find(
            (version) =>
                version.planVersionId === line.sourceVersionId && version.from <= period.start,
        );
        return by ? { marks: (other) => isWrittenBy(other, by.retirementId) } : null;
    };
}

/** The contract whose window holds `at` — the latest to take effect, where two do. */
export function contractInForce(
    contracts: readonly ContractCharged[],
    at: Date,
): ContractCharged | null {
    return (
        [...contracts]
            .filter(
                (contract) =>
                    contract.status !== 'scheduled' &&
                    contract.effectiveFrom <= at &&
                    (contract.effectiveUntil === null || at < contract.effectiveUntil),
            )
            .sort(byEffectiveFrom)
            .at(-1) ?? null
    );
}

function earliest(contracts: readonly ContractCharged[]): ContractCharged | null {
    return [...contracts].sort(byEffectiveFrom)[0] ?? null;
}

// ── Helpers ──────────────────────────────────────────────────────────────

function windowOf(start: Date | null, end: Date | null): ChargePeriod | null {
    return start && end && start < end ? { start, end } : null;
}

function laterOf(a: Date, b: Date): Date {
    return b > a ? b : a;
}

function holds(period: ChargePeriod, at: Date | null): boolean {
    return at !== null && period.start <= at && at < period.end;
}

export function earlierOf(a: Date | null, b: Date | null): Date | null {
    if (!a) return b;
    if (!b) return a;
    return a < b ? a : b;
}
