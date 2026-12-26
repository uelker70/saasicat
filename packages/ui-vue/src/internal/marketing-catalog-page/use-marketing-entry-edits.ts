import { computed, onBeforeUnmount, ref, watch, type ComputedRef, type Ref } from 'vue';
import type { MarketingTopFeature, PlanRow } from '@saasicat/core';

import { toAdminError } from '../../client/admin-error.js';
import { useFieldDrafts, type FieldDraftOf } from '../../vue/use-field-drafts.js';
import type { UseMarketingProjectionsResult } from '../../vue/use-marketing-projections.js';
import type {
    FeatureSuggestion,
    MarketingEntryPart,
    MarketingField,
    MarketingFieldEdits,
    MarketingRow,
    ResolvedMarketing,
} from './types.js';

// What the operator changes on an entry of the pricing page, and where it goes.
//
// An entry belongs to a plan's version in one language, and every edit carries
// that place with it from the moment it is begun: the page may show another one
// by the time it is stored. Writes run one after the other, because a version
// without an entry gets one from the first of them, and the next one has to
// find it instead of creating a second.

/** Where an entry stands: a version of a plan, in one language. */
interface EntryPlace {
    plan: PlanRow;
    versionId: string;
    locale: string;
    /** The entry the page knew there when the edit was begun. */
    entryId: string | null;
}

/** The status a route answers with for an entry that is not there. */
const NOT_FOUND = 404;

const placeKey = (place: Pick<EntryPlace, 'versionId' | 'locale'>): string =>
    `${place.versionId}|${place.locale}`;

/** The key a draft of one part of an entry is kept under. */
const draftKeyOf = (
    place: Pick<EntryPlace, 'versionId' | 'locale'>,
    part: MarketingEntryPart,
): string => `${placeKey(place)}|${part}`;

/** A row's top features while they are edited; blank ones are not stored. */
interface FeatureEdit {
    place: EntryPlace;
    list: MarketingTopFeature[];
    /** What is stored, in the words a draft of the list is compared in. */
    stored: string;
}

function withoutBlanks(list: MarketingTopFeature[]): MarketingTopFeature[] {
    return list
        .filter((feature) => feature.key?.trim() || feature.label.trim())
        .map((feature) => {
            const stored: MarketingTopFeature = {
                label: feature.label.trim(),
                strong: feature.strong.trim(),
            };
            const key = feature.key?.trim();
            if (key) stored.key = key;
            return stored;
        });
}

const wordsOf = (list: MarketingTopFeature[]): string => JSON.stringify(withoutBlanks(list));

export interface MarketingEntryEditsOptions {
    projections: UseMarketingProjectionsResult;
    /** The language the page shows. */
    locale: Ref<string>;
    /** The row whose editor is open, if one is. */
    openRow: ComputedRef<MarketingRow | null>;
    /** Whether the operator sees that part of the entry right now. */
    isShown: (versionId: string, locale: string, part: MarketingEntryPart) => boolean;
    /** What an entry says before anybody wrote one. */
    defaultsOf: (plan: PlanRow) => ResolvedMarketing;
    /** What the plan's teaser reads where the entry has none. */
    fallbackDescription: (plan: PlanRow) => string;
    /** A top feature as it is edited: one that merely names a key refers to it. */
    normalizeFeature: (feature: MarketingTopFeature) => MarketingTopFeature;
    /** What is wrong with these days of a trial, or `null`. */
    trialDaysProblem: (typed: string) => string | null;
    sayWhy: (refusal: unknown) => string;
    /** Says at the page that a switch or a position was refused. */
    onRefused: (reason: string) => void;
    /** Says that something the operator no longer sees was refused. */
    onRefusedElsewhere: (plan: PlanRow, reason: string) => void;
}

export interface MarketingEntryEdits {
    fields: MarketingFieldEdits;
    /** The top features of the open row, as they are being edited. */
    topFeatures: ComputedRef<MarketingTopFeature[]>;
    /** Why they are not stored as they stand there, or `null`. */
    topFeaturesError: ComputedRef<string | null>;
    updateFeature: (index: number, change: Partial<MarketingTopFeature>) => void;
    addFeature: () => void;
    addSuggestion: (suggestion: FeatureSuggestion) => Promise<void>;
    removeFeature: (index: number) => Promise<void>;
    moveFeature: (index: number, direction: -1 | 1) => Promise<void>;
    persistFeatures: () => Promise<void>;
    /** Stores a switch or a position. Resolves `false` where it was refused. */
    write: (row: MarketingRow, change: Partial<ResolvedMarketing>) => Promise<boolean>;
    /** Stores whatever is still open, and waits for every write under way. */
    saveAll: () => Promise<void>;
    /** After the entries were read again: takes over what they say now. */
    reread: () => void;
}

