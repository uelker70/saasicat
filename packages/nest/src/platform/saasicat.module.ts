// SaaSiCatModule — the assembler.
//
// The base path bundles PlanCatalog, Discovery, Admin and AdminManifest; the
// standard options add Entitlement, Catalog, PublicCatalog, TenantBilling,
// SubscriptionBundles, Setup, AdminStats, CheckoutOffer and
// SubscriptionContract, without the consumer writing a forwarding module for
// each.
//
// Goal: consumer code describes product-specific choices while a persistence
// bundle supplies standard repositories. Individual modules remain available
// as the escape hatch — whoever needs more control (multiple manifest
// controllers, differing guards per endpoint, custom catalog adapters) keeps
// using them directly. This is a convenience, not a requirement.
//
// What this file does NOT contain, and where it went:
//
//   compose/          one file per feature — what it mounts, and from which
//                     options and persistence slice. Ordered in
//                     `compose/index.ts`, because tenant billing resolves what
//                     the bundles read.
//   validation/       the fifteen configuration rules, as data, reported all
//                     at once instead of one throw per boot.
//   module-options.ts the option types, so the rules can be stated over them
//                     without importing this file.
//
// The `forRoot` below is what is left once those are elsewhere: normalise the
// adapters, check the configuration, assemble.

import { type DynamicModule, Logger, Module, type Provider } from '@nestjs/common';
import type {
    AuditPort,
    MfaPort,
    PlanCatalog,
    PlanCatalogSettings,
    RlsBypassPort,
    SecretSealer,
} from '@saasicat/core';

import { type ProviderSpec } from '../core/di.js';
import { AdminManifestService } from '../admin/admin-manifest.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../billing/plan-catalog.module.js';
import { retirementTermsConfirmed } from '../billing/version-retirement.service.js';
import { FeatureWithdrawalService } from '../billing/feature-withdrawal.service.js';
import { SubscriptionsWithoutContractService } from '../billing/subscriptions-without-contract.service.js';
import { TAX_TREATMENTS_TOKEN } from '../tax/tax.tokens.js';
import type { TaxTreatments } from '../tax/tax-treatments.js';
import { DiscoveryModule as NestDiscoveryModule } from '@nestjs/core';

import {
    ENFORCEMENT_CHAIN_STATE_TOKEN,
    EnforcementChainCheck,
    type EnforcementChainState,
} from './enforcement-chain.check.js';
import { IssuerIdentityCheck, IssuerIdentityInspector } from './issuer-identity.check.js';

export * from './module-options.js';
import { assertConfiguration } from './validation/validate.js';
import {
    composeFeatures,
    type CompositionContext,
    maintenanceGuardProviders,
} from './compose/index.js';
import {
    composeBaseModules,
    composePlanCatalog,
    resolveAppInfo,
    resolveCatalog,
} from './compose/base.js';
import { composeModuleExports } from './compose/module-exports.js';
import { composeRequestUser } from './compose/request-user.js';
import { servesSubscriberAccounts } from './compose/subscriber-account.js';
import {
    servesContractConfirmations,
    servesInvoiceDocuments,
    servesInvoicePaymentLinks,
    servesInvoiceWriteOffs,
} from './compose/invoice-documents.js';
import { servesSubscriberCredits } from './compose/subscriber-credits.js';
import { servesSubscriberAdmin } from './compose/subscriber-admin.js';
import { servesSubscriberJoins } from './compose/subscriber-join.js';
import { servesTenantDeletions } from './compose/tenant-deletions.js';
import {
    servesBundleVersionRetirements,
    servesVersionRetirements,
} from './compose/version-retirement.js';
import { composeTenantManifest } from './compose/tenant-manifest.js';
import { composeEnforcementRuntime, resolvePlanResolution } from './compose/enforcement-runtime.js';
import {
    STANDARD_MANIFEST_REGISTRATION_TOKEN,
    buildStandardManifestContribution,
} from './compose/manifest.js';
import type { SaaSiCatAdapters, SaaSiCatModuleOptions } from './module-options.js';

/**
 * Boot-time diagnostics for configurations that leave enforcement inert.
 *
 * These conditions do not break anything visibly — they make `@RequireFeature`
 * and `@EnforceQuota` stop blocking, so annotated routes serve everyone and
 * every quota reads as unlimited. Without a log line the first signal is a
 * customer using a feature they never bought.
 */
const PLATFORM_LOGGER = new Logger('SaaSiCat');

