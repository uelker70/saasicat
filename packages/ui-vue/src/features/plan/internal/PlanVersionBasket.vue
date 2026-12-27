<template>
    <section
        class="pve-col pve-basket"
        :class="{ 'pve-basket--dragover': dragOver }"
        @dragover.prevent="$emit('drag-over', $event)"
        @dragleave="$emit('drag-leave', $event)"
        @drop.prevent="$emit('drop')"
    >
        <div class="pve-col-header pve-col-header--basket">
            <div>
                <div class="pve-col-title">{{ title }}</div>
                <div class="pve-col-sub">{{ msg.basket.subtitle }}</div>
            </div>
            <span class="pve-chip pve-chip--changes">{{ changeCountLabel }}</span>
        </div>

        <div class="pve-basket-settings">
            <div class="pve-bs-pair">
                <EntryField
                    ref="validFromControl"
                    type="date"
                    :model-value="form.validFrom ?? ''"
                    :label="msg.basket.validFrom"
                    :min="minValidFrom"
                    :error="validFromError ?? messageAt('validFrom')"
                    @update:model-value="emit('update:validFrom', $event || null)"
                    @left="emit('left', 'validFrom')"
                />
                <EntryField
                    ref="validUntilControl"
                    type="date"
                    :model-value="form.validUntil ?? ''"
                    :label="msg.basket.validUntil"
                    :error="messageAt('validUntil')"
                    @update:model-value="emit('update:validUntil', $event || null)"
                    @left="emit('left', 'validUntil')"
                />
            </div>
            <div class="pve-bs-pair">
                <PriceField
                    ref="monthlyNetControl"
                    :model-value="form.monthlyNet"
                    :label="msg.basket.monthlyPrice"
                    :unit="currency.named(msg.basket.perMonthUnit)"
                    :error="messageAt('monthlyNet')"
                    @update:model-value="emit('update:monthlyNet', $event ?? '')"
                    @left="emit('left', 'monthlyNet')"
                />
                <PriceField
                    ref="yearlyNetControl"
                    :model-value="form.yearlyNet"
                    :label="msg.basket.yearlyPrice"
                    :unit="currency.named(msg.basket.perYearUnit)"
                    :error="messageAt('yearlyNet')"
                    @update:model-value="emit('update:yearlyNet', $event ?? '')"
                    @left="emit('left', 'yearlyNet')"
                />
            </div>
            <EntryField
                ref="changeNoteControl"
                type="textarea"
                :model-value="form.changeNote"
                :label="msg.basket.changeNote"
                :placeholder="
                    published
                        ? msg.basket.changeNotePlaceholderVersion
                        : msg.basket.changeNotePlaceholder
                "
                :error="messageAt('changeNote')"
                @update:model-value="emit('update:changeNote', $event)"
                @left="emit('left', 'changeNote')"
            />
            <q-toggle
                :model-value="form.marketed"
                dense
                :label="msg.basket.inPublicCatalog"
                @update:model-value="emit('update:marketed', $event)"
            />
        </div>

        <div class="pve-basket-group">
            <div class="pve-bg-header">
                <span class="pve-bg-dot pve-bg-dot--quota" />
                <span class="pve-bg-title">{{ msg.sections.quotas }}</span>
                <span class="pve-bg-count">{{ assignedCount(selectedQuotaList.length) }}</span>
            </div>
            <div class="pve-dz">
                <div v-for="row in selectedQuotaList" :key="row.quotaKey" class="pve-sel-row">
                    <span class="pve-sel-dot pve-sel-dot--quota" />
                    <div class="pve-sel-body">
                        <div class="pve-sel-label">{{ row.label }}</div>
                        <div class="pve-sel-sub">{{ row.sub }}</div>
                    </div>
                    <div class="pve-sel-val-edit">
                        <q-input
                            :model-value="form.quotas[row.quotaKey]"
                            outlined
                            dense
                            type="number"
                            :aria-label="row.label"
                            class="pve-sel-val-input"
                            @update:model-value="
                                emit('set-quota-value', row.quotaKey, Number($event) || 0)
                            "
                        />
                        <span class="pve-sel-val-unit">{{ row.unit }}</span>
                    </div>
                    <q-btn
                        class="pve-sel-x"
                        flat
                        dense
                        no-caps
                        :aria-label="msg.basket.removeQuota"
                        @click="$emit('toggle-quota', row.quotaKey, false)"
                    >
                        <q-icon name="close" size="14px" />
                    </q-btn>
                </div>
                <div v-if="selectedQuotaList.length === 0" class="pve-dz-empty">
                    {{ msg.basket.emptyQuotas }}
                </div>
            </div>
        </div>

        <div class="pve-basket-group">
            <div class="pve-bg-header">
                <span class="pve-bg-dot pve-bg-dot--feature" />
                <span class="pve-bg-title">{{ msg.sections.features }}</span>
                <span class="pve-bg-count">{{ assignedCount(form.features.length) }}</span>
            </div>
            <div class="pve-dz">
                <div v-for="key in sortedSelectedFeatures" :key="key" class="pve-sel-row">
                    <span class="pve-sel-dot pve-sel-dot--feature" />
                    <div class="pve-sel-body">
                        <div class="pve-sel-label">{{ featureLabel(key) }}</div>
                        <div class="pve-sel-sub">{{ key }}</div>
                    </div>
                    <q-btn
                        class="pve-sel-x"
                        flat
                        dense
                        no-caps
                        :aria-label="msg.basket.removeFeature"
                        @click="$emit('toggle-feature', key, false)"
                    >
                        <q-icon name="close" size="14px" />
                    </q-btn>
                </div>
                <div v-if="form.features.length === 0" class="pve-dz-empty">
                    {{ msg.basket.emptyFeatures }}
                </div>
            </div>
        </div>

        <div class="pve-basket-group">
            <div class="pve-bg-header">
                <span class="pve-bg-dot pve-bg-dot--bundle" />
                <span class="pve-bg-title">{{ msg.sections.bundles }}</span>
                <span class="pve-bg-count">{{ assignedCount(activeBundles.length) }}</span>
            </div>
            <div class="pve-dz">
                <div v-for="b in activeBundles" :key="b.bundleKey" class="pve-sel-row">
                    <span class="pve-sel-dot pve-sel-dot--bundle" />
                    <div class="pve-sel-body">
                        <div class="pve-sel-label">{{ b.label || b.bundleKey }}</div>
                        <div class="pve-sel-sub">
                            {{ b.bundleKey }} · {{ bundleFeatureCount(b.features.length) }}
                        </div>
                    </div>
                    <q-btn
                        class="pve-sel-x"
                        flat
                        dense
                        no-caps
                        :aria-label="msg.basket.removeBundle"
                        @click="$emit('toggle-bundle', b, false)"
                    >
                        <q-icon name="close" size="14px" />
                    </q-btn>
                </div>
                <div v-if="activeBundles.length === 0" class="pve-dz-empty pve-dz-empty--center">
                    {{ msg.basket.emptyBundles }}
                </div>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { formatMessage } from '../../../client/i18n/format.js';
