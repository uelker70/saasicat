import type { BundleVersionRow, SubscriptionBundleRecord } from '@saasicat/core';

import type { SubscriptionBundleSnapshot } from './entitlement.types.js';

/**
 * A booking as the limits count it while it runs on `version`: the features
 * and quotas of that version, until the booking's own last day. `booking`
 * names the version it runs on — the one it is on now, or the one it runs on
 * at a later moment asked about.
 */
export function bookedAddOn(
    booking: Pick<SubscriptionBundleRecord, 'bundleVersionId' | 'canceledEffectiveAt'>,
    version: Pick<BundleVersionRow, 'bundleKey' | 'features' | 'quotas'>,
): SubscriptionBundleSnapshot {
    return {
        bundleKey: version.bundleKey,
        bundleVersionId: booking.bundleVersionId,
        features: version.features,
        quotas: version.quotas,
        canceledEffectiveAt: booking.canceledEffectiveAt,
    };
}
