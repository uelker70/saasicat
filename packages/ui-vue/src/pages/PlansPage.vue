<template>
    <AdminPage class="sa-plans">
        <AdminHero v-if="!viewOwnsHero" :title="heroTitle" :subtitle="heroSubtitle">
            <template v-if="mode === 'cockpit' && selectedPlan" #title>
                <PlanTitleEdit
                    :plan="selectedPlan"
                    :editable="detailDraftVersion !== null"
                    @update-plan="onUpdatePlanFromDetail"
                />
            </template>

            <template v-if="mode === 'list'" #actions>
                <q-btn
                    flat
                    no-caps
                    icon="grid_view"
                    :label="msg.list.matrixView"
                    @click="mode = 'matrix'"
                />
                <q-btn
                    unelevated
                    no-caps
                    color="primary"
                    icon="add"
                    :label="msg.list.newPlan"
                    @click="openCreate"
                />
            </template>
            <template v-else-if="mode === 'matrix'" #actions>
                <q-btn
                    flat
                    no-caps
                    icon="storefront"
                    :label="msg.matrix.catalogPreview"
                    @click="mode = 'list'"
                />
                <q-btn
                    unelevated
                    no-caps
                    color="primary"
                    icon="add"
                    :label="msg.matrix.createPlan"
                    @click="openCreate"
                />
            </template>
            <template v-else-if="mode === 'cockpit' && selectedPlan" #actions>
                <q-btn flat no-caps icon="arrow_back" :label="common.back" @click="onBackToList" />
                <q-btn
                    v-if="detailIsDeletable"
                    flat
                    no-caps
                    color="negative"
                    icon="delete_outline"
                    :label="planDetailMsg.header.deletePlan"
                    :title="planDetailMsg.header.deletePlanTitle"
                    @click="onArchiveSelectedPlan"
                />
                <q-btn
                    flat
                    no-caps
                    icon="content_copy"
                    :label="planDetailMsg.header.clonePlan"
                    @click="onCloneSelectedPlan"
                />
                <q-btn
                    v-if="!detailDraftVersion"
                    unelevated
                    no-caps
                    color="primary"
                    icon="add"
                    :label="planDetailMsg.header.newDraftVersion"
                    @click="openCreateDraft"
                />
                <q-btn
                    v-else
                    unelevated
                    no-caps
                    color="primary"
                    icon="bolt"
                    :label="publishDraftLabel"
                    @click="openPublish(detailDraftVersion)"
                />
            </template>
        </AdminHero>

        <AdminErrorBanner :error="error" :retry="load" />

        <AdminBody
            v-if="!viewOwnsHero"
            :loading="loading && plans.length === 0"
            :loading-text="msg.page.loading"
        >
            <!-- Default: list view (plan simulation) + Bundle overview -->
            <template v-if="mode === 'list'">
                <AdminSection>
                    <AdminStatistics :columns="4">
                        <AdminKpi :label="msg.list.statPlans" :value="planCounts.plans" />
                        <AdminKpi
                            :label="msg.list.statOnSale"
                            :value="planCounts.onSale"
                            tone="positive"
                        />
                        <AdminKpi
                            :label="msg.list.statDrafts"
                            :value="planCounts.drafts"
                            :tone="planCounts.drafts > 0 ? 'warn' : 'neutral'"
                        />
                        <AdminKpi :label="msg.list.statTenants" :value="planCounts.tenants" />
                    </AdminStatistics>
                </AdminSection>
                <AdminSection>
                    <PlanList
                        :plans="plans"
                        :versions-by-plan-id="versionsByPlanId"
                        :tenant-counts-by-plan-key="tenantCountsByPlanKey"
                        :plan-accents="props.planAccents"
                        :highlight-plan-key="highlightPlanKey"
                        @open-plan="onOpenPlan"
                        @clone-plan="onClonePlan"
                        @new-version="onNewVersionFromList"
                        @edit-draft="onEditDraftFromList"
                        @discard-draft="onDiscardDraftFromList"
                        @archive-plan="onArchivePlanFromList"
                    />
                </AdminSection>
                <PlanBundleOverview
                    :bundles="availableBundles"
                    :plans="plans"
                    :feature-registry="featureRegistry"
                />
            </template>

            <!-- V1 matrix: component comparison -->
            <PlanMatrix
                v-else-if="mode === 'matrix'"
                :plans="plans"
                :versions-by-plan-id="versionsByPlanId"
                :available-quotas="availableQuotas"
                :available-bundles="availableBundles"
                :feature-registry="featureRegistry"
                :tenant-counts-by-plan-key="tenantCountsByPlanKey"
                :plan-accents="props.planAccents"
                :loading="bulkVersionsLoading"
                @open-plan="onOpenPlan"
                @create-plan="openCreate"
                @clone-plan="onClonePlan"
            />

            <!-- Plan detail: drill-in for a single Plan (plan simulation) -->
            <PlanDetail
                v-else-if="mode === 'cockpit' && selectedPlan"
                :plan="selectedPlan"
                :versions="versions"
                :available-quotas="availableQuotas"
                :available-bundles="availableBundles"
                :feature-registry="featureRegistry"
                :impact-by-version="impactByVersion"
                :audit-rows="auditRows"
                :loading-audit="loadingAudit"
                :submit-terminate="onSubmitTerminate"
                :retirement="retirement"
                @create-draft="openCreateDraft"
                @edit-draft="openEditDraft"
                @publish="openPublish"
            />
        </AdminBody>

        <!-- Steps 2 and 3 of the wizard, as child routes. They render INSTEAD
             of the body above, and this page stays mounted while they do — see
             `plan-area-context.ts` for why that matters. -->
        <router-view />

        <!-- Create Plan master record (V1 plan simulation step 1) -->
        <PlanCreateDialog
            v-model="createDialogOpen"
            :available-templates="availableTemplates"
            :existing-plan-keys="existingPlanKeys"
            :default-basis="cloneFromPlanKey ?? 'empty'"
            :submitting="creatingPlan"
            @submit="onCreateSubmit"
            @cancel="createDialogOpen = false"
        />

        <PlanArchiveDialog
            v-model="archiveOpen"
            :target="archiveTarget"
            :error="archiveError"
            :archiving="archiving"
            @execute="executeArchive"
        />

        <PlanDiscardDraftDialog
            v-model="discardOpen"
            :target="discardTarget"
            :error="discardError"
            :discarding="discarding"
            @execute="executeDiscard"
        />

        <PlanPublishDialog
            v-model="publishOpen"
            v-model:force-regressive="forceRegressive"
            v-model:allow-zero-price="allowZeroPrice"
            :selected-plan="selectedPlan"
            :publish-target="publishTarget"
            :publishing="publishing"
            :publish-error="publishError"
            :regression-changes="regressionChanges"
            :field-label="fieldLabel"
            :format-change-value="formatChangeValue"
            @execute="executePublish"
        />

        <MfaPromptDialog
            :model-value="mfa.show.value"
            :description="mfa.description.value"
            :error="mfa.error.value"
            @update:model-value="mfa.onVisibility"
            @confirm="mfa.onConfirm"
        />
    </AdminPage>
