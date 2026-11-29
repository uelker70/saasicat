import type { PlanId } from '@saasicat/core';

import type { EntitlementResolutionConfig, EntitlementResolutionInput } from './plan-resolution.js';

/**
 * The plan an arrangement grants while it holds, instead of the plan booked —
 * or `null` where none does. Three arrangements, highest first: a pilot
 * (`pilotEntitlementPlan`), a trial (the subscription's `trialEntitlementPlan`,
 * else `defaultTrialEntitlementPlan`) and a wait on sales
 * (`pendingSalesEntitlementPlan`). One the installation names no plan for
 * grants none.
 *
 * Each is a grant while it holds, not part of what was booked: its plan is
 * granted over a contract in force until it ends (`SC-SPEC-013`), and a
 * contract written meanwhile records the plan booked (`SC-SPEC-011`,
 * `SC-SPEC-012`).
 */
export function arrangementPlanOf(
    input: EntitlementResolutionInput,
    config: EntitlementResolutionConfig,
): PlanId | null {
    if (input.isPilot && config.pilotEntitlementPlan !== undefined) {
        return config.pilotEntitlementPlan;
    }
    if (input.status === 'TRIAL') {
        return input.trialEntitlementPlan ?? config.defaultTrialEntitlementPlan ?? null;
    }
    if (input.status === 'PENDING_SALES' && config.pendingSalesEntitlementPlan !== undefined) {
        return config.pendingSalesEntitlementPlan;
    }
    return null;
}
