<template>
    <AdminPage class="sa-tenant-detail">
        <AdminHero :title="data?.name ?? labels.title">
            <template v-if="data" #subtitle>
                {{ labels.slug }}: <code>{{ data.slug }}</code>
            </template>
            <!--
                Back first, then the tenant-level actions, then whatever the app
                adds — the same order every other hero uses. Both are plain
                `.sa-btn` buttons: a hero is where a page's own actions live, and
                a detail page's "suspend" is exactly that. It used to sit on the
                master-data section instead, which read as an action on that one
                card rather than on the tenant.
            -->
            <template #actions>
                <q-btn flat no-caps icon="arrow_back" :label="labels.back" @click="goBack" />
                <q-btn
                    v-for="action in manifestActions"
                    :key="action.def.id"
                    unelevated
                    no-caps
                    :color="toneOf(action.def.actionKey)"
                    :icon="iconForActionKey(action.def.actionKey)"
                    :label="action.def.label"
                    @click="action.onClick"
                />
                <slot name="header-actions" :data="data" :reload="load" />
            </template>
        </AdminHero>

        <AdminBody :loading="loading" :empty="!data && !error">
            <AdminErrorBanner :error="error" :title="common.errorLoadFailed" :retry="load" />

            <template v-if="data">
                <!-- A change of the plan that is due and was not made, which nothing else says -->
                <TenantChangesNotMade
                    v-if="changesNotMade.available.value"
                    :changes="changesNotMade.data.value"
                    :error="changesNotMade.error.value"
                    :retry="changesNotMade.reload"
                />

                <!-- Master data -->
                <AdminSection
                    :title="labels.masterData"
                    :subtitle="options?.masterDataSub"
                    class="q-mb-md"
                >
                    <template #actions>
                        <slot name="card-actions" :data="data" :reload="load" />
                    </template>
                    <slot name="master-data" :data="data">
                        <TenantMasterData
                            :data="data"
                            :labels="labels"
                            :status="subscriptionStatus"
                            :trial-end="
                                formatLastDayBefore(
                                    data.subscription?.trialEndsAt,
                                    days.timeZone,
                                    intlLocale,
                                )
                            "
                            :pilot-end="formatStoredDay(data.subscription?.pilotEndsAt, intlLocale)"
                            :yes="common.yes"
                            :no="common.no"
                        >
                            <slot name="extra-master-data" :data="data" />
                        </TenantMasterData>
                    </slot>
                </AdminSection>

                <!-- Every reason the tenant is held back for, where the server says them -->
                <AdminSection v-if="data.accessReasons" :title="msg.detail.access" class="q-mb-md">
                    <TenantAccessReasons
                        :reasons="data.accessReasons"
                        :labels="accessLabels"
                        :record-route="subscriberRecordRoute"
                    />
                </AdminSection>

                <!-- Where the tenant's deletion stands, where the platform serves it -->
                <TenantDeletionState
                    ref="deletionSection"
                    :deletion="deletion.data.value"
                    :error="deletion.error.value"
                    :retry="deletion.reload"
                    :subscriber-id="subscriber.data.value?.subscriber?.id ?? null"
                    :record-route="subscriberRecordRoute"
                    :offer="deleteNow.offer.value"
                    @delete="deleteNow.open"
                />

                <!-- Whom the tenant's contracts are concluded with, and the way into its record -->
                <TenantSubscriberCard
                    v-if="subscriber.available.value"
                    :standing="subscriber.data.value"
                    :pending="subscriber.pending.value"
                    :error="subscriber.error.value"
                    :retry="subscriber.reload"
                    :record-route="subscriberRecordRoute"
                />

                <!-- Usage -->
                <AdminSection
                    v-if="(options?.usageFields?.length ?? 0) > 0"
                    :title="labels.usage"
                    class="q-mb-md"
                >
                    <TenantUsage :data="data" :fields="options?.usageFields ?? []" />
                </AdminSection>

                <!-- Users -->
                <AdminSection
                    v-if="(options?.showUsers ?? true) && data.users"
                    :title="labels.users"
                    class="q-mb-md"
                >
                    <TenantUsers
                        :users="data.users"
                        :columns="options?.userColumns ?? defaultUserColumns"
                    />
                </AdminSection>

                <slot name="extra-cards" :data="data" :reload="load" />
            </template>
        </AdminBody>

        <!-- The operator's own deletion of the tenant; its state is one tenant's -->
        <TenantDeletionDialog :key="tenantSlug" :flow="deleteNow" @hidden="returnFocus" />

        <!-- The second factor, which the dialog above and the manifest's actions ask for -->
        <MfaPromptDialog
            :model-value="mfa.show.value"
            :description="mfa.description.value"
            :error="mfa.error.value"
            @update:model-value="mfa.onVisibility"
            @confirm="mfa.onConfirm"
        />
        <!-- Manifest-driven action flow dialog -->
        <TenantActionConfirmDialog
            v-model="confirmState.show"
            :def="confirmState.def"
            :row="confirmState.row"
            :release="release"
            @update:model-value="onConfirmDialogVisibility"
            @submit="onConfirmSubmit"
            @cancel="onConfirmCancel"
        />
    </AdminPage>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import AdminErrorBanner from '../ui/feedback/AdminErrorBanner.vue';