</template>

<script setup lang="ts">
import { computed, inject, onMounted, ref, shallowRef, watch } from 'vue';
import { matchedRouteKey, useRoute, useRouter } from 'vue-router';
import { providePlanWizard, type PlanDraftEditing } from '../vue/plan-wizard.js';
import {
    planListAddress,
    planRoutesBelow,
    providePlanArea,
} from '../features/plan/plan-area-context.js';
import type { EditorFormPayload } from '../features/plan/plan-area-context.js';
import { useResource } from '../vue/resource-registry.js';
import {
    useSuperAdminEndpoints,
    useSuperAdminHttp,
    useSuperAdminManifest,
} from '../vue/use-super-admin-context.js';
import { useStandardPageRoute } from '../vue/standard-page-routes.js';
import { useVersionRetirement } from '../vue/use-version-retirement.js';
import AdminErrorBanner from '../ui/feedback/AdminErrorBanner.vue';
import AdminBody from '../ui/page/AdminBody.vue';
import { countPlans, resolvePlans } from '../client/resolve-plans.js';
import { versionOnSale } from '../client/version-sale.js';
import { availableBundle, type AvailableBundle } from '../client/available-bundle.js';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import AdminStatistics from '../ui/data/AdminStatistics.vue';
import AdminKpi from '../ui/data/AdminKpi.vue';
import type {
    FeatureCatalogEntryRow,
    PlanRow,
    PlanVersionRow,
    PlanVersionMutationResult,
} from '@saasicat/core';
import {
    buildFeatureRegistry,
    CATALOG_DEFAULT_LOCALE,
} from '../features/bundle/internal/catalog-i18n.js';
import {
    usePlans,
    usePlanVersions,
    type UsePlansResult,
    type UsePlanVersionsResult,
} from '../vue/use-plans.js';
import type { SaMessages } from '../client/i18n/index.js';
import { formatMessage } from '../client/i18n/format.js';
import { quotaKeyOfField } from '../client/version-change-fields.js';
import { storedDayOf } from '../client/installation-day.js';
import { useInstallationDays } from '../vue/use-installation-days.js';
import { useSaMessages } from '../vue/use-super-admin-i18n.js';
import PlanMatrix from '../features/plan/PlanMatrix.vue';
import PlanDetail from '../features/plan/PlanDetail.vue';
import PlanTitleEdit from '../features/plan/internal/PlanTitleEdit.vue';
import PlanList from '../features/plan/PlanList.vue';
import PlanCreateDialog, {
    type PlanCreateSubmit,
    type TemplateOption,
} from '../features/plan/PlanCreateDialog.vue';
import PlanArchiveDialog from '../internal/plans-page/PlanArchiveDialog.vue';
import PlanDiscardDraftDialog from '../internal/plans-page/PlanDiscardDraftDialog.vue';
import PlanPublishDialog from '../internal/plans-page/PlanPublishDialog.vue';
import MfaPromptDialog from '../ui/overlay/MfaPromptDialog.vue';
import { useMfaPrompt } from '../vue/use-mfa-prompt.js';
import PlanBundleOverview from '../internal/plans-page/PlanBundleOverview.vue';
import { useSuperAdminNotify } from '../quasar/notify.js';
import type {
    PlanArchiveTarget,
    PlanDiscardTarget,
    RegressionChange,
} from '../internal/plans-page/types.js';

// SuperAdmin plan management — V1 matrix overview as the default view
// (all Plans side by side), drill-in into the V3 cockpit for a single
// Plan (versions timeline + diff + Tenant impact + audit), and V2
// split-view editor as a modal for draft editing. The plan master dialog
// (create + edit) stays unchanged.

interface DiscoveryFeature {
    featureKey: string;
}
interface DiscoveryQuota {
    quotaKey: string;
    label?: string | null;
    unit?: string | null;
}
interface BundleEntry {
    bundleKey: string;
    label?: string | null;
    features: string[];
    compatiblePlanKeys?: string[] | null;
}
interface AuditRow {
    id: string;
    createdAt: string;
    action: string;
    entity: string;
    entityId: string;
    changes: Record<string, unknown> | null;
    user?: { email: string; firstName?: string; lastName?: string } | null;
    userEmail?: string | null;
}

const props = defineProps<{
    /**
     * Optional: feature label overrides. Since the catalog entry
     * integration, labels come by default from the FeatureCatalogEntries
     * (incl. i18n); this prop overrides individual keys (e.g. group).
     */
    featureRegistry?: Record<string, { label?: string; group?: string }>;
    /** Display language for feature labels from the catalog entries. */
    displayLocale?: string;
    /** Accent color per plan key for the matrix + cockpit header. */
    planAccents?: Record<string, string>;
    /** Tenant count per plan key for the matrix headers. */
    tenantCountsByPlanKey?: Record<string, number>;
}>();

const router = useRouter();
const route = useRoute();
const notify = useSuperAdminNotify();
const msg = useSaMessages('plans');
const nav = useSaMessages('nav');
const days = useInstallationDays();
// The plan detail's own strings: its header moved into this page's hero.
const planDetailMsg = useSaMessages('planDetail');
const shell = useSaMessages('shell');

// Publishing, ending a live version and purging a plan require the second
// factor on the server; each asks for the code right before its request.
const mfa = useMfaPrompt();

// Fallback for the requests this page issues directly. It resolves to the
// client the app registered via `createSuperAdminApp({ http })`, or to
// The same derivation PlanList uses for its rows, so the counts above the list
// and the list itself cannot drift apart.
const planCounts = computed(() =>
    countPlans(
        resolvePlans({
            plans: plans.value,
            versionsByPlanId: versionsByPlanId.value,
            tenantCountsByPlanKey: tenantCountsByPlanKey.value,
        }),
    ),
);

