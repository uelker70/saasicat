// What a discount line was agreed as: which of it comes off the plan and which
// off an add-on, and how much in which period. Pure. The account books each
// period by it (`charge-derivation.ts`), and a contract counts by it what one of
// its periods costs (`discounts-carried.ts`).

import {
    dayOfMonthInZone,
    toCents,
    type BillingCycle,
    type ContractLineItemRecord,
} from '@saasicat/core';

import { advanceOneCycle, type BillingCalendar } from '../billing-period.js';
import { addOnOfPromotion } from '../promotion-target.js';
import { isRecord, numberOr0 } from './charge-entries.js';

const CENTS = 100;

/** What of a line says what it takes off, in which rhythm. */
export type DiscountTerms = Pick<ContractLineItemRecord, 'priceNet' | 'billingCycle' | 'metadata'>;

/** A discount line by what it comes off. */
export interface DiscountParts {
    /** The line without its promotions on add-ons: what of it comes off the plan. */
    readonly onPlan: DiscountTerms;
    /** Its promotions on each add-on, as a line of their own. */
    readonly onAddOns: readonly { key: string; part: DiscountTerms }[];
}

/** How many cycles a walk over periods takes at most, so a corrupt date cannot hang it. */
export const MAX_CYCLES = 600;

/**
 * What of a discount line comes off the plan, and what off each add-on: its
 * promotions on that add-on. A code is measured against the plan's price alone
 * (`SC-PROMO-029`), and a price held on this line is the plan's. `priced` are
 * the lines that say what each promotion was resolved for (`addOnOfPromotion`).
 */
export function partsByItem(
    line: DiscountTerms,
    priced: Parameters<typeof addOnOfPromotion>[1],
): DiscountParts {
    const { metadata } = line;
    if (
        !isRecord(metadata) ||
        metadata.generated !== true ||
        !Array.isArray(metadata.promotionSnapshots)
    ) {
        return { onPlan: line, onAddOns: [] };
    }
    const byItem = new Map<string | null, unknown[]>();
    for (const snapshot of metadata.promotionSnapshots) {
        const key = addOnOfPromotion(snapshot, priced);
        byItem.set(key, [...(byItem.get(key) ?? []), snapshot]);
    }
    return {
        onPlan: {
            ...line,
            metadata: { ...metadata, promotionSnapshots: byItem.get(null) ?? [] },
        },
        onAddOns: [...byItem].flatMap(([key, promotionSnapshots]) =>
            key === null
                ? []
                : [{ key, part: { ...line, metadata: { generated: true, promotionSnapshots } } }],
        ),
    };
}

/** What a discount takes off the period of its rhythm that starts at `periodStart`. */
export function discountInPeriod(
    line: DiscountTerms,
    first: Date,
    periodStart: Date,
    cycle: BillingCycle,
    calendar: BillingCalendar,
): number {
    const index = cyclesBetween(first, periodStart, cycle, calendar);
    return index === null ? 0 : discountFor(line, index, first, periodStart, calendar);
}

/**
 * What the promotions `part` on an add-on take off its period from `start`,
 * billed in their rhythm: for the months they were agreed for from `first`, the
 * start of the first plan period the agreement applies to, and one that states
 * no duration in the periods that start within that plan period.
 */
export function discountInAddOnPeriod(
    part: DiscountTerms,
    first: Date,
    start: Date,
    cycle: BillingCycle,
    calendar: BillingCalendar,
): number {
    const index = start < advanceOneCycle(first, cycle, calendar) ? 0 : 1;
    return discountFor(part, index, first, start, calendar);
}

/**
 * What a discount would still have taken off the periods of its rhythm that
 * start at or after `at`, had the rhythm not changed, no more than `priceNet`
 * off each. The period running at `at` had its share with its own charge.
 */
export function discountLeftAt(
    line: DiscountTerms,
    first: Date,
    at: Date,
    cycle: BillingCycle,
    calendar: BillingCalendar,
    priceNet = Infinity,
): number {
    let cents = 0;
    let periodStart = first;
    for (let index = 0; index < MAX_CYCLES; index++) {
        // Every part of a discount only ever stops applying, so the first
        // period it would take nothing off is the end of it.
        const amountNet = discountFor(line, index, first, periodStart, calendar);
        if (amountNet === 0) break;
        if (periodStart >= at) cents += toCents(Math.min(amountNet, priceNet));
        periodStart = advanceOneCycle(periodStart, cycle, calendar);
    }
    return cents / CENTS;
}

