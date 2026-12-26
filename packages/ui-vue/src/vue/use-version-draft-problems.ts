import { computed, ref } from 'vue';

import {
    FIELD_OF_DRAFT_PROBLEM,
    problemsOfPublishing,
    problemsOfSaving,
    type VersionDraftEntries,
    type VersionDraftProblem,
} from '../client/version-draft-check.js';
import { useSaMessages } from './use-super-admin-i18n.js';

type DraftField = keyof VersionDraftEntries;

export interface VersionDraftProblems {
    /** What the field says about itself, once it is due: `null` while there is nothing to say. */
    messageAt: (field: DraftField) => string | null;
    /** The operator left the field, so a wrong entry in it is due. */
    leave: (field: DraftField) => void;
    /** Whether the draft can be saved; where not, every field at fault says so and the first gets the focus. */
    maySave: () => boolean;
    /** The same for publishing, which also needs a first day and a change note. */
    mayPublish: () => boolean;
    /** Another draft stands in the form: nothing is due any more. */
    forget: () => void;
}

export interface VersionDraftProblemsOptions {
    entries: () => VersionDraftEntries;
    /** Whether the version is published already, and so has to stay publishable. */
    published?: () => boolean;
    /** Brings the operator to the field. */
    focus: (field: DraftField) => void;
}

/**
 * Says at the fields of a version's form what keeps it from being saved or
 * published. An entry is never called wrong while it is being typed, nor a
 * missing one before saving or publishing is asked for.
 */
export function useVersionDraftProblems({
    entries,
    published = () => false,
    focus,
}: VersionDraftProblemsOptions): VersionDraftProblems {
    const msg = useSaMessages('versionDraft');
    const left = ref<ReadonlySet<DraftField>>(new Set());
    const asked = ref<'nothing' | 'saving' | 'publishing'>('nothing');

    const ofSaving = computed(() => problemsOfSaving(entries(), published()));
    const ofPublishing = computed(() => problemsOfPublishing(entries()));

    function isDue(problem: VersionDraftProblem): boolean {
        if (asked.value === 'publishing') return true;
        if (!ofSaving.value.includes(problem)) return false;
        return asked.value === 'saving' || left.value.has(FIELD_OF_DRAFT_PROBLEM[problem]);
    }

    function allows(action: 'saving' | 'publishing', problems: VersionDraftProblem[]): boolean {
        const [first] = problems;
        if (!first) return true;
        asked.value = action;
        focus(FIELD_OF_DRAFT_PROBLEM[first]);
        return false;
    }

    return {
        messageAt(field) {
            const problem = ofPublishing.value.find(
                (candidate) => FIELD_OF_DRAFT_PROBLEM[candidate] === field && isDue(candidate),
            );
            return problem ? msg.value.problems[problem] : null;
        },
        leave(field) {
            left.value = new Set([...left.value, field]);
        },
        maySave: () => allows('saving', ofSaving.value),
        mayPublish: () => allows('publishing', ofPublishing.value),
        forget() {
            left.value = new Set();
            asked.value = 'nothing';
        },
    };
}
