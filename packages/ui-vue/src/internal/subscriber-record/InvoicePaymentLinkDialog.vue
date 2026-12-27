<template>
    <AdminConfirmDialog
        :model-value="invoice !== null"
        :title="formatMessage(dialog.title, { number: invoice?.number ?? '' })"
        :message="dialog.intro"
        size="md"
        :confirm-label="flow.notSent.value ? dialog.again : dialog.submit"
        :confirm="flow.send"
        @update:model-value="(open: boolean) => !open && flow.close()"
        @hide="emit('hidden')"
    >
        <AdminErrorBanner
            :error="flow.readError.value"
            :title="msg.record.readAgainFailed"
            :retry="flow.readAgain"
            class="q-mb-md"
        />
        <dl v-if="invoice" class="sa-figure-list">
            <dt>{{ dialog.amount }}</dt>
            <dd>{{ formatMessage(dialog.amountText, { amount: owed }) }}</dd>
            <dt>{{ dialog.to }}</dt>
            <dd>{{ paymentLinkRecipientOf(invoice, invoiceEmail, dialog) }}</dd>
            <dt>{{ dialog.valid }}</dt>
            <dd>{{ formatMessage(dialog.validText, { days: PAYMENT_LINK_USABLE_DAYS }) }}</dd>
            <dt>{{ dialog.who }}</dt>
            <dd>{{ dialog.whoText }}</dd>
            <dt>{{ dialog.writeOff }}</dt>
            <dd>{{ dialog.writeOffText }}</dd>
        </dl>
        <AdminBanner v-if="flow.notSent.value" tone="warning" dense class="q-mt-md">
            {{ dialog.notSent }}
        </AdminBanner>
    </AdminConfirmDialog>
</template>

<script setup lang="ts">
// Sending the former customer a payment link: what is asked for, whom the mail
// goes to, how long the link is valid, who can pay by it, and what it keeps the
// operator from doing meanwhile. The flow is the page's composable; this draws
// it, and says beside the server's sentence that nothing sends a link again
// whose mail did not go out.

import { computed } from 'vue';
import { PAYMENT_LINK_USABLE_DAYS } from '@saasicat/core';

import { NO_AMOUNT, formatCurrency } from '../../client/i18n/currency.js';
import { formatMessage } from '../../client/i18n/format.js';
import { paymentLinkRecipientOf } from '../../client/invoice-payment-link.js';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import AdminConfirmDialog from '../../ui/overlay/AdminConfirmDialog.vue';
import type { InvoicePaymentLinkFlow } from '../../vue/use-invoice-payment-link.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';

const props = defineProps<{
    flow: InvoicePaymentLinkFlow;
    /** The invoice email on the subscriber's record; `null` where it holds none. */
    invoiceEmail: string | null;
}>();

/** The dialog is gone from the screen, and with it what it had focused. */
const emit = defineEmits<{ (e: 'hidden'): void }>();

const msg = useSaMessages('subscribers');
const { locale } = useSuperAdminI18n();
const dialog = computed(() => msg.value.payments.paymentLinkDialog);
const invoice = computed(() => props.flow.target.value);
const owed = computed(() =>
    invoice.value
        ? formatCurrency(invoice.value.owed, locale.value, invoice.value.currency)
        : NO_AMOUNT,
);
</script>
