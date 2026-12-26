// On which day a version of a plan may start, and what is wrong with another.
//
// The server decides; this says it at the field, before anything is sent.

import { addDaysToDay, CALENDAR_DAY_PATTERN, type PlanVersionRow } from '@saasicat/core';

import { storedDayOf, todayIn } from './installation-day.js';

export interface FirstDayCase {
    /** Whether the version is published already, and only not on sale yet. */
    published: boolean;
    predecessor: Pick<PlanVersionRow, 'validFrom' | 'validUntil'> | null;
    now: Date;
}

/**
 * A version goes on sale with the UTC day, in whichever zone the installation
 * stands, and the server measures by it.
 */
const saleDayAt = (now: Date) => todayIn('UTC', now);

export type FirstDayProblem = 'not-after-previous' | 'gap' | 'not-future';

/**
 * The one day the version may start on, `null` where there is a choice.
 * Publishing it gave the version before its last day, so it starts the day after.
 */
export function onlyFirstDay({ published, predecessor }: FirstDayCase): string | null {
    const last = published ? dayOrNull(predecessor?.validUntil) : null;
    return last && addDaysToDay(last, 1);
}

/** The earliest day there is a choice from, `null` where nothing bounds it. */
export function earliestFirstDay({ published, predecessor, now }: FirstDayCase): string | null {
    const previous = dayOrNull(predecessor?.validFrom);
    const afterPrevious = previous && addDaysToDay(previous, 1);
    if (!published) return afterPrevious;
    const tomorrow = addDaysToDay(saleDayAt(now), 1);
    return afterPrevious && afterPrevious > tomorrow ? afterPrevious : tomorrow;
}

/**
 * What is wrong with `day`, `null` where nothing is. A version that is
 * published is judged for a day it is moved to, never for the one it has.
 */
export function firstDayProblem(
    day: string,
    storedDay: string,
    version: FirstDayCase,
): FirstDayProblem | null {
    const previous = dayOrNull(version.predecessor?.validFrom);
    if (previous && day <= previous) return 'not-after-previous';
    if (!version.published || day === storedDay) return null;
    const only = onlyFirstDay(version);
    if (only && day !== only) return 'gap';
    return day <= saleDayAt(version.now) ? 'not-future' : null;
}

function dayOrNull(stored: string | null | undefined): string | null {
    const day = stored ? storedDayOf(stored) : '';
    return CALENDAR_DAY_PATTERN.test(day) ? day : null;
}
