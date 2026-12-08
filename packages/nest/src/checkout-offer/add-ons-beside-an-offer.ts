// The add-ons a tenant has running as it concludes a checkout offer that does
// not name them — booked in a trial, before any contract. Those the offer's
// plan and add-ons, with the add-ons that stay, hold whole are held by the
// offer (`addOnsAnOfferEnds`) and end with its conclusion; every other one
// runs on and is a line of the contract the offer concludes. Nothing else names it: the journal writes a
// contract again only for a booking that began after the contract in force,
// so a booking left off this one would run uncharged until the next change.

import { UnprocessableEntityException } from '@nestjs/common';
import {
    addOnsAnOfferEnds,
    daysAround,
    type AddOnEnding,
    type AddOnOverlappingView,
    type BillingCycle,
    type BundleVersionRow,
    type CheckoutOfferRow,
    type RunningAddOn,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
} from '@saasicat/core';

import { holdersNamed } from '../billing/add-on-covered.js';
import { addOnMisfits, misfitRefusal } from '../billing/add-on-fits-plan.js';
import { canBringForward, declaredEndOf } from '../billing/end-a-booking.js';
import { sameAddOn } from '../billing/add-on-already-booked.js';
import { resolveBundlePriceNet } from '../billing/bundle-price.js';
import type { PricedContractLineItem } from '../subscription-contract/contract-line-item-money.js';
import type { HeldByAnOffer } from './checkout-offer-pricing.js';
import { wireCycle } from './checkout-offer-pricing.js';

/** A booking of the tenant's still running, and the version it is on. */
export interface BookedAddOn {
    readonly booking: SubscriptionBundleRecord;
    readonly version: BundleVersionRow;
}

/** A running add-on as the rule weighs it, with the booking and version it came from. */
interface Weighed extends RunningAddOn, BookedAddOn {
    readonly label: string;
}

/** What concluding an offer does to the add-ons running beside it. */
export interface AddOnsBesideAnOffer {
    /** Those the offer holds whole, in the order they are weighed, with what holds each. */
    readonly held: readonly AddOnEnding<Weighed, Weighed | BundleVersionRow>[];
    /** Those that run on, each as the line the offer's contract names it with. */
    readonly lines: readonly PricedContractLineItem[];
}

/** A running add-on a conclusion ends, and what includes it, by name. */
export interface AddOnAnOfferIncludes {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    readonly coveredBy: string;
}

/** What a conclusion does to the add-ons it holds whole, at the moment they end. */
export interface AddOnsAnOfferEndsAt {
    /** Those it ends, or cancels for the later day its contract takes effect. */
    readonly ending: readonly AddOnAnOfferIncludes[];
    /** Those cancelled for later than that, which the store cannot end sooner: they run to their day. */
    readonly overlapping: readonly AddOnOverlappingView[];
}

/**
 * Which of the add-ons `held` whole by an offer end at `at` — the moment of
 * the conclusion, or the later one its contract takes effect at — and which
 * run on to a day of their own. One cancelled for a day no later than `at`
 * ends then by itself and is in neither; one cancelled for a later day is
 * brought forward where the store `bookings` can (`canBringForward`), and
 * otherwise runs to that day, free of charge, as the contract names no line
 * for it.
 */
export function addOnsAnOfferEndsAt(
    held: AddOnsBesideAnOffer['held'],
    {
        planName,
        at,
        zone,
        bookings,
    }: {
        readonly planName: string;
        readonly at: Date;
        readonly zone: string;
        readonly bookings: Pick<SubscriptionBundleRepository, 'endNow'> | null;
    },
): AddOnsAnOfferEndsAt {
    const ending: AddOnAnOfferIncludes[] = [];
    const overlapping: AddOnOverlappingView[] = [];
    for (const { addOn, coverage } of held) {
        const { booking } = addOn;
        const named = {
            subscriptionBundleId: booking.id,
            bundleName: addOn.label,
            coveredBy: holdersNamed(planName, coverage),
        };
        const declared = declaredEndOf(booking);
        if (declared && declared <= at) continue;
        if (!declared || (bookings && canBringForward(bookings, booking))) {
            ending.push(named);
            continue;
        }
        overlapping.push({ ...named, lastDay: daysAround(declared, zone).until });
    }
    return { ending, overlapping };
}

