<template>
    <AdminDialog
        :model-value="modelValue"
        :title="title"
        :size="size"
        persistent
        @update:model-value="onDialogModel"
    >
        <p v-if="message" class="sa-dialog__message">{{ message }}</p>
        <slot />
        <AdminField
            v-if="requireTyped"
            class="sa-dialog__typed"
            :label="requireTyped.label"
            :hint="common.typedHint"
            :for="typedId"
            required
        >
            <template #default="{ describedBy }">
                <q-input
                    v-model="typed"
                    outlined
                    dense
                    autocomplete="off"
                    :for="typedId"
                    :autofocus="!$slots.default"
                    :aria-describedby="describedBy"
                    aria-required="true"
                    :disable="action.pending.value"
                />
            </template>
        </AdminField>
        <template #footer>
            <AdminErrorBanner :error="action.error.value" />
            <div class="sa-dialog__actions">
                <q-btn
                    flat
                    no-caps
                    :label="cancelLabel ?? common.cancel"
                    :disable="action.pending.value"
                    @click="close"
                />
                <q-btn
                    unelevated
                    no-caps
                    :color="tone === 'danger' ? 'negative' : 'primary'"
                    :label="confirmLabel ?? common.confirm"
                    :loading="action.pending.value"
                    :disable="!mayConfirm"
                    @click="onConfirm"
                />
            </div>
        </template>
    </AdminDialog>
</template>

<script setup lang="ts">
import { computed, ref, useId, watch } from 'vue';
import { typedNameMatches } from '@saasicat/core';

import AdminDialog from './AdminDialog.vue';
import AdminErrorBanner from '../feedback/AdminErrorBanner.vue';
import AdminField from '../page/AdminField.vue';
import { useAsyncAction } from '../../vue/use-async-action.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';

// The dialog for an action the operator has to agree to. Distinct from the
// confirm PORT next to it: the port answers a yes/no question raised from
// script, this component is a dialog a page renders — which is what you need
// when the question carries markup, a typed confirmation, or a body that is not
// one sentence.
//
// `requireTyped` is the escalation for the irreversible ones. Rule 6.4 says a
// destructive dialog names what will happen instead of asking "are you sure";
// asking for the subject's name in writing is that rule taken one step further,
// for the cases where a mis-click costs a tenant.
//
// What the slot holds comes before the typed field and is there to be read
// first: focus then stays at the dialog instead of jumping past it.
const props = withDefaults(
    defineProps<{
        modelValue: boolean;
        title: string;
        message?: string;
        size?: 'sm' | 'md' | 'lg';
        tone?: 'neutral' | 'warning' | 'danger';
        confirmLabel?: string;
        cancelLabel?: string;
        /**
         * Demands the operator types `expected` before confirming is possible,
         * compared as the server compares a name (`typedNameMatches`). Where
         * `expected` becomes another, it has to be typed anew.
         */
        requireTyped?: { label: string; expected: string };
        /**
         * The action, given what was typed. Rejecting keeps the dialog open
         * and shows the reason. Resolving `null` says nothing was done — the
         * operator stepped back from a further step, such as the second factor
         * — and the dialog stays as it was, with no error and nothing
         * announced. `null` in place of the action says nothing can be
         * confirmed now — the body is still loading, refuses, or lacks an
         * answer — and the confirming button waits, disabled.
         */
        confirm: ((typed: string) => Promise<unknown>) | null;
        /** Announced as a toast when `confirm` resolves to anything but `null`. */
        successMessage?: string;
    }>(),
    {
        message: undefined,
        size: 'sm',
        tone: 'neutral',
        confirmLabel: undefined,
        cancelLabel: undefined,
        requireTyped: undefined,
        successMessage: undefined,
    },
);

const emit = defineEmits<{
    (e: 'update:modelValue', value: boolean): void;
    (e: 'confirmed'): void;
}>();

const common = useSaMessages('common');
const typed = ref('');
const typedId = useId();

// A `null` result did nothing, so it announces nothing either.
const action = useAsyncAction(
    async (): Promise<unknown> => (props.confirm ? props.confirm(typed.value) : null),
    {
        notifyOn: props.successMessage ? 'both' : 'error',
        successMessage: (result) => (result === null ? '' : (props.successMessage ?? '')),
    },
);

const typedMatches = computed(
    () => !props.requireTyped || typedNameMatches(typed.value, props.requireTyped.expected),
);
const mayConfirm = computed(() => props.confirm !== null && typedMatches.value);

// Reopening must not inherit the previous answer — otherwise the second delete
// is confirmable before the operator has typed anything.
watch(
    () => props.modelValue,
    (open) => {
        if (open) typed.value = '';
    },
);

// What was typed proves the name it was typed for.
watch(
    () => props.requireTyped?.expected,
    (expected) => {
        if (expected !== undefined && !typedMatches.value) typed.value = '';
    },
);

function close(): void {
    action.reset();
    emit('update:modelValue', false);
}

function onDialogModel(open: boolean): void {
    if (!open) close();
}

async function onConfirm(): Promise<void> {
    if (!mayConfirm.value) return;
    const result = await action.run();
    if (!result.ok || result.value === null) return;
    emit('confirmed');
    close();
}
</script>