// The editor and the review render the hero themselves: their actions hang on
// state that lives in those views — the publish checklist, the force flags, the
// draft's validity — so the page steps aside rather than lifting all of it up.
//
// A step is a child of this page's own route, so one is open while the route
// goes on below that record. Vue Router provides the record to everything it
// mounts there, also through a page of the application's own around this one.
const ownRecord = inject(matchedRouteKey, null);
const viewOwnsHero = computed(() => {
    const own = route.matched.findIndex((record) => record === ownRecord?.value);
    return own !== -1 && own < route.matched.length - 1;
});

// The steps are found below the address this page answers at, whichever that
// is. A page mounted without a route has none, and answers where the shell puts
// the plans.
//
// Kept rather than read when asked: once the operator goes elsewhere the route
// is the next page's, and a save that ends after that still leads here. A
// watcher that runs after the render has ended with this page by then.
const standardPageRoute = useStandardPageRoute();
const ownAddress = () => planListAddress(route, ownRecord?.value);
const mountedAt = ref(ownAddress());
watch(ownAddress, (address) => (mountedAt.value = address), { flush: 'post' });
const planRoutes = computed(() => planRoutesBelow(mountedAt.value ?? standardPageRoute('plans')));

// One page, one heading. Every view here — the list, the matrix, a single plan
// — is a mode of the same page, so each swaps the hero's title and actions
// instead of rendering a second header underneath it. The plan detail used to
// do the latter, which put a competing <h1> on the page.
const heroTitle = computed(() => {
    if (mode.value === 'cockpit' && selectedPlan.value) return selectedPlan.value.label;
    return mode.value === 'matrix' ? msg.value.matrix.title : nav.value.pages.plans;
});

const heroSubtitle = computed(() => {
    if (mode.value !== 'cockpit' || !selectedPlan.value) return msg.value.page.subtitle;
    return selectedPlan.value.description || planDetailMsg.value.header.noDescription;
});

const detailDraftVersion = computed(
    () => versions.value.find((v) => v.publishedAt === null) ?? null,
);

// Deleting a plan is only offered while nothing depends on it: no tenants, no
// published version, no open draft.
const detailIsDeletable = computed(
    () =>
        detailDraftVersion.value === null &&
        versions.value.every((v) => v.publishedAt === null) &&
        Object.values(impactByVersion.value).every((n) => n === 0),
);

const publishDraftLabel = computed(() =>
    formatMessage(planDetailMsg.value.header.publishDraft, {
        version: detailDraftVersion.value?.version ?? '',
    }),
);
const common = useSaMessages('common');

// Transport and project from the shell, not from props. `SuperAdminEndpoints`
// says why in its own doc: the project is app-wide and constant, and a page
// that takes it as a prop lets a consumer hand this page a different one than
// its siblings read from. The http client is the shell's, so every request
// carries the app's auth without the page being told how.
const { apiBase } = useSuperAdminEndpoints();
// `useSuperAdminHttp()` falls back to `defaultHttpClient()` — never to a bare
// `fetch()`, which would drop the app's Authorization header.
const shellHttpClient = useSuperAdminHttp();
const auditOps = useResource('audit');

/** How many Plan audit entries to ask for before narrowing to one plan. */
const PLAN_AUDIT_LIMIT = 200;

const composable: UsePlansResult = usePlans({
    adminEndpoint: apiBase,
    http: shellHttpClient,
});
const {
    plans,
    loading,
    error,
    tenantCountsByPlanKey: loadedTenantCounts,
    load,
    loadTenantCounts,
    create,
    update,
    hardDelete,
} = composable;

// ─── View mode + selection ───
// Plan simulation flow: list → cockpit (plan detail); editing a draft opens
// the editor, confirming the editor opens the review ("Review & Publish").
// The editor does NOT persist — saving happens only in the review screen
// (by saving the draft there, or publishing it).
// `editor` and `review` are gone: they are routes now, and a mode nothing
// assigns is a branch nothing reaches.
type Mode = 'list' | 'matrix' | 'cockpit';
const mode = ref<Mode>('list');
const selectedPlan = ref<PlanRow | null>(null);
// Retiring a version for the subscriptions on it, where the platform serves it.
const shellManifest = useSuperAdminManifest();
const retirement = useVersionRetirement({
    plan: selectedPlan,
    manifest: computed(() => shellManifest),
    plans: useResource('plans'),
    versions: useResource('planVersions'),
    retirements: useResource('versionRetirements'),
    mfa,
});

// Synthetic (not yet persisted) PlanVersion from the editor form that the
// review screen displays. Persisted only on a review
// action.
const reviewDraft = ref<PlanVersionRow | null>(null);
// Shared error text for review actions (save + publish).
const reviewError = ref<string | null>(null);

// NEW highlight after plan create / version publish (see plan simulation).
const highlightPlanKey = ref<string | null>(null);
let highlightTimer: ReturnType<typeof setTimeout> | null = null;

function flashHighlight(planKey: string, ms = 4500): void {
    highlightPlanKey.value = planKey;
    if (highlightTimer) clearTimeout(highlightTimer);
    highlightTimer = setTimeout(() => {
        highlightPlanKey.value = null;
    }, ms);
}

// Prop stays an override; without the prop the platform-wide counters
// loaded by use-plans apply (GET …/catalog/plans/tenant-counts).
const tenantCountsByPlanKey = computed<Record<string, number>>(
    () => props.tenantCountsByPlanKey ?? loadedTenantCounts.value,
);

// ─── Plan master creation (V1 plan simulation step 1) ───
const createDialogOpen = ref(false);
const creatingPlan = ref(false);
// When started from "Plan klonen", this is the default basis (plan key).
const cloneFromPlanKey = ref<string | null>(null);

const existingPlanKeys = computed<string[]>(() => plans.value.map((p) => p.planKey));

function quotasOfVersion(v: PlanVersionRow): Record<string, number> {
    if (v.quotas && Object.keys(v.quotas).length > 0) return { ...v.quotas };
    const legacy: Record<string, number> = {};
    if (typeof v.maxUsers === 'number') legacy.users = v.maxUsers;
    if (typeof v.maxVehicles === 'number') legacy.vehicles = v.maxVehicles;
    if (typeof v.maxStorageGb === 'number') legacy.storageGb = v.maxStorageGb;
    return legacy;
}

