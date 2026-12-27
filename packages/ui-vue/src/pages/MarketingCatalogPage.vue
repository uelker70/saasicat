<!--
  MarketingCatalogPage — marketing catalog for SuperAdmin.

  Public marketing projection per plan: filtered view for website,
  pricing page and checkout. Two tabs:
    · Public catalog preview   — browser mockup of the pricing page.
    · Marketing administration — visibility, badge, priority, highlight,
                                 teaser, trial & top features per plan.

  Live-data sources:
    · usePlans                 — plan master records.
    · /catalog/plans/:id/versions — live PlanVersion (pricing + features).
    · useMarketingProjections  — MarketingProjection per (PLAN, live version,
                                 locale). Edits go live immediately.

  Self-sufficient page (like PlansPage): the wrapper stays thin.
-->
<template>
    <AdminPage class="sa-marketing">
        <AdminHero :title="nav.pages.marketingCatalog" :subtitle="msg.header.subtitle">
            <template #actions>
                <MarketingCatalogHeader
                    v-model:locale-picker-open="localePickerOpen"
                    :active-locale-set="activeLocaleSet"
                    :active-locale="activeLocale"
                    :default-locale="defaultLocale"
                    :addable-locales="addableLocales"
                    :busy="busy"
                    @locale-change="onLocaleChange"
                    @remove-locale="removeLocale"
                    @add-locale="addLocale"
                    @reload="reloadAll"
                />
            </template>
        </AdminHero>

        <AdminBody>
            <AdminSection>
                <div
                    v-if="pageError"
                    class="sa-marketing-banner sa-marketing-banner--error"
                    role="alert"
                >
                    <strong>{{ common.error }}:</strong> {{ pageError }}
                    <q-btn
                        class="sa-marketing-banner-x"
                        flat
                        dense
                        size="sm"
                        icon="close"
                        @click="pageError = null"
                    />
                </div>

                <MarketingCatalogToolbar
                    v-model:tab="tab"
                    :active-promo-count="activePromoCount"
                    :catalog-version="catalogVersion"
                    :active-locale="activeLocale"
                    :currency="currency"
                />
            </AdminSection>
            <AdminSection>
                <div v-if="loading" class="sa-marketing-loading">{{ msg.page.loading }}</div>

                <!-- ─── Tab: Promotions ─── -->
                <MarketingPromotionsTab
                    v-else-if="tab === 'promos'"
                    :promotions="promotions"
                    :plans="promoPlanOptions"
                    :active-locales="activeLocaleSet"
                    :available-locales="availableLocales"
                    :currency="currency"
                    :busy="busy"
                    :create="promotionsApi.create"
                    :update="promotionsApi.update"
                    :remove="promotionDeletion.remove"
                    :deleting-ids="promotionDeletion.deletingIds.value"
                />

                <div
                    v-else-if="rows.length === 0"
                    class="sa-marketing-banner sa-marketing-banner--info"
                >
                    {{ msg.page.emptyPlansBefore }} <strong>{{ msg.page.emptyPlansLink }}</strong>
                    {{ msg.page.emptyPlansAfter }}
                </div>

                <MarketingCatalogPreview
                    v-else-if="tab === 'preview'"
                    :visible-rows="visibleRows"
                    :preview-url="previewUrl"
                    :monthly-of="monthlyOf"
                    :yearly-of="yearlyOf"
                    :format-price="formatPrice"
                    :promo-of="promoOf"
                    :promo-result-of="promoResultOf"
                    :promo-texts-of="promoTextsOf"
                    :promo-color-of="promoColorOf"
                    :cta-text="ctaText"
                    :show-trial-note="showTrialNote"
                    :top-feature-label="topFeatureLabel"
                />

                <MarketingCatalogAdmin
                    v-else
                    :admin-rows="adminRows"
                    :busy="busy"
                    :expanded-key="expandedKey"
                    :active-locale="activeLocale"
                    :default-locale="defaultLocale"
                    :unread="unread"
                    :fields="edits.fields"
                    :edit-features="edits.topFeatures.value"
                    :edit-features-error="edits.topFeaturesError.value"
                    :format-version-title="formatVersionTitle"
                    :format-version-tab="formatVersionTab"
                    :auto-cta-text="autoCtaText"
                    :resolve-component-label="resolveComponentLabel"
                    :suggestions-for="suggestionsFor"
                    @select-version="selectVersion"
                    @patch="patch"
                    @toggle-expand="toggleExpand"
                    @reorder="reorderRows"
                    @update-feature="edits.updateFeature"
                    @persist-features="edits.persistFeatures"
                    @move-feature="edits.moveFeature"
                    @remove-feature="edits.removeFeature"
                    @add-feature="edits.addFeature"
                    @add-suggestion="edits.addSuggestion"
                />
            </AdminSection>
        </AdminBody>
    </AdminPage>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import {
    useSuperAdminEndpoints,
    useSuperAdminHttp,
    useSuperAdminManifest,
} from '../vue/use-super-admin-context.js';
import { useResource } from '../vue/resource-registry.js';
import type { ResourceOverride } from '../vue/resource-registry.js';
import type { marketingResource } from '../client/resources/marketing.resource.js';
import AdminHero from '../ui/page/AdminHero.vue';
import AdminPage from '../ui/page/AdminPage.vue';
import AdminBody from '../ui/page/AdminBody.vue';
import AdminSection from '../ui/page/AdminSection.vue';
import {
    promoStatus,
    promotionOnPrice,
    promotionTextsFor,
    type MarketingProjectionRow,
    type MarketingTopFeature,
    type PlanRow,
    type PlanVersionRow,
    type PromotionI18nFields,
    type PromotionResult,
    type PromotionRow,
    roundToCents,
} from '@saasicat/core';
import { reorderedPriorities } from '../client/reorder-priorities.js';
import { usePlans, usePlanVersions } from '../vue/use-plans.js';
import { usePlanVersionReadings } from '../vue/use-plan-version-readings.js';
import { useMarketingProjections } from '../vue/use-marketing-projections.js';
import { usePromotions } from '../vue/use-promotions.js';
import { useCatalogEntries } from '../vue/use-catalog-entries.js';
import { DEFAULT_CURRENCY, formatCurrency } from '../client/i18n/currency.js';
import { useInstallationDays } from '../vue/use-installation-days.js';
import {
    useAdminErrorText,
    useSaMessages,
    useSuperAdminI18n,
} from '../vue/use-super-admin-i18n.js';
import { formatDay, formatMessage } from '../client/i18n/format.js';
import { formatMomentDay, formatStoredDay } from '../client/installation-day.js';
import { versionOnSaleOrNext } from '../client/version-sale.js';
import MarketingPromotionsTab from '../features/marketing/MarketingPromotionsTab.vue';
import { useSuperAdminNotify } from '../quasar/notify.js';
import { usePromotionDeletion } from '../internal/marketing-catalog-page/use-promotion-deletion.js';
import { trialCtaText } from '../internal/marketing-catalog-page/trial-words.js';
import { useMarketingEntryEdits } from '../internal/marketing-catalog-page/use-marketing-entry-edits.js';
import MarketingCatalogAdmin from '../internal/marketing-catalog-page/MarketingCatalogAdmin.vue';
import MarketingCatalogHeader from '../internal/marketing-catalog-page/MarketingCatalogHeader.vue';
import MarketingCatalogPreview from '../internal/marketing-catalog-page/MarketingCatalogPreview.vue';
import MarketingCatalogToolbar from '../internal/marketing-catalog-page/MarketingCatalogToolbar.vue';
import type {
    FeatureSuggestion,
    MarketingCatalogTab,
    MarketingRow,
    ResolvedMarketing,
} from '../internal/marketing-catalog-page/types.js';

