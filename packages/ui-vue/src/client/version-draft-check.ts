// What a version's draft is missing, in the order its form asks for it.
//
// A plan's version and an add-on's follow the same rules here, on every way the
// administration publishes one: they are frozen from their first day, so what
// is wrong is said while it can still be corrected, at the field it concerns.
//
// Framework-free, so the rules are tested without a browser.

import { isStoredPrice } from './price-input.js';

/** What the operator typed that these rules look at. Days are `YYYY-MM-DD`. */
export interface VersionDraftEntries {
    readonly monthlyNet: string | null;
    readonly yearlyNet: string | null;
    readonly validFrom: string | null;
    readonly validUntil: string | null;
    readonly changeNote: string;
}

export type VersionDraftProblem =
    | 'monthly-price-unreadable'
    | 'yearly-price-unreadable'
    | 'valid-from-missing'
    | 'valid-until-not-after-valid-from'
    | 'change-note-missing';

/** The field each problem is corrected in. */
export const FIELD_OF_DRAFT_PROBLEM: Record<VersionDraftProblem, keyof VersionDraftEntries> = {
    'monthly-price-unreadable': 'monthlyNet',
    'yearly-price-unreadable': 'yearlyNet',
    'valid-from-missing': 'validFrom',
    'valid-until-not-after-valid-from': 'validUntil',
    'change-note-missing': 'changeNote',
};

/** Entries that cannot be stored as they are, whatever becomes of the version. */
function unusableEntries(entries: VersionDraftEntries): VersionDraftProblem[] {
    const problems: VersionDraftProblem[] = [];
    if (!isStoredPrice(entries.monthlyNet)) problems.push('monthly-price-unreadable');
    if (!isStoredPrice(entries.yearlyNet)) problems.push('yearly-price-unreadable');
    if (entries.validFrom && entries.validUntil && entries.validUntil <= entries.validFrom) {
        problems.push('valid-until-not-after-valid-from');
    }
    return problems;
}

/**
 * What keeps a version from being published. Beside unusable entries: its first
 * day, and the note that says a year later why the version changed
 * (`SC-PLAN-007`), which blanks do not.
 */
export function problemsOfPublishing(entries: VersionDraftEntries): VersionDraftProblem[] {
    const problems = unusableEntries(entries);
    if (!entries.validFrom) problems.push('valid-from-missing');
    if (entries.changeNote.trim() === '') problems.push('change-note-missing');
    return problems;
}

/**
 * What keeps a version from being saved. A draft may still lack what only
 * publishing needs; a version that is published and not on sale yet has to keep
 * it.
 */
export function problemsOfSaving(
    entries: VersionDraftEntries,
    published = false,
): VersionDraftProblem[] {
    return published ? problemsOfPublishing(entries) : unusableEntries(entries);
}
