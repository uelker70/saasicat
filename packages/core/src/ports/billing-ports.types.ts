import type { TransactionContext } from './core-ports.types.js';
import type { CustomLimits } from '../custom-limits.js';
import type { PromoCodeRedemptionRecord } from './promo-ports.types.js';
import type {
    BookingCancellationRead,
    BookingVersionRead,
    CancelSubscriptionBundleData,
    CreateSubscriptionBundleData,
    SubscriptionBundleRecord,
} from '../subscription.types.js';
import type {
    ArchivedContractConfirmation,
    ContractConfirmationRecord,
    ContractConfirmationReplacement,
    ContractConfirmationStanding,
    ContractConfirmationToArchive,
    NewContractConfirmationRendering,
} from '../contract-confirmation.types.js';
import type {
    ContractAgreement,
    NewSubscriptionContractData,
    RunningContractIssuers,
    SubscriptionContractFilter,
    SubscriptionContractRecord,
    SupersedeSubscriptionContractData,
    TerminateSubscriptionContractData,
} from '../subscription-contract.types.js';
import type {
    CreateSubscriberData,
    SubscriberContactChange,
    SubscriberCorrectionData,
    SubscriberCorrectionRecord,
    SubscriberCorrectionResult,
    RecordedVatIdCheck,
    SubscriberBusinessStatusData,
    SubscriberBusinessStatusResult,
    SubscriberRecord,
    SubscriberSearch,
    SubscriberSearchPage,
    SubscriberTaxOriginChangeRecord,
    SubscriberTenantLinkRecord,
    SubscriberVatIdCheckRecord,
    SubscriberWithCurrentCheck,
} from '../subscriber.types.js';
import type { VatIdCheck } from '../tax.types.js';
import type { DocumentOperations } from '../installation-mark.types.js';
import type {
    SubscriberJoinRecord,
    SubscriberJoinState,
    SubscriberJoinWrite,
} from '../subscriber-join.types.js';
import type {
    ContractRegisterRecordPage,
    ContractRegisterWindow,
} from '../contract-register.types.js';
import type { InvoiceSettlementRecord } from '../invoice-export.types.js';
import type { InvoiceWriteOffRecord, NewInvoiceWriteOff } from '../invoice-write-off.types.js';
import type { NewSubscriberCharge, SubscriberChargeRecord } from '../subscriber-ledger.types.js';
import type {
    AbandonPaidOutcome,
    InvoiceCollectionRecord,
    NewInvoiceCollection,
    PlannedInvoiceCollection,
    SubmittedInvoiceCollection,
} from '../invoice-collection.types.js';
import type {
    InvoicePaymentLinkRecord,
    NewInvoicePaymentLink,
} from '../invoice-payment-link.types.js';
import type {
    InvoicePaymentPageRecord,
    InvoicePaymentPageResolution,
    NewInvoicePaymentPage,
} from '../invoice-payment-page.types.js';
import type {
    CollectionOutcome,
    OpenedInvoicePaymentPage,
    PaymentMethodType,
} from '../payment-gateway.types.js';
import type {
    NewSubscriberPayment,
    NewSubscriberPayout,
    RecordedSubscriberPayment,
    RecordedSubscriberPayout,
    RecordedSubscriberRefund,
    RecordedSubscriberReversal,
    ReportedSubscriberRefund,
    ReportedSubscriberReversal,
    SubscriberReversalRecord,
    SubscriberCreditRecord,
    SubscriberCreditStanding,
    SubscriberPaymentRecord,
    SubscriberRefundRecord,
} from '../subscriber-payment.types.js';
import type {
    ClosedReconciliationCase,
    CloseReconciliationCase,
    ReconciliationCaseState,
    SubscriberReconciliationCaseRecord,
} from '../subscriber-reconciliation.types.js';
import type { CalendarDay } from '../zoned-day.js';
import type { SubscriptionSpecialTerm } from '../special-terms.js';
import type {
    InvoiceRegisterPage,
    InvoiceRegisterRange,
    IssuedInvoiceAmounts,
} from '../invoice-register.types.js';
import type { OwedCreditPage, OwingInvoicePage, OpenItemTotals } from '../open-items.types.js';
import type {
    IssuedSubscriptionInvoiceCancellation,
    NewSubscriptionInvoice,
    NewSubscriptionInvoiceCancellation,
    SubscriptionInvoiceCancellationRecord,
    SubscriptionInvoiceChain,
    SubscriptionInvoiceRecord,
} from '../subscription-invoice.types.js';
import type { InvoicePaymentShare, MovedPaymentPart } from '../subscription-invoice-correction.js';
import type {
    NewInvoiceRendering,
    SubscriptionInvoiceDocumentRecord,
} from '../invoice-document.types.js';

// -----------------------------------------------------------------------------
// Billing repository and tenant self-service ports
// -----------------------------------------------------------------------------

/**
 * Snapshot form of a `Subscription` row for the EntitlementService
 * computation. The consumer maps its Prisma structure onto this form.
 */
export interface SubscriptionRecord {
    id: string;
    tenantId: string;
    plan: string;
    status: string;
    isPilot?: boolean;
    trialEntitlementPlan?: string | null;
    pendingPlan?: string | null;
    pendingEffectiveAt?: Date | null;
    customLimits?: CustomLimits | null;
    planVersionId: string;
    planVersion: PlanVersionRecord;
    /**
     * When a cancellation was declared, and when it takes effect.
     *
     * Required, and required together, because entitlement resolution ends a
     * subscription by reading them: without the second date it cannot tell a
     * subscription that ends next January from one that ended last January, and
     * it grants the latter everything. Nothing else in the platform would
     * notice — no repository filters a cancelled subscription out, and stopping
     * the billing period is a different decision from ending what a tenant may
     * do.
     *
     * `null` on both means no cancellation. On a row written before the two
     * fields separated, `canceledAt` carries the effective date and
     * `canceledEffectiveAt` is genuinely null; every reader in the platform
     * applies `canceledEffectiveAt ?? canceledAt` for that reason.
     */
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
    /**
     * The window the subscription is billed in, where the store reads it. An
     * add-on booking is priced from it before the lock on the subscription and
     * decided again where the record moved (`BookingLock`), and so is the day
     * a cancellation lands on: a store that leaves it out lets a booking
     * priced from a window that rolled meanwhile be written as decided, and a
     * cancellation land before a period the subscriber has been charged for.
     */
    billingWindow?: SubscriptionBillingWindow;
    /**
     * The rhythm and the plan version of the change the subscription has
     * scheduled, beside `pendingPlan` and `pendingEffectiveAt`; null where
     * nothing is scheduled or the change names no version. The run that makes
     * a scheduled change decides it before the lock on the subscription and
     * decides again where the record moved (`BookingLock`): a store that
     * leaves them out lets a change the subscriber rescheduled meanwhile into
     * another rhythm or another version of the same plan, for the same day, be
     * written as it was found, and the change scheduled now be lost with it.
     */
    pendingBillingCycle?: string | null;
    pendingChangeVersionId?: string | null;
    /**
     * The end of the trial, and the end of what the subscriber committed to;
     * null where there is none. With `billingWindow` they say where a
     * cancellation lands, which is decided before the lock on the
     * subscription and again where the record moved (`BookingLock`): a store
     * that leaves them out lets a cancellation land on the end of a trial or
     * a commitment that was moved meanwhile.
     */
    trialEndsAt?: Date | null;
    minimumTermUntil?: Date | null;
}

/** The rhythm a subscription is billed in and the period it is in; no period on a trial. */
export interface SubscriptionBillingWindow {
    billingCycle: string;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
}

/** Snapshot of a `PlanVersion` row. */
export interface PlanVersionRecord {
    planId: string;
    quotas: Record<string, number>;
    features: string[];
}

/**
 * Read adapter for subscriptions. The consumer implementation loads from its
 * own `Subscription` table incl. eager-loaded `planVersion`
 * and maps to `SubscriptionRecord`.
 */
export interface SubscriptionRepository {
    /** Returns a tenant's subscription or null. */
    findByTenantId(tenantId: string): Promise<SubscriptionRecord | null>;
    /**
     * Like `findByTenantId`, but within the transaction with a row lock held
     * until it ends (`SELECT ... FOR NO KEY UPDATE`): a second transaction
     * locking the same tenant, and a write of the row itself, wait for it. A
     * write that only refers to the row through a foreign key — a booking, a
     * promo redemption — does not, since the holder changes no key; with
     * `FOR UPDATE` it would, and a holder waiting on what such a writer holds
     * would deadlock with it. Taken by the transactional `enforceLimit` path,
     * an add-on booking and the conclusion of a checkout offer, to serialize
     * them per tenant.
     */
    findByTenantIdLocked(
        tenantId: string,
        tx: TransactionContext,
    ): Promise<SubscriptionRecord | null>;

    /**
     * Counts subscriptions that bind a specific PlanVersion — both
     * via the active `planVersionId` and via the version a scheduled change will
     * bind (`pendingChangeVersionId`).
     * Needed by the `PlanVersionsService` for the editability decision:
     * a published-but-future PlanVersion stays correctable only as long
     * as no booking references it.
     *
     * Optional for backwards-compat reasons — if an adapter does not
     * implement the method, the service defensively treats the version as
     * frozen (fail-closed). Implementation hint: count in a single
     * COUNT(*) over the subscription table with an OR over the two
     * FK columns — not in two separate queries, to avoid race conditions.
     *
     * Counts across every tenant. The platform calls it inside
     * `RlsBypassPort`; an implementation on a tenant-scoped client has to see
     * every tenant's rows there. Whether the frame lifts the policy for this
     * query is up to the application's bypass and the database layer behind it
     * — one that lifts only reads such as `find*` leaves a `count` filtered, and
     * then the implementation lifts the policy itself. A subscriber hidden from
     * the count counts as nobody, which opens the version for editing.
     */
    countByPlanVersionId?(planVersionId: string): Promise<number>;

    /**
     * Counts active (= not-canceled, or cancellation still in the future)
     * SubscriptionBundle entries that bind a specific BundleVersion.
     * Bundles are versioned and marketed independently (analogous to
     * plans); the `BundlesService` needs the count for the editability
     * decision of a published-but-future BundleVersion.
     *
     * Implementation since P11.7.3: direct COUNT on
     * `subscription_bundles WHERE bundleVersionId = ? AND
     * (canceledAt IS NULL OR canceledEffectiveAt > NOW())`. Apps without
     * a SubscriptionBundle schema (or without the platform migration) can
     * still return 0; the editability feature is then no longer
     * fail-closed against bookings, but still latest-in-chain +
     * validFrom-future.
     *
     * Optional — if not implemented, the service defensively treats the
     * version as frozen (fail-closed).
     *
     * Counts across every tenant, inside `RlsBypassPort`, and has to see every
     * tenant's rows there, as `countByPlanVersionId` does.
     */
    countByBundleVersionId?(bundleVersionId: string): Promise<number>;

    /**
     * Counts active subscriptions (status `ACTIVE` or `TRIAL`) per plan key,
     * platform-wide across every tenant — feeds the tenant column of the
     * SuperAdmin plan list (`GET /admin/catalog/plans/tenant-counts`).
     * Cross-version: counts the plan, not a single PlanVersion
     * (subscriptions on superseded versions are included).
     *
     * Returns a map `planKey → count`; plans without an active subscription
     * are missing (UI defaults to 0). Platform-wide count across all tenants:
     * the platform calls it inside `RlsBypassPort`, and an implementation has to
     * see every tenant's rows there, as for `countByPlanVersionId`.
     *
     * Optional — if not implemented, the tenant column stays 0.
     */
    countActiveByPlanKey?(): Promise<Record<string, number>>;
}

/**
 * Adapter for the `subscription_bundles` junction.
 * Consumers implement it against their Prisma table. Writing
 * via `add` / `cancel` is always a side effect of the subscription-service
 * methods — the repository is dumb persistence, no domain
 * constraints (plan compatibility, minimum-term default) here.
 */
