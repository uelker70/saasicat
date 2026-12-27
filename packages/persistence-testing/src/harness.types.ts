// Harness contract between the test kit and an adapter's integration test.
//
// The kit tests RESOLVED port instances (not provider specs) so it stays
// DI-free; seeding goes through `ContractSeed` because writing fixture rows
// is schema-specific and therefore adapter-owned.

import type {
    AppliedSettingsPort,
    AuditPort,
    AuditQueryPort,
    BundleRepository,
    CheckoutOfferRepository,
    InstallationMark,
    InstallationMarkPort,
    InvoiceCollectionRepository,
    InvoicePaymentLinkRepository,
    SubscriberPaymentRepository,
    MaintenanceWindowPort,
    TenantAccessHoldPort,
    SubscriberShrinkRepository,
    TenantDeletionRecordPort,
    SubscriptionEndPort,
    MfaPort,
    PaymentEventLog,
    PersistenceCapabilities,
    PlanCatalogReadSink,
    PlanRepository,
    PlanVersionRepository,
    PromoCodeHoldRepository,
    PromoCodeRedemptionRepository,
    PromoCodeRepository,
    PromoSubscriptionLookup,
    SubscriberLedgerRepository,
    SubscriberPaymentMethodRepository,
    SubscriberJoinRepository,
    SubscriberRepository,
    SubscriptionContractRepository,
    SubscriptionBundleRepository,
    SubscriptionInvoiceRepository,
    InvoiceArchivePort,
    ContractConfirmationArchivePort,
    ContractConfirmationRepository,
    TermsArchivePort,
    SubscriptionNoticeRepository,
    SubscriptionUsagePort,
    SubscriptionRepository,
    TenantSubscriptionWritePort,
    FeatureWithdrawalRepository,
    TransactionRunner,
    VersionRetirementRepository,
    BundleVersionRetirementRepository,
} from '@saasicat/core';

/**
 * Port instances under test. Required members define the minimum an adapter
 * must ship to call itself a SaaSiCat persistence adapter; optional members
 * activate additional scenario groups. An absent member fails its scenarios
 * unless the contract options declare it in `gaps`, in which case they report
 * as skipped.
 */
