// Which running add-ons end because something newly holds them whole: a
// change of plan, the booking of another add-on, or a booking's own move onto
// another version at its date. Pure: the caller reads the
// bookings and the features each version grants, and this decides which end —
// by the same coverage a booking is refused by (`resolveBundleCoverage`).

import type { BundleCoverage, BundleFeatureShape } from './feature-requires.js';
import { resolveBundleCoverage } from './feature-requires.js';
import { toCents } from './money.js';
import type { BillingCycle } from './promo-code.types.js';

const MONTHS_PER_YEAR = 12;

/** A booking running on the subscription, as the rule weighs it. */
export interface RunningAddOn extends BundleFeatureShape {
    readonly subscriptionBundleId: string;
    /**
     * The features of the version the booking runs on when the change takes
     * effect — the version a switch scheduled by then moves it onto, not the
     * one it is on today.
     */
    readonly features: readonly string[];
    /**
     * What it holds for another add-on: those of `features` that every
     * version it is set to move onto afterwards — a switch of its own, or the
     * replacement of a retirement it was told of — brings too. A feature it is
     * about to give up holds nothing, as a booking cancelled for later holds
     * nothing (`cancelled`): what ended because of it would be lost once it
     * has moved. `features` where not given. Whether the booking is itself
     * held whole is asked of `features`, whatever it keeps.
     */
    readonly keeps?: readonly string[];
    /** What it adds to the quotas. An add-on that adds to any never ends. */
    readonly quotas: Readonly<Record<string, number>>;
    /** Its price for one period of its own rhythm, net. */
    readonly priceNet: number;
    readonly billingCycle: BillingCycle;
    readonly startedAt: Date;
    /**
     * Whether a cancellation is declared for it. It ends like any other where
     * it is held whole, but holds nothing for another add-on: it is gone on a
     * day of its own, and what ended because of it would leave a gap then.
     */
    readonly cancelled: boolean;
}

/** An add-on a change ends as it takes effect, as a page reads it. */
export interface AddOnEndingView {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    /** What includes every feature of it now, by name: the plan, then each add-on that stays. */
    readonly coveredBy: string;
    /** ISO instant: the moment of the change, or before it where `endedOn` names the day. */
    readonly endsAt: string;
    /**
     * The day it ended on, in the installation's zone, where the change ends it as
     * of an earlier moment: the date of a retirement whose replacement was to
     * include it, or the day it was booked where that is later. Absent where it
     * ends with the change.
     */
    readonly endedOn?: string;
    /** The unused rest of what was charged for it, net; 0 where nothing was. */
    readonly creditNet: number;
}

/** An add-on cancelled for later that the change cannot end sooner: paid twice until it ends. */
export interface AddOnOverlappingView {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    readonly coveredBy: string;
    /** The last day it runs, `YYYY-MM-DD` in the installation's zone. */
    readonly lastDay: string;
}

/**
 * An add-on the change leaves running only for what it adds to a quota: what
 * holds every feature of it after the change would hold it whole otherwise.
 */
export interface AddOnKeptForItsQuotaView {
    readonly subscriptionBundleId: string;
    readonly bundleName: string;
    /** What includes every feature of it, by name: the plan, then each add-on that stays. */
    readonly coveredBy: string;
}

/**
 * What a change made now does to the add-ons beside it, and what is left to
 * pay once their rest is credited — as an offer or a switch states it before
 * it is taken.
 */
export interface AddOnsOfAChangeView {
    readonly addOnsEnding: readonly AddOnEndingView[];
    readonly addOnsOverlapping: readonly AddOnOverlappingView[];
    readonly addOnsKeptForTheirQuota: readonly AddOnKeptForItsQuotaView[];
    /** The currency of the credits; null where nothing is credited. */
    readonly creditCurrency: string | null;
    /** What the change costs less what it credits, never below 0, net. */
    readonly dueNet: number;
    /** What the credits leave over once the change is paid: credited to the account, net. */
    readonly creditToAccountNet: number;
}

/** A booking that ends, and what holds every feature of it once it has. */
export interface AddOnEnding<A, H = A> {
    readonly addOn: A;
    readonly coverage: BundleCoverage<H>;
}

