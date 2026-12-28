<template>
    <AdminPage class="sa-plans">
        <AdminHero v-if="!viewOwnsHero" :title="heroTitle" :subtitle="heroSubtitle">
            <template v-if="mode === 'cockpit' && selectedPlan" #title>
                <PlanTitleEdit
                    :plan="selectedPlan"
                    :editable="detailDraftVersion !== null"
                    :rename="renamePlan"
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
                    v-if="detailIsKnown"
                    flat
                    no-caps
                    icon="content_copy"
                    :label="planDetailMsg.header.clonePlan"
                    @click="onCloneSelectedPlan"
                />
                <q-btn
                    v-if="detailIsKnown && !detailDraftVersion"
                    unelevated
                    no-caps
                    color="primary"
                    icon="add"
                    :label="planDetailMsg.header.newDraftVersion"
                    @click="openCreateDraft"
                />
                <q-btn
                    v-else-if="detailDraftVersion"
                    unelevated
                    no-caps
                    color="primary"
                    icon="bolt"
                    :label="publishDraftLabel"
                    @click="publishDialog.ask(detailDraftVersion)"
                />
            </template>
        </AdminHero>

        <AdminErrorBanner class="q-mb-md" :error="error" :retry="load" />
        <!-- Also above the wizard, whose steps compare with those versions. -->
        <AdminErrorBanner
            class="q-mb-md"
            :error="versionsUnreadable"
            :title="msg.page.versionsUnreadable"
            :retry="readAgain"
        />
        <AdminErrorBanner class="q-mb-md" :error="namesRefusal" />

        <AdminBody v-if="!viewOwnsHero" :loading="stillLoading" :loading-text="msg.page.loading">
            <!-- Default: list view (plan simulation) + Bundle overview -->
            <template v-if="mode === 'list'">
                <AdminSection>
                    <AdminStatistics :columns="4">
                        <AdminKpi :label="msg.list.statPlans" :value="planCounts.plans" />
                        <AdminKpi
                            :label="msg.list.statOnSale"
                            :value="versionsKnown ? planCounts.onSale : null"
                            tone="positive"
                        />
                        <AdminKpi
                            :label="msg.list.statDrafts"
                            :value="versionsKnown ? planCounts.drafts : null"
                            :tone="planCounts.drafts > 0 ? 'warn' : 'neutral'"
                        />
                        <AdminKpi :label="msg.list.statTenants" :value="planCounts.tenants" />
                    </AdminStatistics>
                </AdminSection>
                <AdminSection>
                    <PlanList
                        :plans="plans"
                        :versions-by-plan-id="readings.byPlanId.value"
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
                :versions-by-plan-id="readings.byPlanId.value"
                :available-quotas="availableQuotas"
                :available-bundles="availableBundles"
                :feature-registry="featureRegistry"
                :tenant-counts-by-plan-key="tenantCountsByPlanKey"
                :plan-accents="props.planAccents"
                :loading="readings.readingAll.value"
                @open-plan="onOpenPlan"
                @create-plan="openCreate"
                @clone-plan="onClonePlan"
            />

            <!-- Plan detail: drill-in for a single Plan (plan simulation) -->
            <template v-else-if="mode === 'cockpit' && selectedPlan">
                <AdminBanner
                    v-if="publishDialog.hindrance.value && !versionsUnreadable"
                    tone="warning"
                    class="q-mb-md"
                >
                    {{ publishDialog.hindrance.value }}
                </AdminBanner>
                <PlanDetail
                    v-if="detailIsKnown"
                    :plan="selectedPlan"
                    :versions="versions"
                    :available-quotas="availableQuotas"
                    :available-bundles="availableBundles"
                    :feature-registry="featureRegistry"
                    :standing-names="standingNames"
                    :tenant-count="tenantCountsByPlanKey[selectedPlan.planKey] ?? 0"
                    :audit-rows="audit.entries.value"
                    :loading-audit="audit.loading.value"
                    :audit-unreadable="audit.unreadable.value"
                    :submit-terminate="onSubmitTerminate"
                    :retirement="retirement"
                    @create-draft="openCreateDraft"
                    @edit-draft="openEditDraft"
                    @publish="publishDialog.ask"
                />
            </template>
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
            :error="createError"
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
            v-if="selectedPlan && publishTarget"
            v-model="publishOpen"
            v-model:force-regressive="consent.forceRegressive"
            v-model:allow-zero-price="consent.allowZeroPrice"
            :plan="selectedPlan"
            :draft="publishTarget"
            :predecessor="predecessorOf(versions, publishTarget)"
            :labels="publishLabels"
            :publishing="writes.publishing.value"
            :refusal="publishRefusal"
            @execute="executePublish"
            @edit-draft="editInsteadOfPublishing"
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
import { useResource } from '../vue/resource-registry.js';
import {
    useSuperAdminEndpoints,
    useSuperAdminHttp,
    useSuperAdminManifest,
} from '../vue/use-super-admin-context.js';
import { useStandardPageRoute } from '../vue/standard-page-routes.js';
import { useVersionRetirement } from '../vue/use-version-retirement.js';
import AdminBanner from '../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../ui/feedback/AdminErrorBanner.vue';
import AdminBody from '../ui/page/AdminBody.vue';
import { toAdminError } from '../client/admin-error.js';
import { countPlans, resolvePlans } from '../client/resolve-plans.js';
import { predecessorOf } from '../client/plan-predecessor.js';
import type { HintLabels } from '../client/strict-mode-hints.js';
import { availableBundle, type AvailableBundle } from '../client/available-bundle.js';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import AdminStatistics from '../ui/data/AdminStatistics.vue';
import AdminKpi from '../ui/data/AdminKpi.vue';
import type {
    DiscoveredFeature,
    FeatureCatalogEntryRow,
    PlanRow,
    PlanVersionRow,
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
import { formatMessage } from '../client/i18n/format.js';
import { storedDayOf } from '../client/installation-day.js';
import { useInstallationDays } from '../vue/use-installation-days.js';
import { useAdminErrorText, useSaMessages } from '../vue/use-super-admin-i18n.js';
import { usePlanAudit } from '../vue/use-plan-audit.js';
import { useStandingNames } from '../vue/use-standing-names.js';
import { usePlanPublishDialog } from '../vue/use-plan-publish-dialog.js';
import { usePlanVersionReadings } from '../vue/use-plan-version-readings.js';
import { usePlanVersionWrites } from '../vue/use-plan-version-writes.js';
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
import type { PlanArchiveTarget, PlanDiscardTarget } from '../internal/plans-page/types.js';

// SuperAdmin plan management — V1 matrix overview as the default view
// (all Plans side by side), drill-in into the V3 cockpit for a single
// Plan (versions timeline + diff + Tenant impact + audit), and V2
// split-view editor as a modal for draft editing. The plan master dialog
// (create + edit) stays unchanged.

type DiscoveryFeature = Pick<DiscoveredFeature, 'featureKey' | 'replaces'>;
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
    /** Tenant count per plan key. */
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
const errorText = useAdminErrorText();

// Publishing, ending a live version and purging a plan require the second
// factor on the server; each asks for the code right before its request.
const mfa = useMfaPrompt();

// The same derivation PlanList uses for its rows, so the counts above the list
// and the list itself cannot drift apart.
const planCounts = computed(() =>
    countPlans(
        resolvePlans({
            plans: plans.value,
            versionsByPlanId: readings.byPlanId.value,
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

/** Whether the versions of the open plan were read; without them nothing is said or offered. */
const detailIsKnown = computed(
    () => readings.byPlanId.value[selectedPlan.value?.id ?? ''] !== undefined,
);

// Deleting a plan is only offered while nothing depends on it: no tenants, no
// published version, no open draft.
const detailIsDeletable = computed(
    () =>
        detailIsKnown.value &&
        detailDraftVersion.value === null &&
        versions.value.every((v) => v.publishedAt === null) &&
        (tenantCountsByPlanKey.value[selectedPlan.value?.planKey ?? ''] ?? 0) === 0,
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
const audit = usePlanAudit();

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
// the editor, confirming the editor opens the review ("Check and publish").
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
/** Why the plan was not created, for the dialog that still holds what was typed. */
const createError = ref<string | null>(null);
// When started from "Copy plan", this is the default basis (plan key).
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
            const versions = readings.byPlanId.value[p.id] ?? [];
            // What is sold, else what was put together last.
            const basis =
                versions.find((v) => v.publishedAt !== null && v.supersededAt === null) ??
                [...versions].sort((a, b) => b.version - a.version)[0];
            if (!basis) return null;
            return {
                key: p.planKey,
                label: p.label,
                features: [...basis.features],
                quotas: quotasOfVersion(basis),
                bundles: bundlesFullyOn(basis.features),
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
    createError.value = null;
    createDialogOpen.value = true;
}

function onClonePlan(plan: PlanRow): void {
    cloneFromPlanKey.value = plan.planKey;
    createError.value = null;
    createDialogOpen.value = true;
}

async function onCreateSubmit(payload: PlanCreateSubmit): Promise<void> {
    creatingPlan.value = true;
    createError.value = null;
    let created: PlanRow;
    try {
        created = await create({
            planKey: payload.planKey,
            label: payload.label,
            description: payload.description === '' ? undefined : payload.description,
            sortOrder: plans.value.length * 100,
        });
    } catch (err: unknown) {
        createError.value = errorText(err);
        return;
    } finally {
        creatingPlan.value = false;
    }
    createDialogOpen.value = false;
    flashHighlight(created.planKey);
    notify(
        'positive',
        formatMessage(msg.value.page.toastPlanCreated, { planKey: created.planKey }),
    );
    // A plan just created has no versions, so its first one can be put together
    // even where they cannot be read; the page says that they could not.
    await onOpenPlan(created);
    if (selectedPlan.value?.id !== created.id) return;
    openCreateDraftWithPrefill(created, {
        features: payload.initialFeatures,
        quotas: payload.initialQuotas,
        // Bundles from the master clone are already represented in `features`
        // (set union). The active Bundle visualization in the editor detects
        // them automatically once all Bundle features are in the basket.
    });
}

// ─── The versions: of all plans for list and matrix, of one for its page ───
const versionsOf = (planId: string): UsePlanVersionsResult =>
    usePlanVersions({ adminEndpoint: apiBase, planId, http: shellHttpClient });
const readings = usePlanVersionReadings(versionsOf);
const versions = computed<PlanVersionRow[]>(
    () => readings.byPlanId.value[selectedPlan.value?.id ?? ''] ?? [],
);
/** What can be done with the versions of the open plan; each time one is opened it is another. */
const planVersions = shallowRef<UsePlanVersionsResult | null>(null);

const versionsKnown = computed(() =>
    plans.value.every(({ id }) => readings.byPlanId.value[id] !== undefined),
);

/** Why versions this page needs could not be read, or `null`. */
const versionsUnreadable = computed<Error | null>(() => {
    const needed = selectedPlan.value ? [selectedPlan.value] : plans.value;
    const unreadable = needed.find(({ id }) => readings.unreadable.value[id]);
    return unreadable ? (readings.unreadable.value[unreadable.id] ?? null) : null;
});

const stillLoading = computed(() => {
    if (!selectedPlan.value) return loading.value && plans.value.length === 0;
    return !detailIsKnown.value && !versionsUnreadable.value;
});

/** Reads what the page of the open plan shows; whether that plan is still open, and was read. */
async function readOpenPlan(): Promise<boolean> {
    const plan = selectedPlan.value;
    const opened = planVersions.value;
    if (!plan || !opened) return false;
    const unreadable = await readings.read(plan);
    if (unreadable || planVersions.value !== opened) return false;
    void audit.load(plan, versions.value);
    return true;
}

async function readAgain(): Promise<void> {
    if (selectedPlan.value) await readOpenPlan();
    else await load();
}

// ─── Navigation matrix ↔ cockpit ───
async function onOpenPlan(plan: PlanRow): Promise<boolean> {
    selectedPlan.value = plan;
    planVersions.value = versionsOf(plan.id);
    mode.value = 'cockpit';
    publishDialog.hindrance.value = null;
    audit.clear();
    return readOpenPlan();
}

// "Neue Version" directly from the list row (plan simulation: pencil icon).
// Jumps into the cockpit + opens the V2 editor with the current live version
// as the basis. No create modal in between.
async function onNewVersionFromList(plan: PlanRow, basis: PlanVersionRow): Promise<void> {
    if (!(await onOpenPlan(plan))) return;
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
// for the Plan (so a save goes to the right plan's versions) and opens the
// editor in edit mode (editingId set).
async function onEditDraftFromList(plan: PlanRow, draft: PlanVersionRow): Promise<void> {
    if (!(await onOpenPlan(plan))) return;
    // The list may be older than what was just read; a form filled from it
    // would write back over what somebody else has stored since.
    openEditDraft(versions.value.find(({ id }) => id === draft.id) ?? draft, plan);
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
    audit.clear();
}

// Inline rename of the Plan title from the plan detail screen (only allowed
// with an open draft — the UI shows the edit button accordingly).
// Answers why it was refused, for the field that still holds the name; the
// field is gone once the operator has left the plan or opened its draft, so it
// is said aloud then.
async function renamePlan(label: string): Promise<string | null> {
    const plan = selectedPlan.value;
    const opened = planVersions.value;
    if (!plan) return null;
    try {
        const renamed = await update(plan.id, { label });
        if (selectedPlan.value?.id === plan.id) selectedPlan.value = renamed;
        return null;
    } catch (err: unknown) {
        const reason = errorText(err);
        if (planVersions.value === opened && !viewOwnsHero.value) return reason;
        const { refusedElsewhere } = msg.value.page;
        notify('negative', formatMessage(refusedElsewhere, { plan: plan.label, reason }));
        return null;
    }
}

// ─── Discovery + Bundles for the editor ───
const availableFeatures = ref<DiscoveryFeature[]>([]);
const availableQuotas = ref<DiscoveryQuota[]>([]);
const availableBundles = ref<BundleEntry[]>([]);

// Curated feature labels (FeatureCatalogEntry incl. i18n) as the basis,
// wrapper overrides win per key — same resolution as BundlesPage, so that
// all consumer admin UIs label things identically.
// `null` while they are not known.
const featureCatalogEntries = ref<FeatureCatalogEntryRow[] | null>(null);
const featureRegistry = computed<Record<string, { label?: string; group?: string }>>(() => ({
    ...buildFeatureRegistry(
        featureCatalogEntries.value ?? [],
        props.displayLocale ?? CATALOG_DEFAULT_LOCALE,
    ),
    ...props.featureRegistry,
}));

const { names: standingNames, refusal: namesRefusal } = useStandingNames({
    declared: () => availableFeatures.value,
    catalogued: () => featureCatalogEntries.value,
});

async function loadEditorSources(): Promise<void> {
    const http = shellHttpClient;
    try {
        const [discRes, bundlesRes, featureEntriesRes] = await Promise.all([
            http(`${apiBase}/discovery`, {}),
            http(`${apiBase}/catalog/bundles`, {}),
            http(`${apiBase}/catalog/features`, {}),
        ]);
        if (featureEntriesRes.status === 200) {
            // SAFETY: the platform's own route answers with these rows; a body
            // that cannot be read is `null`, which says that they are not known.
            featureCatalogEntries.value = (await featureEntriesRes.json().catch(() => null)) as
                FeatureCatalogEntryRow[] | null;
        } else if (featureEntriesRes.status === 404 && shellManifest) {
            // This installation keeps no entries. The manifest carries the
            // features as they are granted, and says which are planned only.
            featureCatalogEntries.value = [];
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
const wizard = providePlanWizard();
const writes = usePlanVersionWrites({
    plan: selectedPlan,
    operations: planVersions,
    versions,
    reload: readings.read,
    wizard,
    mfa,
    notify,
    written: (plan) => {
        flashHighlight(plan.planKey);
        if (selectedPlan.value?.id === plan.id) void audit.load(plan, versions.value);
    },
    isShown: (plan) => viewOwnsHero.value && wizard.planKey.value === plan.planKey,
});

function todayIso(): string {
    return days.today();
}

/** Leads into the wizard with a draft of `plan`; the steps show it under no other. */
function enterWizard(plan: PlanRow, editing: PlanDraftEditing): void {
    wizard.planKey.value = plan.planKey;
    wizard.editing.value = editing;
    writes.forget();
    publishDialog.hindrance.value = null;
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

/** What a plan or a draft answers that somebody else removed. */
const NOT_FOUND = 404;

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
        archiveOpen.value = false;
        if (selectedPlan.value?.id === plan.id) onBackToList();
        notify(
            'positive',
            formatMessage(msg.value.page.toastPlanDeleted, { planKey: plan.planKey }),
        );
    } catch (err: unknown) {
        if (toAdminError(err).status === NOT_FOUND) {
            archiveError.value = msg.value.page.errorPlanAlreadyRemoved;
            if (selectedPlan.value?.id === plan.id) onBackToList();
            await load();
        } else {
            archiveError.value = errorText(err);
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
        await versionsOf(plan.id).discardDraft(draft.id);
        await readings.read(plan);
        discardOpen.value = false;
        notify(
            'positive',
            formatMessage(msg.value.page.toastDraftDiscarded, {
                version: draft.version,
                planKey: plan.planKey,
            }),
        );
    } catch (err: unknown) {
        if (toAdminError(err).status === NOT_FOUND) {
            discardError.value = msg.value.page.errorDraftAlreadyRemoved;
            await readings.read(plan);
        } else {
            discardError.value = errorText(err);
        }
    } finally {
        discarding.value = false;
    }
}

// ─── Terminate (end date for a published version) ───
// Called by PlanDetail.vue as a prop callback; resolves `false` where no code
// was given, and rejects with the refusal, which its dialog shows.
async function onSubmitTerminate(versionId: string, endsAt: string): Promise<boolean> {
    const plan = selectedPlan.value;
    const operations = planVersions.value;
    if (!plan || !operations) return false;
    const version = versions.value.find(({ id }) => id === versionId)?.version ?? '?';
    const outcome = await mfa.run(
        formatMessage(msg.value.page.mfaTerminate, { planKey: plan.planKey, version }),
        shell.value.mfa.invalidCode,
        (code) => operations.terminateVersion(versionId, endsAt, code),
    );
    if (!outcome.done) return false;
    if (planVersions.value === operations) await readOpenPlan();
    else await readings.read(plan);
    notify('positive', formatMessage(msg.value.page.toastVersionTerminated, { version }));
    return true;
}

// ─── Publish ───
const publishDialog = usePlanPublishDialog({
    plan: selectedPlan,
    versions,
    reload: readings.read,
    writes,
});
const {
    open: publishOpen,
    target: publishTarget,
    consent,
    refusal: publishRefusal,
    confirm: executePublish,
} = publishDialog;

const publishLabels = computed<HintLabels>(() => ({
    features: Object.fromEntries(
        Object.entries(featureRegistry.value).map(([key, meta]) => [key, meta.label]),
    ),
    quotas: Object.fromEntries(
        availableQuotas.value.map(({ quotaKey, label }) => [quotaKey, label ?? undefined]),
    ),
}));

function editInsteadOfPublishing(): void {
    publishOpen.value = false;
    if (publishTarget.value) openEditDraft(publishTarget.value);
}

// ── What the two wizard steps read ──────────────────────────────────────────
//
// The editor and the review are child routes of this one. This page stays
// mounted while they render, which is what keeps the unsaved draft alive and
// stops the catalog being loaded a second time — see `plan-area-context.ts`
// and `vue/plan-wizard.ts`.

providePlanArea({
    routes: planRoutes,
    plan: selectedPlan,
    versions,
    availableFeatures,
    availableQuotas,
    availableBundles,
    featureRegistry,
    standingNames,
    tenantCounts: tenantCountsByPlanKey,
    saving: writes.saving,
    publishing: writes.publishing,
    saveError: writes.refusal,
    findings: writes.findings,
    // The wizard moved to its own routes; the persistence did not. Both steps
    // still write through what this page provides.
    saveDraft: writes.save,
    publishDraft: writes.saveAndPublish,
});

watch(plans, async () => {
    if (plans.value.length > 0) {
        await Promise.all([readings.readAll(plans.value), loadTenantCounts()]);
    }
});

onMounted(async () => {
    await load();
    await Promise.all([loadEditorSources(), readings.readAll(plans.value), loadTenantCounts()]);
});
</script>

<style scoped>
.sa-plans {
    position: relative;
}
</style>
