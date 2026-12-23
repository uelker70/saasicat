import {
    type CanActivate,
    Controller,
    type DynamicModule,
    type ForwardReference,
    Get,
    Inject,
    Module,
    Query,
    type Type,
} from '@nestjs/common';
import type { RlsBypassPort } from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../admin/admin.tokens.js';
import { ListedTenantsQueryDto, tenantsNamedIn } from '../admin/listed-tenants.query.js';
import { UseRouteGuards } from '../admin/use-route-guards.decorator.js';
import { AllowDuringMaintenance } from '../maintenance/allow-during-maintenance.js';
import { SubscriptionsWithoutContractService } from './subscriptions-without-contract.service.js';

export interface SubscriptionsWithoutContractModuleOptions {
    /** The same chain the tenant routes of the administration run behind. */
    guards: Array<Type<CanActivate>>;
    /**
     * Must bring `SubscriptionsWithoutContractService` into scope — the module
     * that already provides it, passed as the very object the application
     * imports. The `RlsBypassPort` has to be visible too; `SaaSiCatModule`
     * provides it globally.
     */
    imports: Array<Type<unknown> | DynamicModule | Promise<DynamicModule> | ForwardReference>;
}

function buildSubscriptionsWithoutContractController(guards: Array<Type<CanActivate>>): Type {
    @Controller('admin')
    @AllowDuringMaintenance()
    @UseRouteGuards(...guards)
    class GeneratedSubscriptionsWithoutContractController {
        constructor(
            @Inject(SubscriptionsWithoutContractService)
            private readonly subscriptions: SubscriptionsWithoutContractService,
            // Required: without it the reads would run in the request's
            // row-level scope, and a contract a policy hides would read as
            // none, so every tenant of the list would seem to have none.
            @Inject(RLS_BYPASS_PORT_TOKEN)
            private readonly rlsBypass: RlsBypassPort,
        ) {}

        /** Which tenants of the list use a paid subscription under no contract (`SC-ADM-072`). */
        @Get('subscriptions/without-contract')
        withoutContract(@Query() query: ListedTenantsQueryDto): Promise<{ tenantIds: string[] }> {
            return this.rlsBypass.runWithBypass(async () => ({
                tenantIds: await this.subscriptions.among(tenantsNamedIn(query)),
            }));
        }
    }

    return GeneratedSubscriptionsWithoutContractController;
}

/**
 * The operator's question which subscriptions of a list run without a
 * contract. Mounted where the platform shows tenants and writes contracts:
 * without them nothing of the platform charges a subscription.
 */
@Module({})
export class SubscriptionsWithoutContractModule {
    static forRoot(options: SubscriptionsWithoutContractModuleOptions): DynamicModule {
        return {
            module: SubscriptionsWithoutContractModule,
            imports: options.imports,
            controllers: [buildSubscriptionsWithoutContractController(options.guards)],
        };
    }
}