/**
 * The running add-ons a change to the plan with the features `target` ends,
 * in the order they end: each the target and the add-ons that stay hold
 * whole — also one that was held twice before the change.
 *
 * Nothing ends where the change `keepsVersion`, a change of rhythm alone: it
 * brings no feature, and ending what was held twice before would be a choice
 * nobody made. The dearer add-on is weighed first, per month, and the older
 * where two cost the same, each against the target and the add-ons not ended
 * yet — so two add-ons that hold each other's features with the target never
 * both end, and no feature is lost. An add-on that adds to a quota, or holds a
 * feature nothing else does, stays; one cancelled for later is nothing else
 * that holds a feature (`RunningAddOn.cancelled`).
 */
export function addOnsAChangeEnds<A extends RunningAddOn>(change: {
    readonly target: { readonly features: readonly string[] };
    readonly keepsVersion: boolean;
    readonly running: readonly A[];
}): AddOnEnding<A>[] {
    if (change.keepsVersion) return [];
    return endingInTurn(change.running, (addOn, staying) =>
        resolveBundleCoverage(addOn, change.target.features, staying, featuresHeldForOthers),
    );
}

/** A booking a change keeps for what it adds to a quota, and what holds every feature of it. */
export interface AddOnKeptForItsQuota<A> {
    readonly addOn: A;
    readonly coverage: BundleCoverage<A>;
}

/**
 * The running add-ons a change to the plan with the features `target` keeps
 * only for their quota, in the order `addOnsAChangeEnds` weighs them: each
 * the target and the add-ons that stay hold every feature of. Ending one would
 * take away a quota that was paid for, so it stays, and the subscriber can be
 * told its features are in the plan already. What holds them is what stays —
 * never an add-on the change ends. Empty where the change `keepsVersion`, as
 * nothing ends there either.
 *
 * Every add-on still held whole once the others have ended is one that adds
 * to a quota: `addOnsAChangeEnds` weighs each against at least what stays, so
 * any other held whole has ended.
 */
export function addOnsAChangeKeepsForTheirQuota<A extends RunningAddOn>(change: {
    readonly target: { readonly features: readonly string[] };
    readonly keepsVersion: boolean;
    readonly running: readonly A[];
}): AddOnKeptForItsQuota<A>[] {
    if (change.keepsVersion) return [];
    const ended = new Set(addOnsAChangeEnds(change).map((ending) => ending.addOn));
    const staying = change.running.filter((addOn) => !ended.has(addOn));
    return [...staying].sort(dearerThenOlder).flatMap((addOn) => {
        const others = holding(staying.filter((other) => other !== addOn));
        const coverage = resolveBundleCoverage(
            addOn,
            change.target.features,
            others,
            featuresHeldForOthers,
        );
        return coverage.covered ? [{ addOn, coverage }] : [];
    });
}

/**
 * The running add-ons the booking of `added` ends, in the order they end:
 * each the plan with the features `plan`, `added` and the add-ons that stay
 * hold whole, and that the plan and the other running add-ons did not hold
 * whole without `added`. The booking is what ends them; an add-on held twice
 * before it stays as it was — unless what held it is cancelled for later, and
 * so holds nothing (`RunningAddOn.cancelled`).
 *
 * Whether `added` itself is held whole is not asked here: such a booking is
 * refused before anything ends (`addOnCovered`). A running booking of the
 * same add-on — the one whose cancellation is undone — is never one of them.
 * Weighed in the order `addOnsAChangeEnds` weighs them.
 */
export function addOnsABookingEnds<
    A extends RunningAddOn,
    Z extends BundleFeatureShape & { readonly subscriptionBundleId?: string },
>(booking: {
    readonly plan: { readonly features: readonly string[] };
    readonly added: Z;
    readonly running: readonly A[];
}): AddOnEnding<A, A | Z>[] {
    const { plan, added } = booking;
    const running = booking.running.filter(
        (addOn) => addOn.subscriptionBundleId !== added.subscriptionBundleId,
    );
    return endingInTurn(running, (addOn, staying) => {
        const others = holding(running.filter((other) => other !== addOn));
        if (resolveBundleCoverage(addOn, plan.features, others, featuresHeldForOthers).covered) {
            return null;
        }
        return resolveBundleCoverage<A | Z>(
            addOn,
            plan.features,
            [added, ...staying],
            featuresHeldForOthers,
        );
    });
}

/**
 * The running add-ons concluding an offer ends, in the order they end: each
 * the offer's plan with the features `plan`, the offer's own add-ons
 * `offered` and the running add-ons that stay hold whole — also one that was
 * held twice before. The offer binds a plan version and writes the first
 * contract, so, as with a change of plan, nothing that held it twice before
 * is spared. `running` holds only the bookings the offer does not name: one it
 * names is the offer's own add-on, booked ahead of it, and stays. Weighed in
 * the order `addOnsAChangeEnds` weighs them; the offer's add-ons are named
 * first among what holds one.
 */
