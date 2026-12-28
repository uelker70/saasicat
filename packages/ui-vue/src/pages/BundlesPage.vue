<template>
    <AdminPage class="sa-bundles">
        <AdminHero :title="nav.pages.bundles" :subtitle="msg.header.subtitle">
            <template #actions>
                <BundlesToolbar
                    :loading="loading"
                    :display-locale="displayLocale"
                    :locales="locales"
                    @create="openCreatePanel"
                    @refresh="reload"
                    @update:display-locale="(value) => (displayLocale = value)"
                />
            </template>
        </AdminHero>

        <AdminBody>
            <AdminErrorBanner :error="error" />
            <AdminErrorBanner :error="namesRefusal" />

            <AdminSection>
                <BundlesKpis
                    :bundles-total="bundles.length"
                    :on-sale-count="onSaleCount"
                    :scheduled-bundles-count="scheduledBundlesCount"
                    :total-scheduled-versions="totalScheduledVersions"
                    :total-draft-versions="totalDraftVersions"
                    :translated-count="translatedCount"
                    :locales-count="locales.length"
                />
            </AdminSection>

            <AdminSection class="sa-bundles__filter">
                <BundlesFilterBar
                    v-model:query="query"
                    v-model:status-filter="statusFilter"
                    class="q-mb-md"
                    :status-filter-options="statusFilterOptions"
                />

                <!-- Inline creation (collapsible panel, replaces the former dialog modal) -->
                <BundleCreatePanel
                    v-if="createOpen"
                    class="q-mb-sm"
                    :available-features="snapshot?.features ?? []"
                    :available-quotas="snapshot?.quotas ?? []"
                    :plans="plans"
                    :live-plan-versions="livePlanVersions"
                    :feature-registry="featureRegistryResolved"
                    :quota-registry="quotaRegistryResolved"
                    :existing-bundle-keys="existingBundleKeys"
                    :create="bundlesOps.create"
                    :create-draft="versionsOps.createDraft"
                    @cancel="createOpen = false"
                    @created="onWizardCreated"
                />

                <AdminErrorBanner class="q-mb-sm" :error="actionError" />

                <AdminBanner v-if="bundles.length === 0 && !loading && !error" tone="info">
                    {{ msg.page.emptyBefore }} <strong>{{ msg.header.newBundle }}</strong>
                    {{ msg.page.emptyAfter }}
                </AdminBanner>

                <BundleAccordionList
                    :filtered-bundles="filteredBundles"
                    :bundles-total="bundles.length"
                    :open-key="openKey"
                    :aggregate-of="aggregateOf"
                    :i18n-locale-count="i18nLocaleCount"
                    @toggle="toggle"
                    @delete-bundle="confirmDelete"
                >
                    <template #detail="{ bundle }">
                        <BundleDetailPanel
                            v-model:edit-form="editForm"
                            :bundle="bundle"
                            :i18n-draft="i18nDraft"
                            :translatable-locales="translatableLocales"
                            :edit-submitting="editSubmitting"
                            :edit-error="editError"
                            :detail-versions="detailVersions"
                            :selected-version-id="selectedVersionIdByBundle[bundle.id] ?? null"
                            :selected-version="selectedVersion"
                            :available-features="snapshot?.features ?? []"
                            :available-quotas="snapshot?.quotas ?? []"
                            :plans="plans"
                            :live-plan-versions="livePlanVersions"
                            :feature-registry="featureRegistryResolved"
                            :quota-registry="quotaRegistryResolved"
                            :inline-editor-saving="inlineEditorSaving"
                            :inline-editor-error="inlineEditorError"
                            @set-i18n="setI18n"
                            @submit-edit="submitEdit"
                            @select-version="onSelectVersion"
                            @add-version="onAddVersion"
                            @inline-save="onInlineSave"
                            @discard-version="onDiscardVersion"
                            @publish-version="onPublishVersion"
                        >
                            <template #below-editor>
                                <StrictModeHints
                                    :warnings="warningsAbout(selectedVersion?.id)"
                                    :labels="hintLabels"
                                    dismissible
                                />
                            </template>
                        </BundleDetailPanel>
                    </template>
                </BundleAccordionList>
            </AdminSection>
        </AdminBody>

        <!-- Publish confirmation modal -->
        <BundleVersionPublishDialog
            v-if="detailBundle && publishOpen && publishDraft"
            v-model="publishOpen"
            :bundle-key="detailBundle.bundleKey"
            :draft="publishDraft"
            :previous="publishPrevious"
            :warnings="warningsAbout(publishDraft.id)"
            :labels="hintLabels"
            :quota-units="quotaUnits"
            :classify-diff="classifyDiff"
            :submit="onPublishSubmit"
            @submitted="onPublishSubmitted"
        />

        <BundleRetireDialog :flow="retirement" />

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
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useSuperAdminManifest } from '../vue/use-super-admin-context.js';
import { classifyBundleVersionDiff } from '@saasicat/core';
import { useResource } from '../vue/resource-registry.js';
import type { ResourceOverride } from '../vue/resource-registry.js';
import type {
    bundlesResource,
    bundleVersionsResource,
} from '../client/resources/bundles.resource.js';
import type { bundleVersionRetirementsResource } from '../client/resources/bundle-version-retirements.resource.js';
import type { catalogResource } from '../client/resources/catalog.resource.js';
import type { planVersionsResource, plansResource } from '../client/resources/plans.resource.js';
import { findLatestLive } from '../vue/use-live-plan-versions.js';
import type { discoveryResource } from '../client/resources/discovery.resource.js';
import {
    strictModeWarningsIn,
    type HintLabels,
    type KeyLabels,
} from '../client/strict-mode-hints.js';
import { versionChangesIn } from '../client/version-changes.js';
import AdminBanner from '../ui/feedback/AdminBanner.vue';
import AdminErrorBanner from '../ui/feedback/AdminErrorBanner.vue';
import type {
    BundleRow,
    BundleVersionMutationResult,
    BundleVersionRow,
    CatalogEntryI18n,
    DiscoverySnapshot,
    FeatureCatalogEntryRow,
    PlanRow,
    PlanVersionRow,
    QuotaCatalogEntryRow,
    StrictModeWarning,
    UpdateBundleVersionDraftData,
} from '@saasicat/core';

