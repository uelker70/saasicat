<template>
    <AdminEmptyState v-if="facts.length === 0" :title="common.noData" size="inline" />
    <div v-else class="sa-kv-grid">
        <KvBlock v-for="fact in facts" :key="fact.label" :label="fact.label" :value="fact.value" />
    </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

import type { PromoDetail } from '../../client/resources/promo-codes.resource.js';
import KvBlock from '../../ui/data/KvBlock.vue';
import AdminEmptyState from '../../ui/feedback/AdminEmptyState.vue';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';

// How often a promo code was checked and redeemed, and what it cost. The route
// is the application's, so a figure it does not send is left out rather than
// shown as nought. What the code cost is a sum the application worked out over
// what was billed, and it names no currency, so it is written as a bare amount:
// the installation's own currency may not be the one it was billed in.

const TWO_PLACES = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

const props = defineProps<{
    stats: PromoDetail['stats'] | null | undefined;
}>();

const msg = useSaMessages('promos');
const common = useSaMessages('common');
const { intlLocale } = useSuperAdminI18n();

const facts = computed<Array<{ label: string; value: string }>>(() => {
    const labels = msg.value.detail.statistics;
    const stats = props.stats ?? {};
    const redemptions = countsOf(stats.redemptions);
    const counted: ReadonlyArray<readonly [string, unknown]> = [
        [labels.validations, stats.validations],
        [labels.redemptions, redemptions.total],
        [labels.active, redemptions.active],
        [labels.reversed, redemptions.reversed],
        [labels.expired, redemptions.expired],
        [labels.held, stats.held],
    ];
    const deduction = stats.revenueDeductionGross;
    return [
        ...counted.flatMap(([label, count]) =>
            typeof count === 'number'
                ? [{ label, value: count.toLocaleString(intlLocale.value) }]
                : [],
        ),
        ...(typeof deduction === 'string' || typeof deduction === 'number'
            ? [
                  {
                      label: labels.revenueDeductionGross,
                      value: Number(deduction).toLocaleString(intlLocale.value, TWO_PLACES),
                  },
              ]
            : []),
    ];
});

/** The redemptions by how they stand; none of them where the application sends no such breakdown. */
interface RedemptionCounts {
    active?: unknown;
    total?: unknown;
    reversed?: unknown;
    expired?: unknown;
}

function countsOf(value: unknown): RedemptionCounts {
    return typeof value === 'object' && value !== null ? value : {};
}
</script>