function enforcementChainState(state: EnforcementChainState): Provider {
    return { provide: ENFORCEMENT_CHAIN_STATE_TOKEN, useValue: state };
}

/**
 * Bundles the complete standard SaaSiCat backend stack into a single
 * `forRoot({...})` call. Reduces AppModule boilerplate and eliminates the
 * ordering trap.
 *
 * Quickstart path (Prisma + PostgreSQL on the canonical schema):
 *
 * ```ts
 * SaaSiCatModule.forRoot({
 *     planCatalog: loadPlanCatalogFromFile({ path: 'config/saas.yaml' }),
 *     controller: { guards: [JwtAuthGuard] },
 *     imports: [AuthModule],
 *     persistence: prismaPersistence({ client: PrismaService }), // @saasicat/adapter-prisma
 *     adapters: { secretSealer: aesGcmSecretSealer(process.env.SECRET_SEALER_KEY) },
 * })
 * ```
 *
 * Individual `adapters` entries stay supported (custom schema / other ORM)
 * and override bundle slices field by field.
 */
@Module({})
export class SaaSiCatModule {
    static forRoot(options: SaaSiCatModuleOptions): DynamicModule {
        const explicit = options.adapters ?? ({} as SaaSiCatAdapters);
        const persistence = options.persistence;
        const catalogConfig = options.catalog || null;
        const tenantBillingConfig = options.tenantBilling || null;
        const subscriptionBundlesConfig = options.subscriptionBundles || null;
        const adminResourcesConfig = options.adminResources || null;
        const promoCodesConfig = options.promoCodes || null;
        const requiresFullEntitlement = Boolean(
            options.entitlement || tenantBillingConfig || subscriptionBundlesConfig,
        );
        // Explicit adapter entries override the bundle slices.
        const adapters: SaaSiCatAdapters = {
            mfa: explicit.mfa ?? persistence?.core.mfa,
            secretSealer: explicit.secretSealer,
            audit: explicit.audit ?? persistence?.core.audit,
            auditQuery: explicit.auditQuery ?? persistence?.core.auditQuery,
            rlsBypass: explicit.rlsBypass ?? persistence?.core.rlsBypass,
            appliedSettings: explicit.appliedSettings ?? persistence?.core.appliedSettings,
            termsArchive: explicit.termsArchive ?? persistence?.core.termsArchive,
            email: explicit.email,
            planCatalogReadSink: explicit.planCatalogReadSink ?? persistence?.planCatalogReadSink,
            planResolver: explicit.planResolver,
            subscriptionRepository:
                explicit.subscriptionRepository ?? persistence?.entitlement?.subscriptionRepository,
            planVersionRepository:
                explicit.planVersionRepository ?? persistence?.entitlement?.planVersionRepository,
            transactionRunner: explicit.transactionRunner ?? persistence?.core.transactionRunner,
        };

        // Every rule at once, rather than one throw per boot.
        //
        // The rules themselves are in `validation/rules.ts` — as data, so an
        // integrator gets the complete list of what is missing instead of
        // discovering it one restart at a time, and so each one can carry the
        // link to its own documentation.
        //
        // The catalogue the rules read and the composition runs on is resolved
        // first: the object given, or the file `dbCatalog` names — loaded here,
        // so that on the database path the settings come from the file by
        // construction rather than by whatever the consumer forwarded. A file
        // that does not load is a finding rather than a throw, so it lands in
        // the same list as everything else that is wrong.
        const { catalog, failure: catalogFailure } = resolveCatalog(options);
        assertConfiguration({ options, adapters, catalog, catalogFailure });
        const requestUser = composeRequestUser(options);

        // Non-null after the check above — AdminModule requires them.
        const mfaPort = adapters.mfa as ProviderSpec<MfaPort>;
        const secretSealer = adapters.secretSealer as ProviderSpec<SecretSealer>;
        const auditPort = adapters.audit as ProviderSpec<AuditPort>;
        const rlsBypassPort = adapters.rlsBypass as ProviderSpec<RlsBypassPort>;
        // And so is this: `catalog.identity-or-sink`,
        // `catalog.db-catalog-names-the-file` and `catalog.db-catalog-file-loads`
        // together refuse a configuration that reaches here without a catalogue
        // to run on.
        const running = catalog as PlanCatalog;

        const appInfo = resolveAppInfo(options, running);
        const imports: NonNullable<DynamicModule['imports']> = [
            // Make injected client/auth providers visible to the high-level
            // module's own quota providers and automatic plan resolver too.
            ...(options.imports ?? []),
            composePlanCatalog(options, running, adapters.planCatalogReadSink),
            ...composeBaseModules(options, running, appInfo, {
                mfaPort,
                secretSealer,
                auditPort,
                rlsBypassPort,
                appliedSettingsPort: adapters.appliedSettings,
                emailPort: adapters.email,
                termsArchivePort: adapters.termsArchive,
            }),
        ];

        // Every enabled feature, in composer order.
        //
        // What used to be twelve `if (config) imports.push(XModule.forRoot(…))`
        // blocks is one file per feature under `compose/`. The order is not
        // incidental: tenant billing resolves the auth guards and the usage
        // port that the bundles read, and `compose/index.ts` says so.
        const composition: CompositionContext = {
            options,
            catalog: running,
            adapters,
            persistence,
            appInfo,
            requiresFullEntitlement,
            shared: { quotaProvidersHostedByTenantBilling: false },
        };
        imports.push(...composeFeatures(composition));

        // ------------------------------------------------------------------
        // Lightweight static-entitlement stack: auto-wire FeatureGuard +
        // EnforceQuotaInterceptor so that `@RequireFeature` and
        // `@EnforceQuota` take effect right after the mega-module import.
        // Condition: PlanResolver or defaultPlanId.
        // ------------------------------------------------------------------
        // The maintenance lock first: global guards run in the order they are
        // registered, and a request refused for maintenance must not have its
        // entitlements read before it is refused (`compose/maintenance.ts`).
        const lightweightProviders: Provider[] = [...maintenanceGuardProviders(composition)];
        const lightweightExports: NonNullable<DynamicModule['exports']> = [];
        // Exported from this global module, so every module the platform
        // composes reads the same user behind a request.
        lightweightProviders.push(...requestUser);
        lightweightExports.push(...requestUser);
        if (options.autoManifest !== false) {
            const subscriberAccounts = servesSubscriberAccounts(options);
            const tenantDeletions = servesTenantDeletions(options);
            const invoiceDocuments = servesInvoiceDocuments(options);
            const invoiceWriteOffs = servesInvoiceWriteOffs(options);
            const invoicePaymentLinks = servesInvoicePaymentLinks(composition);
            const contractConfirmations = servesContractConfirmations(options);
            const subscriberCredits = servesSubscriberCredits(options);
            const subscriberStanding = servesSubscriberAdmin(composition);
            const versionRetirements = servesVersionRetirements(composition);
            const bundleVersionRetirements = servesBundleVersionRetirements(composition);
            lightweightProviders.push({
                provide: STANDARD_MANIFEST_REGISTRATION_TOKEN,
                // Retiring is offered only where the operator's terms are
                // confirmed to allow it, which `config/saas.yaml` says once it
                // is read — not when the module is defined.
                useFactory: (
                    manifest: AdminManifestService,
                    settings: PlanCatalogSettings,
                    taxes: TaxTreatments | null,
                    featureWithdrawals: FeatureWithdrawalService | null,
                    withoutContract: SubscriptionsWithoutContractService | null,
                ) => {
                    const contribution = buildStandardManifestContribution(
                        catalogConfig,
                        adminResourcesConfig,
                        promoCodesConfig,
                        {
                            subscriberAccounts,
                            invoiceDocuments,
                            invoiceWriteOffs,
                            invoicePaymentLinks,
                            contractConfirmations,
                            subscriberCredits,
                            subscriberStanding,
                            // Only an adapter holds a contract back, so only then
                            // is there anything for the lists to mark.
                            subscriberAttention: subscriberStanding && Boolean(taxes?.adapter),
                            subscriberJoins:
                                subscriberStanding && servesSubscriberJoins(composition),
                            tenantDeletions,
                            versionRetirements:
                                versionRetirements && retirementTermsConfirmed(settings),
                            bundleVersionRetirements:
                                bundleVersionRetirements && retirementTermsConfirmed(settings),
                            // Known once the stores exist: whether they can list
                            // everybody a withdrawal reaches.
                            featureWithdrawals: Boolean(featureWithdrawals?.available),
                            // And whether they read the subscriptions of a whole list.
                            subscriptionsWithoutContract:
                                adminResourcesConfig !== null &&
                                Boolean(withoutContract?.available),
                        },
                    );
                    manifest.register(contribution);
                    return contribution;
                },
                inject: [
                    AdminManifestService,
                    PLAN_CATALOG_SETTINGS_TOKEN,
                    { token: TAX_TREATMENTS_TOKEN, optional: true },
                    { token: FeatureWithdrawalService, optional: true },
                    { token: SubscriptionsWithoutContractService, optional: true },
                ],
            });
        }
        // The static enforcement stack — what makes `@RequireFeature` and
        // `@EnforceQuota` act. Empty when nothing can resolve a plan.
        const resolution = resolvePlanResolution(composition);
        const runtime = composeEnforcementRuntime(composition, resolution);
        lightweightProviders.push(...runtime.providers);
        lightweightExports.push(...runtime.exports);

        // The static entitlement stack is inert here, but that alone is not the
        // finding — an application on the V3 path resolves entitlements through
        // `EntitlementService` and binds `FeatureGuard` itself, and telling it
        // that its decorators do nothing would be a warning at a correct
        // configuration. So the condition is the whole chain, not the static
        // half of it.
        //
        // Whether even that is a mistake depends on something `forRoot` cannot
        // see: whether any route is annotated at all. So this says what is true
        // here, and `EnforcementChainCheck` decides after bootstrap — an
        // annotation that cannot act takes the boot down, and an application
        // with none of them carries on with this line as its only signal.
        if (!resolution.available && !requiresFullEntitlement) {
            PLATFORM_LOGGER.warn(
                'No plan resolver configured — @RequireFeature and @EnforceQuota are INERT. ' +
                    'The platform registered neither StaticFeatureGuard nor EnforceQuotaInterceptor, ' +
                    'so every annotated route serves unlicensed traffic and every quota is unlimited. ' +
                    'Set one of: adapters.planResolver, defaultPlanId, or tenantBilling.',
            );
        }

        // The enforcement-chain check, registered for every configuration.
        //
        // Not per branch, and that is the correction: registering it only where
        // it seemed needed meant deciding in advance which shapes can be wrong,
        // in the file that produces those shapes. It is cheap — one bootstrap
        // hook that walks the controllers once — and it is told what it cannot
        // see rather than inferring it.
        //
        // Two flags, because there are two runtimes and only one of them
        // follows the V3 path. `featureEnforcementActive` is deliberately
        // broader than the static stack: an app on the V3 path (`entitlement`,
        // `tenantBilling`) resolves entitlements through `EntitlementService`
        // and binds `FeatureGuard` from `@saasicat/nest/billing` itself, so
        // treating that as inert would refuse to boot a correctly wired
        // application. Quotas do not come with it — `EnforceQuotaInterceptor`
        // is registered by `composeEnforcementRuntime`, which returns nothing
        // without a plan resolver. One flag for both let a V3 app boot with
        // every `@EnforceQuota` reading as unlimited.
        if (options.enforcementChainCheck !== false) {
            lightweightProviders.push(
                EnforcementChainCheck,
                enforcementChainState({
                    featureEnforcementActive: resolution.available || requiresFullEntitlement,
                    quotaEnforcementActive: resolution.available,
                    globalGuardBound: resolution.available && options.globalFeatureGuard !== false,
                    // Whether the OPTION unbound it, as opposed to this simply
                    // being a path where the platform binds none. The message
                    // names the true cause, and an application that never set
                    // the option is not told to look for it.
                    globalGuardOptedOut: options.globalFeatureGuard === false,
                }),
            );
        }
        // It walks the controllers, so it needs Nest's own discovery
        // primitives. Imported here rather than relied upon: the platform's own
        // DiscoveryModule can be switched off, and a check that cannot be
        // constructed takes the whole boot down with it.
        if (options.enforcementChainCheck !== false) imports.push(NestDiscoveryModule);

        // Asked here rather than inside `SettingsModule`, because it is the one
        // place where the settings record and the contract repository are both
        // in scope — and it needs both: the record says which legal entity this
        // installation last ran as, and the contracts say which ones a refusal
        // is about. Exported so `<app> doctor` can ask the same question.
        lightweightProviders.push(IssuerIdentityInspector, IssuerIdentityCheck);
        lightweightExports.push(IssuerIdentityInspector, IssuerIdentityCheck);

        const tenantManifest = composeTenantManifest(composition);
        lightweightProviders.push(...tenantManifest.providers);
        lightweightExports.push(...tenantManifest.exports);

        return {
            module: SaaSiCatModule,
            imports,
            providers: lightweightProviders,
            controllers: tenantManifest.controllers,
            exports: composeModuleExports(composition, lightweightExports),
            global: true,
        };
    }
}