import BundleRetireDialog from '../features/bundle/BundleRetireDialog.vue';
import BundleVersionPublishDialog from '../features/bundle/BundleVersionPublishDialog.vue';
import StrictModeHints from '../features/version-draft/StrictModeHints.vue';
import MfaPromptDialog from '../ui/overlay/MfaPromptDialog.vue';
import { useMfaPrompt } from '../vue/use-mfa-prompt.js';
import { useStandingNames } from '../vue/use-standing-names.js';
import {
    provideBundleVersionRetirement,
    useBundleVersionRetirement,
} from '../vue/use-bundle-version-retirement.js';
import BundleCreatePanel from '../features/bundle/internal/BundleCreatePanel.vue';
import type { FeatureMeta } from '../features/bundle/internal/BundleFeaturesEditor.vue';
import {
    buildFeatureRegistry,
    buildQuotaRegistry,
    type QuotaMeta,
} from '../features/bundle/internal/catalog-i18n.js';
import {
    bundleAggregate,
    bundleVersionStatus,
    bundleVersionsSorted,
    type BundleAggregate,
    type BundleVersionUiStatus,
} from '../features/bundle/internal/bundle-version-status';
import { formatMessage } from '../client/i18n/format.js';
import { versionOnSale } from '../client/version-sale.js';
import { useAdminErrorText, useSaMessages } from '../vue/use-super-admin-i18n.js';
import { useSuperAdminConfirm } from '../quasar/confirm.js';
import { useSuperAdminNotify } from '../quasar/notify.js';
import BundleAccordionList from '../internal/bundles-page/BundleAccordionList.vue';
import BundleDetailPanel from '../internal/bundles-page/BundleDetailPanel.vue';
import BundlesFilterBar from '../internal/bundles-page/BundlesFilterBar.vue';
import AdminBody from '../ui/page/AdminBody.vue';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import BundlesToolbar from '../internal/bundles-page/BundlesToolbar.vue';
import BundlesKpis from '../internal/bundles-page/BundlesKpis.vue';
import type {
    BundleEditForm,
    BundlesStatusFilter,
    BundlesStatusFilterOption,
} from '../internal/bundles-page/types.js';

// Platform standard page: the add-ons, with their versions edited in place. The
// page reads the add-ons, their versions and the plans they go with itself; an
// application that mounts it hands it no data.

/**
 * What an app may change about this page.
 *
 * One object rather than 6 props, per AP3 §3.2: a page's contract is
 * `resources`, `params` and `options`, whatever the number of knobs behind
 * the last one.
 */
export interface BundlesPageOptions {
    /**
     * Locales a catalog entry may be written in.
     *
     * Defaults to the manifest's `project.availableLocales`, which is where
     * the shell already has it — an app only passes this when it wants a
     * narrower pool than its own configuration declares.
     */
    activeLocales?: string[];
    /**
     * Optional manual feature label/group mapping. Overrides the labels
     * derived from the catalog (rarely needed).
     */
    featureRegistry?: Record<string, FeatureMeta>;
}

const DEFAULT_LOCALE = 'de';

const props = defineProps<{
    /**
     * Override the bundle resources for this page only — a different host,
     * or one operation wrapped. Layered over the app's own override; see
     * AP3 §3.2.
     */
    resources?: {
        bundles?: ResourceOverride<(typeof bundlesResource)['ops']>;
        bundleVersions?: ResourceOverride<(typeof bundleVersionsResource)['ops']>;
        catalog?: ResourceOverride<(typeof catalogResource)['ops']>;
        plans?: ResourceOverride<(typeof plansResource)['ops']>;
        planVersions?: ResourceOverride<(typeof planVersionsResource)['ops']>;
        discovery?: ResourceOverride<(typeof discoveryResource)['ops']>;
        bundleVersionRetirements?: ResourceOverride<
            (typeof bundleVersionRetirementsResource)['ops']
        >;
    };
    /** Presentation and capability. Never data, never a callback. */
    options?: BundlesPageOptions;
}>();

