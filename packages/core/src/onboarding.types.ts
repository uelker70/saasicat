// Onboarding & promo preview — wire format of the newly introduced REST endpoints
// in `@saasicat/nest`:
//   - POST /billing/promo/preview  (PromoCodePublicController, unbound
//     marketing/onboarding call, rate-limited)
//   - POST /billing/onboarding/initial-subscription  (TenantBillingController,
//     one-time onboarding step: plan + bundles + optional promo)
//
// (Phase 1).

import type { BillingCycle } from './promo-code.types.js';
import type { FeatureKey, PlanId, QuotaKey } from './plan-catalog.types.js';

// -----------------------------------------------------------------------------
// Promo preview (public endpoint)
// -----------------------------------------------------------------------------

export interface PromoPreviewRequest {
    /** Promo code (case-insensitive, normalized to uppercase in the service). */
    code: string;
    /** Plan ID the code is validated against. */
    plan: PlanId;
    billingCycle: BillingCycle;
    /** Optional — for the firstTimeCustomersOnly check. */
    email?: string;
}

/**
 * Wire format of the service response. Decimals as string (two decimal places),
 * dates as ISO-8601 string. Corresponds 1:1 to the service return type
 * `PreviewResult` (@saasicat/nest/promo).
 */
export type PromoPreviewResponse =
    { valid: false; reason: PromoPreviewInvalidReason } | PromoPreviewValidResponse;

export type PromoPreviewInvalidReason =
    | 'NOT_FOUND'
    | 'EXPIRED'
    | 'EXHAUSTED'
    | 'PAUSED'
    | 'PLAN_MISMATCH'
    | 'BILLING_MISMATCH'
    | 'BELOW_MINIMUM_AMOUNT'
    | 'WOULD_PRODUCE_ZERO_INVOICE'
    | 'NOT_FIRST_TIME_CUSTOMER'
    | 'RATE_LIMITED';

export interface PromoPreviewValidResponse {
    valid: true;
    code: string;
    label: string;
    discount: {
        valueType: 'PERCENT' | 'ABSOLUTE';
        /** Decimal-as-string. */
        value: string;
        durationType: 'ONCE' | 'MONTHS' | 'BILLING_CYCLES';
        durationValue: number | null;
    };
    price: {
        /** Decimal-as-string, e.g. "199.00". */
        originalGross: string;
        discountGross: string;
        /**
         * `discountGross` in net, converted at the installation's VAT rate —
         * the figure a page showing net prices takes off the plan price.
         */
        discountNet: string;
        discountedGross: string;
        includedVat: string;
        nextRegularAmountGross: string;
        /** ISO date from which the regular price applies, or null for ONCE. */
        regularStartsAt: string | null;
    };
}

// -----------------------------------------------------------------------------
// Onboarding initial subscription (tenant-authenticated)
// -----------------------------------------------------------------------------

export interface OnboardingSelectionRequest {
    plan: PlanId;
    billingCycle: BillingCycle;
    /**
     * Optional: live BundleVersion IDs of independently bookable bundles.
     * These are booked best-effort by the backend after the plan setup.
     */
    bundleVersionIds?: string[];
    /** Optional — if set, the code is redeemed atomically with the plan selection. */
    promoCode?: string;
}

export interface OnboardingSelectionResponse {
    plan: PlanId;
    billingCycle: BillingCycle;
    /**
     * Number of bundles actually booked. Bundles are added best-effort
     * **after** the plan change — one that is not booked is named in
     * `warnings`, and the plan change stands.
     */
    bundlesAdded: number;
    /**
     * Promo redemption — `null` if no code was sent or the redemption
     * failed (plan change + bundles are then persisted anyway; the UI shows
     * the hint `warnings` carries).
     */
    promoRedemption: OnboardingPromoRedemption | null;
    /**
     * What of the choice was not done although the plan stands: the code not
     * redeemed, each add-on not booked, each running add-on the plan includes
     * that did not end. Empty where all of it was done.
     */
    warnings: OnboardingWarning[];
}

/**
 * One thing onboarding did not do, as a page says it in the reader's language:
 * `resolveErrorMessage` with a catalogue builds the sentence from `code` and
 * `params`, after `writeValueParams` named the values that are words of the
 * platform's own and `writeDayParams` wrote the days `dayParams` names.
 *
 * A booking refused carries its refusal's own code and values, and the add-on
 * it is about beside them — `bundleVersionId` and `bundleName`, for the page to
 * put in front, since not every refusal's sentence names it. `bundleName` is
 * the version's identifier where neither the catalogue nor the refusal names
 * the add-on.
 */
export interface OnboardingWarning {
    code: string;
    /** English, for a page whose catalogue does not know the code. */
    message: string;
    /** The values the sentence names, beside it rather than inside it. */
    params: Record<string, string | number | readonly string[]>;
    /** The names in `params` whose values are days (`writeDayParams`). */
    dayParams?: readonly string[];
}

export interface OnboardingPromoRedemption {
    code: string;
    discount: {
        valueType: 'PERCENT' | 'ABSOLUTE';
        value: string;
        durationType: 'ONCE' | 'MONTHS' | 'BILLING_CYCLES';
        durationValue: number | null;
    };
    /** ISO date. */
    startsAt: string;
    /** ISO date or null for ONCE. */
    endsAt: string | null;
}

// Re-exports for the convenience of UI/client consumers.
export type { BillingCycle, PlanId, FeatureKey, QuotaKey };
