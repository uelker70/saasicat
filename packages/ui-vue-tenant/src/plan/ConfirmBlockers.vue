<template>
    <div v-if="blockers.length > 0" class="sp-confirm-blockers">
        <p class="sp-confirm-blockers__title">{{ i18n.wizardBlockersTitle }}</p>
        <ul>
            <li v-for="(blocker, index) in blockers" :key="`${blocker.code}:${index}`">
                {{ issueSentence(blocker, i18n, formatDate) }}
            </li>
        </ul>
    </div>
</template>

<script setup lang="ts">
// What stands in the way of confirming a change, each reason in the reader's
// language from its code, as the plan-change wizard and the booking dialog list
// theirs. The block that mounts it keeps its confirmation shut while any stands.
import type { PlanChangePreviewIssueShape } from '@saasicat/ui-vue';

import { issueSentence } from '../refusal-of.js';
import { useTenantI18n } from '../tenant-i18n.js';

defineProps<{
    blockers: readonly PlanChangePreviewIssueShape[];
    formatDate: (iso: string) => string;
}>();

const i18n = useTenantI18n();
</script>

<style scoped>
.sp-confirm-blockers {
    padding: var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
    background: var(--sa-color-negative-surface);
    color: var(--sa-color-negative-fg);
}
.sp-confirm-blockers__title {
    margin: 0 0 var(--sa-space-2);
    font-weight: var(--sa-weight-semibold);
}
.sp-confirm-blockers ul {
    margin: 0;
    padding-left: var(--sa-space-5);
    font-size: var(--sa-text-md);
}
</style>
