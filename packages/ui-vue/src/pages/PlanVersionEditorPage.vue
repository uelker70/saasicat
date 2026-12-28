<template>
    <PlanVersionEditor
        v-if="area.plan.value && wizard.editing.value"
        :plan-key="area.plan.value.planKey"
        :editing-id="wizard.editing.value.editingId"
        :initial-form="wizard.editing.value.initialForm"
        :published="published"
        :saving="area.saving.value"
        :available-features="area.availableFeatures.value"
        :available-quotas="area.availableQuotas.value"
        :available-bundles="area.availableBundles.value"
        :feature-registry="area.featureRegistry.value"
        :standing-names="area.standingNames.value"
        :plan-display-name="area.plan.value.label"
        :save-error="area.saveError.value"
        :predecessor-version="predecessor"
        @save="onNext"
        @cancel="leaveWizard"
    />
</template>

<script setup lang="ts">
import { computed } from 'vue';

import { predecessorOf } from '../client/plan-predecessor.js';
import { storedPrice } from '../client/price-input.js';
import PlanVersionEditor from '../features/plan/PlanVersionEditor.vue';
import type { EditorFormPayload } from '../features/plan/plan-area-context.js';
import { usePlanStep } from '../features/plan/plan-step.js';
import type { PredecessorVersion } from '../features/plan/internal/plan-version-editor.types.js';

// Step 2 of the plan-version wizard, as its own route.
//
// It holds no data: the plan, its versions and the catalog come from the plans
// route it is a child of, and the draft it edits lives in the wizard state that
// route provides. That is what lets an operator go forward to the review and
// back again without losing what they typed — nothing has been saved yet at
// either point.
const { router, area, wizard, leaveWizard } = usePlanStep();

/** Whether the version is published already, and only not on sale yet. */
const published = computed(() =>
    area.versions.value.some(
        ({ id, publishedAt }) => id === wizard.editing.value?.editingId && publishedAt !== null,
    ),
);

/** The version this one follows, `null` for a first one. */
const predecessor = computed<PredecessorVersion | null>(() => {
    const form = wizard.editing.value?.initialForm;
    const latest = form ? predecessorOf(area.versions.value, form) : null;
    if (!latest) return null;
    // Projected, not passed whole: the editor checks that a version starts after
    // its predecessor, and handing it a full row would let a later field rename
    // compile while the check silently read `undefined`.
    return {
        version: latest.version,
        features: [...latest.features],
        quotas: { ...latest.quotas },
        monthlyNet: storedPrice(latest.monthlyNet) ?? '',
        yearlyNet: storedPrice(latest.yearlyNet) ?? '',
        validFrom: latest.validFrom,
        validUntil: latest.validUntil,
        endsAt: latest.endsAt ?? null,
    };
});

/** Step 2 → step 3. Carries the FORM forward, not anything the server holds. */
function onNext(payload: EditorFormPayload): void {
    wizard.editing.value = {
        editingId: wizard.editing.value?.editingId ?? null,
        initialForm: { ...payload },
    };
    void router.push(area.routes.value.review);
}
</script>
