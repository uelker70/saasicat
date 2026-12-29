// @saasicat/nest/billing — sub-entry for billing logic.
//
// Currently (P1 slice):
//   - billing-period:    periodEndAfter, initialPeriodWindow, periodEndWithMinLead
//   - version-diff:      classifyPlanDiff, classifyBundleVersionDiff
//   - require-feature:   @RequireFeature(...keys) decorator + REQUIRE_FEATURE_KEY
//   - plan-catalog-loader: loadPlanCatalogFromFile() / loadPlanCatalogFromString()
//   - PlanCatalogModule: NestJS module with forRoot({ sink }) + PLAN_CATALOG_SETTINGS_TOKEN
//                        and PLAN_CATALOG_SOURCE_TOKEN (plan-catalog-source)
//   - plan-helpers:      findPlan, getPlanOrThrow, getMarketedPlans,
//                        getPlanPriceNet/Gross, getPlanQuota,
//                        isFeatureInPlan, isFeaturePlannedOnly
//
// Later phases add: PlanVersionsService, plan version renewal/
// notification cron, TrialExpirationService.

export * from './billing-period.js';
export {
    RETIREMENT_LEAD_MONTHS,
    RETIREMENT_REPEAT_MONTHS,
    leavesTheVersionBy,
    retirementReach,
    rhythmAt,
    type RetirementReach,
    type RetiringSubscription,
} from './retirement-reach.js';
export {
    bundleRetirementReach,
    type BundleRetirementReach,
    type RetiringBooking,
} from './bundle-retirement-reach.js';
export * from './bundle-period.js';
export type { WindowAChangeOpens } from './scheduled-change.js';
export * from './bundle-price.js';
export * from './cancellation.js';
export type { PlanOfABooking } from './period-running-now.js';
export * from './version-diff.js';
export * from './version-publish.js';
export * from './version-renewal.js';
export * from './feature-guard-marker.js';
export * from './require-feature.decorator.js';
export * from './feature-guard.tokens.js';
export * from './feature.guard.js';
export * from './upsell.tokens.js';
export * from './catalog-bundle-upsell-resolver.js';
export * from './limit-exceeded.filter.js';
export * from './plan-catalog-loader.js';
export type { EnvironmentVariables } from './plan-catalog-environment.js';
export * from './plan-catalog.module.js';
export { TAX_TREATMENTS_TOKEN } from '../tax/tax.tokens.js';
export {
    TaxTreatments,
    contractTaxPeriod,
    type AppliedTax,
    type TaxPeriod,
} from '../tax/tax-treatments.js';
export {
    givenPlanCatalogSource,
    type PlanCatalogOrigin,
    type PlanCatalogSource,
} from './plan-catalog-source.js';
export {
    buildPlanCatalogFromSnapshot,
    type PlanCatalogBuildSettings,
} from './plan-catalog-from-snapshot.js';
export {
    PLAN_CATALOG_IMPORT_SINK_TOKEN,
    PlanCatalogImporterService,
} from './plan-catalog-importer.service.js';
export {
    PlanCatalogImporterModule,
    type PlanCatalogImporterModuleOptions,
    type PlanCatalogImporterControllerConfig,
} from './plan-catalog-importer.module.js';
export {
    buildPlanCatalogImporterController,
    PlanCatalogImportDto,
} from './plan-catalog-importer.controller.js';
export * from './plan-helpers.js';
export * from './feature-ui-registry.tokens.js';
export * from './public-catalog.controller.js';
export * from './public-catalog.module.js';
export {
    PUBLIC_CATALOG_BUNDLE_REPOSITORY_TOKEN,
    PUBLIC_CATALOG_MARKETING_REPOSITORY_TOKEN,
} from './public-catalog.tokens.js';
export * from './tenant-billing.tokens.js';
export * from './composed-tenant-auth.guard.js';
export * from './tenant-admin.guard.js';
export * from './billing-permission.guard.js';
export * from './self-service-policy.js';
export * from './proration.js';
export * from './plan-change-preview.service.js';
export type { CycleDirection, PlanDirection } from './plan-change-direction.js';
export { PlansAheadService, type PlansAhead, type PlansAheadSubject } from './plans-ahead.js';
export { PlanStepsWaitedForService, type DuePlanSteps } from './plan-steps-waited-for.service.js';
export type { PlanAhead, PlanBeside, PlanInRhythm, PlanInRhythmAhead } from './add-on-fits-plan.js';
export * from './version-offer.service.js';
export * from './version-switch.service.js';
export { VersionNoticeService, type VersionNoticeRun } from './version-notice.service.js';
export {
    SubscriptionEndService,
    type LandedSubscription,
    type SubscriptionEndRun,
} from './subscription-end.service.js';
export { SubscriptionEndCron } from './subscription-end.cron.js';
export {
    SubscriptionReturnService,
    type PlanChargeOfAConclusion,
    type PlanConcluded,
    type ProrationWithDays,
    type SubscriptionReturnChoice,
    type SubscriptionReturnPreview,
    type SubscriptionReturnPreviewWithDays,
    type SubscriptionReturnRefused,
    type SubscriptionReturnTerms,
    type SubscriptionReturnTermsWithDays,
    type SubscriptionReturned,
    type SubscriptionReturnedWithDays,
} from './subscription-return.service.js';
export { DeletionReminderService, type DeletionReminderRun } from './deletion-reminder.service.js';
export {
    InstallationMarkService,
    type InstallationMarkOutcome,
    type InstallationMarkWriteOptions,
} from './deletion/installation-mark.service.js';
export {
    DELETION_CLAIM_LEASE_MS,
    DELETION_STEP_TIMEOUT_MS,
    TenantDeletionService,
    type TenantDeletionRun,
} from './deletion/tenant-deletion.service.js';
export { TenantDeletionReadingService } from './deletion/tenant-deletion-reading.service.js';
export { TenantOperatorDeletionService } from './deletion/tenant-operator-deletion.service.js';
export type { OperatorDeletionConfirmation } from './deletion/operator-deletion-confirmation.js';
export type { TenantToDelete } from './deletion/operator-deletion-preview.js';
export { TenantDeletionResumeService } from './deletion/tenant-deletion-resume.service.js';
export type { DeletionResumptionConfirmation } from './deletion/tenant-deletion-resumption.js';
export { SubscriberShrinkReadingService } from './deletion/subscriber-shrink-reading.service.js';
export {
    SHRINK_CLAIM_LEASE_MS,
    SHRINK_GATEWAY_TIMEOUT_MS,
    SubscriberShrinkService,
    type SubscriberShrinkRun,
} from './deletion/subscriber-shrink.service.js';
export {
    SubscriberClaimsReadingService,
    type SubscriberClaimsReading,
} from './deletion/subscriber-claims-reading.service.js';
export {
    KEEP_REPORT_READ_TIMEOUT_MS,
    TenantKeepReadingService,
} from './deletion/tenant-keep-reading.service.js';
export {
    DeleteTenantNowDto,
    TenantDeletionAdminModule,
    type TenantDeletionAdminModuleOptions,
} from './deletion/tenant-deletion-admin.module.js';
export {
    SubscriptionCancellationService,
    type CancellationProjection,
    type DeclaredCancellation,
    type ProjectedCancellation,
    type ShownCancellation,
} from './subscription-cancellation.service.js';
export { TrialEndService } from './trial-end.service.js';
export {
    TrialConversionService,
    type AddOnEndedByAConversion,
    type ContractOfAConvertedTrial,
    type TrialConversionOptions,
    type TrialConverted,
} from './trial-conversion.service.js';
export { VersionNoticeCron } from './version-notice.cron.js';
export {
    VersionRetirementService,
    type RetirementNoticeRun,
} from './version-retirement.service.js';
export { BundleRetirementMoveService } from './bundle-retirement-move.service.js';
export { BundleRetirementSwitchService } from './bundle-retirement-switch.service.js';
export { BundleRetirementReminderService } from './bundle-retirement-reminder.service.js';
export { BundleVersionRetirementService } from './bundle-version-retirement.service.js';
export { BundleVersionOfferService } from './bundle-version-offer.service.js';
export {
    AddOnListTaxService,
    type AddOnListRow,
    type AddOnListRowTaxed,
} from './add-on-list-tax.service.js';
export { BundleVersionSwitchService } from './bundle-version-switch.service.js';
export {
    BundleVersionSwitchRunService,
    type BundleVersionSwitchRun,
} from './bundle-version-switch-run.service.js';
export { BundleVersionNoticeService } from './bundle-version-notice.service.js';
export { ContractsUnderRetirementService } from './contracts-under-retirement.service.js';
export { SubscriptionsWithoutContractService } from './subscriptions-without-contract.service.js';
export { ChangesNotMadeService } from './changes-not-made.service.js';
export {
    SubscriptionsWithoutContractModule,
    type SubscriptionsWithoutContractModuleOptions,
} from './subscriptions-without-contract.module.js';
export { AnnouncedMoveService } from './announced-move.service.js';
export { RetirementMoveService } from './retirement-move.service.js';
export { RetirementReminderService } from './retirement-reminder.service.js';
export { RetirementSwitchService, type OpenRetirementSwitch } from './retirement-switch.service.js';
export {
    VersionRetirementAdminModule,
    type VersionRetirementAdminModuleOptions,
} from './version-retirement-admin.module.js';
export * from './dto/version-retirement.dto.js';
export {
    FeatureWithdrawalService,
    type FeatureWithdrawalAnnouncement,
    type FeatureWithdrawalNoticeRun,
} from './feature-withdrawal.service.js';
export { EndAtOnceService, type EndAtOnceConfirmation } from './end-at-once.service.js';
export { CoveredAddOnEndService } from './end-covered-add-ons.js';
export {
    AddOnsBesideAChangeService,
    type AddOnsEndedWithAConclusion,
    type AddOnsToEndWithAConclusion,
    type VersionChangeBesideAddOns,
} from './add-ons-beside-a-change.service.js';
export { FeatureWithdrawalTenantController } from './feature-withdrawal-tenant.controller.js';
export { TenantAccessStateController } from './tenant-access-state.controller.js';
export { TenantDataExportController } from './tenant-data-export.controller.js';
export { TenantKeepController } from './tenant-keep.controller.js';
export { TenantSubscriptionReturnController } from './tenant-subscription-return.controller.js';
export { SubscriptionReturnDto } from './dto/subscription-return.dto.js';
export { TenantDataExportService } from './tenant-data-export.service.js';
export { TenantExportDeliveryService } from './tenant-export-delivery.service.js';
export {
    FeatureWithdrawalContractService,
    type ReductionsRecorded,
} from './feature-withdrawal-contract.service.js';
export {
    FeatureWithdrawalAdminModule,
    type FeatureWithdrawalAdminModuleOptions,
} from './feature-withdrawal-admin.module.js';
export * from './dto/feature-withdrawal.dto.js';
export * from './pending-plan-materialization.service.js';
export * from './contract-freeze.tokens.js';
export * from './subscription-contract-freeze.service.js';
export * from './contract-refresh.js';
export * from './contract-refresh.service.js';
export {
    SubscriberAccountModule,
    type SubscriberAccountModuleOptions,
} from './charges/subscriber-account.module.js';
export { SubscriberAccountService } from './charges/subscriber-account.service.js';
export { SubscriberChargeService } from './charges/subscriber-charge.service.js';
export {
    SubscriptionInvoiceService,
    type InvoiceHold,
    type SubscriptionInvoiceRun,
} from './invoices/subscription-invoice.service.js';
export { SubscriptionInvoiceCron } from './invoices/subscription-invoice.cron.js';
export { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './invoices/subscription-invoice.tokens.js';
export { InvoiceOperationCheck, installationOperationProblem } from './invoices/invoicing-start.js';
export {
    INVOICE_DELIVERY_LEASE_MS,
    INVOICE_DOCUMENT_TIMEOUT_MS,
    InvoiceDocumentService,
    invoiceDocumentChecksum,
    type InvoiceDeliveryRun,
    type InvoiceDocumentRun,
} from './invoices/invoice-document.service.js';
export {
    ContractRegisterQueryDto,
    InvoiceDocumentModule,
    type InvoiceDocumentModuleOptions,
} from './invoices/invoice-document.module.js';
export {
    INVOICE_COLLECTION_TIMEOUT_MS,
    InvoiceCollectionService,
    type InvoiceCollectionRun,
} from './invoices/invoice-collection.service.js';
export {
    INVOICE_COLLECTION_REPOSITORY_TOKEN,
    INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN,
    SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN,
} from './invoices/invoice-collection.tokens.js';
export {
    INVOICE_CANCELLED_AUDIT_ACTION,
    InvoiceCancellationService,
    invoiceCancellationAudit,
    type CancelledInvoice,
    type InvoiceCancellationPlan,
} from './invoices/invoice-cancellation.service.js';
export {
    CancelInvoiceDto,
    InvoiceCancellationModule,
    InvoiceLineOwedDto,
    InvoiceSubscriberCorrectionsDto,
    type InvoiceCancellationModuleOptions,
} from './invoices/invoice-cancellation.module.js';
export { InvoiceWaysToPay, type WaysToPay } from './invoices/invoice-ways-to-pay.js';
export {
    INVOICE_WRITTEN_OFF_AUDIT_ACTION,
    InvoiceWriteOffService,
    invoiceWriteOffAudit,
    type WrittenOffInvoice,
} from './invoices/invoice-write-off.service.js';
export {
    InvoiceWriteOffModule,
    WriteOffInvoiceDto,
    type InvoiceWriteOffModuleOptions,
} from './invoices/invoice-write-off.module.js';
export {
    INVOICE_PAYMENT_LINK_SENT_AUDIT_ACTION,
    InvoicePaymentLinkService,
    PAYMENT_LINK_MAIL_TIMEOUT_MS,
    invoicePaymentLinkAudit,
    type SentPaymentLink,
} from './invoices/invoice-payment-link.service.js';
export {
    InvoicePaymentLinkUseService,
    PAYMENT_LINK_ANSWER_TIMEOUT_MS,
} from './invoices/invoice-payment-link-use.service.js';
export { InvoicePaymentLinkController } from './invoices/invoice-payment-link.controller.js';
export {
    InvoicePaymentLinkModule,
    type InvoicePaymentLinkModuleOptions,
} from './invoices/invoice-payment-link.module.js';
export {
    INVOICES_EXPORTED_AUDIT_ACTION,
    InvoiceExportService,
    invoiceExportAudit,
    type InvoiceExportArchive,
    type InvoiceExportRequest,
} from './invoices/invoice-export.service.js';
export {
    InvoicePaymentPageInquiry,
    type PaymentPageInquiry,
} from './invoices/invoice-payment-page-inquiry.js';
export {
    InvoicePaymentService,
    type RecordedCollectionOutcome,
    type SettledPageOutcome,
} from './invoices/invoice-payment.service.js';
export { WriteOffTakingBackService } from './invoices/write-off-taking-back.service.js';
export {
    SubscriberCreditService,
    type RecordedPayout,
} from './invoices/subscriber-credit.service.js';
export {
    RecordSubscriberPayoutDto,
    SubscriberCreditModule,
    type SubscriberCreditModuleOptions,
} from './invoices/subscriber-credit.module.js';
export {
    RECONCILIATION_PAGE_SIZE,
    SubscriberReconciliationService,
    type ClosedCase,
} from './invoices/subscriber-reconciliation.service.js';
export {
    CloseReconciliationCaseDto,
    ReconciliationListQuery,
    SubscriberReconciliationModule,
    type SubscriberReconciliationModuleOptions,
} from './invoices/subscriber-reconciliation.module.js';
export { OpenItemsService } from './invoices/open-items.service.js';
export {
    OverdueInvoiceService,
    type OverdueInvoiceRun,
} from './invoices/overdue-invoice.service.js';
export { TenantInvoiceService } from './invoices/tenant-invoice.service.js';
export {
    TenantInvoiceListQuery,
    TenantInvoicesController,
} from './invoices/tenant-invoices.controller.js';
export {
    OpenCreditsQueryDto,
    OpenInvoicesQueryDto,
    OpenItemsModule,
    type OpenItemsModuleOptions,
} from './invoices/open-items.module.js';
export {
    INVOICE_ARCHIVE_TOKEN,
    INVOICE_MAIL_PORT_TOKEN,
    INVOICE_RENDERER_TOKEN,
} from './invoices/invoice-document.tokens.js';
export { ContractConfirmationService } from './confirmations/contract-confirmation.service.js';
export {
    ContractRegisterService,
    type ContractRegisterQuery,
    type ContractRegisterTenantLookup,
} from './confirmations/contract-register.service.js';
export {
    CONTRACT_CONFIRMATION_ARCHIVE_TOKEN,
    CONTRACT_CONFIRMATION_RENDERER_TOKEN,
    CONTRACT_CONFIRMATION_REPOSITORY_TOKEN,
} from './confirmations/contract-confirmation.tokens.js';
export { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from './charges/subscriber-charge.tokens.js';
export * from './trial-carryover.js';
export * from './dto/tenant-billing.dto.js';
export * from './dto/onboarding-subscription.dto.js';
// The bundle-store request bodies, beside the plan ones they sit next to on
// the same surface. A consumer writing its own controller needs the same
// decorators the platform's route validates with, rather than a copy that
// drifts.
export * from './dto/subscription-bundles.dto.js';
export * from './tenant-billing.controller.js';
export * from './tenant-billing.module.js';
export * from './configurator-catalog-builder.js';
export * from './subscription-bundles.tokens.js';
export * from './subscription-bundles.service.js';
export { BOOKING_ATTEMPTS, BookingLock, StandingMoved } from './booking-lock.js';
export { ContractAheadService, type ContractAhead } from './contract-ahead.service.js';
export { DiscountsAsCharged } from './discounts-as-charged.js';
export {
    OnboardingAddOnsService,
    type ActivationWritten,
    type OnboardingAddOnsBooked,
} from './onboarding-add-ons.service.js';
export * from './subscription-bundle-preview.service.js';
export * from './subscription-bundles.module.js';
export * from './tenant-subscription-bundles.controller.js';
