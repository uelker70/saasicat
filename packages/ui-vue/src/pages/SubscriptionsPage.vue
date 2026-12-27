<template>
    <AdminPage class="sa-subscriptions">
        <AdminHero :title="nav.pages.subscriptions" :subtitle="heroSubtitle">
            <template #actions>
                <slot name="head-actions" />
            </template>
        </AdminHero>

        <AdminBody>
            <AdminErrorBanner
                :error="error"
                :title="msg.subscriptions.loadFailed"
                :retry="reload"
            />
            <AdminErrorBanner
                :error="withoutContract.error.value"
                :title="msg.withoutContract.loadFailed"
                :retry="withoutContract.reload"
            />
            <AdminBanner v-if="uncharged.length > 0" tone="warning" :title="unchargedTitle">
                {{ msg.withoutContract.noticeBody }}
                <template #actions>
                    <q-toggle v-model="onlyUncharged" :label="msg.withoutContract.onlyThese" />
                </template>
            </AdminBanner>

            <AdminSection class="sa-subscriptions__body">
                <AdminTable
                    v-if="!error"
                    :rows="shownRows"
                    :columns="effectiveColumns"
                    :loading="loading"
                    storage-key="subscriptions"
                >
                    <!-- The column's own alignment comes with `props`. -->
                    <template #body-cell-tenant="cell">
                        <q-td :props="cell">
                            <span class="sa-subscriptions__tenant">
                                {{ cell.value }}
                                <AdminStatusPill
                                    v-for="pill in marksOf(cell.row)"
                                    :key="pill.label"
                                    :label="pill.label"
                                    :icon="pill.icon"
                                    :tone="pill.tone"
                                    size="sm"
                                />
                            </span>
                        </q-td>
                    </template>
                </AdminTable>
            </AdminSection>
        </AdminBody>
    </AdminPage>
</template>

<script setup lang="ts">
import AdminBanner from '../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../ui/feedback/AdminErrorBanner.vue';
import AdminStatusPill from '../ui/data/AdminStatusPill.vue';
import AdminTable from '../ui/data/AdminTable.vue';
import { useResource } from '../vue/resource-registry.js';
import type { ResourceOverride } from '../vue/resource-registry.js';
import type { subscriptionsResource } from '../client/resources/subscriptions.resource.js';
import { computed, ref } from 'vue';
import type { HeldBackPill } from '../internal/tenants/held-back.js';
import { tenantListPills } from '../internal/tenants/list-pills.js';
import { servesStandardPage } from '../client/nav-builder.js';
import { useAsyncData } from '../vue/use-async-data.js';
import { useSubscriberAttention } from '../vue/use-subscriber-attention.js';
import { useSubscriptionsWithoutContract } from '../vue/use-subscriptions-without-contract.js';
import { useSuperAdminManifest } from '../vue/use-super-admin-context.js';
import AdminBody from '../ui/page/AdminBody.vue';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import { formatMessage, formatShortDay } from '../client/i18n/format.js';
import { nameOfValue } from '../client/value-names.js';
import type { SubscriptionStatus } from '@saasicat/core';
import { useInstallationDays } from '../vue/use-installation-days.js';
import { useSaMessages, useSuperAdminI18n } from '../vue/use-super-admin-i18n.js';

// Platform standard page: subscriptions (minimal). It reads the platform's
// subscriptions resource itself; an app passes only `columns` when the default
// tenant/plan/status/period set is not what it wants.

export interface SubscriptionRow {
    id: string;
    tenant?: { id?: string; slug?: string; name?: string };
    tenantSlug?: string;
    plan?: string;
    planId?: string;
    status?: string;
    periodEndsAt?: string | null;
    monthlyNet?: string | number | null;
    [extra: string]: unknown;
}

interface Column {
    name: string;
    label: string;
    field: string | ((r: SubscriptionRow) => unknown);
    align?: 'left' | 'right' | 'center';
    sortable?: boolean;
}

