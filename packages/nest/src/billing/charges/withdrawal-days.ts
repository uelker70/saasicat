// The days of a period a withdrawn feature is missing, and what a reduction
// takes off them. Pure. The account books by it (`withdrawal-charges.ts`), and
// a contract counts by it what one of its periods costs
// (`discounts-carried.ts`), so that the two come to the same cent.

import { prorate, type ContractLineItemRecord, type FeatureWithdrawalRecord } from '@saasicat/core';

import { cents, laterOf, periodDays, remainingDays } from './account-periods.js';
import type { ChargePeriod, WithdrawalDays } from './charge-derivation.js';

const CENTS = 100;

/** Whether a contract line grants a feature. */
export type LineGrants = (
    line: Pick<ContractLineItemRecord, 'featuresSnapshot'>,
    featureKey: string,
) => boolean;

export const grantsByItsSnapshot: LineGrants = (line, featureKey) =>
    line.featuresSnapshot.includes(featureKey);

/**
 * What a line grants with every successor a `replaces` declaration carries its
 * features to; what its snapshot names where there is no `entitlements`.
 */
export function lineGrantsOf(
    entitlements: { withReplacements(features: ReadonlySet<string>): Set<string> } | null,
): LineGrants {
    if (!entitlements) return grantsByItsSnapshot;
    return (line, featureKey) =>
        entitlements.withReplacements(new Set(line.featuresSnapshot)).has(featureKey);
}

/** The days a withdrawal on record takes its feature away. */
export function withdrawalDaysOf({
    id,
    featureKey,
    effectiveFrom,
    liftedFrom,
    liftedAt,
}: FeatureWithdrawalRecord): WithdrawalDays {
    return { id, featureKey, effectiveFrom, liftedFrom, liftedAt };
}

/** From when to when a feature is missing in a period, and how many of its days that is. */
export interface DaysWithout {
    readonly from: Date;
    readonly to: Date;
    readonly days: number;
}

/**
 * The days of `period` without a feature withdrawn from `withdrawnFrom`: to
 * the end of the period, or to `until` where that comes first.
 */
export function daysWithout(
    period: ChargePeriod,
    withdrawnFrom: Date,
    until: Date | null,
): DaysWithout {
    const from = laterOf(period.start, withdrawnFrom);
    const to = until && until < period.end ? until : period.end;
    const days = to > from ? remainingDays(from, period) - remainingDays(to, period) : 0;
    return { from, to, days };
}

/** What `days` of a period that costs `netCents` cost, in cents: each day as much as the next. */
export function costOfDays(netCents: number, days: number, period: ChargePeriod): number {
    return cents(prorate(netCents / CENTS, days, periodDays(period)));
}

/** The days a reduction is taken off, and what bounds it there. */
export interface DaysReduced {
    readonly days: number;
    /** The days of the whole cycle the amount was named for. */
    readonly cycleDays: number;
    /** What those days cost after the other discounts, in cents. */
    readonly costCents: number;
    /** What the reductions before this one leave of the period, in cents. */
    readonly roomCents: number;
}

/**
 * What a reduction by `amountNet` a cycle takes off the days without the
 * feature, in cents: its share for them, no more than they cost, and no more
 * than is left.
 */
export function reductionOfDays(
    amountNet: number,
    { days, cycleDays, costCents, roomCents }: DaysReduced,
): number {
    return Math.min(cents(prorate(amountNet, days, cycleDays)), costCents, roomCents);
}
