<template>
    <p class="sa-deletion-facts__what">{{ wording.what }}</p>
    <AdminBanner v-if="wording.warnings.length > 0" tone="warning">
        <p v-for="warning in wording.warnings" :key="warning" class="sa-deletion-facts__line">
            {{ warning }}
        </p>
    </AdminBanner>
    <dl class="sa-deletion-facts">
        <template v-for="fact in wording.facts" :key="fact.label">
            <dt class="sa-deletion-facts__label">{{ fact.label }}</dt>
            <dd class="sa-deletion-facts__value">
                <p v-for="line in fact.lines" :key="line" class="sa-deletion-facts__line">
                    {{ line }}
                </p>
            </dd>
        </template>
    </dl>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AdminTenantDeletionPreviewAllowed } from '@saasicat/core';

import { tenantDeletionPreviewWording } from '../../client/tenant-deletion-by-operator.js';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';
import { useTenantDeletionWriters } from '../../vue/use-tenant-deletion-writers.js';

// What the operator reads before the dialog asks them for anything: what the
// deletion does, what is lost by it — what is not charged yet, the export the
// tenant has not fetched — and the facts to weigh (`SC-ADM-020`, `SC-ADM-077`). Pure presentation: the preview is the
// server's, and it is worded in `client/tenant-deletion-by-operator`.
const props = defineProps<{ preview: AdminTenantDeletionPreviewAllowed }>();

const { locale } = useSuperAdminI18n();
const tenants = useSaMessages('tenants');
const subscribers = useSaMessages('subscribers');
const writers = useTenantDeletionWriters();

const wording = computed(() =>
    tenantDeletionPreviewWording(
        props.preview,
        {
            deletion: tenants.value.detail.deletion,
            record: subscribers.value.record.deletions,
        },
        writers.value,
        locale.value,
    ),
);
</script>

<style scoped>
.sa-deletion-facts {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 2fr);
    gap: var(--sa-space-2) var(--sa-space-4);
    margin: 0;
}
.sa-deletion-facts__label {
    color: var(--sa-color-fg-muted);
}
.sa-deletion-facts__value {
    margin: 0;
    overflow-wrap: anywhere;
}
.sa-deletion-facts__what,
.sa-deletion-facts__line {
    margin: 0;
}

/* The two columns need more room than a phone gives them. */
@media (max-width: 599.98px) {
    .sa-deletion-facts {
        grid-template-columns: minmax(0, 1fr);
        row-gap: var(--sa-space-1);
    }
    .sa-deletion-facts__value + .sa-deletion-facts__label {
        margin-top: var(--sa-space-2);
    }
}
</style>