// ── The data layer, reached by name ──────────────────────────────────────────
//
// This page took THIRTY-THREE props, ten of them callbacks, and every consumer
// wired four composables by hand to produce them — `useBundles`,
// `useBundleVersionsMap`, `useCatalogEntries`, `usePlanVersions` — plus a
// snapshot loader. All five read endpoints these resources already declare.
const bundlesOps = useResource('bundles', props.resources?.bundles);
const versionsOps = useResource('bundleVersions', props.resources?.bundleVersions);
const catalogOps = useResource('catalog', props.resources?.catalog);
const plansOps = useResource('plans', props.resources?.plans);
const planVersionsOps = useResource('planVersions', props.resources?.planVersions);
const discoveryOps = useResource('discovery', props.resources?.discovery);

const bundles = ref<BundleRow[]>([]);
const plans = ref<PlanRow[]>([]);
const livePlanVersions = ref<Record<string, PlanVersionRow | null>>({});
const featureCatalog = ref<FeatureCatalogEntryRow[]>([]);
const quotaCatalog = ref<QuotaCatalogEntryRow[]>([]);
const versionsByBundle = ref<Record<string, BundleVersionRow[]>>({});
const snapshot = ref<DiscoverySnapshot | null>(null);
const loading = ref(false);
const error = ref<unknown>(null);

/**
 * Every version of every bundle, for the KPIs and the status filter.
 *
 * The detail pane loads one bundle's versions on demand; without this map the
 * tiles counted only the open bundle and read zero for everything else.
 */
async function loadVersionsMap(rows: readonly BundleRow[]): Promise<void> {
    const pairs = await Promise.all(
        rows.map(async (row) => [row.id, await versionsOps.listForBundle(row.id)] as const),
    );
    versionsByBundle.value = Object.fromEntries(pairs);
}

/**
 * The live version of every plan, for the Plan↔Bundle overlap check in the
 * compat picker. A map that is never filled turns the warning off without
 * anything on screen looking wrong. One plan failing to load does not take the
 * others with it.
 */
async function loadLivePlanVersions(planRows: PlanRow[]): Promise<void> {
    const entries = await Promise.all(
        planRows.map(async (plan) => {
            try {
                return [
                    plan.planKey,
                    findLatestLive(await planVersionsOps.listForPlan(plan.id)),
                ] as const;
            } catch (err) {
                console.warn(
                    `BundlesPage: loading the versions of plan '${plan.planKey}' failed`,
                    err,
                );
                return [plan.planKey, null] as const;
            }
        }),
    );
    livePlanVersions.value = Object.fromEntries(entries);
}

async function reload(): Promise<void> {
    loading.value = true;
    error.value = null;
    try {
        const [rows, planRows, features, quotas, read] = await Promise.all([
            bundlesOps.list(),
            plansOps.list(),
            catalogOps.features(),
            catalogOps.quotas(),
            discoveryOps.read(null),
        ]);
        bundles.value = rows;
        plans.value = planRows;
        featureCatalog.value = features;
        quotaCatalog.value = quotas;
        if (read.status === 'loaded') snapshot.value = read.snapshot;
        await Promise.all([loadVersionsMap(rows), loadLivePlanVersions(planRows)]);
    } catch (err) {
        error.value = err;
    } finally {
        loading.value = false;
    }
}

onMounted(() => void reload());

const msg = useSaMessages('bundles');
const nav = useSaMessages('nav');
const common = useSaMessages('common');
const shell = useSaMessages('shell');
const mfa = useMfaPrompt();
const askConfirm = useSuperAdminConfirm();
const notify = useSuperAdminNotify();
const errorText = useAdminErrorText();

// The pool this project declares, unless the app narrows it. Read here rather
// than taken as a required prop: the shell already holds the manifest, and a
// consumer passing it back was the last reason its wrapper existed.
const manifest = useSuperAdminManifest();
const locales = computed(
    () => props.options?.activeLocales ?? manifest?.project?.availableLocales ?? [DEFAULT_LOCALE],
);
const translatableLocales = computed(() => locales.value.filter((l) => l !== DEFAULT_LOCALE));

// ─── Display language for feature/quota labels (creation + detail) ───
const displayLocale = ref(DEFAULT_LOCALE);

// Catalog-derived registries in the chosen display language; a
// manually passed `featureRegistry` takes precedence (override).
const featureRegistryResolved = computed<Record<string, FeatureMeta>>(() => ({
    ...buildFeatureRegistry(featureCatalog.value, displayLocale.value),
    ...props.options?.featureRegistry,
}));
const quotaRegistryResolved = computed<Record<string, QuotaMeta>>(() =>
    buildQuotaRegistry(quotaCatalog.value, displayLocale.value),
);

