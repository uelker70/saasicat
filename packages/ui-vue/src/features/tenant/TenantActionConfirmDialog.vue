<template>
    <AdminDialog
        :model-value="modelValue"
        :title="def?.label ?? msg.actions.confirmTitle"
        size="sm"
        persistent
        @update:model-value="emit('update:modelValue', $event)"
    >
        <template #header-extra>
            <q-icon
                :name="iconForAction"
                size="22px"
                :color="isDangerous ? 'negative' : 'primary'"
                aria-hidden="true"
            />
        </template>
        <div v-if="def">
            <p class="tenant-action-confirm__lead">
                {{ msg.actions.leadAction }} <strong>{{ def.label }}</strong>
                {{ msg.actions.leadForTenant }}
                <strong>{{ row?.name ?? row?.slug ?? '–' }}</strong
                >.
            </p>

            <!-- typed-slug / typed-production: slug confirmation as a safety
                     gate against accidentally clicking destructive actions. -->
            <template v-if="needsTypedSlug">
                <p class="tenant-action-confirm__hint">
                    {{ msg.actions.typedSlugHint }}
                    <code>{{ row?.slug }}</code
                    >:
                </p>
                <q-input
                    v-model="slugInput"
                    outlined
                    dense
                    autofocus
                    :error="slugError"
                    :error-message="slugErrorMessage"
                    :placeholder="row?.slug"
                />
            </template>

            <!-- confirmType='date': ISO date, passed through to the handler
                     via `extras.until` (e.g. pilots.extend). -->
            <template v-if="needsDate">
                <q-input
                    v-model="dateInput"
                    outlined
                    dense
                    type="date"
                    class="q-mt-md"
                    :min="dateMin"
                    :label="dateLabel"
                    :error="dateError"
                    :error-message="dateError ? msg.actions.dateFutureError : undefined"
                />
            </template>

            <AdminBanner v-if="deletionNotice" tone="warning" class="q-mt-md">
                {{ deletionNotice }}
            </AdminBanner>

            <!-- Reason is always required — the platform backends demand it
                     as MinLength(5) for AuditLog. Apps can switch it off via
                     `reasonRequired: false`, but the default is required. -->
            <q-input
                v-if="reasonRequired"
                v-model="reasonInput"
                outlined
                dense
                type="textarea"
                autogrow
                class="q-mt-md"
                :autofocus="!needsTypedSlug && !needsDate"
                :label="msg.actions.reasonLabel"
                :error="reasonError"
                :error-message="reasonError ? msg.actions.reasonError : undefined"
            />
        </div>

        <template #footer>
            <div class="sa-dialog__actions">
                <q-btn flat :label="common.cancel" @click="onCancel" />
                <q-btn
                    unelevated
                    :color="isDangerous ? 'negative' : 'primary'"
                    :label="def?.label ?? common.confirm"
                    :disable="!canSubmit"
                    :loading="readingDeletion"
                    @click="onConfirm"
                />
            </div>
        </template>
    </AdminDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import AdminDialog from '../../ui/overlay/AdminDialog.vue';
import type { TenantActionDef, TenantDto } from '@saasicat/core';
import { deletionHoldReleasedBy } from '../../client/deletion-hold-release.js';
import { formatMessage } from '../../client/i18n/format.js';
import type { DeletionHoldRelease } from '../../vue/use-deletion-hold-release.js';
import { useInstallationDays } from '../../vue/use-installation-days.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';

// Platform-standard confirm dialog for tenant actions. Covers both confirm
// paths from the manifest in a single UI:
//   - 'simple': reason required only (or reasonRequired=false)
//   - 'typed-slug' / 'typed-production': additionally slug confirmation
//
// Apps don't need to handle the Quasar prompts themselves and can use the
// dialog directly as the `confirm` provider in
// `useTenantActionFlow({ confirm })`.

const props = withDefaults(
    defineProps<{
        modelValue: boolean;
        def: TenantActionDef | null;
        row: (TenantDto & Record<string, unknown>) | null;
        /**
         * What the dialog reads before an action that takes away what holds
         * the tenant's deletion (`SC-ADM-071`).
         */
        release: DeletionHoldRelease;
        /**
         * Reason required? Defaults to `true`, because platform backends
         * enforce the reason as MinLength(5) for AuditLog. Apps with actions
         * that don't need a reason (e.g. read/export actions) can set
         * `false`.
         */
        reasonRequired?: boolean;
    }>(),
    { reasonRequired: true },
);

const emit = defineEmits<{
    (e: 'update:modelValue', value: boolean): void;
    (e: 'submit', payload: { reason: string | null; extras?: Record<string, unknown> }): void;
    (e: 'cancel'): void;
}>();

