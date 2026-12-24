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
import { addOnDiscountKeyOf, addOnOfPromotion } from '../promotion-target.js';
import { isRecord, numberOr0 } from './charge-entries.js';

const CENTS = 100;

/** What of a line says what it takes off, in which rhythm. */
export type DiscountTerms = Pick<
    ContractLineItemRecord,
    'sourceKey' | 'priceNet' | 'billingCycle' | 'metadata'
>;

/** A line a promotion may have been resolved for. */
export type PricedLine = Pick<
    ContractLineItemRecord,
    'kind' | 'sourceKey' | 'priceNet' | 'billingCycle'
>;

/** A discount line by what it comes off. */
export interface DiscountParts {
    /** The line without its promotions on add-ons: what of it comes off the plan, if anything. */
    readonly onPlan: DiscountTerms | null;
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
    const promotions = byItem.get(null) ?? [];
    const isOnAddOnsAlone =
        byItem.size > 0 &&
        promotions.length === 0 &&
        !isRecord(metadata.promoCodeSnapshot) &&
        !isRecord(metadata.priceHold);
    return {
        onPlan: isOnAddOnsAlone
            ? null
            : { ...line, metadata: { ...metadata, promotionSnapshots: promotions } },
        onAddOns: [...byItem].flatMap(([key, promotionSnapshots]) =>
            key === null
                ? []
                : [{ key, part: { ...line, metadata: { generated: true, promotionSnapshots } } }],
        ),
    };
}

/**
 * The key of each discount in `parts`: that of a line for it alone. Two lines
 * that name one discount give it one key, whatever else stands on either: a
 * promotion on the plan is on a line under a code where there is one, and on a
 * line of its own where there is none.
 */
export function discountKeysOf({ onPlan, onAddOns }: DiscountParts): string[] {
    return [
        ...(onPlan ? keysOfPart(onPlan, null) : []),
        ...onAddOns.flatMap(({ key, part }) => keysOfPart(part, key)),
    ];
}

/**
 * What the account books `parts`, the discounts agreed on `line` first, under:
 * the key of the line, or, where an earlier line of the agreement has taken it,
 * that of its first discount, one on the plan before one on an add-on. A promo
 * code keys every line it stands on, and the account keeps one entry per key and
 * period (`entryKeyOf`).
 */
export function bookedKeyOf(
    line: Pick<DiscountTerms, 'sourceKey'>,
    parts: DiscountParts,
    isTaken: (key: string) => boolean,
): string {
    const keys = [line.sourceKey, ...discountKeysOf(parts)];
    return keys.find((key) => !isTaken(key)) ?? line.sourceKey;
}

/** `parts` with those of their discounts whose key `isKept` takes (`discountKeysOf`). */
export function withDiscountsKept(
    { onPlan, onAddOns }: DiscountParts,
    isKept: (key: string) => boolean,
): DiscountParts {
    return {
        onPlan: onPlan && partKept(onPlan, null, isKept),
        onAddOns: onAddOns.flatMap(({ key, part }) => {
            const kept = partKept(part, key, isKept);
            return kept ? [{ key, part: kept }] : [];
        }),
    };
}

/** What of the part of a line on `on`, an add-on's key or null for the plan, `isKept` takes. */
function partKept(
    part: DiscountTerms,
    on: string | null,
    isKept: (key: string) => boolean,
): DiscountTerms | null {
    if (keysOfPart(part, on).every(isKept)) return part;
    const { promotions, code, hold } = snapshotsByKey(part, on);
    const promotionSnapshots = promotions.filter(({ key }) => isKept(key));
    const promoCodeSnapshot = code && isKept(code.key) ? code.snapshot : null;
    const priceHold = hold && isKept(hold.key) ? hold.snapshot : null;
    if (promotionSnapshots.length === 0 && !promoCodeSnapshot && !priceHold) return null;
    return {
        ...part,
        metadata: {
            generated: true,
            promotionSnapshots: promotionSnapshots.map(({ snapshot }) => snapshot),
            promoCodeSnapshot,
            ...(priceHold !== null && { priceHold }),
        },
    };
}

/**
 * `line` with those of its discounts alone that `parts` holds, for a contract
 * that names what is left of it.
 */
export function lineNaming<Line extends DiscountTerms>(
    line: Line,
    { onPlan, onAddOns }: DiscountParts,
): Line {
    const { metadata } = line;
    if (!isRecord(metadata)) return line;
    const { promotionSnapshots, promoCodeSnapshot, priceHold } = metadata;
    const promotions = Array.isArray(promotionSnapshots) ? promotionSnapshots : [];
    const held = [onPlan, ...onAddOns.map(({ part }) => part)].flatMap((part) =>
        isRecord(part?.metadata) ? [part.metadata] : [],
    );
    const isHeld = (snapshot: unknown) =>
        held.some(
            (one) =>
                one.promoCodeSnapshot === snapshot ||
                one.priceHold === snapshot ||
                (Array.isArray(one.promotionSnapshots) &&
                    one.promotionSnapshots.includes(snapshot)),
        );
    const isGone = (snapshot: unknown) => isRecord(snapshot) && !isHeld(snapshot);
    if (![...promotions, promoCodeSnapshot, priceHold].some(isGone)) return line;
    // The gross was recorded for all of it.
    const { discountGross: _gross, ...rest } = metadata;
    return {
        ...line,
        metadata: {
            ...rest,
            promotionSnapshots: promotions.filter((snapshot) => !isGone(snapshot)),
            ...(isGone(promoCodeSnapshot) && { promoCodeSnapshot: null }),
            ...(isGone(priceHold) && { priceHold: null }),
        },
    };
}

function keysOfPart(part: DiscountTerms, on: string | null): string[] {
    const { promotions, code, hold } = snapshotsByKey(part, on);
    const keys = [code, ...promotions, hold].flatMap((one) => (one ? [one.key] : []));
    // A reduction or a line that names nothing it was built from is one discount.
    return keys.length > 0 ? keys : [part.sourceKey];
}

/**
 * The key of the price a retirement's switch holds: that of the line the
 * platform writes for it alone, and its key too on a line an application
 * composed of it and other discounts.
 */
export function priceHoldKeyOf(retirementId: string): string {
    return `retirement-hold:${retirementId}`;
}

interface KeyedSnapshot {
    readonly key: string;
    readonly snapshot: unknown;
}

/** What a part was built from, by key; a promotion, a code or a hold that names no id goes by its line's. */
function snapshotsByKey(
    { sourceKey, metadata }: DiscountTerms,
    on: string | null,
): { promotions: KeyedSnapshot[]; code: KeyedSnapshot | null; hold: KeyedSnapshot | null } {
    if (!isRecord(metadata) || metadata.generated !== true) {
        return { promotions: [], code: null, hold: null };
    }
    const { promotionSnapshots, promoCodeSnapshot, priceHold } = metadata;
    const named = (value: unknown) => (typeof value === 'string' ? value : sourceKey);
    return {
        promotions: (Array.isArray(promotionSnapshots) ? promotionSnapshots : [])
            .filter(isRecord)
            .map((snapshot) => {
                const id = named(snapshot.id);
                return { key: on === null ? id : addOnDiscountKeyOf(id, on), snapshot };
            }),
        code: isRecord(promoCodeSnapshot)
            ? { key: named(promoCodeSnapshot.code), snapshot: promoCodeSnapshot }
            : null,
        hold: isRecord(priceHold)
            ? { key: priceHoldKeyOf(named(priceHold.retirementId)), snapshot: priceHold }
            : null,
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
