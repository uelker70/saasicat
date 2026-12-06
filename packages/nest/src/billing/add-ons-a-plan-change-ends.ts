// What a plan change made now does to the add-ons running beside it: those the
// plan it binds holds whole end with it, and the unused rest of what was
// charged for them is credited on the invoice of the change; one cancelled for
// later that the store cannot end sooner runs on, paid twice; one that adds to
// a quota stays for it. Read for the preview, which the route writes from, so
// both name the same bookings — and credited by the derivation that writes.

import {
    BILLING_ERROR_CODES,
    addOnsAChangeEnds,
    addOnsAChangeKeepsForTheirQuota,
    daysAround,
    sumToCents,
    toCents,
    type BillingCycle,
    type BundleCoverage,
    type BundleRepository,
    type BundleVersionRow,
    type RunningAddOn,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
} from '@saasicat/core';

import { resolveBundlePriceNet } from './bundle-price.js';
import type { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { canBringForward, declaredEndOf } from './end-a-booking.js';
import type { PlanChangePreviewIssue } from './plan-change-preview.service.js';

/** An add-on a change ends as it takes effect, with what it credits. */
export interface AddOnEndingWithChange {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    /** What includes every feature of it now: the plan, then each add-on that stays. */
    readonly coveredBy: string;
    readonly endsAt: Date;
    /** The unused rest of what was charged for it, net; 0 where nothing was. */
    readonly creditNet: number;
}

/** An add-on cancelled for later that the change cannot end sooner: paid twice until it ends. */
export interface AddOnOverlapping {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    readonly coveredBy: string;
    /** The last day it runs, in the installation's zone. */
    readonly lastDay: string;
}

/** What a plan change made now does to the add-ons beside it, as its preview says it. */
export interface AddOnsOfAPlanChange {
    readonly addOnsEnding: AddOnEndingWithChange[];
    readonly addOnsOverlapping: AddOnOverlapping[];
    /** The currency of the credits; null where nothing is credited. */
    readonly creditCurrency: string | null;
    /** What the change costs less what it credits, never below 0. */
    readonly dueNet: number;
    /** What the credits leave over once the change is paid: credited to the account. */
    readonly creditToAccountNet: number;
    /** The hints that say each of it. */
    readonly warnings: PlanChangePreviewIssue[];
}

/** What reads the add-ons and credits them. */
export interface AddOnsOfAPlanChangePorts {
    readonly bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription' | 'endNow'>;
    readonly bundles: Pick<BundleRepository, 'findVersionById'> | null;
    /** Without the journal nothing is credited. */
    readonly charges: Pick<SubscriberChargeService, 'creditOfEnding'> | null;
}

/** The change, as the preview decided it. */
export interface PlanChangeBesideAddOns {
    readonly tenantId: string;
    readonly subscription: {
        readonly id: string;
        readonly plan: string;
        readonly billingCycle: BillingCycle;
    };
    /** The plan it binds, by the name the subscriber knows, with the features of that version. */
    readonly target: { readonly name: string; readonly features: readonly string[] };
    /** A change of rhythm alone keeps the version, and ends nothing. */
    readonly keepsVersion: boolean;
    readonly at: Date;
    /** What the change itself costs, net, before anything is credited. */
    readonly chargeNet: number;
    /** The zone the last day of an add-on is told in. */
    readonly zone: string;
}

/** What a change that touches no add-on says of them. */
export function noAddOnsOf(chargeNet: number): AddOnsOfAPlanChange {
    return {
        addOnsEnding: [],
        addOnsOverlapping: [],
        creditCurrency: null,
        dueNet: chargeNet,
        creditToAccountNet: 0,
        warnings: [],
    };
}

interface Running extends RunningAddOn {
    readonly booking: SubscriptionBundleRecord;
    readonly label: string;
}

/**
 * What the change does to the add-ons running at its moment: which end, which
 * run on paid twice, which stay for their quota, what the endings credit and
 * what the change then costs. A version that cannot be read is never ended:
 * what it grants is unknown, so nothing can be said to hold it.
 */
export async function addOnsOfAPlanChange(
    ports: AddOnsOfAPlanChangePorts,
    change: PlanChangeBesideAddOns,
): Promise<AddOnsOfAPlanChange> {
    const running = await runningAt(ports, change);
    const weighed = { target: change.target, keepsVersion: change.keepsVersion, running };
    const addOnsEnding: AddOnEndingWithChange[] = [];
    const addOnsOverlapping: AddOnOverlapping[] = [];
    const warnings: PlanChangePreviewIssue[] = [];
    let currency: string | null = null;
    for (const { addOn, coverage } of addOnsAChangeEnds(weighed)) {
        const bundleName = addOn.label;
        const coveredBy = holdersNamed(change.target.name, coverage);
        const declared = declaredEndOf(addOn.booking);
        if (declared && !canBringForward(ports.bookings, addOn.booking)) {
            const { until: lastDay } = daysAround(declared, change.zone);
            addOnsOverlapping.push({
                subscriptionBundleId: addOn.subscriptionBundleId,
                bundleName,
                coveredBy,
                lastDay,
            });
            warnings.push({
                code: BILLING_ERROR_CODES.ADD_ON_OVERLAPS_UNTIL,
                message: `${bundleName} is cancelled and runs until ${lastDay}; until then you pay for its features twice, once in ${coveredBy}.`,
                params: { bundleName, coveredBy, lastDay },
                dayParams: ['lastDay'],
            });
            continue;
        }
        const credit = (await ports.charges?.creditOfEnding(
            change.tenantId,
            [addOn.subscriptionBundleId],
            change.at,
        )) ?? { creditNet: 0, currency: null };
        currency ??= credit.currency;
        addOnsEnding.push({
            subscriptionBundleId: addOn.subscriptionBundleId,
            bundleName,
            coveredBy,
            endsAt: change.at,
            creditNet: credit.creditNet,
        });
        warnings.push(endingHint(bundleName, coveredBy, credit));
    }
    for (const { addOn, coverage } of addOnsAChangeKeepsForTheirQuota(weighed)) {
        const bundleName = addOn.label;
        const coveredBy = holdersNamed(change.target.name, coverage);
        warnings.push({
            code: BILLING_ERROR_CODES.ADD_ON_FEATURES_IN_PLAN,
            message: `${coveredBy} already includes every feature of ${bundleName}. ${bundleName} carries on for the quota it adds.`,
            params: { bundleName, coveredBy },
        });
    }
    const balance = sumToCents(
        change.chargeNet,
        ...addOnsEnding.map((ending) => -ending.creditNet),
    );
    return {
        addOnsEnding,
        addOnsOverlapping,
        creditCurrency: currency,
        dueNet: Math.max(balance, 0),
        creditToAccountNet: Math.max(-balance, 0),
        warnings,
    };
}

/**
 * The bookings running at the change's moment, as the rule weighs them: the
 * version each is on, its price beside the plan it runs on now in its own
 * rhythm — what weighs it against the others — and what it adds to quotas.
 */
async function runningAt(
    ports: AddOnsOfAPlanChangePorts,
    { subscription, at }: PlanChangeBesideAddOns,
): Promise<Running[]> {
    const bookings = await ports.bookings.listActiveBySubscription(subscription.id, at);
    const running: Running[] = [];
    for (const booking of bookings) {
        const version = await ports.bundles?.findVersionById(booking.bundleVersionId);
        if (!version) continue;
        running.push(runningOf(booking, version, subscription));
    }
    return running;
}

function runningOf(
    booking: SubscriptionBundleRecord,
    version: BundleVersionRow,
    subscription: PlanChangeBesideAddOns['subscription'],
): Running {
    const billingCycle = booking.billingCycle ?? subscription.billingCycle;
    return {
        booking,
        subscriptionBundleId: booking.id,
        label: version.label,
        features: version.features,
        quotas: version.quotas,
        priceNet: resolveBundlePriceNet(version, subscription.plan, billingCycle) ?? 0,
        billingCycle,
        startedAt: booking.startedAt,
    };
}

/** What includes an add-on's features, named: the plan first, then each add-on that stays. */
function holdersNamed(planName: string, coverage: BundleCoverage<Running>): string {
    return [
        ...(coverage.byPlan ? [planName] : []),
        ...coverage.byBundles.map((bundle) => bundle.label),
    ].join(', ');
}

/** The hint for an add-on that ends: with what it credits, or that nothing is left to credit. */
function endingHint(
    bundleName: string,
    coveredBy: string,
    credit: { creditNet: number; currency: string | null },
): PlanChangePreviewIssue {
    if (toCents(credit.creditNet) === 0 || credit.currency === null) {
        return {
            code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT,
            message: `${bundleName} is included in ${coveredBy}, so your add-on ends with this change.`,
            params: { bundleName, coveredBy },
        };
    }
    const creditNet = credit.creditNet.toFixed(2);
    const { currency } = credit;
    return {
        code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_CHANGE,
        message: `${bundleName} is included in ${coveredBy}. Your add-on ends with this change, and we credit you ${creditNet} ${currency} of what you paid for it.`,
        params: { bundleName, coveredBy, creditNet, currency },
    };
}
