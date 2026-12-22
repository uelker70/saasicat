<template>
    <AdminFormDialog
        :model-value="invoice !== null"
        :title="formatMessage(texts.writeOffInvoice, { number: invoice?.number ?? '' })"
        :subtitle="dialog.subtitle"
        :submit-label="dialog.submit"
        :submit-disabled="!flow.confirmable.value || !isWriteOffAskable(draft)"
        :submit="() => flow.writeOff(draft)"
        @update:model-value="(open: boolean) => !open && flow.close()"
        @hide="emit('hidden')"
    >
        <AdminErrorBanner
            :error="flow.readError.value"
            :title="msg.record.readAgainFailed"
            :retry="flow.readAgain"
            class="q-mb-md"
        />
        <AdminBanner v-if="isLeftWithNothing" tone="warning" dense class="q-mb-md">
            {{ dialog.notNow }}
        </AdminBanner>
        <dl class="sa-figure-list">
            <dt>{{ dialog.amount }}</dt>
            <dd>{{ flow.money(Math.max(flow.shownOwed.value ?? 0, 0)) }}</dd>
            <dt>{{ dialog.after }}</dt>
            <dd>{{ dialog.afterText }}</dd>
            <template v-if="flow.openCredit.value > 0">
                <dt>{{ dialog.openCredit }}</dt>
                <dd>
                    {{
                        formatMessage(dialog.openCreditText, {
                            amount: flow.money(flow.openCredit.value),
                        })
                    }}
                </dd>
            </template>
        </dl>
        <p class="text-caption q-my-md">{{ dialog.wrongInvoice }}</p>
        <AdminField :label="dialog.reason" :hint="dialog.reasonHint" required>
            <template #default="{ describedBy }">
                <q-input
                    v-model="draft.reason"
                    outlined
                    dense
                    autofocus
                    counter
                    :maxlength="INVOICE_WRITE_OFF_REASON_MAX_LENGTH"
                    :aria-describedby="describedBy"
                />
            </template>
        </AdminField>
    </AdminFormDialog>
</template>

<script setup lang="ts">
// Writing off what an invoice still owes: the amount it is confirmed against,
// what holds afterwards, the credit the subscriber still holds open, and the
// reason, which the second factor confirms; or, once a refusal left nothing to
// confirm, that the invoice cannot be written off now. The flow is the page's
// composable; this draws it and holds the reason until the dialog opens on
// another invoice.

import { computed, reactive, watch } from 'vue';
import { INVOICE_WRITE_OFF_REASON_MAX_LENGTH } from '@saasicat/core';

import { formatMessage } from '../../client/i18n/format.js';
import { emptyWriteOffDraft, isWriteOffAskable } from '../../client/invoice-write-off.js';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import AdminFormDialog from '../../ui/overlay/AdminFormDialog.vue';
import AdminField from '../../ui/page/AdminField.vue';
import type { InvoiceWriteOffFlow } from '../../vue/use-invoice-write-off.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';

const props = defineProps<{ flow: InvoiceWriteOffFlow }>();

/** The dialog is gone from the screen, and with it what it had focused. */
const emit = defineEmits<{ (e: 'hidden'): void }>();

const msg = useSaMessages('subscribers');
const texts = computed(() => msg.value.payments);
const dialog = computed(() => msg.value.payments.writeOffDialog);
const invoice = computed(() => props.flow.target.value);
// Not while the dialog closes, when nothing is shown to confirm either.
const isLeftWithNothing = computed(() => invoice.value !== null && !props.flow.confirmable.value);

const draft = reactive(emptyWriteOffDraft());
watch(
    () => props.flow.target.value?.id,
    () => Object.assign(draft, emptyWriteOffDraft()),
);
</script>
