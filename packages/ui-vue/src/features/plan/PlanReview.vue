<template>
    <div class="pr">
        <AdminHero :title="isPublished ? msg.review.titleVersion : msg.review.title">
            <template #subtitle>
                {{ isPublished ? msg.review.subtitleVersionLead : msg.review.subtitleLead }}
                <code class="pr-mono">{{ plan.planKey }}@v{{ version.version }}</code>
                {{ isPublished ? msg.review.subtitleVersionTail : msg.review.subtitleTail }}
            </template>
            <template #actions>
                <q-btn
                    flat
                    no-caps
                    icon="arrow_back"
                    :label="common.back"
                    :disable="publishing || saving"
                    @click="$emit('back')"
                />
                <q-btn
                    v-if="!isPublished"
                    flat
                    no-caps
                    :label="saving ? msg.review.saving : msg.review.saveAsDraft"
                    :disable="publishing || saving"
                    @click="$emit('saveAndExit')"
                />
                <q-btn
                    unelevated
                    no-caps
                    color="primary"
                    :icon="isPublished ? undefined : 'bolt'"
                    :label="mainLabel"
                    :disable="!passesChecks || publishing || saving"
                    :title="passesChecks ? undefined : blockedText"
                    @click="onMain"
                />
            </template>
        </AdminHero>

        <AdminBody>
            <AdminBanner v-if="publishError" tone="warning" class="pr-banner">
                {{ publishError }}
            </AdminBanner>
            <StrictModeHints :warnings="findings" :labels="hintLabels" class="q-mb-md" />

            <div class="pr-grid">
                <!-- Left column -->
                <div class="pr-col">
                    <div class="pr-card">
                        <h3 class="pr-card-title">{{ msg.review.cardMasterData }}</h3>
                        <div class="pr-row">
                            <div class="pr-label">{{ msg.review.labelPlanKey }}</div>
                            <div class="pr-val pr-mono">{{ plan.planKey }}</div>
                        </div>
                        <div class="pr-row">
                            <div class="pr-label">{{ msg.review.labelDisplayName }}</div>
                            <div class="pr-val">{{ plan.label }}</div>
                        </div>
                        <div class="pr-row">
                            <div class="pr-label">{{ common.description }}</div>
                            <div class="pr-val">
                                <template v-if="plan.description">{{ plan.description }}</template>
                                <i v-else class="pr-missing">{{ msg.review.missing }}</i>
                            </div>
                        </div>
                    </div>

                    <div class="pr-card">
                        <h3 class="pr-card-title">{{ pricingCardTitle }}</h3>
                        <div class="pr-row">
                            <div class="pr-label">{{ msg.review.labelValidFrom }}</div>
                            <div class="pr-val">
                                <template v-if="version.validFrom">{{
                                    formatStoredDay(version.validFrom, intlLocale)
                                }}</template>
                                <i v-else class="pr-missing">{{
                                    msg.review.missingRequiredOnPublish
                                }}</i>
                            </div>
                        </div>
                        <div class="pr-row">
                            <div class="pr-label">{{ msg.review.labelValidUntil }}</div>
                            <div class="pr-val">
                                <template v-if="version.validUntil">{{
                                    formatStoredDay(version.validUntil, intlLocale)
                                }}</template>
                                <span v-else class="pr-inf">{{ msg.review.unlimited }}</span>
                            </div>
                        </div>
                        <div class="pr-row">
                            <div class="pr-label">{{ msg.review.labelMonthlyPrice }}</div>
                            <div class="pr-val">
                                <template v-if="hasMonthly">{{
                                    formatMoney(version.monthlyNet)
                                }}</template>
                                <i v-else class="pr-missing">{{ msg.review.missing }}</i>
                            </div>
                        </div>
                        <div class="pr-row">
                            <div class="pr-label">{{ msg.review.labelYearlyPrice }}</div>
                            <div class="pr-val">{{ formatMoney(version.yearlyNet) }}</div>
                        </div>
                        <div class="pr-row">
                            <div class="pr-label">{{ msg.review.labelPublicCatalog }}</div>
                            <div class="pr-val">
                                <span v-if="version.marketed" class="pr-chip pr-chip--live">{{
                                    msg.review.visibleInCatalog
                                }}</span>
                                <span v-else class="pr-chip pr-chip--muted">{{
                                    msg.review.hiddenFromCatalog
                                }}</span>
                            </div>
                        </div>
                    </div>

                    <div class="pr-card">
                        <h3 class="pr-card-title">{{ componentsCardTitle }}</h3>
                        <div class="pr-components">
                            <div class="pr-comp-col">
                                <div class="pr-comp-head pr-comp-head--quota">
                                    {{ quotaSectionTitle }}
                                </div>
                                <div v-for="q in quotaList" :key="q.key" class="pr-comp-item">
                                    <span>{{ q.label }}</span>
                                    <b
                                        >{{ q.value.toLocaleString(intlLocale)
                                        }}{{ q.unit ? ' ' + q.unit : '' }}</b
                                    >
                                </div>
                                <div v-if="quotaList.length === 0" class="pr-comp-empty">
                                    {{ msg.review.componentEmpty }}
                                </div>
                            </div>
                            <div class="pr-comp-col">
                                <div class="pr-comp-head pr-comp-head--feature">
                                    {{ featureSectionTitle }}
                                </div>
                                <div v-for="f in featureList" :key="f.key" class="pr-comp-item">
                                    <span>{{ f.label }}</span>
                                </div>
                                <div v-if="featureList.length === 0" class="pr-comp-empty">
                                    {{ msg.review.componentEmpty }}
                                </div>
                            </div>
                            <div class="pr-comp-col">
                                <div class="pr-comp-head pr-comp-head--bundle">
                                    {{ bundleSectionTitle }}
                                </div>
                                <div v-for="b in bundleList" :key="b.key" class="pr-comp-item">
                                    <span>{{ b.label }}</span>
                                </div>
                                <div v-if="bundleList.length === 0" class="pr-comp-empty">
                                    {{ msg.review.componentEmpty }}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                <!-- Right column -->
                <div class="pr-col">
                    <div class="pr-card">
                        <h3 class="pr-card-title">
                            {{ msg.review.cardChangeNote }} <span class="pr-req">*</span>
                        </h3>
                        <p class="pr-card-hint">{{ msg.review.changeNoteHint }}</p>
                        <div v-if="changeNote" class="pr-note">
                            {{ changeNote }}
                        </div>
                        <div v-else class="pr-note pr-note--missing">
                            {{ msg.review.changeNoteMissing }}
                        </div>
                    </div>

                    <div class="pr-card">
                        <h3 class="pr-card-title">
                            {{
                                isPublished
                                    ? msg.review.cardChecklistVersion
                                    : msg.review.cardChecklist
                            }}
                        </h3>
                        <div class="pr-checks">
                            <div
                                v-for="c in checks"
                                :key="c.id"
                                class="pr-check"
                                :class="c.ok ? 'pr-check--ok' : 'pr-check--warn'"
                            >
                                <span class="pr-check-mark">
                                    <q-icon v-if="c.ok" name="check" size="11px" />
                                    <q-icon v-else name="warning" size="11px" />
                                </span>
                                <span>{{ c.label }}</span>
                            </div>
                        </div>
                    </div>

                    <div v-if="predecessor && !isPublished" class="pr-card pr-card--regress">
                        <h3 class="pr-card-title">{{ msg.review.cardRegression }}</h3>
                        <p class="pr-card-hint">{{ msg.review.regressionHint }}</p>
                        <label class="pr-toggle">
                            <q-checkbox
                                v-model="forceRegressive"
                                dense
                                :label="msg.review.forceRegressive"
                            />
                        </label>
                    </div>

                    <div v-if="!isPublished" class="pr-card">
                        <h3 class="pr-card-title">{{ msg.review.cardZeroPrice }}</h3>
                        <p class="pr-card-hint">{{ msg.review.zeroPriceHint }}</p>
                        <label class="pr-toggle">
                            <q-checkbox
                                v-model="allowZeroPrice"
                                dense
                                :label="msg.review.allowZeroPrice"
                            />
                        </label>
                    </div>

                    <div class="pr-card pr-card--impact">
                        <h3 class="pr-card-title">{{ msg.review.cardTenantImpact }}</h3>
                        <div class="pr-impact">
                            <div class="pr-impact-num">{{ tenantImpact }}</div>
                            <div class="pr-impact-text">{{ impactText }}</div>
                        </div>
                    </div>
                </div>
            </div>
        </AdminBody>
    </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { PlanRow, PlanVersionRow, StrictModeWarning } from '@saasicat/core';
