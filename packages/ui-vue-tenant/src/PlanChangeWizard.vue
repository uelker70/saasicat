<template>
    <TenantDialog
        v-model="model"
        :title="i18n.title"
        :subtitle="`${i18n.currentLabel}: ${currentPlanName} (${currentCycleLabel})`"
        size="lg"
        :close-label="i18n.close"
        persistent
    >
        <div class="sp-wizard__stepper">
            <ol class="sp-steps">
                <li
                    v-for="(entry, position) in stepHeadings"
                    :key="entry.step"
                    class="sp-steps__step"
                    :class="`sp-steps__step--${stepStatus(entry.step)}`"
                    :aria-current="stepStatus(entry.step) === 'current' ? 'step' : undefined"
                >
                    <span class="sp-steps__marker" aria-hidden="true">{{ position + 1 }}</span>
                    <span class="sp-steps__label">{{ entry.title }}</span>
                </li>
            </ol>

            <!-- Step 1: Plan + Cycle -->
            <section v-if="currentStep === 'choose'" class="sp-wizard__panel">
                <h3 ref="stepHeadingRef" v-bind="stepHeadingProps" class="sp-wizard__step-title">
                    {{ i18n.stepChoose }}
                </h3>
                <p class="sp-wizard__intro">{{ i18n.stepChooseIntro }}</p>

                <PlanCycleToggle
                    :model-value="targetCycle"
                    :i18n="cycleI18n"
                    class="sp-wizard__cycle"
                    @update:model-value="targetCycle = $event"
                />

                <PlanGrid
                    :model-value="targetPlan"
                    :plans="plans"
                    :cycle="targetCycle"
                    :catalog-quota-keys="catalogQuotaKeys"
                    :current-plan-id="currentPlanId"
                    :format-currency="formatCurrency"
                    :format-quota-value="formatQuotaValueResolved"
                    :quota-label="quotaLabel"
                    :i18n="planGridI18n"
                    @update:model-value="targetPlan = $event"
                />

                <div class="sp-wizard__nav">
                    <TenantButton
                        variant="solid"
                        tone="accent"
                        :disabled="!canLeaveStep"
                        @click="goToPreview"
                    >
                        {{ i18n.next }}
                    </TenantButton>
                </div>
            </section>

            <!-- Step 2: Preview -->
            <section v-else-if="currentStep === 'preview'" class="sp-wizard__panel">
                <h3 ref="stepHeadingRef" v-bind="stepHeadingProps" class="sp-wizard__step-title">
                    {{ i18n.stepPreview }}
                </h3>
                <div v-if="previewLoading" class="sp-wizard__loading">
                    <span class="sp-spinner" aria-hidden="true"></span>
                    <span>{{ i18n.previewLoading }}</span>
                </div>

                <div v-else-if="previewError" class="sp-wizard__error">
                    {{ previewError }}
                </div>

                <template v-else-if="preview">
                    <div class="sp-wizard__type">
                        <span class="sp-badge" :class="`sp-badge--${changeTypeTone}`">
                            {{ changeTypeLabel }}
                        </span>
                        <span v-if="preview.effectiveAt && !preview.isImmediate">
                            {{ i18n.effectiveAtLabel }}:
                            {{ writeDay(formatDate, preview.effectiveDays?.from) }}
                        </span>
                        <span v-else-if="preview.isImmediate">
                            {{ i18n.effectiveImmediate }}
                        </span>
                    </div>

                    <div v-if="preview.proration" class="sp-wizard__proration">
                        <h4>{{ i18n.prorationTitle }}</h4>
                        <template v-if="preview.proration.basis === 'newPeriod'">
                            <p>
                                {{ i18n.newPeriodLine }}
                                <strong>{{
                                    formatCurrency(preview.proration.targetPriceNet)
                                }}</strong>
                            </p>
                            <p v-if="preview.proration.remainderNet > 0">
                                {{ i18n.remainderLine }}
                                <strong>{{
                                    formatCurrency(preview.proration.remainderNet)
                                }}</strong>
                                ({{ preview.proration.daysRemainingInPeriod }} /
                                {{ preview.proration.daysInPeriod }} {{ i18n.prorationDays }})
                            </p>
                            <p v-if="earlierContract">{{ earlierContract }}</p>
                        </template>
                        <p v-else>
                            {{ i18n.prorationLine }}
                            <strong>{{ formatCurrency(preview.proration.prorataDeltaNet) }}</strong>
                            ({{ preview.proration.daysRemainingInPeriod }} /
                            {{ preview.proration.daysInPeriod }} {{ i18n.prorationDays }})
                        </p>
                    </div>

                    <AddOnCredits
                        :change="preview"
                        :format-currency="formatCurrency"
                        :format-date="formatDate"
                        :i18n="i18n"
                        :ends-on="addOnsEndOn"
                        class="sp-wizard__add-ons"
                    />
                    <p v-if="chargedBefore" class="sp-wizard__charged-before">
                        {{ chargedBefore }}
                    </p>

                    <h4 class="sp-wizard__limits-title">{{ i18n.limitsTitle }}</h4>
                    <table class="sp-wizard__limits">
                        <thead>
                            <tr>
                                <th></th>
                                <th>{{ i18n.limitsUsed }}</th>
                                <th>{{ i18n.limitsCurrent }}</th>
                                <th>{{ i18n.limitsTarget }}</th>
                            </tr>
                        </thead>
                        <tbody>
                            <LimitsRow
                                v-for="(row, key) in preview.limitsCheck"
                                :key="key"
                                :label="quotaLabel(String(key))"
                                :row="row"
                                :fractional="isFractionalQuotaSafe(String(key))"
                            />
                        </tbody>
                    </table>

                    <div v-if="preview.featuresGained.length > 0" class="sp-wizard__feat">
                        <h4>{{ i18n.featuresGained }}</h4>
                        <ul>
                            <li v-for="f in preview.featuresGained" :key="f">
                                {{ featureLabel(f) }}
                                <WithdrawnFeatureMark :feature-key="f" />
                            </li>
                        </ul>
                    </div>

                    <div
                        v-if="preview.featuresLost.length > 0"
                        class="sp-wizard__feat sp-wizard__feat--warn"
                    >
                        <h4>{{ i18n.featuresLost }}</h4>
                        <ul>
                            <li v-for="f in preview.featuresLost" :key="f">
                                {{ featureLabel(f) }}
                                <WithdrawnFeatureMark :feature-key="f" />
                            </li>
                        </ul>
                    </div>

                    <div v-if="preview.blockers.length > 0" class="sp-wizard__blockers">
                        <h4>{{ i18n.blockersTitle }}</h4>
                        <ul>
                            <li v-for="(b, i) in preview.blockers" :key="issueKey(b, i)">
                                {{ issueText(b) }}
                            </li>
                        </ul>
                    </div>

                    <div v-if="hints.length > 0" class="sp-wizard__warnings">
                        <ul>
                            <li v-for="(w, i) in hints" :key="issueKey(w, i)">
                                {{ issueText(w) }}
                            </li>
                        </ul>
                    </div>
                </template>

                <!-- Who may not change the plan sees what it would cost, and is
                     told here rather than refused at the last step. -->
                <p v-if="preview?.mayChange === false" class="sp-wizard__note" role="note">
                    {{ i18n.changedByAdministration }}
                </p>
                <div class="sp-wizard__nav">
                    <TenantButton @click="goToPreviousStep()">{{ i18n.back }}</TenantButton>
                    <TenantButton
                        v-if="preview?.mayChange !== false"
                        variant="solid"
                        tone="accent"
                        :disabled="!canLeaveStep"
                        @click="goToNextStep()"
                    >
                        {{ i18n.next }}
                    </TenantButton>
                </div>
            </section>

            <!-- Step 3: Confirm -->
            <section v-else class="sp-wizard__panel">
                <h3 ref="stepHeadingRef" v-bind="stepHeadingProps" class="sp-wizard__step-title">
                    {{ i18n.stepConfirm }}
                </h3>
                <p>
                    <strong>{{ targetPlanName }}</strong>
                    ({{ targetCycle === 'YEARLY' ? i18n.cycleYearly : i18n.cycleMonthly }})
                </p>
                <div v-if="previewLoading" class="sp-wizard__loading">
                    <span class="sp-spinner" aria-hidden="true"></span>
                    <span>{{ i18n.previewLoading }}</span>
                </div>

                <p v-if="preview?.isImmediate" class="sp-wizard__confirm-line">
                    {{ i18n.confirmImmediate }}
                </p>
                <p v-else-if="preview?.effectiveAt" class="sp-wizard__confirm-line">
                    {{ i18n.confirmScheduled }}
                    {{ writeDay(formatDate, preview.effectiveDays?.from) }}.
                </p>

                <!--
                    Two changes arrive later than a reader expects, and both are
                    acknowledged rather than merely announced.

                    A shorter cycle defers an upgrade entirely — no features, no
                    quotas, no new price today. A downgrade takes something away
                    on a date the reader has not chosen. Neither belongs among
                    the warnings, which is the part of a screen nobody reads: the
                    consequence is the heading, the detail follows, and the
                    confirmation stays locked until the sentence is ticked.

                    Both headings say what happens to the CUSTOMER — what they do
                    not get, what they lose — rather than what the system does.
                    Those read very differently to someone about to press a
                    button.
                -->
                <div v-if="acknowledgement && preview" class="sp-wizard__deferred">
                    <p class="sp-wizard__deferred-lead">
                        <template v-for="(part, at) in acknowledgementLead" :key="at">
                            <strong v-if="part.strong">{{ part.text }}</strong>
                            <template v-else>{{ part.text }}</template>
                        </template>
                    </p>
                    <p>
                        <template v-for="(part, at) in acknowledgementBody" :key="at">
                            <strong v-if="part.strong">{{ part.text }}</strong>
                            <template v-else>{{ part.text }}</template>
                        </template>
                    </p>

                    <ul v-if="acknowledgement === 'downgrade'" class="sp-wizard__deferred-list">
                        <li v-for="key in preview.featuresLost" :key="key">
                            {{ featureLabel(key) }}
                            <WithdrawnFeatureMark :feature-key="key" />
                        </li>
                    </ul>

                    <template v-if="acknowledgement === 'cycle'">
                        <p>{{ i18n.deferredAlternative }}</p>
                        <TenantButton variant="outline" tone="accent" @click="keepYearlyCycle">
                            {{ i18n.deferredKeepYearly }}
                        </TenantButton>
                    </template>

                    <label class="sp-wizard__deferred-ack">
                        <input v-model="deferralAcknowledged" type="checkbox" />
                        <span>{{ acknowledgementLabel }}</span>
                    </label>
                </div>

                <!-- #17: Price summary — prorated now + regular from the next period.
                         During a trial nothing is charged → only a note + next price. -->
                <div v-if="preview" class="sp-wizard__price-summary">
                    <h4>{{ i18n.confirmPriceTitle }}</h4>
                    <div v-if="isTrial" class="sp-wizard__price-note">
                        {{ i18n.confirmTrialNote }}
                    </div>
                    <div v-else-if="preview.proration" class="sp-wizard__price-row">
                        <span>{{
                            preview.proration.basis === 'newPeriod'
                                ? i18n.confirmDueNow
                                : i18n.confirmProratedNow
                        }}</span>
                        <strong>{{ formatCurrency(preview.proration.prorataDeltaNet) }}</strong>
                    </div>
                    <AddOnCredits
                        :change="preview"
                        :format-currency="formatCurrency"
                        :format-date="formatDate"
                        :i18n="i18n"
                        :ends-on="addOnsEndOn"
                    />
                    <div class="sp-wizard__price-row">
                        <span>{{ recurringFromLabel }}</span>
                        <strong>
                            {{ formatCurrency(recurringPriceNet) }} {{ recurringCycleLabel }}
                        </strong>
                    </div>
                    <TaxNote :view="preview" :i18n="i18n" :format-currency="formatCurrency" />
                    <p v-if="earlierContract" class="sp-wizard__earlier-contract">
                        {{ earlierContract }}
                    </p>
                    <p v-if="chargedBefore" class="sp-wizard__charged-before">
                        {{ chargedBefore }}
                    </p>
                </div>

                <div v-if="submitError" class="sp-wizard__error sp-wizard__error--spaced">
                    {{ submitError }}
                    <ul v-if="submitBlockers.length > 0">
                        <li v-for="(b, i) in submitBlockers" :key="issueKey(b, i)">
                            {{ issueText(b) }}
                        </li>
                    </ul>
                </div>

                <div class="sp-wizard__nav">
                    <TenantButton :disabled="submitting" @click="goToPreviousStep()">
                        {{ i18n.back }}
                    </TenantButton>
                    <TenantButton
                        variant="solid"
                        tone="accent"
                        :loading="submitting"
                        :disabled="
                            submitting ||
                            previewLoading ||
                            (acknowledgement !== null && !deferralAcknowledged)
                        "
                        @click="submit"
                    >
                        {{ submitting ? i18n.confirmInProgress : i18n.confirmAction }}
                    </TenantButton>
                </div>
            </section>
        </div>
    </TenantDialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { BILLING_ERROR_CODES, type DaysAround } from '@saasicat/core';
