// useTenantBilling — Vue composable for the tenant self-service endpoints
// (`/billing/usage`, `/billing/entitlement`, `/billing/plan/preview`,
// `/billing/plan`, `/billing/version-offer`, `/billing/version-offer/accept`,
// `/billing/subscription-bundles`, `/billing/cancel`).
//
// The consumer supplies the HTTP adapter (axios wrapper with auth header) and
// optionally an `apiPrefix`. **Convention**: `apiPrefix` is the sub-path UNDER
// the app API base URL that the HTTP adapter itself holds. Examples:
//   - HTTP adapter baseURL `/api`        + apiPrefix `/billing` → `/api/billing/...`
//   - HTTP adapter baseURL `/api/v1`     + apiPrefix `/billing` → `/api/v1/billing/...`
// Do **NOT** set `apiPrefix='/api/billing'` when the HTTP adapter already
// has `/api` as its baseURL — the result would be `/api/api/billing/...` (404).

import {
    BUNDLE_PRICE_LOOKUP_LIMIT,
    type AnnouncedDeletion,
    type BookingPriceAtRetirement,
    type BundleRetirementSwitchResult,
    type BundleRetirementSwitchTerms,
    type BundleStanding,
    type BundleVersionOfferWithDays,
    type BundleVersionRetiredNoticeWithDays,
    type BundleVersionSwitchWithDays,
    type CalendarDay,
    type DaysAround,
    type OpenPeriodsWithDays,
    type PlanRetirementSwitchTerms,
    type QuotedTaxBlockersView,
    type QuotedTaxView,
    type SubscriptionBundleDays,
    type SubscriptionUsageDays,
    type VersionOfferWithDays,
    type RetirementSwitchResult,
    type RetirementSwitchTerms,
    type VersionRetiredNoticeWithDays,
    type VersionSwitchWithDays,
} from '@saasicat/core';
import { ref, type Ref } from 'vue';
import { defaultHttpClient, type HttpClient } from '../client/types.js';
import { getJson, postJson, sendJson, trimTrailingSlashes } from '../client/http-json.js';
import { rereadWhenTenantMoves } from './reread-when-tenant-moves.js';

export type BillingCycleStr = 'MONTHLY' | 'YEARLY';

/**
 * The subscription as `GET /billing/usage` answers it. Beside each moment it
 * is shown as a day stand that moment's days in the installation's zone
 * (`SubscriptionUsageDays`), which the page writes as they are.
 */
export interface UsageSnapshotShape extends SubscriptionUsageDays {
    plan: string;
    effectivePlan: string;
    billingCycle: BillingCycleStr;
    status: string;
    isPilot: boolean;
    pilotEndsAt: string | null;
    trialEndsAt: string | null;
    startedAt: string | null;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    pendingPlan: string | null;
    pendingBillingCycle: BillingCycleStr | null;
    pendingEffectiveAt: string | null;
    planVersion: {
        id: string;
        planId: string;
        version: number;
        publishedAt: string | null;
        supersededAt: string | null;
        changeNote: string | null;
    };
    /**
     * What the plan costs per billing cycle, net, at the version the
     * subscription is bound to. The catalogue lists the price new customers
     * pay, which after a new version is not this one. Null where the plan has
     * no list price in this rhythm.
     */
    planPriceNet: number | null;
    /** When a cancellation was declared. Null while none was. */
    canceledAt: string | null;
    /**
     * When it lands, and until then nothing changes.
     *
     * A subscription cancelled inside its term keeps running, keeps being
     * billed and keeps its entitlements. Rendering it as "cancelled, gone" is
     * how a tenant loses access they paid for.
     */
    canceledEffectiveAt: string | null;
    /** What cancelling right now would do. A projection, not a state. */
    cancellation: {
        effectiveAt: string;
        termEndsAt: string;
        noticeDeadline: string | null;
        afterNoticeDeadline: boolean;
        /** The days of the three moments above, in the installation's zone. */
        effectiveDays: DaysAround;
        termEndsDays: DaysAround;
        noticeDeadlineDays: DaysAround | null;
        /**
         * The deletion day confirming now leaves on record, and the day to send
         * back as `expectedDeletesOn`: the read-only period, the last day it
         * can still read on and the day its data is deleted on, as days in the
         * installation's zone. Once a cancellation is declared, the day it was
         * told or the one a repeat records; null once it has landed, and where
         * the installation records no end of a subscription; absent where a
         * server answers that predates it.
         */
        deletion?: AnnouncedDeletion | null;
    };
    /**
     * What the tenant was told of its deletion when it confirmed its
     * cancellation — the days its end is recorded with. Null where it was told
     * none; absent where a server answers that predates it.
     */
    announcedDeletion?: AnnouncedDeletion | null;
    /**
     * The retirement announced for the version the subscription is on, while
     * it has not taken effect — what the subscriber was told. Until then
     * `cancellation` needs no notice. Null where none is pending.
     */
    retirement: VersionRetiredNoticeWithDays | null;
    /**
     * What switching to the retirement's replacement now would cost, what it
     * would do to the add-ons beside the plan and what it would still charge
     * for the time before, where the subscription could. Null where it could
     * not: no retirement pending, a trial, or something outstanding.
     */
    retirementSwitch: RetirementSwitchShape | null;
    limits: {
        plan: string;
        quotas: Record<string, number>;
        features: string[];
    };
    usage: Record<string, number>;
    /**
     * P11.4: Read-only package snapshot from the
     * original CheckoutOffer. `null` for subscriptions without a
     * CheckoutOffer origin. The JSON structure matches the Offer
     * schema; the UI can read `bundleVersionIds`, `currency`,
     * `priceTotal` and more from it.
     */
    packageSnapshot: PackageSnapshotShape | null;
    /** The days of when the snapshot was captured, in the installation's zone; null without one. */
    packageSnapshotCapturedDays: DaysAround | null;
    /** P11.4: Optional reference to the original CheckoutOffer. */
    checkoutOfferId: string | null;
    /**
     * Whether the reader may change what the tenant pays — the plan, the
     * add-ons and the versions they are on (`SC-ADM-026`). Absent where a
     * server answers that predates it.
     */
    mayChange?: boolean;
}

