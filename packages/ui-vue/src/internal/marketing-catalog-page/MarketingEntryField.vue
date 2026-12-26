<template>
    <div>
        <q-input
            :model-value="fields.textOf(row, field)"
            outlined
            dense
            hide-bottom-space
            no-error-icon
            autocomplete="off"
            :type="type"
            :rows="type === 'textarea' ? 2 : undefined"
            :placeholder="placeholder"
            :disable="disable"
            :error="reason !== null"
            :aria-label="label"
            :aria-invalid="reason !== null"
            :aria-describedby="reason === null ? undefined : reasonId"
            @update:model-value="(value) => fields.type(row, field, String(value ?? ''))"
            @blur="fields.commit(row, field)"
            @keydown.enter="onEnter"
        />
        <p v-if="reason !== null" :id="reasonId" class="sa-marketing-field-reason" role="alert">
            {{ reason }}
        </p>
    </div>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';

import type { MarketingField, MarketingFieldEdits, MarketingRow } from './types.js';

// A field of the pricing page that saves itself when it is left or ENTER is
// pressed. It is never disabled while something is being saved: that would take
// the focus from under somebody typing.

const props = withDefaults(
    defineProps<{
        row: MarketingRow;
        field: MarketingField;
        fields: MarketingFieldEdits;
        /** Its name for whoever does not see the heading over it. */
        label: string;
        type?: 'text' | 'textarea' | 'number';
        placeholder?: string;
        disable?: boolean;
    }>(),
    { type: 'text', placeholder: undefined, disable: false },
);

const reasonId = useId();
const reason = computed(() => props.fields.errorOf(props.row, props.field));

function onEnter(event: KeyboardEvent): void {
    // In a text of several lines ENTER starts the next one, and while a
    // character is being composed it only picks it.
    if (props.type === 'textarea' || event.isComposing) return;
    props.fields.commit(props.row, props.field);
}
</script>

<style scoped>
.sa-marketing-field-reason {
    margin: var(--sa-space-1) 0 0;
    font-size: var(--sa-text-sm);
    color: var(--sa-color-negative-fg);
}
</style>
