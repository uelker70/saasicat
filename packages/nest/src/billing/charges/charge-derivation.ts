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
    dayOfMonthInZone,
    neverInForce,
    type BillingCycle,
    type ContractLineItemRecord,
    type NewSubscriberCharge,
    type SubscriberChargeRecord,
    type SubscriptionBundleRecord,
} from '@saasicat/core';

import { cancellationLandsAt } from '../../entitlement/landed-cancellation.js';
import { advanceOneCycle, retreatOneCycle, type BillingCalendar } from '../billing-period.js';
import { wholeCycleStart } from '../bundle-period.js';
import { bookingOverBy } from '../bundle-retirement-reach.js';
import { coveredAddOnLineOf, type CoveredAddOnEnd } from '../covered-add-on-lines.js';
import { withdrawalReductionOf } from '../feature-withdrawal-lines.js';
import { addOnOfPromotion } from '../promotion-target.js';
import { computeNewPeriodCharge, computeProration, type ProrationDto } from '../proration.js';
import { prorate, toCents } from '@saasicat/core';
import { endOfPlanPeriod, periodDays, planPeriods, type LinePeriod } from './account-periods.js';
import {
    PERIOD_ORIGINS,
    addOnHoldOf,
    addOnPromotionRefOf,
    chargeOf,
    comesOff,
    entryKeyOf,
    isRecord,
    isWholePlanPeriod,
    lineById,
    numberOr0,
    sameInstant,
    type AccountEntry,
    type ContractCharged,
} from './charge-entries.js';
import { setOffOfAPeriodOpenedAt } from './period-set-off.js';
import type { EndedAt } from './unused-rest-credits.js';
import { deriveWithdrawalCharges } from './withdrawal-charges.js';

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
     * another (`SC-PRIC-105`).
     */
    planVersionId: string | null;
}

