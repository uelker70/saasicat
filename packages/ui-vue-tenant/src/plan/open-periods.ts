// What a plan change, a newer version, the early switch to a retirement's
// replacement or a return still charges of the time before it (`openPeriods`):
// said beside the amount due, since it is invoiced separately and not part of
// that amount.

import type { OpenPeriodsWithDays } from '@saasicat/core';

import { writeDay } from '../day-as-instant.js';
import { messageText } from '../message-parts.js';

/**
 * The two sentences, by the catalogue's own names, so the wizard's strings and
 * the section's both fit without a mapping.
 */
export interface OpenPeriodsI18n {
    /** For the whole subscription: `{from}`, `{lastDay}`, `{amount}`. */
    openPeriodsCharged: string;
    /** For add-ons the change ends: `{addOns}` beside the same three. */
    openPeriodsOfAddOnsCharged: string;
}

/**
 * The sentence for `open`, its last day the one before `until`; `null` where
 * nothing is still charged, and where the server does not state it.
 */
export function openPeriodsSentence(
    open: OpenPeriodsWithDays | null | undefined,
    i18n: OpenPeriodsI18n,
    formats: {
        formatCurrency: (amount: number) => string;
        formatDate: (iso: string) => string;
    },
): string | null {
    if (!open) return null;
    const values = {
        from: writeDay(formats.formatDate, open.fromDays.from),
        lastDay: writeDay(formats.formatDate, open.untilDays.until),
        amount: formats.formatCurrency(open.net),
    };
    return open.addOns === null
        ? messageText(i18n.openPeriodsCharged, values)
        : messageText(i18n.openPeriodsOfAddOnsCharged, {
              ...values,
              addOns: open.addOns.join(', '),
          });
}