const availableTemplates = computed<TemplateOption[]>(() =>
    plans.value
        .map<TemplateOption | null>((p) => {
            const versions = versionsByPlanId.value[p.id] ?? [];
            const live =
                versions.find((v) => v.publishedAt !== null && v.supersededAt === null) ?? null;
            if (!live) return null;
            return {
                key: p.planKey,
                label: p.label,
                features: [...live.features],
                quotas: quotasOfVersion(live),
                bundles: bundlesFullyOn(live.features),
            };
        })
        .filter((t): t is TemplateOption => t !== null),
);

function bundlesFullyOn(features: string[]): string[] {
    return availableBundles.value
        .filter((b) => b.features.length > 0 && b.features.every((f) => features.includes(f)))
        .map((b) => b.bundleKey);
}

function openCreate(): void {
    cloneFromPlanKey.value = null;
    createDialogOpen.value = true;
}

function onClonePlan(plan: PlanRow): void {
    cloneFromPlanKey.value = plan.planKey;
    createDialogOpen.value = true;
}

async function onCreateSubmit(payload: PlanCreateSubmit): Promise<void> {
    creatingPlan.value = true;
    try {
        const created: PlanRow = await create({
            planKey: payload.planKey,
            label: payload.label,
            description: payload.description === '' ? undefined : payload.description,
            sortOrder: plans.value.length * 100,
        });
        createDialogOpen.value = false;

        await reloadAllVersions();
        flashHighlight(created.planKey);
        notify(
            'positive',
            formatMessage(msg.value.page.toastPlanCreated, { planKey: created.planKey }),
        );
        await onOpenPlan(created);
        openCreateDraftWithPrefill(created, {
            features: payload.initialFeatures,
            quotas: payload.initialQuotas,
            // Bundles from the master clone are already represented in `features`
            // (set union). The active Bundle visualization in the editor detects
            // them automatically once all Bundle features are in the basket.
        });
    } finally {
        creatingPlan.value = false;
    }
}

// ─── Versions per Plan (matrix loads all, cockpit has one active selection) ───
const versionsByPlanId = ref<Record<string, PlanVersionRow[]>>({});
const bulkVersionsLoading = ref(false);

async function reloadAllVersions(): Promise<void> {
    if (plans.value.length === 0) return;
    bulkVersionsLoading.value = true;
    try {
        const http = shellHttpClient;
        const results = await Promise.all(
            plans.value.map(async (p) => {
                const r = await http(`${apiBase}/catalog/plans/${p.id}/versions`, {});
                if (r.status !== 200) return [p.id, [] as PlanVersionRow[]] as const;
                const body = (await r.json().catch(() => [])) as PlanVersionRow[];
                return [p.id, body] as const;
            }),
        );
        const next: Record<string, PlanVersionRow[]> = {};
        for (const [id, vs] of results) next[id] = vs;
        versionsByPlanId.value = next;
        if (selectedPlan.value) {
            versions.value = next[selectedPlan.value.id] ?? [];
        }
    } finally {
        bulkVersionsLoading.value = false;
    }
}

// ─── Cockpit versions (for the drill-in) ───
const versions = ref<PlanVersionRow[]>([]);
const planVersions = shallowRef<UsePlanVersionsResult | null>(null);

async function loadCockpitVersions(plan: PlanRow): Promise<void> {
    const pv = usePlanVersions({
        adminEndpoint: apiBase,
        planId: plan.id,
        http: shellHttpClient,
    });
    planVersions.value = pv;
    await pv.load();
    versions.value = pv.versions.value;
    versionsByPlanId.value = { ...versionsByPlanId.value, [plan.id]: pv.versions.value };
}

async function reloadCockpitVersions(): Promise<void> {
    if (!planVersions.value || !selectedPlan.value) return;
    await planVersions.value.load();
    versions.value = planVersions.value.versions.value;
    versionsByPlanId.value = {
        ...versionsByPlanId.value,
        [selectedPlan.value.id]: planVersions.value.versions.value,
    };
}

// ─── Cockpit audit log (optional) ───
const auditRows = ref<AuditRow[]>([]);
const loadingAudit = ref(false);

/**
 * The audit entries for one plan.
 *
 * Narrowed client-side by `entityId`, because the admin audit endpoint filters
 * by entity TYPE and not by id — `AdminAuditListFilter` has `actor`, `action`,
 * `entity`, `since` and `limit`, and nothing else. The `limit` is therefore a
 * limit on Plan entries in general, not on this plan's: a cockpit opened on an
 * old plan can come back empty while newer plans fill the window. Give the
 * endpoint an `entityId` and this becomes one line.
 */
async function loadAuditFor(plan: PlanRow): Promise<void> {
    loadingAudit.value = true;
    try {
        const entries = await auditOps.list({ entity: 'Plan', limit: PLAN_AUDIT_LIMIT });
        auditRows.value = entries.filter((entry) => entry.entityId === plan.id) as AuditRow[];
    } catch {
        auditRows.value = [];
    } finally {
        loadingAudit.value = false;
    }
}

// ─── Impact per version (heuristic from Tenant counts) ───
const impactByVersion = computed<Record<number, number>>(() => {
    // We only know the Tenant total per Plan. Without a dedicated
    // "Tenants per version" endpoint we show the total on the version on
    // sale and 0 otherwise. Consumers can replace this later via a prop once
    // the data is available.
    const result: Record<number, number> = {};
    if (!selectedPlan.value) return result;
    const onSale = versionOnSale(versions.value, new Date());
    if (onSale) {
        result[onSale.version] = tenantCountsByPlanKey.value[selectedPlan.value.planKey] ?? 0;
    }
    return result;
});

// ─── Navigation matrix ↔ cockpit ───
async function onOpenPlan(plan: PlanRow): Promise<void> {
    selectedPlan.value = plan;
    mode.value = 'cockpit';
    await Promise.all([loadCockpitVersions(plan), loadAuditFor(plan)]);
}

// "Neue Version" directly from the list row (plan simulation: pencil icon).
// Jumps into the cockpit + opens the V2 editor with the current live version
// as the basis. No create modal in between.
async function onNewVersionFromList(plan: PlanRow, basis: PlanVersionRow): Promise<void> {
    selectedPlan.value = plan;
    mode.value = 'cockpit';
    await Promise.all([loadCockpitVersions(plan), loadAuditFor(plan)]);
    // Editor with a basis clone — new version (the next version number is
    // computed in the editor itself from the existing list).
    openCreateDraftWithPrefill(plan, {
        features: [...basis.features],
        quotas: quotasOfVersion(basis),
        monthlyNet: basis.monthlyNet,
        yearlyNet: basis.yearlyNet,
        marketed: basis.marketed,
    });
}