export function useMarketingEntryEdits(options: MarketingEntryEditsOptions): MarketingEntryEdits {
    const { projections, locale, openRow } = options;
    const drafts = useFieldDrafts(options.sayWhy);
    /** The page was left: nothing of it is seen any more. */
    let gone = false;

    // ── Writing ────────────────────────────────────────────────
    const knownIds = new Map<string, string>();
    /** Entries the server no longer has, which an edit begun before may still name. */
    const removedIds = new Set<string>();
    let lastWrite: Promise<unknown> = Promise.resolve();

    function placeOf(row: MarketingRow): EntryPlace | null {
        if (!row.liveVersion) return null;
        return {
            plan: row.plan,
            versionId: row.liveVersion.id,
            locale: locale.value,
            entryId: row.projection?.id ?? null,
        };
    }

    async function store(place: EntryPlace, change: Partial<ResolvedMarketing>): Promise<void> {
        const listed = projections.projections.value.find(
            (entry) => entry.targetVersionId === place.versionId && entry.locale === place.locale,
        );
        const id = [listed?.id, knownIds.get(placeKey(place)), place.entryId].find(
            (known) => known && !removedIds.has(known),
        );
        try {
            if (id) {
                await projections.update(id, change);
                return;
            }
            const entry = { ...options.defaultsOf(place.plan), ...change };
            const created = await projections.create({
                targetType: 'PLAN',
                targetVersionId: place.versionId,
                locale: place.locale,
                displayLabel: entry.displayLabel.trim() || place.plan.label,
                description: entry.description.trim() || options.fallbackDescription(place.plan),
                visible: entry.visible,
                badge: entry.badge,
                topFeatures: entry.topFeatures,
                trialEnabled: entry.trialEnabled,
                trialDays: entry.trialDays,
                ctaLabel: entry.ctaLabel,
                priority: entry.priority,
                highlight: entry.highlight,
            });
            knownIds.set(placeKey(place), created.id);
        } catch (refusal) {
            // Somebody else may have written or removed the entry meanwhile.
            knownIds.delete(placeKey(place));
            // Only the server can say so: the list may be in another language by now.
            if (id && toAdminError(refusal).status === NOT_FOUND) removedIds.add(id);
            await projections.load();
            throw refusal;
        }
    }

    function enqueue(place: EntryPlace, change: Partial<ResolvedMarketing>): Promise<void> {
        const write = lastWrite.then(() => store(place, change));
        lastWrite = write.catch(() => undefined);
        return write;
    }

    async function write(row: MarketingRow, change: Partial<ResolvedMarketing>): Promise<boolean> {
        const place = placeOf(row);
        if (!place) return false;
        try {
            await enqueue(place, change);
            return true;
        } catch (refusal) {
            const reason = options.sayWhy(refusal);
            if (gone) options.onRefusedElsewhere(place.plan, reason);
            else options.onRefused(reason);
            return false;
        }
    }

    // ── Fields that save themselves ────────────────────────────
    const storedText: Record<MarketingField, (row: MarketingRow) => string> = {
        badge: (row) => row.m.badge,
        displayLabel: (row) => row.m.displayLabel,
        description: (row) => row.m.description,
        trialDays: (row) => String(row.m.trialDays),
        ctaLabel: (row) => row.m.ctaLabel ?? '',
    };
    const changeOf: Record<
        MarketingField,
        (typed: string, plan: PlanRow) => Partial<ResolvedMarketing>
    > = {
        badge: (typed) => ({ badge: typed }),
        // The catalogue shows the plan's own name where the entry repeats it.
        displayLabel: (typed, plan) => ({ displayLabel: typed || plan.label }),
        description: (typed, plan) => ({
            description: typed || options.fallbackDescription(plan),
        }),
        trialDays: (typed) => ({ trialDays: Number(typed) }),
        ctaLabel: (typed) => ({ ctaLabel: typed || null }),
    };

    /** Whose draft it is, for saying so once its field is no longer on screen. */
    const placeOfDraft = new Map<string, { place: EntryPlace; part: MarketingEntryPart }>();
    /** Drafts whose refusal was said at the page since they were last typed into or sent. */
    const reported = new Set<string>();

    function draftKey(row: MarketingRow, field: MarketingField): string {
        return draftKeyOf({ versionId: row.liveVersion?.id ?? '', locale: locale.value }, field);
    }

    function typeDraft(
        place: EntryPlace,
        part: MarketingEntryPart,
        typed: string,
        of: () => FieldDraftOf,
    ): void {
        const key = draftKeyOf(place, part);
        if (!placeOfDraft.has(key)) placeOfDraft.set(key, { place, part });
        reported.delete(key);
        drafts.type(key, typed, of);
    }

    /** The refused drafts whose reason stands at a field nobody sees. */
    function refusedOutOfSight(): string[] {
        return drafts.refused().filter((key) => {
            const draft = placeOfDraft.get(key);
            if (!draft) return false;
            const { place, part } = draft;
            return gone || !options.isShown(place.versionId, place.locale, part);
        });
    }

    function sayWhatIsOutOfSight(): void {
        for (const key of refusedOutOfSight()) {
            const plan = placeOfDraft.get(key)?.place.plan;
            const reason = drafts.errorOf(key);
            if (!plan || reason === null || reported.has(key)) continue;
            reported.add(key);
            options.onRefusedElsewhere(plan, reason);
        }
    }

    async function commitDraft(key: string): Promise<void> {
        reported.delete(key);
        await drafts.commit(key);
        sayWhatIsOutOfSight();
    }

    const fields: MarketingFieldEdits = {
        textOf: (row, field) => drafts.textOf(draftKey(row, field), storedText[field](row)),
        errorOf: (row, field) => drafts.errorOf(draftKey(row, field)),
        type(row, field, typed) {
            const place = placeOf(row);
            if (!place) return;
            typeDraft(place, field, typed, () => ({
                stored: storedText[field](row),
                save: (text) => enqueue(place, changeOf[field](text.trim(), place.plan)),
                problemOf: field === 'trialDays' ? options.trialDaysProblem : undefined,
            }));
        },
        commit: (row, field) => void commitDraft(draftKey(row, field)),
    };

    // ── Top features ───────────────────────────────────────────
    const featureEdits = ref<Record<string, FeatureEdit>>({});
    const openKey = computed(() => {
        const place = openRow.value && placeOf(openRow.value);
        return place ? placeKey(place) : null;
    });
    const openEdit = computed(() =>
        openKey.value === null ? undefined : featureEdits.value[openKey.value],
    );

    function beginFeatures(): void {
        const row = openRow.value;
        const place = row && placeOf(row);
        if (!row || !place || featureEdits.value[placeKey(place)]) return;
        const list = row.m.topFeatures.map((feature) => options.normalizeFeature(feature));
        featureEdits.value[placeKey(place)] = {
            place,
            list,
            stored: wordsOf(list),
        };
    }

    /** The list is one draft, whichever of its fields was typed into. */
    function draftFeatures(edit: FeatureEdit): void {
        typeDraft(edit.place, 'topFeatures', wordsOf(edit.list), () => ({
            stored: edit.stored,
            save: async (words) => {
                await enqueue(edit.place, { topFeatures: withoutBlanks(edit.list) });
                edit.stored = words;
            },
        }));
    }

    /** Whether the edit says something that is not stored. */
    function isDraft({ place }: FeatureEdit): boolean {
        const key = draftKeyOf(place, 'topFeatures');
        return drafts.open().includes(key) || drafts.refused().includes(key);
    }

    /** Lets go of edits nobody is looking at and that say what is stored. */
    function forgetStoredFeatures(): void {
        for (const [key, edit] of Object.entries(featureEdits.value)) {
            if (key !== openKey.value && !isDraft(edit)) delete featureEdits.value[key];
        }
    }

    async function persistFeatures(): Promise<void> {
        const edit = openEdit.value;
        if (edit) await commitDraft(draftKeyOf(edit.place, 'topFeatures'));
    }

    /** Changes the list of the open row. It is stored with `persistFeatures`. */
    function changeFeatures(change: (list: MarketingTopFeature[]) => void): void {
        const edit = openEdit.value;
        if (!edit) return;
        change(edit.list);
        draftFeatures(edit);
    }

    // ── Moving on with something still open ────────────────────
    async function saveAll(): Promise<void> {
        await Promise.all(drafts.open().map((key) => commitDraft(key)));
        await lastWrite;
        forgetStoredFeatures();
    }

    watch(
        openKey,
        () => {
            void saveAll();
            beginFeatures();
        },
        { flush: 'sync' },
    );
    watch(() => refusedOutOfSight().join('\n'), sayWhatIsOutOfSight);
    onBeforeUnmount(() => {
        gone = true;
        sayWhatIsOutOfSight();
        void saveAll();
    });

    return {
        fields,
        topFeatures: computed(() => openEdit.value?.list ?? []),
        topFeaturesError: computed(() =>
            openEdit.value ? drafts.errorOf(draftKeyOf(openEdit.value.place, 'topFeatures')) : null,
        ),
        updateFeature(index, change) {
            changeFeatures((list) => {
                const feature = list[index];
                if (feature) Object.assign(feature, change);
            });
        },
        addFeature: () => void openEdit.value?.list.push({ label: '', strong: '' }),
        async addSuggestion({ key, strong }) {
            // Without a label of its own the entry follows the key's, per language.
            changeFeatures((list) => list.push({ key, label: '', strong }));
            await persistFeatures();
        },
        async removeFeature(index) {
            changeFeatures((list) => list.splice(index, 1));
            await persistFeatures();
        },
        async moveFeature(index, direction) {
            changeFeatures((list) => {
                const [moved] = list[index + direction] ? list.splice(index, 1) : [];
                if (moved) list.splice(index + direction, 0, moved);
            });
            await persistFeatures();
        },
        persistFeatures,
        write,
        saveAll,
        reread() {
            const edit = openEdit.value;
            if (edit && !isDraft(edit)) delete featureEdits.value[placeKey(edit.place)];
            beginFeatures();
        },
    };
}