const query = ref('');

// ─── Status filter + KPI aggregates across all bundles ───
const statusFilter = ref<BundlesStatusFilter>('all');

function versionsOf(bundleId: string): BundleVersionRow[] {
    // The versions of all bundles are read together; until they hold the open
    // bundle's, those read for it alone stand in.
    const fromMap = versionsByBundle.value[bundleId];
    if (fromMap && fromMap.length > 0) return fromMap;
    if (openKey.value === bundleId) return detailVersions.value;
    return fromMap ?? [];
}

function aggregateOf(b: BundleRow): BundleAggregate {
    return bundleAggregate(versionsOf(b.id), b.deletedAt);
}

function versionsIn(b: BundleRow, status: BundleVersionUiStatus): number {
    return versionsOf(b.id).filter((v) => bundleVersionStatus(v) === status).length;
}

/**
 * A draft and a scheduled version may stand beside the one on sale, so an add-on
 * is found by having one; the other states are those of the add-on as a whole.
 */
function matchesStatus(b: BundleRow, filter: BundlesStatusFilter): boolean {
    if (filter === 'all') return true;
    if (filter === 'draft' || filter === 'scheduled') return versionsIn(b, filter) > 0;
    return aggregateOf(b).status === filter;
}

const filteredBundles = computed(() => {
    const q = query.value?.trim().toLowerCase() ?? '';
    return bundles.value.filter((b) => {
        if (q && !b.bundleKey.toLowerCase().includes(q) && !b.label.toLowerCase().includes(q)) {
            return false;
        }
        return matchesStatus(b, statusFilter.value);
    });
});

function i18nLocaleCount(b: BundleRow): number {
    return Object.keys(b.i18n ?? {}).length;
}
const translatedCount = computed(() => bundles.value.filter((b) => i18nLocaleCount(b) > 0).length);

const onSaleCount = computed(
    () => bundles.value.filter((b) => aggregateOf(b).status === 'on-sale').length,
);
const scheduledBundlesCount = computed(
    () => bundles.value.filter((b) => versionsIn(b, 'scheduled') > 0).length,
);
const totalOf = (status: BundleVersionUiStatus): number =>
    bundles.value.reduce((total, b) => total + versionsIn(b, status), 0);
const totalDraftVersions = computed(() => totalOf('draft'));
const totalScheduledVersions = computed(() => totalOf('scheduled'));

// ─── Inline creation panel (5 sections, at the top of the list) ───
const createOpen = ref(false);

/** For the bundle-key conflict check in the wizard. */
const existingBundleKeys = computed(() => bundles.value.map((b) => b.bundleKey));

const statusFilterOptions = computed<BundlesStatusFilterOption[]>(() => [
    { label: msg.value.filter.all, value: 'all' },
    { label: msg.value.filter.onSale, value: 'on-sale' },
    { label: msg.value.filter.scheduled, value: 'scheduled' },
    { label: msg.value.filter.draft, value: 'draft' },
    { label: msg.value.filter.offSale, value: 'off-sale' },
    { label: msg.value.filter.retired, value: 'retired' },
]);

function openCreatePanel(): void {
    createOpen.value = true;
}

async function onWizardCreated(bundle: BundleRow): Promise<void> {
    // Creation wrote the root + v1 draft in a single atom. Close the
    // panel, reload the list, then expand the freshly created bundle
    // so the user can keep working directly in the inline editor.
    createOpen.value = false;
    await reload();
    if (openKey.value !== bundle.id) {
        openKey.value = null;
        const next = bundles.value.find((b) => b.id === bundle.id);
        if (next) await toggle(next);
    }
}

// ─── Accordion / detail ───
const openKey = ref<string | null>(null);
const detailVersions = ref<BundleVersionRow[]>([]);
const editForm = ref<BundleEditForm>({
    label: '',
    description: '',
    icon: '',
    sortOrder: 0,
});
const i18nDraft = ref<CatalogEntryI18n>({});
const editSubmitting = ref(false);
const editError = ref<unknown>(null);
/** What went wrong with an add-on as a whole: opening it, or deleting it. */
const actionError = ref<unknown>(null);

let isLeft = false;
onBeforeUnmount(() => {
    isLeft = true;
});

/** Whether the operator sees the add-on's form, and so what is said there. */
const isOnScreen = (bundleId: string): boolean => !isLeft && openKey.value === bundleId;

const detailBundle = computed<BundleRow | null>(
    () => bundles.value.find((b) => b.id === openKey.value) ?? null,
);

// Retiring a version of the open add-on for the bookings on it, where the
// platform serves it. Provided rather than handed down: the version's status,
// three components below, is where it is offered.
const retirement = useBundleVersionRetirement({
    versions: detailVersions,
    manifest: computed(() => manifest),
    retirements: useResource('bundleVersionRetirements', props.resources?.bundleVersionRetirements),
    mfa,
});
provideBundleVersionRetirement(retirement);

