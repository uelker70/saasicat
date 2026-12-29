// What the early switch of a plan holds of the prices of the add-ons beside it
// (`SC-BUN-116`): each one that costs more beside the replacement goes on
// costing what it cost, until the date the subscriber was told.
//
// The price hangs on the version the booking is on, and a booking can move to
// another one before the date: by a retirement of its own, or by a switch the
// tenant scheduled. What is held is then worked out anew for that version, from
// the same two plans: the replacement, and the plan the subscription left.
//
// Held by the contract, beside the replacement and in the rhythm of the booking.
// Beside another plan, on a dearer version the tenant takes themselves, in
// another rhythm and for a later booking the add-on costs what it is shown at. A
// newer version that costs no more is offered as costing nothing (`SC-BUN-107`),
// so the price held goes on.

import {
    dayInZone,
    sumToCents,
    type AddOnPriceHeld,
    type BillingCycle,
    type BundleRepository,
    type BundleVersionRow,
    type SubscriptionBundleRecord,
    type SubscriptionContractRepository,
} from '@saasicat/core';

import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import type { AddOnAhead } from './add-on-fits-plan.js';
import {
    firstPeriodAtTheNewPrice,
    type MoveToTheReplacement,
} from './add-on-prices-at-retirement.js';
import {
    scheduledSwitchOf,
    toldRetirementOf,
    versionIdAt,
    versionsAheadOf,
} from './add-on-version-at.js';
import { resolveBundlePriceNet } from './bundle-price.js';
import { bookingOverBy, bookingPeriodEndOf } from './bundle-retirement-reach.js';
import { addOnHoldOf, planKeyOf, type AddOnHold } from './charges/charge-entries.js';
import type { AddOnPriceHold } from './contract-freeze.tokens.js';
import { lastDayBefore, rhythmAt, type RetiringSubscription } from './retirement-reach.js';

/** The plan an add-on is held beside, and the one whose price it is held at, by key. */
export interface PlansOfAHold {
    readonly beside: string;
    readonly asBeside: string;
}

/**
 * What of the price of `version` is held for a period of `cycle`: what it costs
 * more beside the replacement than beside the plan left. Null where it costs
 * the same or less, or has no price beside one of them.
 */
export function differenceHeld(
    version: BundleVersionRow,
    { beside, asBeside }: PlansOfAHold,
    cycle: BillingCycle,
): number | null {
    const there = resolveBundlePriceNet(version, beside, cycle);
    const left = resolveBundlePriceNet(version, asBeside, cycle);
    if (there === null || left === null || there <= left) return null;
    return sumToCents(there, -left);
}

/**
 * What of the price of `taken` is held for a period of `cycle`, a newer version
 * the tenant takes at once for `left`, of whose price `heldNet` is held: enough
 * that the add-on costs no more than it did, nor than beside the plan left. Null
 * where nothing is, as for a version dearer than `left` beside the replacement,
 * which costs what it was offered at.
 */
export function differenceHeldOnTaking(
    taken: BundleVersionRow,
    { left, heldNet }: { readonly left: BundleVersionRow; readonly heldNet: number },
    { beside, asBeside }: PlansOfAHold,
    cycle: BillingCycle,
): number | null {
    const priceNet = resolveBundlePriceNet(taken, beside, cycle);
    const before = resolveBundlePriceNet(left, beside, cycle);
    if (priceNet === null || before === null || priceNet > before) return null;
    const paid = sumToCents(before, -heldNet);
    const goesOnNet = Math.min(paid, resolveBundlePriceNet(taken, asBeside, cycle) ?? paid);
    return priceNet > goesOnNet ? sumToCents(priceNet, -goesOnNet) : null;
}

/** What the switch of a plan holds of the add-ons beside it. */
export interface AddOnPricesHeld {
    /** For the contract the switch writes. */
    readonly holds: readonly AddOnPriceHold[];
    /** For the subscriber, before they switch. */
    readonly shown: readonly AddOnPriceHeld[];
}

/** What an installation without add-ons, or a replacement of the same plan, holds. */
export const NO_ADD_ON_HELD: AddOnPricesHeld = { holds: [], shown: [] };

/**
 * What a switch of `sub` at `now` onto the plan of `move`, whose date it is
 * told, holds of the prices of `bookings`, those running that the switch does
 * not end. `told` are the retirements of their own the bookings were told of.
 *
 * One cancelled for later is held as well, since the cancellation can be
 * undone; it is shown only where it lives to see the other price.
 */
export async function addOnPricesHeldBy(
    move: MoveToTheReplacement,
    sub: RetiringSubscription,
    bookings: readonly SubscriptionBundleRecord[],
    { now, ...sources }: SourcesOfAHold & { readonly now: Date },
): Promise<AddOnPricesHeld> {
    if (move.planKey === sub.plan) return NO_ADD_ON_HELD;
    const holds: AddOnPriceHold[] = [];
    const shown: AddOnPriceHeld[] = [];
    for (const booking of bookings) {
        const version = await sources.versions.findVersionById(booking.bundleVersionId);
        const billingCycle = booking.billingCycle ?? rhythmAt(sub, move.at);
        const plans = { beside: move.planKey, asBeside: sub.plan };
        const amountNet = version && differenceHeld(version, plans, billingCycle);
        if (!version || amountNet === null) continue;
        holds.push({
            subscriptionBundleId: booking.id,
            bundleVersionId: version.id,
            amountNet,
            until: move.at,
            lastDay: lastDayBefore(move.at, sources.timeZone),
            heldAsBeside: sub.plan,
        });
        shown.push(
            ...(await pricesShown({ booking, version, billingCycle, sub, move, now }, sources)),
        );
    }
    return { holds, shown };
}

