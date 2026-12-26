import { UnprocessableEntityException } from '@nestjs/common';

import { CATALOG_ERROR_CODES, pickedDayOf, startOfUtcDay, type CalendarDay } from '@saasicat/core';

// When is a version of a catalog entity valid, and what makes a succession
// sound?
//
// Plans and bundles answer that identically — the same five rules, the same
// messages, the same shape of exception — and until this file they answered it
// in two places, sixty-five lines each, differing only in which error-code
// constant they named. That is the duplication that no tool reports as
// dangerous and every fix has to be applied twice: the gapless rule was
// extended once, and the second copy carries a comment saying "analogous to
// Plan" instead of the reasoning.
//
// The rules, in the order a publish meets them:
//
// 1. A published version has a start. It may come from the publish call or
//    from the draft, and the call wins.
// 2. That start is a day: the beginning of a UTC day. The sale reads a last
//    day as the whole of that day and a start from its first moment, so a
//    start at 09:00 would leave the morning between predecessor and successor
//    with neither on sale. Refused rather than rounded, because rounding reads
//    a midnight given in another zone as the day before.
// 3. It is strictly after the predecessor's start — otherwise the two are in
//    the wrong order, or the same day carries two versions.
// 4. If the predecessor has an END, the successor starts on the day after it.
//    Anything else is a gap (a day with no valid version) or an overlap (a day
//    with two).
// 5. An end, if given, is a day strictly after the start.

const DAY_MS = 24 * 60 * 60 * 1000;

/** What a caller may say about a version's window when publishing it. */
export interface ValidityWindowInput {
    validFrom?: string | null;
    validUntil?: string | null;
}

/** The predecessor this version succeeds, or `null` for the first one. */
export interface PreviousWindow {
    validFrom?: string | null;
    validUntil?: string | null;
}

/** The five refusals, named per entity so the caller keeps its own codes. */
export interface ValidityWindowCodes {
    readonly validFromRequired: string;
    readonly validFromInvalid: string;
    readonly validFromNotAfterPrevious: string;
    readonly validFromNotGapless: string;
    readonly validUntilInvalid: string;
    readonly validUntilBeforeFrom: string;
}

/** With the one a version meets only while it is published and not on sale yet. */
export interface ScheduledWindowCodes extends ValidityWindowCodes {
    readonly validFromNotFuture: string;
}

export const PLAN_VERSION_WINDOW_CODES: ScheduledWindowCodes = {
    validFromRequired: CATALOG_ERROR_CODES.PLAN_VERSION_VALID_FROM_REQUIRED,
    validFromInvalid: CATALOG_ERROR_CODES.PLAN_VERSION_VALID_FROM_INVALID,
    validFromNotAfterPrevious: CATALOG_ERROR_CODES.PLAN_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS,
    validFromNotGapless: CATALOG_ERROR_CODES.PLAN_VERSION_VALID_FROM_NOT_GAPLESS,
    validFromNotFuture: CATALOG_ERROR_CODES.PLAN_VERSION_VALID_FROM_NOT_FUTURE,
    validUntilInvalid: CATALOG_ERROR_CODES.PLAN_VERSION_VALID_UNTIL_INVALID,
    validUntilBeforeFrom: CATALOG_ERROR_CODES.PLAN_VERSION_VALID_UNTIL_BEFORE_FROM,
};

export const BUNDLE_VERSION_WINDOW_CODES: ScheduledWindowCodes = {
    validFromRequired: CATALOG_ERROR_CODES.BUNDLE_VERSION_VALID_FROM_REQUIRED,
    validFromInvalid: CATALOG_ERROR_CODES.BUNDLE_VERSION_VALID_FROM_INVALID,
    validFromNotAfterPrevious: CATALOG_ERROR_CODES.BUNDLE_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS,
    validFromNotGapless: CATALOG_ERROR_CODES.BUNDLE_VERSION_VALID_FROM_NOT_GAPLESS,
    validFromNotFuture: CATALOG_ERROR_CODES.BUNDLE_VERSION_VALID_FROM_NOT_FUTURE,
    validUntilInvalid: CATALOG_ERROR_CODES.BUNDLE_VERSION_VALID_UNTIL_INVALID,
    validUntilBeforeFrom: CATALOG_ERROR_CODES.BUNDLE_VERSION_VALID_UNTIL_BEFORE_FROM,
};

/**
 * Resolves the window a version is published with, or refuses the publish.
 *
 * `publishMeta` and `draft` are read differently on purpose. A start falls back
 * to the draft's when the call does not carry one, but an END does so only when
 * the call is SILENT about it: an explicit `null` there means "unbounded", and
 * `??` would read that as "no answer" and take the draft's end instead.
 */
