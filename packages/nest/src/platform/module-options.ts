// The options `SaaSiCatModule.forRoot` takes, and the adapter slots behind them.
//
// Separate from the module for one structural reason: the configuration rules
// in `validation/` are stated over these types, and the module runs those
// rules. Leaving the types in the module would make that a cycle — the exact
// shape the nest domain boundaries exist to prevent, one directory down.
//
// Every option type here is derived from the module that consumes it, with
// `Omit`/`Pick`, so a low-level module gaining an option cannot leave the
// high-level surface behind.
//
// The three `dbCatalog…` predicates below are here for the same reason, one
// level down: they read `DB_CATALOG_MEMBERS`, and their readers are a composer
// and a validation rule. Putting them beside either one would make the other
// import it — which is how `validation/` came to pull the whole Nest module
// graph in behind three pure functions.

import {
    type CanActivate,
    type DynamicModule,
    type FactoryProvider,
    type ForwardReference,
    type Provider,
    type Type,
} from '@nestjs/common';
import type {
    AppliedSettingsPort,
    TermsArchivePort,
    AuditPort,
    AuditQueryPort,
    AdminResourcesPort,
    AdminTenantLookupPort,
    EmailPort,
    FeatureUiRegistry,
    FirstTimeCustomerCheck,
    MfaPort,
    SecretSealer,
    PlanCatalog,
    PlanCatalogReadSink,
    PlanVersionRepository,
    QuotaProvider,
    RlsBypassPort,
    SaaSiCatPersistenceAdapter,
    SubscriptionRepository,
    SubscriptionUsagePort,
    TaxAdapterFactory,
    TenantSubscriptionWritePort,
    TransactionRunner,
    UsageSnapshotPort,
} from '@saasicat/core';

import { type ProviderSpec } from '../core/di.js';
import { type AdminResourcesModuleOptions } from '../admin/admin-resources.module.js';
import { type AdminStatsModuleOptions } from '../admin/admin-stats.module.js';
import { type AdminManifestConfig } from '../admin/admin-manifest.config.js';
import {
    type SubscriptionBundleControllerOptions,
    type SubscriptionBundleModuleOptions,
} from '../billing/subscription-bundles.module.js';
import {
    type TenantBillingModuleOptions,
    type SubscriptionDeletionOptions,
    type SubscriptionEndsOptions,
    type SubscriptionNoticesOptions,
} from '../billing/tenant-billing.module.js';
import type {
    AuditContextResolver,
    UserEmailResolver,
    UserIdResolver,
} from '../billing/tenant-billing.tokens.js';
import {
    type CatalogModuleOptions,
    type PublicMarketingCatalogOptions,
} from '../catalog/catalog.module.js';
import { type NewPaymentMethodsSource } from '../catalog/public-marketing-catalog.service.js';
import type { DiscoveryAppInfo } from '../discovery/discovery.scanner.js';
import type { LoadPlanCatalogOptions } from '../billing/plan-catalog-loader.js';
import type { EntitlementResolutionConfig } from '../entitlement/plan-resolution.js';
import { type PromoCodesModuleOptions } from '../promo/promo.module.js';
import { type SetupModuleOptions } from '../setup/setup.module.js';
import { type MaintenanceModuleOptions } from '../maintenance/maintenance.module.js';
import { type CheckoutOfferModuleOptions } from '../checkout-offer/checkout-offer.module.js';
import { type PaymentsModuleOptions } from '../payments/payments.module.js';
import { type SubscriptionContractModuleOptions } from '../subscription-contract/subscription-contract.module.js';
import { type PlanResolverPort } from './plan-resolver.port.js';

import { type TenantManifestControllerOptions } from './tenant-manifest.controller.js';

/**
 * Adapter bindings for the platform ports. Accepted as class tokens, values
 * or factory specs.
 *
 * `mfa`/`audit`/`rlsBypass` are optional because the `persistence` bundle
 * supplies them by default; pass them here only to override the bundle, or
 * when wiring adapters without a bundle. The module validates that each port
 * ends up provided by exactly one of the two paths.
 */