import { IDENTITY_NEUTRAL, identityAccentAt } from '../client/identity-accents.js';

const DEFAULT_ACCENT = IDENTITY_NEUTRAL;

const props = defineProps<{
    /**
     * Override the marketing resource for this page only — a different host, or
     * one operation wrapped. Layered over the app's own override; see AP3 §3.2.
     */
    resources?: ResourceOverride<(typeof marketingResource)['ops']>;
    /** Available locales — the first one is the default. Defaults to `['de']`. */
    availableLocales?: string[];
    /** Feature-label map for top-feature suggestions (key → label). */
    featureRegistry?: Record<string, { label?: string }>;
    /** Quota label/unit map for top-feature suggestions. */
    quotaRegistry?: Record<string, { label?: string; unit?: string }>;
    /** Accent color per plan key for the plan mark in the administration view. */
    planAccents?: Record<string, string>;
}>();

const msg = useSaMessages('marketing');
const nav = useSaMessages('nav');
const common = useSaMessages('common');
const days = useInstallationDays();
const errorText = useAdminErrorText();
const notify = useSuperAdminNotify();
const { locale, intlLocale } = useSuperAdminI18n();

/**
 * What to put in the page banner for a caught failure: what the failing side
 * said, or the catalog's sentence for what happened. Never `err.message` — for
 * this page's own composables that is an English diagnostic for the log.
 */
function bannerText(err: unknown): string {
    return errorText(err);
}

// The pool this project declares, unless the app narrows it. Read from the
// manifest the shell already holds, so a consumer does not have to pass back
// what the platform gave it.
const manifest = useSuperAdminManifest();
const availableLocales = computed<string[]>(() => {
    if (props.availableLocales && props.availableLocales.length > 0) return props.availableLocales;
    const pool = manifest?.project?.availableLocales;
    return pool && pool.length > 0 ? pool : ['de'];
});

/** The currency `config/saas.yaml` names for every price of the installation. */
const currency = manifest?.planCatalogSnapshot?.currency ?? DEFAULT_CURRENCY;

const tab = ref<MarketingCatalogTab>('preview');
const expandedKey = ref<string | null>(null);
const activeLocale = ref<string>(availableLocales.value[0]);

// LocaleManager — `availableLocales` is the allowed pool (app config),
// `activeLocaleSet` the runtime-activated subset.
// Persisted via `/admin/catalog/marketing-settings` (MarketingSettings).
const defaultLocale = computed(() => availableLocales.value[0]);
const activeLocaleSet = ref<string[]>([...availableLocales.value]);
const localePickerOpen = ref(false);
const addableLocales = computed(() =>
    availableLocales.value.filter((l) => !activeLocaleSet.value.includes(l)),
);

/** Loads the persisted activeLocales subset (fallback: full pool). */
async function loadMarketingSettings(): Promise<void> {
    try {
        const body = await marketing.settings();
        if (body && Array.isArray(body.activeLocales) && body.activeLocales.length > 0) {
            // Restrict to the valid pool; the default locale stays active.
            const pool = availableLocales.value;
            const next = body.activeLocales.filter((l) => pool.includes(l));
            if (!next.includes(defaultLocale.value)) next.unshift(defaultLocale.value);
            activeLocaleSet.value = next;
        }
    } catch {
        // Network error — stays with the pool default.
    }
}

/** Persists the current activeLocales selection (best-effort). */
async function persistActiveLocales(): Promise<void> {
    try {
        await marketing.saveSettings(activeLocaleSet.value);
    } catch {
        // best-effort — the UI state is preserved.
    }
}

function addLocale(loc: string): void {
    if (!activeLocaleSet.value.includes(loc)) {
        activeLocaleSet.value = [...activeLocaleSet.value, loc];
        void persistActiveLocales();
    }
    localePickerOpen.value = false;
}
function removeLocale(loc: string): void {
    if (loc === defaultLocale.value) return;
    activeLocaleSet.value = activeLocaleSet.value.filter((l) => l !== loc);
    if (activeLocale.value === loc) void onLocaleChange(defaultLocale.value);
    void persistActiveLocales();
}
const busy = ref(false);
const pageError = ref<string | null>(null);

// Transport and project from the shell, not from props. `SuperAdminEndpoints`
// says why in its own doc: the project is app-wide and constant, and a page
// that takes it as a prop lets a consumer hand this page a different one than
// its siblings read from. The http client is the shell's, so every request
// carries the app's auth without the page being told how.
const { apiBase } = useSuperAdminEndpoints();
const shellHttpClient = useSuperAdminHttp();

// The marketing resource, reached by name. Replaces two hand-built calls to
// `/catalog/marketing-settings` that spelled the project key into the query
// string themselves.
const marketing = useResource('marketing', props.resources);

const plansApi = usePlans({
    adminEndpoint: apiBase,
    http: shellHttpClient,
});

const readings = usePlanVersionReadings((planId) =>
    usePlanVersions({ adminEndpoint: apiBase, planId, http: shellHttpClient }),
);

const projectionsApi = useMarketingProjections({
    adminEndpoint: apiBase,
    http: shellHttpClient,
    filter: { targetType: 'PLAN', locale: activeLocale.value },
});

const promotionsApi = usePromotions({
    adminEndpoint: apiBase,
    http: shellHttpClient,
});

// Here and not in the tab, which is unmounted when another one is opened.
const promotionDeletion = usePromotionDeletion(promotionsApi.remove);

// Catalog entries (features + quotas with i18n) — provides the translated
// labels for the top-features editor.
const catalogEntriesApi = useCatalogEntries({
    adminEndpoint: apiBase,
    http: shellHttpClient,
});

/**
 * The page is being read as a whole. Not what the list of entries says of
 * itself: it is read again after a save too, and taking the fields away for
 * that would take the focus with them.
 */
const loading = ref(true);

/** The language whose entries are on hand, or `null` where they could not be read. */
const readLocale = ref<string | null>(null);
const unread = computed(() => !loading.value && readLocale.value !== activeLocale.value);

/** Whether the entries of the language shown were read; says so where they were not. */
function noteWhatWasRead(): void {
    const failure = projectionsApi.error.value;
    readLocale.value = failure ? null : activeLocale.value;
    if (failure) pageError.value = bannerText(failure);
}

/**
 * Translated label of a feature/quota key for the editing locale.
 * Order: catalog-entry i18n → catalog-entry label → static
 * registry prop → key as last fallback.
 */