/**
 * Self-contained package snapshot (shape of `CheckoutOffer.snapshot`).
 * All fields are optional because the snapshot schema may grow and older
 * subscriptions can carry leaner snapshots. The UI must stay defensive
 * against missing fields.
 */
export interface PackageSnapshotShape {
    planId?: string;
    planVersionId?: string;
    billingCycle?: BillingCycleStr;
    bundleVersionIds?: string[];
    currency?: string;
    priceMonthlyNet?: number | null;
    priceYearlyNet?: number | null;
    priceTotalNet?: number | null;
    label?: string;
    capturedAt?: string;
    [key: string]: unknown;
}

/**
 * One blocker or warning of a plan-change preview.
 *
 * `message` is the platform's English and the last rung: a reader's language
 * comes from `code` plus `params`, resolved through `resolveErrorMessage`. It
 * stays because a code nobody has translated must still say something — an
 * empty blocker leaves someone with a disabled button and no reason.
 */
export interface PlanChangePreviewIssueShape {
    code: string;
    message: string;
    /**
     * The values the sentence names, beside it rather than inside it — a list
     * where the sentence names several, such as the fields still `missing`.
     */
    params?: Record<string, string | number | readonly string[]>;
    /** The names in `params` whose values are days (`writeDayParams`). */
    dayParams?: readonly string[];
    /**
     * Set where the reason is about the change scheduled before, which is due and
     * cannot be made: the plan that change leads to.
     */
    scheduledChange?: { readonly planKey: string };
}

/**
 * An add-on a change made now ends, because what the subscription holds after
 * it — the plan, with the add-ons that stay — includes every feature of it.
 */
export interface AddOnEndingShape {
    subscriptionBundleId: string;
    bundleName: string;
    /** What includes it, named: the plan, then each add-on that stays, comma-separated. */
    coveredBy: string;
    /** When the add-on ends (ISO): the moment of the change, unless `endedOn` names a day before it. */
    endsAt: string;
    /**
     * The day it ended on before the change, in the installation's zone: the
     * date of a retirement whose replacement was to include it. Absent where it
     * ends with the change.
     */
    endedOn?: CalendarDay;
    /** The unused rest of what was charged for it, net; 0 where nothing was. */
    creditNet: number;
}

/**
 * An add-on the change would end, but which is cancelled for a later day the
 * store cannot bring forward: it runs on, and its features are paid twice,
 * until its last day.
 */
export interface AddOnOverlappingShape {
    subscriptionBundleId: string;
    bundleName: string;
    coveredBy: string;
    /** The last day it runs, in the installation's zone. */
    lastDay: CalendarDay;
}

/**
 * An add-on the change leaves running only for what it adds to a quota: what
 * holds it after the change includes every feature of it.
 */
export interface AddOnKeptForItsQuotaShape {
    subscriptionBundleId: string;
    bundleName: string;
    /** What includes it, named: the plan, then each add-on that stays, comma-separated. */
    coveredBy: string;
}

/**
 * What a change does to the add-ons beside it, with the amounts the server
 * worked out: what each ending add-on is credited, what is left to pay and what
 * is credited to the account. A change scheduled for later ends them on the day
 * it takes effect and credits nothing. A page writes these, it never sums them.
 * The lists are read-only, so the server's own answer types fit them.
 *
 * Optional because a server predating them answers without; a reader without
 * an answer shows the change as it did before, with nothing ending.
 */
export interface AddOnsOfAChangeShape {
    addOnsEnding?: readonly AddOnEndingShape[];
    addOnsOverlapping?: readonly AddOnOverlappingShape[];
    /**
     * Those it leaves running for their quota alone. Only an offer and a
     * retirement switch name them; a plan change's preview says each as a
     * hint (`ADD_ON_FEATURES_IN_PLAN`).
     */
    addOnsKeptForTheirQuota?: readonly AddOnKeptForItsQuotaShape[];
    /** The currency of the credits; null where nothing is credited. */
    creditCurrency?: string | null;
    /** What the change costs, net, less what it credits — never below 0. */
    dueNet?: number;
    /** What the credits leave over once the change is paid, net: credited to the account. */
    creditToAccountNet?: number;
}

/**
 * What a change made now still charges for the time before it, on invoices of
 * its own: in neither `dueNet` nor `creditToAccountNet`. `null` where nothing
 * is; left out by a server that does not state it.
 */
export interface ChargedBeforeAChangeShape {
    openPeriods?: OpenPeriodsWithDays | null;
}

/**
 * A newer version of the plan offered beside it, as `GET billing/version-offer`
 * answers: the offer, the tax taking it is charged at, what refuses it for
 * that tax, and what taking it still charges for the time before. Those three
 * are left out by a server that does not state them.
 */
export type VersionOfferShape = Omit<VersionOfferWithDays, 'openPeriods'> &
    QuotedTaxBlockersView &
    ChargedBeforeAChangeShape;

/**
 * What the early switch to a retirement's replacement costs, as
 * `GET billing/usage` states it: beside the price, what it does to the add-ons,
 * what they go on costing until when (`addOnsHeld`), the tax and what refuses
 * it for that tax, and what it still charges for the time before. All but the
 * price is left out by a server that does not state it.
 */
export type RetirementSwitchShape = RetirementSwitchTerms &
    Partial<Pick<PlanRetirementSwitchTerms, 'addOnsHeld'>> &
    AddOnsOfAChangeShape &
    QuotedTaxBlockersView &
    ChargedBeforeAChangeShape;