import LimitsRow from './LimitsRow.vue';
import { messageParts, type MessagePart } from './message-parts.js';
import { writeDay } from './day-as-instant.js';
import AddOnCredits from './plan/AddOnCredits.vue';
import TaxNote from './plan/TaxNote.vue';
import { HINTS_THE_ADD_ON_LINES_SAY } from './plan/add-on-credits.js';
import { earlierContractSentence } from './plan/earlier-contract.js';
import { openPeriodsSentence } from './plan/open-periods.js';
import PlanCycleToggle from './plan/PlanCycleToggle.vue';
import PlanGrid from './plan/PlanGrid.vue';
import TenantButton from './ui/TenantButton.vue';
import TenantDialog from './ui/TenantDialog.vue';
import WithdrawnFeatureMark from './WithdrawnFeatureMark.vue';
import './ui/tenant-ui.css';
import { defaultQuotaValue } from './plan/quota-value.js';
import {
    hookFailureMessage,
    issueSentence,
    refusalBlockersOf,
    refusalOf,
    withIssueNames,
} from './refusal-of.js';
import { useSteps, useSuperAdminI18n } from '@saasicat/ui-vue';
import type {
    BillingCycleStr,
    PlanChangePreviewIssueShape,
    PlanChangePreviewShape,
} from '@saasicat/ui-vue';
import type { CatalogPlan } from '@saasicat/ui-vue';
import type { PlanChangeWizardI18n } from './default-i18n.js';