function resolveComponentLabel(key: string): string {
    const loc = activeLocale.value;
    const f = catalogEntriesApi.features.value.find((x) => x.featureKey === key);
    if (f) {
        const translated = f.i18n?.[loc]?.label;
        if (translated && translated.trim()) return translated;
        if (f.label && f.label !== key) return f.label;
    }
    const q = catalogEntriesApi.quotas.value.find((x) => x.quotaKey === key);
    if (q) {
        const translated = q.i18n?.[loc]?.label;
        if (translated && translated.trim()) return translated;
        if (q.label && q.label !== key) return q.label;
    }
    return props.featureRegistry?.[key]?.label ?? props.quotaRegistry?.[key]?.label ?? key;
}
/** Translated quota unit for the editing locale. */
function resolveQuotaUnit(key: string): string {
    const loc = activeLocale.value;
    const q = catalogEntriesApi.quotas.value.find((x) => x.quotaKey === key);
    if (q) {
        const translated = q.i18n?.[loc]?.unit;
        if (translated && translated.trim()) return translated;
        if (q.unit) return q.unit;
    }
    return props.quotaRegistry?.[key]?.unit ?? '';
}
/** Effective top-feature label: the `label` override wins, otherwise key resolution. */
function topFeatureLabel(f: MarketingTopFeature): string {
    let key = f.key;
    let label = (f.label ?? '').trim();
    // Migration: legacy entry whose `label` is a known key.
    if (!key && label && knownComponentKeys.value.has(label)) {
        key = label;
        label = '';
    }
    if (label) return label;
    return key ? resolveComponentLabel(key) : '';
}
/** Set of all known feature/quota keys — for migrating legacy entries. */
const knownComponentKeys = computed(() => {
    const s = new Set<string>();
    for (const f of catalogEntriesApi.features.value) s.add(f.featureKey);
    for (const q of catalogEntriesApi.quotas.value) s.add(q.quotaKey);
    return s;
});

/** Plan list (key + label) for the promotions `appliesTo` selection. */
const promoPlanOptions = computed(() =>
    plansApi.plans.value.map((p) => ({
        key: p.planKey,
        label: p.label || p.planKey,
    })),
);

/** Promotions list + count of currently active promotions (for the tab badge). */
const promotions = computed(() => promotionsApi.promotions.value);
const activePromoCount = computed(
    () => promotions.value.filter((p) => promoStatus(p) === 'active').length,
);

/** Reads the versions of every plan; one that cannot be read leaves the others as they are. */
async function reloadVersions(): Promise<void> {
    await readings.readAll(plansApi.plans.value);
    const [failure] = Object.values(readings.unreadable.value);
    if (failure) pageError.value = bannerText(failure);
}

async function reloadAll(): Promise<void> {
    busy.value = true;
    pageError.value = null;
    try {
        await edits.saveAll();
        loading.value = true;
        await Promise.all([
            plansApi.load(),
            projectionsApi.load(),
            promotionsApi.load(),
            catalogEntriesApi.load(),
            loadMarketingSettings(),
        ]);
        await reloadVersions();
        noteWhatWasRead();
        edits.reread();
    } catch (err) {
        pageError.value = bannerText(err);
    } finally {
        loading.value = false;
        busy.value = false;
    }
}

onMounted(() => {
    void reloadAll();
});

/**
 * All published versions of a plan, sorted by `validFrom` ascending.
 * Serves as the tab list in the marketing-catalog administration.
 */
function publishedVersionsOf(plan: PlanRow): PlanVersionRow[] {
    const versions = readings.byPlanId.value[plan.id] ?? [];
    return versions
        .filter((v) => v.publishedAt !== null)
        .sort((a, b) => {
            const fa = a.validFrom ? new Date(a.validFrom).getTime() : 0;
            const fb = b.validFrom ? new Date(b.validFrom).getTime() : 0;
            if (fa !== fb) return fa - fb;
            return a.version - b.version;
        });
}

/**
 * The version a plan's marketing entry opens at: the one on sale (the
 * platform's rule), otherwise the next one scheduled, otherwise the newest
 * published, otherwise the newest draft — so a plan seeded with drafts only is
 * still curatable.
 */
function activeVersionOf(plan: PlanRow, now: Date = new Date()): PlanVersionRow | null {
    const versions = readings.byPlanId.value[plan.id] ?? [];
    const shown = versionOnSaleOrNext(versions, now);
    if (shown) return shown;
    const published = publishedVersionsOf(plan);
    if (published.length > 0) return published[published.length - 1];
    const drafts = versions.filter((v) => !v.publishedAt);
    return drafts.sort((a, b) => b.version - a.version)[0] ?? null;
}

/** Per-plan state: which version is currently selected in the UI (tab). */
const selectedVersionByPlanId = ref<Record<string, string>>({});

function selectedVersionOf(plan: PlanRow): PlanVersionRow | null {
    const explicit = selectedVersionByPlanId.value[plan.id];
    if (explicit) {
        const found = (readings.byPlanId.value[plan.id] ?? []).find((v) => v.id === explicit);
        if (found) return found;
    }
    return activeVersionOf(plan);
}

function selectVersion(plan: PlanRow, versionId: string): void {
    selectedVersionByPlanId.value = {
        ...selectedVersionByPlanId.value,
        [plan.id]: versionId,
    };
}

function formatVersionTab(v: PlanVersionRow): string {
    const from = v.validFrom ? formatStoredDay(v.validFrom, intlLocale.value) : '?';
    const until = v.validUntil ? formatStoredDay(v.validUntil, intlLocale.value) : '∞';
    return `v${v.version} · ${from}–${until}`;
}

function formatVersionTitle(v: PlanVersionRow): string {
    const from = v.validFrom
        ? formatStoredDay(v.validFrom, intlLocale.value)
        : msg.value.admin.versionValidFromUnknown;
    const until = v.validUntil
        ? formatStoredDay(v.validUntil, intlLocale.value)
        : common.value.unlimited;
    const changeNote = v.changeNote ? ` — ${v.changeNote}` : '';
    return formatMessage(msg.value.admin.versionTitle, {
        version: v.version,
        from,
        until,
        changeNote,
    });
}

function resolveMarketing(
    plan: PlanRow,
    projection: MarketingProjectionRow | null,
): ResolvedMarketing {
    if (projection) {
        // `displayLabel == plan.label` ⇒ effectively "no translation", because the
        // public-catalog service falls back to `plan.label` anyway. We then show
        // the field empty (override = nothing) so the DE fallback stays
        // visible.
        const labelOverride =
            projection.displayLabel && projection.displayLabel !== plan.label
                ? projection.displayLabel
                : '';
        return {
            displayLabel: labelOverride,
            visible: projection.visible,
            highlight: projection.highlight,
            badge: projection.badge,
            priority: projection.priority,
            description: projection.description,
            trialEnabled: projection.trialEnabled,
            trialDays: projection.trialDays,
            ctaLabel: projection.ctaLabel,
            topFeatures: projection.topFeatures,
            priceTag: projection.priceTag,
        };
    }
    return {
        displayLabel: '',
        visible: true,
        highlight: false,
        badge: '',
        priority: 0,
        description: plan.description ?? '',
        trialEnabled: false,
        trialDays: 30,
        ctaLabel: null,
        topFeatures: [],
        priceTag: null,
    };
}

