// What the check of a version found, in the operator's words.
//
// The server's own sentence is written for the developer who owns the code — it
// names decorators and issue numbers — so it is only shown for a code the
// catalog does not know.
//
// Framework-free, so it is tested without a browser.

import type { StrictModeWarning } from '@saasicat/core';

import { toAdminError } from './admin-error.js';
import { formatMessage } from './i18n/format.js';
import type { SaMessages } from './i18n/messages.js';

/** Names by key, where the catalog holds one. */
export type KeyLabels = Readonly<Record<string, string | undefined>>;

/** What the keys a hint carries are called. A feature and a quota may share a key. */
export interface HintLabels {
    readonly features?: KeyLabels;
    readonly quotas?: KeyLabels;
    readonly plans?: KeyLabels;
}

function labelsFor(code: string, labels: HintLabels): KeyLabels {
    if (code.startsWith('QUOTA_')) return labels.quotas ?? {};
    if (code === 'BUNDLE_PLAN_KEY_UNKNOWN') return labels.plans ?? {};
    return labels.features ?? {};
}

/** Codes and keys come from the server; one named like a built-in property is no text. */
function ownText(texts: KeyLabels, key: string): string | undefined {
    return Object.prototype.hasOwnProperty.call(texts, key) ? texts[key] : undefined;
}

export function describeStrictModeHint(
    warning: StrictModeWarning,
    hints: SaMessages['versionDraft']['hints'],
    labels: HintLabels = {},
): string {
    const sentence = ownText(hints, warning.code);
    if (!sentence || !warning.value) return warning.message;
    return formatMessage(sentence, {
        value: ownText(labelsFor(warning.code, labels), warning.value) ?? warning.value,
    });
}

function isStrictModeWarning(entry: unknown): entry is StrictModeWarning {
    return (
        typeof entry === 'object' &&
        entry !== null &&
        'code' in entry &&
        typeof entry.code === 'string' &&
        'message' in entry &&
        typeof entry.message === 'string'
    );
}

/**
 * What the check found where it refused the save or the publish: the refusal
 * carries the findings, and only they say what to correct.
 */
export function strictModeWarningsIn(refusal: unknown): StrictModeWarning[] {
    const { body } = toAdminError(refusal);
    if (typeof body !== 'object' || body === null || !('warnings' in body)) return [];
    return Array.isArray(body.warnings) ? body.warnings.filter(isStrictModeWarning) : [];
}
