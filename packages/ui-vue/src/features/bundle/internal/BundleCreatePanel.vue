<template>
    <section class="bcp">
        <div class="bcp-head">
            <div>
                <div class="bcp-title">{{ msg.create.title }}</div>
                <div class="bcp-sub">{{ msg.create.subtitle }}</div>
            </div>
            <q-btn
                class="bcp-close"
                flat
                dense
                no-caps
                :aria-label="common.close"
                :disable="submitting"
                @click="close"
            >
                <q-icon name="close" size="14px" />
            </q-btn>
        </div>

        <div class="bcp-body">
            <!-- 1: MASTER DATA -->
            <section class="bcp-section">
                <div class="bcp-section-head">
                    <span class="bcp-section-num">1</span>
                    <div>
                        <div class="bcp-section-title">{{ msg.fields.masterData }}</div>
                        <div class="bcp-section-sub">{{ msg.create.masterDataHint }}</div>
                    </div>
                </div>
                <div class="bcp-row bcp-row--two">
                    <EntryField
                        ref="labelControl"
                        v-model="form.label"
                        :label="msg.fields.label"
                        :placeholder="msg.create.labelPlaceholder"
                        :error="messageAt('label')"
                        :disable="createdBundle !== null"
                        @left="left.add('label')"
                    />
                    <EntryField
                        ref="bundleKeyControl"
                        class="bcp-mono"
                        :model-value="form.bundleKey"
                        :label="msg.create.bundleKey"
                        :hint="msg.create.bundleKeyHint"
                        placeholder="COMMUNICATION_PRO"
                        :error="messageAt('bundleKey')"
                        :disable="createdBundle !== null"
                        @update:model-value="onBundleKeyInput"
                        @left="left.add('bundleKey')"
                    />
                </div>
                <EntryField
                    v-model="form.description"
                    type="textarea"
                    :label="common.description"
                    :placeholder="msg.create.descriptionPlaceholder"
                    :hint="msg.create.descriptionHint"
                    :disable="createdBundle !== null"
                />
            </section>

            <!-- 2: PRICING + VALIDFROM -->
            <section class="bcp-section">
                <div class="bcp-section-head">
                    <span class="bcp-section-num">2</span>
                    <div>
                        <div class="bcp-section-title">{{ msg.create.sectionPricing }}</div>
                        <div class="bcp-section-sub">{{ msg.create.pricingHint }}</div>
                    </div>
                </div>
                <div class="bcp-row bcp-row--three">
                    <EntryField
                        v-model="form.validFrom"
                        type="date"
                        :label="msg.fields.validFrom"
                    />
                    <PriceField
                        ref="monthlyNetControl"
                        v-model="form.monthlyNet"
                        :label="msg.fields.monthlyPrice"
                        :unit="currency.named(msg.fields.perMonthUnit)"
                        :error="messageAt('monthlyNet')"
                        @left="left.add('monthlyNet')"
                    />
                    <PriceField
                        ref="yearlyNetControl"
                        v-model="form.yearlyNet"
                        :label="msg.fields.yearlyPrice"
                        :unit="currency.named(msg.fields.perYearUnit)"
                        :error="messageAt('yearlyNet')"
                        @left="left.add('yearlyNet')"
                    />
                </div>
                <div class="bcp-section-sub">{{ validFromHint }}</div>
            </section>

            <!-- 3: PLAN COMPAT -->
            <section class="bcp-section">
                <div class="bcp-section-head">
                    <span class="bcp-section-num">3</span>
                    <div>
                        <div class="bcp-section-title">{{ msg.fields.planCompat }}</div>
                        <div class="bcp-section-sub">{{ msg.compatPicker.hint }}</div>
                    </div>
                </div>
                <BundlePlanCompatPicker
                    :plans="plans"
                    :live-plan-versions="livePlanVersions"
                    :bundle-features="form.features"
                    :selected-keys="form.planIds"
                    :feature-registry="featureRegistry"
                    @toggle="onTogglePlan"
                />
            </section>

            <!-- 4: FEATURES -->
            <section class="bcp-section">
                <div class="bcp-section-head">
                    <span class="bcp-section-num">4</span>
                    <div>
                        <div class="bcp-section-title">{{ msg.create.sectionFeatures }}</div>
                        <div class="bcp-section-sub">{{ featureSelectionText }}</div>
                    </div>
                </div>
                <BundleFeaturesEditor
                    :available-features="availableFeatures"
                    :features="form.features"
                    :feature-registry="featureRegistry"
                    :overlap-keys="overlap.features"
                    @toggle="onToggleFeature"
                />
            </section>

            <!-- 5: QUOTAS -->
            <section class="bcp-section">
                <div class="bcp-section-head">
                    <span class="bcp-section-num">5</span>
                    <div>
                        <div class="bcp-section-title">
                            {{ msg.fields.quotas }}
                            <span class="bcp-field-hint" style="margin-left: var(--sa-gap-inline)">
                                {{ msg.create.quotasOptional }}
                            </span>
                        </div>
                        <div class="bcp-section-sub">{{ msg.create.quotasHint }}</div>
                    </div>
                </div>
                <BundleQuotasEditor
                    :available-quotas="availableQuotas"
                    :quotas="form.quotas"
                    :quota-registry="quotaRegistry"
                    @toggle="onToggleQuota"
                    @set-value="onSetQuotaValue"
                />
            </section>

            <div v-if="submitError" class="bcp-error" role="alert">{{ submitError }}</div>
        </div>

        <div class="bcp-foot">
            <span v-if="overlap.planCount > 0" class="bcp-foot-hint bcp-foot-hint--warn">
                <q-icon name="warning_amber" size="16px" />
                {{ overlapWarningText }}
            </span>
            <span v-else-if="form.features.length > 0" class="bcp-foot-hint">
                <q-icon name="check" size="12px" />
                <span>
                    <b>{{ form.features.length }}</b>
                    {{
                        form.features.length === 1
                            ? msg.create.summaryFeatureOne
                            : msg.create.summaryFeatureMany
                    }}
                    <template v-if="quotaCount > 0">
                        · <b>{{ quotaCount }}</b>
                        {{
                            quotaCount === 1
                                ? msg.create.summaryQuotaOne
                                : msg.create.summaryQuotaMany
                        }}
                    </template>
                    <template v-if="form.planIds.length > 0">
                        · <b>{{ form.planIds.length }}</b>
                        {{
                            form.planIds.length === 1
                                ? msg.create.summaryPlanCompatOne
                                : msg.create.summaryPlanCompat
                        }}
                    </template>
                </span>
            </span>
            <q-btn flat dense no-caps :label="common.cancel" :disable="submitting" @click="close" />
            <q-btn
                unelevated
                no-caps
                color="primary"
                :label="submitting ? msg.create.submitting : msg.create.submit"
                :disable="submitting"
                @click="submit"
            />
        </div>
    </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch, type Ref } from 'vue';