const rows = computed<MarketingRow[]>(() =>
    [...plansApi.plans.value]
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((plan) => {
            // `liveVersion` is now the version selected in the UI
            // (default = today's active, otherwise switched by tab click).
            // Existing bindings (`row.liveVersion` disable states) stay
            // unchanged — a version without pricing does not count as
            // "editable".
            const liveVersion = selectedVersionOf(plan);
            const projection = liveVersion
                ? (projectionsApi.projections.value.find(
                      (p) =>
                          p.targetVersionId === liveVersion.id && p.locale === activeLocale.value,
                  ) ?? null)
                : null;
            return {
                plan,
                accent: props.planAccents?.[plan.planKey] ?? DEFAULT_ACCENT,
                liveVersion,
                versionsKnown: readings.byPlanId.value[plan.id] !== undefined,
                publishedVersions: publishedVersionsOf(plan),
                projection,
                m: resolveMarketing(plan, projection),
            };
        }),
);

/** Administration: priority DESC, then plan sortOrder. */
const adminRows = computed<MarketingRow[]>(() =>
    [...rows.value].sort(
        (a, b) => b.m.priority - a.m.priority || a.plan.sortOrder - b.plan.sortOrder,
    ),
);

/** Preview: only visible plans, priority DESC. */
const visibleRows = computed<MarketingRow[]>(() => adminRows.value.filter((r) => r.m.visible));

const catalogVersion = computed<string>(() => {
    const stamps = projectionsApi.projections.value.map((p) => p.updatedAt).sort();
    const latest = stamps[stamps.length - 1];
    return latest
        ? formatMomentDay(latest, days.timeZone, intlLocale.value)
        : formatDay(days.today(), intlLocale.value);
});

// Decorative browser chrome above the preview. The application names itself
// in one place, so the mock domain is built from that rather than from a
// second identifier kept for the purpose.
const previewUrl = computed(() => `${slugOf(manifest?.project?.displayName ?? 'app')}.com/pricing`);

// Split-and-join rather than a trim regex: `/^-+|-+$/` is a quantifier that
// can match one input several ways, which is the shape that turns a long
// display name into quadratic work (`regexp/no-super-linear-move`).
function slugOf(name: string): string {
    const slug = name
        .toLowerCase()
        .split(/[^a-z0-9]/)
        .filter((part) => part !== '')
        .join('-');
    return slug || 'app';
}

// ─── Pricing ───
function monthlyOf(row: MarketingRow): number {
    return row.liveVersion ? Number.parseFloat(row.liveVersion.monthlyNet) || 0 : 0;
}
function yearlyOf(row: MarketingRow): number {
    return row.liveVersion ? Number.parseFloat(row.liveVersion.yearlyNet) || 0 : 0;
}
function formatPrice(value: number): string {
    return formatCurrency(roundToCents(value), locale.value, currency);
}

// ─── Promo application in the preview ───
const promoToday = new Date();
// The public catalogue's question, for the monthly price the preview shows.
function promotionShownOn(row: MarketingRow) {
    return promotionOnPrice(
        promotions.value,
        row.plan.planKey,
        activeLocale.value,
        'monthly',
        row.liveVersion ? monthlyOf(row) : null,
        promoToday,
    );
}
function promoOf(row: MarketingRow): PromotionRow | null {
    return promotionShownOn(row)?.promotion ?? null;
}
function promoResultOf(row: MarketingRow): PromotionResult | null {
    return promotionShownOn(row)?.result ?? null;
}
function promoTextsOf(row: MarketingRow): Required<PromotionI18nFields> {
    const promo = promoOf(row);
    return promo ? promotionTextsFor(promo, activeLocale.value) : { badge: '', fineprint: '' };
}
function promoColorOf(row: MarketingRow): string {
    return promoOf(row)?.color ?? identityAccentAt(0);
}

// ─── CTA ───
function autoCtaText(row: MarketingRow): string {
    if (!row.liveVersion) return msg.value.cta.contact;
    if (row.m.trialEnabled) return trialCtaText(msg.value.cta, row.m.trialDays);
    return msg.value.cta.choosePlan;
}
function ctaText(row: MarketingRow): string {
    return row.m.ctaLabel && row.m.ctaLabel.length > 0 ? row.m.ctaLabel : autoCtaText(row);
}
function showTrialNote(row: MarketingRow): boolean {
    return Boolean(row.liveVersion) && row.m.trialEnabled && !row.m.ctaLabel;
}

// ─── Top-feature suggestions from the plan components ───
function suggestionsFor(row: MarketingRow): FeatureSuggestion[] {
    if (!row.liveVersion) return [];
    const usedKeys = new Set(
        edits.topFeatures.value.map((f) => f.key).filter((k): k is string => !!k),
    );
    const fromFeatures: FeatureSuggestion[] = row.liveVersion.features.map((key) => ({
        key,
        label: resolveComponentLabel(key),
        strong: '',
    }));
    const quotas = row.liveVersion.quotas ?? {};
    const fromQuotas: FeatureSuggestion[] = Object.entries(quotas).map(([key, value]) => {
        const unit = resolveQuotaUnit(key);
        return {
            key,
            label: resolveComponentLabel(key),
            strong: `${value}${unit ? ` ${unit}` : ''}`,
        };
    });
    // Offer all components of the version (no cap of 6) — only hide keys
    // that are already used.
    return [...fromFeatures, ...fromQuotas].filter((s) => !usedKeys.has(s.key));
}

// ─── Persistence ───
const openRow = computed(
    () =>
        (tab.value === 'admin' &&
            rows.value.find((row) => row.plan.planKey === expandedKey.value)) ||
        null,
);

const TRIAL_DAYS_MAX = 365;

function trialDaysProblem(typed: string): string | null {
    const days = Number(typed);
    const isWithin = Number.isInteger(days) && days >= 1 && days <= TRIAL_DAYS_MAX;
    return isWithin
        ? null
        : formatMessage(msg.value.admin.trialDaysProblem, { max: TRIAL_DAYS_MAX });
}

const edits = useMarketingEntryEdits({
    projections: projectionsApi,
    locale: activeLocale,
    openRow,
    isShown: (versionId, entryLocale, part) =>
        tab.value === 'admin' &&
        entryLocale === activeLocale.value &&
        (part === 'badge'
            ? rows.value.some((row) => row.liveVersion?.id === versionId)
            : openRow.value?.liveVersion?.id === versionId),
    defaultsOf: (plan) => resolveMarketing(plan, null),
    fallbackDescription: (plan) => plan.description ?? plan.label,
    // An entry whose label is a known key refers to it, and so follows its translations.
    normalizeFeature: (feature) =>
        !feature.key && feature.label && knownComponentKeys.value.has(feature.label)
            ? { key: feature.label, label: '', strong: feature.strong }
            : { ...feature },
    trialDaysProblem,
    sayWhy: errorText,
    onRefused: (reason) => {
        pageError.value = reason;
    },
    onRefusedElsewhere: (plan, reason) =>
        notify('negative', formatMessage(msg.value.admin.notStored, { plan: plan.label, reason })),
});

async function patch(row: MarketingRow, partial: Partial<ResolvedMarketing>): Promise<boolean> {
    busy.value = true;
    pageError.value = null;
    try {
        return await edits.write(row, partial);
    } finally {
        busy.value = false;
    }
}

/** What was typed before the tab changed belongs to the entry it was typed for. */
watch(tab, () => void edits.saveAll());

