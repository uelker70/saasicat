import {
    type CanActivate,
    type DynamicModule,
    type ForwardReference,
    Logger,
    Module,
    type Provider,
    type Type,
} from '@nestjs/common';
import { installationIdentifierProblem } from '@saasicat/core';
import { planCatalogSchema } from '@saasicat/spec';

import { ADMIN_AUDIT_QUERY_PORT_TOKEN } from '../admin/admin.tokens.js';
import { asProvider, type ProviderSpec } from '../core/di.js';
import type {
    AuditQueryPort,
    BundleRepository,
    BundleVersionRetirementRepository,
    FeatureWithdrawalRepository,
    PlanCatalogSettings,
    PlanRepository,
    SubscriberContactField,
    SubscriberLedgerRepository,
    SubscriberJoinRepository,
    SubscriberRepository,
    SubscriptionBundleRepository,
    SubscriptionContractRepository,
    SubscriptionInvoiceRepository,
    InstallationMarkPort,
    InvoiceArchivePort,
    InvoiceCollectionRepository,
    SubscriberPaymentRepository,
    InvoiceMailPort,
    InvoicePaymentLinkRepository,
    InvoiceRenderer,
    ContractConfirmationArchivePort,
    ContractConfirmationRenderer,
    ContractConfirmationRepository,
    SubscriptionNoticePort,
    SubscriptionEndPort,
    SubscriptionNoticeRepository,
    SubscriptionUsagePort,
    TenantDataExportPort,
    SubscriberShrinkRepository,
    TenantDeletionRecordPort,
    TenantEraser,
    TenantExportDeliveredByTheApplication,
    TenantKeepReportPort,
    TenantSubscriptionWritePort,
    TransactionRunner,
    UsageSnapshotPort,
    VersionRetirementRepository,
} from '@saasicat/core';
import { subscriberProviders } from '../subscriber/subscriber.module.js';
import { SUBSCRIBER_JOIN_REPOSITORY_TOKEN } from '../subscriber/subscriber.tokens.js';
import { SubscriptionContractService } from '../subscription-contract/subscription-contract.service.js';
import {
    CONTRACT_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
} from '../subscription-contract/subscription-contract.tokens.js';
import { BillingPermissionGuard } from './billing-permission.guard.js';
import { ChangesNotMadeService } from './changes-not-made.service.js';
import {
    installationMarksNotWired,
    installationNotNamed,
} from './deletion/installation-mark-option.js';
import { InstallationMarkService } from './deletion/installation-mark.service.js';
import {
    deletionRecordsNotWired,
    shrinkRecordsNotWired,
    deletionSubscribersNotWired,
    deletionTransactionsNotWired,
    erasersRefused,
    isListedInPlace,
    keepReportNotWired,
    tenantErasersProblem,
} from './deletion/tenant-deletion-option.js';
import { SubscriberClaimsReadingService } from './deletion/subscriber-claims-reading.service.js';
import { SubscriberShrinkService } from './deletion/subscriber-shrink.service.js';
import { SubscriberShrinkReadingService } from './deletion/subscriber-shrink-reading.service.js';
import { TenantDeletionReadingService } from './deletion/tenant-deletion-reading.service.js';
import { TenantDeletionResumeService } from './deletion/tenant-deletion-resume.service.js';
import { TenantDeletionService } from './deletion/tenant-deletion.service.js';
import { TenantOperatorDeletionService } from './deletion/tenant-operator-deletion.service.js';
import { TenantKeepReadingService } from './deletion/tenant-keep-reading.service.js';
import { ComposedTenantAuthGuard } from './composed-tenant-auth.guard.js';
import { TenantAdminGuard } from './tenant-admin.guard.js';
import { TenantAccessStateController } from './tenant-access-state.controller.js';
import { TenantBillingController } from './tenant-billing.controller.js';
import { TenantDataExportController } from './tenant-data-export.controller.js';
import { TenantKeepController } from './tenant-keep.controller.js';
import { TenantDataExportService } from './tenant-data-export.service.js';
import { TenantExportDeliveryService } from './tenant-export-delivery.service.js';
import {
    declaresAnotherDeliverer,
    deliversItsOwnExport,
    exportDeliveredByNobody,
    exportNotWired,
} from './tenant-export-option.js';
import { PlanChangePreviewService } from './plan-change-preview.service.js';
import { VersionOfferService } from './version-offer.service.js';
import { VersionSwitchService } from './version-switch.service.js';
import { SubscriptionCancellationService } from './subscription-cancellation.service.js';
import { VersionNoticeCron } from './version-notice.cron.js';
import { ContractsUnderRetirementService } from './contracts-under-retirement.service.js';
import { SubscriptionsWithoutContractService } from './subscriptions-without-contract.service.js';
import { RetirementMoveService } from './retirement-move.service.js';
import { RetirementReminderService } from './retirement-reminder.service.js';
import { RetirementSwitchService } from './retirement-switch.service.js';
import { BundleRetirementMoveService } from './bundle-retirement-move.service.js';
import { BundleRetirementSwitchService } from './bundle-retirement-switch.service.js';
import { BundleRetirementReminderService } from './bundle-retirement-reminder.service.js';
import { BundleVersionNoticeService } from './bundle-version-notice.service.js';
import { BundleVersionOfferService } from './bundle-version-offer.service.js';
import { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import { BundleVersionSwitchService } from './bundle-version-switch.service.js';
import { BundleVersionRetirementService } from './bundle-version-retirement.service.js';
import { FeatureWithdrawalService } from './feature-withdrawal.service.js';
import { FeatureWithdrawalContractService } from './feature-withdrawal-contract.service.js';
import { EndAtOnceService } from './end-at-once.service.js';
import { CoveredAddOnEndService } from './end-covered-add-ons.js';
import { AddOnsBesideAChangeService } from './add-ons-beside-a-change.service.js';
import { AnnouncedMoveService } from './announced-move.service.js';
import { BookingLock } from './booking-lock.js';
import { ContractAheadService } from './contract-ahead.service.js';
import { DiscountsAsCharged } from './discounts-as-charged.js';
import { OnboardingAddOnsService } from './onboarding-add-ons.service.js';
import { FeatureWithdrawalTenantController } from './feature-withdrawal-tenant.controller.js';
import type { AddOnsAhead } from './add-on-fits-plan.js';
import {
    BUNDLE_DELETION_CHECK_TOKEN,
    BUNDLE_REPOSITORY_TOKEN,
    PLAN_REPOSITORY_TOKEN,
    PLAN_VERSION_ENDING_CHECK_TOKEN,
} from '../catalog/catalog.tokens.js';
import { PlanStepsWaitedForService } from './plan-steps-waited-for.service.js';
import { PlansAheadService } from './plans-ahead.js';
import { VersionNoticeService } from './version-notice.service.js';
import { SubscriptionEndService } from './subscription-end.service.js';
import { SubscriptionReturnService } from './subscription-return.service.js';
import { TenantSubscriptionReturnController } from './tenant-subscription-return.controller.js';
import { SubscriptionEndCron } from './subscription-end.cron.js';
import { DeletionReminderService } from './deletion-reminder.service.js';
import { movedNoticeOptionsIn, noticeRecordNotWired, noticesNotWired } from './notice-sender.js';
import {
    describeCatalogProblem,
    tenantBillingSectionProblems,
} from './plan-catalog-schema-check.js';
import { TrialConversionContractService } from './trial-conversion-contract.service.js';
import { TrialConversionReadingService } from './trial-conversion-reading.service.js';
import { TrialConversionService } from './trial-conversion.service.js';
import { TrialEndService } from './trial-end.service.js';
import {
    VersionRetirementService,
    retirementTermsConfirmed,
} from './version-retirement.service.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from './plan-catalog.module.js';
import { TAX_TREATMENTS_TOKEN } from '../tax/tax.tokens.js';
import type { TaxTreatments } from '../tax/tax-treatments.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';
import { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import { SubscriberAccountService } from './charges/subscriber-account.service.js';
import { SubscriberChargeService } from './charges/subscriber-charge.service.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from './charges/subscriber-charge.tokens.js';
import {
    InvoiceNumberPrefixCheck,
    InvoiceOperationCheck,
    invoicingStartProblems,
} from './invoices/invoicing-start.js';
import { SubscriptionInvoiceCron } from './invoices/subscription-invoice.cron.js';
import { InvoiceCancellationService } from './invoices/invoice-cancellation.service.js';
import { SubscriptionInvoiceService } from './invoices/subscription-invoice.service.js';
import { InvoiceDocumentService } from './invoices/invoice-document.service.js';
import { TenantInvoiceService } from './invoices/tenant-invoice.service.js';
import { OpenInvoicesForTenantAccess } from './invoices/open-invoices-for-tenant-access.js';
import { OverdueInvoiceService } from './invoices/overdue-invoice.service.js';
import { TenantInvoicesController } from './invoices/tenant-invoices.controller.js';
import { InvoiceExportService } from './invoices/invoice-export.service.js';
import { InvoiceRegisterService } from './invoices/invoice-register.service.js';
import { InvoiceCollectionService } from './invoices/invoice-collection.service.js';
import { InvoicePaymentLinkService } from './invoices/invoice-payment-link.service.js';
import { InvoicePaymentLinkUseService } from './invoices/invoice-payment-link-use.service.js';
import { InvoicePaymentPageInquiry } from './invoices/invoice-payment-page-inquiry.js';
import { InvoicePaymentService } from './invoices/invoice-payment.service.js';
import { WriteOffTakingBackService } from './invoices/write-off-taking-back.service.js';
import { SubscriberCreditService } from './invoices/subscriber-credit.service.js';
import { InvoiceWaysToPay } from './invoices/invoice-ways-to-pay.js';
import { InvoiceWriteOffService } from './invoices/invoice-write-off.service.js';
import { SubscriberReconciliationService } from './invoices/subscriber-reconciliation.service.js';
import { OpenItemsService } from './invoices/open-items.service.js';
import { ContractRegisterService } from './confirmations/contract-register.service.js';
import { ContractConfirmationService } from './confirmations/contract-confirmation.service.js';
import {
    CONTRACT_CONFIRMATION_ARCHIVE_TOKEN,
    CONTRACT_CONFIRMATION_RENDERER_TOKEN,
    CONTRACT_CONFIRMATION_REPOSITORY_TOKEN,
} from './confirmations/contract-confirmation.tokens.js';
import {
    INVOICE_COLLECTION_REPOSITORY_TOKEN,
    INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN,
    SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN,
} from './invoices/invoice-collection.tokens.js';
import {
    INVOICE_ARCHIVE_TOKEN,
    INVOICE_MAIL_PORT_TOKEN,
    INVOICE_RENDERER_TOKEN,
} from './invoices/invoice-document.tokens.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './invoices/subscription-invoice.tokens.js';
import { SubscriptionContractFreezeService } from './subscription-contract-freeze.service.js';
import { ContractRefreshService } from './contract-refresh.service.js';
import {
    CONTRACT_FREEZE_PORT_TOKEN,
    CONTRACT_FREEZE_SOURCE_PORT_TOKEN,
    type ContractFreezeSourcePort,
} from './contract-freeze.tokens.js';
import { SELF_SERVICE_BLOCKED_PLANS_TOKEN } from './self-service-policy.js';
import {
    BILLING_PERMISSION_GUARDS_TOKEN,
    BUNDLE_VERSION_RETIREMENT_REPOSITORY_TOKEN,
    FEATURE_WITHDRAWAL_REPOSITORY_TOKEN,
    FEATURE_WITHDRAWAL_TRANSACTION_RUNNER_TOKEN,
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_PORT_TOKEN,
    SUBSCRIPTION_END_PORT_TOKEN,
    END_OF_SUBSCRIPTION_TOKEN,
    INSTALLATION_IDENTIFIER_TOKEN,
    INSTALLATION_MARK_PORT_TOKEN,
    SUBSCRIBER_SHRINK_REPOSITORY_TOKEN,
    TENANT_DELETION_RECORD_PORT_TOKEN,
    TENANT_DELETION_SUBSCRIBERS_TOKEN,
    SUBSCRIPTION_RETURN_TRANSACTION_RUNNER_TOKEN,
    TENANT_DELETION_TRANSACTION_RUNNER_TOKEN,
    TENANT_ERASERS_TOKEN,
    TENANT_KEEP_REPORT_PORT_TOKEN,
    TENANT_DATA_EXPORT_PORT_TOKEN,
    SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    SUBSCRIPTION_WRITE_PORT_TOKEN,
    TENANT_AUTH_GUARDS_TOKEN,
    TENANT_ID_RESOLVER_TOKEN,
    TRIAL_PROJECTION_PORT_TOKEN,
    USAGE_SNAPSHOT_PORT_TOKEN,
    VERSION_RETIREMENT_REPOSITORY_TOKEN,
    VERSION_RETIREMENT_TRANSACTION_RUNNER_TOKEN,
    type PendingPlanQueryPort,
    type TenantIdResolver,
    type TrialProjectionPort,
    ADD_ONS_AHEAD_TOKEN,
    CANCELLATION_NOTICE_DAYS_TOKEN,
    PLANS_AHEAD_TOKEN,
} from './tenant-billing.tokens.js';

/**
 * Checks at start-up that confirmed retirement terms can be acted on. A plain
 * symbol: created and read only here.
 */
const ORDERLY_RETIREMENT_IS_WIRED = Symbol('OrderlyRetirementIsWired');

/**
 * Checks at start-up that the contract of a plan change can name the version
 * the change binds. A plain symbol: created and read only here.
 */
const CHANGES_CAN_NAME_THEIR_VERSION = Symbol('ChangesCanNameTheirVersion');

/**
 * Checks at start-up that the invoicing block of the file and the wiring of
 * invoices go together. A plain symbol: created and read only here.
 */
const INVOICING_IS_WIRED = Symbol('InvoicingIsWired');

/**
 * Says at start-up that nothing makes the changes subscribers schedule. A
 * plain symbol: created and read only here.
 */
const SCHEDULED_CHANGES_ARE_NOT_MADE = Symbol('ScheduledChangesAreNotMade');

// TenantBillingModule — registers the `TenantBillingController` with all
// tenant self-service endpoints (`/billing/entitlement`, `/billing/usage`,
// `/billing/plan/*`, `/billing/cancel`).
//
// Prerequisites:
//   - `PlanCatalogModule.forRoot({ path })` must already be loaded
//     (default `global: true` is sufficient).
//   - `EntitlementModule.forRoot({ ..., global: true })` must be loaded.
//     **Important**: `global: true` is required because
//     `PlanChangePreviewService` (registered internally in TenantBillingModule)
//     injects `EntitlementService` via constructor. Without global visibility
//     the app bootstrap breaks with UndefinedDependencyException.

type InvoicesOptions = NonNullable<
    NonNullable<TenantBillingModuleOptions['chargeJournal']>['invoices']
>;

/**
 * The confirmations' ports where every one they need is given — their
 * renderer, their record, their archive, and the mail they are sent through —
 * and `null` otherwise, for the start check to name what is missing.
 */
function wiredConfirmations(
    invoices: InvoicesOptions,
): Required<NonNullable<InvoicesOptions['confirmations']>> | null {
    const { confirmations, mail } = invoices;
    if (!confirmations?.renderer || !confirmations.repository || !confirmations.archive || !mail) {
        return null;
    }
    return {
        renderer: confirmations.renderer,
        repository: confirmations.repository,
        archive: confirmations.archive,
    };
}

/**
 * Whether a payment link can be mailed: what an invoice still owes is recorded,
 * the links are kept, and the application mails invoices and records its
 * notices.
 */
function sendsPaymentLinks({ chargeJournal, notices }: TenantBillingModuleOptions): boolean {
    const invoices = chargeJournal?.invoices;
    return Boolean(
        invoices?.collections &&
        invoices.payments &&
        invoices.paymentLinks &&
        invoices.mail &&
        notices?.record,
    );
}

/**
 * The stores of the documents the installation issued, for the mark to read,
 * where invoicing does not bind them already: invoicing reads and writes the
 * same ones.
 */
function issuedDocumentStores(
    invoices: InvoicesOptions | undefined,
    documents: SubscriptionDeletionOptions['documents'],
): Provider[] {
    const providers: Provider[] = [];
    if (!invoices && documents?.invoices) {
        providers.push(asProvider(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN, documents.invoices));
    }
    if (!(invoices && wiredConfirmations(invoices)) && documents?.confirmations) {
        providers.push(asProvider(CONTRACT_CONFIRMATION_REPOSITORY_TOKEN, documents.confirmations));
    }
    return providers;
}

/** The confirmations' ports and their service, where every one of them is given. */
function confirmationProviders(invoices: InvoicesOptions): Provider[] {
    const confirmations = wiredConfirmations(invoices);
    if (!confirmations) return [];
    return [
        asProvider(CONTRACT_CONFIRMATION_RENDERER_TOKEN, confirmations.renderer),
        asProvider(CONTRACT_CONFIRMATION_REPOSITORY_TOKEN, confirmations.repository),
        asProvider(CONTRACT_CONFIRMATION_ARCHIVE_TOKEN, confirmations.archive),
        ContractConfirmationService,
        ContractRegisterService,
    ];
}

/**
 * One commercial setting out of the catalogue, held to the schema's
 * definition of its section, or a sentence saying what is wrong and where it
 * should have come from.
 *
 * The loader refuses a `config/saas.yaml` without the section, or with one the
 * schema does not accept, so a catalogue arriving here with either was
 * assembled in code — an object handed straight to `planCatalog`; the
 * database path reads the file too, since `dbCatalog` names it. Without this a
 * missing section fails as `Cannot read properties of undefined`, thrown from
 * a Nest factory, which names neither the file nor the field, and a malformed
 * one starts the application and fails, or does nothing, when it is read.
 * Asked when the provider is built, so the start is what is refused.
 */
function settingFromCatalog<K extends keyof PlanCatalogSettings['tenantBilling']>(
    catalog: PlanCatalogSettings,
    key: K,
): PlanCatalogSettings['tenantBilling'][K] {
    const settings = catalog.tenantBilling as PlanCatalogSettings['tenantBilling'] | undefined;
    const value = settings?.[key];
    if (value === undefined) {
        throw new Error(
            `The plan catalogue carries no tenantBilling.${key}. It is a required ` +
                'section of config/saas.yaml and the loader refuses a file without it, ' +
                'so a catalogue that reaches here without one was built in code: check ' +
                'the object passed to `planCatalog`.',
        );
    }
    const problems = tenantBillingSectionProblems(key, value);
    if (problems.length > 0) {
        throw new Error(
            `The plan catalogue's tenantBilling.${key} does not hold to the schema of ` +
                'config/saas.yaml, and the loader refuses a file with it, so it was built ' +
                'in code: check the object passed to `planCatalog`.\n  ' +
                problems.map(describeCatalogProblem).join('\n  '),
        );
    }
    return value;
}

/**
 * Everything `config/saas.yaml#tenantBilling` defines, read off the schema that
 * defines it.
 *
 * Not a list here. The day a third setting moves into that block, this refusal
 * covers it without anybody remembering to extend it — and a list beside the
 * schema is the same defect one level up: a second place the answer lives.
 */
const MOVED_TO_THE_FILE: readonly string[] = Object.keys(
    (
        planCatalogSchema as {
            properties?: { tenantBilling?: { properties?: Record<string, unknown> } };
        }
    ).properties?.tenantBilling?.properties ??
        // Refuses to guess rather than falling back to an empty list: an empty
        // one would turn this guard off without saying so.
        (() => {
            throw new Error(
                'plan-catalog.schema.json declares no tenantBilling properties — ' +
                    '@saasicat/spec and @saasicat/nest are out of step.',
            );
        })(),
);

/**
 * Refuses the boot when an app still passes a setting that moved.
 *
 * Silently ignoring it is the worst outcome available: the value the operator
 * set is the one they believe is running, and nothing would say otherwise until
 * a customer's cancellation landed a period late. Starting with a sentence is
 * louder, and it catches the upgrade path a codemod missed.
 *
 * Kept for one minor release, then removed.
 */
function assertNoMovedOptions(options: TenantBillingModuleOptions): void {
    // A value, not a key. `{ ...base, cancellationNoticeDays: undefined }` sets
    // nothing and loses nothing, and refusing it would be a false alarm on an
    // app that builds its options with a spread — where the key being present
    // says nothing about whether anybody chose a value.
    const given = options as unknown as Record<string, unknown>;
    const passed = MOVED_TO_THE_FILE.filter((key) => given[key] !== undefined);
    if (passed.length === 0) return;
    throw new Error(
        `TenantBillingModule.forRoot() no longer accepts ${passed.join(' and ')} — ` +
            'this moved to config/saas.yaml under `tenantBilling:`. Move the value there ' +
            '(both members of each setting are required) and delete it here. ' +
            'The file is the one place these live, so a fallback here would be the ' +
            'second home that change exists to close. ' +
            'See docs/guides/upgrade-to-1.0.md.',
    );
}

/** Where the end of each subscription is kept, and how its run is started (`SC-CANC-027`). */
export interface SubscriptionEndsOptions {
    /** Where each end is kept, with its deletion day, and each download of the export. */
    store: ProviderSpec<SubscriptionEndPort>;
    /**
     * The application's export of a tenant's data, which the tenant's
     * administrator takes once its subscription has ended (`SC-PRIV-020`).
     * Required: the read-only period exists for it. Either a
     * `TenantDataExportPort`, whose file the platform serves from
     * `GET billing/export`, or `{ deliveredBy: 'application' }`, where the
     * application delivers the export from a download of its own and records
     * each one through `TenantExportDeliveryService` once it has gone out in
     * full; `GET billing/export` is not mounted then.
     */
    export: ProviderSpec<TenantDataExportPort> | TenantExportDeliveredByTheApplication;
    /**
     * Default `true`: a run every quarter of an hour records the subscriptions
     * that ended, then reminds each tenant whose deletion day is near
     * (`SC-CANC-038`), then sets off the deletion of each tenant whose day has
     * come (`SC-PRIV-022`) and the reduction of each subscriber with whom
     * nothing is left, without waiting for them. Needs `ScheduleModule`; set
     * `false` where none runs, or where the application calls
     * `SubscriptionEndService.recordEnded`, then
     * `DeletionReminderService.remindDue`, then
     * `TenantDeletionService.deleteDue`, then
     * `SubscriberShrinkService.shrinkDue` from a scheduler of its own — all
     * four, in that order, or a tenant whose subscription ended is never
     * warned or never deleted, or its subscriber keeps its contact data for
     * good.
     */
    includeCron?: boolean;
    /**
     * How a tenant is deleted on its day (`SC-PRIV-022`), and the brake in
     * front of every deletion (`SC-PRIV-021`): the identifier of the
     * environment this process runs in, and where the mark of the database is
     * read from. A tenant is deleted only where both name the same
     * installation; until the operator marks the database with
     * `<app> installation mark <identifier>`, nothing is deleted at all.
     */
    deletion: SubscriptionDeletionOptions;
}

/**
 * The brake in front of a tenant's deletion (`SC-PRIV-021`), the
 * application's stores it is erased from and what it keeps itself
 * (`SC-PRIV-022`), and where the deletion is recorded (`SC-PRIV-029`).
 */
export interface SubscriptionDeletionOptions {
    /**
     * This environment's identifier, passed from the environment as it is —
     * `process.env.SAASICAT_INSTALLATION`, for one. Letters, digits, `.`, `_`
     * and `-`, beginning with a letter or a digit, at most 64 characters, with
     * nothing trimmed: a start without one, or with anything else, is refused.
     */
    installation: string | undefined;
    /** Where the mark of the database is kept. */
    marks: ProviderSpec<InstallationMarkPort>;
    /**
     * The application's stores, erased for a tenant in this order on its
     * deletion day (`SC-PRIV-022`): at least one `TenantEraser`, each named
     * once with a stable key. A store whose files are found through rows comes
     * before the store that holds the rows.
     */
    erasers: ProviderSpec<readonly TenantEraser[]>;
    /** What a tenant keeps itself for obligations of its own, told before its deletion (`SC-PRIV-022`). */
    keep: ProviderSpec<TenantKeepReportPort>;
    /** Where each deletion is recorded, with the tenant's subscriber (`SC-PRIV-029`). */
    records: ProviderSpec<TenantDeletionRecordPort>;
    /**
     * Where each reduction of a subscriber to what its documents need is
     * recorded: begun once, held by one run, and closed with what was
     * forgotten in numbers.
     */
    shrinks: ProviderSpec<SubscriberShrinkRepository>;
    /** Where the subscriber a deletion is recorded with is found. */
    subscribers: ProviderSpec<SubscriberRepository>;
    /**
     * Begins a deletion — its record and the reason holding the tenant back —
     * in one transaction, and a tenant's return — its new subscription, its
     * contract and the lift of its end — in another (`SC-CANC-039`). Both lock
     * the reason the end put the tenant in, so the runner is one.
     */
    transactionRunner: ProviderSpec<TransactionRunner>;
    /**
     * Where the documents the installation issued are read: once one exists,
     * the mark says the operation it recorded and no other (`SC-AUD-023`).
     * Where `chargeJournal.invoices` issues them, the stores it issues through
     * are read instead. Where a store is in neither place,
     * `installation mark` changes no operation, since nothing shows that no
     * document exists.
     */
    documents?: {
        invoices?: ProviderSpec<SubscriptionInvoiceRepository>;
        confirmations?: ProviderSpec<ContractConfirmationRepository>;
    };
}

/**
 * Refuses `TenantBillingModule` wired by hand with a deletion it cannot carry
 * out: every option the deletion run needs, and the erasers, where they are
 * listed in place, as a list a tenant can be erased through. A factory's list
 * is checked by `TenantDeletionService` once it is built.
 */
function refuseDeletionNotWired(deletion: SubscriptionDeletionOptions): void {
    const option = (name: string) => `TenantBillingModule: \`subscriptionEnds.deletion.${name}\``;
    const erasers: unknown = deletion.erasers;
    const erasersProblem = isListedInPlace(erasers) ? tenantErasersProblem(erasers) : null;
    if (erasersProblem) throw new Error(erasersRefused(option('erasers'), erasersProblem));
    if (!deletion.keep) throw new Error(keepReportNotWired(option('keep')));
    if (!deletion.records) throw new Error(deletionRecordsNotWired(option('records')));
    if (!deletion.shrinks) throw new Error(shrinkRecordsNotWired(option('shrinks')));
    if (!deletion.subscribers) throw new Error(deletionSubscribersNotWired(option('subscribers')));
    if (!deletion.transactionRunner) {
        throw new Error(deletionTransactionsNotWired(option('transactionRunner')));
    }
}

/**
 * How the notices the platform decides are due reach a tenant's
 * administrators, and where each is recorded (`SC-SUB-023`): the reminders
 * before a tenant's data is deleted and the version notices where those are
 * on. What collecting an invoice tells its subscriber goes out by the invoice
 * mail and is kept in the same record.
 */
export interface SubscriptionNoticesOptions {
    /**
     * The application's port: finds the tenant's administrators, words the
     * message and sends it, and says to whom and how.
     */
    port: ProviderSpec<SubscriptionNoticePort>;
    /** Where the record of each notice is kept. */
    record: ProviderSpec<SubscriptionNoticeRepository>;
}

/**
 * Turns the version notices on: a newer plan or add-on version offered, and,
 * where these are wired, a version retired and a feature withdrawn. They are
 * sent through `notices.port` and recorded in `notices.record`.
 */
export interface VersionNoticesOptions {
    /**
     * Default `true`: a run every quarter of an hour sends what is due. Needs
     * `ScheduleModule`; set `false` where none runs, or where the application
     * calls `VersionNoticeService.sendDue` from a scheduler of its own.
     */
    includeCron?: boolean;
    /**
     * Lets an operator retire a plan version for the subscriptions already on
     * it, once `config/saas.yaml` confirms the terms allow it
     * (`tenantBilling.orderlyRetirement.termsConfirmed`). Where each
     * announcement is kept, and the runner that writes it together with the
     * notices it makes. Confirmed terms without this refuse the start.
     */
    retirements?: VersionRetirementsOptions;
    /**
     * Lets an operator withdraw a feature for a reason outside the platform:
     * where each withdrawal is kept, and the runner that writes it together
     * with the notices it makes. Offered only where the stores can list
     * everybody a withdrawal reaches (`FeatureWithdrawalService.available`).
     */
    featureWithdrawals?: FeatureWithdrawalsOptions;
}

export interface FeatureWithdrawalsOptions {
    repository: ProviderSpec<FeatureWithdrawalRepository>;
    transactionRunner: ProviderSpec<TransactionRunner>;
}

export interface VersionRetirementsOptions {
    repository: ProviderSpec<VersionRetirementRepository>;
    transactionRunner: ProviderSpec<TransactionRunner>;
    /**
     * Where each add-on retirement announcement is kept. Lets an operator
     * retire an add-on version for the bookings already on it, on the same
     * terms and the same runner; needs `subscriptionBundleRepository` and
     * `bundleRepository` as well. Without it, retiring an add-on version is
     * off, and retiring a plan version is not affected.
     */
    bundleVersionRetirements?: ProviderSpec<BundleVersionRetirementRepository>;
}

/**
 * Which contact details a tenant changes in its billing area
 * (`tenantBilling.billingDetails`). An application that keeps some of them on
 * a page of its own names the ones the tenant changes there; the rest are
 * shown to the tenant and changed by the application.
 */
export interface TenantBillingDetailsOptions {
    /**
     * The contact details a tenant changes in its billing area, every one
     * where this is left out; `[]` leaves them all to the application. What
     * the application writes through `SubscriberService.changeContactOfTenant`
     * is not limited by it.
     */
    tenantEditable?: readonly SubscriberContactField[];
}

export interface TenantBillingModuleOptions {
    /**
     * App guards in the order in which they should be executed
     * (e.g. `[JwtAuthGuard, TenantGuard]`). The platform combines them via
     * `ComposedTenantAuthGuard`. At least one guard is mandatory —
     * missing configuration leads to 403 (safe default).
     *
     * Variant 1: array of guard instances (e.g. via factory provider).
     * Variant 2: Pick<FactoryProvider, 'useFactory' | 'inject'> — apps
     * pass their guard classes through via `inject` and the factory builds
     * the array.
     */
    authGuards: ProviderSpec<ReadonlyArray<CanActivate>>;

    /**
     * Who of a tenant's users holds the billing permission, which the whole
     * billing area requires: the invoices and their downloads, the contract
     * confirmations, the payment method and the billing details
     * (`SC-UI-023`). All of them must pass, after `authGuards`. Without them
     * the tenant's administrator (`TENANT_ADMIN`, `SUPER_ADMIN`) holds it.
     */
    billingPermissionGuards?: ProviderSpec<ReadonlyArray<CanActivate>>;

    /**
     * Which contact details of the subscriber a tenant changes in its billing
     * area, at `GET` and `PATCH /billing/details`: every one where this is left
     * out. An application that keeps the address on a page of its own names
     * the ones the tenant changes here — `{ tenantEditable: ['invoiceEmail'] }`
     * — and the route refuses a change of any other
     * (`SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE`); what the application writes
     * through `SubscriberService.changeContactOfTenant` is not limited by it.
     * A name that is not a contact detail, or one of the legal identity,
     * stops the start.
     */
    billingDetails?: TenantBillingDetailsOptions;

    /** Adapter to the subscription display form (`GET /billing/usage`). */
    subscriptionUsagePort: ProviderSpec<SubscriptionUsagePort>;

    /** Adapter to usage counters of all `quotaKeys`. */
    usageSnapshotPort: ProviderSpec<UsageSnapshotPort>;

    /** Adapter for plan/add-on mutations (phase C). */
    subscriptionWritePort: ProviderSpec<TenantSubscriptionWritePort>;

    /**
     * Optional adapter that provides the projected new trial end of a change
     * (app trial logic, e.g. carry-over). Without a port,
     * `PlanChangePreviewDto.projectedTrialEndsAt` stays `null`.
     */
    trialProjectionPort?: ProviderSpec<TrialProjectionPort>;

    /**
     * Optional adapter for the tenant's bundle bookings.
     *
     * A plan change reads it — the tenant's own, a retirement's switch, and a
     * retirement's announcement — to ask of every add-on still booked whether
     * it can run on the target plan (`SC-CHG-024`, `SC-SUB-037`).
     * `SubscriptionBundleModule` exports the same token, but it is a sibling
     * import rather than an ancestor — its exports do not reach this module's
     * providers, so without this option those rules resolve to "no bookings"
     * and silently allow the moves they exist to prevent. Required together
     * with `bundleRepository`.
     */
    subscriptionBundleRepository?: ProviderSpec<SubscriptionBundleRepository>;

    /**
     * Optional: the contracts the installation keeps, where `contractFreeze`
     * does not bring them — contracts concluded from checkout offers, or
     * written by `SubscriptionContractModule` beside this module. A
     * cancellation is judged by the notice period the contract in force
     * recorded (`SC-CANC-026`), and the module that writes the contracts is a
     * sibling import whose exports never reach this module's providers:
     * without this option the cancellation would read the file's notice
     * period over a contract that recorded another.
     */
    subscriptionContractRepository?: ProviderSpec<SubscriptionContractRepository>;

    /**
     * Optional: the joins the installation keeps (`SC-ADM-027`), where it
     * keeps any. A subscriber joined into another holds nothing any more and
     * takes no change, and the module that keeps the joins is a sibling import
     * whose exports never reach this module's providers: without this option
     * a payout recorded from the record of a subscriber joined would be
     * refused as one of a credit that does not exist, not as one of a
     * subscriber joined.
     */
    subscriberJoinRepository?: ProviderSpec<SubscriberJoinRepository>;

    /**
     * Optional: reads the audit log back, so that the operator is told why a
     * change of plan that is due was not made (`ChangesNotMadeService`,
     * `SC-ADM-078`). It is asked for one tenant and one action at a time.
     * `SaaSiCatModule` passes `adapters.auditQuery`, or the bundle's. Without it
     * the change is still shown, and its reason is not named; with
     * `contractFreeze`, a scheduled one of a tenant that never had a contract
     * is not shown.
     */
    auditQueryPort?: ProviderSpec<AuditQueryPort>;

    /**
     * Optional adapter for the add-on catalogue, read beside the bookings.
     *
     * A plan change, and a retirement onto another plan, ask of every booking
     * still running when it lands whether its add-on can run on the target
     * plan at all: allowed there, priced there in the booking's rhythm. That
     * needs the version booked, and the same sibling rule as for the bookings
     * applies — without it the two read only the rhythm. Required together
     * with `subscriptionBundleRepository`.
     */
    bundleRepository?: ProviderSpec<BundleRepository>;

    /**
     * The plan repository `contractFreeze` reads plan versions from: the one a
     * change names by its id (`findVersionById`), and the one on sale
     * (`findActivePlanVersion`). The contract of a plan change is composed
     * before the change is written, from the version it is about to bind, so
     * without these every change onto another plan would be refused, and
     * `contractFreeze` without them stops the start. Left out, the repository
     * is the one in scope under `PLAN_REPOSITORY_TOKEN`, as `CatalogModule`
     * exports it; `SaaSiCatModule` passes `persistence.catalog.planRepository`
     * wherever `contractFreeze` is configured.
     */
    planRepository?: ProviderSpec<PlanRepository>;

    /**
     * Adapter that names the scheduled plan changes that are due. If it is
     * passed, the module registers the `PendingPlanMaterializationService`
     * (exported), which the consumer triggers from its own cron, and a tenant
     * who acts while their change is due and not made yet has it made first.
     *
     * The tenant's routes schedule changes whether or not it is passed. Without
     * it nothing makes them: the subscription, its contract and what it is
     * charged stay on the old plan past the date, and so does what the tenant
     * may use, except where no contract is in force: the entitlements then
     * follow the new plan. The start says in the log that nothing makes them.
     */
    pendingPlanQueryPort?: ProviderSpec<PendingPlanQueryPort>;

    /**
     * Optional contract freeze hook (#18). If it is configured, the
     * platform `changePlan` path (non-TRIAL) AND the materialization freeze
     * the agreed service after the plan mutation as a `SubscriptionContract`
     * (analogous to `trialProjectionPort`). Consumer-specific is only the
     * bundle/version data access (`sourcePort`); the contract logic is
     * generic. `subscriptionContractRepository` is the same repo that also goes
     * to `EntitlementModule.forRoot` — the freeze needs it in its own scope.
     */
    contractFreeze?: {
        sourcePort: ProviderSpec<ContractFreezeSourcePort>;
        subscriptionContractRepository: ProviderSpec<SubscriptionContractRepository>;
        /**
         * The parties a frozen contract is between. A plan change or a booking
         * for a tenant without a subscriber is refused before anything changes.
         */
        subscriberRepository: ProviderSpec<SubscriberRepository>;
        /**
         * The transaction a successor contract is written on together with the
         * end of the one it replaces. `SaaSiCatModule` passes its own. Without
         * one the two are written one after the other, and two writers at the
         * same moment can leave two contracts in force.
         */
        transactionRunner?: ProviderSpec<TransactionRunner>;
    };

    /**
     * Optional journal of the charges each subscriber's contracts give rise to
     * (`SubscriberChargeService`). Needs `contractFreeze`: a charge points at a
     * contract line, and the contracts and subscribers come from there.
     *
     * The platform brings an account up to date where it writes a change
     * itself — onboarding, a plan change made at once or on its date, an
     * add-on booking; an application calls `recordDueCharges` where it writes
     * one — at activation and from its renewal job. `SubscriberAccountService`
     * reads an account back for the operator.
     */
    chargeJournal?: {
        ledgerRepository: ProviderSpec<SubscriberLedgerRepository>;
        /**
         * Optional invoices issued from the journal (`SubscriptionInvoiceService`):
         * every quarter of an hour, one invoice for the charges booked together
         * under a contract, numbered without gaps in the range
         * `config/saas.yaml#invoicing` names. Needs that block, a tax adapter
         * and the issuer in the file, and the installation's mark
         * (`subscriptionEnds.deletion.marks`), which says whether each invoice
         * is issued in a test operation; the start refuses one without the other.
         * An issued invoice is corrected by cancelling it
         * (`InvoiceCancellationService`), on the transaction
         * `contractFreeze.transactionRunner` names, which the start requires.
         */
        invoices?: {
            invoiceRepository: ProviderSpec<SubscriptionInvoiceRepository>;
            /** Renders an invoice into the file its tax adapter's law requires (`SC-PRIC-042`). */
            renderer: ProviderSpec<InvoiceRenderer>;
            /**
             * Keeps each invoice's document unalterable — the bundle's
             * `persistence.entitlement.subscriptionInvoiceArchive` keeps it in
             * the database (`SC-AUD-014`).
             */
            archive: ProviderSpec<InvoiceArchivePort>;
            /**
             * Sends an archived invoice to the subscriber with its file attached
             * (`SC-PRIC-094`), and a contract's confirmation with the terms
             * (`SC-AUD-016`).
             */
            mail: ProviderSpec<InvoiceMailPort>;
            /**
             * The confirmation every contract written from now on is due
             * (`SC-AUD-016`): rendered by `renderer` — such as
             * `@saasicat/invoice-zugferd`'s `contractConfirmationRenderer()` —,
             * kept where `repository` and `archive` say, and sent through
             * `mail`'s `deliverConfirmation` with the terms of the version the
             * contract records. Required with invoices; `SaaSiCatModule` takes
             * `persistence.entitlement.contractConfirmationRepository` and
             * `contractConfirmationArchive` unless these name others.
             */
            confirmations?: {
                renderer: ProviderSpec<ContractConfirmationRenderer>;
                repository?: ProviderSpec<ContractConfirmationRepository>;
                archive?: ProviderSpec<ContractConfirmationArchivePort>;
            };
            /**
             * Where the attempts to collect the invoices through their payment
             * gateway are kept — `persistence.entitlement.invoiceCollectionRepository`.
             * Required where `config/saas.yaml` names `payments`: the invoices
             * then announce how they are collected, and the quarter-hourly run
             * collects them (`SC-PRIC-127`). Needs `PaymentsModule`, and
             * `notices.record`, where what the subscriber is told about
             * collecting an invoice — a failure, and a direct debit announced
             * again — is recorded with the other notices, so each is sent once
             * (`SC-PRIC-101`).
             */
            collections?: ProviderSpec<InvoiceCollectionRepository>;
            /**
             * Where what the collections brought is recorded — each payment
             * once, what it settles, the credits a subscriber is owed and the
             * refunds and payouts that pay them out (`SC-PRIC-029`,
             * `SC-PRIC-083`). Required with `collections`; `SaaSiCatModule`
             * takes `persistence.entitlement.subscriberPaymentRepository`
             * unless this names another.
             */
            payments?: ProviderSpec<SubscriberPaymentRepository>;
            /**
             * Where the pages at the payment gateway an invoice is paid on are
             * kept. With it a payment made on such a page is recorded like a
             * collected one, and the run leaves an invoice alone while it can
             * be paid there. Read with `collections` and `payments`;
             * `SaaSiCatModule` takes
             * `persistence.entitlement.invoicePaymentLinkRepository` unless
             * this names another, and without either none is kept.
             */
            paymentLinks?: ProviderSpec<InvoicePaymentLinkRepository>;
            /**
             * `false` leaves out the quarter-hourly run — for a CLI boot, or an
             * application that calls `SubscriptionInvoiceService.issueDue`, then
             * `InvoiceDocumentService.archiveDue` and `deliverDue`,
             * `ContractConfirmationService.archiveDue` and `deliverDue`, and
             * `InvoiceCollectionService.collectDue`, from a scheduler of its
             * own. Default: included.
             */
            includeCron?: boolean;
        };
    };

    /**
     * The application's notice port and the record of each notice. Required
     * with `subscriptionEnds`, whose tenants are reminded before their data is
     * deleted (`SC-CANC-038`), with `versionNotices`, and with invoices that
     * are collected; `SaaSiCatModule` requires it wherever tenant billing is
     * on.
     */
    notices?: SubscriptionNoticesOptions;

    /**
     * Optional notices that a newer version of a subscriber's plan is offered
     * to them (`VersionNoticeService`): once per version and subscription, when
     * the offer appears beside the plan, through `notices.port`, which finds
     * the tenant's administrators, words the message and sends it, and
     * recorded in `notices.record`. Without this no version notice is sent, and
     * the offer is still shown.
     */
    versionNotices?: VersionNoticesOptions;

    /**
     * Records each subscription that ended, with the day its tenant's data is
     * deleted on, holds the tenant to reading until then
     * (`SubscriptionEndService`, `SC-CANC-027`), and reminds its
     * administrators before that day through `notices`
     * (`DeletionReminderService`, `SC-CANC-038`). `SaaSiCatModule` passes the
     * bundle's store; without this no end is recorded, which only a module
     * wired by hand does.
     */
    subscriptionEnds?: SubscriptionEndsOptions;

    /** Optional tenant ID resolver. Default: `req.user.tenantId`. */
    tenantIdResolver?: TenantIdResolver;
    /**
     * Modules whose providers must be visible within this module.
     * Typical use case: the app's own `AuthModule`, so that the `JwtAuthGuard`
     * is injectable in the `authGuards` factory. Without this entry NestJS throws
     * `UnknownDependenciesException` for JwtAuthGuard.
     */
    imports?: Array<Type<unknown> | DynamicModule | Promise<DynamicModule> | ForwardReference>;
    /**
     * Additional providers that are registered in the DynamicModule itself —
     * typically: the adapter classes referenced in `inject:[Adapter]` lists
     * (e.g. `PrismaSubscriptionUsagePort`). NestJS 11.1.19
     * resolves factory inject tokens only in the DynamicModule's own scope.
     */
    extraProviders?: Provider[];
    /** Additional providers this module makes visible to importing modules. */
    extraExports?: NonNullable<DynamicModule['exports']>;
    /** Register the module globally — default `false`. */
    global?: boolean;
}

/**
 * Why no contract of a plan change could name the version it binds, as the
 * refusal of a start with `contractFreeze`; null where `plans` reads versions.
 */
function planVersionReadsMissingFrom(plans: PlanRepository | null): string | null {
    const reads = ['findVersionById', 'findActivePlanVersion'] as const;
    const missing = reads.filter((read) => typeof plans?.[read] !== 'function');
    if (missing.length === 0) return null;
    const found = plans
        ? `the PlanRepository in scope has no ${missing.map((read) => `\`${read}\``).join(' and no ')}`
        : 'no PlanRepository is in scope';
    return (
        'TenantBillingModule: `contractFreeze` needs a plan repository that reads plan versions, ' +
        `and ${found}. The contract of a plan change names the version the change binds, at its ` +
        'price, and without it every change onto another plan would be refused. Pass ' +
        '`planRepository` with `findVersionById` and `findActivePlanVersion` — for ' +
        'SaaSiCatModule as `persistence.catalog.planRepository` or `tenantBilling.planRepository`.'
    );
}

/** Logged at a start without `pendingPlanQueryPort`. */
const NOTHING_MAKES_SCHEDULED_CHANGES =
    'Tenants can schedule a change of plan here, and nothing makes it on its date: ' +
    '`tenantBilling.pendingPlanQueryPort` is not wired. Past that date the tenant stays on the plan ' +
    'they wanted to leave and is charged for it. Pass the port, which names the changes that are ' +
    'due, and call `PendingPlanMaterializationService.materializeDuePlanChanges()` from a job.';

@Module({})
export class TenantBillingModule {
    static forRoot(options: TenantBillingModuleOptions): DynamicModule {
        const providers: Provider[] = [
            asProvider(TENANT_AUTH_GUARDS_TOKEN, options.authGuards),
            asProvider(SUBSCRIPTION_USAGE_PORT_TOKEN, options.subscriptionUsagePort),
            asProvider(USAGE_SNAPSHOT_PORT_TOKEN, options.usageSnapshotPort),
            asProvider(SUBSCRIPTION_WRITE_PORT_TOKEN, options.subscriptionWritePort),
            ComposedTenantAuthGuard,
            TenantAdminGuard,
            PlanChangePreviewService,
            // Ends the add-ons a plan change made now includes.
            CoveredAddOnEndService,
            // What a version switch or an add-on booking made now does to the
            // add-ons beside it; the add-on route reads and ends them through it.
            AddOnsBesideAChangeService,
            // What a retirement's move that nobody makes any more had
            // announced; the account and a change that takes its place ask it.
            AnnouncedMoveService,
            VersionOfferService,
            VersionSwitchService,
            // The lock on the subscription every add-on booking and every
            // change of plan or plan version a tenant asks for is written under.
            BookingLock,
            // Converts a trial that ran out when the application asks for it,
            // with whatever of contracts, bookings and a journal is bound below.
            TrialConversionReadingService,
            TrialConversionService,
            // What the cancel route and the account read of ending the subscription.
            SubscriptionCancellationService,
            // What of a tenant's plan is due and was not made, for the operator.
            ChangesNotMadeService,
            PlansAheadService,
            { provide: PLANS_AHEAD_TOKEN, useExisting: PlansAheadService },
            // What of a tenant's plan is due and still made by a run, for the
            // steps of an add-on that wait for it and for the bookings.
            PlanStepsWaitedForService,
        ];

        assertNoMovedOptions(options);
        const movedNotices = movedNoticeOptionsIn(options, (path) => `\`${path}\``);
        if (movedNotices.length > 0) {
            throw new Error(`TenantBillingModule: ${movedNotices.join(' ')}`);
        }

        // Both come from `config/saas.yaml`, which the catalogue carries, and
        // from nowhere else. A `useValue` here would be the second home this
        // wiring exists to close: an operator reading the file would have no
        // way to tell whether the value they see is the value that runs.
        providers.push(
            {
                provide: CANCELLATION_NOTICE_DAYS_TOKEN,
                useFactory: (catalog: PlanCatalogSettings) =>
                    settingFromCatalog(catalog, 'cancellationNoticeDays'),
                inject: [PLAN_CATALOG_SETTINGS_TOKEN],
            },
            {
                provide: SELF_SERVICE_BLOCKED_PLANS_TOKEN,
                useFactory: (catalog: PlanCatalogSettings) =>
                    settingFromCatalog(catalog, 'selfServiceBlockedPlans'),
                inject: [PLAN_CATALOG_SETTINGS_TOKEN],
            },
        );
        if (options.subscriptionBundleRepository) {
            if (!options.bundleRepository) {
                throw new Error(
                    'TenantBillingModule.forRoot() was given subscriptionBundleRepository without ' +
                        'bundleRepository. A plan change checks that every add-on still booked can ' +
                        'run on the target plan, and that needs the add-on versions the bookings ' +
                        'name. Pass the bundle repository beside the booking repository.',
                );
            }
            providers.push(
                asProvider(
                    SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN,
                    options.subscriptionBundleRepository,
                ),
                asProvider(BUNDLE_REPOSITORY_TOKEN, options.bundleRepository),
                // A newer add-on version offered beside each booking, and the
                // switch to it (`SC-BUN-057`, `SC-BUN-107`).
                BundleVersionOfferService,
                BundleVersionSwitchService,
                // What books the add-ons chosen at onboarding under the lock.
                OnboardingAddOnsService,
            );
        }
        const hasBookings = Boolean(options.subscriptionBundleRepository);
        if (options.planRepository) {
            providers.push(asProvider(PLAN_REPOSITORY_TOKEN, options.planRepository));
        }
        if (options.trialProjectionPort) {
            providers.push(asProvider(TRIAL_PROJECTION_PORT_TOKEN, options.trialProjectionPort));
        }
        if (options.auditQueryPort) {
            providers.push(asProvider(ADMIN_AUDIT_QUERY_PORT_TOKEN, options.auditQueryPort));
        }
        const hasPendingPlanQueryPort = Boolean(options.pendingPlanQueryPort);
        if (options.pendingPlanQueryPort) {
            providers.push(
                asProvider(PENDING_PLAN_QUERY_PORT_TOKEN, options.pendingPlanQueryPort),
                PendingPlanMaterializationService,
            );
        } else {
            providers.push({
                provide: SCHEDULED_CHANGES_ARE_NOT_MADE,
                useFactory: () => {
                    new Logger(TenantBillingModule.name).warn(NOTHING_MAKES_SCHEDULED_CHANGES);
                    return true;
                },
            });
        }
        const hasContractFreeze = Boolean(options.contractFreeze);
        if (!options.contractFreeze && options.subscriptionContractRepository) {
            providers.push(
                asProvider(
                    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
                    options.subscriptionContractRepository,
                ),
            );
        }
        if (options.subscriberJoinRepository) {
            providers.push(
                asProvider(SUBSCRIBER_JOIN_REPOSITORY_TOKEN, options.subscriberJoinRepository),
            );
        }
        if (options.contractFreeze) {
            if (!options.contractFreeze.subscriberRepository) {
                throw new Error(
                    'TenantBillingModule: `contractFreeze` needs `subscriberRepository` — a frozen ' +
                        'contract names the subscriber it is concluded with, and a plan change for a ' +
                        'tenant without one is refused before anything changes.',
                );
            }
            providers.push(
                asProvider(CONTRACT_FREEZE_SOURCE_PORT_TOKEN, options.contractFreeze.sourcePort),
                asProvider(
                    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
                    options.contractFreeze.subscriptionContractRepository,
                ),
                ...subscriberProviders(options.contractFreeze.subscriberRepository),
                SubscriptionContractService,
                DiscountsAsCharged,
                SubscriptionContractFreezeService,
                {
                    provide: CONTRACT_FREEZE_PORT_TOKEN,
                    useExisting: SubscriptionContractFreezeService,
                },
                // Asked of the repository itself: it may come from the option or
                // from a module in scope, and either may read no versions.
                {
                    provide: CHANGES_CAN_NAME_THEIR_VERSION,
                    useFactory: (plans: PlanRepository | null) => {
                        const missing = planVersionReadsMissingFrom(plans);
                        if (missing) throw new Error(missing);
                        return true;
                    },
                    inject: [{ token: PLAN_REPOSITORY_TOKEN, optional: true }],
                },
                ContractRefreshService,
                SubscriptionsWithoutContractService,
                TrialConversionContractService,
                // A contract that has not begun follows the add-ons booked
                // beside it, so only where there are bookings.
                ...(hasBookings ? [ContractAheadService] : []),
            );
            if (options.contractFreeze.transactionRunner) {
                providers.push(
                    asProvider(
                        CONTRACT_TRANSACTION_RUNNER_TOKEN,
                        options.contractFreeze.transactionRunner,
                    ),
                );
            }
        }
        const hasChargeJournal = Boolean(options.chargeJournal);
        if (options.chargeJournal) {
            if (!options.contractFreeze) {
                throw new Error(
                    'TenantBillingModule: `chargeJournal` needs `contractFreeze` — a charge points ' +
                        'at a line of a frozen contract, and the contracts and the subscribers they are ' +
                        'concluded with come from there.',
                );
            }
            providers.push(
                asProvider(
                    SUBSCRIBER_LEDGER_REPOSITORY_TOKEN,
                    options.chargeJournal.ledgerRepository,
                ),
                SubscriberChargeService,
                SubscriberAccountService,
            );
        }
        const invoices = options.chargeJournal?.invoices;
        if (invoices) {
            providers.push(
                asProvider(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN, invoices.invoiceRepository),
                SubscriptionInvoiceService,
                InvoiceCancellationService,
                InvoiceRegisterService,
                InvoiceExportService,
                InvoiceNumberPrefixCheck,
                InvoiceOperationCheck,
                // Each port only where it is given: the start check below names
                // what is missing, rather than Nest an unresolved provider.
                ...(invoices.renderer
                    ? [asProvider(INVOICE_RENDERER_TOKEN, invoices.renderer)]
                    : []),
                ...(invoices.archive ? [asProvider(INVOICE_ARCHIVE_TOKEN, invoices.archive)] : []),
                ...(invoices.mail ? [asProvider(INVOICE_MAIL_PORT_TOKEN, invoices.mail)] : []),
                ...(invoices.renderer && invoices.archive && invoices.mail
                    ? [
                          InvoiceDocumentService,
                          TenantInvoiceService,
                          OpenInvoicesForTenantAccess,
                          // Beside the tenant's invoice routes only: where it is
                          // absent, `GET billing/access` names no invoice by
                          // number to anybody.
                          BillingPermissionGuard,
                          ...(options.billingPermissionGuards
                              ? [
                                    asProvider(
                                        BILLING_PERMISSION_GUARDS_TOKEN,
                                        options.billingPermissionGuards,
                                    ),
                                ]
                              : []),
                      ]
                    : []),
                ...confirmationProviders(invoices),
                ...(invoices.collections
                    ? [
                          asProvider(INVOICE_COLLECTION_REPOSITORY_TOKEN, invoices.collections),
                          InvoiceCollectionService,
                      ]
                    : []),
                ...(invoices.collections && invoices.payments
                    ? [
                          asProvider(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN, invoices.payments),
                          InvoicePaymentService,
                          SubscriberCreditService,
                          SubscriberReconciliationService,
                          OpenItemsService,
                          OverdueInvoiceService,
                          InvoiceWriteOffService,
                          WriteOffTakingBackService,
                      ]
                    : []),
                ...(invoices.collections && invoices.payments && invoices.paymentLinks
                    ? [
                          asProvider(INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN, invoices.paymentLinks),
                          InvoicePaymentPageInquiry,
                          InvoiceWaysToPay,
                      ]
                    : []),
                ...(sendsPaymentLinks(options)
                    ? [InvoicePaymentLinkService, InvoicePaymentLinkUseService]
                    : []),
                ...(invoices.includeCron === false ? [] : [SubscriptionInvoiceCron]),
            );
        }
        providers.push({
            provide: INVOICING_IS_WIRED,
            useFactory: (catalog: PlanCatalogSettings, taxes: TaxTreatments | null) => {
                const problems = invoicingStartProblems(catalog, invoices, Boolean(taxes?.adapter));
                if (problems.length > 0) {
                    throw new Error(
                        `Invoices cannot start:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
                    );
                }
                return Boolean(invoices);
            },
            inject: [PLAN_CATALOG_SETTINGS_TOKEN, { token: TAX_TREATMENTS_TOKEN, optional: true }],
        });
        // One port and one record for every notice, whatever it is about: each
        // service that sends or records one finds them under the same tokens.
        const notices = options.notices;
        if (notices) {
            if (!notices.port) {
                throw new Error(noticesNotWired('TenantBillingModule: `notices.port`'));
            }
            if (!notices.record) {
                throw new Error(noticeRecordNotWired('TenantBillingModule: `notices.record`'));
            }
            providers.push(
                asProvider(SUBSCRIPTION_NOTICE_PORT_TOKEN, notices.port),
                asProvider(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN, notices.record),
            );
        }
        const subscriptionEnds = options.subscriptionEnds;
        // Where the application delivers the export itself, the platform has no
        // file to serve: it records the downloads the application reports, and
        // mounts no route of its own.
        const exportDelivered = deliversItsOwnExport(subscriptionEnds?.export);
        const exportServed = Boolean(subscriptionEnds) && !exportDelivered;
        if (subscriptionEnds) {
            if (!subscriptionEnds.export) {
                throw new Error(exportNotWired('TenantBillingModule: `subscriptionEnds.export`'));
            }
            if (declaresAnotherDeliverer(subscriptionEnds.export)) {
                throw new Error(
                    exportDeliveredByNobody(
                        'TenantBillingModule: `subscriptionEnds.export`',
                        subscriptionEnds.export,
                    ),
                );
            }
            if (!notices) {
                throw new Error(noticesNotWired('TenantBillingModule: `notices`'));
            }
            const deletion = subscriptionEnds.deletion;
            const installationProblem = installationIdentifierProblem(deletion?.installation);
            if (installationProblem) {
                throw new Error(
                    installationNotNamed(
                        'TenantBillingModule: `subscriptionEnds.deletion.installation`',
                        installationProblem,
                    ),
                );
            }
            if (!deletion.marks) {
                throw new Error(
                    installationMarksNotWired(
                        'TenantBillingModule: `subscriptionEnds.deletion.marks`',
                    ),
                );
            }
            refuseDeletionNotWired(deletion);
            const exportProviders = deliversItsOwnExport(subscriptionEnds.export)
                ? [TenantExportDeliveryService]
                : [
                      asProvider(TENANT_DATA_EXPORT_PORT_TOKEN, subscriptionEnds.export),
                      TenantDataExportService,
                  ];
            providers.push(
                asProvider(SUBSCRIPTION_END_PORT_TOKEN, subscriptionEnds.store),
                ...exportProviders,
                // From `config/saas.yaml`, as the two settings above it are.
                {
                    provide: END_OF_SUBSCRIPTION_TOKEN,
                    useFactory: (catalog: PlanCatalogSettings) =>
                        settingFromCatalog(catalog, 'endOfSubscription'),
                    inject: [PLAN_CATALOG_SETTINGS_TOKEN],
                },
                SubscriptionEndService,
                TrialEndService,
                DeletionReminderService,
                ...(subscriptionEnds.includeCron === false ? [] : [SubscriptionEndCron]),
                { provide: INSTALLATION_IDENTIFIER_TOKEN, useValue: deletion.installation },
                asProvider(INSTALLATION_MARK_PORT_TOKEN, deletion.marks),
                ...issuedDocumentStores(invoices, deletion.documents),
                InstallationMarkService,
                asProvider(TENANT_ERASERS_TOKEN, deletion.erasers),
                asProvider(TENANT_KEEP_REPORT_PORT_TOKEN, deletion.keep),
                asProvider(TENANT_DELETION_RECORD_PORT_TOKEN, deletion.records),
                asProvider(SUBSCRIBER_SHRINK_REPOSITORY_TOKEN, deletion.shrinks),
                asProvider(TENANT_DELETION_SUBSCRIBERS_TOKEN, deletion.subscribers),
                asProvider(TENANT_DELETION_TRANSACTION_RUNNER_TOKEN, deletion.transactionRunner),
                {
                    provide: SUBSCRIPTION_RETURN_TRANSACTION_RUNNER_TOKEN,
                    useExisting: TENANT_DELETION_TRANSACTION_RUNNER_TOKEN,
                },
                SubscriptionReturnService,
                TenantDeletionService,
                TenantDeletionReadingService,
                TenantOperatorDeletionService,
                TenantDeletionResumeService,
                TenantKeepReadingService,
                SubscriberClaimsReadingService,
                SubscriberShrinkService,
                SubscriberShrinkReadingService,
            );
        }
        const versionNotices = options.versionNotices;
        if (versionNotices) {
            if (!notices) {
                throw new Error(
                    'TenantBillingModule: `versionNotices` needs `notices` — the version notices ' +
                        'are sent through its port and recorded in its record.',
                );
            }
            providers.push(
                VersionNoticeService,
                ...(versionNotices.includeCron === false ? [] : [VersionNoticeCron]),
                // Where bookings are read: the notice of a newer add-on version
                // offered, and the run that makes a switch taken for the end of
                // a booking's term at that moment (`SC-BUN-110`, `SC-BUN-060`).
                ...(hasBookings ? [BundleVersionNoticeService, BundleVersionSwitchRunService] : []),
            );
        }
        const retirements = versionNotices?.retirements;
        if (retirements) {
            providers.push(
                asProvider(VERSION_RETIREMENT_REPOSITORY_TOKEN, retirements.repository),
                asProvider(
                    VERSION_RETIREMENT_TRANSACTION_RUNNER_TOKEN,
                    retirements.transactionRunner,
                ),
                ContractsUnderRetirementService,
                VersionRetirementService,
                RetirementMoveService,
                RetirementReminderService,
                RetirementSwitchService,
                // The catalogue asks before it ends a version whether
                // subscriptions still move onto it.
                { provide: PLAN_VERSION_ENDING_CHECK_TOKEN, useExisting: VersionRetirementService },
            );
        }
        const featureWithdrawals = versionNotices?.featureWithdrawals;
        if (featureWithdrawals) {
            providers.push(
                asProvider(FEATURE_WITHDRAWAL_REPOSITORY_TOKEN, featureWithdrawals.repository),
                asProvider(
                    FEATURE_WITHDRAWAL_TRANSACTION_RUNNER_TOKEN,
                    featureWithdrawals.transactionRunner,
                ),
                FeatureWithdrawalService,
                EndAtOnceService,
                // Where contracts are frozen, the reductions go into them.
                ...(hasContractFreeze ? [FeatureWithdrawalContractService] : []),
            );
        }
        // Retiring an add-on version reads the bookings and the versions they
        // name, which tenant billing has only where bookings are wired.
        const bundleRetirements =
            retirements?.bundleVersionRetirements && options.subscriptionBundleRepository
                ? retirements.bundleVersionRetirements
                : undefined;
        if (bundleRetirements) {
            providers.push(
                asProvider(BUNDLE_VERSION_RETIREMENT_REPOSITORY_TOKEN, bundleRetirements),
                BundleVersionRetirementService,
                BundleRetirementMoveService,
                BundleRetirementSwitchService,
                BundleRetirementReminderService,
                // The catalogue asks before it deletes an add-on whether
                // bookings still move onto one of its versions.
                {
                    provide: BUNDLE_DELETION_CHECK_TOKEN,
                    useExisting: BundleVersionRetirementService,
                },
                {
                    provide: ADD_ONS_AHEAD_TOKEN,
                    useFactory: (service: BundleVersionRetirementService): AddOnsAhead => ({
                        of: (subscriptionId) => service.addOnsAhead(subscriptionId),
                    }),
                    inject: [BundleVersionRetirementService],
                },
            );
        }
        // Confirmed terms are the operator's statement that they mean to retire
        // versions. Starting without anything that could announce one would
        // leave them looking for an action that is not there.
        providers.push({
            provide: ORDERLY_RETIREMENT_IS_WIRED,
            useFactory: (catalog: PlanCatalogSettings) => {
                const confirmed = retirementTermsConfirmed(catalog);
                if (confirmed && !retirements) {
                    throw new Error(
                        'config/saas.yaml confirms tenantBilling.orderlyRetirement.termsConfirmed, ' +
                            'but nothing can announce a retirement: it needs ' +
                            '`tenantBilling.versionNotices`, which turns the version notices on, ' +
                            'and a place to keep announcements (`VersionRetirement`, see ' +
                            '18-version-retirement.prisma). Wire both, or set termsConfirmed to false.',
                    );
                }
                return confirmed;
            },
            inject: [PLAN_CATALOG_SETTINGS_TOKEN],
        });
        if (options.tenantIdResolver) {
            providers.push({
                provide: TENANT_ID_RESOLVER_TOKEN,
                useValue: options.tenantIdResolver,
            });
        }
        if (options.extraProviders) providers.push(...options.extraProviders);

        return {
            module: TenantBillingModule,
            global: options.global ?? false,
            imports: options.imports ?? [],
            controllers: [
                TenantBillingController,
                TenantAccessStateController,
                ...(featureWithdrawals ? [FeatureWithdrawalTenantController] : []),
                ...(exportServed ? [TenantDataExportController] : []),
                ...(subscriptionEnds
                    ? [TenantKeepController, TenantSubscriptionReturnController]
                    : []),
                // The tenant reads its invoices where their documents are archived.
                ...(invoices?.renderer && invoices.archive && invoices.mail
                    ? [TenantInvoicesController]
                    : []),
            ],
            providers,
            exports: [
                ComposedTenantAuthGuard,
                TenantAdminGuard,
                PlanChangePreviewService,
                PLANS_AHEAD_TOKEN,
                PlanStepsWaitedForService,
                AddOnsBesideAChangeService,
                BookingLock,
                TrialConversionService,
                ChangesNotMadeService,
                ...(subscriptionEnds
                    ? [
                          SubscriptionEndService,
                          SubscriptionReturnService,
                          TrialEndService,
                          DeletionReminderService,
                          InstallationMarkService,
                          TenantDeletionService,
                          TenantDeletionReadingService,
                          TenantOperatorDeletionService,
                          TenantDeletionResumeService,
                          SubscriberClaimsReadingService,
                          SubscriberShrinkService,
                          SubscriberShrinkReadingService,
                      ]
                    : []),
                ...(exportDelivered ? [TenantExportDeliveryService] : []),
                SUBSCRIPTION_USAGE_PORT_TOKEN,
                USAGE_SNAPSHOT_PORT_TOKEN,
                SUBSCRIPTION_WRITE_PORT_TOKEN,
                ...(hasPendingPlanQueryPort ? [PendingPlanMaterializationService] : []),
                ...(hasContractFreeze
                    ? [
                          CONTRACT_FREEZE_PORT_TOKEN,
                          ContractRefreshService,
                          SubscriptionsWithoutContractService,
                      ]
                    : []),
                ...(hasContractFreeze && hasBookings ? [ContractAheadService] : []),
                ...(hasChargeJournal ? [SubscriberChargeService, SubscriberAccountService] : []),
                ...(invoices
                    ? [
                          SubscriptionInvoiceService,
                          InvoiceCancellationService,
                          InvoiceRegisterService,
                          InvoiceExportService,
                      ]
                    : []),
                ...(invoices?.renderer && invoices.archive && invoices.mail
                    ? [InvoiceDocumentService]
                    : []),
                ...(invoices && wiredConfirmations(invoices)
                    ? [ContractConfirmationService, ContractRegisterService]
                    : []),
                ...(invoices?.collections ? [InvoiceCollectionService] : []),
                ...(invoices?.collections && invoices.payments
                    ? [
                          InvoicePaymentService,
                          SubscriberCreditService,
                          SubscriberReconciliationService,
                          OpenItemsService,
                          OverdueInvoiceService,
                          InvoiceWriteOffService,
                          WriteOffTakingBackService,
                      ]
                    : []),
                ...(sendsPaymentLinks(options)
                    ? [InvoicePaymentLinkService, InvoicePaymentLinkUseService]
                    : []),
                ...(versionNotices ? [VersionNoticeService] : []),
                ...(hasBookings ? [BundleVersionOfferService, BundleVersionSwitchService] : []),
                ...(versionNotices && hasBookings
                    ? [BundleVersionNoticeService, BundleVersionSwitchRunService]
                    : []),
                ...(retirements
                    ? [
                          ContractsUnderRetirementService,
                          VersionRetirementService,
                          RetirementMoveService,
                          RetirementReminderService,
                          RetirementSwitchService,
                          PLAN_VERSION_ENDING_CHECK_TOKEN,
                      ]
                    : []),
                ...(featureWithdrawals ? [FeatureWithdrawalService, EndAtOnceService] : []),
                ...(featureWithdrawals && hasContractFreeze
                    ? [FeatureWithdrawalContractService]
                    : []),
                ...(bundleRetirements
                    ? [
                          BundleVersionRetirementService,
                          BundleRetirementMoveService,
                          BundleRetirementSwitchService,
                          BundleRetirementReminderService,
                          BUNDLE_DELETION_CHECK_TOKEN,
                      ]
                    : []),
                ...(options.extraExports ?? []),
            ],
        };
    }
}

// Re-export for consumers that want to register individual guard classes.
export type { Type as NestType };
