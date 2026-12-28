<template>
    <div v-if="!changes || changes.length === 0" class="sa-diff-preview__empty">
        {{ msg.diffPreview.empty }}
    </div>
    <div v-else class="sa-diff-preview__list">
        <div
            v-for="(c, idx) in changes"
            :key="idx"
            class="sa-diff-preview__row"
            :class="rowClass(c.direction)"
        >
            <div class="sa-diff-preview__direction">
                <q-icon :name="iconFor(c.direction)" size="16px" />
                <span>{{ labelFor(c.direction) }}</span>
            </div>
            <div class="sa-diff-preview__field">{{ humanFieldLabel(c.field) }}</div>
            <div class="sa-diff-preview__values">
                <span v-if="c.field !== 'features.added'" class="old">{{
                    formatValue(c.field, c.oldValue)
                }}</span>
                <q-icon
                    v-if="c.field !== 'features.added' && c.field !== 'features.removed'"
                    name="arrow_forward"
                    size="14px"
                />
                <span v-if="c.field !== 'features.removed'" class="new">{{
                    formatValue(c.field, c.newValue)
                }}</span>
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { VersionChange } from '@saasicat/core';
import { formatMessage } from '../../client/i18n/format.js';
import type { KeyLabels } from '../../client/strict-mode-hints.js';
import { quotaKeyOfField } from '../../client/version-change-fields.js';
import { featuresWithKeys } from '../../client/version-changes.js';
import { useInstallationCurrency } from '../../vue/use-installation-currency.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';

// Renders what changed between two versions as one row per changed field, laid
// out by its own width: it stands in a dialog as well as on a page.

const props = defineProps<{
    changes?: VersionChange[] | null;
    /**
     * Optional: field labels (e.g. `{ 'quotas.users': 'Max. users' }`).
     * Apps name their own quota fields here; without one a quota row falls
     * back to its key, which is all the platform knows about it.
     */
    fieldLabels?: Record<string, string>;
    /** Optional: names for the keys a change lists, such as the features added. */
    valueLabels?: KeyLabels;
}>();

const msg = useSaMessages('planVersions');
const { intlLocale } = useSuperAdminI18n();
const currency = useInstallationCurrency();

const RENAMED = 'features.renamed';

const defaultFieldLabels = computed<Record<string, string>>(() => ({
    'features.added': msg.value.diffFields.featuresAdded,
    'features.removed': msg.value.diffFields.featuresRemoved,
    [RENAMED]: msg.value.diffFields.featuresRenamed,
    monthlyNet: msg.value.diffFields.monthlyNet,
    yearlyNet: msg.value.diffFields.yearlyNet,
    unitSize: msg.value.diffFields.unitSize,
}));

const mergedFieldLabels = computed(() => ({
    ...defaultFieldLabels.value,
    ...props.fieldLabels,
}));

function iconFor(direction: VersionChange['direction']): string {
    if (direction === 'IMPROVEMENT') return 'trending_up';
    if (direction === 'REGRESSION') return 'trending_down';
    return 'remove';
}

function labelFor(direction: VersionChange['direction']): string {
    if (direction === 'IMPROVEMENT') return msg.value.diffPreview.improvement;
    if (direction === 'REGRESSION') return msg.value.diffPreview.regression;
    return msg.value.diffPreview.neutral;
}

function rowClass(direction: VersionChange['direction']): string {
    if (direction === 'IMPROVEMENT') return 'sa-diff-preview__row--improvement';
    if (direction === 'REGRESSION') return 'sa-diff-preview__row--regression';
    return 'sa-diff-preview__row--neutral';
}

function humanFieldLabel(field: string): string {
    const given = mergedFieldLabels.value[field];
    if (given) return given;
    // A quota key is the installation's, so the shipped catalog has no word
    // for it — `fieldLabels` is where an app supplies one.
    const quotaKey = quotaKeyOfField(field);
    if (quotaKey) return formatMessage(msg.value.diffFields.quota, { key: quotaKey });
    return field;
}

const PRICE_FIELDS: ReadonlySet<string> = new Set(['monthlyNet', 'yearlyNet']);

function formatValue(field: string, value: unknown): string {
    if (value === null || value === undefined) return '–';
    if (Array.isArray(value)) {
        if (value.length === 0) return '–';
        const keys = value.map(String);
        const nameOf = (key: string) => props.valueLabels?.[key];
        if (field === RENAMED) return featuresWithKeys(keys, nameOf);
        return keys.map((key) => nameOf(key) ?? key).join(', ');
    }
    if (PRICE_FIELDS.has(field)) return currency.money(String(value));
    if (typeof value === 'number') return value.toLocaleString(intlLocale.value);
    return String(value);
}
</script>

<style scoped>
.sa-diff-preview__empty {
    color: var(--sa-color-fg-muted);
    font-style: italic;
    padding: var(--sa-space-4);
    background: var(--sa-color-bg-sunken);
    border-radius: var(--sa-radius-field);
    border: 1px dashed var(--sa-color-border-strong);
}
.sa-diff-preview__list {
    container: diff-preview / inline-size;
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
}
.sa-diff-preview__row {
    display: grid;
    grid-template-columns: minmax(0, 4fr) minmax(0, 5fr) minmax(0, 7fr);
    gap: var(--sa-space-2) var(--sa-space-4);
    padding: var(--sa-space-3) var(--sa-space-4);
    border-radius: var(--sa-radius-field);
    border: 1px solid;
    font-size: var(--sa-text-md);
    align-items: center;
}
/* A dialog and a phone: what changed on one line, from what to what below. */
@container diff-preview (max-width: 639.98px) {
    .sa-diff-preview__row {
        grid-template-columns: minmax(0, 1fr) auto;
    }
    .sa-diff-preview__direction {
        grid-area: 1 / 2;
    }
    .sa-diff-preview__field {
        grid-area: 1 / 1;
    }
    .sa-diff-preview__values {
        grid-column: 1 / -1;
    }
}
.sa-diff-preview__row--improvement {
    background: var(--sa-color-positive-surface);
    border-color: var(--sa-color-positive-border);
    color: var(--sa-color-positive-fg);
}
.sa-diff-preview__row--regression {
    background: var(--sa-color-negative-surface);
    border-color: var(--sa-color-negative-border);
    color: var(--sa-color-negative-fg);
}
.sa-diff-preview__row--neutral {
    background: var(--sa-color-bg-sunken);
    border-color: var(--sa-color-border);
    color: var(--sa-color-fg-secondary);
}
.sa-diff-preview__direction {
    display: flex;
    align-items: center;
    gap: var(--sa-space-2);
    font-weight: 600;
    font-size: var(--sa-text-sm);
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wide);
}
.sa-diff-preview__field {
    color: var(--sa-color-fg-heading);
    font-weight: 500;
}
.sa-diff-preview__values {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sa-space-1) var(--sa-space-3);
    font-variant-numeric: tabular-nums;
}
.sa-diff-preview__values .old {
    color: var(--sa-color-fg-secondary);
    text-decoration: line-through;
}
/* What a neutral line had before is still there, so it is not struck out. */
.sa-diff-preview__row--neutral .old {
    text-decoration: none;
}
.sa-diff-preview__values .new {
    color: inherit;
    font-weight: 600;
}
</style>
