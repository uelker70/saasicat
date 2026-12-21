// What `<app> subscribers join` makes of `--keep-written-off`, and what it says
// of the invoices written off (`SC-ADM-065`, `SC-PRIC-125`).
//
//     <app> subscribers join … --keep-written-off R-2026-00412="Discharge granted, AG Köln"
//
// The option names an invoice of the earlier subscriber by the number on its
// document, which is what the operator reads in the preview, and the reason it
// stays written off; repeat it for several. Every invoice it does not name is
// taken back with the join and owed again, and the preview says so.
//
// The join judges what it keeps itself. Refused here first is only what the
// command line knows before the platform answers — a value that is not
// `<number>=<reason>`, an invoice named twice, a reason that is not one line —
// and, once the preview is read, a number the earlier subscriber has nothing
// written off of; each with the code and the sentence the platform refuses it
// with, so a script sees one answer whichever side refused.

import {
    ERROR_MESSAGES_EN,
    INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    SUBSCRIBER_ERROR_CODES,
    dayInZone,
    formatErrorMessage,
    moneyInFixedForm,
    planSubscriberJoin,
    writtenReasonOf,
    writtenReasonProblem,
    type PlatformErrorCode,
    type SubscriberJoinKeep,
    type SubscriberJoinWrittenOff,
} from '@saasicat/core';
import type { SubscriberJoinDecision } from '@saasicat/nest';

import { CliError } from './cli-context.service.js';

/** Exit code per `cli-conventions.md` §6. */
const EXIT_USER_ERROR = 1;

/** The option as the help and every refusal of its form write it. */
export const KEEP_WRITTEN_OFF_FLAG = '--keep-written-off <number>="<reason>"';

/** A quote the shell keeps in the value where the whole of it was quoted once more. */
const QUOTES = ['"', "'"];

/** An invoice the operator keeps written off, by the number `--keep-written-off` names it with. */
export interface KeptByNumber {
    number: string;
    reason: string;
}

/**
 * Each `--keep-written-off` as given, refused where it is not
 * `<number>=<reason>`, names an invoice a second time, or gives no reason of
 * one line.
 */
export function keptByNumberOf(given: readonly string[]): KeptByNumber[] {
    const kept: KeptByNumber[] = [];
    for (const each of given) {
        const at = each.indexOf('=');
        const number = each.slice(0, at).trim();
        const reason = each.slice(at + 1);
        if (at < 0 || number === '') {
            throw new CliError(
                'KEEP_WRITTEN_OFF_INVALID',
                `${KEEP_WRITTEN_OFF_FLAG} takes the invoice's number, an equals sign and the ` +
                    `reason, as R-2026-00412="Discharge granted" — got '${each}'.`,
                EXIT_USER_ERROR,
            );
        }
        if (QUOTES.some((quote) => number.includes(quote) || isQuotedBy(reason.trim(), quote))) {
            throw new CliError(
                'KEEP_WRITTEN_OFF_INVALID',
                `${KEEP_WRITTEN_OFF_FLAG} got its quotes as part of the value in '${each}': ` +
                    'quote the reason once, as R-2026-00412="Discharge granted", not the whole ' +
                    'value around it as well.',
                EXIT_USER_ERROR,
            );
        }
        if (kept.some((earlier) => earlier.number === number)) {
            throw refused(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE, { number });
        }
        if (writtenReasonProblem(writtenReasonOf(reason)) !== null) {
            throw refused(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_REASON_INVALID, {
                number,
                max: INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
            });
        }
        kept.push({ number, reason: writtenReasonOf(reason) });
    }
    return kept;
}

/**
 * What the join is asked to keep: each invoice `kept` names, by its id among
 * those of `writtenOff`, refused where the earlier subscriber has nothing
 * written off of one of that number.
 */
export function keepWrittenOffOf(
    kept: readonly KeptByNumber[],
    writtenOff: readonly SubscriberJoinWrittenOff[],
): SubscriberJoinKeep[] {
    return kept.map(({ number, reason }) => {
        const invoice = writtenOff.find((each) => each.number === number);
        if (!invoice) {
            throw refused(SUBSCRIBER_ERROR_CODES.SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE, {
                invoiceId: number,
            });
        }
        return { invoiceId: invoice.invoiceId, reason };
    });
}