export interface SaaSiCatAdapters {
    mfa?: ProviderSpec<MfaPort>;
    /**
     * Required. Seals a SuperAdmin's TOTP secret before `mfa` stores it, with a
     * key from the installation's configuration: `aesGcmSecretSealer(key)`, or
     * `storeSecretsInPlainText()` on purpose. The bundle does not supply one —
     * the key is the installation's, and a database adapter is the one place
     * it must not come from.
     */
    secretSealer?: ProviderSpec<SecretSealer>;
    audit?: ProviderSpec<AuditPort>;
    /**
     * Optional. Reads the audit log back, so that a tenant's page says why a
     * change of its plan was not made (`SC-ADM-076`); the `persistence` bundle
     * supplies it by default. The platform asks it for one tenant and one action
     * at a time and never for more, so one that refuses anything else is enough.
     * Without either, the page shows such a change and does not name the reason,
     * and where the platform writes the contracts, it shows no scheduled one
     * of a tenant that never had any.
     */
    auditQuery?: ProviderSpec<AuditQueryPort>;
    rlsBypass?: ProviderSpec<RlsBypassPort>;
    /**
     * Optional. Where the record of the applied configuration is kept; the
     * `persistence` bundle supplies it by default. Without either, the platform
     * runs the configuration all the same and says once, at boot, that it is
     * not recording it.
     */
    appliedSettings?: ProviderSpec<AppliedSettingsPort>;
    /**
     * Optional. Where the versions of the operator's terms are kept
     * (`config/saas.yaml#terms`); the `persistence` bundle supplies it by
     * default. A file that names terms without either refuses the start.
     */
    termsArchive?: ProviderSpec<TermsArchivePort>;
    /**
     * Optional. How the platform mails an operator — today, the people
     * `config/saas.yaml#notifications.settingsChanged` names when a start
     * finds the settings changed. Not part of a persistence bundle: mail is not
     * persistence. Without it the record is still written, and the boot log
     * says once that the addresses in the file reach nobody.
     */
    email?: ProviderSpec<EmailPort>;
    /**
     * Optional. If provided, `PlanCatalogModule` is hydrated from this sink
     * (DB read at boot). If omitted, `planCatalog` MUST be passed as a ready
     * object (quickstart path — YAML-direct).
     */
    planCatalogReadSink?: ProviderSpec<PlanCatalogReadSink>;
    /**
     * Optional — resolver `tenantId → planId`. The quickstart path uses this
     * together with the `StaticEntitlementService` to automatically check
     * `@RequireFeature` and `@EnforceQuota` against the plan catalog limit.
     * If not set, `tenantBilling` derives the resolver from the subscription
     * repository. Lightweight setups can instead set `defaultPlanId`.
     */
    planResolver?: ProviderSpec<PlanResolverPort>;
    /**
     * Optional — required only when `entitlement: true`. Repositories for the
     * V3 contract/entitlement loop.
     */
    subscriptionRepository?: ProviderSpec<SubscriptionRepository>;
    planVersionRepository?: ProviderSpec<PlanVersionRepository>;
    transactionRunner?: ProviderSpec<TransactionRunner>;
}

type PlatformImports = Array<
    Type<unknown> | DynamicModule | Promise<DynamicModule> | ForwardReference
>;

export interface SaaSiCatCatalogOptions extends Pick<
    CatalogModuleOptions,
    'strictModeCheckMode' | 'autoSyncDiscoveryAtBoot' | 'marketedOnlyFeatures' | 'extraProviders'
> {
    /**
     * The auth-free pricing-page endpoint. Unlike `CatalogModule`'s own option,
     * `newPaymentMethodsFrom` is left out here: it is filled from `payments`,
     * so the endpoint and the gateways cannot disagree. Naming a source
     * overrides that; there is no way to say "none" here, because `payments`
     * says it already.
     */
    publicMarketingCatalog?: Omit<PublicMarketingCatalogOptions, 'newPaymentMethodsFrom'> & {
        newPaymentMethodsFrom?: Type<NewPaymentMethodsSource>;
    };
    /** Labels/icons used by discovery review and the public catalog. */
    featureUiRegistry: FeatureUiRegistry;
    /** Mount the SuperAdmin catalog controllers. Default `true`. */
    adminControllers?: boolean;
    /** Mount `/billing/plans|bundles|feature-registry`. Default `true`. */
    publicCatalog?: boolean;
    /** Override the top-level module imports for catalog adapter factories. */
    imports?: PlatformImports;
}

export type SaaSiCatTenantAuthGuards =
    Array<Type<CanActivate>> | ProviderSpec<ReadonlyArray<CanActivate>>;

export interface SaaSiCatTenantBillingOptions extends Omit<
    TenantBillingModuleOptions,
    | 'authGuards'
    | 'subscriptionUsagePort'
    | 'usageSnapshotPort'
    | 'subscriptionWritePort'
    | 'notices'
    | 'subscriptionEnds'
    | 'auditQueryPort'
    | 'global'
