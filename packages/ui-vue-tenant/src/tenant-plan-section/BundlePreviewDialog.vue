<template>
    <TenantDialog
        :model-value="modelValue"
        :title="isCancel ? i18n.bundlePreviewCancelTitle : i18n.bundlePreviewAddTitle"
        :subtitle="preview?.bundle.label"
        size="md"
        @update:model-value="emit('update:modelValue', $event)"
    >
        <div v-if="loading" class="sp-bundle-preview__loading">
            <span class="sp-spinner" aria-hidden="true"></span>
            <span>{{ i18n.bundlePreviewLoading }}</span>
        </div>

        <div v-else-if="error" class="sp-bundle-preview__error">
            {{ error }}
        </div>

        <template v-else-if="preview">
            <p v-if="changedMeanwhile" class="sp-bundle-preview__changed" role="alert">
                {{ i18n.subscriptionChangedBeforeConfirming }}
            </p>
            <!-- Blocker: booking/cancellation not possible -->
            <section v-if="preview.blockers.length > 0" class="sp-bundle-preview__blockers">
                <h3 class="sp-bundle-preview__block-title">
                    {{ i18n.bundlePreviewBlockersTitle }}
                </h3>
                <ul>
                    <li
                        v-for="(blocker, index) in preview.blockers"
                        :key="`${blocker.code}:${index}`"
                    >
                        {{ issueText(blocker) }}
                    </li>
                </ul>
                <!-- requires blocker with resolved feature labels (#35) -->
                <div
                    v-if="addPreview && addPreview.missingRequires.length > 0"
                    class="sp-bundle-preview__requires"
                >
                    <span class="sp-bundle-preview__block-subtitle">
                        {{ i18n.bundlePreviewMissingRequiresTitle }}:
                    </span>
                    {{ addPreview.missingRequires.map(featureLabel).join(', ') }}
                </div>
            </section>

            <!-- Add preview: redundancy hint (AK-13) -->
            <section
                v-if="addPreview && addPreview.redundantFeatures.length > 0"
                class="sp-bundle-preview__warnings"
            >
                <h3 class="sp-bundle-preview__block-title">
                    {{ i18n.bundlePreviewRedundantTitle }}
                </h3>
                <ul>
                    <li v-for="hint in addPreview.redundantFeatures" :key="hint.featureKey">
                        {{ featureLabel(hint.featureKey) }}
                        <WithdrawnFeatureMark :feature-key="hint.featureKey" /> —
                        {{ coveredByText(hint) }}
                    </li>
                </ul>
            </section>

            <!-- Warnings (e.g. MINIMUM_TERM_BINDS) -->
            <section v-if="otherWarnings.length > 0" class="sp-bundle-preview__warnings">
                <h3 class="sp-bundle-preview__block-title">
                    {{ i18n.bundlePreviewWarningsTitle }}
                </h3>
                <ul>
                    <li v-for="(warning, index) in otherWarnings" :key="`${warning.code}:${index}`">
                        {{ issueText(warning) }}
                    </li>
                </ul>
            </section>
            <p v-if="preview.mayChange === false" class="sp-bundle-preview__note" role="note">
                {{ i18n.bundlePreviewByAdministration }}
            </p>
        </template>

        <!-- What is confirmed, directly above the confirmation. -->
        <template #terms>
            <template v-if="!loading && !error">
                <!-- Add preview: price + proration -->
                <section v-if="addPreview" class="sp-bundle-preview__price">
                    <h3 class="sp-bundle-preview__block-title">
                        {{ i18n.bundlePreviewProrationTitle }}
                    </h3>
                    <div v-if="addPreview.proration" class="sp-bundle-preview__price-row">
                        <span>
                            {{ i18n.bundlePreviewProratedNow }}
                            ({{ addPreview.proration.daysRemainingInPeriod }}/{{
                                addPreview.proration.daysInPeriod
                            }}
                            {{ i18n.bundlePreviewProrationDays }})
                        </span>
                        <strong>{{ formatCurrency(addPreview.proration.prorataDeltaNet) }}</strong>
                    </div>
                    <div v-else-if="isTrial" class="sp-bundle-preview__note">
                        {{ i18n.bundlePreviewTrialNote }}
                    </div>
                    <div v-else class="sp-bundle-preview__note">
                        {{ i18n.bundlePreviewNoPrice }}
                    </div>
                    <AddOnCredits
                        :change="addPreview"
                        :format-currency="formatCurrency"
                        :format-date="formatDate"
                        :i18n="addOnCreditsI18n"
                        class="sp-bundle-preview__add-ons"
                    />
                    <div
                        v-if="addPreview.nextPeriodPriceNet !== null"
                        class="sp-bundle-preview__price-row"
                    >
                        <span>{{ i18n.bundlePreviewNextPeriod }}</span>
                        <strong>
                            {{ formatCurrency(addPreview.nextPeriodPriceNet) }}
                            <small>{{ cycleUnit }}</small>
                        </strong>
                    </div>
                    <p
                        v-if="priceAtRetirement"
                        class="sp-bundle-preview__note sp-bundle-preview__price-at-retirement"
                    >
                        {{ priceAtRetirement }}
                    </p>
                    <div v-if="addPreview.firstPeriodEndDays" class="sp-bundle-preview__price-row">
                        <span>{{ i18n.bundlePreviewFirstPeriodLabel }}</span>
                        <strong>{{
                            writeDay(formatDate, addPreview.firstPeriodEndDays.until)
                        }}</strong>
                    </div>
                    <div class="sp-bundle-preview__price-row">
                        <span>{{ i18n.bundlePreviewMinimumTermLabel }}</span>
                        <span
                            v-if="
                                addPreview.minimumTermMonths > 0 && addPreview.minimumTermEndsDays
                            "
                        >
                            {{ addPreview.minimumTermMonths }}
                            {{
                                addPreview.minimumTermMonths === 1
                                    ? i18n.bundlePreviewMinimumTermMonthsOne
                                    : i18n.bundlePreviewMinimumTermMonths
                            }}
                            {{ writeDay(formatDate, addPreview.minimumTermEndsDays.until) }}
                        </span>
                        <span v-else>{{ i18n.bundlePreviewMinimumTermNone }}</span>
                    </div>
                    <div v-if="addPreview.endsWithPlanDays" class="sp-bundle-preview__price-row">
                        <span>{{ i18n.bundlePreviewEndsWithPlanLabel }}</span>
                        <strong>{{
                            writeDay(formatDate, addPreview.endsWithPlanDays.until)
                        }}</strong>
                    </div>
                    <!--
                        A term of the booking rather than a warning: it holds for
                        every bundle, and a warning that always fires teaches people
                        to skip warnings.
                    -->
                    <p class="sp-bundle-preview__note">
                        {{ i18n.bundlePreviewEndsWithPlanNote }}
                    </p>
                    <TaxNote :view="addPreview" :i18n="i18n" :format-currency="formatCurrency" />
                </section>

                <!-- Cancel preview: effective date + savings -->
                <section v-if="cancelPreview" class="sp-bundle-preview__price">
                    <div class="sp-bundle-preview__price-row">
                        <span>{{ i18n.bundlePreviewEffectiveAt }}</span>
                        <strong>{{
                            writeDay(formatDate, cancelPreview.effectiveDays?.until)
                        }}</strong>
                    </div>
                    <div
                        v-if="cancelPreview.nextPeriodSavingsNet !== null"
                        class="sp-bundle-preview__price-row"
                    >
                        <span>{{ i18n.bundlePreviewSavings }}</span>
                        <strong>{{ formatCurrency(cancelPreview.nextPeriodSavingsNet) }}</strong>
                    </div>
                </section>
            </template>
        </template>

        <template #footer>
            <TenantButton :disabled="submitting" @click="close">
                {{ i18n.bundlePreviewClose }}
            </TenantButton>
            <TenantButton
                v-if="preview?.mayChange !== false"
                variant="solid"
                :tone="isCancel ? 'danger' : 'accent'"
                :loading="submitting"
                :disabled="!canConfirm"
                @click="emit('confirm')"
            >
                {{
                    submitting
                        ? i18n.bundlePreviewInProgress
                        : isCancel
                          ? i18n.bundlePreviewConfirmCancel
                          : i18n.bundlePreviewConfirmAdd
                }}
            </TenantButton>
        </template>
    </TenantDialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { addOnCreditsOnConfirmingI18n } from '../default-i18n.js';
import AddOnCredits from '../plan/AddOnCredits.vue';
import TaxNote from '../plan/TaxNote.vue';
import { HINTS_THE_ADD_ON_LINES_SAY } from '../plan/add-on-credits.js';
import { useTenantI18n } from '../tenant-i18n.js';
import TenantButton from '../ui/TenantButton.vue';
import TenantDialog from '../ui/TenantDialog.vue';
import WithdrawnFeatureMark from '../WithdrawnFeatureMark.vue';
import { writeDay } from '../day-as-instant.js';
import { messageText } from '../message-parts.js';
import { issueSentence } from '../refusal-of.js';
import { bookingPriceSentence } from './add-ons-at-retirement.js';
import '../ui/tenant-ui.css';
import type {
    BundleAddPreviewShape,
    BundleCancelPreviewShape,
    BundlePreviewIssueShape,
    BundlePreviewShape,
    RedundantFeatureHintShape,
} from '@saasicat/ui-vue';

// BundlePreviewDialog (#37/#61) — preview BEFORE bundle add/cancel in the
// tenant self-service: proration until period end, next-period price,
// redundancy hint (AK-13), requires blocker and minimum-term warning.
// Booking is only possible when the `blockers` list is empty.

const REDUNDANT_WARNING_CODE = 'REDUNDANT_FEATURES';

const i18n = useTenantI18n();

const props = defineProps<{
    modelValue: boolean;
    /** null while the preview is loading. */
    preview: BundlePreviewShape | null;
    loading: boolean;
    /** Error while loading the preview (preview endpoint). */
    error: string | null;
    /** Confirm mutation in progress (add/cancel). */
    submitting: boolean;
    /** Subscription status — during TRIAL there is deliberately no proration. */
    subscriptionStatus: string;
    /**
     * The confirmation was refused because the add-ons the booking ends, or the
     * period of the add-on cancelled, moved meanwhile, and `preview` is the one
     * asked again: said above it.
     */
    changedMeanwhile?: boolean;
    formatCurrency: (n: number) => string;
    formatDate: (iso: string) => string;
    featureLabel: (key: string) => string;
    /** The names of a plan and of an add-on by their keys; the keys without them. */
    planLabel?: (key: string) => string;
    bundleLabel?: (key: string) => string;
}>();

const emit = defineEmits<{
    'update:modelValue': [value: boolean];
    confirm: [];
}>();

const isCancel = computed(() => props.preview?.action === 'cancel');
const isTrial = computed(() => props.subscriptionStatus === 'TRIAL');

const addPreview = computed<BundleAddPreviewShape | null>(() =>
    props.preview?.action === 'add' ? props.preview : null,
);
const cancelPreview = computed<BundleCancelPreviewShape | null>(() =>
    props.preview?.action === 'cancel' ? props.preview : null,
);

// REDUNDANT_FEATURES has its own feature-resolved section, and an add-on the
// booking ends is said in the add-on lines — the generic warning for either
// would be a duplicate.
const otherWarnings = computed(() =>
    (props.preview?.warnings ?? []).filter(
        (w) => w.code !== REDUNDANT_WARNING_CODE && !HINTS_THE_ADD_ON_LINES_SAY.has(w.code),
    ),
);

/** What the add-on costs once a retirement of the plan version has moved the subscription. */
const priceAtRetirement = computed(
    () =>
        addPreview.value &&
        bookingPriceSentence(addPreview.value, (key) => props.planLabel?.(key) ?? key, {
            formatCurrency: props.formatCurrency,
            formatDate: props.formatDate,
            i18n: i18n.value,
        }),
);

const addOnCreditsI18n = computed(() => addOnCreditsOnConfirmingI18n(i18n.value));

const canConfirm = computed(
    () =>
        !props.loading &&
        !props.error &&
        props.preview !== null &&
        props.preview.blockers.length === 0 &&
        !props.submitting,
);

const cycleUnit = computed(() =>
    props.preview?.billingCycle === 'YEARLY'
        ? i18n.value.wizardConfirmPerCycleYearly
        : i18n.value.wizardConfirmPerCycleMonthly,
);

/** What includes a feature already, by its name. */
function coveredByText({ coveredBy, coveredByKey }: RedundantFeatureHintShape): string {
    const byPlan = coveredBy === 'PLAN';
    const name = (byPlan ? props.planLabel : props.bundleLabel)?.(coveredByKey) ?? coveredByKey;
    return messageText(
        byPlan
            ? i18n.value.bundlePreviewRedundantCoveredByPlan
            : i18n.value.bundlePreviewRedundantCoveredByBundle,
        { name },
    );
}

function close() {
    emit('update:modelValue', false);
}

// A blocker or warning is text a person reads: the app's catalogue first,
// then the shipped English one, then the English `message` the backend sent —
// the ladder the plan-change wizard reads its issues through. Keyed by place
// as well as code, since one code can come twice: a booking may meet two plans
// it is set to move to.
function issueText(issue: BundlePreviewIssueShape): string {
    return issueSentence(issue, i18n.value, props.formatDate);
}
</script>

<style scoped>
/* The head, the width and the footer belong to `TenantDialog` now; what is left
 * here is the body's own blocks. Each section that carries a tone paints and
 * pads itself, because the body around them has one padding for everything. */
.sp-bundle-preview__loading {
    display: flex;
    align-items: center;
    gap: var(--sa-space-4);
    --sp-spinner-size: 24px;
    color: var(--sa-color-fg-secondary);
}
.sp-bundle-preview__error {
    color: var(--sa-color-negative);
}
.sp-bundle-preview__changed {
    margin: 0 0 var(--sa-space-4);
    padding: var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
    background: var(--sa-color-warning-surface);
    color: var(--sa-color-warning-fg);
}
.sp-bundle-preview__add-ons {
    padding: var(--sa-space-2) 0;
}
.sp-bundle-preview__blockers,
.sp-bundle-preview__warnings {
    padding: var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
}
.sp-bundle-preview__blockers + section,
.sp-bundle-preview__warnings + section {
    margin-top: var(--sa-space-4);
}
.sp-bundle-preview__blockers {
    background: var(--sa-color-negative-surface);
    color: var(--sa-color-negative-fg);
}
.sp-bundle-preview__warnings {
    background: var(--sa-color-warning-surface);
    color: var(--sa-color-warning-fg);
}
.sp-bundle-preview__block-title {
    margin: 0 0 var(--sa-space-2);
    font-weight: 600;
    font-size: var(--sa-text-md);
    /* A heading's line height is the host page's otherwise. */
    line-height: var(--sa-leading-md);
}
.sp-bundle-preview__block-subtitle {
    font-weight: 500;
}
.sp-bundle-preview__blockers ul,
.sp-bundle-preview__warnings ul {
    margin: 0;
    padding-left: var(--sa-space-5);
    font-size: var(--sa-text-md);
}
.sp-bundle-preview__requires {
    margin-top: var(--sa-space-2);
    font-size: var(--sa-text-md);
}
.sp-bundle-preview__price-row {
    display: flex;
    justify-content: space-between;
    gap: var(--sa-space-5);
    padding: var(--sa-space-2) 0;
    font-size: var(--sa-text-lg);
}
.sp-bundle-preview__price-row strong {
    white-space: nowrap;
}
.sp-bundle-preview__price-row small {
    font-weight: 400;
    color: var(--sa-color-fg-muted);
}
.sp-bundle-preview__note {
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-muted);
    padding: var(--sa-space-2) 0;
}
</style>