export interface SubscriptionBundleRepository {
    /**
     * All bundle bookings of a subscription, newest first; read on `tx` where
     * it is given, as `findById` is.
     */
    listBySubscription(
        subscriptionId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord[]>;
    /**
     * A single booking (for the cancel/detail flow). Where `tx` is given, read
     * on it: the caller holds the subscription's row locked there and decides
     * from what its transaction sees, and a store that confines a request
     * inside its transaction to its tenant refuses a read beside it.
     */
    findById(
        subscriptionBundleId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null>;
    /**
     * Active bookings of a subscription (`canceledAt IS NULL OR
     * canceledEffectiveAt > NOW()`). Used by the Entitlement path.
     *
     * `tx` is set when the call happens inside `enforceLimit`'s interactive
     * transaction — adapters should then query on the transaction connection
     * instead of drawing an extra pool connection (starvation guard, #70).
     */
    listActiveBySubscription(
        subscriptionId: string,
        asOf?: Date,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord[]>;
    /**
     * Writes a booking. Where `tx` is given, the write goes on it: the caller
     * holds its subscription's row locked on that transaction
     * (`SubscriptionRepository.findByTenantIdLocked`) and decided the booking
     * there, so the booking stands or falls with that transaction, and whoever
     * locks the subscription next sees it only once the transaction commits. A
     * store that ignores `tx` writes the booking for good even where the
     * caller rolls back; one that confines a request inside its transaction to
     * its tenant (row-level security) refuses the write beside it.
     */
    add(
        data: CreateSubscriptionBundleData,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord>;
    /**
     * Sets `canceledAt` + `canceledEffectiveAt`, only while the booking is
     * not cancelled, where `data.whileOn` is given still on that version with
     * that switch, and where `data.whilePeriod` is given still in that period.
     * Throws `subscriptionBundleGone` on a booking that is gone,
     * `subscriptionBundleAlreadyCancelled` on one cancelled already, and
     * `subscriptionBundleMovedMeanwhile` on one that stands elsewhere than
     * `whileOn` or `whilePeriod`, asked in that order. Every path that ends a
     * booking before its term reads each as one another request changed first —
     * a plan change answers `SUBSCRIPTION_CHANGED`, an end at once after a
     * feature withdrawal `CANCELLATION_TERMS_CHANGED`. A tenant's own
     * cancellation gives `whilePeriod` and answers a move with
     * `SUBSCRIPTION_CHANGED`: a change made at once charges the next period and
     * moves the booking on to it beside the cancellation, and a store that
     * ignores the condition ends the add-on before a month already paid.
     *
     * Where `tx` is given, the write and every read it answers from go on it:
     * the caller ends the booking beside what it writes on that transaction
     * (a booking, a record of the end), so the end stands or falls with it,
     * and nobody else sees the end before it commits. A refusal leaves the
     * transaction usable — it is answered from a read, not from a failed
     * statement. A store that ignores `tx` ends the booking for good even
     * where the caller rolls back, and the tenant loses an add-on nothing
     * replaces; one that confines a request inside its transaction to its
     * tenant (row-level security) refuses the write or the read beside it.
     */
    cancel(
        subscriptionBundleId: string,
        data: CancelSubscriptionBundleData,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord>;
    /**
     * "Undo cancellation": resets `canceledAt` + `canceledEffectiveAt` to
     * NULL. Only meaningful as long as the cancellation is not yet effective
     * (`canceledEffectiveAt > NOW()`); the validity check is done by the service.
     * Where `tx` is given, the write goes on it, as `add`'s does: the caller
     * holds the subscription's row locked there.
     */
    reactivate(
        subscriptionBundleId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord>;
    /**
     * Counts active bundle bookings for a BundleVersion (same
     * semantics as `SubscriptionRepository.countByBundleVersionId`, only
     * directly on the junction adapter). Shared by both repository
     * implementations to avoid drift.
     */
    countActiveByBundleVersionId(bundleVersionId: string, asOf?: Date): Promise<number>;
    /**
     * Every booking of the add-on version `bundleVersionId`, in every tenant,
     * whatever its state. The platform reads it to find the bookings an add-on
     * retirement reaches, inside the RLS bypass, and decides itself which of
     * them are still running.
     *
     * Optional, so a repository written before it keeps working; retiring an
     * add-on version over one without it is refused at start-up.
     */
    listOfVersion?(bundleVersionId: string): Promise<SubscriptionBundleRecord[]>;
    /**
     * Moves the booking `subscriptionBundleId` from the add-on version `from`
     * onto `to` and answers it as it now stands, or null where it is not on
     * `from` any more, where its cancellation does not stand as
     * `options.whileCancellation` says it was read, or where it is gone.
     * Nothing else changes: its period, its terms, its rhythm and its
     * cancellation stay as they are. Conditional on `from`, so a move and the
     * put-back of a move that could not write its contract never write over
     * each other, nor two runs over one booking.
     *
     * `options.whileCancellation` is the cancellation the caller read the
     * booking with — none, or the moment it was declared and the moment it
     * takes effect — and a condition of the same write: where the booking
     * ended, was cancelled, or had its cancellation taken back or moved to
     * another day since that read, nothing is written. A booking read as
     * cancelled for a later day, and still so, moves and keeps its
     * cancellation. Every path that reads a booking and then moves it as a
     * decision of its own hands it in: a newer version taken at once, the
     * early switch to a retirement's replacement, and the run that makes a
     * switch scheduled for the end of a term. Two writes leave it out, and
     * move a booking whatever its cancellation: the put-back of a move whose
     * contract could not be written, which has to succeed, and a retirement's
     * move on its date, which takes along a booking cancelled for a later
     * day. Absent, the cancellation does not matter. A store that ignores it
     * moves the booking whatever its cancellation: one that ended between the
     * caller's read and this write then stands ended and on `to`. The platform
     * puts it back where the contract of the switch cannot be written; in a
     * trial, where a switch writes no contract, it stays so.
     *
     * Where `tx` is given, the write and the read it answers from go on it, as
     * `cancel`'s do, and a null leaves the transaction usable; a store that
     * ignores `tx` moves the booking for good even where the caller rolls back.
     *
     * An add-on retirement moves a booking at its date, and a subscriber by
     * taking a newer version offered (`SC-BUN-058`). Optional, so a repository
     * written before it keeps working; retiring an add-on version over one
     * without it is refused at start-up, and no newer version is offered.
     */
    moveToVersion?(
        subscriptionBundleId: string,
        from: string,
        to: string,
        options?: {
            /** The cancellation the caller read the booking with: the write is conditional on it. */
            whileCancellation?: BookingCancellationRead;
        },
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null>;
    /**
     * Schedules the booking `subscriptionBundleId` to continue on the add-on
     * version `to` from `effectiveAt` — `pendingBundleVersionId` and
     * `pendingVersionEffectiveAt` — and answers it as it now stands, or null
     * where it is not on `from` any more, already has a switch scheduled, does
     * not have the cancellation `switchTo.whileCancellation` says it was read
     * with, or is gone. Nothing else changes, its version included: the switch
     * is made at that moment by the run (`listScheduledVersionsDue`).
     *
     * `switchTo.whileCancellation` is a condition of the same write, as
     * `moveToVersion`'s is: a newer version taken for the end of the term
     * hands in the cancellation it read the booking with, so no switch is
     * scheduled for a booking that ended, was cancelled, or had its
     * cancellation taken back or moved to another day since. Absent, the
     * cancellation does not matter. A store that ignores it schedules the
     * switch whatever the cancellation; the run clears the switch of a booking
     * that has ended by its moment (`SC-BUN-081`).
     *
     * Where `tx` is given, the write and the read it answers from go on it, as
     * `moveToVersion`'s do; a store that ignores `tx` leaves the switch
     * scheduled even where the caller rolls back.
     *
     * Optional, and so are the two methods after it: without all three, a
     * newer version that takes something away is not offered.
     */
    scheduleVersion?(
        subscriptionBundleId: string,
        switchTo: {
            from: string;
            to: string;
            effectiveAt: Date;
            /** What the subscriber agrees to by scheduling it, stored with it. */
            agreement: ContractAgreement;
            /** The cancellation the caller read the booking with: the write is conditional on it. */
            whileCancellation?: BookingCancellationRead;
        },
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null>;
    /**
     * Clears the switch scheduled for the booking `subscriptionBundleId`, and
     * answers it as it now stands; null where no switch to `to` is scheduled
     * any more, or it is gone. Its version stays as it is.
     *
     * Where `tx` is given, the write and the read it answers from go on it, as
     * `moveToVersion`'s do; a store that ignores `tx` drops the switch the
     * subscriber took even where the caller rolls back.
     */
    unscheduleVersion?(
        subscriptionBundleId: string,
        to: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null>;
    /**
     * Every booking, in every tenant and whatever its state, with a switch
     * scheduled to take effect at or before `asOf` — oldest first. The
     * platform reads it inside the RLS bypass and decides itself which of
     * them still move.
     */
    listScheduledVersionsDue?(asOf: Date): Promise<SubscriptionBundleRecord[]>;
    /**
     * Ends at `input.at` the booking `subscriptionBundleId` whose cancellation
     * was declared for a later date, provided its effective date is still
     * `input.expectedCanceledEffectiveAt` and, where `input.whileOn` is given,
     * it is still on that version with that switch, and answers it as it now
     * stands; null where its cancellation or its version moved meanwhile, or
     * it is gone. Both
     * cancellation fields become `input.at`. What a feature withdrawn for an
     * external reason lets a subscriber do, cancelled or not; a booking not
     * cancelled is ended through `cancel`.
     *
     * Where `tx` is given, the write and the read it answers from go on it, as
     * `cancel`'s do, and a null leaves the transaction usable; a store that
     * ignores `tx` ends the booking for good even where the caller rolls back.
     *
     * Optional, so a repository written before it keeps working; without it, a
     * booking already cancelled for a later date cannot be ended at once.
     */
    endNow?(
        subscriptionBundleId: string,
        input: EndNowInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null>;
    /**
     * Writes back the cancellation the booking `subscriptionBundleId` had
     * before it was ended at once at `input.endedAt` — none, or the one
     * declared for a later date — provided both its cancellation fields are
     * still `input.endedAt`, and answers it as it now stands; null where it
     * ends otherwise meanwhile, or is gone. Nothing else of it changes.
     *
     * An add-on ended at once and the contract without it are one
     * (`SC-BUN-067`): where that contract cannot be written, the booking goes
     * back to running as it was. Optional, so a repository written before it
     * keeps working; without it, an end whose contract cannot be written
     * stands, and the log names the booking.
     */
    restoreCancellation?(
        subscriptionBundleId: string,
        input: RestoreCancellationInput,
    ): Promise<SubscriptionBundleRecord | null>;
    /**
     * Writes the first period of the booking `subscriptionBundleId`, one made
     * while its plan had none — in a trial — and answers it as it now stands.
     * Null, writing nothing, where it has either end of a period by now, its
     * cancellation does not stand as `input.whileCancellation` says it was
     * read, it is not a booking of `input.subscriptionId`, or it is gone.
     * Nothing else of it changes. One conditional statement, so of two callers
     * one opens the period.
     *
     * A booking read as cancelled for a later day, and still so, gets its
     * period and keeps its cancellation: it runs until then and is charged
     * until then. Whether a booking still runs when the period begins, and
     * where its end cuts the period short, the caller decides from the
     * cancellation it hands in; a store does not judge either.
     *
     * Where `tx` is given, the write and the read it answers from go on it, as
     * `cancel`'s do: the caller opens the plan's first period and writes the
     * charges beside it, so they stand or fall together, and a null leaves the
     * transaction usable. A store that ignores `tx` keeps the period where the
     * caller rolls back.
     *
     * Optional, so a repository written before it keeps working. Without it, a
     * booking made in a trial cannot be given a period, and one without a
     * period is never charged.
     */
    openFirstPeriod?(
        subscriptionBundleId: string,
        input: OpenFirstPeriodInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null>;
    /**
     * Moves the booking `subscriptionBundleId` on from the period that ended at
     * `input.expectedPeriodEnd` to the one named, and answers it as it now
     * stands. Null, writing nothing, where its period ends at another moment by
     * now, its cancellation does not stand as `input.whileCancellation` says it
     * was read, it is not a booking of `input.subscriptionId`, or it is gone.
     * Nothing else of it changes. One conditional statement, so it never writes
     * over what a renewal opened meanwhile.
     *
     * The platform calls it while the application's renewal is late, for every
     * booking whose periods a change charges first: all of them where the
     * change opens a billing window of the plan's own, and those it ends where
     * it runs in the same rhythm or is a newer version of the plan. The
     * booking's row has to name the last period charged. Left on the one
     * before, the next renewal would count on from there by the plan's new day,
     * into days that are charged already; and where the change is refused once
     * it charged, a cancellation would end the booking before a period it paid.
     *
     * Where `tx` is given, the write and the read it answers from go on it, as
     * `openFirstPeriod`'s do: the charges stand on the same transaction. A
     * store that ignores `tx` moves the booking for good even where the charges
     * roll back.
     */
    openNextPeriod(
        subscriptionBundleId: string,
        input: OpenNextPeriodInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null>;
}

/** What opening the first period of a booking made without one is told to write. */
export interface OpenFirstPeriodInput {
    /**
     * The subscription the caller decided for: the write is conditional on the
     * booking being one of it, so none of another tenant's is ever billed.
     */
    readonly subscriptionId: string;
    /**
     * The cancellation the caller read the booking with: the write is
     * conditional on it, as `moveToVersion`'s is. Required, since the period
     * is decided from it — a store told nothing would bill a booking past an
     * end declared meanwhile.
     */
    readonly whileCancellation: BookingCancellationRead;
    readonly periodStart: Date;
    readonly periodEnd: Date;
}

/** What moving a booking on to a later period is told to write. */
export interface OpenNextPeriodInput extends OpenFirstPeriodInput {
    /** The end of the period the caller read the booking in: the write is conditional on it. */
    readonly expectedPeriodEnd: Date;
}

/** What putting back a booking ended at once is told to write. */
export interface RestoreCancellationInput {
    /** The moment it was ended at: the write is conditional on it. */
    readonly endedAt: Date;
    /** When the cancellation it had was declared, or null where it had none. */
    readonly canceledAt: Date | null;
    /** When that cancellation lands, or null where it had none. */
    readonly canceledEffectiveAt: Date | null;
}

/** What ending at once something cancelled for a later date is told to write. */
export interface EndNowInput {
    /** The moment it ends, and the moment that is declared. */
    readonly at: Date;
    /** The effective date of the cancellation the caller read: the write is conditional on it. */
    readonly expectedCanceledEffectiveAt: Date;
    /**
     * Where the caller read the booking, where it decided to end it for that
     * version alone: the write is conditional on it too. Absent, the version
     * does not matter.
     */
    readonly whileOn?: BookingVersionRead;
}

/**
 * What starting a subscription again after its end landed takes: the tenant
 * came back with a new subscription on the same row (`SC-CANC-039`).
 */
export interface StartAgainInput {
    readonly planId: string;
    readonly cycle: string;
    /** The new subscription's first period, which it is billed from. */
    readonly periodStart: Date;
    readonly periodEnd: Date;
    /**
     * The zone of the installation the return is made in (`installationZoneOf`):
     * the new window is counted in it, and the row records it with the day the
     * window is billed on (`columnsOfPeriodOpened`).
     */
    readonly timeZone: string;
    /**
     * The effective date of the landed cancellation the caller decided from:
     * the write takes the row only while that cancellation stands.
     */
    readonly expectedCanceledEffectiveAt: Date;
    /**
     * The version the new subscription's contract was composed for, bound
     * exactly — never the one in effect instead. Null where the write binds no
     * version (`bindsPlanVersion` false).
     */
    readonly planVersionId: string | null;
    /**
     * `true`: bind `planVersionId` or nothing, as a plan change's
     * `quotedVersionOnly` does. Where that version no longer takes bookings by
     * `periodStart` — it has not begun, or it has ended (`SC-PLAN-016`) — the
     * write claims nothing and answers `claimed: false`. A return passes it
     * for the version its preview showed, which it read on sale a moment
     * before. Left out, `planVersionId` is bound as named.
     */
    readonly quotedVersionOnly?: boolean;
}

/** What `startAgain` answers with. */
export interface StartAgainResult {
    /**
     * False where the cancellation read moved, or never landed, or the version
     * asked for alone takes no bookings, and nothing was written.
     */
    readonly claimed: boolean;
    /**
     * The special terms the subscription carried as it was started again,
     * which starting it ended; empty where it carried none, or claimed
     * nothing.
     */
    readonly endedSpecialTerms: readonly SubscriptionSpecialTerm[];
}

/** What ending a trial that ran out takes. */
export interface EndTrialInput {
    /** The moment the end is declared. */
    readonly at: Date;
    /**
     * The end of the trial the caller read, which the cancellation lands at:
     * the write is conditional on the trial still ending then.
     */
    readonly trialEndsAt: Date;
}

/** What converting a trial that ran out into a paid subscription takes. */
export interface ConvertTrialInput {
    /** The end of the trial the caller read: the write takes the row only while the trial ends then. */
    readonly trialEndsAt: Date;
    /**
     * The version the caller read the subscription bound to: the write takes
     * the row only while that binding holds, since the contract was decided
     * from it. Null where the write binds no version (`bindsPlanVersion`
     * false), which has none to claim.
     */
    readonly expectedPlanVersionId: string | null;
    /**
     * The plan and the rhythm the subscription is paid in: the ones it is on,
     * or those of the change scheduled for the end of the trial.
     */
    readonly planId: string;
    readonly cycle: string;
    /**
     * The version of `planId` the contract names, bound exactly, whether or
     * not it is still on sale: the subscriber is on it or agreed to it. Null
     * where the write binds no version.
     */
    readonly planVersionId: string | null;
    /** The first paid period, which the subscription is billed from. */
    readonly periodStart: Date;
    readonly periodEnd: Date;
    /**
     * The zone of the installation the conversion is made in
     * (`installationZoneOf`), recorded with the day the window is billed on
     * (`columnsOfPeriodOpened`).
     */
    readonly timeZone: string;
}

/** What `convertTrial` answers with. */
export interface ConvertTrialResult {
    /** False where the row is not, or no longer, the trial the caller read, and nothing was written. */
    readonly converted: boolean;
}

/**
 * Append-only repository for V3 SubscriptionContracts. Contracts are the
 * contractually binding source for billing and entitlement; catalog FKs are only
 * trace data. Implementations may close existing contracts (at the domain level)
 * only via `terminate`, not overwrite LineItems/Snapshots.
 */
export interface SubscriptionContractRepository {
    /**
     * The contracts `filter` selects, with their lines; on `tx` where the
     * caller holds one. The lock a booking or a change of plan is written
     * under reads the tenant's contracts again on its transaction, and a store
     * that confines a request to its tenant there refuses a read beside it.
     */
    list(
        filter: SubscriptionContractFilter,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord[]>;
    /** The contract `contractId` with its lines; on `tx` where the caller holds one. */
    findById(
        contractId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null>;
    /**
     * `tx` is set when the call happens inside `enforceLimit`'s interactive
     * transaction — adapters should then query on the transaction connection
     * instead of drawing an extra pool connection (starvation guard, #70).
     */
    findActiveByTenantId(
        tenantId: string,
        asOf?: Date,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null>;
    /**
     * Writes the contract with the parties it names. With `tx`, the contract is
     * written on that transaction and undone with it.
     */
    create(
        data: NewSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord>;
    /**
     * The contract concluded from a checkout offer (`originalOfferId`), or
     * `null` when none was. An offer is consumed once and so yields one
     * contract (`SC-MKT-017`); where an application's own path wrote two, the
     * earliest is returned, so the answer does not depend on read order.
     */
    findByOriginalOfferId(
        offerId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null>;
    /**
     * Ends the contract at `data.effectiveUntil`, earlier or later than it
     * ended before, where it is `active` or `scheduled`. One that is over —
     * `terminated`, or `superseded` by a successor — keeps the end it has, and
     * the call is refused with `subscriptionContractClosed`: writing an end
     * into it would leave its successor running without one.
     *
     * The condition belongs to the write, as `supersede`'s does: a successor
     * may take the contract's place after the caller read it, and an
     * implementation that looks first and then writes by the id alone ends the
     * contract that was replaced.
     *
     * With `tx`, written on that transaction and undone with it: the platform
     * ends a contract on the transaction that holds the lock on its
     * subscription, where it reads the end the subscription has.
     */
    terminate(
        contractId: string,
        data: TerminateSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord>;
    /**
     * Ends a contract at `data.at` with the status `superseded`, where it is
     * still as the caller read it: `active` or `scheduled`, and ending when it
     * ended then. `null`, with nothing written, where it has moved since —
     * another successor took its place, or a cancellation capped or ended it.
     *
     * The condition belongs to the write rather than to a read before it. Two
     * callers superseding one contract at once — a plan change and an
     * operator's refresh, say — then end with one successor: the second write
     * finds the status the first one left and changes nothing, where a read
     * followed by a plain update would give the tenant two contracts in force.
     *
     * With `tx`, written on that transaction and undone with it, so that the
     * successor written beside it lands with it or not at all.
     */
    supersede(
        contractId: string,
        data: SupersedeSubscriptionContractData,
        tx?: TransactionContext,
    ): Promise<SubscriptionContractRecord | null>;
    /**
     * The contracts concluded and not yet over, with the issuer each was
     * concluded under: how many there are, and the first `limit` of them,
     * oldest first. `limit` caps the list and not the count, so a start refused
     * over a changed issuer identity says how many contracts it means before it
     * names any of them.
     *
     * Running means `active` or `scheduled` AND not ended at `asOf` — the same
     * window `findActiveByTenantId` uses on its upper end, and for the same
     * reason. Status alone is not enough: an ordinary cancellation lands at the
     * term end and writes only `effectiveUntil`, leaving the status where it
     * was, and nothing flips it when that day arrives. Counting by status would
     * therefore report every customer who ever left as still running — and
     * because the list is oldest first, the ones it names would be exactly the
     * expired ones.
     *
     * The window is open at the bottom on purpose: a contract that starts next
     * month is concluded, its party copy is fixed, and it will be invoiced under
     * the issuer it names.
     *
     * Platform-wide: unlike every other read here it is anchored by no tenant,
     * no contract and no offer, and a start makes it before anything is served.
     * An implementation on a tenant-scoped client counts inside the bypass
     * frame, as `countActiveByPlanKey` does — the platform wraps the call in
     * `RlsBypassPort`, and one that answers with the caller's tenant scope
     * instead returns nothing at a boot, where there is no tenant. The
     * persistence contract runs with no policy forced, so it cannot catch that
     * for you.
     *
     * `limit` may be `0`, and a caller that wants only the count passes it:
     * `total` is exact whatever the limit, so nothing has to come back for it.
     * Zero means zero — an implementation that reads a falsy limit as "no limit"
     * returns every running contract to a caller asking for none, which is the
     * one shape of this method that gets slower the more an installation sells.
     * The executable contract asks for `0`.
     */
    listRunningIssuers(limit: number, asOf?: Date): Promise<RunningContractIssuers>;

    /**
     * One page of every contract of the installation inside `window`, a former
     * subscriber's and a deleted tenant's included (`SC-ADM-045`): the latest
     * start first, then the latest written, then the larger id; the page after
     * the contract `after` names where it is given, and from the first where no
     * contract has that id. `limit` long, each with its lines. Platform-wide:
     * the platform wraps the call in the RLS bypass.
     */
    listRegister(page: {
        window: ContractRegisterWindow;
        limit: number;
        after?: string;
    }): Promise<ContractRegisterRecordPage>;
}

/**
 * The parties contracts are concluded with, their link to the tenant they are
 * live for, and the corrections of their legal identity.
 *
 * A subscriber has at most one live tenant and a tenant at most one live
 * subscriber; the database holds both, so two callers creating one for the
 * same tenant at once end with one.
 */
export interface SubscriberRepository {
    /**
     * Creates a subscriber, assigns its customer number, and makes it the
     * tenant's live subscriber — all or nothing. `null` when the tenant already
     * has a live subscriber, in which case nothing is written and the caller's
     * transaction stays usable.
     */
    createForTenant(
        data: CreateSubscriberData,
        tx?: TransactionContext,
    ): Promise<SubscriberRecord | null>;
    findById(subscriberId: string, tx?: TransactionContext): Promise<SubscriberRecord | null>;
    /** The subscriber live for this tenant, or `null` when it has none. */
    findByTenantId(tenantId: string, tx?: TransactionContext): Promise<SubscriberRecord | null>;
    /** Of `ids`, the subscribers that exist, in one read and in no order. */
    findByIds(ids: readonly string[]): Promise<SubscriberRecord[]>;
    /**
     * One page of the subscribers `search` matches, the latest customer number
     * first, each with the tenant it is live for where it has one. A subscriber
     * matches where its legal name holds `terms.legalName` — in any case, every
     * character taken literally, `%` and `_` included —, where its number is
     * `terms.customerNumber` behind that prefix or, where none is named, behind
     * any, or where its VAT number is `terms.vatId`. `withoutLiveTenant` keeps
     * only those whose every link is closed. A page continues after the
     * subscriber `after` names; one it does not know continues after nothing.
     * Platform-wide, like the operator's other reads: the platform wraps the
     * call in `RlsBypassPort`.
     */
    search(search: SubscriberSearch): Promise<SubscriberSearchPage>;
    /**
     * Every tenant this subscriber was linked to, the live link first, then
     * the closed ones, the latest closed first. Empty for a subscriber it does
     * not know.
     */
    listTenantLinks(subscriberId: string): Promise<SubscriberTenantLinkRecord[]>;
    /**
     * Closes the live link of `tenantId` as of `unlinkedAt`, whichever
     * subscriber holds it, in the caller's transaction where one is given:
     * the subscriber keeps the link as an earlier one and has no live tenant
     * from then on. Returns false where the tenant has no live link, and
     * changes nothing then. What the deletion of a tenant does as it closes
     * (`SC-PRIV-027`).
     */
    unlinkTenant(tenantId: string, unlinkedAt: Date, tx?: TransactionContext): Promise<boolean>;
    /**
     * Writes the members given and keeps the rest; `null` when no such
     * subscriber exists. Read and written under the lock a correction takes. A
     * change of the country is a change of the tax origin and is recorded as
     * one in the same step, by `changedBy` and dated while the lock is held.
     */
    updateContact(
        subscriberId: string,
        change: SubscriberContactChange,
        changedBy: string,
        tx?: TransactionContext,
    ): Promise<SubscriberRecord | null>;
    /**
     * Writes a correction of the legal identity and records it, in one step:
     * the subscriber is read and changed under a lock, so the values recorded
     * as replaced are the ones this write replaced even when two corrections
     * arrive at once. The correction is dated while the lock is held and
     * numbered by the database as it is written. A field whose stored value
     * already equals the corrected one is left out of the record, and when none
     * differs nothing is written and `correction` is `null`. `null` when no
     * such subscriber exists.
     *
     * A corrected VAT identification number is a change of the tax origin and
     * is recorded as one too, by the same actor and with the same date.
     * The check that counted for the number it replaced counts no more — it
     * would otherwise validate that number again should it come back — and
     * stays recorded (`listVatIdChecks`); the number written is held from that
     * date (`vatIdSince`), so no check completed before it counts for it.
     */
    correctIdentity(
        subscriberId: string,
        data: SubscriberCorrectionData,
        tx?: TransactionContext,
    ): Promise<SubscriberCorrectionResult | null>;
    /** Every correction of this subscriber, the latest written first; on `tx` where the caller holds one. */
    listCorrections(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberCorrectionRecord[]>;
    /**
     * Writes whether the subscriber is a business and records the change of
     * its tax origin, in one step and under the same lock as a correction,
     * dated while the lock is held. When the stored status already equals the
     * one given nothing is written and `change` is `null`. `null` when no such
     * subscriber exists.
     */
    changeBusinessStatus(
        subscriberId: string,
        data: SubscriberBusinessStatusData,
        tx?: TransactionContext,
    ): Promise<SubscriberBusinessStatusResult | null>;
    /**
     * Records a completed check of the subscriber's VAT identification number.
     * Every check is recorded and none is rewritten or removed: it is the
     * evidence a reverse charge rests on. Under the lock a correction takes it
     * then decides whether the check counts from now on — only for the number
     * the subscriber holds, completed since it holds it, and never over a check
     * that completed later (`keepsVatIdCheck` from `@saasicat/core` decides).
     * `null` when no such subscriber exists.
     */
    recordVatIdCheck(
        subscriberId: string,
        check: VatIdCheck,
        tx?: TransactionContext,
    ): Promise<RecordedVatIdCheck | null>;
    /**
     * The check that counts for the subscriber's number now, or `null` while
     * none does: never checked, or corrected since.
     */
    findCurrentVatIdCheck(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberVatIdCheckRecord | null>;
    /** Every check recorded for this subscriber, counting or not, the latest checked first. */
    listVatIdChecks(subscriberId: string): Promise<SubscriberVatIdCheckRecord[]>;
    /**
     * The live subscribers of these tenants, each with the check of its VAT id
     * that counts now, in at most a few reads — what the operator's lists mark
     * a subscriber from. A tenant without a live subscriber is left out.
     */
    listForTenants(
        tenantIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<SubscriberWithCurrentCheck[]>;
    /** Every recorded change of this subscriber's tax origin, the latest written first. */
    listTaxOriginChanges(subscriberId: string): Promise<SubscriberTaxOriginChangeRecord[]>;
}

/**
 * A returning customer's new subscriber joined into the subscriber it had
 * (`SC-ADM-027`). The platform reads the state under `hold`, decides with
 * `planSubscriberJoin` from `@saasicat/core`, and writes with `join` in the same
 * transaction; the repository translates and decides nothing.
 */
export interface SubscriberJoinRepository {
    /**
     * Takes the locks a join holds and then reads what it is decided from:
     * each subscriber with every link, the join that names it as joined, the
     * check of its VAT id that counts and how many payment methods it has in
     * use; how many rows of each table the schema holds name the subscriber to
     * join; and what stands written off of either one's invoices
     * (`subscriberJoinWrittenOffOf` from `@saasicat/core`) — `writtenOff` of
     * the subscriber joined into, `writtenOffMoving` of the one to join, both
     * `[]` where the schema keeps no write-offs. `null` when either subscriber
     * is not there.
     *
     * The locks, by id within each step, since a payment, a refund or a change
     * of contract beside a join deadlocks with any other order: both
     * subscribers `FOR NO KEY UPDATE`; the turns of the chains (`holdChain`) of
     * every invoice of the subscriber to join, and of each invoice of the other
     * one with a write-off entry; the credits and then the contracts of the
     * subscriber to join, `FOR NO KEY UPDATE`; and both subscribers again,
     * `FOR UPDATE`. What is read is read after the last of them, so a payment
     * or a write-off that finished before is counted. Inside the caller's
     * transaction only: the locks are held until it ends, and every write that
     * names either subscriber waits for them
     * (`1.0-a-subscriber-is-joined.postgres.sql`).
     */
    hold(
        fromSubscriberId: string,
        intoSubscriberId: string,
        tx: TransactionContext,
    ): Promise<SubscriberJoinState | null>;
    /**
     * Writes the join decided, on the transaction `hold` locked both rows on:
     * the payment methods in use at the subscriber joined into go out of use at
     * `joinedAt`; every row of every table that names the subscriber joined
     * names the other one — each table moving as many rows as `plan.moving`
     * counted, or the write throws and nothing stands —; the replaced details,
     * the business status and the legal identity are written, the correction and
     * the change of the tax origin recorded with the join's reason and date;
     * the check of the VAT id that counts is the one `plan.vatIdCheck` says —
     * `adopted` takes the joined subscriber's check and the date it held its
     * number from, `ended` counts none and holds the number from `joinedAt`;
     * the joined subscriber's own check no longer counts for it; the join is
     * recorded, `plan.keptWrittenOff` with it as `keptWriteOffs`; and each
     * invoice of `plan.takenBack` gets a `TAKEN_BACK` entry that names the
     * join, on the day `joinedOn` (`subscriberJoinTakingBack` from
     * `@saasicat/core`). An invoice kept written off gets no entry.
     */
    join(write: SubscriberJoinWrite, tx: TransactionContext): Promise<SubscriberJoinRecord>;
    /** Every join that names one of these subscribers, either way, in one read and in no order. */
    listFor(subscriberIds: readonly string[]): Promise<SubscriberJoinRecord[]>;
    /**
     * Why a join could leave rows for the subscriber it joined behind — a
     * table that names a subscriber without its trigger —, or `null` where
     * every one has it (`subscriberJoinProtectionProblem` from `@saasicat/core`).
     */
    protectionProblem(): Promise<string | null>;
}

/**
 * The subscriber's account: the charges that became due, one per contract line
 * and period. Append-only — nothing here updates or deletes a charge, and a
 * mistake is answered with a counter-entry (`SC-PRIC-020`).
 *
 * Owned by the subscriber rather than the tenant, so that it outlives the
 * tenant it arose for (ADR 0012).
 */
export interface SubscriberLedgerRepository {
    /**
     * Takes the turn of the subscriber's account until `tx` ends: whoever
     * takes it next waits for it, and then reads what `tx` committed.
     *
     * A run of the account and a cancellation each read the journal and write
     * what follows from it, and neither writes a row the other reads
     * (`SC-PRIC-136`): without one turn for both, a rest credited while the
     * month is being cancelled is credited at what the month cost before, and
     * the cancellation does not see it to take back. What only refers to the
     * subscriber — an entry, an invoice, a payment — does not wait, so a lock
     * has to let a foreign key to the row through (`FOR NO KEY UPDATE` in
     * PostgreSQL). A subscriber that is not there is nobody's turn, and no
     * error.
     *
     * Taken before an invoice's chain (`SubscriptionInvoiceRepository.holdChain`)
     * by whoever takes both.
     */
    holdAccount(subscriberId: string, tx: TransactionContext): Promise<void>;

    /**
     * Writes the charges that are not there yet and returns them.
     *
     * A charge whose natural key — subscription, source, source reference,
     * period start and origin — is already written is left as it is and not
     * returned, however often it is derived and whoever derives it at the same
     * time: the unique index decides, not a read before the write.
     *
     * A correction (`origin: 'correction'`) names the charge it corrects, which
     * has to be in the journal, the invoice that charge stood on and a reason
     * that is not blank, and is what `counterEntryOf` makes of that charge: it
     * stands in the charge's account, subscription, contract line, source,
     * period and currency, takes off a whole number of cents up to what the
     * charge asks, and corrects neither a correction nor a discount
     * (`assertCorrectionsFitTheirCharges`, against the charges read in `tx`
     * where one is given, and just before the write otherwise — a charge is
     * never edited, so nothing moves in between). The invoice it names is taken
     * on the caller's word: no store checks that the charge stood on it, and
     * the cancellation that writes a correction names the invoice it cancels.
     * No other charge names any of the three. Any of these refusals writes
     * nothing of the call.
     */
    recordCharges(
        charges: readonly NewSubscriberCharge[],
        tx?: TransactionContext,
    ): Promise<SubscriberChargeRecord[]>;

    /** Every charge of one subscription, oldest period first. */
    listBySubscription(
        subscriptionId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberChargeRecord[]>;

    /**
     * Every charge of one subscriber, whichever subscription it arose under,
     * oldest period first — the account its record shows, also once the
     * tenant it arose for is gone.
     */
    listBySubscriber(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberChargeRecord[]>;
}

/**
 * The invoices issued from the charge journal, and the one number range they
 * are numbered in (`SC-PRIC-072`).
 *
 * An invoice is written once and never changed. Its number is drawn when it is
 * written, in the same transaction, so an invoice that fails to be written
 * leaves no gap; the range restarts at 1 each year.
 */
export interface SubscriptionInvoiceRepository {
    /**
     * The subscriptions with a charge to invoice: a charge on no invoice in a
     * group — the charges booked at the same moment under the same contract —
     * that carries an amount (`SC-PRIC-048`). By id, at most `limit`, after
     * `after` where it is given, so a caller reads them page by page and a
     * subscription held back on one run never keeps the others from the next.
     * A correction counts for nothing here: only the cancellation that wrote it
     * invoices it, on its replacement.
     */
    listSubscriptionsWithUninvoicedCharges(
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * The charges of one subscription on no invoice, oldest period first; no
     * correction among them, which only the cancellation that wrote it invoices.
     */
    listUninvoicedCharges(
        subscriptionId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberChargeRecord[]>;

    /**
     * Draws the next number of the invoice's year and writes the invoice with
     * its lines, in one transaction — the caller's where it passes one. Two
     * calls at once draw two numbers one after the other, never the same one
     * and never with a gap between them.
     *
     * Refuses with `SUBSCRIPTION_INVOICE_CHARGE_INVOICED` (`moved`) where a
     * charge already stands on an invoice: nothing is written, and the number
     * is not drawn.
     */
    issue(
        invoice: NewSubscriptionInvoice,
        tx?: TransactionContext,
    ): Promise<SubscriptionInvoiceRecord>;

    findById(id: string, tx?: TransactionContext): Promise<SubscriptionInvoiceRecord | null>;

    /**
     * Takes the turn of the chain `invoiceId` belongs to on `tx` — the turn of
     * the chain's first invoice, held until `tx` ends — and answers the chain
     * as it stands then; `null` where the invoice does not exist. Whatever
     * changes what an invoice of a chain owes or how it is collected takes the
     * same turn first, so a payment event, a cancellation and a collection
     * attempt never read one replacement at once (`SC-PRIC-036`).
     */
    holdChain(invoiceId: string, tx: TransactionContext): Promise<SubscriptionInvoiceChain | null>;

    /**
     * Writes a cancellation in the turn of its chain, which the caller holds
     * on `tx` (`SC-PRIC-095`): the cancellation invoice and the replacement,
     * each with the next number of its year, the cancellation a step after the
     * cancelled invoice in its chain and the replacement a step after that,
     * and the cancellation with its reason. Refused with
     * `SUBSCRIPTION_INVOICE_ALREADY_CANCELLED` (`moved`) where the invoice is
     * cancelled already; nothing is written, and no number drawn.
     */
    issueCancellation(
        write: NewSubscriptionInvoiceCancellation,
        tx: TransactionContext,
    ): Promise<IssuedSubscriptionInvoiceCancellation>;

    /**
     * The cancellation an invoice takes part in — as the invoice it cancels,
     * the cancellation invoice or the replacement —, or `null`. A replacement
     * cancelled in turn takes part in two: its own cancellation is answered.
     */
    findCancellation(
        invoiceId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionInvoiceCancellationRecord | null>;

    /** The cancellation `cancellationId`, or `null`. */
    findCancellationById(
        cancellationId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionInvoiceCancellationRecord | null>;

    /**
     * Every cancellation any of `invoiceIds` takes part in — as the invoice it
     * cancels, the cancellation invoice or the replacement —, whenever it was
     * recorded, in one read and in no order (`SC-ADM-043`). Platform-wide: the
     * platform wraps the call in `RlsBypassPort`.
     */
    listCancellations(
        invoiceIds: readonly string[],
    ): Promise<SubscriptionInvoiceCancellationRecord[]>;

    /** Every invoice of one subscriber, the latest number first. */
    listBySubscriber(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionInvoiceRecord[]>;

    /**
     * One page of the invoices issued on the days of `range`, both included,
     * whichever subscriber and tenant each was for — the register an operator
     * reads (`SC-ADM-042`). By issue date, then by number within its year, the
     * earliest first; each with the cancellation invoice that cancelled it,
     * whenever that was issued. A page continues after the invoice `after`
     * names; one it does not know continues after nothing. Platform-wide: the
     * platform wraps the call in `RlsBypassPort`.
     */
    listIssued(
        range: InvoiceRegisterRange,
        page: { limit: number; after?: string },
    ): Promise<InvoiceRegisterPage>;

    /**
     * What each invoice issued on the days of `range` adds to the register's
     * totals, every one of them and in no order: its date, currency, tax
     * treatment and taxes rate by rate. Read without lines or parties, so a
     * year of invoices is one read the totals are computed from.
     */
    listIssuedAmounts(range: InvoiceRegisterRange): Promise<IssuedInvoiceAmounts[]>;

    /** The invoice numbered `number`, as its document names it, or `null`. */
    findByNumber(number: string): Promise<SubscriptionInvoiceRecord | null>;

    /** Of `ids`, the invoices that exist, in one read and in no order. */
    findByIds(ids: readonly string[]): Promise<SubscriptionInvoiceRecord[]>;

    /**
     * The prefixes the issued invoices carry, at most two: one is the range,
     * a second one says the prefix was changed under it (`SC-PRIC-024`).
     */
    listIssuedNumberPrefixes(tx?: TransactionContext): Promise<string[]>;

    /**
     * The operations the issued invoices were issued in, as each recorded it
     * (`SubscriptionInvoiceRecord.testOperation`): whether any was issued in a
     * test operation, and whether any in a live one. Both `false` where none
     * was issued.
     */
    issuedOperations(tx?: TransactionContext): Promise<DocumentOperations>;

    /**
     * Records the rendering of an invoice's document before its file is
     * archived (`SC-AUD-019`), once. A rendering recorded again with the same
     * checksum is the same write and answers the record as it stands; another
     * checksum is refused with `SUBSCRIPTION_INVOICE_DOCUMENT_CHANGED`
     * (`moved`), and the first stays: `replaceRendering` is the one write that
     * puts another in its place.
     */
    recordRendering(
        invoiceId: string,
        rendering: NewInvoiceRendering,
        tx?: TransactionContext,
    ): Promise<SubscriptionInvoiceDocumentRecord>;

    /**
     * Records a rendering in place of the one recorded with `replaced` as its
     * checksum, while the invoice is not archived (`SC-AUD-019`): until the
     * archive holds a file, nothing has been handed out. Answers the record as
     * it stands now, or `null` where the recorded checksum is another by now or
     * the invoice is archived — a run that read it before another one changed it.
     */
    replaceRendering(
        invoiceId: string,
        rendering: NewInvoiceRendering,
        replaced: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionInvoiceDocumentRecord | null>;

    /**
     * Records that the archive confirmed the document whose checksum is
     * `checksum`; `false` where it was already recorded, or the recorded
     * checksum is another.
     */
    markArchived(
        invoiceId: string,
        at: Date,
        checksum: string,
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Claims an archived invoice's mail for the run calling it at `at`: where
     * it is not delivered and no run holds it, or the run that holds it took it
     * on before `staleBefore`. `true` where this run holds it now — of two
     * concurrent calls exactly one does — so that an invoice is mailed once
     * however many instances run (`SC-PRIC-094`).
     */
    claimDelivery(
        invoiceId: string,
        at: Date,
        staleBefore: Date,
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Records that the invoice was handed to the mail, provided it is still
     * held by the claim taken at `claimedAt` and not delivered. `false` where it
     * is not: the claim went stale and another run took the invoice on.
     */
    markDelivered(
        invoiceId: string,
        delivery: { claimedAt: Date; at: Date; to: string },
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Lets go of the claim taken at `claimedAt`, so the next run tries again.
     * Does nothing where the invoice is delivered or held by another claim.
     */
    releaseDelivery(invoiceId: string, claimedAt: Date, tx?: TransactionContext): Promise<void>;

    /**
     * Of `invoiceIds`, the documents the invoices have, archived or not, in one
     * read and in no order (`SC-ADM-043`). Platform-wide, as `listIssued`.
     */
    findDocuments(invoiceIds: readonly string[]): Promise<SubscriptionInvoiceDocumentRecord[]>;

    /** Where the invoice's document stands, or `null` before it was rendered. */
    findDocument(
        invoiceId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionInvoiceDocumentRecord | null>;

    /**
     * The invoices whose document the archive has not confirmed yet —
     * not rendered, or rendered and not archived (`SC-PRIC-033`). By id, at
     * most `limit`, after `after` where it is given.
     */
    listAwaitingDocument(
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * The invoices archived and not yet handed to the mail, page by page as
     * above — whether or not a run holds them, which `claimDelivery` decides.
     */
    listAwaitingDelivery(
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * Of `invoiceIds`, the invoices whose document the archive confirmed, by
     * id — the ones whose document can be handed out.
     */
    listArchivedDocuments(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<string[]>;
}

/**
 * The attempts to collect an invoice through its payment gateway.
 *
 * An invoice has at most one attempt that is open — planned, or sent and not
 * settled — and none after one succeeded: the database holds that
 * (`sql/constraints.postgres.sql`), and the turn holds it against two runs
 * that start at once. Every write that settles
 * or takes on an attempt names the state it expects, so of two runs one wins
 * and the other is told.
 *
 * What an invoice owes, wherever it is asked below, is what is still pursued
 * of it: its total less what is settled against it and less what stands
 * written off of it (`stillPursuedOf`, `SC-PRIC-125`), the signs taken from
 * `REOPENING_SETTLEMENT_KINDS` and `RESTORING_WRITE_OFF_KINDS`; a cancelled
 * invoice and a cancellation invoice owe nothing. An invoice written off for
 * all it owes is therefore never collected, whichever way it would be.
 *
 * Platform-wide: the run reads across tenants inside `RlsBypassPort`.
 */
export interface InvoiceCollectionRepository {
    /**
     * The invoices to collect on `today`, by id, at most `limit`, after `after`
     * where it is given: still owing something, issued with a payment method
     * to collect with — or without one, where the subscriber has a payment
     * method in use now —, handed to the mail — so their announcement has
     * reached the subscriber — with no collection date or one on or before
     * `today`, and no attempt yet, planned or sent.
     */
    listDue(
        today: CalendarDay,
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * Starts the invoice's first attempt in its turn and returns it, written as
     * `SUBMITTED` before its request leaves; `null`, writing nothing, where the
     * invoice owes nothing — its total no more than what is settled against
     * it and what stands written off of it — or has an attempt already —
     * every later one is planned (`plan`), so
     * a run that found the invoice due before another run's attempt failed
     * does not charge it again at once —, or where an attempt of another
     * invoice of its chain is on its way, or a payment of the chain was
     * reversed on its payment method. The turn is the row of the chain's first
     * invoice, locked for the transaction, so a cancellation never meets an
     * attempt about to be sent without knowing it (`SC-PRIC-036`). The attempt
     * is for what the invoice still owes, read in that turn, so a payment, a
     * reversal or a write-off recorded meanwhile is not collected past; it is
     * numbered after
     * the invoice's last, and its key is `collectionAttemptKey(invoiceId,
     * attempt)`.
     */
    startAttempt(
        attempt: NewInvoiceCollection,
        tx?: TransactionContext,
    ): Promise<InvoiceCollectionRecord | null>;

    /**
     * Plans the invoice's next attempt in its turn, as `startAttempt` starts
     * one — for what the invoice still owes then —, and returns it, written as
     * `SCHEDULED` for `plan.collectOn` with nothing sent; `null`, writing
     * nothing, where the invoice owes nothing,
     * where an attempt of it is open or one succeeded, or where its last
     * attempt is not the one numbered `plan.after` any more.
     */
    plan(
        plan: PlannedInvoiceCollection,
        tx?: TransactionContext,
    ): Promise<InvoiceCollectionRecord | null>;

    /**
     * Records that a planned direct debit's announcement reached the subscriber
     * at `at`, naming `collectOn`, and returns `true`; `false`, writing nothing,
     * where it is not planned or was announced already.
     */
    announce(
        id: string,
        collectOn: CalendarDay,
        at: Date,
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Takes a planned attempt up as sent — `SUBMITTED`, sent and held at `at` —
     * in its invoice's turn, as `startAttempt` writes one, before its request
     * leaves, and returns it; `null`, writing nothing, where it is not planned
     * any more, so of two runs one sends it, or where its invoice owes nothing,
     * a payment having come for it meanwhile or a write-off.
     */
    submitPlanned(
        id: string,
        at: Date,
        tx?: TransactionContext,
    ): Promise<SubmittedInvoiceCollection | null>;

    /**
     * Withdraws a planned attempt that will not be made, at `at`, in its
     * invoice's turn, and returns `true`; `false`, writing nothing, where it is
     * not planned.
     */
    withdraw(id: string, at: Date, tx?: TransactionContext): Promise<boolean>;

    /** The planned attempts, by id and page as above, whatever their day. */
    listPlanned(
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * The failed and the reversed attempts, by id and page as above, whose
     * follow-up is not recorded yet.
     */
    listToFollowUp(
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * The invoices, by id and page as above, that another payment method can
     * collect: their last attempt was withdrawn, or failed or was reversed and
     * was followed up, every attempt of theirs that was reversed was followed
     * up, and their subscriber has a payment method in use other than the one
     * the last attempt was made with and than every one a reversed attempt was
     * made with (`subscriber_payment_methods`), and they still owe something:
     * what a reversal opened again after a write-off is collected, what stands
     * written off is not.
     * An invoice whose failed or reversed payment method is still in use, or
     * whose subscriber has none, is not read until that changes.
     */
    listCollectableAgain(
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * Records that what follows a failed or a reversed attempt was decided, at
     * `at`, and returns `true`; `false`, writing nothing, where it neither
     * failed nor was reversed, or was followed up already.
     */
    markFollowedUp(id: string, at: Date, tx?: TransactionContext): Promise<boolean>;

    /**
     * Marks the attempt whose payment a reversal took back as `REVERSED`, at
     * `at`, where the reversal opened its invoice again, and returns `true`;
     * `false`, writing nothing, where it is neither `SUCCEEDED` nor `FAILED`.
     * A failed one brought its payment late, beside another attempt of its
     * invoice (`recordOutcome`). Either is followed up again, as a reversal;
     * the invoice is then collected only by an attempt with another payment
     * method than every reversed one, planned once the reversal is followed up.
     */
    markReversed(id: string, at: Date, tx?: TransactionContext): Promise<boolean>;

    /**
     * Records what became of an attempt that is not settled — `SUBMITTED` or
     * `PENDING` — and returns `true`; `false`, writing nothing, where it is
     * settled already. `PENDING` stays open; `SUCCEEDED` and `FAILED` settle it
     * at `at`.
     *
     * A success reported for an attempt recorded as `FAILED` is the money
     * arriving after all: in the invoice's turn, an attempt planned after it
     * is withdrawn, and the attempt succeeds and `true` is returned — unless
     * another attempt of the invoice is on its way or succeeded, which leaves
     * it failed and returns `false`.
     */
    recordOutcome(
        id: string,
        outcome: CollectionOutcome,
        at: Date,
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Decides, in the invoice's turn — the one a payment is recorded in —,
     * what becomes of a `SUBMITTED` attempt whose request never reached the
     * gateway: where its invoice owes nothing it is settled as
     * `COLLECTION_NOT_SENT_PAID` at `at` (`abandoned`); where it is still
     * `SUBMITTED` and the invoice owes, it is to be sent again (`resend`),
     * and is held from `at`; where a report settled it or put it on its way
     * meanwhile, nothing is (`settled`). Both `abandoned` and `resend` rest on
     * a write conditioned on the attempt still being `SUBMITTED`, so a report
     * recorded outside the invoice's turn — a failure, an answer that it is on
     * its way — while the run decides is found rather than overlooked. A run
     * asks it before it sends such a request again, so a payment that arrived
     * meanwhile is never charged a second time.
     */
    abandonPaid(id: string, at: Date, tx?: TransactionContext): Promise<AbandonPaidOutcome>;

    /**
     * Takes on an attempt that is not settled for the run calling it at `at`,
     * where no run took it on since `heldBefore`, and returns `true`; of two
     * concurrent calls exactly one does.
     */
    hold(id: string, heldBefore: Date, at: Date, tx?: TransactionContext): Promise<boolean>;

    /**
     * The attempts a run should take on again, by id and page as above:
     * `SUBMITTED` ones no run took on since `submittedBefore` — their answer
     * was lost —, and `PENDING` ones none took on since `pendingBefore`.
     */
    listUnsettled(
        before: { submittedBefore: Date; pendingBefore: Date },
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    findById(id: string, tx?: TransactionContext): Promise<InvoiceCollectionRecord | null>;

    /** The attempt `attemptKey` names — the key the gateway keeps with what it created — or `null`. */
    findByKey(attemptKey: string, tx?: TransactionContext): Promise<InvoiceCollectionRecord | null>;

    /** Every attempt of one invoice, the first first. */
    listByInvoice(invoiceId: string, tx?: TransactionContext): Promise<InvoiceCollectionRecord[]>;

    /** Every attempt of each of `invoiceIds`, in one read and in no order. */
    listByInvoices(invoiceIds: readonly string[]): Promise<InvoiceCollectionRecord[]>;

    /**
     * Every gateway account an attempt that is not settled was sent to, each
     * once — the accounts that have to stay configured until their attempts
     * settle, since only the account can say what became of them
     * (`SC-PRIC-030`). Platform-wide: a start asks it before anything is
     * served, through `RlsBypassPort`.
     */
    accountsInUse(tx?: TransactionContext): Promise<string[]>;

    /**
     * Every payment method type an attempt that is open — planned, or sent and
     * not settled — collects with, each once, in the order of
     * `PAYMENT_METHOD_TYPES`: a payment it brings has to be told its reversal
     * period, though the payment method it names may have been replaced
     * meanwhile. Platform-wide, as `accountsInUse`.
     */
    typesInUse(tx?: TransactionContext): Promise<PaymentMethodType[]>;
}

/**
 * The payment links mailed for an invoice, and the pages at the payment gateway
 * it is paid on by whoever follows one (`SC-ADM-069`). An invoice has as many
 * links as were sent, each with an end of its own, and at most one page that is
 * live — `OPENING`, `OPEN` or `PENDING` —, which the database holds as well.
 * Both name their invoice and no subscriber: a join that moves the invoice
 * needs to move nothing here.
 *
 * A link is written once and never changed. `recordLink` and `openPage` belong
 * to the turn of the invoice's chain. Every later write of a page is one
 * conditional `UPDATE` of its own row, naming the statuses it may leave
 * (`PAYMENT_PAGE_STATUSES_BEFORE`), and takes no other lock: a payment is
 * recorded holding the chain and writes the page after it, so a write that held
 * the page and then asked for the chain would deadlock with it.
 */
export interface InvoicePaymentLinkRepository {
    /**
     * Writes a link before it is mailed, beside the earlier ones of its
     * invoice, in the turn of the invoice's chain, which the caller holds on
     * `tx`, and returns it: its id is what the notice of its mail and the audit
     * entry name. Throws for an invoice that does not exist, for a digest
     * another link has, and — before the database is asked, and without
     * repeating the value — for a `tokenHash` that is no SHA-256 digest in
     * lower-case hex (`invoicePaymentLinkColumns`): neither the token nor the
     * address it is mailed in can be stored (`SC-SEC-021`).
     */
    recordLink(
        link: NewInvoicePaymentLink,
        tx: TransactionContext,
    ): Promise<InvoicePaymentLinkRecord>;

    /**
     * The link whose token has the digest `tokenHash`, or `null`; one whose time
     * is over is returned as any other. Whoever follows a link belongs to no
     * tenant, so it is asked through `RlsBypassPort`.
     */
    findLinkByTokenHash(
        tokenHash: string,
        tx?: TransactionContext,
    ): Promise<InvoicePaymentLinkRecord | null>;

    /**
     * Every link of each of `invoiceIds`, one whose time is over among them, by
     * invoice id, and of one invoice the first sent first; of two sent at the
     * same moment, by id.
     */
    listLinks(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<InvoicePaymentLinkRecord[]>;

    /**
     * Writes the invoice's next page as `OPENING`, before the gateway is asked
     * for it, numbered after its last under `invoicePaymentPageKeyOf`, in the
     * turn of the invoice's chain, which the caller holds on `tx`. Returns it;
     * `null`, writing nothing and leaving `tx` usable, where a page of the
     * invoice is live. Throws for an invoice that does not exist and for an
     * amount not above nothing.
     */
    openPage(
        page: NewInvoicePaymentPage,
        tx: TransactionContext,
    ): Promise<InvoicePaymentPageRecord | null>;

    /**
     * Records where the gateway opened a page, which is `OPEN` from then on, and
     * returns `true`; `false`, writing nothing, where it is not `OPENING` any
     * more: its opening was given up meanwhile, or a payment on it was reported
     * first. Nobody is sent to the page then. Throws, writing nothing and
     * leaving `tx` usable, where the gateway's reference is that of another
     * page of the same account.
     */
    recordOpened(
        id: string,
        opened: OpenedInvoicePaymentPage,
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Records at `at` that the gateway did not open a page, or that its answer
     * is no longer awaited, and returns `true`; `false`, writing nothing, where
     * it is not `OPENING` any more. The invoice has room for another page then.
     */
    recordFailed(id: string, at: Date, tx?: TransactionContext): Promise<boolean>;

    /**
     * Takes on asking the gateway at `at` what became of a page last asked
     * about at `lastAskedAt`, as the caller read it, and returns `true`;
     * `false`, writing nothing, where another asked meanwhile or the page is
     * neither `OPEN` nor `PENDING`. Of two that read the same moment one asks,
     * so a link followed many times at once asks once.
     */
    recordAsked(
        id: string,
        lastAskedAt: Date | null,
        at: Date,
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Ends at `at` a page whose gateway did not say what became of it, and
     * returns `true`; `false`, writing nothing, where it is not `OPEN` any more.
     * Nobody said that it ended, so unlike an end the gateway reports
     * (`resolvePage`) this one leaves a page whose payment is on its way, one
     * reported in the same moment included, as it is.
     */
    recordGivenUp(id: string, at: Date, tx?: TransactionContext): Promise<boolean>;

    /**
     * Records at `at` what became of a page, and returns `true`; `false`,
     * writing nothing, where that is no change: nothing takes a page back from
     * `PAID`, while a payment turns every other status into it — the money
     * arrived, though the page had run out or its opening had been given up.
     * On `tx`, the transaction a payment made on the page is recorded in.
     */
    resolvePage(
        id: string,
        resolution: InvoicePaymentPageResolution,
        at: Date,
        tx: TransactionContext,
    ): Promise<boolean>;

    /** The page `attemptKey` names — the key the gateway keeps with a payment on it — or `null`. */
    findPageByKey(
        attemptKey: string,
        tx?: TransactionContext,
    ): Promise<InvoicePaymentPageRecord | null>;

    /**
     * The pages to find out about, by their attempt key, at most `limit`, after
     * `after` where it is given: those written at or before `openedBefore` that
     * are still `OPENING`, whose answer nobody awaits any more; and, unless the
     * gateway was asked about them after `askedBefore`, those that are `OPEN`
     * and could be paid on until `now` or earlier, and those that are
     * `PENDING`. A page nobody paid on is over without a word from every
     * gateway, and while it is live its invoice is collected no other way.
     */
    listUnsettled(
        due: { now: Date; openedBefore: Date; askedBefore: Date },
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /** Every page of each of `invoiceIds`, by invoice id, and of one invoice the first first. */
    listPages(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<InvoicePaymentPageRecord[]>;

    /**
     * Every gateway account a live page is held at, each once and in order: it
     * has to stay configured until the page is settled, since only the account
     * can say what was paid on it (`SC-PRIC-030`). Platform-wide: a start asks
     * it before anything is served, through `RlsBypassPort`.
     */
    accountsInUse(tx?: TransactionContext): Promise<string[]>;
}

/**
 * What money moved between a subscriber and the operator: the payments the
 * gateway confirmed, what each settles of its invoice, the credits the
 * subscriber is owed, the refunds and payouts that pay them out, the reversals
 * that take a payment back and give it back again, and the cases nothing
 * matched (`SC-PRIC-029`, `SC-PRIC-083`, `SC-PRIC-084`, `SC-PRIC-086`,
 * `SC-ADM-039`). Nothing is edited once written but a refund's status, what a
 * reversal withdrew and gave back, and a case's closing; every other change is
 * an entry of its own.
 *
 * Platform-wide: the gateway's callbacks and the run read across tenants
 * inside `RlsBypassPort`.
 */
export interface SubscriberPaymentRepository {
    /**
     * Records a payment the gateway confirmed for an invoice, in the invoice's
     * turn (`SC-PRIC-036`): it settles what the invoice still owes, and what it
     * brought beyond that is a credit on the subscriber's account. Returns what
     * it did; `null`, writing nothing, where a payment is recorded under the
     * same gateway account and reference already, however it was reported
     * then (`SC-PRIC-029`). It names what brought it: the attempt that
     * collected it, or the page it was made on. Throws for an invoice that does
     * not exist, for a payment in another currency than its invoice's, and for
     * one that names both an attempt and a page, or neither.
     */
    recordPayment(
        payment: NewSubscriberPayment,
        tx?: TransactionContext,
    ): Promise<RecordedSubscriberPayment | null>;

    /**
     * What each payment still settles of `invoiceId` — its settlements, less
     * what reversals and an earlier cancellation took back —, with when it was
     * recorded: what a cancellation of the invoice moves (`SC-PRIC-095`). Read
     * in the turn of the invoice's chain, which the caller holds on `tx`.
     */
    sharesOf(invoiceId: string, tx: TransactionContext): Promise<InvoicePaymentShare[]>;

    /**
     * Moves each payment's share of a cancelled invoice as `move.parts` say,
     * in the turn the caller holds on `tx`: a `MOVED_OUT` of the whole share
     * on the cancelled invoice, a `MOVED_IN` on the replacement for what it
     * takes, and for what it does not take a credit that names the payment and
     * the cancellation. Returns the credits written.
     */
    moveShares(
        move: {
            cancellationId: string;
            cancelledInvoiceId: string;
            replacementInvoiceId: string | null;
            parts: readonly MovedPaymentPart[];
            at: Date;
        },
        tx: TransactionContext,
    ): Promise<SubscriberCreditRecord[]>;

    /**
     * Credits an invoice whose total is negative to its subscriber, at `at`,
     * and returns the credit; `null`, writing nothing, where it is credited
     * already, its total is not negative, or it is a cancellation invoice,
     * whose total the invoice it cancels takes back rather than the subscriber
     * is owed (`SC-PRIC-095`).
     */
    creditInvoice(
        invoiceId: string,
        at: Date,
        tx?: TransactionContext,
    ): Promise<SubscriberCreditRecord | null>;

    /**
     * The invoices whose total is negative and that are not credited yet, by
     * id, at most `limit`, after `after` where it is given — a cancellation
     * invoice never among them.
     */
    listUncredited(
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * Records a refund the gateway reported against the payment it pays back.
     * Seen for the first time, it is divided across the subscriber's open
     * credits in its currency — the credit that payment left first, then the
     * oldest — and what none takes matches nothing, a case to reconcile. Seen
     * again as failed or canceled, it gives back what it paid out of each
     * credit, once, and closes its case. Every credit it reads is held for the
     * transaction, so a payout or another refund at the same moment waits for
     * it.
     */
    recordRefund(
        refund: ReportedSubscriberRefund,
        tx?: TransactionContext,
    ): Promise<RecordedSubscriberRefund>;

    /**
     * Records a payout the operator made outside the gateway against one
     * credit, holding the credit for the transaction; nothing is written where
     * the credit does not exist, belongs to another subscriber than
     * `payout.subscriberId` once it is held, or owes less than the payout. The
     * owner is compared under the hold, because a join that held the credit
     * while this waited for it has moved it to the subscriber joined into.
     */
    recordPayout(
        payout: NewSubscriberPayout,
        tx?: TransactionContext,
    ): Promise<RecordedSubscriberPayout>;

    /** The subscriber's credits, the oldest first, each with its entries and what it still owes. */
    listCredits(subscriberId: string, tx?: TransactionContext): Promise<SubscriberCreditStanding[]>;

    /** The payment recorded under `id`, or `null`. */
    findPaymentById(id: string, tx?: TransactionContext): Promise<SubscriberPaymentRecord | null>;

    /** The reversal recorded under `id`, or `null`. */
    findReversalById(id: string, tx?: TransactionContext): Promise<SubscriberReversalRecord | null>;

    /** The payment recorded under a gateway account and reference, or `null`. */
    findPaymentByRef(
        gatewayAccount: string,
        gatewayRef: string,
        tx?: TransactionContext,
    ): Promise<SubscriberPaymentRecord | null>;

    /** The payments recorded for an invoice, the first first. */
    listPaymentsByInvoice(
        invoiceId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberPaymentRecord[]>;

    /**
     * Every payment recorded for the subscriber, whichever of its tenants and
     * invoices it was for, the first first — those a join moved onto it
     * included —, each with the end of its reversal period: what keeps the
     * subscriber's contact data while a payment can still be reversed.
     */
    listBySubscriber(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberPaymentRecord[]>;

    /**
     * Every refund recorded against any of `paymentIds`, whatever its status,
     * the first first, in one read: what keeps the subscriber's contact data
     * while a refund is not settled at the gateway.
     */
    listRefundsByPayments(
        paymentIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<SubscriberRefundRecord[]>;

    /**
     * What an invoice still owes after what is settled against it, whatever
     * stands written off of it — what money can still settle —; `null` where
     * it does not exist. What is still pursued of it is that less its
     * write-offs (`stillPursuedOf`).
     */
    owedBy(invoiceId: string, tx?: TransactionContext): Promise<number | null>;

    /**
     * What each of `invoiceIds` still owes, as `owedBy` reads it, for every
     * one that exists, in one read.
     */
    owedByInvoices(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<{ invoiceId: string; owed: number }[]>;

    /**
     * Every settlement against any of `invoiceIds`, whenever it was recorded,
     * each with the payment it settles from and the reversal it records or
     * reinstates, in one read and in no order (`SC-ADM-043`). Platform-wide:
     * the platform wraps the call in `RlsBypassPort`.
     */
    listSettlements(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<InvoiceSettlementRecord[]>;

    /**
     * Writes an entry against an invoice of what is no longer pursued of it,
     * or of what is pursued again (`SC-PRIC-125`), in the turn of the
     * invoice's chain, which the caller holds on `tx`: the turn is what keeps
     * a taking back within what stands written off. An entry is never changed
     * or removed. Returns it as written; `null`, writing nothing, where the
     * join or the settlement it names took back of the invoice already — a
     * join takes an invoice back once, and a settlement's money once. Throws
     * for an invoice or a settlement that does not exist, and for an entry the
     * table's checks refuse: an amount not above nothing, a write-off without
     * a reason or naming an occasion, a join or a settlement, a taking back
     * with a reason or not naming exactly what its occasion names.
     */
    recordWriteOffEntry(
        entry: NewInvoiceWriteOff,
        tx: TransactionContext,
    ): Promise<InvoiceWriteOffRecord | null>;

    /**
     * Every entry written against any of `invoiceIds`, in one read: the
     * earliest recorded first, and of two recorded at the same moment the
     * one with the lower id.
     */
    listWriteOffs(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<InvoiceWriteOffRecord[]>;

    /**
     * One page of the invoices that still owe something, whichever subscriber
     * and tenant each was for (`SC-ADM-066`): those whose owed — what is still
     * pursued of them, as `stillPursuedOf` reads it from what `owedByInvoice`
     * reads of their settlements and from their write-offs — is above zero, a
     * cancelled invoice and a cancellation invoice never among them. By due
     * date, then by number within its year, the earliest first; of those due
     * before `overdueOn` only, where it is given. A page continues after the
     * invoice `after` names; one it does not know continues after nothing.
     * Read as the same signed sums in SQL, the signs taken from
     * `REOPENING_SETTLEMENT_KINDS` and `RESTORING_WRITE_OFF_KINDS`.
     * Platform-wide: the platform wraps the call in `RlsBypassPort`.
     */
    listOpenInvoices(page: {
        limit: number;
        after?: string;
        overdueOn?: CalendarDay;
    }): Promise<OwingInvoicePage>;

    /**
     * One page of the credits that still hold something the subscriber is
     * owed, as `openOfCredit` reads it from their entries, whichever subscriber
     * each is of (`SC-ADM-066`): the oldest first, a page continuing after the
     * credit `after` names as `listOpenInvoices` does. The sign of an entry is
     * taken from `GIVING_BACK_CREDIT_ENTRY_KINDS`. Platform-wide, as above.
     */
    listOpenCredits(page: { limit: number; after?: string }): Promise<OwedCreditPage>;

    /**
     * What the open invoices and the open credits add up to per currency, and
     * of the invoices what was due before `today` — the same invoices and
     * credits the two lists hold, each for what is still pursued of it or
     * open of it, so an invoice that money brought beyond what was pursued
     * takes nothing off them. Platform-wide, as above.
     */
    openItemTotals(today: CalendarDay): Promise<OpenItemTotals>;

    /**
     * Records a reversal the gateway reported against the payment it takes
     * back, in the turn of that payment's invoice (`SC-PRIC-036`), with every
     * credit of its subscriber held. What it withdrew and what the gateway gave
     * back of it are reported in total; what grew since it was last recorded is
     * applied, once however often and in whatever order it is reported. What it
     * newly withdrew takes from the credit the payment left first — its open
     * part shrinks it, its part already paid out is a case to reconcile —, then
     * opens again the invoices the payment settles, the oldest first, and what
     * exceeds both is a case as well (`SC-PRIC-084`). What it would open again
     * is taken first of the open credits that other payments collected for
     * those invoices left, the oldest first (`SC-PRIC-087`). What it takes of
     * the payment's own credit beyond the open part lifts the covers that
     * credit gave other reversals before it counts as paid out: each is given
     * back to the credit, and its reversal takes it as a withdrawal of its
     * payment would without that credit, as everything stands then — the
     * credits that payment left first, then the other open credits for its
     * invoices as the withdrawal lifting it left them, then the invoices it
     * still settles —, and what goes beyond is a case of that reversal
     * (`SC-PRIC-090`, `ReversalWithdrawal.uncovered`). What the gateway gives
     * back returns to the payment's own credit before the covering ones. What
     * the gateway newly gave back covers first what the reversal's cases hold
     * beyond what earlier give-backs covered of them, which the reversal
     * records (`reinstatedToCases`) — a case can be opened after a give-back —,
     * closing each it covers in full, then gives back what it took of the
     * credit, then settles again what it opened as far as the invoice still
     * owes, and what an invoice no longer owes is a credit (`SC-PRIC-086`).
     * Throws for a reversal in another currency than its payment.
     */
    recordReversal(
        reversal: ReportedSubscriberReversal,
        tx?: TransactionContext,
    ): Promise<RecordedSubscriberReversal>;

    /**
     * The cases to reconcile in `state`, the oldest first — of one subscriber
     * where `subscriberId` is given —, at most `limit`, after the case `after`
     * names where it is given.
     */
    listCases(
        filter: { state: ReconciliationCaseState; subscriberId?: string },
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<SubscriberReconciliationCaseRecord[]>;

    /** Closes an open case with the operator's note, once. */
    closeCase(
        close: CloseReconciliationCase,
        tx?: TransactionContext,
    ): Promise<ClosedReconciliationCase>;

    /**
     * Every gateway account a payment was collected at whose credit is still
     * owed, in part or whole, each once — the accounts that have to stay
     * configured, so a refund made there is recorded against the credit
     * (`SC-PRIC-030`). Platform-wide, asked at the start through
     * `RlsBypassPort`.
     */
    accountsHoldingCredits(tx?: TransactionContext): Promise<string[]>;
}

// -----------------------------------------------------------------------------
// Tenant billing ports (Phase B — UI/display form for GET /billing/usage)
// -----------------------------------------------------------------------------

/**
 * Display form of a subscription for the tenant self-service UI.
 * Richer than `SubscriptionRecord` (which is only the aggregation form); contains
 * additional fields such as `billingCycle`, pilot/trial date and full
 * plan-version metadata.
 *
 * The platform controller `GET /billing/usage` maps this form 1:1 into the
 * response body. The consumer adapter loads from its own subscription
 * table (Prisma include planVersion).
 */
export interface SubscriptionUsageRecord {
    /**
     * Subscription primary key. Optional, because existing adapters may not
     * yet pass the column through — the platform service uses it
     * only for downstream steps such as atomic promo-redeem in the
     * onboarding endpoint. Adapters that want to support `POST /billing/onboarding/initial-subscription`
     * with a promo code must set `id`. The deletion day a cancellation
     * announces is recorded under it too: without it a tenant is told no day
     * before its subscription ends, and its end is given one when it lands.
     */
    id?: string;
    plan: string;
    billingCycle: string;
    status: string;
    isPilot: boolean;
    pilotEndsAt: Date | null;
    trialEndsAt: Date | null;
    /** Subscription start (= period-window anchor for `periodEndAfter`). */
    startedAt: Date | null;
    /** Current period window — for proration and change-effective date. */
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    /**
     * End of what was committed to, which the period end need not equal.
     *
     * The cancellation rules measure against this: a subscription cancelled
     * inside its term keeps running until the term ends, not until the period
     * does. Null on a trial, and on any subscription written before the field
     * existed — readers treat that as "the period end is the answer".
     */
    minimumTermUntil?: Date | null;
    /**
     * The day of the month the subscription is billed on, 1–31.
     *
     * Read by the cancellation rules: a declaration after the notice window
     * lands one period past the term end, and that step has to measure from the
     * billing day rather than from a term end that may already have been
     * clamped by a short month.
     *
     * Optional, because an adapter that does not store the column keeps today's
     * behaviour — the step then takes its day from the term end, which is
     * correct except in the month after a clamp.
     */
    billingAnchorDay?: number | null;
    /**
     * The IANA time zone in whose calendar the billing day is a day and the
     * periods of the current window are counted, stored with the billing day
     * when the window was opened (`subscriptions.billingTimeZone`). `null`
     * where no zone is on record: such a window is counted in UTC.
     *
     * Required, unlike the billing day: an adapter that left it out would have
     * every window counted in UTC without a word, and a window opened in
     * another zone would step past the period ends it stored.
     */
    billingTimeZone: string | null;
    /**
     * When a cancellation was declared, and when it lands.
     *
     * Required for the reason the same pair is required on
     * `SubscriptionRecord`: the tenant billing route reads them to refuse a
     * plan change on a subscription that has ended, and a record that omits
     * them answers "not cancelled" — so the change is applied and prorated
     * while entitlement resolution, which reads a record that does carry them,
     * grants nothing.
     */
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
    pendingPlan: string | null;
    pendingBillingCycle: string | null;
    pendingEffectiveAt: Date | null;
    /**
     * The version a scheduled change binds when it lands, where it names one —
     * a newer version taken for the end of the term, or the version a change
     * to another plan was quoted at. Read where it matters whether the
     * subscription stays on its version: a change on the same plan in the same
     * rhythm is otherwise indistinguishable from staying put.
     *
     * Optional, because an adapter written before it does not pass it through;
     * both shipped adapters do.
     */
    pendingChangeVersionId?: string | null;
    /**
     * What the subscriber agreed to when they scheduled the change — the
     * version of the terms and the days of notice the contract it ends in
     * records, where no later agreement of theirs is in force by then. `null`
     * where nothing is scheduled, or where it was scheduled before agreements
     * were recorded: that change takes the file's when it lands.
     *
     * Optional, because an adapter written before it does not pass it through;
     * both shipped adapters do.
     */
    pendingAgreement?: ContractAgreement | null;
    planVersion: {
        id: string;
        planId: string;
        version: number;
        publishedAt: Date | null;
        supersededAt: Date | null;
        changeNote: string | null;
        /**
         * The features of the version the subscription is bound to — what the
         * tenant booked, which an add-on beside it must not duplicate. Not the
         * version on sale, and not a plan a trial, a pilot or a wait on sales
         * grants over it.
         *
         * Required: a port that left it out would have every add-on measured
         * against a plan with nothing in it, and nothing would ever be covered.
         */
        features: readonly string[];
    };
    /**
     * P11.4: frozen package snapshot from the
     * `CheckoutOffer` that was activated during onboarding. Read-only —
     * serves only for display in the tenant self-service UI, so that the
     * tenant knows *which* advertised package was concretely booked.
     * `null` for subscriptions that did not originate from a CheckoutOffer
     * (direct creation, migration).
     */
    packageSnapshot?: unknown;
    /**
     * P11.4: reference to the original `CheckoutOffer.id`. Mostly not needed
     * for the UI (the snapshot is self-contained), but useful for support
     * tools and audit.
     */
    checkoutOfferId?: string | null;
}

/**
 * Read adapter for the UI/display form of a subscription. Used by
 * `TenantBillingController.getUsage`.
 */
/** A subscription read across tenants, with the tenant it belongs to. */
export interface TenantSubscriptionUsage {
    readonly tenantId: string;
    readonly subscription: SubscriptionUsageRecord & { readonly id: string };
}

/**
 * A subscription with a cancellation declared, landed or not, with the tenant
 * it belongs to: the two dates as stored, which the platform reads as
 * `canceledEffectiveAt ?? canceledAt`, the moment it lands.
 */
export interface CancelledSubscription {
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly canceledAt: Date | null;
    readonly canceledEffectiveAt: Date | null;
}

export interface SubscriptionUsagePort {
    /**
     * The tenant's subscription with the plan version it is bound to, or null
     * where it has none. With `tx`, everything the record is made of is read
     * on that transaction, the plan and its version included: a conclusion
     * reads a subscription its own transaction began, and a store that
     * confines a request to its tenant refuses a read beside an open one.
     */
    findForTenant(
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionUsageRecord | null>;
    /**
     * Every subscription of `planKey`, in every tenant, bound to a version of
     * that plan numbered below `version`. The platform reads it to find the
     * subscriptions a newer version is offered to, inside the RLS bypass.
     *
     * Optional, so a port written before it keeps working; an application that
     * turns version notices on over a port without it is refused at start-up.
     */
    listBoundToEarlierVersions?(
        planKey: string,
        version: number,
    ): Promise<TenantSubscriptionUsage[]>;
    /**
     * Every subscription, in every tenant, bound to the plan version
     * `planVersionId`, whatever its status. The platform reads it to find the
     * subscriptions a retirement reaches, inside the RLS bypass, and decides
     * itself which of them are still running.
     *
     * Optional, so a port written before it keeps working; a retirement over a
     * port without it is refused at start-up.
     */
    listBoundToVersion?(planVersionId: string): Promise<TenantSubscriptionUsage[]>;
    /**
     * The subscriptions `subscriptionIds`, in whichever tenant, each with the
     * tenant it belongs to; an id that names none is left out. The platform
     * reads it inside the RLS bypass to find the subscription of each booking
     * an add-on retirement reaches, and what keeps a tenant due for deletion:
     * a pilot (`SC-PRIV-030`), read from `isPilot`, and a change of plan that is
     * due and not made (`SC-PRIV-033`), read from `status`, `billingCycle`, the
     * two cancellation dates and the pending plan, rhythm and moment. So each is
     * the whole record, as `findForTenant` reads it: a scheduled change left out
     * reads as none, and the tenant is deleted with what it owes uncharged.
     *
     * Optional, so a port written before it keeps working; over a port without
     * it, an installation that serves tenants is refused at start-up, and so is
     * one that retires add-on versions.
     */
    listByIds?(subscriptionIds: readonly string[]): Promise<TenantSubscriptionUsage[]>;
    /**
     * The subscription of each of `tenantIds`; a tenant without one is left
     * out. The platform reads it inside the RLS bypass, for a list of tenants
     * the operator looks at, in one go rather than tenant by tenant.
     *
     * Optional, so a port written before it keeps working: over a port without
     * it the operator is not offered which subscriptions run without a contract
     * (`SC-ADM-073`).
     */
    listForTenants?(tenantIds: readonly string[]): Promise<TenantSubscriptionUsage[]>;
    /**
     * Every subscription, in every tenant, with a cancellation declared —
     * either date set —, whether it has landed or not. The platform reads it
     * inside the RLS bypass to find the subscriptions that ended, and decides
     * itself which of them have (`SC-CANC-027`).
     *
     * Optional, so a port written before it keeps working; an installation
     * that serves tenants over a port without it is refused at start-up, since
     * an end nobody can find is never recorded.
     */
    listCancelled?(): Promise<CancelledSubscription[]>;
}

/**
 * Returns the current usage for all quotaKeys of a tenant declared via
 * `@DefinesQuota` (e.g. `{ users: 4, members: 850, storageGb: 1.2 }`).
 * The consumer may use its own counter strategies (Prisma counts,
 * DMS-service roundtrip, cached storage tracker, …) and must decide
 * soft-fail behavior itself.
 *
 * If a quotaKey is missing from the return object, the platform controller
 * maps it to `0` — robust display, even if a counter is not (yet) implemented.
 */
export interface UsageSnapshotPort {
    snapshot(tenantId: string): Promise<Record<string, number>>;
}

// -----------------------------------------------------------------------------
// Tenant billing write port (Phase C — plan change)
// -----------------------------------------------------------------------------

/** Input for `changePlanImmediate` with optional period-window reset. */
export interface ImmediatePlanChangeInput {
    planId: string;
    cycle: string;
    /** Reset the period window (pro-rata change). NULL for TRIAL. */
    periodStart: Date | null;
    periodEnd: Date | null;
    /**
     * The moment the periods of that window are counted from, whose day the
     * subscription is billed on: `periodStart`, except where a scheduled change
     * is made after its first period has ended. The window is then the period
     * that runs, and this the date the change was scheduled for, which is also
     * when it took effect: a write that resolves the version in effect resolves
     * it then. NULL where the write opens no window. The platform names it with
     * every write, but no compiler says that a store reads it: one that takes
     * the day from `periodStart` instead bills a change made late on another
     * day, and only the persistence contract tells.
     */
    periodsCountFrom: Date | null;
    /**
     * The zone of the installation the write is made in (`installationZoneOf`).
     * A window `periodStart` opens is counted in it, and the row records it
     * with the day the window is billed on (`columnsOfPeriodOpened`); a write
     * that opens none leaves both as they are. Required rather than optional:
     * an adapter that opened a window without it would count that window in
     * UTC, and nothing would say so.
     */
    timeZone: string;
    /** Target status — for TRIAL the status is not overwritten. */
    nextStatus: string | null;
    /**
     * Trial carry-over (#17): new trial end when changing DURING the trial.
     * Computed by the platform `changePlan` path from the `TrialProjectionPort`.
     * `undefined`/`null` → adapter leaves `trialEndsAt` unchanged (no trial
     * change, or target package without trial). A `Date` is persisted.
     */
    trialEndsAt?: Date | null;
    /**
     * Until when the subscription is committed from now on, replacing whatever
     * the row records: the end of the window the write opens, or the later day
     * it is committed to already. Not the row's own where a scheduled change
     * is made: a renewal that came before it has committed the subscription to
     * a term of the rhythm it leaves, and a cancellation would wait for the
     * end of that one.
     * NULL → the adapter leaves `minimumTermUntil` as it is, as for a write
     * that opens no window, and for the activation in onboarding, whose window
     * is its term. No compiler says that a store reads it: one that does not
     * keeps a subscriber who moved to months committed to the year before, and
     * only the persistence contract tells.
     */
    minimumTermUntil: Date | null;
    /**
     * `canceledAt` as the caller read it, so the write can claim the row only
     * while that is still true.
     *
     * Three of the plan route's decisions depend on the cancellation — whether
     * the change is refused at all, whether the billing cycle may move, and
     * whether a fresh period is opened — and a read and a write are two
     * moments. A cancellation declared in between made every one of them answer
     * about a state that no longer existed, and the write went ahead anyway: a
     * plan term recorded past the date the subscription ends.
     *
     * `null` is a value here rather than an absence. It claims a row that has
     * no cancellation, and loses against one that has acquired one.
     */
    expectedCanceledAt: Date | null;
    /**
     * Whether a change that leaves the plan as it is keeps the plan version
     * the subscription is bound to.
     *
     * A scheduled change that only moves the rhythm passes `true`: the
     * subscriber agreed to the version they are on, and moving them to a newer
     * one is theirs to decide, by taking it when it is offered. A sale passes
     * `false` — a change of plan, or onboarding, where the customer chose at
     * the version in effect — and the write binds the version of `planId` in effect at
     * `periodsCountFrom` (or now). Where `planId` is another plan than the one bound, the
     * version in effect is bound either way, and so it is where the
     * subscription is bound to no version at all: it has none to keep.
     */
    keepsBoundVersion: boolean;
    /**
     * The version of `planId` the change was quoted at: a scheduled change to
     * another plan passes the version its preview showed when it was
     * scheduled, recorded as `pendingChangeVersionId`. The write binds it
     * rather than the version in effect, so a version published in between
     * does not reach the customer by a change they already agreed to. `null`
     * binds the version in effect — a sale, onboarding, and a change quoted
     * where no repository reads versions. A version kept by
     * `keepsBoundVersion` wins over it.
     */
    quotedPlanVersionId: string | null;
    /**
     * `true`: bind `quotedPlanVersionId` or nothing. Where that version no
     * longer takes bookings by `periodsCountFrom` (or now), the write claims nothing
     * and answers `claimed: false`, rather than binding the version in effect.
     * A plan change, made at once or on its date, and a switch to a version
     * offered pass it: their contract is composed for that version before the
     * write and lands with it, and must not name another than the one bound.
     * Left out, a version that stopped taking bookings gives way to the one in
     * effect.
     */
    quotedVersionOnly?: boolean;
    /**
     * The version the caller read the subscription bound to, where its
     * decision rests on it: the write claims the row only while that binding
     * still holds. A plan change made at once and a switch to a version offered
     * pass it: a plan bound in between by somebody else would otherwise be
     * undone.
     * `null` claims a row bound to no version. Left out, the binding is not
     * claimed — and a write that binds no version (`bindsPlanVersion: false`)
     * has none to claim.
     */
    expectedPlanVersionId?: string | null;
    /**
     * `true`: the change the subscription has scheduled survives the write. A
     * retirement's move passes it — the change is the subscriber's own, and the
     * move is not. One that only moves the rhythm on the plan being left follows
     * the subscription to `planId` (`scheduledChangeAfterWrite`). The write then
     * claims the row only while the scheduled change is still the one it read.
     * Left out, the write clears it: a change the subscriber makes replaces the
     * one they scheduled before.
     */
    keepsPendingChange?: boolean;
    /**
     * `true`: the write puts back a binding the subscription held a moment
     * before, so `quotedPlanVersionId` counts whether or not it still takes
     * bookings — it has to be a version of `planId`, nothing more. A
     * retirement's move or switch passes it to bind the subscription back to
     * the version retired, where the contract that has to come with the move
     * could not be written: that version is off sale, often by its own end, and
     * undoing a move is not a booking (`SC-PLAN-016` asks only of one). Left
     * out, a version that no longer takes bookings is not bound.
     */
    restoresQuotedVersion?: boolean;
}

/** Input for `schedulePlanChange` (change at period end). */
export interface ScheduledPlanChangeInput {
    pendingPlan: string;
    pendingBillingCycle: string;
    pendingEffectiveAt: Date;
    /**
     * The version of `pendingPlan` the preview quoted, where the change does
     * not keep the version bound — a change to another plan, or one on a
     * subscription bound to none; stored as `pendingChangeVersionId` and bound
     * when the change comes due. `null` where the plan stays on a bound
     * version — the version bound then is kept, whatever it is by that day — or
     * where no repository reads versions.
     */
    pendingChangeVersionId: string | null;
    /**
     * What the subscriber agrees to by scheduling the change: the version of
     * the terms and the days of notice of `pendingBillingCycle` that
     * `config/saas.yaml` names now, and now. Stored with the change, and
     * recorded by the contract it ends in.
     */
    pendingAgreement: ContractAgreement;
    /** See `ImmediatePlanChangeInput.expectedCanceledAt`. */
    expectedCanceledAt: Date | null;
    /** See `ImmediatePlanChangeInput.expectedPlanVersionId`. */
    expectedPlanVersionId?: string | null;
    /**
     * The change the caller read as scheduled, where its decision rests on it —
     * `null` for nothing scheduled. The write claims the row only while that
     * still holds. A switch to a version offered passes `null`: an offer is
     * made only while nothing is scheduled, and a change scheduled in between
     * would otherwise be written over. Left out, it is not claimed.
     */
    expectedPendingPlan?: string | null;
}

/**
 * Input for `applyOnboardingSelection`. Plan-change fields that the
 * adapter persists atomically in a single transaction.
 */
export interface ApplyOnboardingSelectionInput {
    planId: string;
    cycle: string;
    /**
     * See `ImmediatePlanChangeInput.expectedCanceledAt`. The atomic path needs
     * it for the same reason the sequential one does: without it, the preferred
     * implementation is the one where the race stays open.
     */
    expectedCanceledAt: Date | null;
    /** For TRIAL → null, otherwise period start from `initialPeriodWindow`. */
    periodStart: Date | null;
    periodEnd: Date | null;
    /** See `ImmediatePlanChangeInput.timeZone`. */
    timeZone: string;
    /** For TRIAL → null, otherwise typically `'ACTIVE'`. */
    nextStatus: string | null;
}

/**
 * Result of the atomically executed onboarding step. Contains all
 * effects that the platform service can log / respond with downstream.
 */
export interface ApplyOnboardingSelectionResult {
    plan: string;
    billingCycle: string;
    subscriptionId: string;
    /** null if no redeemPromo callback was provided or the callback returned null. */
    promoRedemption: PromoCodeRedemptionRecord | null;
    /**
     * False when the row's cancellation moved since the caller read it, in
     * which case nothing was written — including the promo redemption, which
     * shares the transaction.
     */
    claimed: boolean;
}

/**
 * Callback signature for promo-code redemption WITHIN the onboarding
 * transaction. The platform service injects a closure that calls `PromoCodesService.
 * redeemInTransaction(...)`; the adapter calls it after the
 * subscription update, so that everything lives in a single DB transaction.
 */
export type RedeemPromoInTransactionCallback = (
    tx: TransactionContext,
    subscriptionId: string,
) => Promise<PromoCodeRedemptionRecord>;

/**
 * Write adapter for tenant self-service mutations
 * (`POST /billing/plan`, `/billing/cancel` etc.).
 *
 * The consumer implementation persists into its subscription table.
 * Atomicity lies in the adapter, because transaction-client types are
 * app-specific. The platform service calls `invalidateTenant` in the
 * EntitlementService after a successful adapter call.
 */
/** What `cancelSubscription` is told to write. Named so both adapters spell
 * the same shape once rather than each restating it. */
export interface CancelSubscriptionInput {
    canceledAt: Date;
    effectiveAt: Date;
    terminateNow: boolean;
    minimumTermUntil?: Date;
}

/** What `endNow` answers with. */
export interface EndSubscriptionNowResult {
    /** False where the cancellation moved since it was read, and nothing was written. */
    ended: boolean;
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
    status: string;
}

/** What `cancelSubscription` answers with. */
export interface CancelSubscriptionResult {
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
    status: string;
    /**
     * True when a cancellation was already recorded and this call changed
     * nothing — the stored dates are returned instead.
     *
     * The caller checks first, but a check and a write are two moments, and two
     * requests can pass the check before either writes. Straddling a notice
     * deadline that costs a billing cycle: the first declaration lands on time,
     * the second recomputes against a later `now`, and an unconditional write
     * replaces the first answer with one a period further out. An
     * implementation therefore claims the row only while both cancellation
     * fields are still empty, and answers `true` here when the claim finds
     * nothing to claim.
     */
    alreadyCanceled: boolean;
}

export interface TenantSubscriptionWritePort {
    /**
     * Whether the writes that change a plan — the immediate change and the
     * onboarding selection — bind the subscription's `planVersionId` to the
     * version they sell. A contract freeze records the bound version, so it
     * refuses to start beside a write that says `false`. Left out, it is taken
     * on trust: the platform cannot see into a write it did not ship.
     */
    readonly bindsPlanVersion?: boolean;

    /**
     * Immediate change: set plan + cycle, clear pending fields, optionally
     * reset the period.
     *
     * Where `tx` is given, the write and every read it decides or answers from
     * go on it, and no transaction of its own is opened: the caller holds the
     * subscription's row locked there (`SubscriptionRepository.findByTenantIdLocked`)
     * and writes the add-ons the change ends beside it, so the change stands or
     * falls with that transaction, and nobody else sees it before it commits. A
     * refusal (`claimed: false`) leaves the transaction usable — it is answered
     * from a read or a conditional write that took no row, not from a failed
     * statement. A store that writes beside `tx` waits for the lock its own
     * caller holds until the transaction times out, and keeps the change where
     * the caller rolls back; one that confines a request inside its transaction
     * to its tenant (row-level security) refuses the write beside it.
     */
    changePlanImmediate(
        tenantId: string,
        input: ImmediatePlanChangeInput,
        tx?: TransactionContext,
    ): Promise<{
        plan: string;
        billingCycle: string;
        /**
         * False when what the caller claimed moved since it read it — the
         * cancellation, and the binding where it passed one — or when the
         * version it required no longer takes bookings.
         */
        claimed: boolean;
    }>;

    /**
     * Change at period end: set pending fields.
     *
     * Where `tx` is given, the write goes on it, as `changePlanImmediate`'s
     * does: the caller holds the subscription's row locked there, the change
     * scheduled stands or falls with that transaction and is seen by nobody
     * else before it commits, and a refusal (`claimed: false`) leaves the
     * transaction usable. A store that writes beside `tx` waits for its
     * caller's own lock, and keeps the change where the caller rolls back.
     */
    schedulePlanChange(
        tenantId: string,
        input: ScheduledPlanChangeInput,
        tx?: TransactionContext,
    ): Promise<{ claimed: boolean }>;

    /**
     * Record a cancellation. The dates are decided above this port.
     *
     * `canceledAt` is when the customer said it; `effectiveAt` is when it
     * lands. They differ for every ordinary cancellation, because a
     * subscription cancelled inside its term keeps running, keeps being billed
     * and keeps its entitlements until the term ends. An adapter that computed
     * the second from the first — which this one did, as
     * `immediate ? now : currentPeriodEnd` — was deciding a commercial
     * question in a persistence layer, and could not see the minimum term or
     * the notice period at all.
     *
     * `terminateNow` flips the status immediately, and is set when the
     * cancellation is already effective: an operator ending a contract, or the
     * rules finding nothing left to run — no period, no term, as on a trial,
     * or a term that ended earlier the same day, `effectiveAt` some hours back.
     * It is never a client's request. A tenant may always declare a
     * cancellation and may never shorten the term they are in; what decides
     * this flag is the date the rules returned, not the date they asked for.
     *
     * `minimumTermUntil` extends the stored commitment, and is set only when
     * the cancellation itself extends it: a declaration made after the notice
     * deadline buys the following period. Left unset the stored term end is
     * unchanged, which is the ordinary case.
     *
     * Where `tx` is given, the write and the read it answers from go on it, as
     * `changePlanImmediate`'s do: the caller holds the subscription's row
     * locked there, so the cancellation lands by the subscription its date was
     * decided from. `alreadyCanceled: true` leaves the transaction usable. A
     * store that writes beside `tx` waits for its caller's own lock until the
     * transaction times out, and no tenant's cancellation is recorded.
     */
    cancelSubscription(
        tenantId: string,
        input: CancelSubscriptionInput,
        tx?: TransactionContext,
    ): Promise<CancelSubscriptionResult>;

    /**
     * Ends at `input.at` a subscription whose cancellation was declared for a
     * later date, provided its effective date is still
     * `input.expectedCanceledEffectiveAt`: both cancellation fields become
     * `input.at` and the status `CANCELED`. Answers `ended: false`, with the
     * stored fields, where the cancellation moved meanwhile. A conditional
     * claim, like `cancelSubscription`, so an end written in between is not
     * written over.
     *
     * What a feature withdrawn for an external reason lets a subscriber do,
     * cancelled or not; a subscription not cancelled is ended through
     * `cancelSubscription` with `terminateNow`. Optional, so a port written
     * before it keeps working; without it, a subscription already cancelled
     * for a later date cannot be ended at once.
     */
    endNow?(tenantId: string, input: EndNowInput): Promise<EndSubscriptionNowResult>;

    /**
     * Ends the trial of `tenantId` that ran out at `input.trialEndsAt`,
     * provided it is still that trial: status `TRIAL`, its end still
     * `input.trialEndsAt`, and no cancellation declared. `canceledAt` becomes
     * `input.at`, `canceledEffectiveAt` the trial's end, and the status
     * `CANCELED`. Answers `ended: false`, with the stored fields, where any of
     * that changed meanwhile — the trial converted, its end moved, or a
     * cancellation was declared — so a subscription that is paid for is never
     * ended in its trial's name. One conditional statement, like `endNow`.
     *
     * Optional, so a port written before it keeps working; without it,
     * `TrialEndService.endRanOut` refuses to end a trial (`SC-CANC-027`).
     */
    endTrial?(tenantId: string, input: EndTrialInput): Promise<EndSubscriptionNowResult>;

    /**
     * Converts the trial of `tenantId` that ran out at `input.trialEndsAt` into
     * a paid subscription, provided it is still the trial read: status `TRIAL`,
     * its end still `input.trialEndsAt`, neither cancellation date set, and
     * bound to `input.expectedPlanVersionId`. The status becomes `ACTIVE`, the
     * plan, the rhythm, the version, the first period and the day and zone it
     * is billed in are written, and any change scheduled is emptied. The
     * trial's end stays as what it was, and so do the special terms: unlike a
     * return, a conversion continues the subscription. Answers
     * `converted: false`, writing nothing, where any of that changed meanwhile
     * — it converted, ended, was cancelled, extended or bound to another
     * version — or the tenant has no subscription. One conditional statement,
     * like `endTrial`.
     *
     * Where `tx` is given, everything goes on it: the caller holds the
     * subscription's row locked there and writes the contract and the first
     * charge beside it, so the three stand or fall together. A refusal
     * (`converted: false`) leaves the transaction usable. A store that writes
     * beside `tx` waits for its caller's own lock, and keeps the conversion
     * where the caller rolls back.
     *
     * Throws, writing nothing, where the binding cannot be what the contract
     * names: a version named to a write that binds none, a write that binds
     * one named none, or a version of another plan.
     *
     * Optional, so a port written before it keeps working; without it, the
     * platform converts no trial.
     */
    convertTrial?(
        tenantId: string,
        input: ConvertTrialInput,
        tx?: TransactionContext,
    ): Promise<ConvertTrialResult>;

    /**
     * Starts the subscription of `tenantId` again, whose cancellation landed at
     * `input.expectedCanceledEffectiveAt`, provided that is still the
     * cancellation stored: the plan, the rhythm, the first period and the day
     * it is billed on are written, the status becomes `ACTIVE`, both
     * cancellation dates and any change scheduled are emptied, and
     * `input.planVersionId` is bound. Its special terms end with it, so the
     * catalogue's terms are what it runs on: a pilot — `isPilot` becomes
     * false, so the plan bought decides the entitlements and nothing holds the
     * subscription as a pilot — and the operator's own limits and price,
     * `customLimits` and `customMonthlyNet`, become null. The pilot's note and
     * end, the note on the special contract and the trial's end stay as what
     * they were. Answers with the special terms it ended (`specialTermsOf` the
     * row as it read it, locked), and `claimed: false`, writing nothing,
     * where the cancellation moved or was never there, and where
     * `input.quotedVersionOnly` asks for a version that no longer takes
     * bookings. A conditional claim, like `endNow`, in `tx` where one is given.
     *
     * Throws, writing nothing, where the binding cannot be what the caller
     * composed the contract for: a version named to a write that binds none, a
     * write that binds one named none, or a version of another plan.
     */
    startAgain(
        tenantId: string,
        input: StartAgainInput,
        tx?: TransactionContext,
    ): Promise<StartAgainResult>;

    /**
     * Atomic onboarding creation: sets plan + cycle + period window
     * AND optionally calls a promo-redeem callback — all in a
     * single consumer transaction. Without this method the
     * platform service falls back to sequential `changePlanImmediate +
     * promoCodes.redeem` calls (best-effort,
     * P10.1.1 transitional solution).
     *
     * Optional, because existing adapters can add the support
     * incrementally — a missing implementation is not a hard error.
     *
     * Where `tx` is given, everything goes on it — the write, the reads it
     * answers from and `redeemPromo`, which is handed `tx` — and no
     * transaction of its own is opened: the caller holds the subscription's
     * row locked there, the selection stands or falls with that transaction,
     * and nobody else sees it before it commits. A refusal (`claimed: false`)
     * writes nothing, the promo redemption included, and leaves the
     * transaction usable. A store that writes beside `tx` waits for its
     * caller's own lock, and keeps the selection where the caller rolls back.
     */
    applyOnboardingSelection?(
        tenantId: string,
        input: ApplyOnboardingSelectionInput,
        redeemPromo: RedeemPromoInTransactionCallback | null,
        tx?: TransactionContext,
    ): Promise<ApplyOnboardingSelectionResult>;
}

/** Read adapter for PlanVersions. */
export interface PlanVersionRepository {
    /**
     * The version of a plan on sale at `asOf` — what a booking made then
     * binds — by the same rule as `PlanRepository.findActivePlanVersion`:
     *   `publishedAt IS NOT NULL`
     *   `(validFrom IS NULL OR validFrom <= asOf)`
     *   `(validUntil IS NULL OR validUntil >= startOfUtcDay(asOf))`
     *   `(endsAt IS NULL OR endsAt > asOf)`
     *
     * `validUntil` is day-inclusive. If multiple versions match, adapters
     * return the highest `validFrom`, ordering null start dates last, then the
     * highest version. Adapters build the WHERE with
     * `buildActivePlanVersionWhere(asOf, { withEndsAt: true })`. Optionally
     * within a transaction.
     *
     * A plan key no plan has finds `null`, not an error.
     */
    findActive(
        planId: string,
        asOf?: Date,
        tx?: TransactionContext,
    ): Promise<PlanVersionRecord | null>;
}

/**
 * Keeps each contract's confirmation, unalterable, for as long as the
 * contract is kept. The shipped adapters keep it in the database
 * (`ContractConfirmationArchive`, which refuses every update and delete).
 */
export interface ContractConfirmationArchivePort {
    /**
     * Stores the confirmation under its contract. Storing it again with the
     * same checksum is the same write and changes nothing; another checksum
     * for a contract already confirmed is refused with
     * `CONTRACT_CONFIRMATION_CHANGED`, and the first stays.
     */
    store(confirmation: ContractConfirmationToArchive): Promise<void>;
    /** The confirmation archived under the contract, or `null` where none is. */
    read(contractId: string): Promise<ArchivedContractConfirmation | null>;
    /**
     * Why the archive would let a confirmation it keeps be changed or
     * removed, or `null` where it would not. Asked when invoices start, which
     * are refused while it names a reason.
     */
    protectionProblem(): Promise<string | null>;
}

/**
 * Where each contract's confirmation stands (`SC-AUD-016`): the rendering
 * recorded before its file is archived, when the archive confirmed it, and
 * when and to whom it was mailed. The same writes as an invoice's document,
 * each guarded the same way, so a confirmation is archived once and mailed
 * once however many instances run.
 */
export interface ContractConfirmationRepository {
    /**
     * Records the rendering of a contract's confirmation before its file is
     * archived, once, with the operation it is made in. Recorded again with the
     * same checksum it is the same write and answers the record as it stands,
     * its operation included; another checksum is refused with
     * `CONTRACT_CONFIRMATION_CHANGED` (`moved`), and the first stays.
     */
    recordRendering(
        contractId: string,
        rendering: NewContractConfirmationRendering,
        tx?: TransactionContext,
    ): Promise<ContractConfirmationRecord>;

    /**
     * Records a rendering in place of the one recorded with `replaced` as its
     * checksum, while nothing is archived; the operation recorded with the
     * first rendering stays. `null` where the recorded checksum is another by
     * now, or the confirmation is archived.
     */
    replaceRendering(
        contractId: string,
        rendering: ContractConfirmationReplacement,
        replaced: string,
        tx?: TransactionContext,
    ): Promise<ContractConfirmationRecord | null>;

    /**
     * Records that the archive confirmed the file whose checksum is
     * `checksum`; `false` where it was already recorded, or the recorded
     * checksum is another.
     */
    markArchived(
        contractId: string,
        at: Date,
        checksum: string,
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Claims an archived confirmation's mail for the run calling it at `at`:
     * where it is not delivered and no run holds it, or the run that holds it
     * took it on before `staleBefore`. `true` where this run holds it now — of
     * two concurrent calls exactly one does.
     */
    claimDelivery(
        contractId: string,
        at: Date,
        staleBefore: Date,
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Records that the confirmation was handed to the mail, provided it is
     * still held by the claim taken at `claimedAt` and not delivered; `false`
     * where it is not.
     */
    markDelivered(
        contractId: string,
        delivery: { claimedAt: Date; at: Date; to: string },
        tx?: TransactionContext,
    ): Promise<boolean>;

    /**
     * Lets go of the claim taken at `claimedAt`, so the next run tries again.
     * Does nothing where the confirmation is delivered or held by another claim.
     */
    releaseDelivery(contractId: string, claimedAt: Date, tx?: TransactionContext): Promise<void>;

    /** Where the contract's confirmation stands, or `null` before it was rendered. */
    find(contractId: string, tx?: TransactionContext): Promise<ContractConfirmationRecord | null>;

    /**
     * The operations the rendered confirmations were made in, as each recorded
     * it (`ContractConfirmationRecord.testOperation`): whether any was made in
     * a test operation, and whether any in a live one. Both `false` where none
     * was rendered.
     */
    recordedOperations(tx?: TransactionContext): Promise<DocumentOperations>;

    /**
     * The contracts due a confirmation (`confirmationDue`) whose confirmation
     * the archive has not confirmed yet — not rendered, or rendered and not
     * archived. By id, at most `limit`, after `after` where it is given.
     */
    listAwaitingConfirmation(
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * The contracts due a confirmation whose confirmation is archived and not
     * yet handed to the mail, page by page as above — whether or not a run holds them, which
     * `claimDelivery` decides.
     */
    listAwaitingDelivery(
        page: { limit: number; after?: string },
        tx?: TransactionContext,
    ): Promise<string[]>;

    /**
     * Whether each of `contractIds` is due a confirmation, and where its
     * confirmation stands: one standing per contract that exists, by id; a
     * contract that does not is left out.
     */
    listStandings(
        contractIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<ContractConfirmationStanding[]>;
}