// Editing a draft from the list sub-row: loads the cockpit composable
// for the Plan (so persistDraft → updateDraft uses the correct planVersions
// instance) and opens the editor in edit mode (editingId set).
async function onEditDraftFromList(plan: PlanRow, draft: PlanVersionRow): Promise<void> {
    selectedPlan.value = plan;
    mode.value = 'cockpit';
    await Promise.all([loadCockpitVersions(plan), loadAuditFor(plan)]);
    openEditDraft(draft, plan);
}

// The hero's detail actions only render while a plan is selected, but a
// template condition on the surrounding slot does not narrow `selectedPlan`
// inside a handler expression — a consumer's stricter build rejects it. These
// carry the guard in code, where the type checker can see it.
function onCloneSelectedPlan(): void {
    if (selectedPlan.value) onClonePlan(selectedPlan.value);
}

function onArchiveSelectedPlan(): void {
    if (selectedPlan.value) onArchivePlanFromList(selectedPlan.value, false);
}

function onBackToList(): void {
    mode.value = 'list';
    selectedPlan.value = null;
    planVersions.value = null;
    versions.value = [];
    auditRows.value = [];
}

// Inline rename of the Plan title from the plan detail screen (only allowed
// with an open draft — the UI shows the edit button accordingly).
async function onUpdatePlanFromDetail(patch: { label: string }): Promise<void> {
    if (!selectedPlan.value) return;
    try {
        const updated = await update(selectedPlan.value.id, patch);
        selectedPlan.value = updated;
    } catch (err: unknown) {
        console.error('[PlansPage] Plan rename failed', err);
    }
}

// ─── Discovery + Bundles for the editor ───
const availableFeatures = ref<DiscoveryFeature[]>([]);
const availableQuotas = ref<DiscoveryQuota[]>([]);
const availableBundles = ref<BundleEntry[]>([]);

// Curated feature labels (FeatureCatalogEntry incl. i18n) as the basis,
// wrapper overrides win per key — same resolution as BundlesPage, so that
// all consumer admin UIs label things identically.
const featureCatalogEntries = ref<FeatureCatalogEntryRow[]>([]);
const featureRegistry = computed<Record<string, { label?: string; group?: string }>>(() => ({
    ...buildFeatureRegistry(
        featureCatalogEntries.value,
        props.displayLocale ?? CATALOG_DEFAULT_LOCALE,
    ),
    ...props.featureRegistry,
}));

async function loadEditorSources(): Promise<void> {
    const http = shellHttpClient;
    try {
        const [discRes, bundlesRes, featureEntriesRes] = await Promise.all([
            http(`${apiBase}/discovery`, {}),
            http(`${apiBase}/catalog/bundles`, {}),
            http(`${apiBase}/catalog/features`, {}),
        ]);
        if (featureEntriesRes.status === 200) {
            featureCatalogEntries.value = (await featureEntriesRes
                .json()
                .catch(() => [])) as FeatureCatalogEntryRow[];
        }
        if (discRes.status === 200 || discRes.status === 304) {
            const body = (await discRes.json().catch(() => null)) as {
                features?: DiscoveryFeature[];
                quotas?: DiscoveryQuota[];
            } | null;
            availableFeatures.value = body?.features ?? [];
            availableQuotas.value = body?.quotas ?? [];
        }
        if (bundlesRes.status === 200) {
            const list = (await bundlesRes.json().catch(() => [])) as Array<{
                id: string;
                bundleKey: string;
                label?: string | null;
            }>;
            const detailed = await Promise.all(
                list.map(async (b) => {
                    const r = await http(`${apiBase}/catalog/bundles/${b.id}`, {});
                    if (r.status !== 200) return null;
                    const body = (await r.json().catch(() => null)) as {
                        bundle: { bundleKey: string; label?: string | null };
                        versions?: Array<{
                            features?: string[];
                            compatibility?: { planIds?: string[] | null } | null;
                            publishedAt: string | null;
                            supersededAt: string | null;
                            validFrom?: string | null;
                            validUntil?: string | null;
                        }>;
                    } | null;
                    if (!body) return null;
                    return availableBundle(body.bundle, body.versions ?? [], new Date());
                }),
            );
            availableBundles.value = detailed.filter((b): b is AvailableBundle => b !== null);
        }
    } catch {
        // best-effort
    }
}

// ─── Draft editor (V2) — full-screen view, no modal ───
const draftSaving = ref(false);

interface ApiErrorShape {
    status?: number;
    body?: {
        code?: string;
        message?: string;
        warnings?: Array<{ message?: string }>;
    };
}

// Translates a PlansApiError (or generic error) from the draft save into a
// clear, displayable message.
function describeDraftSaveError(err: unknown): string {
    const e = err as ApiErrorShape;
    const status = e?.status;
    const body = e?.body;
    const code = body?.code;
    if (status === 401 || status === 403) {
        return msg.value.page.errorSessionExpiredSave;
    }
    if (status === 422 && code === 'STRICT_MODE_VIOLATIONS') {
        const list = (body?.warnings ?? [])
            .map((w) => w.message)
            .filter(Boolean)
            .join(' · ');
        return formatMessage(msg.value.page.errorStrictMode, {
            details: list || msg.value.page.errorStrictModeFallback,
        });
    }
    if (status === 422 && code === 'PLAN_VERSION_REGRESSION') {
        return msg.value.page.errorDraftRegression;
    }
    if (status === 422 && body?.message) {
        // e.g. "Plan 'BASIC' already has a draft version v4 …"
        return body.message;
    }
    if (status !== undefined) {
        return (
            body?.message ?? formatMessage(msg.value.page.errorSaveFailedHttp, { status: status })
        );
    }
    return err instanceof Error
        ? formatMessage(msg.value.page.errorSaveFailedDetail, { message: err.message })
        : msg.value.page.errorSaveFailedConsole;
}
const draftEditing = ref<PlanDraftEditing | null>(null);

function todayIso(): string {
    return days.today();
}

/** Leads into the wizard with a draft of `plan`; the steps show it under no other. */
function enterWizard(plan: PlanRow, editing: PlanDraftEditing): void {
    wizard.planKey.value = plan.planKey;
    wizard.editing.value = editing;
    reviewError.value = null;
    void router.push(planRoutes.value.edit);
}

