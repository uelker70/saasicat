import type { SubscriptionContractFilter, SubscriptionContractRepository } from '@saasicat/core';

import { contractRunsFrom } from './contract-runs-from.js';

/**
 * Which of `tenantIds` have a contract in force at `at` or one that begins
 * after it. Read in one query of their contracts, and none where no tenant is
 * named. Read inside the caller's RLS bypass where the tenants are several.
 */
export async function tenantsUnderContract(
    contracts: Pick<SubscriptionContractRepository, 'list'>,
    at: Date,
    tenantIds: readonly string[],
): Promise<ReadonlySet<string>> {
    if (tenantIds.length === 0) return new Set();
    const running = await contracts.list(filterOf(at, tenantIds));
    // Held again here, for a store of the application's own that does not
    // know `runningFrom`. One that does not know `tenantIds` lists other
    // tenants' contracts too, which no question here is asked about.
    return new Set(
        running
            .filter((contract) => contractRunsFrom(contract, at))
            .map((contract) => contract.tenantId),
    );
}

/**
 * One tenant by `tenantId`, which every store knows: a store of the
 * application's own that does not know `tenantIds` reads the whole
 * installation's contracts in its place, and a reminder asks of one tenant at
 * every run.
 */
function filterOf(at: Date, tenantIds: readonly string[]): SubscriptionContractFilter {
    const [only] = tenantIds;
    if (tenantIds.length === 1 && only !== undefined) return { runningFrom: at, tenantId: only };
    return { runningFrom: at, tenantIds };
}
