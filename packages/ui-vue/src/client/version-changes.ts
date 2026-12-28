// What a comparison of two versions says, read back for a page that shows it.

import type { VersionChange } from '@saasicat/core';

import { toAdminError } from './admin-error.js';

const isVersionChange = (entry: unknown): entry is VersionChange =>
    typeof entry === 'object' &&
    entry !== null &&
    'field' in entry &&
    typeof entry.field === 'string' &&
    'direction' in entry;

/**
 * What the server found the version to change, where it refused to publish it
 * for that; nothing where it refused it for another reason.
 */
export function versionChangesIn(refusal: unknown): VersionChange[] {
    const { body } = toAdminError(refusal);
    if (typeof body !== 'object' || body === null || !('changes' in body)) return [];
    return Array.isArray(body.changes) ? body.changes.filter(isVersionChange) : [];
}

/**
 * Features by their name and key. A feature and the one that replaces it often
 * bear the same name, and then only the key says what a rename changes.
 */
export function featuresWithKeys(
    keys: readonly string[],
    nameOf: (key: string) => string | undefined,
): string {
    return keys
        .map((key) => {
            const name = nameOf(key);
            return name && name !== key ? `${name} (${key})` : key;
        })
        .join(', ');
}