/**
 * Which of the add-ons `running` the offer holds whole, and the contract
 * lines of those it does not. A booking of an add-on the offer names is the
 * offer's own and neither. Throws the refusal a booking gets where one that
 * runs on cannot run beside the offer's plan — not allowed beside it, no
 * price for it in the booking's rhythm, or a longer rhythm than the plan's —
 * since its contract could not say what it costs.
 */
export function addOnsBesideAnOffer(
    offer: Pick<CheckoutOfferRow, 'planKey' | 'billingCycle'>,
    holds: HeldByAnOffer,
    running: readonly BookedAddOn[],
): AddOnsBesideAnOffer {
    const planCycle = wireCycle(offer.billingCycle);
    const beside = besideTheOffer(offer, holds, running);
    const held = addOnsAnOfferEnds({ plan: holds.plan, offered: holds.offered, running: beside });
    const ending = new Set(held.map(({ addOn }) => addOn));
    const lines = beside
        .filter((addOn) => !ending.has(addOn))
        .map((addOn) => lineOf(addOn, offer.planKey, planCycle));
    return { held, lines };
}

/**
 * Which of the add-ons `running` the offer holds whole, as
 * `addOnsBesideAnOffer` weighs them, without asking whether the others could
 * run beside its plan: what a conclusion that stands still includes.
 */
export function addOnsAnOfferHolds(
    offer: Pick<CheckoutOfferRow, 'planKey' | 'billingCycle'>,
    holds: HeldByAnOffer,
    running: readonly BookedAddOn[],
): AddOnsBesideAnOffer['held'] {
    return addOnsAnOfferEnds({
        plan: holds.plan,
        offered: holds.offered,
        running: besideTheOffer(offer, holds, running),
    });
}

/** The add-ons `running` that are not the offer's own, weighed beside its plan. */
function besideTheOffer(
    offer: Pick<CheckoutOfferRow, 'planKey' | 'billingCycle'>,
    holds: HeldByAnOffer,
    running: readonly BookedAddOn[],
): Weighed[] {
    const planCycle = wireCycle(offer.billingCycle);
    return running
        .filter(({ version }) => !holds.offered.some((named) => sameAddOn(named, version)))
        .map((entry) => weighed(entry, offer.planKey, planCycle));
}

function weighed(
    { booking, version }: BookedAddOn,
    planKey: string,
    planCycle: BillingCycle,
): Weighed {
    const billingCycle = booking.billingCycle ?? planCycle;
    return {
        booking,
        version,
        subscriptionBundleId: booking.id,
        label: version.label,
        features: version.features,
        quotas: version.quotas,
        priceNet: resolveBundlePriceNet(version, planKey, billingCycle) ?? 0,
        billingCycle,
        startedAt: booking.startedAt,
        cancelled: booking.canceledAt !== null,
    };
}

/** The line an add-on running beside the offer has in its contract, as a contract freeze writes it. */
function lineOf(addOn: Weighed, planKey: string, planCycle: BillingCycle): PricedContractLineItem {
    const { booking, version, billingCycle } = addOn;
    const plan = { planKey, billingCycle: planCycle };
    const [misfit] = addOnMisfits(version, plan, billingCycle);
    if (misfit) {
        throw new UnprocessableEntityException(misfitRefusal(misfit, version, plan, billingCycle));
    }
    return {
        kind: 'bundle',
        sourceKey: version.bundleKey,
        // The charge journal finds the booking's line by it.
        sourceVersionId: version.id,
        titleSnapshot: version.label,
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet: resolveBundlePriceNet(version, planKey, billingCycle) ?? 0,
        billingCycle: billingCycle === 'YEARLY' ? 'yearly' : 'monthly',
        minimumTermUntil: booking.minimumTermEndsAt,
        featuresSnapshot: [...version.features],
        quotaEffectsSnapshot: { ...version.quotas },
        metadata: null,
    };
}