// PlanChangeWizard — 3-step dialog for plan changes.
//
// Input: list of bookable plans from the catalog + current plan/cycle.
// Logic: step 1 local selection, step 2 calls `previewPlanChange` and shows
// the limits check + proration + feature diff + blockers, step 3 calls `changePlan`.
// Data-driven via the passed `catalogQuotaKeys[]` — no hard-coded trinity.

interface Props {
    modelValue: boolean;
    plans: CatalogPlan[];
    currentPlanId: string;
    currentPlanName: string;
    currentCycle: BillingCycleStr;
    /** Subscription status (e.g. 'TRIAL'/'ACTIVE') — for the trial note in confirm. */
    currentStatus?: string;
    /**
     * The days of the trial's end, if status is TRIAL — for "regular from the
     * end of the trial".
     */
    trialEndsDays?: DaysAround | null;
    /** Catalog quota keys in declared order. */
    catalogQuotaKeys: string[];
    /** Consumer hooks. */
    formatCurrency: (n: number) => string;
    formatDate: (iso: string) => string;
    /**
     * Optional: combined label-+-value ("200 members"). No longer used
     * internally since step 1 was switched to `<PlanGrid>` with `quotaLabel` +
     * `formatQuotaValue` (P10.2.1). Kept in the prop list for backward-
     * compatibility reasons — consumers that configured it earlier keep working
     * without any code change.
     */
    formatQuotaLabel?: (key: string, value: number) => string;
    /**
     * Plain value per quota key, e.g. "200" or "10 GB" (for PlanGrid).
     * Optional — default: takes `value.toLocaleString()` in the active UI
     * locale, appends a `GB` suffix for `storage` keys, replaces -1 with ∞.
     */
    formatQuotaValue?: (key: string, value: number) => string;
    quotaLabel: (key: string) => string;
    featureLabel: (key: string) => string;
    isFractionalQuota?: (key: string) => boolean;
    /**
     * Preview caller (passed through from the consumer composable). An `Error`
     * this or `changePlan` throws in words of its own is shown in them; a
     * failed request is said by the catalogue, and an error that carries an
     * HTTP `status` counts as one.
     */
    previewPlanChange: (plan: string, cycle: BillingCycleStr) => Promise<PlanChangePreviewShape>;
    /**
     * `planVersionId` is the shown preview's `target.planVersionId`;
     * `addOnsEnding` the ids of the add-ons it said end, left out where it
     * named none, as a server predating them does.
     */
    changePlan: (
        plan: string,
        cycle: BillingCycleStr,
        planVersionId: string | null,
        addOnsEnding?: readonly string[],
    ) => Promise<void>;
    i18n: PlanChangeWizardI18n;
}

