// Typed message-catalog helpers. Every namespace is defined once in German —
// the reference locale that fixes the key structure — and the English variant
// must mirror that structure exactly, enforced at compile time via
// `TranslationOf`.

import type { SaBuiltinLocale } from './locale.js';

/** Nested string map — the shape of every message namespace. */
export interface MessageTree {
    readonly [key: string]: string | MessageTree;
}

/** Maps a reference namespace to "same keys, any string values". */
export type TranslationOf<T> = {
    readonly [K in keyof T]: T[K] extends string ? string : TranslationOf<T[K]>;
};

/** Deep partial of a namespace — the shape consumers pass as overrides. */
export type PartialMessages<T> = {
    readonly [K in keyof T]?: T[K] extends string ? string : PartialMessages<T[K]>;
};

/**
 * Couples the German reference catalog with its English translation. Missing
 * or extra keys in the English object are compile errors.
 */
export function defineMessages<T extends MessageTree>(
    de: T,
    en: TranslationOf<T>,
): Record<SaBuiltinLocale, T> {
    // `TranslationOf<T>` and `T` are structurally identical for string-valued
    // trees; the cast only erases the mapped-type wrapper.
    return { de, en: en as T };
}

/**
 * The branches whose keys are the application's and not the platform's: the
 * names of its own pages and sections in `nav`. Named, rather than told by
 * being empty: once a language the application adds has filled one, the
 * overrides layered on top still have to be able to add to it.
 */
const OPEN_BRANCHES: ReadonlySet<string> = new Set(['projectPages', 'projectSections']);

/**
 * Recursively overlays `overrides` onto `base` without mutating either side.
 * Only string leaves are replaced; keys not present in `base` are ignored —
 * the catalog structure is fixed by the platform, except in the branches the
 * application fills with its own keys (`OPEN_BRANCHES`).
 */
export function mergeMessages<T extends MessageTree>(
    base: T,
    overrides: PartialMessages<T> | undefined,
): T {
    if (!overrides) return base;
    const result: Record<string, string | MessageTree> = {};
    for (const [key, baseValue] of Object.entries(base)) {
        const override = (overrides as Record<string, unknown>)[key];
        if (typeof baseValue === 'string') {
            result[key] = typeof override === 'string' ? override : baseValue;
        } else if (OPEN_BRANCHES.has(key)) {
            result[key] = { ...baseValue, ...stringEntriesOf(override) };
        } else {
            result[key] = mergeMessages(
                baseValue,
                override as PartialMessages<MessageTree> | undefined,
            );
        }
    }
    return result as T;
}

/** What an override gives an open branch: its strings, whatever their keys. */
function stringEntriesOf(override: unknown): Record<string, string> {
    if (typeof override !== 'object' || override === null) return {};
    return Object.fromEntries(
        Object.entries(override).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
    );
}
