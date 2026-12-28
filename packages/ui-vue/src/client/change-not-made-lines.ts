// A change of a tenant's plan that is due and was not made, worded for the
// operator (`SC-ADM-078`): which change and since what day, what that means for
// what is charged, why it was not made with what the operator can do, and
// whether a run tries again. The platform decides all of it; this only words it.
//
// Framework-free, so it is tested without a browser.

import {
    BILLING_ERROR_CODES,
    type AdminChangeNotMade,
    type AdminChangeNotMadeReason,
} from '@saasicat/core';

import { formatMessage } from './i18n/format.js';
import type { SaMessages } from './i18n/messages.js';

/** The words of a change that was not made, from the `tenants` of the catalogue. */
export interface ChangeNotMadeMessages {
    readonly detail: Pick<SaMessages['tenants']['detail'], 'changesNotMade'>;
    readonly withoutContract: Pick<SaMessages['tenants']['withoutContract'], 'noticeBody'>;
}

/** How the page writes a day and a refusal. */
export interface ChangeNotMadeWriters {
    /** The day a moment, ISO 8601, falls on in the installation. */
    day: (iso: string) => string;
    /**
     * The sentence of a refusal in the words of `sentences`, by code, or of the
     * interface's catalogue where none are given; `null` where they have none
     * for it, or one that names a value `params` lacks.
     */
    refusal: (
        code: string,
        params: unknown,
        sentences?: Readonly<Partial<Record<string, string>>>,
    ) => string | null;
}

/** One reason, in words. */
export interface ChangeNotMadeReasonLine {
    readonly text: string;
    /** On which day a run recorded it; `null` where none did. */
    readonly recorded: string | null;
}

/** A change that was not made, in words. */
export interface ChangeNotMadeWording {
    readonly title: string;
    /** What it means for what is charged; `null` where nothing can be said. */
    readonly charging: string | null;
    readonly reasons: readonly ChangeNotMadeReasonLine[];
    /**
     * What the operator can still do where a reason does not say so itself, each once however
     * many reasons it is for: it stands after all of them.
     */
    readonly whatHelps: readonly string[];
    /** That a run tries again; `null` where none does, or none is known to. */
    readonly nextRun: string | null;
}

type Charging = NonNullable<AdminChangeNotMade['charging']>;
type Reasons = ReadonlySet<AdminChangeNotMadeReason['reason']>;

/**
 * Reasons that add nothing to what is said of the charging. Without a contract,
 * a log nobody could read may still hold why the run wrote none, so that one is
 * told; once no run makes the move any more, nobody has to look it up.
 */
const SAID_BY_THE_CHARGING: Readonly<Partial<Record<Charging, Reasons>>> = {
    'no-contract': new Set(['no-contract', 'not-recorded']),
    never: new Set(['no-contract', 'not-recorded', 'log-not-read']),
};

/** Reasons no further attempt changes, or that leave open whether one comes. */
const NO_RUN_TO_NAME: Reasons = new Set([
    'not-recorded',
    'log-not-read',
    'no-run',
    'query-disagrees',
]);

/**
 * Refusals the terms of a published version cause. The administration edits no
 * version that is published, and an add-on ran on the date whenever its booking
 * ends, so from the date on only the application moves them, or another choice
 * where nothing the tenant scheduled themselves refuses that.
 */
const REFUSED_FOR_WHAT_IS_PUBLISHED: ReadonlySet<string> = new Set([
    BILLING_ERROR_CODES.BUNDLE_INCOMPATIBLE_WITH_PLAN,
    BILLING_ERROR_CODES.BUNDLE_NOT_PRICED_FOR_THIS_PLAN,
    BILLING_ERROR_CODES.BUNDLE_CYCLE_EXCEEDS_PLAN,
    BILLING_ERROR_CODES.PLAN_NOT_SOLD_IN_CYCLE,
]);