> {
    /**
     * Tenant guards as classes (the common path) or as a custom provider
     * factory. Guard classes are resolved from `imports`.
     */
    authGuards: SaaSiCatTenantAuthGuards;
    /** Optional overrides; otherwise the persistence bundle supplies them. */
    subscriptionUsagePort?: ProviderSpec<SubscriptionUsagePort>;
    usageSnapshotPort?: ProviderSpec<UsageSnapshotPort>;
    subscriptionWritePort?: ProviderSpec<TenantSubscriptionWritePort>;
    /**
     * How every notice the platform decides is due reaches a tenant's
     * administrators: `port` is the application's, which finds them, words the
     * message and sends it — required, since a tenant whose subscription ended
     * is reminded through it before its data is deleted (`SC-CANC-038`), and a
     * start without it, from code the compiler did not check, is refused as
     * well. The record of each notice comes from
     * `persistence.tenantBilling.subscriptionNotices` unless `record` names
     * another; a start with neither is refused. The version notices, where
     * `versionNotices` turns them on, go through the same port and record, and
     * what collecting an invoice tells its subscriber, which the invoice mail
     * sends, is kept in the same record.
     */
    notices: Partial<Pick<SubscriptionNoticesOptions, 'record'>> &
        Pick<SubscriptionNoticesOptions, 'port'>;
    /**
     * Records each subscription that ended, with the day its tenant's data is
     * deleted on (`SC-CANC-027`), and offers the tenant's full export to its
     * administrator from the moment the end is recorded — still after that
     * day, while the data is there (`SC-PRIV-020`). The store comes from
     * `persistence.core.subscriptionEnds` unless `store` names another; a start
     * with neither is refused. `export` is the application's own — no
     * persistence bundle can know what it keeps for a tenant — so it is
     * required here, and a start without it, from code the compiler did not
     * check, is refused as well: a `TenantDataExportPort`, whose file the
     * platform serves, or `{ deliveredBy: 'application' }`, where the
     * application delivers the export itself and records each download through
     * `TenantExportDeliveryService`. Always on: `includeCron: false` leaves out
     * only the quarter-hourly run, for an application that calls
     * `SubscriptionEndService.recordEnded`, `DeletionReminderService.remindDue`
     * and `TenantDeletionService.deleteDue` from a scheduler of its own.
     * `deletion.installation` is required as well: the identifier of the
     * environment this process runs in, passed from there as it is, which a
     * tenant's deletion compares with the mark of the database
     * (`SC-PRIV-021`); a start without one is refused. The mark is read from
     * `persistence.core.installationMark` unless `deletion.marks` names
     * another place. `deletion.erasers` and `deletion.keep` are the
     * application's own and required too (`SC-PRIV-022`): its stores, erased
     * for a tenant in the order listed on its deletion day, and what a tenant
     * keeps itself. Each deletion is recorded in
     * `persistence.core.tenantDeletions` unless `deletion.records` names
     * another place, with the subscriber `persistence.entitlement.subscriberRepository`
     * finds unless `deletion.subscribers` names another; a start with neither
     * is refused. Each reduction of a subscriber with whom nothing is left is
     * recorded in `persistence.core.subscriberShrinks` unless
     * `deletion.shrinks` names another place, and a start with neither is
     * refused too.
     */
    subscriptionEnds: Partial<Omit<SubscriptionEndsOptions, 'export' | 'deletion'>> &
        Pick<SubscriptionEndsOptions, 'export'> & {
            deletion: Partial<
                Pick<SubscriptionDeletionOptions, 'marks' | 'records' | 'shrinks' | 'subscribers'>
            > &
                Pick<SubscriptionDeletionOptions, 'installation' | 'erasers' | 'keep'>;
        };
}

/**
 * Payment methods through a payment gateway. The event log and the payment
 * methods come from `persistence.payments`, the subscribers from
 * `persistence.entitlement`, and the tenant's routes share `tenantBilling`'s
 * authentication, tenant resolver and billing permission.
 */
export type SaaSiCatPaymentsOptions = Pick<
    PaymentsModuleOptions,
    'gateways' | 'imports' | 'extraProviders'
>;

export interface SaaSiCatTaxOptions {
    /** The factory of the adapter `config/saas.yaml#tax.adapter` names. */
    adapter: TaxAdapterFactory;
}

export interface SaaSiCatSubscriptionBundlesOptions extends Omit<
    SubscriptionBundleModuleOptions,
    | 'subscriptionBundleRepository'
    | 'bundleRepository'
    | 'controller'
    | 'imports'
    | 'extraProviders'
    | 'global'
