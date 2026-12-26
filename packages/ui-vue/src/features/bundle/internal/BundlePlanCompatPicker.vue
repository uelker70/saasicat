<template>
    <div class="bv-compat">
        <div class="bv-compat-grid">
            <!-- @optionSurface
                 A compatibility card — a heading, a body and a state in one clickable
                 surface. Quasar has no component for a card that is also a control. -->
            <button
                v-for="(entry, index) in entries"
                :key="entry.plan.planKey"
                type="button"
                class="bv-compat-card"
                :class="{
                    on: entry.selected,
                    warn: entry.warns,
                }"
                :aria-pressed="entry.selected"
                :aria-labelledby="`${id}-name-${index}`"
                :aria-describedby="entry.warns ? `${id}-overlap-${index}` : undefined"
                :disabled="locked"
                :title="
                    locked
                        ? msg.compatPicker.lockedTooltip
                        : entry.selected
                          ? msg.compatPicker.removeTooltip
                          : msg.compatPicker.addTooltip
                "
                @click="onToggle(entry.plan.planKey)"
            >
                <div class="bv-compat-head">
                    <span class="bv-compat-mark">{{ entry.plan.planKey.slice(0, 3) }}</span>
                    <div class="bv-compat-body">
                        <div :id="`${id}-name-${index}`" class="bv-compat-name">
                            {{ entry.plan.label }}
                        </div>
                        <div class="bv-compat-key">{{ entry.plan.planKey }}</div>
                    </div>
                    <span v-if="entry.selected" class="bv-compat-check" aria-hidden="true">
                        <q-icon name="check" size="14px" />
                    </span>
                </div>
                <div v-if="entry.warns" :id="`${id}-overlap-${index}`" class="bv-compat-overlap">
                    <div class="bv-compat-overlap-head">{{ msg.compatPicker.overlapHead }}</div>
                    <div class="bv-compat-overlap-list">
                        <span class="bv-compat-overlap-kind">
                            {{ msg.compatPicker.overlapFeatures }}
                        </span>
                        <span
                            v-for="fk in entry.paidTwice"
                            :key="fk"
                            class="bv-compat-overlap-chip"
                        >
                            {{ featureLabel(fk) }}
                        </span>
                    </div>
                </div>
            </button>
            <div v-if="plans.length === 0" class="bv-compat-empty">
                {{ msg.compatPicker.empty }}
            </div>
        </div>
        <div v-if="overlapCount > 0" class="bv-compat-summary">
            <q-icon name="warning_amber" size="18px" />
            <span>
                <b>{{ overlapCount }}</b>
                {{ overlapCount === 1 ? msg.editor.overlapOne : msg.editor.overlapMany }}
            </span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import type { PlanRow, PlanVersionRow } from '@saasicat/core';

import { featuresAlreadyIn } from './bundle-version-status';

import type { FeatureMeta } from './BundleFeaturesEditor.vue';
import { useSaMessages } from '../../../vue/use-super-admin-i18n.js';

// BundlePlanCompatPicker — multi-select of the plans this bundle may be
// booked with as an add-on (plan-bundle visibility, after plan
// simulation). A selected plan that contains features of the bundle already
// says which.
//
// Note P11.7.4: the selection is currently persisted to
// `BundleVersionRow.compatibility` (the field exists in the type)
// — a dedicated `bundle_plans` junction will come in its own
// phase.

interface CompatEntry {
    plan: PlanRow;
    selected: boolean;
    /** Features of the bundle the plan contains already. */
    paidTwice: string[];
    warns: boolean;
}

const props = defineProps<{
    /** Plan master records from the consumer wrapper. */
    plans: PlanRow[];
    /** Live (or latest) PlanVersion per planKey — overlap source. */
    livePlanVersions?: Record<string, PlanVersionRow | null>;
    /** The features of the current BundleVersion, to compare with the plans'. */
    bundleFeatures: string[];
    /** Currently selected plan keys. */
    selectedKeys: string[];
    locked?: boolean;
    /** For overlap chip labels. */
    featureRegistry?: Record<string, FeatureMeta>;
}>();

const emit = defineEmits<{
    (e: 'toggle', planKey: string): void;
}>();

