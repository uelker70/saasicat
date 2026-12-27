<template>
    <div class="bv-vstrip">
        <div class="bv-vstrip-label">{{ msg.versionStrip.label }}</div>
        <div class="bv-vstrip-tabs">
            <!-- @optionSurface
                 A version tab in a strip — a tablist entry, not an action. `q-btn` would
                 bring a button chrome the strip spends CSS undoing. -->
            <button
                v-for="v in sortedVersions"
                :key="v.id"
                type="button"
                class="bv-vtab"
                :class="[
                    `bv-vtab-${statusMetaOf(v).cls}`,
                    { 'bv-vtab-current': v.id === modelValue },
                ]"
                :aria-current="v.id === modelValue ? 'true' : undefined"
                :title="statusMetaOf(v).tooltip"
                @click="$emit('update:modelValue', v.id)"
            >
                <span class="bv-vtab-name">v{{ v.version }}</span>
                <span :class="['bv-vtab-status', statusMetaOf(v).cls]">
                    {{ statusMetaOf(v).label }}
                </span>
                <span class="bv-vtab-dates">
                    {{ salePeriodOf(v) }}
                </span>
                <span class="bv-vtab-price">
                    {{ currency.money(v.monthlyNet) }} {{ msg.versionStrip.perMonth }}
                </span>
            </button>
            <q-btn
                class="bv-vtab bv-vtab-new"
                flat
                dense
                no-caps
                :label="msg.versionStrip.addVersion"
                :disable="!canAddVersion"
                :title="
                    canAddVersion
                        ? msg.versionStrip.addTooltip
                        : msg.versionStrip.addDisabledTooltip
                "
                @click="$emit('addVersion')"
            />
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { BundleVersionRow } from '@saasicat/core';

import {
    bundleStatusMeta,
    bundleVersionStatus,
    bundleVersionsSorted,
    type BundleStatusMeta,
} from './internal/bundle-version-status';
import { formatStoredDay } from '../../client/installation-day.js';
import { useInstallationCurrency } from '../../vue/use-installation-currency.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';

// BundleVersionStrip — tab bar across all versions of a bundle, modeled on
// the plan simulation (saasadminui/project/bundles.jsx → BundleVersionStrip).
// Shows per tab: version number, status chip, validity span,
// monthly price. "New version" button on the far right; disabled when a
// draft already exists (single-draft constraint of the BundleRepository).

const props = defineProps<{
    /** All versions of the bundle (all lifecycle statuses). */
    versions: BundleVersionRow[];
    /** ID of the currently selected version. */
    modelValue: string | null;
    /** Optional: reference point in time for the status check (tests). */
    now?: Date;
}>();

defineEmits<{
    (e: 'update:modelValue', versionId: string): void;
    (e: 'addVersion'): void;
}>();

const msg = useSaMessages('bundles');
const common = useSaMessages('common');
const { intlLocale } = useSuperAdminI18n();
const currency = useInstallationCurrency();

const sortedVersions = computed(() => bundleVersionsSorted(props.versions));

const canAddVersion = computed(() => !props.versions.some((v) => v.publishedAt === null));

function statusOf(v: BundleVersionRow) {
    return bundleVersionStatus(v, props.now);
}

function statusMetaOf(v: BundleVersionRow): BundleStatusMeta {
    return bundleStatusMeta(
        statusOf(v),
        v,
        { bundles: msg.value, common: common.value, intlLocale: intlLocale.value },
        props.now,
    );
}

function salePeriodOf(v: BundleVersionRow): string {
    if (!v.validFrom) return msg.value.versionStrip.noFirstDay;
    const until = v.validUntil
        ? formatStoredDay(v.validUntil, intlLocale.value)
        : msg.value.fields.validUntilOpen;
    return `${formatStoredDay(v.validFrom, intlLocale.value)} – ${until}`;
}
</script>

<style scoped>
.bv-vstrip {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
    padding: var(--sa-space-4) var(--sa-space-5);
    background: var(--sa-color-bg-surface-raised);
    border: 1px solid var(--bv-border, var(--sa-color-border));
    border-radius: var(--sa-radius-tile);
}
.bv-vstrip-label {
    font-size: var(--sa-text-xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
    color: var(--sa-color-fg-muted);
}
.bv-vstrip-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sa-space-3);
}

.bv-vtab {
    display: grid;
    grid-template-columns: auto auto;
    grid-template-rows: auto auto;
    column-gap: var(--sa-space-3);
    row-gap: var(--sa-space-1);
    align-items: center;
    padding: var(--sa-space-3) var(--sa-space-4);
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-field);
    cursor: pointer;
    font-family: inherit;
    color: var(--sa-color-fg-heading);
    text-align: left;
    transition:
        border-color 0.12s,
        box-shadow 0.12s,
        background 0.12s;
}
.bv-vtab:hover {
    background: var(--sa-color-bg-sunken);
}
.bv-vtab-current {
    border-color: var(--sa-color-accent);
    box-shadow: 0 0 0 2px var(--sa-shadow-tint-3);
}
.bv-vtab-name {
    font:
        700 var(--sa-text-md) 'JetBrains Mono',
        ui-monospace,
        monospace;
    letter-spacing: var(--sa-tracking-wide);
}
.bv-vtab-status {
    font-size: var(--sa-text-xs);
    font-weight: 700;
    letter-spacing: var(--sa-tracking-wide);
    text-transform: uppercase;
    padding: var(--sa-space-0) var(--sa-space-2);
    border-radius: var(--sa-radius-badge);
    justify-self: end;
}
.bv-vtab-status.live {
    background: var(--sa-color-positive-surface-strong);
    color: var(--sa-color-positive-fg);
}
.bv-vtab-status.scheduled {
    background: var(--sa-color-warning-surface-strong);
    color: var(--sa-color-warning-fg);
}
.bv-vtab-status.supersed {
    background: var(--sa-color-border);
    color: var(--sa-color-fg-secondary);
}
.bv-vtab-status.draft {
    background: var(--sa-color-info-surface-strong);
    color: var(--sa-color-info-fg);
}
.bv-vtab-dates {
    grid-column: 1 / -1;
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-muted);
}
.bv-vtab-price {
    grid-column: 1 / -1;
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-secondary);
    font-weight: 600;
}

.bv-vtab-new {
    display: flex;
    align-items: center;
    gap: var(--sa-space-2);
    padding: var(--sa-space-3) var(--sa-space-4);
    background: var(--sa-color-bg-surface);
    border: 1px dashed var(--sa-color-border-strong);
    color: var(--sa-color-accent-strong);
    font-size: var(--sa-text-md);
    font-weight: 600;
}
.bv-vtab-new:hover:not(:disabled) {
    background: var(--sa-color-accent-surface-strong);
    border-color: var(--sa-color-info-border);
}
.bv-vtab-new:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}
</style>
