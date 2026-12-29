// What refuses a tenant because the change they scheduled is due and its contract
// cannot be concluded, as a preview lists it. Refused only once they confirm, they
// would have read a price and decided on it for nothing.

import { HttpException } from '@nestjs/common';
import type { PlatformErrorBody } from '@saasicat/core';

import type { PlanChangePreviewIssue } from './plan-change-preview.service.js';

type IssueParams = NonNullable<PlanChangePreviewIssue['params']>;

/**
 * `blockers`, what stands in the way of the target chosen, with `refusal` first,
 * which the change scheduled before it is refused with: that is what a click
 * would answer. One that names the same code is left out, since it says the same
 * cause a second time. A refusal of the application's own that carries no code and
 * no sentence is nothing a page could show, and is left to the click.
 */
export function blockersBehindADueChange(
    refusal: HttpException | null,
    blockers: readonly PlanChangePreviewIssue[],
): PlanChangePreviewIssue[] {
    const first = refusal && issueOf(refusal);
    if (!first) return [...blockers];
    return [first, ...blockers.filter(({ code }) => code !== first.code)];
}

/** `refusal` as a page lists it: its code, its values and the plan of the change it is about. */
function issueOf(refusal: HttpException): PlanChangePreviewIssue | null {
    const body = refusal.getResponse();
    if (typeof body !== 'object') return null;
    // SAFETY: every field is checked before it is read below; an application's own
    // refusal may carry others.
    const { code, message, params, dayParams, scheduledChange } =
        body as Partial<PlatformErrorBody>;
    if (typeof code !== 'string' || typeof message !== 'string') return null;
    return {
        code,
        message,
        params: Object.fromEntries(Object.entries(params ?? {}).filter(isShown)),
        ...(dayParams && { dayParams }),
        ...(scheduledChange && { scheduledChange }),
    };
}

function isShown(entry: [string, unknown]): entry is [string, IssueParams[string]] {
    const [, value] = entry;
    return (
        typeof value === 'string' ||
        typeof value === 'number' ||
        (Array.isArray(value) && value.every((one) => typeof one === 'string'))
    );
}
