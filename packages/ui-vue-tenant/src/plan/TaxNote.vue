<template>
    <div class="sp-tax-note">
        <p v-if="note.dueGross" class="sp-tax-note__gross">{{ note.dueGross }}</p>
        <p class="sp-tax-note__sentence">{{ note.sentence }}</p>
    </div>
</template>

<script setup lang="ts">
// The tax of the amounts a block asks the tenant to confirm, said once below
// them (`taxNoteOf`). The block mounts it once; a list of prices does not.
import { computed } from 'vue';
import type { QuotedTaxView } from '@saasicat/core';
import { useSuperAdminI18n } from '@saasicat/ui-vue';

import { taxNoteOf, type TaxNoteI18n } from './tax-note.js';

const props = defineProps<{
    view: QuotedTaxView;
    i18n: TaxNoteI18n;
    formatCurrency: (amount: number) => string;
}>();

const { intlLocale } = useSuperAdminI18n();

const note = computed(() =>
    taxNoteOf(props.view, props.i18n, {
        formatCurrency: props.formatCurrency,
        intlLocale: intlLocale.value,
    }),
);
</script>

<style scoped>
.sp-tax-note {
    margin-top: var(--sa-space-2);
}
.sp-tax-note__gross {
    margin: 0 0 var(--sa-space-1);
    font-weight: var(--sa-weight-semibold);
}
.sp-tax-note__sentence {
    margin: 0;
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-muted);
}
</style>
