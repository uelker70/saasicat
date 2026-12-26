<template>
    <AdminField :label="label" :for="controlId" :error="error" :hint="hint">
        <template #default="{ describedBy }">
            <q-input
                ref="control"
                class="entry-field"
                :for="controlId"
                :model-value="modelValue"
                outlined
                dense
                hide-bottom-space
                no-error-icon
                autocomplete="off"
                :type="type"
                :rows="type === 'textarea' ? 2 : undefined"
                :inputmode="inputmode"
                :min="min"
                :placeholder="placeholder"
                :disable="disable"
                :error="error !== null"
                :aria-invalid="error !== null"
                :aria-describedby="describedBy"
                @update:model-value="(value) => emit('update:modelValue', String(value ?? ''))"
                @blur="emit('left')"
            >
                <template v-if="unit" #append>
                    <span class="entry-field__unit">{{ unit }}</span>
                </template>
            </q-input>
        </template>
    </AdminField>
</template>

<script setup lang="ts">
import { ref, useId } from 'vue';
import type { QInput } from 'quasar';

import AdminField from '../../ui/page/AdminField.vue';

// One entry of a version's or an add-on's form: its label, the control, and the
// message that is true of it, which the control points at. A form that finds an
// entry wrong brings the operator to it with `focus()`.

withDefaults(
    defineProps<{
        modelValue: string;
        label: string;
        type?: 'text' | 'date' | 'textarea';
        inputmode?: 'decimal';
        /** The first day a date field offers, `YYYY-MM-DD`. */
        min?: string;
        /** Stands inside the field, behind what is typed. */
        unit?: string;
        placeholder?: string;
        hint?: string;
        error?: string | null;
        disable?: boolean;
    }>(),
    {
        type: 'text',
        inputmode: undefined,
        min: undefined,
        unit: undefined,
        placeholder: undefined,
        hint: undefined,
        error: null,
        disable: false,
    },
);

const emit = defineEmits<{
    (e: 'update:modelValue', value: string): void;
    /** The field was left, so what it says is what the operator means. */
    (e: 'left'): void;
}>();

const controlId = useId();
const control = ref<QInput | null>(null);

defineExpose({ focus: () => control.value?.focus() });
</script>

<style scoped>
.entry-field :deep(input) {
    font-variant-numeric: tabular-nums;
}
.entry-field__unit {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
    white-space: nowrap;
}
/* A finger's width where the form stands on a phone. */
@container version-form (max-width: 519.98px) {
    .entry-field:not(.q-textarea) :deep(.q-field__control),
    .entry-field :deep(.q-field__marginal) {
        height: var(--sa-touch-target);
    }
    .entry-field.q-textarea :deep(.q-field__control) {
        min-height: var(--sa-touch-target);
    }
}
</style>
