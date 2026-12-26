import { ref } from 'vue';

/** What a field is a draft of, taken when the operator starts to type. */
export interface FieldDraftOf {
    /** What the field said before, as it is written in the field. */
    stored: string;
    /**
     * Stores what was typed, at the place the operator typed it for — the
     * field may show another place's value by the time this runs. Rejects
     * where it was refused.
     */
    save: (typed: string) => Promise<void>;
    /** Says what is wrong with a value that is not sent as it is, or `null`. */
    problemOf?: (typed: string) => string | null;
}

interface FieldDraft extends FieldDraftOf {
    typed: string;
    error: string | null;
    /** What is on its way, so that ENTER and leaving the field after it send one save. */
    sending: string | null;
}

export interface FieldDrafts {
    /** What the field shows: its draft, or else what is stored. */
    textOf: (field: string, stored: string) => string;
    /** Why the field's draft is not stored, or `null`. */
    errorOf: (field: string) => string | null;
    type: (field: string, typed: string, of: () => FieldDraftOf) => void;
    /** Stores the field's draft where it says something else than before. */
    commit: (field: string) => Promise<void>;
    /** The fields that hold a draft nobody has refused yet. */
    open: () => string[];
    /** The fields that hold a draft that was refused. */
    refused: () => string[];
}

/**
 * Drafts for fields that save themselves: typed into freely, stored when the
 * field is left or ENTER is pressed. A draft that is refused stays, with the
 * reason, and one that is typed on while its save is under way stays as well.
 *
 * `field` names the place the value belongs to, not the input that shows it, so
 * a draft for one language is never shown as, or saved to, another.
 */
export function useFieldDrafts(sayWhy: (refusal: unknown) => string): FieldDrafts {
    const drafts = ref<Record<string, FieldDraft>>({});

    function drop(field: string): void {
        const { [field]: _done, ...others } = drafts.value;
        drafts.value = others;
    }

    function change(field: string, change: Partial<FieldDraft>): void {
        const draft = drafts.value[field];
        if (draft) drafts.value = { ...drafts.value, [field]: { ...draft, ...change } };
    }

    async function commit(field: string): Promise<void> {
        const draft = drafts.value[field];
        if (!draft) return;
        const { typed, sending } = draft;
        if (sending === typed) return;
        if (sending === null && typed.trim() === draft.stored.trim()) {
            drop(field);
            return;
        }
        const problem = draft.problemOf?.(typed) ?? null;
        change(field, { error: problem });
        if (problem !== null) return;

        change(field, { sending: typed });
        try {
            await draft.save(typed);
        } catch (refusal) {
            if (drafts.value[field]?.sending === typed) {
                change(field, { sending: null, error: sayWhy(refusal) });
            }
            return;
        }
        // Stored, even where a later draft is on its way already: going back to
        // what stood there before is a change from now on.
        change(field, { stored: typed });
        const now = drafts.value[field];
        if (now?.sending !== typed) return;
        if (now.typed === typed) drop(field);
        else change(field, { sending: null });
    }

    const fieldsWhere = (holds: (draft: FieldDraft) => boolean): string[] =>
        Object.entries(drafts.value).flatMap(([field, draft]) => (holds(draft) ? [field] : []));

    return {
        textOf: (field, stored) => drafts.value[field]?.typed ?? stored,
        errorOf: (field) => drafts.value[field]?.error ?? null,
        type(field, typed, of) {
            const draft = drafts.value[field] ?? { ...of(), sending: null };
            // The reason was about what stood there before.
            drafts.value = { ...drafts.value, [field]: { ...draft, typed, error: null } };
        },
        commit,
        open: () => fieldsWhere((draft) => draft.error === null),
        refused: () => fieldsWhere((draft) => draft.error !== null),
    };
}