/** What a discount line takes off in the period `index` cycles after `first`, as a positive amount. */
export function discountFor(
    line: DiscountTerms,
    index: number,
    first: Date,
    periodStart: Date,
    calendar: BillingCalendar,
): number {
    const snapshots = discountSnapshotsOf(line);
    if (!snapshots) {
        // A discount line with nothing saying how long it runs: once.
        return index === 0 ? -line.priceNet : 0;
    }
    const withinMonths = (months: number) => periodStart < monthsAfter(first, months, calendar);
    let cents = 0;
    for (const promotion of snapshots.promotions) {
        const months = promotionMonths(promotion.value);
        const applies =
            promotion.type === 'intro' || promotion.type === 'freeMonths'
                ? months !== null && withinMonths(months)
                : index === 0;
        if (applies) cents += toCents(promotion.resolvedAmountNet);
    }
    const code = snapshots.promoCode;
    if (code) {
        const applies =
            code.durationType === 'MONTHS'
                ? withinMonths(code.durationValue ?? 0)
                : code.durationType === 'BILLING_CYCLES'
                  ? index < (code.durationValue ?? 0)
                  : index === 0;
        if (applies) cents += toCents(code.resolvedAmountNet);
    }
    const hold = snapshots.priceHold;
    if (hold && periodStart < hold.until) cents += toCents(hold.resolvedAmountNet);
    return cents / CENTS;
}

interface DiscountSnapshots {
    promotions: { type: string; value: unknown; resolvedAmountNet: number }[];
    promoCode: {
        durationType: string | null;
        durationValue: number | null;
        resolvedAmountNet: number;
    } | null;
    /**
     * The price a retirement's switch holds until the date the subscriber was
     * told: the difference to the version they left, taken off each period on
     * the version they switched to that starts before then (`SC-PRIC-063`).
     */
    priceHold: { planVersionId: string; until: Date; resolvedAmountNet: number } | null;
}

/**
 * The promotions and the promo code a generated discount line was built from,
 * or null for a line that carries none — one an application wrote itself.
 */
export function discountSnapshotsOf({
    metadata,
}: Pick<DiscountTerms, 'metadata'>): DiscountSnapshots | null {
    if (!isRecord(metadata) || metadata.generated !== true) return null;
    const promotions = Array.isArray(metadata.promotionSnapshots)
        ? metadata.promotionSnapshots.filter(isRecord).map((snapshot) => ({
              type: typeof snapshot.type === 'string' ? snapshot.type : '',
              value: snapshot.value,
              resolvedAmountNet: numberOr0(snapshot.resolvedAmountNet),
          }))
        : [];
    const code = isRecord(metadata.promoCodeSnapshot) ? metadata.promoCodeSnapshot : null;
    return {
        promotions,
        promoCode: code
            ? {
                  durationType: typeof code.durationType === 'string' ? code.durationType : null,
                  durationValue: typeof code.durationValue === 'number' ? code.durationValue : null,
                  resolvedAmountNet: numberOr0(code.resolvedAmountNet),
              }
            : null,
        priceHold: priceHoldOf(metadata.priceHold),
    };
}

function priceHoldOf(value: unknown): DiscountSnapshots['priceHold'] {
    if (!isRecord(value)) return null;
    if (typeof value.planVersionId !== 'string' || typeof value.until !== 'string') return null;
    const until = new Date(value.until);
    if (Number.isNaN(until.getTime())) return null;
    return {
        planVersionId: value.planVersionId,
        until,
        resolvedAmountNet: numberOr0(value.resolvedAmountNet),
    };
}

function promotionMonths(value: unknown): number | null {
    if (typeof value === 'number') return value;
    if (isRecord(value) && typeof value.months === 'number') return value.months;
    return null;
}

/** How many whole cycles lie between `from` and `to`, or null where `to` is not on the walk. */
function cyclesBetween(
    from: Date,
    to: Date,
    cycle: BillingCycle,
    calendar: BillingCalendar,
): number | null {
    let at = from;
    for (let step = 0; step < MAX_CYCLES; step++) {
        if (at.getTime() === to.getTime()) return step;
        if (at > to) return null;
        at = advanceOneCycle(at, cycle, calendar);
    }
    return null;
}

function monthsAfter(from: Date, months: number, calendar: BillingCalendar): Date {
    const { timeZone } = calendar;
    const stepping = {
        timeZone,
        anchorDay: calendar.anchorDay ?? dayOfMonthInZone(from, timeZone),
    };
    let at = from;
    for (let step = 0; step < months; step++) {
        at = advanceOneCycle(at, 'MONTHLY', stepping);
    }
    return at;
}