> {
    /** Default mounts the tenant controller and reuses tenant-billing auth. */
    controller?:
        false | Omit<SubscriptionBundleControllerOptions, 'authGuards' | 'subscriptionUsagePort'>;
    imports?: PlatformImports;
    extraProviders?: Provider[];
}

interface SaaSiCatAdminResourcesCommonOptions extends Pick<AdminResourcesModuleOptions, 'imports'> {
    /**
     * Override the default controller guards + `SuperAdminGuard` chain.
     * Suspending and reactivating a tenant require the second factor either
     * way; that check sits on the two handlers, not in this list. Keep
     * `SuperAdminGuard` in it: a chain that holds it runs its routes across
     * tenants (`SC-SEC-015`), and one without it runs them in the tenant's
     * frame, where a row policy leaves the operator's lists empty.
     */
    guards?: Array<Type<CanActivate>>;
}

/**
 * The generic administration, or — for an application that serves its own
 * pages for tenants, users, the audit log and subscriptions — only what the
 * operator's billing pages need of it (`SC-ADM-057`).
 *
 * `includeController: false` mounts none of `GET admin/tenants`,
 * `GET admin/tenants/:slug`, `POST admin/tenants/:slug/suspend`,
 * `POST admin/tenants/:slug/reactivate`, `GET admin/users`, `GET admin/audit`
 * and `GET admin/subscriptions`, so the application's own routes on those paths
 * start beside the platform's. The pages of `@saasicat/ui-vue` read the same
 * paths, so the application's routes answer them in the shapes of
 * `@saasicat/core`; the manifest keeps announcing those pages. Suspending a
 * tenant is then the application's own as well. The billing pages — invoices,
 * cancellation, contracts, the subscriber's record and account, open items,
 * credits, reconciliation, `GET admin/tenants/:slug/subscriber` and where a
 * tenant's deletion stands — are mounted as before, and find a tenant through
 * `resources`, which then needs no more than the two methods of
 * `AdminTenantLookupPort`.
 */
export type SaaSiCatAdminResourcesOptions = SaaSiCatAdminResourcesCommonOptions &
    (
        | {
              /** Mount the generic tenant, user, audit and subscription routes. Default `true`. */
              includeController?: true;
              /** Custom schema override; the persistence bundle supplies the default. */
              resources?: ProviderSpec<AdminResourcesPort>;
          }
        | {
              /** The application serves the generic routes itself; see above. */
              includeController: false;
              /**
               * Finding a tenant by its slug and by its identifier; the
               * persistence bundle's full port is used where none is given.
               */
              resources?: ProviderSpec<AdminTenantLookupPort>;
          }
    );

export interface SaaSiCatPromoCodesOptions extends Omit<
    PromoCodesModuleOptions,
    | 'promoCodeRepository'
    | 'redemptionRepository'
    | 'validationLogRepository'
    | 'subscriptionLookup'
    | 'revenueAggregator'
    | 'holdRepository'
    | 'transactionRunner'
    | 'firstTimeCustomerCheck'
    | 'adminController'
    | 'global'
> {
    /**
     * Required when the public preview/redeem flow is enabled. Admin-only
     * setups do not need an app-specific customer-history check.
     */
    firstTimeCustomerCheck?: ProviderSpec<FirstTimeCustomerCheck>;
    /**
     * Override the default controller guards + `SuperAdminGuard` chain. Keep
     * `SuperAdminGuard` in it: that is what runs the routes across tenants
     * (`SC-SEC-015`).
     */
    adminGuards?: Array<Type<CanActivate>>;
    /**
     * Mount the SuperAdmin promo-code CRUD controller. Default `true`.
     *
     * Set `false` when the app serves `/admin/promo-codes` itself — two
     * controllers on one path abort the boot with a duplicate-route error.
     * The promo domain service stays available either way, so an app-owned
     * controller can still delegate its validation to the platform.
     */
    adminController?: false;
}

/** Maintenance windows, deriving where they are kept from persistence by default. */
export interface SaaSiCatMaintenanceOptions extends Pick<
    MaintenanceModuleOptions,
    'notifications' | 'includeAdminController'
> {
    /** Where windows are kept; the persistence bundle's `core.maintenanceWindows` by default. */
    windows?: MaintenanceModuleOptions['windows'];
}

/** First-run setup, deriving the provisioning adapter from persistence by default. */
export interface SaaSiCatSetupOptions extends Omit<
    SetupModuleOptions,
    'provisioningPort' | 'global'
> {
    provisioningPort?: SetupModuleOptions['provisioningPort'];
}

/** Admin dashboard statistics; the audit port can come from persistence. */
export interface SaaSiCatAdminStatsOptions extends Omit<
    AdminStatsModuleOptions,
    'auditStatsPort' | 'global'
