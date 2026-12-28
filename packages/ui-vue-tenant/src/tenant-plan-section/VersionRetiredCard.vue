<template>
    <section class="sp-version-retired" :aria-labelledby="headingId">
        <h2 :id="headingId" class="sp-version-retired__title">
            {{ i18n.versionRetiredTitle.replace('{version}', retiredVersion) }}
        </h2>
        <p class="sp-version-retired__text">{{ lead }}</p>

        <VersionComparison
            :bound="retirement.retired"
            :other="retirement.replacement"
            :caption="i18n.versionRetiredCaption"
            :bound-heading="i18n.versionOfferColumnBound.replace('{version}', retiredVersion)"
            :other-heading="replacementHeading"
            :format-currency="formatCurrency"
            :quota-label="quotaLabel"
            :feature-label="featureLabel"
            :format-quota-value="formatQuotaValue"
        />

        <p class="sp-version-retired__text">
            {{ i18n.versionRetiredCancel.replace('{date}', lastDayToCancel) }}
        </p>
        <p class="sp-version-retired__note">{{ i18n.versionRetiredNoAction }}</p>
        <AddOnCredits
            :change="atTheDate"
            :ends-on="retirement.effectiveDays?.from"
            :format-currency="formatCurrency"
            :format-date="formatDate"
            :i18n="atTheDateI18n"
        />
        <p
            v-for="{ id, sentence } in addOnPrices"
            :key="id"
            class="sp-version-retired__text sp-version-retired__add-on-price"
        >
            {{ sentence }}
        </p>

        <div v-if="switchTerms && mayChange" class="sp-version-retired__actions">
            <TenantButton variant="solid" tone="accent" :loading="busy" @click="confirming = true">
                {{ i18n.versionRetiredSwitch }}
            </TenantButton>
        </div>

        <!-- What the switch costs until the date and after it, and what it gives up. -->
        <TenantDialog
            :model-value="confirming"
            :title="i18n.versionRetiredSwitchTitle.replace('{version}', replacementVersion)"
            size="sm"
            @update:model-value="
                (open: boolean) => {
                    if (!open) confirming = false;
                }
            "
        >
            <p class="sp-version-retired__text">{{ switchText }}</p>
            <p
                v-for="{ id, sentence } in addOnsHeld"
                :key="id"
                class="sp-version-retired__text sp-version-retired__add-on-held"
            >
                {{ sentence }}
            </p>
            <AddOnCredits
                v-if="switchTerms"
                :change="switchTerms"
                :format-currency="formatCurrency"
                :format-date="formatDate"
                :i18n="i18n"
                class="sp-version-retired__add-ons"
            />
            <p v-if="chargedBefore" class="sp-version-retired__text">{{ chargedBefore }}</p>
            <TaxNote
                v-if="switchTerms"
                :view="switchTerms"
                :i18n="i18n"
                :format-currency="formatCurrency"
            />
            <ConfirmBlockers :blockers="blockers" :format-date="formatDate" />
            <p class="sp-version-retired__text">{{ i18n.versionRetiredSwitchCancelLapses }}</p>

            <template #footer>
                <TenantButton @click="confirming = false">
                    {{ i18n.bundlePreviewClose }}
                </TenantButton>
                <TenantButton
                    variant="solid"
                    tone="accent"
                    :disabled="blockers.length > 0"
                    @click="confirm"
                >
                    {{ i18n.versionRetiredSwitchConfirm }}
                </TenantButton>
            </template>
        </TenantDialog>
    </section>
</template>

<script setup lang="ts">
// The version the tenant is on is being retired: when the subscription moves
// to the replacement, what changes, and until when it may be cancelled without
// notice. What it says is what the subscriber was told, read off the notice.
// What the move on the date does to the add-ons beside the plan, and what each
// costs from then, is said with what happens if the tenant does nothing; where
// the subscription may switch before the date, the card offers it and says, in
// its question, what it costs, until when each add-on keeps its price, what it
// does to the add-ons now and what it still charges for the time before.
// Taking it is the section's, which owns the request.

import { computed, ref, useId } from 'vue';
import type { CalendarDay, VersionRetiredNoticeWithDays } from '@saasicat/core';
import type { RetirementSwitchShape } from '@saasicat/ui-vue';

import { addOnCreditsAtRetirementI18n } from '../default-i18n.js';
import { useTenantI18n } from '../tenant-i18n.js';
import { useMayChangeSubscription } from '../may-change-subscription.js';
import TenantButton from '../ui/TenantButton.vue';
import TenantDialog from '../ui/TenantDialog.vue';
import AddOnCredits from '../plan/AddOnCredits.vue';
import ConfirmBlockers from '../plan/ConfirmBlockers.vue';
import TaxNote from '../plan/TaxNote.vue';
import { openPeriodsSentence } from '../plan/open-periods.js';
import {
    addOnPricesAtRetirement,
    addOnPricesHeld,
    addOnsAtRetirement,
    pricePerCycle,
    type PriceWording,
} from './add-ons-at-retirement.js';
import VersionComparison from './VersionComparison.vue';
import { writeDay } from '../day-as-instant.js';

