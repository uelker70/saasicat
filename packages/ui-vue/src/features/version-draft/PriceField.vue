<template>
    <EntryField
        ref="field"
        :model-value="text"
        :label="label"
        :unit="unit"
        :hint="hint"
        :error="error"
        :disable="disable"
        inputmode="decimal"
        @update:model-value="onTyped"
        @left="onLeft"
    />
</template>

<script setup lang="ts">
import { ref, watch } from 'vue';

import { isStoredPrice, readPrice, writePrice } from '../../client/price-input.js';
import { useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';
import EntryField from './EntryField.vue';

// The price of a version, typed and shown the way the interface's language
// writes an amount. The value it hands out is the stored form (`"12345.67"`),
// `null` for an empty field — the version has no price rather than a blank one
// — or, while nobody can read it, what was typed, which `problemsOfSaving`
// then names.
//
// The text is only rewritten when the field is left: a group sign appearing
// under the cursor moves it.

const props = withDefaults(
    defineProps<{
        modelValue: string | null;
        label: string;
        unit: string;
        hint?: string;
        error?: string | null;
        disable?: boolean;
    }>(),
    { hint: undefined, error: null, disable: false },
);

const emit = defineEmits<{
    (e: 'update:modelValue', value: string | null): void;
    (e: 'left'): void;
}>();

const { intlLocale } = useSuperAdminI18n();
const field = ref<InstanceType<typeof EntryField> | null>(null);
const text = ref(writePrice(props.modelValue, intlLocale.value));

/** The value a text stands for, in the form this field hands out. */
function valueOf(typed: string): string | null {
    const reading = readPrice(typed, intlLocale.value);
    return reading.readable ? reading.amount : typed;
}

function onTyped(typed: string): void {
    text.value = typed;
    emit('update:modelValue', valueOf(typed));
}

function onLeft(): void {
    text.value = writePrice(props.modelValue, intlLocale.value);
    emit('left');
}

watch(
    () => props.modelValue,
    (value) => {
        // What was typed here comes back as its value; only another value —
        // a reset, a saved version — replaces the text.
        if (value !== valueOf(text.value)) text.value = writePrice(value, intlLocale.value);
    },
);
watch(intlLocale, () => {
    if (isStoredPrice(props.modelValue)) {
        text.value = writePrice(props.modelValue, intlLocale.value);
    }
});

defineExpose({ focus: () => field.value?.focus() });
</script>