> {
    auditStatsPort?: AdminStatsModuleOptions['auditStatsPort'];
}

/**
 * Public checkout-offer flow. Catalog repositories default to the persistence
 * bundle, while the app still supplies its checkout-offer repository.
 */
export interface SaaSiCatCheckoutOfferOptions extends Omit<
    CheckoutOfferModuleOptions,
    | 'bundleRepository'
    | 'planRepository'
    | 'promotionRepository'
    | 'catalogEntryRepository'
    | 'conclusion'
    | 'global'
> {
    bundleRepository?: CheckoutOfferModuleOptions['bundleRepository'];
    /**
     * Defaults to the persistence bundle's subscription contract repository and
     * transaction runner, so `conclude` works wherever the bundle has both.
     */
    conclusion?: Partial<NonNullable<CheckoutOfferModuleOptions['conclusion']>>;
    /** Defaults to the persistence bundle's plan repository; an offer cannot be priced without one. */
    planRepository?: CheckoutOfferModuleOptions['planRepository'];
    promotionRepository?: CheckoutOfferModuleOptions['promotionRepository'];
    catalogEntryRepository?: CheckoutOfferModuleOptions['catalogEntryRepository'];
}

/**
 * Subscription-contract service and the subscriber service beside it, deriving
 * both repositories from persistence by default.
 */
export interface SaaSiCatSubscriptionContractOptions extends Omit<
    SubscriptionContractModuleOptions,
    'subscriptionContractRepository' | 'subscriberRepository' | 'global'
> {
    subscriptionContractRepository?: SubscriptionContractModuleOptions['subscriptionContractRepository'];
    subscriberRepository?: SubscriptionContractModuleOptions['subscriberRepository'];
}

/**
 * What `SaaSiCatModule.forRoot()` composes.
 *
 * One subsystem is deliberately absent: **self-registration**. A prospect
 * signing themselves up — mail address, OTP, plan choice, payment method,
 * activation — is `RegistrationModule` from `@saasicat/nest/registration`, and
 * it is hand-wired: its required ports are ones no persistence bundle
 * supplies. Its payment method is taken through `payments`, which is composed
 * here.
 *
 * That is a decision with a reason and a plan, not an omission: those ports
 * have no executable contract yet (`@saasicat/persistence-testing` covers the
 * ports a persistence bundle supplies and none of these), and
 * folding unverified ports into a bundle would move the problem rather than
 * check it. See `docs/guides/self-registration.md`.
 *
 * Everything else — an operator creating tenants through the SuperAdmin UI, a
 * CLI, or your own onboarding form — is composed here.
 */
/**
 * The members `dbCatalog` takes. The type below is derived from this list, so
 * the shape the platform refuses at boot and the shape the compiler accepts
 * cannot drift apart — and `saasicat codemod v1` reads the same list.
 */
export const DB_CATALOG_MEMBERS = ['path', 'env'] as const;

/**
 * Which `config/saas.yaml` a database-held catalogue reads its settings from.
 *
 * The same file the quickstart path loads, read by the platform. A `plans:` or
 * `features:` block in it is not read on this path — the sink is their source —
 * so a file that still carries one, as the source of a catalogue import
 * (`PlanCatalogImporterModule`), still loads.
 */
export type DbCatalogOptions = Pick<LoadPlanCatalogOptions, (typeof DB_CATALOG_MEMBERS)[number]>;

/** Whether `dbCatalog` names a file at all: a non-blank `path`. Half of its shape. */
export function dbCatalogNamesAPath(
    dbCatalog: DbCatalogOptions | undefined,
): dbCatalog is DbCatalogOptions {
    return typeof dbCatalog?.path === 'string' && dbCatalog.path.trim() !== '';
}

/**
 * The members of a `dbCatalog` that are not what the option takes.
 *
 * The settings an upgrade left beside the path, most likely — `vatRate`,
 * `tenantBilling` — or a misspelt member. Either way a value that would be
 * ignored while looking like the one that runs, which is the one outcome the
 * refusal exists to prevent. `undefined` is not a member: a spread that
 * leaves a key behind with nothing in it has passed nothing, the same reading
 * `TenantBillingModule` takes of its moved options.
 */
export function dbCatalogLeftovers(dbCatalog: object): string[] {
    const taken = new Set<string>(DB_CATALOG_MEMBERS);
    return Object.entries(dbCatalog)
        .filter(([key, value]) => !taken.has(key) && value !== undefined)
        .map(([key]) => key);
}

