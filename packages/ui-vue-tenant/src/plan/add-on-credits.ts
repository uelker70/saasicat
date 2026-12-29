import { BILLING_ERROR_CODES, resolveErrorMessage, type CalendarDay } from '@saasicat/core';
import type { AddOnEndingShape, AddOnsOfAChangeShape } from '@saasicat/ui-vue';

import { writeDay } from '../day-as-instant.js';
import { messageParts, type MessagePart } from '../message-parts.js';

/**
 * The sentences that say what a change does to the add-ons beside it. The
 * names are the catalogue's own, so the wizard's strings and the section's
 * both fit without a mapping.
 */
export interface AddOnCreditsI18n {
    /** `{bundleName}`, `{coveredBy}` — what includes it —, `{amount}` credited. */
    addOnEnds: string;
    /** `{bundleName}`, `{coveredBy}`: ends, and nothing was charged that could be credited. */
    addOnEndsNothingToCredit: string;
    /**
     * `{bundleName}`, `{coveredBy}`, `{date}`, `{amount}` credited: ended on a day
     * before the change, the date a retired version was to be replaced by one
     * that includes it.
     */
    addOnEndedAtRetirement: string;
    /** As `addOnEndedAtRetirement`, where nothing paid is left to credit. */
    addOnEndedAtRetirementNothingToCredit: string;
    /**
     * `{bundleName}`, `{coveredBy}`, `{date}`: ends on the day a change
     * scheduled for later takes effect. Nothing is credited, since nothing is
     * paid for it from that day.
     */
    addOnEndsWhenChangeTakesEffect: string;
    /** `{bundleName}`, `{lastDay}`, `{coveredBy}`: cancelled for later, paid twice until then. */
    addOnOverlaps: string;
    /** The label beside what is left to pay once the add-ons are credited. */
    addOnDueAfterCredit: string;
    /** `{amount}`: what the credits leave over, credited to the account. */
    addOnCreditedToAccount: string;
    /**
     * The catalogue of hints by code: an add-on kept for its quota is said in
     * the words of `ADD_ON_FEATURES_IN_PLAN`, the hint a plan change's preview
     * gives for it, so both read the same.
     */
    issueMessages: Partial<Record<string, string>>;
}

export interface AddOnCreditsFormats {
    formatCurrency: (amount: number) => string;
    formatDate: (iso: string) => string;
}

export interface AddOnCreditLine {
    key: string;
    parts: MessagePart[];
}

/** What is left after the credits: an amount to pay, or nothing and a rest for the account. */
export type AddOnCreditTotal =
    { kind: 'due'; label: string; amount: string } | { kind: 'toAccount'; parts: MessagePart[] };

export interface AddOnCredits {
    lines: AddOnCreditLine[];
    /** Null where nothing is credited: the change's own amount is then all there is to pay. */
    total: AddOnCreditTotal | null;
}

/**
 * The hints the lines say themselves. A page that shows the lines leaves these
 * out of its list of hints, so the reader meets each fact once — and with its
 * amount written as the application writes money, which the hint's own
 * sentence cannot do.
 */
export const HINTS_THE_ADD_ON_LINES_SAY: ReadonlySet<string> = new Set([
    BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_CHANGE,
    BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT,
    BILLING_ERROR_CODES.ADD_ON_ENDED_AT_RETIREMENT,
    BILLING_ERROR_CODES.ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT,
    BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_BOOKING,
    BILLING_ERROR_CODES.ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT,
    BILLING_ERROR_CODES.ADD_ON_OVERLAPS_UNTIL,
    BILLING_ERROR_CODES.ADD_ON_ENDS_AT_SCHEDULED_CHANGE,
]);

/**
 * One line for each add-on the change ends, cannot end sooner, or keeps for
 * its quota alone, and what is left to pay, from the amounts the server named.
 * Nothing here adds or subtracts: the amounts are written, the comparisons
 * with 0 only choose the sentence.
 *
 * `endsOn` is the day a change scheduled for later takes effect, as the server
 * named it; each add-on that ends does so on that day, and the line names it
 * instead of a credit. Absent for a change made now.
 */