interface SourcesOfAHold {
    readonly versions: Pick<BundleRepository, 'findVersionById'>;
    readonly told: readonly AddOnAhead[];
    readonly timeZone: string;
}

/**
 * Each price of the booking the switch holds, up to the day before the next:
 * the one of the version it is on, and of the version it is known to move to
 * before the date (`versionsAheadOf`). A step whose day has passed counts as
 * made, and one whose price no day before the other price is charged is not
 * named. Nothing after a version whose price is not held.
 */
async function pricesShown(
    {
        booking,
        version,
        billingCycle,
        sub,
        move,
        now,
    }: {
        readonly booking: SubscriptionBundleRecord;
        readonly version: BundleVersionRow;
        readonly billingCycle: BillingCycle;
        readonly sub: RetiringSubscription;
        readonly move: MoveToTheReplacement;
        readonly now: Date;
    },
    { versions, told, timeZone }: SourcesOfAHold,
): Promise<AddOnPriceHeld[]> {
    const plans = { beside: move.planKey, asBeside: sub.plan };
    const priceBeside = (one: BundleVersionRow, planKey: string) =>
        resolveBundlePriceNet(one, planKey, billingCycle);
    const shown: AddOnPriceHeld[] = [];
    const from = firstPeriodAtTheNewPrice(booking, sub, move, timeZone);
    const landsAt = cancellationLandsAt(sub);
    const switched = scheduledSwitchOf(booking)?.replacementBundleVersionId;
    let on = version;
    /**
     * When `next` costs its price: from the booking's next period, since a
     * retirement charges nothing more for one that runs and nothing is paid
     * back. A dearer version the tenant took costs it at once: the difference
     * for the rest of the period is charged.
     */
    const costsItsPriceFrom = (at: Date, next: BundleVersionRow, priceNet: number | null): Date => {
        const heldNet = priceBeside(on, plans.asBeside);
        const isDearer = priceNet !== null && heldNet !== null && priceNet > heldNet;
        return next.id === switched && isDearer
            ? at
            : (bookingPeriodEndOf(booking, sub, at, timeZone) ?? at);
    };
    const until = (start: Date, priceNet: number | null): void => {
        const heldNet = priceBeside(on, plans.asBeside);
        if (heldNet === null || priceNet === null || heldNet === priceNet) return;
        shown.push({
            subscriptionBundleId: booking.id,
            bundleName: on.label,
            billingCycle,
            held: { priceNet: heldNet, lastDay: lastDayBefore(start, timeZone) },
            priceNet,
            from: dayInZone(start, timeZone),
        });
    };

    for (const step of versionsAheadOf(booking, toldRetirementOf(booking, told))) {
        const at = new Date(step.effectiveAt);
        if (at >= move.at || bookingOverBy(booking, landsAt, at)) break;
        const next = await versions.findVersionById(step.replacementBundleVersionId);
        if (!next) return shown;
        const isHeld = differenceHeld(next, plans, billingCycle) !== null;
        if (at > now) {
            const priceNet = priceBeside(next, isHeld ? plans.asBeside : plans.beside);
            const start = costsItsPriceFrom(at, next, priceNet);
            if (bookingOverBy(booking, landsAt, start)) return shown;
            // No period begins at its price before those at the other one.
            if (from && start >= from) break;
            until(start, priceNet);
        }
        if (!isHeld) return shown;
        on = next;
    }
    if (!from) return shown;
    const then = await versions.findVersionById(versionIdAt(booking, from, told));
    if (then) until(from, priceBeside(then, plans.beside));
    return shown;
}

/** Whose early switch holds an add-on's price: its own, or that of the plan beside it. */
export type HeldBySwitchOf = 'add-on' | 'plan';

/**
 * Whether the contract of the tenant in force at `now` holds a price for one of
 * `bookings`, on the version it is on, by an early switch of `by`. Nothing is
 * held where no contract is, or none is kept.
 */
export async function holdsAnAddOnPrice(
    contracts: Pick<SubscriptionContractRepository, 'findActiveByTenantId'> | null,
    tenantId: string,
    bookings: readonly Pick<SubscriptionBundleRecord, 'id' | 'bundleVersionId'>[],
    by: HeldBySwitchOf,
    now: Date,
): Promise<boolean> {
    const contract = await contracts?.findActiveByTenantId(tenantId, now);
    if (!contract) return false;
    const planKey = planKeyOf(contract);
    const isHeldBy = ({ besidePlan }: AddOnHold) =>
        by === 'plan' ? besidePlan !== null && besidePlan === planKey : besidePlan === null;
    return contract.lineItems.some((line) => {
        const hold = addOnHoldOf(line);
        return (
            hold !== null &&
            isHeldBy(hold) &&
            hold.until > now &&
            bookings.some(
                ({ id, bundleVersionId }) =>
                    id === hold.subscriptionBundleId && bundleVersionId === hold.bundleVersionId,
            )
        );
    });
}