function toggleExpand(row: MarketingRow): void {
    expandedKey.value = expandedKey.value === row.plan.planKey ? null : row.plan.planKey;
}

/**
 * Turns "this row belongs here" into the priorities that say so.
 *
 * The positions are indices into the DRAGGABLE rows — those with a live
 * version — and not into `adminRows`, because a plan without one cannot hold a
 * marketing projection and `patch` returns early for it. The arithmetic assigns
 * a value to every position it is given, so a row nobody can write would take
 * one of those values with it and the stored order would not be the dragged
 * one. `MarketingCatalogAdmin` builds the same subset for the handles.
 *
 * Only the rows whose value actually changes are written, and they are written
 * one at a time because that is the shape of the endpoint: there is no bulk
 * reorder, and inventing one client-side would only hide that a failure in the
 * middle leaves the order half-applied. It does not, visibly — the list is
 * re-read from the projections either way, so what the operator sees after an
 * error is what was actually stored.
 */
async function reorderRows(from: number, to: number): Promise<void> {
    const rows = adminRows.value.filter((row) => row.liveVersion);
    const updates = reorderedPriorities(
        rows.map((row) => row.m.priority),
        from,
        to,
    );
    for (const [index, priority] of updates.entries()) {
        if (priority === null) continue;
        if (!(await patch(rows[index]!, { priority }))) return;
    }
}

async function onLocaleChange(loc: string): Promise<void> {
    if (loc === activeLocale.value) return;
    busy.value = true;
    pageError.value = null;
    try {
        await edits.saveAll();
        loading.value = true;
        activeLocale.value = loc;
        expandedKey.value = null;
        await projectionsApi.setFilter({ targetType: 'PLAN', locale: loc });
        noteWhatWasRead();
    } finally {
        loading.value = false;
        busy.value = false;
    }
}
</script>

<style>
.sa-marketing-head-actions {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
}

.sa-marketing-locale-mgr {
    display: inline-flex;
    align-items: center;
    gap: var(--sa-space-2);
    flex-wrap: wrap;
}
.sa-marketing-locale-mgr-label {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-subtle);
}
.sa-marketing-locale-pill {
    display: inline-flex;
    align-items: center;
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-control);
    overflow: hidden;
}
.sa-marketing-locale-pill.active {
    border-color: var(--sa-color-accent-strong);
    background: var(--sa-color-accent-surface-strong);
}
.sa-marketing-locale-pill-btn {
    border: 0;
    background: transparent;
    padding: var(--sa-space-2) var(--sa-space-3);
    font: 600 var(--sa-text-xs) var(--sa-font-mono);
    color: var(--sa-color-fg-secondary);
    cursor: pointer;
}
.sa-marketing-locale-pill.active .sa-marketing-locale-pill-btn {
    color: var(--sa-color-accent-strong);
}
.sa-marketing-locale-x {
    border: 0;
    background: transparent;
    padding: var(--sa-space-2) var(--sa-space-3);
    color: var(--sa-color-fg-subtle);
    cursor: pointer;
    font-size: var(--sa-text-md);
}
.sa-marketing-locale-x:hover {
    color: var(--sa-color-negative);
}
.sa-marketing-locale-add-wrap {
    position: relative;
}
.sa-marketing-locale-add {
    border: 1px dashed var(--sa-color-border);
    background: transparent;
    border-radius: var(--sa-radius-control);
    padding: var(--sa-space-2) var(--sa-space-3);
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-secondary);
    cursor: pointer;
}
.sa-marketing-locale-add:disabled {
    opacity: 0.4;
    cursor: default;
}
.sa-marketing-locale-picker {
    position: absolute;
    top: 100%;
    right: 0;
    margin-top: var(--sa-space-2);
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-field);
    box-shadow: 0 8px 24px var(--sa-shadow-tint-3);
    padding: var(--sa-space-2);
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-1);
    z-index: 20;
    min-width: 80px;
}
.sa-marketing-locale-picker-row {
    border: 0;
    background: transparent;
    padding: var(--sa-space-2) var(--sa-space-3);
    text-align: left;
    border-radius: var(--sa-radius-badge);
    font: 600 var(--sa-text-xs) var(--sa-font-mono);
    cursor: pointer;
}
.sa-marketing-locale-picker-row:hover {
    background: var(--sa-color-accent-surface-strong);
}

.sa-marketing-banner {
    border-radius: var(--sa-radius-field);
    padding: var(--sa-space-3) var(--sa-space-4);
    font-size: var(--sa-text-md);
    margin-bottom: var(--sa-space-4);
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
}
.sa-marketing-banner--error {
    background: var(--sa-color-negative-surface);
    color: var(--sa-color-negative-fg);
    border: 1px solid var(--sa-color-negative-border);
}
.sa-marketing-banner--info {
    background: var(--sa-color-accent-surface-strong);
    color: var(--sa-color-info-fg);
    border: 1px solid var(--sa-color-info-border);
}
.sa-marketing-banner-x {
    margin-left: auto;
    background: transparent;
    border: 0;
    cursor: pointer;
    font-size: var(--sa-text-xl);
    line-height: 1;
    color: inherit;
}
.sa-marketing-loading {
    padding: var(--sa-space-9);
    text-align: center;
    color: var(--sa-color-fg-subtle);
    font-size: var(--sa-text-md);
}

.sa-marketing-toolbar {
    display: flex;
    /* The tab bar and the meta line do not fit side by side below ~672px, and
     * without this they simply pushed the page off its own right edge — at every
     * viewport narrower than that, not just the smallest. Nothing measured it
     * until the overflow guard started asking at each breakpoint band. */
    flex-wrap: wrap;
    gap: var(--sa-space-4);
    align-items: center;
    margin: var(--sa-space-0);
}
.sa-marketing-tabbar {
    display: inline-flex;
    /* Scrolls rather than wraps: a row of tabs broken across two lines reads as
     * two groups. It fits every band except the narrowest phone, where the four
     * tabs need 389px. */
    overflow-x: auto;
    max-width: 100%;
    gap: var(--sa-space-1);
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-field);
    padding: var(--sa-space-1);
}
.sa-marketing-tab {
    padding: var(--sa-space-2) var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
    font: 500 var(--sa-text-md) var(--sa-font-body);
    color: var(--sa-color-fg-secondary);
    background: transparent;
    border: 0;
    cursor: pointer;
    transition:
        background 0.12s,
        color 0.12s;
}
.sa-marketing-tab:hover {
    color: var(--sa-color-fg-heading);
}
.sa-marketing-tab.active {
    background: var(--sa-color-accent-surface-strong);
    color: var(--sa-color-accent-strong);
    font-weight: 600;
}
.sa-marketing-tab-count {
    display: inline-block;
    margin-left: var(--sa-space-2);
    background: var(--sa-color-positive-surface-strong);
    color: var(--sa-color-positive-fg);
    font-size: var(--sa-text-2xs);
    font-weight: 700;
    padding: var(--sa-space-0) var(--sa-space-2);
    border-radius: var(--sa-radius-pill);
}
.sa-marketing-meta {
    margin-left: auto;
    /* Its own contents wrap too: the day, the language and the currency are
     * wider than a phone on their own, so wrapping only the toolbar would move
     * the overflow one level down instead of removing it. */
    flex-wrap: wrap;
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-secondary);
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
}
.sa-marketing-meta code {
    font: 500 var(--sa-text-xs) var(--sa-font-mono);
    background: var(--sa-color-border-soft);
    color: var(--sa-color-fg-secondary);
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-badge);
}