const props = defineProps<Props>();
const emit = defineEmits<{
    'update:modelValue': [boolean];
    submitted: [];
}>();

const { intlLocale } = useSuperAdminI18n();

/** The strings a refusal is said with, which name what the wizard shows by the same names. */
const refusalI18n = computed(() =>
    withIssueNames(props.i18n, {
        plan: (key) => props.plans.find((plan) => plan.id === key)?.name ?? key,
        quota: props.quotaLabel,
        feature: props.featureLabel,
    }),
);

const model = computed({
    get: () => props.modelValue,
    set: (v) => emit('update:modelValue', v),
});

const WIZARD_STEPS = ['choose', 'preview', 'confirm'] as const;
type WizardStep = (typeof WIZARD_STEPS)[number];

const targetPlan = ref<string | null>(null);
const targetCycle = ref<BillingCycleStr>(props.currentCycle);

const preview = ref<PlanChangePreviewShape | null>(null);
const previewLoading = ref(false);
const previewError = ref<string | null>(null);

const submitting = ref(false);

/**
 * True when the chosen cycle is what defers an otherwise immediate upgrade.
 *
 * Read from the preview rather than compared here: the rule that decides it
 * lives on the server, and a second opinion in the browser is how the two drift.
 */
/**
 * Which sentence the reader has to tick, if any.
 *
 * A downgrade outranks a shortened cycle when both apply: losing features is
 * the larger news, and a downgrade is deferred anyway, so the cycle adds
 * nothing the reader does not already have to accept.
 */
const acknowledgement = computed<'downgrade' | 'cycle' | 'cycleOnly' | null>(() => {
    const dto = preview.value;
    if (!dto || !dto.effectiveAt) return null;
    if (dto.planDirection === 'DOWN') return 'downgrade';
    if (dto.planDirection === 'UP' && dto.cycleDirection === 'SHORTER') return 'cycle';
    // Same plan, different rhythm. Nothing is lost and nothing is gained, but
    // it still does not happen today, and it starts a fresh minimum term when
    // it does — which is the part a reader would otherwise meet on an invoice.
    if (dto.planDirection === 'SAME' && dto.cycleDirection !== 'SAME') return 'cycleOnly';
    return null;
});

/**
 * The day the change takes effect on, and the last one before it: a sentence
 * saying what stays until then names the second, one saying what applies from
 * then names the first — the same day for a change at the time of day the term
 * was booked, the day before for one at midnight.
 */
const effectiveDays = computed(() => preview.value?.effectiveDays);

/** The values every acknowledgement sentence draws on. */
const acknowledgementValues = computed(() => ({
    date: writeDay(props.formatDate, effectiveDays.value?.from),
    lastDay: writeDay(props.formatDate, effectiveDays.value?.until),
    plan: targetPlanName.value,
    cycle: targetCycle.value === 'YEARLY' ? props.i18n.cycleYearly : props.i18n.cycleMonthly,
    count: String(preview.value?.featuresLost.length ?? 0),
}));

const acknowledgementLead = computed(() => {
    const kind = acknowledgement.value;
    if (kind === 'cycle') {
        return messageParts(props.i18n.deferredLead, acknowledgementValues.value);
    }
    if (kind === 'cycleOnly') {
        return messageParts(props.i18n.cycleChangeLead, acknowledgementValues.value);
    }
    // A downgrade that costs no feature still costs quotas, and saying "0
    // features" where nothing is lost reads as a bug rather than as good news.
    const lost = preview.value?.featuresLost.length ?? 0;
    const template = lost > 0 ? props.i18n.downgradeLead : props.i18n.downgradeLeadQuotasOnly;
    return messageParts(template, acknowledgementValues.value);
});

