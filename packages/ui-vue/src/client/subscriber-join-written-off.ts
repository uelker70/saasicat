// What a join does with each invoice of the earlier subscriber with something
// written off, as the join's dialog asks the operator (`SC-ADM-065`): every
// one is taken back and owed again unless the operator keeps it written off,
// with a reason of one line; one an earlier join kept so is offered kept
// again, with the reason given then, and the operator decides about it anew.
// What the subscriber joined brings kept written off is only named.
//
// The platform judges what is kept; the dialog asks for a reason where one is
// kept, by the rule the platform judges it by, so the operator is told at the
// field rather than by a refusal after the second factor.
//
// Framework-free, so it is tested without a browser.

import {
    INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    SUBSCRIBER_ERROR_CODES,
    writtenReasonOf,
    writtenReasonProblem,
    type AdminSubscriberJoinPreview,
    type AdminSubscriberJoinPreviewChanged,
    type AdminSubscriberJoinWrittenOff,
    type CalendarDay,
    type SubscriberJoinKeep,
    type WrittenReasonProblem,
} from '@saasicat/core';

import { toAdminError } from './admin-error.js';
import { formatMessage } from './i18n/format.js';
import type { SaMessages } from './i18n/messages.js';

/** What the operator chose for one invoice written off: taken back, or kept with `reason`. */
export interface JoinWrittenOffChoice {
    invoiceId: string;
    keep: boolean;
    reason: string;
}

/**
 * A choice for each invoice of `preview.writtenOff`, in its order: taken back,
 * or kept with the earlier reason where an earlier join kept it. A choice in
 * `earlier` for an invoice still named stays as the operator left it, so a
 * preview shown anew keeps what was chosen; one for an invoice no longer named
 * is dropped.
 */
export function joinWrittenOffChoicesOf(
    preview: Pick<AdminSubscriberJoinPreview, 'writtenOff'>,
    earlier: readonly JoinWrittenOffChoice[] = [],
): JoinWrittenOffChoice[] {
    return preview.writtenOff.map(({ invoiceId, keptBefore }) => {
        const chosen = earlier.find((each) => each.invoiceId === invoiceId);
        if (chosen) return { ...chosen };
        return { invoiceId, keep: keptBefore !== null, reason: keptBefore?.reason ?? '' };
    });
}

/** Why `choice` cannot be sent: a kept invoice whose reason is not one line; `null` otherwise. */
export function joinKeepProblemOf(choice: JoinWrittenOffChoice): WrittenReasonProblem | null {
    if (!choice.keep) return null;
    return writtenReasonProblem(writtenReasonOf(choice.reason));
}

/**
 * What the join is asked to keep written off, each with its reason as it is
 * kept; `null` while a kept one has no reason the platform would take.
 */
export function joinKeepWrittenOffOf(
    choices: readonly JoinWrittenOffChoice[],
): SubscriberJoinKeep[] | null {
    if (choices.some((choice) => joinKeepProblemOf(choice) !== null)) return null;
    return choices
        .filter((choice) => choice.keep)
        .map(({ invoiceId, reason }) => ({ invoiceId, reason: writtenReasonOf(reason) }));
}

/**
 * The preview a refusal carries where what the join would do changed since it
 * was shown; `null` for any other failure.
 */
export function changedJoinPreviewOf(err: unknown): AdminSubscriberJoinPreview | null {
    const failure = toAdminError(err);
    if (failure.code !== SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_PREVIEW_CHANGED) return null;
    // SAFETY: the route refuses a join with this code beside the preview it
    // computed for the same request, in the shape core gives both sides; a
    // body without one is read as carrying none.
    const body = failure.body as Partial<AdminSubscriberJoinPreviewChanged> | undefined;
    return body?.preview ?? null;
}

/** The words of the invoices written off, from `subscribers.join.writtenOff`. */
export type JoinWrittenOffMessages = SaMessages['subscribers']['join']['writtenOff'];

/** How the page writes a day, the day a moment falls on, and an amount of money. */
export interface JoinWrittenOffWriters {
    day: (day: CalendarDay) => string;
    /** The day a moment (ISO 8601) falls on, in the installation's zone. */
    dayOfMoment: (iso: string) => string;
    money: (amount: number, currency: string) => string;
}

/** An invoice written off, in words. */
export interface JoinWrittenOffLines {
    /** Its number, what stands written off and since when. */
    invoice: string;
    /** What it owes beside it, which stays owed either way; `null` where nothing. */
    stillOwed: string | null;
    /** The day and the reason an earlier join kept it written off; `null` where none did. */
    keptBefore: string | null;
}

export function joinWrittenOffLinesOf(
    invoice: AdminSubscriberJoinWrittenOff,
    messages: JoinWrittenOffMessages,
    write: JoinWrittenOffWriters,
): JoinWrittenOffLines {
    return {
        invoice: formatMessage(messages.invoice, {
            number: invoice.number,
            amount: write.money(invoice.amount, invoice.currency),
            day: write.day(invoice.on),
        }),
        stillOwed:
            invoice.stillOwed > 0
                ? formatMessage(messages.stillOwed, {
                      amount: write.money(invoice.stillOwed, invoice.currency),
                  })
                : null,
        keptBefore: invoice.keptBefore
            ? formatMessage(messages.keptBefore, {
                  day: write.dayOfMoment(invoice.keptBefore.joinedAt),
                  reason: invoice.keptBefore.reason,
              })
            : null,
    };
}

/** What the reason field says of `problem`, or `null` where there is none. */
export function joinKeepProblemTextOf(
    problem: WrittenReasonProblem | null,
    messages: JoinWrittenOffMessages,
): string | null {
    if (problem === null) return null;
    return formatMessage(messages.reasonProblem[problem], {
        max: INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    });
}