export interface PlanChangePreviewShape
    extends AddOnsOfAChangeShape, QuotedTaxView, ChargedBeforeAChangeShape {
    changeType: 'UPGRADE' | 'DOWNGRADE' | 'CYCLE_CHANGE' | 'NOOP';
    /**
     * The two answers `changeType` collapses into one.
     *
     * A page needs them apart to explain a deferred upgrade: the plan went up,
     * the period got shorter, and it is the second that decided the date.
     */
    planDirection: 'UP' | 'DOWN' | 'SAME';
    cycleDirection: 'LONGER' | 'SHORTER' | 'SAME';
    /**
     * Whether the reader may make the change: the preview is open to every
     * signed-in user of the tenant, the change to its administrator
     * (`SC-ADM-026`). Absent where a server answers that predates it.
     */
    mayChange?: boolean;
    current: { plan: PlanSnapshotShape; billingCycle: BillingCycleStr };
    /**
     * `planVersionId` is the version the target is priced at — what a change
     * names when it is submitted. `null` where nothing reads versions.
     */
    target: {
        plan: PlanSnapshotShape;
        billingCycle: BillingCycleStr;
        planVersionId: string | null;
    };
    effectiveAt: string | null;
    isImmediate: boolean;
    /** Projected new trial end (ISO) after the change, otherwise null. */
    projectedTrialEndsAt: string | null;
    /** The days of the two moments above, in the installation's zone. */
    effectiveDays: DaysAround | null;
    projectedTrialEndsDays: DaysAround | null;
    proration: {
        /**
         * `difference`: the new plan runs inside the period already paid, and
         * `prorataDeltaNet` is the difference for what is left of it.
         * `newPeriod`: a longer rhythm starts today, and `prorataDeltaNet` is
         * its full price less `remainderNet`, the unused rest of the period
         * at what it still costs — net of its discounts and of what a
         * cancellation took back, so not `currentPriceNet` over the days left.
         */
        basis: 'difference' | 'newPeriod';
        remainderNet: number;
        daysRemainingInPeriod: number;
        daysInPeriod: number;
        periodStart: string;
        periodEnd: string;
        currentPriceNet: number;
        targetPriceNet: number;
        prorataDeltaNet: number;
    } | null;
    limitsCheck: Record<
        string,
        {
            used: number;
            currentMax: number;
            targetMax: number;
            exceeded: boolean;
        }
    >;
    featuresLost: string[];
    featuresGained: string[];
    blockers: PlanChangePreviewIssueShape[];
    warnings: PlanChangePreviewIssueShape[];
    /**
     * What the change moves on the contract it leaves, net and signed,
     * positive where the tenant owes it: on that contract's own invoice, and
     * in neither `dueNet` nor `creditToAccountNet`; the three together with
     * `openPeriods` are everything the change asks. `null` where nothing is
     * moved there; left out by a server that does not state it.
     */
    earlierContractNet?: number | null;
}

export interface PlanSnapshotShape {
    id: string;
    name: string;
    monthlyNet: number | null;
    yearlyNet: number | null;
    quotas: Record<string, number>;
    features: string[];
}

/**
 * Booked catalog bundle (wire shape of `SubscriptionBundleRecord`, dates
 * as ISO strings). Source: `GET /billing/subscription-bundles`. The label/
 * price is joined by the consumer via `bundleVersionId` against the bundle
 * catalog (`GET /billing/bundles`) — the record itself carries only the
 * version reference.
 */
/** 404/501: the consumer has not wired this route. Anything else is a failure. */
function isEndpointAbsent(err: unknown): boolean {
    const status = (err as { status?: number } | null)?.status;
    return status === 404 || status === 501;
}

/**
 * A bundle as one tenant's plan sells it: its list price in both rhythms —
 * `null` where no price is maintained for that combination, which the booking
 * refuses with `BUNDLE_NOT_PRICED_FOR_THIS_PLAN` — and how much of it the plan
 * the subscription is bound to and the add-ons running hold already, as the
 * server judges it for a booking.
 */
export interface ResolvedBundlePrice {
    monthlyNet: number | null;
    yearlyNet: number | null;
    standing: BundleStanding;
}

/**
 * A booking as `GET /billing/subscription-bundles` answers it. Beside each
 * moment it is shown as a day stand that moment's days in the installation's
 * zone (`SubscriptionBundleDays`), which the page writes as they are.
 */
export interface SubscriptionBundleShape extends SubscriptionBundleDays {
    id: string;
    subscriptionId: string;
    bundleVersionId: string;
    /** Denormalized (server-side from the booked bundleVersion): label/
     *  key/price, so that booked bundles can be shown without a catalog join. */
    bundleKey?: string | null;
    label?: string | null;
    /**
     * What this booking is billed at: the price for the rhythm it was booked
     * in, with the plan's pricing override applied.
     *
     * It was `monthlyNet` and always carried the bundle's base monthly figure,
     * so a yearly booking reported a number nobody is charged.
     */
    priceNet?: number | null;
    /**
     * The rhythm this booking is billed in, which need not be the plan's: a
     * yearly plan may carry monthly add-ons.
     *
     * Optional because an adapter predating the column answers without it; a
     * reader without an answer falls back to the plan's rhythm, which is what
     * the booking would have taken by default.
     */
    billingCycle?: string | null;
    startedAt: string;
    minimumTermEndsAt: string | null;
    canceledAt: string | null;
    canceledEffectiveAt: string | null;
    /**
     * Where the booking's running period ends, which is when its next one
     * starts. Optional because an adapter predating booking periods answers
     * without it.
     */
    currentPeriodEnd?: string | null;
    /**
     * The retirement of the add-on version this booking is on, as the
     * subscriber was told it, while it still stands; null where there is none.
     * Optional because a platform without add-on retirements answers without it.
     */
    retirement?: BundleVersionRetiredNoticeWithDays | null;
    /**
     * What switching to the replacement now would cost, where the booking may
     * (`retirement` stands, after the trial, nothing changing the plan before
     * the date); null where it may not. Optional as `retirement` is. A server
     * that states the tax of the switch says it beside the terms, with what
     * refuses the switch for the tax of the subscriber.
     */
    retirementSwitch?: (BundleRetirementSwitchTerms & QuotedTaxBlockersView) | null;
    /**
     * A newer version of the add-on, offered beside the booking where it could
     * take it; null where there is none. It stands beside a retirement's
     * notice. Optional because a platform that does not read bookings in
     * tenant billing answers without it. A server that states the tax taking
     * it is charged at says it beside the offer, with what refuses taking it.
     */
    offer?: (BundleVersionOfferWithDays & QuotedTaxBlockersView) | null;
    /**
     * A switch to a newer version taken for the end of the booking's term: the
     * version it continues on, and from when. Optional because an adapter
     * predating the columns answers without them.
     */
    pendingBundleVersionId?: string | null;
    pendingVersionEffectiveAt?: string | null;
    /** The number of the version scheduled; null where none is. */
    pendingVersion?: number | null;
    /**
     * What undoing this booking's cancellation now does to the add-ons beside
     * it: which end, with what each credits — nothing is charged again, so
     * the credits go to the account. Null where there is no cancellation still
     * to land; optional because a server predating it answers without. A
     * server that states the tax of the credits says it beside them.
     */
    reactivation?: (AddOnsOfAChangeShape & QuotedTaxBlockersView) | null;
}