import { useInstallationCurrency } from '../../../vue/use-installation-currency.js';
import { useSaMessages } from '../../../vue/use-super-admin-i18n.js';
import type { VersionDraftEntries } from '../../../client/version-draft-check.js';
import EntryField from '../../version-draft/EntryField.vue';
import PriceField from '../../version-draft/PriceField.vue';
import type { BundleEntry, DraftForm, SelectedQuotaRow } from './plan-version-editor.types.js';

const props = defineProps<{
    form: DraftForm;
    dragOver: boolean;
    changeCount: number;
    minValidFrom?: string;
    /** Whether the version is published already, and only not on sale yet. */
    published: boolean;
    /** Why the first day does not go with the version before. */
    validFromError: string | null;
    /** What a field says about itself, `null` while there is nothing to say. */
    messageAt: (field: keyof VersionDraftEntries) => string | null;
    selectedQuotaList: SelectedQuotaRow[];
    sortedSelectedFeatures: string[];
    activeBundles: BundleEntry[];
    featureLabel: (key: string) => string;
}>();

const emit = defineEmits<{
    (e: 'update:validFrom', value: string | null): void;
    (e: 'update:validUntil', value: string | null): void;
    (e: 'update:monthlyNet', value: string): void;
    (e: 'update:yearlyNet', value: string): void;
    (e: 'update:marketed', value: boolean): void;
    (e: 'update:changeNote', value: string): void;
    /** The field was left, so what it says is what the operator means. */
    (e: 'left', field: keyof VersionDraftEntries): void;
    (e: 'set-quota-value', key: string, value: number): void;
    (e: 'toggle-quota', key: string, on: boolean): void;
    (e: 'toggle-feature', key: string, on: boolean): void;
    (e: 'toggle-bundle', bundle: BundleEntry, on: boolean): void;
    (e: 'drag-over', event: DragEvent): void;
    (e: 'drag-leave', event: DragEvent): void;
    (e: 'drop'): void;
}>();

const msg = useSaMessages('planEditor');
const currency = useInstallationCurrency();

const title = computed(() =>
    formatMessage(msg.value.basket.title, { version: props.form.version }),
);

const changeCountLabel = computed(() =>
    formatMessage(msg.value.basket.changeCount, { count: props.changeCount }),
);

function assignedCount(count: number): string {
    return formatMessage(msg.value.basket.assignedCount, { count });
}

function bundleFeatureCount(count: number): string {
    return formatMessage(msg.value.basket.bundleFeatureCount, { count });
}

interface Focusable {
    focus: () => void;
}
const validFromControl = ref<Focusable | null>(null);
const validUntilControl = ref<Focusable | null>(null);
const monthlyNetControl = ref<Focusable | null>(null);
const yearlyNetControl = ref<Focusable | null>(null);
const changeNoteControl = ref<Focusable | null>(null);
const controls = {
    validFrom: validFromControl,
    validUntil: validUntilControl,
    monthlyNet: monthlyNetControl,
    yearlyNet: yearlyNetControl,
    changeNote: changeNoteControl,
};

defineExpose({
    /** Brings the operator to a field of the form. */
    focus: (field: keyof VersionDraftEntries) => controls[field].value?.focus(),
});
</script>