import { formatMessage } from '../../client/i18n/format.js';
import { formatStoredDay, storedDayOf } from '../../client/installation-day.js';
import type { HintLabels } from '../../client/strict-mode-hints.js';
import { useInstallationCurrency } from '../../vue/use-installation-currency.js';
import { useSaMessages, useSuperAdminI18n } from '../../vue/use-super-admin-i18n.js';
// This view replaces the page hero while it is open: its actions hang on the
// publish checklist and the force flags below, which live here.
import AdminBody from '../../ui/page/AdminBody.vue';
import AdminHero from '../../ui/page/AdminHero.vue';
import AdminBanner from '../../ui/feedback/AdminBanner.vue';
import StrictModeHints from '../version-draft/StrictModeHints.vue';

// PlanReview — step 3 of the plan wizard. Shows what the editor holds, read
// only and not stored yet, and says what is still missing. A draft is saved or
// published from here; a version that is published and not on sale yet is only
// saved.

interface DiscoveryQuota {
    quotaKey: string;
    label?: string | null;
    unit?: string | null;
}
interface BundleEntry {
    bundleKey: string;
    label?: string | null;
    features: string[];
}
interface FeatureMeta {
    label?: string;
}

const props = withDefaults(
    defineProps<{
        plan: PlanRow;
        /** The version to be reviewed, with `publishedAt` where it is published already. */
        version: PlanVersionRow;
        /** The version it follows, or null for the first one. */
        predecessor?: PlanVersionRow | null;
        availableQuotas?: DiscoveryQuota[];
        availableBundles?: BundleEntry[];
        featureRegistry?: Record<string, FeatureMeta>;
        /** Tenants with a subscription on this plan, whichever version it is. */
        tenantImpactCount?: number;
        /** "Save as draft" in progress. */
        saving?: boolean;
        /** "Publish" in progress. */
        publishing?: boolean;
        /** Error text of a review action (save or publish). */
        publishError?: string | null;
        /** What the check of the version found, where that is what refused it. */
        findings?: StrictModeWarning[];
    }>(),
    {
        predecessor: null,
        availableQuotas: () => [],
        availableBundles: () => [],
        featureRegistry: () => ({}),
        tenantImpactCount: 0,
        saving: false,
        publishing: false,
        publishError: null,
        findings: () => [],
    },
);