export interface ContractAdapterInstances {
    capabilities: PersistenceCapabilities;
    transactionRunner: TransactionRunner;
    subscriptionRepository: SubscriptionRepository;
    planVersionRepository: PlanVersionRepository;
    promoCodeRepository?: PromoCodeRepository;
    promoCodeRedemptionRepository?: PromoCodeRedemptionRepository;
    /**
     * Enables the hold scenarios: a slot held for a checkout counts against the
     * limit beside the redemptions, however many checkouts race for it, and
     * ends exactly once — released, expired, or turned into the redemption on
     * the transaction it was handed over on and no other.
     */
    promoCodeHoldRepository?: PromoCodeHoldRepository;
    mfa?: MfaPort;
    audit?: AuditPort;
    auditQuery?: AuditQueryPort;
    subscriptionContractRepository?: SubscriptionContractRepository;
    /**
     * Enables the subscriber scenarios: a customer number the database
     * counts, one live subscriber per tenant however many callers create one
     * at once, and a correction that records the values it replaced. A
     * contract names its subscriber, so the contract scenarios write theirs
     * through `seed.createSubscriber` rather than through this port.
     */
    subscriberRepository?: SubscriberRepository;
    /**
     * Enables the join scenarios: a returning customer's subscriber joined into
     * the one it had moves every row of every table that names it, in one
     * transaction or not at all, and is given nothing afterwards — a write that
     * read it before the join waits for it and is refused. The database needs
     * `1.0-a-subscriber-is-joined.postgres.sql` applied; the subscribers come
     * from `subscriberRepository`, the rest from what the payment scenarios need.
     */
    subscriberJoinRepository?: SubscriberJoinRepository;
    /**
     * Enables the gateway event scenarios: an event is claimed once per
     * account, a duplicate leaves the caller's transaction usable, and a claim
     * rolled back with its transaction is free for the gateway's retry.
     */
    paymentEventLog?: PaymentEventLog;
    /**
     * Enables the payment method scenarios: one payment method in use per
     * subscriber however many confirmations arrive at once, the one it
     * replaced kept as history, and a confirmation recorded twice recognised.
     * Its subscribers come from `seed.createSubscriber`.
     */
    subscriberPaymentMethodRepository?: SubscriberPaymentMethodRepository;
    /**
     * Enables the charge journal scenarios: a charge is written once however
     * often and however concurrently it is recorded, keeps its amount to the
     * cent, and is undone with the transaction it was written on. A charge
     * points at a contract line, so they also need `subscriptionContractRepository`
     * and `seed.createSubscriber`.
     */
    subscriberLedgerRepository?: SubscriberLedgerRepository;
    /**
     * Enables the invoice scenarios: numbers run from 1 each year without a
     * gap, whether an invoice is refused, rolled back or issued beside
     * another at the same time, a charge stands on one invoice, and an invoice
     * reads back to the cent and the day. An invoice is built from charges, so
     * they also need `subscriberLedgerRepository`,
     * `subscriptionContractRepository` and `seed.createSubscriber`.
     */
    subscriptionInvoiceRepository?: SubscriptionInvoiceRepository;
    /**
     * Enables the archive scenarios: an invoice's document is stored once,
     * read back byte for byte, and a second document for the same invoice is
     * refused. A document belongs to an issued invoice, so they also need
     * everything the invoice scenarios need.
     */
    invoiceArchive?: InvoiceArchivePort;
    /**
     * Enables the terms scenarios: a version of the operator's terms is stored
     * once, read back byte for byte, and another file under the same version
     * is refused.
     */
    termsArchive?: TermsArchivePort;
    /**
     * Enables the confirmation scenarios: a contract written now is due a
     * confirmation and one written before is not, its rendering is recorded
     * once, archived once and handed to the mail once — the writes an
     * invoice's document makes, keyed by the contract. A confirmation belongs
     * to a contract, so they also need `subscriptionContractRepository`,
     * `seed.createSubscriber` and `seed.markContractWrittenBeforeConfirmations`.
     */
    contractConfirmationRepository?: ContractConfirmationRepository;
    /**
     * Enables the confirmation archive scenarios: a contract's confirmation is
     * stored once, read back byte for byte, and another file for the same
     * contract is refused. It needs what a contract needs.
     */
    contractConfirmationArchive?: ContractConfirmationArchivePort;
    /**
     * Enables the collection scenarios: an invoice is due once it is
     * delivered — by direct debit from its collection date —, an attempt is
     * started in the invoice's turn, numbered under its key, one not settled
     * at a time and none after one succeeded, its outcome recorded once, and
     * a run takes it on again only once its hold is old enough. An attempt
     * belongs to an issued invoice, so they also need everything the invoice
     * scenarios need, and `transactionRunner`.
     */
    invoiceCollectionRepository?: InvoiceCollectionRepository;
    /**
     * Enables the payment scenarios: a payment is recorded once under its
     * gateway account and reference, in its invoice's turn, settles what the
     * invoice owes and leaves the rest as a credit; an invoice whose total is
     * negative is credited once; a refund pays out the credit its payment left
     * first, then the oldest, and gives it back when it fails; a payout never
     * exceeds what a credit owes; and two writes at once pay nothing out
     * twice. A payment belongs to a collection attempt, so they also need
     * everything the collection scenarios need.
     */
    subscriberPaymentRepository?: SubscriberPaymentRepository;
    /**
     * Enables the payment link and payment page scenarios: a link is kept by
     * the digest of its token, and nothing is stored in place of the digest; an
     * invoice has one page at most that is being opened, open or has a payment
     * on its way; the gateway's answer and what became of a page are recorded
     * once and only from the statuses that may lead there; a payment made on a
     * page names it; and the answer and the payment meeting at the same moment
     * stop neither. A payment settles an invoice, so they also need everything
     * the payment scenarios need.
     */
    invoicePaymentLinkRepository?: InvoicePaymentLinkRepository;
    /**
     * Enables the checkout offer scenarios: an offer is consumed once, and a
     * consume on a transaction that rolls back leaves it open. Neither shipped
     * adapter provides one; an application that implements the port wires it
     * here.
     */
    checkoutOfferRepository?: CheckoutOfferRepository;
    /**
     * Enables the atomic plan-binding scenarios. Adapters should expose this
     * member only for a mode that promises to keep `plan` and
     * `planVersionId` consistent.
     */
    tenantSubscriptionWrite?: TenantSubscriptionWritePort;
    /** Enables BundleVersion validity-window and auto-succession scenarios. */
    bundleRepository?: BundleRepository;
    /**
     * Enables the booking scenarios — the junction a tenant's bundles hang off.
     *
     * Separate from `bundleRepository`, which is the catalog: one answers what
     * may be sold, the other what a tenant actually bought and for which
     * period. `adapter-drizzle` has neither yet.
     */
    subscriptionBundleRepository?: SubscriptionBundleRepository;
    /** Enables PlanVersion lifecycle, identity and validity-window scenarios. */
    planRepository?: PlanRepository;
    /**
     * Enables the catalogue-read scenario: which version of each plan the
     * catalogue names at a moment. Needs `planRepository` to publish and end
     * the versions it reads.
     */
    planCatalogReadSink?: PlanCatalogReadSink;
    /**
     * Enables the promo subscription lookup scenarios.
     *
     * Worth its own entry rather than being folded into
     * `subscriptionRepository`: this is the read a promo code is validated
     * against, so a wrong row here decides that a discount applies to a
     * subscription it was not meant for. It answers by subscription id, not by
     * tenant, which is what makes selecting the wrong row possible at all.
     */
    promoSubscriptionLookup?: PromoSubscriptionLookup;
    /**
     * Enables the applied-settings scenarios: the one row an installation keeps
     * about the configuration it runs on, and the changes noticed between
     * starts. The singleton and the guard are the parts worth a contract — two
     * adapters that upsert differently would leave one of them with two rows
     * and a reader picking one at random, and one whose write ignores the
     * fingerprint it was given lets every replica of a deployment record the
     * same change.
     */
    appliedSettings?: AppliedSettingsPort;
    /**
     * Enables the maintenance window scenarios: at most one window open however
     * many operators open one at once, and every move guarded on the stage the
     * caller read. Both are what the lock rests on — an adapter that let two
     * windows open would leave the platform reading one of them at random, and
     * one whose move ignored the stage would let an unlock and a lock issued
     * together both land.
     */
    maintenanceWindows?: MaintenanceWindowPort;
    /**
     * Enables the installation mark scenarios: the one identifier the operator
     * marked the database with, written where none stands and never over one
     * that does, however many operators mark at once, and replaced only while
     * the identifier the caller read still stands. A deletion compares it with
     * its environment's before it erases anything, so an adapter that let a
     * second mark overwrite the first would let a process meant for another
     * environment claim the database by marking it.
     */
    installationMark?: InstallationMarkPort;
    /**
     * Enables the tenant access scenarios: one open reason per tenant, kind and
     * reference however many writers record it at once, a lift that lands once,
     * and the open reasons read per tenant and for many tenants at once. The
     * platform reads them on every request of a tenant, so an adapter that let a
     * reason open twice would leave one behind when it is lifted, and the tenant
     * held back for a reason that ended.
     */
    tenantAccessHolds?: TenantAccessHoldPort;
    /**
     * Enables the subscription end scenarios: one end per subscription however
     * many runs record it at once, one announced deletion day per subscription
     * however many confirmations announce it at once, each read for many
     * subscriptions in one go, and the two kept apart. The platform records an
     * end once it learns of it and announces a day once a cancellation is
     * confirmed, so an adapter that let a second one land would leave two
     * deletion days for one tenant, and one that counted an announcement as an
     * end would hold a tenant read-only before its subscription ended.
     */
    subscriptionEnds?: SubscriptionEndPort;
    /**
     * Enables the subscriber notice scenarios: one record per subscription,
     * kind and subject however many runs claim it at once, and a claim, a
     * confirmation and a release each guarded on the claim the caller holds.
     * That is what makes a notice once — an adapter that let two runs claim it
     * would send it twice, and one whose confirmation ignored the claim would
     * record a delivery a later run is still making.
     */
    subscriptionNotices?: SubscriptionNoticeRepository;
    /**
     * Enables the deletion record scenarios: one record per tenant however
     * many runs begin it at once, and in the transaction that holds the
     * tenant back for it; a claim taken by one run at a time and taken over
     * once it is stale; what a store counted and when it confirmed recorded
     * once, the first standing; and the subscriber's commercial record
     * counted, its own and no other's. A deletion that could begin twice
     * would erase a tenant from two runs at once, and one whose counts a
     * second run overwrote would record nothing where a store had erased.
     * A record names its subscriber, so they also need `seed.createSubscriber`.
     */
    tenantDeletions?: TenantDeletionRecordPort;
    /**
     * Enables the scenarios of a subscriber's reduction: begun once per
     * subscriber and never while a tenant is linked, claimed by one of two
     * runs and by another once the claim is stale, each gateway customer
     * marked forgotten once, and each failure counted. A reduction that could
     * begin twice would delete a subscriber's gateway customers from two runs
     * at once. A record names its subscriber, so they also need
     * `subscriberRepository`, `seed.createSubscriber` and
     * `seed.closeTenantLink`.
     */
    subscriberShrinks?: SubscriberShrinkRepository;
    /**
     * Enables the retirement announcement scenarios: an announcement kept with
     * both versions, when and by whom, and written in one transaction with the
     * notices that say what it means for each subscription. A retirement whose
     * notices could be lost would take away the cancellation right they carry.
     */
    versionRetirements?: VersionRetirementRepository;
    /**
     * Enables the add-on retirement announcement scenarios: as for a plan
     * version, kept with both versions, when and by whom, and written in one
     * transaction with the notices that say what it means for each booking.
     */
    bundleVersionRetirements?: BundleVersionRetirementRepository;
    /**
     * Enables the feature withdrawal scenarios: a withdrawal kept with its
     * reductions, a feature held to one withdrawal not lifted however many
     * operators announce at once, a lift recorded once, and the withdrawal
     * written in one transaction with the notices that say what it means for
     * each subscription. Two open withdrawals of one feature would reduce every
     * subscription twice.
     */
    featureWithdrawals?: FeatureWithdrawalRepository;
    /**
     * Enables the scenarios that list the subscriptions bound to exactly one
     * plan version, in every tenant — the subscriptions a retirement reaches —
     * and that read subscriptions by id, which an add-on retirement asks for
     * the subscription of each booking it reaches.
     */
    subscriptionUsage?: SubscriptionUsagePort;
}

