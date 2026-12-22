// Persistence adapter bundle — the aggregate contract a persistence adapter
// package (e.g. `@saasicat/adapter-prisma`) exposes so consumers wire ONE
// object into `SaaSiCatModule.forRoot({ persistence })` instead of
// binding every repository token manually.
//
// The bundle does not replace the fine-grained ports (they stay the single
// source of truth for behavior); it only groups implementations of those
// ports into named slices. A slice that an adapter does not ship is simply
// absent — the platform modules that need it then require manual bindings.
//
// One bundle per app: `TransactionContext` is opaque and only consistent
// within a single adapter — mixing repositories from different adapters in
// one transaction is undefined behavior.

import type { MfaPort, SuperAdminProvisioningPort, TransactionRunner } from './core-ports.types.js';
import type { InvoiceArchivePort } from '../invoice-document.types.js';
import type { PaymentEventLog, SubscriberPaymentMethodRepository } from './payment-ports.types.js';
import type {
    AdminResourcesPort,
    AuditPort,
    AuditQueryPort,
    AuditStatsPort,
    RlsBypassPort,
} from './admin-ports.types.js';
import type {
    ContractConfirmationArchivePort,
    ContractConfirmationRepository,
    PlanVersionRepository,
    SubscriberLedgerRepository,
    SubscriptionInvoiceRepository,
    InvoiceCollectionRepository,
    InvoicePaymentLinkRepository,
    SubscriberPaymentRepository,
    SubscriberJoinRepository,
    SubscriberRepository,
    SubscriptionBundleRepository,
    SubscriptionContractRepository,
    SubscriptionRepository,
    SubscriptionUsagePort,
    TenantSubscriptionWritePort,
    UsageSnapshotPort,
} from './billing-ports.types.js';
import type {
    BundleRepository,
    CatalogEntryRepository,
    MarketingProjectionRepository,
    MarketingSettingsRepository,
    PlanRepository,
    PromotionRepository,
} from './catalog-ports.types.js';
import type {
    PromoCodeHoldRepository,
    PromoCodeRedemptionRepository,
    PromoCodeRepository,
    PromoCodeValidationLogRepository,
    PromoRevenueDeductionAggregator,
    PromoSubscriptionLookup,
} from './promo-ports.types.js';
import type { PlanCatalogImportSink, PlanCatalogReadSink } from '../plan-catalog-import.types.js';
import type { AppliedSettingsPort, TermsArchivePort } from './settings-ports.types.js';
import type { MaintenanceWindowPort } from './maintenance-ports.types.js';
import type { TenantAccessHoldPort } from './tenant-access-ports.types.js';
import type { SubscriptionEndPort } from './subscription-end-ports.types.js';
import type { SubscriptionNoticeRepository } from './subscription-notice-ports.types.js';
import type { BundleVersionRetirementRepository } from './bundle-version-retirement-ports.types.js';
import type { VersionRetirementRepository } from './version-retirement-ports.types.js';
import type { FeatureWithdrawalRepository } from './feature-withdrawal-ports.types.js';
import type { InstallationMarkPort } from './installation-mark-ports.types.js';
import type { SubscriberShrinkRepository } from './subscriber-shrink-ports.types.js';
import type { TenantDeletionRecordPort } from './tenant-deletion-ports.types.js';

/** Class reference usable as a DI token (e.g. the consumer's `PrismaService`). */
export type PersistenceClassRef = abstract new (...args: never[]) => unknown;

/** DI token forms a persistence bundle may reference in `inject`. */
export type PersistenceInjectionToken = string | symbol | PersistenceClassRef;

/**
 * Framework-free equivalent of the NestJS `ProviderSpec<T>`: either a ready
 * instance or a `{ useFactory, inject }` factory description. Structurally
 * assignable to `ProviderSpec<T>` in `@saasicat/nest`, so bundle fields can
 * be passed to every `*.forRoot()` option unchanged.
 */
export type PersistenceProvider<T> =
    | T
    | {
          useFactory: (...deps: never[]) => T | Promise<T>;
          inject?: PersistenceInjectionToken[];
      };

/**
 * Capabilities a persistence adapter guarantees. The platform fail-fasts at
 * boot when a required capability is missing, instead of silently degrading
 * correctness (e.g. quota enforcement without row locks).
 *
 * These flags describe the ADAPTER + DATABASE combination, not the abstract
 * ORM: an adapter may set `pessimisticLocking: false` when it targets a
 * backend that cannot hold a row lock for the rest of a transaction.
 */