import AdminBody from '../ui/page/AdminBody.vue';
import { useAsyncData } from '../vue/use-async-data.js';
import { useMfaPrompt } from '../vue/use-mfa-prompt.js';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router';
import { useResource } from '../vue/resource-registry.js';
import type { ResourceOverride } from '../vue/resource-registry.js';
import type { tenantsResource } from '../client/resources/tenants.resource.js';
import type {
    TenantAccessLabels,
    TenantDetailData,
    UsageField,
} from '../internal/tenant-detail/types.js';
import type { QTableColumn } from 'quasar';
import { useSuperAdminNotify } from '../quasar/notify.js';
import type {
    AdminManifest,
    SubscriptionStatus,
    TenantAccessState,
    TenantActionDef,
    TenantDto,
} from '@saasicat/core';
import { formatMessage } from '../client/i18n/format.js';
import {
    formatLastDayBefore,
    formatMomentDay,
    formatStoredDay,
} from '../client/installation-day.js';
import { nameOfValue } from '../client/value-names.js';
import TenantAccessReasons from '../internal/tenant-detail/TenantAccessReasons.vue';
import TenantChangesNotMade from '../internal/tenant-detail/TenantChangesNotMade.vue';
import TenantDeletionDialog from '../internal/tenant-detail/TenantDeletionDialog.vue';
import TenantDeletionState from '../internal/tenant-detail/TenantDeletionState.vue';
import TenantMasterData from '../internal/tenant-detail/TenantMasterData.vue';
import TenantSubscriberCard from '../internal/tenant-detail/TenantSubscriberCard.vue';
import TenantUsage from '../internal/tenant-detail/TenantUsage.vue';
import TenantUsers from '../internal/tenant-detail/TenantUsers.vue';
import MfaPromptDialog from '../ui/overlay/MfaPromptDialog.vue';
import TenantActionConfirmDialog from '../features/tenant/TenantActionConfirmDialog.vue';
import { useChangesNotMade } from '../vue/use-changes-not-made.js';
import { useDeletionHoldRelease } from '../vue/use-deletion-hold-release.js';
import { useInstallationDays } from '../vue/use-installation-days.js';
import { useSaMessages, useSuperAdminI18n } from '../vue/use-super-admin-i18n.js';
import { useSuperAdminManifest } from '../vue/use-super-admin-context.js';
import { useTenantDeletion } from '../vue/use-tenant-deletion.js';
import { useTenantDeletionByOperator } from '../vue/use-tenant-deletion-by-operator.js';
import { useTenantSubscriber } from '../vue/use-tenant-subscriber.js';
import { useTenantActionFlow } from '../vue/use-tenant-action-flow.js';
import { tenantActionVisible } from '../vue/use-platform-tenant-actions.js';
import { useStandardPageRoute } from '../vue/standard-page-routes.js';