/** Fixture writers — implemented per adapter against its own schema. */
export interface ContractSeed {
    createPlanVersion(input: {
        planKey: string;
        version: number;
        quotas: Record<string, number>;
        features: string[];
        published: boolean;
        superseded?: boolean;
    }): Promise<{ planVersionId: string }>;
    createSubscription(input: {
        tenantId: string;
        plan: string;
        planVersionId: string;
        /** The version a scheduled change will bind. */
        pendingChangeVersionId?: string;
        status?: string;
        /** Defaults to the column default; set it where a scenario reads it. */
        billingCycle?: string;
        /** Defaults to null; set it where a scenario reads it. */
        startedAt?: Date;
        /**
         * Written to the JSON column as given — the stored value is what the
         * scenario asks the adapter to read, whatever its shape. Defaults to null.
         */
        customLimits?: unknown;
        /** The cancellation's two dates, as stored; both default to null. */
        canceledAt?: Date;
        canceledEffectiveAt?: Date;
        /** The end of a trial; defaults to null. */
        trialEndsAt?: Date;
        /** A pilot, and the day it ends; default not a pilot, with no end. */
        isPilot?: boolean;
        pilotEndsAt?: Date;
        /** The operator's own monthly price, net; defaults to null. */
        customMonthlyNet?: number;
        /** The time zone stored with the billing day; defaults to null. */
        billingTimeZone?: string;
    }): Promise<{ subscriptionId: string }>;
    /**
     * A published BundleVersion to book against.
     *
     * A fixture writer rather than a call into `bundleRepository`: the catalog
     * repository is a subject of the suite, not a tool for setting up someone
     * else's scenario, and a booking scenario that failed because the catalog
     * did would say the wrong thing.
     *
     * Optional because an adapter may not carry the catalog tables at all —
     * `adapter-drizzle` does not. A required writer nobody can implement is a
     * contract that lies about what conformance means; the booking scenarios
     * gate on this and report the gap as a skip instead.
     */
    createBundleVersion?(input: {
        bundleKey: string;
        features: string[];
    }): Promise<{ bundleVersionId: string }>;
    /**
     * Clears a booking's `canceledAt` while leaving `canceledEffectiveAt`.
     *
     * A shape no repository method produces, and one the nullable columns
     * nonetheless permit — so the adapters have to agree on how to read it.
     * Optional: a harness that cannot reach its store directly says so and the
     * scenario skips, rather than the scenario inventing a way in.
     */
    clearBookingRequestDate?(subscriptionBundleId: string): Promise<void>;
    /**
     * Overwrites a booking's `billingCycle` column with the value given.
     *
     * The column is text, and the platform writes only `MONTHLY` or `YEARLY` to
     * it; this writes what nothing else does, so the scenario can ask whether
     * the adapter reads such a value back as one of the two. Optional for the
     * reason `clearBookingRequestDate` is.
     */
    setBookingCycle?(subscriptionBundleId: string, billingCycle: string): Promise<void>;
    createPromoCode(input: {
        code: string;
        maxRedemptions: number | null;
        status?: string;
    }): Promise<{ promoCodeId: string }>;
    /**
     * A subscriber row for a contract scenario to name, linked to no tenant.
     *
     * A fixture writer for the reason `createBundleVersion` is one: the
     * subscriber repository is a subject of its own scenarios, and a contract
     * scenario that failed because of it would say the wrong thing. Optional
     * like the port it stands beside; the contract scenarios report it missing.
     */
    createSubscriber?(input: { legalName: string }): Promise<{ subscriberId: string }>;
    /**
     * Closes the subscriber's live tenant link at `at`, as an application's
     * deletion of the tenant does. No repository method closes one — the
     * platform does not delete tenants yet — so the scenarios that read a
     * subscriber without a live tenant ask for this. Optional for the reason
     * `clearBookingRequestDate` is.
     */
    closeTenantLink?(subscriberId: string, at: Date): Promise<void>;
    /**
     * Marks a contract as one written before confirmations existed, as `db push`
     * leaves every contract it finds when it adds the column: `confirmationDue`
     * false. No repository writes that, which is the point — a contract the
     * platform writes is always due one. Optional for the reason
     * `clearBookingRequestDate` is.
     */
    markContractWrittenBeforeConfirmations?(contractId: string): Promise<void>;
    /**
     * Clears the count of a delivered notice, as
     * `1.0-the-ends-are-read-by-day-and-the-notices-by-tenant.postgres.sql`
     * leaves a notice its migrating role could not see: delivered, with its
     * recipients and no `recipientCount`. No repository writes that, since a
     * confirmation writes both. Optional for the reason
     * `clearBookingRequestDate` is.
     */
    markNoticeDeliveredBeforeItsCount?(noticeId: string): Promise<void>;
    /**
     * Writes the installation mark without its operation, as a database keeps
     * a mark written before marks said how the installation operates: the
     * column default decides it. No repository writes that, since every mark
     * the platform writes names its operation. Optional for the reason
     * `clearBookingRequestDate` is.
     */
    markInstallationBeforeItsOperation?(
        mark: Omit<InstallationMark, 'testOperation'>,
    ): Promise<void>;
}