export interface PersistenceCapabilities {
    /**
     * `TransactionRunner.run` opens a real ACID transaction: throwing inside
     * the callback rolls back every write performed through the passed
     * `TransactionContext`.
     */
    transactions: boolean;
    /**
     * `SubscriptionRepository.findByTenantIdLocked` takes a row lock
     * (`SELECT ... FOR NO KEY UPDATE`) that serializes concurrent transactions
     * on the same tenant. Required for the transactional `enforceLimit()` path,
     * and for an add-on booking: a booking and the conclusion of a checkout
     * offer for one tenant take that lock, so whichever comes second reads
     * what the first wrote.
     */
    pessimisticLocking: boolean;
    /**
     * The adapter stack integrates with Postgres row-level security: the
     * `RlsBypassPort` frame lifts the installation's policies for what the
     * platform does across tenants, reads and writes alike. Informational —
     * nothing in the platform reads it, and the policies themselves remain
     * the installation's.
     */
    rowLevelSecurity: boolean;
    /** Advisory-lock support (`pg_advisory_*`). No platform path requires it today. */
    advisoryLocks: boolean;
}

/** Always-required slice: admin surface + transactions. */
export interface SaaSiCatPersistenceCore {
    /**
     * Absent where the schema leaves the SuperAdmin MFA table out
     * (`notAdopted: ['SuperAdminMfa']`); the application then passes its own
     * `MfaPort` in `adapters`, and a start without one is refused.
     */
    mfa?: PersistenceProvider<MfaPort>;
    audit: PersistenceProvider<AuditPort>;
    rlsBypass: PersistenceProvider<RlsBypassPort>;
    transactionRunner: PersistenceProvider<TransactionRunner>;
    /** First-run setup wizard (`SetupModule`). */
    superAdminProvisioning?: PersistenceProvider<SuperAdminProvisioningPort>;
    /** Read side for `<app> audit tail` and admin audit pages. */
    auditQuery?: PersistenceProvider<AuditQueryPort>;
    /** Aggregation for the admin stats dashboard. */
    auditStats?: PersistenceProvider<AuditStatsPort>;
    /**
     * The record of the applied configuration (`SettingsModule`). Optional so
     * an adapter written before it existed keeps working; without it the
     * platform says once at boot that it is not recording.
     */
    appliedSettings?: PersistenceProvider<AppliedSettingsPort>;
    /**
     * Where maintenance windows are kept (`maintenance` in
     * `SaaSiCatModule.forRoot`). Optional so an adapter written before it
     * existed keeps working; an installation that turns maintenance on without
     * one is refused at start-up.
     */
    maintenanceWindows?: PersistenceProvider<MaintenanceWindowPort>;
    /**
     * Where the reasons a tenant is held back are kept (`SC-ADM-062`): a
     * suspension, an overdue invoice, an ended subscription. Optional so an
     * adapter written before it existed still compiles; an installation that
     * serves tenants without one is refused at start-up, since a state that is
     * not recorded cannot be enforced.
     */
    tenantAccessHolds?: PersistenceProvider<TenantAccessHoldPort>;
    /**
     * Where the end of each subscription is kept, with the day its tenant's
     * data is deleted on (`SC-CANC-027`), and the day a tenant was told when
     * it confirmed its cancellation. Optional so an adapter written before
     * it existed still compiles; an installation that serves tenants without
     * one is refused at start-up, since a deletion day that is not recorded
     * cannot be told or kept.
     */
    subscriptionEnds?: PersistenceProvider<SubscriptionEndPort>;
    /**
     * Where the mark of the installation is kept (`SC-PRIV-021`): the
     * identifier the operator marked the database with, which a deletion
     * compares with its environment's before it erases anything. Optional so
     * an adapter written before it existed still compiles; an installation
     * that serves tenants without one is refused at start-up, since a brake
     * that cannot be read cannot hold.
     */
    installationMark?: PersistenceProvider<InstallationMarkPort>;
    /**
     * Where the record of each tenant's deletion is kept, with its subscriber
     * (`SC-PRIV-029`): what each store counted and when it confirmed, and the
     * subscriber's commercial record before and after. Optional so an adapter
     * written before it existed still compiles; an installation that serves
     * tenants without one is refused at start-up, since a deletion that cannot
     * be recorded cannot be proved.
     */
    tenantDeletions?: PersistenceProvider<TenantDeletionRecordPort>;
    /**
     * Where the record of each reduction of a subscriber is kept, with the
     * subscriber: what it set out to forget, and how it closed. Optional so an
     * adapter written before it existed still compiles.
     */
    subscriberShrinks?: PersistenceProvider<SubscriberShrinkRepository>;
    /**
     * Where the versions of the operator's terms are kept (`config/saas.yaml#terms`,
     * `SC-CFG-038`). Absent where the schema leaves `TermsVersion` out; an
     * installation that names terms without one is refused at start-up.
     */
    termsArchive?: PersistenceProvider<TermsArchivePort>;
}

