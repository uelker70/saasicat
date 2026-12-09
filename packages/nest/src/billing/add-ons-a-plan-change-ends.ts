// What a plan change or an add-on booking made now does to the add-ons running
// beside it. Those the plan a change binds holds whole end with it, as do those
// a booking is the occasion to hold whole (`addOnsABookingEnds`), and the
// unused rest of what was charged for them is credited on the invoice of the
// change; one cancelled for later that the store cannot end sooner runs on,
// paid twice; one that adds to a quota stays for it. A change scheduled for a
// later moment names the add-ons that will end when it takes effect, and
// credits nothing (`addOnsOfAScheduledChange`); the run that makes it reads
// them again on that day. Read for the preview, which the route writes from,
// so both name the same bookings — and credited by the derivation that writes.

import {
    BILLING_ERROR_CODES,
    addOnsABookingEnds,
    addOnsAChangeEnds,
    addOnsAChangeKeepsForTheirQuota,
    dayInZone,
    daysAround,
    sumToCents,
    toCents,
    type AddOnEnding,
    type AddOnKeptForItsQuotaView,
    type AddOnsOfAChangeView,
    type BillingCycle,
    type BundleRepository,
    type BundleVersionRow,
    type RunningAddOn,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
} from '@saasicat/core';

import { holdersNamed, type Named } from './add-on-covered.js';
import {
    toldRetirementOf,
    versionsAheadOf,
    type AddOnAhead,
    type AddOnsAhead,
} from './add-on-fits-plan.js';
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
    /** Those it leaves running only for what they add to a quota. */
    readonly addOnsKeptForTheirQuota: AddOnKeptForItsQuotaView[];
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
    /**
     * The retirements of their add-on versions the bookings were told of,
     * which move them by their date; absent where add-on versions are not
     * retired, so none moves a booking.
     */
    readonly addOnsAhead?: AddOnsAhead | null;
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
        addOnsKeptForTheirQuota: [],
        creditCurrency: null,
        dueNet: chargeNet,
        creditToAccountNet: 0,
        warnings: [],
    };
}

/** The same, as an offer or a switch states it on the wire: each moment as an ISO instant. */
export function addOnsViewOf(addOns: AddOnsOfAPlanChange): AddOnsOfAChangeView {
    return {
        addOnsEnding: addOns.addOnsEnding.map((ending) => ({
            ...ending,
            endsAt: ending.endsAt.toISOString(),
        })),
        addOnsOverlapping: addOns.addOnsOverlapping,
        addOnsKeptForTheirQuota: addOns.addOnsKeptForTheirQuota,
        creditCurrency: addOns.creditCurrency,
        dueNet: addOns.dueNet,
        creditToAccountNet: addOns.creditToAccountNet,
    };
}

/**
 * Whether a change ends exactly the bookings a page said it would, by id: the
 * check before a switch is written, so that no subscriber is credited other
 * than they were shown.
 */
export function endsTheAddOnsShown(
    change: { readonly addOnsEnding: readonly { readonly subscriptionBundleId: string }[] },
    shown: readonly string[],
): boolean {
    const ending = new Set(change.addOnsEnding.map((ending) => ending.subscriptionBundleId));
    return ending.size === new Set(shown).size && shown.every((id) => ending.has(id));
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
    return creditedEndings(ports, change, {
        endings: addOnsAChangeEnds(weighed),
        holderName: change.target.name,
        addOnsKeptForTheirQuota: keptForTheirQuota(weighed, change.target.name),
        endingHint: changeEndingHint,
    });
}

/** The add-ons a change leaves running for their quota alone, named against `targetName`. */
function keptForTheirQuota(
    weighed: {
        readonly target: { readonly features: readonly string[] };
        readonly keepsVersion: boolean;
        readonly running: readonly Running[];
    },
    targetName: string,
): AddOnKeptForItsQuotaView[] {
    return addOnsAChangeKeepsForTheirQuota(weighed).map(({ addOn, coverage }) => ({
        subscriptionBundleId: addOn.subscriptionBundleId,
        bundleName: addOn.label,
        coveredBy: holdersNamed(targetName, coverage),
    }));
}

/**
 * What a change scheduled for a later moment — `change.at`, when it takes
 * effect — does to the add-ons that will run beside it then: those the plan it
 * binds holds whole with the add-ons that stay end at that moment, one
 * cancelled for later that the store cannot bring forward runs on to its own
 * day, paid twice, and one that adds to a quota stays for it. An add-on
 * cancelled for that moment or earlier is gone by then and is not named.
 * Nothing is credited here: read ahead, for a preview or an offer, it is an
 * announcement, and nothing is charged now; read on the day, by the run that
 * makes the change, it names what that run ends, and the account credits a
 * period already charged from then.
 */
