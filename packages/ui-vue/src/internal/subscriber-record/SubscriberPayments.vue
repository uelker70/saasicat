<template>
    <AdminSection :title="msg.payments.title" :subtitle="msg.payments.subtitle" class="q-mb-md">
        <AdminErrorBanner :error="error" :title="msg.payments.loadFailed" :retry="retry" />
        <template v-if="!error">
            <div class="text-subtitle2 q-mb-xs">{{ msg.payments.invoicesTitle }}</div>
            <AdminTable
                :rows="invoiceRows"
                :columns="invoiceColumns"
                row-key="id"
                :loading="pending"
                :empty-text="msg.payments.invoicesEmpty"
                storage-key="subscriber-invoices"
            >
                <!-- The column's own alignment comes with `props`. -->
                <template #body-cell-number="cell">
                    <q-td :props="cell">
                        {{ cell.row.number }}
                        <AdminStatusPill
                            v-if="cell.row.testOperation"
                            :label="common.testOperation"
                            :tone="TEST_OPERATION_TONE"
                            size="sm"
                        />
                    </q-td>
                </template>
                <template #body-cell-payment="cell">
                    <q-td :props="cell">
                        {{ cell.row.payment }}
                        <ul
                            v-if="cell.row.entries.length > 0"
                            class="sa-subscriber-payments__entries text-caption"
                            :aria-label="
                                formatMessage(msg.payments.writeOffEntries, {
                                    number: cell.row.number,
                                })
                            "
                        >
                            <li v-for="(entry, index) in cell.row.entries" :key="index">
                                {{ entry }}
                            </li>
                        </ul>
                    </q-td>
                </template>
                <template
                    v-if="documents || cancellation.available.value || writeOff.available.value"
                    #row-actions="{ row }"
                >
                    <q-btn
                        v-if="documents && row.documentArchived"
                        flat
                        dense
                        no-caps
                        :label="msg.payments.download"
                        :aria-label="row.downloadLabel"
                        :loading="documents.downloading.value === row.id"
                        :disable="documents.downloading.value !== null"
                        @click="documents.download(row.id)"
                    />
                    <q-btn
                        v-if="row.cancellable"
                        flat
                        dense
                        no-caps
                        :label="msg.payments.cancel"
                        :aria-label="
                            formatMessage(msg.payments.cancelInvoice, { number: row.number })
                        "
                        @click="cancellation.open(row.invoice)"
                    />
                    <q-btn
                        v-if="row.writeOffable"
                        flat
                        dense
                        no-caps
                        :label="msg.payments.writeOff"
                        :aria-label="
                            formatMessage(msg.payments.writeOffInvoice, { number: row.number })
                        "
                        @click="writeOff.open(row.invoice)"
                    />
                </template>
            </AdminTable>
            <div class="text-subtitle2 q-mt-md q-mb-xs">{{ msg.payments.casesTitle }}</div>
            <AdminTable
                :rows="caseRows"
                :columns="caseColumns"
                row-key="id"
                :loading="pending"
                :empty-text="msg.payments.casesEmpty"
                storage-key="subscriber-cases"
            />
        </template>
        <InvoiceCancellationDialog :flow="cancellation" :record="record" />
        <InvoiceWriteOffDialog :flow="writeOff" />
    </AdminSection>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { QTableColumn } from 'quasar';
import type { AdminSubscriberPayments, AdminSubscriberDetails } from '@saasicat/core';

import { formatCurrency } from '../../client/i18n/currency.js';
import { formatMessage } from '../../client/i18n/format.js';
import {
    invoiceDownloadLabelOf,
    invoicePaymentOf,
    invoiceStandingOf,
} from '../../client/invoice-standing.js';
import AdminStatusPill from '../../ui/data/AdminStatusPill.vue';
import AdminTable from '../../ui/data/AdminTable.vue';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import AdminSection from '../../ui/page/AdminSection.vue';
import { TEST_OPERATION_TONE } from '../../vue/status.js';
import type { FileDownload } from '../../vue/use-file-download.js';
import { writeOffEntriesOf } from '../../client/invoice-write-off.js';
import type { InvoiceCancellationFlow } from '../../vue/use-invoice-cancellation.js';
import type { InvoiceWriteOffFlow } from '../../vue/use-invoice-write-off.js';
import { useInstallationDays } from '../../vue/use-installation-days.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';
import InvoiceCancellationDialog from './InvoiceCancellationDialog.vue';
import InvoiceWriteOffDialog from './InvoiceWriteOffDialog.vue';