/* ── Public catalog preview ── */
.sa-marketing-window {
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-card);
    overflow: hidden;
}
.sa-marketing-chrome {
    height: 36px;
    background: var(--sa-color-border-soft);
    border-bottom: 1px solid var(--sa-color-border);
    display: flex;
    align-items: center;
    padding: 0 var(--sa-space-4);
    gap: var(--sa-space-2);
}
.sa-marketing-chrome-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
}
.sa-marketing-chrome-url {
    margin-left: var(--sa-space-5);
    flex: 1;
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-badge);
    padding: var(--sa-space-2) var(--sa-space-3);
    font: 500 var(--sa-text-sm) var(--sa-font-mono);
    color: var(--sa-color-fg-secondary);
    max-width: 380px;
}
.sa-marketing-canvas {
    background: linear-gradient(
        180deg,
        var(--sa-color-bg-surface-raised) 0%,
        var(--sa-color-bg-surface) 100%
    );
    padding: var(--sa-space-8) var(--sa-space-8) var(--sa-space-7);
}
.sa-marketing-eyebrow {
    font: 700 var(--sa-text-xs) var(--sa-font-body);
    letter-spacing: var(--sa-tracking-wider);
    text-transform: uppercase;
    color: var(--sa-color-accent);
    text-align: center;
}
.sa-marketing-hero {
    font-size: var(--sa-text-4xl);
    font-weight: 700;
    letter-spacing: var(--sa-tracking-tight);
    color: var(--sa-color-fg-heading);
    text-align: center;
    margin: var(--sa-space-3) 0 var(--sa-space-2);
}
.sa-marketing-sub {
    font-size: var(--sa-text-lg);
    color: var(--sa-color-fg-secondary);
    text-align: center;
    max-width: 540px;
    margin: 0 auto var(--sa-space-7);
}
.sa-marketing-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: var(--sa-space-5);
}
.sa-marketing-card {
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-card);
    padding: var(--sa-space-6) var(--sa-space-6) var(--sa-space-6);
    display: flex;
    flex-direction: column;
    position: relative;
    transition:
        transform 0.15s,
        box-shadow 0.15s,
        border-color 0.15s;
}
.sa-marketing-card:hover {
    transform: translateY(-2px);
    box-shadow: 0 8px 24px var(--sa-shadow-tint-1);
}
.sa-marketing-card.featured {
    border-color: var(--sa-color-info-border);
    box-shadow: 0 10px 32px var(--sa-shadow-tint-2);
}
.sa-marketing-card-badge {
    position: absolute;
    top: calc(-1 * var(--sa-space-3));
    left: 50%;
    transform: translateX(-50%);
    background: var(--sa-color-accent);
    color: var(--sa-color-fg-on-accent);
    font: 700 var(--sa-text-xs) var(--sa-font-body);
    letter-spacing: var(--sa-tracking-wider);
    text-transform: uppercase;
    padding: var(--sa-space-2) var(--sa-space-4);
    border-radius: var(--sa-radius-pill);
    white-space: nowrap;
}
.sa-marketing-card-key {
    font: 700 var(--sa-text-xs) var(--sa-font-mono);
    letter-spacing: var(--sa-tracking-wider);
    color: var(--sa-color-fg-subtle);
    text-transform: uppercase;
}
.sa-marketing-card-name {
    font-size: var(--sa-text-2xl);
    font-weight: 700;
    letter-spacing: var(--sa-tracking-tight);
    color: var(--sa-color-fg-heading);
    margin: var(--sa-space-1) 0 var(--sa-space-2);
}
.sa-marketing-card-desc {
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-secondary);
    line-height: 1.4;
    min-height: 36px;
}
.sa-marketing-card-price {
    margin: var(--sa-space-5) 0 var(--sa-space-2);
    display: flex;
    align-items: baseline;
    gap: var(--sa-space-2);
}
.sa-marketing-card-price-big {
    font-size: var(--sa-text-4xl);
    font-weight: 700;
    letter-spacing: var(--sa-tracking-tight);
    color: var(--sa-color-fg-heading);
}
.sa-marketing-card-price-unit {
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-subtle);
}
.sa-marketing-card-price-y {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-subtle);
    margin-bottom: var(--sa-space-4);
}
.sa-marketing-card-cta {
    width: 100%;
    margin-top: var(--sa-space-4);
    padding: var(--sa-space-3) var(--sa-space-4);
    border-radius: var(--sa-radius-field);
    border: 1px solid var(--sa-color-border);
    background: var(--sa-color-bg-surface);
    color: var(--sa-color-fg-heading);
    font: 600 var(--sa-text-md) var(--sa-font-body);
    cursor: pointer;
    transition:
        background 0.12s,
        border-color 0.12s;
}
.sa-marketing-card-cta:hover {
    background: var(--sa-color-bg-sunken);
}
.sa-marketing-card.featured .sa-marketing-card-cta {
    background: var(--sa-color-accent);
    border-color: var(--sa-color-accent);
    color: var(--sa-color-fg-on-accent);
}
.sa-marketing-card.featured .sa-marketing-card-cta:hover {
    background: var(--sa-color-accent-strong);
}
.sa-marketing-card-trialnote {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-subtle);
    text-align: center;
    margin-top: var(--sa-space-2);
}
.sa-marketing-card.has-promo {
    border-color: var(--sa-color-positive-strong);
}
.sa-marketing-promo-ribbon {
    position: absolute;
    top: var(--sa-space-4);
    right: calc(-1 * var(--sa-space-1));
    color: var(--sa-color-fg-on-accent);
    font-size: var(--sa-text-xs);
    font-weight: 700;
    padding: var(--sa-space-1) var(--sa-space-4) var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-badge) 0 0 var(--sa-radius-badge);
}
.sa-marketing-card-price-strike {
    display: flex;
    gap: var(--sa-space-3);
    align-items: baseline;
    margin-top: var(--sa-space-1);
}
.sa-marketing-card-price-strike s {
    color: var(--sa-color-fg-subtle);
    font-size: var(--sa-text-lg);
}
.sa-marketing-price-regular {
    font-size: var(--sa-text-2xs);
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wide);
    color: var(--sa-color-fg-subtle);
}
.sa-marketing-card-fineprint {
    font-size: var(--sa-text-2xs);
    color: var(--sa-color-positive);
    text-align: center;
    margin-top: var(--sa-space-2);
}
.sa-marketing-card-includes {
    margin-top: var(--sa-space-5);
    font-size: var(--sa-text-xs);
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
    color: var(--sa-color-fg-subtle);
    font-weight: 700;
}
.sa-marketing-card-features {
    list-style: none;
    padding: 0;
    margin: var(--sa-space-3) 0 0;
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-body);
}
.sa-marketing-card-features li {
    display: flex;
    align-items: flex-start;
    gap: var(--sa-space-3);
    line-height: 1.35;
}
.sa-marketing-card-features .sa-marketing-tick {
    color: var(--sa-color-positive-strong);
    flex: 0 0 14px;
    margin-top: var(--sa-space-0);
}
.sa-marketing-card-features b {
    color: var(--sa-color-fg-heading);
    font-weight: 700;
}
.sa-marketing-card-features-empty {
    margin-top: var(--sa-space-3);
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-subtle);
}