export type { TenantDetailData, UsageField } from '../internal/tenant-detail/types.js';

/**
 * What an app may change about this page.
 *
 * One object rather than eighteen props, per AP3 §3.2: a page's contract is
 * `resources`, `params` and `options`, whatever the number of knobs behind the
 * last one.
 *
 * The thirteen `*Label` entries are overrides on top of the i18n catalog, not
 * the only source of those words — a page with no options still renders in the
 * operator's language.
 */
export interface TenantDetailPageOptions {
    /** Where the back link goes. */
    backRoute?: RouteLocationRaw;
    /** Manifest source for the suspend/reactivate card actions. */
    manifest?: AdminManifest | null;
    usageFields?: UsageField[];
    userColumns?: QTableColumn[];
    showUsers?: boolean;
    backLabel?: string;
    titleLabel?: string;
    slugLabel?: string;
    masterDataLabel?: string;
    masterDataSub?: string;
    planLabel?: string;
    statusLabel?: string;
    pilotLabel?: string;
    trialEndLabel?: string;
    pilotEndLabel?: string;
    vatIdLabel?: string;
    usageLabel?: string;
    usersLabel?: string;
}

const props = defineProps<{
    /**
     * Override the tenants resource for this page only — a different host,
     * or one operation wrapped. Layered over the app's own override; see
     * AP3 §3.2.
     */
    resources?: ResourceOverride<(typeof tenantsResource)['ops']>;
    /**
     * Which tenant. Defaults to the route's `slug` param, which is where a
     * detail route puts it — an app only passes this when it mounts the
     * page outside such a route.
     */
    slug?: string;
    /** Presentation and capability. Never data, never a callback. */
    options?: TenantDetailPageOptions;
}>();

const msg = useSaMessages('tenants');
const userMsg = useSaMessages('users');
const common = useSaMessages('common');
const { intlLocale } = useSuperAdminI18n();
const days = useInstallationDays();

// Every label stays overridable via props — only the German literals moved
// into the catalog.
const labels = computed(() => ({
    back: props.options?.backLabel ?? msg.value.detail.backToList,
    title: props.options?.titleLabel ?? msg.value.tenant,
    slug: props.options?.slugLabel ?? msg.value.detail.slug,
    masterData: props.options?.masterDataLabel ?? msg.value.detail.masterData,
    plan: props.options?.planLabel ?? msg.value.plan,
    status: props.options?.statusLabel ?? common.value.status,
    pilot: props.options?.pilotLabel ?? msg.value.detail.pilot,
    trialEnd: props.options?.trialEndLabel ?? msg.value.detail.trialEnd,
    pilotEnd: props.options?.pilotEndLabel ?? msg.value.detail.pilotEnd,
    vatId: props.options?.vatIdLabel ?? msg.value.detail.vatId,
    usage: props.options?.usageLabel ?? msg.value.detail.usage,
    users: props.options?.usersLabel ?? msg.value.detail.users,
}));

const accessLabels = computed<TenantAccessLabels>(() => ({
    open: msg.value.detail.accessOpen,
    since: msg.value.detail.accessSince,
    suspended: msg.value.detail.accessSuspended,
    overdue: msg.value.detail.accessOverdue,
    overdueUnnamed: msg.value.detail.accessOverdueUnnamed,
    ended: msg.value.detail.accessEnded,
    deleting: msg.value.detail.accessDeleting,
    note: msg.value.detail.accessNote,
    deletesOn: msg.value.detail.accessDeletesOn,
    exportDownload: msg.value.detail.accessExportDownload,
    exportNone: msg.value.detail.accessExportNone,
}));