/** Picks one of the three sentence sets. Written once for lead, body, label. */
function acknowledgementText(cycle: string, cycleOnly: string, downgrade: string): MessagePart[] {
    const kind = acknowledgement.value;
    const template = kind === 'cycle' ? cycle : kind === 'cycleOnly' ? cycleOnly : downgrade;
    return messageParts(template, acknowledgementValues.value);
}

const acknowledgementBody = computed(() =>
    acknowledgementText(
        props.i18n.deferredBody,
        props.i18n.cycleChangeBody,
        props.i18n.downgradeBody,
    ),
);

const acknowledgementLabel = computed(() =>
    acknowledgementText(
        props.i18n.deferredAcknowledge,
        props.i18n.cycleChangeAcknowledge,
        props.i18n.downgradeAcknowledge,
    )
        .map((part) => part.text)
        .join(''),
);
const deferralAcknowledged = ref(false);

// Re-asking on every change of target: an acknowledgement of one date is not an
// acknowledgement of another, and the confirm button must not stay unlocked
// because the reader agreed to something they have since altered.
watch([() => preview.value?.effectiveAt, targetCycle], () => {
    deferralAcknowledged.value = false;
});

/** The alternative the block offers: same plan, today, billed pro rata. */
function keepYearlyCycle(): void {
    targetCycle.value = 'YEARLY';
}
const submitError = ref<string | null>(null);
/**
 * The reasons a refusal at the moment of the change lists, shown under its
 * sentence — and only with it, so they go when `submitError` does.
 */
const submitBlockers = ref<PlanChangePreviewIssueShape[]>([]);

const currentCycleLabel = computed(() =>
    props.currentCycle === 'YEARLY' ? props.i18n.cycleYearly : props.i18n.cycleMonthly,
);

const targetPlanName = computed(() => {
    if (!targetPlan.value) return '';
    return props.plans.find((p) => p.id === targetPlan.value)?.name ?? targetPlan.value;
});

const canAdvanceFromStep1 = computed(() => {
    if (!targetPlan.value) return false;
    return targetPlan.value !== props.currentPlanId || targetCycle.value !== props.currentCycle;
});

// #17 — price summary in the confirm step: regular price from the next period
// (in the selected cycle) + possibly the prorated amount due for the current period.
const recurringPriceNet = computed<number>(() => {
    const t = preview.value?.target.plan;
    if (!t) return 0;
    return (targetCycle.value === 'YEARLY' ? t.yearlyNet : t.monthlyNet) ?? 0;
});

const recurringCycleLabel = computed(() =>
    targetCycle.value === 'YEARLY' ? props.i18n.perCycleYearly : props.i18n.perCycleMonthly,
);

const isTrial = computed(() => props.currentStatus === 'TRIAL');

const recurringFromLabel = computed(() => {
    // Trial: nothing due during the trial → regular only from the end of the trial.
    // Prefers the projected NEW trial end (carry-over), otherwise the current one.
    if (isTrial.value) {
        const end =
            preview.value?.projectedTrialEndsDays ??
            props.trialEndsDays ??
            preview.value?.effectiveDays ??
            null;
        return end
            ? `${props.i18n.confirmRecurringTrialEnd} (${writeDay(props.formatDate, end.until)})`
            : props.i18n.confirmRecurringTrialEnd;
    }
    // Immediately effective (upgrade without trial): regular from the next period.
    if (preview.value?.proration) return props.i18n.confirmRecurringNext;
    // Scheduled (downgrade/cycle): regular from the effective date.
    if (preview.value?.effectiveAt) {
        return `${props.i18n.confirmRecurringFrom} ${writeDay(props.formatDate, preview.value.effectiveDays?.from)}`;
    }
    return props.i18n.confirmRecurringNext;
});

/**
 * The day each add-on the change ends does so, where the change waits for one:
 * the day it takes effect. A change made now ends them at once, with their
 * credit.
 */
const addOnsEndOn = computed(() =>
    preview.value && !preview.value.isImmediate ? preview.value.effectiveDays?.from : undefined,
);

/** What the change settles on the contract it leaves, on that contract's own invoice. */
const earlierContract = computed(() =>
    earlierContractSentence(
        preview.value?.earlierContractNet,
        {
            charged: props.i18n.earlierContractCharged,
            credited: props.i18n.earlierContractCredited,
        },
        props.formatCurrency,
    ),
);

/** What the change still charges for the time before it, invoiced separately. */
const chargedBefore = computed(() =>
    openPeriodsSentence(preview.value?.openPeriods, props.i18n, {
        formatCurrency: props.formatCurrency,
        formatDate: props.formatDate,
    }),
);

/** The preview's hints, less those the add-on lines above them say already. */
const hints = computed(() =>
    (preview.value?.warnings ?? []).filter((hint) => !HINTS_THE_ADD_ON_LINES_SAY.has(hint.code)),
);

const canAdvanceFromPreview = computed(
    () => !!preview.value && preview.value.blockers.length === 0,
);

