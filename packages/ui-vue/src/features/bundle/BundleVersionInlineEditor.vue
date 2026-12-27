<template>
    <div class="bve">
        <BundleStatusBanner :version="version" :now="now" @discard="$emit('discard')" />

        <div class="bve-grid">
            <!-- LEFT: Features + Quotas -->
            <section class="bve-col">
                <div class="bve-section-label">
                    <span>{{ msg.editor.sectionFeatures }}</span>
                    <span class="bve-section-count">
                        {{ form.features.length }} / {{ availableFeatures.length }}
                    </span>
                </div>
                <BundleFeaturesEditor
                    :available-features="availableFeatures"
                    :features="form.features"
                    :locked="locked"
                    :feature-registry="featureRegistry"
                    :overlap-keys="overlap.features"
                    @toggle="onToggleFeature"
                />

                <div class="bve-section-label bve-section-label--top">
                    <span>{{ msg.fields.quotas }}</span>
                    <span class="bve-section-count">
                        {{ Object.keys(form.quotas).length }} / {{ availableQuotas.length }}
                    </span>
                </div>
                <BundleQuotasEditor
                    :available-quotas="availableQuotas"
                    :quotas="form.quotas"
                    :locked="locked"
                    :quota-registry="quotaRegistry"
                    @toggle="onToggleQuota"
                    @set-value="onSetQuotaValue"
                />
            </section>

            <!-- RIGHT: Pricing · Validity · Compat -->
            <section class="bve-col">
                <div class="bve-section-label">
                    <span>{{ msg.editor.sectionPricing }}</span>
                    <span class="bve-section-count">{{ msg.editor.pricingHint }}</span>
                </div>
                <div class="bve-pair">
                    <PriceField
                        ref="monthlyNetControl"
                        v-model="form.monthlyNet"
                        :label="msg.fields.monthlyPrice"
                        :unit="currency.named(msg.fields.perMonthUnit)"
                        :error="problems.messageAt('monthlyNet')"
                        :disable="locked"
                        @left="problems.leave('monthlyNet')"
                    />
                    <PriceField
                        ref="yearlyNetControl"
                        v-model="form.yearlyNet"
                        :label="msg.fields.yearlyPrice"
                        :unit="currency.named(msg.fields.perYearUnit)"
                        :error="problems.messageAt('yearlyNet')"
                        :disable="locked"
                        @left="problems.leave('yearlyNet')"
                    />
                </div>
                <div v-if="savingsPercent !== null" class="bve-savings">
                    {{ yearlyEquivalentText }}
                    <span v-if="savingsPercent > 0" class="bve-savings-pill">
                        {{ savingsText }}
                    </span>
                </div>

                <div class="bve-section-label bve-section-label--top">
                    <span>{{ common.validity }}</span>
                </div>
                <div class="bve-pair">
                    <EntryField
                        ref="validFromControl"
                        type="date"
                        :model-value="form.validFrom ?? ''"
                        :label="msg.fields.validFrom"
                        :error="problems.messageAt('validFrom')"
                        :disable="locked"
                        @update:model-value="form.validFrom = $event || null"
                        @left="problems.leave('validFrom')"
                    />
                    <EntryField
                        ref="validUntilControl"
                        type="date"
                        :model-value="form.validUntil ?? ''"
                        :label="msg.fields.validUntil"
                        :hint="locked ? undefined : msg.editor.validUntilHint"
                        :error="problems.messageAt('validUntil')"
                        :disable="locked"
                        @update:model-value="form.validUntil = $event || null"
                        @left="problems.leave('validUntil')"
                    />
                </div>

                <div class="bve-section-label bve-section-label--top">
                    <span>{{ msg.editor.sectionMarketing }}</span>
                </div>
                <q-toggle
                    v-model="form.marketed"
                    class="bve-toggle"
                    dense
                    :disable="locked"
                    :label="msg.editor.marketed"
                />

                <EntryField
                    ref="changeNoteControl"
                    v-model="form.changeNote"
                    class="bve-note"
                    type="textarea"
                    :label="msg.editor.sectionChangeNote"
                    :hint="publishable ? msg.editor.changeNoteRequired : undefined"
                    :placeholder="currency.named(msg.editor.changeNotePlaceholder)"
                    :error="problems.messageAt('changeNote')"
                    :disable="locked"
                    @left="problems.leave('changeNote')"
                />

                <div class="bve-section-label bve-section-label--top">
                    <span>{{ msg.fields.planCompat }}</span>
                    <span class="bve-section-count">{{ selectedPlansText }}</span>
                </div>
                <p class="bve-hint">{{ msg.compatPicker.hint }}</p>
                <BundlePlanCompatPicker
                    :plans="plans"
                    :live-plan-versions="livePlanVersions"
                    :bundle-features="form.features"
                    :selected-keys="form.planIds"
                    :locked="locked"
                    :feature-registry="featureRegistry"
                    @toggle="onTogglePlan"
                />
            </section>
        </div>

        <!--
            Save and publish in one bar, in the order they happen. Publishing
            saves what is still open first, so what is typed here is what goes
            on sale. Discard stays in the status banner above, where it reads
            as part of the draft's own state.
        -->
        <div v-if="!locked" class="bve-actions">
            <q-btn
                flat
                dense
                no-caps
                :label="common.reset"
                :disable="saving || !hasChanges"
                @click="onReset"
            />
            <q-btn
                unelevated
                no-caps
                color="primary"
                :label="saving ? common.saving : msg.editor.saveVersion"
                :disable="!hasChanges || saving"
                :title="hasChanges ? msg.editor.saveTooltip : msg.editor.saveDisabledTooltip"
                @click="onSave"
            />
            <q-btn
                v-if="publishable"
                unelevated
                no-caps
                color="positive"
                icon="rocket_launch"
                :label="msg.detail.publishVersion"
                :disable="saving"
                @click="onPublish"
            />
        </div>
        <div v-if="saveError" class="bve-error" role="alert">
            {{ saveError }}
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, shallowRef, watch, type Ref } from 'vue';
import type {
    BundleVersionRow,
    DiscoveredFeature,
    DiscoveredQuota,
    PlanRow,
    PlanVersionRow,
    UpdateBundleVersionDraftData,
} from '@saasicat/core';

