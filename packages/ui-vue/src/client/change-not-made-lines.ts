// A change of a tenant's plan that is due and was not made, worded for the
// operator (`SC-ADM-076`): which change and since what day, what that means for
// what is charged, why it was not made with what the operator can do, and
// whether a run tries again. The platform decides all of it; this only words it.
//
// Framework-free, so it is tested without a browser.

import type { AdminChangeNotMade, AdminChangeNotMadeReason } from '@saasicat/core';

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

export function changeNotMadeWording(
    { kind, since, charging, reasons }: AdminChangeNotMade,
    messages: ChangeNotMadeMessages,
    write: ChangeNotMadeWriters,
): ChangeNotMadeWording {
    const words = messages.detail.changesNotMade;
    const saidAlready = charging ? SAID_BY_THE_CHARGING[charging] : undefined;
    const newest = reasons[0]?.reason;
    const willBeTried = newest !== undefined && !NO_RUN_TO_NAME.has(newest);
    return {
        title: formatMessage(words.title[kind], { day: write.day(since) }),
        charging: charging && chargingText(charging, messages),
        reasons: eachTextOnce(
            reasons
                .filter(({ reason }) => !saidAlready?.has(reason))
                .map((reason) => ({
                    text: reasonText(reason, words, write),
                    recorded:
                        reason.recordedAt &&
                        formatMessage(words.recordedOn, { day: write.day(reason.recordedAt) }),
                })),
        ),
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

/**
 * A contract refused is told in the words of the refusal; without any, by where
 * they stand. One refused for an add-on names that add-on, which the refusal's
 * own sentence does not: that one is written for whoever is booking it.
 */
function reasonText(
    { reason, code, params }: AdminChangeNotMadeReason,
    words: ChangeNotMadeMessages['detail']['changesNotMade'],
    write: ChangeNotMadeWriters,
): string {
    if (reason !== 'contract-refused') return words.reasons[reason];
    if (code === null) return words.refusedForReasonOnServer;
    const refusal =
        write.refusal(code, params, words.refusedForAddOn) ?? write.refusal(code, params);
    return refusal === null
        ? words.refusedForReasonInLog
        : formatMessage(words.reasons[reason], { refusal });
}