// One guard for both the button and the move: `useSteps` reads the same
// predicates that disable the buttons, so the two cannot drift into a button
// that enables while the move refuses. Declared below them on purpose — a
// closure over a `const` that is not yet initialised is a trap waiting for the
// first render that reaches the later branch.
const {
    current: currentStep,
    canAdvance: canLeaveStep,
    statusOf: stepStatus,
    headingRef: stepHeadingRef,
    headingProps: stepHeadingProps,
    next: goToNextStep,
    back: goToPreviousStep,
    reset: resetSteps,
} = useSteps<WizardStep>({
    steps: WIZARD_STEPS,
    canLeave: (step) => {
        if (step === 'choose') return canAdvanceFromStep1.value;
        if (step === 'preview') return canAdvanceFromPreview.value;
        return true;
    },
});

const stepHeadings = computed(() => [
    { step: 'choose' as const, title: props.i18n.stepChoose },
    { step: 'preview' as const, title: props.i18n.stepPreview },
    { step: 'confirm' as const, title: props.i18n.stepConfirm },
]);

const changeTypeLabel = computed(() => {
    if (!preview.value) return '';
    switch (preview.value.changeType) {
        case 'UPGRADE':
            return props.i18n.changeTypeUpgrade;
        case 'DOWNGRADE':
            return props.i18n.changeTypeDowngrade;
        case 'CYCLE_CHANGE':
            return props.i18n.changeTypeCycle;
        default:
            return props.i18n.changeTypeNoop;
    }
});

// A tone from the badge's own vocabulary, not a Quasar colour name. The two
// happened to spell four of five the same way; `grey` did not, and a name that
// is right by coincidence is the kind that breaks quietly.
const changeTypeTone = computed(() => {
    if (!preview.value) return 'neutral';
    switch (preview.value.changeType) {
        case 'UPGRADE':
            return 'positive';
        case 'DOWNGRADE':
            return 'negative';
        case 'CYCLE_CHANGE':
            return 'info';
        default:
            return 'neutral';
    }
});

function isFractionalQuotaSafe(key: string): boolean {
    return props.isFractionalQuota?.(key) ?? key.toLowerCase().includes('storage');
}

function formatQuotaValueResolved(key: string, value: number | null | undefined): string {
    if (props.formatQuotaValue) return props.formatQuotaValue(key, value as number);
    // Plans may omit individual quota keys; the default renderer copes with
    // `undefined` instead of crashing.
    return defaultQuotaValue(key, value, intlLocale.value);
}

const cycleI18n = computed(() => ({
    ariaLabel: props.i18n.cycleMonthly + ' / ' + props.i18n.cycleYearly,
    monthly: props.i18n.cycleMonthly,
    yearly: props.i18n.cycleYearly,
}));

const planGridI18n = computed(() => ({
    popular: props.i18n.badgePopular,
    current: props.i18n.badgeCurrent,
    perMonth: props.i18n.priceUnitMonthly,
    perYear: props.i18n.priceUnitYearly,
    priceOnRequest: props.i18n.priceOnRequest,
    notSoldInCycle: props.i18n.notSoldInCycle,
}));

async function goToPreview() {
    const plan = targetPlan.value;
    // The step guard is the authority on whether this move may happen — it
    // reads the same predicate that disabled the button. The null check beside
    // it says the same thing to the compiler, which cannot see through the
    // guard.
    if (!plan || !goToNextStep()) return;
    await loadPreview();
}

// Which question is outstanding. Two previews can be in flight at once — the
// cycle can change again while the first is on the wire — and the network does
// not promise to answer them in the order they were asked. Without this, the
// slower earlier answer wins by arriving last, and it describes a target the
// reader has since abandoned.
let latestPreviewRequest = 0;

/** Fetches the preview for the current target. Never the stale one. */
async function loadPreview(): Promise<void> {
    const plan = targetPlan.value;
    if (!plan) return;
    const request = (latestPreviewRequest += 1);
    // Cleared, not kept: what the confirm step shows has to be the answer to
    // the question currently being asked, and the old one still carries the
    // other choice's date, price and `isImmediate`. Holding it while a new
    // answer is on the wire is what let a reader tick a deferral and submit an
    // upgrade the server then applied on the spot.
    preview.value = null;
    previewLoading.value = true;
    previewError.value = null;
    try {
        const dto = await props.previewPlanChange(plan, targetCycle.value);
        if (request !== latestPreviewRequest) return;
        preview.value = dto;
    } catch (err) {
        if (request !== latestPreviewRequest) return;
        preview.value = null;
        previewError.value = hookFailureMessage(
            err,
            refusalI18n.value,
            props.formatDate,
            props.formatCurrency,
        );
    } finally {
        if (request === latestPreviewRequest) previewLoading.value = false;
    }
}

// The preview is the answer to a question the cycle is half of. Changing the
// cycle after it was fetched — which the "keep yearly" button in the deferral
// block does, on the confirmation step — leaves a preview describing the other
// choice: its date, its price, its `isImmediate`. The button promised the
// upgrade today and the stale answer would have scheduled it at term end.
//
// The condition is "the preview step is live", in any of its three states.
// Reading only the installed preview would miss the state this function itself
// produces: a second change arriving while the first answer is still on the
// wire would find no preview to react to, ask nothing, and let the outdated
// request install itself.
watch(targetCycle, () => {
    if (preview.value || previewError.value || previewLoading.value) void loadPreview();
});