/** Whether `dbCatalog` has the shape it takes: the path to the file, and nothing that is not. */
export function dbCatalogNamesAFile(
    dbCatalog: DbCatalogOptions | undefined,
): dbCatalog is DbCatalogOptions {
    return dbCatalogNamesAPath(dbCatalog) && dbCatalogLeftovers(dbCatalog).length === 0;
}

export interface SaaSiCatModuleOptions {
    /**
     * Plan catalog. Either as an already-loaded object (quickstart, comes
     * directly from `loadPlanCatalogFromFile('config/saas.yaml')`) or via DB
     * hydration: a sink reference in `adapters.planCatalogReadSink` /
     * `persistence.planCatalogReadSink` **plus** `dbCatalog` naming the file.
     */
    planCatalog?: PlanCatalog;
    /**
     * The DB-hydration path — required when `planCatalog` is omitted: the
     * `config/saas.yaml` the platform reads the settings from. The read sink
     * loads plans and features; `app`, `currency`, `vatRate`, `tenantBilling`,
     * `marketing` and `notifications` are not in the database and never will
     * be, so they come from the file this names.
     *
     * A path rather than the values. The option used to take them as values,
     * and every consumer forwarded them from the file it had loaded anyway —
     * by agreement, which is a second place a setting can live. The file
     * defines them by construction now: there is nothing here to type a
     * setting into.
     */
    dbCatalog?: DbCatalogOptions;
    /**
     * Aggregate persistence bundle from an adapter package (e.g.
     * `prismaPersistence({ client: PrismaService })` from
     * `@saasicat/adapter-prisma`). Fills every port the bundle ships;
     * individual `adapters` entries override bundle slices. The declared
     * `capabilities` are validated fail-fast against the enabled feature set
     * (e.g. `entitlement: true` requires transactions + pessimistic locking).
     */
    persistence?: SaaSiCatPersistenceAdapter;
    /**
     * Individual adapter bindings. Optional when `persistence` provides the
     * respective port; explicit entries take precedence over the bundle.
     */
    adapters?: SaaSiCatAdapters;
    /**
     * The guards that establish who is calling the platform's controllers —
     * typically `[JwtAuthGuard]`. REQUIRED: the platform does not mount an
     * administration route whose protection nobody decided.
     *
     * Authentication only. Every operator route the platform mounts — the
     * administration, catalogue, discovery, manifest, settings, promo codes and
     * statistics — runs `SuperAdminGuard` after these, and the tenant manifest
     * falls back to these guards alone, so a role check added here would lock
     * tenants out of their own manifest. With `[]` nothing establishes a
     * caller, and `SuperAdminGuard` refuses every operator request.
     */
    controller: { guards: Array<Type<CanActivate>> };
    /**
     * Names the user behind a request, for every route that records or checks
     * who acted — the second factor, the audit log, a tenant's own writes, the
     * promotion preview's rate limit (`SC-AUD-022`). Default: `req.user.sub`,
     * then `req.user.id`. An application whose authentication leaves the user
     * as `userId`, or whose identity provider's subject is not the id its
     * users table keys the second factor by, names it here: the platform reads
     * `userId` from nobody by default. A request it names nobody for is
     * refused wherever a route checks who acted, and recorded as `unknown`
     * where a route only records it.
     */
    userIdResolver?: UserIdResolver;
    /**
     * Names the e-mail of the user behind a request, for the audit log and as
     * the address a payment gateway falls back to. Default: `req.user.email`;
     * where there is none the audit log says `unknown`.
     */
    userEmailResolver?: UserEmailResolver;
    /**
     * Names where a request came from (a session or trace id), for the audit
     * log. Default: the `x-session-id` header; without one an operator's record
     * says `admin` and a tenant's `tenant-self-service`.
     */
    auditContextResolver?: AuditContextResolver;
    /**
     * Additional guards only for `POST /admin/manifest/reload` (typically:
     * `MfaGuard`). Optional.
     */
    reloadGuards?: Array<Type<CanActivate>>;
    /**
     * Mount the platform's `GET /admin/manifest` + `POST /admin/manifest/reload`
     * controller. Default `true`.
     *
     * Set `false` when the app serves those routes from its own controller —
     * two controllers on one path abort the boot with a duplicate-route error
     * (`FST_ERR_DUPLICATED_ROUTE` under Fastify), so this is not something the
     * app can simply override.
     */
    includeManifestController?: boolean;
    /**
     * Mount the platform's `GET /admin/settings` controller — the running
     * configuration, since when it applies, and what changed between two
     * starts. Default `true`.
     *
     * Set `false` when the app serves that route itself; the record is kept
     * and compared at boot either way, only the endpoint is left out — the
     * sidebar entry stays, since the page is shipped and the route answers. Note
     * what the endpoint answers: the resolved settings and the absolute path of
     * `config/saas.yaml`, behind `controller.guards` and `SuperAdminGuard` —
     * the same chain as the manifest and discovery.
     */
    includeSettingsController?: boolean;
    /**
     * Modules whose providers must be visible in the DI scope (typically:
     * `AuthModule` with the `JwtAuthGuard`).
     */
    imports?: PlatformImports;
    /**
     * App identity for the DiscoveryScanner. If omitted, `planCatalog.app` is
     * used (recommendation: simply declare it in the YAML).
     */
    app?: DiscoveryAppInfo;
    /**
     * Optional — snapshot path for the DiscoveryScanner. Default:
     * `var/discovery-snapshot.json`. `null` to disable. The application writes
     * it when it starts with HTTP, and so do the headless scan and `<app>
     * discovery scan`; any other start without HTTP leaves the file as it is.
     * Where a start with HTTP holds only part of the modules, set `null` there,
     * or it replaces the application's file with its part;
     * `catalog.autoSyncDiscoveryAtBoot: false` keeps the catalogue from it.
     */
    discoverySnapshotPath?: string | null;
    /**
     * `AdminManifestConfig`. If omitted, the module assembles a minimal variant
     * from `planCatalog` — good for quickstart, but for full manifest features
     * (build hash, locales, KPI cards) the consumer should provide its own
     * factory.
     */
    adminManifestConfig?:
        AdminManifestConfig | Pick<FactoryProvider<AdminManifestConfig>, 'useFactory' | 'inject'>;
    /** Providers required by `adminManifestConfig` when it uses a factory. */
    adminManifestExtraProviders?: Provider[];
    /**
     * Infer manifest capabilities for platform endpoints mounted by this
     * module. Default `true`; set `false` only when the app owns the complete
     * manifest capability policy.
     */
    autoManifest?: boolean;
    /**
     * Default `false`. When set, `EntitlementModule.forRoot({...})` is called
     * with the repositories from `adapters` — only meaningful if the app
     * implements the V3 contract path (`subscriptionRepository` & co. must then
     * be set). `tenantBilling` and `subscriptionBundles` enable it
     * automatically.
     */
    entitlement?:
        | false
        | {
              resolutionConfig?: EntitlementResolutionConfig;
          };
    /**
     * Fallback plan ID for the `StaticPlanResolver`. If neither
     * `adapters.planResolver` nor `defaultPlanId` is set, the
     * `StaticEntitlementService` is not activated — `@RequireFeature`/
     * `@EnforceQuota` are then **ineffective** (discovery markup with no
     * runtime effect). Platform warning at boot.
     */
    defaultPlanId?: string;
    /**
     * QuotaProvider classes declared with `@DefinesQuota({...})` that the
     * `EnforceQuotaInterceptor` must use for count calculation. The platform
     * registers them as app providers and collects them in
     * `QUOTA_PROVIDERS_TOKEN`.
     */
    quotaProviders?: Array<Type<QuotaProvider>>;
    /**
     * Standard DB-backed catalog stack. Repositories are taken from
     * `persistence.catalog`; no consumer forwarding module is needed.
     */
    catalog?: false | SaaSiCatCatalogOptions;
    /**
     * Standard tenant self-service stack. Subscription read/write adapters
     * come from `persistence.tenantBilling`; usage is derived from
     * `quotaProviders` unless explicitly overridden.
     */
    tenantBilling?: false | SaaSiCatTenantBillingOptions;
    /**
     * Payment methods through a payment gateway: the webhook route for every
     * account in `config/saas.yaml#payments`, and — with `tenantBilling` — the
     * tenant's payment method behind the billing permission. Self-registration
     * takes a sign-up's payment method through it.
     */
    payments?: false | SaaSiCatPaymentsOptions;
    /**
     * The tax adapter `config/saas.yaml#tax` names, bound by its factory the
     * way a payment gateway is bound: `{ adapter: germanTaxAdapterFactory() }`.
     * The start refuses a factory the file does not name, and a file naming an
     * adapter no factory is bound for.
     */
    tax?: SaaSiCatTaxOptions;
    /**
     * Add-on bundle service and tenant controller. `true` uses defaults and
     * reuses tenant-billing auth/usage; an object customizes policy.
     */
    subscriptionBundles?: false | true | SaaSiCatSubscriptionBundlesOptions;
    /**
     * Standard SuperAdmin Tenant/User/Audit/Subscription endpoints. `true`
     * uses `persistence.adminResources` and the standard guard chain.
     */
    adminResources?: false | true | SaaSiCatAdminResourcesOptions;
    /**
     * Promo-code domain and SuperAdmin CRUD. `true` enables the admin API
     * without the public preview endpoint; pass an object to enable preview.
     */
    promoCodes?: false | true | SaaSiCatPromoCodesOptions;
    /**
     * First-run SuperAdmin setup. `true` uses
     * `persistence.core.superAdminProvisioning`; an object customizes it or
     * supplies an app-specific provisioning adapter.
     */
    setup?: false | true | SaaSiCatSetupOptions;
    /** SuperAdmin dashboard statistics with app-specific subscription/promo ports. */
    adminStats?: false | SaaSiCatAdminStatsOptions;
    /** Public checkout-offer flow; catalog repositories reuse `persistence.catalog`. */
    checkoutOffer?: false | SaaSiCatCheckoutOfferOptions;
    /**
     * Subscription-contract service. `true` reuses
     * `persistence.entitlement.subscriptionContractRepository`.
     */
    subscriptionContract?: false | true | SaaSiCatSubscriptionContractOptions;
    /**
     * Maintenance windows: an operator announces one, tenants see it coming,
     * and while it is locked every tenant request is refused with `503` and the
     * code `MAINTENANCE`. `true` keeps windows through
     * `persistence.core.maintenanceWindows`; pass an object to bind them
     * elsewhere, or to hear of an announcement so the application can mail its
     * users. Turning it on registers a global guard ahead of the platform's
     * feature guard; mark the routes that must stay reachable — health and
     * readiness probes — with `@AllowDuringMaintenance()`.
     */
    maintenance?: false | true | SaaSiCatMaintenanceOptions;
    /**
     * Joining a returning customer's subscriber into the one it had
     * (`SC-ADM-027`): in the subscriber's record, where the administration
     * shows tenants, and with `<app> subscribers join`. Off unless `true`. Turn
     * it on once the schema adopts `SubscriberJoin` and
     * `sql/1.0-a-subscriber-is-joined.postgres.sql` has run after `db push`; it
     * needs `persistence.entitlement.subscriberJoinRepository`, which both
     * shipped adapters provide, and the start is refused where that is missing,
     * where the schema lacks a table a join moves, or where a table lacks the
     * migration's trigger.
     */
    subscriberJoins?: boolean;
    /**
     * Enable the tenant manifest — the app UI gets a filtered manifest per
     * tenant with features, quotas and visible navigation. Requires that
     * `defaultPlanId`, `adapters.planResolver` or `tenantBilling` is set.
     * `true` reuses tenant-billing guard classes when available, otherwise
     * `controller.guards`.
     */
    tenantManifest?: true | TenantManifestControllerOptions;
    /**
     * Bind `StaticFeatureGuard` as a global `APP_GUARD`. Default `true`.
     *
     * Set `false` when the app authenticates in a controller-local guard.
     * Nest runs every global guard before every controller-local one, so a
     * global feature guard sees no `request.user` and rejects with 403 before
     * authentication has run.
     *
     * REQUIRED when you set this: bind a feature guard yourself, behind your
     * auth guard, or `@RequireFeature` becomes inert markup and every
     * annotated route serves unlicensed traffic. Either
     * `@UseGuards(JwtAuthGuard, StaticFeatureGuard)` — the guard this option
     * unbinds, exported from this entry — or `@UseGuards(JwtAuthGuard,
     * FeatureGuard)` from `@saasicat/nest/billing` if you run the V3
     * entitlement stack. They are different classes; pick the one matching
     * your entitlement path.
     *
     * Only the guard is affected. `EnforceQuotaInterceptor` stays global
     * either way — interceptors run after all guards, so it does see the
     * authenticated request.
     */
    globalFeatureGuard?: boolean;
    /**
     * Run the enforcement-chain check at bootstrap. Default `true`.
     *
     * It refuses to start an application whose `@RequireFeature` routes have
     * nothing enforcing them — the failure that otherwise shows up as a
     * customer using a feature they never bought.
     *
     * Two shapes it cannot recognise, and they are the reason this switch
     * exists rather than being an argument about the check: a feature guard of
     * your own that WRAPS ours without carrying `FEATURE_GUARD_MARKER`, and one
     * you bind globally as an `APP_GUARD` instead of per controller. Both are
     * correctly enforced and both look uncovered from here.
     *
     * Turning it off buys silence, not safety: those routes are then unchecked
     * by anything, and whether they are covered is back to being something you
     * know rather than something the boot verifies.
     */
    enforcementChainCheck?: boolean;
}