/** Repositories for the entitlement/contract loop (`EntitlementModule`). */
export interface SaaSiCatPersistenceEntitlement {
    subscriptionRepository: PersistenceProvider<SubscriptionRepository>;
    planVersionRepository: PersistenceProvider<PlanVersionRepository>;
    subscriptionContractRepository?: PersistenceProvider<SubscriptionContractRepository>;
    /** The parties contracts are concluded with; required wherever contracts are written. */
    subscriberRepository?: PersistenceProvider<SubscriberRepository>;
    /**
     * A returning customer's subscriber joined into the one it had
     * (`SC-ADM-027`). Optional so an adapter written before it, or a schema
     * that leaves `SubscriberJoin` out, keeps working; without it, joining is
     * off — not offered and not served.
     */
    subscriberJoinRepository?: PersistenceProvider<SubscriberJoinRepository>;
    /** The charges a subscriber's contracts give rise to (`tenantBilling.chargeJournal`). */
    subscriberLedgerRepository?: PersistenceProvider<SubscriberLedgerRepository>;
    /** The invoices issued from those charges (`tenantBilling.chargeJournal.invoices`). */
    subscriptionInvoiceRepository?: PersistenceProvider<SubscriptionInvoiceRepository>;
    /** The invoices' documents, kept in the database (`chargeJournal.invoices.archive`). */
    subscriptionInvoiceArchive?: PersistenceProvider<InvoiceArchivePort>;
    /** Where each contract's confirmation stands (`chargeJournal.invoices.confirmations`). */
    contractConfirmationRepository?: PersistenceProvider<ContractConfirmationRepository>;
    /** The contracts' confirmations, kept in the database (`chargeJournal.invoices.confirmations.archive`). */
    contractConfirmationArchive?: PersistenceProvider<ContractConfirmationArchivePort>;
    /** The attempts to collect those invoices (`chargeJournal.invoices.collections`). */
    invoiceCollectionRepository?: PersistenceProvider<InvoiceCollectionRepository>;
    /**
     * The payments those collections brought, the credits and what pays them
     * out (`chargeJournal.invoices.payments`).
     */
    subscriberPaymentRepository?: PersistenceProvider<SubscriberPaymentRepository>;
    /**
     * The payment links mailed for an invoice, and the gateway pages it is paid
     * on by whoever follows one (`chargeJournal.invoices.paymentLinks`).
     * Optional so an adapter written before it keeps collecting; without it, no
     * link is mailed and no page is opened.
     */
    invoicePaymentLinkRepository?: PersistenceProvider<InvoicePaymentLinkRepository>;
    subscriptionBundleRepository?: PersistenceProvider<SubscriptionBundleRepository>;
    bundleRepository?: PersistenceProvider<BundleRepository>;
}

/**
 * Repositories for the editable catalog plane. A complete adapter can expose
 * this slice once and let the high-level Nest module wire `CatalogModule` and
 * `PublicCatalogModule` without consumer-owned forwarding modules.
 */
export interface SaaSiCatPersistenceCatalog {
    planRepository: PersistenceProvider<PlanRepository>;
    bundleRepository: PersistenceProvider<BundleRepository>;
    catalogEntryRepository?: PersistenceProvider<CatalogEntryRepository>;
    marketingProjectionRepository?: PersistenceProvider<MarketingProjectionRepository>;
    promotionRepository?: PersistenceProvider<PromotionRepository>;
    marketingSettingsRepository?: PersistenceProvider<MarketingSettingsRepository>;
}

/**
 * Standard tenant self-service persistence. `usageSnapshotPort` is optional:
 * the Nest high-level module derives it from registered `QuotaProvider`s when
 * the adapter does not provide a more specialized implementation.
 */
export interface SaaSiCatPersistenceTenantBilling {
    subscriptionUsagePort: PersistenceProvider<SubscriptionUsagePort>;
    subscriptionWritePort: PersistenceProvider<TenantSubscriptionWritePort>;
    usageSnapshotPort?: PersistenceProvider<UsageSnapshotPort>;
    /**
     * The record of what each subscriber was told (`tenantBilling.notices`).
     * Optional so an adapter written before it keeps working, and so a schema
     * without `SubscriptionNotice` can leave it out; an installation that
     * serves tenants without one, and names no record of its own, is refused
     * at start-up.
     */
    subscriptionNotices?: PersistenceProvider<SubscriptionNoticeRepository>;
    /**
     * The record of every retirement announcement. Optional so an adapter
     * written before it keeps working; an installation that lets an operator
     * retire versions without one is refused at start-up.
     */
    versionRetirements?: PersistenceProvider<VersionRetirementRepository>;
    /**
     * The record of every add-on retirement announcement. Optional so an
     * adapter written before it keeps working; without it, retiring an add-on
     * version is off, and retiring a plan version is not affected.
     */
    bundleVersionRetirements?: PersistenceProvider<BundleVersionRetirementRepository>;
    /**
     * The record of every feature withdrawal. Optional so an adapter written
     * before it keeps working; without it, withdrawing a feature is off.
     */
    featureWithdrawals?: PersistenceProvider<FeatureWithdrawalRepository>;
}