/**
 * Reloads one bundle's versions into BOTH places the page reads them from.
 *
 * `versionsOf()` prefers the aggregate map — the KPIs and the status filter
 * are computed over it — and the detail pane reads `detailVersions`. A
 * mutation that refreshed only the pane left the totals on the pre-mutation
 * list until the whole page was reloaded.
 */
async function refreshVersions(bundleId: string): Promise<BundleVersionRow[]> {
    const rows = await versionsOps.listForBundle(bundleId);
    // The operator may have opened another add-on while the answer was on its way.
    if (openKey.value === bundleId) detailVersions.value = rows;
    versionsByBundle.value = { ...versionsByBundle.value, [bundleId]: rows };
    return rows;
}

async function toggle(bundle: BundleRow): Promise<void> {
    if (openKey.value === bundle.id) {
        openKey.value = null;
        return;
    }
    openKey.value = bundle.id;
    editForm.value = {
        label: bundle.label,
        description: bundle.description ?? '',
        icon: bundle.icon ?? '',
        sortOrder: bundle.sortOrder,
    };
    i18nDraft.value = JSON.parse(JSON.stringify(bundle.i18n ?? {})) as CatalogEntryI18n;
    detailVersions.value = [];
    editorRefusal.value = null;
    editError.value = null;
    actionError.value = null;
    try {
        const rows = await refreshVersions(bundle.id);
        if (!selectedIdOf(bundle.id)) selectDefaultVersion(bundle.id, rows);
    } catch (err) {
        if (openKey.value !== bundle.id) return;
        // Left open, it would show an add-on without versions, and a new one
        // copies what is on sale.
        openKey.value = null;
        actionError.value = err;
    }
}

function setI18n(locale: string, field: 'label' | 'description', value: string): void {
    const next: CatalogEntryI18n = { ...i18nDraft.value };
    const entry = { ...next[locale] };
    if (value) {
        entry[field] = value;
    } else {
        delete entry[field];
    }
    next[locale] = entry;
    i18nDraft.value = next;
}

async function submitEdit(): Promise<void> {
    const bundle = detailBundle.value;
    if (!bundle) return;
    editSubmitting.value = true;
    editError.value = null;
    try {
        const saved = await bundlesOps.update(bundle.id, {
            label: editForm.value.label,
            description: editForm.value.description || null,
            icon: editForm.value.icon || null,
            sortOrder: editForm.value.sortOrder,
            i18n: i18nDraft.value,
        });
        // The page owns `bundles`; the resource is stateless. Without this the
        // row kept its old label, and reopening the pane rebuilt the form from
        // it — the saved edit looked undone until a manual refresh.
        bundles.value = bundles.value.map((b) => (b.id === saved.id ? saved : b));
    } catch (err) {
        if (isOnScreen(bundle.id)) editError.value = err;
        else notify('negative', `${bundle.label}: ${errorText(err)}`);
    } finally {
        editSubmitting.value = false;
    }
}

async function confirmDelete(bundle: BundleRow): Promise<void> {
    // Through the platform's confirm port, like every other destructive action
    // in this admin. `window.confirm` cannot be themed, cannot be reached by
    // the same keyboard path, and looks like the browser rather than like the
    // application asking — which is the wrong impression for the one dialog
    // where a reader should slow down.
    const { ok } = await askConfirm({
        title: msg.value.page.confirmSoftDeleteTitle,
        message: formatMessage(msg.value.page.confirmSoftDelete, {
            label: bundle.label,
            versions: versionsByBundle.value[bundle.id]?.length ?? 0,
        }),
        confirmLabel: msg.value.detail.softDelete,
        cancelLabel: common.value.cancel,
        tone: 'negative',
    });
    if (!ok) return;
    actionError.value = null;
    try {
        await bundlesOps.softDelete(bundle.id);
    } catch (err) {
        actionError.value = err;
        return;
    }
    if (openKey.value === bundle.id) openKey.value = null;
    bundles.value = bundles.value.filter((b) => b.id !== bundle.id);
    const { [bundle.id]: _gone, ...rest } = versionsByBundle.value;
    versionsByBundle.value = rest;
}

watch(
    () => bundles.value,
    (next) => {
        if (openKey.value && !next.some((b) => b.id === openKey.value)) {
            openKey.value = null;
        }
    },
);

// ─── What the last check found ───
interface CheckResult {
    /** The version that was checked, or `null` where nothing was yet. */
    versionId: string | null;
    warnings: StrictModeWarning[];
}
const lastCheck = ref<CheckResult>({ versionId: null, warnings: [] });

function rememberCheck(versionId: string, warnings: StrictModeWarning[]): void {
    lastCheck.value = { versionId, warnings };
}

/** Where the check is what refused, its findings say what to correct. */
function rememberRefusedCheck(versionId: string | null, refusal: unknown): void {
    const warnings = strictModeWarningsIn(refusal);
    // Refused for another reason, what the last check found still holds.
    if (warnings.length > 0) lastCheck.value = { versionId, warnings };
}

