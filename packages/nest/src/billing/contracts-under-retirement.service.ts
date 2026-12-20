// Whom a retirement may tell of a price: a subscription under a contract. One
// that runs without agreed to no price. Told "your plan costs 52 from 1
// January" it would be told of an agreement it never made, and moved it would
// get one nobody concluded (`SC-SUB-055`; what the moves ask at their date is
// `wouldWriteAFirstContract`).
//
// Asked only where the platform writes contracts. An installation without them
// moves its subscriptions and writes nothing to charge.

import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    SubscriptionContractFilter,
    SubscriptionContractRepository,
    SubscriptionUsageRecord,
} from '@saasicat/core';

import { contractRunsFrom } from '../subscription-contract/contract-runs-from.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import { CONTRACT_FREEZE_PORT_TOKEN, type ContractFreezePort } from './contract-freeze.tokens.js';

/** Whether the subscription of a tenant runs under no contract a retirement could move. */
export type RunsWithoutContract = (
    tenantId: string,
    subscription: Pick<SubscriptionUsageRecord, 'status'>,
) => boolean;

@Injectable()
export class ContractsUnderRetirementService {
    constructor(
        @Optional()
        @Inject(CONTRACT_FREEZE_PORT_TOKEN)
        private readonly contractFreeze: Pick<
            ContractFreezePort,
            'hasContractInForce'
        > | null = null,
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: Pick<SubscriptionContractRepository, 'list'> | null = null,
    ) {}

    /**
     * Which subscriptions of `tenantIds` have no contract in force at `at` and
     * none that begins later, and are not in their trial, whose contract is
     * written when it converts; asked of those tenants only. Read in one query
     * of their contracts, and none where no tenant is named.
     */
    async runningWithoutOne(at: Date, tenantIds: readonly string[]): Promise<RunsWithoutContract> {
        if (!this.contractFreeze || !this.contracts) return () => false;
        const running =
            tenantIds.length === 0 ? [] : await this.contracts.list(filterOf(at, tenantIds));
        // Held again here, for a store of the application's own that does not
        // know `runningFrom`. One that does not know `tenantIds` lists other
        // tenants' contracts too, which no question here is asked about.
        const under = new Set(
            running
                .filter((contract) => contractRunsFrom(contract, at))
                .map((contract) => contract.tenantId),
        );
        return (tenant, subscription) => subscription.status !== 'TRIAL' && !under.has(tenant);
    }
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
