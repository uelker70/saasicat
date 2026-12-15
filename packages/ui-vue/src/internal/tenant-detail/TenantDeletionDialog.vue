<template>
    <AdminConfirmDialog
        :model-value="flow.shown.value"
        :title="words.title[flow.kind.value]"
        size="md"
        tone="danger"
        :confirm-label="words.submit"
        :confirm="flow.complete.value ? flow.confirm : null"
        :require-typed="requireTyped"
        @update:model-value="(open: boolean) => !open && flow.close()"
        @hide="emit('hidden')"
    >
        <div class="sa-tenant-delete">
            <p v-if="flow.preview.pending.value" class="sa-tenant-delete__loading" role="status">
                {{ common.loading }}
            </p>
            <AdminErrorBanner
                :error="flow.preview.error.value"
                :title="words.loadFailed"
                :retry="flow.again"
            />
            <AdminErrorBanner :error="refusal" :title="words.refused" :retry="flow.again" />
            <template v-if="allowed">
                <TenantDeletionFacts :preview="allowed" />
                <AdminField :label="words.category" required>
                    <q-option-group
                        :model-value="flow.category.value"
                        :options="categories"
                        type="radio"
                        :aria-label="words.category"
                        aria-required="true"
                        @update:model-value="
                            (category: OperatorDeletionCategory) => flow.enter({ category })
                        "
                    />
                </AdminField>
                <AdminField
                    :label="words.reason"
                    :hint="words.reasonHint"
                    :error="reasonProblem"
                    :for="reasonId"
                    required
                >
                    <template #default="{ describedBy }">
                        <q-input
                            :model-value="flow.draft.reason"
                            outlined
                            dense
                            type="textarea"
                            autogrow
                            counter
                            :for="reasonId"
                            :aria-describedby="describedBy"
                            :aria-invalid="reasonProblem !== null"
                            aria-required="true"
                            @update:model-value="
                                (reason: string | number | null) =>
                                    flow.enter({ reason: String(reason ?? '') })
                            "
                        >
                            <template #counter>{{ reasonLength }}</template>
                        </q-input>
                    </template>
                </AdminField>
            </template>
        </div>
    </AdminConfirmDialog>
</template>

<script setup lang="ts">
import { computed, useId } from 'vue';
import {
    OPERATOR_DELETION_REASON_MAX_LENGTH,
    operatorReasonLength,
    type OperatorDeletionCategory,
} from '@saasicat/core';

import { formatMessage } from '../../client/i18n/format.js';
import {
    operatorReasonProblem,
    tenantDeletionRefusalError,
} from '../../client/tenant-deletion-by-operator.js';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import AdminConfirmDialog from '../../ui/overlay/AdminConfirmDialog.vue';
import AdminField from '../../ui/page/AdminField.vue';
import { useAdminErrorText, useSaMessages } from '../../vue/use-super-admin-i18n.js';
import type { TenantDeletionByOperator } from '../../vue/use-tenant-deletion-by-operator.js';
import TenantDeletionFacts from './TenantDeletionFacts.vue';

// The operator deletes the tenant on the page with their own hand
// (`SC-ADM-020`, `SC-ADM-061`), before its day or past it where only the
// platform holds it: one dialog for both, since what holds is the preview's to
// say. It shows what would happen first and asks afterwards; where the server
// refuses, its sentence stands in place of the questions, and reading the
// preview again brings them back with what was entered.
//
// The reason has no `maxlength`: a browser counts and cuts in other units than
// the record keeps it in, so a longer one is said instead of cut.
const props = defineProps<{ flow: TenantDeletionByOperator }>();

const emit = defineEmits<{
    /** The dialog has gone, its closing transition included. */
    (e: 'hidden'): void;
}>();

const tenants = useSaMessages('tenants');
const common = useSaMessages('common');
const errorText = useAdminErrorText();
const reasonId = useId();

const words = computed(() => tenants.value.detail.deletion.byOperator);

const allowed = computed(() => {
    const preview = props.flow.preview.data.value;
    return preview && preview.refusal === null ? preview : null;
});
const refusal = computed(() => {
    const refused = props.flow.preview.data.value?.refusal;
    return refused ? tenantDeletionRefusalError(refused) : null;
});

const requireTyped = computed(() => {
    if (!allowed.value) return undefined;
    const { name } = allowed.value.tenant;
    return { label: formatMessage(words.value.typedName, { name }), expected: name };
});

const categories = computed(() =>
    (allowed.value?.categories ?? []).map((category) => ({
        value: category,
        label: words.value.categories[category],
    })),
);

const reasonProblem = computed(() => {
    const problem = operatorReasonProblem(props.flow.draft.reason);
    return problem && errorText(problem);
});
const reasonLength = computed(() =>
    formatMessage(words.value.reasonLength, {
        count: operatorReasonLength(props.flow.draft.reason),
        max: OPERATOR_DELETION_REASON_MAX_LENGTH,
    }),
);
</script>

<style scoped>
.sa-tenant-delete {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: var(--sa-space-4);
}
.sa-tenant-delete__loading {
    margin: 0;
    color: var(--sa-color-fg-muted);
}
</style>