export function addOnsAnOfferEnds<A extends RunningAddOn, O extends BundleFeatureShape>(offer: {
    readonly plan: { readonly features: readonly string[] };
    readonly offered: readonly O[];
    readonly running: readonly A[];
}): AddOnEnding<A, A | O>[] {
    return endingInTurn(offer.running, (addOn, staying) =>
        resolveBundleCoverage<A | O>(
            addOn,
            offer.plan.features,
            [...offer.offered, ...staying],
            featuresHeldForOthers,
        ),
    );
}

/**
 * The bookings `due` to move on one date onto another version of their add-on
 * — a switch taken for the end of the term, or a retirement's replacement —
 * that end on that date instead, in the order they end: each the plan of that
 * day with the features `plan`, the bookings `staying` and those due not
 * ended yet hold whole. Each due booking is handed over on the version it
 * moves onto, each staying one on the version it runs on that day.
 *
 * Weighed in the order `addOnsAChangeEnds` weighs them, so of two due whose
 * versions hold each other with the plan, the dearer ends and the other
 * moves, the older ending where they cost the same — whichever of them a run
 * asks first. A booking that stays never ends here, whatever holds it: no
 * move of its own is due. One that adds to a quota never ends; one cancelled
 * for later holds nothing (`RunningAddOn.cancelled`).
 */
export function addOnsADateEnds<A extends RunningAddOn>(date: {
    readonly plan: { readonly features: readonly string[] };
    readonly due: readonly A[];
    readonly staying: readonly A[];
}): AddOnEnding<A>[] {
    const due = new Set(date.due);
    return endingInTurn([...date.due, ...date.staying], (addOn, staying) =>
        due.has(addOn)
            ? resolveBundleCoverage(addOn, date.plan.features, staying, featuresHeldForOthers)
            : null,
    );
}

/**
 * The features an add-on holds for another: those it keeps
 * (`RunningAddOn.keeps`), or all of its own where that is not given — as for
 * an add-on being booked, or one an offer names.
 */
export function featuresHeldForOthers(holder: {
    readonly features: readonly string[];
    readonly keeps?: readonly string[];
}): readonly string[] {
    return holder.keeps ?? holder.features;
}

/** The add-ons that hold features for another: those not cancelled for later. */
function holding<A extends RunningAddOn>(addOns: readonly A[]): A[] {
    return addOns.filter((addOn) => !addOn.cancelled);
}

/**
 * Weighs each add-on in turn against those that stay — not ended yet, and not
 * cancelled for later — and ends it where `coverageOf` finds it held whole;
 * `null` keeps it whatever holds it.
 */
function endingInTurn<A extends RunningAddOn, H>(
    running: readonly A[],
    coverageOf: (addOn: A, staying: readonly A[]) => BundleCoverage<H> | null,
): AddOnEnding<A, H>[] {
    const ending: AddOnEnding<A, H>[] = [];
    const ended = new Set<A>();
    for (const addOn of [...running].sort(dearerThenOlder)) {
        if (addsToAQuota(addOn)) continue;
        const staying = holding(running.filter((other) => other !== addOn && !ended.has(other)));
        const coverage = coverageOf(addOn, staying);
        if (!coverage?.covered) continue;
        ended.add(addOn);
        ending.push({ addOn, coverage });
    }
    return ending;
}

/**
 * The dearer per month first — a yearly price counted as twelve months, in
 * whole cents so that 180 a year and 15 a month weigh the same — then the
 * older, then the booking's id, so the order never depends on how the
 * bookings were read.
 */
function dearerThenOlder(a: RunningAddOn, b: RunningAddOn): number {
    return (
        centsPerYear(b) - centsPerYear(a) ||
        a.startedAt.getTime() - b.startedAt.getTime() ||
        a.subscriptionBundleId.localeCompare(b.subscriptionBundleId)
    );
}

function centsPerYear(addOn: RunningAddOn): number {
    const cents = toCents(addOn.priceNet);
    return addOn.billingCycle === 'YEARLY' ? cents : cents * MONTHS_PER_YEAR;
}

/**
 * Whether an add-on adds to any quota. Quotas add up rather than duplicate, so
 * ending one would take away what was paid for: no change ends it, nor does a
 * booking's move at its date (`SC-BUN-113`).
 */
export function addsToAQuota(addOn: Pick<RunningAddOn, 'quotas'>): boolean {
    return Object.values(addOn.quotas).some((amount) => amount !== 0);
}
