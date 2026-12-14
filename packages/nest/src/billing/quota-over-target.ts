import { BILLING_ERROR_CODES } from '@saasicat/core';

import type { PlanChangePreviewIssue } from './plan-change-preview.service.js';

/**
 * One quota as a change would leave it: what is used today, and what the
 * tenant is then allowed. That is the target's own number only where nothing
 * runs beside it: add-ons and special limits are the caller's to count in.
 */
export interface QuotaAgainstTarget {
    quotaKey: string;
    used: number;
    targetMax: number;
}

/** Whether what a change leaves has no room for what is used today; `-1` is unlimited. */
export function exceedsTarget(used: number, targetMax: number): boolean {
    return targetMax !== -1 && used > targetMax;
}

/**
 * The refusals for quotas whose usage today would not fit once the change to
 * `planName` — another plan, or a newer version of it — has taken effect. Each
 * sentence names its values, and the values travel beside it for a catalogue
 * to rebuild it. The limit named is what the tenant then has, which the plan
 * alone may not say, so the sentence does not call it the plan's.
 */
export function quotaOverTargetBlockers(
    quotas: readonly QuotaAgainstTarget[],
    planName: string,
): PlanChangePreviewIssue[] {
    const blockers: PlanChangePreviewIssue[] = [];
    for (const { quotaKey, used, targetMax } of quotas) {
        if (!exceedsTarget(used, targetMax)) continue;
        const usedDisplay = isFloatQuota(quotaKey) ? used.toFixed(1) : used.toString();
        blockers.push({
            code: BILLING_ERROR_CODES.QUOTA_OVER_TARGET,
            message: `Current usage ${usedDisplay} exceeds the limit of ${targetMax} (${quotaKey}) you would have on the ${planName} plan. Please reduce usage first.`,
            params: { used: usedDisplay, targetMax, quotaKey, planName },
        });
    }
    return blockers;
}

function isFloatQuota(key: string): boolean {
    // Storage values are GB floats; all others are integer counts.
    return key.toLowerCase().includes('storage');
}
