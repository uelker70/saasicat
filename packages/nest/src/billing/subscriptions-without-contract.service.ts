// Which subscriptions are used without anybody charging for them: to be paid
// for, and under no contract. What a subscription costs stands in its contract alone,
// so one without is charged nothing, and nothing else says so (`SC-ADM-073`).

import { Inject, Injectable } from '@nestjs/common';
import type { SubscriptionContractRepository, SubscriptionUsagePort } from '@saasicat/core';

import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import { tenantsUnderContract } from '../subscription-contract/tenants-under-contract.js';
import { needsAContract } from './needs-a-contract.js';
import { SUBSCRIPTION_USAGE_PORT_TOKEN } from './tenant-billing.tokens.js';

@Injectable()
export class SubscriptionsWithoutContractService {
    constructor(
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: Pick<SubscriptionContractRepository, 'list'>,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        private readonly subscriptions: Pick<SubscriptionUsagePort, 'listForTenants'>,
    ) {}

    /**
     * Whether the installation can answer: its `SubscriptionUsagePort` reads
     * the subscriptions of several tenants in one go. The manifest announces
     * the question only then.
     */
    get available(): boolean {
        return typeof this.subscriptions.listForTenants === 'function';
    }

    /**
     * Those of `tenantIds` whose subscription has to be paid for at `now` and has
     * neither a contract in force then nor one that begins later, each once.
     * One query of the contracts and, where a tenant is left, one of the
     * subscriptions; none where no tenant is named. Asked inside the caller's
     * RLS bypass: the tenants of a list are not the caller's own.
     */
    async among(tenantIds: readonly string[], now: Date = new Date()): Promise<string[]> {
        if (!this.subscriptions.listForTenants) {
            throw new Error(
                'The SubscriptionUsagePort has no `listForTenants`: the platform cannot read which ' +
                    'subscriptions run without a contract. Implement it, or use a shipped adapter.',
            );
        }
        const asked = [...new Set(tenantIds)];
        const underContract = await tenantsUnderContract(this.contracts, now, asked);
        const left = asked.filter((tenantId) => !underContract.has(tenantId));
        if (left.length === 0) return [];
        const uncharged = new Set(
            (await this.subscriptions.listForTenants(left))
                .filter(({ subscription }) => needsAContract(subscription, now))
                .map(({ tenantId }) => tenantId),
        );
        return left.filter((tenantId) => uncharged.has(tenantId));
    }
}
