// @saasicat/adapter-prisma — Prisma + PostgreSQL persistence adapter for the
// SaaS platform ports. Targets the canonical schema from
// `@saasicat/spec` prisma-fragments.
//
// Contents:
//   - prismaPersistence() — the aggregate SaaSiCatPersistenceAdapter bundle
//     for `SaaSiCatModule.forRoot({ persistence })`.
//   - PRISMA_CLIENT_TOKEN + PrismaLike/PrismaTxLike — DI token + structural
//     sub-interfaces for consumer PrismaService bindings.
//   - Individual adapters for manual wiring: MFA, audit (write/query/stats),
//     RLS bypass, transaction runner, subscription/plan-version/promo
//     repositories, SuperAdmin bootstrap, plan-catalog sinks.
//   - Catalog plane, subscription-contract and tenant-billing adapters. They
//     are included in prismaPersistence() and also exported individually.

export {
    PRISMA_CLIENT_TOKEN,
    type DecimalLike,
    type PrismaLike,
    type PrismaTxLike,
} from './prisma-client-token.js';
export { prismaPersistence, type PrismaPersistenceOptions } from './prisma-persistence.js';
export {
    PRISMA_SCHEMA_OPTIONS_TOKEN,
    createPrismaPlanBindingResolver,
    getPrismaDelegate,
    resolvePrismaSchemaOptions,
    type PrismaPlanBindingMode,
    type PrismaPlanBindingOptions,
    type PrismaPlanBindingResolver,
    type PrismaPlanDelegateOptions,
    type PrismaSchemaOptions,
    type PrismaTenantSubscriptionOptions,
    type ResolvedPrismaSchemaOptions,
} from './prisma-plan-binding.js';
export {
    PRISMA_TRANSACTION_OPTIONS_TOKEN,
    PrismaTransactionRunner,
    type PrismaTransactionOptions,
} from './prisma-transaction-runner.adapter.js';
export { PrismaMfaAdapter } from './prisma-mfa.adapter.js';
export { PrismaAuditAdapter, buildActorTag } from './prisma-audit.adapter.js';
export { PrismaAuditQueryAdapter } from './prisma-audit-query.adapter.js';
export { PrismaAuditStatsAdapter } from './prisma-audit-stats.adapter.js';
export {
    PrismaAdminResourcesAdapter,
    type PrismaAdminResourcesOptions,
} from './prisma-admin-resources.adapter.js';
export { AsyncLocalRlsBypassAdapter } from './async-local-rls-bypass.adapter.js';
export { DEFAULT_RLS_BYPASS_SETTING, PrismaRlsBypass } from './prisma-rls-bypass.js';
export { PrismaSubscriptionRepository } from './prisma-subscription.repository.js';
export { PrismaSubscriptionUsageAdapter } from './prisma-subscription-usage.adapter.js';
export { PrismaSubscriptionBundleRepository } from './prisma-subscription-bundle.repository.js';
export { PrismaTenantSubscriptionWriteAdapter } from './prisma-tenant-subscription-write.adapter.js';
export { PrismaPlanVersionRepository } from './prisma-plan-version.repository.js';
export { PrismaPromoCodeRepository } from './prisma-promo-code.repository.js';
export { PrismaPromoCodeHoldRepository } from './prisma-promo-code-hold.repository.js';
export { PrismaPromoCodeRedemptionRepository } from './prisma-promo-code-redemption.repository.js';
export { PrismaPromoCodeValidationLogRepository } from './prisma-promo-code-validation-log.repository.js';
export { PrismaPromoSubscriptionLookup } from './prisma-promo-subscription-lookup.adapter.js';
export { ZeroPromoRevenueDeductionAggregator } from './zero-promo-revenue-aggregator.adapter.js';
export {
    PASSWORD_HASHER_TOKEN,
    PrismaSuperAdminBootstrapAdapter,
} from './prisma-super-admin-bootstrap.adapter.js';
export { PrismaPlanCatalogReadSink } from './prisma-plan-catalog-read-sink.adapter.js';
export { PrismaPlanCatalogImportSink } from './prisma-plan-catalog-import-sink.adapter.js';
// Catalog plane (CatalogModule) + V3 contract log.
export { PrismaPlanRepository } from './prisma-plan.repository.js';
export { PrismaBundleRepository } from './prisma-bundle.repository.js';
export { PrismaCatalogEntryRepository } from './prisma-catalog-entry.repository.js';
export { PrismaMarketingProjectionRepository } from './prisma-marketing-projection.repository.js';
export { PrismaMarketingSettingsRepository } from './prisma-marketing-settings.repository.js';
export { PrismaPromotionRepository } from './prisma-promotion.repository.js';
export { PrismaSubscriptionContractRepository } from './prisma-subscription-contract.repository.js';
export { PrismaPaymentEventLog } from './prisma-payment-event-log.adapter.js';
export { PrismaSubscriberLedgerRepository } from './prisma-subscriber-ledger.repository.js';
export { PrismaSubscriptionInvoiceRepository } from './prisma-subscription-invoice.repository.js';
export { PrismaInvoiceArchive } from './prisma-invoice-archive.js';
export { PrismaTermsArchive } from './prisma-terms-archive.js';
export { PrismaContractConfirmationRepository } from './prisma-contract-confirmation.repository.js';
export { PrismaContractConfirmationArchive } from './prisma-contract-confirmation-archive.js';
export { PrismaInvoiceCollectionRepository } from './prisma-invoice-collection.repository.js';
export { PrismaInvoicePaymentLinkRepository } from './prisma-invoice-payment-link.repository.js';
export { PrismaSubscriberPaymentRepository } from './prisma-subscriber-payment.repository.js';
export { PrismaSubscriberPaymentMethodRepository } from './prisma-subscriber-payment-method.repository.js';
export { PrismaSubscriberRepository } from './prisma-subscriber.repository.js';
export { PrismaSubscriberJoinRepository } from './prisma-subscriber-join.repository.js';
export { PrismaAppliedSettingsRepository } from './prisma-applied-settings.repository.js';
export { PrismaMaintenanceWindowRepository } from './prisma-maintenance-window.repository.js';
export { PrismaInstallationMarkRepository } from './prisma-installation-mark.repository.js';
export { PrismaTenantAccessHoldRepository } from './prisma-tenant-access-hold.repository.js';
export { PrismaSubscriptionEndRepository } from './prisma-subscription-end.repository.js';
export { PrismaTenantDeletionRepository } from './prisma-tenant-deletion.repository.js';
export { PrismaSubscriberShrinkRepository } from './prisma-subscriber-shrink.repository.js';
export { PrismaSubscriptionNoticeRepository } from './prisma-subscription-notice.repository.js';
export { PrismaVersionRetirementRepository } from './prisma-version-retirement.repository.js';
export { PrismaBundleVersionRetirementRepository } from './prisma-bundle-version-retirement.repository.js';
export { PrismaFeatureWithdrawalRepository } from './prisma-feature-withdrawal.repository.js';
export { type PrismaModelDelegateLike } from './prisma-client-token.js';
export * from './admin-resources-schema.js';