import type {
    BundleRow,
    BundleVersionMutationResult,
    CreateBundleData,
    CreateBundleVersionDraftData,
    DiscoveredFeature,
    DiscoveredQuota,
    PlanRow,
    PlanVersionRow,
} from '@saasicat/core';

import BundleFeaturesEditor, { type FeatureMeta } from './BundleFeaturesEditor.vue';
import BundlePlanCompatPicker from './BundlePlanCompatPicker.vue';
import BundleQuotasEditor from './BundleQuotasEditor.vue';
import type { QuotaMeta } from './catalog-i18n.js';
import { overlapWithPlans } from './bundle-version-status';
import EntryField from '../../version-draft/EntryField.vue';
import PriceField from '../../version-draft/PriceField.vue';
import { formatDay, formatMessage } from '../../../client/i18n/format.js';
import { isStoredPrice } from '../../../client/price-input.js';
import { trimChar } from '../../../client/text-shape.js';
import { useInstallationDays } from '../../../vue/use-installation-days.js';
import { useInstallationCurrency } from '../../../vue/use-installation-currency.js';
import {
    useAdminErrorText,
    useSaMessages,
    useSuperAdminI18n,
} from '../../../vue/use-super-admin-i18n.js';

// BundleCreatePanel — expandable inline panel for creating a new
// bundle (root + v1 draft) at the top of the bundle list. Uses the same
// sub-editors as the inline editor (features, quotas, plan-compat picker),
// so that creation and editing look consistent and behave the same.

