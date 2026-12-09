<template>
    <TenantDialog
        :model-value="modelValue"
        :title="i18n.bundleReactivateConfirmTitle"
        size="sm"
        @update:model-value="emit('update:modelValue', $event)"
    >
        <p v-if="changedMeanwhile" class="sp-reactivate-bundle__changed" role="alert">
            {{ i18n.subscriptionChangedBeforeConfirming }}
        </p>
        {{ i18n.bundleReactivateConfirmBody }}
        <AddOnCredits
            v-if="booking?.reactivation"
            :change="booking.reactivation"
            :format-currency="formatCurrency"
            :format-date="formatDate"
            :i18n="addOnCreditsI18n"
            class="sp-reactivate-bundle__add-ons"
        />
        <TaxNote
            v-if="booking?.reactivation?.addOnsEnding?.length"
            :view="booking.reactivation"
            :i18n="i18n"
            :format-currency="formatCurrency"
        />
        <ConfirmBlockers
            :blockers="blockers"
            :format-date="formatDate"
            class="sp-reactivate-bundle__blockers"
        />

        <template #footer>
            <TenantButton :disabled="submitting" @click="emit('update:modelValue', false)">
                {{ i18n.bundlePreviewClose }}
            </TenantButton>
            <TenantButton
                variant="solid"
                tone="accent"
                :loading="submitting"
                :disabled="blockers.length > 0"
                @click="confirm"
            >
                {{ i18n.bundleReactivateAction }}
            </TenantButton>
        </template>
    </TenantDialog>
</template>

<script setup lang="ts">
// The question before a cancellation is undone: the booking runs on and is
// billed again, and where it includes, with the plan, every feature of an
// add-on running beside it, that add-on ends once confirmed — said from the
// booking's `reactivation`, as the server worked it out with the list. The tax
// is said beneath the amounts it credits, where it names any. Where the
// contract it renews would be refused for the tax of the subscriber, the
// refusal is said and the confirmation stays shut, whether or not it credits.
import { computed } from 'vue';
import type { SubscriptionBundleShape } from '@saasicat/ui-vue';

import { addOnCreditsOnConfirmingI18n } from '../default-i18n.js';
import AddOnCredits from '../plan/AddOnCredits.vue';
import ConfirmBlockers from '../plan/ConfirmBlockers.vue';
import TaxNote from '../plan/TaxNote.vue';
import { useTenantI18n } from '../tenant-i18n.js';
import TenantButton from '../ui/TenantButton.vue';
import TenantDialog from '../ui/TenantDialog.vue';

const props = defineProps<{
    modelValue: boolean;
    /** The booking whose cancellation is undone; null while none is asked. */
    booking: SubscriptionBundleShape | null;
    /** The undoing is under way. */
    submitting: boolean;
    /**
     * It was refused because the add-ons it ends moved meanwhile, and
     * `booking` is the one read again: said above it.
     */
    changedMeanwhile: boolean;
    formatCurrency: (amount: number) => string;
    formatDate: (iso: string) => string;
}>();

const emit = defineEmits<{
    'update:modelValue': [open: boolean];
    /**
     * Confirmed, with the ids of the add-ons the question said end — none
     * where the server named nothing beside the booking, as one predating it.
     */
    confirm: [addOnsEnding: string[] | undefined];
}>();

const i18n = useTenantI18n();
const addOnCreditsI18n = computed(() => addOnCreditsOnConfirmingI18n(i18n.value));
/** What refuses undoing it; none from a server that states no tax. */
const blockers = computed(() => props.booking?.reactivation?.blockers ?? []);

function confirm(): void {
    const shown = props.booking?.reactivation?.addOnsEnding;
    emit(
        'confirm',
        shown?.map((addOn) => addOn.subscriptionBundleId),
    );
}
</script>

<style scoped>
.sp-reactivate-bundle__changed {
    margin: 0 0 var(--sa-space-4);
    padding: var(--sa-space-4);
    border-radius: var(--sa-radius-badge);
    background: var(--sa-color-warning-surface);
    color: var(--sa-color-warning-fg);
}
.sp-reactivate-bundle__add-ons,
.sp-reactivate-bundle__blockers {
    margin-top: var(--sa-space-3);
}
</style>
