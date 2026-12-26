// What an operator wrote into the catalogue and the server did not take.
//
// Every field saves on its own, half a second after the last keystroke, and a
// card shows what was typed until the server answers. When a save fails, that
// text is on no server, so the page has to name the entry and the card has to go
// back to what is stored: a field that keeps showing it reads as saved.

import type { CatalogEntryI18n } from '@saasicat/core';
import { computed, reactive, shallowReactive, watch, type ComputedRef } from 'vue';

export type EntryKind = 'feature' | 'quota';

/** How often each field of one entry was refused, by {@link fieldId}. */
export type RefusedFields = Readonly<Record<string, number>>;

/** One field of an entry: a base field, or a translation where `locale` names one. */
export interface EntryField {
    field: string;
    locale: string | null;
}

/** A field and what was sent for it. */
export interface SentField extends EntryField {
    value: unknown;
}

export function fieldId({ field, locale }: EntryField): string {
    return locale ? `${locale}|${field}` : field;
}

/** Whether `entry` holds what was sent; a field left empty is one it does not hold. */
export function isStored(
    entry: { i18n?: CatalogEntryI18n },
    { field, locale, value }: SentField,
): boolean {
    const fields = locale ? (entry.i18n?.[locale] ?? {}) : entry;
    const stored: unknown = Object.entries(fields).find(([name]) => name === field)?.[1];
    return (stored ?? '') === (value ?? '');
}

const NOTHING_REFUSED: RefusedFields = {};

interface Refusal {
    entry: string;
    error: unknown;
}

export interface UnsavedEdits {
    /** The keys of the entries with a field that was not saved, each once. */
    entries: ComputedRef<string[]>;
    /** Why the last of them was not saved, or `null`. */
    error: ComputedRef<unknown>;
    /** The refused fields of one entry, for its card. */
    refusedOf: (kind: EntryKind, key: string) => RefusedFields;
    /** Fields the operator has just changed; an answer to an earlier save of them decides nothing any more. */
    edited: (kind: EntryKind, key: string, fields: readonly string[]) => void;
    /** Takes note of a save of `fields` as they stand, and says how to settle it. */
    saving: (kind: EntryKind, key: string, fields: readonly string[]) => SaveOutcome;
    /**
     * Takes note of the failures as they stand, and returns what forgets them, for
     * once the catalogue was read anew. One that comes up in between stays.
     */
    asTheyStand: () => () => void;
}

export interface SaveOutcome {
    saved: () => void;
    failed: (error: unknown) => void;
    /** Takes the failure back for `fields`: the server holds what this save sent for them. */
    arrived: (fields: readonly string[]) => void;
    /** Whether a failure of this save is still to be told. */
    stands: () => boolean;
}

export function useUnsavedEdits(): UnsavedEdits {
    // Which edit of a field is its latest. A save that fails after the operator
    // typed on is not reported: the text now in the field has a save of its own.
    const latestEdit = new Map<string, number>();
    // Shallow, so a refusal can be told from a later one of the same field by identity.
    const refusals = shallowReactive(new Map<string, Refusal>());
    const refused = reactive(new Map<string, Record<string, number>>());

    const entryOf = (kind: EntryKind, key: string) => `${kind}:${key}`;
    const fieldOf = (kind: EntryKind, key: string, field: string) =>
        `${entryOf(kind, key)}:${field}`;

    function forget(id: string, refusal: Refusal | undefined): void {
        if (refusals.get(id) === refusal) refusals.delete(id);
    }

    function edited(kind: EntryKind, key: string, fields: readonly string[]): void {
        for (const field of fields) {
            const id = fieldOf(kind, key, field);
            latestEdit.set(id, (latestEdit.get(id) ?? 0) + 1);
        }
    }

    function saving(kind: EntryKind, key: string, fields: readonly string[]): SaveOutcome {
        const sent = fields.map((field) => {
            const id = fieldOf(kind, key, field);
            return { field, id, edit: latestEdit.get(id) };
        });
        const current = () => sent.filter(({ id, edit }) => latestEdit.get(id) === edit);
        const reported = new Map<string, Refusal>();
        return {
            saved: () => {
                for (const { id } of current()) refusals.delete(id);
            },
            failed: (error) => {
                const counts = { ...refused.get(entryOf(kind, key)) };
                for (const { field, id } of current()) {
                    // Deleted first, so the last failure stands last.
                    const refusal = { entry: key, error };
                    refusals.delete(id);
                    refusals.set(id, refusal);
                    reported.set(id, refusal);
                    counts[field] = (counts[field] ?? 0) + 1;
                }
                refused.set(entryOf(kind, key), counts);
            },
            arrived: (arrived) => {
                for (const { field, id } of sent) {
                    if (arrived.includes(field)) forget(id, reported.get(id));
                }
            },
            stands: () => [...reported].some(([id, refusal]) => refusals.get(id) === refusal),
        };
    }

    return {
        entries: computed(() => [...new Set([...refusals.values()].map(({ entry }) => entry))]),
        error: computed(() => [...refusals.values()].pop()?.error ?? null),
        refusedOf: (kind, key) => refused.get(entryOf(kind, key)) ?? NOTHING_REFUSED,
        edited,
        saving,
        asTheyStand: () => {
            const standing = [...refusals];
            return () => {
                for (const [id, refusal] of standing) forget(id, refusal);
            };
        },
    };
}

/**
 * Lets go of what was typed into the fields the server refused, and of nothing
 * else: a card's other fields may hold text whose save is still to come.
 */
export function dropRefusedDrafts(
    drafts: Record<string, string | undefined>,
    refusedFields: () => RefusedFields | undefined,
): void {
    watch(refusedFields, (now = NOTHING_REFUSED, before = NOTHING_REFUSED) => {
        for (const [field, count] of Object.entries(now)) {
            if (count !== before[field]) delete drafts[field];
        }
    });
}