const emit = defineEmits<{
    (e: 'back'): void;
    (e: 'saveAndExit'): void;
    (e: 'publish', payload: { forceRegressive: boolean; allowZeroPrice: boolean }): void;
}>();

const msg = useSaMessages('plans');
const { intlLocale } = useSuperAdminI18n();
const currency = useInstallationCurrency();
const common = useSaMessages('common');

const forceRegressive = ref(false);
const allowZeroPrice = ref(false);
// The word was given for a comparison with one version, not with whichever comes to be before this.
watch(
    () => props.predecessor?.id,
    () => {
        forceRegressive.value = false;
    },
);

const isPublished = computed(() => props.version.publishedAt !== null);
/** The note; blanks say nothing, so they are none. */
const changeNote = computed(() => props.version.changeNote?.trim() ?? '');

const hintLabels = computed<HintLabels>(() => ({
    features: Object.fromEntries(
        Object.entries(props.featureRegistry).map(([key, meta]) => [key, meta.label]),
    ),
    quotas: Object.fromEntries(
        props.availableQuotas.map(({ quotaKey, label }) => [quotaKey, label ?? undefined]),
    ),
}));

/** What the one coloured button does: it publishes, or saves what is published already. */
const mainLabel = computed(() => {
    const { saving, saveVersion, publishing, publishVersion } = msg.value.review;
    if (isPublished.value) return props.saving ? saving : saveVersion;
    if (props.publishing) return publishing;
    return formatMessage(publishVersion, { version: props.version.version });
});

const blockedText = computed(() =>
    isPublished.value ? msg.value.review.saveBlocked : msg.value.review.publishBlocked,
);

const pricingCardTitle = computed(() =>
    formatMessage(msg.value.review.cardPricing, { version: props.version.version }),
);

function quotasOf(v: PlanVersionRow): Record<string, number> {
    if (v.quotas && Object.keys(v.quotas).length > 0) return v.quotas;
    const legacy: Record<string, number> = {};
    if (typeof v.maxUsers === 'number') legacy.users = v.maxUsers;
    if (typeof v.maxVehicles === 'number') legacy.vehicles = v.maxVehicles;
    if (typeof v.maxStorageGb === 'number') legacy.storageGb = v.maxStorageGb;
    return legacy;
}

const quotaList = computed(() =>
    Object.entries(quotasOf(props.version))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, value]) => {
            const def = props.availableQuotas.find((q) => q.quotaKey === key);
            return { key, value, label: def?.label || key, unit: def?.unit || '' };
        }),
);