function openCreateDraft(): void {
    if (!selectedPlan.value) return;
    openCreateDraftWithPrefill(selectedPlan.value, { features: [], quotas: {} });
}

function openCreateDraftWithPrefill(
    plan: PlanRow,
    prefill: {
        features: string[];
        quotas: Record<string, number>;
        monthlyNet?: string;
        yearlyNet?: string;
        marketed?: boolean;
    },
): void {
    const nextVersion = (versions.value.reduce((m, v) => Math.max(m, v.version), 0) || 0) + 1;
    enterWizard(plan, {
        editingId: null,
        initialForm: {
            version: nextVersion,
            features: [...prefill.features].sort(),
            bundles: bundlesFullyOn(prefill.features),
            quotas: { ...prefill.quotas },
            monthlyNet: prefill.monthlyNet ?? '0.00',
            yearlyNet: prefill.yearlyNet ?? '0.00',
            changeNote: '',
            marketed: prefill.marketed ?? true,
            validFrom: todayIso(),
            validUntil: null,
        },
    });
}

function openEditDraft(row: PlanVersionRow, plan = selectedPlan.value): void {
    if (!plan) return;
    enterWizard(plan, {
        editingId: row.id,
        initialForm: {
            version: row.version,
            features: [...row.features],
            bundles: [...(row.bundles ?? [])],
            quotas: { ...row.quotas },
            monthlyNet: row.monthlyNet,
            yearlyNet: row.yearlyNet,
            changeNote: row.changeNote ?? '',
            marketed: row.marketed,
            validFrom: row.validFrom ? storedDayOf(row.validFrom) : null,
            validUntil: row.validUntil ? storedDayOf(row.validUntil) : null,
        },
    });
}

// Persists the review draft (createDraft for a new version, updateDraft for
// an existing one). Only here does the form go to the API.
async function persistDraft(): Promise<PlanVersionRow | null> {
    if (!planVersions.value || !draftEditing.value || !reviewDraft.value) return null;
    const d = reviewDraft.value;
    const body = {
        features: [...d.features],
        bundles: [...(d.bundles ?? [])],
        quotas: { ...d.quotas },
        monthlyNet: d.monthlyNet,
        yearlyNet: d.yearlyNet,
        marketed: d.marketed,
        changeNote: d.changeNote ?? '',
        validFrom: d.validFrom,
        validUntil: d.validUntil,
    };
    let result: PlanVersionMutationResult;
    if (draftEditing.value.editingId) {
        result = await planVersions.value.updateDraft(draftEditing.value.editingId, body);
    } else {
        const inTheWizard = wizard.editing.value;
        result = await planVersions.value.createDraft(body);
        // The draft exists from here on, whatever becomes of publishing it: a
        // second attempt changes it, since creating another is refused. The
        // wizard may be about another draft by the time the server answers.
        const editingId = result.planVersion.id;
        draftEditing.value = { ...draftEditing.value, editingId };
        if (inTheWizard && wizard.editing.value === inTheWizard) {
            wizard.editing.value = { ...inTheWizard, editingId };
        }
    }
    await reloadCockpitVersions();
    return result.planVersion;
}

// The review screen's save action — persists the draft and leaves the wizard
// (back to the plan detail) without publishing.
async function onReviewSaveExit(): Promise<boolean> {
    if (draftSaving.value || publishing.value) return false;
    draftSaving.value = true;
    reviewError.value = null;
    try {
        const saved = await persistDraft();
        if (!saved) return false;
        const planKey = selectedPlan.value?.planKey ?? '';
        flashHighlight(planKey);
        notify(
            'positive',
            formatMessage(msg.value.page.toastDraftSaved, {
                version: saved.version,
                planKey,
            }),
        );
        reviewDraft.value = null;
        draftEditing.value = null;
        mode.value = selectedPlan.value ? 'cockpit' : 'list';
        return true;
    } catch (err: unknown) {
        console.error('[PlansPage] Saving the draft failed', err);
        reviewError.value = describeDraftSaveError(err);
        return false;
    } finally {
        draftSaving.value = false;
    }
}

async function onReviewPublish(payload: {
    forceRegressive: boolean;
    allowZeroPrice: boolean;
}): Promise<boolean> {
    if (!planVersions.value || !reviewDraft.value || !selectedPlan.value) return false;
    if (publishing.value || draftSaving.value) return false;
    publishing.value = true;
    reviewError.value = null;
    try {
        // Persist first (the draft doesn't exist server-side yet), then publish.
        const saved = await persistDraft();
        if (!saved) return false;
        const versionsOps = planVersions.value;
        const outcome = await mfa.run(
            formatMessage(msg.value.page.mfaPublish, {
                planKey: selectedPlan.value.planKey,
                version: saved.version,
            }),
            shell.value.mfa.invalidCode,
            (code) =>
                versionsOps.publish(
                    saved.id,
                    {
                        forceRegressive: payload.forceRegressive,
                        allowZeroPrice: payload.allowZeroPrice,
                    },
                    code,
                ),
        );
        if (!outcome.done) return false;
        const result = outcome.value;
        await reloadCockpitVersions();
        const planKey = selectedPlan.value.planKey;
        flashHighlight(planKey);
        notify(
            'positive',
            formatMessage(msg.value.page.toastPlanPublished, {
                planKey,
                version: result.planVersion.version,
            }),
        );
        reviewDraft.value = null;
        draftEditing.value = null;
        mode.value = 'cockpit';
        return true;
    } catch (err: unknown) {
        console.error('[PlansPage] Publishing failed', err);
        reviewError.value = describePublishError(err);
        return false;
    } finally {
        publishing.value = false;
    }
}

// ─── Archive / hard-delete Plan (trash icon when there's no open draft) ───
const archiveOpen = ref(false);
const archiving = ref(false);
const archiveError = ref<string | null>(null);
const archiveTarget = ref<PlanArchiveTarget | null>(null);

function onArchivePlanFromList(plan: PlanRow, hasLive: boolean): void {
    archiveTarget.value = { plan, hasLive };
    archiveError.value = null;
    archiveOpen.value = true;
}

