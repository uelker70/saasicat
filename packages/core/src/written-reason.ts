// The rule for a reason an operator writes on an invoice — why it is cancelled,
// why what it owes is written off: one line of text the invoice's documents,
// its record and the export for the tax advisor can all carry as written.
//
// A deletion's reason follows a rule of its own (`operatorReasonRefusal`): it
// reaches no document and no export, so it may run over several lines and is
// counted in characters of Unicode, as the database counts it. An invoice's
// reason stands beside the invoice's other text, which is one line and counted
// as JavaScript counts it, so the two rules stay two.

import { holdsOnlyXmlCharacters } from './e-invoice-format.js';
import { INVOICE_CANCELLATION_REASON_MAX_LENGTH } from './subscription-invoice.types.js';

/**
 * What keeps a reason from being written on an invoice: nothing written, more
 * than `INVOICE_CANCELLATION_REASON_MAX_LENGTH` characters, or more than one
 * line — a tab or a line break inside it, or a character XML cannot hold.
 */
export type WrittenReasonProblem = 'missing' | 'too-long' | 'not-one-line';

/** A tab or a line break inside the reason: the documents read those back otherwise than written. */
const TAB_OR_LINE_BREAK = /[\t\n\r]/;

/**
 * The reason as it is kept: trimmed text, and nothing for anything but text —
 * a request arrives as any JSON value, and a number is not a reason.
 */
export function writtenReasonOf(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

/** Why `reason`, as `writtenReasonOf` settled it, cannot be written on an invoice, or `null` where it can. */
export function writtenReasonProblem(reason: string): WrittenReasonProblem | null {
    if (reason === '') return 'missing';
    if (reason.length > INVOICE_CANCELLATION_REASON_MAX_LENGTH) return 'too-long';
    if (!holdsOnlyXmlCharacters(reason) || TAB_OR_LINE_BREAK.test(reason)) return 'not-one-line';
    return null;
}
