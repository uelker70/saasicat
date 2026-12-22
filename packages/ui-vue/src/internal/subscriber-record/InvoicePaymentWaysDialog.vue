<template>
    <AdminDialog
        :model-value="invoice !== null"
        :title="formatMessage(msg.payments.paymentWaysTitle, { number: invoice?.number ?? '' })"
        :subtitle="msg.payments.paymentWaysSubtitle"
        size="md"
        @update:model-value="(open: boolean) => !open && emit('close')"
    >
        <InvoicePaymentWays v-if="invoice" :number="invoice.number" :ways="invoice.ways" />
        <template #footer>
            <div class="sa-dialog__actions">
                <q-btn flat no-caps :label="common.close" @click="emit('close')" />
            </div>
        </template>
    </AdminDialog>
</template>

<script setup lang="ts">
// Every payment link and payment page of one invoice, for an invoice whose row
// lists only the latest of them.

import { formatMessage } from '../../client/i18n/format.js';
import type { PaymentWays } from '../../client/invoice-payment-link.js';
import AdminDialog from '../../ui/overlay/AdminDialog.vue';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';
import InvoicePaymentWays from './InvoicePaymentWays.vue';

defineProps<{
    /** The invoice shown; `null` while the dialog is closed. */
    invoice: { number: string; ways: PaymentWays } | null;
}>();

const emit = defineEmits<{ (e: 'close'): void }>();

const msg = useSaMessages('subscribers');
const common = useSaMessages('common');
</script>