function warningsAbout(versionId: string | undefined): StrictModeWarning[] {
    return lastCheck.value.versionId === versionId ? lastCheck.value.warnings : [];
}

const hintLabels = computed<HintLabels>(() => ({
    features: labelsOf(featureRegistryResolved.value),
    quotas: labelsOf(quotaRegistryResolved.value),
    plans: Object.fromEntries(plans.value.map((plan) => [plan.planKey, plan.label])),
}));

const quotaUnits = computed<KeyLabels>(() =>
    Object.fromEntries(
        Object.entries(quotaRegistryResolved.value).map(([key, meta]) => [key, meta.unit]),
    ),
);

function labelsOf(
    registry: Record<string, { label?: string }>,
): Record<string, string | undefined> {
    return Object.fromEntries(Object.entries(registry).map(([key, meta]) => [key, meta.label]));
}

// ─── Inline editor (selected version per bundle) ───
const selectedVersionIdByBundle = ref<Record<string, string | null>>({});
const inlineEditorSaving = ref(false);

/** A version of an add-on, by the name the operator knows it by. */
interface VersionPlace {
    bundleId: string;
    /** `null` for an add-on without any version. */
    versionId: string | null;
    name: string;
}

function placeOf(bundleId: string, versionId: string | null): VersionPlace {
    const label = bundles.value.find((b) => b.id === bundleId)?.label ?? '';
    const version = versionsOf(bundleId).find((v) => v.id === versionId)?.version;
    return { bundleId, versionId, name: version ? `${label} · v${version}` : label };
}

const selectedIdOf = (bundleId: string): string | null =>
    selectedVersionIdByBundle.value[bundleId] ?? null;

function isInView({ bundleId, versionId }: VersionPlace): boolean {
    return isOnScreen(bundleId) && selectedIdOf(bundleId) === versionId;
}

/** Why the last step on a version was refused, for as long as that version is open. */
const editorRefusal = ref<{ place: VersionPlace; reason: string } | null>(null);
const inlineEditorError = computed(() =>
    editorRefusal.value && isInView(editorRefusal.value.place) ? editorRefusal.value.reason : null,
);

/** Says it at the version, or once on the page where the operator went on to another. */
function sayWhyNot(place: VersionPlace, reason: string): void {
    if (isInView(place)) editorRefusal.value = { place, reason };
    else notify('negative', `${place.name}: ${reason}`);
}

const selectedVersion = computed<BundleVersionRow | null>(() => {
    if (!detailBundle.value) return null;
    const id = selectedVersionIdByBundle.value[detailBundle.value.id];
    if (!id) return null;
    return detailVersions.value.find((v) => v.id === id) ?? null;
});

function defaultSelectedVersion(versions: BundleVersionRow[]): BundleVersionRow | null {
    if (versions.length === 0) return null;
    // Preferred: the draft (exactly one allowed) → then scheduled →
    // then the one on sale → then latest.
    const draft = versions.find((v) => v.publishedAt === null);
    if (draft) return draft;
    const sorted = bundleVersionsSorted(versions);
    const scheduled = sorted.find((v) => bundleVersionStatus(v) === 'scheduled');
    if (scheduled) return scheduled;
    const onSale = versionOnSale(versions, new Date());
    if (onSale) return onSale;
    return sorted[sorted.length - 1];
}

function onSelectVersion(bundleId: string, versionId: string): void {
    selectedVersionIdByBundle.value = {
        ...selectedVersionIdByBundle.value,
        [bundleId]: versionId,
    };
    editorRefusal.value = null;
}

function selectDefaultVersion(bundleId: string, rows: BundleVersionRow[]): void {
    selectedVersionIdByBundle.value = {
        ...selectedVersionIdByBundle.value,
        [bundleId]: defaultSelectedVersion(rows)?.id ?? null,
    };
}

/**
 * "Neue Version" button in the version strip: creates a draft (defaults
 * from the last live version) and selects it in the inline editor.
 * The backend blocks a second draft via a partial unique index — the strip
 * disables the button accordingly, but we double-check defensively.
 */
async function onAddVersion(bundleId: string): Promise<void> {
    if (detailVersions.value.some((v) => v.publishedAt === null)) return;
    const place = placeOf(bundleId, selectedIdOf(bundleId));
    const sortedVersions = bundleVersionsSorted(detailVersions.value);
    const previous =
        versionOnSale(detailVersions.value, new Date()) ??
        sortedVersions[sortedVersions.length - 1] ??
        null;
    editorRefusal.value = null;
    inlineEditorSaving.value = true;
    try {
        const result = await versionsOps.createDraft(bundleId, {
            features: previous ? [...previous.features] : [],
            quotas: previous ? { ...previous.quotas } : {},
            compatibility: previous?.compatibility ?? {},
            pricingOverrides: previous?.pricingOverrides ?? [],
            monthlyNet: previous?.monthlyNet ?? null,
            yearlyNet: previous?.yearlyNet ?? null,
            marketed: previous?.marketed ?? true,
            changeNote: '',
        });
        rememberCheck(result.bundleVersion.id, result.warnings);
        await refreshVersions(bundleId);
        onSelectVersion(bundleId, result.bundleVersion.id);
    } catch (err) {
        sayWhyNot(place, errorText(err));
        rememberRefusedCheck(place.versionId, err);
    } finally {
        inlineEditorSaving.value = false;
    }
}