async function executeArchive(): Promise<void> {
    if (!archiveTarget.value) return;
    const { plan } = archiveTarget.value;
    archiving.value = true;
    archiveError.value = null;
    try {
        // Hard-delete is the only path: published versions block deletion
        // server-side, drafts must be removed first via the discard route.
        // The UI aborts on both before this call is even reached.
        const outcome = await mfa.run(
            formatMessage(msg.value.page.mfaPurge, { planKey: plan.planKey }),
            shell.value.mfa.invalidCode,
            (code) => hardDelete(plan.id, code),
        );
        if (!outcome.done) return;
        await reloadAllVersions();
        archiveOpen.value = false;
        notify(
            'positive',
            formatMessage(msg.value.page.toastPlanDeleted, { planKey: plan.planKey }),
        );
    } catch (err: unknown) {
        console.error('[PlansPage] Archive/purge failed', err);
        const status = (err as { status?: number })?.status;
        const body = (err as { body?: { code?: string; message?: string } })?.body;
        const errMessage = err instanceof Error ? err.message : String(err);
        if (status === 422 && body?.code === 'PLAN_HAS_PUBLISHED_VERSIONS') {
            archiveError.value = body.message ?? msg.value.page.errorPlanHasPublishedVersions;
        } else if (status === 422 && body?.code === 'PLAN_HAS_DRAFTS') {
            archiveError.value = body.message ?? msg.value.page.errorPlanHasDrafts;
        } else if (status === 422 && body?.code === 'PLAN_HARD_DELETE_NOT_IMPLEMENTED') {
            archiveError.value = msg.value.page.errorHardDeleteNotImplemented;
        } else if (status === 404) {
            archiveError.value = msg.value.page.errorPlanAlreadyRemoved;
            await reloadAllVersions();
        } else if (status !== undefined) {
            archiveError.value =
                body?.message ?? formatMessage(msg.value.page.errorOperationFailedHttp, { status });
        } else {
            archiveError.value = formatMessage(msg.value.page.errorOperationFailedDetail, {
                message: errMessage,
            });
        }
    } finally {
        archiving.value = false;
    }
}

// ─── Discard draft (plan simulation: trash icon on the row) ───
const discardOpen = ref(false);
const discarding = ref(false);
const discardError = ref<string | null>(null);
const discardTarget = ref<PlanDiscardTarget | null>(null);

function onDiscardDraftFromList(plan: PlanRow, draft: PlanVersionRow): void {
    discardTarget.value = { plan, draft };
    discardError.value = null;
    discardOpen.value = true;
}

async function executeDiscard(): Promise<void> {
    if (!discardTarget.value) return;
    const { plan, draft } = discardTarget.value;
    discarding.value = true;
    discardError.value = null;
    try {
        // Per-Plan composable on demand, because the list usually doesn't have
        // a Plan's cockpit open. Doesn't persist into `planVersions` (that's
        // the cockpit composable); afterwards we reload the bulk state so the
        // list loses the removed draft immediately.
        const pv = usePlanVersions({
            adminEndpoint: apiBase,
            planId: plan.id,
            http: shellHttpClient,
        });
        await pv.discardDraft(draft.id);
        await reloadAllVersions();
        discardOpen.value = false;
        notify(
            'positive',
            formatMessage(msg.value.page.toastDraftDiscarded, {
                version: draft.version,
                planKey: plan.planKey,
            }),
        );
    } catch (err: unknown) {
        // Full error object to the console — in the diagnostic case you can see
        // e.g. CORS preflight errors or the real network stack there.

        console.error('[PlansPage] Discard failed', err);

        const status = (err as { status?: number })?.status;
        const body = (err as { body?: { code?: string; message?: string } })?.body;
        const errMessage = err instanceof Error ? err.message : String(err);

        if (status === 422 && body?.code === 'PLAN_VERSION_ALREADY_PUBLISHED') {
            discardError.value = msg.value.page.errorVersionAlreadyPublished;
        } else if (status === 422 && body?.code === 'PLAN_VERSION_DISCARD_NOT_IMPLEMENTED') {
            discardError.value = msg.value.page.errorDiscardNotImplemented;
        } else if (status === 404) {
            discardError.value = msg.value.page.errorDraftAlreadyRemoved;
            await reloadAllVersions();
        } else if (status !== undefined) {
            discardError.value =
                body?.message ?? formatMessage(msg.value.page.errorDiscardFailedHttp, { status });
        } else {
            // No HTTP status → usually a network error / CORS preflight / failed
            // caller-side (e.g. usePlanVersions construction). Show the real
            // error message so the diagnostic path doesn't end at "HTTP ?".
            discardError.value = formatMessage(msg.value.page.errorDiscardFailedDetail, {
                message: errMessage,
            });
        }
    } finally {
        discarding.value = false;
    }
}

// ─── Terminate (end date for a published version) ───
// Called by PlanDetail.vue as a prop callback. Uses the usePlanVersions
// composable of the current cockpit so the UI state (versions ref) stays
// consistent after the call.
async function onSubmitTerminate(versionId: string, endsAt: string): Promise<boolean> {
    const versionsOps = planVersions.value;
    if (!versionsOps) {
        throw new Error('PlanVersions composable is not initialized');
    }
    const outcome = await mfa.run(
        formatMessage(msg.value.page.mfaTerminate, {
            planKey: selectedPlan.value?.planKey ?? '',
            version: versions.value.find((v) => v.id === versionId)?.version ?? '?',
        }),
        shell.value.mfa.invalidCode,
        (code) => versionsOps.terminateVersion(versionId, endsAt, code),
    );
    if (!outcome.done) return false;
    await reloadCockpitVersions();
    if (selectedPlan.value) {
        notify(
            'positive',
            formatMessage(msg.value.page.toastVersionTerminated, {
                version: versions.value.find((v) => v.id === versionId)?.version ?? '?',
            }),
        );
    }
    return true;
}

// ─── Publish ───
const publishOpen = ref(false);
const publishTarget = ref<PlanVersionRow | null>(null);
const publishing = ref(false);

// ── What the two wizard steps read ──────────────────────────────────────────
//
// The editor and the review are child routes of this one. This page stays
// mounted while they render, which is what keeps the unsaved draft alive and
// stops the catalog being loaded a second time — see `plan-area-context.ts`
// and `vue/plan-wizard.ts`.
const wizard = providePlanWizard();

providePlanArea({
    routes: planRoutes,
    plan: selectedPlan,
    versions,
    availableFeatures,
    availableQuotas,
    availableBundles,
    featureRegistry,
    tenantCounts: tenantCountsByPlanKey,
    saving: draftSaving,
    publishing,
    saveError: reviewError,
    // The wizard moved to its own routes; the persistence did not. Both steps
    // still write through the handlers this page already had, which is why the
    // review's synthetic version is assembled here rather than in the step.
    saveDraft: async (payload, editingId) => {
        stageDraft(payload, editingId);
        return await onReviewSaveExit();
    },
    publishDraft: async (payload, editingId, options) => {
        stageDraft(payload, editingId);
        return await onReviewPublish(options);
    },
});