export function resolveValidityWindow(
    publishMeta: ValidityWindowInput,
    draft: ValidityWindowInput,
    previous: PreviousWindow | null,
    codes: ValidityWindowCodes,
): { validFrom: Date; validUntil: Date | null } {
    const validFromInput = publishMeta.validFrom ?? draft.validFrom;
    if (!validFromInput) {
        throw new UnprocessableEntityException({
            code: codes.validFromRequired,
            message: 'validFrom must be set when publishing (on the draft or the publish call)..',
        });
    }

    const validFrom = new Date(validFromInput);
    if (!isUtcDay(validFrom)) {
        throw new UnprocessableEntityException({
            code: codes.validFromInvalid,
            message: `validFrom '${validFromInput}' is not a day (YYYY-MM-DD, the beginning of a UTC day)`,
            params: { validFrom: validFromInput },
        });
    }

    refuseOutOfSuccession(validFrom, previous, codes);

    const validUntilInput =
        publishMeta.validUntil !== undefined ? publishMeta.validUntil : draft.validUntil;
    const validUntil = validUntilInput ? new Date(validUntilInput) : null;
    if (validUntil && !isUtcDay(validUntil)) {
        throw new UnprocessableEntityException({
            code: codes.validUntilInvalid,
            message: `validUntil '${validUntilInput}' is not a day (YYYY-MM-DD, the beginning of a UTC day)`,
            params: { validUntil: validUntilInput },
        });
    }
    refuseEndBeforeStart(validFrom, validUntil, codes);

    return { validFrom, validUntil };
}

/**
 * Refuses to move the window of a version that is published and not on sale yet
 * to where it does not belong. Publishing it has given the version before its
 * last day, so another start would leave a gap or an overlap; and a start that
 * has passed would put it on sale without anybody confirming it.
 *
 * Only what moves is judged. Whoever corrects a price, or an end, is not asked
 * about a start an earlier write put there.
 */
export function refuseMovedWindow(
    stored: ValidityWindowInput,
    sent: ValidityWindowInput,
    previous: PreviousWindow | null,
    codes: ScheduledWindowCodes,
    now: Date = new Date(),
): void {
    const next: ValidityWindowInput = {
        validFrom: sent.validFrom === undefined ? stored.validFrom : sent.validFrom,
        validUntil: sent.validUntil === undefined ? stored.validUntil : sent.validUntil,
    };
    const startMoves = !isSameMoment(next.validFrom, stored.validFrom);
    if (!startMoves && isSameMoment(next.validUntil, stored.validUntil)) return;
    const { validFrom } = resolveValidityWindow(next, next, startMoves ? previous : null, codes);
    if (startMoves) refuseStartNotAhead(validFrom, now, codes);
}

/** A version that is published and not on sale yet starts on a day to come. */
export function refuseStartNotAhead(
    validFrom: Date,
    now: Date,
    codes: Pick<ScheduledWindowCodes, 'validFromNotFuture'>,
): void {
    if (validFrom > now) return;
    const day = pickedDayOf(validFrom);
    throw namingDays(
        codes.validFromNotFuture,
        `validFrom (${day}) must lie in the future: the version is published and not on sale yet.`,
        { validFrom: day },
    );
}

function isSameMoment(a: string | null | undefined, b: string | null | undefined): boolean {
    if (!a || !b) return !a && !b;
    return new Date(a).getTime() === new Date(b).getTime();
}

/** Rules 3 and 4: where a version may start, given the one it succeeds. */
export function refuseOutOfSuccession(
    validFrom: Date,
    previous: PreviousWindow | null,
    codes: Pick<ValidityWindowCodes, 'validFromNotAfterPrevious' | 'validFromNotGapless'>,
): void {
    if (!previous?.validFrom) return;
    const given = pickedDayOf(validFrom);
    const previousFrom = new Date(previous.validFrom);
    if (validFrom <= previousFrom) {
        const previousValidFrom = pickedDayOf(previousFrom);
        throw namingDays(
            codes.validFromNotAfterPrevious,
            `validFrom (${given}) must be strictly after the validFrom of the previous version (${previousValidFrom}).`,
            { validFrom: given, previousValidFrom },
        );
    }

    if (!previous.validUntil) return;
    const previousUntil = new Date(previous.validUntil);
    const requiredStart = new Date(previousUntil.getTime() + DAY_MS);
    if (validFrom.getTime() === requiredStart.getTime()) return;
    const previousValidUntil = pickedDayOf(previousUntil);
    const requiredValidFrom = pickedDayOf(requiredStart);
    throw namingDays(
        codes.validFromNotGapless,
        `The predecessor has validUntil=${previousValidUntil} — the successor must ` +
            `start seamlessly on the next day (${requiredValidFrom}). Received: ${given}.`,
        { received: given, previousValidUntil, requiredValidFrom },
        { requiredValidFrom, previousValidUntil: previous.validUntil },
    );
}

/** Rule 5: an end, if there is one, comes after the start. */
export function refuseEndBeforeStart(
    validFrom: Date,
    validUntil: Date | null,
    codes: Pick<ValidityWindowCodes, 'validUntilBeforeFrom'>,
): void {
    if (!validUntil || validUntil > validFrom) return;
    const days = { validUntil: pickedDayOf(validUntil), validFrom: pickedDayOf(validFrom) };
    throw namingDays(
        codes.validUntilBeforeFrom,
        `validUntil (${days.validUntil}) must be strictly after validFrom (${days.validFrom}).`,
        days,
    );
}

/** A refusal whose values are days, said to be days, so that each reader's page writes them. */
export function namingDays(
    code: string,
    message: string,
    params: Readonly<Record<string, CalendarDay>>,
    besides: Readonly<Record<string, string>> = {},
): UnprocessableEntityException {
    return new UnprocessableEntityException({
        code,
        message,
        params,
        dayParams: Object.keys(params),
        ...besides,
    });
}

/** A valid date at the first moment of its UTC day. */
function isUtcDay(date: Date): boolean {
    return !Number.isNaN(date.getTime()) && date.getTime() === startOfUtcDay(date).getTime();
}