export interface PersistenceContractHarness {
    adapter: ContractAdapterInstances;
    seed: ContractSeed;
    /** Empties the platform tables — runs before every scenario. */
    reset(): Promise<void>;
    /**
     * How many sessions of the database wait for a lock right now, on
     * PostgreSQL the `wait_event_type = 'Lock'` rows of `pg_stat_activity`. A
     * scenario that shows a call waiting then ends as soon as it does; without
     * this member it holds the lock for two seconds to see that the call does
     * not come through. Either way a call that lands later than that is not
     * judged.
     *
     * Asked while the scenario holds its transactions, so it needs a
     * connection beside theirs. Unanswered, it leaves the two seconds as they
     * are.
     */
    sessionsWaitingForALock?(): Promise<number>;
    /** Teardown after the last scenario (close pools etc.). */
    close?(): Promise<void>;
}

/**
 * A part of the contract an adapter may deliberately not provide.
 *
 * Each names the members its scenarios need; `contract.ts` holds the list with
 * what each one checks.
 */
export type ContractGap =
    | 'atomicPlanBinding'
    | 'atomicOnboarding'
    | 'promoCodes'
    | 'promoCodeRedemptions'
    | 'promoCodeHolds'
    | 'promoSubscriptionLookup'
    | 'planRepository'
    | 'planLifecycle'
    | 'planCatalogRead'
    | 'planRetirement'
    | 'planVersionReads'
    | 'planVersionRetirement'
    | 'planDraftPublish'
    | 'planDraftDiscard'
    | 'bundleRepository'
    | 'bundleValidity'
    | 'bundleDraftDiscard'
    | 'bundleDraftPublish'
    | 'bundleRetirement'
    | 'bundleBookings'
    | 'halfCancelledBookingSeed'
    | 'foreignBookingCycleSeed'
    | 'countByPlanVersionId'
    | 'audit'
    | 'mfa'
    | 'subscriptionContracts'
    | 'subscribers'
    | 'closedTenantLinkSeed'
    | 'paymentEventLog'
    | 'subscriberPaymentMethods'
    | 'subscriberLedger'
    | 'subscriptionInvoices'
    | 'invoiceArchive'
    | 'termsArchive'
    | 'contractConfirmations'
    | 'contractConfirmationArchive'
    | 'invoiceCollections'
    | 'subscriberPayments'
    | 'invoicePaymentLinks'
    | 'subscriberJoins'
    | 'checkoutOffers'
    | 'appliedSettings'
    | 'maintenanceWindows'
    | 'installationMark'
    | 'installationMarkBeforeOperationSeed'
    | 'tenantAccessHolds'
    | 'subscriptionEnds'
    | 'cancelledSubscriptions'
    | 'subscriptionNotices'
    | 'uncountedNoticeSeed'
    | 'tenantDeletions'
    | 'subscriberShrinks'
    | 'versionRetirements'
    | 'subscriptionUsage'
    | 'boundSubscriptions'
    | 'bundleVersionRetirements'
    | 'bookingsOfVersion'
    | 'bookingsMoved'
    | 'bookingsScheduled'
    | 'subscriptionsById'
    | 'subscriptionsByTenant'
    | 'featureWithdrawals'
    | 'bookingsEndedNow'
    | 'bookingsEndPutBack'
    | 'bookingsFirstPeriodOpened'
    | 'subscriptionsEndedNow'
    | 'subscriptionsStartedAgain'
    | 'trialsEnded'
    | 'trialsConverted';

export interface PersistenceAdapterContractOptions {
    /** Display name in the test output, e.g. `'adapter-prisma @ postgres16'`. */
    name: string;
    /** Builds the harness once for the whole suite. */
    create(): Promise<PersistenceContractHarness>;
    /**
     * The parts this adapter deliberately does not provide. Their scenarios
     * report as skipped; a part missing without being named here fails its
     * scenarios, and a part named here that the harness does provide fails
     * the suite.
     */
    gaps?: readonly ContractGap[];
}
