<template>
    <section
        v-if="rows.length > 0"
        class="sa-join-written-off"
        :aria-labelledby="`${uid}-written-off`"
    >
        <h3 :id="`${uid}-written-off`" class="sa-join-written-off__heading">{{ m.heading }}</h3>
        <p>{{ m.intro }}</p>
        <fieldset v-for="row in rows" :key="row.invoiceId" class="sa-join-written-off__invoice">
            <legend class="sa-join-written-off__invoice-line">{{ row.lines.invoice }}</legend>
            <p v-if="row.lines.stillOwed" class="sa-join-written-off__muted">
                {{ row.lines.stillOwed }}
            </p>
            <p v-if="row.lines.keptBefore" class="sa-join-written-off__muted">
                {{ row.lines.keptBefore }}
            </p>
            <q-option-group
                :model-value="row.choice.keep"
                :options="options"
                type="radio"
                inline
                role="radiogroup"
                :aria-label="row.choiceLabel"
                @update:model-value="(keep: boolean) => change(row.index, { keep })"
            />
            <AdminField
                v-if="row.choice.keep"
                :label="m.reason"
                :hint="m.reasonHint"
                :error="row.problem"
                required
            >
                <template #default="{ describedBy }">
                    <q-input
                        :model-value="row.choice.reason"
                        outlined
                        dense
                        counter
                        :maxlength="INVOICE_WRITE_OFF_REASON_MAX_LENGTH"
                        :aria-label="m.reason"
                        :aria-describedby="describedBy"
                        :aria-invalid="row.problem ? 'true' : undefined"
                        @update:model-value="
                            (reason) => change(row.index, { reason: String(reason ?? '') })
                        "
                    />
                </template>
            </AdminField>
        </fieldset>
    </section>
    <section
        v-if="moving.length > 0"
        class="sa-join-written-off"
        :aria-labelledby="`${uid}-moving`"
    >
        <h3 :id="`${uid}-moving`" class="sa-join-written-off__heading">{{ m.moving }}</h3>
        <p>{{ m.movingIntro }}</p>
        <ul class="sa-join-written-off__moving">
            <li v-for="lines in moving" :key="lines.invoice">
                {{ lines.invoice }}
                <span v-if="lines.keptBefore" class="sa-join-written-off__muted">
                    {{ lines.keptBefore }}
                </span>
            </li>
        </ul>
    </section>
</template>

<script setup lang="ts">
// The invoices written off that a join takes back or keeps (`SC-ADM-065`):
// for each of the earlier subscriber, whether it is owed again — the default —
// or stays written off, with a reason the field asks for; and those the
// subscriber joined brings kept written off, named only. The choices are the
// dialog's; this draws them and says each change.

import { computed, useId } from 'vue';
import {
    INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    type AdminSubscriberJoinPreview,
} from '@saasicat/core';

import { formatCurrency } from '../../client/i18n/currency.js';
import { formatDay, formatMessage } from '../../client/i18n/format.js';
import {
    joinKeepProblemOf,
    joinKeepProblemTextOf,
    joinWrittenOffLinesOf,
    type JoinWrittenOffChoice,
    type JoinWrittenOffWriters,
} from '../../client/subscriber-join-written-off.js';
import AdminField from '../../ui/page/AdminField.vue';
import { useInstallationDays } from '../../vue/use-installation-days.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';

const props = defineProps<{
    preview: Pick<AdminSubscriberJoinPreview, 'writtenOff' | 'writtenOffMoving'>;
    choices: JoinWrittenOffChoice[];
}>();

const emit = defineEmits<{ (e: 'update:choices', choices: JoinWrittenOffChoice[]): void }>();

const uid = useId();
const msg = useSaMessages('subscribers');
const m = computed(() => msg.value.join.writtenOff);
const { locale, intlLocale } = useSuperAdminI18n();
const days = useInstallationDays();

const write = computed<JoinWrittenOffWriters>(() => ({
    day: (day) => formatDay(day, intlLocale.value),
    dayOfMoment: (iso) => formatDay(days.ofMoment(iso), intlLocale.value),
    money: (amount, currency) => formatCurrency(amount, locale.value, currency),
}));

const options = computed(() => [
    { label: m.value.takeBack, value: false },
    { label: m.value.keep, value: true },
]);

const rows = computed(() =>
    props.preview.writtenOff.flatMap((invoice, index) => {
        const choice = props.choices[index];
        if (!choice || choice.invoiceId !== invoice.invoiceId) return [];
        return [
            {
                index,
                invoiceId: invoice.invoiceId,
                choice,
                choiceLabel: formatMessage(m.value.choice, { number: invoice.number }),
                lines: joinWrittenOffLinesOf(invoice, m.value, write.value),
                problem: joinKeepProblemTextOf(joinKeepProblemOf(choice), m.value),
            },
        ];
    }),
);

const moving = computed(() =>
    props.preview.writtenOffMoving.map((invoice) =>
        joinWrittenOffLinesOf(invoice, m.value, write.value),
    ),
);

function change(index: number, changed: Partial<JoinWrittenOffChoice>): void {
    emit(
        'update:choices',
        props.choices.map((choice, at) => (at === index ? { ...choice, ...changed } : choice)),
    );
}
</script>

<style scoped>
.sa-join-written-off,
.sa-join-written-off__invoice {
    display: grid;
    gap: var(--sa-space-1);
}
.sa-join-written-off p {
    margin: 0;
}
.sa-join-written-off__heading {
    margin: 0;
    font-size: var(--sa-text-sm);
    font-weight: var(--sa-weight-medium);
}
.sa-join-written-off__invoice {
    margin: 0;
    padding: 0;
    border: 0;
}
.sa-join-written-off__invoice-line {
    padding: 0;
    font-weight: var(--sa-weight-medium);
}
.sa-join-written-off__moving {
    margin: 0;
    padding-left: var(--sa-space-3);
}
.sa-join-written-off__muted {
    color: var(--sa-color-fg-muted);
}
</style>
