<template>
    <div :class="['bd-quotas', { 'bd-locked': locked }]">
        <div
            v-for="q in availableQuotas"
            :key="q.quotaKey"
            class="bd-quota-row"
            :class="{ on: q.quotaKey in quotas }"
        >
            <!-- @optionSurface
                 A quota toggle with its own tick, sitting in a row with the value field.
                 Its shape belongs to the row, not to a button. -->
            <button
                type="button"
                class="bd-quota-toggle"
                :aria-label="quotaLabel(q)"
                :aria-pressed="q.quotaKey in quotas"
                :disabled="locked"
                :title="
                    locked
                        ? msg.compatPicker.lockedTooltip
                        : q.quotaKey in quotas
                          ? msg.quotasEditor.removeTooltip
                          : msg.quotasEditor.addTooltip
                "
                @click="$emit('toggle', q.quotaKey)"
            >
                <span class="bd-quota-tick" aria-hidden="true">
                    <q-icon v-if="q.quotaKey in quotas" name="check" size="11px" />
                    <q-icon v-else name="add" size="11px" />
                </span>
            </button>
            <div class="bd-quota-main">
                <div class="bd-quota-label">{{ quotaLabel(q) }}</div>
                <div class="bd-quota-key">{{ q.quotaKey }}</div>
            </div>
            <div class="bd-quota-valwrap">
                <q-input
                    :model-value="quotas[q.quotaKey] ?? ''"
                    outlined
                    dense
                    type="number"
                    hide-bottom-space
                    class="bd-quota-val"
                    :aria-label="`${quotaLabel(q)} (${quotaUnit(q)})`"
                    :disable="!(q.quotaKey in quotas) || locked"
                    :placeholder="String(0)"
                    @update:model-value="$emit('setValue', q.quotaKey, Number($event) || 0)"
                />
                <span class="bd-quota-unit">{{ quotaUnit(q) }}</span>
            </div>
        </div>
        <div v-if="availableQuotas.length === 0" class="bd-quotas-empty">
            {{ msg.quotasEditor.empty }}
        </div>
    </div>
</template>

<script setup lang="ts">
import type { DiscoveredQuota } from '@saasicat/core';
import type { QuotaMeta } from './catalog-i18n.js';
import { useSaMessages } from '../../../vue/use-super-admin-i18n.js';

// BundleQuotasEditor — toggle + numeric per Quota, against the discovery
// snapshot as a library (after plan simulation). `quotas[key]` is the
// configured amount; if the key is missing, the Quota is not in the bundle.
//
// `quotaRegistry` provides the label/unit resolved in the display locale
// (from the Quota catalog). If an entry is missing, the discovery value applies.

const props = defineProps<{
    availableQuotas: DiscoveredQuota[];
    quotas: Record<string, number>;
    locked?: boolean;
    quotaRegistry?: Record<string, QuotaMeta>;
}>();

const msg = useSaMessages('bundles');

defineEmits<{
    (e: 'toggle', quotaKey: string): void;
    (e: 'setValue', quotaKey: string, value: number): void;
}>();

function quotaLabel(q: DiscoveredQuota): string {
    return props.quotaRegistry?.[q.quotaKey]?.label ?? q.label ?? q.quotaKey;
}

function quotaUnit(q: DiscoveredQuota): string {
    return props.quotaRegistry?.[q.quotaKey]?.unit ?? q.unit;
}
</script>

<style scoped>
.bd-quotas {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
}
.bd-quotas.bd-locked {
    opacity: 0.7;
}
.bd-quota-row {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--sa-space-3);
    padding: var(--sa-space-3) var(--sa-space-3);
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-field);
    transition:
        background 0.12s,
        border-color 0.12s;
}
.bd-quota-row.on {
    background: var(--sa-color-quota-surface);
    border-color: var(--sa-color-quota-border);
}
.bd-quota-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border-strong);
    border-radius: var(--sa-radius-badge);
    cursor: pointer;
    color: var(--sa-color-fg-secondary);
}
.bd-quota-row.on .bd-quota-toggle {
    background: var(--sa-color-accent);
    border-color: var(--sa-color-accent);
    color: var(--sa-color-fg-on-accent);
}
.bd-quota-toggle:disabled {
    cursor: not-allowed;
}
.bd-quota-tick {
    display: inline-flex;
}
.bd-quota-main {
    min-width: 0;
}
.bd-quota-label {
    overflow-wrap: anywhere;
    font-size: var(--sa-text-md);
    font-weight: 600;
    color: var(--sa-color-fg-heading);
}
.bd-quota-key {
    font:
        500 var(--sa-text-xs) 'JetBrains Mono',
        ui-monospace,
        monospace;
    color: var(--sa-color-fg-subtle);
}
.bd-quota-row.on .bd-quota-key {
    color: var(--sa-color-fg-muted);
}
.bd-quota-valwrap {
    display: inline-flex;
    align-items: center;
    gap: var(--sa-space-2);
}
.bd-quota-val {
    width: 11ch;
}
.bd-quota-val :deep(input) {
    text-align: right;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    appearance: textfield;
}
/* The arrows would take the room of two digits. */
.bd-quota-val :deep(input)::-webkit-inner-spin-button {
    appearance: none;
}
.bd-quota-unit {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
    min-width: 32px;
}
.bd-quotas-empty {
    padding: var(--sa-space-4);
    color: var(--sa-color-fg-subtle);
    font-style: italic;
    font-size: var(--sa-text-md);
}
/* A finger's width where the form stands on a phone, and the amount below the
 * name, which would otherwise break inside its words. */
@container version-form (max-width: 519.98px) {
    .bd-quota-row {
        grid-template-columns: var(--sa-touch-target) minmax(0, 1fr);
    }
    .bd-quota-valwrap {
        grid-column: 2;
    }
    .bd-quota-toggle {
        width: var(--sa-touch-target);
        height: var(--sa-touch-target);
    }
    .bd-quota-row :deep(.q-field__control) {
        height: var(--sa-touch-target);
    }
}
</style>
