// What a quote lays into an account to see what the derivation makes of it: a
// contract and charges as the store will hold them once they are written,
// under ids no store gives out. Nothing here is written anywhere.

import type {
    BillingCycle,
    CreateSubscriptionContractData,
    NewContractLineItemData,
    NewSubscriberCharge,
    PlanDef,
    SubscriberChargeRecord,
} from '@saasicat/core';

import type { ContractCharged } from './charge-entries.js';

const UNWRITTEN = 'unwritten';

/** `entries` as records, those not written yet as a run at `at` writes them. */
export function recordsOf(
    entries: readonly (SubscriberChargeRecord | NewSubscriberCharge)[],
    at: Date,
): SubscriberChargeRecord[] {
    return entries.map((entry, index) =>
        'id' in entry ? entry : { ...entry, id: `${UNWRITTEN}-charge-${index}`, createdAt: at },
    );
}

/** A plan a subscription would move to: the version, and its price per period of the rhythm. */
export interface PlanLineNotYetWritten {
    readonly plan: Pick<PlanDef, 'id' | 'name' | 'quotas' | 'features'>;
    readonly planVersionId: string | null;
    readonly billingCycle: BillingCycle;
    readonly priceNet: number;
    readonly currency: string;
}

/**
 * The plan line of a contract that is not composed, as far as a charge turns
 * on it: a charge is net, so it names no tax.
 */
export function planLineNotYetWritten({
    plan,
    planVersionId,
    billingCycle,
    priceNet,
    currency,
}: PlanLineNotYetWritten): NewContractLineItemData {
    return {
        kind: 'plan',
        sourceKey: plan.id,
        sourceVersionId: planVersionId,
        titleSnapshot: plan.name ?? plan.id,
        descriptionSnapshot: null,
        quantity: 1,
        unit: null,
        priceNet,
        priceGross: priceNet,
        taxRate: 0,
        taxAmount: 0,
        billingCycle: billingCycle === 'YEARLY' ? 'yearly' : 'monthly',
        currency,
        minimumTermUntil: null,
        featuresSnapshot: plan.features,
        quotaEffectsSnapshot: plan.quotas,
        metadata: null,
    };
}

/** What a charge turns on of a contract not written yet. */
export type ContractNotYetWritten = Pick<
    CreateSubscriptionContractData,
    'effectiveFrom' | 'effectiveUntil' | 'lineItems'
>;

/** `data` as the contract it becomes once concluded at `at`, as far as a charge turns on it. */
export function contractAsConcluded(data: ContractNotYetWritten, at: Date): ContractCharged {
    const id = `${UNWRITTEN}-contract`;
    return {
        id,
        status: 'active',
        createdAt: at,
        effectiveFrom: data.effectiveFrom,
        effectiveUntil: data.effectiveUntil ?? null,
        lineItems: data.lineItems.map((line, index) => ({
            ...line,
            id: `${UNWRITTEN}-line-${index}`,
            contractId: id,
            createdAt: at,
        })),
    };
}
