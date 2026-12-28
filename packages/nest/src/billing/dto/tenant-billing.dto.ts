import {
    IsArray,
    IsIn,
    IsISO8601,
    IsNotEmpty,
    IsOptional,
    IsString,
    Matches,
} from 'class-validator';
import {
    BILLING_CYCLES,
    CALENDAR_DAY_PATTERN,
    type BillingCycle,
    type CalendarDay,
} from '@saasicat/core';

import { OFFERED_CLASSES, type OfferedClass } from '../offer-class-shown.js';

// DTOs for tenant self-service mutations. Plan IDs are validated as strings
// (no hard enum), because the allowed values come from the consumer's
// PlanCatalog — the platform service checks admissibility against the catalog
// and blocks unknown plans there, server-side. The rhythm is one of the two a
// plan is sold in.

const PLAN_PATTERN = /^[A-Z][A-Z0-9_]*$/;

export class PreviewPlanChangeDto {
    @IsString()
    @Matches(PLAN_PATTERN, { message: 'plan must be SCREAMING_SNAKE_CASE' })
    plan!: string;

    @IsIn(BILLING_CYCLES)
    billingCycle!: BillingCycle;
}

/**
 * A plan change carries what to change to, never when.
 *
 * It used to carry `effectiveImmediately`, and the route honoured it — so a
 * direct call could take the immediate path and end a term the customer was
 * inside. When a change lands follows from the plan direction, the cycle
 * direction and the minimum term, all of which the server knows and the caller
 * does not.
 *
 * What it does carry is the version its preview showed (`planVersionId`, the
 * preview's `target.planVersionId`). The server reads the preview again and
 * changes only while that is still the version on sale, so nobody is bound to
 * a price they were not shown. A change has to name it where the preview
 * names one. Only a change that keeps the version bound names none — the same
 * plan on a subscription bound to a version; one bound to none is quoted the
 * version on sale, and names it.
 */
export class ChangePlanDto extends PreviewPlanChangeDto {
    @IsOptional()
    @IsString()
    @IsNotEmpty()
    planVersionId?: string;

    /**
     * The bookings the page said the change ends (`addOnsEnding` of the
     * preview it showed) — at once, or for the moment a change that waits for
     * the end of the term takes effect — by id. Optional, and checked rather
     * than trusted: where the change ends others by now, it is refused with
     * `SUBSCRIPTION_CHANGED` and nothing is written.
     */
    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    @IsNotEmpty({ each: true })
    addOnsEnding?: string[];
}

/**
 * Taking a version offer names the version the page showed: the server reads
 * the offer again and switches only while that version is still the one
 * offered. How and when it is taken follows from the offer.
 */
export class AcceptVersionOfferDto {
    @IsString()
    @IsNotEmpty()
    planVersionId!: string;

    /**
     * The bookings the page said end with the switch (`addOnsEnding` of the
     * offer it showed), by id. Optional, and checked rather than trusted:
     * where the offer ends others by now, the switch is refused with
     * `VERSION_OFFER_CHANGED` and the offer as it stands, and nothing is
     * written — what the subscriber agreed to is what the page showed them.
     */
    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    @IsNotEmpty({ each: true })
    addOnsEnding?: string[];

    /**
     * The kind of offer the page showed (`class` of the offer). Optional, and
     * checked the same way: an offer that is of another kind by now applies at
     * another time and may charge at once, so the switch is refused with
     * `VERSION_OFFER_CHANGED` and the offer as it stands.
     */
    @IsOptional()
    @IsIn(OFFERED_CLASSES)
    class?: OfferedClass;
}

/** The replacement the page showed: the switch goes ahead only while it is still the one named. */
export class SwitchToReplacementDto {
    @IsString()
    @IsNotEmpty()
    planVersionId!: string;

    /**
     * The bookings the page said end with the switch (`addOnsEnding` of the
     * `retirementSwitch` it showed), by id. Optional, and checked rather than
     * trusted: where the switch ends others by now, it is refused with
     * `RETIREMENT_SWITCH_CHANGED` and the terms as they stand, and nothing is
     * written.
     */
    @IsOptional()
    @IsArray()
    @IsString({ each: true })
    @IsNotEmpty({ each: true })
    addOnsEnding?: string[];
}

/**
 * A cancellation carries nothing.
 *
 * It used to carry `immediately`, and honouring it let a tenant end a term they
 * were still inside — the one thing this route may not do. A cancellation is a
 * declaration; when it lands is decided from the minimum term and the notice
 * period, not asked for. Ending a contract on the spot is an operator's act and
 * goes through the operator's own path.
 *
 * Kept as an empty class rather than deleted so `whitelist` still strips a body
 * from a client that has not been updated, instead of the field reaching a
 * handler that would ignore it silently.
 */
export class CancelSubscriptionDto {
    /**
     * The effective date the page showed before the customer confirmed.
     *
     * Optional, and checked rather than trusted: if the server's own decision
     * differs, the request is refused with the new date so the page can ask
     * again. The window is small and the consequence is not — a dialog opened
     * before a notice deadline and confirmed after it promises January 2027 and
     * would deliver January 2028.
     *
     * This is the caller telling the server what only the caller knows: what
     * the human actually agreed to.
     */
    @IsOptional()
    @IsISO8601()
    expectedEffectiveAt?: string;

    /**
     * The day the page showed the tenant's data is deleted on, `YYYY-MM-DD`.
     * Checked the same way: where the server would announce another day, or
     * none, the request is refused with the days that apply now, and nothing
     * is written.
     */
    @IsOptional()
    @IsString()
    @Matches(CALENDAR_DAY_PATTERN, { message: 'expectedDeletesOn must be a day, YYYY-MM-DD' })
    @IsISO8601({ strict: true })
    expectedDeletesOn?: CalendarDay;
}
