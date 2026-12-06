<template>
    <AdminSection
        v-if="error || wording || rows.length > 0"
        :title="m.title"
        :subtitle="m.subtitle"
        class="sa-subscriber-personal-data q-mb-md"
    >
        <AdminErrorBanner :error="error" :title="m.loadFailed" :retry="retry" />
        <template v-if="!error">
            <div v-if="wording" class="sa-subscriber-personal-data__status">
                <AdminStatusPill :label="wording.label" :tone="tone" />
                <p
                    v-for="line in wording.lines"
                    :key="line"
                    class="sa-subscriber-personal-data__line"
                >
                    {{ line }}
                </p>
                <ul v-if="wording.items.length > 0" class="sa-subscriber-personal-data__items">
                    <li v-for="item in wording.items" :key="item">{{ item }}</li>
                </ul>
            </div>

            <h3 class="sa-subscriber-personal-data__heading">{{ m.records }}</h3>
            <AdminEmptyState v-if="rows.length === 0" :title="m.recordsNone" size="inline" />
            <ul v-else class="sa-subscriber-personal-data__records">
                <li v-for="row in rows" :key="row.line">
                    <p class="sa-subscriber-personal-data__line">{{ row.line }}</p>
                    <ul v-if="row.forgot.length > 0" class="sa-subscriber-personal-data__items">
                        <li v-for="forgot in row.forgot" :key="forgot">{{ forgot }}</li>
                    </ul>
                </li>
            </ul>
        </template>
    </AdminSection>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AdminSubscriberShrink } from '@saasicat/core';

import { formatCurrency } from '../../client/i18n/currency.js';
import {
    subscriberShrinkRecordRows,
    subscriberShrinkWording,
    type SubscriberShrinkWriters,
} from '../../client/subscriber-shrink-lines.js';
import AdminStatusPill from '../../ui/data/AdminStatusPill.vue';
import AdminEmptyState from '../../ui/feedback/AdminEmptyState.vue';
import AdminErrorBanner from '../../ui/feedback/AdminErrorBanner.vue';
import AdminSection from '../../ui/page/AdminSection.vue';
import { SUBSCRIBER_SHRINK_STATE_TONE } from '../../vue/use-subscriber-shrink.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';
import { useTenantDeletionWriters } from '../../vue/use-tenant-deletion-writers.js';

// What the subscriber still keeps once its tenants are gone, why, and every
// reduction recorded of it. Pure presentation: where the reduction stands is
// decided on the server and worded in `client/subscriber-shrink-lines`. Of a
// subscriber with a live tenant there is no state to tell, only the
// reductions recorded before the tenant came. Without any of them, while the
// answer is on its way, and where the platform does not serve the view — the
// answer is `null` then —, the section is not shown.
const props = defineProps<{
    shrink: AdminSubscriberShrink | null;
    error: unknown | null;
    retry: () => void | Promise<void>;
}>();

const msg = useSaMessages('subscribers');
const { locale } = useSuperAdminI18n();
const deletionWriters = useTenantDeletionWriters();

const m = computed(() => msg.value.record.personalData);
const labels = computed(() => msg.value.subscriber);

const writers = computed<SubscriberShrinkWriters>(() => ({
    day: deletionWriters.value.day,
    moment: deletionWriters.value.moment,
    count: deletionWriters.value.count,
    money: (amount, currency) => formatCurrency(amount, locale.value, currency),
}));

const wording = computed(() =>
    props.shrink
        ? subscriberShrinkWording(props.shrink.status, m.value, labels.value, writers.value)
        : null,
);

const tone = computed(() =>
    props.shrink && props.shrink.status.kind !== 'live'
        ? SUBSCRIBER_SHRINK_STATE_TONE[props.shrink.status.kind]
        : 'muted',
);

const rows = computed(() =>
    subscriberShrinkRecordRows(props.shrink?.records ?? [], m.value, labels.value, writers.value),
);
</script>

<style scoped>
.sa-subscriber-personal-data__status {
    display: grid;
    gap: var(--sa-space-2);
    justify-items: start;
}
.sa-subscriber-personal-data__line {
    margin: 0;
}
.sa-subscriber-personal-data__items {
    margin: 0;
    padding-inline-start: var(--sa-space-5);
    display: grid;
    gap: var(--sa-space-1);
}
.sa-subscriber-personal-data__heading {
    margin: var(--sa-space-4) 0 var(--sa-space-2);
    font-size: var(--sa-text-md);
    font-weight: var(--sa-weight-semibold);
}
.sa-subscriber-personal-data__records {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--sa-space-3);
}
</style>
