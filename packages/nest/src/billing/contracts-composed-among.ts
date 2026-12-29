// The contracts of a tenant as one being composed reads them. What it names is
// read from them: which of the tenant's discounts are left, whether a code, the
// end of an add-on or a reduction is recorded yet, and what an add-on ran under.

import type { SubscriptionContractRecord, TransactionContext } from '@saasicat/core';

import { contractRunsFrom } from '../subscription-contract/contract-runs-from.js';
import type { SubscriptionContractService } from '../subscription-contract/subscription-contract.service.js';
import { sameInstant } from './charges/charge-entries.js';

/** Where a contract being composed reads those of its tenant. */
export type ContractsAmong = Pick<SubscriptionContractService, 'list' | 'findActiveByTenantId'>;

/**
 * `contracts` as they were before `replaced`, for the contract that takes its
 * place from its own first day: without it and any other in its place before, and
 * with the one it succeeded in force. Read beside it, the new contract would
 * leave out what `replaced` records for the first time — an end, a reduction, a
 * code — and count a discount as used up that was only charged under it; and
 * `replaced`, in force on no day, would be the only one that says so.
 */
export function contractsBefore(
    contracts: ContractsAmong,
    { effectiveFrom: from, effectiveUntil }: SubscriptionContractRecord,
): ContractsAmong {
    const asBefore = (contract: SubscriptionContractRecord): SubscriptionContractRecord[] => {
        if (sameInstant(contract.effectiveFrom, from)) return [];
        const wasSucceeded =
            contract.status === 'superseded' && sameInstant(from, contract.effectiveUntil);
        return [wasSucceeded ? { ...contract, status: 'active', effectiveUntil } : contract];
    };
    const list: ContractsAmong['list'] = async (filter, tx) =>
        (await contracts.list(filter, tx)).flatMap(asBefore);
    return {
        list,
        async findActiveByTenantId(tenantId: string, at = new Date(), tx?: TransactionContext) {
            const inForce = (await list({ tenantId }, tx)).filter(
                (contract) => contract.effectiveFrom <= at && contractRunsFrom(contract, at),
            );
            return inForce.sort((a, b) => +b.effectiveFrom - +a.effectiveFrom)[0] ?? null;
        },
    };
}
