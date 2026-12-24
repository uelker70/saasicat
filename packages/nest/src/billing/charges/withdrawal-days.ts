// The days of a period a withdrawn feature is missing, and what a reduction
// takes off them. Pure. The account books by it (`withdrawal-charges.ts`), and
// a contract counts by it what one of its periods costs
// (`discounts-carried.ts`), so that the two come to the same cent.

import {
    sumOfShares,
    type ContractLineItemRecord,
    type FeatureWithdrawalRecord,
    type ShareOfAmount,
} from '@saasicat/core';

import { cents, chargedDays, laterOf, periodDays, remainingDays } from './account-periods.js';
import type { ChargePeriod, WithdrawalDays } from './charge-derivation.js';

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

/** From when to when a feature is missing in a period; none of its days where `to` is not after `from`. */
export interface DaysWithout {
    readonly from: Date;
    readonly to: Date;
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
    return {
        from: laterOf(period.start, withdrawnFrom),
        to: until && until < period.end ? until : period.end,
    };
}

/** An amount each of `days` days has the same share of. */
interface SpreadOverDays {
    readonly amountNet: number;
    readonly days: number;
}

/** Days of a period that follow each other and cost the same: from the `first` one to before `end`, counted from 0. */
interface DaysAlike {
    readonly first: number;
    readonly end: number;
    /** What one of them costs: its shares of these together. */
    readonly costs: readonly SpreadOverDays[];
}

/** What each day of a period costs. */
export type CostByDay = readonly DaysAlike[];

/**
 * What each day of `period` costs where `amounts` are charged in it: each of
 * them for the days from its start to the end of the period, one as much as the
 * next. A plan that grew dearer on the 16th costs more from the 16th on.
 */
export function costByDay(
    period: ChargePeriod,
    amounts: readonly { readonly periodStart: Date; readonly amountNet: number }[],
): CostByDay {
    const length = periodDays(period);
    const spread = amounts.map(({ periodStart, amountNet }) => {
        const days = chargedDays(periodStart, period);
        return { first: length - days, amountNet, days };
    });
    const firsts = [...new Set([0, ...spread.map(({ first }) => first)])].sort((a, b) => a - b);
    return firsts.map((first, index) => ({
        first,
        end: firsts[index + 1] ?? length,
        costs: spread.filter((one) => one.first <= first),
    }));
}

/** An amount named for a whole cycle, and the days of that. */
export interface NamedForACycle {
    readonly amountNet: number;
    readonly cycleDays: number;
}

/** What a reduction takes off, in cents, and what it leaves of each day. */
export interface TakenOffDays {
    readonly cents: number;
    readonly left: CostByDay;
}

/**
 * What a reduction by `named` takes off the days of `period` without the
 * feature: off each its share, and no more than `cost` says the day costs.
 */
export function takenOffDays(
    named: NamedForACycle,
    without: DaysWithout,
    period: ChargePeriod,
    cost: CostByDay,
): TakenOffDays {
    const first = periodDays(period) - remainingDays(without.from, period);
    const end = periodDays(period) - remainingDays(without.to, period);
    const share: SpreadOverDays = { amountNet: named.amountNet, days: named.cycleDays };
    const taken: ShareOfAmount[] = [];
    const left = cost.flatMap((alike): DaysAlike[] => {
        const within = { first: Math.max(first, alike.first), end: Math.min(end, alike.end) };
        const costOfOne = perDay(alike.costs);
        if (within.first >= within.end || costOfOne <= 0) return [alike];
        // Decides only which of the two is less, and never an amount: where they
        // are equal, either is.
        const takesAll = perDay([share]) >= costOfOne;
        for (const { amountNet, days } of takesAll ? alike.costs : [share]) {
            taken.push({ amount: amountNet, part: within.end - within.first, whole: days });
        }
        const costs = takesAll ? [] : [...alike.costs, { ...share, amountNet: -share.amountNet }];
        return [
            { ...alike, end: within.first },
            { ...within, costs },
            { ...alike, first: within.end },
        ].filter((days) => days.first < days.end);
    });
    return { cents: cents(sumOfShares(...taken)), left };
}

/** What one day has of `amounts` together, to compare and not to charge. */
function perDay(amounts: readonly SpreadOverDays[]): number {
    return amounts.reduce((sum, { amountNet, days }) => sum + amountNet / days, 0);
}