const featureList = computed(() =>
    [...props.version.features].sort().map((key) => ({
        key,
        label: props.featureRegistry[key]?.label ?? key,
    })),
);

const bundleList = computed(() =>
    [...(props.version.bundles ?? [])].sort().map((key) => {
        const def = props.availableBundles.find((b) => b.bundleKey === key);
        return { key, label: def?.label || key };
    }),
);

const componentTotal = computed(
    () => quotaList.value.length + featureList.value.length + bundleList.value.length,
);

const componentsCardTitle = computed(() =>
    formatMessage(msg.value.review.cardComponents, { total: componentTotal.value }),
);
const quotaSectionTitle = computed(() =>
    formatMessage(msg.value.review.componentQuotas, { count: quotaList.value.length }),
);
const featureSectionTitle = computed(() =>
    formatMessage(msg.value.review.componentFeatures, { count: featureList.value.length }),
);
const bundleSectionTitle = computed(() =>
    formatMessage(msg.value.review.componentBundles, { count: bundleList.value.length }),
);

const tenantImpact = computed(() => props.tenantImpactCount.toLocaleString(intlLocale.value));

const impactText = computed(() =>
    props.tenantImpactCount === 0
        ? msg.value.review.impactNone
        : formatMessage(msg.value.review.impactSome, {
              count: tenantImpact.value,
              version: props.version.version,
          }),
);

// Valid price — even 0 € (free plan) counts as set; only an
// invalid/empty value counts as "missing".
const hasMonthly = computed(() => {
    const n = Number(props.version.monthlyNet);
    return props.version.monthlyNet !== '' && Number.isFinite(n) && n >= 0;
});

// `validFrom` must lie strictly after the predecessor version's `validFrom` —
// otherwise the publish endpoint rejects.
const validFromAfterPredecessor = computed(() => {
    const prev = props.predecessor;
    if (!prev?.validFrom || !props.version.validFrom) return true;
    return storedDayOf(props.version.validFrom) > storedDayOf(prev.validFrom);
});

function formatMoney(raw: string | number): string {
    const num = typeof raw === 'string' ? Number(raw) : raw;
    if (!Number.isFinite(num)) return String(raw);
    if (num === 0) return msg.value.review.priceFree;
    return currency.money(num);
}

interface Check {
    id: string;
    label: string;
    ok: boolean;
}

/**
 * What stands between the version and its sale. One that is published already is
 * only saved, and a plan may be sold without a quota or a feature of its own:
 * the server lets it, so a price or a note can be put right there.
 */
const checks = computed<Check[]>(() => [
    { id: 'key', label: msg.value.review.checkPlanKey, ok: Boolean(props.plan.planKey) },
    { id: 'label', label: msg.value.review.checkDisplayName, ok: Boolean(props.plan.label) },
    ...(isPublished.value
        ? []
        : [
              {
                  id: 'quota',
                  label: msg.value.review.checkQuota,
                  ok: quotaList.value.length > 0,
              },
              {
                  id: 'feature',
                  label: msg.value.review.checkFeature,
                  ok: featureList.value.length > 0,
              },
          ]),
    {
        id: 'validFrom',
        label: msg.value.review.checkValidFrom,
        ok: Boolean(props.version.validFrom),
    },
    {
        id: 'validFromOrder',
        label: props.predecessor
            ? formatMessage(msg.value.review.checkValidFromAfterPredecessor, {
                  version: props.predecessor.version,
              })
            : msg.value.review.checkValidFromAfterPrevious,
        ok: validFromAfterPredecessor.value,
    },
    {
        id: 'changeNote',
        label: msg.value.review.checkChangeNote,
        ok: changeNote.value !== '',
    },
]);

const passesChecks = computed(() => checks.value.every((c) => c.ok));

function onMain(): void {
    if (!passesChecks.value || props.publishing || props.saving) return;
    if (isPublished.value) {
        emit('saveAndExit');
        return;
    }
    emit('publish', {
        forceRegressive: forceRegressive.value,
        allowZeroPrice: allowZeroPrice.value,
    });
}
</script>

<style scoped>
.pr {
    min-height: 100%;
    box-sizing: border-box;
}
.pr-mono {
    font-family: var(--sa-font-mono);
    font-weight: 600;
}

.pr-banner {
    margin-bottom: var(--sa-space-4);
}