const msg = useSaMessages('tenants');
const common = useSaMessages('common');
const days = useInstallationDays();

const slugInput = ref('');
const reasonInput = ref('');
const dateInput = ref('');
const slugError = ref(false);
const reasonError = ref(false);
const dateError = ref(false);

const slugErrorMessage = computed(() =>
    slugError.value
        ? formatMessage(msg.value.actions.slugMismatch, { slug: props.row?.slug ?? '' })
        : undefined,
);

watch(
    () => props.modelValue,
    (open) => {
        if (open) {
            slugInput.value = '';
            reasonInput.value = '';
            dateInput.value = '';
            slugError.value = false;
            reasonError.value = false;
            dateError.value = false;
        }
    },
);

// The tenant and the hold the open dialog takes away, where its action takes
// one: `null` for every other action, and nothing is read for it.
const releases = computed(() => {
    const released = deletionHoldReleasedBy(props.def?.actionKey ?? '');
    const slug = props.row?.slug;
    return props.modelValue && released && slug ? { slug, released } : null;
});
const deletionNotice = ref<string | null>(null);
const readingDeletion = ref(false);

watch(
    releases,
    async (asked, _before, onCleanup) => {
        let wanted = true;
        onCleanup(() => {
            wanted = false;
        });
        deletionNotice.value = null;
        readingDeletion.value = asked !== null;
        if (!asked) return;
        const notice = await props.release.read(asked.slug, asked.released);
        // The dialog was closed or put for another tenant meanwhile.
        if (!wanted) return;
        deletionNotice.value = notice?.sentence ?? null;
        readingDeletion.value = false;
    },
    { immediate: true },
);

const needsTypedSlug = computed(
    () => props.def?.confirmType === 'typed-slug' || props.def?.confirmType === 'typed-production',
);
const needsDate = computed(() => props.def?.confirmType === 'date');

const dateMin = computed(() => days.today());
const dateLabel = computed(() => {
    const key = props.def?.actionKey ?? '';
    if (key.endsWith('.extend')) return msg.value.actions.extendUntilLabel;
    return common.value.date;
});

const isDangerous = computed(() => {
    const key = props.def?.actionKey ?? '';
    return key.endsWith('.suspend') || key.endsWith('.revoke') || key.endsWith('.cancel');
});

const iconForAction = computed(() => {
    const key = props.def?.actionKey ?? '';
    if (key.endsWith('.suspend')) return 'block';
    if (key.endsWith('.reactivate')) return 'play_arrow';
    if (key.endsWith('.revoke')) return 'cancel';
    return 'check';
});

const canSubmit = computed(() => {
    if (readingDeletion.value) return false;
    if (needsTypedSlug.value && slugInput.value.trim() !== (props.row?.slug ?? '')) {
        return false;
    }
    if (props.reasonRequired && reasonInput.value.trim().length < 5) {
        return false;
    }
    if (needsDate.value && !isFutureIsoDate(dateInput.value)) {
        return false;
    }
    return true;
});

function isFutureIsoDate(iso: string): boolean {
    if (!iso) return false;
    const parsed = new Date(iso);
    if (Number.isNaN(parsed.getTime())) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return parsed.getTime() >= today.getTime();
}

function onConfirm(): void {
    slugError.value = needsTypedSlug.value && slugInput.value.trim() !== (props.row?.slug ?? '');
    reasonError.value = props.reasonRequired && reasonInput.value.trim().length < 5;
    dateError.value = needsDate.value && !isFutureIsoDate(dateInput.value);
    if (readingDeletion.value) return;
    if (slugError.value || reasonError.value || dateError.value) return;
    const payload: { reason: string | null; extras?: Record<string, unknown> } = {
        reason: reasonInput.value.trim() || null,
    };
    if (needsDate.value) {
        // Normalize the ISO date to the UTC day boundary — the backend gets a
        // sub-day-precise date, while the UI has only day resolution.
        payload.extras = { until: new Date(dateInput.value).toISOString() };
    }
    emit('submit', payload);
}

function onCancel(): void {
    emit('cancel');
    emit('update:modelValue', false);
}
</script>

<style scoped>
.tenant-action-confirm__lead {
    margin: 0 0 var(--sa-space-4);
    color: var(--sa-color-fg-secondary);
    line-height: 1.5;
}
.tenant-action-confirm__hint {
    margin: 0 0 var(--sa-space-3);
    color: var(--sa-color-fg-secondary);
    font-size: var(--sa-text-md);
}
.tenant-action-confirm__hint code {
    background: var(--sa-color-border-soft);
    padding: var(--sa-space-0) var(--sa-space-2);
    border-radius: var(--sa-radius-badge);
    font-family: ui-monospace, SFMono-Regular, monospace;
    font-size: var(--sa-text-md);
}
</style>