/**
 * What a cancellation answers with.
 *
 * `canceledAt` is when it was declared, `canceledEffectiveAt` when it lands —
 * and a page has to show the second, because a subscription cancelled inside
 * its term keeps running, keeps being billed and keeps its entitlements until
 * then. Rendering it as "cancelled, gone" is how a tenant loses access they
 * paid for.
 *
 * The three below it explain the date rather than merely stating it, which
 * matters where an installation has configured a notice period: a declaration
 * four days late lands a whole period further out, and that is the sentence a
 * customer disputes if they read it afterwards instead of before.
 */
export interface CancellationResultShape {
    /** True when the subscription was already cancelled and nothing changed. */
    alreadyCanceled?: boolean;
    canceledAt: string | null;
    canceledEffectiveAt: string | null;
    status: string;
    /**
     * The term end the effective date was measured against, and whether the
     * notice window had closed.
     *
     * Both are null on a repeat: the decision was taken once and is not stored,
     * so recomputing it from the effective date would report a late declaration
     * as on time. The date it lands on is `canceledEffectiveAt` and is always
     * there.
     */
    termEndsAt: string | null;
    /**
     * The moment from which a cancellation lands one period later, if any: the
     * start of the day after the last day to cancel, which `noticeDeadlineDays`
     * names as its `until`.
     */
    noticeDeadline: string | null;
    /** True when the declaration arrived after that moment. */
    afterNoticeDeadline: boolean | null;
    /** The days of the four moments above, in the installation's zone. */
    canceledDays: DaysAround | null;
    canceledEffectiveDays: DaysAround | null;
    termEndsDays: DaysAround | null;
    noticeDeadlineDays: DaysAround | null;
    /**
     * The days the tenant was told of its deletion: what this confirmation
     * recorded, or on a repeat the ones on record. Null where none is recorded;
     * absent where a server answers that predates it.
     */
    deletion?: AnnouncedDeletion | null;
}

export interface BundlePreviewIssueShape {
    code: string;
    message: string;
    /**
     * The values the sentence names, beside it rather than inside it — a list
     * where the sentence names several, such as the fields still `missing`.
     */
    params?: Record<string, string | number | readonly string[]>;
    /** The names in `params` whose values are days (`writeDayParams`). */
    dayParams?: readonly string[];
}

export interface BundlePreviewSnapshotShape {
    bundleKey: string;
    label: string;
    bundleVersionId: string;
    features: string[];
    quotas: Record<string, number>;
}

/** AK-13: Feature is already paid for elsewhere — double-payment hint. */
export interface RedundantFeatureHintShape {
    featureKey: string;
    coveredBy: 'PLAN' | 'BUNDLE';
    coveredByKey: string;
}

/**
 * Wire shape of `SubscriptionBundleAddPreviewDto` (#37,
 * `POST /billing/subscription-bundles/preview` with `bundleVersionId`).
 * `proration` is `null` during TRIAL or without a maintained list price.
 * Beside it, what the booking does to the add-ons running: each it ends with
 * what that credits, each that runs on paid twice, and what is left to pay.
 */
export interface BundleAddPreviewShape extends AddOnsOfAChangeShape, QuotedTaxView {
    action: 'add';
    bundle: BundlePreviewSnapshotShape;
    billingCycle: string;
    proration: {
        daysRemainingInPeriod: number;
        daysInPeriod: number;
        periodStart: string;
        periodEnd: string;
        currentPriceNet: number;
        targetPriceNet: number;
        prorataDeltaNet: number;
    } | null;
    nextPeriodPriceNet: number | null;
    /**
     * What it costs once a retirement has moved the subscription to another
     * plan, and from when; null where that changes nothing. Absent where a
     * server answers that predates it.
     */
    priceAtRetirement?: BookingPriceAtRetirement | null;
    minimumTermMonths: number;
    minimumTermEndsAt: string | null;
    /**
     * End of the first billing period — on the plan's billing day, so usually
     * shorter than a full cycle and charged pro rata for that stretch. Null
     * where the plan has no period to align to.
     */
    firstPeriodEnd: string | null;
    /**
     * The day the plan takes the bundle down with it, or null while the plan
     * runs on. Not a cancellation, and the period it happens in is not
     * credited — which is what the alignment exists to make rare.
     */
    endsWithPlanAt: string | null;
    /** The days of the three moments above, in the installation's zone. */
    minimumTermEndsDays: DaysAround | null;
    firstPeriodEndDays: DaysAround | null;
    endsWithPlanDays: DaysAround | null;
    redundantFeatures: RedundantFeatureHintShape[];
    missingRequires: string[];
    /**
     * Whether the reader may make the change: the preview is open to every
     * signed-in user of the tenant, booking and cancelling to its
     * administrator (`SC-ADM-026`). Absent where a server answers that
     * predates it.
     */
    mayChange?: boolean;
    blockers: BundlePreviewIssueShape[];
    warnings: BundlePreviewIssueShape[];
}

