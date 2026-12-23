// What a promotion comes off, as its contract and the account both read it.

import type { ContractLineItemRecord } from '@saasicat/core';

import { isRecord } from './charges/charge-entries.js';

/**
 * The add-on a promotion was resolved for, by its key; null for one on the
 * plan. `lines` are those of the contract that repeats it first, and then those
 * of every other contract of the tenant: an add-on that went before that
 * contract was written is named only by one it took the place of.
 */
export function addOnOfPromotion(
    snapshot: unknown,
    lines: readonly Pick<ContractLineItemRecord, 'kind' | 'sourceKey'>[],
): string | null {
    const appliesTo = isRecord(snapshot) ? snapshot.appliesTo : null;
    if (!Array.isArray(appliesTo)) return null;
    const named = lines.find(
        ({ kind, sourceKey }) => kind !== 'discount' && appliesTo.includes(sourceKey),
    );
    return named?.kind === 'bundle' ? named.sourceKey : null;
}

/**
 * The key of the discount line for the promotion `promotionId` on the add-on
 * `bundleKey`. It names both: one promotion may be on several add-ons, and the
 * account reads each key of an agreement once (`discountsWhereAgreed`).
 */
export function addOnDiscountKeyOf(promotionId: string, bundleKey: string): string {
    return `${promotionId}:${bundleKey}`;
}