interface Form {
    label: string;
    bundleKey: string;
    description: string;
    /** As stored (`"12345.67"`), `null` for none, or as typed while nobody can read it. */
    monthlyNet: string | null;
    yearlyNet: string | null;
    /** Empty while the version has no first day yet; publishing asks for one. */
    validFrom: string;
    features: string[];
    quotas: Record<string, number>;
    planIds: string[];
}

const props = withDefaults(
    defineProps<{
        availableFeatures: DiscoveredFeature[];
        availableQuotas: DiscoveredQuota[];
        plans: PlanRow[];
        livePlanVersions?: Record<string, PlanVersionRow | null>;
        featureRegistry?: Record<string, FeatureMeta>;
        quotaRegistry?: Record<string, QuotaMeta>;
        existingBundleKeys: string[];
        create: (data: CreateBundleData) => Promise<BundleRow>;
        createDraft: (
            bundleId: string,
            data: Omit<CreateBundleVersionDraftData, 'bundleId'>,
        ) => Promise<BundleVersionMutationResult>;
    }>(),
    {
        livePlanVersions: () => ({}),
        featureRegistry: () => ({}),
        quotaRegistry: () => ({}),
    },
);

const emit = defineEmits<{
    (e: 'cancel'): void;
    (e: 'created', bundle: BundleRow): void;
}>();

const msg = useSaMessages('bundles');
const currency = useInstallationCurrency();
const common = useSaMessages('common');
const draftMsg = useSaMessages('versionDraft');
const errorText = useAdminErrorText();
const days = useInstallationDays();
const { intlLocale } = useSuperAdminI18n();

const todayIso = computed(() => days.today());

const validFromHint = computed(() => {
    if (!form.validFrom) return msg.value.create.validFromHint;
    if (form.validFrom <= todayIso.value) return msg.value.create.validFromImmediate;
    return formatMessage(msg.value.create.validFromScheduled, {
        date: formatDay(form.validFrom, intlLocale.value),
    });
});

const BUNDLE_KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;

function emptyForm(): Form {
    return {
        label: '',
        bundleKey: '',
        description: '',
        monthlyNet: '9.90',
        yearlyNet: '99.00',
        validFrom: days.today(),
        features: [],
        quotas: {},
        planIds: [],
    };
}

const form = reactive<Form>(emptyForm());
const submitting = ref(false);
const submitError = ref<string | null>(null);
const keyTouched = ref(false);
/** Created already, with its first version still refused: a second attempt only adds that. */
const createdBundle = ref<BundleRow | null>(null);

onMounted(() => {
    nextTick(() => labelControl.value?.focus());
});

// As long as the key has not been edited manually, derive it from the label.
watch(
    () => form.label,
    (label) => {
        if (!keyTouched.value) form.bundleKey = bundleKeyify(label);
    },
);

function bundleKeyify(s: string): string {
    const collapsed = s
        .toUpperCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^A-Z0-9]+/g, '_');
    return trimChar(collapsed, '_').slice(0, 32);
}

function onBundleKeyInput(value: string | number | null): void {
    keyTouched.value = true;
    form.bundleKey = bundleKeyify(String(value ?? ''));
}

// ── Entries that are not right yet ────────────────────────
interface Focusable {
    focus: () => void;
}

const labelControl = ref<Focusable | null>(null);
const bundleKeyControl = ref<Focusable | null>(null);
const monthlyNetControl = ref<Focusable | null>(null);
const yearlyNetControl = ref<Focusable | null>(null);

type CheckedField = 'label' | 'bundleKey' | 'monthlyNet' | 'yearlyNet';

/** In the order the fields stand in: the first one at fault gets the focus. */
const controls: [CheckedField, Ref<Focusable | null>][] = [
    ['label', labelControl],
    ['bundleKey', bundleKeyControl],
    ['monthlyNet', monthlyNetControl],
    ['yearlyNet', yearlyNetControl],
];

const left = reactive(new Set<CheckedField>());
const askedToCreate = ref(false);