export async function addOnsOfAScheduledChange(
    ports: AddOnsOfAPlanChangePorts,
    change: PlanChangeBesideAddOns,
): Promise<AddOnsOfAPlanChange> {
    const date = dayInZone(change.at, change.zone);
    const running = await runningAt(ports, change);
    const weighed = { target: change.target, keepsVersion: change.keepsVersion, running };
    return creditedEndings(
        { ...ports, charges: null },
        { ...change, chargeNet: 0 },
        {
            endings: addOnsAChangeEnds(weighed),
            holderName: change.target.name,
            addOnsKeptForTheirQuota: keptForTheirQuota(weighed, change.target.name),
            endingHint: (bundleName, coveredBy) => ({
                code: BILLING_ERROR_CODES.ADD_ON_ENDS_AT_SCHEDULED_CHANGE,
                message: `${coveredBy} includes every feature of ${bundleName}, so ${bundleName} ends on ${date}, when the change takes effect.`,
                params: { bundleName, coveredBy, date },
                dayParams: ['date'],
            }),
        },
    );
}

/** A booking made now, as the add-ons running beside it are weighed against it. */
export interface BookingBesideAddOns {
    readonly tenantId: string;
    readonly subscription: {
        readonly id: string;
        readonly plan: string;
        readonly billingCycle: BillingCycle;
    };
    /** The plan the subscription is bound to, by the name the subscriber knows, with its features. */
    readonly plan: { readonly name: string; readonly features: readonly string[] };
    /**
     * The add-on booked, by its name, with the features of its version; and
     * its booking where one exists — the one whose cancellation is undone —
     * which is never among those it ends.
     */
    readonly added: {
        readonly label: string;
        readonly features: readonly string[];
        readonly subscriptionBundleId?: string;
    };
    readonly at: Date;
    /** What the booking itself is charged now, net, before anything is credited. */
    readonly chargeNet: number;
    /** The zone the last day of an add-on is told in. */
    readonly zone: string;
}

/**
 * What a booking made now does to the add-ons running beside it
 * (`addOnsABookingEnds`): which end, which run on paid twice, what each
 * credits and what the booking then costs. Nothing is kept for its quota by
 * a booking — it ends only what it is the occasion for.
 */
export async function addOnsOfABooking(
    ports: AddOnsOfAPlanChangePorts,
    booking: BookingBesideAddOns,
): Promise<AddOnsOfAPlanChange> {
    const running = await runningAt(ports, booking);
    return creditedEndings(ports, booking, {
        endings: addOnsABookingEnds({ plan: booking.plan, added: booking.added, running }),
        holderName: booking.plan.name,
        addOnsKeptForTheirQuota: [],
        endingHint: bookingEndingHint,
    });
}

/** The ends a change or a booking decided, and how they are named and said. */
interface DecidedEndings {
    readonly endings: readonly AddOnEnding<Running, Named>[];
    /** What the plan in `coveredBy` is called. */
    readonly holderName: string;
    readonly addOnsKeptForTheirQuota: AddOnKeptForItsQuotaView[];
    readonly endingHint: EndingHint;
}

type EndingHint = (
    bundleName: string,
    coveredBy: string,
    credit: { creditNet: number; currency: string | null },
) => PlanChangePreviewIssue;

/**
 * Each add-on decided to end, as it ends at the moment: one cancelled for
 * later that the store cannot end sooner runs on paid twice, every other ends
 * with its unused rest credited; and what is left to pay once the credits are
 * set against what the change itself costs.
 */
async function creditedEndings(
    ports: AddOnsOfAPlanChangePorts,
    change: {
        readonly tenantId: string;
        readonly at: Date;
        readonly chargeNet: number;
        readonly zone: string;
    },
    decided: DecidedEndings,
): Promise<AddOnsOfAPlanChange> {
    const addOnsEnding: AddOnEndingWithChange[] = [];
    const addOnsOverlapping: AddOnOverlapping[] = [];
    const warnings: PlanChangePreviewIssue[] = [];
    let currency: string | null = null;
    for (const { addOn, coverage } of decided.endings) {
        const bundleName = addOn.label;
        const coveredBy = holdersNamed(decided.holderName, coverage);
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
        warnings.push(decided.endingHint(bundleName, coveredBy, credit));
    }
    warnings.push(...decided.addOnsKeptForTheirQuota.map(keptForItsQuotaHint));
    const balance = sumToCents(
        change.chargeNet,
        ...addOnsEnding.map((ending) => -ending.creditNet),
    );
    return {
        addOnsEnding,
        addOnsOverlapping,
        addOnsKeptForTheirQuota: decided.addOnsKeptForTheirQuota,
        creditCurrency: currency,
        dueNet: Math.max(balance, 0),
        creditToAccountNet: Math.max(-balance, 0),
        warnings,
    };
}

