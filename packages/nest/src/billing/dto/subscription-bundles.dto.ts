// DTOs for `TenantSubscriptionBundlesController` (
// P11.7.3). class-validator validation at the HTTP boundary.

import {
    ArrayMaxSize,
    IsArray,
    IsIn,
    IsInt,
    IsISO8601,
    IsNotEmpty,
    IsOptional,
    IsString,
    IsUUID,
    Matches,
    Max,
    Min,
} from 'class-validator';

import { BUNDLE_PRICE_LOOKUP_LIMIT } from '@saasicat/core';

import { OFFERED_CLASSES, type OfferedClass } from '../offer-class-shown.js';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}(T.*)?$/;

export class AddSubscriptionBundleDto {
    @IsUUID()
    bundleVersionId!: string;

    /**
     * Optional — override for the minimum term (months). `0` = no
     * minimum term. Default comes from the `SubscriptionBundleConfig`
     * (platform = no commitment).
     */
    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(120)
    minimumTermMonths?: number;

    /**
     * The rhythm to bill this bundle in. Defaults to the plan's.
     *
     * A bundle may run in a shorter rhythm than its plan — monthly beside a
     * yearly plan is the interesting case — but never a longer one. A yearly
     * bundle on a monthly plan is refused rather than modelled: it has no
     * boundary to meet, and every one of the plan's twelve period ends is a
     * moment the plan could stop and leave the bundle committed with nothing to
     * grant.
     */
    @IsOptional()
    @IsIn(['MONTHLY', 'YEARLY'])
    billingCycle?: 'MONTHLY' | 'YEARLY';

    /**
     * The bookings the page said end with this one (`addOnsEnding` of the
     * preview it showed), by id. Optional, and checked rather than trusted:
     * where the booking ends others by now, it is refused with
     * `SUBSCRIPTION_CHANGED` and nothing is written — what the subscriber
     * agreed to is what the page showed them.
     */
    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    @IsNotEmpty({ each: true })
    addOnsEnding?: string[];
}

/**
 * Body of `POST /billing/subscription-bundles/preview` (#37). Exactly one
 * of `bundleVersionId` (add preview) or `subscriptionBundleId`
 * (cancel preview) — the controller enforces this.
 */
export class PreviewSubscriptionBundleDto {
    /** Add preview: BundleVersion to be booked. */
    @IsOptional()
    @IsUUID()
    bundleVersionId?: string;

    /** Cancel preview: existing Bundle booking. */
    @IsOptional()
    @IsUUID()
    subscriptionBundleId?: string;

    /** Add preview only — override analogous to `AddSubscriptionBundleDto`. */
    @IsOptional()
    @IsInt()
    @Min(0)
    @Max(120)
    minimumTermMonths?: number;

    /**
     * Add preview only — the rhythm to quote, analogous to
     * `AddSubscriptionBundleDto`. Defaults to the plan's.
     *
     * The booking has taken this since bundles gained a rhythm of their own.
     * The preview not taking it meant a tenant asking for a monthly bundle on a
     * yearly plan was quoted the yearly one and then charged the monthly one —
     * a preview describing a different contract from the one written, which is
     * the one thing a preview may never do.
     */
    @IsOptional()
    @IsIn(['MONTHLY', 'YEARLY'])
    billingCycle?: 'MONTHLY' | 'YEARLY';
}

/**
 * A booking's switch to another version of its add-on — the replacement a
 * retirement names, or a newer version offered: the version the page showed,
 * so a retirement or an offer that changed meanwhile is refused rather than
 * taken.
 */
export class SwitchSubscriptionBundleDto {
    @IsUUID()
    bundleVersionId!: string;
}

/** Taking a newer version of an add-on: the version the page showed, and the kind of offer it was. */
export class AcceptBundleVersionOfferDto extends SwitchSubscriptionBundleDto {
    /**
     * The kind of offer the page showed (`class` of the offer). Optional, and
     * checked rather than trusted: an offer that is of another kind by now
     * applies at another time and may charge at once, so the switch is refused
     * with `BUNDLE_VERSION_OFFER_CHANGED` and the offer as it stands.
     */
    @IsOptional()
    @IsIn(OFFERED_CLASSES)
    class?: OfferedClass;
}

export class CancelSubscriptionBundleDto {
    /**
     * Optional — default = `new Date()` server-side. Format: ISO-8601
     * (`YYYY-MM-DD` or full timestamp). Usually not set by the tenant
     * self-service.
     */
    @IsOptional()
    @Matches(ISO_DATE_PATTERN, {
        message: 'canceledAt must be an ISO date (YYYY-MM-DD)',
    })
    canceledAt?: string;

    /**
     * The date the page said the add-on ends on (`effectiveAt` of the cancel
     * preview it showed). Optional, and checked rather than trusted: where the
     * cancellation takes effect on another date by now, it is refused with
     * `SUBSCRIPTION_CHANGED` and nothing is written.
     */
    @IsOptional()
    @IsISO8601()
    expectedEffectiveAt?: string;
}

export class ReactivateSubscriptionBundleDto {
    /**
     * The bookings the page said end once the cancellation is undone
     * (`reactivation.addOnsEnding` of the row it showed), by id. Optional, and
     * checked rather than trusted: where undoing it ends others by now, it is
     * refused with `SUBSCRIPTION_CHANGED` and nothing is written.
     */
    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    @IsNotEmpty({ each: true })
    addOnsEnding?: string[];
}

/** Which bundles the store is showing, so their prices can be resolved. */
export class BundlePriceLookupDto {
    /**
     * Capped rather than unbounded: the caller names what it is displaying, and
     * a page shows a catalogue, not a database. Each id costs a lookup.
     */
    @IsArray()
    @ArrayMaxSize(BUNDLE_PRICE_LOOKUP_LIMIT)
    @IsUUID('4', { each: true })
    bundleVersionIds!: string[];
}