function keyProblem(): string | null {
    // Without a label there is no key to complain about: the key is built from it.
    if (!form.bundleKey && !form.label.trim()) return null;
    if (createdBundle.value) return null;
    if (!BUNDLE_KEY_PATTERN.test(form.bundleKey)) return msg.value.create.errorKeyFormat;
    if (props.existingBundleKeys.includes(form.bundleKey)) return msg.value.create.errorKeyExists;
    return null;
}

const problems = computed<Record<CheckedField, string | null>>(() => ({
    label: form.label.trim() ? null : msg.value.create.errorLabelMissing,
    bundleKey: keyProblem(),
    monthlyNet: isStoredPrice(form.monthlyNet)
        ? null
        : draftMsg.value.problems['monthly-price-unreadable'],
    yearlyNet: isStoredPrice(form.yearlyNet)
        ? null
        : draftMsg.value.problems['yearly-price-unreadable'],
}));

/** An entry is only called wrong once it was left, a missing one once creating was asked for. */
function messageAt(field: CheckedField): string | null {
    const isDue = askedToCreate.value || (left.has(field) && field !== 'label');
    return isDue ? problems.value[field] : null;
}

const featureSelectionText = computed(() =>
    formatMessage(msg.value.create.selectedOfTotal, {
        selected: form.features.length,
        total: props.availableFeatures.length,
    }),
);

const overlap = computed(() =>
    overlapWithPlans(form.features, form.planIds, props.livePlanVersions),
);

const overlapWarningText = computed(() =>
    formatMessage(
        overlap.value.planCount === 1
            ? msg.value.create.overlapWarningOne
            : msg.value.create.overlapWarningMany,
        { count: overlap.value.planCount },
    ),
);

const quotaCount = computed(() => Object.keys(form.quotas).length);

// ── Event handlers ────────────────────────────────────────
function onToggleFeature(featureKey: string): void {
    const idx = form.features.indexOf(featureKey);
    if (idx >= 0) form.features.splice(idx, 1);
    else {
        form.features.push(featureKey);
        form.features.sort();
    }
}

function onToggleQuota(quotaKey: string): void {
    if (quotaKey in form.quotas) {
        const next = { ...form.quotas };
        delete next[quotaKey];
        form.quotas = next;
    } else {
        form.quotas = { ...form.quotas, [quotaKey]: 0 };
    }
}

function onSetQuotaValue(quotaKey: string, value: number): void {
    form.quotas = { ...form.quotas, [quotaKey]: Number.isFinite(value) ? value : 0 };
}

function onTogglePlan(planKey: string): void {
    const idx = form.planIds.indexOf(planKey);
    if (idx >= 0) form.planIds.splice(idx, 1);
    else form.planIds.push(planKey);
}

/** An add-on that was created stays, whatever became of its first version. */
function close(): void {
    if (createdBundle.value) emit('created', createdBundle.value);
    else emit('cancel');
}

async function submit(): Promise<void> {
    if (submitting.value) return;
    askedToCreate.value = true;
    const atFault = controls.find(([field]) => problems.value[field] !== null);
    if (atFault) {
        atFault[1].value?.focus();
        return;
    }
    submitting.value = true;
    submitError.value = null;
    try {
        createdBundle.value ??= await props.create({
            bundleKey: form.bundleKey,
            label: form.label.trim(),
            description: form.description.trim() || undefined,
        });
        await props.createDraft(createdBundle.value.id, {
            features: [...form.features],
            quotas: { ...form.quotas },
            monthlyNet: form.monthlyNet,
            yearlyNet: form.yearlyNet,
            marketed: true,
            changeNote: msg.value.create.firstChangeNote,
            validFrom: form.validFrom || null,
            compatibility: form.planIds.length > 0 ? { planIds: [...form.planIds] } : undefined,
        });
        emit('created', createdBundle.value);
    } catch (err) {
        submitError.value = errorText(err);
    } finally {
        submitting.value = false;
    }
}
</script>

<style scoped>
/* The key is an identifier; a proportional face hides a transposed character. */
.bcp-mono :deep(input) {
    font-family: var(--sa-font-mono);
}

