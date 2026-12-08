import { computed, ref, type ComputedRef, type Ref } from 'vue';
import { BILLING_ERROR_CODES } from '@saasicat/core';
import type { SubscriptionBundleShape, UseTenantBillingResult } from '@saasicat/ui-vue';

import { refusalOf } from '../refusal-of.js';

// Undoing an add-on's cancellation: a deliberate action, so it is asked first,
// on the booking as the list last answered it — whose `reactivation` says which
// add-ons beside it end. Confirmed, it names those for the server to check;
// where they moved meanwhile, nothing is undone, the list is read again and the
// question stays open on what undoing it does now.

/** What the page around the question is told. */
export interface BundleReactivationReport {
    /** A new question or confirmation starts: earlier outcomes no longer stand. */
    cleared(): void;
    /** Refused for another reason than add-ons that moved; the question is closed. */
    refused(err: unknown): void;
}

export interface BundleReactivation {
    /** The booking asked about, by id; null while no question is open. */
    askedId: Ref<string | null>;
    /** That booking as the list answers it; null where it is gone from the list. */
    asked: ComputedRef<SubscriptionBundleShape | null>;
    /** The booking being reactivated now; null while nothing is under way. */
    reactivatingId: Ref<string | null>;
    /** The last confirmation was refused because the add-ons it ends moved. */
    changedMeanwhile: Ref<boolean>;
    ask(subscriptionBundleId: string): void;
    close(): void;
    confirm(addOnsEnding: string[] | undefined): Promise<void>;
}

export function useBundleReactivation(
    billing: Pick<UseTenantBillingResult, 'reactivateBundle' | 'reload' | 'loadBundles'>,
    booked: Readonly<Ref<SubscriptionBundleShape[]>>,
    report: BundleReactivationReport,
): BundleReactivation {
    const askedId = ref<string | null>(null);
    const reactivatingId = ref<string | null>(null);
    const changedMeanwhile = ref(false);
    const asked = computed(() => booked.value.find((b) => b.id === askedId.value) ?? null);

    function ask(subscriptionBundleId: string): void {
        report.cleared();
        changedMeanwhile.value = false;
        askedId.value = subscriptionBundleId;
    }

    function close(): void {
        if (reactivatingId.value) return; // do not close while the mutation is running
        askedId.value = null;
    }

    async function confirm(addOnsEnding: string[] | undefined): Promise<void> {
        const subscriptionBundleId = askedId.value;
        if (!subscriptionBundleId) return;
        reactivatingId.value = subscriptionBundleId;
        report.cleared();
        try {
            await billing.reactivateBundle(subscriptionBundleId, addOnsEnding);
            askedId.value = null;
            // Re-freeze server-side → reload features/quotas, not just the list.
            await billing.reload();
        } catch (err) {
            if (refusalOf(err)?.code === BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED) {
                changedMeanwhile.value = true;
                await billing.loadBundles();
                return;
            }
            report.refused(err);
            askedId.value = null;
        } finally {
            reactivatingId.value = null;
        }
    }

    return { askedId, asked, reactivatingId, changedMeanwhile, ask, close, confirm };
}
