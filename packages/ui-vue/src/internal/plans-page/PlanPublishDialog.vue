<template>
    <AdminDialog
        :model-value="modelValue"
        :title="msg.publishDialog.title"
        size="md"
        persistent
        @update:model-value="$emit('update:modelValue', $event)"
    >
        <div class="ppd">
            <p class="ppd__text">
                {{ msg.publishDialog.bodyLead }} <code>{{ plan.planKey }}</code
                >{{ bodyTail }}
            </p>

            <AdminBanner v-for="problem in problems" :key="problem" tone="warning">
                {{ problem }}
            </AdminBanner>

            <div class="ppd__facts">
                <KvBlock
                    v-for="fact in facts"
                    :key="fact.label"
                    :class="{ 'ppd__fact--wide': fact.wide }"
                    :label="fact.label"
                    :value="fact.value"
                />
            </div>

            <p v-if="predecessor" class="ppd__hint">
                {{ endOfSale }} {{ msg.publishDialog.predecessorNote }}
            </p>

            <template v-if="publishable">
                <q-checkbox
                    v-if="predecessor"
                    dense
                    :model-value="forceRegressive"
                    :label="msg.publishDialog.forceRegressive"
                    @update:model-value="$emit('update:forceRegressive', Boolean($event))"
                />
                <q-checkbox
                    v-if="namesZeroPrice"
                    dense
                    :model-value="allowZeroPrice"
                    :label="msg.publishDialog.allowZeroPrice"
                    @update:model-value="$emit('update:allowZeroPrice', Boolean($event))"
                />
            </template>

            <StrictModeHints :warnings="findings" :labels="labels" />

            <section v-if="lost.length > 0" class="ppd__lost">
                <h3 class="ppd__label">{{ msg.publishDialog.regressiveChanges }}</h3>
                <VersionDiffPreview
                    :changes="lost"
                    :field-labels="quotaFieldLabels"
                    :value-labels="labels.features"
                />
            </section>
        </div>
        <template #footer>
            <AdminErrorBanner :error="refusal" />
            <div class="sa-dialog__actions">
                <q-btn flat :label="common.cancel" @click="$emit('update:modelValue', false)" />
                <q-btn
                    color="primary"
                    :label="publishable ? msg.publishDialog.confirm : msg.publishDialog.editDraft"
                    :loading="publishing"
                    :disable="publishable && namesZeroPrice && !allowZeroPrice"
                    @click="publishable ? $emit('execute') : $emit('editDraft')"
                />
            </div>
        </template>
    </AdminDialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { PlanRow, PlanVersionRow, VersionChange } from '@saasicat/core';

import { toAdminError } from '../../client/admin-error.js';
import { formatMessage } from '../../client/i18n/format.js';
import { formatStoredDay, storedDayOf } from '../../client/installation-day.js';
import { lastDayOfSale } from '../../client/plan-predecessor.js';
import { isZeroPrice, storedPrice } from '../../client/price-input.js';
import { strictModeWarningsIn, type HintLabels } from '../../client/strict-mode-hints.js';
import { problemsOfPublishing } from '../../client/version-draft-check.js';
import VersionDiffPreview from '../../features/bundle/VersionDiffPreview.vue';
import StrictModeHints from '../../features/version-draft/StrictModeHints.vue';
import KvBlock from '../../ui/data/KvBlock.vue';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import AdminDialog from '../../ui/overlay/AdminDialog.vue';
import { useInstallationCurrency } from '../../vue/use-installation-currency.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';

// PlanPublishDialog — the last look before a plan's version is sold. It shows
// what the stored draft says, and where that cannot be published it leads to
// the editor, the one place it is corrected in.

const props = defineProps<{
    modelValue: boolean;
    plan: PlanRow;
    /** The draft as it is stored; nothing else is published. */
    draft: PlanVersionRow;
    /** The version it follows, or null for the first one. */
    predecessor: PlanVersionRow | null;
    /** Names for the features and quotas the dialog mentions. */
    labels: HintLabels;
    forceRegressive: boolean;
    allowZeroPrice: boolean;
    publishing: boolean;
    /** What the server answered, where it did not publish. */
    refusal: unknown;
}>();

