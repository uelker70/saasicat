// Subscription — platform table wire format.

import type { PlanId, QuotaKey, FeatureKey } from './plan-catalog.types.js';
import type { BillingCycle } from './promo-code.types.js';
import type { CustomLimits } from './custom-limits.js';
import type { BundleVersionRetiredNotice } from './bundle-version-retirement.types.js';
import type { ContractAgreement } from './subscription-contract.types.js';
import type { WithDays } from './days-beside-moments.js';
import type { SubscriptionUsageRecord } from './ports/billing-ports.types.js';
import type { CalendarDay } from './zoned-day.js';

export type SubscriptionStatus = 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'CANCELED' | 'PENDING_SALES';

/**
 * The manifest capability that announces which subscriptions run without a
 * contract, so nobody charges them (`SC-ADM-073`). The platform sets it where
 * it writes contracts and can read the subscriptions of a list in one go; the
 * operator's lists ask only where it is set.
 */
export const SUBSCRIPTIONS_WITHOUT_CONTRACT_CAPABILITY = 'subscriptions.withoutContract';

export interface Subscription {
    id: string;
    tenantId: string;
    planId: PlanId;
    /** FK to PlanVersion — binding for existing subscriptions (contract protection P1). */
    planVersionId: string;
    billingCycle: BillingCycle;
    status: SubscriptionStatus;

    /** Override per tenant; unset fields fall back to the PlanVersion. */
    customLimits?: CustomLimits | null;
    /** ENTERPRISE special contract. */
    customMonthlyNet?: number | null;

    isPilot: boolean;
    pilotEndsAt: string | null;
    pilotNote?: string | null;

    trialEndsAt: string | null;
    startedAt: string;
    canceledAt: string | null;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;

    /** Plan change at period end. */
    pendingPlanId: PlanId | null;
    pendingBillingCycle: BillingCycle | null;
    pendingEffectiveAt: string | null;

    postTrialPlanId: PlanId | null;
    trialEntitlementPlanId: PlanId | null;

    createdAt: string;
    updatedAt: string;
}

// ──────────────────────────────────────────────────────────────────
// PlanVersion — contract protection model (ROADMAP §3.1)
// ──────────────────────────────────────────────────────────────────

export type VersionChangeDirection = 'IMPROVEMENT' | 'REGRESSION' | 'NEUTRAL';

export interface VersionChange {
    field: string;
    oldValue: unknown;
    newValue: unknown;
    direction: VersionChangeDirection;
}

export interface VersionedEntityBase {
    id: string;
    version: number;
    /** Predecessor the draft diffed against. */
    baseVersionId: string | null;
    /** null = draft, set = live or superseded. */
    publishedAt: string | null;
    /** set = no longer marketed, but contractually valid for existing subscriptions. */
    supersededAt: string | null;
    publishedChanges: VersionChange[] | null;
    /** Required on publish; quoted in notification emails. */
    changeNote: string;
    /** Computed on publish. */
    nonRegressive: boolean;
    /**
     * From when this version is active for *new* bookings.
     * null = draft (no date yet). Required on publish; must lie strictly after
     * the `validFrom` of the predecessor version.
     */
    validFrom: string | null;
    /**
     * Until when this version is available for *new* bookings; null = unlimited.
     * Automatically set to `successor.validFrom - 1 day` when a successor
     * version is published (auto-succession).
     * Existing subscriptions (P1) are unaffected by this.
     */
    validUntil: string | null;
    createdByUserId: string | null;
    publishedByUserId: string | null;
    createdAt: string;
    updatedAt: string;

    /**
     * Computed on the list read in the service: `true` when no version with a
     * higher `version` number (same lineage) exists. Needed to keep a
     * published-but-future version editable — only the last one in the chain
     * may be readjusted, because successor versions would otherwise become
     * inconsistent. Optional, because adapter reads that do not set the field
     * are interpreted by the helper as `undefined → false` (= frozen).
     */
    isLatestInChain?: boolean;

    /**
     * Computed on the list read in the service: number of subscriptions that
     * bind this version. Needed to keep a published-but-future version
     * editable — as soon as a booking exists, the version is frozen because it
     * has become part of the contract. Optional for backwards-compat reasons;
     * the helper defensively interprets `undefined` as `>0` (= frozen). How the
     * adapter counts depends on the version type: PlanVersion via
     * `Subscription.planVersionId` (+ `pendingChangeVersionId`), BundleVersion
     * via the respective app-specific Subscription→Bundle binding.
     */
    subscriptionCount?: number;
}