async function onInlineSave(
    bundleId: string,
    versionId: string,
    data: UpdateBundleVersionDraftData,
): Promise<void> {
    await saveVersion(bundleId, versionId, data);
}

/** Stores the form. Answers the stored version, or `null` where the editor says why not. */
async function saveVersion(
    bundleId: string,
    versionId: string,
    data: UpdateBundleVersionDraftData,
): Promise<BundleVersionRow | null> {
    const place = placeOf(bundleId, versionId);
    inlineEditorSaving.value = true;
    editorRefusal.value = null;
    try {
        const result = await versionsOps.updateDraft(versionId, data);
        rememberCheck(versionId, result.warnings);
        await refreshVersions(bundleId);
        return result.bundleVersion;
    } catch (err) {
        sayWhyNot(place, errorText(err));
        rememberRefusedCheck(versionId, err);
        return null;
    } finally {
        inlineEditorSaving.value = false;
    }
}

/** Reads a draft again. Answers it, or `null` where the page says why it cannot be published. */
async function readDraftAgain({
    bundleId,
    id,
}: BundleVersionRow): Promise<BundleVersionRow | null> {
    const place = placeOf(bundleId, id);
    inlineEditorSaving.value = true;
    editorRefusal.value = null;
    try {
        const rows = await refreshVersions(bundleId);
        const draft = rows.find((row) => row.id === id);
        if (draft?.publishedAt === null) return draft;
        if (!draft && selectedIdOf(bundleId) === id) selectDefaultVersion(bundleId, rows);
        const { publishedMeanwhile, discardedMeanwhile } = msg.value.page;
        sayWhyNot(place, draft ? publishedMeanwhile : discardedMeanwhile);
        return null;
    } catch (err) {
        sayWhyNot(place, errorText(err));
        return null;
    } finally {
        inlineEditorSaving.value = false;
    }
}

/** Discards a draft. */
async function onDiscardVersion(bundleId: string, versionId: string): Promise<void> {
    const { ok } = await askConfirm({
        title: msg.value.page.confirmDiscardVersionTitle,
        message: msg.value.page.confirmDiscardVersion,
        confirmLabel: common.value.discard,
        cancelLabel: common.value.cancel,
        tone: 'negative',
    });
    if (!ok) return;
    const place = placeOf(bundleId, versionId);
    inlineEditorSaving.value = true;
    editorRefusal.value = null;
    try {
        await versionsOps.discardDraft(versionId);
        // Remove from local list + re-select sensibly.
        selectDefaultVersion(bundleId, await refreshVersions(bundleId));
    } catch (err) {
        sayWhyNot(place, errorText(err));
    } finally {
        inlineEditorSaving.value = false;
    }
}

// ─── Publish confirmation modal ───
const publishOpen = ref(false);
const publishDraft = ref<BundleVersionRow | null>(null);

const publishPrevious = computed<BundleVersionRow | null>(() => {
    if (!publishDraft.value) return null;
    return (
        detailVersions.value
            .filter((v) => v.publishedAt !== null && v.supersededAt === null)
            .sort((a, b) => b.version - a.version)[0] ?? null
    );
});

const { names: standingNames, refusal: namesRefusal } = useStandingNames({
    declared: () => snapshot.value?.features ?? [],
    catalogued: () => featureCatalog.value,
});
const classifyDiff = (previous: BundleVersionRow, draft: BundleVersionRow) =>
    classifyBundleVersionDiff(previous, draft, standingNames.value);

/**
 * Asks for the word that puts a version on sale, on exactly what is stored: the
 * server publishes the draft it has, never what stands in a form. `unsaved` is
 * what the editor holds beyond that, and is stored first. Without it the draft
 * is read again, because somebody else may have changed it since.
 */
async function onPublishVersion(
    version: BundleVersionRow,
    unsaved: UpdateBundleVersionDraftData | null,
): Promise<void> {
    if (version.publishedAt !== null || inlineEditorSaving.value || publishOpen.value) return;
    const draft = unsaved
        ? await saveVersion(version.bundleId, version.id, unsaved)
        : await readDraftAgain(version);
    if (!draft) return;
    if (draft.publishedAt !== null) {
        // Until its first day a published version still takes what is stored in it.
        sayWhyNot(placeOf(draft.bundleId, draft.id), msg.value.page.publishedMeanwhileAndStored);
        return;
    }
    // Another version may have been chosen while this one was on its way.
    if (selectedVersion.value?.id !== draft.id) return;
    publishDraft.value = draft;
    publishOpen.value = true;
}