/**
 * `decision` as it stands with `keep`: what it takes back and keeps decided by
 * the rule the join decides it by, everything else as the platform previewed
 * it, which keeps nothing.
 */
export function decisionKeeping(
    decision: SubscriberJoinDecision,
    keep: readonly SubscriberJoinKeep[],
): SubscriberJoinDecision {
    if (keep.length === 0) return decision;
    const { takenBack, keptWrittenOff } = planSubscriberJoin(decision.state, keep);
    return { ...decision, plan: { ...decision.plan, takenBack, keptWrittenOff } };
}

/**
 * What the terminal says of the invoices written off: each one of the earlier
 * subscriber, with the amount, the day and what it owes beside it, whether an
 * earlier join kept it, and whether this one takes it back or keeps it; then
 * each one the subscriber joined brings. Nothing where neither has one.
 * `preview` adds how to keep one where the operator kept none.
 */
export function writtenOffLinesOf(
    { state, plan }: SubscriberJoinDecision,
    timeZone: string,
    preview: boolean,
): string[] {
    const lines: string[] = [];
    if (state.writtenOff.length > 0) {
        lines.push(`Written off at ${state.into.subscriber.customerNumber}:`);
        for (const invoice of state.writtenOff) {
            const kept = plan.keptWrittenOff.find((each) => each.invoiceId === invoice.invoiceId);
            lines.push(`  ${invoiceLineOf(invoice)}`);
            if (invoice.keptBefore) {
                lines.push(
                    `    kept written off at the join on ${keptOnOf(invoice, timeZone)}: ` +
                        invoice.keptBefore.reason,
                );
            }
            lines.push(
                kept
                    ? `    stays written off: ${kept.reason}`
                    : '    taken back: owed again, collected with the payment method in use, ' +
                          'and holds the tenant back until it is paid',
            );
        }
        if (preview && plan.keptWrittenOff.length === 0) {
            lines.push(
                'Without --keep-written-off every invoice written off is taken back; keep one ' +
                    `with ${KEEP_WRITTEN_OFF_FLAG}.`,
            );
        }
    }
    if (state.writtenOffMoving.length > 0) {
        lines.push(
            `Brought by ${state.from.subscriber.customerNumber}, staying written off:`,
            ...state.writtenOffMoving.map((invoice) =>
                invoice.keptBefore
                    ? `  ${invoiceLineOf(invoice)}, kept at the join on ` +
                      `${keptOnOf(invoice, timeZone)}: ${invoice.keptBefore.reason}`
                    : `  ${invoiceLineOf(invoice)}`,
            ),
        );
    }
    return lines;
}

/** An invoice as the terminal names it: its number, what stands written off and since when, and what it owes beside it. */
function invoiceLineOf(invoice: SubscriberJoinWrittenOff): string {
    const beside =
        invoice.stillOwed > 0
            ? `, beside ${moneyInFixedForm(invoice.stillOwed, invoice.currency)} still owed`
            : '';
    return (
        `${invoice.number}: ${moneyInFixedForm(invoice.amount, invoice.currency)} written off ` +
        `on ${invoice.on}${beside}`
    );
}

/** The day an earlier join kept `invoice` written off, in the installation's zone. */
function keptOnOf(invoice: SubscriberJoinWrittenOff, timeZone: string): string {
    return invoice.keptBefore ? dayInZone(invoice.keptBefore.joinedAt, timeZone) : '';
}

function isQuotedBy(text: string, quote: string): boolean {
    return text.length >= 2 && text.startsWith(quote) && text.endsWith(quote);
}

/** A refusal with the code and the sentence the platform refuses it with. */
function refused(code: PlatformErrorCode, params: Record<string, string | number>): CliError {
    return new CliError(code, formatErrorMessage(ERROR_MESSAGES_EN[code], params), EXIT_USER_ERROR);
}