/**
 * Wire shape of `SubscriptionBundleCancelPreviewDto` (#37, preview with
 * `subscriptionBundleId`). `effectiveAt` = max(period end, minimum term).
 */
export interface BundleCancelPreviewShape {
    action: 'cancel';
    subscriptionBundleId: string;
    bundle: BundlePreviewSnapshotShape;
    billingCycle: string;
    effectiveAt: string;
    /** The days of `effectiveAt`, in the installation's zone. */
    effectiveDays: DaysAround;
    /** What the first period no longer paid for would have cost, a short one its share; null without a price. */
    nextPeriodSavingsNet: number | null;
    /**
     * Whether the reader may make the change: the preview is open to every
     * signed-in user of the tenant, booking and cancelling to its
     * administrator (`SC-ADM-026`). Absent where a server answers that
     * predates it.
     */
    mayChange?: boolean;
    blockers: BundlePreviewIssueShape[];
    warnings: BundlePreviewIssueShape[];
}

export type BundlePreviewShape = BundleAddPreviewShape | BundleCancelPreviewShape;

export interface UseTenantBillingOptions {
    /**
     * Default `'/billing'`. The app HTTP adapter sets the API base URL
     * (e.g. `/api` or `/api/v1`); `apiPrefix` is
     * the sub-path below it. A doubled `/api` prefix leads to HTTP 404.
     */
    apiPrefix?: string;
    http?: HttpClient;
    /** Default `true`. */
    autoLoad?: boolean;
}

/**
 * What a caller may decide about a booking, beyond which bundle it is.
 *
 * An object rather than two more positional parameters, and both halves matter
 * to a tenant: `billingCycle` is the rhythm the bundle is billed in, and
 * leaving it out means the plan's. A monthly bundle beside a yearly plan is the
 * case it exists for — the platform has accepted it since bundles gained a
 * rhythm of their own, and until this was plumbed through, no shipped client
 * could ask for it, so a monthly-only bundle simply read as unpriced to every
 * tenant on a yearly plan.
 */
export interface BundleBookingOptions {
    /** Months of commitment. `0` = none. Omitted = the platform default. */
    minimumTermMonths?: number;
    /** The bundle's own rhythm. Omitted = the plan's. Never longer than it. */
    billingCycle?: BillingCycleStr;
}

/** What a booking sends beyond what its preview was asked with. */
export interface BundleBookingConfirmation extends BundleBookingOptions {
    /**
     * The ids of the add-ons the preview said end with the booking
     * (`addOnsEnding`), for the server to check: where the booking ends
     * others by now it is refused with `SUBSCRIPTION_CHANGED` and nothing is
     * written. Omitted, the server compares nothing.
     */
    addOnsEnding?: readonly string[];
}

/** The request body both the preview and the booking send. */
function bundleBookingBody(
    bundleVersionId: string,
    options: BundleBookingOptions,
): Record<string, unknown> {
    const body: Record<string, unknown> = { bundleVersionId };
    // Omitted rather than sent as undefined: the route reads an absent field as
    // "the platform decides", and `JSON.stringify` would drop it anyway — but
    // only by accident, and an accident is not a contract.
    if (options.minimumTermMonths !== undefined) {
        body.minimumTermMonths = options.minimumTermMonths;
    }
    if (options.billingCycle !== undefined) body.billingCycle = options.billingCycle;
    return body;
}

/**
 * The body taking an offer or a retirement's switch sends: the version shown,
 * and the add-ons the page said end with it where it names them. Without them
 * the server compares nothing, as for a page that predates them.
 */
function switchNaming(
    planVersionId: string,
    addOnsEnding: readonly string[] | undefined,
): { planVersionId: string; addOnsEnding?: string[] } {
    return addOnsEnding === undefined
        ? { planVersionId }
        : { planVersionId, addOnsEnding: [...addOnsEnding] };
}