const notify = useSuperAdminNotify();

// The data layer, reached by name. The page used to take a pre-bound
// `loadDetail` prop, which meant every consumer wrote a closure over the route
// param just to hand the slug back to a call that could read it here.
const tenants = useResource('tenants', props.resources);
const route = useRoute();
const tenantSlug = computed(() => props.slug ?? String(route.params.slug ?? ''));

// Vue Router reuses this component between `tenants/:slug` URLs, so the slug is
// the subject: the previous tenant left under the new URL is the one the hero's
// actions would suspend or reactivate.
const {
    data,
    pending: loading,
    error,
    refresh: load,
} = useAsyncData<TenantDetailData | null>(
    async () => (tenantSlug.value ? tenants.detail(tenantSlug.value) : null),
    { initial: null, subject: tenantSlug },
);

const subscriptionStatus = computed(() => {
    const status = data.value?.subscription?.status;
    return status ? nameOfValue<SubscriptionStatus>(msg.value.subscriptions.statuses, status) : '—';
});

defineExpose({ reload: load });

// Whether the subscriber is served is the manifest's to say. The shell holds
// it; `options.manifest` wins where an app passes one, as it does for the
// actions.
const shellManifest = useSuperAdminManifest();
const servedBy = computed(() => props.options?.manifest ?? shellManifest);
const subscriber = useTenantSubscriber(tenantSlug, servedBy, tenants);
const changesNotMade = useChangesNotMade(tenantSlug, servedBy, tenants);
const deletion = useTenantDeletion(tenantSlug, servedBy, tenants);
const release = useDeletionHoldRelease(servedBy, tenants);

/** Where the subscriber's record answers — beside its list, wherever the shell put that. */
function subscriberRecordRoute(subscriberId: string): RouteLocationRaw {
    return `${standardPageRoute('subscribers')}/${encodeURIComponent(subscriberId)}`;
}

// ── Manifest-driven Action Flow (Suspend/Reactivate, Default) ──────────
const manifestRef = computed(() => props.options?.manifest ?? null);

const mfa = useMfaPrompt();

// ── The operator deletes the tenant with their own hand ────────────────
const deleteNow = useTenantDeletionByOperator(tenantSlug, servedBy, deletion.data, tenants, {
    notify,
    mfa,
    reread: () => void deletion.reload(),
    onBegun: () => {
        void load();
        void deletion.reload();
    },
});
const deletionSection = ref<InstanceType<typeof TenantDeletionState> | null>(null);

/** Where the button that opened the dialog went with what the server said, focus is nowhere. */
function returnFocus(): void {
    if (document.activeElement === document.body) deletionSection.value?.focus();
}

function showMfaDialog(def: TenantActionDef, ctx: { row: TenantDto }): Promise<string | null> {
    return mfa.prompt(
        formatMessage(msg.value.actions.mfaDescription, {
            action: def.label,
            tenant: ctx.row.name,
        }),
    );
}

const confirmState = ref<{
    show: boolean;
    def: TenantActionDef | null;
    row: TenantDto | null;
}>({ show: false, def: null, row: null });
let pendingConfirmResolve: ((result: { ok: boolean; reason?: string | null }) => void) | null =
    null;

function showConfirmDialog(
    def: TenantActionDef,
    ctx: { row: TenantDto },
): Promise<{ ok: boolean; reason?: string | null }> {
    return new Promise((resolve) => {
        confirmState.value = { show: true, def, row: ctx.row };
        pendingConfirmResolve = (result) => {
            pendingConfirmResolve = null;
            resolve(result);
        };
    });
}

function onConfirmSubmit(payload: { reason: string | null }): void {
    pendingConfirmResolve?.({ ok: true, reason: payload.reason });
    confirmState.value.show = false;
}

function onConfirmCancel(): void {
    pendingConfirmResolve?.({ ok: false });
    confirmState.value.show = false;
}