export function addOnCredits(
    change: AddOnsOfAChangeShape,
    i18n: AddOnCreditsI18n,
    formats: AddOnCreditsFormats,
    endsOn?: CalendarDay | null,
): AddOnCredits {
    const ending = (change.addOnsEnding ?? []).map((addOn) => ({
        key: `ends:${addOn.subscriptionBundleId}`,
        parts: endingParts(addOn, i18n, formats, endsOn),
    }));
    const overlapping = (change.addOnsOverlapping ?? []).map((addOn) => ({
        key: `overlaps:${addOn.subscriptionBundleId}`,
        parts: messageParts(
            i18n.addOnOverlaps,
            {
                bundleName: addOn.bundleName,
                coveredBy: addOn.coveredBy,
                lastDay: writeDay(formats.formatDate, addOn.lastDay),
            },
            ['lastDay'],
        ),
    }));
    const kept = (change.addOnsKeptForTheirQuota ?? []).map((addOn) => ({
        key: `kept:${addOn.subscriptionBundleId}`,
        parts: [
            {
                text: resolveErrorMessage(
                    {
                        code: BILLING_ERROR_CODES.ADD_ON_FEATURES_IN_PLAN,
                        params: { bundleName: addOn.bundleName, coveredBy: addOn.coveredBy },
                    },
                    i18n.issueMessages,
                ),
                strong: false,
            },
        ],
    }));
    return {
        lines: [...ending, ...overlapping, ...kept],
        total: totalOf(change, i18n, formats),
    };
}

/**
 * The sentence of one add-on that ends: on the day named, as of a day before the
 * change, or with it; with its credit, or with nothing to credit.
 */
function endingParts(
    addOn: AddOnEndingShape,
    i18n: AddOnCreditsI18n,
    formats: AddOnCreditsFormats,
    endsOn: CalendarDay | null | undefined,
): MessagePart[] {
    const named = { bundleName: addOn.bundleName, coveredBy: addOn.coveredBy };
    if (endsOn) {
        return messageParts(
            i18n.addOnEndsWhenChangeTakesEffect,
            { ...named, date: writeDay(formats.formatDate, endsOn) },
            ['date'],
        );
    }
    if (addOn.endedOn) {
        const ended = { ...named, date: writeDay(formats.formatDate, addOn.endedOn) };
        return addOn.creditNet > 0
            ? messageParts(
                  i18n.addOnEndedAtRetirement,
                  { ...ended, amount: formats.formatCurrency(addOn.creditNet) },
                  ['date', 'amount'],
              )
            : messageParts(i18n.addOnEndedAtRetirementNothingToCredit, ended, ['date']);
    }
    if (addOn.creditNet > 0) {
        return messageParts(
            i18n.addOnEnds,
            { ...named, amount: formats.formatCurrency(addOn.creditNet) },
            ['amount'],
        );
    }
    return messageParts(i18n.addOnEndsNothingToCredit, named, []);
}

function totalOf(
    change: AddOnsOfAChangeShape,
    i18n: AddOnCreditsI18n,
    formats: AddOnCreditsFormats,
): AddOnCreditTotal | null {
    if (change.creditCurrency === null || change.creditCurrency === undefined) return null;
    if (change.dueNet === undefined) return null;
    const toAccount = change.creditToAccountNet ?? 0;
    if (toAccount > 0) {
        return {
            kind: 'toAccount',
            parts: messageParts(
                i18n.addOnCreditedToAccount,
                { amount: formats.formatCurrency(toAccount) },
                ['amount'],
            ),
        };
    }
    return {
        kind: 'due',
        label: i18n.addOnDueAfterCredit,
        amount: formats.formatCurrency(change.dueNet),
    };
}
