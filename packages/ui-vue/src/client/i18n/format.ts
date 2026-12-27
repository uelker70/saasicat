// Placeholder interpolation for catalog messages: `{name}` is replaced with
// `params.name`. Unknown placeholders stay verbatim so a missing param is
// visible in the UI instead of silently disappearing.
//
// The implementation lives in `@saasicat/core` because the shipped error-text
// catalogue needs the same interpolation and must not depend on a UI package.
// This stays as the name the UI code already imports.

import { formatErrorMessage, isCalendarMonth } from '@saasicat/core';

export type MessageParams = Record<string, string | number>;

export function formatMessage(template: string, params: MessageParams): string {
    return formatErrorMessage(template, params);
}

/**
 * A calendar day (`YYYY-MM-DD`) as the reader writes it — that day in every
 * zone, so it is written from its UTC midnight in UTC. A moment is no day: it
 * becomes one by `client/installation-day.ts`, which says which day is meant.
 */
export function formatDay(day: string, intlLocale: string): string {
    return new Date(`${day}T00:00:00Z`).toLocaleDateString(intlLocale, {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

/** A calendar day in the short form a list writes, `28 Oct 2026` — that day in every zone. */
export function formatShortDay(day: string, intlLocale: string): string {
    return new Date(`${day}T00:00:00Z`).toLocaleDateString(intlLocale, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

/**
 * A calendar month (`YYYY-MM`) as a sentence names it, `July 2026`. A text that
 * is no month stays as it is: a refusal may name what somebody typed.
 */
export function formatMonth(month: string, intlLocale: string): string {
    if (!isCalendarMonth(month)) return month;
    return new Date(`${month}-01T00:00:00Z`).toLocaleDateString(intlLocale, {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    });
}

/** How a moment is written: weekday, day, month and time, in the reader's zone, the zone named. */
const MOMENT_FIELDS: Intl.DateTimeFormatOptions = {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
};

/**
 * A moment in the reader's own zone and language, with the zone named — what
 * a person typed into a time field and reads back. A dash for none.
 */
export function formatMoment(iso: string | null, intlLocale: string): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString(intlLocale, MOMENT_FIELDS);
}

/**
 * A moment as {@link formatMoment} writes it, with its year: one kept on
 * record and read long after it happened, such as the course of a tenant's
 * deletion read years later without the system, where the weekday and the
 * month alone no longer say when. The year is the one in the reader's zone.
 */
export function formatMomentOnRecord(iso: string | null, intlLocale: string): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleString(intlLocale, { ...MOMENT_FIELDS, year: 'numeric' });
}

/** The units a file's size is written in, each a thousand of the one before. */
const FILE_SIZE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;
const FILE_SIZE_STEP = 1000;

/**
 * A file's size in the reader's language, in the largest unit that keeps the
 * number at one or more — `48 MB`, `1,2 kB` — with at most one decimal. The
 * unit is chosen after rounding, so a size just short of the next unit is
 * written in it rather than as a thousand of this one.
 */
export function formatFileSize(bytes: number, intlLocale: string): string {
    let value = bytes;
    let unit: (typeof FILE_SIZE_UNITS)[number] = 'byte';
    for (const larger of FILE_SIZE_UNITS.slice(1)) {
        if (Math.round(value * 10) / 10 < FILE_SIZE_STEP) break;
        value /= FILE_SIZE_STEP;
        unit = larger;
    }
    return new Intl.NumberFormat(intlLocale, {
        style: 'unit',
        unit,
        unitDisplay: 'short',
        maximumFractionDigits: 1,
    }).format(value);
}
