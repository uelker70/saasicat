// What a plan change, a newer version, the early switch to a retirement's
// replacement, a return or an end at once still charges of the time before it
// (`openPeriods`):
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

/** How a page writes an amount and a day. */
interface Formats {
    formatCurrency: (amount: number) => string;
    formatDate: (iso: string) => string;
}

/** What each of the sentences names. */
const valuesOf = (open: OpenPeriodsWithDays, { formatCurrency, formatDate }: Formats) => ({
    from: writeDay(formatDate, open.fromDays.from),
    lastDay: writeDay(formatDate, open.untilDays.until),
    amount: formatCurrency(open.net),
});

/**
 * What an end at once still charges, in `sentence` (`endAtOnceOpenPeriods`); `null`
 * where nothing is, and where the server does not state it. The same for the
 * subscription and for an add-on, which the question names already.
 */
export function openPeriodsOfAnEnd(
    open: OpenPeriodsWithDays | null | undefined,
    sentence: string,
    formats: Formats,
): string | null {
    return open ? messageText(sentence, valuesOf(open, formats)) : null;
}

/**
 * The sentence for `open`, its last day the one before `until`; `null` where
 * nothing is still charged, and where the server does not state it.
 */
export function openPeriodsSentence(
    open: OpenPeriodsWithDays | null | undefined,
    i18n: OpenPeriodsI18n,
    formats: Formats,
): string | null {
    if (!open) return null;
    const values = valuesOf(open, formats);
    return open.addOns === null
        ? messageText(i18n.openPeriodsCharged, values)
        : messageText(i18n.openPeriodsOfAddOnsCharged, {
              ...values,
              addOns: open.addOns.join(', '),
          });
}