import BundleFeaturesEditor, { type FeatureMeta } from './internal/BundleFeaturesEditor.vue';
import BundlePlanCompatPicker from './internal/BundlePlanCompatPicker.vue';
import BundleQuotasEditor from './internal/BundleQuotasEditor.vue';
import BundleStatusBanner from './internal/BundleStatusBanner.vue';
import type { QuotaMeta } from './internal/catalog-i18n.js';
import { bundleVersionStatus, overlapWithPlans } from './internal/bundle-version-status';
import EntryField from '../version-draft/EntryField.vue';
import PriceField from '../version-draft/PriceField.vue';
import { formatMessage } from '../../client/i18n/format.js';
import { storedDayOf } from '../../client/installation-day.js';
import { storedPrice } from '../../client/price-input.js';
import type { VersionDraftEntries } from '../../client/version-draft-check.js';
import { useInstallationCurrency } from '../../vue/use-installation-currency.js';
import { useSaMessages } from '../../vue/use-super-admin-i18n.js';
import { useVersionDraftProblems } from '../../vue/use-version-draft-problems.js';

// BundleVersionInlineEditor — orchestrates the five sub-components (status
// banner + features editor + quotas editor + pricing/validity block +
// plan compat picker) into a 2-column inline editor, modeled on the plan
// simulation (saasadminui/project/bundles.jsx → BundleVersionEditor).
//
// Editability follows the backend helper: live/superseded are read-only,
// draft/scheduled (pre-active, latest-in-chain, 0 subs) are freely editable.
// Saving emits `save` with the whole form. Publishing emits `publish` with the
// form where something in it is not stored yet, for the page to store first.

interface Focusable {
    focus: () => void;
}

interface Form {
    features: string[];
    quotas: Record<string, number>;
    /** As stored (`"12345.67"`), or as typed while nobody can read it. */
    monthlyNet: string | null;
    yearlyNet: string | null;
    marketed: boolean;
    changeNote: string;
    validFrom: string | null;
    validUntil: string | null;
    /** Compatible plan keys; wire field `compatibility.planIds`. */
    planIds: string[];
}

const props = withDefaults(
    defineProps<{
        version: BundleVersionRow;
        availableFeatures: DiscoveredFeature[];
        availableQuotas: DiscoveredQuota[];
        plans: PlanRow[];
        /** Live (or latest) plan version per planKey for overlap check. */
        livePlanVersions?: Record<string, PlanVersionRow | null>;
        featureRegistry?: Record<string, FeatureMeta>;
        quotaRegistry?: Record<string, QuotaMeta>;
        saving?: boolean;
        saveError?: string | null;
        /** Reference timestamp for the status check (tests). */
        now?: Date;
    }>(),
    {
        livePlanVersions: () => ({}),
        featureRegistry: () => ({}),
        quotaRegistry: () => ({}),
        saving: false,
        saveError: null,
    },
);

const emit = defineEmits<{
    (e: 'save', data: UpdateBundleVersionDraftData): void;
    (e: 'discard'): void;
    /** Carries what has to be saved first, or `null` where the version is stored as it stands. */
    (e: 'publish', unsaved: UpdateBundleVersionDraftData | null): void;
}>();

