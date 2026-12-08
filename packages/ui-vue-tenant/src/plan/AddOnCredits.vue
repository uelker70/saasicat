<template>
    <div v-if="credits.lines.length > 0" class="sp-addon-credits">
        <ul class="sp-addon-credits__lines">
            <li v-for="line in credits.lines" :key="line.key">
                <template v-for="(part, at) in line.parts" :key="at">
                    <strong v-if="part.strong">{{ part.text }}</strong>
                    <template v-else>{{ part.text }}</template>
                </template>
            </li>
        </ul>
        <p
            v-if="credits.total?.kind === 'due'"
            class="sp-addon-credits__total sp-addon-credits__total--due"
        >
            <span>{{ credits.total.label }}</span>
            <strong>{{ credits.total.amount }}</strong>
        </p>
        <p v-else-if="credits.total" class="sp-addon-credits__total">
            <template v-for="(part, at) in credits.total.parts" :key="at">
                <strong v-if="part.strong">{{ part.text }}</strong>
                <template v-else>{{ part.text }}</template>
            </template>
        </p>
    </div>
</template>

<script setup lang="ts">
// What a change does to the add-ons beside it: each one that ends with what
// it is credited — or, for a change scheduled for later, on the day it takes
// effect —, each one that runs on until its last day, each one that
// stays for its quota alone, and what is left to pay. Renders nothing where no
// add-on is touched, so a page that mounts it looks as it did for every change
// that ends none.
import { computed } from 'vue';
import type { CalendarDay } from '@saasicat/core';
import type { AddOnsOfAChangeShape } from '@saasicat/ui-vue';

import { addOnCredits, type AddOnCreditsI18n } from './add-on-credits.js';

const props = defineProps<{
    change: AddOnsOfAChangeShape;
    formatCurrency: (amount: number) => string;
    formatDate: (iso: string) => string;
    i18n: AddOnCreditsI18n;
    /** The day a change scheduled for later takes effect, as the server named it; absent for one made now. */
    endsOn?: CalendarDay | null;
}>();

const credits = computed(() =>
    addOnCredits(
        props.change,
        props.i18n,
        { formatCurrency: props.formatCurrency, formatDate: props.formatDate },
        props.endsOn,
    ),
);
</script>

<style scoped>
.sp-addon-credits__lines {
    margin: 0;
    padding-left: var(--sa-space-5);
}
.sp-addon-credits__lines li + li {
    margin-top: var(--sa-space-2);
}
.sp-addon-credits__total {
    margin: var(--sa-space-3) 0 0;
    font-weight: var(--sa-weight-semibold);
}
.sp-addon-credits__total--due {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--sa-space-5);
}
</style>