.pr-grid {
    display: grid;
    grid-template-columns: 1.2fr 1fr;
    gap: var(--sa-space-5);
    align-items: start;
}
.pr-col {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-4);
}
.pr-card {
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-tile);
    padding: var(--sa-space-5) var(--sa-space-6);
}
.pr-card--regress {
    background: var(--sa-color-warning-surface);
    border-color: var(--sa-color-warning-border);
}
.pr-card--impact {
    background: linear-gradient(
        180deg,
        var(--sa-color-accent-surface) 0%,
        var(--sa-color-bg-surface) 100%
    );
    border-color: var(--sa-color-accent-border);
}
.pr-card-title {
    font: 700 var(--sa-text-lg) var(--sa-font-head);
    letter-spacing: var(--sa-tracking-normal);
    color: var(--sa-color-fg-heading);
    margin: 0 0 var(--sa-space-4);
}
.pr-req {
    color: var(--sa-color-negative);
}
.pr-card-hint {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
    margin: calc(-1 * var(--sa-space-2)) 0 var(--sa-space-3);
    line-height: 1.5;
}

.pr-row {
    display: flex;
    align-items: baseline;
    gap: var(--sa-space-4);
    padding: var(--sa-space-3) 0;
    border-bottom: 1px solid var(--sa-color-border-soft);
}
.pr-row:last-child {
    border-bottom: 0;
}
.pr-label {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
    min-width: 130px;
}
.pr-val {
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-heading);
    font-weight: 500;
}
.pr-missing {
    color: var(--sa-color-fg-muted);
    font-weight: 400;
}
.pr-inf {
    color: var(--sa-color-positive);
    font-weight: 600;
}

.pr-chip {
    display: inline-flex;
    align-items: center;
    padding: var(--sa-space-1) var(--sa-space-3);
    border-radius: var(--sa-radius-pill);
    font-size: var(--sa-text-xs);
    font-weight: 600;
    border: 1px solid;
}
.pr-chip--live {
    background: var(--sa-color-positive-surface);
    color: var(--sa-color-positive);
    border-color: var(--sa-color-positive-border);
}
.pr-chip--muted {
    background: var(--sa-color-border-soft);
    color: var(--sa-color-fg-muted);
    border-color: var(--sa-color-border);
}

.pr-components {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--sa-space-4);
}
.pr-comp-head {
    font-size: var(--sa-text-xs);
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
    font-weight: 700;
    margin-bottom: var(--sa-space-2);
}
.pr-comp-head--quota {
    color: var(--sa-color-quota);
}
.pr-comp-head--feature {
    color: var(--sa-color-feature);
}
.pr-comp-head--bundle {
    color: var(--sa-color-warning-strong);
}
.pr-comp-item {
    display: flex;
    justify-content: space-between;
    gap: var(--sa-space-2);
    font-size: var(--sa-text-sm);
    padding: var(--sa-space-1) 0;
    border-bottom: 1px solid var(--sa-color-border-soft);
    color: var(--sa-color-fg-body);
}
.pr-comp-item b {
    color: var(--sa-color-fg-heading);
}
.pr-comp-empty {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
    font-style: italic;
    padding: var(--sa-space-1) 0;
}

.pr-note {
    font-size: var(--sa-text-md);
    line-height: 1.55;
    color: var(--sa-color-fg-body);
    background: var(--sa-color-border-soft);
    border-radius: var(--sa-radius-control);
    padding: var(--sa-space-3) var(--sa-space-4);
}
.pr-note--missing {
    background: var(--sa-color-warning-surface);
    color: var(--sa-color-warning);
}

.pr-checks {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.pr-check {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    font-size: var(--sa-text-md);
}
.pr-check--ok {
    color: var(--sa-color-fg-heading);
}
.pr-check--warn {
    color: var(--sa-color-warning);
}
.pr-check-mark {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    flex: 0 0 auto;
}
.pr-check--ok .pr-check-mark {
    background: var(--sa-color-positive-surface);
    color: var(--sa-color-positive);
}
.pr-check--warn .pr-check-mark {
    background: var(--sa-color-warning-surface);
    color: var(--sa-color-warning);
}

.pr-toggle {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-heading);
    cursor: pointer;
}

.pr-impact {
    display: flex;
    gap: var(--sa-space-5);
    align-items: center;
}
.pr-impact-num {
    font: 700 40px/1 var(--sa-font-head);
    letter-spacing: var(--sa-tracking-tight);
    color: var(--sa-color-fg-heading);
}
.pr-impact-text {
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-body);
    line-height: 1.5;
}

@media (max-width: 1023.98px) {
    .pr-grid {
        grid-template-columns: 1fr;
    }
    .pr-components {
        grid-template-columns: 1fr;
    }
}
</style>