async function onPublishSubmit(opts: {
    forceRegressive: boolean;
    allowZeroPrice: boolean;
}): Promise<BundleVersionMutationResult | null> {
    const draft = publishDraft.value;
    if (!draft) {
        throw new Error('BundlesPage: publish submit without draft context');
    }
    try {
        // Publishing requires the second factor on the server.
        const outcome = await mfa.run(
            formatMessage(msg.value.publishDialog.mfaDescription, {
                bundleKey: detailBundle.value?.bundleKey ?? '',
                version: draft.version,
            }),
            shell.value.mfa.invalidCode,
            (code) => versionsOps.publish(draft.id, opts, code),
        );
        return outcome.done ? outcome.value : null;
    } catch (err) {
        rememberRefusedCheck(draft.id, err);
        if (versionChangesIn(err).length > 0) await readRefusedDraft(draft);
        throw err;
    }
}

/**
 * Reads a draft again whose changes the server named in its refusal, so that
 * what the dialog says of the draft is what those changes were found in.
 */
async function readRefusedDraft({ id, bundleId }: BundleVersionRow): Promise<void> {
    const place = placeOf(bundleId, id);
    try {
        const stored = (await refreshVersions(bundleId)).find((row) => row.id === id);
        if (stored && publishDraft.value?.id === id) publishDraft.value = stored;
    } catch (err) {
        sayWhyNot(place, errorText(err));
    }
}

async function onPublishSubmitted(result: BundleVersionMutationResult): Promise<void> {
    const { id, bundleId } = result.bundleVersion;
    rememberCheck(id, result.warnings);
    publishDraft.value = null;
    const place = placeOf(bundleId, id);
    try {
        await refreshVersions(bundleId);
    } catch (err) {
        sayWhyNot(place, errorText(err));
    }
}
</script>

<style>
.sa-bundles__filter-row {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    flex-wrap: wrap;
}
.sa-bundles__search {
    max-width: 420px;
    flex: 1 1 280px;
}
.sa-bundles__status-filter {
    min-width: 220px;
}
.sa-bundles__list {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
/* The card's surface, open border, head padding, chevron and body now come
 * from `AdminAccordion` — twelve declarations that were this page's fourth
 * opinion on what an accordion looks like. What is left below is what the
 * BUNDLE row puts inside that header. */
.sa-bd-card__head {
    display: flex;
    gap: var(--sa-space-4);
    align-items: center;
}
.sa-bd-card__titlewrap {
    flex: 1;
    min-width: 0;
}
.sa-bd-card__titlerow {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sa-space-2) var(--sa-space-3);
    align-items: center;
}
.sa-bd-card__key {
    font-weight: 700;
    font-size: var(--sa-text-sm);
    font-family: var(--sa-font-mono, ui-monospace, monospace);
}
.sa-bd-card__name {
    font-size: var(--sa-text-md);
    font-weight: 600;
    margin-top: var(--sa-space-1);
}
.sa-bd-card__desc {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
}
.sa-bd-grid {
    display: grid;
    grid-template-columns: minmax(280px, 360px) 1fr;
    gap: var(--sa-space-5);
}
@media (max-width: 1023.98px) {
    .sa-bd-grid {
        grid-template-columns: 1fr;
    }
}
.sa-bd-col {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.sa-bd-col--versions {
    gap: var(--sa-space-4);
}
.sa-bd-section-label {
    font-size: var(--sa-text-xs);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wide);
    color: var(--sa-color-fg-secondary);
    display: flex;
    justify-content: space-between;
}
.sa-bd-section-label--mt {
    margin-top: var(--sa-space-3);
}
.sa-bd-section-count {
    color: var(--sa-color-fg-subtle);
    font-weight: 600;
}
.sa-bundles__form {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.sa-bd-i18n-hint {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-subtle);
}
.sa-bd-i18n-block {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
    padding: var(--sa-space-3);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-field);
    background: var(--sa-color-bg-surface);
}
.sa-bd-i18n-head {
    display: flex;
    gap: var(--sa-space-3);
    align-items: center;
}
.sa-bd-i18n-code {
    font-size: var(--sa-text-2xs);
    font-weight: 700;
    background: var(--sa-color-border-soft);
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-badge);
}
.sa-bd-i18n-fallback {
    font-size: var(--sa-text-2xs);
    color: var(--sa-color-warning-fg);
}
/* Reinforces the disabled state of the save button beside it. The button is
   what a screen reader hears; this is what a sighted reader sees without
   hunting for a greyed-out control. */
.sa-bd-dirty {
    width: var(--sa-space-2);
    height: var(--sa-space-2);
    border-radius: 50%;
    background: var(--sa-color-warning);
    align-self: center;
}
.sa-bd-save {
    margin-top: var(--sa-space-3);
    align-self: flex-start;
}
.sa-bd-empty-row {
    padding: var(--sa-space-6);
    text-align: center;
    color: var(--sa-color-fg-subtle);
    font-size: var(--sa-text-sm);
    border: 1px dashed var(--sa-color-border-strong);
    border-radius: var(--sa-radius-field);
}
</style>