const msg = useSaMessages('bundles');
const common = useSaMessages('common');
const currency = useInstallationCurrency();

function buildForm(v: BundleVersionRow): Form {
    return {
        features: [...v.features],
        quotas: { ...v.quotas },
        monthlyNet: storedPrice(v.monthlyNet),
        yearlyNet: storedPrice(v.yearlyNet),
        marketed: v.marketed,
        changeNote: v.changeNote,
        validFrom: v.validFrom ? storedDayOf(v.validFrom) : null,
        validUntil: v.validUntil ? storedDayOf(v.validUntil) : null,
        planIds: [...(v.compatibility?.planIds ?? [])],
    };
}

const form = reactive<Form>(buildForm(props.version));
/** The version as it was last read: what counts as a change is measured from it. */
const stored = shallowRef<Form>(buildForm(props.version));

const isSame: { [K in keyof Form]: (a: Form[K], b: Form[K]) => boolean } = {
    features: arraysEqual,
    quotas: recordsEqual,
    monthlyNet: Object.is,
    yearlyNet: Object.is,
    marketed: Object.is,
    // Blanks around the note are no change of what it says.
    changeNote: (a, b) => a.trim() === b.trim(),
    validFrom: Object.is,
    validUntil: Object.is,
    planIds: arraysEqual,
};

function isChanged<K extends keyof Form>(field: K): boolean {
    return !isSame[field](form[field], stored.value[field]);
}

// SAFETY: `isSame` names every key of `Form` and no other, which its type holds.
const FIELDS = Object.keys(isSame) as (keyof Form)[];

/** Takes one field of the version just read, unless something else was typed there meanwhile. */
function takeOver<K extends keyof Form>(field: K, next: Form, follow: boolean): void {
    if (follow || !isChanged(field)) form[field] = next[field];
}

const status = computed(() => bundleVersionStatus(props.version, props.now));
// A version that has started selling is what contracts were made on; one still
// to come, or a draft, can be corrected.
const locked = computed(() => status.value === 'on-sale' || status.value === 'off-sale');
/** Publishing is what ends a draft; a scheduled version already has its date. */
const publishable = computed(() => props.version.publishedAt === null);

// ── Entries that are not right yet ─────────────────────────
const monthlyNetControl = ref<Focusable | null>(null);
const yearlyNetControl = ref<Focusable | null>(null);
const validFromControl = ref<Focusable | null>(null);
const validUntilControl = ref<Focusable | null>(null);
const changeNoteControl = ref<Focusable | null>(null);
const controls: Record<keyof VersionDraftEntries, Ref<Focusable | null>> = {
    monthlyNet: monthlyNetControl,
    yearlyNet: yearlyNetControl,
    validFrom: validFromControl,
    validUntil: validUntilControl,
    changeNote: changeNoteControl,
};

const problems = useVersionDraftProblems({
    entries: () => form,
    published: () => !publishable.value,
    focus: (field) => controls[field].value?.focus(),
});

watch(
    () => props.version,
    (version, before) => {
        const next = buildForm(version);
        const follow = version.id !== before.id || locked.value;
        // What was typed while a save was under way stays, and counts as a
        // change of the version it stored.
        for (const field of FIELDS) takeOver(field, next, follow);
        stored.value = buildForm(version);
        if (follow) problems.forget();
    },
);

const MONTHS_A_YEAR = 12;

// ── Pricing display ────────────────────────────────────────
const savingsPercent = computed<number | null>(() => {
    const m = Number(form.monthlyNet);
    const y = Number(form.yearlyNet);
    if (!Number.isFinite(m) || !Number.isFinite(y) || m <= 0 || y <= 0) return null;
    const fullYear = m * MONTHS_A_YEAR;
    if (y >= fullYear) return 0;
    return Math.round((1 - y / fullYear) * 100);
});

const yearlyEquivalentText = computed(() =>
    formatMessage(msg.value.editor.yearlyEquivalent, {
        amount: currency.money(Number(form.yearlyNet) / MONTHS_A_YEAR),
    }),
);
const savingsText = computed(() =>
    formatMessage(msg.value.editor.savings, { percent: savingsPercent.value ?? 0 }),
);
const selectedPlansText = computed(() =>
    form.planIds.length === 0
        ? msg.value.editor.everyPlan
        : formatMessage(msg.value.editor.selectedCount, { count: form.planIds.length }),
);

const overlap = computed(() =>
    overlapWithPlans(form.features, form.planIds, props.livePlanVersions),
);

// ── Change detection ───────────────────────────────────────
const hasChanges = computed(() => FIELDS.some((field) => isChanged(field)));

// ── Event handlers ─────────────────────────────────────────
function onToggleFeature(featureKey: string): void {
    if (locked.value) return;
    const idx = form.features.indexOf(featureKey);
    if (idx >= 0) form.features.splice(idx, 1);
    else {
        form.features.push(featureKey);
        form.features.sort();
    }
}