export interface UseTenantBillingResult {
    usage: Ref<UsageSnapshotShape | null>;
    loading: Ref<boolean>;
    /**
     * Why the last read failed. Beside a `usage` that still stands it was one
     * after a change, of the usage or of the add-ons: what is shown may be out
     * of date.
     */
    error: Ref<Error | null>;
    reload: () => Promise<void>;
    previewPlanChange: (
        plan: string,
        billingCycle: BillingCycleStr,
    ) => Promise<PlanChangePreviewShape>;
    /**
     * Changes the plan. `planVersionId` is the preview's `target.planVersionId`:
     * the server changes only while that is still the version on sale, and
     * refuses with `PLAN_CHANGE_QUOTE_CHANGED`, carrying the current
     * `preview`, when it is not. `addOnsEnding` are the ids of the add-ons the
     * preview said end with it (`preview.addOnsEnding`) — at once, or on the
     * day a scheduled change takes effect — sent for the server to check;
     * refused with `SUBSCRIPTION_CHANGED` when the change ends others by now.
     * Left out where the preview named none, as one of a server predating them.
     */
    changePlan: (
        plan: string,
        billingCycle: BillingCycleStr,
        planVersionId: string | null,
        addOnsEnding?: readonly string[],
    ) => Promise<void>;
    /**
     * A newer version of the tenant's plan, beside the one the subscription is
     * bound to, or `null` where there is none it could take. Classified against
     * the version bound, with the moment a switch taken now would take effect.
     */
    loadVersionOffer: () => Promise<VersionOfferShape | null>;
    /**
     * Takes the offer of `planVersionId` — the version the page showed — and
     * reloads. `addOnsEnding` are the ids of the add-ons the page said end
     * with it (`offer.addOnsEnding`), and `offerClass` the kind of offer it
     * showed (`offer.class`), sent for the server to check. Refused with
     * `VERSION_OFFER_CHANGED` when that is no longer the version offered, or
     * the offer ends other add-ons or is of another kind by now; the refusal
     * carries the current offer.
     */
    acceptVersionOffer: (
        planVersionId: string,
        addOnsEnding?: readonly string[],
        offerClass?: VersionOfferShape['class'],
    ) => Promise<VersionSwitchWithDays>;
    /**
     * Switches to the replacement a retirement names — `planVersionId`, the
     * version the page showed — before its date, and reloads. `addOnsEnding`
     * are the ids of the add-ons the page said end with it
     * (`retirementSwitch.addOnsEnding`), sent for the server to check.
     * Refused with `RETIREMENT_SWITCH_CHANGED` when that is no longer the
     * replacement, or the switch ends other add-ons by now; the refusal
     * carries the retirement as it stands.
     */
    switchToReplacement: (
        planVersionId: string,
        addOnsEnding?: readonly string[],
    ) => Promise<RetirementSwitchResult>;
    /**
     * Declares a cancellation, and reloads.
     *
     * When it lands is decided by the server from the minimum term and the
     * configured notice period, so nothing here chooses it. What is passed is
     * what the page showed — the date it lands on and the day the tenant's
     * data is deleted on —, for the server to check: it refuses with
     * `CANCELLATION_TERMS_CHANGED`, the terms that apply now beside the code,
     * where its own answer differs. Leave out what the page did not show.
     * Ending a contract on the spot is an operator's act and goes through the
     * operator's own path.
     */
    cancelSubscription: (
        expectedEffectiveAt?: string,
        expectedDeletesOn?: CalendarDay,
    ) => Promise<CancellationResultShape>;
    /** True if `usage.value.features` contains the FeatureKey. */
    hasFeature: (key: string) => boolean;

    /**
     * The tenant's booked catalog bundles (`/billing/subscription-bundles`).
     * Loaded along with `reload()`. If the endpoint is missing (consumer
     * without `SubscriptionBundleModule`), the list stays empty without
     * setting the main `error` — the page degrades gracefully.
     */
    subscriptionBundles: Ref<SubscriptionBundleShape[]>;
    /**
     * List prices for the given bundle versions, resolved for this tenant's
     * plan, and how much of each the tenant holds already. Returns `{}` where
     * the endpoint is absent, so a consumer without it keeps the public
     * catalogue's own figures, and every add-on reads as bookable until the
     * booking's preview says otherwise.
     */
    loadBundlePrices(bundleVersionIds: string[]): Promise<Record<string, ResolvedBundlePrice>>;
    /** Reloads only the booked bundles (non-fatal). */
    loadBundles: () => Promise<void>;
    /** Books a bundle via `bundleVersionId` + reloads the usage and the list. */
    addBundle: (bundleVersionId: string, options?: BundleBookingConfirmation) => Promise<void>;
    /**
     * Cancels a booked bundle via SubscriptionBundle PK + reloads the usage and
     * the list. `expectedEffectiveAt` is the date the page said it ends on (the
     * cancel preview's `effectiveAt`), sent for the server to check; refused
     * with `SUBSCRIPTION_CHANGED` where it ends on another one by now.
     */
    cancelBundle: (subscriptionBundleId: string, expectedEffectiveAt?: string) => Promise<void>;
    /**
     * Reverses a cancellation that has not yet taken effect + reloads the usage and the list.
     * `addOnsEnding` are the ids of the add-ons the page said end with it
     * (`reactivation.addOnsEnding`), sent for the server to check; refused
     * with `SUBSCRIPTION_CHANGED` where it ends others by now.
     */
    reactivateBundle: (
        subscriptionBundleId: string,
        addOnsEnding?: readonly string[],
    ) => Promise<void>;
    /**
     * Switches a booking to the replacement its retirement names —
     * `bundleVersionId`, the version the page showed — before the date, and
     * reloads. Refused with `RETIREMENT_SWITCH_CHANGED` when that is no longer
     * the replacement; the refusal carries the retirement as it stands.
     */
    switchBundleToReplacement: (
        subscriptionBundleId: string,
        bundleVersionId: string,
    ) => Promise<BundleRetirementSwitchResult>;
    /**
     * Takes the newer version offered beside a booking — `bundleVersionId`,
     * the version the page showed — and reloads. `offerClass` is the kind of
     * offer the page showed (`offer.class`), sent for the server to check.
     * Refused with `BUNDLE_VERSION_OFFER_CHANGED` when that is no longer the
     * version offered, or the offer is of another kind by now; the refusal
     * carries the current offer.
     */
    acceptBundleVersionOffer: (
        subscriptionBundleId: string,
        bundleVersionId: string,
        offerClass?: BundleVersionOfferWithDays['class'],
    ) => Promise<BundleVersionSwitchWithDays>;
    /**
     * Add preview (#37): proration, next-period price, redundancy hint,
     * requires check and blockers — show BEFORE booking.
     */
    previewAddBundle: (
        bundleVersionId: string,
        options?: BundleBookingOptions,
    ) => Promise<BundleAddPreviewShape>;
    /** Cancel preview (#37): effective date + savings from the next period on. */
    previewCancelBundle: (subscriptionBundleId: string) => Promise<BundleCancelPreviewShape>;
}