/**
 * SubscriptionBundle — wire format of the `subscription_bundles` junction
 *. Models a **standalone** bundle booking of a
 * subscription, analogous to the plan booking; bundles are maintained with
 * their own minimum term + their own cancellation (user requirement from
 * P11.7.3).
 *
 * - `bundleVersionId` binds the booking to an *exact* BundleVersion. A newer
 *   version of the add-on does not change it by being published: an add-on
 *   retirement moves the booking onto its replacement at its date
 *   (`SC-BUN-080`), and the subscriber moves it by taking a newer version
 *   offered (`SC-BUN-107`).
 * - `startedAt` is the contract start of this booking.
 * - `minimumTermEndsAt` = end of the minimum term; `null` = no minimum term
 *   (platform default = no commitment, set service-side).
 * - `canceledAt` / `canceledEffectiveAt`: cancellation anchor vs. effective
 *   date. Before the minimum term ends, `canceledEffectiveAt =
 *   minimumTermEndsAt`, otherwise the subscription's period end.
 *
 * Existing-subscription protection: for SuperAdmin editor editability,
 * `SubscriptionRepository.countByBundleVersionId` counts the non-canceled
 * entries (`canceledAt IS NULL OR canceledEffectiveAt > NOW()`).
 */
export interface SubscriptionBundleRecord {
    id: string;
    subscriptionId: string;
    bundleVersionId: string;
    startedAt: Date;
    minimumTermEndsAt: Date | null;
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
    /**
     * The rhythm this booking is billed in, and the window it is billed for.
     *
     * A bundle's periods end on the day its plan's do: each runs to the next
     * day a cycle of the plan ends on. That is a whole cycle, except for the
     * first, from the booking to that day, and for the one after a change that
     * moved the day; those are short. `computeNextBundlePeriod` answers which
     * one is next. Null on a booking made before these fields existed, or on
     * one whose plan has no period; readers fall back to the plan's cycle.
     */
    billingCycle: BillingCycle | null;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    /**
     * A switch to another version of the add-on, taken for the end of the
     * booking's running term because it takes something away (`SC-BUN-107`):
     * the version the booking continues on, and from when. Both null where
     * none is scheduled. The run that makes the switch at that moment clears
     * them; until then the booking stays on `bundleVersionId`.
     */
    pendingBundleVersionId: string | null;
    pendingVersionEffectiveAt: Date | null;
    /**
     * What the subscriber agreed to by scheduling that switch, recorded by the
     * contract it is made in where no later agreement of theirs is in force by
     * then; null where none is scheduled, or where it was scheduled before
     * agreements were recorded.
     */
    pendingAgreement: ContractAgreement | null;
    /**
     * What the subscriber agreed to by making the booking: what a contract
     * written for it later records — the charge journal's, where the booking's
     * own contract could not be written — where no later agreement of theirs
     * is in force. Null on a booking made before agreements were recorded.
     */
    agreement: ContractAgreement | null;
    createdAt: Date;
    updatedAt: Date;
}

/**
 * The moments of a booking a tenant is shown as days. The server hands out the
 * days of each beside it (`withDays`), in the installation's zone, so a page —
 * or an application's own screen built from the same answer — writes them as
 * they are.
 */
export const SUBSCRIPTION_BUNDLE_MOMENTS = [
    'startedAt',
    'minimumTermEndsAt',
    'canceledAt',
    'canceledEffectiveAt',
    'currentPeriodEnd',
    'pendingVersionEffectiveAt',
] as const satisfies ReadonlyArray<keyof SubscriptionBundleRecord>;

/**
 * The moments of a subscription a tenant is shown as days. `GET /billing/usage`
 * hands out the days of each beside it (`withDays`), in the installation's
 * zone, as it does for a booking's.
 */
export const SUBSCRIPTION_USAGE_MOMENTS = [
    'trialEndsAt',
    'startedAt',
    'currentPeriodStart',
    'currentPeriodEnd',
    'pendingEffectiveAt',
    'canceledAt',
    'canceledEffectiveAt',
] as const satisfies ReadonlyArray<keyof SubscriptionUsageRecord>;

/** The days `GET /billing/usage` hands out beside a subscription's moments. */
export type SubscriptionUsageDays = Omit<
    WithDays<SubscriptionUsageRecord, (typeof SUBSCRIPTION_USAGE_MOMENTS)[number]>,
    keyof SubscriptionUsageRecord
