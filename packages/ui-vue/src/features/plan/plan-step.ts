// What the two steps of the plan wizard share: the plans page they belong to,
// the draft they are about, and the way out.

import { useRouter, type Router } from 'vue-router';

import { usePlanArea, type PlanAreaContext } from './plan-area-context.js';
import { usePlanWizard, type PlanWizardState } from '../../vue/plan-wizard.js';

export interface PlanStep {
    router: Router;
    area: PlanAreaContext;
    wizard: PlanWizardState;
    /** Forgets the draft and returns to the list, unless another plan's was opened since. */
    leaveWizard: () => void;
}

/**
 * Enters a step of the wizard, or the list where there is no draft to show.
 *
 * The draft is kept nowhere but on the plans page, so an address opened
 * directly, a reload, or the browser's way back after a save arrives without
 * one. The browser's way forward arrives with one whose plan the operator has
 * left since: shown under the plan selected now, it would be saved there.
 *
 * Asked once, on the way in: `leaveWizard` empties the wizard while the step is
 * still on screen and navigates itself.
 */
export function usePlanStep(): PlanStep {
    const router = useRouter();
    const area = usePlanArea();
    const wizard = usePlanWizard();

    const planKey = wizard.planKey.value;
    const hasDraftOfThePlan = wizard.editing.value !== null && planKey === area.plan.value?.planKey;
    if (!hasDraftOfThePlan) void router.replace(area.routes.value.list);

    return {
        router,
        area,
        wizard,
        leaveWizard: () => {
            if (wizard.planKey.value !== planKey) return;
            wizard.reset();
            void router.push(area.routes.value.list);
        },
    };
}
