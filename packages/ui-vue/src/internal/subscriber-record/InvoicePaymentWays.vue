<template>
    <ul
        v-for="list in lists"
        :key="list.label"
        class="sa-payment-ways text-caption"
        :aria-label="list.label"
    >
        <li v-for="way in list.ways" :key="way.id">
            {{ way.text }}
            <AdminStatusPill :label="way.stateText" :tone="PAYMENT_WAY_TONE[way.state]" size="sm" />
        </li>
    </ul>
</template>

<script setup lang="ts">
// The payment links sent for one invoice and the pages opened for it, each with
// what became of it in words. Draws nothing of a kind there is none of.

import { computed } from 'vue';

import { formatMessage } from '../../client/i18n/format.js';
import type { PaymentWays } from '../../client/invoice-payment-link.js';
import AdminStatusPill from '../../ui/data/AdminStatusPill.vue';
import { PAYMENT_WAY_TONE } from '../../vue/use-invoice-payment-link.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';

const props = defineProps<{
    /** The invoice's number, which names each list. */
    number: string;
    ways: PaymentWays;
}>();

const msg = useSaMessages('subscribers');

const lists = computed(() => {
    const { paymentLinksOf, paymentPagesOf } = msg.value.payments;
    const { links, pages } = props.ways;
    return [
        { label: formatMessage(paymentLinksOf, { number: props.number }), ways: links },
        { label: formatMessage(paymentPagesOf, { number: props.number }), ways: pages },
    ].filter((list) => list.ways.length > 0);
});
</script>

<style scoped>
.sa-payment-ways {
    margin: var(--sa-space-1) 0 0;
    padding-left: var(--sa-space-4);
}
</style>
