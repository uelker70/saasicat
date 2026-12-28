// Binding a subscription from the version a retirement retires onto its
// replacement: the move at the date, and the switch before it. One write for
// both, so they claim the row the same way.

import type {
    ImmediatePlanChangeInput,
    SubscriptionUsageRecord,
    TenantSubscriptionWritePort,
    TransactionContext,
    VersionRetiredNotice,
} from '@saasicat/core';

type Subscription = Pick<SubscriptionUsageRecord, 'billingCycle' | 'canceledAt'>;
type Retirement = Pick<VersionRetiredNotice, 'subscriptionId' | 'retired' | 'replacement'>;

/**
 * Binds the subscription from the version retired onto the replacement,
 * keeping its period and its term. Claimed only while it is still bound to the
 * version retired with the cancellation as read, and binding the replacement
 * or nothing: one that no longer takes bookings is not bound.
 * `keepsPendingChange` keeps a change the subscriber scheduled; `timeZone` is
 * the installation's (`ImmediatePlanChangeInput.timeZone`). Written on `tx`, the
 * lock's, beside the add-ons it ends and its contract.
 */
export function bindReplacement(
    writes: TenantSubscriptionWritePort,
    tenantId: string,
    sub: Subscription,
    notice: Retirement,
    timeZone: string,
    keepsPendingChange: boolean,
    tx: TransactionContext,
): Promise<{ claimed: boolean }> {
    const input: ImmediatePlanChangeInput = {
        planId: notice.replacement.planKey,
        cycle: sub.billingCycle,
        // The period and the term stay as they are: no window opens.
        periodStart: null,
        periodEnd: null,
        periodsCountFrom: null,
        minimumTermUntil: null,
        timeZone,
        nextStatus: null,
        expectedCanceledAt: sub.canceledAt ?? null,
        expectedPlanVersionId: notice.retired.planVersionId,
        keepsBoundVersion: false,
        quotedPlanVersionId: notice.replacement.planVersionId,
        quotedVersionOnly: true,
    };
    return writes.changePlanImmediate(
        tenantId,
        keepsPendingChange ? { ...input, keepsPendingChange } : input,
        tx,
    );
}