const msg = useSaMessages('bundles');

const id = useId();

const entries = computed<CompatEntry[]>(() =>
    props.plans.map((plan) => {
        const selected = props.selectedKeys.includes(plan.planKey);
        const paidTwice = featuresAlreadyIn(
            props.bundleFeatures,
            props.livePlanVersions?.[plan.planKey],
        );
        return { plan, selected, paidTwice, warns: selected && paidTwice.length > 0 };
    }),
);

const overlapCount = computed(() => entries.value.filter((entry) => entry.warns).length);

function featureLabel(key: string): string {
    return props.featureRegistry?.[key]?.label ?? key;
}

function onToggle(planKey: string): void {
    if (props.locked) return;
    emit('toggle', planKey);
}
</script>

<style scoped>
.bv-compat {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.bv-compat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: var(--sa-space-3);
}
.bv-compat-card {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
    padding: var(--sa-space-3) var(--sa-space-4);
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-field);
    cursor: pointer;
    text-align: left;
    font-family: inherit;
    color: var(--sa-color-fg-heading);
    transition:
        background 0.12s,
        border-color 0.12s;
}
.bv-compat-card:hover:not(:disabled) {
    background: var(--sa-color-bg-sunken);
}
.bv-compat-card.on {
    border-color: var(--sa-color-accent);
    background: var(--sa-color-accent-surface-strong);
}
.bv-compat-card.warn {
    border-color: var(--sa-color-negative-border);
    background: var(--sa-color-negative-surface);
}
.bv-compat-card:disabled {
    cursor: not-allowed;
    opacity: 0.7;
}
.bv-compat-head {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
}
.bv-compat-mark {
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    background: var(--sa-color-scheduled-surface-strong);
    color: var(--sa-color-scheduled-fg);
    border: 1px solid var(--sa-color-scheduled-border);
    border-radius: var(--sa-radius-badge);
    font:
        700 var(--sa-text-2xs) 'JetBrains Mono',
        ui-monospace,
        monospace;
    letter-spacing: var(--sa-tracking-wide);
    flex: 0 0 auto;
}
.bv-compat-body {
    flex: 1;
    min-width: 0;
}
.bv-compat-name {
    font-size: var(--sa-text-md);
    font-weight: 600;
}
.bv-compat-key {
    font:
        500 var(--sa-text-xs) 'JetBrains Mono',
        ui-monospace,
        monospace;
    color: var(--sa-color-fg-muted);
}
.bv-compat-check {
    color: var(--sa-color-accent);
    display: inline-flex;
}
.bv-compat-overlap {
    padding: var(--sa-space-2) var(--sa-space-3);
    background: var(--sa-color-bg-surface);
    border: 1px dashed var(--sa-color-negative-border);
    border-radius: var(--sa-radius-badge);
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
    color: var(--sa-color-negative-fg);
}
.bv-compat-overlap-head {
    font-size: var(--sa-text-xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
}
.bv-compat-overlap-list {
    display: flex;
    align-items: center;
    gap: var(--sa-space-2);
    flex-wrap: wrap;
    font-size: var(--sa-text-sm);
}
.bv-compat-overlap-kind {
    color: var(--sa-color-negative-fg);
    font-weight: 600;
}
.bv-compat-overlap-chip {
    padding: var(--sa-space-0) var(--sa-space-2);
    border: 1px solid var(--sa-color-negative-border);
    border-radius: var(--sa-radius-badge);
    background: var(--sa-color-bg-surface);
    color: var(--sa-color-negative-fg);
}
.bv-compat-empty {
    padding: var(--sa-space-4);
    color: var(--sa-color-fg-subtle);
    font-style: italic;
    font-size: var(--sa-text-md);
    text-align: center;
}
.bv-compat-summary {
    display: flex;
    align-items: flex-start;
    gap: var(--sa-space-3);
    padding: var(--sa-space-3) var(--sa-space-4);
    background: var(--sa-color-negative-surface);
    border: 1px solid var(--sa-color-negative-border);
    border-radius: var(--sa-radius-field);
    color: var(--sa-color-negative-fg);
    font-size: var(--sa-text-md);
    line-height: 1.5;
}
</style>