export function useTenantBilling(options: UseTenantBillingOptions = {}): UseTenantBillingResult {
    const apiPrefix = trimTrailingSlashes(options.apiPrefix ?? '/billing');
    const http = options.http ?? defaultHttpClient();

    const usage = ref<UsageSnapshotShape | null>(null);
    const loading = ref(false);
    const error = ref<Error | null>(null);
    const subscriptionBundles = ref<SubscriptionBundleShape[]>([]);

    const at = (path: string): string => `${apiPrefix}${path}`;

    // A subscription taken out again is another one: its plan, its term and
    // the add-ons it comes back with.
    const reads = rereadWhenTenantMoves(() => void read({ keepsShownOnFailure: true }));
    let latestBundleRead = 0;
    let addOnsWereRead = false;

    async function read({ keepsShownOnFailure }: { keepsShownOnFailure: boolean }): Promise<void> {
        const isLatest = reads.begin();
        loading.value = true;
        error.value = null;
        try {
            const answered = await sendJson<UsageSnapshotShape>(http, 'GET', at('/usage'));
            if (isLatest()) usage.value = answered ?? null;
        } catch (err) {
            if (isLatest()) {
                error.value = err instanceof Error ? err : new Error(String(err));
                if (!keepsShownOnFailure) usage.value = null;
            }
        } finally {
            if (isLatest()) loading.value = false;
        }
        // Reload bundles non-fatally — a missing/4xx endpoint must not tip the
        // plan page into an error state.
        if (isLatest()) await readBundles({ keepsShownOnFailure });
    }

    function reload(): Promise<void> {
        return read({ keepsShownOnFailure: false });
    }

    /**
     * After a change this page made. It went through, so what was read stays
     * where reading again fails: cleared, the page would say no more than that
     * something failed, to a tenant that has just bought something.
     */
    function readAfterChange(): Promise<void> {
        return read({ keepsShownOnFailure: true });
    }

    async function readBundles({
        keepsShownOnFailure,
    }: {
        keepsShownOnFailure: boolean;
    }): Promise<void> {
        latestBundleRead += 1;
        const bundleRead = latestBundleRead;
        let answered: SubscriptionBundleShape[] | undefined;
        try {
            answered = await sendJson<SubscriptionBundleShape[]>(
                http,
                'GET',
                at('/subscription-bundles'),
            );
            addOnsWereRead = true;
        } catch (err) {
            // Answered by the list that stands: none for a page that has no
            // such route, what was read for one whose reading again failed.
            // That one may miss an add-on just booked, which is said.
            if (keepsShownOnFailure) {
                if (addOnsWereRead && bundleRead === latestBundleRead) {
                    error.value ??= err instanceof Error ? err : new Error(String(err));
                }
                return;
            }
        }
        if (bundleRead === latestBundleRead) subscriptionBundles.value = answered ?? [];
    }

    function loadBundles(): Promise<void> {
        return readBundles({ keepsShownOnFailure: false });
    }

    /**
     * List prices for the bundles a store is about to show, resolved for this
     * tenant's plan.
     *
     * The public catalogue serves base prices and has no plan to resolve a
     * `BundlePricingOverride` against, so a bundle priced only through an
     * override reads there as having no price at all.
     *
     * Answers `{}` where the consumer has not wired the route, which leaves the
     * catalogue's own figures standing — what every consumer had before. Any
     * other failure **throws**: prices that could not be loaded and prices that
     * do not exist are different states, and answering both with an empty map
     * puts the public catalogue's numbers on screen with nothing to say they
     * are not the ones being charged.
     */
    async function loadBundlePrices(
        bundleVersionIds: string[],
    ): Promise<Record<string, ResolvedBundlePrice>> {
        if (bundleVersionIds.length === 0) return {};
        // In batches, because the endpoint caps a request at BUNDLE_PRICE_LOOKUP_LIMIT
        // ids and a catalogue larger than that would otherwise be rejected
        // whole. The failure would be silent — the catch below turns it into an
        // empty map — and every card would quietly fall back to the public
        // catalogue's base prices, which is exactly what this call exists to
        // stop.
        const batches: string[][] = [];
        for (let from = 0; from < bundleVersionIds.length; from += BUNDLE_PRICE_LOOKUP_LIMIT) {
            batches.push(bundleVersionIds.slice(from, from + BUNDLE_PRICE_LOOKUP_LIMIT));
        }
        try {
            const answers = await Promise.all(
                batches.map((ids) =>
                    sendJson<Record<string, ResolvedBundlePrice>>(
                        http,
                        'POST',
                        at('/subscription-bundles/prices'),
                        { bundleVersionIds: ids },
                    ),
                ),
            );
            return Object.assign({}, ...answers.map((answer) => answer ?? {}));
        } catch (err) {
            // An absent endpoint is a consumer that has not wired this route,
            // and falling back to the catalogue's own figures is the right,
            // permanent answer for them. Anything else — a 500, a dropped
            // connection — is a failure to load prices, and answering it the
            // same way prices every card from the public catalogue with nothing
            // on screen to say so.
            if (isEndpointAbsent(err)) return {};
            throw err;
        }
    }

    async function addBundle(bundleVersionId: string, options: BundleBookingConfirmation = {}) {
        const body = bundleBookingBody(bundleVersionId, options);
        if (options.addOnsEnding !== undefined) body.addOnsEnding = [...options.addOnsEnding];
        await reads.changing(() => sendJson(http, 'POST', at('/subscription-bundles'), body));
        // The plan's features and quotas count the add-ons in: the usage too.
        await readAfterChange();
    }

    async function cancelBundle(subscriptionBundleId: string, expectedEffectiveAt?: string) {
        await reads.changing(() =>
            sendJson(
                http,
                'DELETE',
                at(`/subscription-bundles/${subscriptionBundleId}`),
                expectedEffectiveAt === undefined ? {} : { expectedEffectiveAt },
            ),
        );
        await readAfterChange();
    }

    async function reactivateBundle(
        subscriptionBundleId: string,
        addOnsEnding?: readonly string[],
    ) {
        await reads.changing(() =>
            sendJson(
                http,
                'POST',
                at(`/subscription-bundles/${subscriptionBundleId}/reactivate`),
                addOnsEnding === undefined ? {} : { addOnsEnding: [...addOnsEnding] },
            ),
        );
        await readAfterChange();
    }

    async function switchBundleToReplacement(
        subscriptionBundleId: string,
        bundleVersionId: string,
    ): Promise<BundleRetirementSwitchResult> {
        const result = await reads.changing(() =>
            postJson<BundleRetirementSwitchResult>(
                http,
                at(`/subscription-bundles/${subscriptionBundleId}/retirement/switch`),
                { bundleVersionId },
            ),
        );
        // The add-on's features and quotas follow the version: the usage too.
        await readAfterChange();
        return result;
    }

    async function acceptBundleVersionOffer(
        subscriptionBundleId: string,
        bundleVersionId: string,
        offerClass?: BundleVersionOfferWithDays['class'],
    ): Promise<BundleVersionSwitchWithDays> {
        const result = await reads.changing(() =>
            postJson<BundleVersionSwitchWithDays>(
                http,
                at(`/subscription-bundles/${subscriptionBundleId}/version-offer/accept`),
                offerClass === undefined
                    ? { bundleVersionId }
                    : { bundleVersionId, class: offerClass },
            ),
        );
        // A switch at once moves the add-on's features and quotas: the usage too.
        await readAfterChange();
        return result;
    }

    async function previewAddBundle(
        bundleVersionId: string,
        options: BundleBookingOptions = {},
    ): Promise<BundleAddPreviewShape> {
        return postJson<BundleAddPreviewShape>(
            http,
            at('/subscription-bundles/preview'),
            bundleBookingBody(bundleVersionId, options),
        );
    }

    async function previewCancelBundle(
        subscriptionBundleId: string,
    ): Promise<BundleCancelPreviewShape> {
        return postJson<BundleCancelPreviewShape>(http, at('/subscription-bundles/preview'), {
            subscriptionBundleId,
        });
    }

    async function previewPlanChange(plan: string, billingCycle: BillingCycleStr) {
        return postJson<PlanChangePreviewShape>(http, at('/plan/preview'), { plan, billingCycle });
    }

    async function changePlan(
        plan: string,
        billingCycle: BillingCycleStr,
        planVersionId: string | null,
        addOnsEnding?: readonly string[],
    ) {
        // No timing in the body. The server decides when a change lands from
        // the plan direction, the cycle direction and the minimum term — none
        // of which a browser can see, and all of which it used to be trusted to
        // report back. A caller that sent `effectiveImmediately: true` could
        // end a term it was inside.
        const bound =
            planVersionId === null ? { plan, billingCycle } : { plan, billingCycle, planVersionId };
        await reads.changing(() =>
            sendJson(
                http,
                'POST',
                at('/plan'),
                addOnsEnding === undefined ? bound : { ...bound, addOnsEnding: [...addOnsEnding] },
            ),
        );
        await readAfterChange();
    }

    async function loadVersionOffer(): Promise<VersionOfferShape | null> {
        const { offer } = await getJson<{ offer: VersionOfferShape | null }>(
            http,
            at('/version-offer'),
        );
        return offer;
    }

    async function acceptVersionOffer(
        planVersionId: string,
        addOnsEnding?: readonly string[],
        offerClass?: VersionOfferShape['class'],
    ): Promise<VersionSwitchWithDays> {
        const shown = switchNaming(planVersionId, addOnsEnding);
        const result = await reads.changing(() =>
            postJson<VersionSwitchWithDays>(
                http,
                at('/version-offer/accept'),
                offerClass === undefined ? shown : { ...shown, class: offerClass },
            ),
        );
        await readAfterChange();
        return result;
    }

    async function switchToReplacement(
        planVersionId: string,
        addOnsEnding?: readonly string[],
    ): Promise<RetirementSwitchResult> {
        const result = await reads.changing(() =>
            postJson<RetirementSwitchResult>(
                http,
                at('/retirement/switch'),
                switchNaming(planVersionId, addOnsEnding),
            ),
        );
        await readAfterChange();
        return result;
    }

    async function cancelSubscription(
        expectedEffectiveAt?: string,
        expectedDeletesOn?: CalendarDay,
    ): Promise<CancellationResultShape> {
        // What the page showed, sent back for the server to check. It refuses
        // with `CANCELLATION_TERMS_CHANGED` if its own answer differs — a
        // dialog opened before a notice deadline and confirmed after it would
        // otherwise deliver a date a year past the one on the button, and one
        // left open across a change of the read-only period would record a
        // deletion day the tenant never read. A day the page did not show is
        // not sent: the server refuses one where it announces none.
        const shown: { expectedEffectiveAt?: string; expectedDeletesOn?: CalendarDay } = {};
        if (expectedEffectiveAt) shown.expectedEffectiveAt = expectedEffectiveAt;
        if (expectedDeletesOn) shown.expectedDeletesOn = expectedDeletesOn;
        // Cancelled, the subscription may have ended at once, which holds the
        // tenant to reading.
        const result = await reads.changing(() =>
            postJson<CancellationResultShape>(
                http,
                at('/cancel'),
                Object.keys(shown).length > 0 ? shown : undefined,
            ),
        );
        await readAfterChange();
        return result;
    }

    function hasFeature(key: string): boolean {
        return usage.value?.limits.features.includes(key) ?? false;
    }

    if (options.autoLoad !== false) {
        queueMicrotask(() => void reload());
    }

    return {
        usage,
        loading,
        error,
        reload,
        previewPlanChange,
        changePlan,
        loadVersionOffer,
        acceptVersionOffer,
        switchToReplacement,
        cancelSubscription,
        hasFeature,
        subscriptionBundles,
        loadBundles,
        addBundle,
        loadBundlePrices,
        cancelBundle,
        reactivateBundle,
        switchBundleToReplacement,
        acceptBundleVersionOffer,
        previewAddBundle,
        previewCancelBundle,
    };
}
