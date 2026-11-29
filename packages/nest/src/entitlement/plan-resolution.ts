// Entitlement plan resolution — pure functions that resolve the effective
// plan under trial / pilot / pending-plan-change.
//
// Consumers configure their strategy via `EntitlementResolutionConfig`:
//   - `pilotEntitlementPlan`: which plan counts during pilot? (e.g. BUSINESS).
//   - `pendingSalesEntitlementPlan`: fallback while waiting for ENTERPRISE sales.
//   - `defaultTrialEntitlementPlan`: fallback when `Subscription.trialEntitlementPlan`
//     is null.
//
// If one of the configured strategies is `undefined`, resolution falls back to
// `subscription.plan` (no override).

import type { PlanId } from '@saasicat/core';

import { arrangementPlanOf } from './arrangement-plan.js';

/** Input shape: only the fields relevant to resolution. */
export interface EntitlementResolutionInput {
    plan: PlanId;
    status: string;
    isPilot?: boolean;
    trialEntitlementPlan?: PlanId | null;
    pendingPlan?: PlanId | null;
    pendingEffectiveAt?: Date | null;
}

/**
 * Consumer-specific override strategy. All fields optional —
 * undefined means: no special handling, falls back to `subscription.plan`.
 */
export interface EntitlementResolutionConfig {
    /** If `isPilot=true`, this plan applies instead of `subscription.plan`. */
    pilotEntitlementPlan?: PlanId;
    /** If `status="PENDING_SALES"`, this plan applies. */
    pendingSalesEntitlementPlan?: PlanId;
    /**
     * Fallback during TRIAL, when `subscription.trialEntitlementPlan` is null.
     * If the subscription sets a `trialEntitlementPlan`, that one wins.
     */
    defaultTrialEntitlementPlan?: PlanId;
    /**
     * What a subscription keeps once its cancellation has taken effect.
     *
     * Undefined — the default — means nothing: no features, no quotas. That is
     * what ending a contract means, and it is the answer an installation should
     * leave in place unless it has decided otherwise.
     *
     * Set it to keep a floor after the end: a read-only tier that lets a former
     * customer export their data, or a free plan they fall back to. The plan is
     * resolved through the catalog like any other, so it needs an active
     * version; bundle bookings and custom limits are NOT added to it, because
     * those belonged to the subscription that ended.
     */
    canceledEntitlementPlan?: PlanId;
}

/**
 * Resolves the effective plan of a subscription for limit aggregation.
 *
 * Order of the override rules (highest first):
 *   1. `isPilot` → `config.pilotEntitlementPlan` (if set).
 *   2. `status === 'TRIAL'` → `subscription.trialEntitlementPlan`
 *      or `config.defaultTrialEntitlementPlan` (if set).
 *   3. `status === 'PENDING_SALES'` → `config.pendingSalesEntitlementPlan`
 *      (if set).
 *   4. `pendingPlan` with `pendingEffectiveAt <= now` → `pendingPlan`.
 *   5. Default → `subscription.plan`.
 *
 * The first three are arrangements, granted while they hold (`SC-SPEC-013`). A
 * trial with no plan named for it grants `subscription.plan`, and a pending
 * plan change waits until it is over.
 *
 * `forContract` asks for the plan a contract frozen at `now` records rather
 * than the one granted at `now`. An arrangement is not part of what was booked,
 * so it is passed over and the rules after it answer — in `TRIAL`,
 * `subscription.plan`, the plan the contract's plan line prices (`SC-SPEC-011`,
 * `SC-SPEC-012`).
 */
export function resolveEntitlementPlan(
    input: EntitlementResolutionInput,
    config: EntitlementResolutionConfig,
    now: Date,
    { forContract = false }: { forContract?: boolean } = {},
): PlanId {
    const arranged = forContract ? null : arrangementPlanOf(input, config);
    if (arranged !== null) return arranged;
    if (input.status === 'TRIAL') return input.plan;
    if (input.pendingPlan && input.pendingEffectiveAt && input.pendingEffectiveAt <= now) {
        return input.pendingPlan;
    }
    return input.plan;
}