.bcp {
    container: version-form / inline-size;
    background: var(--sa-color-bg-surface);
    border: 1px solid var(--sa-color-border-strong);
    border-radius: var(--sa-radius-card);
    display: flex;
    flex-direction: column;
    box-shadow: 0 8px 24px var(--sa-shadow-tint-2);
}
.bcp-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--sa-space-5);
    padding: var(--sa-space-5) var(--sa-space-6) var(--sa-space-4);
    border-bottom: 1px solid var(--sa-color-border);
}
.bcp-title {
    font-size: var(--sa-text-xl);
    font-weight: 700;
    color: var(--sa-color-fg-heading);
    letter-spacing: var(--sa-tracking-normal);
}
.bcp-sub {
    margin-top: var(--sa-space-2);
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-muted);
    max-width: 580px;
    line-height: 1.5;
}
.bcp-close {
    background: transparent;
    border: 0;
    cursor: pointer;
    color: var(--sa-color-fg-muted);
    padding: var(--sa-space-2);
    border-radius: var(--sa-radius-badge);
}
.bcp-close:hover {
    background: var(--sa-color-border-soft);
    color: var(--sa-color-fg-heading);
}
.bcp-body {
    padding: var(--sa-space-5) var(--sa-space-6);
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-5);
}
.bcp-section {
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.bcp-section-head {
    display: flex;
    align-items: flex-start;
    gap: var(--sa-space-3);
}
.bcp-section-num {
    display: inline-grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: var(--sa-radius-pill);
    background: var(--sa-color-accent);
    color: var(--sa-color-fg-on-accent);
    font:
        700 var(--sa-text-sm) 'JetBrains Mono',
        ui-monospace,
        monospace;
    flex: 0 0 auto;
}
.bcp-section-title {
    font-size: var(--sa-text-lg);
    font-weight: 700;
    color: var(--sa-color-fg-heading);
}
.bcp-section-sub {
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-muted);
    margin-top: var(--sa-space-1);
    line-height: 1.4;
}
/* Entries that are read together stand in one row, until one of them would be
 * too narrow for what it holds. */
.bcp-row {
    display: grid;
    align-items: start;
    gap: var(--sa-space-4);
}
.bcp-row--two {
    grid-template-columns: repeat(2, minmax(0, 1fr));
}
.bcp-row--three {
    grid-template-columns: repeat(3, minmax(0, 1fr));
}
@container version-form (max-width: 639.98px) {
    .bcp-foot {
        flex-wrap: wrap;
    }
    .bcp-foot-hint {
        flex: 1 1 100%;
    }
    .bcp-foot :deep(.q-btn),
    .bcp-close {
        min-width: var(--sa-touch-target);
        min-height: var(--sa-touch-target);
    }
}
/* An amount in the tens of thousands stands whole beside its unit: the date
 * takes a row of its own first, and the two prices stay side by side. */
@container version-form (max-width: 539.98px) {
    .bcp-row--three {
        grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .bcp-row--three > :first-child {
        grid-column: 1 / -1;
    }
}
@container version-form (max-width: 439.98px) {
    .bcp-row--two,
    .bcp-row--three {
        grid-template-columns: minmax(0, 1fr);
    }
}
.bcp-field-hint {
    font-size: var(--sa-text-xs);
    color: var(--sa-color-fg-subtle);
    font-weight: 500;
}
.bcp-error {
    padding: var(--sa-space-3) var(--sa-space-4);
    background: var(--sa-color-negative-surface);
    border: 1px solid var(--sa-color-negative-border);
    border-radius: var(--sa-radius-badge);
    color: var(--sa-color-negative-fg);
    font-size: var(--sa-text-md);
}
.bcp-foot {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--sa-space-3);
    padding: var(--sa-space-4) var(--sa-space-6);
    border-top: 1px solid var(--sa-color-border);
    background: var(--sa-color-bg-sunken);
    border-radius: 0 0 var(--sa-radius-card) var(--sa-radius-card);
}
.bcp-foot-hint {
    flex: 1;
    display: inline-flex;
    align-items: center;
    gap: var(--sa-space-2);
    font-size: var(--sa-text-sm);
    color: var(--sa-color-fg-secondary);
}
.bcp-foot-hint--warn {
    color: var(--sa-color-negative-fg);
    font-weight: 600;
}
</style>