// The tenant's invoices, the latest first, each with what it still owes after
// every payment, reversal and give-back, what it stands in relation to — a
// cancellation invoice, a replacement, an invoice cancelled and replaced — and
// where its payment stands, with each entry that wrote part of it off or took
// that back; and its cases still open to reconcile: what the gateway reported
// and no credit matched. An invoice that stands is cancelled here, and what
// one still owes is written off once its subscriber has no live tenant; a
// case is closed on the reconciliation page, with a note. Every
// invoice's archived document is downloaded beside it, where the platform
// serves it. One issued in a test operation says so beside its number and in
// its download's name (`SC-UI-029`).
const props = defineProps<{
    payments: AdminSubscriberPayments | null;
    pending: boolean;
    error: unknown | null;
    retry: () => void | Promise<void>;
    /** The page's own way of writing a calendar day, so one page shows one. */
    formatDate: (value: string | null | undefined) => string;
    /** Cancelling an invoice, as the page's composable runs it. */
    cancellation: InvoiceCancellationFlow;
    /** Writing off what an invoice still owes, as the page's composable runs it. */
    writeOff: InvoiceWriteOffFlow;
    /**
     * The download of an invoice's archived document; `null` where the
     * platform does not serve it (`invoices.read`).
     */
    documents: FileDownload | null;
    /** The subscriber's record, whose values a cancellation's corrections offer. */
    record: AdminSubscriberDetails | null;
}>();

const msg = useSaMessages('subscribers');
const common = useSaMessages('common');
const days = useInstallationDays();
const kinds = useSaMessages('reconciliation');
const { locale } = useSuperAdminI18n();

const invoiceRows = computed(() =>
    (props.payments?.invoices ?? []).map((invoice) => {
        const write = {
            day: props.formatDate,
            money: (amount: number) => formatCurrency(amount, locale.value, invoice.currency),
        };
        return {
            id: invoice.id,
            number: invoice.number,
            issued: props.formatDate(days.ofMoment(invoice.issuedAt)),
            due: props.formatDate(invoice.dueDate),
            total: formatCurrency(invoice.totalGross, locale.value, invoice.currency),
            owed: formatCurrency(invoice.owed, locale.value, invoice.currency),
            standing: invoiceStandingOf(invoice, msg.value.payments),
            payment: invoicePaymentOf(invoice, msg.value.payments, write),
            entries: writeOffEntriesOf(invoice, msg.value.payments, write),
            cancellable: props.cancellation.canCancel(invoice),
            writeOffable: props.writeOff.canWriteOff(invoice),
            testOperation: invoice.testOperation,
            documentArchived: invoice.documentArchived,
            downloadLabel: invoiceDownloadLabelOf(invoice, msg.value.payments),
            invoice,
        };
    }),
);

const caseRows = computed(() =>
    (props.payments?.openCases ?? []).map((each) => ({
        id: each.id,
        recorded: props.formatDate(days.ofMoment(each.recordedAt)),
        kind: kinds.value.kinds[each.kind],
        reference: each.reference,
        amount: formatCurrency(each.amount, locale.value, each.currency),
    })),
);

const invoiceColumns = computed<QTableColumn[]>(() => {
    const m = msg.value.payments;
    return [
        { name: 'number', label: m.columnNumber, field: 'number', align: 'left' },
        { name: 'standing', label: m.columnStanding, field: 'standing', align: 'left' },
        { name: 'issued', label: m.columnIssued, field: 'issued', align: 'left' },
        { name: 'due', label: m.columnDue, field: 'due', align: 'left' },
        { name: 'total', label: m.columnTotal, field: 'total', align: 'right' },
        { name: 'owed', label: m.columnOwed, field: 'owed', align: 'right' },
        { name: 'payment', label: m.columnPayment, field: 'payment', align: 'left' },
    ];
});

const caseColumns = computed<QTableColumn[]>(() => {
    const c = kinds.value.columns;
    return [
        { name: 'recorded', label: c.recordedAt, field: 'recorded', align: 'left' },
        { name: 'kind', label: c.kind, field: 'kind', align: 'left' },
        { name: 'reference', label: c.reference, field: 'reference', align: 'left' },
        { name: 'amount', label: c.amount, field: 'amount', align: 'right' },
    ];
});
</script>

<style scoped>
.sa-subscriber-payments__entries {
    margin: var(--sa-space-1) 0 0;
    padding-left: var(--sa-space-4);
}
</style>