async function submit() {
    if (!targetPlan.value || !preview.value) return;
    submitting.value = true;
    submitError.value = null;
    try {
        const version = preview.value.target.planVersionId ?? null;
        // The add-ons the preview said end, for the server to check; a preview
        // that named none, as one of an older server, sends nothing.
        const shown = preview.value.addOnsEnding?.map((addOn) => addOn.subscriptionBundleId);
        await (shown === undefined
            ? props.changePlan(targetPlan.value, targetCycle.value, version)
            : props.changePlan(targetPlan.value, targetCycle.value, version, shown));
        emit('submitted');
        close();
    } catch (err) {
        const body = refusalOf(err);
        // The plan as it stands now travels with this refusal: shown in place
        // of the one that was refused, so the next confirmation is of what
        // the change binds today.
        if (body?.code === 'PLAN_CHANGE_QUOTE_CHANGED' && body.preview) {
            preview.value = body.preview as PlanChangePreviewShape;
        }
        // The subscription moved between the preview and the click, as when an
        // add-on the preview ended was cancelled meanwhile. Nothing was
        // changed; the preview is asked again, so what is confirmed next is
        // what the change does now.
        if (body?.code === BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED) {
            submitError.value = props.i18n.subscriptionChanged;
            submitBlockers.value = [];
            void loadPreview();
            return;
        }
        submitError.value = hookFailureMessage(
            err,
            refusalI18n.value,
            props.formatDate,
            props.formatCurrency,
        );
        submitBlockers.value = refusalBlockersOf(err);
    } finally {
        submitting.value = false;
    }
}

function close() {
    model.value = false;
    // Reset state so the next open starts fresh.
    setTimeout(() => {
        resetSteps();
        targetPlan.value = null;
        targetCycle.value = props.currentCycle;
        preview.value = null;
        previewError.value = null;
        submitError.value = null;
    }, 200);
}

watch(
    () => props.modelValue,
    (v) => {
        if (v) {
            targetCycle.value = props.currentCycle;
        }
    },
);

// A code alone is no longer a key. Since several quotas each raise their own
// `QUOTA_OVER_TARGET` blocker, two entries would share one key — and Vue may
// then reuse the wrong `<li>` on the next preview, showing one quota's
// explanation under another quota's name.
function issueKey(issue: PlanChangePreviewIssueShape, index: number): string {
    return `${issue.code}:${index}`;
}

// An issue is text a person reads, so it goes through the same ladder as every
// other coded failure: the app's catalogue, then the shipped English one, then
// the English `message` the backend sent. Until 1.0.0-rc.8 these two lists
// rendered `message` directly, so a tenant read them in English whatever
// language they had chosen — the values were baked into the sentence and no
// client could rebuild it. They travel in `params` now.
//
// The catalogue comes from `i18n`, which is where every other string in this
// component comes from, rather than from a `locale === 'de'` branch here. That
// branch knew only the two languages the platform ships: an app that adds one
// through `additionalLocales`, or hands over its own `i18n` map, got its own
// wording for the controls and German or English for the blocker underneath
// them, with nowhere to say otherwise. Now both come out of one object, so
// they cannot disagree.
function issueText(issue: PlanChangePreviewIssueShape): string {
    return issueSentence(issue, refusalI18n.value, props.formatDate);
}
</script>

<style scoped>
/* CSS vars for light + dark mode */
.sp-wizard__stepper {
    --sp-wiz-border: var(--sa-color-border);
    --sp-wiz-text-strong: var(--sa-color-fg-heading);
    --sp-wiz-text-muted: var(--sa-color-fg-secondary);
    --sp-wiz-text-faint: var(--sa-color-fg-muted);
    --sp-wiz-border-soft: var(--sa-color-border-soft);
}
/* The progress list. A list, not a set of controls: Quasar's header was only
 * navigable under `header-nav`, which this wizard never set. */
.sp-steps {
    display: flex;
    align-items: center;
    gap: var(--sa-space-5);
    flex-wrap: wrap;
    list-style: none;
    margin: 0 0 var(--sa-space-6);
    padding: 0 0 var(--sa-space-5);
    border-bottom: 1px solid var(--sp-wiz-border);
}
.sp-steps__step {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    font-size: var(--sa-text-md);
    color: var(--sp-wiz-text-faint);
}
.sp-steps__marker {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border: 1px solid var(--sa-color-border-strong);
    border-radius: var(--sa-radius-pill);
    font-size: var(--sa-text-sm);
    font-weight: 600;
}
/* The state is carried by weight and a mark as well as by colour — a step list
 * that says "you are here" only in blue says it to nobody who cannot see blue. */
