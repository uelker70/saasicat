// EntitlementModule — DI wrapper around EntitlementService.
//
// Consumers register their adapter implementations via
// `EntitlementModule.forRoot({...})` or as custom providers directly in the
// AppModule.

import {
    type DynamicModule,
    type ForwardReference,
    Module,
    type Provider,
    type Type,
} from '@nestjs/common';
import type {
    BundleRepository,
    FeatureWithdrawalRepository,
    PlanVersionRepository,
    SubscriptionBundleRepository,
    SubscriptionContractRepository,
    SubscriptionRepository,
    TransactionRunner,
} from '@saasicat/core';
import { asProvider, type ProviderSpec } from '../core/di.js';
import { EntitlementService } from './entitlement.service.js';
import { ENTITLEMENT_SERVICE_TOKEN } from './entitlement.tokens.js';
import type { EntitlementResolutionConfig } from './plan-resolution.js';
import { BUNDLE_REPOSITORY_TOKEN } from '../catalog/catalog.tokens.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from '../billing/subscription-bundles.tokens.js';
import { FEATURE_WITHDRAWAL_REPOSITORY_TOKEN } from '../billing/tenant-billing.tokens.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import {
    ENTITLEMENT_RESOLUTION_CONFIG_TOKEN,
    PLAN_VERSION_REPOSITORY_TOKEN,
    SUBSCRIPTION_REPOSITORY_TOKEN,
    TRANSACTION_RUNNER_TOKEN,
} from './entitlement.tokens.js';

export interface EntitlementModuleOptions {
    /** Consumer implementation of the `SubscriptionRepository` interface. */
    subscriptionRepository: ProviderSpec<SubscriptionRepository>;
    /** Consumer implementation of the `PlanVersionRepository` interface. */
    planVersionRepository: ProviderSpec<PlanVersionRepository>;
    /** Consumer implementation of the `TransactionRunner` interface. */
    transactionRunner: ProviderSpec<TransactionRunner>;
    /** Optional consumer resolution strategy (Pilot/Trial/Pending). */
    resolutionConfig?: EntitlementResolutionConfig;
    /** Optional V3 contract adapter. If set, the service reads contracts first. */
    subscriptionContractRepository?: ProviderSpec<SubscriptionContractRepository>;
    /**
     * Optional (P11.7.3/#61) — BOTH together enable the aggregation of
     * independently booked catalog bundles (`subscription_bundles`) in
     * `computeLimits`. Without them, only the plan counts — bundles
     * booked mid-cycle would then NOT be in the entitlements (and a contract
     * re-freeze would not freeze them in).
     */
    subscriptionBundleRepository?: ProviderSpec<SubscriptionBundleRepository>;
    /** See `subscriptionBundleRepository` — resolves BundleVersion features/quotas. */
    bundleRepository?: ProviderSpec<BundleRepository>;
    /**
     * Optional — where features withdrawn for a reason outside the platform
     * are kept. With it, a feature withdrawn at the moment of asking is granted
     * to nobody, whatever grants it; without it, nothing is withdrawn.
     */
    featureWithdrawals?: ProviderSpec<FeatureWithdrawalRepository>;
    /**
     * Modules required by repository factory `inject` tokens — and, under
     * row-level security where nothing provides it globally, the one that
     * provides `RlsBypassPort`, such as the application's
     * `AdminModule.forRoot(...)`. `SaaSiCatModule` provides it.
     */
    imports?: Array<Type<unknown> | DynamicModule | Promise<DynamicModule> | ForwardReference>;
    /** Register the module globally — default `false`. */
    global?: boolean;
}

@Module({})
export class EntitlementModule {
    static forRoot(options: EntitlementModuleOptions): DynamicModule {
        const providers: Provider[] = [
            asProvider(SUBSCRIPTION_REPOSITORY_TOKEN, options.subscriptionRepository),
            asProvider(PLAN_VERSION_REPOSITORY_TOKEN, options.planVersionRepository),
            asProvider(TRANSACTION_RUNNER_TOKEN, options.transactionRunner),
            EntitlementService,
            // Cross-bundle-stable alias so consumers in other subpath bundles
            // (billing/TenantBillingModule) can inject the same instance.
            { provide: ENTITLEMENT_SERVICE_TOKEN, useExisting: EntitlementService },
        ];
        if (options.resolutionConfig) {
            providers.push({
                provide: ENTITLEMENT_RESOLUTION_CONFIG_TOKEN,
                useValue: options.resolutionConfig,
            });
        }
        if (options.subscriptionContractRepository) {
            providers.push(
                asProvider(
                    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
                    options.subscriptionContractRepository,
                ),
            );
        }
        if (options.subscriptionBundleRepository) {
            providers.push(
                asProvider(
                    SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN,
                    options.subscriptionBundleRepository,
                ),
            );
        }
        if (options.bundleRepository) {
            providers.push(asProvider(BUNDLE_REPOSITORY_TOKEN, options.bundleRepository));
        }
        if (options.featureWithdrawals) {
            providers.push(
                asProvider(FEATURE_WITHDRAWAL_REPOSITORY_TOKEN, options.featureWithdrawals),
            );
        }

        return {
            module: EntitlementModule,
            global: options.global ?? false,
            imports: options.imports ?? [],
            providers,
            // The runner and the subscriptions go out with the service: an add-on
            // booking takes the same row lock `enforceLimit` takes, on the same
            // runner (`BookingLock`), so an installation binds neither twice.
            exports: [
                EntitlementService,
                ENTITLEMENT_SERVICE_TOKEN,
                SUBSCRIPTION_REPOSITORY_TOKEN,
                TRANSACTION_RUNNER_TOKEN,
            ],
        };
    }
}
