import type { DynamicModule } from '@nestjs/common';

import { SubscriptionsWithoutContractModule } from '../../billing/subscriptions-without-contract.module.js';

import { adminResourceGuards } from './admin-resources.js';
import { optionsOf, type CompositionContext } from './context.js';

/**
 * The operator's question which subscriptions run without a contract: where
 * the administration shows tenants and the platform writes contracts. Whether
 * the manifest announces it, the service says itself once its stores exist
 * (`SubscriptionsWithoutContractService.available`).
 *
 * Runs after `composeTenantBilling` and imports the module it built rather
 * than building its own: the contracts and the subscriptions are its.
 */
export function composeSubscriptionsWithoutContract(ctx: CompositionContext): DynamicModule[] {
    const { tenantBillingModule } = ctx.shared;
    const writesContracts = Boolean(optionsOf(ctx.options.tenantBilling).contractFreeze);
    if (!ctx.options.adminResources || !writesContracts || !tenantBillingModule) return [];
    return [
        SubscriptionsWithoutContractModule.forRoot({
            guards: adminResourceGuards(ctx.options),
            imports: [
                tenantBillingModule,
                ...(optionsOf(ctx.options.adminResources).imports ?? ctx.options.imports ?? []),
            ],
        }),
    ];
}