function onToggleQuota(quotaKey: string): void {
    if (locked.value) return;
    if (quotaKey in form.quotas) {
        const next = { ...form.quotas };
        delete next[quotaKey];
        form.quotas = next;
    } else {
        form.quotas = { ...form.quotas, [quotaKey]: 0 };
    }
}

function onSetQuotaValue(quotaKey: string, value: number): void {
    if (locked.value) return;
    form.quotas = { ...form.quotas, [quotaKey]: Number.isFinite(value) ? value : 0 };
}

function onTogglePlan(planKey: string): void {
    if (locked.value) return;
    const idx = form.planIds.indexOf(planKey);
    if (idx >= 0) form.planIds.splice(idx, 1);
    else form.planIds.push(planKey);
}

function onReset(): void {
    Object.assign(form, buildForm(props.version));
    problems.forget();
}

function formData(): UpdateBundleVersionDraftData {
    return {
        features: [...form.features],
        quotas: { ...form.quotas },
        monthlyNet: form.monthlyNet,
        yearlyNet: form.yearlyNet,
        marketed: form.marketed,
        changeNote: form.changeNote.trim(),
        validFrom: form.validFrom,
        validUntil: form.validUntil,
        compatibility: {
            ...props.version.compatibility,
            planIds: [...form.planIds],
        },
    };
}

function onSave(): void {
    if (!hasChanges.value || props.saving || !problems.maySave()) return;
    emit('save', formData());
}

function onPublish(): void {
    if (props.saving || !problems.mayPublish()) return;
    emit('publish', hasChanges.value ? formData() : null);
}

function arraysEqual(a: string[], b: string[]): boolean {
    if (a.length !== b.length) return false;
    const sortedA = [...a].sort();
    const sortedB = [...b].sort();
    return sortedA.every((v, i) => v === sortedB[i]);
}

function recordsEqual(a: Record<string, number>, b: Record<string, number>): boolean {
    const aKeys = Object.keys(a).sort();
    const bKeys = Object.keys(b).sort();
    if (aKeys.length !== bKeys.length) return false;
    if (!aKeys.every((k, i) => k === bKeys[i])) return false;
    return aKeys.every((k) => a[k] === b[k]);
}
</script>

<style scoped>
.bve {
    container: version-form / inline-size;
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-4);
}
.bve-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sa-space-5);
}
.bve-col {
    container: version-column / inline-size;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.bve-section-label {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--sa-space-4);
    font-size: var(--sa-text-sm);
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
    color: var(--sa-color-fg-secondary);
    padding-top: var(--sa-space-1);
}
.bve-section-label--top {
    margin-top: var(--sa-space-3);
}
.bve-section-count {
    font-size: var(--sa-text-xs);
    font-weight: 600;
    color: var(--sa-color-fg-subtle);
    text-transform: none;
    letter-spacing: 0;
}
.bve-hint {
    margin: 0;
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
    line-height: 1.5;
}
/* Two entries that belong together: the prices, and the days below them on the
 * same line of sight. */
.bve-pair {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    gap: var(--sa-space-4);
}
/* An amount in the tens of thousands stands whole beside its unit. */
@container version-column (max-width: 399.98px) {
    .bve-pair {
        grid-template-columns: minmax(0, 1fr);
    }
}
.bve-note {
    margin-top: var(--sa-space-3);
}
.bve-savings {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sa-space-2) var(--sa-space-3);
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-secondary);
}
.bve-savings-pill {
    padding: var(--sa-space-0) var(--sa-space-2);
    background: var(--sa-color-positive-surface-strong);
    color: var(--sa-color-positive-fg);
    border-radius: var(--sa-radius-badge);
    font-weight: 700;
    font-size: var(--sa-text-xs);
    letter-spacing: var(--sa-tracking-wide);
}
.bve-toggle {
    align-self: flex-start;
    font-size: var(--sa-text-md);
}
.bve-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--sa-space-3);
}
.bve-error {
    padding: var(--sa-space-3) var(--sa-space-4);
    background: var(--sa-color-negative-surface);
    border: 1px solid var(--sa-color-negative-border);
    border-radius: var(--sa-radius-badge);
    color: var(--sa-color-negative-fg);
    font-size: var(--sa-text-md);
}
@container version-form (max-width: 859.98px) {
    .bve-grid {
        grid-template-columns: minmax(0, 1fr);
    }
}
/* A phone: every action as wide as the form, the one that sells last. */
@container version-form (max-width: 519.98px) {
    .bve-actions {
        flex-direction: column;
    }
    .bve-actions :deep(.q-btn) {
        min-height: var(--sa-touch-target);
    }
}
</style>
