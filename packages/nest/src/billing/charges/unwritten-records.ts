// What a quote lays into an account to see what the derivation makes of it: a
// contract and charges as the store will hold them once they are written,
// under ids no store gives out. Nothing here is written anywhere.

import type {
    CreateSubscriptionContractData,
    NewSubscriberCharge,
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