const props = defineProps<{
    retirement: VersionRetiredNoticeWithDays;
    /** The display name of the plan the subscription continues on. */
    planName: string;
    /**
     * What switching now costs, what it does to the add-ons beside the plan and
     * holds of their prices, and what it still charges for the time before,
     * where the subscription may; null where it may not.
     */
    switchTerms?: RetirementSwitchShape | null;
    /** While the switch is being written. */
    busy?: boolean;
    /** The rhythm the prices are paid in. */
    billingCycle?: string;
    /** The day the next period starts, which is when a price that is not held applies. */
    nextPeriodStartDay?: CalendarDay | null;
    formatCurrency: (n: number) => string;
    formatDate: (iso: string | Date) => string;
    quotaLabel: (key: string) => string;
    featureLabel: (key: string) => string;
    formatQuotaValue: (key: string, value: number) => string;
}>();

const emit = defineEmits<{ switch: [planVersionId: string] }>();

const i18n = useTenantI18n();
const mayChange = useMayChangeSubscription();
const headingId = useId();
const confirming = ref(false);

const retiredVersion = computed(() => String(props.retirement.retired.version));
const replacementVersion = computed(() => String(props.retirement.replacement.version));
const effectiveDate = computed(() =>
    writeDay(props.formatDate, props.retirement.effectiveDays?.from),
);
const lastDayToCancel = computed(() =>
    writeDay(props.formatDate, props.retirement.lastDayToCancel),
);

/** What refuses the switch for the tax of the subscriber, as its terms state it. */
const blockers = computed(() => props.switchTerms?.blockers ?? []);

/** What the switch still charges for the time before, for the add-ons it ends. */
const chargedBefore = computed(() =>
    openPeriodsSentence(props.switchTerms?.openPeriods, i18n.value, {
        formatCurrency: props.formatCurrency,
        formatDate: props.formatDate,
    }),
);

const atTheDate = computed(() => addOnsAtRetirement(props.retirement));
const atTheDateI18n = computed(() => addOnCreditsAtRetirementI18n(i18n.value));

const wording = computed<PriceWording>(() => ({
    formatCurrency: props.formatCurrency,
    formatDate: props.formatDate,
    i18n: i18n.value,
}));
const addOnPrices = computed(() => addOnPricesAtRetirement(props.retirement, wording.value));
const addOnsHeld = computed(() => addOnPricesHeld(props.switchTerms?.addOnsHeld, wording.value));

const lead = computed(() =>
    i18n.value.versionRetiredLead
        .replace('{date}', effectiveDate.value)
        .replace('{plan}', props.planName)
        .replace('{version}', replacementVersion.value),
);

const replacementHeading = computed(() =>
    i18n.value.versionRetiredColumnReplacement
        .replace('{date}', effectiveDate.value)
        .replace('{version}', replacementVersion.value),
);

const priced = (amount: number) => pricePerCycle(amount, props.billingCycle, wording.value);

const switchText = computed(() => {
    const terms = props.switchTerms;
    if (!terms) return '';
    const named = (sentence: string) =>
        sentence.replace('{plan}', props.planName).replace('{version}', replacementVersion.value);
    if (terms.held) {
        return named(i18n.value.versionRetiredSwitchHeld)
            .replace('{held}', priced(terms.held.priceNet))
            .replace('{day}', writeDay(props.formatDate, terms.held.lastDay))
            .replace('{date}', effectiveDate.value)
            .replace('{price}', priced(terms.priceNet));
    }
    return named(i18n.value.versionRetiredSwitchNextPeriod)
        .replace(
            '{date}',
            props.nextPeriodStartDay
                ? writeDay(props.formatDate, props.nextPeriodStartDay)
                : effectiveDate.value,
        )
        .replace('{price}', priced(terms.priceNet));
});

function confirm(): void {
    confirming.value = false;
    emit('switch', props.retirement.replacement.planVersionId);
}
</script>

<style scoped>
.sp-version-retired {
    border: 1px solid var(--sa-color-border);
    border-radius: var(--sa-radius-card);
    background: var(--sa-color-bg-surface);
    padding: var(--sa-space-5);
    display: flex;
    flex-direction: column;
    gap: var(--sa-space-3);
}
.sp-version-retired__title {
    margin: 0;
    font-size: var(--sa-text-lg);
    font-weight: 600;
    color: var(--sa-color-fg-heading);
}
.sp-version-retired__text {
    margin: 0;
    color: var(--sa-color-fg-body);
}
.sp-version-retired__add-ons {
    margin-block: var(--sa-space-3);
}
.sp-version-retired__actions {
    display: flex;
    justify-content: flex-end;
}
.sp-version-retired__note {
    margin: 0;
    font-size: var(--sa-text-md);
    color: var(--sa-color-fg-secondary);
}
</style>