.sp-steps__step--current {
    color: var(--sa-color-fg-heading);
    font-weight: 600;
}
.sp-steps__step--current .sp-steps__marker {
    background: var(--sa-color-accent);
    border-color: var(--sa-color-accent);
    color: var(--sa-color-fg-on-accent);
}
.sp-steps__step--done {
    color: var(--sa-color-fg-secondary);
}
.sp-steps__step--done .sp-steps__marker {
    background: var(--sa-color-positive-surface);
    border-color: var(--sa-color-positive-border);
    color: var(--sa-color-positive-fg);
}
.sp-wizard__step-title {
    margin: 0 0 var(--sa-space-4);
    font-size: var(--sa-text-lg);
    font-weight: 600;
    color: var(--sp-wiz-text-strong);
}
.sp-wizard__step-title:focus-visible {
    outline: 2px solid var(--sa-color-border-focus);
    outline-offset: 2px;
}
.sp-wizard__cycle {
    margin-bottom: var(--sa-space-5);
}
.sp-wizard__nav {
    display: flex;
    justify-content: flex-end;
    gap: var(--sa-space-3);
    margin-top: var(--sa-space-7);
}
.sp-wizard__limits-title {
    margin-top: var(--sa-space-7);
}
.sp-wizard__error--spaced {
    margin-top: var(--sa-space-5);
}
.sp-wizard__intro {
    color: var(--sp-wiz-text-muted);
    margin-bottom: var(--sa-space-5);
}
.sp-wizard__loading {
    display: flex;
    gap: var(--sa-space-4);
    align-items: center;
    padding: var(--sa-space-7) 0;
}
.sp-wizard__note {
    margin: var(--sa-space-4) 0 0;
    color: var(--sa-color-fg-secondary);
    font-size: var(--sa-text-sm);
}
.sp-wizard__error {
    color: var(--sa-color-negative);
    background: var(--sa-color-negative-surface);
    padding: var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
}
/* The chip and the sentence beside it are two facts, not one phrase — without
   a gap they read as a single run-on label. */
.sp-wizard__type {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sa-space-2);
    margin-bottom: var(--sa-space-4);
}
/* What the change does to the add-ons beside it is part of what the change
   costs, so it looks like the amount above it. */
.sp-wizard__proration,
.sp-wizard__add-ons {
    background: var(--sa-color-info-surface);
    padding: var(--sa-space-4) var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
    margin-top: var(--sa-space-4);
}
.sp-wizard__proration h4 {
    margin: 0 0 var(--sa-space-2);
    font-size: var(--sa-text-lg);
}
.sp-wizard__proration p {
    margin: 0;
}
.sp-wizard__limits {
    width: 100%;
    border-collapse: collapse;
    margin-top: var(--sa-space-2);
}
.sp-wizard__limits thead th {
    padding: var(--sa-space-2) var(--sa-space-4);
    text-align: left;
    font-size: var(--sa-text-sm);
    color: var(--sp-wiz-text-faint);
    text-transform: uppercase;
    border-bottom: 1px solid var(--sp-wiz-border-soft);
}
.sp-wizard__feat,
.sp-wizard__blockers,
.sp-wizard__warnings {
    margin-top: var(--sa-space-5);
}
.sp-wizard__feat h4,
.sp-wizard__blockers h4 {
    margin: 0 0 var(--sa-space-2);
    font-size: var(--sa-text-lg);
}
.sp-wizard__feat--warn {
    color: var(--sa-color-negative);
}
.sp-wizard__blockers {
    color: var(--sa-color-negative);
    background: var(--sa-color-negative-surface);
    padding: var(--sa-space-4) var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
}
.sp-wizard__warnings {
    color: var(--sa-color-warning);
    font-size: var(--sa-text-md);
}
.sp-wizard__confirm-line {
    color: var(--sp-wiz-text-muted);
}
/* The deferral block. Loud enough that it is not skipped, calm enough that it
   does not read as an error — nothing has gone wrong, the customer is simply
   choosing something whose consequence arrives later than they may expect. */
.sp-wizard__deferred {
    margin: var(--sa-space-4) 0;
    padding: var(--sa-space-4);
    border: 1px solid var(--sa-color-warning-border);
    border-radius: var(--sa-radius-badge);
    background: var(--sa-color-warning-surface);
}
.sp-wizard__deferred-lead {
    margin: 0 0 var(--sa-space-3);
    font-size: var(--sa-text-lg);
    font-weight: 600;
    color: var(--sa-color-warning-fg);
}
.sp-wizard__deferred p {
    margin: 0 0 var(--sa-space-3);
}
.sp-wizard__deferred-list {
    margin: 0 0 var(--sa-space-3);
    padding-left: var(--sa-space-5);
}
.sp-wizard__deferred-ack {
    display: flex;
    gap: var(--sa-space-2);
    align-items: flex-start;
    margin-top: var(--sa-space-4);
    cursor: pointer;
}
.sp-wizard__price-summary {
    margin-top: var(--sa-space-5);
    background: var(--sa-color-info-surface);
    padding: var(--sa-space-4) var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
}
.sp-wizard__price-summary h4 {
    margin: 0 0 var(--sa-space-3);
    font-size: var(--sa-text-lg);
}
.sp-wizard__price-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: var(--sa-space-5);
    padding: var(--sa-space-1) 0;
}
.sp-wizard__price-summary > .sp-addon-credits {
    padding: var(--sa-space-1) 0 var(--sa-space-2);
}
.sp-wizard__earlier-contract,
.sp-wizard__charged-before {
    margin: var(--sa-space-3) 0 0;
}
.sp-wizard__price-note {
    color: var(--sp-wiz-text-muted);
    padding: var(--sa-space-1) 0 var(--sa-space-2);
}
</style>
