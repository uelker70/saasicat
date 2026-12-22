// @saasicat/adapter-drizzle — Drizzle + PostgreSQL persistence adapter for
// the SaaS platform ports. Targets the canonical schema from
// `@saasicat/spec` (reference SQL / prisma-fragments) and passes the same
// `@saasicat/persistence-testing` contract as `@saasicat/adapter-prisma`.
//
// Contents:
//   - drizzlePersistence() — the aggregate SaaSiCatPersistenceAdapter bundle
//     for `SaaSiCatModule.forRoot({ persistence })`.
//   - DRIZZLE_DB_TOKEN + DrizzleClient — DI token + driver-independent db
//     type for manual wiring.
//   - Individual adapters and the query-side table map (`schema.js`).

export { DRIZZLE_DB_TOKEN, type DrizzleClient } from './client.js';
export { drizzlePersistence, type DrizzlePersistenceOptions } from './drizzle-persistence.js';
export * as saasicatSchema from './schema.js';
export {
    DRIZZLE_TRANSACTION_OPTIONS_TOKEN,
    DrizzleTransactionRunner,
    type DrizzleTransactionOptions,
} from './drizzle-transaction-runner.adapter.js';
export { DrizzleMfaAdapter } from './drizzle-mfa.adapter.js';
export { DrizzleAuditAdapter, buildActorTag } from './drizzle-audit.adapter.js';
export { DrizzleAuditQueryAdapter } from './drizzle-audit-query.adapter.js';
export { DrizzleAuditStatsAdapter } from './drizzle-audit-stats.adapter.js';
export { AsyncLocalRlsBypassAdapter } from './async-local-rls-bypass.adapter.js';
export { DrizzleSubscriptionRepository } from './drizzle-subscription.repository.js';
export { DrizzlePlanRepository } from './drizzle-plan.repository.js';
export { DrizzlePlanVersionRepository } from './drizzle-plan-version.repository.js';
export { DrizzleSubscriptionContractRepository } from './drizzle-subscription-contract.repository.js';
export { DrizzlePaymentEventLog } from './drizzle-payment-event-log.adapter.js';
export { DrizzleSubscriberLedgerRepository } from './drizzle-subscriber-ledger.repository.js';
export { DrizzleSubscriptionInvoiceRepository } from './drizzle-subscription-invoice.repository.js';
export { DrizzleInvoiceArchive } from './drizzle-invoice-archive.js';
export { DrizzleTermsArchive } from './drizzle-terms-archive.js';
export { DrizzleContractConfirmationRepository } from './drizzle-contract-confirmation.repository.js';
export { DrizzleContractConfirmationArchive } from './drizzle-contract-confirmation-archive.js';
export { DrizzleInvoiceCollectionRepository } from './drizzle-invoice-collection.repository.js';
export { DrizzleInvoicePaymentLinkRepository } from './drizzle-invoice-payment-link.repository.js';
export { DrizzleSubscriberPaymentRepository } from './drizzle-subscriber-payment.repository.js';
export { DrizzleSubscriberPaymentMethodRepository } from './drizzle-subscriber-payment-method.repository.js';
export { DrizzleSubscriberRepository } from './drizzle-subscriber.repository.js';
export { DrizzleSubscriberJoinRepository } from './drizzle-subscriber-join.repository.js';
export { DrizzleSubscriptionUsageAdapter } from './drizzle-subscription-usage.adapter.js';
export { DrizzleTenantSubscriptionWrite } from './drizzle-tenant-subscription-write.adapter.js';
export { DrizzlePromoCodeRepository } from './drizzle-promo-code.repository.js';
export { DrizzlePromoCodeHoldRepository } from './drizzle-promo-code-hold.repository.js';
export { DrizzleBundleRepository } from './drizzle-bundle.repository.js';
export { DrizzleSubscriptionBundleRepository } from './drizzle-subscription-bundle.repository.js';
export { DrizzlePromoCodeRedemptionRepository } from './drizzle-promo-code-redemption.repository.js';
export { DrizzlePromoCodeValidationLogRepository } from './drizzle-promo-code-validation-log.repository.js';
export { DrizzlePromoSubscriptionLookup } from './drizzle-promo-subscription-lookup.adapter.js';
export { ZeroPromoRevenueDeductionAggregator } from './zero-promo-revenue-aggregator.adapter.js';
export {
    PASSWORD_HASHER_TOKEN,
    DrizzleSuperAdminBootstrapAdapter,
} from './drizzle-super-admin-bootstrap.adapter.js';
export { DrizzlePlanCatalogReadSink } from './drizzle-plan-catalog-read-sink.adapter.js';
export { DrizzlePlanCatalogImportSink } from './drizzle-plan-catalog-import-sink.adapter.js';
export { DrizzleAppliedSettingsRepository } from './drizzle-applied-settings.repository.js';
export { DrizzleMaintenanceWindowRepository } from './drizzle-maintenance-window.repository.js';
export { DrizzleInstallationMarkRepository } from './drizzle-installation-mark.repository.js';
export { DrizzleTenantAccessHoldRepository } from './drizzle-tenant-access-hold.repository.js';
export { DrizzleSubscriptionEndRepository } from './drizzle-subscription-end.repository.js';
export { DrizzleTenantDeletionRepository } from './drizzle-tenant-deletion.repository.js';
export { DrizzleSubscriberShrinkRepository } from './drizzle-subscriber-shrink.repository.js';
export { DrizzleSubscriptionNoticeRepository } from './drizzle-subscription-notice.repository.js';
export { DrizzleVersionRetirementRepository } from './drizzle-version-retirement.repository.js';
export { DrizzleBundleVersionRetirementRepository } from './drizzle-bundle-version-retirement.repository.js';
export { DrizzleFeatureWithdrawalRepository } from './drizzle-feature-withdrawal.repository.js';
