import type { SubscriptionContractRecord } from '@saasicat/core';

import type { SubscriptionBundleSnapshot } from './entitlement.types.js';

/**
 * The add-ons `contract` records, each as its line froze it: the features and
 * quotas agreed, not its version's as the catalogue reads them today
 * (`SC-ENTL-026`). Asked where a trial, a pilot or a wait on sales takes the
 * place of the contract's plan — the plan it grants replaces the plan line, and
 * nothing else the contract records.
 *
 * A line the snapshot leaves out (`leftOutBundleVersionIds`) is not among them:
 * its cancellation is declared, and its booking grants it until its date. Nor is
 * a line that names no version, which no booking could be told apart from, so
 * its booking is counted once, as it reads.
 */
export function addOnsTheContractRecords(
    contract: Pick<SubscriptionContractRecord, 'lineItems' | 'entitlementSnapshot'>,
): SubscriptionBundleSnapshot[] {
    const leftOut = new Set(contract.entitlementSnapshot?.leftOutBundleVersionIds ?? []);
    const recorded: SubscriptionBundleSnapshot[] = [];
    for (const line of contract.lineItems) {
        if (line.kind !== 'bundle' || !line.sourceVersionId || leftOut.has(line.sourceVersionId)) {
            continue;
        }
        recorded.push({
            bundleKey: line.sourceKey,
            bundleVersionId: line.sourceVersionId,
            features: [...line.featuresSnapshot],
            quotas: { ...line.quotaEffectsSnapshot },
            // Granted while the contract is in force, as its snapshot is.
            canceledEffectiveAt: null,
        });
    }
    return recorded;
}
