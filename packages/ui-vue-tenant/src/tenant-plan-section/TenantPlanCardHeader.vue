<template>
    <TenantCardSection class="sp-plan-section__card-head">
        <div>
            <div class="sp-plan-section__eyebrow">
                {{ i18n.activePlan }}
            </div>
            <h2 class="sp-plan-section__plan-name">{{ currentPlanName }}</h2>
            <div class="sp-plan-section__meta">
                <span class="sp-badge" :class="`sp-badge--${statusTone}`">
                    {{ statusLabel }}
                </span>
                <span class="sp-plan-section__cycle">{{ cycleLabel }}</span>
                <span v-if="currentPriceEur !== null" class="sp-plan-section__price">
                    {{ formatCurrency(currentPriceEur) }}
                    {{ currentPriceUnit }}
                </span>
            </div>
            <p v-if="billsAgain" class="sp-plan-section__sub">
                {{ i18n.nextBillingDate }}:
                {{ writeDay(formatDate, usage.currentPeriodEndDays?.from) }}
            </p>
            <p v-if="usage.status === 'TRIAL' && usage.trialEndsAt" class="sp-plan-section__sub">
                {{ i18n.trialEndsAt }}: {{ writeDay(formatDate, usage.trialEndsDays?.until) }}
            </p>
            <p v-if="usage.isPilot && usage.pilotEndsAt" class="sp-plan-section__sub">
                {{ i18n.pilotEndsAt }}: {{ writeDay(formatDate, usage.pilotEndsDay) }}
            </p>
            <!--
                A change scheduled on the plan and the rhythm the subscription
                already has changes neither, so it can only be a newer version
                taken for the end of the term. Naming the plan it keeps would read
                as a change to the same plan.
            -->
            <p v-if="usage.pendingPlan && movesOnlyTheVersion" class="sp-plan-section__sub">
                {{ i18n.pendingVersionSwitch }}
                <template v-if="usage.pendingEffectiveAt">
                    — {{ i18n.changeEffectiveAt }}
                    {{ writeDay(formatDate, usage.pendingEffectiveDays?.from) }}
                </template>
            </p>
            <p v-else-if="usage.pendingPlan" class="sp-plan-section__sub">
                {{ i18n.pendingChange }}:
                {{ i18n.changeFromTo }}
                <strong>{{ pendingPlanName ?? usage.pendingPlan }}</strong>
                <template v-if="usage.pendingEffectiveAt">
                    — {{ i18n.changeEffectiveAt }}
                    {{ writeDay(formatDate, usage.pendingEffectiveDays?.from) }}
                </template>
            </p>
        </div>
        <!--
            A cancelled subscription is not a gone subscription. It runs, it is
            billed and it keeps every entitlement until `canceledEffectiveAt` —
            which is why this says the date rather than the word, and why the
            cancel button below disappears instead of offering the act twice.
        -->
        <p v-if="hasEnded" class="sp-plan-section__canceled">
            <strong>{{ i18n.endedHeading }}</strong>
            {{ i18n.endedOn }} {{ writeDay(formatDate, landsDays?.from) }}.
        </p>
        <p v-else-if="landsAt" class="sp-plan-section__canceled">
            <strong>{{ i18n.canceledHeading }}</strong>
            {{ i18n.canceledUntil }} {{ writeDay(formatDate, landsDays?.until) }}.
            {{ i18n.canceledUnchanged }}
            <template v-if="announced">{{ announced }}</template>
        </p>
        <p v-if="hasEnded && returnHeldUp" class="sp-plan-section__canceled">
            {{ returnHeldUp }}
        </p>
        <div class="sp-plan-section__actions">
            <!--
                A subscription that is over has no plan to change: the route
                answers `SUBSCRIPTION_ENDED`, and offering the button anyway
                turns a state the page could have shown into an error dialog.
            -->
            <TenantButton
                v-if="!hasEnded"
                variant="solid"
                tone="accent"
                @click="emit('changePlan')"
            >
                {{ i18n.changePlanButton }}
            </TenantButton>
            <!-- Until its deletion day the tenant can subscribe again, where the server says this reader may. -->
            <TenantButton
                v-if="hasEnded && mayReturn"
                variant="solid"
                tone="accent"
                @click="emit('subscribeAgain')"
            >
                {{ i18n.returnAction }}
            </TenantButton>
            <TenantButton
                v-if="!landsAt && mayChange"
                variant="quiet"
                tone="neutral"
                @click="emit('cancelSubscription')"
            >
                {{ i18n.cancelSubscriptionButton }}
            </TenantButton>
        </div>
    </TenantCardSection>
</template>

<script setup lang="ts">
import type { UsageSnapshotShape } from '@saasicat/ui-vue';
import { computed } from 'vue';

import { useTenantI18n } from '../tenant-i18n.js';
import { useMayChangeSubscription } from '../may-change-subscription.js';
import type { BadgeTone } from '../ui/badge-tone.js';
import TenantButton from '../ui/TenantButton.vue';
import TenantCardSection from '../ui/TenantCardSection.vue';
import { writeDay } from '../day-as-instant.js';
import { deletionSentence } from '../announced-deletion.js';
import { cancellationLandsAt } from '../subscription-ended.js';
import { useSubscriptionHasEnded } from '../use-subscription-ended.js';
import '../ui/tenant-ui.css';

const i18n = useTenantI18n();
const mayChange = useMayChangeSubscription();

const props = defineProps<{
    usage: UsageSnapshotShape;
    currentPlanName: string;
    /** The name of the plan a change is scheduled to; its key without one. */
    pendingPlanName?: string | null;
    statusTone: BadgeTone;
    statusLabel: string;
    cycleLabel: string;
    currentPriceEur: number | null;
    currentPriceUnit: string;
    /** Whether the subscription is billed again, on the day its period ends. */
    billsAgain: boolean;
    formatCurrency: (value: number) => string;
    /** Handed noon of a day the server named, which it writes in the viewer's zone. */
    formatDate: (value: string | Date) => string;
    /** Whether the tenant's state says this reader can subscribe again (`mayReturn`). */
    mayReturn?: boolean;
    /** What keeps this reader from subscribing again until the operator acts, as a sentence. */
    returnHeldUp?: string | null;
}>();

const emit = defineEmits<{
    (e: 'changePlan'): void;
    (e: 'cancelSubscription'): void;
    (e: 'subscribeAgain'): void;
}>();

/** When the cancellation lands, or null while none was declared. */
const landsAt = computed(() => cancellationLandsAt(props.usage));

/** The deletion day the tenant was told when it confirmed, repeated as it was told. */
const announced = computed(() =>
    deletionSentence(i18n.value.deletionAnnounced, props.usage.announcedDeletion, props.formatDate),
);

/** The days of that moment, read off the same field it is. */
const landsDays = computed(() => props.usage.canceledEffectiveDays ?? props.usage.canceledDays);

/**
 * Whether that date has passed. Not `usage.status`: nothing transitions the
 * column when a cancellation lands, so a subscription that is over still says
 * ACTIVE there. And not a plain computed either — the clock is not a
 * dependency, so a card left open across the moment would keep saying
 * "running" and keep offering a plan change the route refuses.
 */
const hasEnded = useSubscriptionHasEnded(() => props.usage);

/** A scheduled change that keeps the plan and the rhythm moves the version alone. */
const movesOnlyTheVersion = computed(
    () =>
        props.usage.pendingPlan === props.usage.plan &&
        props.usage.pendingBillingCycle === props.usage.billingCycle,
);
</script>