/* ── Marketing administration ── */
.sa-marketing-admin {
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-tile);
}
.sa-marketing-admin-head {
    padding: var(--sa-space-4) var(--sa-space-5);
    border-bottom: 1px solid var(--sa-color-border-soft);
    display: flex;
    align-items: center;
    gap: var(--sa-space-4);
}
.sa-marketing-admin-title {
    font-size: var(--sa-text-lg);
    font-weight: 700;
    letter-spacing: var(--sa-tracking-normal);
    color: var(--sa-color-fg-heading);
}
.sa-marketing-admin-sub {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-secondary);
}
.sa-marketing-admin-grid {
    display: grid;
    grid-template-columns: 40px 1.6fr 1fr 1.4fr 1fr;
    align-items: stretch;
}
.sa-marketing-admin-thead {
    display: contents;
}
.sa-marketing-admin-thead > div {
    background: var(--sa-color-bg-surface-raised);
    padding: var(--sa-space-3) var(--sa-space-4);
    font-size: var(--sa-text-xs);
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
    color: var(--sa-color-fg-secondary);
    font-weight: 700;
    border-bottom: 1px solid var(--sa-color-border);
}
.sa-marketing-admin-row {
    display: contents;
}
/* The row opens the editor, so it feeds back like something that does — but it
 * is `display: contents` and has no box to paint, so the feedback goes on its
 * cells. `:hover` still matches here: the element stays in the tree for hit
 * testing even without a box of its own. */
.sa-marketing-admin-row:not(.sa-marketing-admin-row--disabled) > div {
    cursor: pointer;
}
.sa-marketing-admin-row:not(.sa-marketing-admin-row--disabled):hover > div,
.sa-marketing-admin-row--open > div {
    background: var(--sa-color-bg-sunken);
}

/* The drag: the row being moved recedes, and the line marks where releasing
 * would put it. Both are drawn on the cells for the same reason the hover is —
 * a `display: contents` row has no box to draw on. `box-shadow` rather than a
 * border, so the line does not add a pixel to the row's height and shift the
 * rest of the list under the pointer. */
.sa-marketing-admin-row--dragging > div {
    opacity: 0.5;
}
.sa-marketing-admin-row--drop-above > div {
    box-shadow: inset 0 2px 0 0 var(--sa-color-accent);
}
.sa-marketing-admin-row--drop-below > div {
    box-shadow: inset 0 -2px 0 0 var(--sa-color-accent);
}

.sa-marketing-grip-cell {
    padding-right: 0 !important;
    justify-content: center;
}
.sa-marketing-grip {
    display: grid;
    place-items: center;
    border: 0;
    background: none;
    padding: var(--sa-space-1);
    border-radius: var(--sa-radius-field);
    color: var(--sa-color-fg-subtle);
    cursor: grab;
    /* Without this the browser scrolls the page instead of letting the handle
     * have the gesture — on a touch device the drag would never start. */
    touch-action: none;
}
.sa-marketing-grip:hover:not(:disabled) {
    color: var(--sa-color-fg-body);
    background: var(--sa-color-border-soft);
}
.sa-marketing-grip:disabled {
    cursor: default;
    opacity: 0.4;
}
.sa-marketing-grip--dragging {
    cursor: grabbing;
    color: var(--sa-color-accent);
}
.sa-marketing-admin-row > div {
    padding: var(--sa-space-4) var(--sa-space-4);
    border-bottom: 1px solid var(--sa-color-border-soft);
    display: flex;
    align-items: center;
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-heading);
}
.sa-marketing-admin-row--disabled > div {
    background: var(--sa-color-bg-surface-raised);
}
/* The identity block is the row's keyboard path into the editor. It is a
 * `<button>`, and it must not look like one: the row already reports that it is
 * clickable, and a framed control in the first cell would read as an action
 * rather than as the row's name. What it keeps is the focus ring — the one
 * piece of button chrome a keyboard user cannot do without. */
.sa-marketing-plan-cell {
    display: flex;
    align-items: center;
    gap: var(--sa-space-4);
    width: 100%;
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
    padding: var(--sa-space-2);
    margin: calc(-1 * var(--sa-space-2));
    border-radius: var(--sa-radius-field);
}

.sa-marketing-plan-cell--static {
    cursor: default;
}

.sa-marketing-plan-mark {
    width: 32px;
    height: 32px;
    border-radius: var(--sa-radius-field);
    display: grid;
    place-items: center;
    font: 700 var(--sa-text-2xs) var(--sa-font-mono);
    border: 1px solid;
}
/* Key, name and status on one line, as in the bundle list: the status belongs
 * to the plan, and a column of its own put it five cells away from the name it
 * describes. */
.sa-marketing-plan-titlerow {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    flex-wrap: wrap;
}
.sa-marketing-plan-label {
    font-size: var(--sa-text-md);
    font-weight: 700;
    color: var(--sa-color-fg-heading);
}
.sa-marketing-plan-key {
    font: 500 var(--sa-text-xs) var(--sa-font-mono);
    color: var(--sa-color-fg-subtle);
}

.sa-marketing-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--sa-space-2);
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-pill);
    font-size: var(--sa-text-xs);
    font-weight: 600;
    border: 1px solid;
}
.sa-marketing-chip--muted {
    background: var(--sa-color-border-soft);
    color: var(--sa-color-fg-secondary);
    border-color: var(--sa-color-border-strong);
}
.sa-marketing-chip--featured {
    background: var(--sa-color-accent-surface-strong);
    color: var(--sa-color-accent-strong);
    border-color: var(--sa-color-info-border);
}
.sa-marketing-chip--scheduled {
    background: var(--sa-color-scheduled-surface);
    color: var(--sa-color-scheduled-fg);
    border-color: var(--sa-color-scheduled-border);
}
.sa-marketing-chip--live {
    background: var(--sa-color-positive-surface);
    color: var(--sa-color-positive-fg);
    border-color: var(--sa-color-positive-border);
}
.sa-marketing-chip--live::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
}

/* The open editor is a WELL under its row, not another row.
 *
 * It used to end on a gradient whose last stop was `--sa-color-bg-surface` —
 * exactly the colour of the next row — closed by the same soft hairline that
 * separates any two rows. Nothing then said where the editor stopped, so the
 * following plan read as part of the plan being edited.
 *
 * Three things say it now, and each carries a different half of the message:
 * the surface is recessed (`bg-sunken`, which is what a well is for), an accent
 * edge on the left ties the panel to the row it belongs to, and a real border
 * closes it at the bottom instead of a hairline that means "next row". */