export function changeNotMadeWording(
    { kind, since, charging, subscriptionEnded, reasons }: AdminChangeNotMade,
    messages: ChangeNotMadeMessages,
    write: ChangeNotMadeWriters,
): ChangeNotMadeWording {
    const words = messages.detail.changesNotMade;
    const saidAlready = charging ? SAID_BY_THE_CHARGING[charging] : undefined;
    const newest = reasons[0]?.reason;
    const willBeTried = newest !== undefined && !NO_RUN_TO_NAME.has(newest);
    const told = reasons
        .filter(({ reason }) => !saidAlready?.has(reason))
        .map((reason) => ({ reason, refusal: refusalOf(reason, words, write) }));
    return {
        title: formatMessage(words.title[kind], { day: write.day(since) }),
        charging: charging && chargingText(charging, messages),
        reasons: eachTextOnce(
            told.map(({ reason, refusal }) => ({
                text: reasonText(reason, refusal, words),
                recorded:
                    reason.recordedAt &&
                    formatMessage(words.recordedOn, { day: write.day(reason.recordedAt) }),
            })),
        ),
        // Nothing helps once no run makes the change any more.
        whatHelps:
            charging === 'never'
                ? []
                : [
                      ...new Set(
                          told.flatMap(
                              ({ reason, refusal }) =>
                                  whatHelps(reason, refusal, { kind, subscriptionEnded }, words) ??
                                  [],
                          ),
                      ),
                  ],
        nextRun: willBeTried && charging !== 'never' ? words.nextRun : null,
    };
}

/**
 * `lines` with each text once, as its first and so its newest line has it: two
 * refusals the catalogue has no sentence for read the same.
 */
function eachTextOnce(lines: readonly ChangeNotMadeReasonLine[]): ChangeNotMadeReasonLine[] {
    const said = new Set<string>();
    return lines.filter(({ text }) => !said.has(text) && said.add(text));
}

function chargingText(
    charging: Charging,
    { detail, withoutContract }: ChangeNotMadeMessages,
): string {
    return charging === 'no-contract'
        ? withoutContract.noticeBody
        : detail.changesNotMade.charging[charging];
}

/** Null where the reason says it itself, or where the refusal is only in a log. */
function whatHelps(
    { reason, code }: AdminChangeNotMadeReason,
    refusal: string | null,
    { kind, subscriptionEnded }: Pick<AdminChangeNotMade, 'kind' | 'subscriptionEnded'>,
    { whatHelps: helps }: ChangeNotMadeMessages['detail']['changesNotMade'],
): string | null {
    const whileItRuns = kind === 'scheduled-change' ? helps.makingTheChange : helps.choosingAgain;
    const pastTheCatalogue = subscriptionEnded ? helps.onceEnded : whileItRuns;
    if (reason === 'replacement-not-bookable') return pastTheCatalogue;
    if (refusal === null || code === null) return null;
    return REFUSED_FOR_WHAT_IS_PUBLISHED.has(code) ? pastTheCatalogue : helps.theApplication;
}

/**
 * The sentence of a contract's refusal, null where there is none. One refused
 * for an add-on names that add-on, which the refusal's own sentence does not:
 * that one is written for whoever is booking it.
 */
function refusalOf(
    { reason, code, params }: AdminChangeNotMadeReason,
    words: ChangeNotMadeMessages['detail']['changesNotMade'],
    write: ChangeNotMadeWriters,
): string | null {
    if (reason !== 'contract-refused' || code === null) return null;
    return write.refusal(code, params, words.refusedForAddOn) ?? write.refusal(code, params);
}

/** The reason in words; a contract's refusal without a sentence is told by where it stands. */
function reasonText(
    { reason, code }: AdminChangeNotMadeReason,
    refusal: string | null,
    words: ChangeNotMadeMessages['detail']['changesNotMade'],
): string {
    if (reason !== 'contract-refused') return words.reasons[reason];
    if (code === null) return words.refusedForReasonOnServer;
    return refusal === null
        ? words.refusedForReasonInLog
        : formatMessage(words.reasons[reason], { refusal });
}