/**
 * The record of payment gateway callbacks and the payment methods they confirm
 * (`payments` in `SaaSiCatModule.forRoot`). Both are written on the transaction
 * a callback is handled on, so they come from the adapter that runs it.
 */
export interface SaaSiCatPersistencePayments {
    paymentEventLog: PersistenceProvider<PaymentEventLog>;
    subscriberPaymentMethodRepository: PersistenceProvider<SubscriberPaymentMethodRepository>;
}

/** Read/write backing for the standard SuperAdmin resource pages. */
export interface SaaSiCatPersistenceAdminResources {
    resources: PersistenceProvider<AdminResourcesPort>;
}

/**
 * Repositories for `PromoCodesModule.forRoot`. Field names match the module
 * options so the slice can be spread into the options object. The
 * app-semantic `firstTimeCustomerCheck` is deliberately NOT part of the
 * bundle — what counts as an existing customer is a consumer decision.
 */
export interface SaaSiCatPersistencePromo {
    promoCodeRepository: PersistenceProvider<PromoCodeRepository>;
    redemptionRepository: PersistenceProvider<PromoCodeRedemptionRepository>;
    validationLogRepository: PersistenceProvider<PromoCodeValidationLogRepository>;
    subscriptionLookup: PersistenceProvider<PromoSubscriptionLookup>;
    revenueAggregator: PersistenceProvider<PromoRevenueDeductionAggregator>;
    /** The slots a code keeps for checkouts; left out, no checkout holds one. */
    holdRepository?: PersistenceProvider<PromoCodeHoldRepository>;
}

/**
 * Aggregate persistence bundle. Produced by adapter factories such as
 * `prismaPersistence({ client })`; consumed by
 * `SaaSiCatModule.forRoot({ persistence })`. Fine-grained fields can still be
 * passed to per-domain `forRoot` options for custom compositions.
 */
export interface SaaSiCatPersistenceAdapter {
    capabilities: PersistenceCapabilities;
    core: SaaSiCatPersistenceCore;
    entitlement?: SaaSiCatPersistenceEntitlement;
    /** Editable plans, bundles, discovery review and marketing data. */
    catalog?: SaaSiCatPersistenceCatalog;
    /** Tenant subscription read/write adapters for the self-service API. */
    tenantBilling?: SaaSiCatPersistenceTenantBilling;
    /** Tenant, user, audit and subscription resources for the SuperAdmin UI. */
    adminResources?: SaaSiCatPersistenceAdminResources;
    promo?: SaaSiCatPersistencePromo;
    /** Payment gateway callbacks and subscriber payment methods. */
    payments?: SaaSiCatPersistencePayments;
    /** DB hydration of the plan catalog at boot (`PlanCatalogModule`). */
    planCatalogReadSink?: PersistenceProvider<PlanCatalogReadSink>;
    /** One-shot `saas.yaml → DB` import. */
    planCatalogImportSink?: PersistenceProvider<PlanCatalogImportSink>;
}

/** Options for capability assertions raised by platform modules at boot. */
export interface RequiredCapabilities {
    transactions?: boolean;
    pessimisticLocking?: boolean;
    rowLevelSecurity?: boolean;
    advisoryLocks?: boolean;
}

/**
 * Thrown when a persistence adapter does not provide a capability the
 * enabled platform feature set requires. Framework-free so both nest and
 * CLI surfaces can map it.
 */
export class PersistenceCapabilityError extends Error {
    readonly code = 'PERSISTENCE_CAPABILITY_MISSING';
    constructor(
        readonly missing: Array<keyof PersistenceCapabilities>,
        readonly requiredBy: string,
    ) {
        super(
            `${requiredBy} requires persistence capabilities the configured adapter does not provide: ` +
                `${missing.join(', ')}. Use an adapter/database that supports them or disable the feature.`,
        );
        this.name = 'PersistenceCapabilityError';
    }
}

/**
 * Validates declared capabilities against a feature's requirements. Throws
 * `PersistenceCapabilityError` listing every missing capability.
 */
export function assertPersistenceCapabilities(
    capabilities: PersistenceCapabilities,
    required: RequiredCapabilities,
    requiredBy: string,
): void {
    const missing = (Object.keys(required) as Array<keyof PersistenceCapabilities>).filter(
        (key) => required[key] && !capabilities[key],
    );
    if (missing.length > 0) {
        throw new PersistenceCapabilityError(missing, requiredBy);
    }
}