.sa-marketing-admin-expand {
    grid-column: 1 / -1;
    background: var(--sa-color-bg-sunken);
    border-left: 2px solid var(--sa-color-accent);
    border-bottom: 2px solid var(--sa-color-border-strong);
    padding: var(--sa-space-5) var(--sa-space-6) var(--sa-space-6);
}
.sa-marketing-expand-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.3fr);
    gap: var(--sa-space-7);
}
.sa-marketing-expand-col {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-4);
}
.sa-marketing-expand-sec {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
}
.sa-marketing-expand-label {
    font-size: var(--sa-text-xs);
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
    color: var(--sa-color-fg-secondary);
    font-weight: 700;
}
.sa-marketing-expand-hint {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-subtle);
}
/* Widths, not looks: the look is the theme's `field.css`. */
.sa-marketing-field--badge .q-field {
    max-width: 120px;
}

/* The trial-days field: a number that is two digits wide, in a row of prose. */
.sa-marketing-field--number .q-field {
    max-width: 96px;
}

.sa-marketing-field-head {
    display: flex;
    align-items: baseline;
    gap: var(--sa-space-3);
    flex-wrap: wrap;
}
.sa-marketing-source-hint {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-subtle);
}
.sa-marketing-source-hint em {
    color: var(--sa-color-fg-secondary);
    font-style: normal;
}
.sa-marketing-locked-value {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    padding: var(--sa-space-3) var(--sa-space-3);
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-badge);
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-heading);
}
.sa-marketing-locked-hint {
    font-size: var(--sa-text-2xs);
    text-transform: uppercase;
    color: var(--sa-color-fg-subtle);
    background: var(--sa-color-bg-sunken);
    padding: var(--sa-space-0) var(--sa-space-2);
    border-radius: var(--sa-radius-badge);
    margin-left: auto;
}
.sa-marketing-trial-row {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-field);
    padding: var(--sa-space-3) var(--sa-space-4);
}
.sa-marketing-trial-label {
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-heading);
}
.sa-marketing-trial-days {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: var(--sa-space-2);
}
.sa-marketing-trial-unit {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-secondary);
}

.sa-marketing-tf-head {
    display: flex;
    align-items: center;
}
.sa-marketing-tf-list {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-2);
}
.sa-marketing-tf-row {
    display: grid;
    grid-template-columns: 22px minmax(0, 1.4fr) minmax(0, 1fr) auto;
    gap: var(--sa-space-3);
    align-items: center;
}
.sa-marketing-tf-num {
    font: 600 var(--sa-text-xs) var(--sa-font-mono);
    color: var(--sa-color-fg-subtle);
    text-align: center;
}
.sa-marketing-tf-actions {
    display: flex;
    gap: var(--sa-space-1);
}
.sa-marketing-iconbtn {
    width: 24px;
    height: 24px;
    display: grid;
    place-items: center;
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-badge);
    cursor: pointer;
    font: 600 var(--sa-text-2xs) var(--sa-font-body);
    color: var(--sa-color-fg-secondary);
    padding: 0;
    transition:
        background 0.12s,
        border-color 0.12s;
}
.sa-marketing-iconbtn:hover:not(:disabled) {
    background: var(--sa-color-border-soft);
    border-color: var(--sa-color-border-strong);
}
.sa-marketing-iconbtn:disabled {
    opacity: 0.35;
    cursor: not-allowed;
}
.sa-marketing-tf-empty {
    padding: var(--sa-space-4);
    text-align: center;
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-subtle);
    background: var(--sa-color-bg-surface);
    border: 1px dashed var(--sa-color-border-strong);
    border-radius: var(--sa-radius-field);
}
.sa-marketing-tf-reason {
    margin: var(--sa-space-1) 0 0;
    font-size: var(--sa-text-sm);
    color: var(--sa-color-negative-fg);
}
.sa-marketing-tf-add {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
    margin-top: var(--sa-space-2);
}
.sa-marketing-tf-suggestions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sa-space-2);
    align-items: center;
}
.sa-marketing-tf-chip {
    display: inline-flex;
    align-items: center;
    gap: var(--sa-space-2);
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-pill);
    background: var(--sa-color-bg-surface);
    border: 1px dashed var(--sa-color-border-strong);
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-secondary);
    cursor: pointer;
    transition:
        background 0.12s,
        border-color 0.12s,
        color 0.12s;
}
.sa-marketing-tf-chip em {
    /* No colour of its own — the mono face and the smaller step already set it
     * apart from the chip's label, and a colour here does not follow the chip.
     * `--sa-color-fg-subtle` stayed put when :hover moved the chip's surface to
     * a 22 % accent tint, which measured 2.92:1 in the dark theme: a foreground
     * declared without the background it will end up on is a pair nothing can
     * check, and this one was wrong in exactly the state nobody screenshots. */
    font-style: normal;
    font: 500 var(--sa-text-xs) var(--sa-font-mono);
}
.sa-marketing-tf-chip:hover:not(:disabled) {
    background: var(--sa-color-accent-surface-strong);
    border-color: var(--sa-color-info-border);
    border-style: solid;
    color: var(--sa-color-accent-strong);
}
.sa-marketing-tf-chip:disabled {
    opacity: 0.5;
    cursor: not-allowed;
}

@media (max-width: 1023.98px) {
    .sa-marketing-expand-grid {
        grid-template-columns: 1fr;
    }

    /* A plan takes two lines: its name, and its settings below it, each under
     * its own name. Side by side the five columns are as wide as their longest
     * word, which in German is wider than a phone. */
    .sa-marketing-admin-grid {
        grid-template-columns: 40px auto minmax(0, 136px) 1fr;
    }
    .sa-marketing-admin-thead {
        display: none;
    }
    .sa-marketing-grip-cell {
        grid-row: span 2;
    }
    .sa-marketing-admin-row > div:nth-child(2) {
        grid-column: 2 / -1;
        padding-bottom: var(--sa-space-2);
        border-bottom: 0;
    }
    .sa-marketing-admin-row > .sa-marketing-admin-setting {
        flex-direction: column;
        align-items: flex-start;
        gap: var(--sa-space-2);
        padding: 0 var(--sa-space-3) var(--sa-space-4);
    }
    .sa-marketing-admin-setting::before {
        content: attr(data-label);
        font-size: var(--sa-text-xs);
        color: var(--sa-color-fg-secondary);
    }
}

/* Version tabs below the plan name — visible only when the plan
 * has multiple published versions (e.g. v2 active + v3 planned).
 * Sim pattern: small pills, active version inverted. */
.sa-marketing-version-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sa-space-2);
    margin-top: var(--sa-space-2);
}
.sa-marketing-version-tab {
    border: 1px solid var(--sa-color-border);
    background: var(--sa-color-bg-surface);
    border-radius: var(--sa-radius-badge);
    padding: var(--sa-space-1) var(--sa-space-3);
    font: 600 var(--sa-text-xs) var(--sa-font-mono, ui-monospace, monospace);
    color: var(--sa-color-fg-muted);
    cursor: pointer;
    letter-spacing: var(--sa-tracking-wide);
    transition:
        border-color 0.1s,
        background 0.1s,
        color 0.1s;
}
.sa-marketing-version-tab:hover {
    border-color: var(--sa-color-border-strong);
    background: var(--sa-color-bg-sunken);
    color: var(--sa-color-fg-secondary);
}
.sa-marketing-version-tab--active {
    border-color: var(--sa-color-accent-strong);
    background: var(--sa-color-accent-surface-strong);
    color: var(--sa-color-accent-strong);
}
</style>