> & {
    /**
     * The day a pilot ends on. It is picked in a date field and stored as that
     * day's UTC midnight, so it is the same day in every zone and has no
     * `until` and `from` of its own. Null without a pilot end.
     */
    pilotEndsDay: CalendarDay | null;
};

/** The days `GET /billing/subscription-bundles` hands out beside a booking's moments. */
export type SubscriptionBundleDays = Omit<
    WithDays<SubscriptionBundleRecord, (typeof SUBSCRIPTION_BUNDLE_MOMENTS)[number]>,
    keyof SubscriptionBundleRecord
>;

/**
 * API view for `GET /billing/subscription-bundles`: record + denormalized
 * bundle info (key/label/price) from the booked BundleVersion. This lets the
 * UI show booked bundles without a catalog join — the catalog may exclude
 * filtered/superseded versions, otherwise the display falls back to the raw
 * bundleVersionId (UUID).
 */
export interface SubscriptionBundleView extends SubscriptionBundleRecord {
    bundleKey: string | null;
    label: string | null;
    /**
     * What this booking is billed at, in the rhythm it was booked in and with
     * the plan's pricing override applied.
     *
     * It was `monthlyNet` until 2026-08-27 and carried the bundle's base
     * monthly price whatever the booking was — so a yearly booking of a bundle
     * priced 10 monthly and 100 yearly reported 10. The name was half the
     * defect: a field called `monthlyNet` on a yearly booking cannot be right.
     */
    priceNet: number | null;
    /**
     * The number of the version a switch scheduled for the end of the booking's
     * term moves it to (`pendingBundleVersionId`); null where none is
     * scheduled.
     */
    pendingVersion?: number | null;
    /**
     * The retirement of the add-on version this booking is on, as the
     * subscriber was told it (`SC-BUN-046`); absent or null where none was
     * told, or once the booking is on another version.
     */
    retirement?: BundleVersionRetiredNotice | null;
}

export interface CreateSubscriptionBundleData {
    subscriptionId: string;
    bundleVersionId: string;
    startedAt: Date;
    /** Null unless a commitment was configured or asked for. */
    minimumTermEndsAt?: Date | null;
    /** The rhythm and window worked out above this port. */
    billingCycle?: BillingCycle | null;
    currentPeriodStart?: Date | null;
    currentPeriodEnd?: Date | null;
    /** What the subscriber agrees to by making the booking: the file's, now. */
    agreement: ContractAgreement | null;
}

/**
 * What a booking was read on: its version, and the switch it has scheduled. An
 * end decided for that version alone carries it, and the store writes the end
 * only while the booking still stands there.
 */
export type BookingVersionRead = Pick<
    SubscriptionBundleRecord,
    'bundleVersionId' | 'pendingBundleVersionId' | 'pendingVersionEffectiveAt'
>;

/**
 * The end of the period a booking was read in, null where it had none. An end
 * dated by that period carries it, and the store writes the end only while no
 * other request has opened another period of the booking.
 */
export type BookingPeriodRead = Pick<SubscriptionBundleRecord, 'currentPeriodEnd'>;

/**
 * The cancellation a booking was read with: none — both null — or the moment
 * it was declared and the moment it takes effect. A version switch decided
 * from that read carries it, and the store moves the booking, or schedules its
 * switch, only while its cancellation still stands so.
 */
export type BookingCancellationRead = Pick<
    SubscriptionBundleRecord,
    'canceledAt' | 'canceledEffectiveAt'
>;

export interface CancelSubscriptionBundleData {
    canceledAt: Date;
    /**
     * Effective date the cancellation takes effect. The service computes it:
     * max(canceledAt + 1 period, minimumTermEndsAt).
     */
    canceledEffectiveAt: Date;
    /**
     * Where the caller read the booking, where it decided to end it for that
     * version alone: the cancellation is written only while the booking is
     * still on that version with that switch, and refused as moved otherwise.
     * Absent, the version does not matter.
     */
    whileOn?: BookingVersionRead;
    /**
     * The period the caller read the booking in, where it dated the end by
     * it: the cancellation is written only while the booking's period still
     * ends then, or while it still has none where none was read, and refused
     * as moved otherwise. Absent, the period does not matter.
     */
    whilePeriod?: BookingPeriodRead;
}

export interface PlanVersion extends VersionedEntityBase {
    planId: PlanId;
    features: FeatureKey[];
    quotas: Partial<Record<QuotaKey, number>>;
    monthlyNet: number;
    yearlyNet: number;
    marketed: boolean;
}
