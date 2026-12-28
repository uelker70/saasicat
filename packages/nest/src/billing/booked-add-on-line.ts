// The contract line of a booking, composed by the platform from the version
// booked: what the contract of a checkout offer names an add-on running beside
// it with, and what a contract that begins later is continued with. One
// composer, so the two read the same whichever wrote the line.

import { UnprocessableEntityException } from '@nestjs/common';
import type { BundleVersionRow, SubscriptionBundleRecord } from '@saasicat/core';

import type { PricedContractLineItem } from '../subscription-contract/contract-line-item-money.js';
import { addOnMisfits, misfitRefusal, type PlanInRhythm } from './add-on-fits-plan.js';
import { resolveBundlePriceNet } from './bundle-price.js';
import type { AddOnSwitchContractTerms } from './contract-freeze.tokens.js';

/**
 * The line of `booking`, on `version`, in a contract on `plan`: at the price of
 * the version beside that plan, in the booking's own rhythm. Throws the refusal
 * a booking gets where the add-on cannot run beside the plan, since the
 * contract could not say what it costs.
 */
export function contractLineOfABooking(
    booking: Pick<SubscriptionBundleRecord, 'billingCycle' | 'minimumTermEndsAt'>,
    version: BundleVersionRow,
    plan: PlanInRhythm,
): PricedContractLineItem {
    const billingCycle = booking.billingCycle ?? plan.billingCycle;
    const [misfit] = addOnMisfits(version, plan, billingCycle);
    if (misfit) {
        throw new UnprocessableEntityException(misfitRefusal(misfit, version, plan, billingCycle));
    }
    return {
        kind: 'bundle',
        sourceKey: version.bundleKey,
        // The charge journal finds the booking's line by it.
        sourceVersionId: version.id,
        titleSnapshot: version.label,
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet: resolveBundlePriceNet(version, plan.planKey, billingCycle) ?? 0,
        billingCycle: billingCycle === 'YEARLY' ? 'yearly' : 'monthly',
        minimumTermUntil: booking.minimumTermEndsAt,
        featuresSnapshot: [...version.features],
        quotaEffectsSnapshot: { ...version.quotas },
        metadata: null,
    };
}

/**
 * The add-on line a booking's switch to a newer version moves it onto, marked
 * with the switch: the booking, the version it left and when (`SC-BUN-107`).
 * Every other line stays as it was. Where the early switch of the plan holds the
 * price of the version left, and what it holds moved along (`holdMovesAlong`,
 * `SC-BUN-116`), the mark says so: the rest of the period costs the difference
 * between the prices held.
 */
export function markedForAddOnSwitch(
    line: PricedContractLineItem,
    addOnSwitch: AddOnSwitchContractTerms['addOnSwitch'] | undefined,
    holdMovesAlong = false,
): PricedContractLineItem {
    if (!addOnSwitch || line.kind !== 'bundle') return line;
    if (line.sourceVersionId !== addOnSwitch.bundleVersionId) return line;
    return {
        ...line,
        metadata: {
            ...line.metadata,
            addOnSwitch: {
                subscriptionBundleId: addOnSwitch.subscriptionBundleId,
                fromBundleVersionId: addOnSwitch.fromBundleVersionId,
                effectiveAt: addOnSwitch.effectiveAt.toISOString(),
                ...(holdMovesAlong && { holdMovesAlong }),
            },
        },
    };
}

/**
 * The add-on line a retirement moved a booking onto, marked with it: the line
 * the journal waits for to price the booking's periods from the retirement's
 * date. Without one, the line as it was.
 */
export function markedAsMovedBy(
    line: PricedContractLineItem,
    retirementId: string | undefined,
): PricedContractLineItem {
    return retirementId === undefined
        ? line
        : { ...line, metadata: { ...line.metadata, retirementId } };
}