/**
 * The bookings running at the change's moment, as the rule weighs them: the
 * version each is on then, its price beside the plan it runs on now in its own
 * rhythm — what weighs it against the others — and what it adds to quotas.
 */
async function runningAt(
    ports: AddOnsOfAPlanChangePorts,
    { subscription, at }: Pick<PlanChangeBesideAddOns, 'subscription' | 'at'>,
): Promise<Running[]> {
    const bookings = await ports.bookings.listActiveBySubscription(subscription.id, at);
    if (bookings.length === 0) return [];
    const told = (await ports.addOnsAhead?.of(subscription.id)) ?? [];
    const running: Running[] = [];
    for (const booking of bookings) {
        const version = await ports.bundles?.findVersionById(versionIdAt(booking, at, told));
        if (!version) continue;
        running.push(runningOf(booking, version, subscription));
    }
    return running;
}

/**
 * The version `booking` runs on at `at`: the last of those it continues on
 * that it reaches by that moment (`versionsAheadOf`) — the replacement of a
 * retirement it was told of among `told`, or a version a switch of its own
 * moves it onto — and otherwise the one it is on. Weighed by the version it is
 * leaving, an add-on would end for features it no longer brings, and never
 * reach the ones it moves on to.
 */
function versionIdAt(
    booking: SubscriptionBundleRecord,
    at: Date,
    told: readonly AddOnAhead[],
): string {
    const reached = versionsAheadOf(booking, toldRetirementOf(booking, told)).filter(
        (step) => new Date(step.effectiveAt) <= at,
    );
    return reached.at(-1)?.replacementBundleVersionId ?? booking.bundleVersionId;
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
        cancelled: booking.canceledAt !== null,
    };
}

/** The hint for an add-on that stays for its quota alone. */
function keptForItsQuotaHint({
    bundleName,
    coveredBy,
}: AddOnKeptForItsQuotaView): PlanChangePreviewIssue {
    return {
        code: BILLING_ERROR_CODES.ADD_ON_FEATURES_IN_PLAN,
        message: `${coveredBy} already includes every feature of ${bundleName}. ${bundleName} carries on for the quota it adds.`,
        params: { bundleName, coveredBy },
    };
}

/** The hint for an add-on a change ends: with what it credits, or that nothing is left to credit. */
const changeEndingHint: EndingHint = (bundleName, coveredBy, credit) =>
    endingHint(credit, {
        nothing: {
            code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT,
            message: `${bundleName} is included in ${coveredBy}, so your add-on ends with this change.`,
            params: { bundleName, coveredBy },
        },
        credited: (creditNet, currency) => ({
            code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_CHANGE,
            message: `${bundleName} is included in ${coveredBy}. Your add-on ends with this change, and we credit you ${creditNet} ${currency} of what you paid for it.`,
            params: { bundleName, coveredBy, creditNet, currency },
        }),
    });

/** The hint for an add-on a booking ends: with what it credits, or that nothing is left to credit. */
const bookingEndingHint: EndingHint = (bundleName, coveredBy, credit) =>
    endingHint(credit, {
        nothing: {
            code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT,
            message: `${coveredBy} includes every feature of ${bundleName}, so ${bundleName} ends with this booking.`,
            params: { bundleName, coveredBy },
        },
        credited: (creditNet, currency) => ({
            code: BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_BOOKING,
            message: `${coveredBy} includes every feature of ${bundleName}. ${bundleName} ends with this booking, and ${creditNet} ${currency} of what you paid for it is credited.`,
            params: { bundleName, coveredBy, creditNet, currency },
        }),
    });

/**
 * The hint `credited` says with the credit written to the cent and its
 * currency, or `nothing` where no cent of it is credited or no currency is
 * known.
 */
function endingHint(
    credit: { creditNet: number; currency: string | null },
    hints: {
        nothing: PlanChangePreviewIssue;
        credited: (creditNet: string, currency: string) => PlanChangePreviewIssue;
    },
): PlanChangePreviewIssue {
    if (toCents(credit.creditNet) === 0 || credit.currency === null) return hints.nothing;
    return hints.credited(credit.creditNet.toFixed(2), credit.currency);
}
