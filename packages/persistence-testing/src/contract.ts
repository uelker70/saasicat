// The executable persistence contract. Every adapter runs the SAME
// scenarios against its real database — this is what makes "functionally
// equivalent adapters" a verified claim instead of prose.
//
// Scenario groups gate on adapter capabilities and slices. A group the
// adapter's capabilities rule out is registered as skipped with the reason. A
// group whose port or seed writer is missing fails, unless the adapter names
// it in `gaps`: a skip is easy to read past in a green run, and a harness that
// forgot to wire a port it ships would otherwise pass without checking it.

import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, test, type TestContext } from 'node:test';
import type {
    ContractAgreement,
    NewSubscriberCharge,
    AppliedSettingsValues,
    ConfirmedPaymentMethod,
    CreateCheckoutOfferData,
    InstallationMark,
    NewMaintenanceWindow,
    NewTenantAccessHold,
    NewTenantDeletionRecord,
    TenantDeletionRecordPort,
    GatewayCustomerToForget,
    SubscriberRepository,
    SubscriberShrinkClose,
    SubscriberShrinkNotBegun,
    SubscriberShrinkRecord,
    SubscriberShrinkRepository,
    NewSubscriptionEnd,
    NewSubscriptionEndAnnouncement,
    NewTenantExportDownload,
    SubscriptionEndPort,
    CreateSubscriberData,
    SubscriberSearch,
    SubscriberJoinState,
    SubscriberJoinWrite,
    ImmediatePlanChangeInput,
    PlanChangeColumns,
    NewContractLineItemData,
    NewSubscriptionContractData,
    PaymentEventClaim,
    RecordSubscriberPaymentMethodData,
    ScheduledPlanChangeInput,
    SubscriberPaymentMethodRecord,
    SubscriberPaymentMethodReference,
    SubscriptionContractParties,
    SubscriptionContractRecord,
    NewBundleVersionRetirement,
    NewSubscriptionInvoice,
    SubscriberChargeRecord,
    SubscriberCreditRecord,
    SubscriptionInvoicePayment,
    SubscriptionInvoiceRecord,
    NewInvoiceCollection,
    InvoiceCollectionRecord,
    InvoiceRegisterPage,
    InvoiceRegisterRange,
    IssuedInvoiceAmounts,
    OwingInvoicePage,
    NewSubscriberPayment,
    NewSubscriberPayout,
    PlannedInvoiceCollection,
    ReportedSubscriberRefund,
    ReportedSubscriberReversal,
    SubscriberPaymentRepository,
    TaxTreatment,
    VatIdCheck,
    NewVersionRetirement,
    NoticeToRecord,
    SubscriptionNoticeKey,
    SubscriptionNoticeRepository,
    SubscriptionUsageRecord,
    TransactionContext,
    VersionRetirementRepository,
    BundleVersionRetirementRepository,
    FeatureWithdrawalRepository,
    NewFeatureWithdrawal,
    TermsVersionToArchive,
    ContractConfirmationToArchive,
} from '@saasicat/core';
import {
    BILLING_ERROR_CODES,
    CATALOG_ERROR_CODES,
    CONTRACT_ERROR_CODES,
    CONTRACT_REGISTER_STATES,
    INVOICE_ERROR_CODES,
    NO_SCHEDULED_CHANGE,
    PROMO_ERROR_CODES,
    SETTINGS_ERROR_CODES,
    TERMS_MEDIA_TYPE,
    collectionAttemptKey,
    contractRegisterWindowOf,
    contractStandingOn,
    counterEntryOf,
    draftCancellationInvoice,
    draftCorrectedReplacementInvoice,
    draftReplacementInvoice,
    isPersistenceRefusal,
    lineCorrectionsOf,
    movedPaymentParts,
    paidByShares,
    pendingAgreementColumns,
    planSubscriberJoin,
    subscriberSearchTermsOf,
    subscriptionAsChanged,
    sumToCents,
    taxPerRate,
    writtenReplacementOf,
} from '@saasicat/core';
import type {
    ContractGap,
    PersistenceAdapterContractOptions,
    PersistenceContractHarness,
} from './harness.types.js';

const LOCK_HOLD_MS = 150;

/** A tenant's user changing its billing details, tagged as the audit log tags them. */
const TENANT_USER = 'web:owner@tenant.example:tenant-self-service';

/** An id no version carries. */
const NO_SUCH_VERSION = '00000000-0000-4000-8000-000000000000';

/** An id no booking carries. */
const NO_SUCH_BOOKING = '00000000-0000-4000-8000-000000000001';

/**
 * The installation's zone a write is made in, where a scenario is not about
 * zones: a window it opens is billed on the UTC day of its start, which the
 * scenarios name.
 */
const UTC_INSTALLATION = 'UTC';

/** When the subscriber agreed to a contract's terms, where a scenario does not ask. */
const AGREED_AT = new Date('2026-01-01T00:00:00.000Z');

/** What a subscriber agrees to by scheduling a change, where a scenario does not ask. */
const AGREEMENT: ContractAgreement = {
    termsVersion: null,
    cancellationNoticeDays: 14,
    agreedAt: AGREED_AT,
};

/** What a subscriber agreed to by scheduling a change, read back as it was written. */
const SCHEDULED_AGREEMENT: ContractAgreement = {
    termsVersion: '2026-10',
    cancellationNoticeDays: 90,
    agreedAt: new Date('2026-04-02T03:04:05.678Z'),
};

/** A plan draft on `planKey`, starting on `validFrom`. */
function planDraft(planKey: string, validFrom: string) {
    return {
        planId: planKey,
        features: ['CORE'],
        quotas: {},
        monthlyNet: '10.00',
        yearlyNet: '100.00',
        validFrom,
    };
}

/** What a publication records, starting on `validFrom`. */
function publishedOn(validFrom: string, publishedByUserId: string | null) {
    return {
        publishedByUserId,
        publishedChanges: [],
        nonRegressive: true,
        validFrom: new Date(`${validFrom}T00:00:00.000Z`),
        validUntil: null,
    };
}

/**
 * An `assert.rejects` validator: refused by the adapter with the platform's
 * `code`, and with `params` where they are given.
 */
function refusedAs(
    code: string,
    params?: Readonly<Record<string, unknown>>,
): (error: unknown) => true {
    return (error) => {
        assert.ok(isPersistenceRefusal(error), `a PersistenceRefusal, not ${String(error)}`);
        assert.equal(error.code, code);
        if (params) assert.deepEqual(error.params, params);
        return true;
    };
}

/** The treatment the invoices of the contract record, unless a scenario names another. */
const INVOICE_TREATMENT: TaxTreatment = {
    kind: 'standard',
    rate: 19,
    note: null,
    adapter: { name: '@saasicat/tax-de', version: '1.0.0-rc.25' },
};

/** An offer as a pricing page stores it: one plan line, priced. */
const OFFER: CreateCheckoutOfferData = {
    planKey: 'STANDARD',
    planVersionId: null,
    billingCycle: 'monthly',
    priceBreakdown: {
        currency: 'EUR',
        billingCycle: 'monthly',
        planNet: 49,
        bundlesNet: 0,
        regularNet: 49,
        effectiveNet: 49,
        vatRate: 19,
        effectiveGross: 58.31,
    },
};

/** The day and the zone the register invariant reads every scenario's contracts on. */
const REGISTER_DAY = '2026-02-17';
const REGISTER_ZONE = 'Europe/Berlin';

/** The parties of a contract with the subscriber `subscriberId`, as copied at conclusion. */
function partiesWith(subscriberId: string, legalName: string): SubscriptionContractParties {
    return {
        subscriberId,
        subscriber: {
            customerNumber: 'K-10001',
            legalName,
            vatId: 'DE123456789',
            taxNumber: null,
            addressLine1: 'Hauptstraße 1',
            addressLine2: null,
            postalCode: '10115',
            city: 'Berlin',
            country: 'DE',
        },
        issuer: {
            legalName: 'Example Software GmbH',
            vatId: 'DE987654321',
            taxNumber: '12/345/67890',
            addressLine1: 'Werkstraße 5',
            addressLine2: null,
            postalCode: '80331',
            city: 'München',
            country: 'DE',
        },
    };
}

/** A gateway event at `gatewayAccount`, as the log records it. */
function eventAt(
    gatewayAccount: string,
    eventId: string,
    about: Partial<PaymentEventClaim> = {},
): PaymentEventClaim {
    return {
        gatewayAccount,
        eventId,
        provider: 'stripe',
        sessionId: `cs_${eventId}`,
        kind: 'payment-method-confirmed',
        summary: { type: 'card', last4: '4242' },
        ...about,
    };
}

/** A card confirmed at `gatewayAccount` under `paymentMethodRef`, every optional detail unknown but the ones a card has. */
const CARD: ConfirmedPaymentMethod = {
    type: 'card',
    brand: 'visa',
    last4: '4242',
    expiryMonth: 12,
    expiryYear: 2030,
    country: null,
    bankCode: null,
    mandateReference: null,
    customerRef: 'cus_1',
    paymentMethodRef: 'pm_card',
};

function paymentMethodFor(
    subscriberId: string,
    paymentMethodRef: string,
    confirmedAt: string,
    gatewayAccount = 'stripe-main',
): RecordSubscriberPaymentMethodData {
    return {
        ...CARD,
        paymentMethodRef,
        subscriberId,
        gatewayAccount,
        provider: 'stripe',
        confirmedAt: new Date(confirmedAt),
    };
}

/** Which payment method to ask about: a subscriber, an account, a reference. */
function reference(
    subscriberId: string,
    paymentMethodRef: string,
    gatewayAccount = 'stripe-main',
): SubscriberPaymentMethodReference {
    return { subscriberId, gatewayAccount, paymentMethodRef };
}

/** A new subscriber for the tenant `tenantId`, every detail but the legal name unknown. */
function subscriberFor(tenantId: string, legalName: string): CreateSubscriberData {
    return {
        tenantId,
        legalName,
        vatId: null,
        taxNumber: null,
        addressLine1: null,
        addressLine2: null,
        postalCode: null,
        city: null,
        country: null,
        invoiceEmail: null,
        business: null,
        customerNumberPrefix: '',
    };
}

/** The contract concluded from the offer `offerId`: one plan line, as agreed. */
function contractFromOffer(
    offerId: string,
    parties: SubscriptionContractParties,
): NewSubscriptionContractData {
    return {
        tenantId: `tenant-${offerId}`,
        parties,
        cancellationNoticeDays: 14,
        termsVersion: null,
        agreedAt: AGREED_AT,
        effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
        originalOfferId: offerId,
        priceSnapshot: {
            currency: 'EUR',
            billingCycle: 'monthly',
            subtotalNet: 49,
            discountNet: 0,
            totalNet: 49,
            vatRate: 19,
            totalGross: 58.31,
        },
        lineItems: [
            {
                kind: 'plan',
                sourceKey: 'STANDARD',
                sourceVersionId: null,
                titleSnapshot: 'Standard',
                descriptionSnapshot: null,
                quantity: 1,
                unit: null,
                priceNet: 49,
                priceGross: 58.31,
                billingCycle: 'monthly',
                currency: 'EUR',
                taxRate: 19,
                taxAmount: 9.31,
                minimumTermUntil: null,
                featuresSnapshot: [],
                quotaEffectsSnapshot: {},
                metadata: null,
            },
        ],
    };
}

/**
 * What each gap stands for: the reason a skipped scenario reports, and whether
 * a harness provides it. `present` asks for the same members the gated
 * scenarios check, so a gap declared for a part the harness wires is caught.
 */
const CONTRACT_GAPS: Record<
    ContractGap,
    { reason: string; present: (harness: PersistenceContractHarness) => boolean }
> = {
    atomicPlanBinding: {
        reason: 'adapter does not expose atomic plan-binding writes',
        present: ({ adapter }) => Boolean(adapter.tenantSubscriptionWrite),
    },
    atomicOnboarding: {
        reason: 'adapter does not expose atomic onboarding writes',
        present: ({ adapter }) =>
            typeof adapter.tenantSubscriptionWrite?.applyOnboardingSelection === 'function',
    },
    promoCodes: {
        reason: 'adapter provides no PromoCodeRepository',
        present: ({ adapter }) => Boolean(adapter.promoCodeRepository),
    },
    promoCodeRedemptions: {
        reason: 'adapter provides no PromoCodeRedemptionRepository',
        present: ({ adapter }) => Boolean(adapter.promoCodeRedemptionRepository),
    },
    promoCodeHolds: {
        reason: 'adapter provides no PromoCodeHoldRepository beside its PromoCodeRepository',
        present: ({ adapter }) =>
            Boolean(adapter.promoCodeHoldRepository && adapter.promoCodeRepository),
    },
    promoSubscriptionLookup: {
        reason: 'adapter provides no PromoSubscriptionLookup',
        present: ({ adapter }) => Boolean(adapter.promoSubscriptionLookup),
    },
    planRepository: {
        reason: 'adapter provides no PlanRepository',
        present: ({ adapter }) => Boolean(adapter.planRepository),
    },
    planCatalogRead: {
        reason: 'adapter provides no PlanCatalogReadSink beside a PlanRepository that publishes and ends versions',
        present: ({ adapter }) => {
            const repository = adapter.planRepository;
            return Boolean(
                adapter.planCatalogReadSink &&
                repository?.createPlanVersionDraft &&
                repository.publishPlanVersionDraft &&
                repository.findActivePlanVersion &&
                typeof repository.terminate === 'function',
            );
        },
    },
    planLifecycle: {
        reason: 'adapter provides no time-aware PlanRepository lifecycle',
        present: ({ adapter }) => {
            const repository = adapter.planRepository;
            return Boolean(
                repository?.createPlanVersionDraft &&
                repository.publishPlanVersionDraft &&
                repository.findVersionById &&
                typeof repository.findActivePlanVersion === 'function',
            );
        },
    },
    planRetirement: {
        reason: 'adapter provides no PlanRepository that retires and finds plans by key',
        present: ({ adapter }) =>
            Boolean(
                adapter.planRepository?.softDelete &&
                typeof adapter.planRepository.findByKey === 'function',
            ),
    },
    planVersionReads: {
        reason: 'adapter provides no PlanRepository that reads versions by plan key',
        present: ({ adapter }) => {
            const repository = adapter.planRepository;
            return Boolean(
                repository?.listVersions &&
                repository.findCurrentDraft &&
                typeof repository.findLatestLivePlanVersion === 'function',
            );
        },
    },
    planVersionRetirement: {
        reason: 'adapter provides no PlanRepository that reads versions and retires plans',
        present: ({ adapter }) => {
            const repository = adapter.planRepository;
            return Boolean(
                repository?.createPlanVersionDraft &&
                repository.publishPlanVersionDraft &&
                repository.listVersions &&
                repository.findCurrentDraft &&
                repository.findLatestLivePlanVersion &&
                typeof repository.softDelete === 'function',
            );
        },
    },
    bundleRepository: {
        reason: 'adapter provides no BundleRepository',
        present: ({ adapter }) => Boolean(adapter.bundleRepository),
    },
    bundleValidity: {
        reason: 'adapter provides no time-aware BundleRepository',
        present: ({ adapter }) =>
            typeof adapter.bundleRepository?.findActiveBundleVersion === 'function',
    },
    bundleDraftDiscard: {
        reason: 'adapter provides no BundleRepository that discards drafts',
        present: ({ adapter }) => typeof adapter.bundleRepository?.deleteDraft === 'function',
    },
    bundleDraftPublish: {
        reason: 'adapter provides no BundleRepository that publishes drafts',
        present: ({ adapter }) => typeof adapter.bundleRepository?.publishDraft === 'function',
    },
    planDraftPublish: {
        reason: 'adapter provides no PlanRepository that creates, publishes and reads drafts',
        present: ({ adapter }) => {
            const repository = adapter.planRepository;
            return Boolean(
                repository?.createPlanVersionDraft &&
                repository.publishPlanVersionDraft &&
                typeof repository.findVersionById === 'function',
            );
        },
    },
    planDraftDiscard: {
        reason: 'adapter provides no PlanRepository that discards drafts',
        present: ({ adapter }) => {
            const repository = adapter.planRepository;
            return Boolean(
                repository?.createPlanVersionDraft &&
                repository.publishPlanVersionDraft &&
                repository.findVersionById &&
                typeof repository.deletePlanVersionDraft === 'function',
            );
        },
    },
    bundleRetirement: {
        reason: 'adapter provides no BundleRepository that retires and finds bundles by key',
        present: ({ adapter }) =>
            Boolean(
                adapter.bundleRepository?.softDelete &&
                typeof adapter.bundleRepository.findByKey === 'function',
            ),
    },
    bundleBookings: {
        reason: 'adapter provides no SubscriptionBundleRepository or bundle catalog',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriptionBundleRepository &&
                typeof seed.createBundleVersion === 'function',
            ),
    },
    halfCancelledBookingSeed: {
        reason: 'adapter harness cannot write the half-cancelled shape',
        present: ({ seed }) => typeof seed.clearBookingRequestDate === 'function',
    },
    foreignBookingCycleSeed: {
        reason: 'adapter harness cannot write a rhythm the platform never writes',
        present: ({ seed }) => typeof seed.setBookingCycle === 'function',
    },
    countByPlanVersionId: {
        reason: 'adapter does not implement countByPlanVersionId (fail-closed fallback)',
        present: ({ adapter }) =>
            typeof adapter.subscriptionRepository.countByPlanVersionId === 'function',
    },
    audit: {
        reason: 'adapter provides no AuditPort/AuditQueryPort pair',
        present: ({ adapter }) => Boolean(adapter.audit && adapter.auditQuery),
    },
    mfa: {
        reason: 'adapter provides no MfaPort',
        present: ({ adapter }) => Boolean(adapter.mfa),
    },
    subscriptionContracts: {
        reason: 'adapter provides no SubscriptionContractRepository, or no subscriber seed for it',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriptionContractRepository &&
                typeof seed.createSubscriber === 'function',
            ),
    },
    subscribers: {
        reason: 'adapter provides no SubscriberRepository',
        present: ({ adapter }) => Boolean(adapter.subscriberRepository),
    },
    closedTenantLinkSeed: {
        reason: 'harness cannot close a subscriber’s tenant link, which no repository method does',
        present: ({ seed }) => typeof seed.closeTenantLink === 'function',
    },
    paymentEventLog: {
        reason: 'adapter provides no PaymentEventLog',
        present: ({ adapter }) => Boolean(adapter.paymentEventLog),
    },
    subscriberPaymentMethods: {
        reason: 'adapter provides no SubscriberPaymentMethodRepository, or no subscriber seed for it',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriberPaymentMethodRepository &&
                typeof seed.createSubscriber === 'function',
            ),
    },
    subscriberLedger: {
        reason: 'adapter provides no SubscriberLedgerRepository, or no contracts and subscriber seed for it',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriberLedgerRepository &&
                adapter.subscriptionContractRepository &&
                typeof seed.createSubscriber === 'function',
            ),
    },
    subscriptionInvoices: {
        reason: 'adapter provides no SubscriptionInvoiceRepository, or no charge journal, contracts and subscriber seed for it',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriptionInvoiceRepository &&
                adapter.subscriberLedgerRepository &&
                adapter.subscriptionContractRepository &&
                typeof seed.createSubscriber === 'function',
            ),
    },
    invoiceArchive: {
        reason: 'adapter provides no InvoiceArchivePort, or nothing an invoice needs before it',
        present: (harness) =>
            Boolean(
                harness.adapter.invoiceArchive &&
                CONTRACT_GAPS.subscriptionInvoices.present(harness),
            ),
    },
    invoiceCollections: {
        reason: 'adapter provides no InvoiceCollectionRepository, or nothing an invoice, a payment method or a payment needs before it',
        present: (harness) =>
            Boolean(
                harness.adapter.invoiceCollectionRepository &&
                // An invoice that owes nothing is collected no further, which
                // the attempts read off what the payments settle.
                harness.adapter.subscriberPaymentRepository &&
                CONTRACT_GAPS.subscriptionInvoices.present(harness) &&
                CONTRACT_GAPS.subscriberPaymentMethods.present(harness),
            ),
    },
    subscriberPayments: {
        reason: 'adapter provides no SubscriberPaymentRepository, or nothing a collection attempt needs before it',
        present: (harness) =>
            Boolean(
                harness.adapter.subscriberPaymentRepository &&
                CONTRACT_GAPS.invoiceCollections.present(harness),
            ),
    },
    subscriberJoins: {
        reason: 'adapter provides no SubscriberJoinRepository, or nothing a subscriber, a closed link, a payment method and a payment need before it',
        present: (harness) =>
            Boolean(
                harness.adapter.subscriberJoinRepository &&
                harness.adapter.subscriberRepository &&
                CONTRACT_GAPS.closedTenantLinkSeed.present(harness) &&
                CONTRACT_GAPS.subscriberPayments.present(harness),
            ),
    },
    checkoutOffers: {
        reason: 'adapter provides no CheckoutOfferRepository',
        present: ({ adapter }) => Boolean(adapter.checkoutOfferRepository),
    },
    appliedSettings: {
        reason: 'adapter provides no AppliedSettingsPort',
        present: ({ adapter }) => Boolean(adapter.appliedSettings),
    },
    termsArchive: {
        reason: 'adapter provides no TermsArchivePort',
        present: ({ adapter }) => Boolean(adapter.termsArchive),
    },
    contractConfirmations: {
        reason: 'adapter provides no ContractConfirmationRepository, or no contracts, subscriber seed and seed for a contract written before confirmations',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.contractConfirmationRepository &&
                adapter.subscriptionContractRepository &&
                typeof seed.createSubscriber === 'function' &&
                typeof seed.markContractWrittenBeforeConfirmations === 'function',
            ),
    },
    contractConfirmationArchive: {
        reason: 'adapter provides no ContractConfirmationArchivePort, or no contracts and subscriber seed for it',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.contractConfirmationArchive &&
                adapter.subscriptionContractRepository &&
                typeof seed.createSubscriber === 'function',
            ),
    },
    maintenanceWindows: {
        reason: 'adapter provides no MaintenanceWindowPort',
        present: ({ adapter }) => Boolean(adapter.maintenanceWindows),
    },
    installationMark: {
        reason: 'adapter provides no InstallationMarkPort',
        present: ({ adapter }) => Boolean(adapter.installationMark),
    },
    installationMarkBeforeOperationSeed: {
        reason: 'harness cannot write a mark without its operation, which no repository method does',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.installationMark &&
                typeof seed.markInstallationBeforeItsOperation === 'function',
            ),
    },
    tenantAccessHolds: {
        reason: 'adapter provides no TenantAccessHoldPort',
        present: ({ adapter }) => Boolean(adapter.tenantAccessHolds),
    },
    subscriptionEnds: {
        reason: 'adapter provides no SubscriptionEndPort',
        present: ({ adapter }) => Boolean(adapter.subscriptionEnds),
    },
    cancelledSubscriptions: {
        reason: 'adapter provides no SubscriptionUsagePort that lists the cancelled subscriptions',
        present: ({ adapter }) => typeof adapter.subscriptionUsage?.listCancelled === 'function',
    },
    subscriptionNotices: {
        reason: 'adapter provides no SubscriptionNoticeRepository',
        present: ({ adapter }) => Boolean(adapter.subscriptionNotices),
    },
    uncountedNoticeSeed: {
        reason: 'harness cannot write a delivered notice without its count, which no repository method does',
        present: ({ seed }) => typeof seed.markNoticeDeliveredBeforeItsCount === 'function',
    },
    tenantDeletions: {
        reason: 'adapter provides no TenantDeletionRecordPort, or no subscriber seed for it',
        present: ({ adapter, seed }) =>
            Boolean(adapter.tenantDeletions && typeof seed.createSubscriber === 'function'),
    },
    subscriberShrinks: {
        reason: 'adapter provides no SubscriberShrinkRepository, or no subscriber and link seed for it',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriberShrinks &&
                adapter.subscriberRepository &&
                typeof seed.createSubscriber === 'function' &&
                typeof seed.closeTenantLink === 'function',
            ),
    },
    versionRetirements: {
        reason: 'adapter provides no VersionRetirementRepository',
        present: ({ adapter }) => Boolean(adapter.versionRetirements),
    },
    subscriptionUsage: {
        reason: 'adapter provides no SubscriptionUsagePort',
        present: ({ adapter }) => Boolean(adapter.subscriptionUsage),
    },
    boundSubscriptions: {
        reason: 'adapter provides no SubscriptionUsagePort that lists a version',
        present: ({ adapter }) =>
            typeof adapter.subscriptionUsage?.listBoundToVersion === 'function',
    },
    bundleVersionRetirements: {
        reason: 'adapter provides no BundleVersionRetirementRepository',
        present: ({ adapter }) => Boolean(adapter.bundleVersionRetirements),
    },
    bookingsOfVersion: {
        reason: 'adapter provides no SubscriptionBundleRepository that lists an add-on version',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriptionBundleRepository?.listOfVersion &&
                typeof seed.createBundleVersion === 'function',
            ),
    },
    bookingsMoved: {
        reason: 'adapter provides no SubscriptionBundleRepository that moves a booking to another version',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriptionBundleRepository?.moveToVersion &&
                typeof seed.createBundleVersion === 'function',
            ),
    },
    bookingsScheduled: {
        reason: 'adapter provides no SubscriptionBundleRepository that schedules a switch to another version',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriptionBundleRepository?.scheduleVersion &&
                adapter.subscriptionBundleRepository.unscheduleVersion &&
                adapter.subscriptionBundleRepository.listScheduledVersionsDue &&
                typeof seed.createBundleVersion === 'function',
            ),
    },
    subscriptionsById: {
        reason: 'adapter provides no SubscriptionUsagePort that reads subscriptions by id',
        present: ({ adapter }) => typeof adapter.subscriptionUsage?.listByIds === 'function',
    },
    featureWithdrawals: {
        reason: 'adapter provides no FeatureWithdrawalRepository',
        present: ({ adapter }) => Boolean(adapter.featureWithdrawals),
    },
    bookingsEndedNow: {
        reason: 'adapter provides no SubscriptionBundleRepository that ends a cancelled booking at once',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriptionBundleRepository?.endNow &&
                typeof seed.createBundleVersion === 'function',
            ),
    },
    bookingsEndPutBack: {
        reason: 'adapter provides no SubscriptionBundleRepository that puts back a booking ended at once',
        present: ({ adapter, seed }) =>
            Boolean(
                adapter.subscriptionBundleRepository?.restoreCancellation &&
                typeof seed.createBundleVersion === 'function',
            ),
    },
    subscriptionsEndedNow: {
        reason: 'adapter provides no TenantSubscriptionWritePort that ends a cancelled subscription at once',
        present: ({ adapter }) => typeof adapter.tenantSubscriptionWrite?.endNow === 'function',
    },
    subscriptionsStartedAgain: {
        reason: 'adapter provides no TenantSubscriptionWritePort and SubscriptionUsagePort to start an ended subscription again and read it back',
        present: ({ adapter }) =>
            typeof adapter.tenantSubscriptionWrite?.startAgain === 'function' &&
            Boolean(adapter.subscriptionUsage),
    },
    trialsEnded: {
        reason: 'adapter provides no TenantSubscriptionWritePort that ends a trial that ran out',
        present: ({ adapter }) => typeof adapter.tenantSubscriptionWrite?.endTrial === 'function',
    },
};

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/** A moment a scenario waits for, and the call that marks it reached. */
function signal(): { reached: Promise<void>; reach: () => void } {
    let reach = () => {};
    const reached = new Promise<void>((resolve) => {
        reach = resolve;
    });
    return { reached, reach };
}

/** Runs a write and answers what it answered, and the window of time it ran in. */
async function timed<T>(
    write: () => Promise<T>,
): Promise<{ result: T; from: number; until: number }> {
    const from = Date.now();
    const result = await write();
    return { result, from, until: Date.now() };
}

/** Whether `date` falls inside the window a timed write ran in. */
function inWindow(date: Date, window: { from: number; until: number }): boolean {
    return date.getTime() >= window.from && date.getTime() <= window.until;
}

/** A moment `days` from now; negative for the past. */
function inDays(days: number): Date {
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

/**
 * Registers the contract suite on the ambient `node:test` runner:
 *
 * ```ts
 * persistenceAdapterContract({
 *     name: 'adapter-prisma @ postgres',
 *     create: () => createPrismaHarness(),
 * });
 * ```
 */
export function persistenceAdapterContract(options: PersistenceAdapterContractOptions): void {
    const declaredGaps = new Set<ContractGap>(options.gaps ?? []);
    let harness: PersistenceContractHarness;

    /**
     * Ends a scenario whose part the harness does not provide: as a skip when
     * the adapter declared the gap, as a failure naming the declaration when it
     * did not.
     *
     * Each scenario states what it needs beside `CONTRACT_GAPS`, so the two can
     * disagree — about a member the harness wires but the scenario cannot call,
     * or after one of them is edited. Asked first, the registry turns that into
     * one failure saying so; otherwise the scenario would demand a declaration
     * the declaration check then rejects, and no `gaps` value would pass.
     */
    function missing(t: TestContext, gap: ContractGap): void {
        const { reason, present } = CONTRACT_GAPS[gap];
        if (present(harness)) {
            assert.fail(
                `'${gap}' counts as provided, yet this scenario found a member it needs missing ` +
                    'or not callable. Check that the harness wires the port itself; if it does, ' +
                    `the contract's check for '${gap}' and this scenario disagree, which is a ` +
                    'defect in @saasicat/persistence-testing.',
            );
        }
        if (declaredGaps.has(gap)) {
            t.skip(reason);
            return;
        }
        assert.fail(
            `${reason}. Wire it into the harness, or declare \`gaps: ['${gap}']\` in ` +
                'persistenceAdapterContract if the adapter deliberately does not provide it.',
        );
    }

    describe(`persistence adapter contract: ${options.name}`, () => {
        before(async () => {
            harness = await options.create();
        });
        after(async () => {
            await harness.close?.();
        });
        beforeEach(async () => {
            await harness.reset();
        });
        // Whatever a scenario wrote, the open items the store lists are the
        // ones the rule in `@saasicat/core` finds: a section that writes
        // settlements or credit entries checks the SQL sums without knowing.
        afterEach(async () => {
            await theOpenItemsAreWhatTheRuleFinds();
        });
        // Likewise the contract register: whatever contracts a scenario wrote,
        // superseded, ended or scheduled, each state lists exactly those its
        // days put there.
        afterEach(async () => {
            await theRegisterIsWhatTheStandingsSay();
        });

        test('the declared gaps are exactly the parts the harness does not provide', () => {
            const gaps = Object.keys(CONTRACT_GAPS) as ContractGap[];
            const absent = gaps.filter((gap) => !CONTRACT_GAPS[gap].present(harness));
            // A plain JavaScript harness is not type-checked, so a misspelt name
            // arrives here; reported as wired, it would say the opposite of what it is.
            const known = (gap: string) => Object.prototype.hasOwnProperty.call(CONTRACT_GAPS, gap);
            const unknown = [...declaredGaps].filter((gap) => !known(gap));
            const stale = [...declaredGaps].filter((gap) => known(gap) && !absent.includes(gap));
            const undeclared = absent.filter((gap) => !declaredGaps.has(gap));
            const problems = [
                unknown.length > 0 &&
                    `declared as gaps but not parts of the contract: ${unknown.join(', ')} ` +
                        '(ContractGap lists the names)',
                stale.length > 0 &&
                    `declared as gaps but wired into the harness: ${stale.join(', ')}`,
                undeclared.length > 0 &&
                    `not wired into the harness and not declared as gaps: ${undeclared.join(', ')}`,
            ].filter(Boolean);
            assert.deepEqual(problems, [], problems.join('; '));
        });

        // -------------------------------------------------------------
        // Subscriptions + plan-version resolution
        // -------------------------------------------------------------

        test('findByTenantId returns the tenant subscription with plan-version limits', async () => {
            const { seed, adapter } = harness;
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: { users: 5 },
                features: ['CORE'],
                published: true,
            });
            await seed.createSubscription({
                tenantId: 'tenant-a',
                plan: 'STARTER',
                planVersionId,
            });

            const record = await adapter.subscriptionRepository.findByTenantId('tenant-a');
            assert.ok(record, 'subscription expected');
            assert.equal(record.tenantId, 'tenant-a');
            assert.equal(record.plan, 'STARTER');
            assert.equal(record.planVersionId, planVersionId);
            assert.deepEqual(record.planVersion.quotas, { users: 5 });
            assert.deepEqual(record.planVersion.features, ['CORE']);
        });

        test('a subscription carries its negotiated limits in the shape the platform applies', async () => {
            // `quotas[key]` replaces the plan's value, `features` adds to the
            // plan's. The stored JSON is handed back in that shape and no other:
            // an adapter that passes it through untyped hands the entitlement a
            // shape it reads nothing from.
            const { seed, adapter } = harness;
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: { users: 5 },
                features: ['CORE'],
                published: true,
            });
            await seed.createSubscription({
                tenantId: 'tenant-negotiated',
                plan: 'STARTER',
                planVersionId,
                customLimits: { quotas: { users: 50, storage: -1 }, features: ['EXPORT'] },
            });
            await seed.createSubscription({
                tenantId: 'tenant-plain',
                plan: 'STARTER',
                planVersionId,
            });

            const negotiated =
                await adapter.subscriptionRepository.findByTenantId('tenant-negotiated');
            assert.deepEqual(negotiated?.customLimits, {
                quotas: { users: 50, storage: -1 },
                features: ['EXPORT'],
            });
            const plain = await adapter.subscriptionRepository.findByTenantId('tenant-plain');
            assert.equal(plain?.customLimits ?? null, null, 'none stored reads as none');
        });

        test('negotiated limits in a shape the platform does not read are left out', async () => {
            // `{ maxUsers: 20 }` is a shape one application stored before the
            // platform settled on `quotas`. Handed through, it reads as "no
            // override" without a word; the adapter keeps what it can read and
            // leaves the rest out, and says so in its log.
            const { seed, adapter } = harness;
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: { users: 5 },
                features: ['CORE'],
                published: true,
            });
            await seed.createSubscription({
                tenantId: 'tenant-historical',
                plan: 'STARTER',
                planVersionId,
                customLimits: { maxUsers: 20, quotas: { users: 7, seats: 'many' } },
            });

            const record = await adapter.subscriptionRepository.findByTenantId('tenant-historical');
            // `seats` is left out rather than read as unlimited: the plan's value
            // applies, which is declared and can be counted.
            assert.deepEqual(record?.customLimits, { quotas: { users: 7 } });
        });

        test('findByTenantId is tenant-isolated', async () => {
            const { seed, adapter } = harness;
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            await seed.createSubscription({
                tenantId: 'tenant-a',
                plan: 'STARTER',
                planVersionId,
            });

            assert.equal(await adapter.subscriptionRepository.findByTenantId('tenant-b'), null);
        });

        test('the entitlement read resolves the version on sale, not a draft, and the newest of several without dates', async () => {
            const { seed, adapter } = harness;
            await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: { users: 1 },
                features: [],
                published: true,
                superseded: true,
            });
            await seed.createPlanVersion({
                planKey: 'PRO',
                version: 2,
                quotas: { users: 2 },
                features: [],
                published: true,
            });
            await seed.createPlanVersion({
                planKey: 'PRO',
                version: 3,
                quotas: { users: 3 },
                features: [],
                published: false,
            });

            const live = await adapter.planVersionRepository.findActive('PRO', new Date());
            assert.ok(live, 'a version on sale expected');
            assert.equal(
                live.planId,
                'PRO',
                'port-facing plan identity must remain the semantic plan key',
            );
            assert.deepEqual(live.quotas, { users: 2 });
        });

        test('immediate plan change binds plan and active PlanVersion consistently', async (t) => {
            const { seed, adapter } = harness;
            if (!adapter.tenantSubscriptionWrite) {
                missing(t, 'atomicPlanBinding');
                return;
            }
            const oldVersion = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: { users: 2 },
                features: [],
                published: true,
            });
            const targetVersion = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: { users: 20 },
                features: ['PRO'],
                published: true,
            });
            await seed.createSubscription({
                tenantId: 'tenant-plan-change',
                plan: 'STARTER',
                planVersionId: oldVersion.planVersionId,
            });

            const change = await adapter.tenantSubscriptionWrite.changePlanImmediate(
                'tenant-plan-change',
                {
                    planId: 'PRO',
                    cycle: 'YEARLY',
                    periodStart: null,
                    periodEnd: null,
                    timeZone: UTC_INSTALLATION,
                    nextStatus: null,
                    // The row has no cancellation, so this claims it.
                    expectedCanceledAt: null,
                    keepsBoundVersion: false,
                    quotedPlanVersionId: null,
                },
            );
            assert.equal(change.claimed, true, 'the plan write did not claim the row');

            const changed =
                await adapter.subscriptionRepository.findByTenantId('tenant-plan-change');
            assert.ok(changed, 'changed subscription expected');
            assert.equal(changed.plan, 'PRO');
            assert.equal(changed.planVersionId, targetVersion.planVersionId);
            assert.equal(changed.planVersion.planId, 'PRO');
            // A contract freeze trusts this declaration at start, so it has to
            // say what the write just did.
            assert.notEqual(
                adapter.tenantSubscriptionWrite.bindsPlanVersion,
                false,
                'the write binds the version it sells but declares that it does not',
            );
        });

        test('a plan change binds the version on sale on the day it takes effect, not the newest published', async (t) => {
            const { seed, adapter } = harness;
            const repository = adapter.planRepository;
            if (!adapter.tenantSubscriptionWrite) {
                missing(t, 'atomicPlanBinding');
                return;
            }
            if (
                !repository?.createPlanVersionDraft ||
                !repository.publishPlanVersionDraft ||
                !repository.findActivePlanVersion
            ) {
                missing(t, 'planLifecycle');
                return;
            }
            const publish = async (
                draft: ReturnType<typeof planDraft> & { baseVersionId?: string },
                validFrom: string,
            ) =>
                repository.publishPlanVersionDraft!(
                    (await repository.createPlanVersionDraft!(draft)).id,
                    publishedOn(validFrom, null),
                );
            const current = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            await repository.create({ planKey: 'SCHEDULED', label: 'Scheduled' });
            const onSale = await publish(planDraft('SCHEDULED', '2026-01-01'), '2026-01-01');
            // Published as well, and the newest — but it starts in June.
            const fromJune = await publish(
                { ...planDraft('SCHEDULED', '2026-06-01'), baseVersionId: onSale.id },
                '2026-06-01',
            );

            const cases: Array<[string, string, string]> = [
                ['tenant-before-june', '2026-03-01', onSale.id],
                ['tenant-from-june', '2026-06-01', fromJune.id],
            ];
            for (const [tenantId, day, expected] of cases) {
                await seed.createSubscription({
                    tenantId,
                    plan: 'STARTER',
                    planVersionId: current.planVersionId,
                });
                const periodStart = new Date(`${day}T00:00:00.000Z`);
                const change = await adapter.tenantSubscriptionWrite.changePlanImmediate(tenantId, {
                    planId: 'SCHEDULED',
                    cycle: 'MONTHLY',
                    periodStart,
                    periodEnd: new Date(periodStart.getTime() + 30 * 24 * 60 * 60 * 1000),
                    timeZone: UTC_INSTALLATION,
                    nextStatus: null,
                    expectedCanceledAt: null,
                    keepsBoundVersion: false,
                    quotedPlanVersionId: null,
                });
                assert.equal(change.claimed, true, `the change for ${tenantId} claimed nothing`);
                assert.equal(
                    (await adapter.subscriptionRepository.findByTenantId(tenantId))?.planVersionId,
                    expected,
                    `a change taking effect on ${day} binds the version on sale that day`,
                );
            }
        });

        test('a plan change for a tenant without a subscription is refused as gone', async (t) => {
            const writer = harness.adapter.tenantSubscriptionWrite;
            if (!writer) {
                missing(t, 'atomicPlanBinding');
                return;
            }
            await assert.rejects(
                () =>
                    writer.changePlanImmediate('tenant-without-subscription', {
                        planId: 'PRO',
                        cycle: 'MONTHLY',
                        periodStart: null,
                        periodEnd: null,
                        timeZone: UTC_INSTALLATION,
                        nextStatus: null,
                        expectedCanceledAt: null,
                        keepsBoundVersion: false,
                        quotedPlanVersionId: null,
                    }),
                refusedAs(BILLING_ERROR_CODES.SUBSCRIPTION_NOT_FOUND, {
                    tenantId: 'tenant-without-subscription',
                }),
            );
        });

        test('a plan change to a plan with no version in effect is refused as gone', async (t) => {
            const { seed, adapter } = harness;
            const writer = adapter.tenantSubscriptionWrite;
            if (!writer) {
                missing(t, 'atomicPlanBinding');
                return;
            }
            if (writer.bindsPlanVersion === false) {
                t.skip('the write binds no plan version, so it asks for none');
                return;
            }
            const current = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            // The plan exists, with nothing published yet.
            await seed.createPlanVersion({
                planKey: 'UNRELEASED',
                version: 1,
                quotas: {},
                features: [],
                published: false,
            });
            await seed.createSubscription({
                tenantId: 'tenant-unreleased-plan',
                plan: 'STARTER',
                planVersionId: current.planVersionId,
            });
            await assert.rejects(
                () =>
                    writer.changePlanImmediate('tenant-unreleased-plan', {
                        planId: 'UNRELEASED',
                        cycle: 'MONTHLY',
                        periodStart: new Date('2026-05-01T00:00:00.000Z'),
                        periodEnd: new Date('2026-06-01T00:00:00.000Z'),
                        timeZone: UTC_INSTALLATION,
                        nextStatus: null,
                        expectedCanceledAt: null,
                        keepsBoundVersion: false,
                        quotedPlanVersionId: null,
                    }),
                refusedAs(BILLING_ERROR_CODES.NO_ACTIVE_PLAN_VERSION, {
                    planId: 'UNRELEASED',
                    asOf: '2026-05-01',
                }),
            );
            const unchanged =
                await adapter.subscriptionRepository.findByTenantId('tenant-unreleased-plan');
            assert.equal(unchanged?.plan, 'STARTER', 'nothing was written');
        });

        // @requirement SC-SUB-024
        describe('a change that leaves the plan as it is', () => {
            /** A tenant on LOYAL v1 while v2 is the version in effect. */
            async function onASupersededVersion(
                t: TestContext,
                tenantId: string,
            ): Promise<
                | {
                      writer: NonNullable<
                          PersistenceContractHarness['adapter']['tenantSubscriptionWrite']
                      >;
                      bound: string;
                      live: string;
                  }
                | undefined
            > {
                const { seed, adapter } = harness;
                const writer = adapter.tenantSubscriptionWrite;
                if (!writer) {
                    missing(t, 'atomicPlanBinding');
                    return undefined;
                }
                if (writer.bindsPlanVersion === false) {
                    t.skip('the write binds no plan version, so it keeps none either');
                    return undefined;
                }
                const bound = await seed.createPlanVersion({
                    planKey: 'LOYAL',
                    version: 1,
                    quotas: { users: 5 },
                    features: [],
                    published: true,
                });
                const live = await seed.createPlanVersion({
                    planKey: 'LOYAL',
                    version: 2,
                    quotas: { users: 10 },
                    features: [],
                    published: true,
                });
                await seed.createSubscription({
                    tenantId,
                    plan: 'LOYAL',
                    planVersionId: bound.planVersionId,
                });
                return { writer, bound: bound.planVersionId, live: live.planVersionId };
            }

            const toYearly = (keepsBoundVersion: boolean) => ({
                planId: 'LOYAL',
                cycle: 'YEARLY',
                periodStart: new Date('2026-05-01T00:00:00.000Z'),
                periodEnd: new Date('2027-05-01T00:00:00.000Z'),
                timeZone: UTC_INSTALLATION,
                nextStatus: null,
                expectedCanceledAt: null,
                keepsBoundVersion,
                quotedPlanVersionId: null as string | null,
            });

            test('keeps the version the subscriber is bound to when the change moves only the rhythm', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-rhythm-only');
                if (!tenant) return;

                const change = await tenant.writer.changePlanImmediate(
                    'tenant-rhythm-only',
                    toYearly(true),
                );

                assert.equal(change.claimed, true);
                assert.equal(change.billingCycle, 'YEARLY');
                const after =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-rhythm-only',
                    );
                assert.equal(after?.planVersionId, tenant.bound, 'still on the version bought');
            });

            test('binds the version in effect of another plan, whatever the change asks to keep', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-scheduled-downgrade');
                if (!tenant) return;
                const other = await harness.seed.createPlanVersion({
                    planKey: 'SMALLER',
                    version: 1,
                    quotas: { users: 2 },
                    features: [],
                    published: true,
                });

                await tenant.writer.changePlanImmediate('tenant-scheduled-downgrade', {
                    ...toYearly(true),
                    planId: 'SMALLER',
                });

                const after = await harness.adapter.subscriptionRepository.findByTenantId(
                    'tenant-scheduled-downgrade',
                );
                assert.equal(after?.plan, 'SMALLER');
                assert.equal(after?.planVersionId, other.planVersionId);
            });

            // @requirement SC-CHG-022
            test('binds another plan at the version it was quoted at, not one published since', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-quoted-version');
                if (!tenant) return;
                const quoted = await harness.seed.createPlanVersion({
                    planKey: 'SMALLER',
                    version: 1,
                    quotas: { users: 2 },
                    features: [],
                    published: true,
                });
                const publishedSince = await harness.seed.createPlanVersion({
                    planKey: 'SMALLER',
                    version: 2,
                    quotas: { users: 3 },
                    features: [],
                    published: true,
                });

                await tenant.writer.changePlanImmediate('tenant-quoted-version', {
                    ...toYearly(true),
                    planId: 'SMALLER',
                    quotedPlanVersionId: quoted.planVersionId,
                });

                const after =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-quoted-version',
                    );
                assert.equal(after?.plan, 'SMALLER');
                assert.equal(after?.planVersionId, quoted.planVersionId, 'the version quoted');
                assert.notEqual(after?.planVersionId, publishedSince.planVersionId);
            });

            // @requirement SC-SUB-021
            test('binds a newer version of the same plan taken as an offer, not one published since', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-version-switch');
                if (!tenant) return;
                const publishedSince = await harness.seed.createPlanVersion({
                    planKey: 'LOYAL',
                    version: 3,
                    quotas: { users: 20 },
                    features: [],
                    published: true,
                });

                // The plan and the rhythm stay, and no window is opened: the
                // switch keeps the term, and only the version moves.
                const change = await tenant.writer.changePlanImmediate('tenant-version-switch', {
                    ...toYearly(false),
                    periodStart: null,
                    periodEnd: null,
                    timeZone: UTC_INSTALLATION,
                    quotedPlanVersionId: tenant.live,
                });

                assert.equal(change.claimed, true);
                const after =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-version-switch',
                    );
                assert.equal(after?.plan, 'LOYAL');
                assert.equal(after?.planVersionId, tenant.live, 'the version taken');
                assert.notEqual(after?.planVersionId, publishedSince.planVersionId);
            });

            // @requirement SC-SUB-021
            test('keeps the version bound where a newer version of the same plan it names has ended by the day it lands', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-named-version-gone');
                if (!tenant) return;
                const end = harness.adapter.planRepository?.terminate?.bind(
                    harness.adapter.planRepository,
                );
                if (!end) {
                    t.skip('the plan repository ends no versions');
                    return;
                }
                const publishedSince = await harness.seed.createPlanVersion({
                    planKey: 'LOYAL',
                    version: 3,
                    quotas: { users: 20 },
                    features: [],
                    published: true,
                });
                // Taken while it was sold, ended before the term it was taken for.
                await end(tenant.live, new Date('2026-04-15T00:00:00.000Z'));

                const change = await tenant.writer.changePlanImmediate(
                    'tenant-named-version-gone',
                    {
                        ...toYearly(false),
                        quotedPlanVersionId: tenant.live,
                    },
                );

                assert.equal(change.claimed, true);
                const after = await harness.adapter.subscriptionRepository.findByTenantId(
                    'tenant-named-version-gone',
                );
                assert.equal(after?.planVersionId, tenant.bound, 'the version bought');
                assert.notEqual(after?.planVersionId, publishedSince.planVersionId);
            });

            // @requirement SC-SUB-021
            test('claims nothing where the binding moved since the caller read it', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-binding-moved');
                if (!tenant) return;

                // The caller read the subscription bound to the newer version;
                // it is on the older one, so the switch was decided from a
                // state that is not there.
                const change = await tenant.writer.changePlanImmediate('tenant-binding-moved', {
                    ...toYearly(false),
                    periodStart: null,
                    periodEnd: null,
                    timeZone: UTC_INSTALLATION,
                    quotedPlanVersionId: tenant.live,
                    expectedPlanVersionId: tenant.live,
                });

                assert.equal(change.claimed, false);
                const after =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-binding-moved',
                    );
                assert.equal(after?.planVersionId, tenant.bound, 'nothing written');
            });

            // @requirement SC-SUB-021
            test('binds the version quoted or nothing, where the change asks for that version alone', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-quoted-only');
                if (!tenant) return;
                const end = harness.adapter.planRepository?.terminate?.bind(
                    harness.adapter.planRepository,
                );
                if (!end) {
                    t.skip('the plan repository ends no versions');
                    return;
                }
                // Ended after it was offered, before the switch is written.
                await end(tenant.live, new Date('2026-04-15T00:00:00.000Z'));

                const change = await tenant.writer.changePlanImmediate('tenant-quoted-only', {
                    ...toYearly(false),
                    periodStart: null,
                    periodEnd: null,
                    timeZone: UTC_INSTALLATION,
                    quotedPlanVersionId: tenant.live,
                    quotedVersionOnly: true,
                    expectedPlanVersionId: tenant.bound,
                });

                assert.equal(change.claimed, false);
                const after =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-quoted-only',
                    );
                assert.equal(after?.planVersionId, tenant.bound, 'nothing written');
            });

            // @requirement SC-SUB-021
            test('a scheduled change claims the binding and the change already scheduled, where the caller names them', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-scheduled-claim');
                if (!tenant) return;
                const schedule = (
                    pendingPlan: string,
                    expected: Pick<
                        ScheduledPlanChangeInput,
                        'expectedPlanVersionId' | 'expectedPendingPlan'
                    >,
                ) =>
                    tenant.writer.schedulePlanChange('tenant-scheduled-claim', {
                        pendingPlan,
                        pendingBillingCycle: 'YEARLY',
                        pendingEffectiveAt: new Date('2027-05-01T00:00:00.000Z'),
                        pendingAgreement: AGREEMENT,
                        pendingChangeVersionId: tenant.live,
                        expectedCanceledAt: null,
                        ...expected,
                    });

                const first = await schedule('LOYAL', {
                    expectedPlanVersionId: tenant.bound,
                    expectedPendingPlan: null,
                });
                // Something is scheduled now, and the caller read nothing.
                const overNothing = await schedule('OTHER', { expectedPendingPlan: null });
                // The binding the caller read is not the one there.
                const overAnotherBinding = await schedule('OTHER', {
                    expectedPlanVersionId: tenant.live,
                    expectedPendingPlan: 'LOYAL',
                });
                // What is there is what the first one wrote.
                const overWhatIsThere = await schedule('LOYAL', {
                    expectedPlanVersionId: tenant.bound,
                    expectedPendingPlan: 'LOYAL',
                });

                assert.deepEqual(
                    [first, overNothing, overAnotherBinding, overWhatIsThere].map((r) => r.claimed),
                    [true, false, false, true],
                );
            });

            // @requirement SC-SUB-031
            describe('a write that keeps the change the subscription scheduled', () => {
                /** A subscription on LOYAL's first version with `scheduled` waiting, moved to SUCCESSOR. */
                async function moved(
                    t: TestContext,
                    tenantId: string,
                    scheduled: (tenant: { live: string }) => {
                        pendingPlan: string;
                        pendingChangeVersionId: string | null;
                    },
                ) {
                    const tenant = await onASupersededVersion(t, tenantId);
                    const usage = harness.adapter.subscriptionUsage;
                    if (!tenant || !usage) {
                        if (tenant) t.skip('the adapter reads no subscription usage');
                        return null;
                    }
                    const successor = await harness.seed.createPlanVersion({
                        planKey: 'SUCCESSOR',
                        version: 1,
                        quotas: { users: 10 },
                        features: [],
                        published: true,
                    });
                    await tenant.writer.schedulePlanChange(tenantId, {
                        ...scheduled(tenant),
                        pendingBillingCycle: 'YEARLY',
                        pendingEffectiveAt: new Date('2027-05-01T00:00:00.000Z'),
                        pendingAgreement: SCHEDULED_AGREEMENT,
                        expectedCanceledAt: null,
                    });
                    const change = await tenant.writer.changePlanImmediate(tenantId, {
                        planId: 'SUCCESSOR',
                        cycle: 'MONTHLY',
                        periodStart: null,
                        periodEnd: null,
                        timeZone: UTC_INSTALLATION,
                        nextStatus: null,
                        expectedCanceledAt: null,
                        expectedPlanVersionId: tenant.bound,
                        keepsBoundVersion: false,
                        quotedPlanVersionId: successor.planVersionId,
                        quotedVersionOnly: true,
                        keepsPendingChange: true,
                    });
                    assert.equal(change.claimed, true);
                    const after = await usage.findForTenant(tenantId);
                    assert.equal(after?.planVersion?.id, successor.planVersionId, 'moved');
                    return { after, tenant, usage, successor: successor.planVersionId };
                }

                /** The move undone: from `successor` back onto `quoted`, as a version of `planId`. */
                const putBack = (
                    planId: string,
                    quoted: string,
                    successor: string,
                    restoresQuotedVersion: boolean,
                ): ImmediatePlanChangeInput => ({
                    planId,
                    cycle: 'MONTHLY',
                    periodStart: null,
                    periodEnd: null,
                    timeZone: UTC_INSTALLATION,
                    nextStatus: null,
                    expectedCanceledAt: null,
                    expectedPlanVersionId: successor,
                    keepsBoundVersion: false,
                    quotedPlanVersionId: quoted,
                    quotedVersionOnly: true,
                    keepsPendingChange: true,
                    restoresQuotedVersion,
                });

                test('a change of rhythm on the plan it left follows it to the new plan', async (t) => {
                    const result = await moved(t, 'tenant-keeps-rhythm', () => ({
                        pendingPlan: 'LOYAL',
                        pendingChangeVersionId: null,
                    }));
                    if (!result) return;

                    assert.equal(result.after?.pendingPlan, 'SUCCESSOR');
                    assert.equal(result.after?.pendingBillingCycle, 'YEARLY');
                    assert.equal(
                        result.after?.pendingEffectiveAt?.toISOString(),
                        '2027-05-01T00:00:00.000Z',
                    );
                    assert.equal(result.after?.pendingChangeVersionId, null);
                    assert.deepEqual(
                        result.after?.pendingAgreement,
                        SCHEDULED_AGREEMENT,
                        'what was agreed for it goes with it',
                    );
                });

                test('a change that names a version stays as it was scheduled', async (t) => {
                    const result = await moved(t, 'tenant-keeps-named', (tenant) => ({
                        pendingPlan: 'LOYAL',
                        pendingChangeVersionId: tenant.live,
                    }));
                    if (!result) return;

                    assert.equal(result.after?.pendingPlan, 'LOYAL');
                    assert.equal(result.after?.pendingChangeVersionId, result.tenant.live);
                    assert.equal(result.after?.pendingBillingCycle, 'YEARLY');
                    assert.deepEqual(result.after?.pendingAgreement, SCHEDULED_AGREEMENT);
                });

                test('puts it back on the version it left, ended or not, with what it scheduled', async (t) => {
                    const repository = harness.adapter.planRepository;
                    const end = repository?.terminate?.bind(repository);
                    if (!end) {
                        t.skip('the plan repository ends no versions');
                        return;
                    }
                    const result = await moved(t, 'tenant-put-back', () => ({
                        pendingPlan: 'LOYAL',
                        pendingChangeVersionId: null,
                    }));
                    if (!result) return;
                    const { tenant, usage, successor } = result;
                    // Taken off sale by its own end: no booking takes it any more.
                    await end(tenant.bound, new Date('2026-04-15T00:00:00.000Z'));

                    const asABooking = await tenant.writer.changePlanImmediate(
                        'tenant-put-back',
                        putBack('LOYAL', tenant.bound, successor, false),
                    );
                    const asAPutBack = await tenant.writer.changePlanImmediate(
                        'tenant-put-back',
                        putBack('LOYAL', tenant.bound, successor, true),
                    );

                    assert.deepEqual([asABooking.claimed, asAPutBack.claimed], [false, true]);
                    const after = await usage.findForTenant('tenant-put-back');
                    assert.equal(after?.planVersion?.id, tenant.bound, 'back on the version left');
                    assert.equal(after?.plan, 'LOYAL');
                    assert.equal(after?.pendingPlan, 'LOYAL', 'the change of rhythm came back too');
                    assert.equal(after?.pendingBillingCycle, 'YEARLY');
                });

                test('puts back no version of another plan than the one it names', async (t) => {
                    const result = await moved(t, 'tenant-put-back-elsewhere', () => ({
                        pendingPlan: 'LOYAL',
                        pendingChangeVersionId: null,
                    }));
                    if (!result) return;
                    const { tenant, usage, successor } = result;

                    const change = await tenant.writer.changePlanImmediate(
                        'tenant-put-back-elsewhere',
                        putBack('SUCCESSOR', tenant.bound, successor, true),
                    );

                    assert.equal(change.claimed, false);
                    const after = await usage.findForTenant('tenant-put-back-elsewhere');
                    assert.equal(after?.planVersion?.id, successor, 'nothing written');
                });
            });

            describe('a plan change taken back', () => {
                /**
                 * A subscription read as it stood, then moved by a plan change
                 * to SUCCESSOR in a yearly window of its own, made active, its
                 * scheduled change cleared — with the take-back of that change.
                 */
                async function changedAfterTheRead(t: TestContext, tenantId: string) {
                    const tenant = await onASupersededVersion(t, tenantId);
                    const usage = harness.adapter.subscriptionUsage;
                    if (!tenant || !usage) {
                        if (tenant) t.skip('the adapter reads no subscription usage');
                        return null;
                    }
                    const successor = await harness.seed.createPlanVersion({
                        planKey: 'SUCCESSOR',
                        version: 1,
                        quotas: { users: 10 },
                        features: [],
                        published: true,
                    });
                    // Billed on the 31st, in a window a short month cut to the
                    // 28th: the day billed on is not the window's start.
                    const opened = await tenant.writer.changePlanImmediate(tenantId, {
                        planId: 'LOYAL',
                        cycle: 'MONTHLY',
                        periodStart: new Date('2026-01-31T00:00:00.000Z'),
                        periodEnd: new Date('2026-02-28T00:00:00.000Z'),
                        timeZone: UTC_INSTALLATION,
                        nextStatus: 'PAST_DUE',
                        expectedCanceledAt: null,
                        keepsBoundVersion: true,
                        quotedPlanVersionId: null,
                    });
                    await tenant.writer.changePlanImmediate(tenantId, {
                        planId: 'LOYAL',
                        cycle: 'MONTHLY',
                        periodStart: null,
                        periodEnd: null,
                        timeZone: UTC_INSTALLATION,
                        nextStatus: null,
                        expectedCanceledAt: null,
                        keepsBoundVersion: true,
                        quotedPlanVersionId: null,
                        putsBack: {
                            status: 'PAST_DUE',
                            currentPeriodStart: new Date('2026-02-28T00:00:00.000Z'),
                            currentPeriodEnd: new Date('2026-03-31T00:00:00.000Z'),
                            billingAnchorDay: 31,
                            billingTimeZone: UTC_INSTALLATION,
                            scheduledChange: NO_SCHEDULED_CHANGE,
                            asChanged: {
                                plan: 'LOYAL',
                                billingCycle: 'MONTHLY',
                                status: 'PAST_DUE',
                                currentPeriodStart: new Date('2026-01-31T00:00:00.000Z'),
                                currentPeriodEnd: new Date('2026-02-28T00:00:00.000Z'),
                                billingAnchorDay: 31,
                                billingTimeZone: UTC_INSTALLATION,
                                scheduledChange: NO_SCHEDULED_CHANGE,
                            },
                        },
                    });
                    await tenant.writer.schedulePlanChange(tenantId, {
                        pendingPlan: 'LOYAL',
                        pendingBillingCycle: 'YEARLY',
                        pendingEffectiveAt: new Date('2026-03-31T00:00:00.000Z'),
                        pendingChangeVersionId: tenant.live,
                        pendingAgreement: AGREEMENT,
                        expectedCanceledAt: null,
                    });
                    const read = await usage.findForTenant(tenantId);
                    assert.ok(read && opened.claimed);
                    assert.deepEqual(
                        [read.currentPeriodStart?.toISOString(), read.billingAnchorDay],
                        ['2026-02-28T00:00:00.000Z', 31],
                        'the fixture holds the day billed on apart from the window',
                    );

                    const change: ImmediatePlanChangeInput = {
                        planId: 'SUCCESSOR',
                        cycle: 'YEARLY',
                        periodStart: new Date('2026-03-10T00:00:00.000Z'),
                        periodEnd: new Date('2027-03-10T00:00:00.000Z'),
                        // An installation in Berlin since the window it puts
                        // back was opened in UTC: both go back.
                        timeZone: 'Europe/Berlin',
                        nextStatus: 'ACTIVE',
                        expectedCanceledAt: null,
                        expectedPlanVersionId: tenant.bound,
                        keepsBoundVersion: false,
                        quotedPlanVersionId: successor.planVersionId,
                        quotedVersionOnly: true,
                    };
                    const changed = await tenant.writer.changePlanImmediate(tenantId, change);
                    const afterChange = await usage.findForTenant(tenantId);
                    assert.ok(changed.claimed);
                    assert.deepEqual(
                        [
                            afterChange?.status,
                            afterChange?.billingAnchorDay,
                            afterChange?.billingTimeZone,
                            afterChange?.pendingPlan,
                        ],
                        ['ACTIVE', 10, 'Europe/Berlin', null],
                        'the change moved what is put back',
                    );

                    const before: PlanChangeColumns = {
                        plan: read.plan,
                        billingCycle: read.billingCycle,
                        status: read.status,
                        currentPeriodStart: read.currentPeriodStart,
                        currentPeriodEnd: read.currentPeriodEnd,
                        billingAnchorDay: read.billingAnchorDay ?? null,
                        billingTimeZone: read.billingTimeZone,
                        scheduledChange: {
                            pendingPlan: read.pendingPlan,
                            pendingBillingCycle: read.pendingBillingCycle,
                            pendingEffectiveAt: read.pendingEffectiveAt,
                            pendingChangeVersionId: read.pendingChangeVersionId ?? null,
                            ...pendingAgreementColumns(read.pendingAgreement ?? null),
                        },
                    };
                    const takeBack: ImmediatePlanChangeInput = {
                        planId: read.plan,
                        cycle: read.billingCycle,
                        periodStart: null,
                        periodEnd: null,
                        timeZone: UTC_INSTALLATION,
                        nextStatus: null,
                        expectedCanceledAt: null,
                        expectedPlanVersionId: successor.planVersionId,
                        keepsBoundVersion: false,
                        quotedPlanVersionId: tenant.bound,
                        quotedVersionOnly: true,
                        restoresQuotedVersion: true,
                        putsBack: {
                            status: before.status,
                            currentPeriodStart: before.currentPeriodStart,
                            currentPeriodEnd: before.currentPeriodEnd,
                            billingAnchorDay: before.billingAnchorDay ?? null,
                            billingTimeZone: before.billingTimeZone,
                            scheduledChange: before.scheduledChange,
                            asChanged: subscriptionAsChanged(before, change),
                        },
                    };
                    return { tenant, usage, read, takeBack };
                }

                /** What a take-back writes back, as a reader sees it. */
                const facts = (row: SubscriptionUsageRecord | null) => ({
                    plan: row?.plan,
                    billingCycle: row?.billingCycle,
                    planVersionId: row?.planVersion?.id,
                    status: row?.status,
                    currentPeriodStart: row?.currentPeriodStart?.toISOString(),
                    currentPeriodEnd: row?.currentPeriodEnd?.toISOString(),
                    billingAnchorDay: row?.billingAnchorDay,
                    billingTimeZone: row?.billingTimeZone,
                    pendingPlan: row?.pendingPlan,
                    pendingBillingCycle: row?.pendingBillingCycle,
                    pendingEffectiveAt: row?.pendingEffectiveAt?.toISOString(),
                    pendingChangeVersionId: row?.pendingChangeVersionId,
                    pendingAgreement: row?.pendingAgreement,
                });

                // @requirement SC-CHG-025
                test('leaves the subscription as it was read', async (t) => {
                    const tenantId = 'tenant-change-taken-back';
                    const result = await changedAfterTheRead(t, tenantId);
                    if (!result) return;
                    const { tenant, usage, read, takeBack } = result;

                    const takenBack = await tenant.writer.changePlanImmediate(tenantId, takeBack);

                    assert.equal(takenBack.claimed, true);
                    assert.deepEqual(facts(await usage.findForTenant(tenantId)), facts(read));
                });

                // @requirement SC-CHG-011
                describe('over a write another request made since the change', () => {
                    const since: {
                        readonly what: string;
                        readonly tenantId: string;
                        readonly write: (
                            writer: NonNullable<
                                PersistenceContractHarness['adapter']['tenantSubscriptionWrite']
                            >,
                            tenantId: string,
                        ) => Promise<{ claimed: boolean }>;
                    }[] = [
                        {
                            what: 'a change scheduled',
                            tenantId: 'tenant-taken-back-over-a-schedule',
                            write: (writer, tenantId) =>
                                writer.schedulePlanChange(tenantId, {
                                    pendingPlan: 'SUCCESSOR',
                                    pendingBillingCycle: 'MONTHLY',
                                    pendingEffectiveAt: new Date('2027-03-10T00:00:00.000Z'),
                                    pendingChangeVersionId: null,
                                    pendingAgreement: SCHEDULED_AGREEMENT,
                                    expectedCanceledAt: null,
                                }),
                        },
                        {
                            what: 'a status set',
                            tenantId: 'tenant-taken-back-over-a-status',
                            write: (writer, tenantId) =>
                                writer.changePlanImmediate(tenantId, {
                                    planId: 'SUCCESSOR',
                                    cycle: 'YEARLY',
                                    periodStart: null,
                                    periodEnd: null,
                                    timeZone: UTC_INSTALLATION,
                                    nextStatus: 'PAST_DUE',
                                    expectedCanceledAt: null,
                                    keepsBoundVersion: true,
                                    quotedPlanVersionId: null,
                                }),
                        },
                    ];
                    for (const { what, tenantId, write } of since) {
                        test(`claims nothing, and ${what} stands`, async (t) => {
                            const result = await changedAfterTheRead(t, tenantId);
                            if (!result) return;
                            const { tenant, usage, takeBack } = result;
                            const made = await write(tenant.writer, tenantId);
                            assert.ok(made.claimed, `${what} in between`);
                            const standing = facts(await usage.findForTenant(tenantId));

                            const takenBack = await tenant.writer.changePlanImmediate(
                                tenantId,
                                takeBack,
                            );

                            assert.equal(takenBack.claimed, false);
                            assert.deepEqual(facts(await usage.findForTenant(tenantId)), standing);
                        });
                    }
                });
            });

            test('a write that does not keep the change the subscription scheduled clears it', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-clears-change');
                const usage = harness.adapter.subscriptionUsage;
                if (!tenant || !usage) return;
                await tenant.writer.schedulePlanChange('tenant-clears-change', {
                    pendingPlan: 'LOYAL',
                    pendingBillingCycle: 'YEARLY',
                    pendingEffectiveAt: new Date('2027-05-01T00:00:00.000Z'),
                    pendingAgreement: SCHEDULED_AGREEMENT,
                    pendingChangeVersionId: null,
                    expectedCanceledAt: null,
                });
                const before = await usage.findForTenant('tenant-clears-change');
                assert.deepEqual(before?.pendingAgreement, SCHEDULED_AGREEMENT, 'recorded with it');

                await tenant.writer.changePlanImmediate('tenant-clears-change', {
                    ...toYearly(false),
                    periodStart: null,
                    periodEnd: null,
                    timeZone: UTC_INSTALLATION,
                    quotedPlanVersionId: tenant.live,
                });

                const after = await usage.findForTenant('tenant-clears-change');
                assert.equal(after?.pendingPlan, null);
                assert.equal(after?.pendingEffectiveAt, null);
                assert.equal(after?.pendingAgreement, null, 'and what was agreed for it');
            });

            // @requirement SC-PLAN-016
            test('binds the version in effect where the version quoted has ended by the day it lands', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-quoted-ended');
                if (!tenant) return;
                const repository = harness.adapter.planRepository;
                const end = repository?.terminate?.bind(repository);
                if (!end) {
                    t.skip('the plan repository ends no versions');
                    return;
                }
                const quoted = await harness.seed.createPlanVersion({
                    planKey: 'ENDING',
                    version: 1,
                    quotas: { users: 2 },
                    features: [],
                    published: true,
                });
                const inEffect = await harness.seed.createPlanVersion({
                    planKey: 'ENDING',
                    version: 2,
                    quotas: { users: 3 },
                    features: [],
                    published: true,
                });
                // Ended after the change was quoted, before it lands in May.
                await end(quoted.planVersionId, new Date('2026-04-15T00:00:00.000Z'));

                await tenant.writer.changePlanImmediate('tenant-quoted-ended', {
                    ...toYearly(true),
                    planId: 'ENDING',
                    quotedPlanVersionId: quoted.planVersionId,
                });

                const after =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-quoted-ended',
                    );
                assert.equal(
                    after?.planVersionId,
                    inEffect.planVersionId,
                    'an ended version is booked',
                );
            });

            // @requirement SC-CHG-022
            test('does not bind a quoted version of another plan', async (t) => {
                // A due change read back with its plan and its version out of
                // step — a query of the installation's own, a row edited by
                // hand — binds the plan's version in effect, never a version
                // of a plan the subscription is not moving to.
                const tenant = await onASupersededVersion(t, 'tenant-quoted-elsewhere');
                if (!tenant) return;
                const inEffect = await harness.seed.createPlanVersion({
                    planKey: 'ELSEWHERE',
                    version: 1,
                    quotas: { users: 2 },
                    features: [],
                    published: true,
                });

                await tenant.writer.changePlanImmediate('tenant-quoted-elsewhere', {
                    ...toYearly(true),
                    planId: 'ELSEWHERE',
                    quotedPlanVersionId: tenant.live,
                });

                const after =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-quoted-elsewhere',
                    );
                assert.equal(after?.plan, 'ELSEWHERE');
                assert.equal(after?.planVersionId, inEffect.planVersionId);
            });

            // @requirement SC-CHG-022
            test('binds a quoted version that has not begun only as far as a sale that day would', async (t) => {
                // Published ahead of its date, the next version is live before it
                // is in effect. A change quoted at it and landing before its date
                // binds what a sale on that day binds, not the price it will
                // have from its date on.
                const tenant = await onASupersededVersion(t, 'tenant-quoted-ahead');
                if (!tenant) return;
                const repository = harness.adapter.planRepository;
                if (
                    !repository?.create ||
                    !repository.createPlanVersionDraft ||
                    !repository.publishPlanVersionDraft
                ) {
                    t.skip('the plan repository publishes no versions with a date');
                    return;
                }
                await repository.create({ planKey: 'AHEAD', label: 'Ahead' });
                const publish = async (validFrom: string) => {
                    const draft = await repository.createPlanVersionDraft!({
                        planId: 'AHEAD',
                        features: [],
                        quotas: { users: 2 },
                        monthlyNet: '10.00',
                        yearlyNet: '100.00',
                        validFrom: validFrom.slice(0, 10),
                    });
                    return repository.publishPlanVersionDraft!(draft.id, {
                        publishedByUserId: null,
                        publishedChanges: [],
                        nonRegressive: true,
                        validFrom: new Date(validFrom),
                        validUntil: null,
                    });
                };
                await publish('2026-01-01T00:00:00.000Z');
                const ahead = await publish('2027-01-01T00:00:00.000Z');
                await harness.seed.createSubscription({
                    tenantId: 'tenant-sold-ahead',
                    plan: 'LOYAL',
                    planVersionId: tenant.bound,
                });

                await tenant.writer.changePlanImmediate('tenant-quoted-ahead', {
                    ...toYearly(true),
                    planId: 'AHEAD',
                    quotedPlanVersionId: ahead.id,
                });
                await tenant.writer.changePlanImmediate('tenant-sold-ahead', {
                    ...toYearly(false),
                    planId: 'AHEAD',
                });

                const quoted =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-quoted-ahead',
                    );
                const sold =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-sold-ahead',
                    );
                assert.equal(quoted?.planVersionId, sold?.planVersionId);
            });

            // @requirement SC-CHG-022
            test('keeps the version bound where the plan stays, whatever version is quoted', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-quoted-same-plan');
                if (!tenant) return;

                await tenant.writer.changePlanImmediate('tenant-quoted-same-plan', {
                    ...toYearly(true),
                    quotedPlanVersionId: tenant.live,
                });

                const after =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-quoted-same-plan',
                    );
                assert.equal(after?.planVersionId, tenant.bound, 'still on the version bought');
            });

            test('binds the version in effect when the change is a sale', async (t) => {
                const tenant = await onASupersededVersion(t, 'tenant-sold-again');
                if (!tenant) return;

                await tenant.writer.changePlanImmediate('tenant-sold-again', toYearly(false));

                const after =
                    await harness.adapter.subscriptionRepository.findByTenantId(
                        'tenant-sold-again',
                    );
                assert.equal(after?.planVersionId, tenant.live);
            });
        });

        test('onboarding selection binds the version it sells, as the write declares', async (t) => {
            const { seed, adapter } = harness;
            const writer = adapter.tenantSubscriptionWrite;
            if (!writer?.applyOnboardingSelection) {
                missing(t, 'atomicOnboarding');
                return;
            }
            const oldVersion = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            const targetVersion = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: {},
                features: ['PRO'],
                published: true,
            });
            await seed.createSubscription({
                tenantId: 'tenant-onboarding-binds',
                plan: 'STARTER',
                planVersionId: oldVersion.planVersionId,
            });

            await writer.applyOnboardingSelection(
                'tenant-onboarding-binds',
                {
                    planId: 'PRO',
                    cycle: 'MONTHLY',
                    periodStart: null,
                    periodEnd: null,
                    timeZone: UTC_INSTALLATION,
                    nextStatus: null,
                    expectedCanceledAt: null,
                },
                null,
            );

            const changed =
                await adapter.subscriptionRepository.findByTenantId('tenant-onboarding-binds');
            assert.ok(changed, 'changed subscription expected');
            assert.equal(changed.plan, 'PRO');
            assert.equal(changed.planVersionId, targetVersion.planVersionId);
            // The contract freeze runs after onboarding as it does after an
            // immediate change, and trusts the same declaration for both.
            assert.notEqual(
                writer.bindsPlanVersion,
                false,
                'the onboarding write binds the version it sells but declares that it does not',
            );
        });

        test('onboarding selection rolls plan binding and promo write back together', async (t) => {
            const { seed, adapter } = harness;
            const writer = adapter.tenantSubscriptionWrite;
            if (!writer?.applyOnboardingSelection) {
                missing(t, 'atomicOnboarding');
                return;
            }
            const redemptions = adapter.promoCodeRedemptionRepository;
            if (!redemptions) {
                missing(t, 'promoCodeRedemptions');
                return;
            }
            const oldVersion = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-onboarding-rollback',
                plan: 'STARTER',
                planVersionId: oldVersion.planVersionId,
            });
            const { promoCodeId } = await seed.createPromoCode({
                code: 'ONBOARDING-ROLLBACK',
                maxRedemptions: null,
            });
            const startsAt = new Date('2026-07-24T00:00:00.000Z');

            await assert.rejects(
                writer.applyOnboardingSelection(
                    'tenant-onboarding-rollback',
                    {
                        planId: 'PRO',
                        cycle: 'MONTHLY',
                        periodStart: null,
                        periodEnd: null,
                        timeZone: UTC_INSTALLATION,
                        nextStatus: null,
                        expectedCanceledAt: null,
                    },
                    async (tx, callbackSubscriptionId) => {
                        assert.equal(callbackSubscriptionId, subscriptionId);
                        await redemptions.create(
                            {
                                promoCodeId,
                                subscriptionId: callbackSubscriptionId,
                                tenantId: 'tenant-onboarding-rollback',
                                appliedValueType: 'PERCENT',
                                appliedValue: '10.00',
                                appliedDurationType: 'ONCE',
                                appliedDurationValue: null,
                                startsAt,
                                endsAt: null,
                            },
                            tx,
                        );
                        assert.ok(
                            await redemptions.findBySubscription(callbackSubscriptionId, tx),
                            'promo write must be visible inside the onboarding transaction',
                        );
                        throw new Error('promo redemption failed');
                    },
                ),
                /promo redemption failed/,
            );

            const unchanged = await adapter.subscriptionRepository.findByTenantId(
                'tenant-onboarding-rollback',
            );
            assert.ok(unchanged, 'subscription expected after rollback');
            assert.equal(unchanged.plan, 'STARTER');
            assert.equal(unchanged.planVersionId, oldVersion.planVersionId);
            assert.equal(unchanged.planVersion.planId, 'STARTER');
            assert.equal(
                await redemptions.findBySubscription(subscriptionId),
                null,
                'promo callback write must be rolled back',
            );
        });

        test('plan lifecycle keeps semantic identity and auto-succeeds validity windows', async (t) => {
            const repository = harness.adapter.planRepository;
            if (
                !repository?.createPlanVersionDraft ||
                !repository.publishPlanVersionDraft ||
                !repository.findVersionById ||
                !repository.findActivePlanVersion
            ) {
                missing(t, 'planLifecycle');
                return;
            }
            const plan = await repository.create({
                planKey: 'STANDARD',
                label: 'Standard',
            });
            assert.equal(plan.planKey, 'STANDARD');
            const firstDraft = await repository.createPlanVersionDraft({
                planId: 'STANDARD',
                features: ['CORE'],
                quotas: { users: 5 },
                monthlyNet: '10.00',
                yearlyNet: '100.00',
                validFrom: '2026-01-01',
            });
            assert.equal(firstDraft.planId, 'STANDARD');
            const first = await repository.publishPlanVersionDraft(firstDraft.id, {
                publishedByUserId: null,
                publishedChanges: [],
                nonRegressive: true,
                validFrom: new Date('2026-01-01T00:00:00.000Z'),
                validUntil: null,
            });

            const secondDraft = await repository.createPlanVersionDraft({
                planId: 'STANDARD',
                baseVersionId: first.id,
                features: ['CORE', 'PLUS'],
                quotas: { users: 10 },
                monthlyNet: '15.00',
                yearlyNet: '150.00',
                validFrom: '2026-03-01',
            });
            const second = await repository.publishPlanVersionDraft(secondDraft.id, {
                publishedByUserId: null,
                publishedChanges: [],
                nonRegressive: true,
                validFrom: new Date('2026-03-01T00:00:00.000Z'),
                validUntil: null,
            });

            const succeeded = await repository.findVersionById(first.id);
            assert.ok(succeeded, 'predecessor expected');
            assert.ok(succeeded.supersededAt, 'predecessor must be superseded');
            assert.equal(succeeded.validUntil, '2026-02-28T00:00:00.000Z');
            assert.equal(succeeded.planId, 'STANDARD');
            assert.equal(
                (
                    await repository.findActivePlanVersion(
                        'STANDARD',
                        new Date('2026-02-28T23:59:59.999Z'),
                    )
                )?.id,
                first.id,
                'validUntil is day-inclusive',
            );
            assert.equal(
                (
                    await repository.findActivePlanVersion(
                        'STANDARD',
                        new Date('2026-03-01T00:00:00.000Z'),
                    )
                )?.id,
                second.id,
            );
        });

        // @requirement SC-PLAN-030
        test('the catalogue names the version on sale at the moment it is read, as a booking does', async (t) => {
            const repository = harness.adapter.planRepository;
            const sink = harness.adapter.planCatalogReadSink;
            if (
                !sink ||
                !repository?.createPlanVersionDraft ||
                !repository.publishPlanVersionDraft ||
                !repository.findActivePlanVersion ||
                !repository.terminate
            ) {
                missing(t, 'planCatalogRead');
                return;
            }
            const scenarioPlans = ['WINDOWED', 'ENDING', 'DRAFTED', 'LEGACY'];
            const onSaleAt = async (asOf: Date) =>
                Object.fromEntries(
                    (await sink.loadSnapshot(asOf)).versionsOnSale
                        .filter((row) => scenarioPlans.includes(row.planId))
                        .map((row) => [row.planId, row.id]),
                );
            const publish = async (
                draft: ReturnType<typeof planDraft> & { baseVersionId?: string },
                validFrom: string,
            ) =>
                repository.publishPlanVersionDraft!(
                    (await repository.createPlanVersionDraft!(draft)).id,
                    publishedOn(validFrom, null),
                );

            await repository.create({ planKey: 'WINDOWED', label: 'Windowed' });
            const first = await publish(planDraft('WINDOWED', '2026-01-01'), '2026-01-01');
            const second = await publish(
                { ...planDraft('WINDOWED', '2026-06-01'), baseVersionId: first.id },
                '2026-06-01',
            );
            await repository.create({ planKey: 'ENDING', label: 'Ending' });
            const ending = await publish(planDraft('ENDING', '2026-01-01'), '2026-01-01');
            await repository.terminate(ending.id, new Date('2026-04-01T00:00:00.000Z'));
            await repository.create({ planKey: 'DRAFTED', label: 'Drafted' });
            await repository.createPlanVersionDraft(planDraft('DRAFTED', '2026-01-01'));
            // Versions published while the dates were not kept carry none: the
            // newest of them is on sale until a dated successor starts.
            await repository.create({ planKey: 'LEGACY', label: 'Legacy' });
            const legacy = { planKey: 'LEGACY', quotas: {}, features: [], published: true };
            await harness.seed.createPlanVersion({ ...legacy, version: 1, superseded: true });
            const undated = await harness.seed.createPlanVersion({ ...legacy, version: 2 });
            const dated = await publish(planDraft('LEGACY', '2026-06-01'), '2026-06-01');

            const spring = new Date('2026-03-01T00:00:00.000Z');
            const summer = new Date('2026-06-01T00:00:00.000Z');
            assert.deepEqual(
                await onSaleAt(spring),
                { WINDOWED: first.id, ENDING: ending.id, LEGACY: undated.planVersionId },
                'the predecessor is on sale until the day its successor starts, and a draft never',
            );
            assert.deepEqual(
                await onSaleAt(summer),
                { WINDOWED: second.id, LEGACY: dated.id },
                'the successor from its first day, and an ended version no longer',
            );
            for (const asOf of [spring, summer]) {
                const catalogue = await onSaleAt(asOf);
                for (const planKey of ['WINDOWED', 'LEGACY']) {
                    assert.equal(
                        catalogue[planKey],
                        (await repository.findActivePlanVersion(planKey, asOf))?.id,
                        'the catalogue names the version a booking binds',
                    );
                }
            }

            // Ended, the newest version leaves nothing on sale: a superseded
            // version without a last day — as an import or an installation
            // without dates left it — does not come back at its old price.
            await repository.terminate(dated.id, new Date('2026-09-01T00:00:00.000Z'));
            const autumn = new Date('2026-10-01T00:00:00.000Z');
            assert.equal((await onSaleAt(autumn)).LEGACY, undefined, 'the catalogue names none');
            assert.equal(
                await repository.findActivePlanVersion('LEGACY', autumn),
                null,
                'and a booking finds none',
            );
        });

        test('bundle lifecycle roundtrips validity and auto-succeeds atomically', async (t) => {
            const repository = harness.adapter.bundleRepository;
            if (!repository?.findActiveBundleVersion) {
                missing(t, 'bundleValidity');
                return;
            }
            const bundle = await repository.create({
                bundleKey: 'REPORTING',
                label: 'Reporting',
            });
            assert.equal(bundle.bundleKey, 'REPORTING');
            const firstDraft = await repository.createDraft({
                bundleId: bundle.id,
                features: ['REPORTS'],
                quotas: {},
                validFrom: '2026-01-01',
            });
            const first = await repository.publishDraft(firstDraft.id, {
                publishedByUserId: null,
                publishedChanges: [],
                nonRegressive: true,
                validFrom: new Date('2026-01-01T00:00:00.000Z'),
                validUntil: null,
            });

            const secondDraft = await repository.createDraft({
                bundleId: bundle.id,
                baseVersionId: first.id,
                features: ['REPORTS', 'EXPORTS'],
                quotas: {},
                validFrom: '2026-03-01',
            });
            const second = await repository.publishDraft(secondDraft.id, {
                publishedByUserId: null,
                publishedChanges: [],
                nonRegressive: true,
                validFrom: new Date('2026-03-01T00:00:00.000Z'),
                validUntil: null,
            });

            const succeeded = await repository.findVersionById(first.id);
            assert.ok(succeeded, 'predecessor expected');
            assert.ok(succeeded.supersededAt, 'predecessor must be superseded');
            assert.equal(succeeded.validUntil, '2026-02-28T00:00:00.000Z');
            assert.equal(
                (
                    await repository.findActiveBundleVersion(
                        bundle.id,
                        new Date('2026-02-28T23:59:59.999Z'),
                    )
                )?.id,
                first.id,
                'validUntil is day-inclusive',
            );
            assert.equal(
                (
                    await repository.findActiveBundleVersion(
                        bundle.id,
                        new Date('2026-03-01T00:00:00.000Z'),
                    )
                )?.id,
                second.id,
            );
        });

        test('a booking keeps the rhythm and the window it was made in', async (t) => {
            // The three columns a bundle's own period lives in. Before they
            // existed a booking was billed alongside the plan by convention,
            // which is exactly what a null still means — so the scenario proves
            // both readings survive a round trip through a real store, not just
            // the populated one.
            const repository = harness.adapter.subscriptionBundleRepository;
            const { seed } = harness;
            if (!repository || !seed.createBundleVersion) {
                missing(t, 'bundleBookings');
                return;
            }
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: {},
                features: ['CORE'],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-bundle-period',
                plan: 'PRO',
                planVersionId,
                billingCycle: 'YEARLY',
            });
            const { bundleVersionId } = await seed.createBundleVersion({
                bundleKey: 'ANALYTICS',
                features: ['REPORTS'],
            });

            // A monthly bundle beside a yearly plan: the case the columns
            // exist for, and the one a convention cannot express.
            const booked = await repository.add({
                subscriptionId,
                bundleVersionId,
                startedAt: new Date('2026-02-21T00:00:00.000Z'),
                minimumTermEndsAt: null,
                agreement: SCHEDULED_AGREEMENT,
                billingCycle: 'MONTHLY',
                currentPeriodStart: new Date('2026-02-21T00:00:00.000Z'),
                currentPeriodEnd: new Date('2026-02-28T00:00:00.000Z'),
            });
            assert.equal(booked.billingCycle, 'MONTHLY');

            const [readBack] = await repository.listBySubscription(subscriptionId);
            assert.ok(readBack, 'the booking must be readable back');
            assert.equal(readBack.billingCycle, 'MONTHLY');
            assert.equal(
                readBack.currentPeriodEnd?.toISOString(),
                '2026-02-28T00:00:00.000Z',
                'the period end must survive the round trip',
            );
            assert.equal(readBack.currentPeriodStart?.toISOString(), '2026-02-21T00:00:00.000Z');
            assert.deepEqual(
                readBack.agreement,
                SCHEDULED_AGREEMENT,
                'what was agreed by booking it',
            );
            assert.equal(readBack.pendingAgreement, null, 'no switch scheduled');

            // A booking made before the columns existed: every one of them null,
            // read as "billed with the plan" rather than as a broken row.
            const legacy = await repository.add({
                subscriptionId,
                bundleVersionId,
                startedAt: new Date('2026-01-01T00:00:00.000Z'),
                minimumTermEndsAt: null,
                agreement: null,
            });
            const legacyReadBack = await repository.findById(legacy.id);
            assert.ok(legacyReadBack, 'the legacy booking must be readable back');
            assert.equal(legacyReadBack.billingCycle, null);
            assert.equal(legacyReadBack.currentPeriodStart, null);
            assert.equal(legacyReadBack.currentPeriodEnd, null);
            assert.equal(legacyReadBack.agreement, null);
        });

        test('a booking whose rhythm is neither monthly nor yearly is refused when read', async (t) => {
            // A price is chosen by asking whether the rhythm is yearly, so any
            // other value would be billed monthly without a word. The column is
            // text; what keeps it to the two values is the adapter reading it.
            const repository = harness.adapter.subscriptionBundleRepository;
            const { seed } = harness;
            if (!repository || !seed.createBundleVersion) {
                missing(t, 'bundleBookings');
                return;
            }
            const setBookingCycle = seed.setBookingCycle?.bind(seed);
            if (!setBookingCycle) {
                missing(t, 'foreignBookingCycleSeed');
                return;
            }
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: {},
                features: ['CORE'],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-foreign-cycle',
                plan: 'PRO',
                planVersionId,
                billingCycle: 'YEARLY',
            });
            const { bundleVersionId } = await seed.createBundleVersion({
                bundleKey: 'ANALYTICS',
                features: ['REPORTS'],
            });
            const booking = await repository.add({
                subscriptionId,
                bundleVersionId,
                startedAt: new Date('2026-02-21T00:00:00.000Z'),
                minimumTermEndsAt: null,
                agreement: null,
                billingCycle: 'YEARLY',
            });
            await setBookingCycle(booking.id, 'yearly');

            const namesTheRow = (error: unknown): boolean =>
                error instanceof Error &&
                error.message.includes(`'${booking.id}' holds billingCycle 'yearly'`);
            await assert.rejects(() => repository.findById(booking.id), namesTheRow);
            await assert.rejects(() => repository.listBySubscription(subscriptionId), namesTheRow);
            await assert.rejects(
                () =>
                    repository.listActiveBySubscription(
                        subscriptionId,
                        new Date('2026-03-01T00:00:00.000Z'),
                    ),
                namesTheRow,
            );
        });

        test('cancelling a booking that is not there is refused as gone', async (t) => {
            const repository = harness.adapter.subscriptionBundleRepository;
            if (!repository) {
                missing(t, 'bundleBookings');
                return;
            }
            await assert.rejects(
                () =>
                    repository.cancel(NO_SUCH_BOOKING, {
                        canceledAt: new Date('2026-03-01T00:00:00.000Z'),
                        canceledEffectiveAt: new Date('2026-04-01T00:00:00.000Z'),
                    }),
                refusedAs(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_NOT_FOUND, {
                    subscriptionBundleId: NO_SUCH_BOOKING,
                }),
            );
        });

        test('a second cancellation of one booking is refused, not applied', async (t) => {
            // The port has always said this method throws on an already-
            // cancelled booking. Neither adapter did: both updated by id alone,
            // so two requests that pass the service's check together both
            // wrote, and the loser moved an effective date the tenant had
            // already been told — the one field in the row that decides when
            // they stop being billed.
            const repository = harness.adapter.subscriptionBundleRepository;
            const { seed } = harness;
            if (!repository || !seed.createBundleVersion) {
                missing(t, 'bundleBookings');
                return;
            }
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: {},
                features: ['CORE'],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-double-cancel',
                plan: 'PRO',
                planVersionId,
            });
            const { bundleVersionId } = await seed.createBundleVersion({
                bundleKey: 'ANALYTICS',
                features: ['REPORTS'],
            });
            const booking = await repository.add({
                subscriptionId,
                bundleVersionId,
                startedAt: new Date('2026-01-01T00:00:00.000Z'),
                minimumTermEndsAt: null,
                agreement: null,
            });

            const first = await repository.cancel(booking.id, {
                canceledAt: new Date('2026-03-01T00:00:00.000Z'),
                canceledEffectiveAt: new Date('2026-04-01T00:00:00.000Z'),
            });
            assert.equal(first.canceledEffectiveAt?.toISOString(), '2026-04-01T00:00:00.000Z');

            await assert.rejects(
                () =>
                    repository.cancel(booking.id, {
                        canceledAt: new Date('2026-03-02T00:00:00.000Z'),
                        canceledEffectiveAt: new Date('2026-09-01T00:00:00.000Z'),
                    }),
                refusedAs(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED, {
                    subscriptionBundleId: booking.id,
                }),
            );

            const readBack = await repository.findById(booking.id);
            assert.equal(
                readBack?.canceledEffectiveAt?.toISOString(),
                '2026-04-01T00:00:00.000Z',
                'the first cancellation must still stand',
            );

            // And undoing it makes the booking cancellable again, which is what
            // separates "refused because already cancelled" from "refused".
            await repository.reactivate(booking.id);
            const again = await repository.cancel(booking.id, {
                canceledAt: new Date('2026-03-02T00:00:00.000Z'),
                canceledEffectiveAt: new Date('2026-09-01T00:00:00.000Z'),
            });
            assert.equal(again.canceledEffectiveAt?.toISOString(), '2026-09-01T00:00:00.000Z');
        });

        test("a subscription's bookings come back newest first", async (t) => {
            const repository = harness.adapter.subscriptionBundleRepository;
            const { seed } = harness;
            if (!repository || !seed.createBundleVersion) {
                missing(t, 'bundleBookings');
                return;
            }
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: {},
                features: ['CORE'],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-booking-order',
                plan: 'PRO',
                planVersionId,
            });
            // Inserted oldest-first on purpose: without an ORDER BY a store is
            // free to hand them back in insertion order, and the assertion
            // below would then pass by accident.
            for (const [key, startedAt] of [
                ['OLDEST', '2026-01-01T00:00:00.000Z'],
                ['MIDDLE', '2026-02-01T00:00:00.000Z'],
                ['NEWEST', '2026-03-01T00:00:00.000Z'],
            ] as const) {
                const { bundleVersionId } = await seed.createBundleVersion({
                    bundleKey: key,
                    features: ['REPORTS'],
                });
                await repository.add({
                    subscriptionId,
                    bundleVersionId,
                    startedAt: new Date(startedAt),
                    minimumTermEndsAt: null,
                    agreement: null,
                });
            }

            const listed = await repository.listBySubscription(subscriptionId);
            assert.deepEqual(
                listed.map((row) => row.startedAt.toISOString()),
                [
                    '2026-03-01T00:00:00.000Z',
                    '2026-02-01T00:00:00.000Z',
                    '2026-01-01T00:00:00.000Z',
                ],
            );
        });

        test('a booking with no request date is active, whatever its effective date says', async (t) => {
            // The port defines activity as `canceledAt IS NULL OR
            // canceledEffectiveAt > NOW()`. A row with no request date and a
            // past effective date satisfies the first half, and an adapter that
            // requires BOTH columns to be null instead reads it as inactive —
            // so the same tenant is granted less on one store than on another.
            // The shape is incoherent data; the point is that both answer it
            // the same way.
            const repository = harness.adapter.subscriptionBundleRepository;
            const { seed } = harness;
            if (!repository || !seed.createBundleVersion) {
                missing(t, 'bundleBookings');
                return;
            }
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: {},
                features: ['CORE'],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-half-cancelled',
                plan: 'PRO',
                planVersionId,
            });
            const { bundleVersionId } = await seed.createBundleVersion({
                bundleKey: 'ANALYTICS',
                features: ['REPORTS'],
            });
            const booking = await repository.add({
                subscriptionId,
                bundleVersionId,
                startedAt: new Date('2026-01-01T00:00:00.000Z'),
                minimumTermEndsAt: null,
                agreement: null,
            });
            // Cancel, then clear only the request date — the half-written state
            // the nullable columns permit.
            await repository.cancel(booking.id, {
                canceledAt: new Date('2026-02-01T00:00:00.000Z'),
                canceledEffectiveAt: new Date('2026-03-01T00:00:00.000Z'),
            });
            const clearRequestDate = harness.seed.clearBookingRequestDate?.bind(harness.seed);
            if (!clearRequestDate) {
                missing(t, 'halfCancelledBookingSeed');
                return;
            }
            await clearRequestDate(booking.id);

            const active = await repository.listActiveBySubscription(
                subscriptionId,
                new Date('2026-06-01T00:00:00.000Z'),
            );
            assert.equal(active.length, 1, 'no request date means nobody asked to cancel it');
            assert.equal(
                await repository.countActiveByBundleVersionId(
                    bundleVersionId,
                    new Date('2026-06-01T00:00:00.000Z'),
                ),
                1,
            );
        });

        test('discarding a draft cannot remove a version published meanwhile', async (t) => {
            // Read-then-delete-by-id leaves a window: a publish commits in
            // between and the delete removes a published version. It has no
            // bookings yet, so no foreign key stands in the way — the catalogue
            // entry is simply gone. Simulated here by publishing between the
            // caller's decision and the call, which is the same order the race
            // produces.
            const catalog = harness.adapter.bundleRepository;
            // Bound once so the narrowing survives into the arrow below: the
            // port makes `deleteDraft` optional, and TypeScript does not carry
            // a property check across a closure boundary.
            const discardDraft = catalog?.deleteDraft?.bind(catalog);
            if (!catalog || !discardDraft) {
                missing(t, 'bundleDraftDiscard');
                return;
            }
            const bundle = await catalog.create({
                bundleKey: 'RACE',
                label: 'Race',
            });
            const draft = await catalog.createDraft({
                bundleId: bundle.id,
                features: ['REPORTS'],
                quotas: {},
            });
            await catalog.publishDraft(draft.id, {
                publishedByUserId: null,
                publishedChanges: [],
                nonRegressive: true,
                validFrom: new Date('2026-01-01T00:00:00.000Z'),
                validUntil: null,
            });

            await assert.rejects(
                () => discardDraft(draft.id),
                refusedAs(CATALOG_ERROR_CODES.BUNDLE_VERSION_ALREADY_PUBLISHED),
                'a published version must not be discardable',
            );
            assert.ok(
                await catalog.findVersionById(draft.id),
                'and it must still be there afterwards',
            );
        });

        test('publishing one draft twice claims it once, and the windows stay adjacent', async (t) => {
            // Two publications of the same draft with different validity dates.
            // Superseding the predecessor before claiming the draft lets both
            // do work: the first closes the predecessor with its own date, the
            // second finds no unsuperseded predecessor left and overwrites the
            // successor's `validFrom` with a different one — and the stored
            // windows are then a gap or an overlap that nothing can attribute.
            const catalog = harness.adapter.bundleRepository;
            const publish = catalog?.publishDraft?.bind(catalog);
            if (!catalog || !publish) {
                missing(t, 'bundleDraftPublish');
                return;
            }
            const bundle = await catalog.create({
                bundleKey: 'CLAIM',
                label: 'Claim',
            });
            const first = await catalog.createDraft({
                bundleId: bundle.id,
                features: ['A'],
                quotas: {},
            });
            await publish(first.id, {
                publishedByUserId: null,
                publishedChanges: [],
                nonRegressive: true,
                validFrom: new Date('2026-01-01T00:00:00.000Z'),
                validUntil: null,
            });
            const second = await catalog.createDraft({
                bundleId: bundle.id,
                baseVersionId: first.id,
                features: ['A', 'B'],
                quotas: {},
            });

            const publishedAt = new Date('2026-03-01T00:00:00.000Z');
            await publish(second.id, {
                publishedByUserId: null,
                publishedChanges: [],
                nonRegressive: true,
                validFrom: publishedAt,
                validUntil: null,
            });
            // The losing request, arriving with a different date.
            await assert.rejects(
                () =>
                    publish(second.id, {
                        publishedByUserId: null,
                        publishedChanges: [],
                        nonRegressive: true,
                        validFrom: new Date('2026-06-01T00:00:00.000Z'),
                        validUntil: null,
                    }),
                refusedAs(CATALOG_ERROR_CODES.BUNDLE_VERSION_ALREADY_PUBLISHED),
                'a version that is already published must not be published again',
            );

            const successor = await catalog.findVersionById(second.id);
            const predecessor = await catalog.findVersionById(first.id);
            assert.equal(
                successor?.validFrom && new Date(successor.validFrom).toISOString(),
                publishedAt.toISOString(),
                'the winning date must still stand',
            );
            assert.ok(predecessor?.supersededAt, 'the predecessor must be superseded');
            if (predecessor?.validUntil) {
                // Adjacent, not overlapping: the predecessor's last day is the
                // day before the successor opens.
                const closesAt = new Date(predecessor.validUntil);
                assert.equal(
                    closesAt.toISOString().slice(0, 10),
                    '2026-02-28',
                    'the predecessor must close the day before its successor opens',
                );
            }
        });

        test('publishing a bundle version that is not there is refused as gone', async (t) => {
            const catalog = harness.adapter.bundleRepository;
            const publish = catalog?.publishDraft?.bind(catalog);
            if (!catalog || !publish) {
                missing(t, 'bundleDraftPublish');
                return;
            }
            await assert.rejects(
                () => publish(NO_SUCH_VERSION, publishedOn('2026-01-01', null)),
                refusedAs(CATALOG_ERROR_CODES.BUNDLE_VERSION_NOT_FOUND),
            );
        });

        test('publishing one plan draft twice claims it once', async (t) => {
            // The plan twin of the bundle scenario above. Superseding the
            // predecessor before claiming the draft lets the second publication
            // write as well: it overwrites when, by whom and from when the
            // version was published — the record of what it promised — and
            // closes the predecessor a second time.
            const repository = harness.adapter.planRepository;
            const createDraft = repository?.createPlanVersionDraft?.bind(repository);
            const publish = repository?.publishPlanVersionDraft?.bind(repository);
            const byId = repository?.findVersionById?.bind(repository);
            if (!repository || !createDraft || !publish || !byId) {
                missing(t, 'planDraftPublish');
                return;
            }
            await repository.create({ planKey: 'PLAN_CLAIM', label: 'Claim' });
            const first = await createDraft(planDraft('PLAN_CLAIM', '2026-01-01'));
            await publish(first.id, publishedOn('2026-01-01', 'first-operator'));
            const second = await createDraft({
                ...planDraft('PLAN_CLAIM', '2026-03-01'),
                baseVersionId: first.id,
            });
            const winner = await publish(second.id, publishedOn('2026-03-01', 'winner'));
            const closed = await byId(first.id);

            // The losing request, arriving with another operator and date.
            await assert.rejects(
                () => publish(second.id, publishedOn('2026-06-01', 'loser')),
                refusedAs(CATALOG_ERROR_CODES.PLAN_VERSION_ALREADY_PUBLISHED),
            );

            const successor = await byId(second.id);
            assert.equal(successor?.publishedByUserId, 'winner', 'who published it still stands');
            assert.equal(successor?.publishedAt, winner.publishedAt, 'and when');
            assert.equal(
                (await byId(first.id))?.supersededAt,
                closed?.supersededAt,
                'the predecessor is closed once',
            );
        });

        test('two publications of one plan draft at once: one wins, the other is refused', async (t) => {
            // A double click. Both requests pass the service's check before
            // either writes, so only the adapter's claim decides.
            const repository = harness.adapter.planRepository;
            const createDraft = repository?.createPlanVersionDraft?.bind(repository);
            const publish = repository?.publishPlanVersionDraft?.bind(repository);
            const byId = repository?.findVersionById?.bind(repository);
            if (!repository || !createDraft || !publish || !byId) {
                missing(t, 'planDraftPublish');
                return;
            }
            await repository.create({ planKey: 'PLAN_TWICE', label: 'Twice' });
            const draft = await createDraft(planDraft('PLAN_TWICE', '2026-01-01'));

            const outcomes = await Promise.allSettled([
                publish(draft.id, publishedOn('2026-01-01', 'first')),
                publish(draft.id, publishedOn('2026-01-01', 'second')),
            ]);

            const won = outcomes.filter((outcome) => outcome.status === 'fulfilled');
            const lost = outcomes.filter((outcome) => outcome.status === 'rejected');
            assert.equal(won.length, 1, 'exactly one publication wins');
            assert.equal(lost.length, 1, 'and the other is refused');
            refusedAs(CATALOG_ERROR_CODES.PLAN_VERSION_ALREADY_PUBLISHED)(lost[0]?.reason);
            assert.equal(
                (await byId(draft.id))?.publishedByUserId,
                won[0]?.value.publishedByUserId,
                "the stored version is the winner's",
            );
        });

        test('discarding a plan draft cannot remove a version published meanwhile', async (t) => {
            // The order the race produces: the caller decided to discard a
            // draft, and somebody published it before the discard arrived.
            const repository = harness.adapter.planRepository;
            const createDraft = repository?.createPlanVersionDraft?.bind(repository);
            const publish = repository?.publishPlanVersionDraft?.bind(repository);
            const byId = repository?.findVersionById?.bind(repository);
            const discard = repository?.deletePlanVersionDraft?.bind(repository);
            if (!repository || !createDraft || !publish || !byId || !discard) {
                missing(t, 'planDraftDiscard');
                return;
            }
            await repository.create({ planKey: 'PLAN_RACE', label: 'Race' });
            const draft = await createDraft(planDraft('PLAN_RACE', '2026-01-01'));
            await publish(draft.id, publishedOn('2026-01-01', null));

            await assert.rejects(
                () => discard(draft.id),
                refusedAs(CATALOG_ERROR_CODES.PLAN_VERSION_ALREADY_PUBLISHED),
            );
            assert.ok(await byId(draft.id), 'and it is still there afterwards');

            // A draft that is already gone is what the caller wanted.
            await discard(NO_SUCH_VERSION);
        });

        test('publishing a plan version that is not there is refused as gone', async (t) => {
            const repository = harness.adapter.planRepository;
            const publish = repository?.publishPlanVersionDraft?.bind(repository);
            if (!repository || !publish) {
                missing(t, 'planDraftPublish');
                return;
            }
            await assert.rejects(
                () => publish(NO_SUCH_VERSION, publishedOn('2026-01-01', null)),
                refusedAs(CATALOG_ERROR_CODES.PLAN_VERSION_NOT_FOUND),
            );
        });

        test('a plan key names one plan for the whole installation', async (t) => {
            // The uniqueness the schema promises, exercised where it is
            // actually enforced. It used to be scoped to a project, so a second
            // plan under the same key was legal as long as the projects
            // differed — and `plan_versions.planId` holds the key alone, which
            // meant two plans could share one version lineage. The plan key is
            // now the whole identity, and this is the scenario that says so:
            // the second `create` is refused, whatever it is called.
            const repository = harness.adapter.planRepository;
            if (!repository) {
                missing(t, 'planRepository');
                return;
            }
            await repository.create({ planKey: 'DOUBLE', label: 'First' });
            await assert.rejects(
                () => repository.create({ planKey: 'DOUBLE', label: 'Second' }),
                refusedAs(CATALOG_ERROR_CODES.PLAN_ALREADY_EXISTS, { planKey: 'DOUBLE' }),
            );
        });

        test('a bundle key names one bundle for the whole installation', async (t) => {
            const catalog = harness.adapter.bundleRepository;
            if (!catalog) {
                missing(t, 'bundleRepository');
                return;
            }
            await catalog.create({ bundleKey: 'DOUBLE', label: 'First' });
            await assert.rejects(
                () => catalog.create({ bundleKey: 'DOUBLE', label: 'Second' }),
                refusedAs(CATALOG_ERROR_CODES.BUNDLE_ALREADY_EXISTS, { bundleKey: 'DOUBLE' }),
            );
        });

        test('a plan has one draft at a time, and a second is refused naming the first', async (t) => {
            const repository = harness.adapter.planRepository;
            const createDraft = repository?.createPlanVersionDraft?.bind(repository);
            if (!repository || !createDraft) {
                missing(t, 'planDraftPublish');
                return;
            }
            await repository.create({ planKey: 'ONE-DRAFT', label: 'One draft' });
            const draft = {
                planId: 'ONE-DRAFT',
                features: ['CORE'],
                quotas: {},
                monthlyNet: '10.00',
                yearlyNet: '100.00',
            };
            const first = await createDraft(draft);
            await assert.rejects(
                () => createDraft(draft),
                refusedAs(CATALOG_ERROR_CODES.PLAN_DRAFT_ALREADY_EXISTS, {
                    planKey: 'ONE-DRAFT',
                    draftVersion: first.version,
                }),
            );
        });

        test('two drafts of one bundle asked for at once: one is created, the other refused', async (t) => {
            // Both requests can read "no draft" before either writes, so what
            // decides is the store's one-draft index, not the read before it.
            const catalog = harness.adapter.bundleRepository;
            if (!catalog?.publishDraft) {
                missing(t, 'bundleDraftPublish');
                return;
            }
            const bundle = await catalog.create({ bundleKey: 'TWO-AT-ONCE', label: 'Two at once' });
            const draft = { bundleId: bundle.id, features: ['REPORTS'], quotas: {} };
            const outcomes = await Promise.allSettled([
                catalog.createDraft(draft),
                catalog.createDraft(draft),
            ]);
            const created = outcomes.filter((outcome) => outcome.status === 'fulfilled');
            const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
            assert.equal(created.length, 1, 'exactly one draft is created');
            assert.equal(refused.length, 1, 'the other is refused');
            refusedAs(CATALOG_ERROR_CODES.BUNDLE_DRAFT_ALREADY_EXISTS, {
                bundleKey: 'TWO-AT-ONCE',
                draftVersion: (created[0] as PromiseFulfilledResult<{ version: number }>).value
                    .version,
            })((refused[0] as PromiseRejectedResult).reason);
        });

        test('a bundle has one draft at a time, and a second is refused naming the first', async (t) => {
            const catalog = harness.adapter.bundleRepository;
            if (!catalog?.publishDraft) {
                missing(t, 'bundleDraftPublish');
                return;
            }
            const bundle = await catalog.create({ bundleKey: 'ONE-DRAFT', label: 'One draft' });
            const draft = { bundleId: bundle.id, features: ['REPORTS'], quotas: {} };
            const first = await catalog.createDraft(draft);
            await assert.rejects(
                () => catalog.createDraft(draft),
                refusedAs(CATALOG_ERROR_CODES.BUNDLE_DRAFT_ALREADY_EXISTS, {
                    bundleKey: 'ONE-DRAFT',
                    draftVersion: first.version,
                }),
            );
        });

        test('a retired plan still occupies its key', async (t) => {
            // The same rule as for bundles, and for the same reason: the unique
            // index is unconditional, so a soft delete does not free the key.
            // `createPlan`'s duplicate check calls `findByKey`, and an adapter
            // that hides retired rows turns a 409 into a constraint violation.
            const repository = harness.adapter.planRepository;
            const retire = repository?.softDelete?.bind(repository);
            const byKey = repository?.findByKey?.bind(repository);
            if (!repository || !retire || !byKey) {
                missing(t, 'planRetirement');
                return;
            }
            const plan = await repository.create({ planKey: 'RETIRED_PLAN', label: 'Retired' });
            await retire(plan.id);

            const stillThere = await byKey('RETIRED_PLAN');
            assert.equal(stillThere?.id, plan.id, 'the key is not free again');
            assert.ok(stillThere?.deletedAt, 'and the row says it is retired');
            assert.equal(
                (await repository.list({})).some((row) => row.id === plan.id),
                false,
                'a retired plan is not in the catalogue an operator browses',
            );
        });

        test('a plan key no plan has finds no versions, rather than failing', async (t) => {
            // A plan can go between listing the catalogue and reading its
            // versions, so a read by a key no plan has answers empty. Adapters
            // without the editor's writes still have these reads, and the
            // bundle service asks them on every publish.
            const repository = harness.adapter.planRepository;
            if (
                !repository?.listVersions ||
                !repository.findCurrentDraft ||
                !repository.findLatestLivePlanVersion
            ) {
                missing(t, 'planVersionReads');
                return;
            }
            const entitlementVersions = harness.adapter.planVersionRepository;

            assert.deepEqual(await repository.listVersions('NO_SUCH_PLAN'), []);
            assert.equal(await repository.findCurrentDraft('NO_SUCH_PLAN'), null);
            assert.equal(await repository.findLatestLivePlanVersion('NO_SUCH_PLAN'), null);
            if (repository.findActivePlanVersion) {
                assert.equal(
                    await repository.findActivePlanVersion('NO_SUCH_PLAN', new Date()),
                    null,
                );
            }
            assert.equal(await entitlementVersions.findActive('NO_SUCH_PLAN', new Date()), null);
        });

        test('retiring a plan hides none of its versions', async (t) => {
            // A retired plan's row is there, and the guard deciding whether it
            // may be deleted counts its published versions — an adapter that
            // hid them would let that delete through.
            const repository = harness.adapter.planRepository;
            if (
                !repository?.createPlanVersionDraft ||
                !repository.publishPlanVersionDraft ||
                !repository.listVersions ||
                !repository.findCurrentDraft ||
                !repository.findLatestLivePlanVersion ||
                !repository.softDelete
            ) {
                missing(t, 'planVersionRetirement');
                return;
            }
            const whileOnSale = new Date('2026-03-01T00:00:00.000Z');
            const listVersions = repository.listVersions.bind(repository);
            const findCurrentDraft = repository.findCurrentDraft.bind(repository);
            const findLatestLive = repository.findLatestLivePlanVersion.bind(repository);
            const entitlementVersions = harness.adapter.planVersionRepository;

            const plan = await repository.create({ planKey: 'RETIRING', label: 'Retiring' });
            const firstDraft = await repository.createPlanVersionDraft({
                planId: 'RETIRING',
                features: ['CORE'],
                quotas: { users: 5 },
                monthlyNet: '10.00',
                yearlyNet: '100.00',
                validFrom: '2026-01-01',
            });
            const live = await repository.publishPlanVersionDraft(firstDraft.id, {
                publishedByUserId: null,
                publishedChanges: [],
                nonRegressive: true,
                validFrom: new Date('2026-01-01T00:00:00.000Z'),
                validUntil: null,
            });
            const openDraft = await repository.createPlanVersionDraft({
                planId: 'RETIRING',
                baseVersionId: live.id,
                features: ['CORE', 'PLUS'],
                quotas: { users: 10 },
                monthlyNet: '15.00',
                yearlyNet: '150.00',
                validFrom: '2026-06-01',
            });
            const reads = async () => ({
                versions: (await listVersions('RETIRING')).map((row) => row.id),
                draft: (await findCurrentDraft('RETIRING'))?.id ?? null,
                latestLive: (await findLatestLive('RETIRING'))?.id ?? null,
                entitlementFeatures:
                    (await entitlementVersions.findActive('RETIRING', whileOnSale))?.features ??
                    null,
            });
            const beforeRetiring = await reads();
            // The entitlement read goes through a slice an adapter may keep in a
            // table of its own, so it is compared before and after rather than
            // pinned to what the catalogue slice wrote.
            assert.deepEqual(
                {
                    versions: beforeRetiring.versions,
                    draft: beforeRetiring.draft,
                    latestLive: beforeRetiring.latestLive,
                },
                { versions: [live.id, openDraft.id], draft: openDraft.id, latestLive: live.id },
                'a live plan reads its versions, so the comparison below has a subject',
            );

            await repository.softDelete(plan.id);

            assert.deepEqual(await reads(), beforeRetiring, 'retiring the plan hid its versions');
        });

        test('a retired bundle still occupies its key', async (t) => {
            // `findByKey` answers the database's question, and
            // `bundles_bundleKey_key` is an unconditional unique
            // index: retiring a bundle does not free its key. Its one caller is
            // the duplicate check in `createBundle`, so an adapter that hides
            // retired rows lets that check pass and the insert then fail on the
            // constraint — a 500 where the service had `BUNDLE_ALREADY_EXISTS`
            // ready. `list` is the active-catalogue lookup, and it excludes
            // them.
            const catalog = harness.adapter.bundleRepository;
            const retire = catalog?.softDelete?.bind(catalog);
            const byKey = catalog?.findByKey?.bind(catalog);
            if (!catalog || !retire || !byKey) {
                missing(t, 'bundleRetirement');
                return;
            }
            const bundle = await catalog.create({
                bundleKey: 'RETIRED_KEY',
                label: 'Retired',
            });
            assert.equal((await byKey('RETIRED_KEY'))?.id, bundle.id);

            await retire(bundle.id);
            const stillThere = await byKey('RETIRED_KEY');
            assert.equal(stillThere?.id, bundle.id, 'the key is not free again');
            assert.ok(stillThere?.deletedAt, 'and the row says it is retired');

            // The active catalogue is the other question, and `list` answers it.
            const listed = await catalog.list({});
            assert.equal(
                listed.some((row) => row.id === bundle.id),
                false,
                'a retired bundle is not in the catalogue an operator browses',
            );
        });

        test('countByPlanVersionId counts the version bound and the one a scheduled change will bind', async (t) => {
            const { seed, adapter } = harness;
            if (!adapter.subscriptionRepository.countByPlanVersionId) {
                missing(t, 'countByPlanVersionId');
                return;
            }
            const v1 = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            const v2 = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 2,
                quotas: {},
                features: [],
                published: true,
            });
            await seed.createSubscription({
                tenantId: 'tenant-current',
                plan: 'PRO',
                planVersionId: v2.planVersionId,
            });
            await seed.createSubscription({
                tenantId: 'tenant-scheduled',
                plan: 'PRO',
                planVersionId: v1.planVersionId,
                pendingChangeVersionId: v2.planVersionId,
            });

            assert.equal(
                await adapter.subscriptionRepository.countByPlanVersionId(v2.planVersionId),
                2,
            );
        });

        // -------------------------------------------------------------
        // Transactions + locking
        // -------------------------------------------------------------

        test('transaction rollback discards writes', async (t) => {
            const { seed, adapter } = harness;
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            if (!adapter.promoCodeRedemptionRepository) {
                missing(t, 'promoCodeRedemptions');
                return;
            }
            const redemptions = adapter.promoCodeRedemptionRepository;
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-a',
                plan: 'STARTER',
                planVersionId,
            });
            const { promoCodeId } = await seed.createPromoCode({
                code: 'ROLLBACK10',
                maxRedemptions: null,
            });

            await assert.rejects(
                adapter.transactionRunner.run(async (tx) => {
                    await redemptions.create(
                        {
                            promoCodeId,
                            subscriptionId,
                            tenantId: 'tenant-a',
                            appliedValueType: 'PERCENT',
                            appliedValue: '10.00',
                            appliedDurationType: 'ONCE',
                            appliedDurationValue: null,
                            startsAt: new Date(),
                            endsAt: null,
                        },
                        tx,
                    );
                    throw new Error('boom — roll back');
                }),
            );

            assert.equal(
                await redemptions.findBySubscription(subscriptionId),
                null,
                'write must be rolled back',
            );
        });

        // @requirement SC-PROMO-001 — A code is redeemed at most once per subscription
        test('a redemption is reversed once, whichever of two reversals writes first', async (t) => {
            const { seed, adapter } = harness;
            if (!adapter.promoCodeRedemptionRepository) {
                missing(t, 'promoCodeRedemptions');
                return;
            }
            const redemptions = adapter.promoCodeRedemptionRepository;
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-reversed-once',
                plan: 'STARTER',
                planVersionId,
            });
            const { promoCodeId } = await seed.createPromoCode({
                code: 'ONCE10',
                maxRedemptions: null,
            });
            const redemption = await redemptions.create({
                promoCodeId,
                subscriptionId,
                tenantId: 'tenant-reversed-once',
                appliedValueType: 'PERCENT',
                appliedValue: '10.00',
                appliedDurationType: 'ONCE',
                appliedDurationValue: null,
                startsAt: new Date('2026-01-01T00:00:00.000Z'),
                endsAt: new Date('2026-02-01T00:00:00.000Z'),
            });

            const both = await Promise.all([
                redemptions.setReversed(redemption.id),
                redemptions.setReversed(redemption.id),
            ]);

            assert.equal(
                both.filter((answer) => answer !== null).length,
                1,
                'both reversals claimed the redemption, and both would give its slot back',
            );
            assert.equal(both.find((answer) => answer !== null)?.status, 'REVERSED');
            assert.equal(
                (await redemptions.findBySubscription(subscriptionId))?.status,
                'REVERSED',
            );
            assert.equal(
                await redemptions.setReversed(redemption.id),
                null,
                'a third reversal of a reversed redemption claims nothing',
            );
        });

        // @requirement SC-BUN-083
        test('the record of a subscription carries the window it is billed in, read locked or not', async (t) => {
            const { seed, adapter } = harness;
            if (!adapter.tenantSubscriptionWrite) {
                missing(t, 'atomicPlanBinding');
                return;
            }
            const tenantId = 'tenant-window-on-the-record';
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            await seed.createSubscription({
                tenantId,
                plan: 'STARTER',
                planVersionId,
                billingCycle: 'YEARLY',
            });
            const read = () => adapter.subscriptionRepository.findByTenantId(tenantId);
            // A store that cannot lock answers the locked read as the plain one.
            const readLocked = () =>
                adapter.capabilities.transactions
                    ? adapter.transactionRunner.run((tx) =>
                          adapter.subscriptionRepository.findByTenantIdLocked(tenantId, tx),
                      )
                    : read();
            const noPeriod = {
                billingCycle: 'YEARLY',
                currentPeriodStart: null,
                currentPeriodEnd: null,
            };
            assert.deepEqual((await read())?.billingWindow, noPeriod);
            assert.deepEqual((await readLocked())?.billingWindow, noPeriod);

            const opened = {
                billingCycle: 'MONTHLY',
                currentPeriodStart: new Date('2026-03-15T00:00:00.000Z'),
                currentPeriodEnd: new Date('2026-04-15T00:00:00.000Z'),
            };
            const change = await adapter.tenantSubscriptionWrite.changePlanImmediate(tenantId, {
                planId: 'STARTER',
                cycle: opened.billingCycle,
                periodStart: opened.currentPeriodStart,
                periodEnd: opened.currentPeriodEnd,
                timeZone: UTC_INSTALLATION,
                nextStatus: null,
                expectedCanceledAt: null,
                keepsBoundVersion: true,
                quotedPlanVersionId: null,
            });
            assert.equal(change.claimed, true, 'premise: the window was opened');

            assert.deepEqual((await read())?.billingWindow, opened);
            assert.deepEqual((await readLocked())?.billingWindow, opened);
        });

        // @requirement SC-COMP-022
        test('findByTenantIdLocked serializes concurrent transactions on the same tenant', async (t) => {
            const { seed, adapter } = harness;
            if (!adapter.capabilities.transactions || !adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: { users: 1 },
                features: [],
                published: true,
            });
            await seed.createSubscription({
                tenantId: 'tenant-a',
                plan: 'STARTER',
                planVersionId,
            });

            const sections: Array<{ enter: number; exit: number }> = [];
            const critical = (tx: TransactionContext) =>
                adapter.subscriptionRepository
                    .findByTenantIdLocked('tenant-a', tx)
                    .then(async () => {
                        const enter = Date.now();
                        await sleep(LOCK_HOLD_MS);
                        sections.push({ enter, exit: Date.now() });
                    });

            await Promise.all([
                adapter.transactionRunner.run(critical),
                adapter.transactionRunner.run(critical),
            ]);

            assert.equal(sections.length, 2);
            sections.sort((a, b) => a.enter - b.enter);
            assert.ok(
                sections[1].enter >= sections[0].exit,
                `critical sections overlap: [${sections[0].enter}, ${sections[0].exit}] vs ` +
                    `[${sections[1].enter}, ${sections[1].exit}] — row lock not effective`,
            );
        });

        // -------------------------------------------------------------
        // Promo codes — atomic availability
        // -------------------------------------------------------------

        test('concurrent claimSlot grants exactly maxRedemptions slots', async (t) => {
            const { seed, adapter } = harness;
            if (!adapter.promoCodeRepository) {
                missing(t, 'promoCodes');
                return;
            }
            const promoCodes = adapter.promoCodeRepository;
            const { promoCodeId } = await seed.createPromoCode({
                code: 'LAST-SLOT',
                maxRedemptions: 1,
            });

            const attempts = await Promise.all(
                Array.from({ length: 5 }, () =>
                    adapter.transactionRunner.run((tx) => promoCodes.claimSlot(promoCodeId, tx)),
                ),
            );

            assert.equal(attempts.filter(Boolean).length, 1, 'exactly one claim must win');
            const code = await promoCodes.findById(promoCodeId);
            assert.equal(code?.redemptionsCount, 1);
        });

        test('claimSlot / markExhaustedIfFull / releaseSlot lifecycle', async (t) => {
            const { seed, adapter } = harness;
            if (!adapter.promoCodeRepository) {
                missing(t, 'promoCodes');
                return;
            }
            const promoCodes = adapter.promoCodeRepository;
            const { promoCodeId } = await seed.createPromoCode({
                code: 'CYCLE',
                maxRedemptions: 1,
            });

            assert.equal(await promoCodes.claimSlot(promoCodeId), true);
            assert.equal(await promoCodes.claimSlot(promoCodeId), false, 'code is full');

            await promoCodes.markExhaustedIfFull(promoCodeId);
            assert.equal((await promoCodes.findById(promoCodeId))?.status, 'EXHAUSTED');

            await promoCodes.releaseSlot(promoCodeId);
            const released = await promoCodes.findById(promoCodeId);
            assert.equal(released?.status, 'ACTIVE');
            assert.equal(released?.redemptionsCount, 0);
        });

        // @requirement SC-PROMO-014 — A code is 4 to 32 characters of upper-case letters, digits, hyphen and underscore
        test('a search for a code finds the underscore it types, not any character there', async (t) => {
            // An underscore is part of a code, and in SQL's LIKE it stands for
            // any one character: searched for unescaped, BLACK_ finds BLACKX25.
            const { seed, adapter } = harness;
            if (!adapter.promoCodeRepository) {
                missing(t, 'promoCodes');
                return;
            }
            await seed.createPromoCode({ code: 'BLACK_25', maxRedemptions: null });
            await seed.createPromoCode({ code: 'BLACKX25', maxRedemptions: null });

            const found = await adapter.promoCodeRepository.findMany({ search: 'black_' });

            assert.deepEqual(
                found.map((code) => code.code),
                ['BLACK_25'],
            );
        });

        test("a promo code keeps the amounts it was given, to the column's rule", async (t) => {
            // `(2.675).toFixed(2)` is '2.67' and `(1.005).toFixed(2)` is '1.00':
            // rounding the binary double before the column sees it sends a value
            // one way or the other by its representation. The platform refuses
            // a third place at its boundary; here the adapter is asked for one
            // anyway, and the column's own rule — half away from zero — decides.
            const promoCodes = harness.adapter.promoCodeRepository;
            if (!promoCodes) {
                missing(t, 'promoCodes');
                return;
            }
            const created = await promoCodes.create({
                code: 'TO-THE-CENT',
                valueType: 'ABSOLUTE',
                value: 2.675,
                durationType: 'ONCE',
                minimumPlanAmountGross: 1.005,
                createdById: 'operator-1',
            });

            assert.equal(Number(created.value).toFixed(2), '2.68');
            assert.equal(Number(created.minimumPlanAmountGross).toFixed(2), '1.01');
        });

        test('a deleted code keeps its name', async (t) => {
            // Contract snapshots and redemption records name a code by its
            // text, so a second "SPRING-25" could not be told from the first.
            // The name stays taken; the platform's duplicate check has to see
            // the deleted code to say so, and the unique index says it when
            // that check is passed.
            const promoCodes = harness.adapter.promoCodeRepository;
            if (!promoCodes) {
                missing(t, 'promoCodes');
                return;
            }
            const first = await promoCodes.create({
                code: 'KEPT-NAME',
                valueType: 'PERCENT',
                value: 10,
                durationType: 'ONCE',
                createdById: 'operator-1',
            });
            await promoCodes.softDelete(first.id);

            const found = await promoCodes.findByCode('KEPT-NAME');
            assert.equal(found?.id, first.id, 'found by its name after it was deleted');
            assert.ok(found?.deletedAt, 'and saying it is deleted');
            await assert.rejects(
                () =>
                    promoCodes.create({
                        code: 'KEPT-NAME',
                        valueType: 'PERCENT',
                        value: 20,
                        durationType: 'ONCE',
                        createdById: 'operator-2',
                    }),
                refusedAs(PROMO_ERROR_CODES.PROMO_CODE_ALREADY_EXISTS),
            );
        });

        test('two creates of one name at once: one is created, the other is refused', async (t) => {
            const promoCodes = harness.adapter.promoCodeRepository;
            if (!promoCodes) {
                missing(t, 'promoCodes');
                return;
            }
            const create = (createdById: string) =>
                promoCodes.create({
                    code: 'RACED-NAME',
                    valueType: 'PERCENT',
                    value: 10,
                    durationType: 'ONCE',
                    createdById,
                });

            const outcomes = await Promise.allSettled([create('first'), create('second')]);

            assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1);
            const lost = outcomes.find((o) => o.status === 'rejected');
            refusedAs(PROMO_ERROR_CODES.PROMO_CODE_ALREADY_EXISTS)(lost?.reason);
        });

        test('a change or a delete reaches a code only while it is not deleted', async (t) => {
            const promoCodes = harness.adapter.promoCodeRepository;
            if (!promoCodes) {
                missing(t, 'promoCodes');
                return;
            }
            const code = await promoCodes.create({
                code: 'DELETED-ONCE',
                valueType: 'PERCENT',
                value: 10,
                durationType: 'ONCE',
                createdById: 'operator-1',
            });

            assert.equal(await promoCodes.softDelete(code.id), true, 'the first delete marks it');
            const deleted = await promoCodes.findById(code.id);
            assert.ok(deleted?.deletedAt, 'and it is deleted');

            // The platform reads a code before it changes it, and the code can
            // be deleted in between: the write itself has to leave it alone.
            assert.equal(
                await promoCodes.softDelete(code.id),
                false,
                'a second delete finds no code to mark',
            );
            assert.equal(
                await promoCodes.update(code.id, { value: 50 }),
                null,
                'a change finds no code to change',
            );
            const after = await promoCodes.findById(code.id);
            // An adapter may hand the moment over as a `Date` or as text; the
            // moment is what has to stay.
            const moment = (value: string | Date | null | undefined) =>
                value == null ? null : new Date(value).getTime();
            assert.equal(
                moment(after?.deletedAt),
                moment(deleted?.deletedAt),
                'the day it was deleted stays',
            );
            assert.equal(Number(after?.value), 10, 'its terms stay');

            assert.equal(await promoCodes.update('no-such-code', { value: 50 }), null);
            assert.equal(await promoCodes.softDelete('no-such-code'), false);
        });

        test('the expiry leaves a deleted code as it was', async (t) => {
            const promoCodes = harness.adapter.promoCodeRepository;
            if (!promoCodes) {
                missing(t, 'promoCodes');
                return;
            }
            const lapsed = (code: string) =>
                promoCodes.create({
                    code,
                    valueType: 'PERCENT',
                    value: 10,
                    durationType: 'ONCE',
                    validUntil: new Date('2026-01-31T00:00:00.000Z'),
                    createdById: 'operator-1',
                });
            const live = await lapsed('LAPSED-LIVE');
            const deleted = await lapsed('LAPSED-DELETED');
            await promoCodes.softDelete(deleted.id);

            const expired = await promoCodes.expireDueCodes(new Date('2026-02-15T00:00:00.000Z'));

            assert.equal(expired, 1, 'the live code only');
            assert.equal((await promoCodes.findById(live.id))?.status, 'EXPIRED');
            assert.equal(
                (await promoCodes.findById(deleted.id))?.status,
                'ACTIVE',
                'a row the operator removed is not written to',
            );
        });

        test('an update writes every field it names, and leaves the others', async (t) => {
            // An operator's edit that an adapter drops arrives nowhere and
            // reports success: the list shows the old discount, and every
            // invoice the code touches is priced with it.
            const promoCodes = harness.adapter.promoCodeRepository;
            if (!promoCodes) {
                missing(t, 'promoCodes');
                return;
            }
            const created = await promoCodes.create({
                code: 'EDITED',
                valueType: 'PERCENT',
                value: 10,
                durationType: 'ONCE',
                description: 'kept',
                createdById: 'operator-1',
            });
            const changes = {
                status: 'PAUSED',
                valueType: 'ABSOLUTE',
                value: 19.99,
                durationType: 'MONTHS',
                durationValue: 3,
                validFrom: new Date('2026-02-01T00:00:00.000Z'),
                validUntil: new Date('2026-12-31T00:00:00.000Z'),
                maxRedemptions: 50,
                appliesToPlans: ['PRO'],
                appliesToBilling: 'YEARLY',
                firstTimeCustomersOnly: false,
                minimumPlanAmountGross: 49.9,
                allowZeroInvoice: true,
                campaignTag: 'SPRING',
                revenueDeductionAccount: '8736',
            } as const;

            await promoCodes.update(created.id, { ...changes, appliesToPlans: ['PRO'] });
            const stored = await promoCodes.findById(created.id);

            assert.ok(stored, 'the code is still there');
            assert.deepEqual(
                {
                    status: stored.status,
                    valueType: stored.valueType,
                    value: Number(stored.value).toFixed(2),
                    durationType: stored.durationType,
                    durationValue: stored.durationValue,
                    validFrom: stored.validFrom?.toISOString(),
                    validUntil: stored.validUntil?.toISOString(),
                    maxRedemptions: stored.maxRedemptions,
                    appliesToPlans: stored.appliesToPlans,
                    appliesToBilling: stored.appliesToBilling,
                    firstTimeCustomersOnly: stored.firstTimeCustomersOnly,
                    minimumPlanAmountGross: Number(stored.minimumPlanAmountGross).toFixed(2),
                    allowZeroInvoice: stored.allowZeroInvoice,
                    campaignTag: stored.campaignTag,
                    revenueDeductionAccount: stored.revenueDeductionAccount,
                },
                {
                    ...changes,
                    value: '19.99',
                    validFrom: '2026-02-01T00:00:00.000Z',
                    validUntil: '2026-12-31T00:00:00.000Z',
                    appliesToPlans: ['PRO'],
                    minimumPlanAmountGross: '49.90',
                },
            );
            assert.equal(stored.description, 'kept', 'a field the update did not name stays');

            await promoCodes.update(created.id, { minimumPlanAmountGross: null });
            assert.equal(
                (await promoCodes.findById(created.id))?.minimumPlanAmountGross,
                null,
                'and a field it clears is cleared',
            );
        });

        // -------------------------------------------------------------
        // Promo codes — a slot held for a checkout
        // -------------------------------------------------------------

        /** The hold repository and a code with `maxRedemptions` slots, or `null` after `missing`. */
        async function holdScenario(
            t: TestContext,
            maxRedemptions: number | null,
            status = 'ACTIVE',
        ) {
            const { seed, adapter } = harness;
            const holds = adapter.promoCodeHoldRepository;
            const promoCodes = adapter.promoCodeRepository;
            if (!holds || !promoCodes) {
                missing(t, 'promoCodeHolds');
                return null;
            }
            const { promoCodeId } = await seed.createPromoCode({
                code: 'HELD-FOR-CHECKOUT',
                maxRedemptions,
                status,
            });
            const counts = async () => {
                const code = await promoCodes.findById(promoCodeId);
                return { held: code?.heldCount, redeemed: code?.redemptionsCount };
            };
            return { holds, promoCodes, promoCodeId, counts };
        }

        test('a held slot is not given to a second checkout, nor to a redemption', async (t) => {
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodes, promoCodeId, counts } = scenario;

            const first = await holds.take({
                promoCodeId,
                checkoutOfferId: 'offer-1',
                expiresAt: inDays(30),
            });
            assert.equal(first.outcome, 'taken');
            const second = await holds.take({
                promoCodeId,
                checkoutOfferId: 'offer-2',
                expiresAt: inDays(30),
            });
            assert.equal(second.outcome, 'no-slot');
            assert.equal(await promoCodes.claimSlot(promoCodeId), false, 'the held slot is taken');
            assert.deepEqual(await counts(), { held: 1, redeemed: 0 });

            await promoCodes.markExhaustedIfFull(promoCodeId);
            assert.equal(
                (await promoCodes.findById(promoCodeId))?.status,
                'ACTIVE',
                'a code full only of holds is not exhausted: the holds may still end',
            );
        });

        test('checkouts racing for the last slots get exactly as many holds as there are slots', async (t) => {
            const scenario = await holdScenario(t, 2);
            if (!scenario) return;
            const { holds, promoCodeId, counts } = scenario;

            const outcomes = await Promise.all(
                Array.from({ length: 6 }, (_, index) =>
                    holds.take({
                        promoCodeId,
                        checkoutOfferId: `offer-${index}`,
                        expiresAt: inDays(30),
                    }),
                ),
            );

            assert.equal(outcomes.filter((taken) => taken.outcome === 'taken').length, 2);
            assert.deepEqual(await counts(), { held: 2, redeemed: 0 });
        });

        test('one checkout started twice at once holds one slot', async (t) => {
            const scenario = await holdScenario(t, null);
            if (!scenario) return;
            const { holds, promoCodeId, counts } = scenario;

            const outcomes = await Promise.all(
                Array.from({ length: 4 }, () =>
                    holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(30) }),
                ),
            );

            assert.deepEqual(outcomes.map((taken) => taken.outcome).sort(), [
                'offer-holds-one',
                'offer-holds-one',
                'offer-holds-one',
                'taken',
            ]);
            assert.deepEqual(await counts(), { held: 1, redeemed: 0 });
        });

        test('a paused or deleted code gives no slot to hold', async (t) => {
            const scenario = await holdScenario(t, null, 'PAUSED');
            if (!scenario) return;
            const { holds, promoCodes, promoCodeId, counts } = scenario;
            const hold = { promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(30) };

            assert.equal((await holds.take(hold)).outcome, 'no-slot');
            await promoCodes.update(promoCodeId, { status: 'ACTIVE' });
            await promoCodes.softDelete(promoCodeId);
            assert.equal((await holds.take(hold)).outcome, 'no-slot');
            assert.deepEqual(await counts(), { held: 0, redeemed: 0 });
        });

        test('a released hold gives its slot back once', async (t) => {
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodes, promoCodeId, counts } = scenario;
            await holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(30) });

            assert.equal(await holds.release('offer-1'), true);
            assert.equal(await holds.release('offer-1'), false, 'nothing is left to release');
            assert.equal(await holds.findByCheckoutOffer('offer-1'), null);
            assert.deepEqual(await counts(), { held: 0, redeemed: 0 });
            assert.equal(await promoCodes.claimSlot(promoCodeId), true, 'the slot is free again');
        });

        test('an expired hold gives its slot back, and a live one keeps it', async (t) => {
            const scenario = await holdScenario(t, 2);
            if (!scenario) return;
            const { holds, promoCodes, promoCodeId, counts } = scenario;
            const { promoCodeId: otherCodeId } = await harness.seed.createPromoCode({
                code: 'OTHER-CODE',
                maxRedemptions: 1,
            });
            const now = new Date();
            await holds.take({ promoCodeId, checkoutOfferId: 'expired', expiresAt: inDays(-1) });
            await holds.take({ promoCodeId, checkoutOfferId: 'live', expiresAt: inDays(1) });
            await holds.take({
                promoCodeId: otherCodeId,
                checkoutOfferId: 'other',
                expiresAt: inDays(-1),
            });

            assert.equal(await holds.expireDue(now, promoCodeId), 1, 'only the code asked for');
            assert.equal(await holds.findByCheckoutOffer('expired'), null);
            assert.notEqual(await holds.findByCheckoutOffer('live'), null);
            assert.deepEqual(await counts(), { held: 1, redeemed: 0 });

            assert.equal(await holds.expireDue(now), 1, 'every code when none is named');
            assert.equal(await holds.findByCheckoutOffer('other'), null);
            assert.equal((await promoCodes.findById(otherCodeId))?.heldCount, 0);
        });

        test('an extended hold outlives its first expiry', async (t) => {
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodeId, counts } = scenario;
            await holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(1) });

            assert.equal(await holds.extend('offer-1', promoCodeId, inDays(30)), true);
            assert.equal(await holds.extend('offer-1', 'another-code', inDays(30)), false);
            assert.equal(await holds.expireDue(inDays(2)), 0);
            assert.deepEqual(await counts(), { held: 1, redeemed: 0 });
        });

        test('a hold is never moved earlier, whichever of two starts writes last', async (t) => {
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodeId } = scenario;
            const expiryOf = async () =>
                (await holds.findByCheckoutOffer('offer-1'))?.expiresAt.getTime();
            const form = inDays(4);
            await holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: form });

            assert.equal(await holds.extend('offer-1', promoCodeId, inDays(1)), true);
            assert.equal(await expiryOf(), form.getTime(), 'a start asking for less');

            const later = inDays(5);
            await Promise.all([
                holds.extend('offer-1', promoCodeId, later),
                holds.extend('offer-1', promoCodeId, inDays(2)),
            ]);
            assert.equal(await expiryOf(), later.getTime(), 'two starts at once');
        });

        test('a hold is given back as written only while nobody moved it since', async (t) => {
            const scenario = await holdScenario(t, 2);
            if (!scenario) return;
            const { holds, promoCodeId, counts } = scenario;
            const moved = inDays(1);
            const unmoved = inDays(1);
            await holds.take({ promoCodeId, checkoutOfferId: 'moved', expiresAt: moved });
            await holds.take({ promoCodeId, checkoutOfferId: 'unmoved', expiresAt: unmoved });
            await holds.extend('moved', promoCodeId, inDays(4));

            assert.equal(await holds.releaseIfUnmoved('moved', moved), false);
            assert.notEqual(await holds.findByCheckoutOffer('moved'), null);
            assert.equal(await holds.releaseIfUnmoved('unmoved', unmoved), true);
            assert.equal(await holds.findByCheckoutOffer('unmoved'), null);
            assert.deepEqual(await counts(), { held: 1, redeemed: 0 });
        });

        test('a hold handed over on a transaction becomes the slot of the redemption on it', async (t) => {
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodeId, counts } = scenario;
            const { transactionRunner } = harness.adapter;
            await holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(30) });

            const converted = await transactionRunner.run(async (tx) => {
                assert.equal(await holds.handOver('offer-1', new Date(), tx), true);
                assert.equal(
                    await holds.expireDue(inDays(60), promoCodeId, tx),
                    0,
                    'a sweep leaves a handed-over hold to the conclusion it was handed to',
                );
                const elsewhere = await transactionRunner.run((other) =>
                    holds.convertHandedOver(promoCodeId, other),
                );
                assert.equal(elsewhere, false, 'no other transaction can convert it');
                return holds.convertHandedOver(promoCodeId, tx);
            });

            assert.equal(converted, true);
            assert.equal(await holds.findByCheckoutOffer('offer-1'), null);
            assert.deepEqual(await counts(), { held: 0, redeemed: 1 });
        });

        test('a hand-over rolled back with its transaction leaves the hold as it was', async (t) => {
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodeId, counts } = scenario;
            const { transactionRunner } = harness.adapter;
            await holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(30) });

            await assert.rejects(
                transactionRunner.run(async (tx) => {
                    await holds.handOver('offer-1', new Date(), tx);
                    await holds.convertHandedOver(promoCodeId, tx);
                    throw new Error('the conclusion failed');
                }),
                /the conclusion failed/,
            );

            assert.deepEqual(await counts(), { held: 1, redeemed: 0 });
            const again = await transactionRunner.run(async (tx) => {
                assert.equal(await holds.handOver('offer-1', new Date(), tx), true);
                return holds.convertHandedOver(promoCodeId, tx);
            });
            assert.equal(again, true, 'the retry hands it over again');
        });

        test('a mark left by a transaction that committed binds no later one', async (t) => {
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodeId, counts } = scenario;
            const { transactionRunner } = harness.adapter;
            await holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(30) });

            await transactionRunner.run((tx) => holds.handOver('offer-1', new Date(), tx));
            const later = await transactionRunner.run((tx) =>
                holds.convertHandedOver(promoCodeId, tx),
            );
            assert.equal(later, false, 'a redemption elsewhere does not take it as its slot');
            assert.deepEqual(await counts(), { held: 1, redeemed: 0 });

            assert.equal(await holds.expireDue(inDays(60)), 1, 'and it still expires');
            assert.deepEqual(await counts(), { held: 0, redeemed: 0 });
        });

        test('an expired hold is not handed over', async (t) => {
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodeId } = scenario;
            await holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(1) });

            const handedOver = await harness.adapter.transactionRunner.run((tx) =>
                holds.handOver('offer-1', inDays(2), tx),
            );

            assert.equal(handedOver, false);
        });

        test('a hold converts whatever the status of its code became', async (t) => {
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodes, promoCodeId, counts } = scenario;
            await holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(30) });
            await promoCodes.update(promoCodeId, { status: 'PAUSED' });

            const converted = await harness.adapter.transactionRunner.run(async (tx) => {
                await holds.handOver('offer-1', new Date(), tx);
                return holds.convertHandedOver(promoCodeId, tx);
            });

            assert.equal(converted, true);
            assert.deepEqual(await counts(), { held: 0, redeemed: 1 });
        });

        test('a conversion and a release racing for one hold count it once', async (t) => {
            if (!harness.adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const scenario = await holdScenario(t, 1);
            if (!scenario) return;
            const { holds, promoCodeId, counts } = scenario;
            const { transactionRunner } = harness.adapter;
            await holds.take({ promoCodeId, checkoutOfferId: 'offer-1', expiresAt: inDays(30) });

            let released: Promise<boolean> | undefined;
            const converted = await transactionRunner.run(async (tx) => {
                await holds.handOver('offer-1', new Date(), tx);
                // Started while the hand-over holds the row, so it waits for the
                // conversion to commit and then finds nothing left to release.
                released = holds.release('offer-1');
                await sleep(LOCK_HOLD_MS);
                return holds.convertHandedOver(promoCodeId, tx);
            });

            assert.equal(converted, true);
            assert.equal(await released, false);
            assert.deepEqual(await counts(), { held: 0, redeemed: 1 });
        });

        test('a subscription cannot redeem twice (unique guard)', async (t) => {
            const { seed, adapter } = harness;
            if (!adapter.promoCodeRedemptionRepository) {
                missing(t, 'promoCodeRedemptions');
                return;
            }
            const redemptions = adapter.promoCodeRedemptionRepository;
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-a',
                plan: 'STARTER',
                planVersionId,
            });
            const { promoCodeId } = await seed.createPromoCode({
                code: 'ONCE-ONLY',
                maxRedemptions: null,
            });
            const redemption = {
                promoCodeId,
                subscriptionId,
                tenantId: 'tenant-a',
                appliedValueType: 'PERCENT' as const,
                appliedValue: '10.00',
                appliedDurationType: 'ONCE' as const,
                appliedDurationValue: null,
                startsAt: new Date(),
                endsAt: null,
            };

            await redemptions.create(redemption);
            await assert.rejects(
                redemptions.create(redemption),
                'second redemption for the same subscription must fail',
            );
        });

        // -------------------------------------------------------------
        // Audit + MFA
        // -------------------------------------------------------------

        test('audit write → query roundtrip with actorTag filters', async (t) => {
            const { adapter } = harness;
            if (!adapter.audit || !adapter.auditQuery) {
                missing(t, 'audit');
                return;
            }
            await adapter.audit.write({
                actor: {
                    userId: 'admin-1',
                    email: 'ops@example.com',
                    source: 'cli',
                    context: 'host1',
                },
                entity: 'Tenant',
                entityId: 'tenant-a',
                action: 'TENANT_SUSPEND',
                changes: { reason: 'test' },
            });
            await adapter.audit.write({
                actor: {
                    userId: 'admin-2',
                    email: 'web@example.com',
                    source: 'web',
                    context: 'sess9',
                },
                entity: 'PromoCode',
                entityId: 'promo-1',
                action: 'PROMO_CODE_CREATE',
            });

            const all = await adapter.auditQuery.list({});
            assert.equal(all.length, 2);

            const byAction = await adapter.auditQuery.list({ action: 'TENANT_SUSPEND' });
            assert.equal(byAction.length, 1);
            assert.equal(byAction[0].entityId, 'tenant-a');
            assert.equal(byAction[0].actorTag, 'cli:ops@example.com:host1');
            assert.equal(byAction[0].userId, 'admin-1');

            const cliOnly = await adapter.auditQuery.list({ actorTag: 'cli:*' });
            assert.equal(cliOnly.length, 1);
            assert.equal(cliOnly[0].action, 'TENANT_SUSPEND');
        });

        test('an entry keeps the tenant it was written for, and one written for none names none', async (t) => {
            const { adapter } = harness;
            if (!adapter.audit || !adapter.auditQuery) {
                missing(t, 'audit');
                return;
            }
            const actor = {
                userId: 'u-1',
                email: 'admin@t1.example',
                source: 'web',
                context: 'sess1',
            } as const;
            await adapter.audit.write({
                actor,
                entity: 'Subscription',
                entityId: 't1',
                action: 'CHANGE_PLAN',
                tenantId: 't1',
            });
            await adapter.audit.write({
                actor,
                entity: 'Subscription',
                entityId: 't2',
                action: 'CHANGE_PLAN',
                tenantId: 't2',
            });
            await adapter.audit.write({
                actor,
                entity: 'PromoCode',
                entityId: 'promo-1',
                action: 'PROMO_CODE_CREATE',
            });

            const tenantOf = async (entityId: string) =>
                (await adapter.auditQuery!.list({ entityId }))[0]?.tenantId;
            assert.equal(await tenantOf('t1'), 't1');
            assert.equal(await tenantOf('promo-1'), null);
            assert.deepEqual(
                (await adapter.auditQuery.list({ tenantId: 't1' })).map((entry) => entry.entityId),
                ['t1'],
                "a tenant's entries are found by it, and no other tenant's",
            );
        });

        // @requirement SC-AUD-018
        test('an actor pattern finds a person whatever they acted through, and ignores case', async (t) => {
            const { adapter } = harness;
            if (!adapter.audit || !adapter.auditQuery) {
                missing(t, 'audit');
                return;
            }
            const write = (email: string, source: 'cli' | 'web', context: string) =>
                adapter.audit!.write({
                    actor: { userId: 'admin-1', email, source, context },
                    entity: 'Tenant',
                    entityId: 'tenant-a',
                    action: 'TENANT_SUSPEND',
                });
            await write('ops@example.com', 'cli', 'host1');
            await write('ops@example.com', 'web', 'sess1');
            await write('someone@example.com', 'cli', 'host1');

            const tagsFor = async (actorTag: string) =>
                (await adapter.auditQuery!.list({ actorTag }))
                    .map((entry) => entry.actorTag)
                    .sort((a, b) => (a ?? '').localeCompare(b ?? ''));

            assert.deepEqual(await tagsFor('*:ops@example.com:*'), [
                'cli:ops@example.com:host1',
                'web:ops@example.com:sess1',
            ]);
            assert.deepEqual(await tagsFor('*:OPS@EXAMPLE.COM:*'), [
                'cli:ops@example.com:host1',
                'web:ops@example.com:sess1',
            ]);
            assert.deepEqual(await tagsFor('*:host1'), [
                'cli:ops@example.com:host1',
                'cli:someone@example.com:host1',
            ]);
            assert.deepEqual(
                await tagsFor('ops@example.com'),
                [],
                'a value with no star is a whole tag, and an e-mail alone is not one',
            );
            assert.deepEqual(await tagsFor('*:ops_example.com:*'), [], 'an underscore is literal');
        });

        test('MFA secret roundtrip', async (t) => {
            const { adapter } = harness;
            if (!adapter.mfa) {
                missing(t, 'mfa');
                return;
            }
            assert.equal(await adapter.mfa.getSecret('admin-1'), null);
            assert.equal(await adapter.mfa.isEnabled('admin-1'), false);

            await adapter.mfa.setSecret('admin-1', 'JBSWY3DPEHPK3PXP');
            assert.equal(await adapter.mfa.getSecret('admin-1'), 'JBSWY3DPEHPK3PXP');
            assert.equal(await adapter.mfa.isEnabled('admin-1'), true);

            await adapter.mfa.setSecret('admin-1', null);
            assert.equal(await adapter.mfa.getSecret('admin-1'), null);
            assert.equal(await adapter.mfa.isEnabled('admin-1'), false);
        });

        // -------------------------------------------------------------
        // Promo subscription lookup
        // -------------------------------------------------------------
        //
        // The read a promo code is validated against. It answers by
        // subscription id rather than by tenant, which is what makes returning
        // the wrong row possible — and a wrong row here decides that a discount
        // applies to a subscription it was not meant for.
        //
        // The scenarios below are written against that: several subscriptions
        // exist in every one of them, because an adapter that ignores its
        // predicate is correct for a table with a single row.

        test('finds the subscription the id names, not merely a subscription', async (t) => {
            const { adapter, seed } = harness;
            if (!adapter.promoSubscriptionLookup) {
                missing(t, 'promoSubscriptionLookup');
                return;
            }
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: { users: 5 },
                features: ['CORE'],
                published: true,
            });
            const first = await seed.createSubscription({
                tenantId: 'tenant-a',
                plan: 'STARTER',
                planVersionId,
            });
            const second = await seed.createSubscription({
                tenantId: 'tenant-b',
                plan: 'STARTER',
                planVersionId,
            });

            const found = await adapter.promoSubscriptionLookup.findById(second.subscriptionId);
            assert.ok(found, 'the lookup found nothing for an id that exists');
            assert.equal(found.id, second.subscriptionId);
            assert.equal(found.tenantId, 'tenant-b', 'it returned another tenant’s subscription');
            assert.notEqual(found.id, first.subscriptionId);
        });

        test('returns null for an id that does not exist', async (t) => {
            const { adapter, seed } = harness;
            if (!adapter.promoSubscriptionLookup) {
                missing(t, 'promoSubscriptionLookup');
                return;
            }
            // With a row present, so that "returns null" cannot be satisfied by
            // an empty table.
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            await seed.createSubscription({ tenantId: 'tenant-a', plan: 'STARTER', planVersionId });

            assert.equal(
                await adapter.promoSubscriptionLookup.findById(
                    '00000000-0000-4000-8000-000000000000',
                ),
                null,
            );
        });

        test('carries the fields a promo rule reads: cycle and start date', async (t) => {
            const { adapter, seed } = harness;
            if (!adapter.promoSubscriptionLookup) {
                missing(t, 'promoSubscriptionLookup');
                return;
            }
            // A promo code may be restricted to a billing cycle, or to
            // subscriptions started before a date. Both come from here, so both
            // have to survive the round trip — a null `startedAt` is a real
            // state and must not arrive as a date.
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'PRO',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            const startedAt = new Date('2026-03-04T05:06:07.000Z');
            const dated = await seed.createSubscription({
                tenantId: 'tenant-a',
                plan: 'PRO',
                planVersionId,
                billingCycle: 'MONTHLY',
                startedAt,
            });
            const undated = await seed.createSubscription({
                tenantId: 'tenant-b',
                plan: 'PRO',
                planVersionId,
            });

            const withDate = await adapter.promoSubscriptionLookup.findById(dated.subscriptionId);
            assert.equal(withDate?.plan, 'PRO');
            assert.equal(withDate?.billingCycle, 'MONTHLY');
            assert.equal(withDate?.startedAt?.toISOString(), startedAt.toISOString());

            const withoutDate = await adapter.promoSubscriptionLookup.findById(
                undated.subscriptionId,
            );
            assert.equal(withoutDate?.startedAt, null, 'an unset start date came back as a date');
        });

        test('reads inside a transaction, so validation and redemption agree', async (t) => {
            const { adapter, seed } = harness;
            if (!adapter.promoSubscriptionLookup) {
                missing(t, 'promoSubscriptionLookup');
                return;
            }
            // Redeeming a code validates and writes in one transaction. A
            // lookup that ignored the handed-in context would read outside it
            // and could answer from a state the transaction has already moved
            // past.
            const { planVersionId } = await seed.createPlanVersion({
                planKey: 'STARTER',
                version: 1,
                quotas: {},
                features: [],
                published: true,
            });
            const { subscriptionId } = await seed.createSubscription({
                tenantId: 'tenant-a',
                plan: 'STARTER',
                planVersionId,
            });

            const seen = await adapter.transactionRunner.run(async (tx) =>
                adapter.promoSubscriptionLookup!.findById(subscriptionId, tx),
            );
            assert.equal(seen?.id, subscriptionId);
            assert.equal(seen?.tenantId, 'tenant-a');
        });

        // -------------------------------------------------------------
        test('an entitlement snapshot keeps the add-ons it names as left out', async (t) => {
            // A contract written while an add-on's cancellation is declared
            // leaves the add-on out of its entitlements and names it, and the
            // entitlement service reads that name to let the booking grant the
            // add-on until its date. A store that kept only the snapshot's
            // known fields would drop the name, and the add-on would be granted
            // by nobody before its date.
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const tenantId = 'tenant-contract-left-out';
            const signedAt = new Date('2026-05-10T00:00:00.000Z');
            const { subscriberId } = await createSubscriber({ legalName: 'Archiv GmbH' });
            const entitlementSnapshot = {
                plan: 'STANDARD',
                features: ['CORE'],
                quotas: { storageGb: 5 },
                leftOutBundleVersionIds: ['bundle-version-archive'],
            };
            const created = await contracts.create({
                tenantId,
                cancellationNoticeDays: 14,
                termsVersion: null,
                agreedAt: AGREED_AT,
                parties: partiesWith(subscriberId, 'Archiv GmbH'),
                effectiveFrom: signedAt,
                priceSnapshot: {
                    currency: 'EUR',
                    billingCycle: 'monthly',
                    subtotalNet: 29.9,
                    discountNet: 0,
                    totalNet: 29.9,
                    vatRate: 19,
                    totalGross: 35.58,
                },
                entitlementSnapshot,
                originalBundleVersionIds: ['bundle-version-archive'],
                lineItems: [
                    {
                        kind: 'plan',
                        sourceKey: 'STANDARD',
                        sourceVersionId: 'plan-version-1',
                        titleSnapshot: 'Standard',
                        descriptionSnapshot: null,
                        quantity: 1,
                        unit: null,
                        priceNet: 29.9,
                        priceGross: 35.58,
                        billingCycle: 'monthly',
                        currency: 'EUR',
                        taxRate: 19,
                        taxAmount: 5.68,
                        minimumTermUntil: null,
                        featuresSnapshot: ['CORE'],
                        quotaEffectsSnapshot: { storageGb: 5 },
                        metadata: null,
                    },
                ],
            });

            assert.deepEqual(created.entitlementSnapshot, entitlementSnapshot);
            assert.deepEqual(
                (await contracts.findById(created.id))?.entitlementSnapshot,
                entitlementSnapshot,
            );
            assert.deepEqual(
                (await contracts.findActiveByTenantId(tenantId, signedAt))?.entitlementSnapshot,
                entitlementSnapshot,
            );
        });

        // -------------------------------------------------------------
        test('a contract keeps what was agreed, and ending it does not rewrite it', async (t) => {
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const tenantId = 'tenant-contract-lifecycle';
            const signedAt = new Date('2026-01-01T00:00:00.000Z');
            const { subscriberId } = await createSubscriber({ legalName: 'Meier GmbH' });
            const parties = partiesWith(subscriberId, 'Meier GmbH');
            const created = await contracts.create({
                tenantId,
                cancellationNoticeDays: 37,
                termsVersion: '2026-10',
                agreedAt: new Date('2026-01-01T09:08:07.654Z'),
                parties,
                effectiveFrom: signedAt,
                priceSnapshot: {
                    currency: 'EUR',
                    billingCycle: 'monthly',
                    subtotalNet: 29.9,
                    discountNet: 0,
                    totalNet: 29.9,
                    vatRate: 19,
                    totalGross: 35.58,
                },
                entitlementSnapshot: {
                    plan: 'STANDARD',
                    features: ['CORE'],
                    quotas: { users: 5 },
                },
                originalBundleVersionIds: ['bundle-version-1'],
                termsSnapshot: { noticePeriodDays: 30 },
                lineItems: [
                    {
                        kind: 'plan',
                        sourceKey: 'STANDARD',
                        sourceVersionId: 'plan-version-1',
                        titleSnapshot: 'Standard',
                        descriptionSnapshot: 'The plan as it was signed',
                        quantity: 1,
                        unit: null,
                        priceNet: 19.9,
                        priceGross: 23.68,
                        billingCycle: 'monthly',
                        currency: 'EUR',
                        taxRate: 19,
                        taxAmount: 3.78,
                        minimumTermUntil: new Date('2027-01-01T00:00:00.000Z'),
                        featuresSnapshot: ['CORE'],
                        quotaEffectsSnapshot: { users: 5 },
                        metadata: { origin: 'onboarding' },
                    },
                    {
                        kind: 'bundle',
                        sourceKey: 'EXTRA-SEATS',
                        sourceVersionId: 'bundle-version-1',
                        titleSnapshot: 'Extra seats',
                        descriptionSnapshot: null,
                        quantity: 1,
                        unit: 'seat',
                        priceNet: 10.0,
                        priceGross: 11.9,
                        billingCycle: 'monthly',
                        currency: 'EUR',
                        taxRate: 19,
                        taxAmount: 1.9,
                        minimumTermUntil: null,
                        featuresSnapshot: [],
                        quotaEffectsSnapshot: { users: 5 },
                        metadata: null,
                    },
                ],
            });

            // What was agreed comes back as it was agreed — the snapshot is the
            // evidence a dispute is settled against.
            assert.equal(created.status, 'active');
            assert.equal(created.tenantId, tenantId);
            // And whom it was agreed with: both parties, every member of both,
            // and not marked as a copy a migration made.
            assert.equal(created.subscriberId, subscriberId);
            assert.deepEqual(created.subscriber, parties.subscriber);
            assert.deepEqual(created.issuer, parties.issuer);
            assert.equal(created.partiesMigrated, false);
            assert.equal(created.lineItems.length, 2);
            assert.deepEqual(created.originalBundleVersionIds, ['bundle-version-1']);
            assert.deepEqual(created.termsSnapshot, { noticePeriodDays: 30 });
            assert.equal(
                created.cancellationNoticeDays,
                37,
                'the notice period it was concluded with',
            );
            const planLine = created.lineItems.find((item) => item.kind === 'plan');
            assert.ok(planLine, 'plan line expected');
            assert.equal(planLine.priceNet, 19.9, 'money must survive the round trip unrounded');
            assert.equal(planLine.priceGross, 23.68);
            assert.equal(planLine.billingCycle, 'monthly');
            assert.deepEqual(planLine.quotaEffectsSnapshot, { users: 5 });
            assert.equal(planLine.descriptionSnapshot, 'The plan as it was signed');
            assert.equal(
                planLine.minimumTermUntil?.getTime(),
                new Date('2027-01-01T00:00:00.000Z').getTime(),
                'the commitment is part of what was agreed',
            );
            assert.deepEqual(planLine.metadata, { origin: 'onboarding' });
            assert.equal(planLine.currency, 'EUR', 'the line says what it was booked in');
            assert.equal(planLine.taxRate, 19, 'the rate is a recorded fact, not the ratio');
            assert.equal(planLine.taxAmount, 3.78);
            assert.equal(
                Math.round((planLine.priceNet + planLine.taxAmount) * 100) / 100,
                planLine.priceGross,
                'the tax closes the gap between net and gross',
            );
            const bundleLine = created.lineItems.find((item) => item.kind === 'bundle');
            assert.ok(bundleLine, 'bundle line expected');
            // The nullable half of every one of those fields, so an adapter
            // that writes a default instead of a null is caught too.
            assert.equal(bundleLine.descriptionSnapshot, null);
            assert.equal(bundleLine.unit, 'seat');
            assert.equal(bundleLine.minimumTermUntil, null);
            assert.equal(bundleLine.metadata, null);

            const readBack = await contracts.findById(created.id);
            assert.ok(readBack, 'contract expected by id');
            assert.deepEqual(readBack.subscriber, parties.subscriber, 'the copy is stored');
            assert.deepEqual(readBack.issuer, parties.issuer);
            assert.equal(readBack.cancellationNoticeDays, 37);
            assert.equal(
                readBack.termsVersion,
                '2026-10',
                'the version of the terms it was concluded under',
            );
            assert.equal(
                readBack.agreedAt.toISOString(),
                '2026-01-01T09:08:07.654Z',
                'when they were agreed, to the millisecond',
            );
            assert.equal(
                readBack.lineItems.length,
                2,
                'lines belong to the contract, not the call',
            );

            // In force from the day it starts, and not a moment before.
            assert.equal(
                (
                    await contracts.findActiveByTenantId(
                        tenantId,
                        new Date('2026-06-01T00:00:00.000Z'),
                    )
                )?.id,
                created.id,
            );
            assert.equal(
                await contracts.findActiveByTenantId(
                    tenantId,
                    new Date('2025-12-31T23:59:59.999Z'),
                ),
                null,
                'a contract is not active before it starts',
            );

            // Ending it writes a window, and leaves everything else alone.
            const endsAt = new Date('2026-07-01T00:00:00.000Z');
            const terminated = await contracts.terminate(created.id, {
                tenantId: created.tenantId,
                effectiveUntil: endsAt,
                status: null,
            });
            assert.equal(
                terminated.status,
                'active',
                'a null status leaves the contract in the state it had',
            );
            assert.equal(terminated.effectiveUntil?.getTime(), endsAt.getTime());
            assert.equal(terminated.lineItems.length, 2, 'ending a contract keeps its lines');
            assert.equal(
                terminated.cancellationNoticeDays,
                37,
                'ending it keeps its notice period',
            );
            assert.equal(
                terminated.priceSnapshot.totalNet,
                created.priceSnapshot.totalNet,
                'ending a contract does not restate its price',
            );

            // Still there, still readable — append-only means the row survives
            // its own end.
            const afterEnd = await contracts.findById(created.id);
            assert.ok(afterEnd, 'a terminated contract is still readable');
            assert.equal(afterEnd.lineItems.length, 2);

            assert.equal(
                (
                    await contracts.findActiveByTenantId(
                        tenantId,
                        new Date('2026-06-30T00:00:00.000Z'),
                    )
                )?.id,
                created.id,
                'active up to the moment it ends',
            );
            assert.equal(
                await contracts.findActiveByTenantId(tenantId, endsAt),
                null,
                'and not at that moment',
            );
        });

        test('a successor takes over without erasing the contract it replaces', async (t) => {
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const tenantId = 'tenant-contract-succession';
            const { subscriberId } = await createSubscriber({ legalName: 'Nachfolger KG' });
            const parties = partiesWith(subscriberId, 'Nachfolger KG');
            const handover = new Date('2026-04-01T00:00:00.000Z');
            // Setup, not subject: this test is about which contract is in
            // force, so the line is built once and repriced per contract.
            const lineAt = (priceNet: number, priceGross: number): NewContractLineItemData => ({
                kind: 'plan',
                sourceKey: 'STANDARD',
                sourceVersionId: null,
                titleSnapshot: 'Standard',
                descriptionSnapshot: null,
                quantity: 1,
                unit: null,
                priceNet,
                priceGross,
                billingCycle: 'monthly',
                currency: 'EUR',
                taxRate: 19,
                taxAmount: Math.round((priceGross - priceNet) * 100) / 100,
                minimumTermUntil: null,
                featuresSnapshot: [],
                quotaEffectsSnapshot: {},
                metadata: null,
            });
            const priceAt = (net: number, gross: number) => ({
                currency: 'EUR',
                billingCycle: 'monthly' as const,
                subtotalNet: net,
                discountNet: 0,
                totalNet: net,
                vatRate: 19,
                totalGross: gross,
            });
            const first = await contracts.create({
                tenantId,
                cancellationNoticeDays: 14,
                termsVersion: null,
                agreedAt: AGREED_AT,
                parties,
                effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
                priceSnapshot: priceAt(19.9, 23.68),
                lineItems: [lineAt(19.9, 23.68)],
            });
            // While it is the live agreement, the active lookup finds it.
            assert.equal(
                (
                    await contracts.findActiveByTenantId(
                        tenantId,
                        new Date('2026-03-31T00:00:00.000Z'),
                    )
                )?.id,
                first.id,
            );
            await contracts.terminate(first.id, {
                tenantId: first.tenantId,
                effectiveUntil: handover,
                status: 'superseded',
            });
            const second = await contracts.create({
                tenantId,
                cancellationNoticeDays: 14,
                termsVersion: null,
                agreedAt: AGREED_AT,
                parties,
                effectiveFrom: handover,
                priceSnapshot: priceAt(24.9, 29.63),
                lineItems: [lineAt(24.9, 29.63)],
            });

            assert.equal(
                (await contracts.findActiveByTenantId(tenantId, handover))?.id,
                second.id,
                'the successor takes over at the moment the predecessor ends',
            );
            // And the predecessor is gone from that lookup for good — not
            // merely outside its window. `findActiveByTenantId` answers "which
            // agreement is live", and `superseded` is not a live status, so
            // passing it an earlier `asOf` does not bring the old contract
            // back. That question — what was in force then — is `list`'s, and
            // the next assertions are it.
            assert.equal(
                await contracts.findActiveByTenantId(
                    tenantId,
                    new Date('2026-03-31T00:00:00.000Z'),
                ),
                null,
                'a superseded contract is not live at any asOf',
            );

            const superseded = await contracts.findById(first.id);
            assert.equal(superseded?.status, 'superseded');
            assert.equal(
                superseded?.priceSnapshot.totalNet,
                19.9,
                'the replaced contract keeps the price it was signed at',
            );

            const history = await contracts.list({ tenantId });
            assert.equal(history.length, 2, 'both contracts remain in the history');
            // Each contract carries its own lines, at its own price. Listing
            // two at once is where an adapter that reads the lines in one
            // query can hand them all to whichever contract came first.
            assert.deepEqual(
                history.map((contract) => contract.lineItems.map((item) => item.priceNet)),
                [[24.9], [19.9]],
            );
            assert.deepEqual(
                history.map((contract) => contract.id),
                [second.id, first.id],
                'newest first',
            );
            assert.deepEqual(
                (
                    await contracts.list({ tenantId, asOf: new Date('2026-03-31T00:00:00.000Z') })
                ).map((contract) => contract.id),
                [first.id],
                'asOf narrows the history to what was in force then',
            );
            assert.deepEqual(
                (await contracts.list({ tenantId, status: 'superseded' })).map(
                    (contract) => contract.id,
                ),
                [first.id],
            );
        });

        // -------------------------------------------------------------
        test('a line keeps the currency and the tax it was booked with', async (t) => {
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const tenantId = 'tenant-contract-money-facts';
            const { subscriberId } = await createSubscriber({ legalName: 'Zürich AG' });
            // No issuer named that day: the copy says so, rather than an empty party.
            const parties = { ...partiesWith(subscriberId, 'Zürich AG'), issuer: null };
            const created = await contracts.create({
                tenantId,
                cancellationNoticeDays: 14,
                termsVersion: null,
                agreedAt: AGREED_AT,
                parties,
                effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
                priceSnapshot: {
                    currency: 'CHF',
                    billingCycle: 'monthly',
                    subtotalNet: 100,
                    discountNet: 10,
                    totalNet: 90,
                    vatRate: 8.1,
                    totalGross: 97.29,
                },
                lineItems: [
                    {
                        kind: 'plan',
                        sourceKey: 'STANDARD',
                        sourceVersionId: null,
                        titleSnapshot: 'Standard',
                        descriptionSnapshot: null,
                        quantity: 1,
                        unit: null,
                        priceNet: 100,
                        priceGross: 108.1,
                        billingCycle: 'monthly',
                        // Not the installation this suite's other contracts
                        // run under, and not a whole number of per cent —
                        // a rate stored as an integer, or a currency taken
                        // from a default, passes every other case here.
                        currency: 'CHF',
                        taxRate: 8.1,
                        taxAmount: 8.1,
                        minimumTermUntil: null,
                        featuresSnapshot: [],
                        quotaEffectsSnapshot: {},
                        metadata: null,
                    },
                    {
                        kind: 'discount',
                        sourceKey: 'WELCOME10',
                        sourceVersionId: null,
                        titleSnapshot: 'Welcome discount',
                        descriptionSnapshot: null,
                        quantity: 1,
                        unit: null,
                        priceNet: -10,
                        priceGross: -10.81,
                        billingCycle: 'monthly',
                        currency: 'CHF',
                        taxRate: 8.1,
                        taxAmount: -0.81,
                        minimumTermUntil: null,
                        featuresSnapshot: [],
                        quotaEffectsSnapshot: {},
                        metadata: null,
                    },
                ],
            });

            const read = await contracts.findById(created.id);
            const plan = read?.lineItems.find((item) => item.kind === 'plan');
            const discount = read?.lineItems.find((item) => item.kind === 'discount');
            assert.ok(plan && discount, 'both lines expected');
            assert.equal(plan.currency, 'CHF');
            assert.equal(plan.taxRate, 8.1, 'a fractional rate survives the column');
            assert.equal(plan.taxAmount, 8.1);
            // A discount reduces the tax as well as the price, so the sign has
            // to survive too — a column that only ever saw positive money
            // reads the same either way until one arrives.
            assert.equal(discount.currency, 'CHF');
            assert.equal(discount.taxRate, 8.1);
            assert.equal(discount.taxAmount, -0.81);
            for (const line of [plan, discount]) {
                assert.equal(
                    Math.round((line.priceNet + line.taxAmount) * 100) / 100,
                    line.priceGross,
                    'net plus tax is gross, on every line',
                );
            }
        });

        test('a contract written on a transaction is undone with it, and found by its offer', async (t) => {
            // Concluding an offer writes its contract on the transaction that
            // consumes the offer, and a retry asks for the contract by offer.
            // An adapter that wrote past the transaction would leave a contract
            // for an offer that is still open.
            const { adapter, seed } = harness;
            const contracts = adapter.subscriptionContractRepository;
            if (!contracts || !seed.createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const { subscriberId } = await seed.createSubscriber({ legalName: 'Angebot GmbH' });
            const parties = partiesWith(subscriberId, 'Angebot GmbH');

            await assert.rejects(
                adapter.transactionRunner.run(async (tx) => {
                    await contracts.create(contractFromOffer('offer-rolled-back', parties), tx);
                    throw new Error('the conclusion fails after the contract is written');
                }),
            );
            assert.equal(
                await contracts.findByOriginalOfferId('offer-rolled-back'),
                null,
                'the contract outlived its transaction',
            );

            const kept = await adapter.transactionRunner.run((tx) =>
                contracts.create(contractFromOffer('offer-kept', parties), tx),
            );
            const found = await contracts.findByOriginalOfferId('offer-kept');
            assert.equal(found?.id, kept.id);
            assert.equal(found?.lineItems.length, 1, 'with its lines');
            assert.equal(await contracts.findByOriginalOfferId('offer-nobody-concluded'), null);
        });

        test('a contract is read on the transaction that wrote it, with its lines', async (t) => {
            // Cancelling an invoice reads the contracts its discounts came from
            // on the cancellation's transaction. A read beside it runs on
            // another connection, where nothing the transaction wrote is seen,
            // and an installation whose row policy is set on the transaction's
            // connection sees no tenant there either.
            const { adapter, seed } = harness;
            const contracts = adapter.subscriptionContractRepository;
            if (!contracts || !seed.createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const { subscriberId } = await seed.createSubscriber({ legalName: 'Lesezeit GmbH' });
            const parties = partiesWith(subscriberId, 'Lesezeit GmbH');

            const { written, read } = await adapter.transactionRunner.run(async (tx) => {
                const concluded = await contracts.create(
                    contractFromOffer('offer-read-on-its-transaction', parties),
                    tx,
                );
                return { written: concluded, read: await contracts.findById(concluded.id, tx) };
            });
            assert.equal(read?.id, written.id, 'the read did not see what its transaction wrote');
            assert.equal(read?.lineItems.length, 1, 'with its lines');
        });

        test("a contract is neither superseded nor ended under another tenant's id", async (t) => {
            // The tenant is in the statement as well as the id, so an id that
            // reaches the write by mistake cannot end another tenant's contract
            // — also where no row policy would stop it.
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Grenze GmbH' });
            const parties = partiesWith(subscriberId, 'Grenze GmbH');
            const running = await contracts.create(contractFromOffer('offer-foreign-id', parties));
            const stranger = `${running.tenantId}-stranger`;

            assert.equal(
                await contracts.supersede(running.id, {
                    tenantId: stranger,
                    at: new Date('2026-03-01T00:00:00.000Z'),
                    readEffectiveUntil: null,
                }),
                null,
                "superseded under another tenant's id",
            );
            await assert.rejects(
                contracts.terminate(running.id, {
                    tenantId: stranger,
                    effectiveUntil: new Date('2026-03-01T00:00:00.000Z'),
                    status: 'terminated',
                }),
                refusedAs(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_NOT_FOUND, {
                    contractId: running.id,
                }),
            );
            const unchanged = await contracts.findById(running.id);
            assert.equal(unchanged?.status, running.status);
            assert.equal(unchanged?.effectiveUntil, null, 'still running');
        });

        test('a contract is superseded only while it is as the caller read it', async (t) => {
            // A plan change and an operator's refresh both read the contract in
            // force and write a successor. The condition on the write is what
            // keeps the second of them from superseding it again — and from
            // superseding one whose end a cancellation declared in between.
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Nachfolge GmbH' });
            const parties = partiesWith(subscriberId, 'Nachfolge GmbH');
            const at = new Date('2026-03-01T00:00:00.000Z');
            const running = await contracts.create(contractFromOffer('offer-superseded', parties));

            assert.equal(
                await contracts.supersede(running.id, {
                    tenantId: running.tenantId,
                    at,
                    readEffectiveUntil: new Date('2026-12-31T00:00:00.000Z'),
                }),
                null,
                'superseded against an end it does not have',
            );
            const superseded = await contracts.supersede(running.id, {
                tenantId: running.tenantId,
                at,
                readEffectiveUntil: null,
            });
            assert.equal(superseded?.status, 'superseded');
            assert.equal(superseded?.effectiveUntil?.toISOString(), at.toISOString());
            assert.equal(superseded?.lineItems.length, 1, 'with its lines');
            assert.equal(
                await contracts.supersede(running.id, {
                    tenantId: running.tenantId,
                    at,
                    readEffectiveUntil: null,
                }),
                null,
                'superseded twice',
            );
            assert.equal(
                (await contracts.findById(running.id))?.effectiveUntil?.toISOString(),
                at.toISOString(),
            );

            // A contract whose end a cancellation declared, read by two writers,
            // and superseded by the first at exactly that end: the end the
            // second read is still there, and only the status tells it that
            // the contract has moved on.
            const capped = await contracts.create(contractFromOffer('offer-capped', parties));
            const endsAt = new Date('2026-12-31T00:00:00.000Z');
            await contracts.terminate(capped.id, {
                tenantId: capped.tenantId,
                effectiveUntil: endsAt,
                status: null,
            });
            const first = await contracts.supersede(capped.id, {
                tenantId: capped.tenantId,
                at: endsAt,
                readEffectiveUntil: endsAt,
            });
            assert.equal(first?.status, 'superseded', 'a capped contract read with its end');
            assert.equal(
                await contracts.supersede(capped.id, {
                    tenantId: capped.tenantId,
                    at,
                    readEffectiveUntil: endsAt,
                }),
                null,
                'superseded again by a writer that read the same end',
            );
            assert.equal(
                (await contracts.findById(capped.id))?.effectiveUntil?.toISOString(),
                endsAt.toISOString(),
            );
        });

        test('two writers superseding one contract at once end with one successor', async (t) => {
            const { adapter, seed } = harness;
            const contracts = adapter.subscriptionContractRepository;
            if (!contracts || !seed.createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const { subscriberId } = await seed.createSubscriber({ legalName: 'Wettlauf GmbH' });
            const parties = partiesWith(subscriberId, 'Wettlauf GmbH');
            const running = await contracts.create(contractFromOffer('offer-raced', parties));
            const at = new Date('2026-04-01T00:00:00.000Z');
            const successor = (offerId: string): NewSubscriptionContractData => ({
                ...contractFromOffer(offerId, parties),
                tenantId: running.tenantId,
                effectiveFrom: at,
            });

            const written = await Promise.all(
                ['offer-raced-a', 'offer-raced-b'].map((offerId) =>
                    adapter.transactionRunner.run(async (tx) => {
                        const ended = await contracts.supersede(
                            running.id,
                            { tenantId: running.tenantId, at, readEffectiveUntil: null },
                            tx,
                        );
                        return ended ? contracts.create(successor(offerId), tx) : null;
                    }),
                ),
            );

            assert.equal(written.filter(Boolean).length, 1, 'exactly one successor');
            const inForce = await contracts.list({ tenantId: running.tenantId, asOf: at });
            assert.equal(inForce.length, 1, 'one contract in force');
        });

        test('a supersession written on a transaction is undone with it', async (t) => {
            const { adapter, seed } = harness;
            const contracts = adapter.subscriptionContractRepository;
            if (!contracts || !seed.createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const { subscriberId } = await seed.createSubscriber({ legalName: 'Rückroll GmbH' });
            const running = await contracts.create(
                contractFromOffer(
                    'offer-supersede-rolled-back',
                    partiesWith(subscriberId, 'Rückroll GmbH'),
                ),
            );

            await assert.rejects(
                adapter.transactionRunner.run(async (tx) => {
                    await contracts.supersede(
                        running.id,
                        {
                            tenantId: running.tenantId,
                            at: new Date('2026-05-01T00:00:00.000Z'),
                            readEffectiveUntil: null,
                        },
                        tx,
                    );
                    throw new Error('the successor could not be written');
                }),
            );
            const still = await contracts.findById(running.id);
            assert.equal(still?.status, 'active');
            assert.equal(still?.effectiveUntil, null, 'the supersession outlived its transaction');
        });

        test('a successor that takes over a copy the migration made stays marked as one', async (t) => {
            // A successor may keep the parties of the contract it replaces. Where
            // those were copied by the migration rather than agreed, the mark
            // goes with them, or the copy passes for what was agreed one
            // contract later.
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Kopie GmbH' });
            const parties = partiesWith(subscriberId, 'Kopie GmbH');

            const marked = await contracts.create({
                ...contractFromOffer('offer-parties-migrated', parties),
                partiesMigrated: true,
            });
            const agreed = await contracts.create(
                contractFromOffer('offer-parties-agreed', parties),
            );

            assert.equal(marked.partiesMigrated, true);
            assert.equal((await contracts.findById(marked.id))?.partiesMigrated, true);
            assert.equal(agreed.partiesMigrated, false);
        });

        test("a subscriber's contracts are listed whichever tenant each was for, and none of another's", async (t) => {
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Wiederkehr GmbH' });
            const other = await createSubscriber({ legalName: 'Andere GmbH' });
            const first = await contracts.create(
                contractFromOffer(
                    'offer-subscriber-first',
                    partiesWith(subscriberId, 'Wiederkehr GmbH'),
                ),
            );
            const second = await contracts.create(
                contractFromOffer(
                    'offer-subscriber-second',
                    partiesWith(subscriberId, 'Wiederkehr GmbH'),
                ),
            );
            await contracts.create(
                contractFromOffer(
                    'offer-subscriber-other',
                    partiesWith(other.subscriberId, 'Andere GmbH'),
                ),
            );

            const listed = await contracts.list({ subscriberId });

            assert.deepEqual(listed.map(({ id }) => id).sort(), [first.id, second.id].sort());
            assert.notEqual(first.tenantId, second.tenantId, 'the premise: two tenants');
            assert.deepEqual(
                await contracts.list({ subscriberId: 'subscriber-nobody-created' }),
                [],
            );
        });

        // -------------------------------------------------------------
        // Subscribers — the party a contract is concluded with
        // -------------------------------------------------------------

        test('a subscriber is created live for its tenant, and numbered by the database', async (t) => {
            const subscribers = harness.adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            const first = await subscribers.createForTenant({
                ...subscriberFor('tenant-subscriber-first', 'Erste Autohaus GmbH'),
                vatId: 'DE123456789',
                addressLine1: 'Hauptstraße 1',
                postalCode: '10115',
                city: 'Berlin',
                country: 'DE',
                invoiceEmail: 'rechnung@erste.example',
                customerNumberPrefix: 'K-',
            });
            const second = await subscribers.createForTenant(
                subscriberFor('tenant-subscriber-second', 'Zweiter Verein e.V.'),
            );
            assert.ok(first && second, 'both tenants had no subscriber');

            // The number is the database's, counted on; the prefix is the one
            // each was created with, and a later one renames nobody.
            const numberOf = (customerNumber: string) => Number(customerNumber.replace('K-', ''));
            assert.ok(first.customerNumber.startsWith('K-'), first.customerNumber);
            assert.equal(numberOf(second.customerNumber), numberOf(first.customerNumber) + 1);
            assert.ok(numberOf(first.customerNumber) >= 10001, first.customerNumber);

            const found = await subscribers.findByTenantId('tenant-subscriber-first');
            assert.deepEqual(
                found && {
                    id: found.id,
                    customerNumber: found.customerNumber,
                    tenantId: found.tenantId,
                    legalName: found.legalName,
                    vatId: found.vatId,
                    taxNumber: found.taxNumber,
                    addressLine1: found.addressLine1,
                    addressLine2: found.addressLine2,
                    postalCode: found.postalCode,
                    city: found.city,
                    country: found.country,
                    invoiceEmail: found.invoiceEmail,
                    migrated: found.migrated,
                },
                {
                    id: first.id,
                    customerNumber: first.customerNumber,
                    tenantId: 'tenant-subscriber-first',
                    legalName: 'Erste Autohaus GmbH',
                    vatId: 'DE123456789',
                    // The nullable half, so an adapter writing '' is caught too.
                    taxNumber: null,
                    addressLine1: 'Hauptstraße 1',
                    addressLine2: null,
                    postalCode: '10115',
                    city: 'Berlin',
                    country: 'DE',
                    invoiceEmail: 'rechnung@erste.example',
                    migrated: false,
                },
            );
            assert.equal(
                (await subscribers.findById(second.id))?.tenantId,
                'tenant-subscriber-second',
            );
            assert.equal(await subscribers.findByTenantId('tenant-without-subscriber'), null);
            assert.equal(await subscribers.findById('subscriber-nobody-created'), null);
        });

        // -------------------------------------------------------------
        // Finding a subscriber — whether its tenant lives or not (SC-ADM-036)
        // -------------------------------------------------------------

        /** Four subscribers to search among, the latest created last, and how to search them. */
        async function fourToSearch(t: TestContext) {
            const subscribers = harness.adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return null;
            }
            const created = async (tenantId: string, legalName: string, details = {}) => {
                const record = await subscribers.createForTenant({
                    ...subscriberFor(tenantId, legalName),
                    ...details,
                });
                assert.ok(record, `${tenantId} had no subscriber`);
                return record;
            };
            const muster = await created('tenant-search-muster', 'Muster GmbH', {
                customerNumberPrefix: 'AHP-',
            });
            const holz = await created('tenant-search-holz', '100% Holz_Bau KG', {
                customerNumberPrefix: 'AHP-',
            });
            const baeckerei = await created('tenant-search-vat', 'Bäckerei Korn', {
                vatId: 'DE123456789',
                customerNumberPrefix: 'K-',
            });
            const andere = await created('tenant-search-other', 'Andere AG', {
                vatId: 'IT12345678901',
            });
            const ids = async (query: string, extra: Partial<SubscriberSearch> = {}) =>
                (
                    await subscribers.search({
                        terms: subscriberSearchTermsOf(query),
                        withoutLiveTenant: false,
                        limit: 50,
                        ...extra,
                    })
                ).subscribers.map((subscriber) => subscriber.id);
            const numberOf = (customerNumber: string, prefix: string) =>
                customerNumber.slice(prefix.length);
            return { subscribers, muster, holz, baeckerei, andere, ids, numberOf };
        }

        test('a subscriber is found by its legal name in any case, every character taken literally', async (t) => {
            const four = await fourToSearch(t);
            if (!four) return;
            const { muster, holz, ids } = four;

            assert.deepEqual(await ids('MUSTER'), [muster.id]);
            assert.deepEqual(await ids('ster gm'), [muster.id]);
            // `%` and `_` are wildcards to LIKE; here they are what a name holds.
            assert.deepEqual(await ids('%'), [holz.id]);
            assert.deepEqual(await ids('Holz_Bau'), [holz.id]);
            assert.deepEqual(await ids('Holz%Bau'), []);
            assert.deepEqual(await ids('Holz\\Bau'), []);
        });

        test('a subscriber is found by its customer number, behind the prefix named or any', async (t) => {
            const four = await fourToSearch(t);
            if (!four) return;
            const { muster, baeckerei, ids, numberOf } = four;
            const number = numberOf(muster.customerNumber, 'AHP-');

            assert.deepEqual(await ids(`AHP-${number}`), [muster.id]);
            assert.deepEqual(await ids(`ahp-${number}`), [muster.id], 'the prefix in any case');
            assert.deepEqual(await ids(number), [muster.id], 'behind any prefix');
            assert.deepEqual(await ids(`K-${number}`), [], 'behind another prefix');
            // `_` is a wildcard to LIKE; a prefix holding one names no other prefix.
            assert.deepEqual(await ids(`A_P-${number}`), []);
            assert.deepEqual(await ids(numberOf(baeckerei.customerNumber, 'K-')), [baeckerei.id]);
            // The column counts to 2³¹−1. Up to there a number is asked for; past it,
            // none is, and the store is never handed a value it cannot hold.
            assert.deepEqual(await ids('AHP-2147483647'), []);
            assert.deepEqual(await ids('2147483648'), []);
        });

        test('a subscriber is found by its VAT number as it is kept, however it is typed', async (t) => {
            const four = await fourToSearch(t);
            if (!four) return;

            assert.deepEqual(await four.ids(' de 123.456-789 '), [four.baeckerei.id]);
            assert.deepEqual(await four.ids('DE12345678'), []);
            // Eleven digits after the country, more than a customer number can be —
            // typed in one piece, they would otherwise be asked for as one.
            assert.deepEqual(await four.ids('IT12345678901'), [four.andere.id]);
            assert.deepEqual(await four.ids('IT 123 456 789 01'), [four.andere.id]);
        });

        test('every subscriber, the latest customer number first, a page at a time', async (t) => {
            const four = await fourToSearch(t);
            if (!four) return;
            const { subscribers, muster, holz, baeckerei, andere, ids } = four;
            const latestFirst = [andere.id, baeckerei.id, holz.id, muster.id];

            assert.deepEqual(await ids(''), latestFirst);
            const first = await subscribers.search({
                terms: null,
                withoutLiveTenant: false,
                limit: 2,
            });
            assert.deepEqual(
                [first.subscribers.map(({ id }) => id), first.hasMore],
                [latestFirst.slice(0, 2), true],
            );
            const second = await subscribers.search({
                terms: null,
                withoutLiveTenant: false,
                limit: 2,
                after: first.subscribers[1].id,
            });
            assert.deepEqual(
                [second.subscribers.map(({ id }) => id), second.hasMore],
                [latestFirst.slice(2), false],
                'a page that ends with the last one says no other follows',
            );
            assert.deepEqual(
                await ids('', { after: 'subscriber-nobody-created' }),
                latestFirst,
                'a page after a subscriber nobody keeps continues after nothing',
            );
            assert.deepEqual(
                (
                    await subscribers.search({ terms: null, withoutLiveTenant: false, limit: 50 })
                ).subscribers.map(({ tenantId }) => tenantId),
                [
                    'tenant-search-other',
                    'tenant-search-vat',
                    'tenant-search-holz',
                    'tenant-search-muster',
                ],
                'each with the tenant it is live for',
            );
        });

        test('a subscriber whose tenant link is closed is found among those without a live tenant, and only there', async (t) => {
            const four = await fourToSearch(t);
            if (!four) return;
            const closeTenantLink = harness.seed.closeTenantLink?.bind(harness.seed);
            if (!closeTenantLink) {
                missing(t, 'closedTenantLinkSeed');
                return;
            }
            const { subscribers, andere, ids } = four;
            await closeTenantLink(andere.id, new Date('2026-06-30T10:00:00.000Z'));

            assert.deepEqual(await ids('', { withoutLiveTenant: true }), [andere.id]);
            assert.deepEqual(await ids('Andere', { withoutLiveTenant: true }), [andere.id]);
            assert.deepEqual(await ids('Muster', { withoutLiveTenant: true }), []);
            const [found] = (
                await subscribers.search({
                    terms: subscriberSearchTermsOf('Andere'),
                    withoutLiveTenant: false,
                    limit: 50,
                })
            ).subscribers;
            assert.equal(found?.tenantId, null, 'found without a tenant it is live for');
        });

        test('a subscriber names every tenant it was linked to, the live one first', async (t) => {
            const four = await fourToSearch(t);
            if (!four) return;
            const { subscribers, muster, andere } = four;

            const [live] = await subscribers.listTenantLinks(muster.id);
            assert.deepEqual(live && { tenantId: live.tenantId, unlinkedAt: live.unlinkedAt }, {
                tenantId: 'tenant-search-muster',
                unlinkedAt: null,
            });
            assert.ok(live?.linkedAt instanceof Date, 'when it was linked');
            assert.deepEqual(await subscribers.listTenantLinks('subscriber-nobody-created'), []);

            const closeTenantLink = harness.seed.closeTenantLink?.bind(harness.seed);
            if (!closeTenantLink) {
                missing(t, 'closedTenantLinkSeed');
                return;
            }
            const closedAt = new Date('2026-06-30T10:00:00.000Z');
            await closeTenantLink(andere.id, closedAt);
            const links = await subscribers.listTenantLinks(andere.id);
            assert.deepEqual(
                links.map(({ tenantId, unlinkedAt }) => [
                    tenantId,
                    unlinkedAt?.toISOString() ?? null,
                ]),
                [['tenant-search-other', closedAt.toISOString()]],
            );
        });

        // @requirement SC-PRIV-027
        test("a tenant's link is closed once, at its subscriber only, in the transaction it is closed in", async (t) => {
            const four = await fourToSearch(t);
            if (!four) return;
            const { adapter } = harness;
            const { subscribers, andere, muster, ids } = four;
            const unlinkedAt = new Date('2026-12-01T09:00:00.000Z');
            if (adapter.capabilities.transactions) {
                await assert.rejects(
                    adapter.transactionRunner.run(async (tx) => {
                        assert.equal(
                            await subscribers.unlinkTenant('tenant-search-other', unlinkedAt, tx),
                            true,
                        );
                        throw new Error('the transaction fails after the write');
                    }),
                    /the transaction fails after the write/,
                );
                assert.equal(
                    (await subscribers.findByTenantId('tenant-search-other'))?.id,
                    andere.id,
                    'a link closed in a transaction that failed stays open',
                );
            }

            assert.equal(await subscribers.unlinkTenant('tenant-search-other', unlinkedAt), true);
            assert.equal(
                await subscribers.unlinkTenant('tenant-search-other', new Date()),
                false,
                'a link closed already is closed again',
            );
            assert.equal(await subscribers.unlinkTenant('tenant-nobody-linked', unlinkedAt), false);

            assert.equal(await subscribers.findByTenantId('tenant-search-other'), null);
            assert.equal((await subscribers.findById(andere.id))?.tenantId, null);
            assert.deepEqual(
                (await subscribers.listTenantLinks(andere.id)).map((link) => [
                    link.tenantId,
                    link.unlinkedAt?.toISOString() ?? null,
                ]),
                [['tenant-search-other', unlinkedAt.toISOString()]],
            );
            assert.deepEqual(await ids('', { withoutLiveTenant: true }), [andere.id]);
            assert.equal(
                (await subscribers.findByTenantId('tenant-search-muster'))?.id,
                muster.id,
                "another tenant's link stays open",
            );
        });

        test('a tenant has one live subscriber: a second is refused, and the transaction survives it', async (t) => {
            const { adapter } = harness;
            const subscribers = adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const first = await subscribers.createForTenant(
                subscriberFor('tenant-one-subscriber', 'Einzig GmbH'),
            );

            const afterRefusal = await adapter.transactionRunner.run(async (tx) => {
                const refused = await subscribers.createForTenant(
                    subscriberFor('tenant-one-subscriber', 'Doppelt GmbH'),
                    tx,
                );
                assert.equal(refused, null, 'a second live subscriber was created');
                // A refusal that aborted the transaction would fail this write.
                return subscribers.createForTenant(
                    subscriberFor('tenant-after-refusal', 'Danach GmbH'),
                    tx,
                );
            });

            assert.equal(
                (await subscribers.findByTenantId('tenant-one-subscriber'))?.id,
                first?.id,
            );
            assert.equal(
                (await subscribers.findByTenantId('tenant-after-refusal'))?.id,
                afterRefusal?.id,
                'the transaction did not survive the refusal',
            );
        });

        test('creating a subscriber for one tenant twice at once ends with one', async (t) => {
            const subscribers = harness.adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            const results = await Promise.all([
                subscribers.createForTenant(subscriberFor('tenant-at-once', 'Gleichzeitig A')),
                subscribers.createForTenant(subscriberFor('tenant-at-once', 'Gleichzeitig B')),
            ]);
            const created = results.filter((result) => result !== null);
            assert.equal(created.length, 1, `${created.length} subscribers were created`);
            assert.equal((await subscribers.findByTenantId('tenant-at-once'))?.id, created[0]!.id);
        });

        test('a subscriber written on a transaction is undone with it', async (t) => {
            const { adapter } = harness;
            const subscribers = adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            await assert.rejects(
                adapter.transactionRunner.run(async (tx) => {
                    await subscribers.createForTenant(
                        subscriberFor('tenant-rolled-back', 'Zurückgerollt GmbH'),
                        tx,
                    );
                    throw new Error('the tenant is not created after all');
                }),
            );
            assert.equal(await subscribers.findByTenantId('tenant-rolled-back'), null);
            // And the tenant is free for the attempt that goes through.
            assert.ok(
                await subscribers.createForTenant(
                    subscriberFor('tenant-rolled-back', 'Zurückgerollt GmbH'),
                ),
            );
        });

        test('a contact change writes what it names and keeps the rest', async (t) => {
            const subscribers = harness.adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            const created = await subscribers.createForTenant({
                ...subscriberFor('tenant-contact', 'Kontakt GmbH'),
                addressLine2: 'Hinterhaus',
                city: 'Hamburg',
            });
            assert.ok(created);

            const changed = await subscribers.updateContact(
                created.id,
                {
                    city: 'Bremen',
                    addressLine2: null,
                    invoiceEmail: 'buchhaltung@kontakt.example',
                },
                TENANT_USER,
            );

            assert.deepEqual(
                changed && [
                    changed.city,
                    changed.addressLine2,
                    changed.invoiceEmail,
                    changed.legalName,
                    changed.tenantId,
                ],
                ['Bremen', null, 'buchhaltung@kontakt.example', 'Kontakt GmbH', 'tenant-contact'],
            );
            assert.equal((await subscribers.findById(created.id))?.city, 'Bremen');
            assert.equal(
                await subscribers.updateContact(
                    'subscriber-nobody-created',
                    { city: 'Kiel' },
                    TENANT_USER,
                ),
                null,
            );
        });

        test('a correction records the values it replaced, and nothing when nothing moves', async (t) => {
            const subscribers = harness.adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            const created = await subscribers.createForTenant(
                subscriberFor('tenant-correction', 'Mueller GmbH'),
            );
            assert.ok(created);

            const umlaut = await timed(() =>
                subscribers.correctIdentity(created.id, {
                    corrected: { legalName: 'Müller GmbH', vatId: 'DE123456789', taxNumber: null },
                    reason: 'Umlaut lost when the registration was typed',
                    correctedBy: 'operator:anna',
                }),
            );
            const first = umlaut.result;
            // `taxNumber` was already null, so it moved nothing and is not recorded.
            assert.deepEqual(
                first?.correction && {
                    previous: first.correction.previous,
                    corrected: first.correction.corrected,
                    reason: first.correction.reason,
                    correctedBy: first.correction.correctedBy,
                },
                {
                    previous: { legalName: 'Mueller GmbH', vatId: null },
                    corrected: { legalName: 'Müller GmbH', vatId: 'DE123456789' },
                    reason: 'Umlaut lost when the registration was typed',
                    correctedBy: 'operator:anna',
                },
            );
            assert.ok(
                first?.correction && inWindow(first.correction.correctedAt, umlaut),
                'the correction is not dated by the write that made it',
            );
            assert.equal(first?.subscriber.legalName, 'Müller GmbH');
            assert.equal((await subscribers.findById(created.id))?.vatId, 'DE123456789');

            const unchanged = await subscribers.correctIdentity(created.id, {
                corrected: { legalName: 'Müller GmbH' },
                reason: 'Clicked twice',
                correctedBy: 'operator:anna',
            });
            assert.equal(
                unchanged?.correction,
                null,
                'a correction that moved nothing was recorded',
            );

            await subscribers.correctIdentity(created.id, {
                corrected: { vatId: 'DE999999999' },
                reason: 'Wrong VAT id on the first correction',
                correctedBy: 'operator:ben',
            });
            const listed = await subscribers.listCorrections(created.id);
            assert.deepEqual(
                listed.map((correction) => correction.reason),
                [
                    'Wrong VAT id on the first correction',
                    'Umlaut lost when the registration was typed',
                ],
                'corrections come back the latest written first, and only the two that moved something',
            );
            assert.equal(
                await subscribers.correctIdentity('subscriber-nobody-created', {
                    corrected: { legalName: 'Niemand' },
                    reason: 'none',
                    correctedBy: 'operator:anna',
                }),
                null,
            );
        });

        test('two corrections at once each record the value the other left behind', async (t) => {
            const { adapter } = harness;
            const subscribers = adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            if (!adapter.capabilities.transactions || !adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no transactions or no row locks');
                return;
            }
            const created = await subscribers.createForTenant(
                subscriberFor('tenant-corrected-twice', 'Original GmbH'),
            );
            assert.ok(created);
            // Each correction holds its transaction open a moment after writing,
            // so the other one arrives while it is uncommitted. Without a lock the
            // second reads 'Original GmbH' and records that as what it replaced.
            const correctTo = (legalName: string) =>
                adapter.transactionRunner.run(async (tx) => {
                    await subscribers.correctIdentity(
                        created.id,
                        {
                            corrected: { legalName },
                            reason: `to ${legalName}`,
                            correctedBy: 'operator:anna',
                        },
                        tx,
                    );
                    await sleep(LOCK_HOLD_MS);
                });
            await Promise.all([
                correctTo('Erste Korrektur GmbH'),
                correctTo('Zweite Korrektur GmbH'),
            ]);

            const listed = await subscribers.listCorrections(created.id);
            assert.equal(listed.length, 2, JSON.stringify(listed));
            // Listed the latest written first: the earlier write replaced the
            // original, the later one what the earlier one wrote.
            assert.equal(listed[1]!.previous.legalName, 'Original GmbH', JSON.stringify(listed));
            assert.equal(
                listed[0]!.previous.legalName,
                listed[1]!.corrected.legalName,
                `a correction recorded a value it did not replace: ${JSON.stringify(listed)}`,
            );
            assert.equal(
                (await subscribers.findById(created.id))?.legalName,
                listed[0]!.corrected.legalName,
            );
            assert.ok(
                listed[0]!.correctedAt.getTime() >= listed[1]!.correctedAt.getTime(),
                'the later write is dated before the earlier one',
            );
        });

        test('a correction is read on the transaction that wrote it', async (t) => {
            // Cancelling an invoice reads the corrections of its subscriber on
            // the cancellation's transaction; a read beside it runs on another
            // connection, where nothing the transaction wrote is seen.
            const { adapter } = harness;
            const subscribers = adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const created = await subscribers.createForTenant(
                subscriberFor('tenant-correction-read-on-its-transaction', 'Vorher GmbH'),
            );
            assert.ok(created);

            const read = await adapter.transactionRunner.run(async (tx) => {
                await subscribers.correctIdentity(
                    created.id,
                    {
                        corrected: { legalName: 'Nachher GmbH' },
                        reason: 'read on its transaction',
                        correctedBy: 'operator:anna',
                    },
                    tx,
                );
                return subscribers.listCorrections(created.id, tx);
            });
            assert.deepEqual(
                read.map((correction) => [correction.previous.legalName, correction.reason]),
                [['Vorher GmbH', 'read on its transaction']],
                'the read did not see what its transaction wrote',
            );
        });

        test("a contract keeps its subscriber's copy after the subscriber is corrected", async (t) => {
            const { adapter } = harness;
            const subscribers = adapter.subscriberRepository;
            const contracts = adapter.subscriptionContractRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            if (!contracts || !harness.seed.createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const subscriber = await subscribers.createForTenant(
                subscriberFor('tenant-copy-kept', 'Vorher GmbH'),
            );
            assert.ok(subscriber);
            const parties = partiesWith(subscriber.id, 'Vorher GmbH');
            const contract = await contracts.create({
                ...contractFromOffer('offer-copy-kept', parties),
                tenantId: 'tenant-copy-kept',
            });

            await subscribers.correctIdentity(subscriber.id, {
                corrected: { legalName: 'Nachher GmbH' },
                reason: 'Change of name of the same company',
                correctedBy: 'operator:anna',
            });

            const readBack = await contracts.findById(contract.id);
            assert.equal(readBack?.subscriberId, subscriber.id);
            assert.equal(
                readBack?.subscriber.legalName,
                'Vorher GmbH',
                'the contract followed a correction of the live record',
            );
        });

        // -------------------------------------------------------------
        // The subscriber's tax origin, and the treatment a contract records
        // -------------------------------------------------------------

        test('whether a subscriber is a business is kept as stated, and unknown until it is', async (t) => {
            const subscribers = harness.adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            const business = await subscribers.createForTenant({
                ...subscriberFor('tenant-business', 'Zürich Software GmbH'),
                country: 'CH',
                business: true,
            });
            const consumer = await subscribers.createForTenant({
                ...subscriberFor('tenant-consumer', 'Erika Mustermann'),
                business: false,
            });
            const notStated = await subscribers.createForTenant(
                subscriberFor('tenant-business-not-stated', 'Undecided GmbH'),
            );
            assert.ok(business && consumer && notStated);

            // Read back rather than taken from the create, which could hand back
            // what it was given; and `false` apart from `null`, so an adapter
            // writing one for the other is caught.
            const readBack = await Promise.all(
                [business, consumer, notStated].map(
                    async (created) => (await subscribers.findById(created.id))?.business,
                ),
            );
            assert.deepEqual(readBack, [true, false, null]);
            assert.equal((await subscribers.findByTenantId('tenant-business'))?.business, true);
        });

        test('a change of the tax origin is recorded with who made it and when, whichever way it arrives', async (t) => {
            const subscribers = harness.adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            const created = await subscribers.createForTenant({
                ...subscriberFor('tenant-tax-origin', 'Wien Handel GmbH'),
                country: 'DE',
                city: 'München',
            });
            assert.ok(created);

            // A contact change that leaves the country records nothing.
            await subscribers.updateContact(created.id, { city: 'Passau' }, TENANT_USER);
            assert.deepEqual(await subscribers.listTaxOriginChanges(created.id), []);

            const moved = await timed(() =>
                subscribers.updateContact(created.id, { country: 'AT', city: 'Wien' }, TENANT_USER),
            );
            // The billing details saved again as they are, as a form sends them
            // whole: the country is named, and moves nothing.
            await subscribers.updateContact(
                created.id,
                { country: 'AT', city: 'Wien' },
                TENANT_USER,
            );
            const corrected = await timed(() =>
                subscribers.correctIdentity(created.id, {
                    corrected: { vatId: 'ATU12345678' },
                    reason: 'VAT id handed in after sign-up',
                    correctedBy: 'operator:anna',
                }),
            );
            // A correction of the name alone leaves the tax origin as it is.
            await subscribers.correctIdentity(created.id, {
                corrected: { legalName: 'Wien Handel GesmbH' },
                reason: 'Legal form spelt as registered',
                correctedBy: 'operator:anna',
            });
            const stated = await timed(() =>
                subscribers.changeBusinessStatus(created.id, {
                    business: true,
                    changedBy: 'operator:ben',
                    reason: 'Trade register extract handed in',
                }),
            );
            assert.equal(stated.result?.subscriber.business, true);
            assert.equal((await subscribers.findById(created.id))?.business, true);
            assert.deepEqual(
                stated.result?.change && [
                    stated.result.change.previous,
                    stated.result.change.changed,
                ],
                [{ business: null }, { business: true }],
            );

            const again = await subscribers.changeBusinessStatus(created.id, {
                business: true,
                changedBy: 'operator:ben',
                reason: 'Trade register extract handed in again',
            });
            assert.equal(again?.change, null, 'a business status that did not move was recorded');
            assert.equal(again?.subscriber.business, true);

            const listed = await subscribers.listTaxOriginChanges(created.id);
            assert.deepEqual(
                listed.map((change) => ({
                    subscriberId: change.subscriberId,
                    previous: change.previous,
                    changed: change.changed,
                    changedBy: change.changedBy,
                    reason: change.reason,
                })),
                [
                    {
                        subscriberId: created.id,
                        previous: { business: null },
                        changed: { business: true },
                        changedBy: 'operator:ben',
                        reason: 'Trade register extract handed in',
                    },
                    {
                        subscriberId: created.id,
                        previous: { vatId: null },
                        changed: { vatId: 'ATU12345678' },
                        changedBy: 'operator:anna',
                        reason: 'VAT id handed in after sign-up',
                    },
                    {
                        subscriberId: created.id,
                        previous: { country: 'DE' },
                        changed: { country: 'AT' },
                        changedBy: TENANT_USER,
                        reason: null,
                    },
                ],
                'the changes come back the latest written first, only the three that moved the tax origin, each with why where its write said why',
            );
            // Each dated while its own write ran, so the dates read in the order
            // the changes were written.
            const windows = [stated, corrected, moved];
            listed.forEach((change, index) => {
                assert.ok(
                    inWindow(change.changedAt, windows[index]!),
                    `change ${index} is dated ${change.changedAt.toISOString()}, outside its write`,
                );
            });
            // One write, one date: the correction and the change it made.
            assert.equal(
                corrected.result?.correction?.correctedAt.getTime(),
                listed[1]!.changedAt.getTime(),
                'a correction and the change of the tax origin it made are dated apart',
            );
            assert.equal(
                await subscribers.changeBusinessStatus('subscriber-nobody-created', {
                    business: true,
                    changedBy: 'operator:ben',
                    reason: 'Nobody to change',
                }),
                null,
            );
            assert.deepEqual(
                await subscribers.listTaxOriginChanges('subscriber-nobody-created'),
                [],
            );
        });

        test('every VAT id check is kept as answered, and the one that counts is the latest of the number held', async (t) => {
            const subscribers = harness.adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            const created = await subscribers.createForTenant({
                ...subscriberFor('tenant-vat-check', 'Prüf GmbH'),
                country: 'AT',
                vatId: 'ATU12345678',
            });
            assert.ok(created);
            assert.equal(
                await subscribers.findCurrentVatIdCheck(created.id),
                null,
                'a number nobody checked reads as checked',
            );
            const checkOf = (vatId: string, day: string, valid: boolean): VatIdCheck => ({
                vatId,
                checkedAt: new Date(`${day}T08:30:00.000Z`),
                valid,
                service: 'VIES',
                confirmation: { requestIdentifier: `WAPI-${vatId}-${day}`, name: 'PRÜF GMBH' },
            });
            const summary = (check: VatIdCheck | null | undefined) =>
                check && [check.vatId, check.checkedAt.toISOString().slice(0, 10), check.valid];

            const first = await subscribers.recordVatIdCheck(
                created.id,
                checkOf('ATU12345678', '2026-10-01', true),
            );
            assert.deepEqual(
                first && {
                    subscriberId: first.recorded.subscriberId,
                    vatId: first.recorded.vatId,
                    checkedAt: first.recorded.checkedAt.getTime(),
                    valid: first.recorded.valid,
                    service: first.recorded.service,
                    confirmation: first.recorded.confirmation,
                },
                {
                    subscriberId: created.id,
                    vatId: 'ATU12345678',
                    checkedAt: new Date('2026-10-01T08:30:00.000Z').getTime(),
                    valid: true,
                    service: 'VIES',
                    confirmation: {
                        requestIdentifier: 'WAPI-ATU12345678-2026-10-01',
                        name: 'PRÜF GMBH',
                    },
                },
            );
            assert.equal(first?.current?.id, first?.recorded.id);
            assert.equal(
                (await subscribers.findCurrentVatIdCheck(created.id))?.id,
                first?.recorded.id,
            );

            // A check of another number is recorded, and counts for nothing.
            const stray = await subscribers.recordVatIdCheck(
                created.id,
                checkOf('ATU99999999', '2026-10-02', false),
            );
            assert.equal(stray?.current?.id, first?.recorded.id);

            // A check that completed later counts from now on, whatever it found …
            const revoked = await subscribers.recordVatIdCheck(
                created.id,
                checkOf('ATU12345678', '2026-11-01', false),
            );
            assert.equal(revoked?.current?.id, revoked?.recorded.id);
            // … and one that completed earlier but is written later does not
            // replace it: an older "valid" never overrides a newer "invalid".
            const older = await subscribers.recordVatIdCheck(
                created.id,
                checkOf('ATU12345678', '2026-10-15', true),
            );
            assert.equal(older?.current?.id, revoked?.recorded.id);
            assert.deepEqual(summary(await subscribers.findCurrentVatIdCheck(created.id)), [
                'ATU12345678',
                '2026-11-01',
                false,
            ]);

            // Once the number is corrected, no check counts for the new one, and
            // a check of the old one that finishes after the correction counts
            // for nothing either.
            await subscribers.correctIdentity(created.id, {
                corrected: { vatId: 'ATU87654321' },
                reason: 'Digits swapped when the number was typed',
                correctedBy: 'operator:anna',
            });
            assert.equal(await subscribers.findCurrentVatIdCheck(created.id), null);
            const late = await subscribers.recordVatIdCheck(
                created.id,
                checkOf('ATU12345678', '2026-12-01', true),
            );
            assert.equal(late?.current, null);
            // Corrected back to the number checked before, no earlier check
            // counts again: the number may have been revoked in between.
            await subscribers.correctIdentity(created.id, {
                corrected: { vatId: 'ATU12345678' },
                reason: 'The first number was right after all',
                correctedBy: 'operator:anna',
            });
            assert.equal(await subscribers.findCurrentVatIdCheck(created.id), null);

            // And none of it is lost: every check is still there as answered.
            const kept = await subscribers.listVatIdChecks(created.id);
            assert.deepEqual(kept.map(summary), [
                ['ATU12345678', '2026-12-01', true],
                ['ATU12345678', '2026-11-01', false],
                ['ATU12345678', '2026-10-15', true],
                ['ATU99999999', '2026-10-02', false],
                ['ATU12345678', '2026-10-01', true],
            ]);
            assert.deepEqual(kept.at(-1)?.confirmation, {
                requestIdentifier: 'WAPI-ATU12345678-2026-10-01',
                name: 'PRÜF GMBH',
            });

            // A check of the number completed before the correction back, and
            // written only after it, counts for nothing: the subscriber did not
            // hold the number when it was checked. One completed since counts.
            const stale = await subscribers.recordVatIdCheck(
                created.id,
                checkOf('ATU12345678', '2026-10-03', true),
            );
            assert.equal(stale?.current, null, 'a check from before the correction back counts');
            const fresh = await subscribers.recordVatIdCheck(created.id, {
                ...checkOf('ATU12345678', '2026-10-03', true),
                checkedAt: new Date(),
            });
            assert.equal(fresh?.current?.id, fresh?.recorded.id);

            assert.equal(
                await subscribers.recordVatIdCheck(
                    'subscriber-nobody-created',
                    checkOf('ATU12345678', '2026-10-01', true),
                ),
                null,
            );
            assert.equal(
                await subscribers.findCurrentVatIdCheck('subscriber-nobody-created'),
                null,
            );
            assert.deepEqual(await subscribers.listVatIdChecks('subscriber-nobody-created'), []);
        });

        test('two checks of one number recorded at once leave the later-dated one counting', async (t) => {
            const { adapter } = harness;
            const subscribers = adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            if (!adapter.capabilities.transactions || !adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no transactions or no row locks');
                return;
            }
            const created = await subscribers.createForTenant({
                ...subscriberFor('tenant-checked-twice', 'Doppelt GmbH'),
                vatId: 'ATU12345678',
            });
            assert.ok(created);
            // The later-dated check starts first and holds its transaction open,
            // so the earlier-dated one is written after it. Without the lock both
            // read "no check counts" and the one written last would count.
            const recordAt = (day: string, valid: boolean) =>
                adapter.transactionRunner.run(async (tx) => {
                    await subscribers.recordVatIdCheck(
                        created.id,
                        {
                            vatId: 'ATU12345678',
                            checkedAt: new Date(`${day}T08:30:00.000Z`),
                            valid,
                            service: 'VIES',
                            confirmation: {},
                        },
                        tx,
                    );
                    await sleep(LOCK_HOLD_MS);
                });
            await Promise.all([
                recordAt('2026-11-01', false),
                sleep(LOCK_HOLD_MS / 3).then(() => recordAt('2026-10-01', true)),
            ]);

            const counting = await subscribers.findCurrentVatIdCheck(created.id);
            assert.equal(counting?.checkedAt.toISOString(), '2026-11-01T08:30:00.000Z');
            assert.equal((await subscribers.listVatIdChecks(created.id)).length, 2);
        });

        test('two changes of the country at once each record the value the other left behind', async (t) => {
            const { adapter } = harness;
            const subscribers = adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            if (!adapter.capabilities.transactions || !adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no transactions or no row locks');
                return;
            }
            const created = await subscribers.createForTenant({
                ...subscriberFor('tenant-moved-twice', 'Umzug GmbH'),
                country: 'DE',
            });
            assert.ok(created);
            // As with two corrections: each holds its transaction open after
            // writing, so the other arrives while it is uncommitted. Without a
            // lock both read 'DE' and record it as what they replaced.
            const moveTo = (country: string) =>
                adapter.transactionRunner.run(async (tx) => {
                    await subscribers.updateContact(created.id, { country }, TENANT_USER, tx);
                    await sleep(LOCK_HOLD_MS);
                });
            await Promise.all([moveTo('AT'), moveTo('CH')]);

            const listed = await subscribers.listTaxOriginChanges(created.id);
            assert.equal(listed.length, 2, JSON.stringify(listed));
            // Listed the latest written first: the earlier write replaced 'DE',
            // the later one what the earlier one wrote.
            assert.equal(listed[1]!.previous.country, 'DE', JSON.stringify(listed));
            assert.equal(
                listed[0]!.previous.country,
                listed[1]!.changed.country,
                `a change recorded a country it did not replace: ${JSON.stringify(listed)}`,
            );
            assert.equal(
                (await subscribers.findById(created.id))?.country,
                listed[0]!.changed.country,
            );
            assert.ok(
                listed[0]!.changedAt.getTime() >= listed[1]!.changedAt.getTime(),
                'the later write is dated before the earlier one',
            );
        });

        test('the subscribers of many tenants are read at once, each with the check that counts', async (t) => {
            const subscribers = harness.adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            const checked = await subscribers.createForTenant({
                ...subscriberFor('tenant-many-checked', 'Viele GmbH'),
                country: 'AT',
                vatId: 'ATU12345678',
            });
            const unchecked = await subscribers.createForTenant(
                subscriberFor('tenant-many-unchecked', 'Wenige GmbH'),
            );
            const elsewhere = await subscribers.createForTenant(
                subscriberFor('tenant-many-elsewhere', 'Anderswo GmbH'),
            );
            assert.ok(checked && unchecked && elsewhere);
            const recorded = await subscribers.recordVatIdCheck(checked.id, {
                vatId: 'ATU12345678',
                checkedAt: new Date('2026-10-01T08:30:00.000Z'),
                valid: true,
                service: 'VIES',
                confirmation: { requestIdentifier: 'WAPI-MANY' },
            });

            const found = await subscribers.listForTenants([
                'tenant-many-checked',
                'tenant-many-unchecked',
                'tenant-many-checked',
                'tenant-many-without-subscriber',
            ]);

            assert.deepEqual(
                found
                    .map((entry) => [
                        entry.subscriber.tenantId,
                        entry.subscriber.id,
                        entry.subscriber.legalName,
                        entry.currentVatIdCheck?.id ?? null,
                    ])
                    .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
                [
                    ['tenant-many-checked', checked.id, 'Viele GmbH', recorded?.recorded.id],
                    ['tenant-many-unchecked', unchecked.id, 'Wenige GmbH', null],
                ],
                'each tenant named once, with its subscriber and the check that counts; a tenant without one and a tenant not named are left out',
            );
            const counting = found.find(
                (entry) => entry.subscriber.id === checked.id,
            )?.currentVatIdCheck;
            assert.ok(counting?.checkedAt instanceof Date, 'the check is read back with its date');
            assert.deepEqual(await subscribers.listForTenants([]), []);
        });

        test('a change of the tax origin written on a transaction is undone with it', async (t) => {
            const { adapter } = harness;
            const subscribers = adapter.subscriberRepository;
            if (!subscribers) {
                missing(t, 'subscribers');
                return;
            }
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const created = await subscribers.createForTenant({
                ...subscriberFor('tenant-tax-origin-rolled-back', 'Rückzug GmbH'),
                country: 'DE',
                vatId: 'DE123456789',
            });
            assert.ok(created);

            await assert.rejects(
                adapter.transactionRunner.run(async (tx) => {
                    await subscribers.updateContact(created.id, { country: 'FR' }, TENANT_USER, tx);
                    await subscribers.changeBusinessStatus(
                        created.id,
                        {
                            business: true,
                            changedBy: 'operator:anna',
                            reason: 'Undone with its transaction',
                        },
                        tx,
                    );
                    await subscribers.recordVatIdCheck(
                        created.id,
                        {
                            vatId: 'DE123456789',
                            checkedAt: new Date(),
                            valid: true,
                            service: 'VIES',
                            confirmation: {},
                        },
                        tx,
                    );
                    throw new Error('the change is not made after all');
                }),
            );

            const found = await subscribers.findById(created.id);
            assert.deepEqual([found?.country, found?.business], ['DE', null]);
            assert.deepEqual(
                await subscribers.listTaxOriginChanges(created.id),
                [],
                'a change was recorded for a write that was undone',
            );
            assert.deepEqual(await subscribers.listVatIdChecks(created.id), []);
            assert.equal(await subscribers.findCurrentVatIdCheck(created.id), null);
        });

        test('a contract records the tax treatment it was concluded with, and none where none was decided', async (t) => {
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Umkehr GmbH' });
            const parties = partiesWith(subscriberId, 'Umkehr GmbH');
            const reverseCharge: TaxTreatment = {
                kind: 'reverse-charge',
                rate: 0,
                note: 'Steuerschuldnerschaft des Leistungsempfängers',
                adapter: { name: '@saasicat/tax-de', version: '1.0.0' },
            };
            const standard: TaxTreatment = {
                kind: 'standard',
                rate: 19,
                note: null,
                adapter: { name: '@saasicat/tax-de', version: '1.0.0' },
            };

            const abroad = await contracts.create({
                ...contractFromOffer('offer-tax-reverse-charge', parties),
                taxTreatment: reverseCharge,
            });
            const domestic = await contracts.create({
                ...contractFromOffer('offer-tax-standard', parties),
                taxTreatment: standard,
            });
            const undecided = await contracts.create(
                contractFromOffer('offer-tax-undecided', parties),
            );

            assert.deepEqual(abroad.taxTreatment, reverseCharge);
            assert.deepEqual((await contracts.findById(abroad.id))?.taxTreatment, reverseCharge);
            assert.deepEqual((await contracts.findById(domestic.id))?.taxTreatment, standard);
            assert.equal(undecided.taxTreatment, null);
            assert.equal((await contracts.findById(undecided.id))?.taxTreatment, null);
        });

        /**
         * Every page of the contract register under `state` on `day` in
         * Berlin, read `limit` at a time.
         */
        async function wholeRegister(
            state: (typeof CONTRACT_REGISTER_STATES)[number],
            day: string,
            limit = 100,
        ): Promise<SubscriptionContractRecord[]> {
            const contracts = harness.adapter.subscriptionContractRepository!;
            const window = contractRegisterWindowOf(state, day, REGISTER_ZONE);
            const listed: SubscriptionContractRecord[] = [];
            for (let after: string | undefined, more = true; more;) {
                const page = await contracts.listRegister(
                    after ? { window, limit, after } : { window, limit },
                );
                listed.push(...page.contracts);
                after = page.contracts.at(-1)?.id;
                more = page.hasMore;
            }
            return listed;
        }

        async function theRegisterIsWhatTheStandingsSay() {
            const contracts = harness.adapter.subscriptionContractRepository;
            if (!contracts || !CONTRACT_GAPS.subscriptionContracts.present(harness)) return;
            const every = await contracts.list({});
            const ids = (rows: SubscriptionContractRecord[]) => rows.map(({ id }) => id).sort();
            for (const state of CONTRACT_REGISTER_STATES) {
                const listed = await wholeRegister(state, REGISTER_DAY, 7);
                assert.deepEqual(
                    ids(listed),
                    ids(
                        every.filter(
                            (contract) =>
                                state === 'all' ||
                                contractStandingOn(contract, REGISTER_DAY, REGISTER_ZONE) === state,
                        ),
                    ),
                    `the register's ${state} contracts are not the ones their days put there`,
                );
                listed.slice(1).forEach((contract, index) => {
                    const before = listed[index]!;
                    assert.ok(
                        before.effectiveFrom > contract.effectiveFrom ||
                            (before.effectiveFrom.getTime() === contract.effectiveFrom.getTime() &&
                                before.createdAt >= contract.createdAt),
                        `the register's ${state} contracts are not the latest start first`,
                    );
                });
            }
        }

        // @requirement SC-ADM-045
        // @requirement SC-ADM-046
        test('the contract register holds each contract under the standing its days give it on the day asked, in the installation’s zone', async (t) => {
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Register GmbH' });
            const parties = partiesWith(subscriberId, 'Register GmbH');
            // 17 February 2026 in Berlin runs from 23:00 UTC on the 16th to 23:00 UTC on the 17th.
            const written = (offerId: string, from: string, until: string | null) =>
                contracts.create({
                    ...contractFromOffer(offerId, parties),
                    effectiveFrom: new Date(from),
                    effectiveUntil: until === null ? null : new Date(until),
                });
            const endedAtItsStart = await written(
                'register-ended',
                '2026-01-01T00:00:00.000Z',
                '2026-02-16T23:00:00.000Z',
            );
            const endingInIt = await written(
                'register-ending',
                '2026-01-01T00:00:00.000Z',
                '2026-02-16T23:00:00.001Z',
            );
            const running = await written('register-running', '2025-06-01T00:00:00.000Z', null);
            const startingLast = await written('register-last', '2026-02-17T22:59:59.999Z', null);
            const startingNext = await written('register-next', '2026-02-17T23:00:00.000Z', null);
            const never = await written(
                'register-never',
                '2026-03-01T00:00:00.000Z',
                '2026-03-01T00:00:00.000Z',
            );
            const ids = (rows: SubscriptionContractRecord[]) => rows.map(({ id }) => id).sort();

            assert.deepEqual(
                ids(await wholeRegister('in-force', '2026-02-17')),
                ids([endingInIt, running, startingLast]),
            );
            assert.deepEqual(ids(await wholeRegister('ended', '2026-02-17')), [endedAtItsStart.id]);
            assert.deepEqual(ids(await wholeRegister('scheduled', '2026-02-17')), [
                startingNext.id,
            ]);
            assert.deepEqual(ids(await wholeRegister('never-in-force', '2026-02-17')), [never.id]);
            assert.deepEqual(
                ids(await wholeRegister('all', '2026-02-17')),
                ids([endedAtItsStart, endingInIt, running, startingLast, startingNext, never]),
            );
            // A day later the one starting next is in force, and the one ending in it has ended.
            assert.deepEqual(
                ids(await wholeRegister('in-force', '2026-02-18')),
                ids([running, startingLast, startingNext]),
            );
            const [listed] = await wholeRegister('never-in-force', '2026-02-17');
            assert.deepEqual(listed, await contracts.findById(never.id), 'each with its lines');
        });

        // @requirement SC-ADM-046
        test('a page of the contract register holds at most its limit, the latest start first, and goes on after the contract it names; one it does not know starts from the first', async (t) => {
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Seiten GmbH' });
            const parties = partiesWith(subscriberId, 'Seiten GmbH');
            const startingOn = (offerId: string, from: string) =>
                contracts.create({
                    ...contractFromOffer(offerId, parties),
                    effectiveFrom: new Date(from),
                });
            const january = await startingOn('pages-january', '2026-01-01T00:00:00.000Z');
            const march = await startingOn('pages-march', '2026-03-01T00:00:00.000Z');
            const february = await startingOn('pages-february', '2026-02-01T00:00:00.000Z');
            const window = { kind: 'all' } as const;
            const page = (limit: number, after?: string) =>
                contracts.listRegister(after ? { window, limit, after } : { window, limit });
            const of = (listed: { contracts: SubscriptionContractRecord[]; hasMore: boolean }) => [
                listed.contracts.map(({ id }) => id),
                listed.hasMore,
            ];

            assert.deepEqual(of(await page(2)), [[march.id, february.id], true]);
            assert.deepEqual(of(await page(2, february.id)), [[january.id], false]);
            assert.deepEqual(of(await page(3)), [[march.id, february.id, january.id], false]);
            assert.deepEqual(of(await page(2, 'no-such-contract')), [
                [march.id, february.id],
                true,
            ]);
        });

        test('the contracts still running say which issuer each names', async (t) => {
            // What a start reads before it lets the operator's own legal identity
            // move: an undeclared change of it is refused, and the refusal names
            // these. Running is `active` or `scheduled` AND not ended at `asOf`
            // — status alone would count every contract an ordinary cancellation
            // ended, because that writes only the window. A contract whose party
            // copy the migration made names no issuer at all.
            const { adapter } = harness;
            const contracts = adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!contracts || !createSubscriber) {
                missing(t, 'subscriptionContracts');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Meier GmbH' });
            const parties = partiesWith(subscriberId, 'Meier GmbH');
            const written = async (
                offerId: string,
                overrides: Partial<NewSubscriptionContractData>,
            ) => contracts.create({ ...contractFromOffer(offerId, parties), ...overrides });

            const oldest = await written('running-oldest', {
                effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
            });
            const scheduled = await written('running-scheduled', {
                effectiveFrom: new Date('2026-02-01T00:00:00.000Z'),
                status: 'scheduled',
            });
            // Active, and its window closed: this is what an ordinary
            // cancellation leaves behind — `effectiveUntil` at the term end and
            // the status untouched, because nothing flips it when that day
            // comes. Counting by status alone would call it running for ever.
            const lapsed = await written('running-lapsed', {
                effectiveFrom: new Date('2026-03-01T00:00:00.000Z'),
                effectiveUntil: new Date('2026-04-01T00:00:00.000Z'),
            });
            // The other side of that window: ends later, so it is running.
            const ending = await written('running-ending', {
                effectiveFrom: new Date('2026-04-01T00:00:00.000Z'),
                effectiveUntil: new Date('2026-12-01T00:00:00.000Z'),
            });
            // What the migration that attached older contracts leaves: a party
            // copy with no issuer in it.
            const noIssuer = await written('running-no-issuer', {
                effectiveFrom: new Date('2026-05-01T00:00:00.000Z'),
                parties: { ...parties, issuer: null },
            });
            await written('running-terminated', {
                effectiveFrom: new Date('2025-01-01T00:00:00.000Z'),
                status: 'terminated',
            });
            await written('running-superseded', {
                effectiveFrom: new Date('2025-02-01T00:00:00.000Z'),
                status: 'superseded',
            });

            const asOf = new Date('2026-06-01T00:00:00.000Z');
            const listed = await contracts.listRunningIssuers(10, asOf);
            assert.equal(listed.total, 4, 'a contract that ended or was ended is not running');
            assert.deepEqual(
                listed.contracts.map((row) => row.id),
                [oldest.id, scheduled.id, ending.id, noIssuer.id],
                'oldest first, and the one whose term ran out is not among them',
            );
            assert.ok(
                !listed.contracts.some((row) => row.id === lapsed.id),
                'a window that closed ends a contract, whatever its status still says',
            );
            // The boundary, from the other side: before it closed, it counts.
            const earlier = await contracts.listRunningIssuers(
                10,
                new Date('2026-03-15T00:00:00.000Z'),
            );
            assert.equal(earlier.total, 5);
            assert.ok(earlier.contracts.some((row) => row.id === lapsed.id));
            assert.equal(listed.contracts[0].tenantId, oldest.tenantId);
            assert.equal(
                listed.contracts[0].effectiveFrom.getTime(),
                new Date('2026-01-01T00:00:00.000Z').getTime(),
            );
            assert.equal(listed.contracts[0].issuerLegalName, 'Example Software GmbH');
            assert.equal(
                listed.contracts[3].issuerLegalName,
                null,
                'a contract with no issuer copy says so rather than inventing one',
            );

            const capped = await contracts.listRunningIssuers(2, asOf);
            assert.equal(capped.total, 4, 'the limit caps the list, not the count');
            assert.deepEqual(
                capped.contracts.map((row) => row.id),
                [oldest.id, scheduled.id],
            );

            // Zero means zero. A caller that wants only the number passes it,
            // and an implementation reading a falsy limit as "no limit" hands
            // back every running contract to answer a count — the one shape of
            // this method that gets slower the more an installation sells.
            const counted = await contracts.listRunningIssuers(0, asOf);
            assert.equal(counted.total, 4);
            assert.deepEqual(counted.contracts, []);
        });

        // -------------------------------------------------------------
        // Payments — gateway events claimed once, and payment methods
        // -------------------------------------------------------------

        test('a gateway event is claimed once per account, and a duplicate leaves the transaction usable', async (t) => {
            const { adapter } = harness;
            const log = adapter.paymentEventLog;
            if (!log) {
                missing(t, 'paymentEventLog');
                return;
            }
            const claims = await adapter.transactionRunner.run(async (tx) => [
                await log.claim(eventAt('stripe-main', 'evt_1'), tx),
                await log.claim(eventAt('stripe-main', 'evt_1'), tx),
                // The same identifier from another account is another event.
                await log.claim(eventAt('stripe-old', 'evt_1'), tx),
                // A duplicate that raised would have aborted the transaction here.
                await log.claim(eventAt('stripe-main', 'evt_2'), tx),
            ]);
            assert.deepEqual(claims, [true, false, true, true]);

            const later = await adapter.transactionRunner.run((tx) =>
                log.claim(eventAt('stripe-main', 'evt_1'), tx),
            );
            assert.equal(later, false, 'a committed claim was claimed again');
        });

        test('one gateway session is confirmed once, however many events report it', async (t) => {
            const { adapter } = harness;
            const log = adapter.paymentEventLog;
            if (!log) {
                missing(t, 'paymentEventLog');
                return;
            }
            const session = 'cs_reported_twice';
            const claims = await adapter.transactionRunner.run(async (tx) => [
                await log.claim(
                    eventAt('stripe-main', 'evt_form_done', { sessionId: session }),
                    tx,
                ),
                // The same session, reported again under another identifier:
                // recording it would set the session's payment method up twice.
                await log.claim(
                    eventAt('stripe-main', 'evt_method_on', { sessionId: session }),
                    tx,
                ),
                // Another account's session of that name is another session.
                await log.claim(eventAt('stripe-old', 'evt_elsewhere', { sessionId: session }), tx),
                // A kind that says nothing about the session being confirmed.
                await log.claim(
                    eventAt('stripe-main', 'evt_gave_up', {
                        sessionId: session,
                        kind: 'payment-method-setup-failed',
                    }),
                    tx,
                ),
                // Events about no session at all do not collide with each other.
                await log.claim(
                    eventAt('stripe-main', 'evt_other_1', { sessionId: null, kind: 'unhandled' }),
                    tx,
                ),
                await log.claim(
                    eventAt('stripe-main', 'evt_other_2', { sessionId: null, kind: 'unhandled' }),
                    tx,
                ),
            ]);
            assert.deepEqual(claims, [true, false, true, true, true, true]);

            const later = await adapter.transactionRunner.run((tx) =>
                log.claim(eventAt('stripe-main', 'evt_late', { sessionId: session }), tx),
            );
            assert.equal(later, false, 'a session already confirmed was confirmed again');
        });

        test('a claim rolled back with its transaction is free for the retry', async (t) => {
            const { adapter } = harness;
            const log = adapter.paymentEventLog;
            if (!log) {
                missing(t, 'paymentEventLog');
                return;
            }
            await assert.rejects(
                adapter.transactionRunner.run(async (tx) => {
                    assert.equal(await log.claim(eventAt('stripe-main', 'evt_retry'), tx), true);
                    throw new Error('recording what the event changes failed');
                }),
                /recording what the event changes failed/,
            );
            const retry = await adapter.transactionRunner.run((tx) =>
                log.claim(eventAt('stripe-main', 'evt_retry'), tx),
            );
            assert.equal(retry, true, 'the retry was discarded as a duplicate');
        });

        test('a delivery that meets a claim still open waits for it, and answers by its outcome', async (t) => {
            const { adapter } = harness;
            const log = adapter.paymentEventLog;
            if (!log) {
                missing(t, 'paymentEventLog');
                return;
            }
            if (!adapter.capabilities.pessimisticLocking) {
                t.skip(
                    'adapter declares no pessimistic locking: an open claim cannot be waited on',
                );
                return;
            }
            // Committed: the second delivery is the duplicate.
            const [committed, afterCommit] = await Promise.all([
                adapter.transactionRunner.run(async (tx) => {
                    const claimed = await log.claim(eventAt('stripe-main', 'evt_race'), tx);
                    await sleep(LOCK_HOLD_MS);
                    return claimed;
                }),
                sleep(LOCK_HOLD_MS / 3).then(() =>
                    adapter.transactionRunner.run((tx) =>
                        log.claim(eventAt('stripe-main', 'evt_race'), tx),
                    ),
                ),
            ]);
            assert.deepEqual([committed, afterCommit], [true, false]);

            // Rolled back: the second delivery is the one that handles it.
            const [rolledBack, afterRollback] = await Promise.allSettled([
                adapter.transactionRunner.run(async (tx) => {
                    await log.claim(eventAt('stripe-main', 'evt_race_back'), tx);
                    await sleep(LOCK_HOLD_MS);
                    throw new Error('the first delivery failed');
                }),
                sleep(LOCK_HOLD_MS / 3).then(() =>
                    adapter.transactionRunner.run((tx) =>
                        log.claim(eventAt('stripe-main', 'evt_race_back'), tx),
                    ),
                ),
            ]);
            assert.equal(rolledBack.status, 'rejected');
            assert.deepEqual(afterRollback, { status: 'fulfilled', value: true });
        });

        test('an event that changed nothing gives its session back, and stays claimed itself', async (t) => {
            const { adapter } = harness;
            const log = adapter.paymentEventLog;
            if (!log) {
                missing(t, 'paymentEventLog');
                return;
            }
            const session = 'cs_nothing_to_do';
            const released = await adapter.transactionRunner.run(async (tx) => {
                await log.claim(eventAt('stripe-main', 'evt_missed', { sessionId: session }), tx);
                // What a handler does when the confirmation names a setup
                // nobody opened: it gives the session back on this transaction.
                await log.releaseSession('stripe-main', 'evt_missed', tx);
                return [
                    // The next event about that session is handled …
                    await log.claim(
                        eventAt('stripe-main', 'evt_correct', { sessionId: session }),
                        tx,
                    ),
                    // … while the event that released it stays claimed.
                    await log.claim(eventAt('stripe-main', 'evt_missed', { sessionId: null }), tx),
                ];
            });
            assert.deepEqual(released, [true, false]);

            const again = await adapter.transactionRunner.run((tx) =>
                log.claim(eventAt('stripe-main', 'evt_after_correct', { sessionId: session }), tx),
            );
            assert.equal(again, false, 'the session was confirmed and is not free again');
        });

        test('two events confirming one session at once end with one claim', async (t) => {
            const { adapter } = harness;
            const log = adapter.paymentEventLog;
            if (!log) {
                missing(t, 'paymentEventLog');
                return;
            }
            if (!adapter.capabilities.pessimisticLocking) {
                t.skip(
                    'adapter declares no pessimistic locking: an open claim cannot be waited on',
                );
                return;
            }
            // Two identifiers, one session, delivered together: without the
            // session's own index both would be claimed, and each would set the
            // session's payment method up — a second tenant for one sign-up.
            const session = 'cs_at_once';
            const [first, second] = await Promise.all([
                adapter.transactionRunner.run(async (tx) => {
                    const claimed = await log.claim(
                        eventAt('stripe-main', 'evt_at_once_a', { sessionId: session }),
                        tx,
                    );
                    await sleep(LOCK_HOLD_MS);
                    return claimed;
                }),
                sleep(LOCK_HOLD_MS / 3).then(() =>
                    adapter.transactionRunner.run((tx) =>
                        log.claim(
                            eventAt('stripe-main', 'evt_at_once_b', { sessionId: session }),
                            tx,
                        ),
                    ),
                ),
            ]);
            assert.deepEqual([first, second], [true, false]);
        });

        test("a confirmed payment method becomes the subscriber's, with its references and masked details", async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Karte GmbH' });
            const debit = {
                ...paymentMethodFor(subscriberId, 'pm_sepa', '2026-09-01T10:00:00.000Z'),
                type: 'sepa_debit' as const,
                brand: null,
                last4: '3000',
                expiryMonth: null,
                expiryYear: null,
                country: 'DE',
                bankCode: '37040044',
                mandateReference: 'MANDATE-1',
            };

            const result = await methods.recordConfirmed(debit);

            assert.equal(result.outcome, 'activated');
            const { id, createdAt, ...stored } = result.method;
            assert.ok(id);
            assert.ok(createdAt instanceof Date);
            assert.deepEqual(stored, { ...debit, status: 'ACTIVE', replacedAt: null });
            assert.deepEqual(await methods.findActive(subscriberId), result.method);
            assert.deepEqual(
                await methods.findByReference(reference(subscriberId, 'pm_sepa')),
                result.method,
            );
            // A reference is meaningful only to its own account.
            assert.equal(
                await methods.findByReference(reference(subscriberId, 'pm_sepa', 'stripe-old')),
                null,
            );
            const other = await createSubscriber({ legalName: 'Second Customer GmbH' });
            assert.equal(await methods.findActive(other.subscriberId), null);
        });

        test('a newer payment method takes over, and the one it replaced stays as history', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Wechsel GmbH' });
            await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_first', '2026-09-01T10:00:00.000Z'),
            );

            const second = await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_second', '2026-09-02T10:00:00.000Z'),
            );

            assert.equal(second.outcome, 'activated');
            assert.equal((await methods.findActive(subscriberId))?.paymentMethodRef, 'pm_second');
            const first = await methods.findByReference(reference(subscriberId, 'pm_first'));
            assert.equal(first?.status, 'REPLACED');
            assert.equal(first?.replacedAt?.toISOString(), '2026-09-02T10:00:00.000Z');
        });

        // @requirement SC-ADM-044
        test('payment methods are read for many ids at once, a replaced one included, the ones that exist', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Viele Wege GmbH' });
            const first = await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_many_first', '2026-09-01T10:00:00.000Z'),
            );
            const second = await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_many_second', '2026-09-02T10:00:00.000Z'),
            );
            const other = await createSubscriber({ legalName: 'Andere Wege GmbH' });
            await methods.recordConfirmed(
                paymentMethodFor(other.subscriberId, 'pm_many_theirs', '2026-09-03T10:00:00.000Z'),
            );
            const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);

            const read = await methods.findByIds([
                second.method.id,
                'no-such-method',
                first.method.id,
            ]);

            assert.deepEqual(
                read.sort(byId),
                [
                    (await methods.findByReference(reference(subscriberId, 'pm_many_first')))!,
                    (await methods.findActive(subscriberId))!,
                ].sort(byId),
            );
            assert.deepEqual(read.map(({ status }) => status).sort(), ['ACTIVE', 'REPLACED']);
            assert.deepEqual(await methods.findByIds([]), []);
        });

        test('a confirmation recorded again is recognised, and changes nothing', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Doppelt GmbH' });
            const confirmation = paymentMethodFor(
                subscriberId,
                'pm_twice',
                '2026-09-01T10:00:00.000Z',
            );
            const first = await methods.recordConfirmed(confirmation);

            const again = await methods.recordConfirmed({
                ...confirmation,
                confirmedAt: new Date('2026-09-03T10:00:00.000Z'),
            });

            assert.equal(again.outcome, 'already-recorded');
            assert.deepEqual(again.method, first.method);
            assert.deepEqual(await methods.findActive(subscriberId), first.method);
        });

        test('a reference belongs to one subscriber, and another one neither reads nor records it', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const holder = await createSubscriber({ legalName: 'Inhaberin GmbH' });
            const stranger = await createSubscriber({ legalName: 'Fremde GmbH' });
            const confirmation = paymentMethodFor(
                holder.subscriberId,
                'pm_of_the_holder',
                '2026-09-01T10:00:00.000Z',
            );
            await methods.recordConfirmed(confirmation);

            // Read and write are asked the same question from the wrong side.
            // The account's reference is unique account-wide, so neither has
            // anything but the subscriber to bound it with — and a gateway
            // callback, where this is reached, carries no tenant whose policy
            // would bound it instead.
            assert.equal(
                await methods.findByReference(reference(stranger.subscriberId, 'pm_of_the_holder')),
                null,
            );
            await assert.rejects(
                methods.recordConfirmed({
                    ...confirmation,
                    subscriberId: stranger.subscriberId,
                    confirmedAt: new Date('2026-09-02T10:00:00.000Z'),
                }),
                /belongs to another subscriber/,
                "answering `already-recorded` would hand out the holder's payment method",
            );
            assert.equal(await methods.findActive(stranger.subscriberId), null);
            assert.deepEqual(
                await methods.findByReference(reference(holder.subscriberId, 'pm_of_the_holder')),
                await methods.findActive(holder.subscriberId),
                'the refusal left the holder with the payment method it had',
            );
        });

        test('two subscribers confirming one reference at once: the second is refused in the same words', async (t) => {
            const { adapter } = harness;
            const methods = adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const holder = await createSubscriber({ legalName: 'Zugleich Inhaberin GmbH' });
            const stranger = await createSubscriber({ legalName: 'Zugleich Fremde GmbH' });
            // The stranger has one of its own, so the refusal has something to
            // leave alone — and so the read below says more than `null`.
            await methods.recordConfirmed(
                paymentMethodFor(
                    stranger.subscriberId,
                    'pm_of_the_stranger',
                    '2026-08-01T10:00:00.000Z',
                ),
            );

            const [held, refused] = await Promise.allSettled([
                adapter.transactionRunner.run(async (tx) => {
                    const result = await methods.recordConfirmed(
                        paymentMethodFor(
                            holder.subscriberId,
                            'pm_at_once_shared',
                            '2026-09-01T10:00:00.000Z',
                        ),
                        tx,
                    );
                    await sleep(LOCK_HOLD_MS);
                    return result;
                }),
                sleep(LOCK_HOLD_MS / 3).then(() =>
                    adapter.transactionRunner.run(async (tx) => {
                        // The read cannot see the other transaction's row, so
                        // this refusal is the reference's own key answering.
                        await assert.rejects(
                            methods.recordConfirmed(
                                paymentMethodFor(
                                    stranger.subscriberId,
                                    'pm_at_once_shared',
                                    '2026-09-01T10:00:01.000Z',
                                ),
                                tx,
                            ),
                            /belongs to another subscriber/,
                        );
                        // And the caller still has its transaction: the refusal
                        // came before the first write of its own, so there is
                        // nothing to undo and nothing that stops it being used.
                        return methods.findActive(stranger.subscriberId, tx);
                    }),
                ),
            ]);

            assert.equal(held.status, 'fulfilled');
            assert.equal(
                refused.status,
                'fulfilled',
                String((refused as { reason?: unknown }).reason),
            );
            assert.equal(
                refused.status === 'fulfilled'
                    ? (refused.value as SubscriberPaymentMethodRecord | null)?.paymentMethodRef
                    : null,
                'pm_of_the_stranger',
                'the refused confirmation left the stranger the payment method it had',
            );
            assert.equal(
                (await methods.findActive(holder.subscriberId))?.paymentMethodRef,
                'pm_at_once_shared',
            );
        });

        test('a confirmation older than the payment method in use is recorded as already replaced', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Reihenfolge GmbH' });
            // The form filled in second was confirmed first.
            await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_later', '2026-09-02T10:00:00.000Z'),
            );

            const earlier = await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_earlier', '2026-09-01T10:00:00.000Z'),
            );

            assert.equal(earlier.outcome, 'superseded');
            assert.equal(earlier.method.status, 'REPLACED');
            assert.equal(earlier.method.replacedAt?.toISOString(), '2026-09-02T10:00:00.000Z');
            assert.equal((await methods.findActive(subscriberId))?.paymentMethodRef, 'pm_later');
        });

        test('two confirmations for one subscriber at once leave one payment method in use', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Gleichzeitig GmbH' });

            const results = await Promise.all([
                methods.recordConfirmed(
                    paymentMethodFor(subscriberId, 'pm_at_once_a', '2026-09-01T10:00:00.000Z'),
                ),
                methods.recordConfirmed(
                    paymentMethodFor(subscriberId, 'pm_at_once_b', '2026-09-01T10:00:01.000Z'),
                ),
            ]);

            // Whichever takes the lock first, the later confirmation ends in use:
            // the earlier one is either replaced by it or recorded as replaced.
            for (const result of results) {
                assert.ok(
                    result.outcome === 'activated' || result.outcome === 'superseded',
                    result.outcome,
                );
            }
            const statuses = await Promise.all(
                ['pm_at_once_a', 'pm_at_once_b'].map(
                    async (ref) =>
                        (await methods.findByReference(reference(subscriberId, ref)))?.status,
                ),
            );
            assert.deepEqual(statuses, ['REPLACED', 'ACTIVE']);
            assert.equal(
                (await methods.findActive(subscriberId))?.paymentMethodRef,
                'pm_at_once_b',
            );
        });

        test('a payment method written on a transaction is undone with it', async (t) => {
            const { adapter } = harness;
            const methods = adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Rolled Back GmbH' });
            await assert.rejects(
                adapter.transactionRunner.run(async (tx) => {
                    await methods.recordConfirmed(
                        paymentMethodFor(
                            subscriberId,
                            'pm_rolled_back',
                            '2026-09-01T10:00:00.000Z',
                        ),
                        tx,
                    );
                    throw new Error('the activation failed after all');
                }),
                /the activation failed after all/,
            );
            assert.equal(await methods.findActive(subscriberId), null);
            assert.equal(
                await methods.findByReference(reference(subscriberId, 'pm_rolled_back')),
                null,
            );
        });

        test('a payment method for a subscriber that does not exist is refused', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            if (!methods || !harness.seed.createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            await assert.rejects(
                methods.recordConfirmed(
                    paymentMethodFor(
                        'subscriber-nobody-created',
                        'pm_nobody',
                        '2026-09-01T10:00:00.000Z',
                    ),
                ),
            );
            assert.equal(
                await methods.findByReference(reference('subscriber-nobody-created', 'pm_nobody')),
                null,
            );
        });

        test('the accounts in use are those holding a payment method in use, each once', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            assert.deepEqual(await methods.accountsInUse(), []);
            const moved = await createSubscriber({ legalName: 'Umgezogen GmbH' });
            const stayed = await createSubscriber({ legalName: 'Geblieben GmbH' });
            await methods.recordConfirmed(
                paymentMethodFor(
                    moved.subscriberId,
                    'pm_old_account',
                    '2026-09-01T10:00:00.000Z',
                    'stripe-old',
                ),
            );
            await methods.recordConfirmed(
                paymentMethodFor(
                    moved.subscriberId,
                    'pm_new_account',
                    '2026-09-02T10:00:00.000Z',
                    'stripe-main',
                ),
            );
            await methods.recordConfirmed(
                paymentMethodFor(
                    stayed.subscriberId,
                    'pm_main',
                    '2026-09-02T10:00:00.000Z',
                    'stripe-main',
                ),
            );

            // `stripe-old` holds a reference, but only one a newer payment method replaced.
            assert.deepEqual(await methods.accountsInUse(), ['stripe-main']);
        });

        test('the types in use are those of a payment method in use, each once', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            assert.deepEqual(await methods.typesInUse(), []);
            const debitOf = (
                subscriberId: string,
                paymentMethodRef: string,
                confirmedAt: string,
            ) => ({
                ...paymentMethodFor(subscriberId, paymentMethodRef, confirmedAt, 'stripe-old'),
                type: 'sepa_debit' as const,
                brand: null,
                expiryMonth: null,
                expiryYear: null,
                country: 'DE',
                bankCode: '37040044',
                mandateReference: `MANDATE-${paymentMethodRef}`,
            });
            const first = await createSubscriber({ legalName: 'Lastschrift Eins GmbH' });
            const second = await createSubscriber({ legalName: 'Lastschrift Zwei GmbH' });
            const switched = await createSubscriber({ legalName: 'Gewechselt GmbH' });
            await methods.recordConfirmed(
                debitOf(first.subscriberId, 'pm_debit_1', '2026-09-01T10:00:00.000Z'),
            );
            await methods.recordConfirmed(
                debitOf(second.subscriberId, 'pm_debit_2', '2026-09-01T10:00:00.000Z'),
            );

            // Two direct debits in use are one type.
            assert.deepEqual(await methods.typesInUse(), ['sepa_debit']);

            await methods.recordConfirmed(
                paymentMethodFor(
                    switched.subscriberId,
                    'pm_card_before',
                    '2026-09-01T10:00:00.000Z',
                ),
            );
            await methods.recordConfirmed(
                debitOf(switched.subscriberId, 'pm_debit_after', '2026-09-02T10:00:00.000Z'),
            );

            // The card a direct debit replaced is no longer in use.
            assert.deepEqual(await methods.typesInUse(), ['sepa_debit']);

            const carded = await createSubscriber({ legalName: 'Karte GmbH' });
            await methods.recordConfirmed(
                paymentMethodFor(carded.subscriberId, 'pm_card_now', '2026-09-03T10:00:00.000Z'),
            );

            assert.deepEqual(await methods.typesInUse(), ['card', 'sepa_debit']);
        });

        test('a setup is completed once, and only by the account, session and subscriber it was started with', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Setup GmbH' });
            const other = await createSubscriber({ legalName: 'Other Tenant GmbH' });
            await methods.recordSetup({
                subscriberId,
                gatewayAccount: 'stripe-main',
                sessionRef: 'cs_setup',
                customerRef: 'cus_setup',
                startedAt: new Date('2026-09-15T10:00:00.000Z'),
            });
            const at = new Date('2026-09-15T10:05:00.000Z');
            const match = { gatewayAccount: 'stripe-main', sessionRef: 'cs_setup', subscriberId };

            // A callback naming another subscriber than the session was opened for.
            assert.equal(
                await methods.completeSetup({ ...match, subscriberId: other.subscriberId }, at),
                false,
            );
            assert.equal(
                await methods.completeSetup({ ...match, gatewayAccount: 'stripe-old' }, at),
                false,
            );
            assert.equal(
                await methods.completeSetup({ ...match, sessionRef: 'cs_nobody_opened' }, at),
                false,
            );

            assert.equal(await methods.completeSetup(match, at), true);
            assert.equal(
                await methods.completeSetup(match, at),
                false,
                'a setup was completed twice',
            );
        });

        test('a setup completed on a transaction that rolls back is open again', async (t) => {
            const { adapter } = harness;
            const methods = adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Retry GmbH' });
            const match = { gatewayAccount: 'stripe-main', sessionRef: 'cs_retry', subscriberId };
            await methods.recordSetup({
                ...match,
                customerRef: 'cus_retry',
                startedAt: new Date('2026-09-15T10:00:00.000Z'),
            });
            const at = new Date('2026-09-15T10:05:00.000Z');

            await assert.rejects(
                adapter.transactionRunner.run(async (tx) => {
                    assert.equal(await methods.completeSetup(match, at, tx), true);
                    throw new Error('recording the payment method failed');
                }),
                /recording the payment method failed/,
            );

            assert.equal(
                await methods.completeSetup(match, at),
                true,
                'the rollback kept the completion',
            );
        });

        test('one session is one setup, however often it is recorded', async (t) => {
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!methods || !createSubscriber) {
                missing(t, 'subscriberPaymentMethods');
                return;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Once GmbH' });
            const setup = {
                subscriberId,
                gatewayAccount: 'stripe-main',
                sessionRef: 'cs_once',
                customerRef: 'cus_once',
                startedAt: new Date('2026-09-15T10:00:00.000Z'),
            };
            await methods.recordSetup(setup);

            await assert.rejects(methods.recordSetup(setup));
        });

        // -------------------------------------------------------------
        // The subscriber's account — a charge is written once, to the cent
        // -------------------------------------------------------------

        /**
         * A subscriber, a contract with a plan line and a discount line, and a
         * charge builder pointing at them — the foreign keys a charge carries
         * are real. The subscriber is the one `given` names, or one of its own.
         * Null where the adapter provides no journal.
         */
        async function anAccount(
            t: TestContext,
            tenantId: string,
            given?: { subscriberId: string },
        ) {
            const ledger = harness.adapter.subscriberLedgerRepository;
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!ledger || !contracts || !createSubscriber) {
                missing(t, 'subscriberLedger');
                return null;
            }
            const { subscriberId } =
                given ?? (await createSubscriber({ legalName: `${tenantId} GmbH` }));
            const line = (
                kind: 'plan' | 'discount',
                sourceKey: string,
                priceNet: number,
            ): NewContractLineItemData => ({
                kind,
                sourceKey,
                sourceVersionId: null,
                titleSnapshot: sourceKey,
                descriptionSnapshot: null,
                quantity: 1,
                unit: null,
                priceNet,
                priceGross: Math.round(priceNet * 119) / 100,
                billingCycle: 'monthly',
                currency: 'EUR',
                taxRate: 19,
                taxAmount: Math.round(priceNet * 19) / 100,
                minimumTermUntil: null,
                featuresSnapshot: [],
                quotaEffectsSnapshot: {},
                metadata: null,
            });
            const contract = await contracts.create({
                tenantId,
                cancellationNoticeDays: 14,
                termsVersion: null,
                agreedAt: AGREED_AT,
                parties: partiesWith(subscriberId, `${tenantId} GmbH`),
                effectiveFrom: new Date('2026-01-01T00:00:00.000Z'),
                priceSnapshot: {
                    currency: 'EUR',
                    billingCycle: 'monthly',
                    subtotalNet: 19.9,
                    discountNet: 3.98,
                    totalNet: 15.92,
                    vatRate: 19,
                    totalGross: 18.94,
                },
                lineItems: [line('plan', 'STANDARD', 19.9), line('discount', 'WELCOME20', -3.98)],
            });
            const planLine = contract.lineItems.find((item) => item.kind === 'plan')!;
            const discountLine = contract.lineItems.find((item) => item.kind === 'discount')!;
            const subscriptionId = `sub-${tenantId}`;
            const charge = (overrides: Partial<NewSubscriberCharge> = {}): NewSubscriberCharge => ({
                subscriberId,
                tenantId,
                subscriptionId,
                contractId: contract.id,
                contractLineItemId: planLine.id,
                origin: 'renewal',
                source: 'plan',
                sourceRef: subscriptionId,
                periodStart: new Date('2026-02-01T00:00:00.000Z'),
                periodEnd: new Date('2026-03-01T00:00:00.000Z'),
                currency: 'EUR',
                amountNet: 19.9,
                bookedAt: new Date('2026-02-01T00:00:00.000Z'),
                correction: null,
                ...overrides,
            });
            return {
                ledger,
                subscriberId,
                subscriptionId,
                discountLineId: discountLine.id,
                charge,
            };
        }

        test("a subscriber's charges are read whichever subscription they arose under, and none of another's", async (t) => {
            const account = await anAccount(t, 'tenant-ledger-subscriber');
            const another = await anAccount(t, 'tenant-ledger-another');
            if (!account || !another) return;
            const { ledger, subscriberId, charge } = account;
            const february = new Date('2026-02-01T00:00:00.000Z');
            const january = new Date('2026-01-01T00:00:00.000Z');

            await ledger.recordCharges([
                charge({
                    subscriptionId: 'sub-b-later',
                    sourceRef: 'sub-b-later',
                    periodStart: february,
                }),
                charge({
                    subscriptionId: 'sub-a-earlier',
                    sourceRef: 'sub-a-earlier',
                    periodStart: february,
                }),
                charge({
                    subscriptionId: 'sub-a-earlier',
                    sourceRef: 'sub-a-earlier',
                    periodStart: january,
                }),
            ]);
            await another.ledger.recordCharges([another.charge()]);

            assert.deepEqual(
                (await ledger.listBySubscriber(subscriberId)).map((entry) => [
                    entry.periodStart.toISOString().slice(0, 10),
                    entry.subscriptionId,
                ]),
                [
                    ['2026-01-01', 'sub-a-earlier'],
                    ['2026-02-01', 'sub-a-earlier'],
                    ['2026-02-01', 'sub-b-later'],
                ],
            );
            assert.deepEqual(await ledger.listBySubscriber('subscriber-nobody-created'), []);
        });

        test('a charge is written once, however often it is recorded', async (t) => {
            // Every derivation writes every charge it finds, so a second call —
            // a renewal job run twice, a retried deploy — hands the same charge
            // over again. The account must not grow by it.
            const account = await anAccount(t, 'tenant-ledger-once');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;

            const first = await ledger.recordCharges([charge()]);
            const again = await ledger.recordCharges([charge()]);
            const twiceInOneCall = await ledger.recordCharges([
                charge({ periodStart: new Date('2026-03-01T00:00:00.000Z') }),
                charge({ periodStart: new Date('2026-03-01T00:00:00.000Z') }),
            ]);

            assert.equal(first.length, 1);
            assert.equal(again.length, 0, 'a charge written before came back as written again');
            assert.equal(twiceInOneCall.length, 1);
            assert.equal((await ledger.listBySubscription(subscriptionId)).length, 2);
        });

        test('callers recording the same charge at the same time write it once', async (t) => {
            // The key decides, not a read before the write: two derivations that
            // both saw no charge must not both write one.
            const account = await anAccount(t, 'tenant-ledger-race');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;

            const results = await Promise.all(
                Array.from({ length: 4 }, () => ledger.recordCharges([charge()])),
            );

            assert.equal(
                results.reduce((sum, written) => sum + written.length, 0),
                1,
            );
            assert.equal((await ledger.listBySubscription(subscriptionId)).length, 1);
        });

        test('a charge keeps its amount to the cent, and a discount stays below zero', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-cents');
            if (!account) return;
            const { ledger, subscriptionId, discountLineId, charge } = account;

            await ledger.recordCharges([
                charge({ amountNet: 19.9 }),
                charge({
                    source: 'discount',
                    sourceRef: 'WELCOME20',
                    contractLineItemId: discountLineId,
                    amountNet: -3.98,
                }),
                charge({ sourceRef: 'large', amountNet: 99_999_999.99 }),
            ]);

            const amounts = (await ledger.listBySubscription(subscriptionId)).map(
                (entry) => entry.amountNet,
            );
            assert.deepEqual(
                [...amounts].sort((a, b) => a - b),
                [-3.98, 19.9, 99_999_999.99],
            );
        });

        test('another period, origin or source reference is a charge of its own', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-keys');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;

            const written = await ledger.recordCharges([
                charge(),
                charge({ periodStart: new Date('2026-03-01T00:00:00.000Z') }),
                charge({ origin: 'planChange' }),
                charge({ sourceRef: 'another-booking', source: 'bundle' }),
            ]);

            assert.equal(written.length, 4);
            assert.equal((await ledger.listBySubscription(subscriptionId)).length, 4);
        });

        test("a subscription's charges come back oldest period first", async (t) => {
            const account = await anAccount(t, 'tenant-ledger-order');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;
            const month = (m: number) => new Date(Date.UTC(2026, m, 1));

            await ledger.recordCharges([
                charge({ periodStart: month(3), periodEnd: month(4) }),
                charge({ periodStart: month(1), periodEnd: month(2) }),
                charge({ periodStart: month(2), periodEnd: month(3) }),
            ]);

            const starts = (await ledger.listBySubscription(subscriptionId)).map((entry) =>
                entry.periodStart.toISOString(),
            );
            assert.deepEqual(
                starts,
                [month(1), month(2), month(3)].map((d) => d.toISOString()),
            );
            assert.deepEqual(await ledger.listBySubscription('sub-nobody'), []);
        });

        test('a charge written on a transaction is undone with it', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-rollback');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;

            await assert.rejects(
                harness.adapter.transactionRunner.run(async (tx) => {
                    await ledger.recordCharges([charge()], tx);
                    throw new Error('the change the charge belonged to failed');
                }),
            );

            assert.deepEqual(await ledger.listBySubscription(subscriptionId), []);
            assert.equal((await ledger.recordCharges([charge()])).length, 1);
        });

        test('a charge naming a contract line that does not exist is refused', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-orphan');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;

            await assert.rejects(
                ledger.recordCharges([charge({ contractLineItemId: 'no-such-line' })]),
            );
            assert.deepEqual(await ledger.listBySubscription(subscriptionId), []);
        });

        const CORRECTED_AT = new Date('2026-03-20T09:00:00.000Z');

        test('a correction names the charge it corrects, the invoice it stood on and the reason', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-correction');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;
            const [corrected] = await ledger.recordCharges([charge()]);

            const [written] = await ledger.recordCharges([
                counterEntryOf(corrected!, {
                    invoiceId: 'invoice-1',
                    by: 9.95,
                    reason: 'Half the month was not owed.',
                    bookedAt: CORRECTED_AT,
                }),
            ]);

            const read = (await ledger.listBySubscription(subscriptionId)).find(
                (entry) => entry.id === written?.id,
            );
            assert.deepEqual(
                [read?.origin, read?.amountNet, read?.correction, read?.contractLineItemId],
                [
                    'correction',
                    -9.95,
                    {
                        chargeId: corrected!.id,
                        invoiceId: 'invoice-1',
                        reason: 'Half the month was not owed.',
                    },
                    corrected!.contractLineItemId,
                ],
            );
            assert.deepEqual(
                [read?.source, read?.periodStart, read?.periodEnd],
                [corrected!.source, corrected!.periodStart, corrected!.periodEnd],
            );
            assert.equal(
                (await ledger.listBySubscription(subscriptionId)).find(
                    (entry) => entry.id === corrected!.id,
                )?.correction,
                null,
            );
        });

        test('a charge corrected on two invoices of its chain, and two charges of one period, are an entry each', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-corrections');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;
            const [renewal, change] = await ledger.recordCharges([
                charge(),
                charge({ origin: 'planChange', amountNet: 5 }),
            ]);
            const on = (corrected: SubscriberChargeRecord, invoiceId: string, by: number) =>
                counterEntryOf(corrected, {
                    invoiceId,
                    by,
                    reason: 'Not owed.',
                    bookedAt: CORRECTED_AT,
                });

            const written = await ledger.recordCharges([
                on(renewal!, 'invoice-1', 10),
                on(change!, 'invoice-1', 5),
                on(renewal!, 'invoice-3', 9.9),
            ]);

            assert.equal(
                written.length,
                3,
                'a correction collided with another under the natural key',
            );
            assert.equal((await ledger.listBySubscription(subscriptionId)).length, 5);
        });

        test('a correction naming a charge not in the journal is refused', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-correction-orphan');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;
            const [corrected] = await ledger.recordCharges([charge()]);
            const orphan = counterEntryOf(
                { ...corrected!, id: '00000000-0000-4000-8000-00000000c0de' },
                { invoiceId: 'invoice-1', by: 1, reason: 'Not owed.', bookedAt: CORRECTED_AT },
            );

            await assert.rejects(ledger.recordCharges([orphan]));
            assert.equal((await ledger.listBySubscription(subscriptionId)).length, 1);
        });

        test('a correction without what it corrects is refused, and so is another charge with it', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-correction-shape');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;
            const [corrected] = await ledger.recordCharges([charge()]);
            const parts = { chargeId: corrected!.id, invoiceId: 'invoice-1', reason: 'Not owed.' };

            await assert.rejects(
                ledger.recordCharges([charge({ origin: 'correction', sourceRef: 'invoice-1/x' })]),
            );
            await assert.rejects(
                ledger.recordCharges([charge({ origin: 'renewal', correction: parts })]),
            );
            assert.equal((await ledger.listBySubscription(subscriptionId)).length, 1);
        });

        test('a correction that takes nothing off, adds, or gives no reason is refused, with the call it came in', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-correction-amount');
            if (!account) return;
            const { ledger, subscriptionId, charge } = account;
            const [corrected] = await ledger.recordCharges([charge()]);
            const counterEntry = counterEntryOf(corrected!, {
                invoiceId: 'invoice-1',
                by: 9.95,
                reason: 'Not owed.',
                bookedAt: CORRECTED_AT,
            });

            for (const [what, written] of [
                ['takes nothing off', { ...counterEntry, amountNet: 0 }],
                ['adds', { ...counterEntry, amountNet: 9.95 }],
                [
                    'gives a reason of blanks',
                    {
                        ...counterEntry,
                        correction: {
                            chargeId: corrected!.id,
                            invoiceId: 'invoice-1',
                            reason: '   ',
                        },
                    },
                ],
            ] as const) {
                await assert.rejects(
                    ledger.recordCharges([charge({ origin: 'planChange', amountNet: 5 }), written]),
                    `a correction that ${what} was written`,
                );
            }
            assert.equal((await ledger.listBySubscription(subscriptionId)).length, 1);
        });

        test('a correction stands where the charge it corrects stands, and corrects no correction', async (t) => {
            const account = await anAccount(t, 'tenant-ledger-correction-place');
            const other = await anAccount(t, 'tenant-ledger-correction-elsewhere');
            if (!account || !other) return;
            const { ledger, subscriptionId, charge } = account;
            const [corrected] = await ledger.recordCharges([charge()]);
            const counterEntry = counterEntryOf(corrected!, {
                invoiceId: 'invoice-1',
                by: 9.95,
                reason: 'Not owed.',
                bookedAt: CORRECTED_AT,
            });
            const [correction] = await ledger.recordCharges([counterEntry]);
            const elsewhere = other.charge();
            const onInvoice = (invoiceId: string, chargeId: string) => ({
                sourceRef: `${invoiceId}/${chargeId}`,
                correction: { chargeId, invoiceId, reason: 'Not owed.' },
            });

            for (const [what, refused] of [
                [
                    "in another tenant's account",
                    {
                        ...counterEntry,
                        subscriberId: elsewhere.subscriberId,
                        tenantId: elsewhere.tenantId,
                        subscriptionId: elsewhere.subscriptionId,
                        contractId: elsewhere.contractId,
                        contractLineItemId: elsewhere.contractLineItemId,
                    },
                ],
                [
                    'taking off more than the charge asks',
                    {
                        ...counterEntry,
                        ...onInvoice('invoice-2', corrected!.id),
                        amountNet: -19.91,
                    },
                ],
                [
                    'of a correction',
                    { ...counterEntry, ...onInvoice('invoice-3', correction!.id), amountNet: -1 },
                ],
            ] as const) {
                await assert.rejects(
                    ledger.recordCharges([refused]),
                    `a correction ${what} was written`,
                );
            }
            assert.equal((await ledger.listBySubscription(subscriptionId)).length, 2);
            assert.deepEqual(await ledger.listBySubscription(elsewhere.subscriptionId), []);
        });

        test("a discount's correction gives back part of it, and one taking more off is refused", async (t) => {
            const account = await anAccount(t, 'tenant-ledger-correction-discount');
            if (!account) return;
            const { ledger, subscriptionId, discountLineId, charge } = account;
            const [discount] = await ledger.recordCharges([
                charge({
                    source: 'discount',
                    sourceRef: 'WELCOME20',
                    contractLineItemId: discountLineId,
                    amountNet: -3.98,
                }),
            ]);
            const givenBack = counterEntryOf(discount!, {
                invoiceId: 'invoice-1',
                by: 1.99,
                reason: 'Half the month was not owed.',
                bookedAt: CORRECTED_AT,
            });

            await assert.rejects(
                ledger.recordCharges([{ ...givenBack, amountNet: -1.99 }]),
                'a correction took more off a discount',
            );
            const [written] = await ledger.recordCharges([givenBack]);

            assert.deepEqual(
                [written?.amountNet, written?.correction?.chargeId],
                [1.99, discount!.id],
            );
            assert.equal((await ledger.listBySubscription(subscriptionId)).length, 2);
        });

        // -------------------------------------------------------------
        // Invoices — numbered without a gap, each charge on one invoice
        // -------------------------------------------------------------

        /**
         * A subscriber's account (`anAccount`) with what an invoice needs: a
         * writer for its charges and a builder for an invoice of 2026 under
         * `EX` over the charges it is handed. Null where the adapter provides
         * no invoices.
         */
        async function anInvoiceAccount(
            t: TestContext,
            tenantId: string,
            given?: { subscriberId: string },
        ) {
            const invoices = harness.adapter.subscriptionInvoiceRepository;
            if (!invoices || !CONTRACT_GAPS.subscriptionInvoices.present(harness)) {
                missing(t, 'subscriptionInvoices');
                return null;
            }
            const account = await anAccount(t, tenantId, given);
            if (!account) return null;
            const { ledger, charge } = account;
            const { subscriberId, contractId } = charge();
            const parties = partiesWith(subscriberId, `${tenantId} GmbH`);
            const record = async (
                ...overrides: Partial<NewSubscriberCharge>[]
            ): Promise<SubscriberChargeRecord[]> => {
                const written = await ledger.recordCharges(overrides.map((each) => charge(each)));
                assert.equal(written.length, overrides.length, 'a charge was not recorded');
                return written;
            };
            const invoiceOf = (
                charges: readonly SubscriberChargeRecord[],
                overrides: Partial<NewSubscriptionInvoice> = {},
                treatment: TaxTreatment = INVOICE_TREATMENT,
            ): NewSubscriptionInvoice => {
                const tax = taxPerRate(
                    charges.map((each) => ({ net: each.amountNet, rate: treatment.rate })),
                );
                return {
                    numberPrefix: 'EX',
                    numberYear: 2026,
                    tenantId,
                    subscriberId,
                    subscriptionId: charges[0]?.subscriptionId ?? account.subscriptionId,
                    contractId,
                    issuedAt: new Date('2026-02-01T05:15:00.000Z'),
                    issueDate: '2026-02-01',
                    dueDate: '2026-02-15',
                    servicePeriodFrom: '2026-02-01',
                    servicePeriodUntil: '2026-02-28',
                    payment: null,
                    collectionDate: null,
                    currency: 'EUR',
                    issuer: parties.issuer!,
                    subscriber: parties.subscriber,
                    footer: [],
                    testOperation: false,
                    taxTreatment: treatment,
                    taxes: tax.rates,
                    totalNet: tax.net,
                    totalTax: tax.tax,
                    totalGross: tax.gross,
                    lines: charges.map((each, index) => ({
                        position: index + 1,
                        chargeId: each.id,
                        contractLineItemId: each.contractLineItemId,
                        title: each.source === 'discount' ? 'Welcome discount' : 'Standard',
                        origin: each.origin,
                        source: each.source,
                        periodFrom: '2026-02-01',
                        periodUntil: '2026-02-28',
                        amountNet: each.amountNet,
                        taxRate: treatment.rate,
                    })),
                    ...overrides,
                };
            };
            return { ...account, invoices, subscriberId, record, invoiceOf };
        }

        /** The charge of the month starting `month` (0 for January), booked when it starts. */
        const monthly = (month: number): Partial<NewSubscriberCharge> => ({
            periodStart: new Date(Date.UTC(2026, month, 1)),
            periodEnd: new Date(Date.UTC(2026, month + 1, 1)),
            bookedAt: new Date(Date.UTC(2026, month, 1)),
        });

        // @requirement SC-PRIC-072
        test('invoices are numbered from 1 under their prefix and year, one after the other', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-numbers');
            if (!account) return;
            const { invoices, record, invoiceOf } = account;
            const [february, march] = await record(monthly(1), monthly(2));

            const first = await invoices.issue(invoiceOf([february!]));
            const second = await invoices.issue(invoiceOf([march!]));

            assert.deepEqual(
                [first, second].map((invoice) => [invoice.number, invoice.numberSequence]),
                [
                    ['EX-2026-000001', 1],
                    ['EX-2026-000002', 2],
                ],
            );
        });

        // @requirement SC-PRIC-072
        test('a new year starts its numbers at 1 again, and the year before runs on', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-years');
            if (!account) return;
            const { invoices, record, invoiceOf } = account;
            const [february, march, april] = await record(monthly(1), monthly(2), monthly(3));

            const numbers = [
                (await invoices.issue(invoiceOf([february!]))).number,
                (await invoices.issue(invoiceOf([march!], { numberYear: 2027 }))).number,
                (await invoices.issue(invoiceOf([april!]))).number,
            ];

            assert.deepEqual(numbers, ['EX-2026-000001', 'EX-2027-000001', 'EX-2026-000002']);
        });

        // @requirement SC-PRIC-072
        test('an invoice written on a transaction that rolls back hands its number back', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-rollback');
            if (!account) return;
            const { invoices, record, invoiceOf, subscriberId } = account;
            const [february] = await record(monthly(1));

            await assert.rejects(
                harness.adapter.transactionRunner.run(async (tx) => {
                    await invoices.issue(invoiceOf([february!]), tx);
                    throw new Error('the run that issued it failed');
                }),
                /the run that issued it failed/,
            );

            assert.deepEqual(await invoices.listBySubscriber(subscriberId), []);
            assert.equal((await invoices.issue(invoiceOf([february!]))).number, 'EX-2026-000001');
        });

        // @requirement SC-PRIC-072
        test('an invoice refused on a transaction that goes on leaves nothing on it, and no number', async (t) => {
            // A caller may catch the refusal and commit what else it wrote;
            // the refused invoice must not be part of that.
            const account = await anInvoiceAccount(t, 'tenant-invoice-refused-in-tx');
            if (!account) return;
            const { invoices, record, invoiceOf, subscriberId } = account;
            const [february, march] = await record(monthly(1), monthly(2));
            await invoices.issue(invoiceOf([february!]));

            const issuedAfter = await harness.adapter.transactionRunner.run(async (tx) => {
                await assert.rejects(
                    invoices.issue(invoiceOf([march!, february!]), tx),
                    refusedAs(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CHARGE_INVOICED),
                );
                return invoices.issue(invoiceOf([march!]), tx);
            });

            assert.equal(issuedAfter.number, 'EX-2026-000002');
            assert.deepEqual(
                (await invoices.listBySubscriber(subscriberId)).map((invoice) => [
                    invoice.number,
                    invoice.lines.map((line) => line.chargeId),
                ]),
                [
                    ['EX-2026-000002', [march!.id]],
                    ['EX-2026-000001', [february!.id]],
                ],
            );
        });

        // @requirement SC-PRIC-072
        test('invoices issued at the same time take consecutive numbers', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-race');
            if (!account) return;
            const { invoices, record, invoiceOf } = account;
            const charges = await record(monthly(1), monthly(2), monthly(3), monthly(4));

            const issued = await Promise.all(
                charges.map((each) => invoices.issue(invoiceOf([each]))),
            );

            assert.deepEqual(
                issued.map((invoice) => invoice.numberSequence).sort((a, b) => a - b),
                [1, 2, 3, 4],
            );
        });

        // @requirement SC-PRIC-097
        // @requirement SC-PRIC-072
        test('a charge stands on one invoice: a second one naming it is refused and draws no number', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-once');
            if (!account) return;
            const { invoices, record, invoiceOf, subscriberId } = account;
            const [february, march] = await record(monthly(1), monthly(2));
            await invoices.issue(invoiceOf([february!]));

            await assert.rejects(
                invoices.issue(invoiceOf([march!, february!])),
                refusedAs(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CHARGE_INVOICED, {
                    chargeId: february!.id,
                }),
            );

            assert.equal((await invoices.listBySubscriber(subscriberId)).length, 1);
            assert.equal((await invoices.issue(invoiceOf([march!]))).number, 'EX-2026-000002');
        });

        // @requirement SC-PRIC-097
        test('two invoices naming the same charge at the same time: one is issued', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-once-race');
            if (!account) return;
            const { invoices, record, invoiceOf, subscriberId } = account;
            const [february, march] = await record(monthly(1), monthly(2));

            const settled = await Promise.allSettled(
                Array.from({ length: 4 }, () => invoices.issue(invoiceOf([february!]))),
            );

            const refused = settled.filter((each) => each.status === 'rejected');
            assert.equal(refused.length, 3);
            for (const each of refused) {
                refusedAs(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CHARGE_INVOICED)(each.reason);
            }
            assert.equal((await invoices.listBySubscriber(subscriberId)).length, 1);
            assert.equal((await invoices.issue(invoiceOf([march!]))).number, 'EX-2026-000002');
        });

        // @requirement SC-PRIC-072
        test('an invoice naming a charge that does not exist is refused and draws no number', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-orphan');
            if (!account) return;
            const { invoices, record, invoiceOf, subscriberId } = account;
            const [february] = await record(monthly(1));

            await assert.rejects(
                invoices.issue(
                    invoiceOf([{ ...february!, id: '00000000-0000-4000-8000-00000000c0de' }]),
                ),
            );

            assert.deepEqual(await invoices.listBySubscriber(subscriberId), []);
            assert.equal((await invoices.issue(invoiceOf([february!]))).number, 'EX-2026-000001');
        });

        // @requirement SC-PRIC-097
        test('the charges left to invoice are those on no invoice', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-left');
            if (!account) return;
            const { invoices, record, invoiceOf, subscriptionId } = account;
            const [february, march] = await record(monthly(1), monthly(2));

            await invoices.issue(invoiceOf([february!]));

            assert.deepEqual(
                (await invoices.listUninvoicedCharges(subscriptionId)).map((each) => each.id),
                [march!.id],
            );
            assert.deepEqual(await invoices.listSubscriptionsWithUninvoicedCharges({ limit: 10 }), [
                subscriptionId,
            ]);

            await invoices.issue(invoiceOf([march!]));

            assert.deepEqual(await invoices.listUninvoicedCharges(subscriptionId), []);
            assert.deepEqual(
                await invoices.listSubscriptionsWithUninvoicedCharges({ limit: 10 }),
                [],
            );
        });

        // @requirement SC-PRIC-097
        test('a correction is never left to invoice: only the cancellation that wrote it does', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-correction');
            if (!account) return;
            const { invoices, ledger, record, invoiceOf, subscriptionId } = account;
            const [february, march] = await record(monthly(1), monthly(2));
            await invoices.issue(invoiceOf([february!]));
            const [correction] = await ledger.recordCharges([
                counterEntryOf(february!, {
                    invoiceId: 'invoice-1',
                    by: 19.9,
                    reason: 'Not owed.',
                    bookedAt: new Date('2026-03-20T09:00:00.000Z'),
                }),
            ]);
            assert.ok(correction, 'the correction was not recorded');

            assert.deepEqual(
                (await invoices.listUninvoicedCharges(subscriptionId)).map((each) => each.id),
                [march!.id],
            );

            await invoices.issue(invoiceOf([march!]));

            assert.deepEqual(await invoices.listUninvoicedCharges(subscriptionId), []);
            assert.deepEqual(
                await invoices.listSubscriptionsWithUninvoicedCharges({ limit: 10 }),
                [],
                'a subscription whose only charge left is a correction was due',
            );
        });

        // @requirement SC-PRIC-048
        test('a subscription whose charges left to invoice are all zero is not due', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-zero');
            if (!account) return;
            const { invoices, record, discountLineId } = account;
            const free = 'sub-tenant-invoice-zero-free';
            const zeroBeside = 'sub-tenant-invoice-zero-beside';
            const discounted = 'sub-tenant-invoice-zero-discounted';
            const discount = {
                source: 'discount' as const,
                sourceRef: 'WELCOME100',
                contractLineItemId: discountLineId,
            };
            await record(
                { subscriptionId: free, sourceRef: free, amountNet: 0 },
                { subscriptionId: free, sourceRef: free, amountNet: 0, ...monthly(2) },
                { subscriptionId: zeroBeside, sourceRef: zeroBeside, amountNet: 0 },
                { subscriptionId: zeroBeside, ...discount, amountNet: -3.98 },
                { subscriptionId: discounted, sourceRef: discounted, amountNet: 19.9 },
                { subscriptionId: discounted, ...discount, amountNet: -19.9 },
            );

            assert.deepEqual(
                [...(await invoices.listSubscriptionsWithUninvoicedCharges({ limit: 10 }))].sort(),
                [discounted, zeroBeside].sort(),
            );
            assert.equal(
                (await invoices.listUninvoicedCharges(free)).length,
                2,
                'a zero charge stays in the journal for the invoice that may come with it',
            );
        });

        // @requirement SC-PRIC-048
        test('a zero group beside another of the same subscription does not make it due on its own', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-zero-group');
            if (!account) return;
            const { invoices, record, invoiceOf, subscriptionId } = account;
            const [february] = await record(
                { ...monthly(1), amountNet: 19.9 },
                { ...monthly(2), amountNet: 0 },
            );

            assert.deepEqual(await invoices.listSubscriptionsWithUninvoicedCharges({ limit: 10 }), [
                subscriptionId,
            ]);
            await invoices.issue(invoiceOf([february!]));

            assert.deepEqual(
                await invoices.listSubscriptionsWithUninvoicedCharges({ limit: 10 }),
                [],
            );
        });

        // @requirement SC-PRIC-048
        test('due subscriptions are read page by page, and one with only zero charges takes no place', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-due-pages');
            if (!account) return;
            const { invoices, record } = account;
            const subscription = (
                name: string,
                month: number,
                amountNet = 19.9,
            ): Partial<NewSubscriberCharge> => ({
                subscriptionId: name,
                sourceRef: name,
                amountNet,
                ...monthly(month),
            });
            await record(
                subscription('sub-page-c', 3),
                subscription('sub-page-a', 1),
                subscription('sub-page-b', 2),
                subscription('sub-page-b', 4),
                subscription('sub-page-bb', 2, 0),
            );
            const page = (after?: string) =>
                invoices.listSubscriptionsWithUninvoicedCharges({ limit: 2, after });

            assert.deepEqual(await page(), ['sub-page-a', 'sub-page-b']);
            assert.deepEqual(await page('sub-page-b'), ['sub-page-c']);
            assert.deepEqual(await page('sub-page-c'), []);
        });

        // @requirement SC-AUD-013
        // @requirement SC-PRIC-092
        // @requirement SC-PRIC-093
        test('an invoice reads back as it was written: its days, its cents, its parties, its footer and its treatment', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-exact');
            if (!account) return;
            const { invoices, record, invoiceOf, subscriberId, discountLineId } = account;
            const [plan, discount] = await record(
                { ...monthly(11), amountNet: 99_999_999.99 },
                {
                    ...monthly(11),
                    source: 'discount',
                    sourceRef: 'WELCOME20',
                    contractLineItemId: discountLineId,
                    amountNet: -3.98,
                },
            );
            const written = invoiceOf(
                [plan!, discount!],
                {
                    issuedAt: new Date('2026-12-31T23:30:00.123Z'),
                    issueDate: '2027-01-01',
                    dueDate: '2027-01-15',
                    servicePeriodFrom: '2026-12-01',
                    servicePeriodUntil: '2026-12-31',
                    numberYear: 2027,
                    testOperation: true,
                    footer: [
                        'Amtsgericht München HRB 123456 · Geschäftsführer: Erika „Muster“',
                        'IBAN DE02 1203 0000 0000 2020 51 · BIC BYLADEM1001',
                    ],
                    subscriber: {
                        customerNumber: 'K-10002',
                        legalName: 'Müller & Söhne GmbH',
                        vatId: null,
                        taxNumber: null,
                        addressLine1: 'Am Ufer 3',
                        addressLine2: 'Hinterhaus',
                        postalCode: '20095',
                        city: 'Hamburg',
                        country: 'DE',
                    },
                },
                {
                    kind: 'reverse-charge',
                    rate: 0,
                    note: 'Steuerschuldnerschaft des Leistungsempfängers',
                    adapter: { name: '@saasicat/tax-de', version: '1.0.0-rc.25' },
                },
            );

            const issued = await invoices.issue(written);
            const read = await invoices.findById(issued.id);

            assert.ok(read);
            assert.deepEqual(read, issued, 'the invoice issued is the invoice read');
            const { lines, ...head } = written;
            const { id, number, numberSequence, lines: readLines, createdAt, ...readHead } = read;
            // An invoice the run issues begins a chain of its own, was paid
            // nothing on issue, corrects none, and none of its lines stands for
            // another invoice's.
            assert.deepEqual(readHead, {
                ...head,
                chainId: id,
                chainStep: 0,
                paidOnIssue: 0,
                correction: null,
            });
            assert.deepEqual(
                readLines.map(({ id: _lineId, invoiceId: _invoiceId, ...line }) => line),
                lines.map((line) => ({ ...line, correctedPosition: null, correctsPosition: null })),
            );
            assert.ok(readLines.every((line) => line.invoiceId === id));
            assert.deepEqual([number, numberSequence], ['EX-2027-000001', 1]);
            assert.ok(createdAt instanceof Date);
            assert.equal(await invoices.findById('00000000-0000-4000-8000-000000000000'), null);
            assert.deepEqual(
                (await invoices.listBySubscriber(subscriberId)).map((each) => each.id),
                [issued.id],
            );
        });

        // @requirement SC-PRIC-028
        // @requirement SC-PRIC-046
        test('an invoice reads back how it is paid: a direct debit with its mandate and the day it is collected, a card, or nothing', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-payment');
            if (!account) return;
            const { invoices, record, invoiceOf } = account;
            const [february, march, april] = await record(monthly(1), monthly(2), monthly(3));
            const debit: SubscriptionInvoicePayment = {
                paymentMethodId: 'payment-method-debit',
                gatewayAccount: 'stripe-main',
                type: 'sepa_debit',
                brand: null,
                last4: '3000',
                mandateReference: 'MANDAT-Ä-0001',
            };
            const card: SubscriptionInvoicePayment = {
                paymentMethodId: 'payment-method-card',
                gatewayAccount: 'stripe-main',
                type: 'card',
                brand: 'visa',
                last4: '4242',
                mandateReference: null,
            };

            const issued = [
                await invoices.issue(
                    invoiceOf([february!], {
                        payment: debit,
                        collectionDate: '2026-02-03',
                        dueDate: '2026-02-03',
                    }),
                ),
                await invoices.issue(invoiceOf([march!], { payment: card })),
                await invoices.issue(invoiceOf([april!])),
            ];

            assert.deepEqual(
                issued.map((invoice) => [invoice.payment, invoice.collectionDate, invoice.dueDate]),
                [
                    [debit, '2026-02-03', '2026-02-03'],
                    [card, null, '2026-02-15'],
                    [null, null, '2026-02-15'],
                ],
            );
            for (const invoice of issued) {
                assert.deepEqual(await invoices.findById(invoice.id), invoice);
            }
        });

        test("a subscriber's invoices come back latest number first, each with its lines in order", async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-list');
            if (!account) return;
            const { invoices, record, invoiceOf, subscriberId, discountLineId } = account;
            const [february, discount, march] = await record(
                monthly(1),
                {
                    ...monthly(1),
                    source: 'discount',
                    sourceRef: 'WELCOME20',
                    contractLineItemId: discountLineId,
                    amountNet: -3.98,
                },
                monthly(2),
            );
            await invoices.issue(invoiceOf([discount!, february!]));
            await invoices.issue(invoiceOf([march!]));

            const listed = await invoices.listBySubscriber(subscriberId);

            assert.deepEqual(
                listed.map((invoice) => [
                    invoice.number,
                    invoice.lines.map((line) => line.chargeId),
                ]),
                [
                    ['EX-2026-000002', [march!.id]],
                    ['EX-2026-000001', [discount!.id, february!.id]],
                ],
            );
            assert.deepEqual(await invoices.listBySubscriber('no-such-subscriber'), []);
        });

        // @requirement SC-PRIC-024
        test('the prefixes invoices were issued under are listed, two at most', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-prefixes');
            if (!account) return;
            const { invoices, record, invoiceOf } = account;
            const [february, march, april] = await record(monthly(1), monthly(2), monthly(3));

            assert.deepEqual(await invoices.listIssuedNumberPrefixes(), []);
            await invoices.issue(invoiceOf([february!]));
            assert.deepEqual(await invoices.listIssuedNumberPrefixes(), ['EX']);
            await invoices.issue(invoiceOf([march!], { numberPrefix: 'AB' }));
            await invoices.issue(invoiceOf([april!], { numberPrefix: 'ZZ' }));

            const prefixes = await invoices.listIssuedNumberPrefixes();
            assert.equal(prefixes.length, 2);
            assert.ok(prefixes.every((prefix) => ['AB', 'EX', 'ZZ'].includes(prefix)));
        });

        test('no operation is named where no invoice was issued', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-no-operation');
            if (!account) return;

            assert.deepEqual(await account.invoices.issuedOperations(), {
                test: false,
                live: false,
            });
        });

        for (const testOperation of [true, false]) {
            const operation = testOperation ? 'test' : 'live';
            test(`the ${operation} operation alone is named where only its invoices were issued`, async (t) => {
                const account = await anInvoiceAccount(t, `tenant-invoice-${operation}-operation`);
                if (!account) return;
                const { invoices, record, invoiceOf } = account;
                const [february, march] = await record(monthly(1), monthly(2));

                await invoices.issue(invoiceOf([february!], { testOperation }));
                await invoices.issue(invoiceOf([march!], { testOperation }));

                assert.deepEqual(await invoices.issuedOperations(), {
                    test: testOperation,
                    live: !testOperation,
                });
            });
        }

        test('both operations are named where invoices of both were issued', async (t) => {
            const account = await anInvoiceAccount(t, 'tenant-invoice-both-operations');
            if (!account) return;
            const { invoices, record, invoiceOf } = account;
            const [february, march] = await record(monthly(1), monthly(2));

            await invoices.issue(invoiceOf([february!], { testOperation: true }));
            await invoices.issue(invoiceOf([march!], { testOperation: false }));

            assert.deepEqual(await invoices.issuedOperations(), { test: true, live: true });
        });

        // -------------------------------------------------------------
        // An invoice's document — its checksum recorded once, archived once
        // -------------------------------------------------------------

        /** A rendering as the invoice run records it, before its file is archived. */
        const renderingOf = (checksum: string) => ({
            checksum,
            mediaType: 'application/pdf',
            fileName: 'EX-2026-000001.pdf',
            size: 2048,
            renderedAt: new Date('2026-02-01T05:16:00.000Z'),
        });
        const CHECKSUM = 'a'.repeat(64);
        const OTHER_CHECKSUM = 'b'.repeat(64);

        /** Issued invoices of one account, `count` of them, one charge each. Null without invoices. */
        async function issuedInvoices(t: TestContext, tenantId: string, count = 1) {
            const account = await anInvoiceAccount(t, tenantId);
            if (!account) return null;
            const charges = await account.record(
                ...Array.from({ length: count }, (_, index) => monthly(index + 1)),
            );
            const issued = [];
            for (const charge of charges) {
                issued.push(await account.invoices.issue(account.invoiceOf([charge])));
            }
            return { ...account, issued };
        }

        // @requirement SC-AUD-019
        test("an invoice's rendering is recorded once, and another checksum for it is refused", async (t) => {
            const account = await issuedInvoices(t, 'tenant-document-once');
            if (!account) return;
            const { invoices, issued } = account;
            const [invoice] = issued;

            const first = await invoices.recordRendering(invoice!.id, renderingOf(CHECKSUM));
            const again = await invoices.recordRendering(invoice!.id, {
                ...renderingOf(CHECKSUM),
                renderedAt: new Date('2026-02-01T05:31:00.000Z'),
            });

            assert.deepEqual(again, first, 'a second recording of the same file changed the first');
            await assert.rejects(
                invoices.recordRendering(invoice!.id, renderingOf(OTHER_CHECKSUM)),
                refusedAs(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_DOCUMENT_CHANGED, {
                    invoiceId: invoice!.id,
                    recorded: CHECKSUM,
                    rendered: OTHER_CHECKSUM,
                }),
            );
            assert.deepEqual(await invoices.findDocument(invoice!.id), first);
            assert.deepEqual(first, {
                invoiceId: invoice!.id,
                ...renderingOf(CHECKSUM),
                archivedAt: null,
                deliveryClaimedAt: null,
                deliveredAt: null,
                deliveredTo: null,
            });
        });

        test("an invoice's rendering written on a transaction that rolls back is undone with it", async (t) => {
            const account = await issuedInvoices(t, 'tenant-document-rollback');
            if (!account) return;
            const { invoices, issued } = account;
            const [invoice] = issued;

            await assert.rejects(
                harness.adapter.transactionRunner.run(async (tx) => {
                    await invoices.recordRendering(invoice!.id, renderingOf(CHECKSUM), tx);
                    throw new Error('the run that rendered it failed');
                }),
                /the run that rendered it failed/,
            );

            assert.equal(await invoices.findDocument(invoice!.id), null);
            assert.equal(
                (await invoices.recordRendering(invoice!.id, renderingOf(OTHER_CHECKSUM))).checksum,
                OTHER_CHECKSUM,
            );
        });

        // @requirement SC-AUD-019 — An archived invoice is checked against the checksum of the file it was issued as
        test("an invoice's rendering is replaced only in place of the one recorded, and only while nothing is archived", async (t) => {
            const account = await issuedInvoices(t, 'tenant-document-replace');
            if (!account) return;
            const { invoices, issued } = account;
            const [invoice] = issued;
            const renderedAgain = new Date('2026-02-01T05:31:00.000Z');
            await invoices.recordRendering(invoice!.id, renderingOf(CHECKSUM));

            assert.equal(
                await invoices.replaceRendering(
                    invoice!.id,
                    renderingOf(OTHER_CHECKSUM),
                    OTHER_CHECKSUM,
                ),
                null,
                'a rendering was replaced in place of one not recorded',
            );
            const replaced = await invoices.replaceRendering(
                invoice!.id,
                { ...renderingOf(OTHER_CHECKSUM), size: 4096, renderedAt: renderedAgain },
                CHECKSUM,
            );
            assert.deepEqual(replaced, {
                invoiceId: invoice!.id,
                ...renderingOf(OTHER_CHECKSUM),
                size: 4096,
                renderedAt: renderedAgain,
                archivedAt: null,
                deliveryClaimedAt: null,
                deliveredAt: null,
                deliveredTo: null,
            });
            assert.deepEqual(await invoices.findDocument(invoice!.id), replaced);

            await invoices.markArchived(invoice!.id, renderedAgain, OTHER_CHECKSUM);
            assert.equal(
                await invoices.replaceRendering(invoice!.id, renderingOf(CHECKSUM), OTHER_CHECKSUM),
                null,
                'an archived rendering was replaced',
            );
            assert.equal((await invoices.findDocument(invoice!.id))!.checksum, OTHER_CHECKSUM);
        });

        // @requirement SC-AUD-019 — An archived invoice is checked against the checksum of the file it was issued as
        test("of two runs replacing an invoice's rendering at once, one does", async (t) => {
            const account = await issuedInvoices(t, 'tenant-document-replace-race');
            if (!account) return;
            const { invoices, issued } = account;
            const [invoice] = issued;
            await invoices.recordRendering(invoice!.id, renderingOf(CHECKSUM));

            const outcomes = await Promise.all(
                ['c', 'd', 'e'].map((digit) =>
                    invoices.replaceRendering(invoice!.id, renderingOf(digit.repeat(64)), CHECKSUM),
                ),
            );

            const won = outcomes.filter((record) => record !== null);
            assert.equal(won.length, 1, JSON.stringify(outcomes));
            assert.equal((await invoices.findDocument(invoice!.id))!.checksum, won[0]!.checksum);
        });

        test('a rendering for an invoice that does not exist is refused', async (t) => {
            const account = await issuedInvoices(t, 'tenant-document-orphan', 0);
            if (!account) return;

            await assert.rejects(
                account.invoices.recordRendering(NO_SUCH_VERSION, renderingOf(CHECKSUM)),
            );
            assert.equal(await account.invoices.findDocument(NO_SUCH_VERSION), null);
        });

        /** The moments of one mailing: a claim, the lease it is held under, and its record. */
        const CLAIMED_AT = new Date('2026-02-01T05:18:00.000Z');
        const LEASE_START = new Date('2026-02-01T05:03:00.000Z');
        const DELIVERY = {
            claimedAt: CLAIMED_AT,
            at: new Date('2026-02-01T05:18:30.000Z'),
            to: 'billing@example.com',
        };

        /** An issued invoice, rendered and archived. Null without invoices. */
        async function anArchivedInvoice(t: TestContext, tenantId: string) {
            const account = await issuedInvoices(t, tenantId);
            if (!account) return null;
            const [invoice] = account.issued;
            await account.invoices.recordRendering(invoice!.id, renderingOf(CHECKSUM));
            await account.invoices.markArchived(
                invoice!.id,
                new Date('2026-02-01T05:17:00.000Z'),
                CHECKSUM,
            );
            return { invoices: account.invoices, invoiceId: invoice!.id };
        }

        // @requirement SC-PRIC-033
        // @requirement SC-PRIC-094
        test('an invoice is archived once, and handed to the mail once, only after it is archived', async (t) => {
            const account = await issuedInvoices(t, 'tenant-document-marks');
            if (!account) return;
            const { invoices, issued } = account;
            const [invoice] = issued;
            const archivedAt = new Date('2026-02-01T05:17:00.000Z');
            await invoices.recordRendering(invoice!.id, renderingOf(CHECKSUM));

            assert.equal(
                await invoices.claimDelivery(invoice!.id, CLAIMED_AT, LEASE_START),
                false,
                'an invoice not archived was claimed for the mail',
            );
            assert.equal(await invoices.markDelivered(invoice!.id, DELIVERY), false);
            assert.equal(
                await invoices.markArchived(invoice!.id, archivedAt, OTHER_CHECKSUM),
                false,
                'a file other than the recorded one was confirmed',
            );
            assert.equal(await invoices.markArchived(invoice!.id, archivedAt, CHECKSUM), true);
            assert.equal(
                await invoices.markArchived(
                    invoice!.id,
                    new Date('2026-02-02T00:00:00.000Z'),
                    CHECKSUM,
                ),
                false,
            );
            assert.equal(await invoices.claimDelivery(invoice!.id, CLAIMED_AT, LEASE_START), true);
            assert.equal(await invoices.markDelivered(invoice!.id, DELIVERY), true);
            assert.equal(
                await invoices.markDelivered(invoice!.id, { ...DELIVERY, to: 'other@example.com' }),
                false,
            );
            assert.equal(
                await invoices.claimDelivery(
                    invoice!.id,
                    new Date('2026-02-02T00:00:00.000Z'),
                    archivedAt,
                ),
                false,
                'a delivered invoice was claimed again',
            );

            const document = await invoices.findDocument(invoice!.id);
            assert.deepEqual(
                [
                    document!.archivedAt,
                    document!.deliveryClaimedAt,
                    document!.deliveredAt,
                    document!.deliveredTo,
                ],
                [archivedAt, CLAIMED_AT, DELIVERY.at, DELIVERY.to],
            );
        });

        // @requirement SC-PRIC-094
        test("an invoice's mail held by a fresh claim is not taken, and one held by a stale claim is", async (t) => {
            const archived = await anArchivedInvoice(t, 'tenant-delivery-lease');
            if (!archived) return;
            const { invoices, invoiceId } = archived;
            const later = new Date('2026-02-01T05:33:00.000Z');
            await invoices.claimDelivery(invoiceId, CLAIMED_AT, LEASE_START);

            // A claim taken exactly when the lease starts still holds; one a
            // millisecond older is stale.
            assert.equal(await invoices.claimDelivery(invoiceId, later, CLAIMED_AT), false);
            assert.equal(
                await invoices.claimDelivery(invoiceId, later, new Date(CLAIMED_AT.getTime() + 1)),
                true,
            );

            // The run whose claim went stale can neither record the mail nor let it go.
            assert.equal(await invoices.markDelivered(invoiceId, DELIVERY), false);
            await invoices.releaseDelivery(invoiceId, CLAIMED_AT);
            assert.deepEqual((await invoices.findDocument(invoiceId))!.deliveryClaimedAt, later);
            assert.equal(
                await invoices.markDelivered(invoiceId, { ...DELIVERY, claimedAt: later }),
                true,
            );
        });

        // @requirement SC-PRIC-094
        test("an invoice's mail let go is taken by the next run at once, and a delivered one stays delivered", async (t) => {
            const archived = await anArchivedInvoice(t, 'tenant-delivery-release');
            if (!archived) return;
            const { invoices, invoiceId } = archived;
            const next = new Date('2026-02-01T05:33:00.000Z');
            await invoices.claimDelivery(invoiceId, CLAIMED_AT, LEASE_START);

            await invoices.releaseDelivery(invoiceId, CLAIMED_AT);
            assert.equal((await invoices.findDocument(invoiceId))!.deliveryClaimedAt, null);
            assert.equal(await invoices.claimDelivery(invoiceId, next, LEASE_START), true);

            await invoices.markDelivered(invoiceId, { ...DELIVERY, claimedAt: next });
            await invoices.releaseDelivery(invoiceId, next);
            const document = await invoices.findDocument(invoiceId);
            assert.deepEqual(
                [document!.deliveryClaimedAt, document!.deliveredAt],
                [next, DELIVERY.at],
            );
        });

        // @requirement SC-PRIC-094
        test("of concurrent claims on an invoice's mail exactly one holds it", async (t) => {
            const archived = await anArchivedInvoice(t, 'tenant-delivery-race');
            if (!archived) return;
            const { invoices, invoiceId } = archived;

            const claims = await Promise.all(
                Array.from({ length: 5 }, (_, index) =>
                    invoices.claimDelivery(
                        invoiceId,
                        new Date(CLAIMED_AT.getTime() + index),
                        LEASE_START,
                    ),
                ),
            );

            assert.equal(claims.filter(Boolean).length, 1, JSON.stringify(claims));
        });

        // @requirement SC-PRIC-033
        test('the invoices waiting for their document, and for the mail, are read page by page', async (t) => {
            const account = await issuedInvoices(t, 'tenant-document-waiting', 4);
            if (!account) return;
            const { invoices, issued } = account;
            const ids = issued.map((invoice) => invoice.id).sort();
            const [unrendered, rendered, archived, delivered] = ids as [
                string,
                string,
                string,
                string,
            ];
            const at = new Date('2026-02-01T05:17:00.000Z');
            for (const id of [rendered, archived, delivered]) {
                await invoices.recordRendering(id, renderingOf(CHECKSUM));
            }
            for (const id of [archived, delivered]) await invoices.markArchived(id, at, CHECKSUM);
            // Held by a run, and still waiting for the mail.
            await invoices.claimDelivery(archived, at, LEASE_START);
            await invoices.claimDelivery(delivered, at, LEASE_START);
            await invoices.markDelivered(delivered, {
                claimedAt: at,
                at,
                to: 'billing@example.com',
            });

            assert.deepEqual(await invoices.listAwaitingDocument({ limit: 10 }), [
                unrendered,
                rendered,
            ]);
            assert.deepEqual(await invoices.listAwaitingDocument({ limit: 1 }), [unrendered]);
            assert.deepEqual(
                await invoices.listAwaitingDocument({ limit: 10, after: unrendered }),
                [rendered],
            );
            assert.deepEqual(await invoices.listAwaitingDelivery({ limit: 10 }), [archived]);
            assert.deepEqual(
                await invoices.listAwaitingDelivery({ limit: 10, after: archived }),
                [],
            );
        });

        // @requirement SC-AUD-014 — An invoice downloaded later is the document that was issued, not a new rendering
        test('the invoices whose document is archived are read out of those asked for', async (t) => {
            const account = await issuedInvoices(t, 'tenant-documents-archived', 3);
            if (!account) return;
            const { invoices, issued } = account;
            const [unrendered, rendered, archived] = issued.map((invoice) => invoice.id);
            for (const id of [rendered, archived]) {
                await invoices.recordRendering(id!, renderingOf(CHECKSUM));
            }
            await invoices.markArchived(archived!, LEASE_START, CHECKSUM);

            assert.deepEqual(
                await invoices.listArchivedDocuments([
                    unrendered!,
                    rendered!,
                    archived!,
                    archived!,
                    NO_SUCH_VERSION,
                ]),
                [archived],
            );
            assert.deepEqual(await invoices.listArchivedDocuments([]), []);
        });

        // -------------------------------------------------------------
        // Collections — one attempt not settled per invoice, and its outcome once
        // -------------------------------------------------------------

        /** The card an invoice collected by card records. */
        const CARD: SubscriptionInvoicePayment = {
            paymentMethodId: 'payment-method-card',
            gatewayAccount: 'stripe-main',
            type: 'card',
            brand: 'visa',
            last4: '4242',
            mandateReference: null,
        };

        /** The direct debit an invoice collected by one records. */
        const DEBIT: SubscriptionInvoicePayment = {
            paymentMethodId: 'payment-method-debit',
            gatewayAccount: 'stripe-main',
            type: 'sepa_debit',
            brand: null,
            last4: '3000',
            mandateReference: 'MANDAT-0001',
        };

        /** The moment a run starts an attempt, and the attempt it starts for `invoiceId`. */
        const STARTED_AT = new Date('2026-02-01T05:20:00.000Z');
        const attemptOf = (
            invoiceId: string,
            at = STARTED_AT,
            gatewayAccount = 'stripe-main',
        ): NewInvoiceCollection => ({
            invoiceId,
            gatewayAccount,
            paymentMethodId: 'payment-method-card',
            paymentMethodType: 'card',
            customerRef: 'cus_1',
            paymentMethodRef: 'pm_1',
            invoiceNumber: 'EX-2026-000001',
            currency: 'EUR',
            at,
        });

        /** The attempt a run plans for `invoiceId` after attempt `after`, collected from `collectOn`. */
        const planOf = (
            invoiceId: string,
            {
                after = 0,
                collectOn = '2026-02-22',
                paymentMethodType = 'card',
            }: {
                after?: number;
                collectOn?: string;
                paymentMethodType?: 'card' | 'sepa_debit';
            } = {},
        ): PlannedInvoiceCollection => ({
            invoiceId,
            after,
            gatewayAccount: 'stripe-main',
            paymentMethodId: `payment-method-${paymentMethodType}`,
            paymentMethodType,
            customerRef: 'cus_1',
            paymentMethodRef: 'pm_1',
            invoiceNumber: 'EX-2026-000001',
            currency: 'EUR',
            collectOn,
        });

        /** What a failed attempt records. */
        const FAILURE = {
            status: 'failed' as const,
            paymentRef: 'pi_1',
            reason: 'insufficient-funds' as const,
            gatewayCode: 'insufficient_funds',
        };

        /**
         * A subscriber's invoices to collect, each issued with `payment` and
         * `collectionDate` and handed to the mail unless `delivered` is false.
         * Null where the adapter provides no collections.
         */
        async function collectable(
            t: TestContext,
            tenantId: string,
            invoices: Array<{
                payment?: SubscriptionInvoicePayment | null;
                collectionDate?: string | null;
                delivered?: boolean;
            }> = [{}],
            given?: { subscriberId: string },
        ) {
            const collections = harness.adapter.invoiceCollectionRepository;
            if (!collections || !CONTRACT_GAPS.invoiceCollections.present(harness)) {
                missing(t, 'invoiceCollections');
                return null;
            }
            const account = await anInvoiceAccount(t, tenantId, given);
            if (!account) return null;
            const charges = await account.record(...invoices.map((_, index) => monthly(index + 1)));
            const ids: string[] = [];
            for (const [index, wanted] of invoices.entries()) {
                const collectionDate = wanted.collectionDate ?? null;
                const issued = await account.invoices.issue(
                    account.invoiceOf([charges[index]!], {
                        payment: wanted.payment === undefined ? CARD : wanted.payment,
                        collectionDate,
                        dueDate: collectionDate ?? '2026-02-15',
                    }),
                );
                await account.invoices.recordRendering(issued.id, renderingOf(CHECKSUM));
                await account.invoices.markArchived(issued.id, STARTED_AT, CHECKSUM);
                if (wanted.delivered !== false) {
                    await account.invoices.claimDelivery(issued.id, STARTED_AT, STARTED_AT);
                    await account.invoices.markDelivered(issued.id, {
                        claimedAt: STARTED_AT,
                        at: STARTED_AT,
                        to: 'billing@example.com',
                    });
                }
                ids.push(issued.id);
            }
            return { ...account, collections, ids };
        }

        // @requirement SC-PRIC-099
        // @requirement SC-PRIC-028
        test('an invoice is due once it was mailed: by card at once, by direct debit from the day it announced, until it has an attempt', async (t) => {
            const account = await collectable(t, 'tenant-collect-due', [
                {},
                { delivered: false },
                { payment: DEBIT, collectionDate: '2026-02-15' },
                { payment: null },
            ]);
            if (!account) return;
            const { collections, ids } = account;
            const [byCard, notMailed, byDebit] = ids;
            const due = (today: string) =>
                collections
                    .listDue(today, { limit: 10 })
                    .then((found) => found.filter((id) => ids.includes(id)).sort());

            assert.deepEqual(await due('2026-02-14'), [byCard!].sort());
            assert.deepEqual(await due('2026-02-15'), [byCard!, byDebit!].sort());
            assert.ok(
                !(await due('2026-12-31')).includes(notMailed!),
                'an invoice not mailed is due',
            );

            await collections.startAttempt(attemptOf(byCard!));

            assert.deepEqual(await due('2026-02-15'), [byDebit!]);
        });

        // @requirement SC-PRIC-099
        test('an invoice issued without a payment method is due once its subscriber has one in use, mailed, until it has an attempt', async (t) => {
            const account = await collectable(t, 'tenant-collect-entered', [
                { payment: null },
                { payment: null, delivered: false },
            ]);
            if (!account) return;
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            if (!methods) return;
            const { collections, ids, subscriberId } = account;
            const [mailed, notMailed] = ids;
            const due = () =>
                collections
                    .listDue('2026-02-01', { limit: 50 })
                    .then((found) => found.filter((id) => ids.includes(id)));
            assert.deepEqual(await due(), [], 'due with no payment method in use');

            await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_entered', '2026-02-02T10:00:00.000Z'),
            );

            assert.deepEqual(await due(), [mailed!], `due: ${notMailed} before it was mailed`);
            await collections.plan(planOf(mailed!));
            assert.deepEqual(await due(), [], 'due with an attempt planned');
        });

        test('the invoices due are read page by page', async (t) => {
            const account = await collectable(t, 'tenant-collect-pages', [{}, {}, {}]);
            if (!account) return;
            const { collections, ids } = account;
            const sorted = [...ids].sort();

            const first = await collections.listDue('2026-02-15', { limit: 2 });
            const rest = await collections.listDue('2026-02-15', { limit: 2, after: first.at(-1) });

            assert.deepEqual(
                [...first, ...rest].filter((id) => ids.includes(id)),
                sorted,
            );
            assert.equal(first.length, 2);
        });

        // @requirement SC-PRIC-034
        test('an attempt is numbered from 1 under its key and written as submitted with what its request carries', async (t) => {
            const account = await collectable(t, 'tenant-collect-start');
            if (!account) return;
            const { collections, ids, invoices } = account;
            const [invoiceId] = ids;
            const gross = (await invoices.findById(invoiceId!))!.totalGross;

            const started = await collections.startAttempt(attemptOf(invoiceId!));

            assert.ok(started);
            const { id, ...rest } = started;
            assert.deepEqual(rest, {
                invoiceId,
                attempt: 1,
                attemptKey: collectionAttemptKey(invoiceId!, 1),
                gatewayAccount: 'stripe-main',
                paymentMethodId: 'payment-method-card',
                paymentMethodType: 'card',
                customerRef: 'cus_1',
                paymentMethodRef: 'pm_1',
                invoiceNumber: 'EX-2026-000001',
                // What the invoice owes, which the store reads in its turn.
                amount: gross,
                currency: 'EUR',
                status: 'SUBMITTED',
                paymentRef: null,
                failureReason: null,
                failureCode: null,
                submittedAt: STARTED_AT,
                heldAt: STARTED_AT,
                resolvedAt: null,
                collectOn: null,
                announcedAt: null,
                followedUpAt: null,
            });
            assert.deepEqual(await collections.findById(id), started);
            assert.deepEqual(await collections.listByInvoice(invoiceId!), [started]);
            assert.equal(await collections.findById(NO_SUCH_VERSION), null);
        });

        // @requirement SC-PRIC-034
        // @requirement SC-PRIC-101
        test('the first attempt is started once, and never beside another; after a failure the next is planned, numbered 2', async (t) => {
            const account = await collectable(t, 'tenant-collect-one-open');
            if (!account) return;
            const { collections, ids } = account;
            const [invoiceId] = ids;
            const first = await collections.startAttempt(attemptOf(invoiceId!));

            assert.equal(await collections.startAttempt(attemptOf(invoiceId!)), null);
            await collections.recordOutcome(
                first!.id,
                { status: 'pending', paymentRef: 'pi_1' },
                STARTED_AT,
            );
            assert.equal(await collections.startAttempt(attemptOf(invoiceId!)), null);
            await collections.recordOutcome(
                first!.id,
                {
                    status: 'failed',
                    paymentRef: 'pi_1',
                    reason: 'insufficient-funds',
                    gatewayCode: 'insufficient_funds',
                },
                STARTED_AT,
            );

            assert.equal(
                await collections.startAttempt(attemptOf(invoiceId!)),
                null,
                'a first attempt was started after one failed',
            );
            const planned = await collections.plan(planOf(invoiceId!, { after: 1 }));
            assert.deepEqual(
                [planned?.attempt, planned?.attemptKey],
                [2, collectionAttemptKey(invoiceId!, 2)],
            );
            const second = await collections.submitPlanned(planned!.id, STARTED_AT);
            await collections.recordOutcome(
                second!.id,
                { status: 'succeeded', paymentRef: 'pi_2', amountCents: 2368, currency: 'EUR' },
                STARTED_AT,
            );
            assert.equal(await collections.plan(planOf(invoiceId!, { after: 2 })), null);
            assert.deepEqual(
                (await collections.listByInvoice(invoiceId!)).map((each) => [
                    each.attempt,
                    each.status,
                ]),
                [
                    [1, 'FAILED'],
                    [2, 'SUCCEEDED'],
                ],
            );
        });

        // @requirement SC-PRIC-034
        // @requirement SC-PRIC-036
        test('attempts started at the same time for one invoice: one is, and the others are told', async (t) => {
            const account = await collectable(t, 'tenant-collect-race');
            if (!account) return;
            const { collections, ids } = account;
            const [invoiceId] = ids;

            const started = await Promise.all(
                Array.from({ length: 5 }, () => collections.startAttempt(attemptOf(invoiceId!))),
            );

            assert.equal(started.filter((each) => each !== null).length, 1);
            assert.equal((await collections.listByInvoice(invoiceId!)).length, 1);
        });

        // @requirement SC-PRIC-036
        test('an attempt is started in the invoice’s turn: a second waits for the first transaction, then is told', async (t) => {
            const { adapter } = harness;
            if (!adapter.capabilities.transactions || !adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const account = await collectable(t, 'tenant-collect-turn');
            if (!account) return;
            const { collections, ids } = account;
            const [invoiceId] = ids;

            const sections: Array<{ enter: number; exit: number; started: boolean }> = [];
            const critical = (tx: TransactionContext) =>
                collections.startAttempt(attemptOf(invoiceId!), tx).then(async (started) => {
                    const enter = Date.now();
                    await sleep(LOCK_HOLD_MS);
                    sections.push({ enter, exit: Date.now(), started: started !== null });
                });

            await Promise.all([
                adapter.transactionRunner.run(critical),
                adapter.transactionRunner.run(critical),
            ]);

            sections.sort((a, b) => a.enter - b.enter);
            assert.deepEqual(
                sections.map((each) => each.started),
                [true, false],
            );
            assert.ok(
                sections[1]!.enter >= sections[0]!.exit,
                'the second attempt was decided before the first transaction ended',
            );
        });

        test('an attempt started on a transaction that rolls back is gone, and the invoice is due again', async (t) => {
            const account = await collectable(t, 'tenant-collect-rollback');
            if (!account) return;
            const { collections, ids } = account;
            const [invoiceId] = ids;

            await assert.rejects(
                harness.adapter.transactionRunner.run(async (tx) => {
                    await collections.startAttempt(attemptOf(invoiceId!), tx);
                    throw new Error('the request was never sent');
                }),
                /never sent/,
            );

            assert.deepEqual(await collections.listByInvoice(invoiceId!), []);
            assert.ok(
                (await collections.listDue('2026-02-15', { limit: 50 })).includes(invoiceId!),
            );
        });

        test('an attempt for an invoice that does not exist is refused', async (t) => {
            const account = await collectable(t, 'tenant-collect-orphan', []);
            if (!account) return;

            await assert.rejects(account.collections.startAttempt(attemptOf(NO_SUCH_VERSION)));
        });

        // @requirement SC-PRIC-034
        test('an outcome is recorded once: a direct debit on its way stays open, and an answer to a settled attempt changes nothing', async (t) => {
            const account = await collectable(t, 'tenant-collect-outcome');
            if (!account) return;
            const { collections, ids } = account;
            const [invoiceId] = ids;
            const attempt = await collections.startAttempt(attemptOf(invoiceId!));
            const settledAt = new Date('2026-02-07T05:00:00.000Z');

            assert.equal(
                await collections.recordOutcome(
                    attempt!.id,
                    { status: 'pending', paymentRef: 'pi_1' },
                    STARTED_AT,
                ),
                true,
            );
            const pending = await collections.findById(attempt!.id);
            assert.deepEqual(
                [pending!.status, pending!.paymentRef, pending!.resolvedAt],
                ['PENDING', 'pi_1', null],
            );

            const failure = {
                status: 'failed' as const,
                paymentRef: 'pi_1',
                reason: 'mandate-invalid' as const,
                gatewayCode: 'debit_not_authorized',
            };
            assert.equal(await collections.recordOutcome(attempt!.id, failure, settledAt), true);
            assert.equal(
                await collections.recordOutcome(
                    attempt!.id,
                    { status: 'pending', paymentRef: 'pi_1' },
                    new Date('2026-02-08T05:00:00.000Z'),
                ),
                false,
                'an answer changed a settled attempt',
            );
            const settled = await collections.findById(attempt!.id);
            assert.deepEqual(
                [
                    settled!.status,
                    settled!.failureReason,
                    settled!.failureCode,
                    settled!.resolvedAt,
                ],
                ['FAILED', 'mandate-invalid', 'debit_not_authorized', settledAt],
            );
        });

        // @requirement SC-PRIC-030
        test('the accounts attempts not settled were sent to are listed, each once, and a settled one is not', async (t) => {
            const account = await collectable(t, 'tenant-collect-accounts', [{}, {}, {}, {}]);
            if (!account) return;
            const { collections, ids } = account;
            const [first, second, third, fourth] = ids;
            const pending = await collections.startAttempt(attemptOf(first!));
            await collections.startAttempt(attemptOf(second!));
            const settled = await collections.startAttempt(
                attemptOf(third!, STARTED_AT, 'stripe-old'),
            );
            await collections.recordOutcome(
                pending!.id,
                { status: 'pending', paymentRef: 'pi_1' },
                STARTED_AT,
            );
            await collections.recordOutcome(
                settled!.id,
                { status: 'succeeded', paymentRef: 'pi_3', amountCents: 2368, currency: 'EUR' },
                STARTED_AT,
            );

            assert.deepEqual(await collections.accountsInUse(), ['stripe-main']);

            await collections.startAttempt(attemptOf(fourth!, STARTED_AT, 'stripe-old'));

            assert.deepEqual(await collections.accountsInUse(), ['stripe-main', 'stripe-old']);
        });

        test('the payment method types of attempts that are open are listed, each once — planned or sent —, and a settled one is not', async (t) => {
            const account = await collectable(t, 'tenant-collect-types', [{}, {}, {}, {}, {}]);
            if (!account) return;
            const { collections, ids } = account;
            const [first, second, third, fourth, fifth] = ids;
            const byDebit = (invoiceId: string): NewInvoiceCollection => ({
                ...attemptOf(invoiceId),
                paymentMethodId: 'payment-method-debit',
                paymentMethodType: 'sepa_debit',
                paymentMethodRef: 'pm_debit',
            });

            assert.deepEqual(await collections.typesInUse(), []);

            // Two direct debits that are settled — one paid, one failed — and
            // two card attempts on their way.
            const settled = await collections.startAttempt(byDebit(first!));
            await collections.recordOutcome(
                settled!.id,
                { status: 'succeeded', paymentRef: 'pi_1', amountCents: 2368, currency: 'EUR' },
                STARTED_AT,
            );
            const failed = await collections.startAttempt(byDebit(fifth!));
            await collections.recordOutcome(failed!.id, FAILURE, STARTED_AT);
            const pending = await collections.startAttempt(attemptOf(second!));
            await collections.recordOutcome(
                pending!.id,
                { status: 'pending', paymentRef: 'pi_2' },
                STARTED_AT,
            );
            await collections.startAttempt(attemptOf(third!));

            assert.deepEqual(await collections.typesInUse(), ['card']);

            // A direct debit planned for the day it announced, not sent yet:
            // the payment it brings is still to come.
            await collections.plan(planOf(fourth!, { paymentMethodType: 'sepa_debit' }));

            assert.deepEqual(await collections.typesInUse(), ['card', 'sepa_debit']);
        });

        // @requirement SC-PRIC-034
        test('an attempt not settled is taken on again once its hold is old enough, by one run, and listed until then', async (t) => {
            const account = await collectable(t, 'tenant-collect-hold', [{}, {}, {}]);
            if (!account) return;
            const { collections, ids } = account;
            const [submitted, pending, settled] = await Promise.all(
                ids.map((invoiceId) => collections.startAttempt(attemptOf(invoiceId))),
            );
            await collections.recordOutcome(
                pending!.id,
                { status: 'pending', paymentRef: 'pi_2' },
                STARTED_AT,
            );
            await collections.recordOutcome(
                settled!.id,
                { status: 'succeeded', paymentRef: 'pi_3', amountCents: 2368, currency: 'EUR' },
                STARTED_AT,
            );
            const later = new Date(STARTED_AT.getTime() + 1);
            const mine = (found: string[]) =>
                found.filter((id) => [submitted, pending, settled].some((a) => a!.id === id));

            assert.deepEqual(
                mine(
                    await collections.listUnsettled(
                        { submittedBefore: STARTED_AT, pendingBefore: STARTED_AT },
                        { limit: 50 },
                    ),
                ),
                [],
                'an attempt held exactly as long as the lease was listed',
            );
            assert.deepEqual(
                mine(
                    await collections.listUnsettled(
                        { submittedBefore: later, pendingBefore: STARTED_AT },
                        { limit: 50 },
                    ),
                ),
                [submitted!.id],
            );
            assert.deepEqual(
                mine(
                    await collections.listUnsettled(
                        { submittedBefore: later, pendingBefore: later },
                        { limit: 50 },
                    ),
                ).sort(),
                [submitted!.id, pending!.id].sort(),
            );

            const takenAt = new Date('2026-02-01T06:00:00.000Z');
            assert.equal(await collections.hold(submitted!.id, STARTED_AT, takenAt), false);
            const holds = await Promise.all(
                Array.from({ length: 3 }, () => collections.hold(submitted!.id, later, takenAt)),
            );
            assert.equal(holds.filter(Boolean).length, 1);
            assert.equal(await collections.hold(settled!.id, takenAt, takenAt), false);
            assert.deepEqual((await collections.findById(submitted!.id))!.heldAt, takenAt);
            assert.deepEqual(
                mine(
                    await collections.listUnsettled(
                        { submittedBefore: later, pendingBefore: later },
                        { limit: 50 },
                    ),
                ),
                [pending!.id],
            );
        });

        // @requirement SC-PRIC-101
        // @requirement SC-PRIC-099
        test('an attempt is planned for its day with nothing sent, keeps the invoice from another, and is taken up as sent by one run', async (t) => {
            const account = await collectable(t, 'tenant-collect-plan');
            if (!account) return;
            const { collections, ids, invoices } = account;
            const [invoiceId] = ids;
            const gross = (await invoices.findById(invoiceId!))!.totalGross;

            const planned = await collections.plan(planOf(invoiceId!));

            assert.ok(planned);
            const { id, ...rest } = planned;
            assert.deepEqual(rest, {
                invoiceId,
                attempt: 1,
                attemptKey: collectionAttemptKey(invoiceId!, 1),
                gatewayAccount: 'stripe-main',
                paymentMethodId: 'payment-method-card',
                paymentMethodType: 'card',
                customerRef: 'cus_1',
                paymentMethodRef: 'pm_1',
                invoiceNumber: 'EX-2026-000001',
                amount: gross,
                currency: 'EUR',
                status: 'SCHEDULED',
                paymentRef: null,
                failureReason: null,
                failureCode: null,
                submittedAt: null,
                heldAt: null,
                resolvedAt: null,
                collectOn: '2026-02-22',
                announcedAt: null,
                followedUpAt: null,
            });
            assert.deepEqual(await collections.findById(id), planned);
            assert.ok((await collections.listPlanned({ limit: 50 })).includes(id));
            assert.ok(
                !(await collections.listDue('2026-12-31', { limit: 50 })).includes(invoiceId!),
            );
            assert.equal(await collections.plan(planOf(invoiceId!)), null);
            assert.equal(await collections.startAttempt(attemptOf(invoiceId!)), null);

            const takenAt = new Date('2026-02-22T05:20:00.000Z');
            const taken = await Promise.all(
                Array.from({ length: 3 }, () => collections.submitPlanned(id, takenAt)),
            );

            const sent = taken.filter((each) => each !== null);
            assert.equal(sent.length, 1);
            assert.deepEqual(
                [sent[0]!.status, sent[0]!.submittedAt, sent[0]!.heldAt, sent[0]!.collectOn],
                ['SUBMITTED', takenAt, takenAt, '2026-02-22'],
            );
            assert.deepEqual(await collections.findById(id), sent[0]);
            assert.ok(!(await collections.listPlanned({ limit: 50 })).includes(id));
        });

        // @requirement SC-PRIC-101
        test('attempts planned at the same time for one invoice: one is, and the others are told', async (t) => {
            const account = await collectable(t, 'tenant-collect-plan-race');
            if (!account) return;
            const { collections, ids } = account;
            const [invoiceId] = ids;

            const planned = await Promise.all(
                Array.from({ length: 5 }, () => collections.plan(planOf(invoiceId!))),
            );

            assert.equal(planned.filter((each) => each !== null).length, 1);
            assert.equal((await collections.listByInvoice(invoiceId!)).length, 1);
        });

        // @requirement SC-PRIC-036
        test('a planned attempt is taken up in the invoice’s turn: a second waits for the first transaction, then is told', async (t) => {
            const { adapter } = harness;
            if (!adapter.capabilities.transactions || !adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const account = await collectable(t, 'tenant-collect-plan-turn');
            if (!account) return;
            const { collections, ids } = account;
            const planned = await collections.plan(planOf(ids[0]!));

            const sections: Array<{ enter: number; exit: number; taken: boolean }> = [];
            const critical = (tx: TransactionContext) =>
                collections.submitPlanned(planned!.id, STARTED_AT, tx).then(async (taken) => {
                    const enter = Date.now();
                    await sleep(LOCK_HOLD_MS);
                    sections.push({ enter, exit: Date.now(), taken: taken !== null });
                });

            await Promise.all([
                adapter.transactionRunner.run(critical),
                adapter.transactionRunner.run(critical),
            ]);

            sections.sort((a, b) => a.enter - b.enter);
            assert.deepEqual(
                sections.map((each) => each.taken),
                [true, false],
            );
            assert.ok(
                sections[1]!.enter >= sections[0]!.exit,
                'the second was decided before the first transaction ended',
            );
        });

        // @requirement SC-PRIC-101
        test('a plan that follows an attempt another has come after since is refused', async (t) => {
            const account = await collectable(t, 'tenant-collect-plan-stale');
            if (!account) return;
            const { collections, ids } = account;
            const [invoiceId] = ids;
            const first = await collections.startAttempt(attemptOf(invoiceId!));
            await collections.recordOutcome(first!.id, FAILURE, STARTED_AT);
            const second = await collections.plan(planOf(invoiceId!, { after: 1 }));
            await collections.submitPlanned(second!.id, STARTED_AT);
            await collections.recordOutcome(second!.id, FAILURE, STARTED_AT);

            assert.equal(
                await collections.plan(planOf(invoiceId!, { after: 1 })),
                null,
                'a plan made from the first failure was written after the second',
            );
            assert.equal((await collections.plan(planOf(invoiceId!, { after: 2 })))?.attempt, 3);
        });

        // @requirement SC-PRIC-028
        test('a planned direct debit is announced once, for the day its announcement names', async (t) => {
            const account = await collectable(t, 'tenant-collect-announce');
            if (!account) return;
            const { collections, ids } = account;
            const [invoiceId] = ids;
            const planned = await collections.plan(
                planOf(invoiceId!, { paymentMethodType: 'sepa_debit' }),
            );
            const announcedAt = new Date('2026-02-15T05:20:00.000Z');

            assert.equal(await collections.announce(planned!.id, '2026-03-01', announcedAt), true);
            assert.equal(
                await collections.announce(planned!.id, '2026-03-02', new Date()),
                false,
                'an announcement was recorded twice',
            );
            const announced = await collections.findById(planned!.id);
            assert.deepEqual(
                [announced!.status, announced!.collectOn, announced!.announcedAt],
                ['SCHEDULED', '2026-03-01', announcedAt],
            );

            await collections.submitPlanned(planned!.id, new Date('2026-03-01T05:20:00.000Z'));
            const other = await collectable(t, 'tenant-collect-announce-sent');
            if (!other) return;
            const sent = await collections.startAttempt(attemptOf(other.ids[0]!));
            assert.equal(await collections.announce(sent!.id, '2026-03-01', announcedAt), false);
        });

        // @requirement SC-PRIC-099
        test('a planned attempt is withdrawn once, is never sent, and the invoice can be planned again', async (t) => {
            const account = await collectable(t, 'tenant-collect-withdraw');
            if (!account) return;
            const { collections, ids } = account;
            const [invoiceId] = ids;
            const planned = await collections.plan(planOf(invoiceId!));
            const withdrawnAt = new Date('2026-02-10T05:20:00.000Z');

            assert.equal(await collections.withdraw(planned!.id, withdrawnAt), true);
            assert.equal(await collections.withdraw(planned!.id, new Date()), false);
            assert.equal(await collections.submitPlanned(planned!.id, new Date()), null);
            const withdrawn = await collections.findById(planned!.id);
            assert.deepEqual(
                [withdrawn!.status, withdrawn!.resolvedAt, withdrawn!.submittedAt],
                ['WITHDRAWN', withdrawnAt, null],
            );

            const again = await collections.plan(
                planOf(invoiceId!, { after: 1, collectOn: '2026-02-11' }),
            );
            assert.equal(again?.attempt, 2);
            const sent = await collections.startAttempt(attemptOf(ids[0]!));
            assert.equal(sent, null, 'a first attempt was started beside a planned one');
        });

        // @requirement SC-PRIC-101
        test('the failed attempts whose follow-up is not recorded are listed, page by page, and no others', async (t) => {
            const account = await collectable(t, 'tenant-collect-to-follow-up', [{}, {}, {}]);
            if (!account) return;
            const { collections, ids } = account;
            const [failed, followed, open] = await Promise.all(
                ids.map((invoiceId) => collections.startAttempt(attemptOf(invoiceId))),
            );
            await collections.recordOutcome(failed!.id, FAILURE, STARTED_AT);
            await collections.recordOutcome(followed!.id, FAILURE, STARTED_AT);
            await collections.markFollowedUp(followed!.id, STARTED_AT);
            const mine = (found: string[]) =>
                found.filter((id) => [failed, followed, open].some((a) => a!.id === id));

            const first = await collections.listToFollowUp({ limit: 1 });
            const rest = await collections.listToFollowUp({ limit: 50, after: first.at(-1) });

            assert.deepEqual(mine([...first, ...rest]), [failed!.id]);
            assert.equal(first.length, 1);
        });

        // @requirement SC-PRIC-099
        test('the invoices another payment method can collect are those whose last attempt failed and was followed up, or was withdrawn, and no others', async (t) => {
            const account = await collectable(t, 'tenant-collect-again', [{}, {}, {}, {}, {}, {}]);
            if (!account) return;
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            if (!methods) return;
            const { collections, ids, subscriberId } = account;
            const { method: inUse } = await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_in_use', '2026-02-02T10:00:00.000Z'),
            );
            const [replaced, untold, stillInUse, withdrawn, open, retried] = ids;
            const failed = async (invoiceId: string, paymentMethodId: string, followed = true) => {
                const attempt = await collections.startAttempt({
                    ...attemptOf(invoiceId),
                    paymentMethodId,
                });
                await collections.recordOutcome(attempt!.id, FAILURE, STARTED_AT);
                if (followed) await collections.markFollowedUp(attempt!.id, STARTED_AT);
                return attempt!;
            };
            await failed(replaced!, 'payment-method-old');
            await failed(untold!, 'payment-method-old', false);
            await failed(stillInUse!, inUse.id);
            const plan = await collections.plan(planOf(withdrawn!));
            await collections.withdraw(plan!.id, STARTED_AT);
            await collections.startAttempt(attemptOf(open!));
            await failed(retried!, 'payment-method-old');
            await collections.plan(planOf(retried!, { after: 1 }));
            const mine = (found: string[]) => found.filter((id) => ids.includes(id));

            const first = await collections.listCollectableAgain({ limit: 1 });
            const rest = await collections.listCollectableAgain({ limit: 50, after: first.at(-1) });

            assert.deepEqual(mine([...first, ...rest]), [replaced!, withdrawn!].sort());
            assert.equal(first.length, 1);
        });

        // @requirement SC-PRIC-101
        test('what follows a failure is recorded once, and only for a failure', async (t) => {
            const account = await collectable(t, 'tenant-collect-follow-up', [{}, {}]);
            if (!account) return;
            const { collections, ids } = account;
            const failed = await collections.startAttempt(attemptOf(ids[0]!));
            await collections.recordOutcome(failed!.id, FAILURE, STARTED_AT);
            const open = await collections.startAttempt(attemptOf(ids[1]!));
            const followedUpAt = new Date('2026-02-01T05:30:00.000Z');

            const marked = await Promise.all(
                Array.from({ length: 3 }, () =>
                    collections.markFollowedUp(failed!.id, followedUpAt),
                ),
            );

            assert.equal(marked.filter(Boolean).length, 1);
            assert.deepEqual((await collections.findById(failed!.id))!.followedUpAt, followedUpAt);
            assert.equal(await collections.markFollowedUp(open!.id, followedUpAt), false);
            assert.equal((await collections.findById(open!.id))!.followedUpAt, null);
        });

        /** An issued invoice and the archive to keep its document in. Null without an archive. */
        async function anArchive(t: TestContext, tenantId: string) {
            const archive = harness.adapter.invoiceArchive;
            if (!archive || !CONTRACT_GAPS.invoiceArchive.present(harness)) {
                missing(t, 'invoiceArchive');
                return null;
            }
            const account = await issuedInvoices(t, tenantId, 2);
            if (!account) return null;
            // Every byte value, the zero byte among them, and more than one page of a driver's buffer.
            const content = new Uint8Array(70_000).map((_, index) => index % 256);
            const documentOf = (invoiceId: string, checksum = CHECKSUM, bytes = content) => ({
                invoiceId,
                checksum,
                mediaType: 'application/pdf',
                fileName: `${invoiceId}.pdf`,
                content: bytes,
                archivedAt: new Date('2026-02-01T05:17:00.000Z'),
            });
            return { ...account, archive, content, documentOf };
        }

        // @requirement SC-AUD-014
        test('an archived document reads back byte for byte', async (t) => {
            const account = await anArchive(t, 'tenant-archive-bytes');
            if (!account) return;
            const { archive, issued, documentOf } = account;
            const [invoice] = issued;

            await archive.store(documentOf(invoice!.id));
            const read = await archive.read(invoice!.id);

            assert.ok(read);
            assert.deepEqual(read, documentOf(invoice!.id));
            assert.ok(read.content instanceof Uint8Array);
            assert.equal(await archive.read(issued[1]!.id), null);
        });

        // @requirement SC-AUD-019
        test('a document stored again is the same write, and another one for the invoice is refused', async (t) => {
            const account = await anArchive(t, 'tenant-archive-once');
            if (!account) return;
            const { archive, issued, documentOf } = account;
            const [invoice] = issued;
            await archive.store(documentOf(invoice!.id));

            await archive.store(documentOf(invoice!.id));
            await assert.rejects(
                archive.store(documentOf(invoice!.id, OTHER_CHECKSUM, new Uint8Array([1, 2, 3]))),
                refusedAs(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_DOCUMENT_CHANGED, {
                    invoiceId: invoice!.id,
                    recorded: CHECKSUM,
                    rendered: OTHER_CHECKSUM,
                }),
            );

            assert.deepEqual(await archive.read(invoice!.id), documentOf(invoice!.id));
        });

        test('documents stored for one invoice at the same time are kept once', async (t) => {
            const account = await anArchive(t, 'tenant-archive-race');
            if (!account) return;
            const { archive, issued, documentOf } = account;
            const [invoice] = issued;

            await Promise.all(
                Array.from({ length: 4 }, () => archive.store(documentOf(invoice!.id))),
            );

            assert.deepEqual(await archive.read(invoice!.id), documentOf(invoice!.id));
        });

        test('a document for an invoice that does not exist is refused', async (t) => {
            const account = await anArchive(t, 'tenant-archive-orphan');
            if (!account) return;

            await assert.rejects(account.archive.store(account.documentOf(NO_SUCH_VERSION)));
            assert.equal(await account.archive.read(NO_SUCH_VERSION), null);
        });

        /**
         * The archive of the operator's terms, and a version to keep in it.
         * Null without an archive. Its table belongs to no tenant, so each
         * scenario names versions of its own.
         */
        function aTermsArchive(t: TestContext) {
            const archive = harness.adapter.termsArchive;
            if (!archive) {
                missing(t, 'termsArchive');
                return null;
            }
            // Every byte value, the zero byte among them, and more than one
            // page of a driver's buffer, opening as every PDF does.
            const content = new Uint8Array(70_000).map((_, index) => index % 256);
            content.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
            const versionOf = (
                version: string,
                checksum = CHECKSUM,
                bytes = content,
            ): TermsVersionToArchive => ({
                version,
                checksum,
                mediaType: TERMS_MEDIA_TYPE,
                fileName: `agb-${version}.pdf`,
                content: bytes,
                archivedAt: new Date('2026-10-22T08:00:00.000Z'),
            });
            return { archive, versionOf };
        }

        test('an archived version of the terms reads back byte for byte', async (t) => {
            const terms = aTermsArchive(t);
            if (!terms) return;
            const { archive, versionOf } = terms;

            await archive.store(versionOf('bytes-2026-10'));
            const read = await archive.read('bytes-2026-10');

            assert.ok(read);
            assert.deepEqual(read, versionOf('bytes-2026-10'));
            assert.ok(read.content instanceof Uint8Array);
            assert.equal(await archive.read('bytes-never'), null);
        });

        test('a version of the terms stored again is the same write, and another file under it is refused', async (t) => {
            const terms = aTermsArchive(t);
            if (!terms) return;
            const { archive, versionOf } = terms;
            await archive.store(versionOf('once-2026-10'));

            await archive.store(versionOf('once-2026-10'));
            await assert.rejects(
                archive.store(
                    versionOf('once-2026-10', OTHER_CHECKSUM, new Uint8Array([0x25, 0x50])),
                ),
                refusedAs(SETTINGS_ERROR_CODES.TERMS_VERSION_CHANGED, {
                    version: 'once-2026-10',
                    recorded: CHECKSUM,
                    given: OTHER_CHECKSUM,
                }),
            );

            assert.deepEqual(await archive.read('once-2026-10'), versionOf('once-2026-10'));
        });

        test('versions of the terms are kept side by side, and one stored at the same time is kept once', async (t) => {
            const terms = aTermsArchive(t);
            if (!terms) return;
            const { archive, versionOf } = terms;

            await Promise.all(
                Array.from({ length: 4 }, () => archive.store(versionOf('race-2026-10'))),
            );
            await archive.store(versionOf('race-2026-11', OTHER_CHECKSUM));

            assert.deepEqual(await archive.read('race-2026-10'), versionOf('race-2026-10'));
            assert.deepEqual(
                await archive.read('race-2026-11'),
                versionOf('race-2026-11', OTHER_CHECKSUM),
            );
        });

        // -------------------------------------------------------------
        // A contract's confirmation — due with the contract, archived once,
        // mailed once, in the writes an invoice's document makes
        // -------------------------------------------------------------

        /** A confirmation's first rendering as the run records it, in the operation `testOperation` says. */
        const confirmationRenderingOf = (checksum: string, testOperation = false) => ({
            ...renderingOf(checksum),
            testOperation,
        });

        /**
         * `count` contracts of one subscriber, by id, and where their
         * confirmations stand. Null without confirmations.
         */
        async function confirmableContracts(t: TestContext, tenantId: string, count = 1) {
            const confirmations = harness.adapter.contractConfirmationRepository;
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            const writtenBefore = harness.seed.markContractWrittenBeforeConfirmations?.bind(
                harness.seed,
            );
            if (!confirmations || !contracts || !createSubscriber || !writtenBefore) {
                missing(t, 'contractConfirmations');
                return null;
            }
            const { subscriberId } = await createSubscriber({ legalName: `${tenantId} GmbH` });
            const parties = partiesWith(subscriberId, `${tenantId} GmbH`);
            const write = async (index: number) => {
                const offer = contractFromOffer(`${tenantId}-${index}`, parties);
                return (await contracts.create({ ...offer, tenantId })).id;
            };
            const contractId = await write(0);
            const ids = [contractId];
            for (let index = 1; index < count; index++) ids.push(await write(index));
            return { confirmations, contractId, ids: ids.sort(), writtenBefore };
        }

        // @requirement SC-AUD-016
        test("a contract's confirmation is recorded once, another checksum for it is refused, and it is replaced only while nothing is archived", async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-once');
            if (!account) return;
            const { confirmations, contractId } = account;

            const first = await confirmations.recordRendering(
                contractId,
                confirmationRenderingOf(CHECKSUM),
            );
            assert.deepEqual(
                await confirmations.recordRendering(contractId, {
                    ...confirmationRenderingOf(CHECKSUM),
                    renderedAt: new Date('2026-02-01T05:31:00.000Z'),
                }),
                first,
                'a second recording of the same file changed the first',
            );
            await assert.rejects(
                confirmations.recordRendering(contractId, confirmationRenderingOf(OTHER_CHECKSUM)),
                refusedAs(CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_CHANGED, {
                    contractId,
                    recorded: CHECKSUM,
                    rendered: OTHER_CHECKSUM,
                }),
            );
            assert.deepEqual(first, {
                contractId,
                ...confirmationRenderingOf(CHECKSUM),
                archivedAt: null,
                deliveryClaimedAt: null,
                deliveredAt: null,
                deliveredTo: null,
            });

            assert.equal(
                await confirmations.replaceRendering(
                    contractId,
                    renderingOf(OTHER_CHECKSUM),
                    OTHER_CHECKSUM,
                ),
                null,
                'a rendering was replaced in place of one not recorded',
            );
            const replaced = await confirmations.replaceRendering(
                contractId,
                { ...renderingOf(OTHER_CHECKSUM), size: 4096 },
                CHECKSUM,
            );
            assert.deepEqual(replaced, { ...first, checksum: OTHER_CHECKSUM, size: 4096 });
            assert.deepEqual(await confirmations.find(contractId), replaced);
            await confirmations.markArchived(contractId, CLAIMED_AT, OTHER_CHECKSUM);
            assert.equal(
                await confirmations.replaceRendering(contractId, first, OTHER_CHECKSUM),
                null,
                'an archived confirmation was replaced',
            );
        });

        test('a confirmation records the operation of its first rendering, and neither a second recording nor a replacement changes it', async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-operation');
            if (!account) return;
            const { confirmations, contractId } = account;

            const first = await confirmations.recordRendering(
                contractId,
                confirmationRenderingOf(CHECKSUM, true),
            );
            assert.equal(first.testOperation, true);
            assert.equal(
                (
                    await confirmations.recordRendering(
                        contractId,
                        confirmationRenderingOf(CHECKSUM, false),
                    )
                ).testOperation,
                true,
                'a second recording changed the operation of the first',
            );
            const replaced = await confirmations.replaceRendering(
                contractId,
                renderingOf(OTHER_CHECKSUM),
                CHECKSUM,
            );

            assert.equal(replaced?.testOperation, true);
            assert.equal((await confirmations.find(contractId))?.testOperation, true);
        });

        test('no operation is named where no confirmation was rendered', async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-no-operation');
            if (!account) return;

            assert.deepEqual(await account.confirmations.recordedOperations(), {
                test: false,
                live: false,
            });
        });

        for (const testOperation of [true, false]) {
            const operation = testOperation ? 'test' : 'live';
            test(`the ${operation} operation alone is named where only its confirmations were rendered`, async (t) => {
                const account = await confirmableContracts(
                    t,
                    `tenant-confirmation-${operation}-operation`,
                    2,
                );
                if (!account) return;
                const { confirmations, ids } = account;

                for (const id of ids) {
                    await confirmations.recordRendering(
                        id,
                        confirmationRenderingOf(CHECKSUM, testOperation),
                    );
                }

                assert.deepEqual(await confirmations.recordedOperations(), {
                    test: testOperation,
                    live: !testOperation,
                });
            });
        }

        test('both operations are named where confirmations of both were rendered', async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-both-operations', 2);
            if (!account) return;
            const { confirmations } = account;
            // SAFETY: `confirmableContracts` wrote two contracts, and answers their ids.
            const [inTest, live] = account.ids as [string, string];

            await confirmations.recordRendering(inTest, confirmationRenderingOf(CHECKSUM, true));
            await confirmations.recordRendering(live, confirmationRenderingOf(CHECKSUM, false));

            assert.deepEqual(await confirmations.recordedOperations(), { test: true, live: true });
        });

        test("a contract's confirmation written on a transaction that rolls back is undone with it, and one for no contract is refused", async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-rollback');
            if (!account) return;
            const { confirmations, contractId } = account;

            await assert.rejects(
                harness.adapter.transactionRunner.run(async (tx) => {
                    await confirmations.recordRendering(
                        contractId,
                        confirmationRenderingOf(CHECKSUM),
                        tx,
                    );
                    throw new Error('the run that rendered it failed');
                }),
                /the run that rendered it failed/,
            );

            assert.equal(await confirmations.find(contractId), null);
            await assert.rejects(
                confirmations.recordRendering(NO_SUCH_VERSION, confirmationRenderingOf(CHECKSUM)),
            );
            assert.equal(await confirmations.find(NO_SUCH_VERSION), null);
        });

        // @requirement SC-AUD-016
        test("a contract's confirmation is archived once, and handed to the mail once, only after it is archived", async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-marks');
            if (!account) return;
            const { confirmations, contractId } = account;
            const archivedAt = new Date('2026-02-01T05:17:00.000Z');
            await confirmations.recordRendering(contractId, confirmationRenderingOf(CHECKSUM));

            assert.equal(
                await confirmations.claimDelivery(contractId, CLAIMED_AT, LEASE_START),
                false,
                'a confirmation not archived was claimed for the mail',
            );
            assert.equal(
                await confirmations.markArchived(contractId, archivedAt, OTHER_CHECKSUM),
                false,
                'a file other than the recorded one was confirmed',
            );
            assert.equal(await confirmations.markArchived(contractId, archivedAt, CHECKSUM), true);
            assert.equal(await confirmations.markArchived(contractId, CLAIMED_AT, CHECKSUM), false);
            assert.equal(await confirmations.markDelivered(contractId, DELIVERY), false);
            assert.equal(
                await confirmations.claimDelivery(contractId, CLAIMED_AT, LEASE_START),
                true,
            );
            assert.equal(await confirmations.markDelivered(contractId, DELIVERY), true);
            assert.equal(
                await confirmations.claimDelivery(contractId, DELIVERY.at, DELIVERY.at),
                false,
                'a delivered confirmation was claimed again',
            );

            const recorded = await confirmations.find(contractId);
            assert.deepEqual(
                [recorded!.archivedAt, recorded!.deliveryClaimedAt, recorded!.deliveredTo],
                [archivedAt, CLAIMED_AT, DELIVERY.to],
            );
        });

        test("a confirmation's mail held by a fresh claim is not taken, one held by a stale claim is, and one let go is taken at once", async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-lease');
            if (!account) return;
            const { confirmations, contractId } = account;
            const later = new Date('2026-02-01T05:33:00.000Z');
            await confirmations.recordRendering(contractId, confirmationRenderingOf(CHECKSUM));
            await confirmations.markArchived(contractId, LEASE_START, CHECKSUM);
            await confirmations.claimDelivery(contractId, CLAIMED_AT, LEASE_START);

            // A claim taken exactly when the lease starts still holds; one a
            // millisecond older is stale.
            assert.equal(await confirmations.claimDelivery(contractId, later, CLAIMED_AT), false);
            const afterIt = new Date(CLAIMED_AT.getTime() + 1);
            assert.equal(await confirmations.claimDelivery(contractId, later, afterIt), true);

            // The run whose claim went stale can neither record the mail nor let it go.
            assert.equal(await confirmations.markDelivered(contractId, DELIVERY), false);
            await confirmations.releaseDelivery(contractId, CLAIMED_AT);
            assert.deepEqual((await confirmations.find(contractId))!.deliveryClaimedAt, later);

            await confirmations.releaseDelivery(contractId, later);
            assert.equal((await confirmations.find(contractId))!.deliveryClaimedAt, null);
            assert.equal(await confirmations.claimDelivery(contractId, later, LEASE_START), true);
        });

        test("of concurrent claims on a confirmation's mail exactly one holds it", async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-race');
            if (!account) return;
            const { confirmations, contractId } = account;
            await confirmations.recordRendering(contractId, confirmationRenderingOf(CHECKSUM));
            await confirmations.markArchived(contractId, LEASE_START, CHECKSUM);

            const claims = await Promise.all(
                [0, 1, 2, 3, 4].map((offset) =>
                    confirmations.claimDelivery(
                        contractId,
                        new Date(CLAIMED_AT.getTime() + offset),
                        LEASE_START,
                    ),
                ),
            );

            assert.equal(claims.filter(Boolean).length, 1, JSON.stringify(claims));
        });

        // @requirement SC-AUD-016
        test('the contracts due a confirmation, and those waiting for its mail, are read page by page, and a contract written before confirmations is due none', async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-waiting', 5);
            if (!account) return;
            const { confirmations, writtenBefore } = account;
            // SAFETY: `confirmableContracts` wrote five contracts, and answers their ids.
            const [before, unrendered, rendered, archived, delivered] = account.ids as [
                string,
                string,
                string,
                string,
                string,
            ];
            await writtenBefore(before);
            for (const id of [rendered, archived, delivered]) {
                await confirmations.recordRendering(id, confirmationRenderingOf(CHECKSUM));
            }
            for (const id of [archived, delivered]) {
                await confirmations.markArchived(id, LEASE_START, CHECKSUM);
                // Held by a run, and still waiting for the mail.
                await confirmations.claimDelivery(id, CLAIMED_AT, LEASE_START);
            }
            await confirmations.markDelivered(delivered, DELIVERY);

            const awaiting = (page: { limit: number; after?: string }) =>
                confirmations.listAwaitingConfirmation(page);
            assert.deepEqual(await awaiting({ limit: 10 }), [unrendered, rendered]);
            assert.deepEqual(await awaiting({ limit: 1 }), [unrendered]);
            assert.deepEqual(await awaiting({ limit: 10, after: unrendered }), [rendered]);
            assert.deepEqual(await confirmations.listAwaitingDelivery({ limit: 10 }), [archived]);
            assert.deepEqual(
                await confirmations.listAwaitingDelivery({ limit: 10, after: archived }),
                [],
            );
        });

        // @requirement SC-AUD-016
        test("each contract's standing says whether it is due a confirmation and where its confirmation stands", async (t) => {
            const account = await confirmableContracts(t, 'tenant-confirmation-standings', 3);
            if (!account) return;
            const { confirmations, writtenBefore } = account;
            // SAFETY: `confirmableContracts` wrote three contracts, and answers their ids.
            const [before, waiting, sent] = account.ids as [string, string, string];
            await writtenBefore(before);
            await confirmations.recordRendering(sent, confirmationRenderingOf(CHECKSUM));
            await confirmations.markArchived(sent, LEASE_START, CHECKSUM);
            await confirmations.claimDelivery(sent, CLAIMED_AT, LEASE_START);
            await confirmations.markDelivered(sent, DELIVERY);

            const standings = await confirmations.listStandings([
                sent,
                NO_SUCH_VERSION,
                before,
                waiting,
                sent,
            ]);

            assert.deepEqual(
                standings.map((standing) => [standing.contractId, standing.due]),
                [before, waiting, sent].sort().map((id) => [id, id !== before]),
                'one standing per contract that exists, by id',
            );
            const [delivered] = standings.filter((standing) => standing.contractId === sent);
            assert.deepEqual(
                [delivered!.confirmation?.checksum, delivered!.confirmation?.deliveredTo],
                [CHECKSUM, DELIVERY.to],
            );
            assert.ok(
                standings
                    .filter((standing) => standing.contractId !== sent)
                    .every((standing) => standing.confirmation === null),
            );
            assert.deepEqual(await confirmations.listStandings([]), []);
        });

        /**
         * The archive of the confirmations, a contract to keep one for, and a
         * file under it. Null without an archive.
         */
        async function aConfirmationArchive(t: TestContext, tenantId: string) {
            const archive = harness.adapter.contractConfirmationArchive;
            const contracts = harness.adapter.subscriptionContractRepository;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!archive || !contracts || !createSubscriber) {
                missing(t, 'contractConfirmationArchive');
                return null;
            }
            const { subscriberId } = await createSubscriber({ legalName: `${tenantId} GmbH` });
            const offer = contractFromOffer(
                tenantId,
                partiesWith(subscriberId, `${tenantId} GmbH`),
            );
            const { id: contractId } = await contracts.create(offer);
            // Every byte value, the zero byte among them, opening as every PDF does.
            const content = new Uint8Array(70_000).map((_, index) => (index * 7) % 256);
            content.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
            const confirmationOf = (
                id: string,
                checksum = CHECKSUM,
                bytes = content,
            ): ContractConfirmationToArchive => ({
                contractId: id,
                checksum,
                mediaType: 'application/pdf',
                fileName: `contract-${id}.pdf`,
                content: bytes,
                archivedAt: new Date('2026-10-23T08:00:00.000Z'),
            });
            return { archive, contractId, confirmationOf };
        }

        // @requirement SC-AUD-016
        test("a contract's archived confirmation reads back byte for byte, is stored once however often, and another file for it is refused", async (t) => {
            const kept = await aConfirmationArchive(t, 'tenant-confirmation-archive');
            if (!kept) return;
            const { archive, contractId, confirmationOf } = kept;

            await Promise.all([0, 1, 2].map(() => archive.store(confirmationOf(contractId))));
            await assert.rejects(
                archive.store(confirmationOf(contractId, OTHER_CHECKSUM, new Uint8Array([0x25]))),
                refusedAs(CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_CHANGED, {
                    contractId,
                    recorded: CHECKSUM,
                    rendered: OTHER_CHECKSUM,
                }),
            );

            const read = await archive.read(contractId);
            assert.deepEqual(read, confirmationOf(contractId));
            assert.ok(read!.content instanceof Uint8Array);
            assert.equal(await archive.read(NO_SUCH_VERSION), null);
        });

        test('a confirmation for a contract that does not exist is not archived', async (t) => {
            const kept = await aConfirmationArchive(t, 'tenant-confirmation-archive-orphan');
            if (!kept) return;

            await assert.rejects(kept.archive.store(kept.confirmationOf(NO_SUCH_VERSION)));
            assert.equal(await kept.archive.read(NO_SUCH_VERSION), null);
        });

        // -------------------------------------------------------------
        // Payments — recorded once, settling their invoice; credits paid out
        // -------------------------------------------------------------

        const PAID_AT = new Date('2026-02-01T05:30:00.000Z');
        /**
         * The end of a payment's reversal period as its recorder decided it:
         * midnight in Berlin after 120 days from the day `PAID_AT` falls on
         * there (1 February 2026 → through 1 June).
         */
        const REVERSIBLE_UNTIL = new Date('2026-06-01T22:00:00.000Z');

        /** A treatment without tax, so an invoice totals what its lines do. */
        const UNTAXED: TaxTreatment = {
            kind: 'reverse-charge',
            rate: 0,
            note: 'Steuerschuldnerschaft des Leistungsempfängers',
            adapter: { name: '@saasicat/tax-de', version: '1.0.0-rc.25' },
        };

        /**
         * A subscriber's invoices to collect, each with its first attempt
         * started as a run starts it, and what records the payments. Null where
         * the adapter provides no payments.
         */
        async function payable(
            t: TestContext,
            tenantId: string,
            count = 1,
            given?: { subscriberId: string },
        ) {
            const payments = harness.adapter.subscriberPaymentRepository;
            if (!payments || !CONTRACT_GAPS.subscriberPayments.present(harness)) {
                missing(t, 'subscriberPayments');
                return null;
            }
            const account = await collectable(
                t,
                tenantId,
                Array.from({ length: count }, () => ({})),
                given,
            );
            if (!account) return null;
            const attempts: InvoiceCollectionRecord[] = [];
            const grosses: number[] = [];
            for (const id of account.ids) {
                const attempt = await account.collections.startAttempt(attemptOf(id));
                assert.ok(attempt, 'an attempt was not started');
                attempts.push(attempt);
                const invoice = await account.invoices.findById(id);
                assert.ok(invoice, 'an invoice was not issued');
                grosses.push(invoice.totalGross);
            }
            /** The payment the gateway confirmed for `attempt`, under `gatewayRef`. */
            const paymentOf = (
                attempt: InvoiceCollectionRecord,
                gatewayRef: string,
                amount: number,
                overrides: Partial<NewSubscriberPayment> = {},
            ): NewSubscriberPayment => ({
                invoiceId: attempt.invoiceId,
                collectionId: attempt.id,
                gatewayAccount: 'stripe-main',
                provider: 'stripe',
                gatewayRef,
                amount,
                currency: 'EUR',
                at: PAID_AT,
                reversibleUntil: REVERSIBLE_UNTIL,
                ...overrides,
            });
            return { ...account, payments, attempts, grosses, paymentOf };
        }

        /** A refund the gateway reports of payment `paymentRef`. */
        const refundOf = (
            gatewayRef: string,
            paymentRef: string,
            amount: number,
            status: ReportedSubscriberRefund['status'] = 'PENDING',
            at = new Date('2026-02-10T09:00:00.000Z'),
        ): ReportedSubscriberRefund => ({
            gatewayAccount: 'stripe-main',
            gatewayRef,
            paymentRef,
            amount,
            currency: 'EUR',
            status,
            at,
        });

        /** What each of the subscriber's credits still owes, the oldest first. */
        async function openCredits(payments: SubscriberPaymentRepository, subscriberId: string) {
            return (await payments.listCredits(subscriberId)).map(({ credit, open }) => ({
                origin: credit.origin.kind,
                amount: credit.amount,
                open,
            }));
        }

        // @requirement SC-PRIC-029
        // @requirement SC-PRIC-036
        test('a payment is recorded once under its gateway account and reference, and settles what its invoice owes', async (t) => {
            const account = await payable(t, 'tenant-pay-once');
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids } = account;

            const first = await payments.recordPayment(
                paymentOf(attempts[0]!, 'pi_1', grosses[0]!),
            );
            assert.ok(first, 'the payment was not recorded');
            assert.equal(first.settled, grosses[0]);
            assert.equal(first.credit, null);
            assert.equal(first.payment.subscriberId, account.subscriberId);
            assert.equal(await payments.owedBy(ids[0]!), 0);

            assert.equal(
                await payments.recordPayment(paymentOf(attempts[0]!, 'pi_1', grosses[0]!)),
                null,
                'a payment reported again under its reference was recorded twice',
            );
            assert.deepEqual(
                (await payments.listPaymentsByInvoice(ids[0]!)).map((each) => each.gatewayRef),
                ['pi_1'],
            );
            assert.equal(
                (await payments.findPaymentByRef('stripe-main', 'pi_1'))?.id,
                first.payment.id,
            );
            assert.deepEqual(await payments.findPaymentById(first.payment.id), first.payment);
            assert.equal(await payments.findPaymentById(NO_SUCH_VERSION), null);
            assert.equal(await payments.findPaymentByRef('stripe-other', 'pi_1'), null);
        });

        test('a payment keeps the end of its reversal period as it was recorded, and a second report leaves it', async (t) => {
            const account = await payable(t, 'tenant-pay-reversible');
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids } = account;

            const first = await payments.recordPayment(
                paymentOf(attempts[0]!, 'pi_1', grosses[0]!),
            );
            assert.ok(first, 'the payment was not recorded');
            assert.deepEqual(first.payment.reversibleUntil, REVERSIBLE_UNTIL);

            // The same payment reported again, by a recorder that would decide
            // another end: the one it was recorded with stands.
            assert.equal(
                await payments.recordPayment(
                    paymentOf(attempts[0]!, 'pi_1', grosses[0]!, {
                        reversibleUntil: new Date('2027-03-05T23:00:00.000Z'),
                    }),
                ),
                null,
            );
            assert.deepEqual(
                [
                    (await payments.findPaymentById(first.payment.id))?.reversibleUntil,
                    (await payments.findPaymentByRef('stripe-main', 'pi_1'))?.reversibleUntil,
                    ...(await payments.listPaymentsByInvoice(ids[0]!)).map(
                        (each) => each.reversibleUntil,
                    ),
                ],
                [REVERSIBLE_UNTIL, REVERSIBLE_UNTIL, REVERSIBLE_UNTIL],
            );
        });

        test('the payments of a subscriber are listed, the first first, and no other subscriber’s', async (t) => {
            const account = await payable(t, 'tenant-pay-listed', 2);
            if (!account) return;
            const other = await payable(t, 'tenant-pay-listed-other');
            if (!other) return;
            const { payments, attempts, grosses, paymentOf } = account;

            assert.deepEqual(await payments.listBySubscriber(account.subscriberId), []);

            // Recorded out of order: the later payment first.
            const later = new Date(PAID_AT.getTime() + 60_000);
            const laterEnd = new Date('2027-03-05T23:00:00.000Z');
            await payments.recordPayment(
                paymentOf(attempts[1]!, 'pi_later', grosses[1]!, {
                    at: later,
                    reversibleUntil: laterEnd,
                }),
            );
            await payments.recordPayment(paymentOf(attempts[0]!, 'pi_first', grosses[0]!));
            await other.payments.recordPayment(
                other.paymentOf(other.attempts[0]!, 'pi_other', other.grosses[0]!),
            );

            assert.deepEqual(
                (await payments.listBySubscriber(account.subscriberId)).map((each) => [
                    each.gatewayRef,
                    each.reversibleUntil,
                ]),
                [
                    ['pi_first', REVERSIBLE_UNTIL],
                    ['pi_later', laterEnd],
                ],
            );
            assert.deepEqual(
                (await payments.listBySubscriber(other.subscriberId)).map(
                    (each) => each.gatewayRef,
                ),
                ['pi_other'],
            );
        });

        test('the settlements of an invoice and the charges of its subscriber are read on the transaction that wrote them', async (t) => {
            // Reducing a subscriber decides on the transaction that holds it
            // whether a claim arose; what that transaction wrote is part of it.
            if (!harness.adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const account = await payable(t, 'tenant-pay-standing-on-its-transaction');
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids, subscriberId } = account;
            const before = (await account.ledger.listBySubscriber(subscriberId)).length;

            const read = await harness.adapter.transactionRunner.run(async (tx) => {
                await payments.recordPayment(paymentOf(attempts[0]!, 'pi_1', grosses[0]!), tx);
                await account.ledger.recordCharges([account.charge(monthly(6))], tx);
                return {
                    settlements: await payments.listSettlements([ids[0]!], tx),
                    charges: await account.ledger.listBySubscriber(subscriberId, tx),
                };
            });

            assert.deepEqual(
                read.settlements.map((each) => [each.invoiceId, each.kind]),
                [[ids[0], 'PAYMENT']],
                'the read did not see the settlement its transaction wrote',
            );
            assert.equal(
                read.charges.length,
                before + 1,
                'the read did not see the charge its transaction wrote',
            );
        });

        test('the payments of a subscriber are read on the transaction that recorded one', async (t) => {
            // Reducing a subscriber reads its payments on the transaction that
            // holds it; a read beside it runs on another connection, where
            // nothing the transaction wrote is seen.
            if (!harness.adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const account = await payable(t, 'tenant-pay-listed-on-its-transaction');
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, subscriberId } = account;

            const read = await harness.adapter.transactionRunner.run(async (tx) => {
                await payments.recordPayment(paymentOf(attempts[0]!, 'pi_1', grosses[0]!), tx);
                return payments.listBySubscriber(subscriberId, tx);
            });

            assert.deepEqual(
                read.map((each) => each.gatewayRef),
                ['pi_1'],
                'the read did not see what its transaction wrote',
            );
        });

        // @requirement SC-PRIC-029
        test('two reports of one payment at the same moment record it once, and settle its invoice once', async (t) => {
            const account = await payable(t, 'tenant-pay-race');
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids } = account;
            const payment = paymentOf(attempts[0]!, 'pi_race', grosses[0]!);

            const outcomes = await Promise.all(
                Array.from({ length: 4 }, () => payments.recordPayment(payment)),
            );

            assert.equal(outcomes.filter(Boolean).length, 1, 'not exactly one report recorded it');
            assert.equal(await payments.owedBy(ids[0]!), 0);
            assert.deepEqual(await openCredits(payments, account.subscriberId), []);
        });

        // @requirement SC-PRIC-036
        test('two payments of one invoice at the same moment settle it once, and the other is a credit', async (t) => {
            const account = await payable(t, 'tenant-pay-two');
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids } = account;

            const outcomes = await Promise.all([
                payments.recordPayment(paymentOf(attempts[0]!, 'pi_a', grosses[0]!)),
                payments.recordPayment(paymentOf(attempts[0]!, 'pi_b', grosses[0]!)),
            ]);

            assert.deepEqual(
                outcomes.map((outcome) => outcome?.settled).sort((a, b) => (a ?? 0) - (b ?? 0)),
                [0, grosses[0]],
                'both payments settled the invoice',
            );
            assert.equal(await payments.owedBy(ids[0]!), 0);
            assert.deepEqual(
                (await openCredits(payments, account.subscriberId)).map((credit) => credit.amount),
                [grosses[0]],
            );
        });

        // @requirement SC-PRIC-029
        test('an invoice a payment covers is collected no further: nothing planned or sent for it, and not listed to collect again', async (t) => {
            const account = await payable(t, 'tenant-pay-covered', 2);
            if (!account) return;
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            if (!methods) return;
            const { collections, payments, attempts, grosses, paymentOf, ids, subscriberId } =
                account;
            await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_replaced', '2026-02-02T10:00:00.000Z'),
            );
            // Both first attempts failed: the first invoice is planned once
            // more, the second followed up and waits for another payment method.
            for (const attempt of attempts) {
                await collections.recordOutcome(attempt.id, FAILURE, PAID_AT);
            }
            const planned = await collections.plan(planOf(ids[0]!, { after: 1 }));
            assert.ok(planned, 'the premise: a retry is planned');
            await collections.markFollowedUp(attempts[1]!.id, PAID_AT);
            assert.ok(
                (await collections.listCollectableAgain({ limit: 50 })).includes(ids[1]!),
                'the premise: another payment method can collect the second',
            );

            for (const [index, attempt] of attempts.entries()) {
                await payments.recordPayment(
                    paymentOf(attempt, `pi_covered_${index}`, grosses[index]!),
                );
            }

            assert.equal(await collections.submitPlanned(planned!.id, PAID_AT), null);
            assert.equal((await collections.findById(planned!.id))?.status, 'SCHEDULED');
            assert.equal(await collections.withdraw(planned!.id, PAID_AT), true);
            assert.equal(await collections.plan(planOf(ids[0]!, { after: 2 })), null);
            assert.ok(!(await collections.listCollectableAgain({ limit: 50 })).includes(ids[1]!));
        });

        // @requirement SC-PRIC-029
        test('a request that never reached the gateway is settled rather than sent again, where its invoice was paid meanwhile', async (t) => {
            const account = await payable(t, 'tenant-pay-abandon', 3);
            if (!account) return;
            const { collections, payments, attempts, grosses, paymentOf } = account;
            const [paid, owing, reported] = attempts;
            assert.equal(await collections.abandonPaid(paid!.id, PAID_AT), 'resend', 'it owes');

            await payments.recordPayment(paymentOf(paid!, 'pi_elsewhere', grosses[0]!));
            // A report settles the third while its invoice still owes.
            await collections.recordOutcome(reported!.id, FAILURE, PAID_AT);

            assert.equal(await collections.abandonPaid(paid!.id, PAID_AT), 'abandoned');
            assert.equal(await collections.abandonPaid(paid!.id, PAID_AT), 'settled', 'twice');
            assert.equal(await collections.abandonPaid(owing!.id, PAID_AT), 'resend');
            assert.equal(await collections.abandonPaid(reported!.id, PAID_AT), 'settled');
            assert.equal(
                (await collections.findById(reported!.id))?.failureCode,
                FAILURE.gatewayCode,
            );
            const settled = await collections.findById(paid!.id);
            assert.deepEqual(
                [
                    settled?.status,
                    settled?.failureReason,
                    settled?.failureCode,
                    settled?.paymentRef,
                    settled?.resolvedAt?.getTime(),
                ],
                ['FAILED', 'other', 'saasicat_invoice_paid', null, PAID_AT.getTime()],
            );
            assert.equal((await collections.findById(owing!.id))?.status, 'SUBMITTED');
        });

        // @requirement SC-PRIC-029
        test('a failure still being recorded while the run decides about a lost request is found, and the request is not sent again', async (t) => {
            const account = await payable(t, 'tenant-pay-abandon-race', 1);
            if (!account) return;
            const { collections, attempts } = account;
            const [attempt] = attempts;
            let release = () => {};
            const holding = new Promise<void>((resolve) => {
                release = resolve;
            });
            let signalWritten = () => {};
            const written = new Promise<void>((resolve) => {
                signalWritten = resolve;
            });
            const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

            // The gateway's failure is recorded — outside the invoice's turn,
            // as every answer but a success is — and its transaction kept
            // open, the attempt written and locked, while the run decides.
            const reported = harness.adapter.transactionRunner.run(async (tx) => {
                const settled = await collections.recordOutcome(attempt!.id, FAILURE, PAID_AT, tx);
                signalWritten();
                await holding;
                return settled;
            });
            // A failing recording rejects here rather than leave the wait open.
            await Promise.race([written, reported]);
            const decided = collections.abandonPaid(attempt!.id, PAID_AT);
            // Time for the decision to reach its write and wait on the lock;
            // whenever it gets there, it finds the failure.
            await pause(200);
            release();

            assert.equal(await reported, true);
            assert.equal(await decided, 'settled', 'a request the gateway answered was sent again');
            assert.equal((await collections.findById(attempt!.id))?.status, 'FAILED');
        });

        // @requirement SC-PRIC-083
        test('what a payment brings beyond what its invoice owes is a credit, one cent included', async (t) => {
            const account = await payable(t, 'tenant-pay-beyond', 2);
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids } = account;

            const cent = await payments.recordPayment(
                paymentOf(attempts[0]!, 'pi_cent', sumToCents(grosses[0]!, 0.01)),
            );
            assert.equal(cent?.settled, grosses[0]);
            assert.equal(cent?.credit?.amount, 0.01);
            assert.deepEqual(cent?.credit?.origin, {
                kind: 'payment',
                paymentId: cent?.payment.id,
            });

            const short = await payments.recordPayment(
                paymentOf(attempts[1]!, 'pi_short', sumToCents(grosses[1]!, -0.01)),
            );
            assert.equal(short?.credit, null);
            assert.equal(await payments.owedBy(ids[1]!), 0.01);

            const second = await payments.recordPayment(paymentOf(attempts[1]!, 'pi_rest', 0.01));
            assert.equal(second?.settled, 0.01);
            const beyond = await payments.recordPayment(
                paymentOf(attempts[1]!, 'pi_beyond', 5, {
                    at: new Date('2026-02-02T05:30:00.000Z'),
                }),
            );
            assert.equal(beyond?.settled, 0, 'an invoice that owes nothing was settled again');
            assert.equal(beyond?.credit?.amount, 5);
            assert.deepEqual(await openCredits(payments, account.subscriberId), [
                { origin: 'payment', amount: 0.01, open: 0.01 },
                { origin: 'payment', amount: 5, open: 5 },
            ]);
        });

        test('a payment in another currency than its invoice, or for an invoice that does not exist, is refused', async (t) => {
            const account = await payable(t, 'tenant-pay-refused');
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids } = account;

            await assert.rejects(
                payments.recordPayment(
                    paymentOf(attempts[0]!, 'pi_usd', grosses[0]!, { currency: 'USD' }),
                ),
            );
            await assert.rejects(
                payments.recordPayment(
                    paymentOf(attempts[0]!, 'pi_none', grosses[0]!, { invoiceId: NO_SUCH_VERSION }),
                ),
            );
            assert.equal(await payments.owedBy(ids[0]!), grosses[0]);
            assert.equal(await payments.owedBy(NO_SUCH_VERSION), null);
        });

        // @requirement SC-PRIC-083
        test('an invoice whose total is negative is credited to its subscriber once, and listed until it is', async (t) => {
            const account = await payable(t, 'tenant-pay-negative');
            if (!account) return;
            const { payments, ids } = account;
            const [credit] = await account.record({
                ...monthly(5),
                origin: 'credit',
                amountNet: -40,
            });
            const negative = await account.invoices.issue(account.invoiceOf([credit!]));
            assert.ok(negative.totalGross < 0, 'the invoice does not total below nothing');

            const listed = await payments.listUncredited({ limit: 10 });
            assert.ok(listed.includes(negative.id), 'the negative invoice is not listed');
            assert.ok(!listed.includes(ids[0]!), 'an invoice that asks for money is listed');

            const written = await payments.creditInvoice(negative.id, PAID_AT);
            assert.equal(written?.amount, -negative.totalGross);
            assert.deepEqual(written?.origin, { kind: 'invoice', invoiceId: negative.id });
            assert.equal(await payments.creditInvoice(negative.id, PAID_AT), null);
            assert.equal(await payments.creditInvoice(ids[0]!, PAID_AT), null);
            assert.ok(!(await payments.listUncredited({ limit: 10 })).includes(negative.id));
            await assert.rejects(payments.creditInvoice(NO_SUCH_VERSION, PAID_AT));
        });

        /**
         * A subscriber with two credits — the older from an invoice totalling
         * −40.00, the newer of 5.00 that payment `pi_over` left — and that
         * payment, which a refund can pay back.
         */
        async function withTwoCredits(t: TestContext, tenantId: string) {
            const account = await payable(t, tenantId);
            if (!account) return null;
            const { payments, attempts, grosses, paymentOf } = account;
            const [credit] = await account.record({
                ...monthly(5),
                origin: 'credit',
                amountNet: -40,
            });
            // Without tax, so the credit is 40.00 to the cent.
            const negative = await account.invoices.issue(
                account.invoiceOf([credit!], {}, UNTAXED),
            );
            const older = await payments.creditInvoice(
                negative.id,
                new Date('2026-01-20T00:00:00.000Z'),
            );
            assert.ok(older, 'the older credit was not written');
            const over = await payments.recordPayment(
                paymentOf(attempts[0]!, 'pi_over', sumToCents(grosses[0]!, 5)),
            );
            assert.equal(over?.credit?.amount, 5);
            return { ...account, older, newer: over!.credit! };
        }

        // @requirement SC-PRIC-083
        // @requirement SC-PRIC-031
        test('a refund pays out the credit its payment left first, then the oldest, and what none owes matches nothing', async (t) => {
            const account = await withTwoCredits(t, 'tenant-refund-order');
            if (!account) return;
            const { payments, subscriberId } = account;

            const recorded = await payments.recordRefund(refundOf('re_1', 'pi_over', 50.01));

            assert.equal(recorded.outcome, 'recorded');
            assert.ok(recorded.outcome === 'recorded');
            assert.deepEqual(recorded.parts, [
                { creditId: account.newer.id, amount: 5 },
                { creditId: account.older.id, amount: 40 },
            ]);
            assert.equal(recorded.unmatched, 5.01);
            assert.equal(recorded.refund.status, 'PENDING');
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'invoice', amount: 40, open: 0 },
                { origin: 'payment', amount: 5, open: 0 },
            ]);
        });

        // @requirement SC-PRIC-083
        test('a refund reported again changes nothing paid out, and settling it only restates it', async (t) => {
            const account = await withTwoCredits(t, 'tenant-refund-again');
            if (!account) return;
            const { payments, subscriberId } = account;
            await payments.recordRefund(refundOf('re_1', 'pi_over', 3));

            const again = await payments.recordRefund(refundOf('re_1', 'pi_over', 3));
            const settled = await payments.recordRefund(
                refundOf('re_1', 'pi_over', 3, 'SUCCEEDED'),
            );

            assert.equal(again.outcome, 'unchanged');
            assert.equal(settled.outcome, 'unchanged');
            assert.ok(settled.outcome === 'unchanged');
            assert.equal(settled.refund.status, 'SUCCEEDED');
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'invoice', amount: 40, open: 40 },
                { origin: 'payment', amount: 5, open: 2 },
            ]);
        });

        // @requirement SC-PRIC-083
        test('a refund that fails or is canceled gives back what it paid out, once, and nothing after', async (t) => {
            const account = await withTwoCredits(t, 'tenant-refund-fails');
            if (!account) return;
            const { payments, subscriberId } = account;
            await payments.recordRefund(refundOf('re_1', 'pi_over', 12));
            const failedAt = new Date('2026-02-20T09:00:00.000Z');

            const failed = await payments.recordRefund(
                refundOf('re_1', 'pi_over', 12, 'FAILED', failedAt),
            );
            assert.equal(failed.outcome, 'given-back');
            assert.ok(failed.outcome === 'given-back');
            assert.deepEqual(
                new Map(failed.parts.map((part) => [part.creditId, part.amount])),
                new Map([
                    [account.newer.id, 5],
                    [account.older.id, 7],
                ]),
            );
            assert.equal(failed.refund.endedAt?.getTime(), failedAt.getTime());
            assert.equal(
                (await payments.recordRefund(refundOf('re_1', 'pi_over', 12, 'FAILED'))).outcome,
                'unchanged',
            );
            const afterTheEnd = await payments.recordRefund(
                refundOf('re_1', 'pi_over', 12, 'SUCCEEDED'),
            );
            assert.equal(afterTheEnd.outcome, 'unchanged', 'a refund that ended paid out again');
            assert.ok(afterTheEnd.outcome === 'unchanged');
            assert.equal(afterTheEnd.refund.status, 'FAILED', 'a refund that ended was restated');
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'invoice', amount: 40, open: 40 },
                { origin: 'payment', amount: 5, open: 5 },
            ]);

            await payments.recordRefund(refundOf('re_2', 'pi_over', 1));
            const canceled = await payments.recordRefund(
                refundOf('re_2', 'pi_over', 1, 'CANCELED'),
            );
            assert.equal(canceled.outcome, 'given-back');
        });

        // @requirement SC-PRIC-083
        test('a refund in another currency than the payment it pays back is refused, and pays nothing out', async (t) => {
            const account = await withTwoCredits(t, 'tenant-refund-currency');
            if (!account) return;
            const { payments, subscriberId } = account;

            await assert.rejects(
                payments.recordRefund({ ...refundOf('re_usd', 'pi_over', 5), currency: 'USD' }),
            );

            assert.deepEqual(
                (await openCredits(payments, subscriberId)).map((credit) => credit.open),
                [40, 5],
            );
        });

        // @requirement SC-PRIC-083
        test('a refund first reported as failed pays nothing out, and one of an unknown payment writes nothing', async (t) => {
            const account = await withTwoCredits(t, 'tenant-refund-ended');
            if (!account) return;
            const { payments, subscriberId } = account;

            const ended = await payments.recordRefund(refundOf('re_1', 'pi_over', 12, 'FAILED'));
            assert.equal(ended.outcome, 'recorded');
            assert.ok(ended.outcome === 'recorded');
            assert.deepEqual(ended.parts, []);
            assert.equal(ended.unmatched, 0);

            assert.deepEqual(await payments.recordRefund(refundOf('re_2', 'pi_unknown', 12)), {
                outcome: 'unknown-payment',
            });
            assert.deepEqual(
                (await openCredits(payments, subscriberId)).map((credit) => credit.open),
                [40, 5],
            );
        });

        // @requirement SC-PRIV-028
        test('the refunds of payments are listed whatever their status, the first first, and none of a payment not asked for', async (t) => {
            const account = await withTwoCredits(t, 'tenant-refund-listed');
            if (!account) return;
            const other = await payable(t, 'tenant-refund-listed-other');
            if (!other) return;
            const { payments } = account;
            const over = await payments.findPaymentByRef('stripe-main', 'pi_over');
            assert.ok(over, 'the payment that left the newer credit was not recorded');
            const elsewhere = await other.payments.recordPayment(
                other.paymentOf(other.attempts[0]!, 'pi_other', other.grosses[0]!),
            );
            assert.ok(elsewhere, 'the other subscriber’s payment was not recorded');

            assert.deepEqual(await payments.listRefundsByPayments([over.id]), []);
            assert.deepEqual(await payments.listRefundsByPayments([]), []);

            // Recorded out of order: the later refund first.
            const day = (iso: string) => new Date(`2026-02-${iso}.000Z`);
            await payments.recordRefund(
                refundOf('re_later', 'pi_over', 2, 'PENDING', day('11T09:00:00')),
            );
            await payments.recordRefund(
                refundOf('re_first', 'pi_over', 1, 'PENDING', day('10T09:00:00')),
            );
            await payments.recordRefund(
                refundOf('re_first', 'pi_over', 1, 'SUCCEEDED', day('12T09:00:00')),
            );
            await payments.recordRefund(
                refundOf('re_failed', 'pi_over', 3, 'FAILED', day('11T10:00:00')),
            );
            await other.payments.recordRefund(
                refundOf('re_other', 'pi_other', 1, 'PENDING', day('13T09:00:00')),
            );

            assert.deepEqual(
                (await payments.listRefundsByPayments([over.id])).map((each) => [
                    each.gatewayRef,
                    each.paymentId,
                    each.amount,
                    each.currency,
                    each.status,
                ]),
                [
                    ['re_first', over.id, 1, 'EUR', 'SUCCEEDED'],
                    ['re_later', over.id, 2, 'EUR', 'PENDING'],
                    ['re_failed', over.id, 3, 'EUR', 'FAILED'],
                ],
            );
            assert.deepEqual(
                (await payments.listRefundsByPayments([elsewhere.payment.id, over.id])).map(
                    (each) => each.gatewayRef,
                ),
                ['re_first', 're_later', 're_failed', 're_other'],
            );
        });

        test('the refunds of payments are read on the transaction that recorded one', async (t) => {
            // Reducing a subscriber reads its refunds on the transaction that
            // holds it; a read beside it runs on another connection, where
            // nothing the transaction wrote is seen.
            if (!harness.adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const account = await withTwoCredits(t, 'tenant-refund-listed-on-its-transaction');
            if (!account) return;
            const { payments } = account;
            const over = await payments.findPaymentByRef('stripe-main', 'pi_over');
            assert.ok(over, 'the payment that left the newer credit was not recorded');

            const read = await harness.adapter.transactionRunner.run(async (tx) => {
                await payments.recordRefund(refundOf('re_1', 'pi_over', 3), tx);
                return payments.listRefundsByPayments([over.id], tx);
            });

            assert.deepEqual(
                read.map((each) => [each.gatewayRef, each.status]),
                [['re_1', 'PENDING']],
                'the read did not see what its transaction wrote',
            );
        });

        // @requirement SC-PRIC-083
        test('two refunds at the same moment never pay one credit out twice', async (t) => {
            const account = await withTwoCredits(t, 'tenant-refund-race');
            if (!account) return;
            const { payments, subscriberId } = account;

            const outcomes = await Promise.all([
                payments.recordRefund(refundOf('re_a', 'pi_over', 45)),
                payments.recordRefund(refundOf('re_b', 'pi_over', 45)),
            ]);

            const unmatched = outcomes.map((outcome) =>
                outcome.outcome === 'recorded' ? outcome.unmatched : NaN,
            );
            assert.deepEqual(
                [...unmatched].sort((a, b) => a - b),
                [0, 45],
                'one refund takes both credits and the other matches nothing',
            );
            assert.deepEqual(
                (await openCredits(payments, subscriberId)).map((credit) => credit.open),
                [0, 0],
            );
        });

        // @requirement SC-PRIC-083
        test('a refund waits for one still being recorded, and then finds the credits it took', async (t) => {
            const account = await withTwoCredits(t, 'tenant-refund-waits');
            if (!account) return;
            const { payments, subscriberId } = account;
            let release = () => {};
            const holding = new Promise<void>((resolve) => {
                release = resolve;
            });
            const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

            // The first refund is recorded and its transaction kept open, with
            // whatever it holds, while the second is reported.
            const first = harness.adapter.transactionRunner.run(async (tx) => {
                const recorded = await payments.recordRefund(refundOf('re_a', 'pi_over', 45), tx);
                await holding;
                return recorded;
            });
            await pause(100);
            const second = payments.recordRefund(refundOf('re_b', 'pi_over', 45));
            await pause(200);
            release();
            const [a, b] = await Promise.all([first, second]);

            assert.ok(a.outcome === 'recorded' && b.outcome === 'recorded');
            assert.equal(a.unmatched, 0);
            assert.equal(
                b.unmatched,
                45,
                'the second refund paid out a credit the first had taken',
            );
            assert.deepEqual(
                (await openCredits(payments, subscriberId)).map((credit) => credit.open),
                [0, 0],
            );
        });

        // @requirement SC-PRIC-083
        test('a payout is recorded against a credit up to what it still owes, and no further', async (t) => {
            const account = await withTwoCredits(t, 'tenant-payout');
            if (!account) return;
            const { payments, subscriberId, older } = account;
            const payout = (amount: number, creditId = older.id): NewSubscriberPayout => ({
                creditId,
                amount,
                reference: 'TRF-2026-0042',
                paidOn: '2026-03-03',
                note: 'Account no longer at the gateway',
                recordedBy: 'operator-1',
                at: new Date('2026-03-03T10:00:00.000Z'),
            });

            assert.deepEqual(await payments.recordPayout(payout(40.01)), {
                outcome: 'exceeds-open',
                open: 40,
            });
            const recorded = await payments.recordPayout(payout(40));
            assert.equal(recorded.outcome, 'recorded');
            assert.ok(recorded.outcome === 'recorded');
            assert.equal(recorded.open, 0);
            assert.equal(recorded.entry.kind, 'PAYOUT');
            assert.equal(recorded.entry.reference, 'TRF-2026-0042');
            assert.equal(recorded.entry.paidOn, '2026-03-03');
            assert.equal(recorded.entry.recordedBy, 'operator-1');
            assert.equal(recorded.entry.note, 'Account no longer at the gateway');
            assert.deepEqual(await payments.recordPayout(payout(0.01)), {
                outcome: 'exceeds-open',
                open: 0,
            });
            assert.deepEqual(await payments.recordPayout(payout(1, NO_SUCH_VERSION)), {
                outcome: 'unknown-credit',
            });

            const [standing] = await payments.listCredits(subscriberId);
            assert.equal(standing?.open, 0);
            assert.deepEqual(
                standing?.entries.map((entry) => [entry.kind, entry.amount]),
                [['PAYOUT', 40]],
            );
        });

        // @requirement SC-PRIC-083
        test('two payouts at the same moment never pay one credit out twice', async (t) => {
            const account = await withTwoCredits(t, 'tenant-payout-race');
            if (!account) return;
            const { payments, older } = account;
            const payout = (reference: string): NewSubscriberPayout => ({
                creditId: older.id,
                amount: 40,
                reference,
                paidOn: '2026-03-03',
                note: null,
                recordedBy: 'operator-1',
                at: new Date('2026-03-03T10:00:00.000Z'),
            });

            const outcomes = await Promise.all([
                payments.recordPayout(payout('TRF-1')),
                payments.recordPayout(payout('TRF-2')),
            ]);

            assert.deepEqual(outcomes.map((outcome) => outcome.outcome).sort(), [
                'exceeds-open',
                'recorded',
            ]);
        });

        // @requirement SC-PRIC-029
        test('an attempt is found by the key the gateway keeps with it', async (t) => {
            const account = await payable(t, 'tenant-pay-key');
            if (!account) return;
            const { collections, attempts } = account;

            assert.equal(
                (await collections.findByKey(attempts[0]!.attemptKey))?.id,
                attempts[0]!.id,
            );
            assert.equal(await collections.findByKey('saasicat:collect:nothing:1'), null);
        });

        // @requirement SC-PRIC-029
        test('a success reported for an attempt recorded as failed settles it, and withdraws what was planned after it', async (t) => {
            const account = await payable(t, 'tenant-pay-late');
            if (!account) return;
            const { collections, attempts, ids } = account;
            const [first] = attempts;
            await collections.recordOutcome(first!.id, FAILURE, PAID_AT);
            const planned = await collections.plan(planOf(ids[0]!, { after: 1 }));
            assert.ok(planned, 'the retry was not planned');

            const success = {
                status: 'succeeded' as const,
                paymentRef: 'pi_1',
                amountCents: 2368,
                currency: 'EUR',
            };
            assert.equal(await collections.recordOutcome(first!.id, success, PAID_AT), true);
            assert.equal(await collections.recordOutcome(first!.id, success, PAID_AT), false);

            assert.deepEqual(
                (await collections.listByInvoice(ids[0]!)).map((each) => each.status),
                ['SUCCEEDED', 'WITHDRAWN'],
            );
        });

        // @requirement SC-PRIC-029
        test('a success reported for a failed attempt leaves it failed where a later one is on its way', async (t) => {
            const account = await payable(t, 'tenant-pay-late-sent');
            if (!account) return;
            const { collections, attempts, ids } = account;
            const [first] = attempts;
            await collections.recordOutcome(first!.id, FAILURE, PAID_AT);
            const planned = await collections.plan(planOf(ids[0]!, { after: 1 }));
            assert.ok(await collections.submitPlanned(planned!.id, PAID_AT));

            const success = {
                status: 'succeeded' as const,
                paymentRef: 'pi_1',
                amountCents: 2368,
                currency: 'EUR',
            };
            assert.equal(await collections.recordOutcome(first!.id, success, PAID_AT), false);

            assert.deepEqual(
                (await collections.listByInvoice(ids[0]!)).map((each) => each.status),
                ['FAILED', 'SUBMITTED'],
            );
        });

        // -------------------------------------------------------------
        // Reversals — the credit first, then the invoice; given back part
        // for part; what matches nothing is a case to reconcile
        // -------------------------------------------------------------

        const REVERSED_AT = new Date('2026-03-20T09:00:00.000Z');
        const GIVEN_BACK_AT = new Date('2026-05-20T09:00:00.000Z');

        /** A reversal the gateway reports of payment `paymentRef`, each amount in total so far. */
        const reversalOf = (
            gatewayRef: string,
            paymentRef: string,
            withdrawn: number,
            reinstated = 0,
            at = REVERSED_AT,
        ): ReportedSubscriberReversal => ({
            gatewayAccount: 'stripe-main',
            gatewayRef,
            paymentRef,
            currency: 'EUR',
            withdrawn,
            reinstated,
            at,
        });

        /**
         * A subscriber's first invoice collected by `pi_paid`, which brought
         * `beyond` more than the invoice owed: the attempt succeeded, and the
         * payment is recorded with the credit it left.
         */
        async function paidOnce(
            t: TestContext,
            tenantId: string,
            beyond = 0,
            paymentRef = 'pi_paid',
        ) {
            const account = await payable(t, tenantId);
            if (!account) return null;
            const { collections, payments, attempts, grosses, paymentOf, ids } = account;
            const attempt = attempts[0]!;
            const gross = grosses[0]!;
            const brought = sumToCents(gross, beyond);
            await collections.recordOutcome(
                attempt.id,
                {
                    status: 'succeeded',
                    paymentRef,
                    amountCents: Math.round(brought * 100),
                    currency: 'EUR',
                },
                PAID_AT,
            );
            const recorded = await payments.recordPayment(paymentOf(attempt, paymentRef, brought));
            assert.ok(recorded, 'the payment was not recorded');
            return { ...account, attempt, gross, brought, recorded, invoiceId: ids[0]! };
        }

        // @requirement SC-PRIC-084
        test('a reversal takes the credit first and opens the invoice by what remains, once however often it is reported', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-full', 20);
            if (!account) return;
            const { payments, subscriberId, gross, brought, invoiceId, recorded } = account;
            const creditId = recorded.credit!.id;

            const reversed = await payments.recordReversal(reversalOf('du_1', 'pi_paid', brought));

            assert.equal(reversed.outcome, 'recorded');
            assert.ok(reversed.outcome === 'recorded' && reversed.withdrawal);
            assert.deepEqual(reversed.withdrawal.credits, [{ creditId, amount: 20 }]);
            assert.deepEqual(reversed.withdrawal.invoices, [{ invoiceId, amount: gross }]);
            assert.equal(reversed.withdrawal.unmatched, 0);
            assert.equal(reversed.reinstatement, null);
            assert.deepEqual(
                [
                    reversed.reversal.amount,
                    reversed.reversal.fromCredit,
                    reversed.reversal.reinstated,
                ],
                [brought, 20, 0],
            );
            assert.equal(await payments.owedBy(invoiceId), gross);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: 20, open: 0 },
            ]);

            assert.equal(
                (await payments.recordReversal(reversalOf('du_1', 'pi_paid', brought))).outcome,
                'unchanged',
            );
            assert.equal(await payments.owedBy(invoiceId), gross, 'opened twice');
        });

        // @requirement SC-PRIC-084
        test('a reversal no larger than the credit shrinks the credit alone, and one growing applies only what grew', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-part', 20);
            if (!account) return;
            const { payments, subscriberId, invoiceId } = account;

            const first = await payments.recordReversal(reversalOf('du_1', 'pi_paid', 15));
            assert.ok(first.outcome === 'recorded' && first.withdrawal);
            assert.deepEqual(first.withdrawal.invoices, []);
            assert.equal(await payments.owedBy(invoiceId), 0);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: 20, open: 5 },
            ]);

            const grown = await payments.recordReversal(reversalOf('du_1', 'pi_paid', 30.01));
            assert.ok(grown.outcome === 'recorded' && grown.withdrawal);
            assert.deepEqual(
                grown.withdrawal.credits.map((part) => part.amount),
                [5],
            );
            assert.deepEqual(grown.withdrawal.invoices, [{ invoiceId, amount: 10.01 }]);
            assert.equal(await payments.owedBy(invoiceId), 10.01);
        });

        // @requirement SC-PRIC-084
        // @requirement SC-ADM-039
        test('what meets a credit already refunded, or goes beyond the payment, is a case to reconcile', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-refunded', 20);
            if (!account) return;
            const { payments, subscriberId, brought, invoiceId, gross, recorded } = account;
            await payments.recordRefund(refundOf('re_1', 'pi_paid', 20, 'SUCCEEDED'));

            const reversed = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', sumToCents(brought, 5)),
            );

            assert.ok(reversed.outcome === 'recorded' && reversed.withdrawal);
            assert.deepEqual(reversed.withdrawal.credits, []);
            assert.equal(reversed.withdrawal.unmatched, 25);
            assert.deepEqual(
                [
                    reversed.withdrawal.case?.kind,
                    reversed.withdrawal.case?.amount,
                    reversed.withdrawal.case?.reversalId,
                    reversed.withdrawal.case?.paymentId,
                    reversed.withdrawal.case?.gatewayRef,
                ],
                ['REVERSAL_UNMATCHED', 25, reversed.reversal.id, recorded.payment.id, 'du_1'],
            );
            assert.equal(await payments.owedBy(invoiceId), gross);
            assert.deepEqual(
                (await payments.listCases({ state: 'open', subscriberId }, { limit: 10 })).map(
                    (each) => [each.kind, each.amount],
                ),
                [['REVERSAL_UNMATCHED', 25]],
            );
        });

        // @requirement SC-PRIC-084
        test('a reversal of a payment no one recorded is unknown, and one in another currency is refused', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-unknown');
            if (!account) return;
            const { payments, invoiceId } = account;

            assert.deepEqual(await payments.recordReversal(reversalOf('du_1', 'pi_nobody', 10)), {
                outcome: 'unknown-payment',
            });
            await assert.rejects(
                payments.recordReversal({ ...reversalOf('du_2', 'pi_paid', 10), currency: 'USD' }),
            );
            assert.equal(await payments.owedBy(invoiceId), 0);
        });

        // @requirement SC-PRIC-086
        // @requirement SC-ADM-039
        test('what the gateway gives back returns the reversal part for part, and closes its cases', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-won', 20);
            if (!account) return;
            const { payments, subscriberId, brought, invoiceId, recorded } = account;
            await payments.recordPayout({
                creditId: recorded.credit!.id,
                amount: 5,
                reference: 'TRF-1',
                paidOn: '2026-02-20',
                note: null,
                recordedBy: 'operator-1',
                at: PAID_AT,
            });
            const reversed = await payments.recordReversal(reversalOf('du_1', 'pi_paid', brought));
            assert.ok(reversed.outcome === 'recorded' && reversed.withdrawal?.case);
            assert.equal(reversed.withdrawal.unmatched, 5);

            const won = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', brought, brought, GIVEN_BACK_AT),
            );

            assert.ok(won.outcome === 'recorded' && won.reinstatement);
            assert.equal(won.withdrawal, null);
            assert.deepEqual(
                won.reinstatement.closedCases.map((each) => [
                    each.id,
                    each.closedBy,
                    each.closedAt?.getTime(),
                ]),
                [[reversed.withdrawal.case.id, null, GIVEN_BACK_AT.getTime()]],
            );
            assert.ok(won.reinstatement.closedCases[0]?.note);
            assert.deepEqual(won.reinstatement.credits, [
                { creditId: recorded.credit!.id, amount: 15 },
            ]);
            assert.equal(won.reinstatement.credit, null);
            assert.equal(won.reversal.reinstated, brought);
            assert.equal(won.reversal.reinstatedAt?.getTime(), GIVEN_BACK_AT.getTime());
            assert.equal(await payments.owedBy(invoiceId), 0);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: 20, open: 15 },
            ]);
            assert.equal(
                (
                    await payments.recordReversal(
                        reversalOf('du_1', 'pi_paid', brought, brought, GIVEN_BACK_AT),
                    )
                ).outcome,
                'unchanged',
            );
        });

        // @requirement SC-PRIC-086
        test('a reversal given back after the invoice was paid again leaves what was paid meanwhile as a credit', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-paid-again');
            if (!account) return;
            const { payments, subscriberId, gross, invoiceId, attempt, paymentOf } = account;
            await payments.recordReversal(reversalOf('du_1', 'pi_paid', gross));
            await payments.recordPayment(paymentOf(attempt, 'pi_again', gross));
            assert.equal(await payments.owedBy(invoiceId), 0, 'the premise: paid again');

            const won = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', gross, gross, GIVEN_BACK_AT),
            );

            assert.ok(won.outcome === 'recorded' && won.reinstatement);
            assert.deepEqual(won.reinstatement.invoices, []);
            assert.deepEqual(won.reinstatement.credit?.origin, {
                kind: 'reversal',
                reversalId: won.reversal.id,
            });
            assert.equal(won.reinstatement.credit?.amount, gross);
            assert.equal(await payments.owedBy(invoiceId), 0);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'reversal', amount: gross, open: gross },
            ]);
        });

        // @requirement SC-PRIC-086
        test('a give-back in part covers what matched nothing first, and the rest returns later', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-in-part', 20);
            if (!account) return;
            const { payments, brought, invoiceId, gross } = account;
            await payments.recordRefund(refundOf('re_1', 'pi_paid', 20, 'SUCCEEDED'));
            await payments.recordReversal(reversalOf('du_1', 'pi_paid', brought));

            const refundedPart = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', brought, 19.99, GIVEN_BACK_AT),
            );
            assert.ok(refundedPart.outcome === 'recorded' && refundedPart.reinstatement);
            assert.deepEqual(
                refundedPart.reinstatement.closedCases,
                [],
                'a cent short closes nothing',
            );
            const covered = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', brought, 20, GIVEN_BACK_AT),
            );
            assert.ok(covered.outcome === 'recorded' && covered.reinstatement);
            assert.equal(covered.reinstatement.closedCases.length, 1);
            assert.equal(await payments.owedBy(invoiceId), gross, 'the invoice still owes');

            await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', brought, brought, GIVEN_BACK_AT),
            );
            assert.equal(await payments.owedBy(invoiceId), 0);
        });

        // @requirement SC-PRIC-086
        test('a reversal first seen given back in full changes what its invoice owes by nothing', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-seen-won', 20);
            if (!account) return;
            const { payments, subscriberId, brought, invoiceId } = account;

            const seen = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', brought, brought, GIVEN_BACK_AT),
            );

            assert.equal(seen.outcome, 'recorded');
            assert.equal(await payments.owedBy(invoiceId), 0);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: 20, open: 20 },
            ]);
        });

        // @requirement SC-PRIC-084
        test('two reports of one reversal at the same moment take it back once', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-race', 20);
            if (!account) return;
            const { payments, brought, invoiceId, gross } = account;

            const outcomes = await Promise.all([
                payments.recordReversal(reversalOf('du_1', 'pi_paid', brought)),
                payments.recordReversal(reversalOf('du_1', 'pi_paid', brought)),
            ]);

            assert.deepEqual(outcomes.map((outcome) => outcome.outcome).sort(), [
                'recorded',
                'unchanged',
            ]);
            assert.equal(await payments.owedBy(invoiceId), gross);
        });

        // @requirement SC-PRIC-084
        test('two reports at once of a reversal already recorded apply what grew once', async (t) => {
            // A first report is written under the reversal's unique key, which
            // makes a second one wait for it. A later report finds the row
            // already there, so nothing but the turn the reversal takes keeps
            // two of them from applying the same growth twice.
            const account = await paidOnce(t, 'tenant-reversal-race-grown', 20);
            if (!account) return;
            const { payments, invoiceId, subscriberId } = account;
            await payments.recordReversal(reversalOf('du_1', 'pi_paid', 10));

            const outcomes = await Promise.all([
                payments.recordReversal(reversalOf('du_1', 'pi_paid', 30)),
                payments.recordReversal(reversalOf('du_1', 'pi_paid', 30)),
            ]);

            assert.deepEqual(outcomes.map((outcome) => outcome.outcome).sort(), [
                'recorded',
                'unchanged',
            ]);
            assert.equal(await payments.owedBy(invoiceId), 10);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: 20, open: 0 },
            ]);
        });

        // @requirement SC-PRIC-087
        test('a credit another payment for the same invoice left covers what a reversal would open again, and is owed again when it is given back', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-covered', 20);
            if (!account) return;
            const { payments, attempt, paymentOf, brought, gross, invoiceId, subscriberId } =
                account;
            const own = account.recorded.credit!.id;
            // Later than the payment it covers for, so the two credits read in one order.
            const late = await payments.recordPayment(
                paymentOf(attempt, 'pi_late', 10, { at: new Date(PAID_AT.getTime() + 60_000) }),
            );
            const covering = late!.credit!.id;
            const opened = (Math.round(gross * 100) - 1000) / 100;

            const reversed = await payments.recordReversal(reversalOf('du_1', 'pi_paid', brought));

            assert.ok(reversed.outcome === 'recorded' && reversed.withdrawal);
            assert.deepEqual(reversed.withdrawal.credits, [{ creditId: own, amount: 20 }]);
            assert.deepEqual(reversed.withdrawal.covering, [{ creditId: covering, amount: 10 }]);
            assert.deepEqual(reversed.withdrawal.invoices, [{ invoiceId, amount: opened }]);
            assert.equal(await payments.owedBy(invoiceId), opened);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: 20, open: 0 },
                { origin: 'payment', amount: 10, open: 0 },
            ]);

            await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', brought, brought, GIVEN_BACK_AT),
            );

            assert.equal(await payments.owedBy(invoiceId), 0);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: 20, open: 20 },
                { origin: 'payment', amount: 10, open: 10 },
            ]);
        });

        /**
         * An invoice paid twice: `pi_paid` settles it and `pi_late`, a minute
         * later, leaves a credit of the whole amount.
         */
        async function paidTwice(t: TestContext, tenantId: string) {
            const account = await paidOnce(t, tenantId);
            if (!account) return null;
            const { payments, attempt, paymentOf, gross } = account;
            const late = await payments.recordPayment(
                paymentOf(attempt, 'pi_late', gross, { at: new Date(PAID_AT.getTime() + 60_000) }),
            );
            assert.ok(late?.credit, 'the second payment left no credit');
            return { ...account, late };
        }

        /** What two reversals of an invoice paid twice leave, whatever their order. */
        async function bothTakenBack(account: NonNullable<Awaited<ReturnType<typeof paidTwice>>>) {
            const { payments, invoiceId, subscriberId, gross } = account;
            assert.equal(await payments.owedBy(invoiceId), gross);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: gross, open: 0 },
            ]);
            assert.deepEqual(
                await payments.listCases({ state: 'open', subscriberId }, { limit: 10 }),
                [],
            );
        }

        // @requirement SC-PRIC-090
        test('a payment whose credit covered another reversal, reversed itself, lifts the cover first', async (t) => {
            const account = await paidTwice(t, 'tenant-reversal-lift');
            if (!account) return;
            const { payments, gross, invoiceId, recorded } = account;
            await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross));

            const lifting = await payments.recordReversal(reversalOf('du_b', 'pi_late', gross));

            assert.ok(lifting.outcome === 'recorded' && lifting.withdrawal);
            assert.deepEqual(
                lifting.withdrawal.uncovered.map((each) => [
                    each.paymentId,
                    each.amount,
                    each.invoices,
                    each.unmatched,
                ]),
                [[recorded.payment.id, gross, [{ invoiceId, amount: gross }], 0]],
            );
            assert.deepEqual(
                [
                    lifting.withdrawal.credits.map((part) => part.amount),
                    lifting.withdrawal.unmatched,
                ],
                [[gross], 0],
            );
            await bothTakenBack(account);

            // The earlier reversal given back settles the invoice again, and the
            // credit of the payment reversed since stays taken.
            await payments.recordReversal(
                reversalOf('du_a', 'pi_paid', gross, gross, GIVEN_BACK_AT),
            );
            assert.equal(await payments.owedBy(invoiceId), 0);
            assert.deepEqual(await openCredits(payments, account.subscriberId), [
                { origin: 'payment', amount: gross, open: 0 },
            ]);
        });

        // @requirement SC-PRIC-090
        test('the same two reversals in the other order end alike', async (t) => {
            const account = await paidTwice(t, 'tenant-reversal-lift-other-order');
            if (!account) return;
            const { payments, gross } = account;

            await payments.recordReversal(reversalOf('du_b', 'pi_late', gross));
            await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross));

            await bothTakenBack(account);
        });

        /** An invoice paid three times: `pi_third`, a minute after `pi_late`, leaves a credit of the whole amount as well. */
        async function paidThrice(t: TestContext, tenantId: string) {
            const account = await paidTwice(t, tenantId);
            if (!account) return null;
            const { payments, attempt, paymentOf, gross } = account;
            const third = await payments.recordPayment(
                paymentOf(attempt, 'pi_third', gross, {
                    at: new Date(PAID_AT.getTime() + 120_000),
                }),
            );
            assert.ok(third?.credit, 'the third payment left no credit');
            return { ...account, third };
        }

        /** Two of an invoice's three payments reversed: the third payment's credit settles it. */
        async function twoOfThreeTakenBack(
            account: NonNullable<Awaited<ReturnType<typeof paidThrice>>>,
        ) {
            const { payments, invoiceId, subscriberId, gross } = account;
            assert.equal(await payments.owedBy(invoiceId), 0);
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: gross, open: 0 },
                { origin: 'payment', amount: gross, open: 0 },
            ]);
        }

        // @requirement SC-PRIC-090
        test("a cover lifted is taken of another payment's credit for the invoice, as the reversal would have been without the cover", async (t) => {
            const account = await paidThrice(t, 'tenant-reversal-lift-covered-again');
            if (!account) return;
            const { payments, gross, third } = account;
            await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross));

            const lifting = await payments.recordReversal(reversalOf('du_b', 'pi_late', gross));

            assert.ok(lifting.outcome === 'recorded' && lifting.withdrawal);
            assert.deepEqual(
                lifting.withdrawal.uncovered.map((each) => [each.covering, each.invoices]),
                [[[{ creditId: third.credit!.id, amount: gross }], []]],
            );
            await twoOfThreeTakenBack(account);
        });

        // @requirement SC-PRIC-090
        test('the same two of three reversals in the other order end alike', async (t) => {
            const account = await paidThrice(t, 'tenant-reversal-lift-covered-again-other-order');
            if (!account) return;
            const { payments, gross } = account;

            await payments.recordReversal(reversalOf('du_b', 'pi_late', gross));
            await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross));

            await twoOfThreeTakenBack(account);
        });

        // @requirement SC-PRIC-090
        test('a cover lifted is taken of what the covering credits still hold once the reversal lifting it is written', async (t) => {
            const account = await payable(t, 'tenant-reversal-lift-after-the-withdrawal');
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids, subscriberId } = account;
            const [attempt, gross, invoiceId] = [attempts[0]!, grosses[0]!, ids[0]!];
            assert.ok(
                gross > 5,
                'the premise: the invoice is more than the scenario pays beside it',
            );
            const later = (minutes: number) => ({
                at: new Date(PAID_AT.getTime() + minutes * 60_000),
            });
            // pi_part settles 2; pi_rest the rest and leaves 2; pi_third leaves 3.
            await payments.recordPayment(paymentOf(attempt, 'pi_part', 2));
            await payments.recordPayment(paymentOf(attempt, 'pi_rest', gross, later(1)));
            await payments.recordPayment(paymentOf(attempt, 'pi_third', 3, later(2)));
            await payments.recordReversal(reversalOf('du_a', 'pi_part', 2));

            await payments.recordReversal(reversalOf('du_b', 'pi_rest', gross));

            // Taken back: pi_part's 2 and the whole of pi_rest; what pi_third
            // left covers 3 of it, once and no more.
            assert.equal(await payments.owedBy(invoiceId), sumToCents(gross, -3));
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: 2, open: 0 },
                { origin: 'payment', amount: 3, open: 0 },
            ]);
        });

        // @requirement SC-PRIC-086
        test('a case a reversal opens as it grows after a give-back is covered only by what is given back after it', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-grows-after-a-give-back', 5);
            if (!account) return;
            const { payments, invoiceId, subscriberId } = account;
            // 3 taken of the credit and given back to it, then the credit paid out.
            await payments.recordReversal(reversalOf('du_1', 'pi_paid', 3));
            await payments.recordReversal(reversalOf('du_1', 'pi_paid', 3, 3, GIVEN_BACK_AT));
            await payments.recordRefund(refundOf('re_1', 'pi_paid', 5));
            // Grown to 8: 2 meet the credit paid out, 3 open the invoice.
            await payments.recordReversal(reversalOf('du_1', 'pi_paid', 8, 3, GIVEN_BACK_AT));
            assert.deepEqual(
                [
                    (await payments.listCases({ state: 'open', subscriberId }, { limit: 10 })).map(
                        (each) => [each.gatewayRef, each.amount],
                    ),
                    await payments.owedBy(invoiceId),
                ],
                [[['du_1', 2]], 3],
                'the premise: a case of 2, opened after the give-back',
            );

            const later = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', 8, 4, GIVEN_BACK_AT),
            );

            assert.ok(later.outcome === 'recorded' && later.reinstatement);
            assert.deepEqual(
                [
                    later.reinstatement.closedCases,
                    later.reinstatement.invoices,
                    later.reversal.reinstatedToCases,
                ],
                [[], [], 1],
            );
            assert.equal(
                (await payments.listCases({ state: 'open', subscriberId }, { limit: 10 })).length,
                1,
            );
            assert.equal(await payments.owedBy(invoiceId), 3);

            // What covered the case is kept: of 2 more, 1 covers the rest of it and
            // 1 settles the invoice again.
            const last = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', 8, 6, GIVEN_BACK_AT),
            );
            assert.ok(last.outcome === 'recorded' && last.reinstatement);
            assert.deepEqual(
                [last.reinstatement.closedCases.length, last.reversal.reinstatedToCases],
                [1, 2],
            );
            assert.equal(await payments.owedBy(invoiceId), 2);
        });

        // @requirement SC-PRIC-087
        test("a part given back returns to the payment's own credit before a covering one", async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-given-in-order', 20);
            if (!account) return;
            const { payments, attempt, paymentOf, brought, subscriberId } = account;
            await payments.recordPayment(
                paymentOf(attempt, 'pi_late', 10, { at: new Date(PAID_AT.getTime() + 60_000) }),
            );
            await payments.recordReversal(reversalOf('du_1', 'pi_paid', brought));

            await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', brought, 15, GIVEN_BACK_AT),
            );

            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: 20, open: 15 },
                { origin: 'payment', amount: 10, open: 0 },
            ]);
        });

        // @requirement SC-PRIC-102
        test('a reversed attempt frees its invoice for another payment method once it is followed up', async (t) => {
            const account = await paidOnce(t, 'tenant-reversal-again');
            if (!account) return;
            const { collections, payments, attempt, gross, invoiceId, subscriberId } = account;
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            if (!methods) return;
            await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_replaced', '2026-03-21T10:00:00.000Z'),
            );
            assert.equal(await collections.markReversed(attempt.id, REVERSED_AT), true);
            assert.equal(await collections.markReversed(attempt.id, REVERSED_AT), false, 'twice');
            assert.equal((await collections.findById(attempt.id))?.status, 'REVERSED');
            assert.ok(
                !(await collections.listCollectableAgain({ limit: 50 })).includes(invoiceId),
                'collected again while nothing is owed',
            );

            await payments.recordReversal(reversalOf('du_1', 'pi_paid', gross));
            assert.ok(
                !(await collections.listCollectableAgain({ limit: 50 })).includes(invoiceId),
                'collected again before the subscriber is told',
            );
            assert.ok((await collections.listToFollowUp({ limit: 50 })).includes(attempt.id));
            assert.equal(await collections.markFollowedUp(attempt.id, REVERSED_AT), true);

            assert.ok((await collections.listCollectableAgain({ limit: 50 })).includes(invoiceId));
            const planned = await collections.plan(planOf(invoiceId, { after: 1 }));
            assert.equal(planned?.attempt, 2);
        });

        // @requirement SC-PRIC-102
        test('an attempt that failed before its payment arrived is marked reversed and followed up again, one on its way is not', async (t) => {
            const account = await payable(t, 'tenant-reversal-not-succeeded');
            if (!account) return;
            const { collections, attempts } = account;
            const [first] = attempts;

            assert.equal(
                await collections.markReversed(first!.id, REVERSED_AT),
                false,
                'on its way',
            );
            await collections.recordOutcome(first!.id, FAILURE, PAID_AT);
            assert.equal(await collections.markFollowedUp(first!.id, PAID_AT), true);

            assert.equal(await collections.markReversed(first!.id, REVERSED_AT), true);
            const reversed = await collections.findById(first!.id);
            assert.deepEqual([reversed?.status, reversed?.followedUpAt], ['REVERSED', null]);
            assert.ok((await collections.listToFollowUp({ limit: 50 })).includes(first!.id));
            assert.equal(await collections.markReversed(first!.id, REVERSED_AT), false, 'twice');
        });

        // @requirement SC-PRIC-102
        test('an invoice is collected again with no payment method one of its payments was reversed on, once every reversal was followed up', async (t) => {
            const account = await payable(t, 'tenant-reversal-late');
            if (!account) return;
            const { collections, payments, attempts, grosses, ids, subscriberId, paymentOf } =
                account;
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            if (!methods) return;
            const invoiceId = ids[0]!;
            const used = await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_used', '2026-01-20T10:00:00.000Z'),
            );
            // The first attempt fails, and so does the second, made with the
            // payment method in use; its payment arrives after all while a
            // third is on its way, which fails as well.
            await collections.recordOutcome(attempts[0]!.id, FAILURE, PAID_AT);
            await collections.markFollowedUp(attempts[0]!.id, PAID_AT);
            const second = await collections.plan({
                ...planOf(invoiceId, { after: 1 }),
                paymentMethodId: used.method.id,
            });
            assert.ok(second && (await collections.submitPlanned(second.id, PAID_AT)));
            await collections.recordOutcome(second.id, FAILURE, PAID_AT);
            await collections.markFollowedUp(second.id, PAID_AT);
            const third = await collections.plan(
                planOf(invoiceId, { after: 2, paymentMethodType: 'sepa_debit' }),
            );
            assert.ok(third && (await collections.submitPlanned(third.id, PAID_AT)));
            const success = {
                status: 'succeeded' as const,
                paymentRef: 'pi_late',
                amountCents: Math.round(grosses[0]! * 100),
                currency: 'EUR',
            };
            assert.equal(await collections.recordOutcome(second.id, success, PAID_AT), false);
            await payments.recordPayment(paymentOf(second, 'pi_late', grosses[0]!));
            await collections.recordOutcome(third.id, FAILURE, PAID_AT);
            await collections.markFollowedUp(third.id, PAID_AT);

            await payments.recordReversal(reversalOf('du_1', 'pi_late', grosses[0]!));
            assert.equal(await collections.markReversed(second.id, REVERSED_AT), true);

            const collectable = async () =>
                (await collections.listCollectableAgain({ limit: 50 })).includes(invoiceId);
            assert.equal(
                await collectable(),
                false,
                'collected again before the subscriber is told',
            );
            assert.equal(await collections.markFollowedUp(second.id, REVERSED_AT), true);
            assert.equal(
                await collectable(),
                false,
                'collected again with the payment method a payment was reversed on',
            );
            await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_new', '2026-03-21T10:00:00.000Z'),
            );
            assert.equal(await collectable(), true);
        });

        // @requirement SC-ADM-039
        test('cases are listed open or closed, the oldest first, page by page, and closed once with a note', async (t) => {
            const account = await paidOnce(t, 'tenant-cases');
            if (!account) return;
            const { payments, subscriberId } = account;
            for (const [index, ref] of ['re_1', 're_2', 're_3'].entries()) {
                await payments.recordRefund(
                    refundOf(
                        ref,
                        'pi_paid',
                        1 + index,
                        'PENDING',
                        new Date(Date.UTC(2026, 1, 10 + index)),
                    ),
                );
            }
            const page = (state: 'open' | 'closed', after?: string) =>
                payments.listCases({ state, subscriberId }, { limit: 2, after });

            const first = await page('open');
            assert.deepEqual(
                first.map((each) => each.amount),
                [1, 2],
            );
            assert.deepEqual(
                (await page('open', first[1]!.id)).map((each) => each.amount),
                [3],
            );
            assert.deepEqual(
                await payments.listCases({ state: 'open', subscriberId: 'nobody' }, { limit: 2 }),
                [],
            );

            const closing = {
                caseId: first[0]!.id,
                note: 'Recovered by transfer TRF-9.',
                closedBy: 'operator-1',
                at: GIVEN_BACK_AT,
            };
            const closed = await payments.closeCase(closing);
            assert.ok(closed.outcome === 'closed');
            assert.deepEqual(
                [closed.case.closedBy, closed.case.note, closed.case.closedAt?.getTime()],
                ['operator-1', 'Recovered by transfer TRF-9.', GIVEN_BACK_AT.getTime()],
            );
            const again = await payments.closeCase({ ...closing, note: 'Another note.' });
            assert.ok(again.outcome === 'already-closed');
            assert.equal(again.case.note, 'Recovered by transfer TRF-9.');
            assert.deepEqual(await payments.closeCase({ ...closing, caseId: NO_SUCH_VERSION }), {
                outcome: 'unknown-case',
            });
            assert.deepEqual(
                (await page('closed')).map((each) => each.id),
                [first[0]!.id],
            );
            assert.deepEqual(
                (await page('open')).map((each) => each.amount),
                [2, 3],
            );
        });

        // @requirement SC-ADM-039
        test("a refund's unmatched part opens one case, and its failure closes it", async (t) => {
            const account = await paidOnce(t, 'tenant-case-refund');
            if (!account) return;
            const { payments, subscriberId } = account;

            const recorded = await payments.recordRefund(refundOf('re_1', 'pi_paid', 30));
            assert.ok(recorded.outcome === 'recorded' && recorded.case);
            assert.deepEqual(
                [recorded.case.kind, recorded.case.refundId, recorded.case.amount],
                ['REFUND_UNMATCHED', recorded.refund.id, 30],
            );
            await payments.recordRefund(refundOf('re_1', 'pi_paid', 30, 'SUCCEEDED'));
            assert.equal(
                (await payments.listCases({ state: 'open', subscriberId }, { limit: 10 })).length,
                1,
                'opened twice',
            );

            const failed = await payments.recordRefund(refundOf('re_1', 'pi_paid', 30, 'FAILED'));
            assert.ok(failed.outcome === 'given-back');
            assert.deepEqual(
                failed.closedCases.map((each) => [each.id, each.closedBy]),
                [[recorded.case.id, null]],
            );
            assert.deepEqual(
                await payments.listCases({ state: 'open', subscriberId }, { limit: 10 }),
                [],
            );
        });

        // @requirement SC-PRIC-030
        test('the accounts a credit not paid out is held at', async (t) => {
            const account = await paidOnce(t, 'tenant-credits-held', 20);
            if (!account) return;
            const { payments, recorded } = account;
            assert.deepEqual(await payments.accountsHoldingCredits(), ['stripe-main']);

            await payments.recordPayout({
                creditId: recorded.credit!.id,
                amount: 20,
                reference: 'TRF-1',
                paidOn: '2026-02-20',
                note: null,
                recordedBy: 'operator-1',
                at: PAID_AT,
            });
            assert.deepEqual(await payments.accountsHoldingCredits(), []);

            await payments.recordReversal(reversalOf('du_1', 'pi_paid', 5));
            assert.deepEqual(
                await payments.accountsHoldingCredits(),
                [],
                'a reversal paid nothing out',
            );
        });

        // @requirement SC-ADM-039
        test('what several invoices owe, in one read', async (t) => {
            const account = await payable(t, 'tenant-owed-several', 2);
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids } = account;
            await payments.recordPayment(
                paymentOf(attempts[0]!, 'pi_1', sumToCents(grosses[0]!, -0.01)),
            );

            const owed = await payments.owedByInvoices([...ids, NO_SUCH_VERSION]);
            assert.deepEqual(
                owed.sort((a, b) => ids.indexOf(a.invoiceId) - ids.indexOf(b.invoiceId)),
                [
                    { invoiceId: ids[0], owed: 0.01 },
                    { invoiceId: ids[1], owed: grosses[1] },
                ],
            );
            assert.deepEqual(await payments.owedByInvoices([]), []);
        });

        // @requirement SC-PRIC-036
        test('an attempt is planned for what the invoice owes when it is planned, a payment arrived since counted', async (t) => {
            const account = await payable(t, 'tenant-plan-what-is-owed');
            if (!account) return;
            const { collections, payments, attempts, grosses, paymentOf, ids } = account;
            await collections.recordOutcome(attempts[0]!.id, FAILURE, STARTED_AT);
            // A late payment of part of it, for the attempt that failed.
            await payments.recordPayment(paymentOf(attempts[0]!, 'pi_late', 10));

            const planned = await collections.plan(planOf(ids[0]!, { after: 1 }));

            assert.equal(planned?.amount, sumToCents(grosses[0]!, -10));
        });

        // -------------------------------------------------------------
        // Cancellations — an invoice corrected by a cancellation invoice
        // and its replacement, in the turn of its chain
        // -------------------------------------------------------------

        /** When the scenarios below cancel an invoice, and what they give as the reason. */
        const CANCELLED_AT = new Date('2026-03-02T09:00:00.000Z');
        const CANCELLATION_REASON = 'The billing address was wrong.';
        const CORRECTION_ISSUE = {
            issuedAt: CANCELLED_AT,
            timeZone: 'Europe/Berlin',
            numberPrefix: 'EX',
        };

        /** The treatment a replacement is issued under where its subscriber turned out to owe the tax. */
        const REVERSE_CHARGE: TaxTreatment = {
            kind: 'reverse-charge',
            rate: 0,
            note: 'Steuerschuldnerschaft des Leistungsempfängers',
            adapter: { name: '@saasicat/tax-de', version: '1.0.0-rc.25' },
        };

        /**
         * Cancels `invoiceId` as the platform does (`SC-PRIC-095`): in the turn of
         * its chain, the cancellation invoice and — unless `replace` is false — a
         * replacement under `treatment`, then what was paid for the invoice moved
         * onto the replacement, or into credits. `owed` names the lines not owed,
         * or not in full: their counter-entries are written on the same turn and
         * stand on the replacement, where any is still owed (`SC-PRIC-020`).
         * `pause` holds the turn after the shares are read; `fail` throws once
         * everything is written, so that the transaction rolls back.
         */
        async function cancelInvoice(
            invoiceId: string,
            {
                replace = true,
                owed,
                treatment = INVOICE_TREATMENT,
                pause = 0,
                fail = false,
            }: {
                replace?: boolean;
                owed?: { position: number; owed: number }[];
                treatment?: TaxTreatment;
                pause?: number;
                fail?: boolean;
            } = {},
        ) {
            const invoices = harness.adapter.subscriptionInvoiceRepository!;
            const payments = harness.adapter.subscriberPaymentRepository!;
            const ledger = harness.adapter.subscriberLedgerRepository!;
            return harness.adapter.transactionRunner.run(async (tx) => {
                const chain = await invoices.holdChain(invoiceId, tx);
                const cancelled = chain?.invoices.find((each) => each.id === invoiceId);
                assert.ok(cancelled, `invoice ${invoiceId} was not found in its chain`);
                const shares = await payments.sharesOf(invoiceId, tx);
                if (pause > 0) await sleep(pause);
                const issue = {
                    ...CORRECTION_ISSUE,
                    subscriber: cancelled.subscriber,
                    issuer: cancelled.issuer,
                    footer: cancelled.footer,
                    treatment,
                    tax: taxPerRate,
                    paymentTermDays: 14,
                    directDebitLeadDays: 5,
                    payment: cancelled.payment,
                    paid: paidByShares(shares),
                };
                const corrections = owed
                    ? lineCorrectionsOf(cancelled, owed, {
                          journal: await ledger.listBySubscription(cancelled.subscriptionId, tx),
                          reduces: () => ({ source: 'plan' }),
                          reason: CANCELLATION_REASON,
                          bookedAt: CANCELLED_AT,
                      })
                    : null;
                const counterEntries =
                    corrections && corrections.counterEntries.length > 0
                        ? await ledger.recordCharges(corrections.counterEntries, tx)
                        : [];
                const planned =
                    corrections && draftCorrectedReplacementInvoice(cancelled, issue, corrections);
                const replacement = !replace
                    ? null
                    : corrections
                      ? planned &&
                        writtenReplacementOf(
                            planned,
                            corrections.counterEntries.map(
                                (entry) =>
                                    counterEntries.find(
                                        (each) => each.sourceRef === entry.sourceRef,
                                    )!.id,
                            ),
                        )
                      : draftReplacementInvoice(cancelled, issue);
                const issued = await invoices.issueCancellation(
                    {
                        cancelledInvoiceId: invoiceId,
                        cancellation: draftCancellationInvoice(cancelled, CORRECTION_ISSUE),
                        replacement,
                        reason: CANCELLATION_REASON,
                        correctedSubscriber: null,
                        deliverTo: null,
                        cancelledBy: 'operator-1',
                        cancelledAt: CANCELLED_AT,
                    },
                    tx,
                );
                const credits = await payments.moveShares(
                    {
                        cancellationId: issued.cancellation.id,
                        cancelledInvoiceId: invoiceId,
                        replacementInvoiceId: issued.replacement?.id ?? null,
                        parts: movedPaymentParts(shares, issued.replacement?.totalGross ?? 0),
                        at: CANCELLED_AT,
                    },
                    tx,
                );
                if (fail) throw new Error('the run that cancelled it failed');
                return { ...issued, credits };
            });
        }

        /** What each payment still settles of `invoiceId`, the payments by their gateway reference. */
        async function sharesByRef(invoiceId: string) {
            const payments = harness.adapter.subscriberPaymentRepository!;
            const shares = await harness.adapter.transactionRunner.run((tx) =>
                payments.sharesOf(invoiceId, tx),
            );
            const refs = new Map<string, string>();
            for (const share of shares) {
                const payment = await payments.findPaymentById(share.paymentId);
                refs.set(share.paymentId, payment?.gatewayRef ?? share.paymentId);
            }
            return shares
                .map((share) => [refs.get(share.paymentId), share.amount])
                .sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'en'));
        }

        /** Hands invoice `invoiceId`'s document to the mail, as the run does before collecting it. */
        async function deliver(invoiceId: string) {
            const invoices = harness.adapter.subscriptionInvoiceRepository!;
            await invoices.recordRendering(invoiceId, renderingOf(CHECKSUM));
            await invoices.markArchived(invoiceId, STARTED_AT, CHECKSUM);
            await invoices.claimDelivery(invoiceId, STARTED_AT, STARTED_AT);
            await invoices.markDelivered(invoiceId, {
                claimedAt: STARTED_AT,
                at: STARTED_AT,
                to: 'billing@example.com',
            });
        }

        /** `amount` taken the other way, nothing staying nothing. */
        const reversedAmount = (amount: number) => (amount === 0 ? 0 : -amount);

        /** The journal's corrections of `subscriptionId`, as charge, invoice and amount. */
        async function correctionsOf(subscriptionId: string) {
            const ledger = harness.adapter.subscriberLedgerRepository!;
            return (await ledger.listBySubscription(subscriptionId))
                .filter((entry) => entry.origin === 'correction')
                .map((entry) => [
                    entry.correction?.chargeId,
                    entry.correction?.invoiceId,
                    entry.amountNet,
                ]);
        }

        test('a charge owed in part is lowered by a counter-entry on the same turn, which the replacement carries after the line it corrects', async (t) => {
            const account = await payable(t, 'tenant-cancel-owed-in-part');
            if (!account) return;
            const { invoices, ids } = account;
            const invoiceId = ids[0]!;
            const original = await invoices.findById(invoiceId);
            assert.ok(original);
            const line = original.lines[0]!;

            const { replacement } = await cancelInvoice(invoiceId, {
                owed: [{ position: 1, owed: 9.95 }],
            });

            assert.ok(replacement, 'no replacement was written');
            const read = await invoices.findById(replacement.id);
            assert.deepEqual(
                read?.lines.map((each) => [
                    each.position,
                    each.origin,
                    each.amountNet,
                    each.correctedPosition,
                    each.correctsPosition,
                ]),
                [
                    [1, line.origin, line.amountNet, 1, null],
                    [2, 'correction', -sumToCents(line.amountNet, -9.95), null, 1],
                ],
            );
            assert.equal(read?.totalNet, 9.95);
            assert.deepEqual(await correctionsOf(original.subscriptionId), [
                [line.chargeId, invoiceId, -sumToCents(line.amountNet, -9.95)],
            ]);
        });

        test('a charge owed no more leaves no replacement, its counter-entry on no invoice, and the run does not take it', async (t) => {
            const account = await payable(t, 'tenant-cancel-owed-no-more');
            if (!account) return;
            const { invoices, ids } = account;
            const invoiceId = ids[0]!;
            const original = await invoices.findById(invoiceId);
            assert.ok(original);

            const { replacement, cancellation } = await cancelInvoice(invoiceId, {
                owed: [{ position: 1, owed: 0 }],
            });

            assert.equal(replacement, null);
            assert.equal(cancellation.replacementInvoiceId, null);
            assert.deepEqual(await correctionsOf(original.subscriptionId), [
                [original.lines[0]!.chargeId, invoiceId, -original.lines[0]!.amountNet],
            ]);
            assert.deepEqual(await invoices.listUninvoicedCharges(original.subscriptionId), []);
        });

        test('a cancellation whose turn fails writes no counter-entry', async (t) => {
            const account = await payable(t, 'tenant-cancel-owed-fails');
            if (!account) return;
            const { invoices, ids } = account;
            const invoiceId = ids[0]!;
            const original = await invoices.findById(invoiceId);
            assert.ok(original);

            await assert.rejects(
                cancelInvoice(invoiceId, { owed: [{ position: 1, owed: 9.95 }], fail: true }),
                /the run that cancelled it failed/,
            );

            assert.deepEqual(await correctionsOf(original.subscriptionId), []);
            const chain = await harness.adapter.transactionRunner.run((tx) =>
                invoices.holdChain(invoiceId, tx),
            );
            assert.deepEqual(
                [chain?.invoices.map((each) => each.id), chain?.cancellations],
                [[invoiceId], []],
            );
        });

        test("a replacement whose correction's line names no line of it, or a position it lacks, is refused, and nothing is written", async (t) => {
            const account = await payable(t, 'tenant-cancel-owed-misnamed');
            if (!account) return;
            const { invoices, ids } = account;
            const ledger = harness.adapter.subscriberLedgerRepository!;
            const invoiceId = ids[0]!;
            const original = await invoices.findById(invoiceId);
            assert.ok(original);

            for (const [what, corrects] of [
                ['names none', null],
                ['names a position it lacks', 9],
            ] as const) {
                await assert.rejects(
                    harness.adapter.transactionRunner.run(async (tx) => {
                        const chain = await invoices.holdChain(invoiceId, tx);
                        const cancelled = chain?.invoices.find((each) => each.id === invoiceId);
                        assert.ok(cancelled);
                        const charge = (
                            await ledger.listBySubscription(cancelled.subscriptionId, tx)
                        ).find((entry) => entry.id === cancelled.lines[0]!.chargeId);
                        assert.ok(charge);
                        const [counterEntry] = await ledger.recordCharges(
                            [
                                counterEntryOf(charge, {
                                    invoiceId,
                                    by: 1,
                                    reason: CANCELLATION_REASON,
                                    bookedAt: CANCELLED_AT,
                                }),
                            ],
                            tx,
                        );
                        const replacement = draftReplacementInvoice(cancelled, {
                            ...CORRECTION_ISSUE,
                            subscriber: cancelled.subscriber,
                            issuer: cancelled.issuer,
                            footer: cancelled.footer,
                            treatment: INVOICE_TREATMENT,
                            tax: taxPerRate,
                            paymentTermDays: 14,
                            directDebitLeadDays: 5,
                            payment: cancelled.payment,
                            paid: 0,
                        });
                        replacement.lines.push({
                            ...replacement.lines[0]!,
                            position: 2,
                            chargeId: counterEntry!.id,
                            origin: 'correction',
                            amountNet: -1,
                            correctedPosition: null,
                            correctsPosition: corrects,
                        });
                        await invoices.issueCancellation(
                            {
                                cancelledInvoiceId: invoiceId,
                                cancellation: draftCancellationInvoice(cancelled, CORRECTION_ISSUE),
                                replacement,
                                reason: CANCELLATION_REASON,
                                correctedSubscriber: null,
                                deliverTo: null,
                                cancelledBy: 'operator-1',
                                cancelledAt: CANCELLED_AT,
                            },
                            tx,
                        );
                    }),
                    `a correction's line that ${what} was written`,
                );
            }

            assert.deepEqual(await correctionsOf(original.subscriptionId), []);
            const chain = await harness.adapter.transactionRunner.run((tx) =>
                invoices.holdChain(invoiceId, tx),
            );
            assert.deepEqual(chain?.cancellations, []);
        });

        // @requirement SC-PRIC-099
        test('a replacement the moved payment settles is not due, though issued without a payment method and one is in use', async (t) => {
            const account = await payable(t, 'tenant-due-replacements', 2);
            if (!account) return;
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            if (!methods) return;
            const { collections, payments, attempts, grosses, paymentOf, ids, subscriberId } =
                account;
            await collections.recordOutcome(
                attempts[0]!.id,
                {
                    status: 'succeeded',
                    paymentRef: 'pi_paid',
                    amountCents: Math.round(grosses[0]! * 100),
                    currency: 'EUR',
                },
                PAID_AT,
            );
            await payments.recordPayment(paymentOf(attempts[0]!, 'pi_paid', grosses[0]!));
            await collections.recordOutcome(attempts[1]!.id, FAILURE, STARTED_AT);
            const paid = await cancelInvoice(ids[0]!);
            const owing = await cancelInvoice(ids[1]!);
            const roles = new Map([
                [paid.cancellationInvoice.id, 'the cancellation of the paid invoice'],
                [paid.replacement!.id, 'the replacement the moved payment settles'],
                [owing.cancellationInvoice.id, 'the cancellation of the invoice still owed'],
                [owing.replacement!.id, 'the replacement still owed'],
            ]);
            for (const id of roles.keys()) await deliver(id);
            assert.equal(
                paid.replacement!.payment,
                null,
                'the premise: a replacement paid on issue names no payment method',
            );
            await methods.recordConfirmed(
                paymentMethodFor(subscriberId, 'pm_entered', '2026-03-03T10:00:00.000Z'),
            );

            const due = await collections.listDue('2026-12-31', { limit: 50 });

            assert.deepEqual(
                due.flatMap((id) => roles.get(id) ?? []),
                ['the replacement still owed'],
            );
        });

        // @requirement SC-PRIC-095
        test('an invoice is cancelled by a cancellation invoice and a replacement that follow it in its chain, each naming it', async (t) => {
            const account = await payable(t, 'tenant-cancel-once');
            if (!account) return;
            const { invoices, payments, ids, grosses, subscriberId } = account;
            const invoiceId = ids[0]!;
            const gross = grosses[0]!;
            const original = await invoices.findById(invoiceId);
            assert.ok(original);

            const { cancellation, cancellationInvoice, replacement, credits } =
                await cancelInvoice(invoiceId);

            assert.ok(replacement, 'no replacement was written');
            assert.deepEqual(credits, [], 'nothing was paid, so nothing is credited');
            assert.deepEqual(
                [cancellationInvoice, replacement].map((each) => [
                    each.number,
                    each.chainId,
                    each.chainStep,
                ]),
                [
                    ['EX-2026-000002', invoiceId, 1],
                    ['EX-2026-000003', invoiceId, 2],
                ],
            );
            const named = {
                invoiceId,
                number: original.number,
                issueDate: original.issueDate,
            };
            assert.deepEqual(cancellationInvoice.correction, {
                kind: 'cancellation',
                of: named,
                reason: CANCELLATION_REASON,
            });
            assert.deepEqual(replacement.correction, {
                kind: 'replacement',
                of: named,
                reason: CANCELLATION_REASON,
            });
            assert.deepEqual(
                cancellationInvoice.lines.map((line) => [
                    line.chargeId,
                    line.correctedPosition,
                    line.amountNet,
                ]),
                original.lines.map((line) => [
                    line.chargeId,
                    line.position,
                    reversedAmount(line.amountNet),
                ]),
            );
            assert.deepEqual(
                replacement.lines.map((line) => [line.chargeId, line.correctedPosition]),
                original.lines.map((line) => [line.chargeId, line.position]),
            );
            assert.deepEqual(
                [
                    cancellationInvoice.totalGross,
                    cancellationInvoice.payment,
                    replacement.totalGross,
                ],
                [reversedAmount(gross), null, gross],
            );
            assert.deepEqual(cancellation, {
                id: cancellation.id,
                cancelledInvoiceId: invoiceId,
                cancellationInvoiceId: cancellationInvoice.id,
                replacementInvoiceId: replacement.id,
                reason: CANCELLATION_REASON,
                correctedSubscriber: null,
                deliverTo: null,
                cancelledBy: 'operator-1',
                cancelledAt: CANCELLED_AT,
            });

            // Read back as written, from wherever in the chain it is asked.
            assert.deepEqual(await invoices.findById(cancellationInvoice.id), cancellationInvoice);
            assert.deepEqual(await invoices.findById(replacement.id), replacement);
            assert.equal((await invoices.findById(invoiceId))?.correction, null);
            for (const id of [invoiceId, cancellationInvoice.id, replacement.id]) {
                assert.deepEqual(await invoices.findCancellation(id), cancellation);
            }
            assert.equal(await invoices.findCancellation(NO_SUCH_VERSION), null);
            assert.deepEqual(await invoices.findCancellationById(cancellation.id), cancellation);
            assert.equal(await invoices.findCancellationById(NO_SUCH_VERSION), null);
            assert.deepEqual(
                (await invoices.listBySubscriber(subscriberId)).map((each) => each.id),
                [replacement.id, cancellationInvoice.id, invoiceId],
            );
            const chain = await harness.adapter.transactionRunner.run((tx) =>
                invoices.holdChain(replacement.id, tx),
            );
            assert.deepEqual(
                chain?.invoices.map((each) => [each.id, each.chainStep]),
                [
                    [invoiceId, 0],
                    [cancellationInvoice.id, 1],
                    [replacement.id, 2],
                ],
            );
            assert.deepEqual(chain?.cancellations, [cancellation]);
            assert.equal(
                await harness.adapter.transactionRunner.run((tx) =>
                    invoices.holdChain(NO_SUCH_VERSION, tx),
                ),
                null,
            );

            // What is owed stands on the replacement alone; the cancellation
            // invoice and the invoice it cancels add up to nothing.
            const owed = await payments.owedByInvoices([
                invoiceId,
                cancellationInvoice.id,
                replacement.id,
            ]);
            assert.deepEqual(Object.fromEntries(owed.map((each) => [each.invoiceId, each.owed])), {
                [invoiceId]: 0,
                [cancellationInvoice.id]: 0,
                [replacement.id]: gross,
            });
            assert.equal(await payments.owedBy(cancellationInvoice.id), 0);
            assert.ok(
                !(await payments.listUncredited({ limit: 100 })).includes(cancellationInvoice.id),
                'a cancellation invoice was listed as a credit owed',
            );
            assert.equal(await payments.creditInvoice(cancellationInvoice.id, CANCELLED_AT), null);
            assert.deepEqual(await openCredits(payments, subscriberId), []);
        });

        // @requirement SC-PRIC-036
        test('an invoice is cancelled once: a second cancellation is refused and draws no number, and its replacement is cancelled instead', async (t) => {
            const account = await payable(t, 'tenant-cancel-twice');
            if (!account) return;
            const { invoices, payments, ids, grosses } = account;
            const invoiceId = ids[0]!;
            const original = await invoices.findById(invoiceId);
            const first = await cancelInvoice(invoiceId);
            assert.ok(first.replacement);

            await assert.rejects(
                cancelInvoice(invoiceId),
                refusedAs(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_ALREADY_CANCELLED, {
                    number: original?.number,
                }),
            );
            const second = await cancelInvoice(first.replacement.id);

            assert.ok(second.replacement);
            assert.deepEqual(
                [second.cancellationInvoice, second.replacement].map((each) => [
                    each.number,
                    each.chainId,
                    each.chainStep,
                ]),
                [
                    ['EX-2026-000004', invoiceId, 3],
                    ['EX-2026-000005', invoiceId, 4],
                ],
                'the refused cancellation drew a number, or the chain did not run on',
            );
            assert.equal(second.replacement.correction?.of.invoiceId, first.replacement.id);
            // The first replacement takes part in both: its own cancellation is answered.
            assert.deepEqual(
                await invoices.findCancellation(first.replacement.id),
                second.cancellation,
            );
            assert.deepEqual(await invoices.findCancellation(invoiceId), first.cancellation);
            assert.deepEqual(
                [
                    await payments.owedBy(first.replacement.id),
                    await payments.owedBy(second.replacement.id),
                ],
                [0, grosses[0]],
            );
            const chain = await harness.adapter.transactionRunner.run((tx) =>
                invoices.holdChain(invoiceId, tx),
            );
            assert.deepEqual(
                [
                    chain?.invoices.length,
                    chain?.cancellations.map((each) => each.cancelledInvoiceId),
                ],
                [5, [invoiceId, first.replacement.id]],
            );
        });

        // @requirement SC-PRIC-095
        test('what was paid for a cancelled invoice moves onto the replacement, the oldest payment first, and what it does not take is a credit of the payment and the cancellation', async (t) => {
            const account = await payable(t, 'tenant-cancel-paid');
            if (!account) return;
            const { invoices, payments, attempts, grosses, paymentOf, ids, subscriberId } = account;
            const invoiceId = ids[0]!;
            const gross = grosses[0]!;
            const net = (await invoices.findById(invoiceId))!.totalNet;
            await payments.recordPayment(paymentOf(attempts[0]!, 'pi_early', 10));
            const late = await payments.recordPayment(
                paymentOf(attempts[0]!, 'pi_late', sumToCents(gross, -10), {
                    at: new Date(PAID_AT.getTime() + 60_000),
                }),
            );
            assert.equal(await payments.owedBy(invoiceId), 0);

            // The subscriber owes the tax itself: the replacement asks for the net.
            const { cancellation, replacement, credits } = await cancelInvoice(invoiceId, {
                treatment: REVERSE_CHARGE,
            });

            assert.ok(replacement);
            assert.deepEqual(
                [replacement.totalGross, replacement.paidOnIssue, replacement.payment],
                [net, net, null],
                'the replacement did not state what was paid, or was collected all the same',
            );
            assert.deepEqual(await sharesByRef(replacement.id), [
                ['pi_early', 10],
                ['pi_late', sumToCents(net, -10)],
            ]);
            assert.deepEqual(await sharesByRef(invoiceId), []);
            assert.deepEqual(
                [await payments.owedBy(invoiceId), await payments.owedBy(replacement.id)],
                [0, 0],
            );
            const rest = sumToCents(gross, -net);
            assert.deepEqual(
                credits.map((each) => [each.origin, each.amount]),
                [
                    [
                        {
                            kind: 'cancellation',
                            cancellationId: cancellation.id,
                            paymentId: late!.payment.id,
                        },
                        rest,
                    ],
                ],
            );
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'cancellation', amount: rest, open: rest },
            ]);
        });

        // @requirement SC-PRIC-095
        // @requirement SC-PRIC-036
        test('a payment confirmed after the cancellation settles the replacement, and is a credit where the cancellation left none', async (t) => {
            const account = await payable(t, 'tenant-cancel-then-paid', 2);
            if (!account) return;
            const { payments, attempts, grosses, paymentOf, ids, subscriberId } = account;
            const replaced = await cancelInvoice(ids[0]!);
            await cancelInvoice(ids[1]!, { replace: false });

            const settling = await payments.recordPayment(
                paymentOf(attempts[0]!, 'pi_after', grosses[0]!),
            );
            const crediting = await payments.recordPayment(
                paymentOf(attempts[1]!, 'pi_none', grosses[1]!),
            );

            assert.deepEqual([settling?.settled, settling?.credit], [grosses[0], null]);
            assert.deepEqual(
                [await payments.owedBy(ids[0]!), await payments.owedBy(replaced.replacement!.id)],
                [0, 0],
            );
            assert.deepEqual(await sharesByRef(replaced.replacement!.id), [
                ['pi_after', grosses[0]],
            ]);
            assert.deepEqual(
                [crediting?.settled, crediting?.credit?.amount, crediting?.credit?.origin.kind],
                [0, grosses[1], 'payment'],
            );
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: grosses[1], open: grosses[1] },
            ]);
        });

        // @requirement SC-PRIC-095
        // @requirement SC-PRIC-084
        test('a reversal of a payment whose share moved takes the credit the cancellation left first, then opens the replacement', async (t) => {
            const account = await paidOnce(t, 'tenant-cancel-reversed');
            if (!account) return;
            const { invoices, payments, gross, invoiceId, subscriberId } = account;
            const net = (await invoices.findById(invoiceId))!.totalNet;
            const { replacement, credits } = await cancelInvoice(invoiceId, {
                treatment: REVERSE_CHARGE,
            });
            assert.ok(replacement);
            const [left] = credits;
            assert.ok(left, 'the share the replacement did not take is no credit');

            const reversed = await payments.recordReversal(reversalOf('du_1', 'pi_paid', gross));

            assert.ok(reversed.outcome === 'recorded' && reversed.withdrawal);
            assert.deepEqual(reversed.withdrawal.credits, [
                { creditId: left.id, amount: sumToCents(gross, -net) },
            ]);
            assert.deepEqual(reversed.withdrawal.invoices, [
                { invoiceId: replacement.id, amount: net },
            ]);
            assert.equal(reversed.withdrawal.unmatched, 0);
            assert.deepEqual(
                [await payments.owedBy(invoiceId), await payments.owedBy(replacement.id)],
                [0, net],
            );
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'cancellation', amount: sumToCents(gross, -net), open: 0 },
            ]);
        });

        // @requirement SC-PRIC-095
        // @requirement SC-PRIC-086
        test('a reversal given back after its invoice was cancelled settles the replacement, part by part, and leaves no credit', async (t) => {
            const account = await paidOnce(t, 'tenant-cancel-given-back');
            if (!account) return;
            const { payments, gross, invoiceId, subscriberId } = account;
            await payments.recordReversal(reversalOf('du_1', 'pi_paid', gross));
            const { replacement } = await cancelInvoice(invoiceId);
            assert.ok(replacement);
            assert.equal(await payments.owedBy(replacement.id), gross, 'nothing moved');

            const part = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', gross, 10, GIVEN_BACK_AT),
            );
            const rest = await payments.recordReversal(
                reversalOf('du_1', 'pi_paid', gross, gross, GIVEN_BACK_AT),
            );

            assert.ok(part.outcome === 'recorded' && part.reinstatement);
            assert.deepEqual(part.reinstatement.invoices, [
                { invoiceId: replacement.id, amount: 10 },
            ]);
            assert.ok(rest.outcome === 'recorded' && rest.reinstatement);
            assert.deepEqual(rest.reinstatement.invoices, [
                { invoiceId: replacement.id, amount: sumToCents(gross, -10) },
            ]);
            assert.equal(rest.reinstatement.credit, null);
            assert.deepEqual(
                [await payments.owedBy(invoiceId), await payments.owedBy(replacement.id)],
                [0, 0],
            );
            assert.deepEqual(await openCredits(payments, subscriberId), []);
        });

        /**
         * An invoice paid twice whose first payment was reversed while the
         * second one's credit covered it, then cancelled with a replacement
         * under reverse charge, which takes only the net of the first payment's
         * share and leaves the rest of it as a credit.
         */
        async function coveredThenCancelled(t: TestContext, tenantId: string) {
            const account = await paidTwice(t, tenantId);
            if (!account) return null;
            const { invoices, payments, gross, invoiceId } = account;
            const net = (await invoices.findById(invoiceId))!.totalNet;
            const covered = await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross));
            assert.ok(
                covered.outcome === 'recorded' && covered.withdrawal?.invoices.length === 0,
                "the premise: the second payment's credit covers the first reversal",
            );
            const { replacement, credits } = await cancelInvoice(invoiceId, {
                treatment: REVERSE_CHARGE,
            });
            const [left] = credits;
            assert.ok(replacement && left, 'the premise: a replacement, and a credit beside it');
            return { ...account, net, replacement, left };
        }

        /** Both payments of a cancelled invoice reversed: the replacement owes its own total, and no credit is open. */
        async function bothTakenBackAfterTheCancellation(
            account: NonNullable<Awaited<ReturnType<typeof coveredThenCancelled>>>,
        ) {
            const { payments, invoiceId, replacement, net, gross, subscriberId } = account;
            assert.deepEqual(
                [await payments.owedBy(invoiceId), await payments.owedBy(replacement.id)],
                [0, net],
            );
            assert.deepEqual(await openCredits(payments, subscriberId), [
                { origin: 'payment', amount: gross, open: 0 },
                { origin: 'cancellation', amount: sumToCents(gross, -net), open: 0 },
            ]);
            assert.deepEqual(
                await payments.listCases({ state: 'open', subscriberId }, { limit: 10 }),
                [],
            );
            // The first reversal took the credit the cancellation left, as its
            // own: reported again, it is that reversal and nothing grows.
            const again = await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross));
            assert.deepEqual(
                [again.outcome, again.outcome === 'unchanged' && again.reversal.fromCredit],
                ['unchanged', sumToCents(gross, -net)],
            );
        }

        // @requirement SC-PRIC-095
        // @requirement SC-PRIC-090
        test("a cover lifted after its invoice was cancelled takes the credit the cancellation left first, and opens the replacement by no more than its payment's share", async (t) => {
            const account = await coveredThenCancelled(t, 'tenant-cancel-lift');
            if (!account) return;
            const { payments, gross, net, replacement, left, recorded } = account;

            const lifting = await payments.recordReversal(reversalOf('du_b', 'pi_late', gross));

            assert.ok(lifting.outcome === 'recorded' && lifting.withdrawal);
            assert.deepEqual(
                lifting.withdrawal.uncovered.map((each) => [
                    each.paymentId,
                    each.amount,
                    each.credits,
                    each.invoices,
                    each.unmatched,
                ]),
                [
                    [
                        recorded.payment.id,
                        gross,
                        [{ creditId: left.id, amount: sumToCents(gross, -net) }],
                        [{ invoiceId: replacement.id, amount: net }],
                        0,
                    ],
                ],
            );
            await bothTakenBackAfterTheCancellation(account);
        });

        // @requirement SC-PRIC-090
        test('the same two reversals around a cancellation in the other order end alike', async (t) => {
            const account = await paidTwice(t, 'tenant-cancel-lift-other-order');
            if (!account) return;
            const { invoices, payments, gross, invoiceId } = account;
            const net = (await invoices.findById(invoiceId))!.totalNet;
            await payments.recordReversal(reversalOf('du_b', 'pi_late', gross));
            const { replacement, credits } = await cancelInvoice(invoiceId, {
                treatment: REVERSE_CHARGE,
            });
            const [left] = credits;
            assert.ok(replacement && left);

            await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross));

            await bothTakenBackAfterTheCancellation({ ...account, net, replacement, left });
        });

        // @requirement SC-PRIC-090
        test('a cover lifted that reaches a credit the cancellation left and the operator paid out is a case, and opens nothing', async (t) => {
            const account = await paidTwice(t, 'tenant-cancel-lift-paid-out');
            if (!account) return;
            const { payments, gross, invoiceId, subscriberId } = account;
            await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross));
            const { credits } = await cancelInvoice(invoiceId, { replace: false });
            assert.deepEqual(
                credits.map((each) => each.amount),
                [gross],
                "the premise: the first payment's share is a credit",
            );
            await payments.recordRefund(refundOf('re_1', 'pi_paid', gross));

            const lifting = await payments.recordReversal(reversalOf('du_b', 'pi_late', gross));

            assert.ok(lifting.outcome === 'recorded' && lifting.withdrawal);
            const [lifted] = lifting.withdrawal.uncovered;
            assert.deepEqual(
                [lifted?.credits, lifted?.invoices, lifted?.unmatched, lifted?.case?.gatewayRef],
                [[], [], gross, 'du_a'],
            );
            assert.deepEqual(
                (await payments.listCases({ state: 'open', subscriberId }, { limit: 10 })).map(
                    (each) => [each.kind, each.gatewayRef, each.amount],
                ),
                [['REVERSAL_UNMATCHED', 'du_a', gross]],
            );
            assert.equal(await payments.owedBy(invoiceId), 0);
        });

        // @requirement SC-PRIC-086
        // @requirement SC-PRIC-090
        test('a case a lifted cover opens after an earlier give-back is covered only by what is given back after it', async (t) => {
            const account = await paidTwice(t, 'tenant-cancel-lift-after-a-give-back');
            if (!account) return;
            const { invoices, payments, gross, invoiceId, subscriberId } = account;
            const net = (await invoices.findById(invoiceId))!.totalNet;
            const unmatched = sumToCents(gross, -net);
            assert.ok(net > 5 && unmatched > 1, 'the premise: room for the give-backs below');
            await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross));
            // Given back before anything matched nothing: it returns to the covering credit.
            await payments.recordReversal(reversalOf('du_a', 'pi_paid', gross, 5, GIVEN_BACK_AT));
            const { replacement } = await cancelInvoice(invoiceId, { treatment: REVERSE_CHARGE });
            assert.ok(replacement);
            await payments.recordRefund(refundOf('re_1', 'pi_paid', unmatched));
            await payments.recordReversal(reversalOf('du_b', 'pi_late', gross));
            assert.deepEqual(
                (await payments.listCases({ state: 'open', subscriberId }, { limit: 10 })).map(
                    (each) => [each.gatewayRef, each.amount],
                ),
                [['du_a', unmatched]],
                'the premise: the lifted cover met the credit paid out',
            );
            assert.equal(await payments.owedBy(replacement.id), sumToCents(net, -5));

            const later = await payments.recordReversal(
                reversalOf('du_a', 'pi_paid', gross, 6, GIVEN_BACK_AT),
            );

            assert.ok(later.outcome === 'recorded' && later.reinstatement);
            assert.deepEqual(
                [
                    later.reinstatement.closedCases,
                    later.reinstatement.invoices,
                    later.reversal.reinstatedToCases,
                ],
                [[], [], 1],
            );
            assert.equal(
                (await payments.listCases({ state: 'open', subscriberId }, { limit: 10 })).length,
                1,
            );
            assert.equal(await payments.owedBy(replacement.id), sumToCents(net, -5));
        });

        // @requirement SC-PRIC-095
        test('a cancellation interrupted before it ends leaves none of it, and hands its numbers back', async (t) => {
            const account = await paidOnce(t, 'tenant-cancel-interrupted');
            if (!account) return;
            const { invoices, payments, invoiceId, gross, subscriberId } = account;

            await assert.rejects(
                cancelInvoice(invoiceId, { treatment: REVERSE_CHARGE, fail: true }),
                /the run that cancelled it failed/,
            );

            assert.equal(await invoices.findCancellation(invoiceId), null);
            assert.deepEqual(
                (await invoices.listBySubscriber(subscriberId)).map((each) => each.id),
                [invoiceId],
            );
            assert.deepEqual(await sharesByRef(invoiceId), [['pi_paid', gross]]);
            assert.equal(await payments.owedBy(invoiceId), 0);
            assert.deepEqual(await openCredits(payments, subscriberId), []);
            const again = await cancelInvoice(invoiceId);
            assert.equal(again.cancellationInvoice.number, 'EX-2026-000002');
        });

        // @requirement SC-PRIC-036
        test('a cancelled invoice is not collected, and no invoice of its chain is while an attempt for one of them is on its way', async (t) => {
            const account = await payable(t, 'tenant-cancel-collect');
            if (!account) return;
            const { collections, attempts, ids } = account;
            const invoiceId = ids[0]!;
            const { replacement } = await cancelInvoice(invoiceId);
            assert.ok(replacement);
            await deliver(replacement.id);
            const due = async () =>
                (await collections.listDue('2026-12-31', { limit: 100 })).filter((id) =>
                    [invoiceId, replacement.id].includes(id),
                );

            assert.deepEqual(await due(), [], 'collected beside the attempt on its way');
            assert.equal(await collections.startAttempt(attemptOf(replacement.id)), null);
            assert.equal(await collections.startAttempt(attemptOf(invoiceId)), null);

            await collections.recordOutcome(attempts[0]!.id, FAILURE, STARTED_AT);

            assert.deepEqual(await due(), [replacement.id]);
            assert.equal(
                await collections.plan(planOf(invoiceId, { after: 1 })),
                null,
                'a cancelled invoice was planned again',
            );
            const started = await collections.startAttempt(attemptOf(replacement.id));
            assert.equal(started?.attempt, 1);
        });

        // @requirement SC-PRIC-036
        test('a planned attempt of an invoice cancelled since is not sent', async (t) => {
            const account = await collectable(t, 'tenant-cancel-planned');
            if (!account) return;
            const { collections, ids } = account;
            const planned = await collections.plan(planOf(ids[0]!));
            assert.ok(planned);

            await cancelInvoice(ids[0]!, { replace: false });

            assert.equal(await collections.submitPlanned(planned.id, STARTED_AT), null);
            assert.deepEqual(
                (await collections.listDue('2026-12-31', { limit: 100 })).filter(
                    (id) => id === ids[0],
                ),
                [],
            );
        });

        // @requirement SC-PRIC-036
        // @requirement SC-PRIC-102
        test('nothing of a chain is collected again with a payment method one of its payments was reversed on', async (t) => {
            const account = await paidOnce(t, 'tenant-cancel-reversed-method');
            if (!account) return;
            const { collections, payments, attempt, gross, invoiceId } = account;
            await payments.recordReversal(reversalOf('du_1', 'pi_paid', gross));
            await collections.markReversed(attempt.id, REVERSED_AT);
            const { replacement } = await cancelInvoice(invoiceId);
            assert.ok(replacement);
            await deliver(replacement.id);

            assert.equal(
                await collections.startAttempt(attemptOf(replacement.id)),
                null,
                'collected again with the payment method its predecessor was reversed on',
            );
            const another = await collections.startAttempt({
                ...attemptOf(replacement.id),
                paymentMethodId: 'payment-method-another',
            });
            assert.equal(another?.paymentMethodId, 'payment-method-another');
        });

        // @requirement SC-PRIC-036
        test('a payment event meeting the cancellation of the replacement settles the invoice that stands once it has the turn', async (t) => {
            const { adapter } = harness;
            if (!adapter.capabilities.transactions || !adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const account = await payable(t, 'tenant-cancel-race');
            if (!account) return;
            const { collections, payments, attempts, grosses, paymentOf, ids, subscriberId } =
                account;
            const first = await cancelInvoice(ids[0]!);
            assert.ok(first.replacement);
            // The replacement is collected once its predecessor's attempt failed.
            await collections.recordOutcome(attempts[0]!.id, FAILURE, STARTED_AT);
            await deliver(first.replacement.id);
            const collecting = await collections.startAttempt(attemptOf(first.replacement.id));
            assert.ok(collecting, 'the replacement was not collected');

            // The cancellation of the replacement holds the chain's turn — its
            // first invoice's, another row than the replacement's own — while
            // the payment the replacement was collected for arrives.
            const cancelling = cancelInvoice(first.replacement.id, { pause: LOCK_HOLD_MS });
            await sleep(LOCK_HOLD_MS / 3);
            const paying = payments.recordPayment(paymentOf(collecting, 'pi_race', grosses[0]!));
            const [second] = await Promise.all([cancelling, paying]);

            assert.ok(second.replacement);
            assert.deepEqual(
                [
                    await payments.owedBy(first.replacement.id),
                    await payments.owedBy(second.replacement.id),
                ],
                [0, 0],
                'the payment settled a replacement cancelled under it',
            );
            assert.deepEqual(await sharesByRef(second.replacement.id), [['pi_race', grosses[0]]]);
            assert.deepEqual(await openCredits(payments, subscriberId), []);
        });

        // @requirement SC-PRIC-036
        test('two cancellations of an invoice at the same moment: one is written, the other is refused', async (t) => {
            const { adapter } = harness;
            if (!adapter.capabilities.transactions || !adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const account = await payable(t, 'tenant-cancel-two-at-once');
            if (!account) return;
            const { invoices, ids, subscriberId } = account;

            const outcomes = await Promise.allSettled([
                cancelInvoice(ids[0]!, { pause: LOCK_HOLD_MS }),
                cancelInvoice(ids[0]!, { pause: LOCK_HOLD_MS }),
            ]);

            assert.deepEqual(outcomes.map((each) => each.status).sort(), ['fulfilled', 'rejected']);
            const refused = outcomes.find((each) => each.status === 'rejected');
            refusedAs(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_ALREADY_CANCELLED)(
                refused?.status === 'rejected' ? refused.reason : null,
            );
            assert.equal((await invoices.listBySubscriber(subscriberId)).length, 3);
        });

        // -------------------------------------------------------------
        // The register — every invoice the installation issued, by its days
        // -------------------------------------------------------------

        /** February 2026, the days the register scenarios below read. */
        const FEBRUARY: InvoiceRegisterRange = { from: '2026-02-01', until: '2026-02-28' };

        /**
         * One invoice per day, each on a charge of its own, issued in the
         * order given — so its number says when it was issued, and the issue
         * date when it is dated.
         */
        async function issuedOn(t: TestContext, tenantId: string, days: readonly string[]) {
            const account = await anInvoiceAccount(t, tenantId);
            if (!account) return null;
            const { invoices, record, invoiceOf } = account;
            const charges = await record(...days.map((_, index) => monthly(index)));
            const issued: SubscriptionInvoiceRecord[] = [];
            for (const [index, day] of days.entries()) {
                issued.push(await invoices.issue(invoiceOf([charges[index]!], { issueDate: day })));
            }
            return { ...account, issued };
        }

        // @requirement SC-ADM-042
        test('the register lists the invoices of its days by issue date and then number, the first and the last day included', async (t) => {
            const account = await issuedOn(t, 'tenant-register-order', [
                '2026-02-28',
                '2026-02-01',
                '2026-01-31',
                '2026-02-28',
                '2026-03-01',
            ]);
            if (!account) return;

            const page = await account.invoices.listIssued(FEBRUARY, { limit: 10 });

            assert.deepEqual(
                page.invoices.map(({ invoice }) => [invoice.issueDate, invoice.number]),
                [
                    ['2026-02-01', 'EX-2026-000002'],
                    ['2026-02-28', 'EX-2026-000001'],
                    ['2026-02-28', 'EX-2026-000004'],
                ],
            );
            assert.equal(page.hasMore, false);
            assert.deepEqual(
                page.invoices[0]!.invoice.lines.map((line) => line.position),
                [1],
                'an invoice of the register is read with its lines',
            );
        });

        // @requirement SC-ADM-042
        test('a page of the register holds at most its limit, says whether another follows, and goes on after the invoice it names', async (t) => {
            const account = await issuedOn(t, 'tenant-register-pages', [
                '2026-02-03',
                '2026-02-04',
                '2026-02-05',
            ]);
            if (!account) return;
            const { invoices, issued } = account;
            const numbers = (page: InvoiceRegisterPage) =>
                page.invoices.map(({ invoice }) => invoice.number);

            const first = await invoices.listIssued(FEBRUARY, { limit: 2 });
            const second = await invoices.listIssued(FEBRUARY, {
                limit: 2,
                after: first.invoices[1]!.invoice.id,
            });
            const whole = await invoices.listIssued(FEBRUARY, { limit: 3 });
            const unknown = await invoices.listIssued(FEBRUARY, {
                limit: 3,
                after: 'no-such-invoice',
            });

            assert.deepEqual(
                [numbers(first), first.hasMore],
                [['EX-2026-000001', 'EX-2026-000002'], true],
            );
            assert.deepEqual([numbers(second), second.hasMore], [['EX-2026-000003'], false]);
            assert.deepEqual(
                [numbers(whole), whole.hasMore],
                [issued.map((each) => each.number), false],
            );
            assert.deepEqual(
                numbers(unknown),
                numbers(whole),
                'an invoice it does not know continues after nothing',
            );
        });

        // @requirement SC-ADM-042
        test('the register names the cancellation invoice that cancelled an invoice, however long after its days', async (t) => {
            if (
                !harness.adapter.subscriberPaymentRepository ||
                !CONTRACT_GAPS.subscriberPayments.present(harness)
            ) {
                missing(t, 'subscriberPayments');
                return;
            }
            const account = await issuedOn(t, 'tenant-register-cancelled', [
                '2026-02-10',
                '2026-02-11',
            ]);
            if (!account) return;
            const { invoices, issued } = account;

            const { cancellationInvoice, replacement } = await cancelInvoice(issued[0]!.id);

            const february = await invoices.listIssued(FEBRUARY, { limit: 10 });
            const march = await invoices.listIssued(
                { from: '2026-03-01', until: '2026-03-31' },
                { limit: 10 },
            );
            assert.deepEqual(
                february.invoices.map(({ invoice, cancelledBy }) => [invoice.number, cancelledBy]),
                [
                    [
                        issued[0]!.number,
                        { invoiceId: cancellationInvoice.id, number: cancellationInvoice.number },
                    ],
                    [issued[1]!.number, null],
                ],
            );
            assert.deepEqual(
                march.invoices.map(({ invoice, cancelledBy }) => [
                    invoice.id,
                    invoice.correction?.kind,
                    cancelledBy,
                ]),
                [
                    [cancellationInvoice.id, 'cancellation', null],
                    [replacement!.id, 'replacement', null],
                ],
            );
        });

        // @requirement SC-ADM-042
        test("the register's amounts are those of every invoice of its days, rate by rate, a cancellation's reversed", async (t) => {
            if (
                !harness.adapter.subscriberPaymentRepository ||
                !CONTRACT_GAPS.subscriberPayments.present(harness)
            ) {
                missing(t, 'subscriberPayments');
                return;
            }
            const account = await anInvoiceAccount(t, 'tenant-register-amounts');
            if (!account) return;
            const { invoices, record, invoiceOf } = account;
            const [january, february, march] = await record(monthly(0), monthly(1), monthly(2));
            await invoices.issue(invoiceOf([january!], { issueDate: '2026-01-31' }));
            const standard = await invoices.issue(
                invoiceOf([february!], { issueDate: '2026-02-01' }),
            );
            const reverse = await invoices.issue(
                invoiceOf([march!], { issueDate: '2026-02-28' }, REVERSE_CHARGE),
            );
            await cancelInvoice(standard.id);

            const sorted = (amounts: IssuedInvoiceAmounts[]) =>
                amounts
                    .map((each) => [each.issueDate, each.currency, each.kind, each.taxes])
                    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'));
            assert.deepEqual(
                sorted(await invoices.listIssuedAmounts(FEBRUARY)),
                sorted([
                    {
                        issueDate: '2026-02-01',
                        currency: 'EUR',
                        kind: 'standard',
                        taxes: standard.taxes,
                    },
                    {
                        issueDate: '2026-02-28',
                        currency: 'EUR',
                        kind: 'reverse-charge',
                        taxes: reverse.taxes,
                    },
                ]),
            );
            assert.deepEqual(
                sorted(
                    await invoices.listIssuedAmounts({ from: '2026-03-02', until: '2026-03-02' }),
                ),
                sorted([
                    {
                        issueDate: '2026-03-02',
                        currency: 'EUR',
                        kind: 'standard',
                        taxes: standard.taxes.map((entry) => ({
                            rate: entry.rate,
                            net: reversedAmount(entry.net),
                            tax: reversedAmount(entry.tax),
                        })),
                    },
                    {
                        issueDate: '2026-03-02',
                        currency: 'EUR',
                        kind: 'standard',
                        taxes: standard.taxes,
                    },
                ]),
            );
        });

        // @requirement SC-ADM-042
        test('an invoice is found by the number on its document, and no other', async (t) => {
            const account = await issuedOn(t, 'tenant-register-number', [
                '2026-02-02',
                '2026-02-03',
            ]);
            if (!account) return;
            const { invoices, issued } = account;

            const found = await invoices.findByNumber(issued[1]!.number);

            assert.deepEqual(
                [found?.id, found?.lines.map((line) => line.chargeId)],
                [issued[1]!.id, issued[1]!.lines.map((line) => line.chargeId)],
            );
            assert.equal(await invoices.findByNumber('EX-2026-000009'), null);
            assert.equal(await invoices.findByNumber(issued[1]!.number.toLowerCase()), null);
        });

        // -------------------------------------------------------------
        // Open items — what still owes, and what is still owed, by the rule
        // -------------------------------------------------------------

        /** Every day a scenario dates an invoice on. */
        const EVER: InvoiceRegisterRange = { from: '1000-01-01', until: '9999-12-31' };

        /**
         * The open invoices and credits as the store lists them, and as the
         * rule finds them from every invoice and credit there is: each by id
         * with what it owes or holds, and their totals per currency. The
         * invariant `afterEach` holds every scenario to.
         */
        async function theOpenItemsAreWhatTheRuleFinds() {
            const payments = harness.adapter.subscriberPaymentRepository;
            const invoices = harness.adapter.subscriptionInvoiceRepository;
            const subscribers = harness.adapter.subscriberRepository;
            if (
                !payments ||
                !invoices ||
                !subscribers ||
                !CONTRACT_GAPS.subscriberPayments.present(harness) ||
                !CONTRACT_GAPS.subscriptionInvoices.present(harness)
            ) {
                return;
            }
            const currencyOf = new Map<string, string>();
            for (let after: string | undefined, more = true; more;) {
                const page = await invoices.listIssued(
                    EVER,
                    after ? { limit: 200, after } : { limit: 200 },
                );
                for (const { invoice } of page.invoices)
                    currencyOf.set(invoice.id, invoice.currency);
                after = page.invoices.at(-1)?.invoice.id;
                more = page.hasMore;
            }
            const byId = (a: [string, number], b: [string, number]) => (a[0] < b[0] ? -1 : 1);
            const owing = (await payments.owedByInvoices([...currencyOf.keys()]))
                .filter(({ owed }) => owed > 0)
                .map(({ invoiceId, owed }): [string, number] => [invoiceId, owed])
                .sort(byId);
            const listedInvoices: [string, number][] = [];
            for (let after: string | undefined, more = true; more;) {
                const page = await payments.listOpenInvoices(
                    after ? { limit: 7, after } : { limit: 7 },
                );
                listedInvoices.push(
                    ...page.invoices.map(({ invoiceId, owed }): [string, number] => [
                        invoiceId,
                        owed,
                    ]),
                );
                after = page.invoices.at(-1)?.invoiceId;
                more = page.hasMore;
            }
            assert.deepEqual(
                listedInvoices.sort(byId),
                owing,
                'the open invoices are not what the rule finds',
            );

            const everySubscriber = await subscribers.search({
                terms: null,
                withoutLiveTenant: false,
                limit: 1000,
            });
            const held: [string, number][] = [];
            const currencyOfCredit = new Map<string, string>();
            for (const subscriber of everySubscriber.subscribers) {
                for (const { credit, open } of await payments.listCredits(subscriber.id)) {
                    currencyOfCredit.set(credit.id, credit.currency);
                    if (open > 0) held.push([credit.id, open]);
                }
            }
            const listedCredits: [string, number][] = [];
            for (let after: string | undefined, more = true; more;) {
                const page = await payments.listOpenCredits(
                    after ? { limit: 7, after } : { limit: 7 },
                );
                listedCredits.push(
                    ...page.credits.map(({ credit, open }): [string, number] => [credit.id, open]),
                );
                after = page.credits.at(-1)?.credit.id;
                more = page.hasMore;
            }
            assert.deepEqual(
                listedCredits.sort(byId),
                held.sort(byId),
                'the open credits are not what the rule finds',
            );

            const sumsOf = (items: [string, number][], currency: Map<string, string>) => {
                const sums = new Map<string, number>();
                for (const [id, amount] of items) {
                    const key = currency.get(id)!;
                    sums.set(key, sumToCents(sums.get(key) ?? 0, amount));
                }
                return [...sums].sort((a, b) => (a[0] < b[0] ? -1 : 1));
            };
            const totals = await payments.openItemTotals(EVER.until);
            assert.deepEqual(
                totals.invoices.map(({ currency, owed, overdue }) => [currency, owed, overdue]),
                sumsOf(owing, currencyOf).map(([currency, owed]) => [currency, owed, owed]),
                'the totals of the open invoices do not add them up',
            );
            assert.deepEqual(
                totals.credits.map(({ currency, open }) => [currency, open]),
                sumsOf(held, currencyOfCredit),
                'the totals of the open credits do not add them up',
            );
        }

        /**
         * Invoices collected by direct debit from the days given, so each is
         * due on its day; each started as the run starts an attempt, so a
         * payment can be recorded against it.
         */
        async function dueOn(t: TestContext, tenantId: string, days: readonly string[]) {
            const payments = harness.adapter.subscriberPaymentRepository;
            if (!payments || !CONTRACT_GAPS.subscriberPayments.present(harness)) {
                missing(t, 'subscriberPayments');
                return null;
            }
            const account = await collectable(
                t,
                tenantId,
                days.map((day) => ({ payment: DEBIT, collectionDate: day })),
            );
            if (!account) return null;
            const issued: SubscriptionInvoiceRecord[] = [];
            const attempts: InvoiceCollectionRecord[] = [];
            for (const id of account.ids) {
                const attempt = await account.collections.startAttempt(attemptOf(id));
                assert.ok(attempt, 'an attempt was not started');
                attempts.push(attempt);
                issued.push((await account.invoices.findById(id))!);
            }
            /** Records a payment of `amount` against the `index`th invoice, `index` minutes after `PAID_AT`. */
            const pay = async (index: number, amount: number, ref = `py_open_${index}`) => {
                const recorded = await payments.recordPayment({
                    invoiceId: issued[index]!.id,
                    collectionId: attempts[index]!.id,
                    gatewayAccount: 'stripe-main',
                    provider: 'stripe',
                    gatewayRef: ref,
                    amount,
                    currency: 'EUR',
                    // Apart, so the credits they leave arise one after the
                    // other rather than at one moment ordered by their ids.
                    at: new Date(PAID_AT.getTime() + index * 60_000),
                    reversibleUntil: REVERSIBLE_UNTIL,
                });
                assert.ok(recorded, 'a payment was not recorded');
                return recorded;
            };
            return { ...account, payments, issued, attempts, pay };
        }

        // @requirement SC-ADM-044
        test('the open invoices are those that still owe, by due date and then number; one paid in full, a cancelled one and its cancellation invoice are not among them', async (t) => {
            const account = await dueOn(t, 'tenant-open-invoices', [
                '2026-02-20',
                '2026-02-10',
                '2026-02-12',
                '2026-02-11',
            ]);
            if (!account) return;
            const { payments, issued, pay } = account;
            const [unpaid, inPart, inFull, cancelled] = issued;
            await pay(1, 10);
            await pay(2, inFull!.totalGross);
            const { cancellationInvoice, replacement } = await cancelInvoice(cancelled!.id);

            const page = await payments.listOpenInvoices({ limit: 10 });

            assert.deepEqual(
                page.invoices.map(({ invoiceId, owed }) => [invoiceId, owed]),
                [
                    [inPart!.id, sumToCents(inPart!.totalGross, -10)],
                    [unpaid!.id, unpaid!.totalGross],
                    [replacement!.id, replacement!.totalGross],
                ],
            );
            assert.equal(page.hasMore, false);
            assert.ok(!page.invoices.some(({ invoiceId }) => invoiceId === cancellationInvoice.id));
        });

        // @requirement SC-ADM-044
        test('overdue only, the open invoices are those due before the day asked, that day not among them', async (t) => {
            const account = await dueOn(t, 'tenant-open-overdue', [
                '2026-02-11',
                '2026-02-12',
                '2026-02-13',
            ]);
            if (!account) return;
            const { payments, issued } = account;
            const ids = (page: OwingInvoicePage) => page.invoices.map(({ invoiceId }) => invoiceId);

            assert.deepEqual(
                ids(await payments.listOpenInvoices({ limit: 10, overdueOn: '2026-02-12' })),
                [issued[0]!.id],
            );
            assert.deepEqual(
                ids(await payments.listOpenInvoices({ limit: 10, overdueOn: '2026-02-13' })),
                [issued[0]!.id, issued[1]!.id],
            );
        });

        // @requirement SC-ADM-044
        test('a page of open invoices holds at most its limit and goes on after the invoice it names; one it does not know continues after nothing', async (t) => {
            const account = await dueOn(t, 'tenant-open-pages', [
                '2026-02-03',
                '2026-02-04',
                '2026-02-05',
            ]);
            if (!account) return;
            const { payments, issued } = account;
            const ids = (page: OwingInvoicePage) => page.invoices.map(({ invoiceId }) => invoiceId);

            const first = await payments.listOpenInvoices({ limit: 2 });
            const second = await payments.listOpenInvoices({
                limit: 2,
                after: first.invoices[1]!.invoiceId,
            });
            const whole = await payments.listOpenInvoices({ limit: 3 });
            const unknown = await payments.listOpenInvoices({ limit: 3, after: 'no-such-invoice' });

            assert.deepEqual([ids(first), first.hasMore], [[issued[0]!.id, issued[1]!.id], true]);
            assert.deepEqual([ids(second), second.hasMore], [[issued[2]!.id], false]);
            assert.deepEqual([ids(whole), whole.hasMore], [issued.map((each) => each.id), false]);
            assert.deepEqual(ids(unknown), ids(whole));
        });

        // @requirement SC-ADM-044
        test('the open credits are those that still hold something, the oldest first; one paid out in full is not among them', async (t) => {
            const account = await dueOn(t, 'tenant-open-credits', [
                '2026-02-10',
                '2026-02-11',
                '2026-02-12',
            ]);
            if (!account) return;
            const { payments, issued, pay } = account;
            const credits: SubscriberCreditRecord[] = [];
            for (const index of [0, 1, 2]) {
                const { credit } = await pay(
                    index,
                    sumToCents(issued[index]!.totalGross, 20 + index),
                );
                assert.ok(credit, 'an overpayment left no credit');
                credits.push(credit);
            }
            const payout = (creditId: string, amount: number) =>
                payments.recordPayout({
                    creditId,
                    amount,
                    reference: 'TRANSFER-1',
                    paidOn: '2026-02-20',
                    note: null,
                    recordedBy: 'operator-1',
                    at: PAID_AT,
                });
            await payout(credits[0]!.id, 20);
            await payout(credits[1]!.id, 5);

            const page = await payments.listOpenCredits({ limit: 10 });
            const after = await payments.listOpenCredits({ limit: 10, after: credits[1]!.id });

            assert.deepEqual(
                page.credits.map(({ credit, open }) => [credit.id, open]),
                [
                    [credits[1]!.id, 16],
                    [credits[2]!.id, 22],
                ],
            );
            assert.deepEqual(page.credits[0]!.credit.origin, credits[1]!.origin);
            assert.deepEqual(
                after.credits.map(({ credit }) => credit.id),
                [credits[2]!.id],
            );
        });

        // @requirement SC-ADM-044
        test('the totals of the open items add up what is owed per currency, what was due before the day apart, and what credits hold', async (t) => {
            const account = await dueOn(t, 'tenant-open-totals', ['2026-02-10', '2026-02-20']);
            if (!account) return;
            const { payments, issued, pay } = account;
            await pay(0, 10);

            // The second is due on the day asked about, so not overdue yet.
            const totals = await payments.openItemTotals('2026-02-20');

            const owedFirst = sumToCents(issued[0]!.totalGross, -10);
            assert.deepEqual(totals, {
                invoices: [
                    {
                        currency: 'EUR',
                        owed: sumToCents(owedFirst, issued[1]!.totalGross),
                        overdue: owedFirst,
                    },
                ],
                credits: [],
            });
        });

        // @requirement SC-ADM-043
        test('the settlements, cancellations and documents of many invoices are read at once, each with what it came from and when it was recorded', async (t) => {
            const account = await paidOnce(t, 'tenant-export-reads');
            if (!account) return;
            const { payments, invoiceId } = account;
            const invoices = harness.adapter.subscriptionInvoiceRepository!;
            await payments.recordReversal(reversalOf('du_export', 'pi_paid', 10));
            const { cancellationInvoice, replacement } = await cancelInvoice(invoiceId);
            const cancellation = await invoices.findCancellation(invoiceId);

            const settlements = await payments.listSettlements([
                invoiceId,
                replacement!.id,
                'no-such-invoice',
            ]);
            const byKey = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
            const kinds = settlements.map(({ invoiceId: of, kind }) => `${of}/${kind}`).sort(byKey);
            assert.deepEqual(
                kinds,
                [
                    `${invoiceId}/MOVED_OUT`,
                    `${invoiceId}/PAYMENT`,
                    `${invoiceId}/REVERSAL`,
                    `${replacement!.id}/MOVED_IN`,
                ].sort(byKey),
            );
            for (const settlement of settlements) {
                assert.equal(settlement.payment.gatewayRef, 'pi_paid');
                assert.equal(settlement.payment.gatewayAccount, 'stripe-main');
                assert.ok(settlement.recordedAt instanceof Date);
                assert.ok(settlement.amount > 0, `${settlement.kind} is recorded as an amount`);
            }
            const reversal = settlements.find(({ kind }) => kind === 'REVERSAL')!;
            assert.deepEqual(
                [reversal.reversal?.gatewayRef, reversal.cancellationId],
                ['du_export', null],
            );
            assert.deepEqual(
                settlements
                    .filter(({ kind }) => kind.startsWith('MOVED'))
                    .map(({ cancellationId, reversal: none }) => [cancellationId, none]),
                [
                    [cancellation!.id, null],
                    [cancellation!.id, null],
                ],
            );

            // Only what the invoices asked for: the replacement's alone, and no
            // cancellation for an invoice that takes part in none.
            assert.deepEqual(
                (await payments.listSettlements([replacement!.id])).map(({ kind }) => kind),
                ['MOVED_IN'],
            );
            for (const named of [invoiceId, cancellationInvoice.id, replacement!.id]) {
                assert.deepEqual(await invoices.listCancellations([named, 'no-such-invoice']), [
                    cancellation,
                ]);
            }
            assert.deepEqual(await invoices.listCancellations(['no-such-invoice']), []);
            // The invoice was archived to be collected; the replacement awaits its document.
            const archived = await invoices.findDocument(invoiceId);
            assert.ok(archived?.archivedAt, 'the paid invoice was archived');
            assert.deepEqual(
                await invoices.findDocuments([invoiceId, replacement!.id, 'no-such-invoice']),
                [archived],
            );
            assert.deepEqual(await invoices.findDocuments([replacement!.id]), []);
            assert.deepEqual(
                [
                    await payments.listSettlements([]),
                    await invoices.listCancellations([]),
                    await invoices.findDocuments([]),
                ],
                [[], [], []],
            );
        });

        // @requirement SC-ADM-044
        test('invoices, subscribers and collection attempts are read for many ids at once, the ones that exist', async (t) => {
            const account = await dueOn(t, 'tenant-open-batch', ['2026-02-10', '2026-02-11']);
            if (!account) return;
            const { invoices, collections, issued, attempts, subscriberId } = account;
            const subscribers = harness.adapter.subscriberRepository!;
            const sorted = (values: string[]) => [...values].sort();

            assert.deepEqual(
                sorted(
                    (
                        await invoices.findByIds([issued[1]!.id, 'no-such-invoice', issued[0]!.id])
                    ).map((each) => each.id),
                ),
                sorted(issued.map((each) => each.id)),
            );
            assert.deepEqual(await invoices.findByIds([]), []);
            assert.deepEqual(
                (await subscribers.findByIds([subscriberId, 'no-such-subscriber'])).map(
                    (each) => each.id,
                ),
                [subscriberId],
            );
            assert.deepEqual(await subscribers.findByIds([]), []);
            assert.deepEqual(
                sorted(
                    (await collections.listByInvoices([issued[0]!.id, issued[1]!.id])).map(
                        (each) => each.id,
                    ),
                ),
                sorted(attempts.map((each) => each.id)),
            );
            assert.deepEqual(await collections.listByInvoices([]), []);
        });

        // -------------------------------------------------------------
        // Checkout offers — consumed once, and undone with their transaction
        // -------------------------------------------------------------

        test('an offer is consumed once, whoever asks first', async (t) => {
            const offers = harness.adapter.checkoutOfferRepository;
            if (!offers) {
                missing(t, 'checkoutOffers');
                return;
            }
            const offer = await offers.create(OFFER);
            assert.equal(offer.status, 'open');

            // The condition belongs on the write: a check before it sees both
            // callers find the offer open.
            const attempts = await Promise.allSettled([
                offers.consume(offer.id),
                offers.consume(offer.id),
            ]);
            assert.equal(
                attempts.filter((attempt) => attempt.status === 'fulfilled').length,
                1,
                'exactly one consume wins',
            );
            const consumed = await offers.findById(offer.id);
            assert.equal(consumed?.status, 'consumed');
            assert.ok(consumed?.consumedAt, 'and it records when');

            await assert.rejects(() => offers.consume(offer.id), 'a later consume is refused');
            assert.equal(
                (await offers.findById(offer.id))?.consumedAt,
                consumed.consumedAt,
                'and changes nothing',
            );
        });

        test('a consume on a transaction that rolls back leaves the offer open', async (t) => {
            const { adapter } = harness;
            const offers = adapter.checkoutOfferRepository;
            if (!offers) {
                missing(t, 'checkoutOffers');
                return;
            }
            if (!adapter.capabilities.transactions) {
                t.skip('adapter declares no transaction capability');
                return;
            }
            const offer = await offers.create(OFFER);

            await assert.rejects(
                adapter.transactionRunner.run(async (tx) => {
                    await offers.consume(offer.id, tx);
                    throw new Error('the contract after the consume fails');
                }),
            );
            const afterwards = await offers.findById(offer.id);
            assert.equal(afterwards?.status, 'open', 'the consume outlived its transaction');
            assert.equal(afterwards?.consumedAt, null);

            // Open, so it can be concluded again.
            assert.equal((await offers.consume(offer.id)).status, 'consumed');
        });

        // -------------------------------------------------------------
        // The applied settings — one row per installation, and its changes
        // -------------------------------------------------------------

        const SETTINGS: AppliedSettingsValues = {
            app: { name: 'Demo' },
            currency: 'EUR',
            vatRate: 19,
            tenantBilling: {
                cancellationNoticeDays: { monthly: 14, yearly: 90 },
                selfServiceBlockedPlans: { asTarget: ['ENTERPRISE'], asSource: [] },
            },
        };
        const SOURCE = '/srv/app/config/saas.yaml';
        const FIRST_START = new Date('2026-09-01T06:30:00.000Z');
        const SECOND_START = new Date('2026-09-02T06:30:00.000Z');
        const applied = (
            fingerprint: string,
            appliedAt: Date,
            settings: AppliedSettingsValues = SETTINGS,
        ) => ({ fingerprint, settings, source: SOURCE, appliedAt });
        /** What a start noticed: `previous` became `current`. */
        const changeTo = (
            current: AppliedSettingsValues,
            noticedAt: Date,
            previous: AppliedSettingsValues = SETTINGS,
        ) => ({ noticedAt, source: SOURCE, previous, current });
        const TWENTY = { ...SETTINGS, vatRate: 20 };
        const TWENTY_ONE = { ...SETTINGS, vatRate: 21 };

        test('no record before the first boot that could write one', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            assert.equal(await port.readApplied(), null);
            assert.deepEqual(await port.listChanges(), []);
        });

        test('the record comes back as it was written — values, source and moment', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            assert.equal(await port.writeApplied(applied('sha256-a', FIRST_START), null), true);

            const read = await port.readApplied();
            assert.ok(read, 'a record expected');
            assert.equal(read.fingerprint, 'sha256-a');
            assert.equal(read.source, SOURCE);
            assert.equal(read.appliedAt.toISOString(), FIRST_START.toISOString());
            // Numbers stay numbers and lists keep their order through the JSON
            // column: a notice period read back as "14" would compare unequal
            // to the file for ever, and report a change on every boot.
            assert.deepEqual(read.settings, SETTINGS);
        });

        test('writing again replaces the one row rather than adding a second', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            await port.writeApplied(applied('sha256-a', FIRST_START), null);
            assert.equal(
                await port.writeApplied(applied('sha256-b', SECOND_START, TWENTY), 'sha256-a'),
                true,
            );

            const read = await port.readApplied();
            assert.equal(read?.fingerprint, 'sha256-b');
            assert.equal(read?.appliedAt.toISOString(), SECOND_START.toISOString());
            const settings = read?.settings;
            assert.ok(typeof settings === 'object' && settings !== null && 'vatRate' in settings);
            assert.equal(settings.vatRate, 20);
        });

        test('the first record is written once: a second writer that read none is refused', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            assert.equal(await port.writeApplied(applied('sha256-a', FIRST_START), null), true);
            assert.equal(await port.writeApplied(applied('sha256-b', SECOND_START), null), false);
            assert.equal((await port.readApplied())?.fingerprint, 'sha256-a');
        });

        test('a write guarded on a fingerprint the row no longer carries is refused', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            await port.writeApplied(applied('sha256-a', FIRST_START), null);
            assert.equal(
                await port.writeApplied(applied('sha256-b', SECOND_START), 'sha256-a'),
                true,
            );
            // A second writer that also read 'sha256-a' arrives after the first.
            assert.equal(
                await port.writeApplied(applied('sha256-c', SECOND_START), 'sha256-a'),
                false,
            );
            const read = await port.readApplied();
            assert.equal(
                read?.fingerprint,
                'sha256-b',
                'the row stands as the first writer left it',
            );
            assert.equal(read?.appliedAt.toISOString(), SECOND_START.toISOString());
        });

        test('a change lands with the record it supersedes, and is listed newest first', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            await port.writeApplied(applied('sha256-a', FIRST_START), null);
            const first = await port.recordChange(
                changeTo(TWENTY, FIRST_START),
                applied('sha256-b', FIRST_START, TWENTY),
                'sha256-a',
            );
            const second = await port.recordChange(
                changeTo(TWENTY_ONE, SECOND_START, TWENTY),
                applied('sha256-c', SECOND_START, TWENTY_ONE),
                'sha256-b',
            );
            assert.ok(first && second, 'both guards held');
            assert.ok(first.id && second.id && first.id !== second.id, 'two distinct ids');
            assert.equal(first.acknowledgedAt, null);
            assert.equal(first.acknowledgedBy, null);
            assert.equal(
                (await port.readApplied())?.fingerprint,
                'sha256-c',
                'the record moved with the change',
            );

            const listed = await port.listChanges();
            assert.deepEqual(
                listed.map((c) => c.id),
                [second.id, first.id],
            );
            assert.deepEqual(listed[1].previous, SETTINGS);
            assert.equal((listed[1].current as { vatRate: number }).vatRate, 20);

            assert.deepEqual(
                (await port.listChanges({ limit: 1 })).map((c) => c.id),
                [second.id],
            );
        });

        test('a change whose record has moved on is refused whole: no change, and the record as it was', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            await port.writeApplied(applied('sha256-a', FIRST_START), null);
            const refused = await port.recordChange(
                changeTo(TWENTY, SECOND_START),
                applied('sha256-b', SECOND_START, TWENTY),
                'sha256-stale',
            );
            assert.equal(refused, null);
            assert.deepEqual(await port.listChanges(), [], 'no change without its record');
            const read = await port.readApplied();
            assert.equal(read?.fingerprint, 'sha256-a');
            assert.equal(read?.appliedAt.toISOString(), FIRST_START.toISOString());
        });

        test('starts noticing the same difference at once record it once', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            // Several replicas of one deployment start together after one
            // edit: each read 'sha256-a', each found the same difference, and
            // each hands the port the same change. Issued together, so that on
            // a real database they meet on the row rather than queue in the
            // test.
            await port.writeApplied(applied('sha256-a', FIRST_START), null);
            const attempts = await Promise.all(
                [1, 2, 3].map(() =>
                    port.recordChange(
                        changeTo(TWENTY, SECOND_START),
                        applied('sha256-b', SECOND_START, TWENTY),
                        'sha256-a',
                    ),
                ),
            );
            const recorded = attempts.filter((change) => change !== null);
            assert.equal(recorded.length, 1, 'exactly one start records the change');
            assert.deepEqual(
                (await port.listChanges()).map((c) => c.id),
                [recorded[0]?.id],
            );
            assert.equal((await port.readApplied())?.fingerprint, 'sha256-b');
        });

        test('several first starts write the record once', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            const written = await Promise.all(
                [1, 2, 3].map(() => port.writeApplied(applied('sha256-a', FIRST_START), null)),
            );
            assert.equal(written.filter(Boolean).length, 1, 'exactly one start writes it');
            assert.equal((await port.readApplied())?.fingerprint, 'sha256-a');
        });

        test('changes are listed in the order they were recorded, latest first — not by the moment they carry', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            // `noticedAt` is the recording start's own clock. Two starts can
            // read the same millisecond, and a start delayed between its clock
            // and its write can carry a moment earlier than a move that landed
            // before it. Neither decides the order: the database numbers each
            // change at its write, and the list follows that number — the
            // order the record moved in, the same answer every time.
            await port.writeApplied(applied('sha256-0', FIRST_START, {}), null);
            const earlierMove = await port.recordChange(
                changeTo({ vatRate: 1 }, SECOND_START, {}),
                applied('sha256-1', SECOND_START, { vatRate: 1 }),
                'sha256-0',
            );
            // Recorded after the first move, dated before it.
            const laterMove = await port.recordChange(
                changeTo({ vatRate: 2 }, FIRST_START, { vatRate: 1 }),
                applied('sha256-2', FIRST_START, { vatRate: 2 }),
                'sha256-1',
            );
            assert.ok(earlierMove && laterMove, 'both guards held');
            assert.deepEqual(
                (await port.listChanges()).map((c) => c.id),
                [laterMove.id, earlierMove.id],
            );
            assert.deepEqual(
                (await port.listChanges({ limit: 1 })).map((c) => c.id),
                [laterMove.id],
            );
            assert.deepEqual(
                (await port.listChanges()).map((c) => c.id),
                [laterMove.id, earlierMove.id],
                'the same order the second time it is asked',
            );
        });

        test('acknowledging a change is recorded once, and filters it out of what is owed', async (t) => {
            const port = harness.adapter.appliedSettings;
            if (!port) {
                missing(t, 'appliedSettings');
                return;
            }
            await port.writeApplied(applied('sha256-a', FIRST_START), null);
            const change = await port.recordChange(
                changeTo(TWENTY, FIRST_START),
                applied('sha256-b', FIRST_START, TWENTY),
                'sha256-a',
            );
            const open = await port.recordChange(
                changeTo(TWENTY_ONE, SECOND_START, TWENTY),
                applied('sha256-c', SECOND_START, TWENTY_ONE),
                'sha256-b',
            );
            assert.ok(change && open, 'both guards held');

            const seenAt = new Date('2026-09-03T08:00:00.000Z');
            const acknowledged = await port.acknowledgeChange(
                change.id,
                'web:ops@example.com:s1',
                seenAt,
            );
            assert.equal(acknowledged?.acknowledgedAt?.toISOString(), seenAt.toISOString());
            assert.equal(acknowledged?.acknowledgedBy, 'web:ops@example.com:s1');

            // A second acknowledgement keeps the first: who saw it first is the
            // fact, and a later click must not rewrite it.
            const again = await port.acknowledgeChange(
                change.id,
                'web:other@example.com:s2',
                new Date('2026-09-04T08:00:00.000Z'),
            );
            assert.equal(again?.acknowledgedAt?.toISOString(), seenAt.toISOString());
            assert.equal(again?.acknowledgedBy, 'web:ops@example.com:s1');

            assert.deepEqual(
                (await port.listChanges({ acknowledged: false })).map((c) => c.id),
                [open.id],
            );
            assert.deepEqual(
                (await port.listChanges({ acknowledged: true })).map((c) => c.id),
                [change.id],
            );
            assert.equal(
                await port.acknowledgeChange('no-such-change', 'web:ops@example.com:s1', seenAt),
                null,
            );
        });

        // -------------------------------------------------------------
        // Maintenance windows — at most one open, and every move guarded
        // -------------------------------------------------------------

        const ANNOUNCED_AT = new Date('2026-10-01T09:15:00.123Z');
        const WINDOW_STARTS = new Date('2026-10-02T20:00:00.000Z');
        const WINDOW_ENDS = new Date('2026-10-02T21:00:00.000Z');
        const LOCKED_AT = new Date('2026-10-02T20:03:07.456Z');
        const UNLOCKED_AT = new Date('2026-10-02T21:20:00.789Z');
        const OPERATOR = 'web:ops@example.com:s1';
        const announcement = (
            overrides: Partial<NewMaintenanceWindow> = {},
        ): NewMaintenanceWindow => ({
            startsAt: WINDOW_STARTS,
            endsAt: WINDOW_ENDS,
            message: 'Upgrade to 2.3',
            createdAt: ANNOUNCED_AT,
            createdBy: OPERATOR,
            lockedAt: null,
            lockedBy: null,
            ...overrides,
        });

        test('no window is open before one is announced', async (t) => {
            const port = harness.adapter.maintenanceWindows;
            if (!port) {
                missing(t, 'maintenanceWindows');
                return;
            }
            assert.equal(await port.findOpen(), null);
            assert.deepEqual(await port.listRecent(10), []);
        });

        test('an announced window comes back as written, and is the open one', async (t) => {
            const port = harness.adapter.maintenanceWindows;
            if (!port) {
                missing(t, 'maintenanceWindows');
                return;
            }
            const opened = await port.open(announcement());
            assert.ok(opened?.id, 'the adapter assigns the id');
            const open = await port.findOpen();
            assert.equal(open?.id, opened.id);
            assert.equal(open?.startsAt?.toISOString(), WINDOW_STARTS.toISOString());
            assert.equal(open?.endsAt?.toISOString(), WINDOW_ENDS.toISOString());
            // To the millisecond: the moment an operator announced is what the
            // record answers "when were they told" with.
            assert.equal(open?.createdAt.toISOString(), ANNOUNCED_AT.toISOString());
            assert.equal(open?.createdBy, OPERATOR);
            assert.equal(open?.message, 'Upgrade to 2.3');
            assert.equal(open?.lockedAt, null);
            assert.equal(open?.lockedBy, null);
            assert.equal(open?.endedAt, null);
            assert.equal(open?.endedBy, null);
        });

        test('a window locked at once keeps its missing announcement as null, not as an empty value', async (t) => {
            const port = harness.adapter.maintenanceWindows;
            if (!port) {
                missing(t, 'maintenanceWindows');
                return;
            }
            await port.open(
                announcement({
                    startsAt: null,
                    endsAt: null,
                    message: null,
                    lockedAt: LOCKED_AT,
                    lockedBy: 'cli:ops@example.com:deploy-host',
                }),
            );
            const open = await port.findOpen();
            assert.equal(open?.startsAt, null);
            assert.equal(open?.endsAt, null);
            assert.equal(open?.message, null);
            assert.equal(open?.lockedAt?.toISOString(), LOCKED_AT.toISOString());
            assert.equal(open?.lockedBy, 'cli:ops@example.com:deploy-host');
        });

        test('a second window is refused while one is open, and the first stands', async (t) => {
            const port = harness.adapter.maintenanceWindows;
            if (!port) {
                missing(t, 'maintenanceWindows');
                return;
            }
            const first = await port.open(announcement());
            assert.equal(await port.open(announcement({ message: 'the second' })), null);
            assert.equal((await port.findOpen())?.id, first?.id);
            assert.equal((await port.listRecent(10)).length, 1);
        });

        test('of several windows opened at once, exactly one lands', async (t) => {
            const port = harness.adapter.maintenanceWindows;
            if (!port) {
                missing(t, 'maintenanceWindows');
                return;
            }
            // Two operators — or a deploy script and an operator — locking at
            // the same moment. Issued together, so on a real database they meet
            // on the index rather than queue in the test.
            const opened = await Promise.all(
                [1, 2, 3].map((n) => port.open(announcement({ message: `attempt ${n}` }))),
            );
            const landed = opened.filter((window) => window !== null);
            assert.equal(landed.length, 1, 'exactly one window is open');
            assert.equal((await port.findOpen())?.id, landed[0]?.id);
        });

        test('a move names the stage it expects, and a window at another stage is left as it was', async (t) => {
            const port = harness.adapter.maintenanceWindows;
            if (!port) {
                missing(t, 'maintenanceWindows');
                return;
            }
            const window = await port.open(announcement());
            assert.ok(window);
            // Expecting a lock that is not there: nothing moves.
            assert.equal(await port.update(window.id, 'locked', { endedAt: UNLOCKED_AT }), null);
            assert.equal((await port.findOpen())?.endedAt, null);

            const locked = await port.update(window.id, 'announced', {
                lockedAt: LOCKED_AT,
                lockedBy: OPERATOR,
            });
            assert.equal(locked?.lockedAt?.toISOString(), LOCKED_AT.toISOString());
            assert.equal(locked?.lockedBy, OPERATOR);
            assert.equal(locked?.message, 'Upgrade to 2.3', 'what the change did not name is kept');

            // Locked now: a move that still expects the announcement is refused.
            assert.equal(
                await port.update(window.id, 'announced', { startsAt: UNLOCKED_AT }),
                null,
            );
            assert.equal(
                (await port.findOpen())?.startsAt?.toISOString(),
                WINDOW_STARTS.toISOString(),
            );
            assert.equal(await port.update('no-such-window', 'announced', { message: 'x' }), null);
        });

        test('of two locks issued at once, exactly one moves the window', async (t) => {
            const port = harness.adapter.maintenanceWindows;
            if (!port) {
                missing(t, 'maintenanceWindows');
                return;
            }
            const window = await port.open(announcement());
            assert.ok(window);
            const attempts = await Promise.all(
                ['web:a@example.com:s1', 'cli:b@example.com:host'].map((actor) =>
                    port.update(window.id, 'announced', { lockedAt: LOCKED_AT, lockedBy: actor }),
                ),
            );
            const moved = attempts.filter((result) => result !== null);
            assert.equal(moved.length, 1, 'exactly one lock lands');
            assert.equal((await port.findOpen())?.lockedBy, moved[0]?.lockedBy);
        });

        test('an ended window is no longer open, cannot be moved, and makes room for the next', async (t) => {
            const port = harness.adapter.maintenanceWindows;
            if (!port) {
                missing(t, 'maintenanceWindows');
                return;
            }
            const window = await port.open(announcement());
            assert.ok(window);
            await port.update(window.id, 'announced', { lockedAt: LOCKED_AT, lockedBy: OPERATOR });
            const ended = await port.update(window.id, 'locked', {
                endedAt: UNLOCKED_AT,
                endedBy: OPERATOR,
            });
            assert.equal(ended?.endedAt?.toISOString(), UNLOCKED_AT.toISOString());
            assert.equal(ended?.endedBy, OPERATOR);
            assert.equal(await port.findOpen(), null);

            assert.equal(await port.update(window.id, 'locked', { endedAt: new Date() }), null);
            assert.equal(
                (await port.listRecent(1))[0]?.endedAt?.toISOString(),
                UNLOCKED_AT.toISOString(),
                'unlocking again leaves the first end in place',
            );

            const next = await port.open(announcement({ createdAt: UNLOCKED_AT }));
            assert.ok(next, 'the next window opens once the last one ended');
            assert.equal((await port.findOpen())?.id, next.id);
        });

        test('recent windows are listed newest first, the ended ones included, up to the limit', async (t) => {
            const port = harness.adapter.maintenanceWindows;
            if (!port) {
                missing(t, 'maintenanceWindows');
                return;
            }
            const ids: string[] = [];
            for (const [index, day] of ['01', '02', '03'].entries()) {
                const created = new Date(`2026-10-${day}T08:00:00.000Z`);
                const window = await port.open(announcement({ createdAt: created }));
                assert.ok(window);
                ids.push(window.id);
                if (index < 2) {
                    await port.update(window.id, 'announced', {
                        endedAt: created,
                        endedBy: OPERATOR,
                    });
                }
            }
            assert.deepEqual(
                (await port.listRecent(10)).map((w) => w.id),
                [...ids].reverse(),
            );
            assert.deepEqual(
                (await port.listRecent(2)).map((w) => w.id),
                [ids[2], ids[1]],
            );
        });

        // -------------------------------------------------------------
        // The installation mark — written where none stands, never over one
        // that does, and replaced only while the one read still stands
        // -------------------------------------------------------------

        // @requirement SC-PRIV-021
        describe('the installation mark', () => {
            const MARKED_AT = new Date('2026-11-15T09:30:00.123Z');
            const LATER = new Date('2026-11-16T14:05:00.456Z');
            const markOf = (
                identifier: string,
                overrides: Partial<InstallationMark> = {},
            ): InstallationMark => ({
                identifier,
                testOperation: false,
                markedAt: MARKED_AT,
                markedBy: 'cli:ops@example.com:deploy-host',
                ...overrides,
            });
            /** What a replacement is guarded on: the mark as the caller read it. */
            const read = (identifier: string, testOperation = false) => ({
                identifier,
                testOperation,
            });

            test('no mark stands before an operator sets one', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                assert.equal(await port.find(), null);
            });

            test('a mark where none stands lands, and comes back as written', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                const landed = await port.markIfUnmarked(markOf('prod'));
                assert.equal(landed.identifier, 'prod');
                const found = await port.find();
                assert.equal(found?.identifier, 'prod');
                // To the millisecond: when and by whom the database was claimed
                // is what an operator reads when the brake holds a deletion.
                assert.equal(found?.markedAt.toISOString(), MARKED_AT.toISOString());
                assert.equal(found?.markedBy, 'cli:ops@example.com:deploy-host');
                assert.equal(found?.testOperation, false);
            });

            test('a mark of a test operation comes back as one', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                const landed = await port.markIfUnmarked(markOf('int', { testOperation: true }));
                assert.equal(landed.testOperation, true);
                assert.equal((await port.find())?.testOperation, true);
            });

            test('a mark written before marks said how they operate is live', async (t) => {
                const port = harness.adapter.installationMark;
                const writeOlder = harness.seed.markInstallationBeforeItsOperation?.bind(
                    harness.seed,
                );
                if (!port || !writeOlder) {
                    missing(t, port ? 'installationMarkBeforeOperationSeed' : 'installationMark');
                    return;
                }
                await writeOlder({
                    identifier: 'prod',
                    markedAt: MARKED_AT,
                    markedBy: 'cli:ops@example.com:deploy-host',
                });
                const found = await port.find();
                assert.equal(found?.identifier, 'prod');
                assert.equal(found?.testOperation, false);
            });

            test('a mark is never written over another: the one that stands is answered', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                await port.markIfUnmarked(markOf('prod'));
                // A restored copy of production marked from staging: the call
                // answers what stands, so the caller can say which one.
                const answered = await port.markIfUnmarked(
                    markOf('staging', { markedAt: LATER, markedBy: 'cli:dev@example.com:laptop' }),
                );
                assert.equal(answered.identifier, 'prod');
                assert.equal(answered.markedAt.toISOString(), MARKED_AT.toISOString());
                const found = await port.find();
                assert.equal(found?.identifier, 'prod');
                assert.equal(found?.markedBy, 'cli:ops@example.com:deploy-host');
            });

            test('marking again with the same identifier keeps the first mark as it was', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                const first = await port.markIfUnmarked(markOf('prod'));
                const second = await port.markIfUnmarked(markOf('prod', { markedAt: LATER }));
                assert.equal(first.identifier, 'prod');
                assert.equal(second.identifier, 'prod');
                // Not rewritten: the moment is still the first one.
                assert.equal(second.markedAt.toISOString(), MARKED_AT.toISOString());
                assert.equal((await port.find())?.markedAt.toISOString(), MARKED_AT.toISOString());
            });

            test('of several marks set at once, exactly one lands and every caller is told which', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                // Two operators — or a deploy script and an operator — marking
                // with different identifiers at the same moment. Issued
                // together, so on a real database they meet on the key rather
                // than queue in the test.
                const answers = await Promise.all(
                    ['blue', 'green', 'teal'].map((identifier) =>
                        port.markIfUnmarked(markOf(identifier)),
                    ),
                );
                const named = new Set(answers.map((mark) => mark.identifier));
                assert.equal(
                    named.size,
                    1,
                    `every caller names the same mark: ${[...named].join(', ')}`,
                );
                assert.equal((await port.find())?.identifier, answers[0]?.identifier);
            });

            test('a replacement lands while the identifier the caller read still stands', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                await port.markIfUnmarked(markOf('prod'));
                const replaced = await port.replace(
                    read('prod'),
                    markOf('staging', { markedAt: LATER, markedBy: 'cli:ops@example.com:restore' }),
                );
                assert.equal(replaced?.identifier, 'staging');
                const found = await port.find();
                assert.equal(found?.identifier, 'staging');
                assert.equal(found?.markedAt.toISOString(), LATER.toISOString());
                assert.equal(found?.markedBy, 'cli:ops@example.com:restore');
            });

            test('a replacement guarded on an identifier that no longer stands changes nothing', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                await port.markIfUnmarked(markOf('staging'));
                assert.equal(
                    await port.replace(read('prod'), markOf('elsewhere', { markedAt: LATER })),
                    null,
                );
                const found = await port.find();
                assert.equal(found?.identifier, 'staging');
                assert.equal(found?.markedAt.toISOString(), MARKED_AT.toISOString());
            });

            test('a replacement on the same identifier changes the operation', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                await port.markIfUnmarked(markOf('int'));
                const changed = await port.replace(
                    read('int'),
                    markOf('int', { testOperation: true, markedAt: LATER }),
                );
                assert.equal(changed?.testOperation, true);
                const found = await port.find();
                assert.equal(found?.identifier, 'int');
                assert.equal(found?.testOperation, true);
                assert.equal(found?.markedAt.toISOString(), LATER.toISOString());
            });

            test('a replacement guarded on an operation that no longer stands changes nothing', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                // Somebody made the installation a test operation after the
                // caller read it live: the caller's change lands on nothing.
                await port.markIfUnmarked(markOf('int', { testOperation: true }));
                assert.equal(
                    await port.replace(read('int', false), markOf('int', { markedAt: LATER })),
                    null,
                );
                const found = await port.find();
                assert.equal(found?.testOperation, true);
                assert.equal(found?.markedAt.toISOString(), MARKED_AT.toISOString());
            });

            test('a replacement where no mark stands writes none', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                assert.equal(await port.replace(read('prod'), markOf('staging')), null);
                assert.equal(await port.find(), null);
            });

            test('of several replacements of one mark at once, exactly one lands', async (t) => {
                const port = harness.adapter.installationMark;
                if (!port) {
                    missing(t, 'installationMark');
                    return;
                }
                await port.markIfUnmarked(markOf('prod'));
                const answers = await Promise.all(
                    ['blue', 'green', 'teal'].map((identifier) =>
                        port.replace(read('prod'), markOf(identifier, { markedAt: LATER })),
                    ),
                );
                const landed = answers.filter((mark) => mark !== null);
                assert.equal(landed.length, 1, 'exactly one replacement lands');
                assert.equal((await port.find())?.identifier, landed[0]?.identifier);
            });
        });

        // -------------------------------------------------------------
        // Tenant access holds — one open reason per tenant, kind and
        // reference, and a lift that lands once
        // -------------------------------------------------------------

        const HELD_SINCE = new Date('2026-11-02T08:30:00.123Z');
        const LIFTED_AT = new Date('2026-11-05T16:45:00.456Z');
        const HOLDING_OPERATOR = 'web:ops@example.com:s1';
        const holdOf = (overrides: Partial<NewTenantAccessHold> = {}): NewTenantAccessHold => ({
            tenantId: 'tenant-held',
            kind: 'suspended',
            reference: null,
            note: 'Contract under review',
            since: HELD_SINCE,
            recordedBy: HOLDING_OPERATOR,
            ...overrides,
        });

        test('a recorded reason comes back as written, and is open', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            assert.deepEqual(await port.listOpen('tenant-held'), []);
            const recorded = await port.record(holdOf());
            assert.ok(recorded?.id, 'the adapter assigns the id');
            const [open] = await port.listOpen('tenant-held');
            assert.deepEqual(open, {
                id: recorded.id,
                tenantId: 'tenant-held',
                kind: 'suspended',
                reference: null,
                note: 'Contract under review',
                since: HELD_SINCE,
                recordedBy: HOLDING_OPERATOR,
                liftedAt: null,
                liftedBy: null,
            });
        });

        test('the same reason is recorded once, however many record it at once', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            // A suspension has no reference: the key reads it as empty, so two
            // concurrent suspensions collide instead of both landing.
            const suspensions = await Promise.all([
                port.record(holdOf()),
                port.record(holdOf()),
                port.record(holdOf()),
            ]);
            assert.equal(suspensions.filter(Boolean).length, 1, 'one suspension lands');
            const overdue = await Promise.all([
                port.record(holdOf({ kind: 'overdue', reference: 'invoice-1', note: null })),
                port.record(holdOf({ kind: 'overdue', reference: 'invoice-1', note: null })),
            ]);
            assert.equal(overdue.filter(Boolean).length, 1, 'one reason per invoice');
            // Both began at the same moment, so their order is the ids'; the kinds
            // are compared as a set.
            assert.deepEqual(
                (await port.listOpen('tenant-held'))
                    .map((hold) => `${hold.kind}:${hold.reference}`)
                    .sort(),
                ['overdue:invoice-1', 'suspended:null'],
            );
        });

        test('another reference, kind or tenant is another reason', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            const overdue = { kind: 'overdue' as const, note: null };
            assert.ok(await port.record(holdOf({ ...overdue, reference: 'invoice-1' })));
            assert.ok(await port.record(holdOf({ ...overdue, reference: 'invoice-2' })));
            assert.ok(await port.record(holdOf()), 'a suspension beside two overdue invoices');
            assert.ok(await port.record(holdOf({ tenantId: 'tenant-other' })));
            assert.equal((await port.listOpen('tenant-held')).length, 3);
            assert.equal((await port.listOpen('tenant-other')).length, 1);
        });

        test('a lift lands once, and the reason may hold again afterwards', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            const recorded = await port.record(holdOf());
            assert.ok(recorded);
            const lifts = await Promise.all([
                port.lift(recorded.id, LIFTED_AT, HOLDING_OPERATOR),
                port.lift(recorded.id, LIFTED_AT, 'web:other@example.com:s2'),
            ]);
            const landed = lifts.filter(Boolean);
            assert.equal(landed.length, 1, 'one of two concurrent lifts lands');
            assert.equal(landed[0]?.liftedAt?.toISOString(), LIFTED_AT.toISOString());
            assert.deepEqual(await port.listOpen('tenant-held'), []);
            assert.equal(await port.lift(recorded.id, LIFTED_AT, HOLDING_OPERATOR), null);
            assert.equal(await port.lift('no-such-reason', LIFTED_AT, HOLDING_OPERATOR), null);
            const again = await port.record(holdOf({ since: LIFTED_AT }));
            assert.ok(again, 'a lifted reason leaves room for the same one later');
            assert.notEqual(again.id, recorded.id);
        });

        test('the open reasons of many tenants are read at once, oldest first', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            const later = new Date(HELD_SINCE.getTime() + 60_000);
            await port.record(holdOf({ tenantId: 'tenant-b', since: later }));
            await port.record(holdOf({ tenantId: 'tenant-a' }));
            const lifted = await port.record(holdOf({ tenantId: 'tenant-c' }));
            assert.ok(lifted);
            await port.lift(lifted.id, LIFTED_AT, HOLDING_OPERATOR);
            await port.record(holdOf({ tenantId: 'tenant-elsewhere' }));
            assert.deepEqual(
                (await port.listOpenFor(['tenant-a', 'tenant-b', 'tenant-c'])).map(
                    (hold) => hold.tenantId,
                ),
                ['tenant-a', 'tenant-b'],
            );
            assert.deepEqual(await port.listOpenFor([]), []);
        });

        test('the tenants held back by some kinds are read each once, from open reasons only', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            await port.record(holdOf({ tenantId: 'tenant-a' }));
            await port.record(holdOf({ tenantId: 'tenant-b', kind: 'deleting', note: null }));
            await port.record(holdOf({ tenantId: 'tenant-b' }));
            await port.record(
                holdOf({
                    tenantId: 'tenant-c',
                    kind: 'overdue',
                    reference: 'invoice-1',
                    note: null,
                }),
            );
            const lifted = await port.record(holdOf({ tenantId: 'tenant-d' }));
            assert.ok(lifted);
            await port.lift(lifted.id, LIFTED_AT, HOLDING_OPERATOR);
            assert.deepEqual((await port.listTenantIdsHeldBy(['suspended', 'deleting'])).sort(), [
                'tenant-a',
                'tenant-b',
            ]);
            assert.deepEqual(await port.listTenantIdsHeldBy(['overdue']), ['tenant-c']);
            assert.deepEqual(await port.listTenantIdsHeldBy([]), []);
        });

        /** Runs `write` in a transaction that fails after it, and answers that it failed. */
        async function rolledBack(write: (tx: TransactionContext) => Promise<unknown>) {
            await assert.rejects(
                harness.adapter.transactionRunner.run(async (tx) => {
                    await write(tx);
                    throw new Error('the transaction fails after the write');
                }),
                /the transaction fails after the write/,
            );
        }

        test('a reason recorded or lifted in a transaction lands with it, or not at all', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            await rolledBack((tx) => port.record(holdOf(), tx));
            assert.deepEqual(
                await port.listAllOf('tenant-held'),
                [],
                'a rolled-back reason stayed',
            );

            const recorded = await harness.adapter.transactionRunner.run((tx) =>
                port.record(holdOf(), tx),
            );
            assert.ok(recorded, 'a reason recorded in a transaction did not land');
            await rolledBack((tx) => port.lift(recorded.id, LIFTED_AT, HOLDING_OPERATOR, tx));
            assert.deepEqual(
                (await port.listOpen('tenant-held')).map((hold) => hold.id),
                [recorded.id],
                'a rolled-back lift landed',
            );
            const lifted = await harness.adapter.transactionRunner.run((tx) =>
                port.lift(recorded.id, LIFTED_AT, HOLDING_OPERATOR, tx),
            );
            assert.equal(lifted?.liftedAt?.toISOString(), LIFTED_AT.toISOString());
            assert.deepEqual(await port.listOpen('tenant-held'), []);
        });

        test('every reason of a tenant is read, the lifted ones too, oldest first', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            const minutes = (count: number) => new Date(HELD_SINCE.getTime() + count * 60_000);
            const suspension = await port.record(holdOf());
            assert.ok(suspension);
            await port.lift(suspension.id, LIFTED_AT, HOLDING_OPERATOR);
            const overdue = await port.record(
                holdOf({ kind: 'overdue', reference: 'invoice-1', note: null, since: minutes(1) }),
            );
            const ended = await port.record(
                holdOf({ kind: 'ended', reference: 'sub-1', note: null, since: minutes(-1) }),
            );
            await port.record(holdOf({ tenantId: 'tenant-other' }));
            assert.ok(overdue && ended);

            const all = await port.listAllOf('tenant-held');

            assert.deepEqual(
                all.map((hold) => hold.id),
                [ended.id, suspension.id, overdue.id],
            );
            assert.deepEqual(all[1], {
                ...suspension,
                liftedAt: LIFTED_AT,
                liftedBy: HOLDING_OPERATOR,
            });
            assert.deepEqual(await port.listAllOf('tenant-nobody'), []);
        });

        test('an open reason is locked for a transaction, and a lifted one or none is not', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            const open = await port.record(holdOf());
            const lifted = await port.record(holdOf({ kind: 'ended', reference: 'sub-1' }));
            assert.ok(open && lifted);
            await port.lift(lifted.id, LIFTED_AT, HOLDING_OPERATOR);

            const locked = await harness.adapter.transactionRunner.run(async (tx) => ({
                open: await port.lockOpen(open.id, tx),
                lifted: await port.lockOpen(lifted.id, tx),
                none: await port.lockOpen('no-such-reason', tx),
            }));

            assert.deepEqual(locked, { open, lifted: null, none: null });
        });

        // The race the reversal of an end will run against a deletion: one
        // transaction lifts the reason a deletion would begin on, the other
        // begins on it. Both lock the same row, so without the lock the second
        // would read the reason open and record a deletion for an end that was
        // lifted.
        test('of a lift and a beginning that lock one reason, the second sees it lifted', async (t) => {
            if (!harness.adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            const ended = await port.record(
                holdOf({ kind: 'ended', reference: 'sub-1', note: null, recordedBy: 'job:run' }),
            );
            assert.ok(ended);
            await Promise.all([1, 2].map(() => port.listOpen('tenant-held')));

            const lifting = harness.adapter.transactionRunner.run(async (tx) => {
                assert.ok(await port.lockOpen(ended.id, tx), 'the lift found the reason lifted');
                await sleep(LOCK_HOLD_MS);
                return port.lift(ended.id, LIFTED_AT, HOLDING_OPERATOR, tx);
            });
            await sleep(LOCK_HOLD_MS / 3);
            const beginning = harness.adapter.transactionRunner.run(async (tx) => {
                const held = await port.lockOpen(ended.id, tx);
                if (!held) return null;
                return port.record(
                    holdOf({
                        kind: 'deleting',
                        reference: 'sub-1',
                        note: null,
                        recordedBy: 'job:run',
                    }),
                    tx,
                );
            });

            const [lift, begun] = await Promise.all([lifting, beginning]);
            assert.ok(lift, 'the lift did not land');
            assert.equal(begun, null, 'a deletion began on a reason that was lifted');
            assert.deepEqual(await port.listOpen('tenant-held'), []);
        });

        // @requirement SC-PRIV-025
        test('every reason of a tenant is locked for a transaction and read as it stands, the lifted ones too', async (t) => {
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            const suspension = await port.record(holdOf());
            assert.ok(suspension);
            await port.lift(suspension.id, LIFTED_AT, HOLDING_OPERATOR);
            const ended = await port.record(
                holdOf({
                    kind: 'ended',
                    reference: 'sub-1',
                    note: null,
                    since: new Date(HELD_SINCE.getTime() - 60_000),
                }),
            );
            await port.record(holdOf({ tenantId: 'tenant-other' }));
            assert.ok(ended);

            const locked = await harness.adapter.transactionRunner.run(async (tx) => ({
                held: await port.lockAllOf('tenant-held', tx),
                nobody: await port.lockAllOf('tenant-nobody', tx),
            }));

            assert.deepEqual(locked, {
                held: await port.listAllOf('tenant-held'),
                nobody: [],
            });
            assert.deepEqual(
                locked.held.map((hold) => [hold.id, hold.liftedBy]),
                [
                    [ended.id, null],
                    [suspension.id, HOLDING_OPERATOR],
                ],
            );
        });

        // The race the close of a deletion runs against the operator: the
        // close locks every reason of the tenant and rewrites who acted from
        // what it read, while the operator lifts the suspension. Without the
        // lock the lift would land between the read and the write, and the
        // close would write over it.
        // @requirement SC-PRIV-025
        test('a lift of a reason locked with every reason of its tenant waits, and finds it lifted', async (t) => {
            if (!harness.adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const port = harness.adapter.tenantAccessHolds;
            if (!port) {
                missing(t, 'tenantAccessHolds');
                return;
            }
            const closingRun = 'run';
            const suspension = await port.record(holdOf());
            assert.ok(suspension);
            await Promise.all([1, 2].map(() => port.listOpen('tenant-held')));

            const closing = harness.adapter.transactionRunner.run(async (tx) => {
                const [read] = await port.lockAllOf('tenant-held', tx);
                assert.equal(read?.liftedAt, null, 'the close found the suspension lifted');
                await sleep(LOCK_HOLD_MS);
                return port.lift(suspension.id, LIFTED_AT, closingRun, tx);
            });
            await sleep(LOCK_HOLD_MS / 3);
            const operator = port.lift(suspension.id, LIFTED_AT, HOLDING_OPERATOR);

            const [closed, lifted] = await Promise.all([closing, operator]);
            assert.ok(closed, "the close's lift did not land");
            assert.equal(lifted, null, 'the operator lifted a reason the close had read open');
            assert.deepEqual(
                (await port.listAllOf('tenant-held')).map((hold) => hold.liftedBy),
                [closingRun],
            );
        });

        // -------------------------------------------------------------
        // Subscription ends — one per subscription, one announced day per
        // subscription beside it, and the subscriptions a cancellation was
        // declared for, read across tenants
        // -------------------------------------------------------------

        // @requirement SC-CANC-027
        describe('the end of a subscription', () => {
            const ENDS_AT = new Date('2026-12-31T23:00:00.123Z');
            const RECORDED_AT = new Date('2027-01-01T00:05:00.456Z');
            const RUN = 'job:platform:subscription-ends';
            const endOf = (overrides: Partial<NewSubscriptionEnd> = {}): NewSubscriptionEnd => ({
                tenantId: 'tenant-ended',
                subscriptionId: 'sub-ended',
                endsAt: ENDS_AT,
                deletesOn: '2027-01-31',
                recordedAt: RECORDED_AT,
                recordedBy: RUN,
                ...overrides,
            });

            test('comes back as written, its deletion day a day', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                assert.deepEqual(await port.listFor(['sub-ended']), []);
                const recorded = await port.record(endOf());
                assert.ok(recorded?.id, 'the adapter assigns the id');
                assert.deepEqual(await port.listFor(['sub-ended', 'no-such-subscription']), [
                    {
                        id: recorded.id,
                        tenantId: 'tenant-ended',
                        subscriptionId: 'sub-ended',
                        endsAt: ENDS_AT,
                        deletesOn: '2027-01-31',
                        recordedAt: RECORDED_AT,
                        recordedBy: RUN,
                        liftedAt: null,
                    },
                ]);
                assert.deepEqual(await port.listFor([]), []);
            });

            test('is recorded once, however many record it at once, and the first one stays', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                // A store that opens its connections on demand runs the first
                // racer to its end while the others wait for theirs, and a
                // read-then-insert would pass. Reading at once first opens one
                // connection per racer, so the three below do race.
                await Promise.all([1, 2, 3].map(() => port.listFor(['sub-ended'])));
                const ends = await Promise.all([
                    port.record(endOf()),
                    port.record(endOf({ deletesOn: '2027-02-28' })),
                    port.record(endOf({ deletesOn: '2027-03-31' })),
                ]);
                const landed = ends.filter(Boolean);
                assert.equal(landed.length, 1, 'one end lands');
                assert.equal(await port.record(endOf({ deletesOn: '2027-04-30' })), null);
                const [kept] = await port.listFor(['sub-ended']);
                assert.equal(kept?.deletesOn, landed[0]?.deletesOn, 'a later record moves no day');
            });

            test('another subscription is another end', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                assert.ok(await port.record(endOf()));
                assert.ok(
                    await port.record(
                        endOf({ tenantId: 'tenant-other', subscriptionId: 'sub-other' }),
                    ),
                );
                assert.deepEqual(
                    (await port.listFor(['sub-other', 'sub-ended'])).map(
                        (end) => `${end.tenantId}/${end.subscriptionId}`,
                    ),
                    ['tenant-ended/sub-ended', 'tenant-other/sub-other'],
                );
            });

            test('is refused beside one that stands, whenever it landed', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const first = await port.record(endOf());
                assert.ok(first);
                assert.equal(
                    await port.record(endOf({ endsAt: new Date('2027-06-30T22:00:00.000Z') })),
                    null,
                );
                assert.deepEqual(await port.listFor(['sub-ended']), [first]);
            });
        });

        // @requirement SC-CANC-034
        describe('the end a new subscription lifts', () => {
            const TENANT = 'tenant-back';
            const SUBSCRIPTION = 'sub-back';
            const FIRST_END = new Date('2026-09-30T22:00:00.000Z');
            const CAME_BACK = new Date('2026-10-20T08:00:00.123Z');
            const SECOND_END = new Date('2027-03-31T22:00:00.000Z');
            const endAt = (endsAt: Date, deletesOn: string, minute = 5): NewSubscriptionEnd => ({
                tenantId: TENANT,
                subscriptionId: SUBSCRIPTION,
                endsAt,
                deletesOn,
                recordedAt: new Date(endsAt.getTime() + minute * 60_000),
                recordedBy: 'job:platform:subscription-ends',
            });
            const announcementAt = (
                endsAt: Date,
                deletesOn: string,
            ): NewSubscriptionEndAnnouncement => ({
                tenantId: TENANT,
                subscriptionId: SUBSCRIPTION,
                endsAt,
                readOnlyDays: 30,
                deletesOn,
                announcedAt: new Date(endsAt.getTime() - 14 * 86_400_000),
                announcedBy: 'web:admin@weber.example:app',
            });
            /** The first end and the day it was told, as they stand before the tenant comes back. */
            const endedOnce = async (port: SubscriptionEndPort) => {
                const announced = await port.announce(announcementAt(FIRST_END, '2026-10-31'));
                const end = await port.record(endAt(FIRST_END, '2026-10-31'));
                assert.ok(announced && end);
                return { announced, end };
            };

            test('is lifted with the day it was told, and the subscription ends again with a day of its own', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const first = await endedOnce(port);

                assert.equal(await port.lift(SUBSCRIPTION, CAME_BACK), true);
                assert.deepEqual(await port.listFor([SUBSCRIPTION]), [], 'no end stands');
                assert.deepEqual(await port.listAnnouncedFor([SUBSCRIPTION]), [], 'no day stands');

                const announced = await port.announce(announcementAt(SECOND_END, '2027-05-01'));
                assert.ok(announced, 'the next cancellation is told a day of its own');
                const end = await port.record(endAt(SECOND_END, '2027-05-01'));
                assert.ok(end, 'and its end is recorded');
                assert.deepEqual(await port.listFor([SUBSCRIPTION]), [end]);
                assert.deepEqual(await port.listAnnouncedFor([SUBSCRIPTION]), [announced]);
                assert.deepEqual(await port.listEndsOfTenant(TENANT), [
                    { ...first.end, liftedAt: CAME_BACK },
                    end,
                ]);
                assert.deepEqual(await port.listAnnouncedOfTenant(TENANT), [
                    { ...first.announced, liftedAt: CAME_BACK },
                    announced,
                ]);
            });

            test('is not recorded again by a run that read the subscription before it came back', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                await endedOnce(port);
                assert.equal(await port.lift(SUBSCRIPTION, CAME_BACK), true);

                assert.equal(await port.record(endAt(FIRST_END, '2026-11-02', 9)), null);
                assert.equal(await port.announce(announcementAt(FIRST_END, '2026-11-02')), null);
                assert.deepEqual(await port.listFor([SUBSCRIPTION]), []);
                assert.deepEqual(await port.listAnnouncedFor([SUBSCRIPTION]), []);
            });

            test('leaves the reminders of its deletion', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                await endedOnce(port);
                assert.equal(await port.lift(SUBSCRIPTION, CAME_BACK), true);
                assert.deepEqual(await port.listDeletingAfter('2026-10-01'), []);
            });

            test('is lifted once: with no end standing nothing is lifted, not even a day told', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const told = await port.announce(announcementAt(FIRST_END, '2026-10-31'));
                assert.ok(told);
                assert.equal(await port.lift(SUBSCRIPTION, CAME_BACK), false, 'no end recorded');
                assert.deepEqual(await port.listAnnouncedFor([SUBSCRIPTION]), [told]);

                assert.ok(await port.record(endAt(FIRST_END, '2026-10-31')));
                assert.equal(await port.lift(SUBSCRIPTION, CAME_BACK), true);
                assert.equal(await port.lift(SUBSCRIPTION, CAME_BACK), false, 'lifted already');
                assert.equal(await port.lift('sub-never-ended', CAME_BACK), false);
            });

            test('is lifted by one of two at once', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                await endedOnce(port);
                // One connection per racer first, as for the end's race above.
                await Promise.all([1, 2].map(() => port.listFor([SUBSCRIPTION])));
                const lifted = await Promise.all([
                    port.lift(SUBSCRIPTION, CAME_BACK),
                    port.lift(SUBSCRIPTION, new Date(CAME_BACK.getTime() + 1)),
                ]);
                assert.equal(lifted.filter((done) => done).length, 1, 'one of the two lifts it');
                const ends = await port.listEndsOfTenant(TENANT);
                assert.equal(ends.length, 1);
                assert.ok(ends[0]?.liftedAt, 'the end is lifted');
            });

            test('stays where the transaction that lifted it rolls back, and is lifted where it commits', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const first = await endedOnce(port);
                await assert.rejects(
                    harness.adapter.transactionRunner.run(async (tx) => {
                        assert.equal(await port.lift(SUBSCRIPTION, CAME_BACK, tx), true);
                        throw new Error('rolled back');
                    }),
                    /rolled back/,
                );
                assert.deepEqual(await port.listFor([SUBSCRIPTION]), [first.end]);
                assert.deepEqual(await port.listAnnouncedFor([SUBSCRIPTION]), [first.announced]);

                await harness.adapter.transactionRunner.run(async (tx) => {
                    assert.equal(await port.lift(SUBSCRIPTION, CAME_BACK, tx), true);
                });
                assert.deepEqual(await port.listFor([SUBSCRIPTION]), []);
                assert.deepEqual(await port.listAnnouncedFor([SUBSCRIPTION]), []);
            });

            test("leaves another subscription's end and day as they were", async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                await endedOnce(port);
                const otherTold = await port.announce({
                    ...announcementAt(FIRST_END, '2026-10-31'),
                    tenantId: 'tenant-other',
                    subscriptionId: 'sub-other',
                });
                const otherEnd = await port.record({
                    ...endAt(FIRST_END, '2026-10-31'),
                    tenantId: 'tenant-other',
                    subscriptionId: 'sub-other',
                });
                assert.ok(otherTold && otherEnd);
                assert.equal(await port.lift(SUBSCRIPTION, CAME_BACK), true);
                assert.deepEqual(await port.listFor(['sub-other']), [otherEnd]);
                assert.deepEqual(await port.listAnnouncedFor(['sub-other']), [otherTold]);
            });
        });

        describe('the ends whose deletion day is after a day', () => {
            const DAY = '2027-01-31';
            const RUN = 'job:platform:subscription-ends';
            const endDeletedOn = (
                tenantId: string,
                subscriptionId: string,
                deletesOn: string,
            ): NewSubscriptionEnd => ({
                tenantId,
                subscriptionId,
                endsAt: new Date('2026-12-31T23:00:00.123Z'),
                deletesOn,
                recordedAt: new Date('2027-01-01T00:05:00.456Z'),
                recordedBy: RUN,
            });

            test('are none where no end is recorded', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                assert.deepEqual(await port.listDeletingAfter(DAY), []);
            });

            test('are listed for every tenant, the soonest deletion first, by subscription on one day', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                // Recorded in neither order, and the subscriptions' own order is
                // not the deletions', so only the order asked for lists them so.
                assert.ok(await port.record(endDeletedOn('tenant-c', 'sub-a', '2028-01-01')));
                assert.ok(await port.record(endDeletedOn('tenant-b', 'sub-c', '2027-03-01')));
                const recorded = await port.record(endDeletedOn('tenant-a', 'sub-d', '2027-02-01'));
                assert.ok(recorded);
                assert.ok(await port.record(endDeletedOn('tenant-a', 'sub-b', '2027-03-01')));
                const listed = await port.listDeletingAfter(DAY);
                assert.deepEqual(
                    listed.map((end) => `${end.tenantId}/${end.subscriptionId} ${end.deletesOn}`),
                    [
                        'tenant-a/sub-d 2027-02-01',
                        'tenant-a/sub-b 2027-03-01',
                        'tenant-b/sub-c 2027-03-01',
                        'tenant-c/sub-a 2028-01-01',
                    ],
                );
                assert.deepEqual(listed[0], {
                    ...endDeletedOn('tenant-a', 'sub-d', '2027-02-01'),
                    id: recorded.id,
                    liftedAt: null,
                });
            });

            test('leave the end deleted on the day itself, and every one before it', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                assert.ok(await port.record(endDeletedOn('tenant-a', 'sub-a', '2026-12-31')));
                assert.ok(await port.record(endDeletedOn('tenant-b', 'sub-b', '2027-01-30')));
                assert.ok(await port.record(endDeletedOn('tenant-c', 'sub-c', DAY)));
                assert.ok(await port.record(endDeletedOn('tenant-d', 'sub-d', '2027-02-01')));
                assert.deepEqual(
                    (await port.listDeletingAfter(DAY)).map((end) => end.subscriptionId),
                    ['sub-d'],
                );
            });
        });

        describe('the day announced when a cancellation is confirmed', () => {
            const ENDS_AT = new Date('2027-03-31T22:00:00.123Z');
            const ANNOUNCED_AT = new Date('2026-11-10T09:15:00.456Z');
            const TENANT_ADMIN = 'user:admin-1';
            const announcementOf = (
                overrides: Partial<NewSubscriptionEndAnnouncement> = {},
            ): NewSubscriptionEndAnnouncement => ({
                tenantId: 'tenant-ending',
                subscriptionId: 'sub-ending',
                endsAt: ENDS_AT,
                readOnlyDays: 30,
                deletesOn: '2027-05-01',
                announcedAt: ANNOUNCED_AT,
                announcedBy: TENANT_ADMIN,
                ...overrides,
            });
            const endOf = (overrides: Partial<NewSubscriptionEnd> = {}): NewSubscriptionEnd => ({
                tenantId: 'tenant-ending',
                subscriptionId: 'sub-ending',
                endsAt: ENDS_AT,
                deletesOn: '2027-05-01',
                recordedAt: new Date('2027-03-31T22:05:00.000Z'),
                recordedBy: 'job:platform:subscription-ends',
                ...overrides,
            });

            test('comes back as written, its deletion day a day, and only for the subscriptions asked', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                assert.deepEqual(await port.listAnnouncedFor(['sub-ending']), []);
                const announced = await port.announce(announcementOf());
                assert.ok(announced?.id, 'the adapter assigns the id');
                const asWritten = {
                    id: announced.id,
                    tenantId: 'tenant-ending',
                    subscriptionId: 'sub-ending',
                    endsAt: ENDS_AT,
                    readOnlyDays: 30,
                    deletesOn: '2027-05-01',
                    announcedAt: ANNOUNCED_AT,
                    announcedBy: TENANT_ADMIN,
                    liftedAt: null,
                };
                assert.deepEqual(announced, asWritten, 'the answer is the row as stored');
                assert.ok(
                    await port.announce(
                        announcementOf({ tenantId: 'tenant-other', subscriptionId: 'sub-other' }),
                    ),
                );
                assert.deepEqual(
                    await port.listAnnouncedFor(['sub-ending', 'no-such-subscription']),
                    [asWritten],
                    'a subscription not asked about is left out',
                );
                assert.deepEqual(await port.listAnnouncedFor([]), []);
            });

            test('is announced once, however many announce it at once, and the one kept is left as it was', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                // One connection per racer first, as for the end's race above.
                await Promise.all([1, 2, 3].map(() => port.listAnnouncedFor(['sub-ending'])));
                const answers = await Promise.all([
                    port.announce(announcementOf()),
                    port.announce(announcementOf({ readOnlyDays: 60, deletesOn: '2027-05-31' })),
                    port.announce(announcementOf({ readOnlyDays: 90, deletesOn: '2027-06-30' })),
                ]);
                const landed = answers.filter((answer) => answer !== null);
                assert.equal(landed.length, 1, 'one announcement lands');
                assert.deepEqual(await port.listAnnouncedFor(['sub-ending']), landed);

                const later = announcementOf({
                    endsAt: new Date('2027-01-31T23:00:00.000Z'),
                    readOnlyDays: 1,
                    deletesOn: '2027-02-02',
                    announcedAt: new Date('2027-01-15T12:00:00.000Z'),
                    announcedBy: 'user:admin-2',
                });
                assert.equal(
                    await port.announce(later),
                    null,
                    'a second announcement answers null',
                );
                assert.deepEqual(
                    await port.listAnnouncedFor(['sub-ending']),
                    landed,
                    'a second announcement changes no field of the first',
                );
            });

            test("leaves another tenant's subscription as it was", async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const other = await port.announce(
                    announcementOf({
                        tenantId: 'tenant-other',
                        subscriptionId: 'sub-other',
                        readOnlyDays: 14,
                        deletesOn: '2027-04-15',
                    }),
                );
                assert.ok(other);
                assert.ok(await port.announce(announcementOf()));
                assert.equal(await port.announce(announcementOf({ readOnlyDays: 7 })), null);
                assert.deepEqual(await port.listAnnouncedFor(['sub-other']), [other]);
            });

            test('is not an end, and an end neither needs it nor takes it away', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const announced = await port.announce(announcementOf());
                assert.ok(announced);
                assert.deepEqual(
                    await port.listFor(['sub-ending']),
                    [],
                    'an announced subscription has not ended',
                );

                assert.ok(
                    await port.record(endOf()),
                    'the end is recorded beside the announcement',
                );
                assert.deepEqual(
                    await port.listAnnouncedFor(['sub-ending']),
                    [announced],
                    'recording the end keeps the announcement',
                );

                const unannounced = endOf({
                    tenantId: 'tenant-unannounced',
                    subscriptionId: 'sub-unannounced',
                });
                assert.ok(await port.record(unannounced), 'an end needs no announcement');
                assert.deepEqual(
                    await port.listAnnouncedFor(['sub-unannounced']),
                    [],
                    'recording an end announces nothing',
                );
            });
        });

        // @requirement SC-PRIV-020
        describe("the downloads of a tenant's export", () => {
            const ADMIN = 'user:admin-1';
            const downloadOf = (
                overrides: Partial<NewTenantExportDownload> = {},
            ): NewTenantExportDownload => ({
                tenantId: 'tenant-ended',
                subscriptionId: 'sub-ended',
                downloadedAt: new Date('2027-01-05T09:00:00.123Z'),
                downloadedBy: ADMIN,
                downloadedByUserId: 'admin-1',
                size: 2048,
                ...overrides,
            });

            test('come back as written, oldest first, whichever was recorded first', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                assert.deepEqual(await port.listExportDownloadsFor(['sub-ended']), []);
                const later = await port.recordExportDownload(
                    downloadOf({
                        downloadedAt: new Date('2027-01-20T16:30:00.456Z'),
                        downloadedBy: 'user:admin-2',
                    }),
                );
                const earlier = await port.recordExportDownload(downloadOf());
                assert.ok(later.id && earlier.id, 'the adapter assigns the ids');
                assert.notEqual(later.id, earlier.id);
                assert.deepEqual(
                    earlier,
                    {
                        id: earlier.id,
                        tenantId: 'tenant-ended',
                        subscriptionId: 'sub-ended',
                        downloadedAt: new Date('2027-01-05T09:00:00.123Z'),
                        downloadedBy: ADMIN,
                        downloadedByUserId: 'admin-1',
                        size: 2048,
                    },
                    'the answer is the row as stored',
                );
                assert.deepEqual(
                    await port.listExportDownloadsFor(['sub-ended']),
                    [earlier, later],
                    'the oldest download comes first',
                );
                assert.deepEqual(await port.listExportDownloadsFor([]), []);
            });

            test('are each a record of their own, even taken by the same person at the same moment', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const first = await port.recordExportDownload(downloadOf());
                const second = await port.recordExportDownload(downloadOf());
                const third = await port.recordExportDownload(
                    downloadOf({ downloadedAt: new Date('2027-01-06T09:00:00.000Z') }),
                );
                const listed = await port.listExportDownloadsFor(['sub-ended']);
                assert.equal(listed.length, 3, 'no download replaces another');
                assert.deepEqual(
                    listed.slice(0, 2).map((download) => download.id),
                    [first.id, second.id].sort(),
                    'the two taken at one moment come before the later one, in the order of their ids',
                );
                assert.deepEqual(listed[2], third);
            });

            test('are read for several subscriptions in one read, and a subscription with none adds nothing', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const ended = await port.recordExportDownload(downloadOf());
                const earlierEnd = await port.recordExportDownload(
                    downloadOf({
                        subscriptionId: 'sub-ended-earlier',
                        downloadedAt: new Date('2026-12-10T08:00:00.000Z'),
                    }),
                );
                const endedAgain = await port.recordExportDownload(
                    downloadOf({ downloadedAt: new Date('2027-01-25T08:00:00.000Z') }),
                );
                assert.deepEqual(
                    await port.listExportDownloadsFor([
                        'sub-ended',
                        'sub-without-downloads',
                        'sub-ended-earlier',
                    ]),
                    [earlierEnd, ended, endedAgain],
                    'oldest first across the subscriptions asked',
                );
                assert.deepEqual(await port.listExportDownloadsFor(['sub-without-downloads']), []);
            });

            test('keep a size beyond what 32 bits hold, as a number', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const large = await port.recordExportDownload(downloadOf({ size: 5_000_000_000 }));
                assert.equal(large.size, 5_000_000_000);
                const [listed] = await port.listExportDownloadsFor(['sub-ended']);
                assert.strictEqual(listed?.size, 5_000_000_000);
            });

            test("leave another tenant's downloads out of this one's subscription", async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const other = await port.recordExportDownload(
                    downloadOf({
                        tenantId: 'tenant-other',
                        subscriptionId: 'sub-other',
                        downloadedBy: 'user:admin-of-other',
                    }),
                );
                const own = await port.recordExportDownload(downloadOf());
                assert.deepEqual(await port.listExportDownloadsFor(['sub-ended']), [own]);
                assert.deepEqual(await port.listExportDownloadsFor(['sub-other']), [other]);
            });
        });

        /** A moment `minute` minutes into 2027. */
        const endMinute = (minute: number) => new Date(Date.UTC(2027, 0, 1, 0, minute, 0, 123));
        /** An end, an announcement and a download of a tenant's subscription, recorded at `minute`. */
        const tenantEndOf = (
            tenantId: string,
            subscriptionId: string,
            minute: number,
        ): NewSubscriptionEnd => ({
            tenantId,
            subscriptionId,
            endsAt: new Date('2026-12-31T23:00:00.000Z'),
            deletesOn: '2027-01-31',
            recordedAt: endMinute(minute),
            recordedBy: 'job:platform:subscription-ends',
        });
        const tenantAnnouncementOf = (
            tenantId: string,
            subscriptionId: string,
            minute: number,
        ): NewSubscriptionEndAnnouncement => ({
            tenantId,
            subscriptionId,
            endsAt: new Date('2026-12-31T23:00:00.000Z'),
            readOnlyDays: 30,
            deletesOn: '2027-01-31',
            announcedAt: endMinute(minute),
            announcedBy: 'web:admin@example.com:app',
        });
        const tenantDownloadOf = (
            tenantId: string,
            subscriptionId: string,
            minute: number,
        ): NewTenantExportDownload => ({
            tenantId,
            subscriptionId,
            downloadedAt: endMinute(minute),
            downloadedBy: 'web:admin@example.com:app',
            downloadedByUserId: 'user-admin',
            size: 2048,
        });

        describe('the ends, announcements and downloads of one tenant', () => {
            test('are read across its subscriptions, the oldest first, and no other tenant’s', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                // Recorded out of their order, the later subscription id first,
                // so neither the order of writing nor the ids read them so.
                const later = await port.record(tenantEndOf('tenant-gone', 'sub-a', 9));
                const earlier = await port.record(tenantEndOf('tenant-gone', 'sub-b', 1));
                await port.record(tenantEndOf('tenant-stays', 'sub-c', 5));
                const laterAnnounced = await port.announce(
                    tenantAnnouncementOf('tenant-gone', 'sub-a', 8),
                );
                const earlierAnnounced = await port.announce(
                    tenantAnnouncementOf('tenant-gone', 'sub-b', 2),
                );
                await port.announce(tenantAnnouncementOf('tenant-stays', 'sub-c', 4));
                const third = await port.recordExportDownload(
                    tenantDownloadOf('tenant-gone', 'sub-a', 7),
                );
                const first = await port.recordExportDownload(
                    tenantDownloadOf('tenant-gone', 'sub-b', 3),
                );
                const second = await port.recordExportDownload(
                    tenantDownloadOf('tenant-gone', 'sub-b', 6),
                );
                await port.recordExportDownload(tenantDownloadOf('tenant-stays', 'sub-c', 4));

                assert.deepEqual(await port.listEndsOfTenant('tenant-gone'), [earlier, later]);
                assert.deepEqual(await port.listAnnouncedOfTenant('tenant-gone'), [
                    earlierAnnounced,
                    laterAnnounced,
                ]);
                assert.deepEqual(await port.listExportDownloadsOfTenant('tenant-gone'), [
                    first,
                    second,
                    third,
                ]);
                assert.deepEqual(
                    [
                        await port.listEndsOfTenant('tenant-nobody'),
                        await port.listAnnouncedOfTenant('tenant-nobody'),
                        await port.listExportDownloadsOfTenant('tenant-nobody'),
                    ],
                    [[], [], []],
                );
            });
        });

        // @requirement SC-CANC-027
        describe('the subscriptions a cancellation was declared for', () => {
            test('are read across tenants with both dates as stored, landed or not, and nothing else', async (t) => {
                const usage = harness.adapter.subscriptionUsage;
                if (!usage?.listCancelled) {
                    missing(t, 'cancelledSubscriptions');
                    return;
                }
                const { seed } = harness;
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'CANCELLED',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const landed = await seed.createSubscription({
                    tenantId: 'tenant-landed',
                    plan: 'CANCELLED',
                    planVersionId,
                    status: 'CANCELED',
                    canceledAt: new Date('2026-04-10T08:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-05-01T00:00:00.000Z'),
                });
                const ahead = await seed.createSubscription({
                    tenantId: 'tenant-ahead',
                    plan: 'CANCELLED',
                    planVersionId,
                    canceledAt: new Date('2026-04-10T08:00:00.000Z'),
                    canceledEffectiveAt: new Date('2099-01-01T00:00:00.000Z'),
                });
                // Written before the two columns separated: the first is the
                // effective date, the second is genuinely empty.
                const legacy = await seed.createSubscription({
                    tenantId: 'tenant-legacy',
                    plan: 'CANCELLED',
                    planVersionId,
                    canceledAt: new Date('2025-03-01T00:00:00.000Z'),
                });
                await seed.createSubscription({
                    tenantId: 'tenant-running',
                    plan: 'CANCELLED',
                    planVersionId,
                });

                const read = await usage.listCancelled();
                const byTenant = new Map(read.map((row) => [row.tenantId, row]));
                assert.deepEqual(
                    [...byTenant.keys()].sort(),
                    ['tenant-ahead', 'tenant-landed', 'tenant-legacy'],
                    'a subscription without a cancellation is left out',
                );
                assert.deepEqual(byTenant.get('tenant-landed'), {
                    tenantId: 'tenant-landed',
                    subscriptionId: landed.subscriptionId,
                    canceledAt: new Date('2026-04-10T08:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-05-01T00:00:00.000Z'),
                });
                assert.equal(byTenant.get('tenant-ahead')?.subscriptionId, ahead.subscriptionId);
                assert.deepEqual(byTenant.get('tenant-legacy'), {
                    tenantId: 'tenant-legacy',
                    subscriptionId: legacy.subscriptionId,
                    canceledAt: new Date('2025-03-01T00:00:00.000Z'),
                    canceledEffectiveAt: null,
                });
            });
        });

        // -------------------------------------------------------------
        // Subscriber notices — recorded once, claimed by one run at a time
        // -------------------------------------------------------------

        // @requirement SC-SUB-023 — Every notice to a subscriber is recorded: once, with when and to whom it went
        describe('the record of what a subscriber was told', () => {
            const RUN_AT = new Date('2026-10-15T09:00:00.123Z');
            const LATER = new Date('2026-10-15T09:20:00.456Z');
            const LEASE_START = new Date('2026-10-15T08:45:00.000Z');
            const NOTICE: SubscriptionNoticeKey = {
                tenantId: 'tenant-told',
                subscriptionId: 'sub-told',
                kind: 'version-offered',
                subject: 'pv-standard-2',
            };
            const CONTENT = { kind: 'version-offered', offer: { plan: 'STANDARD', version: 2 } };
            const DELIVERY = {
                recipients: ['admin@example.com', 'owner@example.com'],
                channel: 'email',
            };

            /** A scenario of the record, skipped where the harness declares it has none. */
            function scenario(
                name: string,
                body: (notices: SubscriptionNoticeRepository) => Promise<void>,
            ): void {
                test(name, async (t) => {
                    const notices = harness.adapter.subscriptionNotices;
                    if (!notices) {
                        missing(t, 'subscriptionNotices');
                        return;
                    }
                    await body(notices);
                });
            }

            scenario('the first run records the notice and holds it', async (notices) => {
                const claimed = await notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START);
                assert.ok(claimed?.id, 'the adapter assigns the id');
                assert.equal(claimed.tenantId, 'tenant-told');
                assert.equal(claimed.subscriptionId, 'sub-told');
                assert.equal(claimed.kind, 'version-offered');
                assert.equal(claimed.subject, 'pv-standard-2');
                assert.deepEqual(claimed.content, CONTENT);
                assert.equal(claimed.createdAt.toISOString(), RUN_AT.toISOString());
                assert.equal(claimed.claimedAt?.toISOString(), RUN_AT.toISOString());
                assert.equal(claimed.deliveredAt, null);
                assert.equal(claimed.delivery, null);
            });

            scenario(
                'a run finds a notice another run holds, and takes it on once that claim is stale',
                async (notices) => {
                    const first = await notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START);
                    assert.equal(
                        await notices.claim(NOTICE, CONTENT, LATER, LEASE_START),
                        null,
                        'held since after the lease started: not taken',
                    );
                    const staleBefore = new Date(RUN_AT.getTime() + 1);
                    const second = await notices.claim(
                        NOTICE,
                        { changed: true },
                        LATER,
                        staleBefore,
                    );
                    assert.equal(second?.id, first?.id, 'one notice, not a second');
                    assert.equal(second?.claimedAt?.toISOString(), LATER.toISOString());
                    assert.deepEqual(
                        second?.content,
                        { changed: true },
                        'the claim stores what is sent now',
                    );
                },
            );

            scenario(
                'of several runs claiming one notice at the same moment, exactly one holds it',
                async (notices) => {
                    const claims = await Promise.all(
                        Array.from({ length: 4 }, () =>
                            notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START),
                        ),
                    );
                    assert.equal(claims.filter((claim) => claim !== null).length, 1);
                    assert.equal((await notices.listForSubscription('sub-told')).length, 1);
                },
            );

            scenario(
                'a confirmed notice keeps to whom and how, and is never claimed again',
                async (notices) => {
                    const claimed = await notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START);
                    assert.ok(claimed?.claimedAt);
                    assert.equal(
                        await notices.confirm(claimed.id, claimed.claimedAt, DELIVERY, LATER),
                        true,
                    );
                    const [kept] = await notices.listForSubscription('sub-told');
                    assert.equal(kept?.deliveredAt?.toISOString(), LATER.toISOString());
                    assert.deepEqual(kept?.delivery, DELIVERY);
                    assert.deepEqual(
                        await notices.listDeliveredSubscriptionIds(
                            'version-offered',
                            'pv-standard-2',
                        ),
                        ['sub-told'],
                    );
                    const farFuture = new Date('2099-01-01T00:00:00.000Z');
                    assert.equal(await notices.claim(NOTICE, CONTENT, farFuture, farFuture), null);
                },
            );

            scenario('a notice told to nobody is kept as delivered to no one', async (notices) => {
                const claimed = await notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START);
                assert.ok(claimed?.claimedAt);
                const nobody = { recipients: [], channel: 'email' };
                assert.equal(
                    await notices.confirm(claimed.id, claimed.claimedAt, nobody, LATER),
                    true,
                );
                assert.deepEqual(
                    (await notices.listForSubscription('sub-told'))[0]?.delivery,
                    nobody,
                );
            });

            scenario(
                'a confirmation from a claim another run has since taken over is refused',
                async (notices) => {
                    const first = await notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START);
                    const second = await notices.claim(
                        NOTICE,
                        CONTENT,
                        LATER,
                        new Date(RUN_AT.getTime() + 1),
                    );
                    assert.ok(first?.claimedAt && second?.claimedAt);
                    assert.equal(
                        await notices.confirm(first.id, first.claimedAt, DELIVERY, LATER),
                        false,
                    );
                    assert.equal(
                        (await notices.listForSubscription('sub-told'))[0]?.deliveredAt,
                        null,
                    );
                    assert.equal(
                        await notices.confirm(second.id, second.claimedAt, DELIVERY, LATER),
                        true,
                    );
                },
            );

            scenario(
                'a released notice is taken on by the next run, and only its own claim releases it',
                async (notices) => {
                    const claimed = await notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START);
                    assert.ok(claimed?.claimedAt);
                    await notices.release(claimed.id, LATER);
                    assert.equal(
                        await notices.claim(NOTICE, CONTENT, LATER, LEASE_START),
                        null,
                        'another moment is not this claim: still held',
                    );
                    await notices.release(claimed.id, claimed.claimedAt);
                    const again = await notices.claim(NOTICE, CONTENT, LATER, LEASE_START);
                    assert.equal(again?.id, claimed.id);
                    assert.equal(again?.claimedAt?.toISOString(), LATER.toISOString());
                },
            );

            scenario(
                'notices are kept apart by subscription, kind and subject, the most recent first',
                async (notices) => {
                    const v2 = await notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START);
                    const v3 = await notices.claim(
                        { ...NOTICE, subject: 'pv-standard-3' },
                        CONTENT,
                        LATER,
                        LEASE_START,
                    );
                    const other = await notices.claim(
                        { ...NOTICE, tenantId: 'tenant-other', subscriptionId: 'sub-other' },
                        CONTENT,
                        RUN_AT,
                        LEASE_START,
                    );
                    assert.ok(v2?.claimedAt && v3?.claimedAt && other?.claimedAt);
                    await notices.confirm(other.id, other.claimedAt, DELIVERY, LATER);
                    assert.deepEqual(
                        (await notices.listForSubscription('sub-told')).map(
                            (notice) => notice.subject,
                        ),
                        ['pv-standard-3', 'pv-standard-2'],
                    );
                    assert.deepEqual(
                        await notices.listDeliveredSubscriptionIds(
                            'version-offered',
                            'pv-standard-2',
                        ),
                        ['sub-other'],
                        'only what was delivered, and only for that subject',
                    );
                },
            );

            scenario(
                'a notice recorded ahead of telling is unclaimed, and one recorded already is left as it was',
                async (notices) => {
                    const claimed = await notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START);
                    const written = await notices.record(
                        [
                            { ...NOTICE, content: { overwritten: true } },
                            { ...NOTICE, subscriptionId: 'sub-new', content: CONTENT },
                        ],
                        LATER,
                    );
                    const [kept] = await notices.listForSubscription('sub-told');
                    assert.deepEqual(kept?.content, CONTENT, 'not overwritten');
                    assert.equal(
                        kept?.claimedAt?.toISOString(),
                        claimed?.claimedAt?.toISOString(),
                        'and its claim not touched',
                    );
                    assert.equal(written, 1, 'only the notice it recorded now is counted');
                    assert.equal(await notices.record([], LATER), 0, 'nothing to record');
                    const [fresh] = await notices.listForSubscription('sub-new');
                    assert.equal(fresh?.createdAt.toISOString(), LATER.toISOString());
                    assert.equal(fresh?.claimedAt, null);
                    assert.equal(fresh?.deliveredAt, null);
                },
            );

            scenario(
                'a kind is read from an instant on, the most recent first',
                async (notices) => {
                    const EARLY = new Date('2026-10-01T00:00:00.000Z');
                    const retired = (subject: string): NoticeToRecord => ({
                        ...NOTICE,
                        kind: 'version-retired',
                        subject,
                        content: CONTENT,
                    });
                    await notices.record([retired('ret-1')], EARLY);
                    await notices.record([retired('ret-2')], RUN_AT);
                    await notices.record([{ ...NOTICE, subject: 'pv-x', content: CONTENT }], LATER);
                    assert.deepEqual(
                        (
                            await notices.listOfKindSince(
                                'version-retired',
                                new Date('2026-10-02T00:00:00.000Z'),
                            )
                        ).map((notice) => notice.subject),
                        ['ret-2'],
                    );
                    assert.deepEqual(
                        (await notices.listOfKindSince('version-retired', EARLY)).map(
                            (notice) => notice.subject,
                        ),
                        ['ret-2', 'ret-1'],
                        'from the instant itself on, the most recent first, and of that kind only',
                    );
                },
            );

            scenario(
                'the notices nobody delivers are listed, the oldest first, a held one once its claim is stale',
                async (notices) => {
                    const retired = (subject: string): NoticeToRecord => ({
                        ...NOTICE,
                        kind: 'version-retired',
                        subject,
                        content: CONTENT,
                    });
                    await notices.record([retired('a')], LEASE_START);
                    await notices.record([retired('b'), retired('c'), retired('d')], RUN_AT);
                    await notices.record(
                        [{ ...NOTICE, subject: 'offered', content: CONTENT }],
                        LEASE_START,
                    );
                    await notices.claim(retired('b'), CONTENT, LATER, LEASE_START);
                    await notices.claim(retired('c'), CONTENT, RUN_AT, LEASE_START);
                    const d = await notices.claim(retired('d'), CONTENT, RUN_AT, LEASE_START);
                    assert.ok(d?.claimedAt);
                    await notices.confirm(d.id, d.claimedAt, DELIVERY, LATER);
                    const staleBefore = new Date(RUN_AT.getTime() + 1);
                    assert.deepEqual(
                        (await notices.listUndelivered('version-retired', staleBefore)).map(
                            (notice) => notice.subject,
                        ),
                        ['a', 'c'],
                        'never claimed, and claimed before the lease started; not the fresh claim, ' +
                            'not the delivered one, not another kind',
                    );
                },
            );

            scenario(
                'a confirmed notice keeps how many it went to, and its recipients are not forgotten',
                async (notices) => {
                    const claimed = await notices.claim(NOTICE, CONTENT, RUN_AT, LEASE_START);
                    assert.ok(claimed?.claimedAt);
                    assert.equal(claimed.recipientCount, null, 'counted before it was sent');
                    await notices.confirm(claimed.id, claimed.claimedAt, DELIVERY, LATER);
                    const [kept] = await notices.listForSubscription('sub-told');
                    assert.deepEqual(
                        [kept?.recipientCount, kept?.recipientsForgottenAt],
                        [DELIVERY.recipients.length, null],
                    );
                },
            );
        });

        // -------------------------------------------------------------
        // The deletion of a tenant — one record per tenant, begun with
        // the reason that holds the tenant back, worked on by one run at
        // a time, and what each store counted recorded once
        // -------------------------------------------------------------

        const DELETION_STARTED = new Date('2027-02-01T03:15:00.123Z');
        const EXPORT_OFFERED_FROM = new Date('2027-01-01T00:05:00.456Z');
        const DELETION_RUN = 'job:platform:tenant-deletions';
        /** A moment `minutes` after the deletion began. */
        const deletionMinute = (minutes: number) =>
            new Date(DELETION_STARTED.getTime() + minutes * 60_000);
        const KEPT_RECEIPTS = {
            category: 'receipts',
            count: 12,
            labels: { en: 'Receipts', de: 'Belege' },
        };
        const KEPT_CONTRACTS = { category: 'contracts', count: 2, labels: { en: 'Contracts' } };

        /** The record port, a subscriber of its own, and a deletion to begin for it. */
        async function aDeletionStore(t: TestContext) {
            const deletions = harness.adapter.tenantDeletions;
            const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
            if (!deletions || !createSubscriber) {
                missing(t, 'tenantDeletions');
                return null;
            }
            const { subscriberId } = await createSubscriber({ legalName: 'Gelöscht GmbH' });
            // The stores are given out of their order, and the kept lines out of
            // their categories', so neither reads back in the order written.
            const deletionOf = (
                overrides: Partial<NewTenantDeletionRecord> = {},
            ): NewTenantDeletionRecord => ({
                tenantId: 'tenant-deleted',
                subscriberId,
                subscriptionId: 'sub-deleted',
                subscriptionEndId: 'end-deleted',
                deletesOn: '2027-01-31',
                exportOfferedFrom: EXPORT_OFFERED_FROM,
                exportBlockedBySuspension: true,
                keep: [KEPT_RECEIPTS, KEPT_CONTRACTS],
                startedAt: DELETION_STARTED,
                stores: [
                    { store: 'files', position: 1 },
                    { store: 'notes-data', position: 0 },
                ],
                ...overrides,
            });
            return { deletions, subscriberId, deletionOf, createSubscriber };
        }

        /** The record of `tenantId` as the port reads it now. */
        async function deletionOfTenant(deletions: TenantDeletionRecordPort, tenantId: string) {
            const [record] = await deletions.findForTenants([tenantId]);
            assert.ok(record, `no deletion of ${tenantId} is recorded`);
            return record;
        }

        // @requirement SC-PRIV-023
        describe('the deletion of a tenant', () => {
            test('begins once per tenant, and reads back unclaimed, nothing counted, its stores in their order', async (t) => {
                const store = await aDeletionStore(t);
                if (!store) return;
                const { deletions, subscriberId, deletionOf } = store;

                const begun = await deletions.begin(deletionOf());

                assert.ok(begun?.id, 'the adapter assigns the id');
                assert.deepEqual(begun, {
                    id: begun.id,
                    tenantId: 'tenant-deleted',
                    subscriberId,
                    subscriptionId: 'sub-deleted',
                    subscriptionEndId: 'end-deleted',
                    deletesOn: '2027-01-31',
                    exportOfferedFrom: EXPORT_OFFERED_FROM,
                    exportBlockedBySuspension: true,
                    keep: [KEPT_CONTRACTS, KEPT_RECEIPTS],
                    commercialBefore: null,
                    commercialAfter: null,
                    startedAt: DELETION_STARTED,
                    claimedAt: null,
                    attempts: 0,
                    lastFailure: null,
                    halt: null,
                    closedAt: null,
                    stores: [
                        {
                            store: 'notes-data',
                            position: 0,
                            countedAt: null,
                            counts: [],
                            erasedAt: null,
                        },
                        {
                            store: 'files',
                            position: 1,
                            countedAt: null,
                            counts: [],
                            erasedAt: null,
                        },
                    ],
                });
                assert.deepEqual(
                    await deletions.findForTenants(['tenant-deleted', 'tenant-nobody']),
                    [begun],
                );
                assert.deepEqual(await deletions.findForTenants([]), []);
                assert.equal(
                    await deletions.begin(
                        deletionOf({ subscriptionId: 'sub-later', startedAt: deletionMinute(30) }),
                    ),
                    null,
                    'a tenant was begun twice',
                );
                assert.deepEqual(await deletionOfTenant(deletions, 'tenant-deleted'), begun);
                const nothingKept = await deletions.begin(
                    deletionOf({ tenantId: 'tenant-deleted-too', keep: [] }),
                );
                assert.deepEqual(nothingKept?.keep, [], 'another tenant is another record');
            });

            test('of several runs beginning one tenant at once, exactly one writes', async (t) => {
                const store = await aDeletionStore(t);
                if (!store) return;
                const { deletions, deletionOf } = store;
                // Read at once first, so a store that opens its connections on
                // demand has one per racer and the beginnings below do race.
                await Promise.all(
                    [1, 2, 3].map(() => deletions.findForTenants(['tenant-deleted'])),
                );

                const begun = await Promise.all([1, 2, 3].map(() => deletions.begin(deletionOf())));

                assert.equal(begun.filter((record) => record !== null).length, 1);
                assert.equal((await deletions.findForTenants(['tenant-deleted'])).length, 1);
            });

            test('begins in the transaction that holds the tenant back for it, or not at all', async (t) => {
                const store = await aDeletionStore(t);
                if (!store) return;
                const holds = harness.adapter.tenantAccessHolds;
                if (!holds) {
                    missing(t, 'tenantAccessHolds');
                    return;
                }
                const { deletions, deletionOf } = store;
                const deleting = holdOf({
                    tenantId: 'tenant-deleted',
                    kind: 'deleting',
                    reference: 'sub-deleted',
                    note: null,
                    since: DELETION_STARTED,
                    recordedBy: DELETION_RUN,
                });

                await rolledBack(async (tx) => {
                    assert.ok(await deletions.begin(deletionOf(), tx));
                    assert.ok(await holds.record(deleting, tx));
                });

                assert.deepEqual(await deletions.findForTenants(['tenant-deleted']), []);
                assert.deepEqual(await holds.listAllOf('tenant-deleted'), []);
                const both = await harness.adapter.transactionRunner.run(async (tx) => ({
                    record: await deletions.begin(deletionOf(), tx),
                    hold: await holds.record(deleting, tx),
                }));
                assert.ok(both.record && both.hold);
                assert.deepEqual(await deletions.findForTenants(['tenant-deleted']), [both.record]);
                assert.deepEqual(await holds.listOpen('tenant-deleted'), [both.hold]);
            });

            test('is claimed where no run holds it or the claim went stale, and renewed only by its holder', async (t) => {
                const store = await aDeletionStore(t);
                if (!store) return;
                const { deletions, deletionOf } = store;
                const begun = await deletions.begin(deletionOf());
                assert.ok(begun);
                const at = deletionMinute;

                const first = await deletions.claim(begun.id, at(1), at(0));
                assert.deepEqual(first, { ...begun, claimedAt: at(1) });
                assert.equal(
                    await deletions.claim(begun.id, at(2), at(1)),
                    null,
                    'a claim taken as the lease starts is fresh',
                );
                const second = await deletions.claim(
                    begun.id,
                    at(20),
                    new Date(at(1).getTime() + 1),
                );
                assert.equal(second?.claimedAt?.toISOString(), at(20).toISOString());
                assert.equal(
                    await deletions.renew(begun.id, at(1), at(21)),
                    false,
                    'the run whose claim was taken over renewed it',
                );
                assert.equal(await deletions.renew(begun.id, at(20), at(21)), true);
                await deletions.release(begun.id, at(20));
                assert.equal(
                    await deletions.claim(begun.id, at(22), at(21)),
                    null,
                    'a release under a claim no longer held let the record go',
                );
                await deletions.release(begun.id, at(21));
                assert.equal(
                    (await deletions.claim(begun.id, at(23), at(0)))?.claimedAt?.toISOString(),
                    at(23).toISOString(),
                    'a released record is free for the next run',
                );
                assert.equal(await deletions.close(begun.id, at(24)), true);
                assert.equal(
                    await deletions.claim(begun.id, at(99), at(99)),
                    null,
                    'a closed record was claimed',
                );
                assert.equal(await deletions.claim('no-such-deletion', at(1), at(0)), null);
            });

            test('of several runs claiming one record at once, exactly one holds it', async (t) => {
                const store = await aDeletionStore(t);
                if (!store) return;
                const { deletions, deletionOf } = store;
                const begun = await deletions.begin(deletionOf());
                assert.ok(begun);
                await Promise.all(
                    [1, 2, 3, 4].map(() => deletions.findForTenants(['tenant-deleted'])),
                );

                const claims = await Promise.all(
                    [1, 2, 3, 4].map(() =>
                        deletions.claim(begun.id, deletionMinute(1), deletionMinute(0)),
                    ),
                );

                assert.equal(claims.filter((claim) => claim !== null).length, 1);
            });

            test('keeps what each store counted and when it confirmed, the first time standing', async (t) => {
                const store = await aDeletionStore(t);
                if (!store) return;
                const { deletions, deletionOf } = store;
                const begun = await deletions.begin(deletionOf());
                assert.ok(begun);
                const at = deletionMinute;

                await deletions.recordCounts(
                    begun.id,
                    'notes-data',
                    [
                        { category: 'notes', count: 3 },
                        { category: 'note-links', count: 0 },
                    ],
                    at(1),
                );
                await deletions.recordCounts(
                    begun.id,
                    'files',
                    [{ category: 'notes', count: 4 }],
                    at(2),
                );
                await deletions.recordErased(begun.id, 'notes-data', at(3));
                // A store counted again after it erased counts nothing, and a
                // call whose answer was lost confirms again.
                await deletions.recordCounts(
                    begun.id,
                    'notes-data',
                    [{ category: 'notes', count: 0 }],
                    at(5),
                );
                await deletions.recordErased(begun.id, 'notes-data', at(6));

                const read = await deletionOfTenant(deletions, 'tenant-deleted');
                assert.deepEqual(read.stores, [
                    {
                        store: 'notes-data',
                        position: 0,
                        countedAt: at(1),
                        // By character: a collation that skips the hyphen
                        // would put `notes` first.
                        counts: [
                            { category: 'note-links', count: 0 },
                            { category: 'notes', count: 3 },
                        ],
                        erasedAt: at(3),
                    },
                    {
                        store: 'files',
                        position: 1,
                        countedAt: at(2),
                        counts: [{ category: 'notes', count: 4 }],
                        erasedAt: null,
                    },
                ]);
                assert.deepEqual(read.keep, begun.keep, 'a count moved what the tenant keeps');
            });

            test('keeps a store that counted nothing as counted', async (t) => {
                const store = await aDeletionStore(t);
                if (!store) return;
                const { deletions, deletionOf } = store;
                const begun = await deletions.begin(deletionOf());
                assert.ok(begun);

                await deletions.recordCounts(begun.id, 'files', [], deletionMinute(1));

                const [, files] = (await deletionOfTenant(deletions, 'tenant-deleted')).stores;
                assert.deepEqual(files, {
                    store: 'files',
                    position: 1,
                    countedAt: deletionMinute(1),
                    counts: [],
                    erasedAt: null,
                });
            });

            test('keeps the commercial record before and after, the last failure, and its close once', async (t) => {
                const store = await aDeletionStore(t);
                if (!store) return;
                const { deletions, deletionOf } = store;
                const begun = await deletions.begin(deletionOf());
                assert.ok(begun);
                const at = deletionMinute;
                const before = {
                    subscriber: 1,
                    contracts: 2,
                    charges: 3,
                    invoices: 1,
                    payments: 1,
                    credits: 1,
                };
                const timedOut = {
                    step: 'erase',
                    store: 'files',
                    code: 'ETIMEDOUT',
                    at: at(4),
                } as const;
                const lost = {
                    step: 'guard',
                    store: 'files',
                    code: 'commercial-record-lost',
                    at: at(5),
                } as const;

                await deletions.recordCommercial(begun.id, 'before', before);
                await deletions.recordFailure(begun.id, timedOut, null);
                const once = await deletionOfTenant(deletions, 'tenant-deleted');
                assert.deepEqual(
                    [
                        once.commercialBefore,
                        once.commercialAfter,
                        once.attempts,
                        once.lastFailure,
                        once.halt,
                    ],
                    [before, null, 1, timedOut, null],
                );
                await deletions.recordCommercial(begun.id, 'after', { ...before, invoices: 0 });
                await deletions.recordFailure(begun.id, lost, 'commercial-record-lost');
                const twice = await deletionOfTenant(deletions, 'tenant-deleted');
                assert.deepEqual(
                    [twice.commercialAfter, twice.attempts, twice.lastFailure, twice.halt],
                    [{ ...before, invoices: 0 }, 2, lost, 'commercial-record-lost'],
                );
                const atTheClose = {
                    step: 'close',
                    store: null,
                    code: 'Error',
                    at: at(6),
                } as const;
                await deletions.recordFailure(begun.id, atTheClose, null);
                assert.deepEqual(
                    (await deletionOfTenant(deletions, 'tenant-deleted')).lastFailure,
                    atTheClose,
                );

                await rolledBack((tx) => deletions.close(begun.id, at(7), tx));
                assert.equal((await deletionOfTenant(deletions, 'tenant-deleted')).closedAt, null);
                assert.equal(await deletions.close(begun.id, at(8)), true);
                assert.equal(await deletions.close(begun.id, at(9)), false);
                assert.deepEqual(
                    (await deletionOfTenant(deletions, 'tenant-deleted')).closedAt,
                    at(8),
                );
            });

            test('reads the records of a subscriber, the most recently begun first', async (t) => {
                const store = await aDeletionStore(t);
                if (!store) return;
                const { deletions, subscriberId, deletionOf, createSubscriber } = store;
                const { subscriberId: otherSubscriberId } = await createSubscriber({
                    legalName: 'Andere GmbH',
                });
                await deletions.begin(deletionOf({ tenantId: 'tenant-first' }));
                await deletions.begin(
                    deletionOf({ tenantId: 'tenant-second', startedAt: deletionMinute(10) }),
                );
                await deletions.begin(
                    deletionOf({ tenantId: 'tenant-elsewhere', subscriberId: otherSubscriberId }),
                );

                assert.deepEqual(
                    (await deletions.findForSubscriber(subscriberId)).map(
                        (record) => record.tenantId,
                    ),
                    ['tenant-second', 'tenant-first'],
                );
                assert.deepEqual(await deletions.findForSubscriber('no-such-subscriber'), []);
            });

            test('counts the commercial record of one subscriber, and of no other', async (t) => {
                const deletions = harness.adapter.tenantDeletions;
                if (!deletions || !CONTRACT_GAPS.tenantDeletions.present(harness)) {
                    missing(t, 'tenantDeletions');
                    return;
                }
                // A contract with a charge, an invoice, its payment and the
                // credit the payment left beyond it; a second contract with two
                // charges; and another subscriber with the same.
                const paid = await paidOnce(t, 'tenant-commercial', 20);
                if (!paid) return;
                const second = await anAccount(t, 'tenant-commercial-second', {
                    subscriberId: paid.subscriberId,
                });
                if (!second) return;
                await second.ledger.recordCharges([
                    second.charge(monthly(2)),
                    second.charge(monthly(3)),
                ]);
                assert.ok(await paidOnce(t, 'tenant-commercial-other', 20, 'pi_other'));

                assert.deepEqual(await deletions.countCommercialRecord(paid.subscriberId), {
                    subscriber: 1,
                    contracts: 2,
                    charges: 3,
                    invoices: 1,
                    payments: 1,
                    credits: 1,
                });
                assert.deepEqual(await deletions.countCommercialRecord('no-such-subscriber'), {
                    subscriber: 0,
                    contracts: 0,
                    charges: 0,
                    invoices: 0,
                    payments: 0,
                    credits: 0,
                });
            });
        });

        // -------------------------------------------------------------
        // Who acted, once the tenant is gone — what a deletion leaves of a
        // tenant's reasons, ends and notices names roles and numbers, not
        // persons, and nothing of another tenant changes
        // -------------------------------------------------------------

        // @requirement SC-PRIV-023
        describe('who acted, once the tenant is gone', () => {
            test('the reasons of a tenant take the roles given, and nothing else of them changes', async (t) => {
                const port = harness.adapter.tenantAccessHolds;
                if (!port) {
                    missing(t, 'tenantAccessHolds');
                    return;
                }
                const suspension = await port.record(holdOf());
                assert.ok(suspension);
                await port.lift(suspension.id, LIFTED_AT, HOLDING_OPERATOR);
                // A minute later, so the two read back in one order whatever ids
                // the adapter assigns.
                const ended = await port.record(
                    holdOf({
                        kind: 'ended',
                        reference: 'sub-1',
                        note: null,
                        recordedBy: DELETION_RUN,
                        since: new Date(HELD_SINCE.getTime() + 60_000),
                    }),
                );
                const other = await port.record(holdOf({ tenantId: 'tenant-other' }));
                assert.ok(ended && other);
                const before = await port.listAllOf('tenant-held');
                const roles = [
                    { id: suspension.id, recordedBy: 'operator', liftedBy: 'operator' },
                    { id: ended.id, recordedBy: 'run', liftedBy: null },
                ];

                await rolledBack((tx) => port.replaceActors(roles, tx));
                assert.deepEqual(await port.listAllOf('tenant-held'), before);
                await port.replaceActors(roles);
                await port.replaceActors([]);

                assert.deepEqual(await port.listAllOf('tenant-held'), [
                    { ...before[0], recordedBy: 'operator', liftedBy: 'operator' },
                    { ...before[1], recordedBy: 'run', liftedBy: null },
                ]);
                assert.deepEqual(await port.listAllOf('tenant-other'), [other]);
            });

            test('the reasons of a tenant forget their notes, lifted ones too, and nothing else of them changes', async (t) => {
                const port = harness.adapter.tenantAccessHolds;
                if (!port) {
                    missing(t, 'tenantAccessHolds');
                    return;
                }
                const suspension = await port.record(
                    holdOf({ note: 'Suspended until Mr Müller calls back' }),
                );
                assert.ok(suspension);
                await port.lift(suspension.id, LIFTED_AT, HOLDING_OPERATOR);
                const open = await port.record(
                    holdOf({ since: new Date(HELD_SINCE.getTime() + 60_000) }),
                );
                const ended = await port.record(
                    holdOf({
                        kind: 'ended',
                        reference: 'sub-1',
                        note: null,
                        recordedBy: DELETION_RUN,
                        since: new Date(HELD_SINCE.getTime() + 120_000),
                    }),
                );
                const other = await port.record(holdOf({ tenantId: 'tenant-other' }));
                assert.ok(open && ended && other);
                const before = await port.listAllOf('tenant-held');

                await rolledBack((tx) => port.forgetNotes('tenant-held', tx));
                assert.deepEqual(await port.listAllOf('tenant-held'), before);
                await port.forgetNotes('tenant-held');
                await port.forgetNotes('tenant-held');

                assert.deepEqual(
                    await port.listAllOf('tenant-held'),
                    before.map((hold) => ({ ...hold, note: null })),
                );
                assert.deepEqual(await port.listAllOf('tenant-other'), [other]);
            });

            test('the ends, announcements and downloads of a tenant take the roles given, and nothing else changes', async (t) => {
                const port = harness.adapter.subscriptionEnds;
                if (!port) {
                    missing(t, 'subscriptionEnds');
                    return;
                }
                const end = await port.record(tenantEndOf('tenant-gone', 'sub-a', 1));
                const announced = await port.announce(
                    tenantAnnouncementOf('tenant-gone', 'sub-a', 2),
                );
                const taken = await port.recordExportDownload(
                    tenantDownloadOf('tenant-gone', 'sub-a', 3),
                );
                const takenAgain = await port.recordExportDownload(
                    tenantDownloadOf('tenant-gone', 'sub-a', 4),
                );
                assert.ok(end && announced);
                const others = {
                    end: await port.record(tenantEndOf('tenant-stays', 'sub-b', 1)),
                    announced: await port.announce(
                        tenantAnnouncementOf('tenant-stays', 'sub-b', 2),
                    ),
                    taken: await port.recordExportDownload(
                        tenantDownloadOf('tenant-stays', 'sub-b', 3),
                    ),
                };
                const roles = {
                    ends: [{ id: end.id, recordedBy: 'tenant-admin' }],
                    announcements: [{ id: announced.id, announcedBy: 'tenant-admin' }],
                    downloads: [
                        {
                            id: taken.id,
                            downloadedBy: 'tenant-admin',
                            downloadedByUserId: 'tenant-admin',
                        },
                    ],
                };

                await rolledBack((tx) => port.replaceActors(roles, tx));
                assert.deepEqual(await port.listEndsOfTenant('tenant-gone'), [end]);
                await port.replaceActors(roles);

                assert.deepEqual(
                    {
                        ends: await port.listEndsOfTenant('tenant-gone'),
                        announced: await port.listAnnouncedOfTenant('tenant-gone'),
                        taken: await port.listExportDownloadsOfTenant('tenant-gone'),
                    },
                    {
                        ends: [{ ...end, recordedBy: 'tenant-admin' }],
                        announced: [{ ...announced, announcedBy: 'tenant-admin' }],
                        taken: [
                            {
                                ...taken,
                                downloadedBy: 'tenant-admin',
                                downloadedByUserId: 'tenant-admin',
                            },
                            takenAgain,
                        ],
                    },
                );
                assert.deepEqual(
                    {
                        end: await port.listEndsOfTenant('tenant-stays'),
                        announced: await port.listAnnouncedOfTenant('tenant-stays'),
                        taken: await port.listExportDownloadsOfTenant('tenant-stays'),
                    },
                    { end: [others.end], announced: [others.announced], taken: [others.taken] },
                );
            });

            const FORGOTTEN_AT = new Date('2027-02-01T03:20:00.123Z');
            const NOTICE_RUN = new Date('2027-01-05T09:00:00.000Z');
            const noticeOf = (tenantId: string, subscriptionId: string): SubscriptionNoticeKey => ({
                tenantId,
                subscriptionId,
                kind: 'version-offered',
                subject: 'pv-standard-2',
            });
            /** A notice of `key`, sent to `recipients` where they are given, or held and not sent. */
            async function told(
                notices: SubscriptionNoticeRepository,
                key: SubscriptionNoticeKey,
                recipients?: string[],
            ) {
                const claimed = await notices.claim(
                    key,
                    { kind: key.kind },
                    NOTICE_RUN,
                    NOTICE_RUN,
                );
                assert.ok(claimed?.claimedAt, 'a notice was not claimed');
                if (recipients) {
                    const delivery = { recipients, channel: 'email' };
                    assert.ok(
                        await notices.confirm(claimed.id, claimed.claimedAt, delivery, NOTICE_RUN),
                    );
                }
                return claimed.id;
            }
            /** What a notice of `subscriptionId` says of whom it went to. */
            async function toWhom(notices: SubscriptionNoticeRepository, subscriptionId: string) {
                const [notice] = await notices.listForSubscription(subscriptionId);
                assert.ok(notice, `no notice of ${subscriptionId}`);
                return {
                    recipients: notice.delivery?.recipients ?? null,
                    recipientCount: notice.recipientCount,
                    recipientsForgottenAt: notice.recipientsForgottenAt,
                };
            }

            test('the notices of a tenant forget whom they went to and keep how many, once', async (t) => {
                const notices = harness.adapter.subscriptionNotices;
                if (!notices) {
                    missing(t, 'subscriptionNotices');
                    return;
                }
                await told(notices, noticeOf('tenant-gone', 'sub-a'), [
                    'a@example.com',
                    'b@example.com',
                ]);
                await told(notices, noticeOf('tenant-gone', 'sub-b'), ['a@example.com']);
                await told(notices, noticeOf('tenant-gone', 'sub-c'));
                await told(notices, noticeOf('tenant-stays', 'sub-d'), ['c@example.com']);

                await rolledBack((tx) => notices.forgetRecipients('tenant-gone', FORGOTTEN_AT, tx));
                assert.deepEqual((await toWhom(notices, 'sub-a')).recipientsForgottenAt, null);
                const changed = await notices.forgetRecipients('tenant-gone', FORGOTTEN_AT);

                assert.equal(changed, 3);
                assert.deepEqual(
                    [
                        await toWhom(notices, 'sub-a'),
                        await toWhom(notices, 'sub-b'),
                        await toWhom(notices, 'sub-c'),
                        await toWhom(notices, 'sub-d'),
                    ],
                    [
                        { recipients: [], recipientCount: 2, recipientsForgottenAt: FORGOTTEN_AT },
                        { recipients: [], recipientCount: 1, recipientsForgottenAt: FORGOTTEN_AT },
                        {
                            recipients: null,
                            recipientCount: null,
                            recipientsForgottenAt: FORGOTTEN_AT,
                        },
                        {
                            recipients: ['c@example.com'],
                            recipientCount: 1,
                            recipientsForgottenAt: null,
                        },
                    ],
                );
                assert.equal(
                    await notices.forgetRecipients(
                        'tenant-gone',
                        new Date(FORGOTTEN_AT.getTime() + 1),
                    ),
                    0,
                );
                assert.deepEqual(await toWhom(notices, 'sub-a'), {
                    recipients: [],
                    recipientCount: 2,
                    recipientsForgottenAt: FORGOTTEN_AT,
                });
            });

            test('a notice delivered before its count was kept is counted as its recipients are forgotten', async (t) => {
                const notices = harness.adapter.subscriptionNotices;
                if (!notices) {
                    missing(t, 'subscriptionNotices');
                    return;
                }
                const uncount = harness.seed.markNoticeDeliveredBeforeItsCount?.bind(harness.seed);
                if (!uncount) {
                    missing(t, 'uncountedNoticeSeed');
                    return;
                }
                const id = await told(notices, noticeOf('tenant-gone', 'sub-a'), [
                    'a@example.com',
                    'b@example.com',
                    'c@example.com',
                ]);
                await uncount(id);
                assert.equal((await toWhom(notices, 'sub-a')).recipientCount, null);

                assert.equal(await notices.forgetRecipients('tenant-gone', FORGOTTEN_AT), 1);

                assert.deepEqual(await toWhom(notices, 'sub-a'), {
                    recipients: [],
                    recipientCount: 3,
                    recipientsForgottenAt: FORGOTTEN_AT,
                });
            });

            // A reminder run may hold a notice while the deletion forgets the
            // tenant's recipients, and confirm it afterwards: the notice says how
            // many it went to, and still not to whom.
            test('a notice confirmed after its recipients were forgotten keeps how many, not whom', async (t) => {
                const notices = harness.adapter.subscriptionNotices;
                if (!notices) {
                    missing(t, 'subscriptionNotices');
                    return;
                }
                const claimed = await notices.claim(
                    noticeOf('tenant-gone', 'sub-a'),
                    { kind: 'version-offered' },
                    NOTICE_RUN,
                    NOTICE_RUN,
                );
                assert.ok(claimed?.claimedAt, 'a notice was not claimed');
                assert.equal(await notices.forgetRecipients('tenant-gone', FORGOTTEN_AT), 1);

                const delivery = {
                    recipients: ['a@example.com', 'b@example.com'],
                    channel: 'email',
                };
                assert.equal(
                    await notices.confirm(claimed.id, claimed.claimedAt, delivery, FORGOTTEN_AT),
                    true,
                );

                assert.deepEqual(await toWhom(notices, 'sub-a'), {
                    recipients: [],
                    recipientCount: 2,
                    recipientsForgottenAt: FORGOTTEN_AT,
                });
            });
        });

        // -------------------------------------------------------------
        // Retirement announcements — written with the notices they make
        // -------------------------------------------------------------

        describe('a retirement announcement', () => {
            const ANNOUNCED_AT = new Date('2026-03-15T10:30:00.250Z');
            const ANNOUNCEMENT: NewVersionRetirement = {
                retired: { planVersionId: 'pv-basic-1', planKey: 'BASIC', version: 1 },
                replacement: { planVersionId: 'pv-standard-3', planKey: 'STANDARD', version: 3 },
                announcedAt: ANNOUNCED_AT,
                announcedBy: 'super-admin:ops@example.com',
            };
            const noticeOf = (retirementId: string): NoticeToRecord => ({
                tenantId: 'tenant-retired',
                subscriptionId: 'sub-retired',
                kind: 'version-retired',
                subject: retirementId,
                content: { retirementId },
            });

            /** A scenario of the announcement, skipped where the harness declares it has none. */
            function scenario(
                name: string,
                body: (
                    retirements: VersionRetirementRepository,
                    notices: SubscriptionNoticeRepository,
                ) => Promise<void>,
            ): void {
                test(name, async (t) => {
                    const retirements = harness.adapter.versionRetirements;
                    if (!retirements) {
                        missing(t, 'versionRetirements');
                        return;
                    }
                    const notices = harness.adapter.subscriptionNotices;
                    if (!notices) {
                        missing(t, 'subscriptionNotices');
                        return;
                    }
                    await body(retirements, notices);
                });
            }

            scenario('is kept with both versions, when and by whom', async (retirements) => {
                const created = await retirements.create(ANNOUNCEMENT);
                assert.ok(created.id, 'the adapter assigns the id');
                assert.deepEqual(created.retired, ANNOUNCEMENT.retired);
                assert.deepEqual(created.replacement, ANNOUNCEMENT.replacement);
                assert.equal(created.announcedAt.toISOString(), ANNOUNCED_AT.toISOString());
                assert.equal(created.announcedBy, ANNOUNCEMENT.announcedBy);
                assert.deepEqual(await retirements.findById(created.id), created);
                assert.equal(await retirements.findById('no-such-retirement'), null);
            });

            scenario('is listed with the most recent first', async (retirements) => {
                const first = await retirements.create(ANNOUNCEMENT);
                const second = await retirements.create({
                    ...ANNOUNCEMENT,
                    announcedAt: new Date('2026-04-01T00:00:00.000Z'),
                });
                assert.deepEqual(
                    (await retirements.list()).map((retirement) => retirement.id),
                    [second.id, first.id],
                );
            });

            scenario(
                'is written with its notices in one transaction, or not at all',
                async (retirements, notices) => {
                    await assert.rejects(
                        harness.adapter.transactionRunner.run(async (tx) => {
                            const retirement = await retirements.create(ANNOUNCEMENT, tx);
                            await notices.record([noticeOf(retirement.id)], ANNOUNCED_AT, tx);
                            throw new Error('rolled back');
                        }),
                        /rolled back/,
                    );
                    assert.deepEqual(await retirements.list(), [], 'no announcement');
                    assert.deepEqual(
                        await notices.listForSubscription('sub-retired'),
                        [],
                        'and no notice',
                    );

                    const kept = await harness.adapter.transactionRunner.run(async (tx) => {
                        const retirement = await retirements.create(ANNOUNCEMENT, tx);
                        await notices.record([noticeOf(retirement.id)], ANNOUNCED_AT, tx);
                        return retirement;
                    });
                    const [notice] = await notices.listForSubscription('sub-retired');
                    assert.equal(notice?.subject, kept.id);
                    assert.equal(notice?.kind, 'version-retired');
                    assert.equal(notice?.claimedAt, null, 'recorded, not yet told');
                },
            );
        });

        describe('the subscriptions on one version', () => {
            test('are listed in every tenant, whatever their status, and none of another version', async (t) => {
                const usage = harness.adapter.subscriptionUsage;
                if (!usage?.listBoundToVersion) {
                    missing(t, 'boundSubscriptions');
                    return;
                }
                const { seed } = harness;
                const v1 = await seed.createPlanVersion({
                    planKey: 'RETIRE',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                    superseded: true,
                });
                const v2 = await seed.createPlanVersion({
                    planKey: 'RETIRE',
                    version: 2,
                    quotas: {},
                    features: [],
                    published: true,
                });
                // A has taken version 2 for the end of its term: still on 1,
                // and the version it moves to read with it.
                const a = await seed.createSubscription({
                    tenantId: 'tenant-a',
                    plan: 'RETIRE',
                    planVersionId: v1.planVersionId,
                    pendingChangeVersionId: v2.planVersionId,
                });
                const b = await seed.createSubscription({
                    tenantId: 'tenant-b',
                    plan: 'RETIRE',
                    planVersionId: v1.planVersionId,
                    status: 'CANCELED',
                });
                await seed.createSubscription({
                    tenantId: 'tenant-c',
                    plan: 'RETIRE',
                    planVersionId: v2.planVersionId,
                });
                const bound = await usage.listBoundToVersion(v1.planVersionId);
                assert.deepEqual(
                    bound.map((row) => `${row.tenantId}/${row.subscription.id}`).sort(),
                    [`tenant-a/${a.subscriptionId}`, `tenant-b/${b.subscriptionId}`].sort(),
                );
                assert.ok(
                    bound.every((row) => row.subscription.planVersion.id === v1.planVersionId),
                    'each read with the version it is on',
                );
                const pending = Object.fromEntries(
                    bound.map((row) => [
                        row.subscription.id,
                        row.subscription.pendingChangeVersionId ?? null,
                    ]),
                );
                assert.deepEqual(
                    pending,
                    { [a.subscriptionId]: v2.planVersionId, [b.subscriptionId]: null },
                    'and the version a scheduled change binds',
                );
                assert.deepEqual(await usage.listBoundToVersion('no-such-version'), []);
            });
        });

        describe('an add-on retirement announcement', () => {
            const ANNOUNCED_AT = new Date('2026-03-15T10:30:00.250Z');
            const ANNOUNCEMENT: NewBundleVersionRetirement = {
                retired: { bundleVersionId: 'bv-reports-1', bundleKey: 'REPORTS', version: 1 },
                replacement: { bundleVersionId: 'bv-reports-2', bundleKey: 'REPORTS', version: 2 },
                announcedAt: ANNOUNCED_AT,
                announcedBy: 'super-admin:ops@example.com',
            };
            const noticeOf = (retirementId: string): NoticeToRecord => ({
                tenantId: 'tenant-add-on-retired',
                subscriptionId: 'sub-add-on-retired',
                kind: 'bundle-version-retired',
                subject: 'bv-reports-1',
                content: { retirementId },
            });

            /** A scenario of the announcement, skipped where the harness declares it has none. */
            function scenario(
                name: string,
                body: (
                    retirements: BundleVersionRetirementRepository,
                    notices: SubscriptionNoticeRepository,
                ) => Promise<void>,
            ): void {
                test(name, async (t) => {
                    const retirements = harness.adapter.bundleVersionRetirements;
                    if (!retirements) {
                        missing(t, 'bundleVersionRetirements');
                        return;
                    }
                    const notices = harness.adapter.subscriptionNotices;
                    if (!notices) {
                        missing(t, 'subscriptionNotices');
                        return;
                    }
                    await body(retirements, notices);
                });
            }

            scenario('is kept with both versions, when and by whom', async (retirements) => {
                const created = await retirements.create(ANNOUNCEMENT);
                assert.ok(created.id, 'the adapter assigns the id');
                assert.deepEqual(created.retired, ANNOUNCEMENT.retired);
                assert.deepEqual(created.replacement, ANNOUNCEMENT.replacement);
                assert.equal(created.announcedAt.toISOString(), ANNOUNCED_AT.toISOString());
                assert.equal(created.announcedBy, ANNOUNCEMENT.announcedBy);
                assert.deepEqual(await retirements.findById(created.id), created);
                assert.equal(await retirements.findById('no-such-retirement'), null);
            });

            scenario('is listed with the most recent first', async (retirements) => {
                const first = await retirements.create(ANNOUNCEMENT);
                const second = await retirements.create({
                    ...ANNOUNCEMENT,
                    announcedAt: new Date('2026-04-01T00:00:00.000Z'),
                });
                assert.deepEqual(
                    (await retirements.list()).map((retirement) => retirement.id),
                    [second.id, first.id],
                );
            });

            scenario(
                'is written with its notices in one transaction, or not at all',
                async (retirements, notices) => {
                    await assert.rejects(
                        harness.adapter.transactionRunner.run(async (tx) => {
                            const retirement = await retirements.create(ANNOUNCEMENT, tx);
                            await notices.record([noticeOf(retirement.id)], ANNOUNCED_AT, tx);
                            throw new Error('rolled back');
                        }),
                        /rolled back/,
                    );
                    assert.deepEqual(await retirements.list(), [], 'no announcement');
                    assert.deepEqual(
                        await notices.listForSubscription('sub-add-on-retired'),
                        [],
                        'and no notice',
                    );

                    const kept = await harness.adapter.transactionRunner.run(async (tx) => {
                        const retirement = await retirements.create(ANNOUNCEMENT, tx);
                        await notices.record([noticeOf(retirement.id)], ANNOUNCED_AT, tx);
                        return retirement;
                    });
                    const [notice] = await notices.listForSubscription('sub-add-on-retired');
                    assert.equal(notice?.kind, 'bundle-version-retired');
                    assert.deepEqual(notice?.content, { retirementId: kept.id });
                    assert.equal(notice?.claimedAt, null, 'recorded, not yet told');
                },
            );
        });

        describe('a feature withdrawal', () => {
            const ANNOUNCED_AT = new Date('2026-05-04T08:15:00.125Z');
            const WITHDRAWAL: NewFeatureWithdrawal = {
                featureKey: 'BANK_SYNC',
                reason: 'The bank interface the feature depends on has been switched off.',
                effectiveFrom: new Date('2026-05-10T00:00:00.000Z'),
                reductions: [
                    { kind: 'plan', key: 'PRO', billingCycle: 'MONTHLY', amountNet: 4.5 },
                    { kind: 'bundle', key: 'SYNC_PLUS', billingCycle: 'YEARLY', amountNet: 30 },
                ],
                announcedAt: ANNOUNCED_AT,
                announcedBy: 'super-admin:ops@example.com',
            };
            const LIFT = {
                liftedFrom: new Date('2026-06-01T00:00:00.000Z'),
                liftedAt: new Date('2026-05-28T09:00:00.500Z'),
                liftedBy: 'super-admin:ops@example.com',
            };
            const noticeOf = (withdrawalId: string): NoticeToRecord => ({
                tenantId: 'tenant-withdrawn',
                subscriptionId: 'sub-withdrawn',
                kind: 'feature-withdrawn',
                subject: withdrawalId,
                content: { withdrawalId },
            });

            /** A scenario of the withdrawal, skipped where the harness declares it has none. */
            function scenario(
                name: string,
                body: (
                    withdrawals: FeatureWithdrawalRepository,
                    notices: SubscriptionNoticeRepository,
                ) => Promise<void>,
            ): void {
                test(name, async (t) => {
                    const withdrawals = harness.adapter.featureWithdrawals;
                    if (!withdrawals) {
                        missing(t, 'featureWithdrawals');
                        return;
                    }
                    const notices = harness.adapter.subscriptionNotices;
                    if (!notices) {
                        missing(t, 'subscriptionNotices');
                        return;
                    }
                    await body(withdrawals, notices);
                });
            }

            /** Created, which a scenario that withdraws a feature nobody has withdrawn expects. */
            async function created(
                withdrawals: FeatureWithdrawalRepository,
                data: NewFeatureWithdrawal = WITHDRAWAL,
                tx?: TransactionContext,
            ) {
                const withdrawal = await withdrawals.create(data, tx);
                assert.ok(withdrawal, `${data.featureKey} is not withdrawn yet, so it is created`);
                return withdrawal;
            }

            scenario('is kept with its reductions, when and by whom', async (withdrawals) => {
                const withdrawal = await created(withdrawals);
                assert.ok(withdrawal.id, 'the adapter assigns the id');
                assert.equal(withdrawal.featureKey, WITHDRAWAL.featureKey);
                assert.equal(withdrawal.reason, WITHDRAWAL.reason);
                assert.equal(
                    withdrawal.effectiveFrom.toISOString(),
                    WITHDRAWAL.effectiveFrom.toISOString(),
                );
                assert.deepEqual(withdrawal.reductions, WITHDRAWAL.reductions);
                assert.equal(withdrawal.announcedAt.toISOString(), ANNOUNCED_AT.toISOString());
                assert.equal(withdrawal.announcedBy, WITHDRAWAL.announcedBy);
                assert.equal(withdrawal.liftedFrom, null, 'not lifted');
                assert.equal(withdrawal.liftedAt, null);
                assert.equal(withdrawal.liftedBy, null);
                assert.equal(withdrawal.toldAt, null, 'nobody told yet');
                assert.deepEqual(await withdrawals.findById(withdrawal.id), withdrawal);
                assert.equal(await withdrawals.findById('no-such-withdrawal'), null);
            });

            scenario(
                'holds a feature to one withdrawal not lifted, however many are announced at once',
                async (withdrawals) => {
                    const both = await Promise.all([
                        withdrawals.create(WITHDRAWAL),
                        withdrawals.create(WITHDRAWAL),
                    ]);
                    assert.equal(
                        both.filter((withdrawal) => withdrawal !== null).length,
                        1,
                        'one of two announcements at the same moment lands',
                    );
                    assert.equal(
                        await withdrawals.create(WITHDRAWAL),
                        null,
                        'and a later one meets it',
                    );
                    await created(withdrawals, { ...WITHDRAWAL, featureKey: 'OTHER_FEATURE' });
                    assert.deepEqual(
                        (await withdrawals.list())
                            .map((withdrawal) => withdrawal.featureKey)
                            .sort(),
                        ['BANK_SYNC', 'OTHER_FEATURE'],
                        'another feature is withdrawn beside it',
                    );
                },
            );

            scenario(
                'is lifted once, and the feature can be withdrawn again afterwards',
                async (withdrawals) => {
                    const withdrawal = await created(withdrawals);

                    const lifted = await withdrawals.lift(withdrawal.id, LIFT);

                    assert.ok(lifted, 'the withdrawal is lifted');
                    assert.equal(lifted.liftedFrom?.toISOString(), LIFT.liftedFrom.toISOString());
                    assert.equal(lifted.liftedAt?.toISOString(), LIFT.liftedAt.toISOString());
                    assert.equal(lifted.liftedBy, LIFT.liftedBy);
                    assert.deepEqual(
                        { ...lifted, liftedFrom: null, liftedAt: null, liftedBy: null },
                        withdrawal,
                        'and nothing else of it changes',
                    );
                    assert.deepEqual(await withdrawals.findById(withdrawal.id), lifted);
                    assert.equal(
                        await withdrawals.lift(withdrawal.id, {
                            ...LIFT,
                            liftedFrom: new Date('2026-07-01T00:00:00.000Z'),
                        }),
                        null,
                        'a second lift does not move the date the first recorded',
                    );
                    assert.equal(
                        (await withdrawals.findById(withdrawal.id))?.liftedFrom?.toISOString(),
                        LIFT.liftedFrom.toISOString(),
                    );
                    assert.equal(await withdrawals.lift('no-such-withdrawal', LIFT), null);
                    await created(withdrawals, {
                        ...WITHDRAWAL,
                        effectiveFrom: LIFT.liftedFrom,
                        announcedAt: LIFT.liftedAt,
                    });
                },
            );

            scenario('is listed with the most recently announced first', async (withdrawals) => {
                const first = await created(withdrawals);
                const second = await created(withdrawals, {
                    ...WITHDRAWAL,
                    featureKey: 'LATER_FEATURE',
                    announcedAt: new Date('2026-05-20T00:00:00.000Z'),
                });
                assert.deepEqual(
                    (await withdrawals.list()).map((withdrawal) => withdrawal.id),
                    [second.id, first.id],
                );
            });

            scenario(
                'is marked told with its notices in one transaction, or not at all',
                async (withdrawals, notices) => {
                    const withdrawal = await created(withdrawals);
                    const TOLD_AT = new Date('2026-05-04T08:15:01.250Z');
                    await assert.rejects(
                        harness.adapter.transactionRunner.run(async (tx) => {
                            assert.ok(await withdrawals.markTold(withdrawal.id, TOLD_AT, tx));
                            await notices.record([noticeOf(withdrawal.id)], TOLD_AT, tx);
                            throw new Error('rolled back');
                        }),
                        /rolled back/,
                    );
                    assert.equal(
                        (await withdrawals.findById(withdrawal.id))?.toldAt,
                        null,
                        'not marked told',
                    );
                    assert.deepEqual(
                        await notices.listForSubscription('sub-withdrawn'),
                        [],
                        'and no notice',
                    );

                    await harness.adapter.transactionRunner.run(async (tx) => {
                        assert.ok(await withdrawals.markTold(withdrawal.id, TOLD_AT, tx));
                        await notices.record([noticeOf(withdrawal.id)], TOLD_AT, tx);
                    });
                    assert.equal(
                        (await withdrawals.findById(withdrawal.id))?.toldAt?.toISOString(),
                        TOLD_AT.toISOString(),
                    );
                    const [notice] = await notices.listForSubscription('sub-withdrawn');
                    assert.equal(notice?.kind, 'feature-withdrawn');
                    assert.deepEqual(notice?.content, { withdrawalId: withdrawal.id });
                },
            );

            scenario('is marked told once, however many mark it at once', async (withdrawals) => {
                const withdrawal = await created(withdrawals);
                const marks = await Promise.all([
                    withdrawals.markTold(withdrawal.id, new Date('2026-05-04T08:16:00.000Z')),
                    withdrawals.markTold(withdrawal.id, new Date('2026-05-04T08:17:00.000Z')),
                ]);
                assert.deepEqual(
                    marks.filter(Boolean).length,
                    1,
                    'of two marking it at the same moment, one does',
                );
                const told = (await withdrawals.findById(withdrawal.id))?.toldAt;
                assert.ok(told, 'marked told');
                assert.equal(
                    await withdrawals.markTold(withdrawal.id, new Date('2026-05-05T00:00:00.000Z')),
                    false,
                    'and a later mark does not move it',
                );
                assert.equal(
                    (await withdrawals.findById(withdrawal.id))?.toldAt?.toISOString(),
                    told.toISOString(),
                );
                assert.equal(await withdrawals.markTold('no-such-withdrawal', new Date()), false);
            });

            scenario(
                'is lifted in the transaction it is given, or not at all',
                async (withdrawals) => {
                    const withdrawal = await created(withdrawals);
                    await assert.rejects(
                        harness.adapter.transactionRunner.run(async (tx) => {
                            assert.ok(await withdrawals.lift(withdrawal.id, LIFT, tx));
                            throw new Error('rolled back');
                        }),
                        /rolled back/,
                    );
                    assert.equal(
                        (await withdrawals.findById(withdrawal.id))?.liftedFrom,
                        null,
                        'still not lifted',
                    );
                },
            );
        });

        describe('a booking cancelled for a later date, ended at once', () => {
            test('ends at the moment named, and only while its cancellation is the one read', async (t) => {
                const repository = harness.adapter.subscriptionBundleRepository;
                const { seed } = harness;
                if (!repository?.endNow || !seed.createBundleVersion) {
                    missing(t, 'bookingsEndedNow');
                    return;
                }
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'END_ADD_ON',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const { bundleVersionId } = await seed.createBundleVersion({
                    bundleKey: 'ENDED_AT_ONCE',
                    features: ['BANK_SYNC'],
                });
                const { subscriptionId } = await seed.createSubscription({
                    tenantId: 'tenant-ended-booking',
                    plan: 'END_ADD_ON',
                    planVersionId,
                });
                const booking = (startedAt: string) =>
                    repository.add({
                        subscriptionId,
                        bundleVersionId,
                        startedAt: new Date(startedAt),
                        minimumTermEndsAt: new Date('2027-02-01T00:00:00.000Z'),
                        agreement: null,
                        billingCycle: 'MONTHLY',
                        currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
                        currentPeriodEnd: new Date('2026-06-01T00:00:00.000Z'),
                    });
                const declaredFor = new Date('2027-02-01T00:00:00.000Z');
                const cancelledBooking = await booking('2026-02-01T00:00:00.000Z');
                const cancelled = await repository.cancel(cancelledBooking.id, {
                    canceledAt: new Date('2026-04-10T00:00:00.000Z'),
                    canceledEffectiveAt: declaredFor,
                });
                const at = new Date('2026-05-12T14:30:00.250Z');

                assert.equal(
                    await repository.endNow(cancelledBooking.id, {
                        at,
                        expectedCanceledEffectiveAt: new Date('2027-03-01T00:00:00.000Z'),
                    }),
                    null,
                    'a cancellation other than the one read is left as it is',
                );
                const ended = await repository.endNow(cancelledBooking.id, {
                    at,
                    expectedCanceledEffectiveAt: declaredFor,
                });

                assert.ok(ended, 'the booking ends');
                assert.equal(ended.canceledAt?.toISOString(), at.toISOString());
                assert.equal(ended.canceledEffectiveAt?.toISOString(), at.toISOString());
                /** A booking without its cancellation and the moment it was last written. */
                const unended = ({
                    canceledAt: _canceledAt,
                    canceledEffectiveAt: _effectiveAt,
                    updatedAt: _written,
                    ...rest
                }: typeof cancelled) => rest;
                assert.deepEqual(unended(ended), unended(cancelled), 'nothing else of it changes');
                assert.equal(
                    (
                        await repository.findById(cancelledBooking.id)
                    )?.canceledEffectiveAt?.toISOString(),
                    at.toISOString(),
                    'and read so afterwards',
                );
                assert.equal(
                    await repository.endNow(cancelledBooking.id, {
                        at: new Date('2026-05-20T00:00:00.000Z'),
                        expectedCanceledEffectiveAt: declaredFor,
                    }),
                    null,
                    'a second end from the cancellation it has left claims nothing',
                );

                const running = await booking('2026-03-01T00:00:00.000Z');
                assert.equal(
                    await repository.endNow(running.id, {
                        at,
                        expectedCanceledEffectiveAt: declaredFor,
                    }),
                    null,
                    'a booking not cancelled is not ended here',
                );
                assert.equal(
                    (await repository.findById(running.id))?.canceledAt,
                    null,
                    'and stays uncancelled',
                );
                assert.equal(
                    await repository.endNow(NO_SUCH_BOOKING, {
                        at,
                        expectedCanceledEffectiveAt: declaredFor,
                    }),
                    null,
                );
            });
        });

        describe('a booking ended at once, put back', () => {
            test('has the cancellation it had, and only while it still ends where it was ended', async (t) => {
                const repository = harness.adapter.subscriptionBundleRepository;
                const { seed } = harness;
                if (!repository?.restoreCancellation || !seed.createBundleVersion) {
                    missing(t, 'bookingsEndPutBack');
                    return;
                }
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'PUT_BACK_ADD_ON',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const { bundleVersionId } = await seed.createBundleVersion({
                    bundleKey: 'PUT_BACK_AT_ONCE',
                    features: ['BANK_SYNC'],
                });
                const { subscriptionId } = await seed.createSubscription({
                    tenantId: 'tenant-put-back-booking',
                    plan: 'PUT_BACK_ADD_ON',
                    planVersionId,
                });
                const booking = (startedAt: string) =>
                    repository.add({
                        subscriptionId,
                        bundleVersionId,
                        startedAt: new Date(startedAt),
                        minimumTermEndsAt: new Date('2027-02-01T00:00:00.000Z'),
                        agreement: null,
                        billingCycle: 'MONTHLY',
                        currentPeriodStart: new Date('2026-05-01T00:00:00.000Z'),
                        currentPeriodEnd: new Date('2026-06-01T00:00:00.000Z'),
                    });
                const at = new Date('2026-05-12T14:30:00.250Z');
                const endedAt = (id: string) =>
                    repository.cancel(id, { canceledAt: at, canceledEffectiveAt: at });

                const running = await booking('2026-02-01T00:00:00.000Z');
                const ended = await endedAt(running.id);
                assert.equal(
                    await repository.restoreCancellation(running.id, {
                        endedAt: new Date('2026-05-12T14:30:00.251Z'),
                        canceledAt: null,
                        canceledEffectiveAt: null,
                    }),
                    null,
                    'a booking ended at another moment is left as it is',
                );
                const restored = await repository.restoreCancellation(running.id, {
                    endedAt: at,
                    canceledAt: null,
                    canceledEffectiveAt: null,
                });
                assert.ok(restored, 'the booking is put back');
                assert.equal(restored.canceledAt, null);
                assert.equal(restored.canceledEffectiveAt, null);
                /** A booking without its cancellation and the moment it was last written. */
                const unended = ({
                    canceledAt: _canceledAt,
                    canceledEffectiveAt: _effectiveAt,
                    updatedAt: _written,
                    ...rest
                }: typeof ended) => rest;
                assert.deepEqual(unended(restored), unended(ended), 'nothing else of it changes');
                assert.equal(
                    (await repository.findById(running.id))?.canceledAt,
                    null,
                    'and read so afterwards',
                );
                assert.equal(
                    await repository.restoreCancellation(running.id, {
                        endedAt: at,
                        canceledAt: null,
                        canceledEffectiveAt: null,
                    }),
                    null,
                    'a second put-back finds no end to take back',
                );

                const declaredAt = new Date('2026-04-10T00:00:00.000Z');
                const declaredFor = new Date('2027-02-01T00:00:00.000Z');
                const cancelled = await booking('2026-03-01T00:00:00.000Z');
                await endedAt(cancelled.id);
                const back = await repository.restoreCancellation(cancelled.id, {
                    endedAt: at,
                    canceledAt: declaredAt,
                    canceledEffectiveAt: declaredFor,
                });
                assert.equal(back?.canceledAt?.toISOString(), declaredAt.toISOString());
                assert.equal(
                    back?.canceledEffectiveAt?.toISOString(),
                    declaredFor.toISOString(),
                    'a cancellation declared for a later date is declared again, as it was',
                );

                const endingLater = await booking('2026-04-01T00:00:00.000Z');
                await repository.cancel(endingLater.id, {
                    canceledAt: at,
                    canceledEffectiveAt: declaredFor,
                });
                assert.equal(
                    await repository.restoreCancellation(endingLater.id, {
                        endedAt: at,
                        canceledAt: null,
                        canceledEffectiveAt: null,
                    }),
                    null,
                    'a cancellation declared at that moment for a later one is no end at once',
                );
                assert.equal(
                    (await repository.findById(endingLater.id))?.canceledEffectiveAt?.toISOString(),
                    declaredFor.toISOString(),
                    'and stays as declared',
                );
                assert.equal(
                    await repository.restoreCancellation(NO_SUCH_BOOKING, {
                        endedAt: at,
                        canceledAt: null,
                        canceledEffectiveAt: null,
                    }),
                    null,
                );
            });
        });

        describe('a subscription cancelled for a later date, ended at once', () => {
            test('ends at the moment named, and only while its cancellation is the one read', async (t) => {
                const writer = harness.adapter.tenantSubscriptionWrite;
                if (!writer?.endNow) {
                    missing(t, 'subscriptionsEndedNow');
                    return;
                }
                const { planVersionId } = await harness.seed.createPlanVersion({
                    planKey: 'END_PLAN',
                    version: 1,
                    quotas: {},
                    features: ['BANK_SYNC'],
                    published: true,
                });
                const subscriptionIn = (tenantId: string) =>
                    harness.seed.createSubscription({
                        tenantId,
                        plan: 'END_PLAN',
                        planVersionId,
                        status: 'ACTIVE',
                    });
                await subscriptionIn('tenant-ended');
                const declaredFor = new Date('2027-01-01T00:00:00.000Z');
                await writer.cancelSubscription('tenant-ended', {
                    canceledAt: new Date('2026-04-10T00:00:00.000Z'),
                    effectiveAt: declaredFor,
                    terminateNow: false,
                });
                const at = new Date('2026-05-12T14:30:00.250Z');

                const moved = await writer.endNow('tenant-ended', {
                    at,
                    expectedCanceledEffectiveAt: new Date('2027-02-01T00:00:00.000Z'),
                });
                assert.equal(moved.ended, false, 'a cancellation other than the one read is left');
                assert.equal(moved.canceledEffectiveAt?.toISOString(), declaredFor.toISOString());
                assert.equal(moved.status, 'ACTIVE');

                const ended = await writer.endNow('tenant-ended', {
                    at,
                    expectedCanceledEffectiveAt: declaredFor,
                });
                assert.deepEqual(
                    {
                        ended: ended.ended,
                        canceledAt: ended.canceledAt?.toISOString(),
                        canceledEffectiveAt: ended.canceledEffectiveAt?.toISOString(),
                        status: ended.status,
                    },
                    {
                        ended: true,
                        canceledAt: at.toISOString(),
                        canceledEffectiveAt: at.toISOString(),
                        status: 'CANCELED',
                    },
                );
                const stored =
                    await harness.adapter.subscriptionRepository.findByTenantId('tenant-ended');
                assert.equal(stored?.canceledEffectiveAt?.toISOString(), at.toISOString());
                assert.equal(stored?.status, 'CANCELED');
                const again = await writer.endNow('tenant-ended', {
                    at: new Date('2026-05-20T00:00:00.000Z'),
                    expectedCanceledEffectiveAt: declaredFor,
                });
                assert.equal(again.ended, false, 'a second end claims nothing');
                assert.equal(again.canceledEffectiveAt?.toISOString(), at.toISOString());

                await subscriptionIn('tenant-running');
                const running = await writer.endNow('tenant-running', {
                    at,
                    expectedCanceledEffectiveAt: declaredFor,
                });
                assert.equal(
                    running.ended,
                    false,
                    'a subscription not cancelled is not ended here',
                );
                assert.equal(running.canceledEffectiveAt, null);
                assert.equal(running.status, 'ACTIVE');
            });
        });

        // @requirement SC-CANC-034
        describe('a subscription whose cancellation landed, started again', () => {
            const LANDED = new Date('2026-09-30T22:00:00.000Z');
            const CAME_BACK = new Date('2026-10-20T08:00:00.000Z');
            const NEXT_PERIOD = new Date('2026-11-20T08:00:00.000Z');
            const PILOT_ENDED = new Date('2026-06-30T00:00:00.000Z');
            const TRIAL_ENDED = new Date('2026-04-01T00:00:00.000Z');
            /**
             * `tenantId` on the plan `OLD_<tenantId>`, its cancellation landed
             * at `LANDED` with `status` left as it stood, a pilot whose pilot
             * ended, on limits and a price of the operator's own, with a change
             * scheduled; and the version of `NEW_<tenantId>` on sale, which a
             * return binds.
             */
            async function ended(tenantId: string, status = 'ACTIVE') {
                const { planVersionId: endedOn } = await harness.seed.createPlanVersion({
                    planKey: `OLD_${tenantId}`,
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const { planVersionId: onSale } = await harness.seed.createPlanVersion({
                    planKey: `NEW_${tenantId}`,
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                await harness.seed.createSubscription({
                    tenantId,
                    plan: `OLD_${tenantId}`,
                    planVersionId: endedOn,
                    pendingChangeVersionId: endedOn,
                    status,
                    billingCycle: 'YEARLY',
                    canceledAt: new Date('2026-08-15T10:00:00.000Z'),
                    canceledEffectiveAt: LANDED,
                    trialEndsAt: TRIAL_ENDED,
                    isPilot: true,
                    pilotEndsAt: PILOT_ENDED,
                    customLimits: { quotas: { users: 50 } },
                    customMonthlyNet: 99,
                });
                return { endedOn, onSale };
            }
            const input = (tenantId: string, planVersionId: string | null) => ({
                planId: `NEW_${tenantId}`,
                cycle: 'MONTHLY',
                periodStart: CAME_BACK,
                periodEnd: NEXT_PERIOD,
                timeZone: UTC_INSTALLATION,
                expectedCanceledEffectiveAt: LANDED,
                planVersionId,
            });
            /** The write port, or null with the gap named where the harness has none. */
            const writerOr = (t: TestContext) => {
                const writer = harness.adapter.tenantSubscriptionWrite;
                if (!writer?.startAgain || !harness.adapter.subscriptionUsage) {
                    missing(t, 'subscriptionsStartedAgain');
                    return null;
                }
                return writer;
            };
            /** What a reader of the subscription is told of it now. */
            const asRead = async (tenantId: string) => {
                const usage = await harness.adapter.subscriptionUsage?.findForTenant(tenantId);
                const record =
                    await harness.adapter.subscriptionRepository.findByTenantId(tenantId);
                return {
                    plan: usage?.plan,
                    billingCycle: usage?.billingCycle,
                    status: usage?.status,
                    planVersionId: record?.planVersionId,
                    currentPeriodStart: usage?.currentPeriodStart?.toISOString(),
                    currentPeriodEnd: usage?.currentPeriodEnd?.toISOString(),
                    billingAnchorDay: usage?.billingAnchorDay,
                    canceledAt: usage?.canceledAt?.toISOString() ?? null,
                    canceledEffectiveAt: usage?.canceledEffectiveAt?.toISOString() ?? null,
                    pendingChangeVersionId: usage?.pendingChangeVersionId ?? null,
                    isPilot: usage?.isPilot,
                    pilotEndsAt: usage?.pilotEndsAt?.toISOString(),
                    trialEndsAt: usage?.trialEndsAt?.toISOString(),
                    customLimits: record?.customLimits ?? null,
                };
            };
            const NOTHING_STARTED = { claimed: false, endedSpecialTerms: [] };
            /** The plan repository's `terminate`, or null with the case skipped where it ends no versions. */
            const endingOr = (t: TestContext) => {
                const end = harness.adapter.planRepository?.terminate?.bind(
                    harness.adapter.planRepository,
                );
                if (!end) t.skip('the plan repository ends no versions');
                return end ?? null;
            };

            test('is a new subscription on the same row: the plan sold, from the moment it came back, on the catalogue’s terms alone', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const { onSale } = await ended('tenant-back');

                const started = await writer.startAgain(
                    'tenant-back',
                    input('tenant-back', onSale),
                );

                assert.deepEqual(started, {
                    claimed: true,
                    endedSpecialTerms: ['isPilot', 'customLimits', 'customMonthlyNet'],
                });
                assert.deepEqual(await asRead('tenant-back'), {
                    plan: 'NEW_tenant-back',
                    billingCycle: 'MONTHLY',
                    status: 'ACTIVE',
                    planVersionId: onSale,
                    currentPeriodStart: CAME_BACK.toISOString(),
                    currentPeriodEnd: NEXT_PERIOD.toISOString(),
                    billingAnchorDay: 20,
                    canceledAt: null,
                    canceledEffectiveAt: null,
                    pendingChangeVersionId: null,
                    isPilot: false,
                    pilotEndsAt: PILOT_ENDED.toISOString(),
                    trialEndsAt: TRIAL_ENDED.toISOString(),
                    customLimits: null,
                });
            });

            // @requirement SC-SUB-051
            test('records the day its window opens on in the zone it is opened in, and the zone', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const { onSale } = await ended('tenant-back-in-berlin');
                // Half past midnight on 20 October in Berlin, still the 19th in
                // UTC; a month on is half past midnight on 20 November there.
                const cameBack = new Date('2026-10-19T22:30:00.000Z');
                const monthOn = new Date('2026-11-19T23:30:00.000Z');

                const started = await writer.startAgain('tenant-back-in-berlin', {
                    ...input('tenant-back-in-berlin', onSale),
                    periodStart: cameBack,
                    periodEnd: monthOn,
                    timeZone: 'Europe/Berlin',
                });

                assert.equal(started.claimed, true);
                const read =
                    await harness.adapter.subscriptionUsage?.findForTenant('tenant-back-in-berlin');
                assert.deepEqual(
                    [
                        read?.currentPeriodStart?.toISOString(),
                        read?.currentPeriodEnd?.toISOString(),
                        read?.billingAnchorDay,
                        read?.billingTimeZone,
                    ],
                    [cameBack.toISOString(), monthOn.toISOString(), 20, 'Europe/Berlin'],
                );
            });

            test('carries none of the special terms it ended into its next return', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const { onSale } = await ended('tenant-twice');
                await writer.startAgain('tenant-twice', input('tenant-twice', onSale));
                const endsAgain = new Date('2027-01-31T23:00:00.000Z');
                await writer.cancelSubscription('tenant-twice', {
                    canceledAt: new Date('2026-12-01T09:00:00.000Z'),
                    effectiveAt: endsAgain,
                    terminateNow: false,
                });

                const again = await writer.startAgain('tenant-twice', {
                    ...input('tenant-twice', onSale),
                    expectedCanceledEffectiveAt: endsAgain,
                });

                assert.deepEqual(again, { claimed: true, endedSpecialTerms: [] });
            });

            test('whatever status the landed cancellation left it in', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const { onSale } = await ended('tenant-terminated', 'CANCELED');

                const started = await writer.startAgain(
                    'tenant-terminated',
                    input('tenant-terminated', onSale),
                );

                assert.equal(started.claimed, true);
                assert.equal((await asRead('tenant-terminated')).status, 'ACTIVE');
            });

            test('writes nothing where the cancellation read is not the one stored, or there is none', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const { onSale } = await ended('tenant-moved');
                const before = await asRead('tenant-moved');

                const moved = await writer.startAgain('tenant-moved', {
                    ...input('tenant-moved', onSale),
                    expectedCanceledEffectiveAt: new Date('2026-10-31T23:00:00.000Z'),
                });

                assert.deepEqual(moved, NOTHING_STARTED);
                assert.deepEqual(await asRead('tenant-moved'), before);

                const { planVersionId } = await harness.seed.createPlanVersion({
                    planKey: 'RUNNING_PLAN',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                await harness.seed.createSubscription({
                    tenantId: 'tenant-running',
                    plan: 'RUNNING_PLAN',
                    planVersionId,
                    status: 'ACTIVE',
                });
                const running = await writer.startAgain('tenant-running', {
                    ...input('tenant-running', planVersionId),
                    planId: 'RUNNING_PLAN',
                });
                assert.deepEqual(running, NOTHING_STARTED);
                assert.equal((await asRead('tenant-running')).plan, 'RUNNING_PLAN');
            });

            test('is claimed once, however many start it at once', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const { onSale } = await ended('tenant-raced');
                const starts = await Promise.all([
                    writer.startAgain('tenant-raced', input('tenant-raced', onSale)),
                    writer.startAgain('tenant-raced', input('tenant-raced', onSale)),
                ]);
                assert.equal(starts.filter((start) => start.claimed).length, 1, 'one of the two');
            });

            test('stays ended where the transaction that started it rolls back', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const { onSale } = await ended('tenant-undone');
                const before = await asRead('tenant-undone');

                await assert.rejects(
                    harness.adapter.transactionRunner.run(async (tx) => {
                        const started = await writer.startAgain(
                            'tenant-undone',
                            input('tenant-undone', onSale),
                            tx,
                        );
                        assert.equal(started.claimed, true);
                        throw new Error('rolled back');
                    }),
                    /rolled back/,
                );

                assert.deepEqual(await asRead('tenant-undone'), before);
            });

            test('is no longer among the cancelled subscriptions', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const usage = harness.adapter.subscriptionUsage;
                if (!usage?.listCancelled) {
                    missing(t, 'cancelledSubscriptions');
                    return;
                }
                const { onSale } = await ended('tenant-listed');
                const listed = async () =>
                    (await usage.listCancelled!()).map((subscription) => subscription.tenantId);
                assert.ok((await listed()).includes('tenant-listed'));

                await writer.startAgain('tenant-listed', input('tenant-listed', onSale));

                assert.ok(!(await listed()).includes('tenant-listed'));
            });

            test('asked for the version alone, binds it while it takes bookings, and nothing once it has ended', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const end = endingOr(t);
                if (!end) return;
                // Ended at the very moment it would be started on: it takes
                // no booking then, so nothing is bound in its place.
                const { onSale: endedThen } = await ended('tenant-version-ended');
                await end(endedThen, CAME_BACK);
                const before = await asRead('tenant-version-ended');

                const refused = await writer.startAgain('tenant-version-ended', {
                    ...input('tenant-version-ended', endedThen),
                    quotedVersionOnly: true,
                });

                assert.deepEqual(refused, NOTHING_STARTED);
                assert.deepEqual(await asRead('tenant-version-ended'), before);

                const { onSale: endsLater } = await ended('tenant-version-ending');
                await end(endsLater, new Date(CAME_BACK.getTime() + 1));
                const started = await writer.startAgain('tenant-version-ending', {
                    ...input('tenant-version-ending', endsLater),
                    quotedVersionOnly: true,
                });

                assert.equal(started.claimed, true);
                assert.equal((await asRead('tenant-version-ending')).planVersionId, endsLater);
            });

            test('not asked for the version alone, binds it as named, ended or not', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const end = endingOr(t);
                if (!end) return;
                const { onSale: endedThen } = await ended('tenant-as-named');
                await end(endedThen, CAME_BACK);

                const started = await writer.startAgain(
                    'tenant-as-named',
                    input('tenant-as-named', endedThen),
                );

                assert.equal(started.claimed, true);
                assert.equal((await asRead('tenant-as-named')).planVersionId, endedThen);
            });

            test('refuses, writing nothing, without the version it binds, or with one of another plan', async (t) => {
                const writer = writerOr(t);
                if (!writer) return;
                const { endedOn } = await ended('tenant-unbound');
                const before = await asRead('tenant-unbound');

                await assert.rejects(
                    writer.startAgain('tenant-unbound', input('tenant-unbound', null)),
                    /plan version/,
                );
                await assert.rejects(
                    writer.startAgain('tenant-unbound', input('tenant-unbound', endedOn)),
                    /plan version/,
                );

                assert.deepEqual(await asRead('tenant-unbound'), before);
            });
        });

        // @requirement SC-CANC-027
        describe('a trial that ran out, ended', () => {
            const TRIAL_ENDED = new Date('2026-11-01T09:00:00.000Z');
            const AT = new Date('2026-11-10T09:15:00.250Z');
            /** A trial of `tenantId`, ending at `trialEndsAt`, with `overrides`. */
            async function trialIn(
                tenantId: string,
                overrides: { status?: string; trialEndsAt?: Date } = {},
            ): Promise<void> {
                const { planVersionId } = await harness.seed.createPlanVersion({
                    planKey: `TRIAL_${tenantId}`,
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                await harness.seed.createSubscription({
                    tenantId,
                    plan: `TRIAL_${tenantId}`,
                    planVersionId,
                    status: overrides.status ?? 'TRIAL',
                    trialEndsAt: overrides.trialEndsAt ?? TRIAL_ENDED,
                });
            }

            test('lands at the trial’s end, once, and only while it is still the trial read', async (t) => {
                const writer = harness.adapter.tenantSubscriptionWrite;
                if (!writer?.endTrial) {
                    missing(t, 'trialsEnded');
                    return;
                }
                await trialIn('tenant-trial');

                const ended = await writer.endTrial('tenant-trial', {
                    at: AT,
                    trialEndsAt: TRIAL_ENDED,
                });
                assert.deepEqual(
                    {
                        ended: ended.ended,
                        canceledAt: ended.canceledAt?.toISOString(),
                        canceledEffectiveAt: ended.canceledEffectiveAt?.toISOString(),
                        status: ended.status,
                    },
                    {
                        ended: true,
                        canceledAt: AT.toISOString(),
                        canceledEffectiveAt: TRIAL_ENDED.toISOString(),
                        status: 'CANCELED',
                    },
                );
                const again = await writer.endTrial('tenant-trial', {
                    at: new Date('2026-11-11T00:00:00.000Z'),
                    trialEndsAt: TRIAL_ENDED,
                });
                assert.equal(again.ended, false, 'a second end claims nothing');
                assert.equal(
                    again.canceledAt?.toISOString(),
                    AT.toISOString(),
                    'and moves nothing',
                );
            });

            test('leaves a trial that converted, one whose end moved and one cancelled meanwhile', async (t) => {
                const writer = harness.adapter.tenantSubscriptionWrite;
                if (!writer?.endTrial) {
                    missing(t, 'trialsEnded');
                    return;
                }
                await trialIn('tenant-converted', { status: 'ACTIVE' });
                await trialIn('tenant-extended', {
                    trialEndsAt: new Date('2026-11-15T09:00:00.000Z'),
                });
                await trialIn('tenant-cancelled');
                const declaredFor = new Date('2026-12-01T00:00:00.000Z');
                await writer.cancelSubscription('tenant-cancelled', {
                    canceledAt: new Date('2026-11-09T08:00:00.000Z'),
                    effectiveAt: declaredFor,
                    terminateNow: false,
                });
                const read = { at: AT, trialEndsAt: TRIAL_ENDED };

                const converted = await writer.endTrial('tenant-converted', read);
                assert.deepEqual(
                    [converted.ended, converted.status, converted.canceledAt],
                    [false, 'ACTIVE', null],
                    'a subscription paid for is never ended in its trial’s name',
                );
                const extended = await writer.endTrial('tenant-extended', read);
                assert.deepEqual([extended.ended, extended.status], [false, 'TRIAL']);
                const cancelled = await writer.endTrial('tenant-cancelled', read);
                assert.equal(cancelled.ended, false);
                assert.equal(
                    cancelled.canceledEffectiveAt?.toISOString(),
                    declaredFor.toISOString(),
                );
            });

            test('is claimed once, however many end it at once', async (t) => {
                const writer = harness.adapter.tenantSubscriptionWrite;
                if (!writer?.endTrial) {
                    missing(t, 'trialsEnded');
                    return;
                }
                await trialIn('tenant-raced');
                const ends = await Promise.all([
                    writer.endTrial('tenant-raced', { at: AT, trialEndsAt: TRIAL_ENDED }),
                    writer.endTrial('tenant-raced', {
                        at: new Date(AT.getTime() + 1),
                        trialEndsAt: TRIAL_ENDED,
                    }),
                ]);
                assert.equal(ends.filter((end) => end.ended).length, 1);
            });
        });

        describe('the bookings of one add-on version', () => {
            test('are listed in every tenant, whatever their state, and none of another version', async (t) => {
                const repository = harness.adapter.subscriptionBundleRepository;
                const { seed } = harness;
                if (!repository?.listOfVersion || !seed.createBundleVersion) {
                    missing(t, 'bookingsOfVersion');
                    return;
                }
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'RETIRE_ADD_ON',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const v1 = await seed.createBundleVersion({
                    bundleKey: 'RETIRING',
                    features: ['REPORTS'],
                });
                const v2 = await seed.createBundleVersion({
                    bundleKey: 'OTHER_ADD_ON',
                    features: ['EXPORTS'],
                });
                const bookingIn = async (tenantId: string, bundleVersionId: string) => {
                    const { subscriptionId } = await seed.createSubscription({
                        tenantId,
                        plan: 'RETIRE_ADD_ON',
                        planVersionId,
                    });
                    return repository.add({
                        subscriptionId,
                        bundleVersionId,
                        startedAt: new Date('2026-02-01T00:00:00.000Z'),
                        minimumTermEndsAt: null,
                        agreement: null,
                    });
                };
                const running = await bookingIn('tenant-a', v1.bundleVersionId);
                const cancelled = await bookingIn('tenant-b', v1.bundleVersionId);
                await repository.cancel(cancelled.id, {
                    canceledAt: new Date('2026-02-10T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2026-03-01T00:00:00.000Z'),
                });
                await bookingIn('tenant-c', v2.bundleVersionId);

                const listed = await repository.listOfVersion(v1.bundleVersionId);
                assert.deepEqual(
                    listed.map((booking) => booking.id).sort(),
                    [running.id, cancelled.id].sort(),
                );
                assert.ok(
                    listed.every((booking) => booking.bundleVersionId === v1.bundleVersionId),
                    'each read with the version it is on',
                );
                assert.equal(
                    listed
                        .find((booking) => booking.id === cancelled.id)
                        ?.canceledEffectiveAt?.toISOString(),
                    '2026-03-01T00:00:00.000Z',
                    'and a cancellation as it stands',
                );
                assert.deepEqual(await repository.listOfVersion(NO_SUCH_VERSION), []);
            });
        });

        describe('a booking moved to another add-on version', () => {
            test('takes the version, keeps everything else, and only while it is on the one named', async (t) => {
                const repository = harness.adapter.subscriptionBundleRepository;
                const { seed } = harness;
                if (!repository?.moveToVersion || !seed.createBundleVersion) {
                    missing(t, 'bookingsMoved');
                    return;
                }
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'MOVE_ADD_ON',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const retired = await seed.createBundleVersion({
                    bundleKey: 'MOVED_FROM',
                    features: ['REPORTS'],
                });
                const replacement = await seed.createBundleVersion({
                    bundleKey: 'MOVED_TO',
                    features: ['REPORTS'],
                });
                const { subscriptionId } = await seed.createSubscription({
                    tenantId: 'tenant-moved',
                    plan: 'MOVE_ADD_ON',
                    planVersionId,
                });
                const booked = await repository.add({
                    subscriptionId,
                    bundleVersionId: retired.bundleVersionId,
                    agreement: null,
                    startedAt: new Date('2026-02-01T00:00:00.000Z'),
                    minimumTermEndsAt: new Date('2027-02-01T00:00:00.000Z'),
                    billingCycle: 'MONTHLY',
                    currentPeriodStart: new Date('2026-03-01T00:00:00.000Z'),
                    currentPeriodEnd: new Date('2026-04-01T00:00:00.000Z'),
                });
                const cancelled = await repository.cancel(booked.id, {
                    canceledAt: new Date('2026-03-10T00:00:00.000Z'),
                    canceledEffectiveAt: new Date('2027-02-01T00:00:00.000Z'),
                });

                const moved = await repository.moveToVersion(
                    booked.id,
                    retired.bundleVersionId,
                    replacement.bundleVersionId,
                );

                assert.ok(moved, 'the booking is moved');
                assert.equal(moved.bundleVersionId, replacement.bundleVersionId);
                /** A booking without its version and the moment it was last written. */
                const unmoved = ({
                    bundleVersionId: _version,
                    updatedAt: _written,
                    ...rest
                }: typeof cancelled) => rest;
                assert.deepEqual(
                    unmoved(moved),
                    unmoved(cancelled),
                    'its period, terms, rhythm and cancellation',
                );
                assert.equal(
                    (await repository.findById(booked.id))?.bundleVersionId,
                    replacement.bundleVersionId,
                    'and read so afterwards',
                );
                assert.equal(
                    await repository.moveToVersion(
                        booked.id,
                        retired.bundleVersionId,
                        replacement.bundleVersionId,
                    ),
                    null,
                    'a second move from the version it has left claims nothing',
                );
                assert.equal(
                    (
                        await repository.moveToVersion(
                            booked.id,
                            replacement.bundleVersionId,
                            retired.bundleVersionId,
                        )
                    )?.bundleVersionId,
                    retired.bundleVersionId,
                    'and a put-back from where it now is takes it back',
                );
                assert.equal(
                    await repository.moveToVersion(
                        NO_SUCH_BOOKING,
                        retired.bundleVersionId,
                        replacement.bundleVersionId,
                    ),
                    null,
                );
            });
        });

        describe("a switch scheduled for the end of a booking's term", () => {
            test('stands beside the version it is on, from that version only, once, until it is cleared', async (t) => {
                const repository = harness.adapter.subscriptionBundleRepository;
                const { seed } = harness;
                if (
                    !repository?.scheduleVersion ||
                    !repository.unscheduleVersion ||
                    !repository.listScheduledVersionsDue ||
                    !seed.createBundleVersion
                ) {
                    missing(t, 'bookingsScheduled');
                    return;
                }
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'SCHEDULE_ADD_ON',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const booked = await seed.createBundleVersion({
                    bundleKey: 'SCHEDULED_FROM',
                    features: ['REPORTS'],
                });
                const taken = await seed.createBundleVersion({
                    bundleKey: 'SCHEDULED_TO',
                    features: [],
                });
                const bookingIn = async (tenantId: string) => {
                    const { subscriptionId } = await seed.createSubscription({
                        tenantId,
                        plan: 'SCHEDULE_ADD_ON',
                        planVersionId,
                    });
                    return repository.add({
                        subscriptionId,
                        bundleVersionId: booked.bundleVersionId,
                        agreement: null,
                        startedAt: new Date('2026-02-01T00:00:00.000Z'),
                        minimumTermEndsAt: new Date('2027-02-01T00:00:00.000Z'),
                        billingCycle: 'MONTHLY',
                        currentPeriodStart: new Date('2026-03-01T00:00:00.000Z'),
                        currentPeriodEnd: new Date('2026-04-01T00:00:00.000Z'),
                    });
                };
                const first = await bookingIn('tenant-scheduled-a');
                const second = await bookingIn('tenant-scheduled-b');
                assert.equal(first.pendingBundleVersionId, null, 'a booking starts with none');
                assert.equal(first.pendingVersionEffectiveAt, null);
                const at = new Date('2027-02-01T00:00:00.000Z');
                const earlier = new Date('2026-04-01T00:00:00.000Z');

                const scheduled = await repository.scheduleVersion(first.id, {
                    from: booked.bundleVersionId,
                    to: taken.bundleVersionId,
                    effectiveAt: at,
                    agreement: SCHEDULED_AGREEMENT,
                });

                assert.ok(scheduled, 'the switch is scheduled');
                assert.equal(scheduled.pendingBundleVersionId, taken.bundleVersionId);
                assert.equal(scheduled.pendingVersionEffectiveAt?.toISOString(), at.toISOString());
                assert.deepEqual(
                    scheduled.pendingAgreement,
                    SCHEDULED_AGREEMENT,
                    'what was agreed for it',
                );
                /** A booking without its schedule and the moment it was last written. */
                const unscheduled = ({
                    pendingBundleVersionId: _version,
                    pendingVersionEffectiveAt: _at,
                    pendingAgreement: _agreed,
                    updatedAt: _written,
                    ...rest
                }: typeof first) => rest;
                assert.deepEqual(
                    unscheduled(scheduled),
                    unscheduled(first),
                    'its version, period, terms and rhythm stay',
                );
                assert.equal(
                    await repository.scheduleVersion(first.id, {
                        from: booked.bundleVersionId,
                        to: taken.bundleVersionId,
                        effectiveAt: earlier,
                        agreement: AGREEMENT,
                    }),
                    null,
                    'a second schedule while one stands claims nothing',
                );
                assert.equal(
                    await repository.scheduleVersion(second.id, {
                        from: taken.bundleVersionId,
                        to: booked.bundleVersionId,
                        effectiveAt: earlier,
                        agreement: AGREEMENT,
                    }),
                    null,
                    'nor one from a version the booking is not on',
                );
                assert.ok(
                    await repository.scheduleVersion(second.id, {
                        from: booked.bundleVersionId,
                        to: taken.bundleVersionId,
                        effectiveAt: earlier,
                        agreement: AGREEMENT,
                    }),
                );
                assert.equal(
                    (await repository.findById(first.id))?.pendingBundleVersionId,
                    taken.bundleVersionId,
                    'and read so afterwards',
                );

                const listDue = repository.listScheduledVersionsDue.bind(repository);
                const due = async (asOf: Date) =>
                    (await listDue(asOf)).map((booking) => booking.id);
                assert.deepEqual(await due(new Date(earlier.getTime() - 1)), [], 'none before');
                assert.deepEqual(await due(earlier), [second.id], 'one at its moment');
                assert.deepEqual(
                    await due(at),
                    [second.id, first.id],
                    'every tenant, oldest moment first',
                );

                const moved = await repository.moveToVersion?.(
                    first.id,
                    booked.bundleVersionId,
                    taken.bundleVersionId,
                );
                if (moved) {
                    assert.equal(
                        moved.pendingBundleVersionId,
                        taken.bundleVersionId,
                        'a move keeps the schedule, which the run clears after it',
                    );
                }
                assert.equal(
                    await repository.unscheduleVersion(first.id, booked.bundleVersionId),
                    null,
                    'a clear names the version scheduled, or claims nothing',
                );
                const cleared = await repository.unscheduleVersion(first.id, taken.bundleVersionId);
                assert.ok(cleared, 'the switch is cleared');
                assert.equal(cleared.pendingBundleVersionId, null);
                assert.equal(cleared.pendingVersionEffectiveAt, null);
                assert.equal(cleared.pendingAgreement, null, 'with what was agreed for it');
                assert.equal(
                    cleared.bundleVersionId,
                    moved ? taken.bundleVersionId : booked.bundleVersionId,
                    'and the version stays as it is',
                );
                assert.equal(
                    await repository.unscheduleVersion(first.id, taken.bundleVersionId),
                    null,
                    'a second clear claims nothing',
                );
                assert.deepEqual(await due(at), [second.id], 'and it is no longer due');
                assert.equal(
                    await repository.scheduleVersion(NO_SUCH_BOOKING, {
                        from: booked.bundleVersionId,
                        to: taken.bundleVersionId,
                        effectiveAt: at,
                        agreement: AGREEMENT,
                    }),
                    null,
                );
                assert.equal(
                    await repository.unscheduleVersion(NO_SUCH_BOOKING, taken.bundleVersionId),
                    null,
                );
            });
        });

        describe('a booking written under the lock on its subscription', () => {
            /**
             * A plan and an add-on version to book on it, and a way to give a
             * tenant a subscription on that plan; undefined where the store
             * cannot run what the scenario needs.
             */
            async function bookable(t: TestContext, needs: { locking: boolean }) {
                const { seed, adapter } = harness;
                const repository = adapter.subscriptionBundleRepository;
                if (
                    !adapter.capabilities.transactions ||
                    (needs.locking && !adapter.capabilities.pessimisticLocking)
                ) {
                    t.skip('adapter declares no transactions or no pessimistic locking');
                    return undefined;
                }
                if (!repository || !seed.createBundleVersion) {
                    missing(t, 'bundleBookings');
                    return undefined;
                }
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'LOCKED_BOOKING',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const { bundleVersionId } = await seed.createBundleVersion({
                    bundleKey: 'LOCKED_ADD_ON',
                    features: ['REPORTS'],
                });
                const subscribe = async (tenantId: string) => {
                    const { subscriptionId } = await seed.createSubscription({
                        tenantId,
                        plan: 'LOCKED_BOOKING',
                        planVersionId,
                    });
                    return subscriptionId;
                };
                const bookingOn = (subscriptionId: string) => ({
                    subscriptionId,
                    bundleVersionId,
                    startedAt: new Date('2026-01-01T00:00:00.000Z'),
                    minimumTermEndsAt: null,
                    agreement: null,
                });
                return {
                    repository,
                    subscribe,
                    bookingOn,
                    run: adapter.transactionRunner.run.bind(adapter.transactionRunner),
                    lock: (tenantId: string, tx: TransactionContext) =>
                        adapter.subscriptionRepository.findByTenantIdLocked(tenantId, tx),
                };
            }

            test('a booking written on a transaction that rolls back is not written', async (t) => {
                const scenario = await bookable(t, { locking: false });
                if (!scenario) return;
                const { repository, subscribe, bookingOn, run } = scenario;
                const subscriptionId = await subscribe('tenant-booking-rolled-back');
                const givenUp = new Error('the caller gives up after booking');

                await assert.rejects(
                    run(async (tx) => {
                        await repository.add(bookingOn(subscriptionId), tx);
                        throw givenUp;
                    }),
                    (error) => error === givenUp,
                );

                assert.deepEqual(await repository.listBySubscription(subscriptionId), []);
            });

            test('a cancellation undone on a transaction that rolls back stays', async (t) => {
                const scenario = await bookable(t, { locking: false });
                if (!scenario) return;
                const { repository, subscribe, bookingOn, run } = scenario;
                const subscriptionId = await subscribe('tenant-reactivation-rolled-back');
                const booked = await repository.add(bookingOn(subscriptionId));
                const cancelledAt = new Date('2026-02-01T00:00:00.000Z');
                const endsAt = new Date('2099-01-01T00:00:00.000Z');
                await repository.cancel(booked.id, {
                    canceledAt: cancelledAt,
                    canceledEffectiveAt: endsAt,
                });
                const givenUp = new Error('the caller gives up after undoing the cancellation');

                await assert.rejects(
                    run(async (tx) => {
                        await repository.reactivate(booked.id, tx);
                        throw givenUp;
                    }),
                    (error) => error === givenUp,
                );

                const [stays] = await repository.listBySubscription(subscriptionId);
                assert.deepEqual(
                    [stays?.canceledAt, stays?.canceledEffectiveAt],
                    [cancelledAt, endsAt],
                );
            });

            test('a booking written on a transaction is seen on it, and elsewhere only once it commits', async (t) => {
                const scenario = await bookable(t, { locking: false });
                if (!scenario) return;
                const { repository, subscribe, bookingOn, run } = scenario;
                const subscriptionId = await subscribe('tenant-booking-on-its-transaction');

                const { booked, onIt, elsewhere } = await run(async (tx) => {
                    const written = await repository.add(bookingOn(subscriptionId), tx);
                    return {
                        booked: written,
                        onIt: await repository.listActiveBySubscription(
                            subscriptionId,
                            undefined,
                            tx,
                        ),
                        elsewhere: await repository.listActiveBySubscription(subscriptionId),
                    };
                });

                assert.deepEqual(
                    onIt.map(({ id }) => id),
                    [booked.id],
                );
                assert.deepEqual(elsewhere, [], 'another connection saw it before the commit');
                assert.deepEqual(
                    (await repository.listActiveBySubscription(subscriptionId)).map(({ id }) => id),
                    [booked.id],
                    'and sees it after',
                );
            });

            test('a booking written on a transaction is found by its id on it, and elsewhere only once it commits', async (t) => {
                const scenario = await bookable(t, { locking: false });
                if (!scenario) return;
                const { repository, subscribe, bookingOn, run } = scenario;
                const subscriptionId = await subscribe('tenant-booking-found-on-its-transaction');

                const { booked, onIt, elsewhere } = await run(async (tx) => {
                    const written = await repository.add(bookingOn(subscriptionId), tx);
                    return {
                        booked: written,
                        onIt: await repository.findById(written.id, tx),
                        elsewhere: await repository.findById(written.id),
                    };
                });

                assert.equal(onIt?.id, booked.id);
                assert.equal(elsewhere, null, 'another connection found it before the commit');
                assert.equal(
                    (await repository.findById(booked.id))?.id,
                    booked.id,
                    'and finds it after',
                );
            });

            // @requirement SC-BUN-083
            test('a transaction that locks the subscription after a booking was written under the lock reads it', async (t) => {
                const scenario = await bookable(t, { locking: true });
                if (!scenario) return;
                const { repository, subscribe, bookingOn, run, lock } = scenario;
                const tenantId = 'tenant-booking-then-conclusion';
                const subscriptionId = await subscribe(tenantId);

                // Twice: the second round finds the first round's booking beside its own.
                for (const round of [1, 2]) {
                    const written = signal();
                    const first = run(async (tx) => {
                        await lock(tenantId, tx);
                        const booked = await repository.add(bookingOn(subscriptionId), tx);
                        written.reach();
                        await sleep(LOCK_HOLD_MS);
                        return { booked, exit: Date.now() };
                    });
                    // A failing first transaction rejects here rather than leave the wait open.
                    await Promise.race([written.reached, first]);
                    const second = await run(async (tx) => {
                        const asked = Date.now();
                        await lock(tenantId, tx);
                        const enter = Date.now();
                        const read = await repository.listActiveBySubscription(
                            subscriptionId,
                            undefined,
                            tx,
                        );
                        return { asked, enter, read };
                    });
                    const { booked, exit } = await first;

                    assert.ok(
                        second.asked < exit,
                        'premise: the second asked for the lock while the first held it',
                    );
                    assert.ok(
                        second.enter >= exit,
                        `round ${round}: the second entered at ${second.enter}, before the first let go at ${exit}`,
                    );
                    assert.ok(
                        second.read.some(({ id }) => id === booked.id),
                        `round ${round}: the second did not read the booking the first wrote`,
                    );
                    assert.equal(second.read.length, round);
                }
            });

            // @requirement SC-BUN-083
            test('a booking asked for while another transaction holds the subscription lands only after it lets go', async (t) => {
                const scenario = await bookable(t, { locking: true });
                if (!scenario) return;
                const { repository, subscribe, bookingOn, run, lock } = scenario;
                const tenantId = 'tenant-conclusion-then-booking';
                const subscriptionId = await subscribe(tenantId);

                const holding = signal();
                const first = run(async (tx) => {
                    await lock(tenantId, tx);
                    const decidedFrom = await repository.listActiveBySubscription(
                        subscriptionId,
                        undefined,
                        tx,
                    );
                    holding.reach();
                    await sleep(LOCK_HOLD_MS);
                    // A new statement in READ COMMITTED sees whatever was committed
                    // meanwhile: what the first would write its decision beside.
                    const beforeCommit = await repository.listActiveBySubscription(
                        subscriptionId,
                        undefined,
                        tx,
                    );
                    return { decidedFrom, beforeCommit, exit: Date.now() };
                });
                await Promise.race([holding.reached, first]);
                const second = run(async (tx) => {
                    const asked = Date.now();
                    await lock(tenantId, tx);
                    const enter = Date.now();
                    const booked = await repository.add(bookingOn(subscriptionId), tx);
                    return { asked, enter, booked };
                });
                const [held, booking] = await Promise.all([first, second]);

                assert.ok(
                    booking.asked < held.exit,
                    'premise: the booking asked for the lock while the first held it',
                );
                assert.deepEqual(held.decidedFrom, []);
                assert.deepEqual(
                    held.beforeCommit,
                    [],
                    'a booking landed while the first held the lock',
                );
                assert.ok(
                    booking.enter >= held.exit,
                    `the booking entered at ${booking.enter}, before the first let go at ${held.exit}`,
                );
                assert.deepEqual(
                    (await repository.listActiveBySubscription(subscriptionId)).map(({ id }) => id),
                    [booking.booked.id],
                );
            });

            // @requirement SC-BUN-083
            test('two tenants locking their subscriptions at once do not wait for each other', async (t) => {
                const scenario = await bookable(t, { locking: true });
                if (!scenario) return;
                const { repository, subscribe, bookingOn, run, lock } = scenario;
                await subscribe('tenant-lock-a');
                const otherSubscriptionId = await subscribe('tenant-lock-b');

                const holding = signal();
                const first = run(async (tx) => {
                    await lock('tenant-lock-a', tx);
                    holding.reach();
                    await sleep(LOCK_HOLD_MS);
                    return Date.now();
                });
                await Promise.race([holding.reached, first]);
                const other = await run(async (tx) => {
                    const asked = Date.now();
                    const locked = await lock('tenant-lock-b', tx);
                    const enter = Date.now();
                    await repository.add(bookingOn(otherSubscriptionId), tx);
                    return { asked, enter, locked };
                });
                const exit = await first;

                assert.ok(
                    other.asked < exit,
                    "premise: the other tenant asked for its lock while the first held the first tenant's",
                );
                assert.equal(other.locked?.tenantId, 'tenant-lock-b');
                assert.ok(
                    other.enter < exit,
                    `the other tenant entered at ${other.enter}, only once the first let go at ${exit}`,
                );
            });

            /**
             * Runs `write` on another connection while a transaction holds the
             * lock on the tenant's subscription: when it was asked for, when
             * it landed, and when the lock was let go.
             */
            async function besideTheLock<T>(
                scenario: NonNullable<Awaited<ReturnType<typeof bookable>>>,
                tenantId: string,
                write: () => Promise<T>,
            ) {
                const holding = signal();
                const first = scenario.run(async (tx) => {
                    await scenario.lock(tenantId, tx);
                    holding.reach();
                    await sleep(LOCK_HOLD_MS);
                    return Date.now();
                });
                await Promise.race([holding.reached, first]);
                const asked = Date.now();
                const written = await write();
                const landed = Date.now();
                return { asked, landed, exit: await first, written };
            }

            // @requirement SC-COMP-022
            test('a booking that only names a locked subscription is written without waiting for the lock', async (t) => {
                const scenario = await bookable(t, { locking: true });
                if (!scenario) return;
                const { repository, subscribe, bookingOn } = scenario;
                const tenantId = 'tenant-locked-beside-a-booking';
                const subscriptionId = await subscribe(tenantId);

                const {
                    asked,
                    landed,
                    exit,
                    written: booked,
                } = await besideTheLock(scenario, tenantId, () =>
                    repository.add(bookingOn(subscriptionId)),
                );

                assert.ok(
                    asked < exit,
                    'premise: the booking was asked for while the lock was held',
                );
                assert.ok(
                    landed < exit,
                    `the booking landed at ${landed}, only once the lock was let go at ${exit}`,
                );
                assert.deepEqual(
                    (await repository.listActiveBySubscription(subscriptionId)).map(({ id }) => id),
                    [booked.id],
                );
            });

            // @requirement SC-COMP-022
            test('a promo redemption that only names a locked subscription is recorded without waiting for the lock', async (t) => {
                const scenario = await bookable(t, { locking: true });
                if (!scenario) return;
                const { seed, adapter } = harness;
                const redemptions = adapter.promoCodeRedemptionRepository;
                if (!redemptions) {
                    missing(t, 'promoCodeRedemptions');
                    return;
                }
                const tenantId = 'tenant-locked-beside-a-redemption';
                const subscriptionId = await scenario.subscribe(tenantId);
                const { promoCodeId } = await seed.createPromoCode({
                    code: 'BESIDE10',
                    maxRedemptions: null,
                });

                const { asked, landed, exit } = await besideTheLock(scenario, tenantId, () =>
                    redemptions.create({
                        promoCodeId,
                        subscriptionId,
                        tenantId,
                        appliedValueType: 'PERCENT',
                        appliedValue: '10.00',
                        appliedDurationType: 'ONCE',
                        appliedDurationValue: null,
                        startsAt: new Date('2026-01-01T00:00:00.000Z'),
                        endsAt: new Date('2026-02-01T00:00:00.000Z'),
                    }),
                );

                assert.ok(
                    asked < exit,
                    'premise: the redemption was asked for while the lock was held',
                );
                assert.ok(
                    landed < exit,
                    `the redemption landed at ${landed}, only once the lock was let go at ${exit}`,
                );
            });

            // @requirement SC-COMP-022
            test('a write of the locked subscription itself waits for the lock', async (t) => {
                const scenario = await bookable(t, { locking: true });
                if (!scenario) return;
                const writer = harness.adapter.tenantSubscriptionWrite;
                if (!writer) {
                    missing(t, 'atomicPlanBinding');
                    return;
                }
                const { subscribe, run, lock } = scenario;
                const tenantId = 'tenant-locked-against-a-write';
                await subscribe(tenantId);

                const holding = signal();
                const first = run(async (tx) => {
                    await lock(tenantId, tx);
                    holding.reach();
                    await sleep(LOCK_HOLD_MS);
                    return Date.now();
                });
                await Promise.race([holding.reached, first]);
                const asked = Date.now();
                await writer.cancelSubscription(tenantId, {
                    canceledAt: new Date('2026-02-01T00:00:00.000Z'),
                    effectiveAt: new Date('2099-01-01T00:00:00.000Z'),
                    terminateNow: false,
                });
                const written = Date.now();
                const exit = await first;

                assert.ok(asked < exit, 'premise: the write was asked for while the lock was held');
                assert.ok(
                    written >= exit,
                    `the write landed at ${written}, before the lock was let go at ${exit}`,
                );
            });
        });

        // @requirement SC-BUN-084
        describe('an end decided for where a booking was read', () => {
            const SWITCH_AT = new Date('2026-09-01T00:00:00.000Z');
            const LATER_SWITCH_AT = new Date('2026-10-01T00:00:00.000Z');

            /**
             * A running booking on one add-on version, and the writes that make
             * it stand elsewhere; undefined where the store cannot move it or
             * schedule a switch.
             */
            async function switchableBooking(t: TestContext, tenantId: string) {
                const repository = harness.adapter.subscriptionBundleRepository;
                const { seed } = harness;
                if (!repository?.moveToVersion || !seed.createBundleVersion) {
                    missing(t, 'bookingsMoved');
                    return undefined;
                }
                if (!repository.scheduleVersion || !repository.unscheduleVersion) {
                    missing(t, 'bookingsScheduled');
                    return undefined;
                }
                const moveToVersion = repository.moveToVersion.bind(repository);
                const scheduleVersion = repository.scheduleVersion.bind(repository);
                const unscheduleVersion = repository.unscheduleVersion.bind(repository);
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'READ_ADD_ON',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const from = await seed.createBundleVersion({
                    bundleKey: 'READ_ON',
                    features: ['REPORTS'],
                });
                const to = await seed.createBundleVersion({
                    bundleKey: 'MOVED_ON',
                    features: ['REPORTS'],
                });
                const { subscriptionId } = await seed.createSubscription({
                    tenantId,
                    plan: 'READ_ADD_ON',
                    planVersionId,
                });
                const booking = await repository.add({
                    subscriptionId,
                    bundleVersionId: from.bundleVersionId,
                    agreement: null,
                    startedAt: new Date('2026-02-01T00:00:00.000Z'),
                    minimumTermEndsAt: null,
                });
                return {
                    repository,
                    id: booking.id,
                    /** The booking as it stands now: what a caller reads before it decides. */
                    read: async () => {
                        const found = await repository.findById(booking.id);
                        assert.ok(found, 'the booking is there');
                        return found;
                    },
                    move: () => moveToVersion(booking.id, from.bundleVersionId, to.bundleVersionId),
                    schedule: (effectiveAt: Date) =>
                        scheduleVersion(booking.id, {
                            from: from.bundleVersionId,
                            to: to.bundleVersionId,
                            effectiveAt,
                            agreement: AGREEMENT,
                        }),
                    unschedule: () => unscheduleVersion(booking.id, to.bundleVersionId),
                };
            }

            type SwitchableBooking = NonNullable<Awaited<ReturnType<typeof switchableBooking>>>;

            /**
             * The ways a booking comes to stand elsewhere than it was read: what
             * it had before the read, and what another request wrote after it.
             */
            const ELSEWHERE: ReadonlyArray<{
                what: string;
                before?: (booking: SwitchableBooking) => Promise<unknown>;
                after: (booking: SwitchableBooking) => Promise<unknown>;
            }> = [
                { what: 'moved to another version', after: (booking) => booking.move() },
                { what: 'given a switch', after: (booking) => booking.schedule(SWITCH_AT) },
                {
                    what: 'rid of its switch',
                    before: (booking) => booking.schedule(SWITCH_AT),
                    after: (booking) => booking.unschedule(),
                },
                {
                    what: 'given its switch for another moment',
                    before: (booking) => booking.schedule(SWITCH_AT),
                    after: async (booking) => {
                        await booking.unschedule();
                        await booking.schedule(LATER_SWITCH_AT);
                    },
                },
            ];

            const CANCELLATION = {
                canceledAt: new Date('2026-05-10T00:00:00.000Z'),
                canceledEffectiveAt: new Date('2026-06-01T00:00:00.000Z'),
            };

            /** Where a booking can stand when it is read: no switch, or one for a moment. */
            const READ_ON: ReadonlyArray<{
                what: string;
                before?: (booking: SwitchableBooking) => Promise<unknown>;
            }> = [
                { what: 'without a switch' },
                {
                    what: 'with the switch it was read with',
                    before: (booking) => booking.schedule(SWITCH_AT),
                },
            ];

            for (const { what, before } of READ_ON) {
                test(`a cancellation for where the booking was read is written while it stands there, ${what}`, async (t) => {
                    const booking = await switchableBooking(t, 'tenant-cancel-where-read');
                    if (!booking) return;
                    await before?.(booking);
                    const read = await booking.read();

                    const cancelled = await booking.repository.cancel(booking.id, {
                        ...CANCELLATION,
                        whileOn: read,
                    });

                    assert.equal(
                        cancelled.canceledEffectiveAt?.toISOString(),
                        CANCELLATION.canceledEffectiveAt.toISOString(),
                    );
                });
            }

            for (const { what, before, after } of ELSEWHERE) {
                test(`a cancellation for where the booking was read is refused once it was ${what}, and writes nothing`, async (t) => {
                    const booking = await switchableBooking(t, 'tenant-cancel-elsewhere');
                    if (!booking) return;
                    await before?.(booking);
                    const read = await booking.read();
                    await after(booking);
                    const standing = await booking.read();

                    // Twice: a second try from the same read is refused the same way.
                    for (const attempt of [1, 2]) {
                        await assert.rejects(
                            () =>
                                booking.repository.cancel(booking.id, {
                                    ...CANCELLATION,
                                    whileOn: read,
                                }),
                            refusedAs(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_VERSION_MOVED, {
                                subscriptionBundleId: booking.id,
                            }),
                            `attempt ${attempt}`,
                        );
                    }
                    assert.deepEqual(await booking.read(), standing, 'nothing of it changed');
                });
            }

            test('a booking cancelled and moved since it was read is refused as cancelled', async (t) => {
                const booking = await switchableBooking(t, 'tenant-cancel-cancelled-and-moved');
                if (!booking) return;
                const read = await booking.read();
                await booking.repository.cancel(booking.id, CANCELLATION);
                await booking.move();

                await assert.rejects(
                    () =>
                        booking.repository.cancel(booking.id, {
                            canceledAt: new Date('2026-05-11T00:00:00.000Z'),
                            canceledEffectiveAt: new Date('2026-07-01T00:00:00.000Z'),
                            whileOn: read,
                        }),
                    refusedAs(BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_ALREADY_CANCELLED, {
                        subscriptionBundleId: booking.id,
                    }),
                );
            });

            /** Cancels `booking` for a later date, as `endNow` expects to find it. */
            async function cancelledForLater(booking: SwitchableBooking) {
                await booking.repository.cancel(booking.id, CANCELLATION);
                return CANCELLATION.canceledEffectiveAt;
            }

            for (const { what, before } of READ_ON) {
                test(`an end at once for where the booking was read is written while it stands there, ${what}`, async (t) => {
                    const booking = await switchableBooking(t, 'tenant-end-where-read');
                    if (!booking) return;
                    const endNow = booking.repository.endNow?.bind(booking.repository);
                    if (!endNow) {
                        missing(t, 'bookingsEndedNow');
                        return;
                    }
                    const declared = await cancelledForLater(booking);
                    await before?.(booking);
                    const read = await booking.read();
                    const at = new Date('2026-05-12T14:30:00.250Z');

                    const ended = await endNow(booking.id, {
                        at,
                        expectedCanceledEffectiveAt: declared,
                        whileOn: read,
                    });

                    assert.equal(ended?.canceledEffectiveAt?.toISOString(), at.toISOString());
                });
            }

            for (const { what, before, after } of ELSEWHERE) {
                test(`an end at once for where the booking was read claims nothing once it was ${what}`, async (t) => {
                    const booking = await switchableBooking(t, 'tenant-end-elsewhere');
                    if (!booking) return;
                    const endNow = booking.repository.endNow?.bind(booking.repository);
                    if (!endNow) {
                        missing(t, 'bookingsEndedNow');
                        return;
                    }
                    const declared = await cancelledForLater(booking);
                    await before?.(booking);
                    const read = await booking.read();
                    await after(booking);
                    const standing = await booking.read();

                    assert.equal(
                        await endNow(booking.id, {
                            at: new Date('2026-05-12T14:30:00.250Z'),
                            expectedCanceledEffectiveAt: declared,
                            whileOn: read,
                        }),
                        null,
                    );
                    assert.deepEqual(await booking.read(), standing, 'nothing of it changed');
                });
            }
        });

        describe('subscriptions read by id', () => {
            test('are each read with the tenant they belong to, and an unknown id is left out', async (t) => {
                const usage = harness.adapter.subscriptionUsage;
                if (!usage?.listByIds) {
                    missing(t, 'subscriptionsById');
                    return;
                }
                const { seed } = harness;
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'BY_ID',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                const a = await seed.createSubscription({
                    tenantId: 'tenant-by-id-a',
                    plan: 'BY_ID',
                    planVersionId,
                });
                const b = await seed.createSubscription({
                    tenantId: 'tenant-by-id-b',
                    plan: 'BY_ID',
                    planVersionId,
                    status: 'CANCELED',
                });
                await seed.createSubscription({
                    tenantId: 'tenant-by-id-c',
                    plan: 'BY_ID',
                    planVersionId,
                });

                const read = await usage.listByIds([
                    b.subscriptionId,
                    a.subscriptionId,
                    'no-such-subscription',
                ]);
                assert.deepEqual(
                    read.map((row) => `${row.tenantId}/${row.subscription.id}`).sort(),
                    [
                        `tenant-by-id-a/${a.subscriptionId}`,
                        `tenant-by-id-b/${b.subscriptionId}`,
                    ].sort(),
                );
                assert.ok(
                    read.every((row) => row.subscription.planVersion?.id === planVersionId),
                    'each read with the version it is on',
                );
                assert.deepEqual(await usage.listByIds([]), []);
            });
        });

        // @requirement SC-SUB-052
        describe('the calendar a subscription is billed in', () => {
            test('is read back as the time zone stored with the billing day, and as null where none is', async (t) => {
                const usage = harness.adapter.subscriptionUsage;
                if (!usage) {
                    missing(t, 'subscriptionUsage');
                    return;
                }
                const { seed } = harness;
                const { planVersionId } = await seed.createPlanVersion({
                    planKey: 'IN_A_ZONE',
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                await seed.createSubscription({
                    tenantId: 'tenant-billed-in-berlin',
                    plan: 'IN_A_ZONE',
                    planVersionId,
                    billingTimeZone: 'Europe/Berlin',
                });
                await seed.createSubscription({
                    tenantId: 'tenant-billed-in-no-zone',
                    plan: 'IN_A_ZONE',
                    planVersionId,
                });

                // `null`, not left out: the port requires the field, so that an
                // adapter which never reads the column cannot pass for one that
                // found it empty.
                assert.deepEqual(
                    [
                        (await usage.findForTenant('tenant-billed-in-berlin'))?.billingTimeZone,
                        (await usage.findForTenant('tenant-billed-in-no-zone'))?.billingTimeZone,
                    ],
                    ['Europe/Berlin', null],
                );
                if (usage.listBoundToVersion) {
                    const listed = await usage.listBoundToVersion(planVersionId);
                    assert.deepEqual(
                        listed
                            .sort((a, b) => a.tenantId.localeCompare(b.tenantId))
                            .map((row) => [row.tenantId, row.subscription.billingTimeZone]),
                        [
                            ['tenant-billed-in-berlin', 'Europe/Berlin'],
                            ['tenant-billed-in-no-zone', null],
                        ],
                        'and the same in a list of the version',
                    );
                }
            });
        });

        describe('the version a subscription is bound to', () => {
            test('is read back with its own features, not those of the version on sale', async (t) => {
                const usage = harness.adapter.subscriptionUsage;
                if (!usage) {
                    missing(t, 'subscriptionUsage');
                    return;
                }
                const { seed } = harness;
                const bound = await seed.createPlanVersion({
                    planKey: 'BOUND_FEATURES',
                    version: 1,
                    quotas: {},
                    features: ['DMS', 'CALENDAR'],
                    published: true,
                    superseded: true,
                });
                await seed.createPlanVersion({
                    planKey: 'BOUND_FEATURES',
                    version: 2,
                    quotas: {},
                    features: ['DMS', 'CALENDAR', 'AUDIT_TRAIL'],
                    published: true,
                });
                const { subscriptionId } = await seed.createSubscription({
                    tenantId: 'tenant-bound-features',
                    plan: 'BOUND_FEATURES',
                    planVersionId: bound.planVersionId,
                });

                const featuresOf = (record: SubscriptionUsageRecord | null | undefined) =>
                    [...(record?.planVersion.features ?? [])].sort();
                const read = await usage.findForTenant('tenant-bound-features');
                assert.equal(read?.planVersion.id, bound.planVersionId);
                assert.deepEqual(featuresOf(read), ['CALENDAR', 'DMS']);
                if (usage.listBoundToVersion) {
                    const [listed] = await usage.listBoundToVersion(bound.planVersionId);
                    assert.deepEqual(
                        featuresOf(listed?.subscription),
                        ['CALENDAR', 'DMS'],
                        'and the same in a list of the version',
                    );
                }
                if (usage.listByIds) {
                    const [byId] = await usage.listByIds([subscriptionId]);
                    assert.deepEqual(
                        featuresOf(byId?.subscription),
                        ['CALENDAR', 'DMS'],
                        'and the same when read by id',
                    );
                }
                if (usage.listBoundToEarlierVersions) {
                    const [earlier] = await usage.listBoundToEarlierVersions('BOUND_FEATURES', 2);
                    assert.deepEqual(
                        featuresOf(earlier?.subscription),
                        ['CALENDAR', 'DMS'],
                        'and the same in a list of the subscriptions on an earlier version',
                    );
                }
            });
        });

        describe('the calendar a window is opened in', () => {
            /** Half past midnight on 31 January in Berlin, still 30 January in UTC. */
            const NIGHT = new Date('2027-01-30T23:30:00.000Z');
            /** Half past midnight on 28 February in Berlin: a month on there. */
            const MONTH_ON = new Date('2027-02-27T23:30:00.000Z');
            const BERLIN = 'Europe/Berlin';

            /** A subscription to `IN_A_WINDOW` with no window and no zone, and the ports that write and read it. */
            async function subscribed(t: TestContext, tenantId: string) {
                const writer = harness.adapter.tenantSubscriptionWrite;
                const usage = harness.adapter.subscriptionUsage;
                if (!writer) {
                    missing(t, 'atomicPlanBinding');
                    return null;
                }
                if (!usage) {
                    missing(t, 'subscriptionUsage');
                    return null;
                }
                const { planVersionId } = await harness.seed.createPlanVersion({
                    planKey: `IN_A_WINDOW_${tenantId}`,
                    version: 1,
                    quotas: {},
                    features: [],
                    published: true,
                });
                await harness.seed.createSubscription({
                    tenantId,
                    plan: `IN_A_WINDOW_${tenantId}`,
                    planVersionId,
                    billingCycle: 'MONTHLY',
                });
                return { writer, usage, plan: `IN_A_WINDOW_${tenantId}` };
            }

            /** The plan change that keeps the plan and its version, opening `window` in `timeZone`. */
            const keepingThePlan = (
                plan: string,
                timeZone: string,
                window: { start: Date; end: Date } | null,
            ): ImmediatePlanChangeInput => ({
                planId: plan,
                cycle: 'MONTHLY',
                periodStart: window?.start ?? null,
                periodEnd: window?.end ?? null,
                timeZone,
                nextStatus: null,
                expectedCanceledAt: null,
                keepsBoundVersion: true,
                quotedPlanVersionId: null,
            });

            /** The window and the calendar the row records, as a reader is told them. */
            const calendarOf = (row: SubscriptionUsageRecord | null) => [
                row?.currentPeriodStart?.toISOString() ?? null,
                row?.currentPeriodEnd?.toISOString() ?? null,
                row?.billingAnchorDay ?? null,
                row?.billingTimeZone ?? null,
            ];

            const OPENED_IN_BERLIN = [NIGHT.toISOString(), MONTH_ON.toISOString(), 31, BERLIN];

            /**
             * The take-back of `change` over a row read as `read`, which had no
             * window: its period, day and zone written back as read, claimed
             * only while the row is as `change` left it.
             */
            const takingBack = (
                read: SubscriptionUsageRecord,
                change: ImmediatePlanChangeInput,
            ): ImmediatePlanChangeInput => {
                const before: PlanChangeColumns = {
                    plan: read.plan,
                    billingCycle: read.billingCycle,
                    status: read.status,
                    currentPeriodStart: read.currentPeriodStart,
                    currentPeriodEnd: read.currentPeriodEnd,
                    billingAnchorDay: read.billingAnchorDay ?? null,
                    billingTimeZone: read.billingTimeZone,
                    scheduledChange: NO_SCHEDULED_CHANGE,
                };
                return {
                    ...keepingThePlan(read.plan, BERLIN, null),
                    putsBack: {
                        status: before.status,
                        currentPeriodStart: before.currentPeriodStart,
                        currentPeriodEnd: before.currentPeriodEnd,
                        billingAnchorDay: before.billingAnchorDay ?? null,
                        billingTimeZone: before.billingTimeZone,
                        scheduledChange: NO_SCHEDULED_CHANGE,
                        asChanged: subscriptionAsChanged(before, change),
                    },
                };
            };

            // @requirement SC-SUB-051
            test('by a plan change is billed on the day it opens in that zone, and records the zone', async (t) => {
                const tenantId = 'tenant-opened-by-a-change';
                const given = await subscribed(t, tenantId);
                if (!given) return;

                const change = await given.writer.changePlanImmediate(
                    tenantId,
                    keepingThePlan(given.plan, BERLIN, { start: NIGHT, end: MONTH_ON }),
                );

                assert.equal(change.claimed, true);
                assert.deepEqual(
                    calendarOf(await given.usage.findForTenant(tenantId)),
                    OPENED_IN_BERLIN,
                );
            });

            // @requirement SC-SUB-051
            test('by an activation the store makes whole', async (t) => {
                const tenantId = 'tenant-opened-by-an-activation';
                const given = await subscribed(t, tenantId);
                if (!given) return;
                if (!given.writer.applyOnboardingSelection) {
                    missing(t, 'atomicOnboarding');
                    return;
                }

                await given.writer.applyOnboardingSelection(
                    tenantId,
                    {
                        planId: given.plan,
                        cycle: 'MONTHLY',
                        periodStart: NIGHT,
                        periodEnd: MONTH_ON,
                        timeZone: BERLIN,
                        nextStatus: 'ACTIVE',
                        expectedCanceledAt: null,
                    },
                    null,
                );

                assert.deepEqual(
                    calendarOf(await given.usage.findForTenant(tenantId)),
                    OPENED_IN_BERLIN,
                );
            });

            // @requirement SC-SUB-052
            test('is left as it is by a write that opens none, whatever zone it names', async (t) => {
                const tenantId = 'tenant-window-left-as-it-is';
                const given = await subscribed(t, tenantId);
                if (!given) return;
                await given.writer.changePlanImmediate(
                    tenantId,
                    keepingThePlan(given.plan, BERLIN, { start: NIGHT, end: MONTH_ON }),
                );

                const change = await given.writer.changePlanImmediate(
                    tenantId,
                    keepingThePlan(given.plan, 'America/New_York', null),
                );

                assert.equal(change.claimed, true);
                assert.deepEqual(
                    calendarOf(await given.usage.findForTenant(tenantId)),
                    OPENED_IN_BERLIN,
                );
            });

            // @requirement SC-SUB-052
            test('is taken back with the change, to a row that recorded no zone', async (t) => {
                const tenantId = 'tenant-window-taken-back';
                const given = await subscribed(t, tenantId);
                if (!given) return;
                const read = await given.usage.findForTenant(tenantId);
                assert.ok(read);
                const change = keepingThePlan(given.plan, BERLIN, { start: NIGHT, end: MONTH_ON });
                await given.writer.changePlanImmediate(tenantId, change);

                const takenBack = await given.writer.changePlanImmediate(
                    tenantId,
                    takingBack(read, change),
                );

                assert.equal(takenBack.claimed, true);
                assert.deepEqual(calendarOf(await given.usage.findForTenant(tenantId)), [
                    null,
                    null,
                    null,
                    null,
                ]);
            });

            test('is not taken back over the same window opened since in another zone', async (t) => {
                const tenantId = 'tenant-window-opened-again';
                const given = await subscribed(t, tenantId);
                if (!given) return;
                const read = await given.usage.findForTenant(tenantId);
                assert.ok(read);
                const change = keepingThePlan(given.plan, BERLIN, { start: NIGHT, end: MONTH_ON });
                await given.writer.changePlanImmediate(tenantId, change);
                // Half past midnight on 31 January in Paris too: the same
                // period and the same day, only the zone differs.
                await given.writer.changePlanImmediate(
                    tenantId,
                    keepingThePlan(given.plan, 'Europe/Paris', { start: NIGHT, end: MONTH_ON }),
                );

                const takenBack = await given.writer.changePlanImmediate(
                    tenantId,
                    takingBack(read, change),
                );

                assert.equal(takenBack.claimed, false);
                assert.deepEqual(calendarOf(await given.usage.findForTenant(tenantId)), [
                    NIGHT.toISOString(),
                    MONTH_ON.toISOString(),
                    31,
                    'Europe/Paris',
                ]);
            });
        });

        // -------------------------------------------------------------
        // A returning customer's subscriber joined into the one it had
        // -------------------------------------------------------------

        /**
         * Whether `error`, or an error it was caused by, is the guard refusing a
         * row for a joined subscriber: one driver throws the database's error, the
         * other wraps it in one that names the query.
         */
        const refusedAsJoined = (error: unknown): boolean => {
            for (let at: unknown = error; at instanceof Error; at = at.cause) {
                if (at.message.includes('joined into another subscriber')) return true;
            }
            return false;
        };

        /** A check of `vatId` the service confirmed at `at`. */
        const confirmedCheck = (vatId: string, at: string): VatIdCheck => ({
            vatId,
            checkedAt: new Date(at),
            valid: true,
            service: 'VIES',
            confirmation: { requestIdentifier: `WAPI-${vatId}` },
        });

        /**
         * One legal entity twice: the earlier subscriber, its tenant gone and
         * its payment method still in use, and the one sign-up created for the
         * new tenant, with a check of its VAT id, a payment method, the gateway's
         * form for the next one still open, a contract and its charges, an
         * invoice and its payment — rows in most tables that name a subscriber,
         * each with its foreign keys real. Null where the adapter lacks a member
         * a join or this fixture needs.
         */
        async function aReturningCustomer(t: TestContext, key: string) {
            const joins = harness.adapter.subscriberJoinRepository;
            const subscribers = harness.adapter.subscriberRepository;
            const methods = harness.adapter.subscriberPaymentMethodRepository;
            const closeTenantLink = harness.seed.closeTenantLink?.bind(harness.seed);
            if (
                !joins ||
                !subscribers ||
                !methods ||
                !closeTenantLink ||
                !CONTRACT_GAPS.subscriberJoins.present(harness)
            ) {
                missing(t, 'subscriberJoins');
                return null;
            }
            const earlier = await subscribers.createForTenant(
                subscriberFor(`${key}-old`, 'Muster GmbH'),
            );
            const returning = await subscribers.createForTenant({
                ...subscriberFor(`${key}-new`, 'Muster GmbH'),
                vatId: 'DE123456789',
                addressLine1: 'Neue Straße 1',
                postalCode: '10115',
                city: 'Berlin',
                country: 'DE',
                invoiceEmail: 'billing@muster.example',
                business: true,
            });
            assert.ok(earlier && returning, 'a subscriber was not created');
            await closeTenantLink(earlier.id, new Date('2026-03-31T00:00:00.000Z'));
            await methods.recordConfirmed(
                paymentMethodFor(earlier.id, `pm_${key}_old`, '2025-06-01T00:00:00.000Z'),
            );
            await methods.recordConfirmed(
                paymentMethodFor(returning.id, `pm_${key}_new`, '2026-11-02T00:00:00.000Z'),
            );
            await methods.recordSetup({
                subscriberId: returning.id,
                gatewayAccount: 'stripe-main',
                sessionRef: `cs_${key}`,
                customerRef: `cus_${key}`,
                startedAt: new Date('2026-11-02T12:00:00.000Z'),
            });
            const check = await subscribers.recordVatIdCheck(
                returning.id,
                confirmedCheck('DE123456789', '2026-11-02T08:30:00.000Z'),
            );
            assert.equal(
                check?.current?.id,
                check?.recorded.id,
                'the check of the VAT id does not count',
            );
            const account = await payable(t, `${key}-new`, 1, { subscriberId: returning.id });
            if (!account) return null;
            const paid = await account.payments.recordPayment(
                account.paymentOf(account.attempts[0]!, `pi_${key}`, account.grosses[0]!),
            );
            assert.ok(paid, 'the payment was not recorded');
            /** The join `planSubscriberJoin` decides from `state`, as the platform writes it. */
            const writeOf = (state: SubscriberJoinState): SubscriberJoinWrite => ({
                plan: planSubscriberJoin(state),
                reason: 'Returning customer, confirmed by phone',
                joinedBy: 'web:operator@example.com:admin',
                joinedAt: new Date('2026-11-03T09:00:00.000Z'),
                digest: 'f'.repeat(64),
            });
            return { joins, subscribers, methods, earlier, returning, account, writeOf };
        }

        // @requirement SC-ADM-027
        test('a join holds both subscribers and reads what the one joined holds', async (t) => {
            const customer = await aReturningCustomer(t, 'tenant-join-read');
            if (!customer) return;
            const { joins, earlier, returning } = customer;

            const state = await harness.adapter.transactionRunner.run((tx) =>
                joins.hold(returning.id, earlier.id, tx),
            );

            assert.ok(state, 'a join did not find both subscribers');
            assert.deepEqual(
                [state.from.links.map((link) => link.unlinkedAt), state.into.links.length],
                [[null], 1],
            );
            assert.notEqual(
                state.into.links[0]!.unlinkedAt,
                null,
                'the earlier link reads as live',
            );
            assert.deepEqual([state.from.joinedIntoId, state.into.joinedIntoId], [null, null]);
            assert.equal(state.from.countingVatIdCheck?.vatId, 'DE123456789');
            assert.equal(state.into.countingVatIdCheck, null);
            assert.deepEqual(
                [state.from.paymentMethodsInUse, state.into.paymentMethodsInUse],
                [1, 1],
            );
            assert.equal(state.moving.subscriber_tenants, 1);
            assert.equal(state.moving.subscriber_vat_id_checks, 1);
            assert.equal(state.moving.subscriber_payment_methods, 1);
            assert.equal(state.moving.subscriber_payment_method_setups, 1);
            assert.equal(state.moving.subscription_contracts, 1);
            assert.equal(state.moving.subscription_invoices, 1);
            assert.equal(state.moving.subscriber_payments, 1);
            assert.ok((state.moving.subscriber_ledger_entries ?? 0) > 0, 'no charge counted');
            assert.equal(
                await harness.adapter.transactionRunner.run((tx) =>
                    joins.hold(returning.id, 'no-such-subscriber', tx),
                ),
                null,
            );
        });

        // @requirement SC-PRIV-018
        test('a join reads the deletions of either subscriber begun and not closed', async (t) => {
            const customer = await aReturningCustomer(t, 'tenant-join-deleting');
            if (!customer) return;
            const deletions = harness.adapter.tenantDeletions;
            if (!deletions || !CONTRACT_GAPS.tenantDeletions.present(harness)) {
                missing(t, 'tenantDeletions');
                return;
            }
            const { joins, earlier, returning } = customer;
            const underWay = () =>
                harness.adapter.transactionRunner.run(async (tx) => {
                    const state = await joins.hold(returning.id, earlier.id, tx);
                    assert.ok(state, 'a join did not find both subscribers');
                    return [state.from.deletionsUnderWay, state.into.deletionsUnderWay];
                });
            assert.deepEqual(await underWay(), [0, 0]);

            const begun = await deletions.begin({
                tenantId: 'tenant-join-deleting-old',
                subscriberId: earlier.id,
                subscriptionId: 'sub-join-deleting-old',
                subscriptionEndId: 'end-join-deleting-old',
                deletesOn: '2026-04-30',
                exportOfferedFrom: new Date('2026-03-31T00:00:00.000Z'),
                exportBlockedBySuspension: false,
                keep: [],
                startedAt: new Date('2026-04-29T22:00:00.000Z'),
                stores: [{ store: 'data', position: 0 }],
            });
            assert.ok(begun, 'the deletion did not begin');
            assert.deepEqual(await underWay(), [0, 1]);

            assert.equal(
                await deletions.close(begun.id, new Date('2026-04-30T09:00:00.000Z')),
                true,
            );
            assert.deepEqual(
                await underWay(),
                [0, 0],
                'a deletion closed still reads as under way',
            );
        });

        // @requirement SC-ADM-027
        // @requirement SC-ADM-050
        test('a join moves every row, writes what was decided, and records itself', async (t) => {
            const customer = await aReturningCustomer(t, 'tenant-join-move');
            if (!customer) return;
            const { joins, subscribers, methods, earlier, returning, account, writeOf } = customer;

            const recorded = await harness.adapter.transactionRunner.run(async (tx) => {
                const state = await joins.hold(returning.id, earlier.id, tx);
                assert.ok(state);
                return { state, join: await joins.join(writeOf(state), tx) };
            });

            const after = await harness.adapter.transactionRunner.run((tx) =>
                joins.hold(returning.id, earlier.id, tx),
            );
            assert.ok(after);
            assert.equal(after.from.joinedIntoId, earlier.id);
            assert.ok(
                Object.values(after.moving).every((count) => count === 0),
                `rows stayed at the subscriber joined: ${JSON.stringify(after.moving)}`,
            );
            assert.equal(
                (await subscribers.findByTenantId('tenant-join-move-new'))?.id,
                earlier.id,
            );
            assert.deepEqual(
                (await subscribers.listTenantLinks(earlier.id)).map((link) => link.tenantId),
                ['tenant-join-move-new', 'tenant-join-move-old'],
            );
            const active = await methods.findActive(earlier.id);
            assert.equal(active?.paymentMethodRef, 'pm_tenant-join-move_new');
            assert.equal(after.into.paymentMethodsInUse, 1);
            // Its payment is listed for the subscriber it was joined into,
            // with the end of its reversal period, and no longer for itself.
            assert.deepEqual(
                (await account.payments.listBySubscriber(earlier.id)).map((each) => [
                    each.gatewayRef,
                    each.reversibleUntil,
                ]),
                [['pi_tenant-join-move', REVERSIBLE_UNTIL]],
            );
            assert.deepEqual(await account.payments.listBySubscriber(returning.id), []);
            // The gateway's form opened before the join is completed for the
            // subscriber it was joined into, and no longer for the one it was opened for.
            const setup = { gatewayAccount: 'stripe-main', sessionRef: 'cs_tenant-join-move' };
            const completedAt = new Date('2026-11-03T10:00:00.000Z');
            assert.equal(
                await methods.completeSetup({ ...setup, subscriberId: returning.id }, completedAt),
                false,
            );
            assert.equal(
                await methods.completeSetup({ ...setup, subscriberId: earlier.id }, completedAt),
                true,
                'the open setup did not move with the join',
            );

            const into = await subscribers.findById(earlier.id);
            assert.deepEqual(
                [into?.addressLine1, into?.city, into?.invoiceEmail, into?.business, into?.vatId],
                ['Neue Straße 1', 'Berlin', 'billing@muster.example', true, 'DE123456789'],
            );
            // The subscriber joined keeps no contact but the country: nothing
            // could reduce it to what its documents need afterwards.
            const from = await subscribers.findById(returning.id);
            assert.deepEqual(
                [
                    from?.addressLine1,
                    from?.addressLine2,
                    from?.postalCode,
                    from?.city,
                    from?.invoiceEmail,
                    from?.country,
                    from?.legalName,
                ],
                [null, null, null, null, null, 'DE', 'Muster GmbH'],
            );
            const [correction] = await subscribers.listCorrections(earlier.id);
            assert.deepEqual(
                [correction?.corrected, correction?.reason, correction?.correctedBy],
                [
                    { vatId: 'DE123456789' },
                    'Returning customer, confirmed by phone',
                    'web:operator@example.com:admin',
                ],
            );
            const [change] = await subscribers.listTaxOriginChanges(earlier.id);
            assert.deepEqual(
                [change?.changed, change?.reason],
                [
                    { country: 'DE', business: true, vatId: 'DE123456789' },
                    'Returning customer, confirmed by phone',
                ],
            );
            assert.equal(
                (await subscribers.findCurrentVatIdCheck(earlier.id))?.vatId,
                'DE123456789',
                'the check made at sign-up does not count for the number taken over',
            );
            assert.equal(await subscribers.findCurrentVatIdCheck(returning.id), null);
            const invoice = await account.invoices.findById(account.ids[0]!);
            assert.equal(invoice?.subscriberId, earlier.id);
            assert.equal(await account.payments.owedBy(account.ids[0]!), 0);

            assert.deepEqual(
                (await joins.listFor([returning.id])).map((join) => [
                    join.fromSubscriberId,
                    join.intoSubscriberId,
                    join.reason,
                    join.joinedAt.toISOString(),
                ]),
                [
                    [
                        returning.id,
                        earlier.id,
                        'Returning customer, confirmed by phone',
                        '2026-11-03T09:00:00.000Z',
                    ],
                ],
            );
            assert.deepEqual(recorded.join.moved, recorded.state.moving);
            assert.deepEqual(
                (await joins.listFor([earlier.id])).map((join) => join.id),
                [recorded.join.id],
            );
        });

        // @requirement SC-ADM-050
        test('a join moves the records of the deleted tenants with the rest', async (t) => {
            const customer = await aReturningCustomer(t, 'tenant-join-deleted');
            if (!customer) return;
            const store = await aDeletionStore(t);
            if (!store) return;
            const { joins, earlier, returning, writeOf } = customer;
            const { deletions, deletionOf } = store;
            const begun = await deletions.begin(
                deletionOf({ tenantId: 'tenant-join-deleted-gone', subscriberId: returning.id }),
            );
            assert.ok(begun);

            await harness.adapter.transactionRunner.run(async (tx) => {
                const state = await joins.hold(returning.id, earlier.id, tx);
                assert.ok(state);
                assert.equal(state.moving.subscriber_tenant_deletions, 1);
                await joins.join(writeOf(state), tx);
            });

            assert.deepEqual(await deletions.findForSubscriber(earlier.id), [
                { ...begun, subscriberId: earlier.id },
            ]);
            assert.deepEqual(await deletions.findForSubscriber(returning.id), []);
        });

        // @requirement SC-ADM-027
        // @requirement SC-ADM-050
        test('a subscriber joined is given nothing afterwards', async (t) => {
            const customer = await aReturningCustomer(t, 'tenant-join-after');
            if (!customer) return;
            const { joins, subscribers, earlier, returning, account, writeOf } = customer;
            await harness.adapter.transactionRunner.run(async (tx) => {
                const state = await joins.hold(returning.id, earlier.id, tx);
                assert.ok(state);
                await joins.join(writeOf(state), tx);
            });

            await assert.rejects(
                account.ledger.recordCharges([account.charge(monthly(6))]),
                refusedAsJoined,
            );
            await assert.rejects(
                subscribers.recordVatIdCheck(
                    returning.id,
                    confirmedCheck('DE123456789', '2026-11-04T08:30:00.000Z'),
                ),
                refusedAsJoined,
            );
            // Nor a change of its own row, which no table that names it would see.
            await assert.rejects(
                subscribers.updateContact(returning.id, { city: 'Potsdam' }, TENANT_USER),
                refusedAsJoined,
            );
            // The join left it no contact, and the refused change wrote none.
            assert.equal((await subscribers.findById(returning.id))?.city, null);
        });

        // @requirement SC-ADM-027
        // @requirement SC-ADM-050
        test('a write that read the subscriber before a join waits for it, and is refused', async (t) => {
            if (!harness.adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const customer = await aReturningCustomer(t, 'tenant-join-race');
            if (!customer) return;
            const { joins, subscribers, earlier, returning, account, writeOf } = customer;
            const late: Promise<unknown>[] = [];
            let ended = 0;

            await harness.adapter.transactionRunner.run(async (tx) => {
                const state = await joins.hold(returning.id, earlier.id, tx);
                assert.ok(state);
                // A charge run, and the tenant's user changing the address, both
                // having read the tenant's subscriber before the join.
                late.push(
                    account.ledger.recordCharges([account.charge(monthly(5))]),
                    subscribers.updateContact(returning.id, { city: 'Potsdam' }, TENANT_USER),
                );
                for (const write of late) {
                    write.then(
                        () => (ended += 1),
                        () => (ended += 1),
                    );
                }
                await sleep(300);
                assert.equal(ended, 0, 'a write for the subscriber being joined did not wait');
                await joins.join(writeOf(state), tx);
            });

            for (const write of late) await assert.rejects(write, refusedAsJoined);
            const after = await harness.adapter.transactionRunner.run((tx) =>
                joins.hold(returning.id, earlier.id, tx),
            );
            assert.equal(after?.moving.subscriber_ledger_entries, 0, 'a charge stayed behind');
            assert.deepEqual(
                [
                    (await subscribers.findById(returning.id))?.city,
                    (await subscribers.findById(earlier.id))?.city,
                ],
                [null, 'Berlin'],
                'a change of the address landed on the subscriber joined',
            );
        });

        // @requirement SC-ADM-027
        // @requirement SC-ADM-050
        test('a join that would move other rows than it counted writes nothing', async (t) => {
            const customer = await aReturningCustomer(t, 'tenant-join-count');
            if (!customer) return;
            const { joins, subscribers, earlier, returning, writeOf } = customer;

            await assert.rejects(
                harness.adapter.transactionRunner.run(async (tx) => {
                    const state = await joins.hold(returning.id, earlier.id, tx);
                    assert.ok(state);
                    const write = writeOf(state);
                    const counted = write.plan.moving.subscriber_vat_id_checks ?? 0;
                    write.plan.moving.subscriber_vat_id_checks = counted + 1;
                    await joins.join(write, tx);
                }),
                /moved 1 rows of subscriber_vat_id_checks, where it counted 2/,
            );

            assert.deepEqual(await joins.listFor([returning.id, earlier.id]), []);
            assert.equal(
                (await subscribers.findByTenantId('tenant-join-count-new'))?.id,
                returning.id,
            );
            assert.equal(
                (await subscribers.findCurrentVatIdCheck(returning.id))?.vatId,
                'DE123456789',
            );
        });

        // @requirement SC-ADM-027
        // @requirement SC-ADM-050
        test('every table that names a subscriber is guarded against a joined one', async (t) => {
            const joins = harness.adapter.subscriberJoinRepository;
            if (!joins || !CONTRACT_GAPS.subscriberJoins.present(harness)) {
                missing(t, 'subscriberJoins');
                return;
            }
            assert.equal(await joins.protectionProblem(), null);
        });

        // @requirement SC-ADM-027
        test('a join reads whether a reduction of either subscriber is under way, and leaves the earlier one its own', async (t) => {
            const shrinks = harness.adapter.subscriberShrinks;
            if (!shrinks || !CONTRACT_GAPS.subscriberShrinks.present(harness)) {
                missing(t, 'subscriberShrinks');
                return;
            }
            const customer = await aReturningCustomer(t, 'tenant-join-reducing');
            if (!customer) return;
            const { joins, earlier, returning, writeOf } = customer;
            const begun = await harness.adapter.transactionRunner.run((tx) =>
                shrinks.begin(earlier.id, [], new Date('2026-11-03T08:00:00.000Z'), tx),
            );
            assert.ok(
                typeof begun !== 'string',
                'the reduction of the earlier subscriber did not begin',
            );

            await harness.adapter.transactionRunner.run(async (tx) => {
                const state = await joins.hold(returning.id, earlier.id, tx);
                assert.ok(state);
                assert.deepEqual(
                    [state.from.reductionUnderWay, state.into.reductionUnderWay],
                    [false, true],
                );
                assert.equal(state.moving.subscriber_shrinks, 0);
                await joins.join(writeOf(state), tx);
            });

            // It gained the tenant: its reduction forgets nothing any more, says
            // so, and stays open for the run to abandon.
            assert.equal(
                await harness.adapter.transactionRunner.run((tx) =>
                    shrinks.close(begun.id, { outcome: 'shrunk', notices: 0 }, new Date(), tx),
                ),
                'tenant-linked',
            );
            assert.equal((await shrinks.findOpen(earlier.id))?.id, begun.id);
            assert.equal(
                (await customer.subscribers.findById(earlier.id))?.invoiceEmail,
                'billing@muster.example',
            );
            assert.ok(await customer.methods.findActive(earlier.id), 'its payment method is gone');
            // No candidate with its tenant, and still found by the run that closes it.
            assert.equal(
                (await shrinks.listCandidates({ limit: 50 })).includes(earlier.id),
                false,
                'a subscriber with a tenant is listed as a candidate',
            );
            assert.deepEqual(await shrinks.listUnderWay({ limit: 50 }), [earlier.id]);
        });

        // @requirement SC-ADM-027
        test('a reduction that begins or closes while a join holds its subscriber waits for the join, and finds the tenant linked', async (t) => {
            const shrinks = harness.adapter.subscriberShrinks;
            if (!shrinks || !CONTRACT_GAPS.subscriberShrinks.present(harness)) {
                missing(t, 'subscriberShrinks');
                return;
            }
            if (!harness.adapter.capabilities.pessimisticLocking) {
                t.skip('adapter declares no pessimistic-locking capability');
                return;
            }
            const run = harness.adapter.transactionRunner;
            const at = new Date('2026-11-03T08:00:00.000Z');
            for (const [key, step] of [
                ['tenant-join-while-beginning', 'begin'],
                ['tenant-join-while-closing', 'close'],
            ] as const) {
                const customer = await aReturningCustomer(t, key);
                if (!customer) return;
                const { joins, subscribers, earlier, returning, writeOf } = customer;
                // A reduction to close is begun before the join; one to begin
                // is begun while the join holds the subscriber.
                const open =
                    step === 'close'
                        ? await run.run((tx) => shrinks.begin(earlier.id, [], at, tx))
                        : null;
                let late: Promise<unknown> = Promise.resolve(null);
                let ended = false;

                await run.run(async (tx) => {
                    const state = await joins.hold(returning.id, earlier.id, tx);
                    assert.ok(state);
                    late =
                        open && typeof open !== 'string'
                            ? run.run((other) =>
                                  shrinks.close(
                                      open.id,
                                      { outcome: 'shrunk', notices: 0 },
                                      at,
                                      other,
                                  ),
                              )
                            : run.run((other) => shrinks.begin(earlier.id, [], at, other));
                    void late.then(
                        () => (ended = true),
                        () => (ended = true),
                    );
                    await sleep(300);
                    assert.equal(
                        ended,
                        false,
                        `a ${step} of the reduction did not wait for the join`,
                    );
                    await joins.join(writeOf(state), tx);
                });

                assert.equal(await late, 'tenant-linked', `the ${step} went ahead beside the join`);
                // What the join gave the subscriber is still there.
                assert.equal(
                    (await subscribers.findById(earlier.id))?.invoiceEmail,
                    'billing@muster.example',
                );
            }
        });

        // @requirement SC-ADM-027
        test('a subscriber joined is given no reduction afterwards', async (t) => {
            const shrinks = harness.adapter.subscriberShrinks;
            if (!shrinks || !CONTRACT_GAPS.subscriberShrinks.present(harness)) {
                missing(t, 'subscriberShrinks');
                return;
            }
            const customer = await aReturningCustomer(t, 'tenant-join-shrink');
            if (!customer) return;
            const { joins, earlier, returning, writeOf } = customer;
            await harness.adapter.transactionRunner.run(async (tx) => {
                const state = await joins.hold(returning.id, earlier.id, tx);
                assert.ok(state);
                await joins.join(writeOf(state), tx);
            });

            // Its link went with the join, so nothing but the guard refuses it.
            await assert.rejects(
                harness.adapter.transactionRunner.run((tx) =>
                    shrinks.begin(returning.id, [], new Date('2027-03-08T02:15:00.000Z'), tx),
                ),
                refusedAsJoined,
            );
            assert.deepEqual(await shrinks.listFor(returning.id), []);
        });

        // @requirement SC-PRIV-028
        describe("the record of a subscriber's reduction", () => {
            const BEGUN_AT = new Date('2027-03-08T02:15:00.000Z');
            const CLAIMED_AT = new Date('2027-03-08T02:15:01.000Z');
            const FORGOTTEN_AT = new Date('2027-03-08T02:15:04.000Z');
            /** How long a claim holds a reduction before another run may take it on. */
            const LEASE_MS = 15 * 60_000;
            const staleBefore = (now: Date): Date => new Date(now.getTime() - LEASE_MS);

            /** A customer at the gateway a reduction sets out to forget. */
            const customer = (
                customerRef: string,
                overrides: Partial<GatewayCustomerToForget> = {},
            ): GatewayCustomerToForget => ({
                gatewayAccount: 'stripe-main',
                customerRef,
                paymentMethodRefs: [`pm_${customerRef}`],
                forgottenAt: null,
                ...overrides,
            });

            /** The record a beginning answered with; fails where it did not begin, saying why. */
            function begunOf(
                answer: SubscriberShrinkRecord | SubscriberShrinkNotBegun,
            ): SubscriberShrinkRecord {
                if (typeof answer === 'string')
                    assert.fail(`the reduction did not begin: ${answer}`);
                return answer;
            }

            /** The record port, and a subscriber with no tenant linked to reduce. */
            async function aSubscriberToReduce(t: TestContext) {
                const shrinks = harness.adapter.subscriberShrinks;
                const subscribers = harness.adapter.subscriberRepository;
                const createSubscriber = harness.seed.createSubscriber?.bind(harness.seed);
                const closeTenantLink = harness.seed.closeTenantLink?.bind(harness.seed);
                if (
                    !shrinks ||
                    !subscribers ||
                    !createSubscriber ||
                    !closeTenantLink ||
                    !CONTRACT_GAPS.subscriberShrinks.present(harness)
                ) {
                    missing(t, 'subscriberShrinks');
                    return null;
                }
                const { subscriberId } = await createSubscriber({ legalName: 'Reduziert GmbH' });
                /** Begins a reduction of `id` in a transaction of its own. */
                const begin = (
                    id: string = subscriberId,
                    customers: readonly GatewayCustomerToForget[] = [customer('cus_1')],
                    at: Date = BEGUN_AT,
                ) =>
                    harness.adapter.transactionRunner.run((tx) =>
                        shrinks.begin(id, customers, at, tx),
                    );
                /** A reduction of the subscriber, begun. */
                const begun = async (customers?: readonly GatewayCustomerToForget[]) =>
                    begunOf(await begin(subscriberId, customers));
                return {
                    shrinks,
                    subscribers,
                    subscriberId,
                    createSubscriber,
                    closeTenantLink,
                    begin,
                    begun,
                };
            }

            test('a reduction begins open, naming the customers to forget, and is read back', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscriberId, begin } = store;
                const customers = [
                    customer('cus_1', { paymentMethodRefs: ['pm_card', 'pm_debit'] }),
                    customer('cus_2', { gatewayAccount: 'stripe-old', paymentMethodRefs: [] }),
                ];
                assert.equal(await shrinks.findOpen(subscriberId), null);
                assert.deepEqual(await shrinks.listFor(subscriberId), []);

                const record = begunOf(await begin(subscriberId, customers));

                assert.deepEqual(record, {
                    id: record.id,
                    subscriberId,
                    startedAt: BEGUN_AT,
                    closedAt: null,
                    outcome: null,
                    abandonedBecause: null,
                    customers,
                    forgotten: null,
                    attempts: 0,
                    claimedAt: null,
                    lastFailure: null,
                });
                assert.deepEqual(await shrinks.findOpen(subscriberId), record);
                assert.deepEqual(await shrinks.listFor(subscriberId), [record]);
            });

            test('a reduction with no customer at any gateway begins with none to forget', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;

                assert.deepEqual((await store.begun([])).customers, []);
            });

            test('a second reduction of a subscriber is not begun while one is open', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscriberId, begin, begun, createSubscriber } = store;
                const first = await begun();

                assert.equal(
                    await begin(
                        subscriberId,
                        [customer('cus_2')],
                        new Date(BEGUN_AT.getTime() + 60_000),
                    ),
                    'under-way',
                );

                assert.deepEqual(await shrinks.listFor(subscriberId), [first]);
                // Another subscriber's begins beside it, and neither lists the other's.
                const other = await createSubscriber({ legalName: 'Andere GmbH' });
                const others = begunOf(await begin(other.subscriberId));
                assert.deepEqual(await shrinks.listFor(other.subscriberId), [others]);
                assert.deepEqual(await shrinks.findOpen(subscriberId), first);
            });

            test('of two reductions of a subscriber begun at once, one begins', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscriberId, begin } = store;

                const answers = await Promise.all([begin(), begin(), begin()]);

                assert.equal(answers.filter((answer) => answer === 'under-way').length, 2);
                assert.equal((await shrinks.listFor(subscriberId)).length, 1);
            });

            test('no reduction begins while a tenant is linked, and one begins once the link has ended', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscribers, begin, closeTenantLink } = store;
                const linked = await subscribers.createForTenant(
                    subscriberFor('tenant-shrink-linked', 'Verbunden GmbH'),
                );
                assert.ok(linked);

                assert.equal(await begin(linked.id), 'tenant-linked');
                assert.deepEqual(await shrinks.listFor(linked.id), []);

                await closeTenantLink(linked.id, new Date('2027-03-01T00:00:00.000Z'));
                const record = begunOf(await begin(linked.id));

                assert.deepEqual(await shrinks.findOpen(linked.id), record);
            });

            test('a reduction is read on the transaction that began it, and is gone with it', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                if (!harness.adapter.capabilities.transactions) {
                    t.skip('adapter declares no transaction capability');
                    return;
                }
                const { shrinks, subscriberId } = store;
                let read: unknown = null;

                await assert.rejects(
                    harness.adapter.transactionRunner.run(async (tx) => {
                        await shrinks.begin(subscriberId, [customer('cus_1')], BEGUN_AT, tx);
                        read = await shrinks.findOpen(subscriberId, tx);
                        throw new Error('the gateway customers could not be read');
                    }),
                    /could not be read/,
                );

                assert.ok(read, 'the read did not see what its transaction wrote');
                assert.equal(await shrinks.findOpen(subscriberId), null);
                assert.deepEqual(await shrinks.listFor(subscriberId), []);
            });

            test('the subscribers whose reduction is under way come a page at a time, each once, and none once it closed', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscriberId, createSubscriber, begin, begun } = store;
                const first = await begun();
                const others = [];
                for (const legalName of ['Zweite GmbH', 'Dritte GmbH']) {
                    const other = await createSubscriber({ legalName });
                    begunOf(await begin(other.subscriberId));
                    others.push(other.subscriberId);
                }
                // One that never began is none of them.
                await createSubscriber({ legalName: 'Unberührt GmbH' });
                const underWay = [subscriberId, ...others].sort();

                const firstPage = await shrinks.listUnderWay({ limit: 2 });
                const secondPage = await shrinks.listUnderWay({
                    limit: 2,
                    after: firstPage.at(-1),
                });

                assert.deepEqual(
                    [firstPage, secondPage],
                    [underWay.slice(0, 2), underWay.slice(2)],
                );
                assert.deepEqual(
                    await shrinks.listUnderWay({ limit: 2, after: underWay.at(-1) }),
                    [],
                );

                await harness.adapter.transactionRunner.run((tx) =>
                    shrinks.close(
                        first.id,
                        { outcome: 'abandoned', because: 'claim-arose' },
                        new Date('2027-03-08T02:16:00.000Z'),
                        tx,
                    ),
                );

                assert.deepEqual(await shrinks.listUnderWay({ limit: 50 }), [...others].sort());
            });

            test('a run takes a reduction on, a second one does not while the claim is fresh', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscriberId, begun } = store;
                const record = await begun();

                const claimed = await shrinks.claim(record.id, CLAIMED_AT, staleBefore(CLAIMED_AT));

                assert.deepEqual(claimed, { ...record, claimedAt: CLAIMED_AT });
                const later = new Date(CLAIMED_AT.getTime() + 60_000);
                assert.equal(await shrinks.claim(record.id, later, staleBefore(later)), null);
                assert.deepEqual((await shrinks.findOpen(subscriberId))?.claimedAt, CLAIMED_AT);
                assert.equal(
                    await shrinks.claim('no-such-reduction', later, staleBefore(later)),
                    null,
                );
            });

            test('a claim is taken over once it is older than the lease, and not at the lease itself', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, begun } = store;
                const record = await begun();
                await shrinks.claim(record.id, CLAIMED_AT, staleBefore(CLAIMED_AT));

                // Exactly the lease later the claim is not stale yet.
                const atTheLease = new Date(CLAIMED_AT.getTime() + LEASE_MS);
                assert.equal(
                    await shrinks.claim(record.id, atTheLease, staleBefore(atTheLease)),
                    null,
                );

                const pastIt = new Date(atTheLease.getTime() + 1);
                const taken = await shrinks.claim(record.id, pastIt, staleBefore(pastIt));
                assert.deepEqual(taken?.claimedAt, pastIt);
            });

            test('of two runs that take a reduction on at once, one does', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, begun } = store;
                const record = await begun();

                const claims = await Promise.all(
                    Array.from({ length: 4 }, () =>
                        shrinks.claim(record.id, CLAIMED_AT, staleBefore(CLAIMED_AT)),
                    ),
                );

                assert.equal(claims.filter((claim) => claim !== null).length, 1);
            });

            test('a run lets its claim go, and not the claim another run took since', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscriberId, begun } = store;
                const record = await begun();
                await shrinks.claim(record.id, CLAIMED_AT, staleBefore(CLAIMED_AT));
                const takenOver = new Date(CLAIMED_AT.getTime() + LEASE_MS + 1);
                await shrinks.claim(record.id, takenOver, staleBefore(takenOver));

                // The first run stops late and lets go of the claim it took.
                await shrinks.release(record.id, CLAIMED_AT);
                assert.deepEqual((await shrinks.findOpen(subscriberId))?.claimedAt, takenOver);

                await shrinks.release(record.id, takenOver);
                assert.equal((await shrinks.findOpen(subscriberId))?.claimedAt, null);
                const next = new Date(takenOver.getTime() + 1000);
                assert.ok(await shrinks.claim(record.id, next, staleBefore(next)));
            });

            test('a customer the gateway confirmed gone carries the first moment, and no other customer does', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscriberId, begun } = store;
                const customers = [
                    customer('cus_1'),
                    customer('cus_1', { gatewayAccount: 'stripe-old' }),
                    customer('cus_2'),
                ];
                const record = await begun(customers);

                await shrinks.markCustomerForgotten(
                    record.id,
                    'stripe-main',
                    'cus_1',
                    FORGOTTEN_AT,
                );
                // Confirmed again, and a customer the reduction does not name.
                const again = new Date(FORGOTTEN_AT.getTime() + 60_000);
                await shrinks.markCustomerForgotten(record.id, 'stripe-main', 'cus_1', again);
                await shrinks.markCustomerForgotten(record.id, 'stripe-main', 'cus_9', again);
                await shrinks.markCustomerForgotten(
                    'no-such-reduction',
                    'stripe-main',
                    'cus_1',
                    again,
                );

                assert.deepEqual((await shrinks.findOpen(subscriberId))?.customers, [
                    customer('cus_1', { forgottenAt: FORGOTTEN_AT }),
                    customer('cus_1', { gatewayAccount: 'stripe-old' }),
                    customer('cus_2'),
                ]);
            });

            test('two customers confirmed gone at once are both recorded', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscriberId, begun } = store;
                const refs = ['cus_1', 'cus_2', 'cus_3', 'cus_4'];
                const record = await begun(refs.map((ref) => customer(ref)));

                await Promise.all(
                    refs.map((ref) =>
                        shrinks.markCustomerForgotten(record.id, 'stripe-main', ref, FORGOTTEN_AT),
                    ),
                );

                assert.deepEqual(
                    (await shrinks.findOpen(subscriberId))?.customers,
                    refs.map((ref) => customer(ref, { forgottenAt: FORGOTTEN_AT })),
                );
            });

            test('a failure is kept as its code and moment, and every failure counts an attempt', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscriberId, begun } = store;
                const record = await begun();
                const failedAt = new Date(BEGUN_AT.getTime() + 5000);

                await shrinks.recordFailure(record.id, {
                    code: 'gateway-unreachable',
                    at: failedAt,
                });
                assert.deepEqual(
                    [
                        (await shrinks.findOpen(subscriberId))?.attempts,
                        (await shrinks.findOpen(subscriberId))?.lastFailure,
                    ],
                    [1, { code: 'gateway-unreachable', at: failedAt }],
                );

                const later = new Date(failedAt.getTime() + 60_000);
                await Promise.all([
                    shrinks.recordFailure(record.id, { code: 'gateway-refused', at: later }),
                    shrinks.recordFailure(record.id, { code: 'gateway-refused', at: later }),
                ]);
                const after = await shrinks.findOpen(subscriberId);
                assert.deepEqual(
                    [after?.attempts, after?.lastFailure],
                    [3, { code: 'gateway-refused', at: later }],
                );
                // What the run met does not touch what it set out to forget.
                assert.deepEqual(after?.customers, record.customers);
            });

            const CLOSED_AT = new Date('2027-03-08T02:16:00.000Z');
            const NOTICE_RUN = new Date('2027-03-01T09:00:00.000Z');

            /** Every candidate there is, read a page of `limit` at a time. */
            async function candidates(shrinks: SubscriberShrinkRepository, limit = 50) {
                const found: string[] = [];
                for (;;) {
                    const page = await shrinks.listCandidates({ limit, after: found.at(-1) });
                    assert.ok(
                        page.length <= limit,
                        `a page of ${page.length} for a limit of ${limit}`,
                    );
                    found.push(...page);
                    if (page.length < limit) return found;
                }
            }

            /** Closes the reduction `id` in a transaction of its own. */
            const closing = (
                shrinks: SubscriberShrinkRepository,
                id: string,
                close: SubscriberShrinkClose,
                at: Date = CLOSED_AT,
            ) => harness.adapter.transactionRunner.run((tx) => shrinks.close(id, close, at, tx));

            /** The payment methods port, where the adapter provides one. */
            function paymentMethodsOf(t: TestContext) {
                const methods = harness.adapter.subscriberPaymentMethodRepository;
                if (!methods) missing(t, 'subscriberPaymentMethods');
                return methods ?? null;
            }

            /** A subscriber whose tenant link has ended, with `details` as its contact. */
            async function aFormerCustomer(
                store: NonNullable<Awaited<ReturnType<typeof aSubscriberToReduce>>>,
                tenantId: string,
                details: Partial<CreateSubscriberData> = {},
            ) {
                const created = await store.subscribers.createForTenant({
                    ...subscriberFor(tenantId, 'Ehemals GmbH'),
                    country: 'DE',
                    ...details,
                });
                assert.ok(created, 'the subscriber was not created');
                await store.closeTenantLink(created.id, new Date('2027-02-28T00:00:00.000Z'));
                return created;
            }

            test('a subscriber with nothing but its name and country is no candidate, and one is for each contact field alone', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks } = store;
                const bare = await aFormerCustomer(store, 'tenant-candidate-bare');
                const holding = [];
                for (const [index, details] of [
                    { addressLine1: 'Hauptstraße 1' },
                    { addressLine2: 'Hinterhaus' },
                    { postalCode: '10115' },
                    { city: 'Berlin' },
                    { invoiceEmail: 'billing@ehemals.example' },
                ].entries()) {
                    holding.push(
                        await aFormerCustomer(store, `tenant-candidate-${index}`, details),
                    );
                }

                const found = await candidates(shrinks);

                assert.equal(
                    found.includes(bare.id),
                    false,
                    'a subscriber holding nothing is listed',
                );
                assert.deepEqual(
                    holding.map((each) => found.includes(each.id)),
                    [true, true, true, true, true],
                );
                // The one the store was given holds nothing either.
                assert.equal(found.includes(store.subscriberId), false);
            });

            test('a subscriber is asked whether it holds something to forget, tenant linked or not', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const { shrinks, subscribers } = store;
                const linked = await subscribers.createForTenant({
                    ...subscriberFor('tenant-holding-linked', 'Verbunden GmbH'),
                    invoiceEmail: 'billing@verbunden.example',
                });
                const bare = await subscribers.createForTenant(
                    subscriberFor('tenant-holding-nothing', 'Leer GmbH'),
                );
                assert.ok(linked && bare);

                assert.deepEqual(
                    [
                        await shrinks.holdsSomethingToForget(linked.id),
                        await shrinks.holdsSomethingToForget(bare.id),
                        await shrinks.holdsSomethingToForget(store.subscriberId),
                        await shrinks.holdsSomethingToForget('no-such-subscriber'),
                    ],
                    [true, false, false, false],
                );
                // Asked on the transaction that changed it.
                assert.equal(
                    await harness.adapter.transactionRunner.run(async (tx) => {
                        await subscribers.updateContact(
                            bare.id,
                            { city: 'Berlin' },
                            TENANT_USER,
                            tx,
                        );
                        return shrinks.holdsSomethingToForget(bare.id, tx);
                    }),
                    true,
                );
            });

            test('a subscriber with a tenant linked is no candidate, whatever it holds', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const linked = await store.subscribers.createForTenant({
                    ...subscriberFor('tenant-candidate-linked', 'Verbunden GmbH'),
                    invoiceEmail: 'billing@verbunden.example',
                });
                assert.ok(linked);

                assert.equal((await candidates(store.shrinks)).includes(linked.id), false);

                await store.closeTenantLink(linked.id, new Date('2027-02-28T00:00:00.000Z'));
                assert.equal((await candidates(store.shrinks)).includes(linked.id), true);
            });

            test('a payment method alone makes a candidate, and so does a setup that led to none', async (t) => {
                const store = await aSubscriberToReduce(t);
                const methods = paymentMethodsOf(t);
                if (!store || !methods) return;
                const paying = await aFormerCustomer(store, 'tenant-candidate-method');
                const started = await aFormerCustomer(store, 'tenant-candidate-setup');
                await methods.recordConfirmed(
                    paymentMethodFor(paying.id, 'pm_candidate', '2026-06-01T00:00:00.000Z'),
                );
                await methods.recordSetup({
                    subscriberId: started.id,
                    gatewayAccount: 'stripe-main',
                    sessionRef: 'cs_candidate',
                    customerRef: 'cus_candidate',
                    startedAt: new Date('2026-06-01T00:00:00.000Z'),
                });

                const found = await candidates(store.shrinks);

                assert.deepEqual(
                    [found.includes(paying.id), found.includes(started.id)],
                    [true, true],
                );
            });

            test('a notice delivered to a former tenant makes a candidate while its recipients are kept', async (t) => {
                const store = await aSubscriberToReduce(t);
                const notices = harness.adapter.subscriptionNotices;
                if (!notices) missing(t, 'subscriptionNotices');
                if (!store || !notices) return;
                const told = await aFormerCustomer(store, 'tenant-candidate-told');
                const held = await aFormerCustomer(store, 'tenant-candidate-held');
                const noticeOf = (tenantId: string): SubscriptionNoticeKey => ({
                    tenantId,
                    subscriptionId: `sub-${tenantId}`,
                    kind: 'version-offered',
                    subject: 'pv-standard-2',
                });
                const delivered = await notices.claim(
                    noticeOf('tenant-candidate-told'),
                    { kind: 'version-offered' },
                    NOTICE_RUN,
                    NOTICE_RUN,
                );
                assert.ok(delivered?.claimedAt, 'a notice was not claimed');
                await notices.confirm(
                    delivered.id,
                    delivered.claimedAt,
                    { recipients: ['owner@ehemals.example'], channel: 'email' },
                    NOTICE_RUN,
                );
                // Claimed and never delivered: it went to nobody.
                await notices.claim(
                    noticeOf('tenant-candidate-held'),
                    { kind: 'version-offered' },
                    NOTICE_RUN,
                    NOTICE_RUN,
                );

                const found = await candidates(store.shrinks);
                assert.deepEqual([found.includes(told.id), found.includes(held.id)], [true, false]);

                await notices.forgetRecipients('tenant-candidate-told', CLOSED_AT);
                assert.equal((await candidates(store.shrinks)).includes(told.id), false);
            });

            test('the candidates come a page at a time, each once, and none after the last', async (t) => {
                const store = await aSubscriberToReduce(t);
                if (!store) return;
                const five = [];
                for (let index = 0; index < 5; index += 1) {
                    five.push(
                        (
                            await aFormerCustomer(store, `tenant-candidate-page-${index}`, {
                                city: 'Berlin',
                            })
                        ).id,
                    );
                }

                const paged = await candidates(store.shrinks, 2);

                assert.equal(new Set(paged).size, paged.length, 'a candidate was listed twice');
                assert.deepEqual([...paged].sort(), [...five].sort());
                assert.deepEqual(
                    await store.shrinks.listCandidates({ limit: 2, after: paged.at(-1) }),
                    [],
                );
                assert.deepEqual(
                    [...(await candidates(store.shrinks, 5))].sort(),
                    [...five].sort(),
                );
            });

            test('the gateway customers of a subscriber are named once per account, with their payment methods', async (t) => {
                const store = await aSubscriberToReduce(t);
                const methods = paymentMethodsOf(t);
                if (!store || !methods) return;
                const { shrinks, subscriberId, createSubscriber } = store;
                assert.deepEqual(await shrinks.gatewayCustomersOf(subscriberId), []);

                // A direct debit, the card that replaced it at the same customer,
                // a card at an account from before, and a setup that led to none.
                await methods.recordConfirmed({
                    ...paymentMethodFor(subscriberId, 'pm_debit', '2026-01-01T00:00:00.000Z'),
                    type: 'sepa_debit',
                });
                await methods.recordConfirmed(
                    paymentMethodFor(subscriberId, 'pm_card', '2026-06-01T00:00:00.000Z'),
                );
                await methods.recordConfirmed({
                    ...paymentMethodFor(
                        subscriberId,
                        'pm_old',
                        '2025-01-01T00:00:00.000Z',
                        'stripe-old',
                    ),
                    customerRef: 'cus_old',
                });
                await methods.recordSetup({
                    subscriberId,
                    gatewayAccount: 'stripe-main',
                    sessionRef: 'cs_abandoned',
                    customerRef: 'cus_setup',
                    startedAt: new Date('2026-07-01T00:00:00.000Z'),
                });
                const other = await createSubscriber({ legalName: 'Andere GmbH' });
                await methods.recordConfirmed({
                    ...paymentMethodFor(other.subscriberId, 'pm_other', '2026-06-01T00:00:00.000Z'),
                    customerRef: 'cus_other',
                });

                assert.deepEqual(
                    await harness.adapter.transactionRunner.run((tx) =>
                        shrinks.gatewayCustomersOf(subscriberId, tx),
                    ),
                    [
                        customer('cus_1', { paymentMethodRefs: ['pm_card', 'pm_debit'] }),
                        customer('cus_setup', { paymentMethodRefs: [] }),
                        customer('cus_old', {
                            gatewayAccount: 'stripe-old',
                            paymentMethodRefs: ['pm_old'],
                        }),
                    ],
                );
            });

            /** A former customer with its contact, a card, and a reduction begun for what it holds. */
            async function aReductionOfAFormerCustomer(t: TestContext, tenantId: string) {
                const store = await aSubscriberToReduce(t);
                const methods = paymentMethodsOf(t);
                if (!store || !methods) return null;
                const former = await aFormerCustomer(store, tenantId, {
                    addressLine1: 'Hauptstraße 1',
                    postalCode: '10115',
                    city: 'Berlin',
                    invoiceEmail: 'billing@ehemals.example',
                });
                await methods.recordConfirmed(
                    paymentMethodFor(former.id, `pm_${tenantId}`, '2026-06-01T00:00:00.000Z'),
                );
                await methods.recordSetup({
                    subscriberId: former.id,
                    gatewayAccount: 'stripe-main',
                    sessionRef: `cs_${tenantId}`,
                    customerRef: 'cus_1',
                    startedAt: new Date('2026-05-01T00:00:00.000Z'),
                });
                const customers = await store.shrinks.gatewayCustomersOf(former.id);
                const record = begunOf(await store.begin(former.id, customers));
                /** Every customer of the reduction confirmed gone at the gateway. */
                const forgetEvery = async () => {
                    for (const each of customers) {
                        await store.shrinks.markCustomerForgotten(
                            record.id,
                            each.gatewayAccount,
                            each.customerRef,
                            FORGOTTEN_AT,
                        );
                    }
                };
                return { ...store, methods, former, record, customers, forgetEvery };
            }

            const contactOf = async (subscribers: SubscriberRepository, id: string) => {
                const kept = await subscribers.findById(id);
                return [
                    kept?.addressLine1,
                    kept?.postalCode,
                    kept?.city,
                    kept?.invoiceEmail,
                    kept?.country,
                    kept?.legalName,
                ];
            };

            test('a reduction closes as shrunk: the contact is emptied but the country, the payment methods are gone, and the record says it in numbers', async (t) => {
                const reduction = await aReductionOfAFormerCustomer(t, 'tenant-shrunk');
                if (!reduction) return;
                const { shrinks, subscribers, methods, former, record, forgetEvery } = reduction;
                await shrinks.claim(record.id, CLAIMED_AT, staleBefore(CLAIMED_AT));
                await forgetEvery();

                const closed = await closing(shrinks, record.id, { outcome: 'shrunk', notices: 4 });

                assert.deepEqual(closed, {
                    ...record,
                    closedAt: CLOSED_AT,
                    outcome: 'shrunk',
                    customers: [],
                    forgotten: {
                        contact: ['addressLine1', 'postalCode', 'city', 'invoiceEmail'],
                        paymentMethods: 1,
                        paymentMethodSetups: 1,
                        notices: 4,
                        gatewayCustomers: [{ gatewayAccount: 'stripe-main', count: 1 }],
                    },
                });
                assert.deepEqual(await contactOf(subscribers, former.id), [
                    null,
                    null,
                    null,
                    null,
                    'DE',
                    'Ehemals GmbH',
                ]);
                assert.equal(await methods.findActive(former.id), null);
                assert.deepEqual(await shrinks.gatewayCustomersOf(former.id), []);
                assert.equal(await shrinks.findOpen(former.id), null);
                assert.deepEqual(await shrinks.listFor(former.id), [closed]);
                assert.equal((await candidates(shrinks)).includes(former.id), false);
                assert.equal(await shrinks.holdsSomethingToForget(former.id), false);
            });

            test('a closed reduction is closed once, and takes no claim, no failure and no customer afterwards', async (t) => {
                const reduction = await aReductionOfAFormerCustomer(t, 'tenant-closed-once');
                if (!reduction) return;
                const { shrinks, former, record, forgetEvery } = reduction;
                await forgetEvery();
                const closed = await closing(shrinks, record.id, { outcome: 'shrunk', notices: 0 });

                const later = new Date(CLOSED_AT.getTime() + 60_000);
                assert.equal(
                    await closing(
                        shrinks,
                        record.id,
                        { outcome: 'abandoned', because: 'claim-arose' },
                        later,
                    ),
                    null,
                );
                assert.equal(await shrinks.claim(record.id, later, staleBefore(later)), null);
                await shrinks.recordFailure(record.id, { code: 'gateway-unreachable', at: later });
                await shrinks.markCustomerForgotten(record.id, 'stripe-main', 'cus_1', later);
                assert.equal(
                    await closing(shrinks, 'no-such-reduction', { outcome: 'shrunk', notices: 0 }),
                    null,
                );

                assert.deepEqual(await shrinks.listFor(former.id), [closed]);
            });

            test('a subscriber given new details after it was reduced is reduced again, and its reductions are listed the latest first', async (t) => {
                const reduction = await aReductionOfAFormerCustomer(t, 'tenant-reduced-again');
                if (!reduction) return;
                const { shrinks, subscribers, former, record, forgetEvery, begin } = reduction;
                await forgetEvery();
                const first = await closing(shrinks, record.id, { outcome: 'shrunk', notices: 0 });
                assert.ok(first && typeof first !== 'string');

                await subscribers.updateContact(former.id, { city: 'Potsdam' }, TENANT_USER);
                assert.equal((await candidates(shrinks)).includes(former.id), true);
                const second = begunOf(
                    await begin(former.id, [], new Date(CLOSED_AT.getTime() + 60_000)),
                );

                assert.deepEqual(await shrinks.listFor(former.id), [second, first]);
                assert.deepEqual(await shrinks.findOpen(former.id), second);
            });

            for (const because of ['tenant-linked', 'claim-arose'] as const) {
                test(`a reduction abandoned because ${because} keeps the contact, and deletes only what was at the customers confirmed gone`, async (t) => {
                    const reduction = await aReductionOfAFormerCustomer(
                        t,
                        `tenant-abandoned-${because}`,
                    );
                    if (!reduction) return;
                    const { shrinks, subscribers, methods, former, record, forgetEvery } =
                        reduction;
                    // A payment method at another account, whose customer the
                    // reduction does not name: it can still be collected with.
                    await methods.recordConfirmed({
                        ...paymentMethodFor(
                            former.id,
                            'pm_new',
                            '2027-03-08T02:15:30.000Z',
                            'stripe-new',
                        ),
                        customerRef: 'cus_new',
                    });
                    await forgetEvery();

                    const closed = await closing(shrinks, record.id, {
                        outcome: 'abandoned',
                        because,
                    });

                    assert.ok(closed && typeof closed !== 'string');
                    assert.deepEqual(
                        [
                            closed.outcome,
                            closed.abandonedBecause,
                            closed.customers,
                            closed.forgotten,
                        ],
                        [
                            'abandoned',
                            because,
                            [],
                            {
                                contact: [],
                                paymentMethods: 1,
                                paymentMethodSetups: 1,
                                notices: 0,
                                gatewayCustomers: [{ gatewayAccount: 'stripe-main', count: 1 }],
                            },
                        ],
                    );
                    assert.equal(
                        (await contactOf(subscribers, former.id))[3],
                        'billing@ehemals.example',
                    );
                    assert.deepEqual(await shrinks.gatewayCustomersOf(former.id), [
                        customer('cus_new', {
                            gatewayAccount: 'stripe-new',
                            paymentMethodRefs: ['pm_new'],
                        }),
                    ]);
                });
            }

            test('a customer not confirmed gone keeps its payment methods through the close, and the subscriber stays a candidate for them', async (t) => {
                const reduction = await aReductionOfAFormerCustomer(t, 'tenant-customer-left');
                if (!reduction) return;
                const { shrinks, subscribers, former, record, customers } = reduction;

                const closed = await closing(shrinks, record.id, { outcome: 'shrunk', notices: 0 });

                assert.ok(closed && typeof closed !== 'string');
                assert.deepEqual(closed.forgotten, {
                    contact: ['addressLine1', 'postalCode', 'city', 'invoiceEmail'],
                    paymentMethods: 0,
                    paymentMethodSetups: 0,
                    notices: 0,
                    gatewayCustomers: [],
                });
                assert.equal((await contactOf(subscribers, former.id))[3], null);
                assert.deepEqual(await shrinks.gatewayCustomersOf(former.id), customers);
                assert.equal((await candidates(shrinks)).includes(former.id), true);
            });

            test('a close that is rolled back leaves the reduction open and everything in place', async (t) => {
                const reduction = await aReductionOfAFormerCustomer(t, 'tenant-close-rolled-back');
                if (!reduction) return;
                if (!harness.adapter.capabilities.transactions) {
                    t.skip('adapter declares no transaction capability');
                    return;
                }
                const { shrinks, subscribers, methods, former, record, forgetEvery } = reduction;
                await forgetEvery();

                await assert.rejects(
                    harness.adapter.transactionRunner.run(async (tx) => {
                        await shrinks.close(
                            record.id,
                            { outcome: 'shrunk', notices: 0 },
                            CLOSED_AT,
                            tx,
                        );
                        throw new Error('the notices could not be forgotten');
                    }),
                    /could not be forgotten/,
                );

                assert.equal((await shrinks.findOpen(former.id))?.id, record.id);
                assert.equal(
                    (await contactOf(subscribers, former.id))[3],
                    'billing@ehemals.example',
                );
                assert.ok(await methods.findActive(former.id), 'its payment method was deleted');
            });
        });
    });
}