/**
 * Adopts the step's form as the page's draft, before saving or publishing it.
 *
 * The wizard's form lives in the step and the page's write path reads
 * `reviewDraft`, so the two have to meet somewhere. They meet here, in one
 * place used by both operations: staging it inside `saveDraft` alone is what
 * made a publish before a save return at its first guard while the step
 * navigated away as though the version had gone out.
 */
function stageDraft(payload: EditorFormPayload, editingId: string | null): void {
    const nowIso = new Date().toISOString();
    draftEditing.value = { editingId, initialForm: { ...payload } };
    reviewDraft.value = {
        id: editingId ?? '',
        planId: selectedPlan.value?.planKey ?? '',
        version: payload.version,
        baseVersionId: null,
        features: [...payload.features],
        bundles: [...payload.bundles],
        quotas: { ...payload.quotas },
        monthlyNet: payload.monthlyNet,
        yearlyNet: payload.yearlyNet,
        marketed: payload.marketed,
        publishedAt: null,
        supersededAt: null,
        publishedChanges: null,
        changeNote: payload.changeNote,
        nonRegressive: true,
        validFrom: payload.validFrom,
        validUntil: payload.validUntil,
        endsAt: null,
        createdByUserId: null,
        publishedByUserId: null,
        createdAt: nowIso,
        updatedAt: nowIso,
    };
}
const forceRegressive = ref(false);
const allowZeroPrice = ref(false);
const publishError = ref<string | null>(null);
const regressionChanges = ref<RegressionChange[]>([]);

function openPublish(row: PlanVersionRow): void {
    publishTarget.value = row;
    forceRegressive.value = false;
    allowZeroPrice.value = false;
    publishError.value = null;
    regressionChanges.value = [];
    publishOpen.value = true;
}

async function executePublish(): Promise<void> {
    if (!planVersions.value || !publishTarget.value) return;
    publishing.value = true;
    publishError.value = null;
    try {
        const versionsOps = planVersions.value;
        const target = publishTarget.value;
        const outcome = await mfa.run(
            formatMessage(msg.value.page.mfaPublish, {
                planKey: selectedPlan.value?.planKey ?? '',
                version: target.version,
            }),
            shell.value.mfa.invalidCode,
            (code) =>
                versionsOps.publish(
                    target.id,
                    {
                        forceRegressive: forceRegressive.value,
                        allowZeroPrice: allowZeroPrice.value,
                    },
                    code,
                ),
        );
        if (!outcome.done) return;
        const result = outcome.value;
        await reloadCockpitVersions();
        publishOpen.value = false;
        regressionChanges.value = [];
        if (selectedPlan.value) {
            flashHighlight(selectedPlan.value.planKey);
            notify(
                'positive',
                formatMessage(msg.value.page.toastPlanPublished, {
                    planKey: selectedPlan.value.planKey,
                    version: result.planVersion.version,
                }),
            );
        }
    } catch (err: unknown) {
        publishError.value = describePublishError(err);
        const body = (err as { body?: { code?: string; changes?: unknown } }).body;
        if (body?.code === 'PLAN_VERSION_REGRESSION' && Array.isArray(body.changes)) {
            regressionChanges.value = (body.changes as RegressionChange[]).filter(
                (c) => c.direction === 'REGRESSION',
            );
        } else {
            regressionChanges.value = [];
        }
    } finally {
        publishing.value = false;
    }
}

// API field path of a regression change → catalog key of its label.
const REGRESSION_FIELD_KEYS: Record<string, keyof SaMessages['plans']['regressionFields']> = {
    monthlyNet: 'monthlyNet',
    yearlyNet: 'yearlyNet',
    'features.removed': 'featuresRemoved',
    'features.added': 'featuresAdded',
    'bundles.removed': 'bundlesRemoved',
    'bundles.added': 'bundlesAdded',
};

function fieldLabel(field: string): string {
    const key = REGRESSION_FIELD_KEYS[field];
    if (key) return msg.value.regressionFields[key];
    const quotaKey = quotaKeyOfField(field);
    if (quotaKey) return formatMessage(msg.value.regressionFields.quota, { key: quotaKey });
    return field;
}

function formatChangeValue(value: unknown): string {
    if (value === null || value === undefined || value === '') return '—';
    if (Array.isArray(value)) {
        return value.length === 0 ? '—' : (value as unknown[]).join(', ');
    }
    if (typeof value === 'object') {
        const entries = Object.entries(value as Record<string, unknown>);
        if (entries.length === 0) return '—';
        return entries.map(([k, v]) => `${k}: ${String(v)}`).join(', ');
    }
    return String(value);
}

// Translates a publish API error message into a displayable text.
// Shared by executePublish (cockpit dialog) and onReviewPublish (review
// screen).
function describePublishError(err: unknown): string {
    const status = (err as { status?: number })?.status;
    const body = (err as { body?: { code?: string; message?: string } })?.body;
    if (status === 401 || status === 403) {
        return msg.value.page.errorSessionExpiredPublish;
    }
    if (status === 422 && body?.code === 'PLAN_VERSION_REGRESSION') {
        return msg.value.page.errorPublishRegression;
    }
    if (status === 422 && body?.code === 'PLAN_VERSION_VALID_FROM_REQUIRED') {
        return msg.value.page.errorValidFromRequired;
    }
    if (status === 422 && body?.code === 'PLAN_VERSION_VALID_FROM_NOT_AFTER_PREVIOUS') {
        return msg.value.page.errorValidFromNotAfterPrevious;
    }
    if (status === 422 && body?.code === 'PLAN_VERSION_ZERO_PRICE') {
        return msg.value.page.errorZeroPrice;
    }
    return (
        body?.message ??
        formatMessage(msg.value.page.errorPublishFailedHttp, { status: status ?? '?' })
    );
}

watch(plans, async () => {
    if (plans.value.length > 0) {
        await Promise.all([reloadAllVersions(), loadTenantCounts()]);
    }
});

onMounted(async () => {
    await load();
    await Promise.all([loadEditorSources(), reloadAllVersions(), loadTenantCounts()]);
});
</script>

<style scoped>
.sa-plans {
    position: relative;
}
</style>