export interface ChargeDerivationInput {
    now: Date;
    subscriberId: string;
    subscription: ChargedSubscription;
    /** Every contract of the tenant, whatever its status. */
    contracts: readonly ContractCharged[];
    /** Every booking of the subscription, ended ones included. */
    bookings: readonly SubscriptionBundleRecord[];
    /** What the journal already holds for the subscription. */
    written: readonly SubscriberChargeRecord[];
    /**
     * The plan versions retirements move the subscription off, each with the
     * date the subscriber was told. A plan line of one of them prices no
     * period that starts on that date or later (`SC-PRIC-062`).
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
     * Whether a contract line grants a feature, a `replaces` chain included.
     * Where left out, a line grants what its snapshot names.
     */
    lineGrants?: (line: ContractLineItemRecord, featureKey: string) => boolean;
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

/** A plan version a retirement moves the subscription off, from the date it was told. */
export interface RetiredPlanVersion {
    planVersionId: string;
    from: Date;
    /** The retirement, whose mark the contract its move or switch writes carries. */
    retirementId: string;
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

/** A whole plan period, written or about to be, with the rhythm it is priced in. */
interface PlanPeriod {
    charge: Pick<NewSubscriberCharge, 'contractId' | 'periodStart' | 'periodEnd'>;
    rhythm: Rhythm;
}

type Rhythm = 'monthly' | 'yearly';

/** How many cycles a derivation walks at most, so a corrupt date cannot hang it. */
const MAX_CYCLES = 600;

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
    const planCharges = derivePlanCharges(input);
    const periods = [...writtenPlanPeriods(input), ...planCharges.map(({ period }) => period)];
    const discounts = runningDiscounts(input, periodsToDiscount(input, periods));
    const bundleCharges = deriveBundleCharges(input, accountStart(input), discounts);
    const due = [
        ...planCharges.map(({ charge }) => charge),
        ...deriveUpgradeDifferences(input, periods),
        ...deriveDiscountCharges(input, planCharges, discounts, bundleCharges),
        ...bundleCharges,
    ];
    const setOff = planCharges.map((one) => one.setOff).find((one) => one && one.remainderNet > 0);
    return { charges: [...due, ...deriveWithdrawalCharges(input, due)], setOff: setOff ?? null };
}

/**
 * The contract in force at `now` where its plan line names a version other
 * than the one the subscription is bound to, or null.
 *
 * A plan change written without its contract leaves exactly that: the
 * subscription on the new version, the contract on the old one — what an
 * onboarding leaves whose store failed after the write, and a change that
 * could not be put back. Priced from it, the journal would charge the plan the
 * tenant left, so no plan period is charged while it holds (`SC-PRIC-105`). A
 * plan line naming no version, or a subscription bound to none, gives nothing
 * to compare and holds nothing back.
 */
export function contractMissingTheBoundVersion(
    contracts: readonly ContractCharged[],
    planVersionId: string | null,
    now: Date,
): ContractCharged | null {
    if (planVersionId === null) return null;
    const inForce = contractInForce(contracts, now);
    const named = inForce?.lineItems.find((item) => item.kind === 'plan')?.sourceVersionId ?? null;
    return named !== null && named !== planVersionId ? inForce : null;
}

/**
 * The running bookings the contract in force at `now` does not name — what a
 * contract write that failed after a booking leaves behind. Empty where no
 * contract is in force: a subscription without one gets no charges, and no
 * contract either, from here.
 *
 * Only a booking that started after that contract took effect. A contract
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
    const { subscription } = input;
    if (subscription.status === 'TRIAL') return [];
    if (contractMissingTheBoundVersion(input.contracts, subscription.planVersionId, input.now)) {
        return [];
    }
    const window = windowOf(subscription.currentPeriodStart, subscription.currentPeriodEnd);
    if (!window) return [];
    const rhythm = rhythmOf(subscription.billingCycle);
    const isPlanLine = (item: ContractLineItemRecord) =>
        item.kind === 'plan' && item.billingCycle === rhythm;

    // The rest is set off from the moment the new period opens.
    const setOff = setOffOfAPeriodOpenedAt(input, accountBefore(window.start, input), window.start);
    if (setOff) return newPeriodAfterChange(input, window, setOff, isPlanLine);
    const retiredBy = retiredLines(input);

    const priced = periodsToCharge({
        window,
        from: lastPlanPeriodEnd(input) ?? window.start,
        cycle: subscription.billingCycle,
        calendar: subscription.calendar,
        input,
        endsAt: subscription.endsAt,
    }).flatMap((period) => {
        const found = lineFor(input.contracts, period, isPlanLine, retiredBy);
        return found ? [{ period, ...found }] : [];
    });

    // A period is the subscription's first when it holds the subscription's
    // start or the moment its first contract took effect. Either alone misses
    // a path: a contract concluded during a trial takes effect before the
    // first paid window, and not every application records a start.
    const firstContract = earliest(input.contracts);
    const opensSubscription = (period: ChargePeriod) =>
        holds(period, subscription.startedAt) ||
        holds(period, firstContract?.effectiveFrom ?? null);
    return priced.map(({ period, contract, line }) => {
        const charge = chargeOf(input, contract, line, {
            origin: opensSubscription(period) ? 'activation' : 'renewal',
            source: 'plan',
            sourceRef: subscription.id,
            period,
            amountNet: line.priceNet,
            bookedAt: period.start,
        });
        return { charge, period: { charge, rhythm } };
    });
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
    const differences = deriveUpgradeDifferences(input, writtenPlanPeriods(input)).filter(
        (charge) => charge.periodStart < at && !written.has(entryKeyOf(charge)),
    );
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
    window: ChargePeriod,
    setOff: { replaced: LinePeriod; restCents: number },
    isPlanLine: (item: ContractLineItemRecord) => boolean,
): DuePlanCharge[] {
    const { subscription } = input;
    if (!isChargeable(window, input, subscription.endsAt)) return [];
    const found = lineFor(input.contracts, window, isPlanLine, retiredLines(input));
    if (!found) return [];
    const { replaced, restCents } = setOff;
    const proration = computeNewPeriodCharge({
        periodStart: replaced.start,
        periodEnd: replaced.end,
        now: window.start,
        currentPriceNet: replaced.charge.amountNet,
        targetPriceNet: found.line.priceNet,
        remainderNet: restCents / CENTS,
    });
    const charge = chargeOf(input, found.contract, found.line, {
        origin: 'planChange',
        source: 'plan',
        sourceRef: subscription.id,
        period: window,
        amountNet: proration.prorataDeltaNet,
        bookedAt: window.start,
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
    const charges: NewSubscriberCharge[] = [];
    for (const { charge: period, rhythm } of periods) {
        const isPlanLine = (item: ContractLineItemRecord) =>
            item.kind === 'plan' && item.billingCycle === rhythm;
        for (const contract of input.contracts) {
            const at = contract.effectiveFrom;
            if (contract.status === 'scheduled' || neverInForce(contract)) continue;
            if (!(period.periodStart < at && at < period.periodEnd)) continue;
            if (!isChargeable({ start: at, end: period.periodEnd }, input, subscription.endsAt)) {
                continue;
            }
            const line = contract.lineItems.find(isPlanLine);
            const before = contractInForce(input.contracts, new Date(at.getTime() - 1));
            const lineBefore = before?.lineItems.find(isPlanLine);
            // A retirement's move, or the switch it offers, is not an upgrade
            // the subscriber chose: the date they were told, and the price held
            // until then, say what it costs (`SC-PRIC-062`, `SC-PRIC-063`).
            if (!line || !lineBefore || isRetirementLine(line)) continue;
            const difference = computeProration({
                periodStart: period.periodStart,
                periodEnd: period.periodEnd,
                now: at,
                currentPriceNet: lineBefore.priceNet,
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

/** The whole plan periods the journal holds, with the rhythm each was priced in. */
function writtenPlanPeriods(input: ChargeDerivationInput): PlanPeriod[] {
    return input.written.flatMap((charge) => {
        if (!isWholePlanPeriod(charge, input.written, input.subscription.id)) return [];
        const line = lineById(input.contracts, charge.contractLineItemId);
        return line ? [{ charge, rhythm: line.billingCycle }] : [];
    });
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
    discounts: readonly RunningDiscount[],
): NewSubscriberCharge[] {
    if (!accountBegins) return [];
    const { subscription } = input;
    const calendar = subscription.calendar;
    const charges: NewSubscriberCharge[] = [];
    for (const booking of input.bookings) {
        const window = windowOf(booking.currentPeriodStart, booking.currentPeriodEnd);
        if (!window) continue;
        const cycle = booking.billingCycle ?? subscription.billingCycle;
        const endsAt = earlierOf(cancellationLandsAt(booking), subscription.endsAt);
        const lastEnd = lastBookingPeriodEnd(input.written, booking.id);
        // A booking carries its start, so its periods are rebuilt from there —
        // but not from before the account begins: a booking made in a trial
        // runs from the first period the plan is charged for.
        const chainStart = laterOf(booking.startedAt, accountBegins);
        const firstEnd = firstBoundaryAfter(window, chainStart, cycle, calendar, {
            startsOnABoundary: sameInstant(chainStart, accountBegins),
        });
        const periods = lastEnd
            ? periodsToCharge({ window, from: lastEnd, cycle, calendar, input, endsAt })
            : [
                  { start: chainStart, end: firstEnd },
                  ...periodsToCharge({ window, from: firstEnd, cycle, calendar, input, endsAt }),
              ].filter((period) => isChargeable(period, input, endsAt));
        // A booking that moves runs on the version it leaves until the moment
        // and on the version it moves to from then, and its row names only the
        // one it is on now: each period is priced from the line of the version
        // it ran on, and one from the moment waits for the contract the move
        // writes. A retirement moves it at its date (`SC-BUN-050`), as a
        // plan's does (`SC-PRIC-062`), and a switch taken for the end of its
        // term at that end (`SC-BUN-081`).
        //
        // Not where the booking has ended still on the version it was to
        // leave. Nothing moves a booking that has ended, and the source of a
        // contract hands no line for one, so nothing it waited for comes: its
        // periods from the moment are the version it ran on.
        const movesNoMore = bookingOverBy(booking, subscription.endsAt, input.now);
        const leaves = [
            ...(input.retiredAddOns ?? [])
                .filter((retirement) => retirement.subscriptionBundleId === booking.id)
                .map(leftByRetirement),
            ...switchesOf(booking, input.contracts),
        ].filter((leave) => !(movesNoMore && leave.bundleVersionId === booking.bundleVersionId));
        const versions = new Set([
            booking.bundleVersionId,
            ...leaves.flatMap((leave) => [leave.bundleVersionId, leave.replacementBundleVersionId]),
        ]);
        const retiredBy: LeftBy = (line, period) =>
            leaves.find(
                (leave) =>
                    leave.bundleVersionId === line.sourceVersionId && leave.from <= period.start,
            ) ?? null;
        const pricedPeriods: ChargePeriod[] = [];
        for (const period of periods) {
            const priced = lineFor(
                input.contracts,
                period,
                (item) =>
                    item.kind === 'bundle' &&
                    item.sourceVersionId !== null &&
                    versions.has(item.sourceVersionId),
                retiredBy,
            );
            if (!priced) continue;
            const { contract, line } = priced;
            // Every period is charged for its share of the whole cycle it
            // ends, which is all of it except for the short first one — the
            // same arithmetic the preview quoted (`SC-BUN-003`, `SC-PRIC-002`).
            const shareOf = (wholeNet: number) =>
                computeProration({
                    periodStart: wholeCycleStart(period, cycle, subscription),
                    periodEnd: period.end,
                    now: period.start,
                    currentPriceNet: 0,
                    targetPriceNet: wholeNet,
                }).prorataDeltaNet;
            const charge = chargeOf(input, contract, line, {
                origin:
                    !lastEnd && sameInstant(period.start, chainStart) ? 'bundleBooking' : 'renewal',
                source: 'bundle',
                sourceRef: booking.id,
                period,
                amountNet: shareOf(line.priceNet),
                bookedAt: period.start,
            });
            charges.push(charge);
            charges.push(
                ...discountsOffAddOn(input, discounts, {
                    booking,
                    charge,
                    line,
                    shareOf,
                    charges: [...input.written, ...charges],
                }),
            );
            pricedPeriods.push(period);
        }
        charges.push(
            ...switchDifferences(input, booking, {
                periods: [...wholeBundlePeriods(input.written, booking.id), ...pricedPeriods],
                cycle,
                endsAt,
            }),
        );
    }
    return charges;
}

/** A charge of a booking's period, and what a discount beside it is worked out from. */
interface AddOnCharged {
    readonly booking: SubscriptionBundleRecord;
    readonly charge: NewSubscriberCharge;
    /** The contract line that priced it. */
    readonly line: ContractLineItemRecord;
    /** What the period has of an amount named for a whole one, as its charge has of the price. */
    readonly shareOf: (wholeNet: number) => number;
    /** The account's charges up to this one, which say what add-on a booking was booked as. */
    readonly charges: readonly AccountEntry[];
}

/**
 * What comes off a booking's charge, written beside it for its period: first
 * the promotions on its add-on, then the price a switch holds. Each takes the
 * period's share of itself, and all of them together no more than the charge
 * (`SC-PRIC-130`, `SC-BUN-055`).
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
        sourceRef: addOnPromotionRefOf(discount.line.sourceKey, booking.id),
        amountNet: promotionOffAddOn(input, discount, addOn),
    }));
    const held = discountsWhereAgreed(input.contracts).map(({ contract, line }) => ({
        contract,
        line,
        sourceRef: line.sourceKey,
        amountNet: priceHeldOffAddOn(line, addOn),
    }));
    let left = toCents(charge.amountNet);
    return [...promoted, ...held].flatMap(({ contract, line, sourceRef, amountNet }) => {
        const cents = Math.min(toCents(addOn.shareOf(amountNet)), left);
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
 * the contract pricing the period was written (`SC-BUN-055`).
 */
function priceHeldOffAddOn(
    agreed: ContractLineItemRecord,
    { booking, charge, line }: AddOnCharged,
): number {
    const hold = addOnHoldOf(agreed);
    if (
        !hold ||
        hold.subscriptionBundleId !== booking.id ||
        hold.bundleVersionId !== line.sourceVersionId ||
        agreed.billingCycle !== line.billingCycle ||
        charge.periodStart >= hold.until
    ) {
        return 0;
    }
    return hold.amountNet;
}

/**
 * What the promotions of `discount` on the add-on take off a whole period of it
 * like the one charged: for the months they were agreed for, counted from the
 * first plan period the agreement applies to, and one that states no duration
 * in the periods of the add-on that start within that plan period. An add-on
 * nobody has booked is charged nothing and takes nothing; booked later, it
 * takes what is left of its promotion.
 */
function promotionOffAddOn(
    input: ChargeDerivationInput,
    discount: RunningDiscount,
    { booking, charge, line, charges }: AddOnCharged,
): number {
    const { first, calendar, cycle, endsAt, rhythmChangedAt } = discount;
    const start = charge.periodStart;
    if (line.billingCycle !== discount.line.billingCycle || start < first) return 0;
    if (endsAt && start >= endsAt) return 0;
    if (rhythmChangedAt && start >= rhythmChangedAt) return 0;
    const parts = discount.onAddOns.filter(({ key }) => {
        const named = linesOfAddOn(key, input.contracts);
        return bookingsPricedBy(named, charges, [booking]).length > 0;
    });
    if (parts.length === 0 || isTakenWithThePlan(input, discount, start)) return 0;
    const index = start < advanceOneCycle(first, cycle, calendar) ? 0 : 1;
    const cents = parts.map(({ part }) =>
        toCents(discountFor(part, index, first, start, calendar)),
    );
    return cents.reduce((sum, one) => sum + one, 0) / CENTS;
}

/**
 * Whether the account holds `discount` for the plan period `at` falls in with
 * its promotions on add-ons in the one entry: where it takes more off the plan
 * than its part on the plan does. Such an entry has given the add-on its
 * promotion for the period already.
 */
function isTakenWithThePlan(
    input: ChargeDerivationInput,
    { line, onPlan, first, cycle, calendar }: RunningDiscount,
    at: Date,
): boolean {
    const plan = { source: 'plan', sourceRef: input.subscription.id } as const;
    const entry = input.written.find(
        (one) =>
            one.source === 'discount' &&
            one.correction === null &&
            one.sourceRef === line.sourceKey &&
            one.periodStart <= at &&
            at < one.periodEnd,
    );
    if (!entry) return false;
    const besideIt = input.written.filter(
        (one) =>
            one !== entry &&
            one.origin === entry.origin &&
            sameInstant(one.periodStart, entry.periodStart),
    );
    const leftForIt = besideIt.reduce((cents, one) => {
        if (one.source === 'plan') return cents + toCents(one.amountNet);
        const agreed = lineById(input.contracts, one.contractLineItemId);
        if (one.source !== 'discount' || !agreed || withdrawalReductionOf(agreed)) return cents;
        return comesOff(one, agreed, plan) ? cents + toCents(one.amountNet) : cents;
    }, 0);
    const part = toCents(discountInPeriod(onPlan, first, entry.periodStart, cycle, calendar));
    return -toCents(entry.amountNet) > Math.min(part, Math.max(0, leftForIt));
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
 * booking that no contract has recorded yet (`SC-BUN-058`).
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
 * for the rest of the period the switch falls in (`SC-BUN-058`) — and nothing
 * where the new line is not dearer, since nothing is paid back
 * (`SC-PRIC-109`). A switch at the start of a period adds nothing: that period
 * is priced from the new line whole.
 */
function switchDifferences(
    input: ChargeDerivationInput,
    booking: SubscriptionBundleRecord,
    chain: {
        /** The booking's whole periods, written and due. */
        periods: readonly ChargePeriod[];
        cycle: BillingCycle;
        endsAt: Date | null;
    },
): NewSubscriberCharge[] {
    const charges: NewSubscriberCharge[] = [];
    const seen = new Set<number>();
    for (const contract of [...input.contracts].sort(byEffectiveFrom)) {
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
            const before = contractInForce(
                input.contracts,
                new Date(at.getTime() - 1),
            )?.lineItems.find(
                (item) =>
                    item.kind === 'bundle' && item.sourceVersionId === mark.fromBundleVersionId,
            );
            if (!before || before.billingCycle !== line.billingCycle) continue;
            const difference = computeProration({
                periodStart: wholeCycleStart(period, chain.cycle, input.subscription),
                periodEnd: period.end,
                now: at,
                currentPriceNet: before.priceNet,
                targetPriceNet: line.priceNet,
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
function switchMarkOf(
    line: ContractLineItemRecord,
): { subscriptionBundleId: string; fromBundleVersionId: string; effectiveAt: Date } | null {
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

/** A discount line as the account runs it: from when, in which rhythm, until when, and on what. */
interface RunningDiscount extends AgreedDiscount {
    /** The start of the first plan period the agreement applies to, which durations count from. */
    readonly first: Date;
    /** The rhythm it was agreed in: its amount was resolved for a period of that length. */
    readonly cycle: BillingCycle;
    readonly calendar: BillingCalendar;
    /** When the plan first left that rhythm; null while it has not. */
    readonly rhythmChangedAt: Date | null;
    /** The line without its promotions on add-ons: what of it comes off the plan. */
    readonly onPlan: ContractLineItemRecord;
    /** Its promotions on each add-on, as a line of their own. */
    readonly onAddOns: readonly { key: string; part: ContractLineItemRecord }[];
}

/**
 * Every discount agreed that applies to one of the plan's `periods`, the
 * earliest agreement first.
 *
 * Each is read from the contract it was agreed in — the earliest that records
 * it — not from the one in force: a contract written again later carries no
 * discount line, and the discount runs for the duration it was agreed with
 * (`SC-PROMO-015`). A discount is agreed where an offer is concluded, or where
 * a code redeemed at onboarding is recorded in the first contract after it
 * (`SC-PROMO-025`); one an application carries forward into contracts it writes
 * itself still counts from where it first appeared. It ends with the agreement
 * it is part of (`SC-PRIC-123`).
 */
function runningDiscounts(
    input: ChargeDerivationInput,
    periods: readonly PlanPeriod[],
): RunningDiscount[] {
    const { subscription, contracts } = input;
    return discountsWhereAgreed(contracts).flatMap((agreed) => {
        const rhythm = agreed.line.billingCycle;
        // Counted from the first plan period the agreement applies to,
        // whichever contract prices it: an offer concluded during a trial is
        // discounted from the first period that is paid, and a contract
        // written in between — an add-on booked in the trial — does not take
        // the discount with it.
        const first = firstPeriodConcludedFor(agreed.contract, periods, contracts);
        if (!first) return [];
        const { timeZone } = subscription.calendar;
        const calendar: BillingCalendar =
            rhythm === rhythmOf(subscription.billingCycle)
                ? subscription.calendar
                : { timeZone, anchorDay: dayOfMonthInZone(first, timeZone) };
        // The first change of rhythm after it was agreed ends it: what was
        // left moves to that period, once, and a later return to its rhythm
        // does not bring it back. Where the first period it applies to is
        // already of the other rhythm — the rhythm changed in a trial — that
        // period is the change, and all of it moves there.
        const beganInItsRhythm = periods.some(
            (period) => period.rhythm === rhythm && sameInstant(period.charge.periodStart, first),
        );
        const rhythmChangedAt = beganInItsRhythm
            ? firstPeriodStart(
                  periods.filter(
                      (period) => period.rhythm !== rhythm && period.charge.periodStart > first,
                  ),
              )
            : first;
        return [
            {
                ...agreed,
                first,
                cycle: rhythm === 'yearly' ? 'YEARLY' : 'MONTHLY',
                calendar,
                rhythmChangedAt,
                ...partsByItem(agreed, contracts),
            },
        ];
    });
}

/**
 * The plan periods a discount counts from: those charged, or — where the plan
 * waits for its contract (`contractMissingTheBoundVersion`) and its add-ons do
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
        input.contracts,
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
 * What of a discount line comes off the plan, and what off each add-on: its
 * promotions on that add-on. A code is measured against the plan's price alone
 * (`SC-PROMO-029`), and a price held on this line is the plan's.
 */
function partsByItem(
    { line, contract }: AgreedDiscount,
    contracts: readonly ContractCharged[],
): Pick<RunningDiscount, 'onPlan' | 'onAddOns'> {
    const { metadata } = line;
    if (
        !isRecord(metadata) ||
        metadata.generated !== true ||
        !Array.isArray(metadata.promotionSnapshots)
    ) {
        return { onPlan: line, onAddOns: [] };
    }
    const priced = linesFrom(contract, contracts);
    const byItem = new Map<string | null, unknown[]>();
    for (const snapshot of metadata.promotionSnapshots) {
        const key = addOnOfPromotion(snapshot, priced);
        byItem.set(key, [...(byItem.get(key) ?? []), snapshot]);
    }
    return {
        onPlan: {
            ...line,
            metadata: { ...metadata, promotionSnapshots: byItem.get(null) ?? [] },
        },
        onAddOns: [...byItem].flatMap(([key, promotionSnapshots]) =>
            key === null
                ? []
                : [{ key, part: { ...line, metadata: { generated: true, promotionSnapshots } } }],
        ),
    };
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
    bundleCharges: readonly NewSubscriberCharge[],
): NewSubscriberCharge[] {
    const charges: NewSubscriberCharge[] = [];
    // What a plan charge asks, in cents, less the discounts taken off it so far.
    const leftOf = new Map(due.map(({ charge }) => [charge, toCents(charge.amountNet)]));
    for (const discount of discounts) {
        const { contract, line: agreed, endsAt, first, cycle, calendar } = discount;
        const { onPlan, rhythmChangedAt } = discount;
        // A price held by a retirement's switch is held on the version
        // switched to: a period priced on any other has no part of it.
        const heldOn = discountSnapshotsOf(agreed)?.priceHold?.planVersionId ?? null;
        const isHeldOn = (charge: Pick<NewSubscriberCharge, 'contractLineItemId'>) =>
            heldOn === null ||
            lineById(input.contracts, charge.contractLineItemId)?.sourceVersionId === heldOn;
        for (const { charge: planCharge, period } of due) {
            // A period begun once the agreement has ended is another's, even
            // where it falls on this one's days.
            if (endsAt && planCharge.periodStart >= endsAt) continue;
            if (!isHeldOn(planCharge)) continue;
            if (rhythmChangedAt && planCharge.periodStart > rhythmChangedAt) continue;
            const { periodStart: start, periodEnd: end } = planCharge;
            let takenOff = 0;
            if (period.rhythm === agreed.billingCycle) {
                takenOff = toCents(discountInPeriod(onPlan, first, start, cycle, calendar));
            } else if (sameInstant(start, rhythmChangedAt)) {
                // What is left of a discount as the rhythm changes comes off
                // the plan's new period whole, an add-on's part of it too.
                const lineIn = (one: ChargePeriod) =>
                    promotionsAsCharged(agreed, contract, one, input, bundleCharges);
                takenOff = toCents(discountLeftAt(agreed, lineIn, first, start, cycle, calendar));
            }
            const left = leftOf.get(planCharge) ?? 0;
            const cents = Math.min(takenOff, left);
            if (cents <= 0) continue;
            leftOf.set(planCharge, left - cents);
            charges.push(
                chargeOf(input, contract, agreed, {
                    origin: planCharge.origin,
                    source: 'discount',
                    sourceRef: agreed.sourceKey,
                    period: { start, end },
                    amountNet: -cents / CENTS,
                    bookedAt: planCharge.bookedAt,
                }),
            );
        }
    }
    return charges;
}

/**
 * The discount `line` as it stands in `period`, one of its own rhythm: a
 * promotion on an add-on is part of the add-on's price, so it takes what
 * `promotionOnAddOn` says of it there.
 */
function promotionsAsCharged(
    line: ContractLineItemRecord,
    contract: ContractCharged,
    period: ChargePeriod,
    input: ChargeDerivationInput,
    bundleCharges: readonly NewSubscriberCharge[],
): ContractLineItemRecord {
    const { metadata } = line;
    if (!isRecord(metadata) || !Array.isArray(metadata.promotionSnapshots)) return line;
    const priced = linesFrom(contract, input.contracts);
    const charges = [...input.written, ...bundleCharges].filter(
        ({ source }) => source === 'bundle',
    );
    return {
        ...line,
        metadata: {
            ...metadata,
            promotionSnapshots: metadata.promotionSnapshots.map((snapshot) => {
                const key = addOnOfPromotion(snapshot, priced);
                if (key === null || !isRecord(snapshot)) return snapshot;
                const lines = linesOfAddOn(key, input.contracts);
                const bookings = bookingsPricedBy(lines, charges, input.bookings);
                const isNamed = contractInForce(input.contracts, period.start)?.lineItems.some(
                    (item) => item.kind === 'bundle' && item.sourceKey === key,
                );
                // Neither booked nor in the contract: it went, and its booking with it.
                if (bookings.length === 0 && !isNamed) return { ...snapshot, resolvedAmountNet: 0 };
                const resolvedAmountNet = promotionOnAddOn(
                    numberOr0(snapshot.resolvedAmountNet),
                    period,
                    bookings,
                    charges.flatMap((charge) => {
                        const priced = lineById(input.contracts, charge.contractLineItemId);
                        const isOfItsRhythm = priced?.billingCycle === line.billingCycle;
                        return isOfItsRhythm ? [{ charge, priceNet: priced.priceNet }] : [];
                    }),
                    addOnPriceAt(period.start, key, line.billingCycle, input.contracts),
                );
                return { ...snapshot, resolvedAmountNet };
            }),
        },
    };
}

/**
 * What the add-on `key` costs a period of `cycle` at `at`: the price of the
 * newest contract begun by then that names one in that rhythm, though it may
 * have ended since. One still to begin, or withdrawn before it began, says
 * nothing of `at`, and neither does a price of the other rhythm.
 */
function addOnPriceAt(
    at: Date,
    key: string,
    cycle: ContractLineItemRecord['billingCycle'],
    contracts: readonly ContractCharged[],
): number | undefined {
    return contracts
        .filter(
            ({ status, effectiveFrom, effectiveUntil }) =>
                status !== 'scheduled' &&
                effectiveFrom <= at &&
                (effectiveUntil === null || effectiveFrom < effectiveUntil),
        )
        .sort(byEffectiveFrom)
        .flatMap(({ lineItems }) => lineItems)
        .filter(
            (line) =>
                line.kind === 'bundle' && line.sourceKey === key && line.billingCycle === cycle,
        )
        .at(-1)?.priceNet;
}

/** The lines of the add-on `key` in any of `contracts`. */
function linesOfAddOn(
    key: string,
    contracts: readonly ContractCharged[],
): ContractLineItemRecord[] {
    return contracts
        .flatMap(({ lineItems }) => lineItems)
        .filter((item) => item.kind === 'bundle' && item.sourceKey === key);
}

/**
 * The bookings of the add-on `lines` are of. One moved to a replacement is the
 * same booking, though its row names a version no line of the add-on does:
 * what it was charged says what it was booked as.
 */
function bookingsPricedBy(
    lines: readonly ContractLineItemRecord[],
    charges: readonly AccountEntry[],
    bookings: readonly SubscriptionBundleRecord[],
): SubscriptionBundleRecord[] {
    return bookings.filter(
        ({ id, bundleVersionId }) =>
            lines.some((line) => line.sourceVersionId === bundleVersionId) ||
            charges.some(
                (charge) =>
                    charge.sourceRef === id &&
                    lines.some((line) => line.id === charge.contractLineItemId),
            ),
    );
}

/**
 * What a promotion of `amountNet` a period takes in `period` off the add-on
 * booked as `bookings`: as much of itself as the add-on is charged of its
 * price there, and never more than the charge. The charge says it and not the
 * day the add-on ends, because one cancelled into a period can be charged for
 * all of it.
 *
 * Without a charge — the period is still to come, or no booking is known and
 * the contract alone names the add-on — it takes the days up to the end the
 * bookings have, off `priceNet`. Only one that runs as the period begins
 * counts, since the period's discount is taken then: one made later in it
 * changes nothing, and where it is the first, the contract alone named the
 * add-on. An account that runs late says the same as one that ran on the day.
 */
function promotionOnAddOn(
    amountNet: number,
    { start, end }: ChargePeriod,
    bookings: readonly SubscriptionBundleRecord[],
    charges: readonly { charge: NewSubscriberCharge; priceNet: number }[],
    priceNet: number = amountNet,
): number {
    const charged = charges.find(
        ({ charge }) =>
            PERIOD_ORIGINS.includes(charge.origin) &&
            sameInstant(charge.periodStart, start) &&
            bookings.some((booking) => booking.id === charge.sourceRef),
    );
    if (charged) {
        const { charge } = charged;
        if (charge.amountNet <= 0) return 0;
        return Math.min(prorate(amountNet, charge.amountNet, charged.priceNet), charge.amountNet);
    }
    const perPeriod = Math.min(amountNet, priceNet);
    const ends = bookings
        .filter((booking) => booking.startedAt <= start)
        .map((booking) => earlierOf(cancellationLandsAt(booking), end) ?? end);
    if (ends.length === 0) return perPeriod;
    const until = ends.reduce((last, one) => laterOf(last, one));
    if (until <= start) return 0;
    return prorate(perPeriod, periodDays({ start, end: until }), periodDays({ start, end }));
}

/** The lines of `contract`, and then those of all `contracts`. */
function linesFrom(
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
): ContractLineItemRecord[] {
    return [contract, ...contracts].flatMap(({ lineItems }) => lineItems);
}

/** What a discount takes off the period of its rhythm that starts at `periodStart`. */
function discountInPeriod(
    line: ContractLineItemRecord,
    first: Date,
    periodStart: Date,
    cycle: BillingCycle,
    calendar: BillingCalendar,
): number {
    const index = cyclesBetween(first, periodStart, cycle, calendar);
    return index === null ? 0 : discountFor(line, index, first, periodStart, calendar);
}

/**
 * What a discount would still have taken off the periods of its rhythm that
 * start at or after `at`, had the rhythm not changed: `agreed` in each of them
 * as `lineIn` reads it there. The period running at `at` had its share with
 * its own charge.
 */
function discountLeftAt(
    agreed: ContractLineItemRecord,
    lineIn: (period: ChargePeriod) => ContractLineItemRecord,
    first: Date,
    at: Date,
    cycle: BillingCycle,
    calendar: BillingCalendar,
): number {
    let cents = 0;
    let periodStart = first;
    for (let index = 0; index < MAX_CYCLES; index++) {
        // Every part of a discount only ever stops applying, so the first
        // period it would take nothing off is the end of it.
        if (discountFor(agreed, index, first, periodStart, calendar) === 0) break;
        const end = advanceOneCycle(periodStart, cycle, calendar);
        if (periodStart >= at) {
            const line = lineIn({ start: periodStart, end });
            cents += toCents(discountFor(line, index, first, periodStart, calendar));
        }
        periodStart = end;
    }
    return cents / CENTS;
}

/** A discount line, the contract it was agreed in, and when the agreement it is part of ends. */
interface AgreedDiscount {
    readonly contract: ContractCharged;
    readonly line: ContractLineItemRecord;
    readonly endsAt: Date | null;
}

/**
 * Each discount line of each agreement, with the earliest contract of it that
 * was in force and records the line: one replaced before it began agreed to
 * nothing its successor does not say.
 */
function discountsWhereAgreed(contracts: readonly ContractCharged[]): AgreedDiscount[] {
    const agreed = new Map<string, AgreedDiscount>();
    for (const contract of [...contracts].sort(byEffectiveFrom)) {
        if (neverInForce(contract)) continue;
        const endsAt = agreementEndOf(contract, contracts);
        for (const line of contract.lineItems) {
            // The same code agreed again after an end is another discount,
            // counted from its own first period.
            const key = `${endsAt?.getTime() ?? 'runs on'} ${line.sourceKey}`;
            if (line.kind !== 'discount' || agreed.has(key)) continue;
            agreed.set(key, { contract, line, endsAt });
        }
    }
    return [...agreed.values()];
}

/**
 * When the agreement `contract` is part of ends: where it, or the last of the
 * contracts that replaced it, reaches an end of its own. Null where it runs
 * on. A contract that was replaced is `superseded` and ends nothing — a plan
 * change, a newer version, an offer taken while the subscription runs, an end
 * taken back before its day. One that ended by its date has no successor, and
 * a subscription started again after it is under another agreement, even from
 * that same moment (`agreementFromAnOffer` reads it the same).
 */
function agreementEndOf(
    contract: ContractCharged,
    contracts: readonly ContractCharged[],
): Date | null {
    let endsAt: Date | null = null;
    for (const { status, effectiveUntil: end } of contracts) {
        if (status === 'superseded' || end === null || end <= contract.effectiveFrom) continue;
        if (endsAt === null || end < endsAt) endsAt = end;
    }
    return endsAt;
}

/** What a discount line takes off in the period `index` cycles after `first`, as a positive amount. */
function discountFor(
    line: ContractLineItemRecord,
    index: number,
    first: Date,
    periodStart: Date,
    calendar: BillingCalendar,
): number {
    const snapshots = discountSnapshotsOf(line);
    if (!snapshots) {
        // A discount line with nothing saying how long it runs: once.
        return index === 0 ? -line.priceNet : 0;
    }
    const withinMonths = (months: number) => periodStart < monthsAfter(first, months, calendar);
    let cents = 0;
    for (const promotion of snapshots.promotions) {
        const months = promotionMonths(promotion.value);
        const applies =
            promotion.type === 'intro' || promotion.type === 'freeMonths'
                ? months !== null && withinMonths(months)
                : index === 0;
        if (applies) cents += toCents(promotion.resolvedAmountNet);
    }
    const code = snapshots.promoCode;
    if (code) {
        const applies =
            code.durationType === 'MONTHS'
                ? withinMonths(code.durationValue ?? 0)
                : code.durationType === 'BILLING_CYCLES'
                  ? index < (code.durationValue ?? 0)
                  : index === 0;
        if (applies) cents += toCents(code.resolvedAmountNet);
    }
    const hold = snapshots.priceHold;
    if (hold && periodStart < hold.until) cents += toCents(hold.resolvedAmountNet);
    return cents / CENTS;
}

interface DiscountSnapshots {
    promotions: { type: string; value: unknown; resolvedAmountNet: number }[];
    promoCode: {
        durationType: string | null;
        durationValue: number | null;
        resolvedAmountNet: number;
    } | null;
    /**
     * The price a retirement's switch holds until the date the subscriber was
     * told: the difference to the version they left, taken off each period on
     * the version they switched to that starts before then (`SC-PRIC-063`).
     */
    priceHold: { planVersionId: string; until: Date; resolvedAmountNet: number } | null;
}

/**
 * The promotions and the promo code a generated discount line was built from,
 * or null for a line that carries none — one an application wrote itself.
 */
function discountSnapshotsOf(line: ContractLineItemRecord): DiscountSnapshots | null {
    const metadata = line.metadata;
    if (!isRecord(metadata) || metadata.generated !== true) return null;
    const promotions = Array.isArray(metadata.promotionSnapshots)
        ? metadata.promotionSnapshots.filter(isRecord).map((snapshot) => ({
              type: typeof snapshot.type === 'string' ? snapshot.type : '',
              value: snapshot.value,
              resolvedAmountNet: numberOr0(snapshot.resolvedAmountNet),
          }))
        : [];
    const code = isRecord(metadata.promoCodeSnapshot) ? metadata.promoCodeSnapshot : null;
    return {
        promotions,
        promoCode: code
            ? {
                  durationType: typeof code.durationType === 'string' ? code.durationType : null,
                  durationValue: typeof code.durationValue === 'number' ? code.durationValue : null,
                  resolvedAmountNet: numberOr0(code.resolvedAmountNet),
              }
            : null,
        priceHold: priceHoldOf(metadata.priceHold),
    };
}

function priceHoldOf(value: unknown): DiscountSnapshots['priceHold'] {
    if (!isRecord(value)) return null;
    if (typeof value.planVersionId !== 'string' || typeof value.until !== 'string') return null;
    const until = new Date(value.until);
    if (Number.isNaN(until.getTime())) return null;
    return {
        planVersionId: value.planVersionId,
        until,
        resolvedAmountNet: numberOr0(value.resolvedAmountNet),
    };
}

function promotionMonths(value: unknown): number | null {
    if (typeof value === 'number') return value;
    if (isRecord(value) && typeof value.months === 'number') return value.months;
    return null;
}

// ── Periods ──────────────────────────────────────────────────────────────

/**
 * The periods of one source still to charge: from `from` — where the journal
 * left off, or where the source's chain begins — up to and including the
 * window it is in now, each a whole cycle on the plan's day. None that starts
 * after `now`, or at or after `endsAt`.
 *
 * A window a renewal skipped ahead of is walked cycle by cycle. A walk that
 * does not land on the window's start — the window was opened afresh, as a
 * plan change into a longer rhythm does — stops short rather than inventing a
 * period of a length nobody agreed to. Landing on the window's day is landing
 * on it: where the clocks skip the hour of a boundary, the walk goes on from
 * the later hour shown there, and the window may keep the earlier one.
 */
function periodsToCharge(args: {
    window: ChargePeriod;
    from: Date;
    cycle: BillingCycle;
    calendar: BillingCalendar;
    input: ChargeDerivationInput;
    endsAt: Date | null;
}): ChargePeriod[] {
    const { window, from, cycle, calendar, input, endsAt } = args;
    const isSameDay = (a: Date, b: Date) =>
        dayInZone(a, calendar.timeZone) === dayInZone(b, calendar.timeZone);
    const periods: ChargePeriod[] = [];
    let start = from;
    for (let step = 0; step < MAX_CYCLES && start < window.start; step++) {
        const next = advanceOneCycle(start, cycle, calendar);
        const lands = next > window.start && isSameDay(next, window.start);
        const end = lands ? window.start : next;
        if (end > window.start) break;
        periods.push({ start, end });
        start = end;
    }
    if (from <= window.start) periods.push(window);
    return periods.filter((period) => isChargeable(period, input, endsAt));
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
 * The first boundary after `start` on the chain that leads to `window`, walked
 * back from it: where the first period of a booking begun at `start` ends.
 *
 * `startsOnABoundary` says that `start` is itself one of the plan's, where a
 * booking made before the account begins joins it. Walked back, that boundary
 * can show a later hour of the same day than it has — the clocks skipped its
 * hour since — and is `start` all the same, not a boundary minutes after it.
 */
function firstBoundaryAfter(
    window: ChargePeriod,
    start: Date,
    cycle: BillingCycle,
    calendar: BillingCalendar,
    { startsOnABoundary }: { startsOnABoundary: boolean },
): Date {
    if (window.start <= start) return window.end;
    const { timeZone } = calendar;
    const isStart = (boundary: Date) =>
        startsOnABoundary && dayInZone(boundary, timeZone) === dayInZone(start, timeZone);
    let boundary = window.start;
    for (let step = 0; step < MAX_CYCLES; step++) {
        const before = retreatOneCycle(boundary, cycle, calendar);
        if (before <= start || isStart(before)) break;
        boundary = before;
    }
    return boundary;
}

/**
 * Where the plan's periods charged so far end, each where it stopped being the
 * subscription's own (`endOfPlanPeriod`): a period a change replaced the rest
 * of ends where the change opened its own.
 */
function lastPlanPeriodEnd(input: ChargeDerivationInput): Date | null {
    const periods = planPeriods(input, input.written, new Set());
    return periods.reduce<Date | null>((last, period) => {
        const end = endOfPlanPeriod(period, periods);
        return !last || end > last ? end : last;
    }, null);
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

/**
 * The start of the first plan period an agreement applies to, among those
 * already written and those about to be: one that ends after the contract
 * recording it took effect, and either starts after that or is priced by it. A
 * period that began under an earlier contract and is priced by it is that
 * contract's, even where the agreement was made while it ran. A period priced
 * by a contract that `concluded` replaced before it began is priced by the same
 * agreement.
 */
function firstPeriodConcludedFor(
    concluded: ContractCharged,
    periods: readonly PlanPeriod[],
    contracts: readonly ContractCharged[],
): Date | null {
    const at = concluded.effectiveFrom;
    const agreement = new Set([
        concluded.id,
        ...contracts
            .filter((other) => neverInForce(other) && sameInstant(other.effectiveFrom, at))
            .map((other) => other.id),
    ]);
    let first: Date | null = null;
    for (const { charge } of periods) {
        if (charge.periodEnd <= at) continue;
        if (charge.periodStart < at && !agreement.has(charge.contractId)) continue;
        if (!first || charge.periodStart < first) first = charge.periodStart;
    }
    return first;
}

/** How many whole cycles lie between `from` and `to`, or null where `to` is not on the walk. */
function cyclesBetween(
    from: Date,
    to: Date,
    cycle: BillingCycle,
    calendar: BillingCalendar,
): number | null {
    let at = from;
    for (let step = 0; step < MAX_CYCLES; step++) {
        if (at.getTime() === to.getTime()) return step;
        if (at > to) return null;
        at = advanceOneCycle(at, cycle, calendar);
    }
    return null;
}

function monthsAfter(from: Date, months: number, calendar: BillingCalendar): Date {
    const { timeZone } = calendar;
    const stepping = {
        timeZone,
        anchorDay: calendar.anchorDay ?? dayOfMonthInZone(from, timeZone),
    };
    let at = from;
    for (let step = 0; step < months; step++) {
        at = advanceOneCycle(at, 'MONTHLY', stepping);
    }
    return at;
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
 * Except where a move has taken the line in force off the subscription, or off
 * the booking, by the time the period starts (`retiredBy`): a retirement's, or
 * a booking's switch taken for the end of its term. The period is the new
 * version's from that moment, and the move to it is written by a run that comes
 * some time after: only the contract that move writes — marked with it — prices
 * the period, however late it came, and the period stays uncharged until it
 * exists. Any other contract written in between prices from its own start only,
 * so a change the subscriber makes weeks later does not reach back over time
 * they spent on the version being left.
 */
function lineFor(
    contracts: readonly ContractCharged[],
    period: ChargePeriod,
    matches: (line: ContractLineItemRecord) => boolean,
    retiredBy: LeftBy = () => null,
): { contract: ContractCharged; line: ContractLineItemRecord } | null {
    const inForce = contractInForce(contracts, period.start);
    const inForceLine = inForce?.lineItems.find(matches);
    const awaited = inForceLine ? retiredBy(inForceLine, period) : null;
    if (inForce && inForceLine && !awaited) return { contract: inForce, line: inForceLine };
    for (const contract of [...contracts].sort(byEffectiveFrom)) {
        if (contract.status === 'scheduled' || neverInForce(contract)) continue;
        if (contract.effectiveFrom < period.start) continue;
        if (!awaited && contract.effectiveFrom >= period.end) continue;
        const line = contract.lineItems.find(matches);
        if (!line) continue;
        const prices = awaited ? awaited.marks(line) : retiredBy(line, period) === null;
        if (prices) return { contract, line };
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

/** The retirement that takes a plan line off the subscription by the start of a period, or null. */
function retiredLines(input: ChargeDerivationInput): LeftBy {
    const retired = input.retired ?? [];
    return (line, period) => {
        if (line.kind !== 'plan') return null;
        const by = retired.find(
            (version) =>
                version.planVersionId === line.sourceVersionId && version.from <= period.start,
        );
        return by ? { marks: (other) => isWrittenBy(other, by.retirementId) } : null;
    };
}

/** Whether a retirement wrote the plan line: its move, or the switch it offers. */
function isRetirementLine(line: ContractLineItemRecord): boolean {
    return isRecord(line.metadata) && typeof line.metadata.retirementId === 'string';
}

/** Whether the retirement `retirementId` wrote the line: a plan line, or an add-on's. */
function isWrittenBy(line: ContractLineItemRecord, retirementId: string): boolean {
    return isRecord(line.metadata) && line.metadata.retirementId === retirementId;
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

function byEffectiveFrom(a: ContractCharged, b: ContractCharged): number {
    return a.effectiveFrom.getTime() - b.effectiveFrom.getTime();
}

// ── Helpers ──────────────────────────────────────────────────────────────

function windowOf(start: Date | null, end: Date | null): ChargePeriod | null {
    return start && end && start < end ? { start, end } : null;
}

function laterOf(a: Date, b: Date): Date {
    return b > a ? b : a;
}

function firstPeriodStart(periods: readonly PlanPeriod[]): Date | null {
    return periods.reduce<Date | null>(
        (first, { charge }) => (!first || charge.periodStart < first ? charge.periodStart : first),
        null,
    );
}

function holds(period: ChargePeriod, at: Date | null): boolean {
    return at !== null && period.start <= at && at < period.end;
}

function earlierOf(a: Date | null, b: Date | null): Date | null {
    if (!a) return b;
    if (!b) return a;
    return a < b ? a : b;
}

function rhythmOf(cycle: BillingCycle): Rhythm {
    return cycle === 'YEARLY' ? 'yearly' : 'monthly';
}