const props = withDefaults(
    defineProps<{
        /**
         * Override the subscriptions resource for this page only — a different
         * host, or one operation wrapped. Layered over the app's own override;
         * see AP3 §3.2.
         */
        resources?: ResourceOverride<(typeof subscriptionsResource)['ops']>;
        subtitle?: string;
        columns?: readonly Column[];
    }>(),
    {},
);

// The data layer, reached by name — no endpoint to pass in.
const subscriptions = useResource('subscriptions', props.resources);

const msg = useSaMessages('tenants');
const nav = useSaMessages('nav');
const subscriberMsg = useSaMessages('subscribers');
const common = useSaMessages('common');
const { intlLocale } = useSuperAdminI18n();
const days = useInstallationDays();

const {
    data: rows,
    pending: loading,
    error,
    reload,
} = useAsyncData<SubscriptionRow[]>(() => subscriptions.list(), { initial: [] });

// Which tenants of the list hold their subscriber back, and which use a
// subscription nobody charges: each asked only where the manifest announces it.
const shellManifest = useSuperAdminManifest();
const servedBy = computed(() => shellManifest);
const tenants = useResource('tenants');
const listedTenants = computed(() =>
    rows.value.flatMap((row) => (row.tenant?.id ? [row.tenant.id] : [])),
);
const attention = useSubscriberAttention(listedTenants, servedBy, tenants);
const withoutContract = useSubscriptionsWithoutContract(listedTenants, servedBy, tenants);

// The list holds every subscription, so the notice counts all of them, and the
// switch beside it narrows the list to those.
const onlyUncharged = ref(false);
const uncharged = computed(() => rows.value.filter((row) => withoutContract.has(row.tenant?.id)));
const shownRows = computed(() => (onlyUncharged.value ? uncharged.value : rows.value));
const unchargedTitle = computed(() => {
    const { noticeOne, noticeMany } = msg.value.withoutContract;
    const count = uncharged.value.length;
    return formatMessage(count === 1 ? noticeOne : noticeMany, { count });
});

// What this page shows against the contract register, where that is served:
// the current state per tenant here, every contract concluded there.
const heroSubtitle = computed(
    () =>
        props.subtitle ??
        (shellManifest && servesStandardPage(shellManifest, 'contracts')
            ? msg.value.subscriptions.subtitleWithRegister
            : msg.value.subscriptions.subtitle),
);

/** What the list marks beside the tenant's name. */
function marksOf(row: SubscriptionRow): HeldBackPill[] {
    return tenantListPills(
        row.tenant?.id,
        { attention, withoutContract },
        {
            heldBack: subscriberMsg.value.subscriber,
            withoutContract: msg.value.withoutContract.pill,
        },
    );
}

const defaultColumns = computed<Column[]>(() => [
    {
        name: 'tenant',
        label: msg.value.tenant,
        field: (r) => r.tenant?.name ?? r.tenant?.slug ?? r.tenantSlug ?? '—',
        align: 'left',
        sortable: true,
    },
    {
        name: 'plan',
        label: msg.value.plan,
        field: (r) => r.plan ?? r.planId ?? '—',
        align: 'left',
    },
    {
        name: 'status',
        label: common.value.status,
        field: (r) =>
            r.status
                ? nameOfValue<SubscriptionStatus>(msg.value.subscriptions.statuses, r.status)
                : '—',
        align: 'left',
    },
    {
        name: 'periodEndsAt',
        label: msg.value.subscriptions.columnEndsAt,
        field: (r) => formatDate(r.periodEndsAt) ?? '∞',
        align: 'left',
    },
]);

const effectiveColumns = computed<Column[]>(() =>
    props.columns ? [...props.columns] : defaultColumns.value,
);

/** The last day a period ending at `iso` covers, in the short form the list writes. */
function formatDate(iso: string | null | undefined): string | null {
    return iso ? formatShortDay(days.lastBefore(iso), intlLocale.value) : null;
}
</script>

<style scoped>
.sa-subscriptions__tenant {
    display: inline-flex;
    align-items: center;
    gap: var(--sa-space-2);
    flex-wrap: wrap;
}
</style>
