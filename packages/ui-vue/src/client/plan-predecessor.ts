// The version a version of a plan follows, and how long it is sold.
//
// Framework-free, so the rule is tested without a browser.

import { addDaysToDay, CALENDAR_DAY_PATTERN, type PlanVersionRow } from '@saasicat/core';

import { storedDayOf } from './installation-day.js';

/**
 * The published version a draft is measured against and replaces: the highest
 * number below its own, `null` for a first one.
 *
 * A version that is published and not on sale yet has superseded that one
 * already, so `supersededAt` says nothing about it here.
 */
export function predecessorOf(
    versions: readonly PlanVersionRow[],
    draft: Pick<PlanVersionRow, 'version'>,
): PlanVersionRow | null {
    return versions
        .filter((version) => version.publishedAt !== null && version.version < draft.version)
        .reduce<PlanVersionRow | null>(
            (latest, version) => (latest && latest.version > version.version ? latest : version),
            null,
        );
}

/**
 * The last day (`YYYY-MM-DD`) the version before is sold where the next one
 * applies from `validFrom`: the day before it. `null` where that ends no sale,
 * because there is no version before, no first day yet, or an end set for that
 * version comes earlier.
 */
export function lastDayOfSale(
    predecessor: Pick<PlanVersionRow, 'endsAt'> | null,
    validFrom: string | null,
): string | null {
    if (!predecessor || !validFrom) return null;
    const day = storedDayOf(validFrom);
    if (!CALENDAR_DAY_PATTERN.test(day)) return null;
    const last = addDaysToDay(day, -1);
    return predecessor.endsAt && storedDayOf(predecessor.endsAt) < last ? null : last;
}