defineEmits<{
    (e: 'update:modelValue', value: boolean): void;
    (e: 'update:forceRegressive', value: boolean): void;
    (e: 'update:allowZeroPrice', value: boolean): void;
    (e: 'execute'): void;
    (e: 'editDraft'): void;
}>();

const msg = useSaMessages('plans');
const planEditor = useSaMessages('planEditor');
const versionDraft = useSaMessages('versionDraft');
const planVersions = useSaMessages('planVersions');
const common = useSaMessages('common');
const { intlLocale } = useSuperAdminI18n();
const currency = useInstallationCurrency();

const bodyTail = computed(() =>
    formatMessage(msg.value.publishDialog.bodyTail, { version: props.draft.version }),
);

const day = (stored: string | null): string | null => (stored ? storedDayOf(stored) : null);

/** What publishing does to the sale of the version before, or nothing where it ends by itself. */
const endOfSale = computed(() => {
    const last = lastDayOfSale(props.predecessor, props.draft.validFrom);
    if (!last) return '';
    return formatMessage(planEditor.value.header.supersedeNote, {
        day: formatStoredDay(last, intlLocale.value),
    });
});

/** What keeps the stored draft from being published, one sentence each. */
const problems = computed(() =>
    problemsOfPublishing({
        monthlyNet: storedPrice(props.draft.monthlyNet),
        yearlyNet: storedPrice(props.draft.yearlyNet),
        validFrom: day(props.draft.validFrom),
        validUntil: day(props.draft.validUntil),
        changeNote: props.draft.changeNote ?? '',
    }).map((problem) =>
        problem === 'change-note-missing'
            ? formatMessage(planVersions.value.bulkPublish.changeNoteRequired, {
                  version: `v${props.draft.version}`,
              })
            : versionDraft.value.problems[problem],
    ),
);

/** Whether the stored version is complete; what is missing is put right in the editor. */
const publishable = computed(() => problems.value.length === 0);

const namesZeroPrice = computed(
    () => isZeroPrice(props.draft.monthlyNet) || isZeroPrice(props.draft.yearlyNet),
);

interface Fact {
    label: string;
    value: string;
    /** A sentence, which takes the whole row. */
    wide?: boolean;
}

const facts = computed<Fact[]>(() => {
    const { draft } = props;
    const text = msg.value.review;
    const written = (stored: string | null, none: string): string =>
        stored ? formatStoredDay(stored, intlLocale.value) : none;
    const rows: Fact[] = [
        { label: text.labelValidFrom, value: written(draft.validFrom, '—') },
        { label: text.labelValidUntil, value: written(draft.validUntil, text.unlimited) },
        { label: text.labelMonthlyPrice, value: currency.money(draft.monthlyNet) },
        { label: text.labelYearlyPrice, value: currency.money(draft.yearlyNet) },
    ];
    const note = draft.changeNote?.trim();
    if (note) rows.push({ label: text.cardChangeNote, value: note, wide: true });
    return rows;
});

const findings = computed(() => strictModeWarningsIn(props.refusal));

const isLoss = (entry: unknown): entry is VersionChange =>
    typeof entry === 'object' &&
    entry !== null &&
    'direction' in entry &&
    entry.direction === 'REGRESSION';

/** What the version takes away or makes dearer, where the server refused it for that. */
const lost = computed<VersionChange[]>(() => {
    const { body } = toAdminError(props.refusal);
    if (typeof body !== 'object' || body === null || !('changes' in body)) return [];
    return Array.isArray(body.changes) ? body.changes.filter(isLoss) : [];
});

const quotaFieldLabels = computed<Record<string, string>>(() =>
    Object.fromEntries(
        Object.entries(props.labels.quotas ?? {}).flatMap(([key, label]) =>
            label ? [[`quotas.${key}`, label]] : [],
        ),
    ),
);
</script>

<style scoped>
.ppd {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-4);
}
.ppd__facts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 140px), 1fr));
    gap: var(--sa-space-3);
}
.ppd__fact--wide {
    grid-column: 1 / -1;
}
.ppd__text,
.ppd__hint {
    margin: 0;
    font-size: var(--sa-text-md);
}
.ppd__hint {
    color: var(--sa-color-fg-muted);
}
.ppd__lost {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.ppd__label {
    margin: 0;
    font-size: var(--sa-text-md);
    font-weight: 600;
    line-height: var(--sa-leading-md);
    color: var(--sa-color-fg-heading);
}
</style>