function onConfirmDialogVisibility(open: boolean): void {
    confirmState.value.show = open;
    if (!open && pendingConfirmResolve) pendingConfirmResolve({ ok: false });
}

const SUPPORTED_ACTION_KEYS = new Set(['tenants.suspend', 'tenants.reactivate']);

/** The tenant as its actions read it: with the platform's state, where the server says it. */
type TenantRow = TenantDto & { access?: TenantAccessState };

const tenantRow = computed<TenantRow | null>(() => {
    const t = data.value;
    if (!t) return null;
    return {
        id: t.id,
        slug: t.slug,
        name: t.name,
        isActive: t.isActive,
        deletedAt: null,
        access: t.access,
    };
});

const flow = useTenantActionFlow<TenantRow>(manifestRef, {
    confirm: showConfirmDialog,
    mfa: showMfaDialog,
    notify,
    // A suspension holds the tenant's deletion, so the section above changes too.
    onSuccess: () => {
        void load();
        void deletion.reload();
    },
    visibleForRow: (def, row) => tenantActionVisible(def, row),
});

const manifestActions = computed(() => {
    const row = tenantRow.value;
    if (!row) return [];
    return flow
        .actionsForRow(row)
        .filter((a) => SUPPORTED_ACTION_KEYS.has(a.def.actionKey))
        .map((a) => ({ def: a.def, onClick: () => void a.invoke(row) }));
});

const router = useRouter();
// Where the shell put the other standard pages — the navigation's own mapping.
const standardPageRoute = useStandardPageRoute();

/**
 * The hero back button navigates rather than rendering a link.
 *
 * `backRoute` is a `RouteLocationRaw`, not an href, so there is no anchor to
 * build without duplicating the router's resolution — and every other hero in
 * the package uses a button for the same step.
 */
function goBack(): void {
    void router.push(props.options?.backRoute ?? standardPageRoute('tenants'));
}

function iconForActionKey(actionKey: string): string {
    if (actionKey.endsWith('.suspend')) return 'block';
    if (actionKey.endsWith('.reactivate')) return 'play_arrow';
    return 'bolt';
}

/** Suspending is destructive, reactivating restores, everything else is ordinary. */
function toneOf(actionKey: string): 'negative' | 'positive' | 'primary' {
    if (actionKey.endsWith('.suspend')) return 'negative';
    if (actionKey.endsWith('.reactivate')) return 'positive';
    return 'primary';
}

const defaultUserColumns = computed<QTableColumn[]>(() => [
    { name: 'email', label: msg.value.detail.userEmail, field: 'email', align: 'left' },
    {
        name: 'name',
        label: common.value.name,
        field: (r: unknown) => {
            const row = r as Record<string, unknown>;
            return `${row.firstName ?? ''} ${row.lastName ?? ''}`.trim();
        },
        align: 'left',
    },
    {
        name: 'role',
        label: msg.value.detail.userRole,
        field: (r: { role?: string }) => nameOfValue(userMsg.value.roles, r.role ?? ''),
        align: 'left',
    },
    {
        name: 'status',
        label: common.value.status,
        field: (r: unknown) =>
            (r as Record<string, unknown>).isActive ? common.value.active : common.value.inactive,
        align: 'left',
    },
    {
        name: 'lastLogin',
        label: msg.value.detail.userLastLogin,
        field: (r: unknown) => {
            const v = (r as Record<string, unknown>).lastLoginAt;
            return formatMomentDay(
                typeof v === 'string' ? v : null,
                days.timeZone,
                intlLocale.value,
            );
        },
        align: 'left',
    },
]);
</script>

<style scoped>
code {
    background: var(--sa-color-bg-sunken);
    padding: var(--sa-space-0) var(--sa-space-2);
    border-radius: var(--sa-radius-badge);
    font-size: var(--sa-text-sm);
}
</style>
