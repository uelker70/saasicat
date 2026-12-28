// An in-memory adapter with the semantics the contract expects.
//
// The kit's own self-test runs the contract against it, and the gap tests
// run it with parts left out. Lock scenarios gate off via
// `pessimisticLocking: false`: in-memory cannot emulate row locks — the same
// reason the nest fakes must not be used to "verify" adapters.

import {
    ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES,
    bundleKeyTaken,
    catalogDraftExists,
    catalogVersionAlreadyPublished,
    catalogVersionGone,
    columnsOfPeriodOpened,
    NO_SCHEDULED_CHANGE,
    OPERATOR_DELETION_CATEGORIES,
    PLATFORM_DELETION_HOLDS,
    specialTermsOf,
    formatCustomerNumber,
    formatInvoiceNumber,
    identityCorrectionDelta,
    isVersionActiveAt,
    noActivePlanVersion,
    operatorReasonRefusal,
    planKeyTaken,
    promoCodeTaken,
    readCustomLimits,
    subscriberJoinMovedOtherwise,
    subscriberTablesOf,
    subscriberJoinTakingBack,
    toSubscriberJoinRecord,
    subscriberJoinWrittenOffOf,
    tenantLinksInOrder,
    refuseForeignPaymentMethodReference,
    scheduledChangeAfterWrite,
    pendingAgreementColumns,
    bookingAgreementColumns,
    toContractAgreement,
    subscriberChargeColumns,
    assertCorrectionsFitTheirCharges,
    correctedChargeIdsOf,
    documentOperationsOf,
    subscriptionInvoiceAlreadyCancelled,
    subscriptionInvoiceCancellationColumns,
    subscriptionInvoiceChainOf,
    subscriptionInvoiceChargeInvoiced,
    subscriptionInvoiceDocumentChanged,
    contractConfirmationChanged,
    subscriptionInvoiceColumns,
    subscriptionInvoiceLineColumns,
    toSubscriptionInvoiceCancellationRecord,
    invoiceSettlementsOf,
    toIssuedInvoiceAmounts,
    toSubscriptionInvoiceRecord,
    toArchivedInvoiceDocument,
    toArchivedTermsVersion,
    toArchivedContractConfirmation,
    termsVersionChanged,
    toInvoiceCollectionRecord,
    invoiceCollectionColumns,
    plannedCollectionColumns,
    lastCollectionOf,
    refusesFirstAttempt,
    refusesPlannedAttempt,
    sentCollectionOf,
    collectionOutcomeColumns,
    OPEN_COLLECTION_STATUSES,
    UNSETTLED_COLLECTION_STATUSES,
    openCollectionTypesOf,
    FOLLOWED_UP_COLLECTION_STATUSES,
    REVERSIBLE_COLLECTION_STATUSES,
    COLLECTION_NOT_SENT_PAID,
    isEndedRefund,
    openOfCredit,
    isOwnCreditOf,
    owedByInvoice,
    invoiceWriteOffColumns,
    stillPursuedOf,
    toInvoiceWriteOffRecord,
    paymentSharesOf,
    reversibleCreditsOf,
    settledAmountOf,
    withdrawalParts,
    coversLifted,
    coversOf,
    inWithdrawalOrder,
    reinstatementParts,
    reopenedByStanding,
    netByInvoice,
    paidOutByCredit,
    casesCovered,
    reversalEntryColumns,
    subscriberReversalColumns,
    toSubscriberReversalRecord,
    reconciliationCaseColumns,
    toSubscriberReconciliationCaseRecord,
    CASE_CLOSED_REFUND_ENDED,
    CASE_CLOSED_REVERSAL_GIVEN_BACK,
    paymentSettlement,
    payoutEntryColumns,
    refundEntryColumns,
    refundParts,
    subscriberPaymentColumns,
    subscriberRefundColumns,
    toCents as centsOf,
    toSubscriberCreditEntryRecord,
    toSubscriberCreditRecord,
    toSubscriberPaymentRecord,
    ASKABLE_PAYMENT_PAGE_STATUSES,
    LIVE_PAYMENT_PAGE_STATUSES,
    PAYMENT_PAGE_STATUSES_BEFORE,
    invoicePaymentLinkColumns,
    invoicePaymentPageColumns,
    nextPaymentPageSeq,
    paymentPageResolutionColumns,
    sharedPageRefError,
    toInvoicePaymentLinkRecord,
    toInvoicePaymentPageRecord,
    toSubscriberShrinkRecord,
    contactHeldBy,
    forgottenCustomersOf,
    gatewayCustomersColumn,
    gatewayCustomersToForget,
    shrinkForgottenColumn,
    withCustomerForgotten,
    toSubscriberRefundRecord,
    paymentMethodTypesInUseOf,
    subscriberPaymentMethodColumns,
    toSubscriberChargeRecord,
    bookingIsStillInPeriod,
    bookingIsStillOn,
    cancellationStandsAsRead,
    subscriptionBundleAlreadyCancelled,
    subscriptionBundleGone,
    subscriptionBundleMovedMeanwhile,
    subscriptionContractClosed,
    subscriptionContractGone,
    contractInsideWindow,
    subscriptionGone,
    keepsVatIdCheck,
    taxOriginWrite,
    toSubscriptionBundleRecord,
} from '@saasicat/core';

// A fixed instant: this harness has no clock of its own, and a timestamp that
// moves between two reads is a difference no scenario asked for.
const FIXED_NOW = new Date('2026-01-01T00:00:00.000Z');

/** Where the canonical schema starts counting customer numbers. */
const FIRST_CUSTOMER_NUMBER = 10001;

/**
 * The parts this harness deliberately does not provide: it keeps no validity
 * windows and no version lineage per plan. One list for every run against it,
 * so the self-test and the gap tests cannot declare two different harnesses.
 */
export const MEMORY_HARNESS_GAPS = [
    'planLifecycle',
    'planCatalogRead',
    'bundleValidity',
    'planVersionReads',
    'planVersionRetirement',
];

/**
 * Where this harness keeps the rows of each table that names a subscriber —
 * the tables a join moves and the database's guard protects.
 */
export const MEMORY_ROWS_OF_TABLE = {
    subscriber_tenants: 'subscriberTenants',
    subscriber_corrections: 'subscriberCorrections',
    subscriber_tax_origin_changes: 'subscriberTaxOriginChanges',
    subscriber_vat_id_checks: 'subscriberVatIdChecks',
    subscriber_payment_methods: 'paymentMethods',
    subscriber_payment_method_setups: 'paymentMethodSetups',
    subscriber_ledger_entries: 'ledgerEntries',
    subscription_contracts: 'contracts',
    subscription_invoices: 'invoices',
    subscriber_payments: 'payments',
    subscriber_credits: 'credits',
    subscriber_refunds: 'refunds',
    subscriber_reversals: 'reversals',
    subscriber_reconciliation_cases: 'cases',
    subscriber_tenant_deletions: 'tenantDeletions',
    subscriber_shrinks: 'subscriberShrinks',
};

export function createMemoryHarness() {
    let idCounter = 0;
    const nextId = (prefix) => `${prefix}-${++idCounter}`;
    let state;
    const freshState = () => ({
        plans: [],
        planVersions: [],
        subscriptions: [],
        bundles: [],
        bundleVersions: [],
        subscriptionBundles: [],
        promoCodes: [],
        promoCodeHolds: [],
        redemptions: [],
        audits: [],
        mfa: new Map(),
        contracts: [],
        contractLines: [],
        ledgerEntries: [],
        invoices: [],
        invoiceLines: [],
        cancellations: [],
        invoiceNumbers: {},
        invoiceDocuments: [],
        invoiceArchive: [],
        termsVersions: [],
        contractConfirmations: [],
        contractConfirmationArchive: [],
        contractsDueNoConfirmation: new Set(),
        invoiceCollections: [],
        payments: [],
        settlements: [],
        writeOffs: [],
        paymentPages: [],
        paymentLinks: [],
        credits: [],
        creditEntries: [],
        refunds: [],
        reversals: [],
        cases: [],
        subscribers: [],
        // Every link between a subscriber and a tenant, as `subscriber_tenants` keeps them.
        subscriberTenants: [],
        subscriberCorrections: [],
        subscriberTaxOriginChanges: [],
        subscriberVatIdChecks: [],
        subscriberJoins: [],
        paymentEvents: [],
        paymentMethods: [],
        paymentMethodSetups: [],
        nextCustomerSequence: FIRST_CUSTOMER_NUMBER,
        checkoutOffers: [],
        appliedSettings: null,
        settingsChanges: [],
        maintenanceWindows: [],
        installationMark: null,
        tenantAccessHolds: [],
        subscriptionEnds: [],
        subscriptionEndAnnouncements: [],
        tenantExportDownloads: [],
        subscriptionNotices: [],
        versionRetirements: [],
        bundleVersionRetirements: [],
        featureWithdrawals: [],
        tenantDeletions: [],
        subscriberShrinks: [],
    });

    // Bookings written on a transaction, and the changes of a booking and of
    // a subscription written on one, by transaction: seen on it, and by
    // everyone else only once it commits — what the database's isolation
    // gives the adapters, and what a caller holding the subscription lock
    // relies on. A contract written on a transaction is stored at once, and
    // the contract reads see it on that transaction alone until it commits
    // (`uncommittedContracts`, the transaction by contract id). A reason a
    // tenant is held back, an end and an offer written on a transaction are
    // stored at once too, each with the row as it stood before
    // (`uncommittedRows`), which their reads answer beside it. The other
    // tables are not isolated here; no scenario reads them from outside a
    // transaction that has written them.
    const uncommittedBookings = new Map();
    const uncommittedContracts = new Map();
    const uncommittedBookingWrites = new Map();
    const uncommittedSubscriptionWrites = new Map();
    const uncommittedRows = new Map();
    let transactionCounter = 0;

    /** Refuses what `table`'s checks refuse of what held a deletion past its day. */
    function refuseAHoldTheDatabaseWould(table, held) {
        if (held === null) return;
        const known = held.by.every((hold) => PLATFORM_DELETION_HOLDS.includes(hold));
        if (held.by.length === 0 || !known) {
            throw new Error(`${table}: a hold is a moment with at least one of the platform's own`);
        }
    }

    /**
     * `row` read back as the table keeps it, refusing what the table's checks
     * or its keys refuse: the reader of an entry holds the shape the checks
     * hold, and the invoice and the settlement it names have to be there.
     */
    function writeOffAsTheTableKeepsIt(row) {
        const written = toInvoiceWriteOffRecord(structuredClone(row));
        if (!state.invoices.some((invoice) => invoice.id === row.invoiceId)) {
            throw new Error(`subscription_invoice_write_offs: no invoice ${row.invoiceId}`);
        }
        if (
            row.settlementId !== null &&
            !state.settlements.some((settlement) => settlement.id === row.settlementId)
        ) {
            throw new Error(`subscription_invoice_write_offs: no settlement ${row.settlementId}`);
        }
        return written;
    }

    /** Refuses a reason the checks of a deletion's record refuse. */
    function refuseAReasonTheDatabaseWould(reason) {
        const refused = operatorReasonRefusal(reason);
        if (refused) throw new Error(`subscriber_tenant_deletions: a reason is ${refused}`);
    }

    /** Refuses what the checks of a deletion's record refuse of the operator's own deletion. */
    function refuseAnOperatorsDeletionTheDatabaseWould(byOperator) {
        if (byOperator === null) return;
        if (
            !OPERATOR_DELETION_CATEGORIES.includes(byOperator.category) ||
            !byOperator.confirmedAt
        ) {
            throw new Error('subscriber_tenant_deletions: not a deletion of the operator');
        }
        refuseAReasonTheDatabaseWould(byOperator.reason);
    }

    /** Adds `row` to `rows`, for `tx` alone until it commits where one is given. */
    function insertOn(rows, row, tx) {
        if (tx) uncommittedRows.set(row, { writtenOn: tx.memoryTx, before: null });
        rows.push(row);
    }

    /** Writes `columns` of `row`, for `tx` alone until it commits where one is given. */
    function changeOn(row, columns, tx) {
        if (tx && !uncommittedRows.has(row)) {
            uncommittedRows.set(row, { writtenOn: tx.memoryTx, before: structuredClone(row) });
        }
        Object.assign(row, columns);
    }

    /** `rows` as `tx` sees them: what it wrote, and beside it the rows as they stood before. */
    function rowsSeenOn(rows, tx) {
        return rows.flatMap((row) => {
            const written = uncommittedRows.get(row);
            if (!written || written.writtenOn === tx?.memoryTx) return [row];
            return written.before ? [written.before] : [];
        });
    }

    const transactionRunner = {
        async run(fn) {
            const snapshot = structuredClone(state);
            const tx = { memoryTx: ++transactionCounter };
            try {
                const result = await fn(tx);
                state.subscriptionBundles.push(...(uncommittedBookings.get(tx.memoryTx) ?? []));
                for (const [id, columns] of uncommittedBookingWrites.get(tx.memoryTx) ?? []) {
                    Object.assign(
                        state.subscriptionBundles.find((row) => row.id === id),
                        columns,
                    );
                }
                for (const [tenantId, columns] of uncommittedSubscriptionWrites.get(tx.memoryTx) ??
                    []) {
                    Object.assign(
                        state.subscriptions.find((row) => row.tenantId === tenantId),
                        columns,
                    );
                }
                return result;
            } catch (err) {
                state = snapshot;
                throw err;
            } finally {
                uncommittedBookings.delete(tx.memoryTx);
                for (const [contractId, writtenOn] of uncommittedContracts) {
                    if (writtenOn === tx.memoryTx) uncommittedContracts.delete(contractId);
                }
                for (const [row, { writtenOn }] of uncommittedRows) {
                    if (writtenOn === tx.memoryTx) uncommittedRows.delete(row);
                }
                uncommittedBookingWrites.delete(tx.memoryTx);
                uncommittedSubscriptionWrites.delete(tx.memoryTx);
            }
        },
    };

    /** The tenant's subscription as `tx` sees it; without one, the committed row itself. */
    function subscriptionSeenOn(tenantId, tx) {
        const row = state.subscriptions.find((subscription) => subscription.tenantId === tenantId);
        const written = tx && uncommittedSubscriptionWrites.get(tx.memoryTx)?.get(tenantId);
        return row && written ? { ...row, ...written } : row;
    }

    /** Writes `columns` of the tenant's subscription `row`, on `tx` where one is given. */
    function writeSubscription(row, columns, tx) {
        if (!tx) {
            Object.assign(row, columns);
            return;
        }
        const writes = uncommittedSubscriptionWrites.get(tx.memoryTx) ?? new Map();
        uncommittedSubscriptionWrites.set(
            tx.memoryTx,
            writes.set(row.tenantId, { ...writes.get(row.tenantId), ...columns }),
        );
    }

    /** The bookings as `tx` sees them; without one, the committed rows themselves. */
    function bookingsSeenOn(tx) {
        if (!tx) return state.subscriptionBundles;
        const writes = uncommittedBookingWrites.get(tx.memoryTx) ?? new Map();
        return [...state.subscriptionBundles, ...(uncommittedBookings.get(tx.memoryTx) ?? [])].map(
            (row) => (writes.has(row.id) ? { ...row, ...writes.get(row.id) } : row),
        );
    }

    /** Writes `columns` of the booking `row`, on `tx` where one is given. */
    function writeBooking(row, columns, tx) {
        if (!tx) {
            Object.assign(row, columns);
            return toSubscriptionBundleRecord(row);
        }
        const writes = uncommittedBookingWrites.get(tx.memoryTx) ?? new Map();
        uncommittedBookingWrites.set(
            tx.memoryTx,
            writes.set(row.id, { ...writes.get(row.id), ...columns }),
        );
        return toSubscriptionBundleRecord({ ...row, ...columns });
    }

    /**
     * Opens the period of `input` for the booking `id`, where it is the
     * subscription's, stands in the period `inThePeriod` asks for and its
     * cancellation stands as it was read; null where not.
     */
    function openPeriodOf(id, input, inThePeriod, tx) {
        const row = bookingsSeenOn(tx).find((candidate) => candidate.id === id);
        if (
            row?.subscriptionId !== input.subscriptionId ||
            !inThePeriod(row) ||
            !cancellationStandsAsRead(row, input.whileCancellation)
        ) {
            return null;
        }
        return writeBooking(
            row,
            { currentPeriodStart: input.periodStart, currentPeriodEnd: input.periodEnd },
            tx,
        );
    }

    // What the triggers of `1.0-a-subscriber-is-joined.postgres.sql` do in a
    // database: a row for a subscriber joined into another is refused, and so
    // is a change of one. The first is called before every row this harness
    // writes into a table that names a subscriber, the second before every
    // change of a subscriber's row — which is what makes its
    // `protectionProblem` answer nothing.
    const joinedAlready = (subscriberId) =>
        state.subscriberJoins.some((join) => join.fromSubscriberId === subscriberId);
    const refuseARowForAJoinedSubscriber = (table, subscriberId) => {
        if (!joinedAlready(subscriberId)) return;
        throw new Error(
            `Subscriber ${subscriberId} was joined into another subscriber and takes nothing ` +
                `more: INSERT on ${table} is refused, and belongs to the subscriber it was joined into.`,
        );
    };
    const refuseAChangeOfAJoinedSubscriber = (subscriberId) => {
        if (!joinedAlready(subscriberId)) return;
        throw new Error(
            `Subscriber ${subscriberId} was joined into another subscriber and takes no change: ` +
                'UPDATE on subscribers is refused, and belongs to the subscriber it was joined into.',
        );
    };

    /** A subscription row as `SubscriptionRepository` answers it. */
    function recordOf(row) {
        const pv = state.planVersions.find((v) => v.id === row.planVersionId);
        return {
            id: row.id,
            tenantId: row.tenantId,
            plan: row.plan,
            status: row.status,
            canceledAt: row.canceledAt ?? null,
            canceledEffectiveAt: row.canceledEffectiveAt ?? null,
            billingWindow: {
                billingCycle: row.billingCycle,
                currentPeriodStart: row.currentPeriodStart ?? null,
                currentPeriodEnd: row.currentPeriodEnd ?? null,
            },
            pendingPlan: row.pendingPlan ?? null,
            pendingBillingCycle: row.pendingBillingCycle ?? null,
            pendingEffectiveAt: row.pendingEffectiveAt ?? null,
            pendingChangeVersionId: row.pendingChangeVersionId ?? null,
            trialEndsAt: row.trialEndsAt ?? null,
            minimumTermUntil: row.minimumTermUntil ?? null,
            customLimits: readCustomLimits(row.customLimits).limits,
            planVersionId: row.planVersionId,
            planVersion: { planId: pv.planId, quotas: pv.quotas, features: pv.features },
        };
    }

    const subscriptionRepository = {
        async findByTenantId(tenantId) {
            const row = state.subscriptions.find((s) => s.tenantId === tenantId) ?? null;
            return row ? recordOf(row) : null;
        },
        async findByTenantIdLocked(tenantId, tx) {
            const row = subscriptionSeenOn(tenantId, tx);
            return row ? recordOf(row) : null;
        },
        async countByPlanVersionId(planVersionId) {
            return state.subscriptions.filter(
                (s) =>
                    s.planVersionId === planVersionId || s.pendingChangeVersionId === planVersionId,
            ).length;
        },
    };

    const planVersionRepository = {
        async findActive(planId, asOf = new Date()) {
            // The latest start first, a version without one last, then the
            // highest number — the order the adapters ask the database for.
            const startOf = (v) => (v.validFrom ? new Date(v.validFrom).getTime() : -Infinity);
            const onSale = state.planVersions
                .filter((v) => v.planId === planId && v.publishedAt && isVersionActiveAt(v, asOf))
                .sort((a, b) => startOf(b) - startOf(a) || b.version - a.version)[0];
            return onSale
                ? { planId: onSale.planId, quotas: onSale.quotas, features: onSale.features }
                : null;
        },
    };

    /** The version a write that starts a subscription binds, refusing one that names none or another plan's. */
    function versionNamed(what, input) {
        if (input.planVersionId === null) {
            throw new Error(`${what} names no plan version, and this write binds one.`);
        }
        const version = state.planVersions.find(
            (candidate) => candidate.id === input.planVersionId,
        );
        if (version?.planId !== input.planId) {
            throw new Error(
                `${what} names plan version ${input.planVersionId}, ` +
                    `which is not one of ${input.planId}.`,
            );
        }
        return version;
    }

    const tenantSubscriptionWrite = {
        async changePlanImmediate(tenantId, input, tx) {
            const row = subscriptionSeenOn(tenantId, tx);
            if (!row) throw subscriptionGone(tenantId);
            const unclaimed = { plan: row.plan, billingCycle: row.billingCycle, claimed: false };
            // The binding the caller decided from, where it named one.
            if (
                input.expectedPlanVersionId !== undefined &&
                (row.planVersionId ?? null) !== input.expectedPlanVersionId
            ) {
                return unclaimed;
            }
            // A change of rhythm keeps the version the subscriber agreed to.
            const keepsVersion =
                input.keepsBoundVersion &&
                row.plan === input.planId &&
                (row.planVersionId ?? null) !== null;
            // A change that names the version it was quoted at is bound to it,
            // while that version still takes bookings on the day it lands — or,
            // where the write puts a binding back, whatever its sale.
            const asOf = input.periodsCountFrom ?? new Date();
            const quotedRow = state.planVersions.find(
                (version) => version.id === input.quotedPlanVersionId,
            );
            const takesBookings = quotedRow && takesBookingsAt(quotedRow, asOf);
            const quoted =
                quotedRow &&
                quotedRow.planId === input.planId &&
                (input.restoresQuotedVersion || takesBookings)
                    ? { id: quotedRow.id }
                    : null;
            if (!keepsVersion && input.quotedVersionOnly && !quoted) return unclaimed;
            // A version of the plan kept, named but no longer bookable, keeps
            // the version bound rather than one nobody was offered.
            const namedVersionGone =
                !quoted &&
                (input.quotedPlanVersionId ?? null) !== null &&
                row.plan === input.planId &&
                (row.planVersionId ?? null) !== null;
            const target =
                keepsVersion || namedVersionGone
                    ? { id: row.planVersionId }
                    : (quoted ??
                      state.planVersions
                          .filter(
                              (version) =>
                                  version.planId === input.planId &&
                                  version.publishedAt &&
                                  !version.supersededAt,
                          )
                          .sort((a, b) => b.version - a.version)[0]);
            if (!target) throw noActivePlanVersion(input.planId, asOf);
            // The contract's own claim: the write takes the row only while the
            // cancellation is what the caller read. This reference store keeps
            // the field as `null` unless something set it, which is what the
            // real column does.
            if ((row.canceledAt ?? null) !== (input.expectedCanceledAt ?? null)) {
                return { plan: row.plan, billingCycle: row.billingCycle, claimed: false };
            }
            const columns = {
                ...scheduledChangeAfterWrite(
                    {
                        plan: row.plan,
                        pendingPlan: row.pendingPlan ?? null,
                        pendingBillingCycle: row.pendingBillingCycle ?? null,
                        pendingEffectiveAt: row.pendingEffectiveAt ?? null,
                        pendingChangeVersionId: row.pendingChangeVersionId ?? null,
                        pendingTermsVersion: row.pendingTermsVersion ?? null,
                        pendingCancellationNoticeDays: row.pendingCancellationNoticeDays ?? null,
                        pendingAgreedAt: row.pendingAgreedAt ?? null,
                    },
                    input,
                ),
                plan: input.planId,
                billingCycle: input.cycle,
                planVersionId: target.id,
            };
            if (input.nextStatus) columns.status = input.nextStatus;
            if (input.minimumTermUntil) columns.minimumTermUntil = input.minimumTermUntil;
            Object.assign(
                columns,
                columnsOfPeriodOpened(
                    input.periodStart,
                    input.periodEnd,
                    input.timeZone,
                    input.periodsCountFrom,
                ),
            );
            writeSubscription(row, columns, tx);
            return { plan: input.planId, billingCycle: input.cycle, claimed: true };
        },
        async applyOnboardingSelection(tenantId, input, redeemPromo, callersTx) {
            const selectOn = async (tx) => {
                const changed = await tenantSubscriptionWrite.changePlanImmediate(
                    tenantId,
                    {
                        ...input,
                        periodsCountFrom: input.periodStart,
                        trialEndsAt: null,
                        minimumTermUntil: null,
                        keepsBoundVersion: false,
                        quotedPlanVersionId: null,
                    },
                    tx,
                );
                const { id } = subscriptionSeenOn(tenantId, tx);
                const promoRedemption =
                    changed.claimed && redeemPromo ? await redeemPromo(tx, id) : null;
                return { ...changed, subscriptionId: id, promoRedemption };
            };
            return callersTx ? selectOn(callersTx) : transactionRunner.run(selectOn);
        },
        async schedulePlanChange(tenantId, input, tx) {
            const row = subscriptionSeenOn(tenantId, tx);
            if (!row) throw subscriptionGone(tenantId);
            // The cancellation, and where the caller named them, the binding
            // and the change already scheduled.
            const holds =
                (row.canceledAt ?? null) === (input.expectedCanceledAt ?? null) &&
                (input.expectedPlanVersionId === undefined ||
                    (row.planVersionId ?? null) === input.expectedPlanVersionId) &&
                (input.expectedPendingPlan === undefined ||
                    (row.pendingPlan ?? null) === input.expectedPendingPlan);
            if (!holds) return { claimed: false };
            writeSubscription(
                row,
                {
                    pendingPlan: input.pendingPlan,
                    pendingBillingCycle: input.pendingBillingCycle,
                    pendingEffectiveAt: input.pendingEffectiveAt,
                    pendingChangeVersionId: input.pendingChangeVersionId,
                    ...pendingAgreementColumns(input.pendingAgreement),
                },
                tx,
            );
            return { claimed: true };
        },
        // A conditional claim, as the adapters make it: written only while
        // both cancellation fields are empty, and the loser reads back what
        // the winner wrote.
        async cancelSubscription(tenantId, input, tx) {
            const row = subscriptionSeenOn(tenantId, tx);
            if (!row) throw subscriptionGone(tenantId);
            const free =
                (row.canceledAt ?? null) === null && (row.canceledEffectiveAt ?? null) === null;
            if (free) {
                const claimed = {
                    canceledAt: input.canceledAt,
                    canceledEffectiveAt: input.effectiveAt,
                };
                if (input.minimumTermUntil) claimed.minimumTermUntil = input.minimumTermUntil;
                if (input.terminateNow) claimed.status = 'CANCELED';
                writeSubscription(row, claimed, tx);
            }
            const current = subscriptionSeenOn(tenantId, tx);
            return {
                canceledAt: current.canceledAt ?? null,
                canceledEffectiveAt: current.canceledEffectiveAt ?? null,
                status: current.status,
                alreadyCanceled: !free,
            };
        },
        // The same conditional claim, on the trial the caller read.
        async endTrial(tenantId, input) {
            const row = state.subscriptions.find((s) => s.tenantId === tenantId);
            if (!row) throw subscriptionGone(tenantId);
            const ended =
                row.status === 'TRIAL' &&
                row.trialEndsAt instanceof Date &&
                row.trialEndsAt.getTime() === input.trialEndsAt.getTime() &&
                (row.canceledAt ?? null) === null &&
                (row.canceledEffectiveAt ?? null) === null;
            if (ended) {
                row.canceledAt = input.at;
                row.canceledEffectiveAt = input.trialEndsAt;
                row.status = 'CANCELED';
            }
            return {
                ended,
                canceledAt: row.canceledAt ?? null,
                canceledEffectiveAt: row.canceledEffectiveAt ?? null,
                status: row.status,
            };
        },
        // The same claim, on the version the trial is bound to as well.
        async convertTrial(tenantId, input, tx) {
            versionNamed(`The conversion of the trial of tenant ${tenantId}`, input);
            const row = subscriptionSeenOn(tenantId, tx);
            const converted =
                row?.status === 'TRIAL' &&
                row.trialEndsAt?.getTime() === input.trialEndsAt.getTime() &&
                (row.canceledAt ?? null) === null &&
                (row.canceledEffectiveAt ?? null) === null &&
                row.planVersionId === input.expectedPlanVersionId;
            if (converted) {
                writeSubscription(
                    row,
                    {
                        plan: input.planId,
                        billingCycle: input.cycle,
                        status: 'ACTIVE',
                        planVersionId: input.planVersionId,
                        ...columnsOfPeriodOpened(
                            input.periodStart,
                            input.periodEnd,
                            input.timeZone,
                        ),
                        ...NO_SCHEDULED_CHANGE,
                    },
                    tx,
                );
            }
            return { converted };
        },
        async startAgain(tenantId, input) {
            const version = versionNamed(`A return for tenant ${tenantId}`, input);
            if (input.quotedVersionOnly && !takesBookingsAt(version, input.periodStart)) {
                return { claimed: false, endedSpecialTerms: [] };
            }
            const row = state.subscriptions.find((s) => s.tenantId === tenantId);
            const stored = row?.canceledEffectiveAt ?? null;
            if (
                stored === null ||
                stored.getTime() !== input.expectedCanceledEffectiveAt.getTime()
            ) {
                return { claimed: false, endedSpecialTerms: [] };
            }
            const endedSpecialTerms = specialTermsOf({
                isPilot: row.isPilot ?? false,
                customLimits: row.customLimits ?? null,
                customMonthlyNet: row.customMonthlyNet ?? null,
            });
            Object.assign(row, {
                plan: input.planId,
                billingCycle: input.cycle,
                status: 'ACTIVE',
                planVersionId: input.planVersionId,
                ...columnsOfPeriodOpened(input.periodStart, input.periodEnd, input.timeZone),
                canceledAt: null,
                canceledEffectiveAt: null,
                ...NO_SCHEDULED_CHANGE,
                isPilot: false,
                customLimits: null,
                customMonthlyNet: null,
            });
            return { claimed: true, endedSpecialTerms };
        },
        async endNow(tenantId, input) {
            const row = state.subscriptions.find((s) => s.tenantId === tenantId);
            if (!row) throw subscriptionGone(tenantId);
            const stored = row.canceledEffectiveAt ?? null;
            const ended =
                stored !== null && stored.getTime() === input.expectedCanceledEffectiveAt.getTime();
            if (ended) {
                row.canceledAt = input.at;
                row.canceledEffectiveAt = input.at;
                row.status = 'CANCELED';
            }
            return {
                ended,
                canceledAt: row.canceledAt ?? null,
                canceledEffectiveAt: row.canceledEffectiveAt ?? null,
                status: row.status,
            };
        },
    };

    const promoCode = (id) => state.promoCodes.find((c) => c.id === id);
    /** A slot is free while redemptions and holds together stay below the limit. */
    const hasFreeSlot = (row) =>
        row.maxRedemptions === null || row.redemptionsCount + row.heldCount < row.maxRedemptions;

    // A `numeric(p,2)` column: the decimal written, rounded half away from
    // zero. Shifting by `e2` parses a decimal string, so it is exact where
    // multiplying the double by 100 is not.
    const toCents = (value) =>
        value == null ? value : (Math.round(Number(`${value}e2`)) / 100).toFixed(2);
    const promoCodeRepository = {
        async findMany(filter) {
            const search = filter.search?.toUpperCase();
            return state.promoCodes
                .filter((code) => !code.deletedAt && (!search || code.code.includes(search)))
                .map((code) => ({ ...code }));
        },
        async create(data) {
            // A name is taken for good, by a deleted code too — the unique index
            // the real tables carry.
            if (state.promoCodes.some((candidate) => candidate.code === data.code)) {
                throw promoCodeTaken(data.code);
            }
            const row = {
                id: nextId('promo'),
                code: data.code,
                valueType: data.valueType,
                value: toCents(data.value),
                durationType: data.durationType,
                durationValue: data.durationValue ?? null,
                validFrom: data.validFrom ?? null,
                validUntil: data.validUntil ?? null,
                maxRedemptions: data.maxRedemptions ?? null,
                redemptionsCount: 0,
                heldCount: 0,
                appliesToPlans: data.appliesToPlans ?? [],
                appliesToBilling: data.appliesToBilling ?? null,
                firstTimeCustomersOnly: data.firstTimeCustomersOnly ?? true,
                minimumPlanAmountGross: toCents(data.minimumPlanAmountGross) ?? null,
                allowZeroInvoice: data.allowZeroInvoice ?? false,
                status: 'ACTIVE',
                description: data.description ?? null,
                campaignTag: data.campaignTag ?? null,
                revenueDeductionAccount: data.revenueDeductionAccount ?? null,
                createdById: data.createdById,
                deletedAt: null,
            };
            state.promoCodes.push(row);
            return { ...row };
        },
        async findById(id) {
            const row = promoCode(id);
            return row ? { ...row } : null;
        },
        async findByCode(code) {
            // Deleted codes included, as both real adapters answer it.
            const row = state.promoCodes.find((candidate) => candidate.code === code);
            return row ? { ...row } : null;
        },
        async expireDueCodes(now) {
            let expired = 0;
            for (const row of state.promoCodes) {
                if (row.deletedAt || !['ACTIVE', 'PAUSED'].includes(row.status)) continue;
                if (!row.validUntil || row.validUntil >= now) continue;
                row.status = 'EXPIRED';
                expired += 1;
            }
            return expired;
        },
        async update(id, data) {
            const row = promoCode(id);
            if (!row || row.deletedAt) return null;
            const amounts = {};
            if ('value' in data) amounts.value = toCents(data.value);
            if ('minimumPlanAmountGross' in data) {
                amounts.minimumPlanAmountGross = toCents(data.minimumPlanAmountGross);
            }
            Object.assign(row, data, amounts);
            return { ...row };
        },
        async softDelete(id) {
            const row = promoCode(id);
            if (!row || row.deletedAt) return false;
            row.deletedAt = FIXED_NOW;
            return true;
        },
        async claimSlot(id) {
            const row = promoCode(id);
            if (!row || row.status !== 'ACTIVE' || row.deletedAt || !hasFreeSlot(row)) {
                return false;
            }
            row.redemptionsCount += 1;
            return true;
        },
        async markExhaustedIfFull(id) {
            const row = state.promoCodes.find((c) => c.id === id);
            if (
                row &&
                row.status === 'ACTIVE' &&
                row.maxRedemptions !== null &&
                row.redemptionsCount >= row.maxRedemptions
            ) {
                row.status = 'EXHAUSTED';
            }
        },
        async releaseSlot(id) {
            const row = state.promoCodes.find((c) => c.id === id);
            if (!row) return;
            row.redemptionsCount = Math.max(row.redemptionsCount - 1, 0);
            if (row.status === 'EXHAUSTED') row.status = 'ACTIVE';
        },
    };

    /**
     * The reference implementation of the slots a code keeps for checkouts.
     * A hold ends by leaving the list, and its slot moves with it — back to
     * the code, or to its redemptions — so it is counted exactly while listed.
     */
    const endHold = (hold, { redeemed }) => {
        state.promoCodeHolds = state.promoCodeHolds.filter((h) => h !== hold);
        const row = promoCode(hold.promoCodeId);
        row.heldCount = Math.max(row.heldCount - 1, 0);
        if (redeemed) row.redemptionsCount += 1;
    };
    const holdView = ({ id, promoCodeId, checkoutOfferId, expiresAt, createdAt }) => ({
        id,
        promoCodeId,
        checkoutOfferId,
        expiresAt,
        createdAt,
    });
    const heldBy = (checkoutOfferId) =>
        state.promoCodeHolds.find((h) => h.checkoutOfferId === checkoutOfferId);
    const promoCodeHoldRepository = {
        async findByCheckoutOffer(checkoutOfferId) {
            const hold = heldBy(checkoutOfferId);
            return hold ? holdView(hold) : null;
        },
        async take({ promoCodeId, checkoutOfferId, expiresAt }) {
            const row = promoCode(promoCodeId);
            if (!row) return { outcome: 'no-slot' };
            if (heldBy(checkoutOfferId)) return { outcome: 'offer-holds-one' };
            if (row.status !== 'ACTIVE' || row.deletedAt || !hasFreeSlot(row)) {
                return { outcome: 'no-slot' };
            }
            row.heldCount += 1;
            const hold = {
                id: nextId('hold'),
                promoCodeId,
                checkoutOfferId,
                expiresAt,
                createdAt: FIXED_NOW,
                handedOverTx: null,
            };
            state.promoCodeHolds.push(hold);
            return { outcome: 'taken', hold: holdView(hold) };
        },
        async extend(checkoutOfferId, promoCodeId, expiresAt) {
            const hold = heldBy(checkoutOfferId);
            if (!hold || hold.promoCodeId !== promoCodeId) return false;
            if (expiresAt > hold.expiresAt) hold.expiresAt = expiresAt;
            return true;
        },
        async release(checkoutOfferId) {
            const hold = heldBy(checkoutOfferId);
            if (!hold) return false;
            endHold(hold, { redeemed: false });
            return true;
        },
        async releaseIfUnmoved(checkoutOfferId, expiresAt) {
            const hold = heldBy(checkoutOfferId);
            if (!hold || hold.expiresAt.getTime() !== expiresAt.getTime()) return false;
            endHold(hold, { redeemed: false });
            return true;
        },
        async handOver(checkoutOfferId, now, tx) {
            const hold = heldBy(checkoutOfferId);
            if (!hold || hold.expiresAt <= now) return false;
            hold.handedOverTx = tx.memoryTx;
            return true;
        },
        async convertHandedOver(promoCodeId, tx) {
            const hold = state.promoCodeHolds.find(
                (h) => h.promoCodeId === promoCodeId && h.handedOverTx === tx.memoryTx,
            );
            if (!hold) return false;
            endHold(hold, { redeemed: true });
            return true;
        },
        async expireDue(now, promoCodeId, tx) {
            const due = state.promoCodeHolds.filter(
                (h) =>
                    h.expiresAt <= now &&
                    (tx === undefined || h.handedOverTx !== tx.memoryTx) &&
                    (promoCodeId === undefined || h.promoCodeId === promoCodeId),
            );
            for (const hold of due) endHold(hold, { redeemed: false });
            return due.length;
        },
    };

    const promoCodeRedemptionRepository = {
        async findBySubscription(subscriptionId) {
            return state.redemptions.find((r) => r.subscriptionId === subscriptionId) ?? null;
        },
        async create(data) {
            if (state.redemptions.some((r) => r.subscriptionId === data.subscriptionId)) {
                throw new Error('unique violation: one redemption per subscription');
            }
            const row = {
                id: nextId('red'),
                status: 'ACTIVE',
                redeemedAt: new Date(),
                reversedAt: null,
                ...data,
            };
            state.redemptions.push(row);
            return row;
        },
        // A claim: only a redemption not reversed yet is reversed, so one of
        // two reversals wins.
        async setReversed(id) {
            const row = state.redemptions.find((r) => r.id === id);
            if (!row || row.status === 'REVERSED') return null;
            row.status = 'REVERSED';
            row.reversedAt = new Date();
            return { ...row };
        },
    };

    const audit = {
        async write(input) {
            state.audits.push({
                id: nextId('audit'),
                tenantId: input.tenantId ?? null,
                userId: input.actor.userId,
                userEmail: input.actor.email,
                entity: input.entity,
                entityId: input.entityId,
                action: input.action,
                changes: input.changes ?? null,
                actorTag: `${input.actor.source}:${input.actor.email}:${input.actor.context}`,
                ipAddress: null,
                userAgent: null,
                createdAt: new Date().toISOString(),
            });
        },
    };

    const auditQuery = {
        async list(filter) {
            return state.audits.filter((entry) => {
                if (filter.tenantId && entry.tenantId !== filter.tenantId) return false;
                if (filter.entityId && entry.entityId !== filter.entityId) return false;
                if (filter.action && entry.action !== filter.action) return false;
                if (filter.actorTag && !actorTagMatches(entry.actorTag, filter.actorTag)) {
                    return false;
                }
                return true;
            });
        },
    };

    const mfa = {
        async getSecret(userId) {
            return state.mfa.get(userId) ?? null;
        },
        async setSecret(userId, secret) {
            if (secret === null) state.mfa.delete(userId);
            else state.mfa.set(userId, secret);
        },
        async isEnabled(userId) {
            return state.mfa.has(userId);
        },
    };

    // The booking junction. Dumb persistence on purpose: what a booking may
    // commit to is decided above it, and an adapter that decided any of it
    // would stop being interchangeable with the ones that do not.
    const subscriptionBundleRepository = {
        async add(data, tx) {
            const row = {
                id: nextId('sb'),
                subscriptionId: data.subscriptionId,
                bundleVersionId: data.bundleVersionId,
                startedAt: data.startedAt,
                minimumTermEndsAt: data.minimumTermEndsAt ?? null,
                billingCycle: data.billingCycle ?? null,
                currentPeriodStart: data.currentPeriodStart ?? null,
                currentPeriodEnd: data.currentPeriodEnd ?? null,
                pendingBundleVersionId: null,
                pendingVersionEffectiveAt: null,
                ...pendingAgreementColumns(null),
                ...bookingAgreementColumns(data.agreement ?? null),
                canceledAt: null,
                canceledEffectiveAt: null,
            };
            if (tx) {
                const written = uncommittedBookings.get(tx.memoryTx) ?? [];
                uncommittedBookings.set(tx.memoryTx, [...written, row]);
            } else {
                state.subscriptionBundles.push(row);
            }
            return toSubscriptionBundleRecord(row);
        },
        async listBySubscription(subscriptionId, tx) {
            return bookingsSeenOn(tx)
                .filter((row) => row.subscriptionId === subscriptionId)
                .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
                .map(toSubscriptionBundleRecord);
        },
        async findById(id, tx) {
            const row = bookingsSeenOn(tx).find((candidate) => candidate.id === id);
            return row ? toSubscriptionBundleRecord(row) : null;
        },
        async listOfVersion(bundleVersionId) {
            return state.subscriptionBundles
                .filter((row) => row.bundleVersionId === bundleVersionId)
                .sort(
                    (a, b) =>
                        b.startedAt.getTime() - a.startedAt.getTime() || (a.id < b.id ? -1 : 1),
                )
                .map(toSubscriptionBundleRecord);
        },
        async listActiveBySubscription(subscriptionId, now = new Date(), tx) {
            return bookingsSeenOn(tx)
                .filter(
                    (row) =>
                        row.subscriptionId === subscriptionId &&
                        (row.canceledAt === null || row.canceledEffectiveAt > now),
                )
                .map(toSubscriptionBundleRecord);
        },
        async cancel(id, { canceledAt, canceledEffectiveAt, whileOn, whilePeriod }, tx) {
            // Refuses an already-cancelled booking, as the port says and both
            // real adapters do. A reference implementation that is lenient
            // where they are strict is not a reference.
            const row = bookingsSeenOn(tx).find((candidate) => candidate.id === id);
            if (!row) throw subscriptionBundleGone(id);
            if (row.canceledAt !== null) throw subscriptionBundleAlreadyCancelled(id);
            if (
                (whileOn && !bookingIsStillOn(row, whileOn)) ||
                (whilePeriod && !bookingIsStillInPeriod(row, whilePeriod))
            )
                throw subscriptionBundleMovedMeanwhile(id);
            return writeBooking(row, { canceledAt, canceledEffectiveAt }, tx);
        },
        async endNow(id, { at, expectedCanceledEffectiveAt, whileOn }, tx) {
            const row = bookingsSeenOn(tx).find((candidate) => candidate.id === id);
            if (
                !row ||
                row.canceledEffectiveAt === null ||
                row.canceledEffectiveAt.getTime() !== expectedCanceledEffectiveAt.getTime() ||
                (whileOn && !bookingIsStillOn(row, whileOn))
            ) {
                return null;
            }
            return writeBooking(row, { canceledAt: at, canceledEffectiveAt: at }, tx);
        },
        async restoreCancellation(id, { endedAt, canceledAt, canceledEffectiveAt }) {
            const row = state.subscriptionBundles.find((candidate) => candidate.id === id);
            if (
                row?.canceledAt?.getTime() !== endedAt.getTime() ||
                row.canceledEffectiveAt?.getTime() !== endedAt.getTime()
            ) {
                return null;
            }
            row.canceledAt = canceledAt;
            row.canceledEffectiveAt = canceledEffectiveAt;
            return toSubscriptionBundleRecord(row);
        },
        async openFirstPeriod(id, input, tx) {
            return openPeriodOf(
                id,
                input,
                (row) => row.currentPeriodStart === null && row.currentPeriodEnd === null,
                tx,
            );
        },
        async openNextPeriod(id, input, tx) {
            const expected = input.expectedPeriodEnd.getTime();
            return openPeriodOf(
                id,
                input,
                (row) => row.currentPeriodEnd?.getTime() === expected,
                tx,
            );
        },
        async moveToVersion(id, from, to, { whileCancellation } = {}, tx) {
            const row = bookingsSeenOn(tx).find((candidate) => candidate.id === id);
            if (
                !row ||
                row.bundleVersionId !== from ||
                (whileCancellation && !cancellationStandsAsRead(row, whileCancellation))
            ) {
                return null;
            }
            return writeBooking(row, { bundleVersionId: to }, tx);
        },
        async scheduleVersion(id, { from, to, effectiveAt, agreement, whileCancellation }, tx) {
            const row = bookingsSeenOn(tx).find((candidate) => candidate.id === id);
            if (
                !row ||
                row.bundleVersionId !== from ||
                row.pendingBundleVersionId !== null ||
                (whileCancellation && !cancellationStandsAsRead(row, whileCancellation))
            ) {
                return null;
            }
            return writeBooking(
                row,
                {
                    pendingBundleVersionId: to,
                    pendingVersionEffectiveAt: effectiveAt,
                    ...pendingAgreementColumns(agreement),
                },
                tx,
            );
        },
        async unscheduleVersion(id, to, tx) {
            const row = bookingsSeenOn(tx).find((candidate) => candidate.id === id);
            if (!row || row.pendingBundleVersionId !== to) return null;
            return writeBooking(
                row,
                {
                    pendingBundleVersionId: null,
                    pendingVersionEffectiveAt: null,
                    ...pendingAgreementColumns(null),
                },
                tx,
            );
        },
        async listScheduledVersionsDue(asOf) {
            return state.subscriptionBundles
                .filter(
                    (row) =>
                        row.pendingVersionEffectiveAt !== null &&
                        row.pendingVersionEffectiveAt <= asOf,
                )
                .sort(
                    (a, b) =>
                        a.pendingVersionEffectiveAt.getTime() -
                            b.pendingVersionEffectiveAt.getTime() || (a.id < b.id ? -1 : 1),
                )
                .map(toSubscriptionBundleRecord);
        },
        async reactivate(id) {
            const row = state.subscriptionBundles.find((candidate) => candidate.id === id);
            if (!row) throw new Error(`SubscriptionBundle '${id}' not found`);
            row.canceledAt = null;
            row.canceledEffectiveAt = null;
            return toSubscriptionBundleRecord(row);
        },
        async countActiveByBundleVersionId(bundleVersionId, now = new Date()) {
            return state.subscriptionBundles.filter(
                (row) =>
                    row.bundleVersionId === bundleVersionId &&
                    (row.canceledAt === null || row.canceledEffectiveAt > now),
            ).length;
        },
    };

    // The catalogue behind the bookings. Enough of it for the scenarios that
    // exercise discarding and publishing; `findActiveBundleVersion` is
    // deliberately absent, so the validity-window scenario still gates off by
    // capability rather than being answered by an implementation that does not
    // maintain windows.
    // The same statuses the adapters look a live contract up under. Imported
    // rather than restated: a status added to the list must reach this
    // reference too, or the self-test stops describing what the adapters do.
    const ACTIVE_CONTRACT_STATUSES = [...ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES];
    const inWindow = (row, asOf) =>
        row.effectiveFrom <= asOf && (row.effectiveUntil === null || row.effectiveUntil > asOf);
    const runsFrom = (row, at) =>
        ACTIVE_CONTRACT_STATUSES.includes(row.status) &&
        (row.effectiveUntil === null || row.effectiveUntil > at);
    const byNewestFirst = (a, b) => b.effectiveFrom - a.effectiveFrom || b.createdAt - a.createdAt;
    const withLines = (row) => ({
        ...row,
        lineItems: state.contractLines
            .filter((line) => line.contractId === row.id)
            .map((line) => ({ ...line })),
    });

    /** The contracts as `tx` sees them: those committed, and those written on `tx`. */
    const contractsSeenOn = (tx) =>
        state.contracts.filter((row) => {
            const writtenOn = uncommittedContracts.get(row.id);
            return writtenOn === undefined || writtenOn === tx?.memoryTx;
        });

    // Contracts, append-only. There is no `update` here on purpose: the port
    // has none, and an implementation that quietly offered one would let a
    // scenario pass against a shape no real adapter can produce.
    const subscriptionContractRepository = {
        async create(data, tx) {
            const contractId = nextId('contract');
            if (tx) uncommittedContracts.set(contractId, tx.memoryTx);
            refuseARowForAJoinedSubscriber('subscription_contracts', data.parties.subscriberId);
            state.contracts.push({
                id: contractId,
                tenantId: data.tenantId,
                subscriberId: data.parties.subscriberId,
                subscriber: structuredClone(data.parties.subscriber),
                issuer: structuredClone(data.parties.issuer),
                partiesMigrated: data.partiesMigrated ?? false,
                taxTreatment: structuredClone(data.taxTreatment ?? null),
                cancellationNoticeDays: data.cancellationNoticeDays,
                termsVersion: data.termsVersion,
                agreedAt: data.agreedAt,
                status: data.status ?? 'active',
                effectiveFrom: data.effectiveFrom,
                effectiveUntil: data.effectiveUntil ?? null,
                originalOfferId: data.originalOfferId ?? null,
                originalPlanVersionId: data.originalPlanVersionId ?? null,
                originalBundleVersionIds: data.originalBundleVersionIds ?? [],
                entitlementSnapshot: data.entitlementSnapshot ?? null,
                priceSnapshot: data.priceSnapshot,
                promotionSnapshots: data.promotionSnapshots ?? [],
                promoCodeSnapshots: data.promoCodeSnapshots ?? [],
                termsSnapshot: data.termsSnapshot ?? null,
                createdAt: FIXED_NOW,
                updatedAt: FIXED_NOW,
            });
            for (const item of data.lineItems) {
                state.contractLines.push({
                    ...item,
                    id: nextId('line'),
                    contractId,
                    createdAt: FIXED_NOW,
                });
            }
            return subscriptionContractRepository.findById(contractId, tx);
        },
        async findById(contractId, tx) {
            const row = contractsSeenOn(tx).find((candidate) => candidate.id === contractId);
            return row ? withLines(row) : null;
        },
        async findByOriginalOfferId(offerId, tx) {
            const row = contractsSeenOn(tx).find(
                (candidate) => candidate.originalOfferId === offerId,
            );
            return row ? withLines(row) : null;
        },
        async findActiveByTenantId(tenantId, asOf = FIXED_NOW, tx) {
            const live = contractsSeenOn(tx)
                .filter(
                    (row) =>
                        row.tenantId === tenantId &&
                        ACTIVE_CONTRACT_STATUSES.includes(row.status) &&
                        inWindow(row, asOf),
                )
                .sort(byNewestFirst);
            return live[0] ? withLines(live[0]) : null;
        },
        async list(filter, tx) {
            return contractsSeenOn(tx)
                .filter(
                    (row) =>
                        (!filter.tenantId || row.tenantId === filter.tenantId) &&
                        (!filter.tenantIds || filter.tenantIds.includes(row.tenantId)) &&
                        (!filter.subscriberId || row.subscriberId === filter.subscriberId) &&
                        (!filter.status || row.status === filter.status) &&
                        (!filter.asOf || inWindow(row, filter.asOf)) &&
                        (!filter.runningFrom || runsFrom(row, filter.runningFrom)),
                )
                .sort(byNewestFirst)
                .map(withLines);
        },
        async listRegister({ window, limit, after }) {
            const latestFirst = (a, b) =>
                b.effectiveFrom - a.effectiveFrom ||
                b.createdAt - a.createdAt ||
                (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
            const ordered = contractsSeenOn()
                .filter((row) => contractInsideWindow(row, window))
                .sort(latestFirst);
            const cursor = state.contracts.find((row) => row.id === after);
            const rest = cursor ? ordered.filter((row) => latestFirst(row, cursor) > 0) : ordered;
            return { contracts: rest.slice(0, limit).map(withLines), hasMore: rest.length > limit };
        },
        async listRunningIssuers(limit, asOf = FIXED_NOW) {
            const running = contractsSeenOn()
                .filter((row) => runsFrom(row, asOf))
                .sort(
                    (a, b) =>
                        a.effectiveFrom - b.effectiveFrom ||
                        a.createdAt - b.createdAt ||
                        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
                );
            return {
                total: running.length,
                contracts: running.slice(0, limit).map((row) => ({
                    id: row.id,
                    tenantId: row.tenantId,
                    issuerLegalName: row.issuer?.legalName ?? null,
                    effectiveFrom: row.effectiveFrom,
                })),
            };
        },
        async terminate(contractId, data) {
            const row = contractsSeenOn().find(
                (candidate) => candidate.id === contractId && candidate.tenantId === data.tenantId,
            );
            if (!row) throw subscriptionContractGone(contractId);
            if (!ACTIVE_CONTRACT_STATUSES.includes(row.status)) {
                throw subscriptionContractClosed(contractId, row.status);
            }
            row.effectiveUntil = data.effectiveUntil;
            if (data.status !== null) row.status = data.status;
            row.updatedAt = FIXED_NOW;
            return withLines(row);
        },
        async supersede(contractId, data, tx) {
            const row = contractsSeenOn(tx).find(
                (candidate) => candidate.id === contractId && candidate.tenantId === data.tenantId,
            );
            // The condition the adapters put on their update: in force under
            // an active status, and ending when the caller read it.
            const endedAsRead =
                (row?.effectiveUntil?.getTime() ?? null) ===
                (data.readEffectiveUntil?.getTime() ?? null);
            if (!row || !ACTIVE_CONTRACT_STATUSES.includes(row.status) || !endedAsRead) {
                return null;
            }
            row.effectiveUntil = data.at;
            row.status = 'superseded';
            row.updatedAt = FIXED_NOW;
            if (data.confirmationDue === false) state.contractsDueNoConfirmation.add(row.id);
            return withLines(row);
        },
    };

    // Subscribers, one live per tenant. The link lives on the row as `tenantId`,
    // which is all a harness without history needs.
    // The reference to the counting check is the row's, not the record's.
    const subscriberRecord = ({
        customerSequence,
        customerNumberPrefix,
        currentVatIdCheckId: _counting,
        vatIdSince: _since,
        ...row
    }) => ({
        ...structuredClone(row),
        business: row.business ?? null,
        customerNumber: formatCustomerNumber(customerNumberPrefix, customerSequence),
    });
    // The changes of the tax origin and the checks of a VAT id are dated when
    // they are written, as the adapters date them — the places this harness
    // reads a clock, because the scenarios hold those dates to the moment of
    // the call.
    const recordTaxOriginChange = (
        subscriberId,
        origin,
        { changedBy, reason = null, changedAt = new Date() },
    ) => {
        if (!origin.moved) return null;
        const change = {
            id: nextId('tax-origin-change'),
            subscriberId,
            previous: origin.previous,
            changed: origin.changed,
            changedBy,
            changedAt,
            reason,
        };
        refuseARowForAJoinedSubscriber('subscriber_tax_origin_changes', subscriberId);
        state.subscriberTaxOriginChanges.push(change);
        return structuredClone(change);
    };
    const vatIdCheckById = (checkId) => {
        const check = state.subscriberVatIdChecks.find((candidate) => candidate.id === checkId);
        return check ? structuredClone(check) : null;
    };
    const tenantLinksOf = (subscriberId) =>
        tenantLinksInOrder(
            state.subscriberTenants
                .filter((link) => link.subscriberId === subscriberId)
                .map(({ tenantId, linkedAt, unlinkedAt }) => ({ tenantId, linkedAt, unlinkedAt })),
        );
    const subscriberRepository = {
        async createForTenant(data) {
            if (state.subscribers.some((row) => row.tenantId === data.tenantId)) return null;
            const row = {
                ...structuredClone(data),
                id: nextId('subscriber'),
                customerSequence: state.nextCustomerSequence++,
                migrated: false,
                currentVatIdCheckId: null,
                vatIdSince: null,
                createdAt: FIXED_NOW,
                updatedAt: FIXED_NOW,
            };
            state.subscribers.push(row);
            refuseARowForAJoinedSubscriber('subscriber_tenants', row.id);
            state.subscriberTenants.push({
                subscriberId: row.id,
                tenantId: data.tenantId,
                linkedAt: FIXED_NOW,
                unlinkedAt: null,
            });
            return subscriberRecord(row);
        },
        async search({ terms, withoutLiveTenant, limit, after }) {
            const matches = (row) => {
                if (!terms) return true;
                const number = terms.customerNumber;
                return (
                    row.legalName.toLowerCase().includes(terms.legalName.toLowerCase()) ||
                    (number !== null &&
                        row.customerSequence === number.sequence &&
                        (number.prefix === null ||
                            row.customerNumberPrefix.toLowerCase() ===
                                number.prefix.toLowerCase())) ||
                    (terms.vatId !== null && row.vatId === terms.vatId)
                );
            };
            const from = state.subscribers.find((row) => row.id === after);
            const found = state.subscribers
                .filter(matches)
                .filter((row) => !withoutLiveTenant || row.tenantId === null)
                .filter((row) => !from || row.customerSequence < from.customerSequence)
                .sort((a, b) => b.customerSequence - a.customerSequence);
            return {
                subscribers: found.slice(0, limit).map(subscriberRecord),
                hasMore: found.length > limit,
            };
        },
        async listTenantLinks(subscriberId) {
            return tenantLinksOf(subscriberId);
        },
        async unlinkTenant(tenantId, unlinkedAt) {
            const link = state.subscriberTenants.find(
                (candidate) => candidate.tenantId === tenantId && candidate.unlinkedAt === null,
            );
            if (!link) return false;
            link.unlinkedAt = unlinkedAt;
            const row = state.subscribers.find((candidate) => candidate.id === link.subscriberId);
            if (row) row.tenantId = null;
            return true;
        },
        async findById(subscriberId) {
            const row = state.subscribers.find((candidate) => candidate.id === subscriberId);
            return row ? subscriberRecord(row) : null;
        },
        async findByIds(ids) {
            return state.subscribers.filter((row) => ids.includes(row.id)).map(subscriberRecord);
        },
        async findByTenantId(tenantId) {
            const row = state.subscribers.find((candidate) => candidate.tenantId === tenantId);
            return row ? subscriberRecord(row) : null;
        },
        async updateContact(subscriberId, change, changedBy) {
            const row = state.subscribers.find((candidate) => candidate.id === subscriberId);
            if (!row) return null;
            refuseAChangeOfAJoinedSubscriber(subscriberId);
            const origin = taxOriginWrite(row, { country: change.country });
            Object.assign(row, structuredClone(change));
            recordTaxOriginChange(subscriberId, origin, { changedBy });
            return subscriberRecord(row);
        },
        async correctIdentity(subscriberId, data) {
            const row = state.subscribers.find((candidate) => candidate.id === subscriberId);
            if (!row) return null;
            const delta = identityCorrectionDelta(row, data.corrected);
            if (Object.keys(delta.corrected).length === 0) {
                return { subscriber: subscriberRecord(row), correction: null };
            }
            refuseAChangeOfAJoinedSubscriber(subscriberId);
            const changedAt = new Date();
            const origin = taxOriginWrite(row, { vatId: delta.corrected.vatId });
            Object.assign(row, delta.corrected);
            recordTaxOriginChange(subscriberId, origin, {
                changedBy: data.correctedBy,
                reason: data.reason,
                changedAt,
            });
            if (origin.endsCountingVatIdCheck) {
                row.currentVatIdCheckId = null;
                row.vatIdSince = changedAt;
            }
            const correction = {
                id: nextId('correction'),
                subscriberId,
                previous: delta.previous,
                corrected: delta.corrected,
                reason: data.reason,
                correctedBy: data.correctedBy,
                correctedAt: changedAt,
            };
            refuseARowForAJoinedSubscriber('subscriber_corrections', subscriberId);
            state.subscriberCorrections.push(correction);
            return { subscriber: subscriberRecord(row), correction: structuredClone(correction) };
        },
        async listCorrections(subscriberId) {
            // The latest written first, as the adapters read them by the number
            // the database gave each.
            return state.subscriberCorrections
                .filter((correction) => correction.subscriberId === subscriberId)
                .reverse()
                .map((correction) => structuredClone(correction));
        },
        async changeBusinessStatus(subscriberId, data) {
            const row = state.subscribers.find((candidate) => candidate.id === subscriberId);
            if (!row) return null;
            const origin = taxOriginWrite(
                { ...row, business: row.business ?? null },
                { business: data.business },
            );
            if (!origin.moved) return { subscriber: subscriberRecord(row), change: null };
            refuseAChangeOfAJoinedSubscriber(subscriberId);
            row.business = data.business;
            const change = recordTaxOriginChange(subscriberId, origin, {
                changedBy: data.changedBy,
                reason: data.reason,
            });
            return { subscriber: subscriberRecord(row), change };
        },
        async recordVatIdCheck(subscriberId, check) {
            const row = state.subscribers.find((candidate) => candidate.id === subscriberId);
            if (!row) return null;
            const recorded = {
                ...structuredClone(check),
                id: nextId('vat-id-check'),
                subscriberId,
                recordedAt: new Date(),
            };
            refuseARowForAJoinedSubscriber('subscriber_vat_id_checks', subscriberId);
            state.subscriberVatIdChecks.push(recorded);
            const counting = vatIdCheckById(row.currentVatIdCheckId);
            if (!keepsVatIdCheck(row, counting, recorded)) {
                return { recorded: structuredClone(recorded), current: counting };
            }
            row.currentVatIdCheckId = recorded.id;
            return { recorded: structuredClone(recorded), current: structuredClone(recorded) };
        },
        async findCurrentVatIdCheck(subscriberId) {
            const row = state.subscribers.find((candidate) => candidate.id === subscriberId);
            return row ? vatIdCheckById(row.currentVatIdCheckId) : null;
        },
        async listVatIdChecks(subscriberId) {
            // The latest checked first; of two checked at once, the later written.
            return state.subscriberVatIdChecks
                .map((check, index) => ({ check, index }))
                .filter(({ check }) => check.subscriberId === subscriberId)
                .sort(
                    (a, b) =>
                        b.check.checkedAt.getTime() - a.check.checkedAt.getTime() ||
                        b.index - a.index,
                )
                .map(({ check }) => structuredClone(check));
        },
        async listForTenants(tenantIds) {
            return [...new Set(tenantIds)].flatMap((tenantId) => {
                const row = state.subscribers.find((candidate) => candidate.tenantId === tenantId);
                if (!row) return [];
                return [
                    {
                        subscriber: subscriberRecord(row),
                        currentVatIdCheck: vatIdCheckById(row.currentVatIdCheckId),
                    },
                ];
            });
        },
        async listTaxOriginChanges(subscriberId) {
            // The latest written first, as the adapters read them by the number
            // the database gave each.
            return state.subscriberTaxOriginChanges
                .filter((change) => change.subscriberId === subscriberId)
                .reverse()
                .map((change) => structuredClone(change));
        },
    };

    const ownedRowsOf = (table, subscriberId) =>
        state[MEMORY_ROWS_OF_TABLE[table]].filter((row) => row.subscriberId === subscriberId);
    const paymentMethodsInUseOf = (subscriberId) =>
        state.paymentMethods.filter(
            (method) => method.subscriberId === subscriberId && method.status === 'ACTIVE',
        );
    const joinSideOf = (subscriberId) => {
        const row = state.subscribers.find((candidate) => candidate.id === subscriberId);
        if (!row) return null;
        const joined = state.subscriberJoins.find((join) => join.fromSubscriberId === subscriberId);
        return {
            subscriber: subscriberRecord(row),
            links: tenantLinksOf(subscriberId),
            joinedIntoId: joined?.intoSubscriberId ?? null,
            countingVatIdCheck: vatIdCheckById(row.currentVatIdCheckId),
            paymentMethodsInUse: paymentMethodsInUseOf(subscriberId).length,
            deletionsUnderWay: state.tenantDeletions.filter(
                (deletion) => deletion.subscriberId === subscriberId && deletion.closedAt === null,
            ).length,
            reductionUnderWay: state.subscriberShrinks.some(
                (shrink) => shrink.subscriberId === subscriberId && shrink.closedAt === null,
            ),
        };
    };
    // A join as the adapters write it, the tables in the same order and the
    // counts checked after each, so a join that would move other rows than it
    // counted leaves what the transaction's snapshot restores.
    const subscriberJoinRepository = {
        async hold(fromSubscriberId, intoSubscriberId) {
            const from = joinSideOf(fromSubscriberId);
            const into = joinSideOf(intoSubscriberId);
            if (!from || !into) return null;
            const moving = {};
            for (const table of subscriberTablesOf()) {
                moving[table] = ownedRowsOf(table, fromSubscriberId).length;
            }
            const pair = [fromSubscriberId, intoSubscriberId];
            const invoices = state.invoices.filter(
                (invoice) =>
                    pair.includes(invoice.subscriberId) &&
                    state.writeOffs.some((row) => row.invoiceId === invoice.id),
            );
            const reading = {
                invoices,
                owed: invoices.map((invoice) => ({
                    invoiceId: invoice.id,
                    owed: owedOnInvoice(invoice),
                })),
                entries: state.writeOffs
                    .filter((row) => invoices.some((invoice) => invoice.id === row.invoiceId))
                    .map((row) => toInvoiceWriteOffRecord(structuredClone(row))),
                keepings: state.subscriberJoins.map((join) => structuredClone(join)),
            };
            return {
                from,
                into,
                moving,
                writtenOff: subscriberJoinWrittenOffOf(reading, intoSubscriberId),
                writtenOffMoving: subscriberJoinWrittenOffOf(reading, fromSubscriberId),
            };
        },
        async join(write) {
            const { plan, joinedAt, joinedBy, reason } = write;
            const from = plan.fromSubscriberId;
            const into = plan.intoSubscriberId;
            if (plan.paymentMethodsOutOfUse > 0) {
                const outOfUse = paymentMethodsInUseOf(into);
                for (const method of outOfUse) {
                    method.status = 'REPLACED';
                    method.replacedAt = joinedAt;
                }
                if (outOfUse.length !== plan.paymentMethodsOutOfUse) {
                    throw subscriberJoinMovedOtherwise(
                        'subscriber_payment_methods in use',
                        plan.paymentMethodsOutOfUse,
                        outOfUse.length,
                    );
                }
            }
            for (const table of subscriberTablesOf()) {
                const moved = ownedRowsOf(table, from);
                for (const row of moved) row.subscriberId = into;
                const counted = plan.moving[table] ?? 0;
                if (moved.length !== counted) {
                    throw subscriberJoinMovedOtherwise(table, counted, moved.length);
                }
            }

            const joined = state.subscribers.find((candidate) => candidate.id === from);
            const earlier = state.subscribers.find((candidate) => candidate.id === into);
            // The live link is kept on the row as well.
            earlier.tenantId = joined.tenantId;
            joined.tenantId = null;
            Object.assign(earlier, structuredClone(plan.contact));
            if (plan.identity) Object.assign(earlier, structuredClone(plan.identity.corrected));
            if (plan.business !== undefined) earlier.business = plan.business;
            if (plan.vatIdCheck === 'adopted') {
                earlier.currentVatIdCheckId = plan.adoptedVatIdCheckId;
                earlier.vatIdSince = joined.vatIdSince;
            } else if (plan.vatIdCheck === 'ended') {
                earlier.currentVatIdCheckId = null;
                earlier.vatIdSince = joinedAt;
            }
            // Its check went with the rest, and counts for the other subscriber
            // now; its contact is emptied but the country.
            joined.currentVatIdCheckId = null;
            for (const field of contactHeldBy(joined)) joined[field] = null;
            if (plan.identity) {
                refuseARowForAJoinedSubscriber('subscriber_corrections', into);
                state.subscriberCorrections.push({
                    id: nextId('correction'),
                    subscriberId: into,
                    previous: structuredClone(plan.identity.previous),
                    corrected: structuredClone(plan.identity.corrected),
                    reason,
                    correctedBy: joinedBy,
                    correctedAt: joinedAt,
                });
            }
            if (plan.taxOrigin) {
                refuseARowForAJoinedSubscriber('subscriber_tax_origin_changes', into);
                state.subscriberTaxOriginChanges.push({
                    id: nextId('tax-origin-change'),
                    subscriberId: into,
                    previous: structuredClone(plan.taxOrigin.previous),
                    changed: structuredClone(plan.taxOrigin.changed),
                    changedBy: joinedBy,
                    changedAt: joinedAt,
                    reason,
                });
            }
            const join = {
                id: nextId('subscriber-join'),
                fromSubscriberId: from,
                intoSubscriberId: into,
                reason,
                joinedBy,
                joinedAt,
                digest: write.digest,
                moved: structuredClone(plan.moving),
                keptWriteOffs: structuredClone(plan.keptWrittenOff),
            };
            state.subscriberJoins.push(join);
            for (const entry of subscriberJoinTakingBack(write, join.id)) {
                const row = { id: nextId('write-off'), ...invoiceWriteOffColumns(entry) };
                writeOffAsTheTableKeepsIt(row);
                state.writeOffs.push(row);
            }
            return toSubscriberJoinRecord(structuredClone(join));
        },
        async listFor(subscriberIds) {
            return state.subscriberJoins
                .filter(
                    (join) =>
                        subscriberIds.includes(join.fromSubscriberId) ||
                        subscriberIds.includes(join.intoSubscriberId),
                )
                .map((join) => toSubscriberJoinRecord(structuredClone(join)));
        },
        async protectionProblem() {
            return null;
        },
    };

    // The plan stem, which the contract's identity scenarios need, and the
    // draft's own steps — create, publish, discard — whose claim the contract
    // checks. The time-aware reads stay out: the version lifecycle is
    // `planVersionRepository`'s, and offering a half of it here would make
    // those scenarios pass against a shape no real adapter has.
    const planRepository = {
        async create(data) {
            // `plans_planKey_key` in memory — a key is taken once for the whole
            // installation, retired rows included.
            if (state.plans.some((candidate) => candidate.planKey === data.planKey)) {
                throw planKeyTaken(data.planKey);
            }
            const row = {
                id: nextId('plan'),
                planKey: data.planKey,
                label: data.label,
                description: data.description ?? null,
                icon: data.icon ?? null,
                sortOrder: data.sortOrder ?? 0,
                createdAt: FIXED_NOW,
                updatedAt: FIXED_NOW,
                deletedAt: null,
            };
            state.plans.push(row);
            return { ...row };
        },
        async findById(planId) {
            const row = state.plans.find((candidate) => candidate.id === planId);
            return row ? { ...row } : null;
        },
        async findByKey(planKey) {
            // Retired rows included, as for bundles: the unique index does not
            // exclude them, and this answers the database's question.
            const row = state.plans.find((candidate) => candidate.planKey === planKey);
            return row ? { ...row } : null;
        },
        async list(filter) {
            const excludeDeleted = filter.excludeDeleted ?? true;
            return state.plans
                .filter((row) => !excludeDeleted || row.deletedAt === null)
                .map((row) => ({ ...row }));
        },
        async update(planId, data) {
            const row = state.plans.find((candidate) => candidate.id === planId);
            if (!row) throw new Error(`Plan '${planId}' not found.`);
            Object.assign(row, data, { updatedAt: FIXED_NOW });
            return { ...row };
        },
        async softDelete(planId) {
            const row = state.plans.find((candidate) => candidate.id === planId);
            if (row) row.deletedAt = FIXED_NOW;
        },
        async createPlanVersionDraft(data) {
            const versions = state.planVersions.filter((v) => v.planId === data.planId);
            const draft = versions.find((v) => v.publishedAt === null);
            if (draft) throw catalogDraftExists('PlanVersion', data.planId, draft.version);
            const row = {
                id: nextId('pv'),
                planId: data.planId,
                version: versions.length + 1,
                features: [...data.features],
                quotas: data.quotas ?? {},
                monthlyNet: data.monthlyNet,
                yearlyNet: data.yearlyNet,
                publishedAt: null,
                publishedByUserId: null,
                supersededAt: null,
                validFrom: null,
                validUntil: null,
            };
            state.planVersions.push(row);
            return { ...row };
        },
        async findVersionById(versionId) {
            const row = state.planVersions.find((candidate) => candidate.id === versionId);
            return row ? { ...row } : null;
        },
        async publishPlanVersionDraft(versionId, meta) {
            // Claimed before the predecessor is touched, as both real adapters
            // do, and with nothing awaited in between: a second publication of
            // one draft loses before it changes anything.
            const row = state.planVersions.find(
                (candidate) => candidate.id === versionId && candidate.publishedAt === null,
            );
            if (!row) {
                const exists = state.planVersions.some((candidate) => candidate.id === versionId);
                throw exists
                    ? catalogVersionAlreadyPublished('PlanVersion', versionId)
                    : catalogVersionGone('PlanVersion', versionId);
            }
            row.publishedAt = FIXED_NOW.toISOString();
            row.publishedByUserId = meta.publishedByUserId;
            row.validFrom = meta.validFrom.toISOString();
            row.validUntil = meta.validUntil?.toISOString() ?? null;
            for (const other of state.planVersions) {
                if (other.planId !== row.planId || other.id === versionId) continue;
                if (!other.publishedAt || other.supersededAt) continue;
                other.supersededAt = FIXED_NOW.toISOString();
            }
            return { ...row };
        },
        async deletePlanVersionDraft(versionId) {
            const index = state.planVersions.findIndex(
                (candidate) => candidate.id === versionId && candidate.publishedAt === null,
            );
            if (index >= 0) {
                state.planVersions.splice(index, 1);
                return;
            }
            if (!state.planVersions.some((candidate) => candidate.id === versionId)) return;
            throw catalogVersionAlreadyPublished('PlanVersion', versionId);
        },
    };

    const bundleRepository = {
        async create(data) {
            // The unique index, in memory: a key is taken once for the whole
            // installation, retired rows included.
            if (state.bundles.some((candidate) => candidate.bundleKey === data.bundleKey)) {
                throw bundleKeyTaken(data.bundleKey);
            }
            const row = {
                id: nextId('bundle'),
                bundleKey: data.bundleKey,
                label: data.label,
                description: data.description ?? null,
                icon: data.icon ?? null,
                sortOrder: data.sortOrder ?? 0,
                i18n: data.i18n ?? {},
                createdAt: FIXED_NOW,
                updatedAt: FIXED_NOW,
                deletedAt: null,
            };
            state.bundles.push(row);
            return { ...row };
        },
        async findById(bundleId) {
            const row = state.bundles.find((candidate) => candidate.id === bundleId);
            return row ? { ...row } : null;
        },
        async findByKey(bundleKey) {
            // Retired rows included: the unique index does not exclude them, and
            // this method answers the database's question.
            const row = state.bundles.find((candidate) => candidate.bundleKey === bundleKey);
            return row ? { ...row } : null;
        },
        async list(filter) {
            const excludeDeleted = filter.excludeDeleted ?? true;
            return state.bundles
                .filter((row) => !excludeDeleted || row.deletedAt === null)
                .map((row) => ({ ...row }));
        },
        async softDelete(bundleId) {
            const row = state.bundles.find((candidate) => candidate.id === bundleId);
            if (row) row.deletedAt = FIXED_NOW;
        },
        async createDraft(data) {
            const versions = state.bundleVersions.filter((v) => v.bundleId === data.bundleId);
            const draft = versions.find((v) => v.publishedAt === null);
            if (draft) {
                const bundle = state.bundles.find((candidate) => candidate.id === data.bundleId);
                throw catalogDraftExists(
                    'BundleVersion',
                    bundle?.bundleKey ?? data.bundleId,
                    draft.version,
                );
            }
            const row = {
                id: nextId('bv'),
                bundleId: data.bundleId,
                version: versions.length + 1,
                features: [...data.features],
                quotas: data.quotas ?? {},
                publishedAt: null,
                supersededAt: null,
                validFrom: null,
                validUntil: null,
            };
            state.bundleVersions.push(row);
            return { ...row };
        },
        async findVersionById(versionId) {
            const row = state.bundleVersions.find((candidate) => candidate.id === versionId);
            return row ? { ...row } : null;
        },
        async publishDraft(versionId, meta) {
            // Claimed before the predecessor is touched, as both real adapters
            // do: a second publication of one draft must lose before it changes
            // anything, or the two windows end up a gap or an overlap.
            const row = state.bundleVersions.find(
                (candidate) => candidate.id === versionId && candidate.publishedAt === null,
            );
            if (!row) {
                const exists = state.bundleVersions.some((candidate) => candidate.id === versionId);
                throw exists
                    ? catalogVersionAlreadyPublished('BundleVersion', versionId)
                    : catalogVersionGone('BundleVersion', versionId);
            }
            for (const other of state.bundleVersions) {
                if (other.bundleId !== row.bundleId || other.id === versionId) continue;
                if (!other.publishedAt || other.supersededAt) continue;
                other.supersededAt = FIXED_NOW;
                const closesAt = new Date(meta.validFrom);
                closesAt.setUTCDate(closesAt.getUTCDate() - 1);
                other.validUntil = closesAt;
            }
            row.publishedAt = FIXED_NOW;
            row.validFrom = meta.validFrom;
            row.validUntil = meta.validUntil;
            row.supersededAt = null;
            return { ...row };
        },
        async deleteDraft(versionId) {
            const index = state.bundleVersions.findIndex(
                (candidate) => candidate.id === versionId && candidate.publishedAt === null,
            );
            if (index >= 0) {
                state.bundleVersions.splice(index, 1);
                return;
            }
            // Gone is the state the caller wanted; published is a refusal they
            // have to see. Same distinction both real adapters make.
            if (!state.bundleVersions.some((candidate) => candidate.id === versionId)) return;
            throw catalogVersionAlreadyPublished('BundleVersion', versionId);
        },
    };

    const paymentEventLog = {
        async claim(claim) {
            const confirmation = claim.kind === 'payment-method-confirmed';
            const taken = state.paymentEvents.some(
                (event) =>
                    event.gatewayAccount === claim.gatewayAccount &&
                    (event.eventId === claim.eventId ||
                        // One session is confirmed once, whatever the event is
                        // called: the partial unique index in
                        // sql/constraints.postgres.sql. A claim without a
                        // session collides with nothing, as nulls are distinct
                        // in a unique index.
                        (confirmation &&
                            event.kind === 'payment-method-confirmed' &&
                            claim.sessionId != null &&
                            event.sessionId === claim.sessionId)),
            );
            if (taken) return false;
            state.paymentEvents.push(structuredClone(claim));
            return true;
        },
        async releaseSession(gatewayAccount, eventId) {
            const event = state.paymentEvents.find(
                (held) => held.gatewayAccount === gatewayAccount && held.eventId === eventId,
            );
            if (event) event.sessionId = null;
        },
    };

    const subscriberPaymentMethodRepository = {
        async recordConfirmed(data) {
            if (!state.subscribers.some((subscriber) => subscriber.id === data.subscriberId)) {
                throw new Error(`Subscriber '${data.subscriberId}' does not exist.`);
            }
            const recorded = state.paymentMethods.find(
                (row) =>
                    row.gatewayAccount === data.gatewayAccount &&
                    row.paymentMethodRef === data.paymentMethodRef,
            );
            if (recorded) {
                refuseForeignPaymentMethodReference(recorded, data.subscriberId);
                return { method: structuredClone(recorded), outcome: 'already-recorded' };
            }
            const active = state.paymentMethods.find(
                (row) => row.subscriberId === data.subscriberId && row.status === 'ACTIVE',
            );
            const row = {
                ...subscriberPaymentMethodColumns(data),
                id: nextId('payment-method'),
                createdAt: FIXED_NOW,
            };
            if (active && active.confirmedAt.getTime() > data.confirmedAt.getTime()) {
                refuseARowForAJoinedSubscriber('subscriber_payment_methods', data.subscriberId);
                state.paymentMethods.push({
                    ...row,
                    status: 'REPLACED',
                    replacedAt: active.confirmedAt,
                });
                return {
                    method: structuredClone(state.paymentMethods.at(-1)),
                    outcome: 'superseded',
                };
            }
            if (active) {
                active.status = 'REPLACED';
                active.replacedAt = data.confirmedAt;
            }
            refuseARowForAJoinedSubscriber('subscriber_payment_methods', data.subscriberId);
            state.paymentMethods.push({ ...row, status: 'ACTIVE', replacedAt: null });
            return { method: structuredClone(state.paymentMethods.at(-1)), outcome: 'activated' };
        },
        async findActive(subscriberId) {
            const row = state.paymentMethods.find(
                (candidate) =>
                    candidate.subscriberId === subscriberId && candidate.status === 'ACTIVE',
            );
            return row ? structuredClone(row) : null;
        },
        async findByIds(ids) {
            return state.paymentMethods
                .filter((candidate) => ids.includes(candidate.id))
                .map((candidate) => structuredClone(candidate));
        },
        async findByReference(reference) {
            const row = state.paymentMethods.find(
                (candidate) =>
                    candidate.subscriberId === reference.subscriberId &&
                    candidate.gatewayAccount === reference.gatewayAccount &&
                    candidate.paymentMethodRef === reference.paymentMethodRef,
            );
            return row ? structuredClone(row) : null;
        },
        async recordSetup(data) {
            const taken = state.paymentMethodSetups.some(
                (setup) =>
                    setup.gatewayAccount === data.gatewayAccount &&
                    setup.sessionRef === data.sessionRef,
            );
            if (taken) throw new Error(`Session '${data.sessionRef}' already has a setup.`);
            refuseARowForAJoinedSubscriber('subscriber_payment_method_setups', data.subscriberId);
            state.paymentMethodSetups.push({ ...data, completedAt: null });
        },
        async completeSetup(match, completedAt) {
            const setup = state.paymentMethodSetups.find(
                (candidate) =>
                    candidate.gatewayAccount === match.gatewayAccount &&
                    candidate.sessionRef === match.sessionRef &&
                    candidate.subscriberId === match.subscriberId &&
                    candidate.completedAt === null,
            );
            if (!setup) return false;
            setup.completedAt = completedAt;
            return true;
        },
        async accountsInUse() {
            const accounts = state.paymentMethods
                .filter((row) => row.status === 'ACTIVE')
                .map((row) => row.gatewayAccount);
            return [...new Set(accounts)].sort();
        },
        async typesInUse() {
            const types = state.paymentMethods
                .filter((row) => row.status === 'ACTIVE')
                .map((row) => row.type);
            return paymentMethodTypesInUseOf(types);
        },
    };

    const seed = {
        async markContractWrittenBeforeConfirmations(contractId) {
            state.contractsDueNoConfirmation.add(contractId);
        },
        async markNoticeDeliveredBeforeItsCount(noticeId) {
            const row = state.subscriptionNotices.find((candidate) => candidate.id === noticeId);
            if (row) row.recipientCount = null;
        },
        async markInstallationBeforeItsOperation(mark) {
            // What the column default writes for a mark that does not say.
            state.installationMark ??= { ...structuredClone(mark), testOperation: false };
        },
        async createSubscriber(input) {
            const row = {
                id: nextId('subscriber'),
                legalName: input.legalName,
                customerSequence: state.nextCustomerSequence++,
                customerNumberPrefix: '',
                tenantId: null,
                // The contact a database row holds as NULL where none was given.
                addressLine1: null,
                addressLine2: null,
                postalCode: null,
                city: null,
                invoiceEmail: null,
            };
            state.subscribers.push(row);
            return { subscriberId: row.id };
        },
        async closeTenantLink(subscriberId, at) {
            const link = state.subscriberTenants.find(
                (candidate) =>
                    candidate.subscriberId === subscriberId && candidate.unlinkedAt === null,
            );
            if (link) link.unlinkedAt = at;
            const row = state.subscribers.find((candidate) => candidate.id === subscriberId);
            if (row) row.tenantId = null;
        },
        async clearBookingRequestDate(subscriptionBundleId) {
            const row = state.subscriptionBundles.find(
                (candidate) => candidate.id === subscriptionBundleId,
            );
            if (row) row.canceledAt = null;
        },
        async setBookingCycle(subscriptionBundleId, billingCycle) {
            const row = state.subscriptionBundles.find(
                (candidate) => candidate.id === subscriptionBundleId,
            );
            if (row) row.billingCycle = billingCycle;
        },
        async createBundleVersion(input) {
            const row = {
                id: nextId('bv'),
                bundleKey: input.bundleKey,
                features: [...input.features],
                quotas: {},
                publishedAt: new Date(),
            };
            state.bundleVersions.push(row);
            return { bundleVersionId: row.id };
        },
        async createPlanVersion(input) {
            const row = {
                id: nextId('pv'),
                planId: input.planKey,
                version: input.version,
                quotas: input.quotas,
                features: input.features,
                publishedAt: input.published ? new Date() : null,
                supersededAt: input.superseded ? new Date() : null,
            };
            state.planVersions.push(row);
            return { planVersionId: row.id };
        },
        async createSubscription(input) {
            const row = {
                id: nextId('sub'),
                tenantId: input.tenantId,
                plan: input.plan,
                status: input.status ?? 'ACTIVE',
                planVersionId: input.planVersionId,
                ...NO_SCHEDULED_CHANGE,
                pendingChangeVersionId: input.pendingChangeVersionId ?? null,
                billingCycle: input.billingCycle ?? 'YEARLY',
                startedAt: input.startedAt ?? null,
                customLimits: input.customLimits ?? null,
                canceledAt: input.canceledAt ?? null,
                canceledEffectiveAt: input.canceledEffectiveAt ?? null,
                trialEndsAt: input.trialEndsAt ?? null,
                isPilot: input.isPilot ?? false,
                pilotEndsAt: input.pilotEndsAt ?? null,
                customMonthlyNet: input.customMonthlyNet ?? null,
                billingTimeZone: input.billingTimeZone ?? null,
            };
            state.subscriptions.push(row);
            return { subscriptionId: row.id };
        },
        async createPromoCode(input) {
            const row = {
                id: nextId('promo'),
                code: input.code,
                status: input.status ?? 'ACTIVE',
                maxRedemptions: input.maxRedemptions,
                redemptionsCount: 0,
                heldCount: 0,
                deletedAt: null,
            };
            state.promoCodes.push(row);
            return { promoCodeId: row.id };
        },
    };

    /**
     * The reference implementation of the promo subscription lookup.
     *
     * Deliberately written the correct way — by id, from the whole set — so
     * that the contract's scenarios pass here. They exist because the same
     * read done wrong decides that a discount applies to a subscription it was
     * not meant for, and a table with one row cannot tell the two apart.
     */
    const promoSubscriptionLookup = {
        async findById(subscriptionId) {
            const row = state.subscriptions.find((s) => s.id === subscriptionId);
            if (!row) return null;
            return {
                id: row.id,
                tenantId: row.tenantId,
                plan: row.plan,
                billingCycle: row.billingCycle,
                startedAt: row.startedAt,
            };
        },
    };

    /**
     * The record of the applied configuration: one row, replaced on every
     * write, and a change log that keeps its first acknowledgement.
     */
    const appliedSettings = {
        async readApplied() {
            return state.appliedSettings ? structuredClone(state.appliedSettings) : null;
        },
        async writeApplied(record, expectedFingerprint) {
            // The guard, as a database keeps it: the row is replaced only while
            // it still carries the fingerprint the caller read, and `null` only
            // while there is no row.
            if ((state.appliedSettings?.fingerprint ?? null) !== expectedFingerprint) return false;
            state.appliedSettings = structuredClone(record);
            return true;
        },
        async recordChange(change, record, expectedFingerprint) {
            if (!(await appliedSettings.writeApplied(record, expectedFingerprint))) return null;
            const row = {
                id: nextId('change'),
                ...structuredClone(change),
                acknowledgedAt: null,
                acknowledgedBy: null,
            };
            state.settingsChanges.push(row);
            return structuredClone(row);
        },
        async listChanges(filter = {}) {
            // The order they were recorded in, latest first — what the database
            // numbers at each write — and not the moment each row carries.
            const rows = [...state.settingsChanges]
                .reverse()
                .filter(
                    (row) =>
                        filter.acknowledged === undefined ||
                        (row.acknowledgedAt !== null) === filter.acknowledged,
                );
            const limited = filter.limit === undefined ? rows : rows.slice(0, filter.limit);
            return structuredClone(limited);
        },
        async acknowledgeChange(id, acknowledgedBy, acknowledgedAt) {
            const row = state.settingsChanges.find((change) => change.id === id);
            if (!row) return null;
            if (row.acknowledgedAt === null) Object.assign(row, { acknowledgedAt, acknowledgedBy });
            return structuredClone(row);
        },
    };

    /**
     * Maintenance windows: at most one open, as the partial unique index keeps
     * it, and every move conditional on the stage the caller read.
     */
    const maintenanceWindows = {
        async findOpen() {
            const open = state.maintenanceWindows.find((row) => row.endedAt === null);
            return open ? structuredClone(open) : null;
        },
        async listRecent(limit) {
            const rows = [...state.maintenanceWindows].sort(
                (a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1),
            );
            return structuredClone(rows.slice(0, limit));
        },
        async open(window) {
            if (state.maintenanceWindows.some((row) => row.endedAt === null)) return null;
            const row = {
                id: nextId('window'),
                ...structuredClone(window),
                endedAt: null,
                endedBy: null,
            };
            state.maintenanceWindows.push(row);
            return structuredClone(row);
        },
        async update(id, stage, changes) {
            const row = state.maintenanceWindows.find(
                (candidate) =>
                    candidate.id === id &&
                    candidate.endedAt === null &&
                    (candidate.lockedAt !== null) === (stage === 'locked'),
            );
            if (!row) return null;
            Object.assign(row, structuredClone(changes));
            return structuredClone(row);
        },
    };

    /**
     * The installation mark: one row, written only where none stands, and
     * replaced only while the identifier and the operation the caller read
     * still stand — the
     * primary key and the guarded update a database keeps it with.
     */
    const installationMark = {
        async find() {
            return state.installationMark ? structuredClone(state.installationMark) : null;
        },
        async markIfUnmarked(mark) {
            state.installationMark ??= structuredClone(mark);
            return structuredClone(state.installationMark);
        },
        async replace(current, mark) {
            const standing = state.installationMark;
            if (
                standing?.identifier !== current.identifier ||
                standing.testOperation !== current.testOperation
            ) {
                return null;
            }
            state.installationMark = structuredClone(mark);
            return structuredClone(state.installationMark);
        },
    };

    /**
     * Tenant access holds: one open reason per tenant, kind and reference, as
     * the partial unique index keeps it, and a lift conditional on the reason
     * still being open.
     */
    const openHolds = (rows = state.tenantAccessHolds) =>
        rows
            .filter((row) => row.liftedAt === null)
            .sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1));
    const tenantAccessHolds = {
        async listOpen(tenantId, tx) {
            const open = openHolds(rowsSeenOn(state.tenantAccessHolds, tx));
            return structuredClone(open.filter((row) => row.tenantId === tenantId));
        },
        async listOpenFor(tenantIds) {
            return structuredClone(openHolds().filter((row) => tenantIds.includes(row.tenantId)));
        },
        async listTenantIdsHeldBy(kinds) {
            const held = openHolds().filter((row) => kinds.includes(row.kind));
            return [...new Set(held.map((row) => row.tenantId))];
        },
        async listAllOf(tenantId) {
            return structuredClone(
                state.tenantAccessHolds
                    .filter((row) => row.tenantId === tenantId)
                    .sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : 1)),
            );
        },
        // One caller at a time runs here, so the lock is the check alone.
        async lockOpen(id) {
            const row = openHolds().find((candidate) => candidate.id === id);
            return row ? structuredClone(row) : null;
        },
        // And the lock of every reason the read alone.
        async lockAllOf(tenantId) {
            return tenantAccessHolds.listAllOf(tenantId);
        },
        async replaceActors(replacements) {
            for (const { id, recordedBy, liftedBy } of replacements) {
                const row = state.tenantAccessHolds.find((candidate) => candidate.id === id);
                if (row) Object.assign(row, { recordedBy, liftedBy });
            }
        },
        async forgetNotes(tenantId) {
            for (const row of state.tenantAccessHolds) {
                if (row.tenantId === tenantId) row.note = null;
            }
        },
        async record(hold, tx) {
            const taken = openHolds().some(
                (row) =>
                    row.tenantId === hold.tenantId &&
                    row.kind === hold.kind &&
                    (row.reference ?? '') === (hold.reference ?? ''),
            );
            if (taken) return null;
            const row = {
                id: nextId('hold'),
                ...structuredClone(hold),
                liftedAt: null,
                liftedBy: null,
            };
            insertOn(state.tenantAccessHolds, row, tx);
            return structuredClone(row);
        },
        async lift(id, liftedAt, liftedBy, tx) {
            const row = state.tenantAccessHolds.find(
                (candidate) => candidate.id === id && candidate.liftedAt === null,
            );
            if (!row) return null;
            changeOn(row, { liftedAt, liftedBy }, tx);
            return structuredClone(row);
        },
    };

    /**
     * Subscription ends and their announcements: at most one of each per subscription not lifted,
     * and none twice for one moment, as the unique keys keep them. The downloads of a tenant's
     * export: every one kept, as no key refuses one.
     */
    /** The rows of `tenantId`, by the moment `at` names, then by id. */
    const oldestFirst = (rows, tenantId, at) =>
        structuredClone(
            rows
                .filter((row) => row.tenantId === tenantId)
                .sort((a, b) => a[at] - b[at] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
        );
    /** Whether `rows` hold one of `subscriptionId` that `next` would stand beside or repeat. */
    const keptAlready = (rows, next) =>
        rows.some(
            (row) =>
                row.subscriptionId === next.subscriptionId &&
                (row.liftedAt === null || row.endsAt.getTime() === next.endsAt.getTime()),
        );
    const subscriptionEnds = {
        async record(end) {
            if (keptAlready(state.subscriptionEnds, end)) return null;
            const row = {
                id: nextId('end'),
                ...structuredClone(end),
                liftedAt: null,
                deletionHeld: null,
            };
            state.subscriptionEnds.push(row);
            return structuredClone(row);
        },
        async listFor(subscriptionIds, tx) {
            return structuredClone(
                rowsSeenOn(state.subscriptionEnds, tx)
                    .filter(
                        (row) =>
                            row.liftedAt === null && subscriptionIds.includes(row.subscriptionId),
                    )
                    .sort((a, b) => (a.subscriptionId < b.subscriptionId ? -1 : 1)),
            );
        },
        async listDeletingAfter(day) {
            return structuredClone(
                state.subscriptionEnds
                    .filter((row) => row.liftedAt === null && row.deletesOn > day)
                    .sort((a, b) =>
                        a.deletesOn !== b.deletesOn
                            ? a.deletesOn < b.deletesOn
                                ? -1
                                : 1
                            : a.subscriptionId < b.subscriptionId
                              ? -1
                              : 1,
                    ),
            );
        },
        async announce(announcement) {
            if (keptAlready(state.subscriptionEndAnnouncements, announcement)) return null;
            const row = {
                id: nextId('announcement'),
                ...structuredClone(announcement),
                liftedAt: null,
            };
            state.subscriptionEndAnnouncements.push(row);
            return structuredClone(row);
        },
        async listAnnouncedFor(subscriptionIds) {
            return structuredClone(
                state.subscriptionEndAnnouncements
                    .filter(
                        (row) =>
                            row.liftedAt === null && subscriptionIds.includes(row.subscriptionId),
                    )
                    .sort((a, b) => (a.subscriptionId < b.subscriptionId ? -1 : 1)),
            );
        },
        async lift(subscriptionId, liftedAt, tx) {
            const standing = (row) =>
                row.subscriptionId === subscriptionId && row.liftedAt === null;
            const end = state.subscriptionEnds.find(standing);
            if (!end) return false;
            changeOn(end, { liftedAt: new Date(liftedAt) }, tx);
            const announced = state.subscriptionEndAnnouncements.find(standing);
            if (announced) announced.liftedAt = new Date(liftedAt);
            return true;
        },
        async recordDeletionHeld(endId, held, tx) {
            const end = state.subscriptionEnds.find(
                (row) => row.id === endId && row.liftedAt === null && row.deletionHeld === null,
            );
            if (!end) return false;
            refuseAHoldTheDatabaseWould('subscription_ends', held);
            changeOn(end, { deletionHeld: structuredClone(held) }, tx);
            return true;
        },
        async recordExportDownload(download) {
            const row = { id: nextId('download'), ...structuredClone(download) };
            state.tenantExportDownloads.push(row);
            return structuredClone(row);
        },
        async listExportDownloadsFor(subscriptionIds) {
            return structuredClone(
                state.tenantExportDownloads
                    .filter((row) => subscriptionIds.includes(row.subscriptionId))
                    .sort(
                        (a, b) =>
                            a.downloadedAt - b.downloadedAt ||
                            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
                    ),
            );
        },
        async listEndsOfTenant(tenantId) {
            return oldestFirst(state.subscriptionEnds, tenantId, 'recordedAt');
        },
        async listAnnouncedOfTenant(tenantId) {
            return oldestFirst(state.subscriptionEndAnnouncements, tenantId, 'announcedAt');
        },
        async listExportDownloadsOfTenant(tenantId) {
            return oldestFirst(state.tenantExportDownloads, tenantId, 'downloadedAt');
        },
        async replaceActors({ ends, announcements, downloads }) {
            const replace = (rows, replacements) => {
                for (const { id, ...actors } of replacements) {
                    const row = rows.find((candidate) => candidate.id === id);
                    if (row) Object.assign(row, actors);
                }
            };
            replace(state.subscriptionEnds, ends);
            replace(state.subscriptionEndAnnouncements, announcements);
            replace(state.tenantExportDownloads, downloads);
        },
    };

    /**
     * Subscriber notices: one per subscription, kind and subject, as the unique
     * key keeps it, and every claim, confirmation and release conditional on
     * the claim the caller holds.
     */
    const subscriptionNotices = {
        async claim(key, content, now, staleBefore) {
            const same = (row) =>
                row.subscriptionId === key.subscriptionId &&
                row.kind === key.kind &&
                row.subject === key.subject;
            if (!state.subscriptionNotices.some(same)) {
                state.subscriptionNotices.push({
                    id: nextId('notice'),
                    ...structuredClone(key),
                    content: structuredClone(content),
                    createdAt: now,
                    claimedAt: null,
                    deliveredAt: null,
                    delivery: null,
                    recipientCount: null,
                    recipientsForgottenAt: null,
                });
            }
            const row = state.subscriptionNotices.find(
                (candidate) =>
                    same(candidate) &&
                    candidate.tenantId === key.tenantId &&
                    candidate.deliveredAt === null &&
                    (candidate.claimedAt === null || candidate.claimedAt < staleBefore),
            );
            if (!row) return null;
            Object.assign(row, { claimedAt: now, content: structuredClone(content) });
            return structuredClone(row);
        },
        async confirm(id, claimedAt, delivery, now) {
            const row = heldNotice(id, claimedAt);
            if (!row) return false;
            // Recipients forgotten while the notice was held stay forgotten.
            const recipients = row.recipientsForgottenAt === null ? [...delivery.recipients] : [];
            Object.assign(row, {
                deliveredAt: now,
                delivery: { recipients, channel: delivery.channel },
                recipientCount: delivery.recipients.length,
            });
            return true;
        },
        async forgetRecipients(tenantId, at) {
            const forgotten = state.subscriptionNotices.filter(
                (row) => row.tenantId === tenantId && row.recipientsForgottenAt === null,
            );
            for (const row of forgotten) {
                row.recipientCount ??= row.delivery ? row.delivery.recipients.length : null;
                if (row.delivery) row.delivery.recipients = [];
                row.recipientsForgottenAt = at;
            }
            return forgotten.length;
        },
        async release(id, claimedAt) {
            const row = heldNotice(id, claimedAt);
            if (row) row.claimedAt = null;
        },
        async listDeliveredSubscriptionIds(kind, subject) {
            return state.subscriptionNotices
                .filter((row) => row.kind === kind && row.subject === subject && row.deliveredAt)
                .map((row) => row.subscriptionId);
        },
        async listForSubscription(subscriptionId) {
            const rows = state.subscriptionNotices
                .filter((row) => row.subscriptionId === subscriptionId)
                .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
            return structuredClone(rows);
        },
        async record(notices, now) {
            let written = 0;
            for (const { content, ...key } of notices) {
                const recorded = state.subscriptionNotices.some(
                    (row) =>
                        row.subscriptionId === key.subscriptionId &&
                        row.kind === key.kind &&
                        row.subject === key.subject,
                );
                if (recorded) continue;
                state.subscriptionNotices.push({
                    id: nextId('notice'),
                    ...structuredClone(key),
                    content: structuredClone(content),
                    createdAt: now,
                    claimedAt: null,
                    deliveredAt: null,
                    delivery: null,
                    recipientCount: null,
                    recipientsForgottenAt: null,
                });
                written += 1;
            }
            return written;
        },
        async listOfKindSince(kind, since) {
            const rows = state.subscriptionNotices
                .filter((row) => row.kind === kind && row.createdAt >= since)
                .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
            return structuredClone(rows);
        },
        async listUndelivered(kind, staleBefore) {
            const rows = state.subscriptionNotices
                .filter(
                    (row) =>
                        row.kind === kind &&
                        row.deliveredAt === null &&
                        (row.claimedAt === null || row.claimedAt < staleBefore),
                )
                .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
            return structuredClone(rows);
        },
    };

    /**
     * Tenant deletions: one record per tenant, as the unique key keeps it; a
     * claim, a renewal and a release conditional on the claim the caller holds;
     * each store's counts and confirmation written where none is yet. Kept
     * lines and counts read back by their keys, compared as strings are.
     */
    const byCategory = (a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0);
    const deletionRecordOf = (row) => {
        const record = structuredClone(row);
        record.keep.sort(byCategory);
        record.stores.sort((a, b) => a.position - b.position);
        for (const store of record.stores) store.counts.sort(byCategory);
        return record;
    };
    const openDeletion = (id) =>
        state.tenantDeletions.find((row) => row.id === id && row.closedAt === null);
    const deletionStore = (id, name) =>
        state.tenantDeletions
            .find((row) => row.id === id)
            ?.stores.find((store) => store.store === name);
    // The reductions of a subscriber, kept as the rows a database holds, so
    // they read back through the mapping both adapters use.
    const openShrink = (id) =>
        state.subscriberShrinks.find((row) => row.id === id && row.closedAt === null);
    const shrinkRecordOf = (row) => toSubscriberShrinkRecord(structuredClone(row));
    const liveLinkOf = (subscriberId) =>
        state.subscriberTenants.some(
            (link) => link.subscriberId === subscriberId && link.unlinkedAt === null,
        );
    /** Whether a notice delivered to a tenant the subscriber was linked to keeps its recipients. */
    const keepsRecipientsFor = (subscriberId) =>
        state.subscriberTenants
            .filter((link) => link.subscriberId === subscriberId)
            .some((link) =>
                state.subscriptionNotices.some(
                    (notice) =>
                        notice.tenantId === link.tenantId &&
                        notice.deliveredAt !== null &&
                        notice.recipientsForgottenAt === null,
                ),
            );
    const holdsSomething = (row) =>
        contactHeldBy(row).length > 0 ||
        state.paymentMethods.some((method) => method.subscriberId === row.id) ||
        state.paymentMethodSetups.some((setup) => setup.subscriberId === row.id) ||
        keepsRecipientsFor(row.id);
    const subscriberShrinks = {
        async listCandidates({ limit, after }) {
            return state.subscribers
                .filter((row) => after === undefined || row.id > after)
                .filter((row) => !liveLinkOf(row.id) && !joinedAlready(row.id))
                .filter(holdsSomething)
                .map((row) => row.id)
                .sort()
                .slice(0, limit);
        },
        async listUnderWay({ limit, after }) {
            return state.subscriberShrinks
                .filter((row) => row.closedAt === null)
                .map((row) => row.subscriberId)
                .filter((id) => after === undefined || id > after)
                .sort()
                .slice(0, limit);
        },
        async holdsSomethingToForget(subscriberId) {
            return state.subscribers.some((row) => row.id === subscriberId && holdsSomething(row));
        },
        async gatewayCustomersOf(subscriberId) {
            return gatewayCustomersToForget(
                state.paymentMethods.filter((method) => method.subscriberId === subscriberId),
                state.paymentMethodSetups.filter((setup) => setup.subscriberId === subscriberId),
            );
        },
        async close(id, close, at) {
            const row = openShrink(id);
            if (!row) return null;
            const shrinks = close.outcome === 'shrunk';
            if (shrinks && liveLinkOf(row.subscriberId)) return 'tenant-linked';
            const { customers } = shrinkRecordOf(row);
            const gone = forgottenCustomersOf(customers);
            const theirs = (kept) =>
                kept.subscriberId === row.subscriberId &&
                gone.some(
                    (customer) =>
                        customer.gatewayAccount === kept.gatewayAccount &&
                        customer.customerRef === kept.customerRef,
                );
            const paymentMethods = state.paymentMethods.filter(theirs).length;
            const paymentMethodSetups = state.paymentMethodSetups.filter(theirs).length;
            state.paymentMethods = state.paymentMethods.filter((kept) => !theirs(kept));
            state.paymentMethodSetups = state.paymentMethodSetups.filter((kept) => !theirs(kept));
            const subscriber = state.subscribers.find((kept) => kept.id === row.subscriberId);
            const contact = shrinks ? contactHeldBy(subscriber) : [];
            for (const field of contact) subscriber[field] = null;
            Object.assign(row, {
                closedAt: at,
                claimedAt: null,
                outcome: close.outcome,
                abandonedBecause: shrinks ? null : close.because,
                customers: [],
                forgotten: shrinkForgottenColumn({
                    contact,
                    paymentMethods,
                    paymentMethodSetups,
                    notices: shrinks ? close.notices : 0,
                    customers,
                }),
            });
            return shrinkRecordOf(row);
        },
        async begin(subscriberId, customers, at) {
            if (liveLinkOf(subscriberId)) return 'tenant-linked';
            const open = state.subscriberShrinks.some(
                (row) => row.subscriberId === subscriberId && row.closedAt === null,
            );
            if (open) return 'under-way';
            const row = {
                id: nextId('shrink'),
                subscriberId,
                startedAt: at,
                claimedAt: null,
                closedAt: null,
                outcome: null,
                abandonedBecause: null,
                customers: gatewayCustomersColumn(customers),
                forgotten: null,
                attempts: 0,
                lastFailureCode: null,
                lastFailureAt: null,
            };
            refuseARowForAJoinedSubscriber('subscriber_shrinks', subscriberId);
            state.subscriberShrinks.push(row);
            return shrinkRecordOf(row);
        },
        async claim(id, at, staleBefore) {
            const row = openShrink(id);
            if (!row || (row.claimedAt !== null && row.claimedAt >= staleBefore)) return null;
            row.claimedAt = at;
            return shrinkRecordOf(row);
        },
        async release(id, claimedAt) {
            const row = openShrink(id);
            if (row?.claimedAt?.getTime() === claimedAt.getTime()) row.claimedAt = null;
        },
        async markCustomerForgotten(id, gatewayAccount, customerRef, at) {
            const row = openShrink(id);
            if (!row) return;
            const customers = withCustomerForgotten(
                shrinkRecordOf(row).customers,
                gatewayAccount,
                customerRef,
                at,
            );
            if (customers) row.customers = gatewayCustomersColumn(customers);
        },
        async recordFailure(id, failure) {
            const row = openShrink(id);
            if (!row) return;
            Object.assign(row, {
                lastFailureCode: failure.code,
                lastFailureAt: failure.at,
                attempts: row.attempts + 1,
            });
        },
        async findOpen(subscriberId) {
            const row = state.subscriberShrinks.find(
                (candidate) =>
                    candidate.subscriberId === subscriberId && candidate.closedAt === null,
            );
            return row ? shrinkRecordOf(row) : null;
        },
        async listFor(subscriberId) {
            return state.subscriberShrinks
                .filter((row) => row.subscriberId === subscriberId)
                .sort((a, b) => b.startedAt - a.startedAt || (a.id < b.id ? 1 : -1))
                .map(shrinkRecordOf);
        },
    };
    const tenantDeletions = {
        async begin(record) {
            if (state.tenantDeletions.some((row) => row.tenantId === record.tenantId)) return null;
            const row = {
                id: nextId('deletion'),
                ...structuredClone(record),
                heldPastDay: structuredClone(record.heldPastDay ?? null),
                byOperator: structuredClone(record.byOperator ?? null),
                stores: record.stores.map(({ store, position }) => ({
                    store,
                    position,
                    countedAt: null,
                    counts: [],
                    erasedAt: null,
                })),
                commercialBefore: null,
                commercialAfter: null,
                claimedAt: null,
                attempts: 0,
                lastFailure: null,
                halt: null,
                resumptions: [],
                closedAt: null,
            };
            refuseAHoldTheDatabaseWould('subscriber_tenant_deletions', row.heldPastDay);
            refuseAnOperatorsDeletionTheDatabaseWould(row.byOperator);
            refuseARowForAJoinedSubscriber('subscriber_tenant_deletions', row.subscriberId);
            state.tenantDeletions.push(row);
            return deletionRecordOf(row);
        },
        async findForTenants(tenantIds) {
            return rowsSeenOn(state.tenantDeletions)
                .filter((row) => tenantIds.includes(row.tenantId))
                .map(deletionRecordOf);
        },
        async findForSubscriber(subscriberId) {
            return rowsSeenOn(state.tenantDeletions)
                .filter((row) => row.subscriberId === subscriberId)
                .sort((a, b) => b.startedAt - a.startedAt || (a.id < b.id ? 1 : -1))
                .map(deletionRecordOf);
        },
        async claim(id, now, staleBefore) {
            const row = openDeletion(id);
            if (!row || row.halt !== null) return null;
            if (row.claimedAt !== null && row.claimedAt >= staleBefore) return null;
            row.claimedAt = now;
            return deletionRecordOf(row);
        },
        async renew(id, claimedAt, now) {
            const row = openDeletion(id);
            if (row?.claimedAt?.getTime() !== claimedAt.getTime()) return false;
            row.claimedAt = now;
            return true;
        },
        async release(id, claimedAt) {
            const row = openDeletion(id);
            if (row?.claimedAt?.getTime() === claimedAt.getTime()) row.claimedAt = null;
        },
        async recordCounts(id, name, counts, at) {
            const store = deletionStore(id, name);
            if (!store || store.countedAt !== null) return;
            Object.assign(store, { countedAt: at, counts: structuredClone([...counts]) });
        },
        async recordErased(id, name, at) {
            const store = deletionStore(id, name);
            if (store && store.erasedAt === null) store.erasedAt = at;
        },
        async recordCommercial(id, which, counts) {
            const row = state.tenantDeletions.find((candidate) => candidate.id === id);
            if (!row) return;
            row[which === 'before' ? 'commercialBefore' : 'commercialAfter'] = { ...counts };
        },
        async recordFailure(id, failure, halt) {
            const row = state.tenantDeletions.find((candidate) => candidate.id === id);
            if (!row) return;
            Object.assign(row, {
                lastFailure: { ...failure },
                attempts: row.attempts + 1,
                halt: halt ?? row.halt,
            });
        },
        async resume(id, haltedAt, at, accepted, tx) {
            const [seen] = rowsSeenOn(state.tenantDeletions, tx).filter((row) => row.id === id);
            if (!seen || seen.closedAt !== null || seen.halt === null) return false;
            if (seen.lastFailure?.at.getTime() !== haltedAt.getTime()) return false;
            if (accepted) refuseAReasonTheDatabaseWould(accepted.reason);
            const row = state.tenantDeletions.find((candidate) => candidate.id === id);
            const resumption = { at, lossAccepted: structuredClone(accepted) };
            changeOn(
                row,
                {
                    halt: null,
                    lastFailure: null,
                    claimedAt: null,
                    resumptions: [...row.resumptions, resumption],
                },
                tx,
            );
            return true;
        },
        async close(id, at) {
            const row = openDeletion(id);
            if (!row) return false;
            row.closedAt = at;
            return true;
        },
        async countCommercialRecord(subscriberId) {
            const of = (rows) => rows.filter((row) => row.subscriberId === subscriberId).length;
            return {
                subscriber: state.subscribers.filter((row) => row.id === subscriberId).length,
                contracts: of(state.contracts),
                charges: of(state.ledgerEntries),
                invoices: of(state.invoices),
                payments: of(state.payments),
                credits: of(state.credits),
            };
        },
    };

    /** Retirement announcements, kept as they were announced. */
    const versionRetirements = {
        async create(data) {
            const row = { id: nextId('retirement'), ...structuredClone(data) };
            state.versionRetirements.push(row);
            return structuredClone(row);
        },
        async list() {
            return structuredClone(
                [...state.versionRetirements].sort(
                    (a, b) => b.announcedAt - a.announcedAt || (a.id < b.id ? 1 : -1),
                ),
            );
        },
        async findById(id) {
            const row = state.versionRetirements.find((candidate) => candidate.id === id);
            return row ? structuredClone(row) : null;
        },
    };

    /** Add-on retirement announcements, kept as they were announced. */
    const bundleVersionRetirements = {
        async create(data) {
            const row = { id: nextId('bundle-retirement'), ...structuredClone(data) };
            state.bundleVersionRetirements.push(row);
            return structuredClone(row);
        },
        async list() {
            return structuredClone(
                [...state.bundleVersionRetirements].sort(
                    (a, b) => b.announcedAt - a.announcedAt || (a.id < b.id ? 1 : -1),
                ),
            );
        },
        async findById(id) {
            const row = state.bundleVersionRetirements.find((candidate) => candidate.id === id);
            return row ? structuredClone(row) : null;
        },
    };

    /** Feature withdrawals: a feature has at most one not lifted, as the partial unique index holds it. */
    const featureWithdrawals = {
        async create(data) {
            const open = state.featureWithdrawals.some(
                (row) => row.featureKey === data.featureKey && row.liftedFrom === null,
            );
            if (open) return null;
            const row = {
                id: nextId('withdrawal'),
                ...structuredClone(data),
                liftedFrom: null,
                liftedAt: null,
                liftedBy: null,
                toldAt: null,
            };
            state.featureWithdrawals.push(row);
            return structuredClone(row);
        },
        async list() {
            return structuredClone(
                [...state.featureWithdrawals].sort(
                    (a, b) => b.announcedAt - a.announcedAt || (a.id < b.id ? 1 : -1),
                ),
            );
        },
        async findById(id) {
            const row = state.featureWithdrawals.find((candidate) => candidate.id === id);
            return row ? structuredClone(row) : null;
        },
        async lift(id, lift) {
            const row = state.featureWithdrawals.find((candidate) => candidate.id === id);
            if (!row || row.liftedFrom !== null) return null;
            Object.assign(row, structuredClone(lift));
            return structuredClone(row);
        },
        async markTold(id, at) {
            const row = state.featureWithdrawals.find((candidate) => candidate.id === id);
            if (!row || row.toldAt !== null) return false;
            row.toldAt = new Date(at);
            return true;
        },
    };

    /** A subscription row as the usage read answers it: with its version, and what it scheduled. */
    function usageOf(row) {
        const planVersion = state.planVersions.find((version) => version.id === row.planVersionId);
        return {
            ...structuredClone(row),
            pendingPlan: row.pendingPlan ?? null,
            pendingBillingCycle: row.pendingBillingCycle ?? null,
            pendingEffectiveAt: row.pendingEffectiveAt ?? null,
            pendingChangeVersionId: row.pendingChangeVersionId ?? null,
            billingTimeZone: row.billingTimeZone ?? null,
            pendingAgreement: toContractAgreement(
                {
                    termsVersion: row.pendingTermsVersion,
                    cancellationNoticeDays: row.pendingCancellationNoticeDays,
                    agreedAt: row.pendingAgreedAt,
                },
                `Subscription ${row.id}'s scheduled change`,
            ),
            planVersion: planVersion
                ? {
                      id: planVersion.id,
                      planId: planVersion.planId,
                      version: planVersion.version,
                      publishedAt: planVersion.publishedAt,
                      supersededAt: planVersion.supersededAt,
                      changeNote: null,
                      features: planVersion.features,
                  }
                : null,
        };
    }

    /** The reads a retirement asks: one tenant's subscription, and those on one version, in every tenant. */
    const subscriptionUsage = {
        async findForTenant(tenantId, tx) {
            const row = subscriptionSeenOn(tenantId, tx);
            return row ? usageOf(row) : null;
        },
        async listBoundToVersion(planVersionId) {
            if (!state.planVersions.some((row) => row.id === planVersionId)) return [];
            return state.subscriptions
                .filter((row) => row.planVersionId === planVersionId)
                .map((row) => ({ tenantId: row.tenantId, subscription: usageOf(row) }));
        },
        async listByIds(subscriptionIds) {
            return state.subscriptions
                .filter((row) => subscriptionIds.includes(row.id))
                .sort((a, b) => (a.id < b.id ? -1 : 1))
                .map((row) => ({ tenantId: row.tenantId, subscription: usageOf(row) }));
        },
        async listForTenants(tenantIds) {
            return state.subscriptions
                .filter((row) => tenantIds.includes(row.tenantId))
                .sort((a, b) => (a.id < b.id ? -1 : 1))
                .map((row) => ({ tenantId: row.tenantId, subscription: usageOf(row) }));
        },
        async listCancelled() {
            return state.subscriptions
                .filter((row) => row.canceledAt || row.canceledEffectiveAt)
                .sort((a, b) => (a.id < b.id ? -1 : 1))
                .map((row) => ({
                    tenantId: row.tenantId,
                    subscriptionId: row.id,
                    canceledAt: row.canceledAt ?? null,
                    canceledEffectiveAt: row.canceledEffectiveAt ?? null,
                }));
        },
    };

    /** The notice `id`, while the claim taken at `claimedAt` holds it and it is not delivered. */
    function heldNotice(id, claimedAt) {
        return state.subscriptionNotices.find(
            (row) =>
                row.id === id &&
                row.deliveredAt === null &&
                row.claimedAt !== null &&
                row.claimedAt.getTime() === claimedAt.getTime(),
        );
    }

    // Checkout offers. `consume` decides on the write whether the offer is still
    // open, as a conditional update does, so two callers cannot both consume it.
    const checkoutOfferRepository = {
        async list({ status } = {}) {
            return state.checkoutOffers
                .filter((row) => !status || row.status === status)
                .map((row) => structuredClone(row));
        },
        async findById(id, tx) {
            const row = rowsSeenOn(state.checkoutOffers, tx).find(
                (candidate) => candidate.id === id,
            );
            return row ? structuredClone(row) : null;
        },
        async create(data) {
            const row = {
                id: nextId('offer'),
                planVersionId: null,
                promotionId: null,
                promoCode: null,
                bundles: [],
                bundleVersionIds: [],
                lineItems: [],
                promotionSnapshots: [],
                promoCodeSnapshot: null,
                locale: 'de',
                validUntil: null,
                ...structuredClone(data),
                status: 'open',
                consumedAt: null,
                createdAt: FIXED_NOW.toISOString(),
                updatedAt: FIXED_NOW.toISOString(),
            };
            state.checkoutOffers.push(row);
            return structuredClone(row);
        },
        async update(id, data) {
            const row = state.checkoutOffers.find((candidate) => candidate.id === id);
            if (!row || row.status !== 'open')
                throw new Error(`Checkout offer '${id}' is not open.`);
            Object.assign(row, structuredClone(data));
            return structuredClone(row);
        },
        async consume(id, tx) {
            const row = state.checkoutOffers.find((candidate) => candidate.id === id);
            if (!row || row.status !== 'open') {
                throw new Error(`Checkout offer '${id}' has already been consumed.`);
            }
            changeOn(row, { status: 'consumed', consumedAt: new Date().toISOString() }, tx);
            return structuredClone(row);
        },
    };

    // The subscriber's account. The natural key is checked the way the unique
    // index checks it, and a charge must name a contract line that exists, the
    // way the foreign key does.
    const subscriberLedgerRepository = {
        // No lock: the harness declares no pessimistic locking.
        async holdAccount() {},
        async recordCharges(charges) {
            const keyOf = (c) =>
                [
                    c.subscriptionId,
                    c.source,
                    c.sourceRef,
                    c.periodStart.toISOString(),
                    c.origin,
                ].join('|');
            for (const charge of charges) {
                if (!state.contractLines.some((line) => line.id === charge.contractLineItemId)) {
                    throw new Error(`contract line '${charge.contractLineItemId}' does not exist`);
                }
                const corrected = charge.correction?.chargeId;
                if (
                    corrected !== undefined &&
                    !state.ledgerEntries.some((entry) => entry.id === corrected)
                ) {
                    throw new Error(`charge '${corrected}' a correction names does not exist`);
                }
            }
            const named = correctedChargeIdsOf(charges);
            assertCorrectionsFitTheirCharges(
                charges,
                state.ledgerEntries
                    .filter((entry) => named.includes(entry.id))
                    .map(toSubscriberChargeRecord),
            );
            // Every charge is shaped before any is written, as one statement would be.
            const shaped = charges.map((charge) => [charge, subscriberChargeColumns(charge)]);
            const written = [];
            for (const [charge, columns] of shaped) {
                if (state.ledgerEntries.some((entry) => keyOf(entry) === keyOf(charge))) continue;
                const row = { id: nextId('charge'), ...columns, createdAt: FIXED_NOW };
                refuseARowForAJoinedSubscriber('subscriber_ledger_entries', row.subscriberId);
                state.ledgerEntries.push(row);
                written.push(toSubscriberChargeRecord(row));
            }
            return written;
        },
        async listBySubscription(subscriptionId) {
            return state.ledgerEntries
                .filter((entry) => entry.subscriptionId === subscriptionId)
                .sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime())
                .map(toSubscriberChargeRecord);
        },
        async listBySubscriber(subscriberId) {
            return state.ledgerEntries
                .filter((entry) => entry.subscriberId === subscriberId)
                .sort(
                    (a, b) =>
                        a.periodStart.getTime() - b.periodStart.getTime() ||
                        (a.subscriptionId < b.subscriptionId ? -1 : 1),
                )
                .map(toSubscriberChargeRecord);
        },
    };

    // The invoices. A line must name a charge that exists, the way the foreign
    // key does, and a charge stands on one line per step of its chain, the way
    // the unique index keeps it; both are checked before anything is written,
    // so a refused invoice leaves its number undrawn.
    /** By issue date, then by number within its year. */
    const byRegisterOrder = (a, b) =>
        (a.issueDate < b.issueDate ? -1 : a.issueDate > b.issueDate ? 1 : 0) ||
        a.numberYear - b.numberYear ||
        a.numberSequence - b.numberSequence;
    /** The invoice rows issued on the days of `range`, both included. */
    const issuedWithin = (range) =>
        state.invoices.filter((row) => row.issueDate >= range.from && row.issueDate <= range.until);
    const invoiceRead = (row) => {
        const cancellation = state.cancellations.find(
            (each) => each.cancellationInvoiceId === row.id || each.replacementInvoiceId === row.id,
        );
        const cancelled =
            cancellation &&
            state.invoices.find((each) => each.id === cancellation.cancelledInvoiceId);
        return toSubscriptionInvoiceRecord(
            row,
            state.invoiceLines.filter((line) => line.invoiceId === row.id),
            cancellation ? { cancellation, cancelled } : null,
        );
    };
    /** Whether an invoice is cancelled, or is a cancellation invoice: either owes nothing. */
    const correctedStateOf = (invoiceId) => ({
        cancelled: state.cancellations.some((row) => row.cancelledInvoiceId === invoiceId),
        isCancellation: state.cancellations.some((row) => row.cancellationInvoiceId === invoiceId),
    });
    /**
     * The invoice that stands in the chain of `invoiceId`: itself where it is
     * not cancelled, otherwise the replacement of its cancellation, followed
     * on; `null` where a cancellation left none.
     */
    const standingInvoiceIdOf = (invoiceId) => {
        let standing = invoiceId;
        for (;;) {
            const cancellation = state.cancellations.find(
                (row) => row.cancelledInvoiceId === standing,
            );
            if (!cancellation) return standing;
            if (cancellation.replacementInvoiceId === null) return null;
            standing = cancellation.replacementInvoiceId;
        }
    };
    /** The ids of every invoice of the chain `invoiceId` belongs to. */
    const chainInvoiceIdsOf = (invoiceId) => {
        const chainId = state.invoices.find((row) => row.id === invoiceId)?.chainId;
        return new Set(
            state.invoices.filter((row) => row.chainId === chainId).map((row) => row.id),
        );
    };
    /** Refuses `invoice` before anything is written where a line could not be written at `chainStep`. */
    const refuseUnwritableLines = (invoice, chainStep) => {
        for (const line of invoice.lines) {
            if (!state.ledgerEntries.some((entry) => entry.id === line.chargeId)) {
                throw new Error(`charge '${line.chargeId}' does not exist`);
            }
        }
        const taken = invoice.lines.find((line) =>
            state.invoiceLines.some(
                (written) => written.chargeId === line.chargeId && written.chainStep === chainStep,
            ),
        );
        if (taken) throw subscriptionInvoiceChargeInvoiced(taken.chargeId);
        // The foreign key from a correction's line to the line of its invoice it names.
        for (const line of invoice.lines) {
            const corrects = line.correctsPosition ?? null;
            if (corrects !== null && !invoice.lines.some((other) => other.position === corrects)) {
                throw new Error(
                    `line ${line.position} names position ${corrects}, which its invoice does not have`,
                );
            }
        }
        // Shaped before anything is written, as one statement would be.
        for (const line of invoice.lines)
            subscriptionInvoiceLineColumns(line, 'unwritten', chainStep);
    };
    /** Draws the invoice's number and writes it with its lines where `placed` puts it. */
    const writeInvoice = (invoice, placed) => {
        const numberSequence = (state.invoiceNumbers[invoice.numberYear] ?? 0) + 1;
        const number = formatInvoiceNumber(
            invoice.numberPrefix,
            invoice.numberYear,
            numberSequence,
        );
        state.invoiceNumbers[invoice.numberYear] = numberSequence;
        const row = {
            ...subscriptionInvoiceColumns(invoice, { ...placed, number, numberSequence }),
            createdAt: FIXED_NOW,
        };
        refuseARowForAJoinedSubscriber('subscription_invoices', row.subscriberId);
        state.invoices.push(row);
        for (const line of invoice.lines) {
            state.invoiceLines.push({
                id: nextId('invoice-line'),
                ...subscriptionInvoiceLineColumns(line, row.id, placed.chainStep),
            });
        }
        return row;
    };
    // A correction is invoiced by the cancellation that wrote it, never by the run.
    const uninvoiced = () =>
        state.ledgerEntries
            .filter((entry) => !state.invoiceLines.some((line) => line.chargeId === entry.id))
            .filter((entry) => entry.origin !== 'correction')
            .map(toSubscriberChargeRecord);
    /**
     * The writes that carry a rendered file to its archive and on to the mail,
     * each on the guard the port names — an invoice's document and a
     * contract's confirmation keep the same ones. `rowsOf` is read on every
     * call, because a reset replaces the state.
     */
    const renderingMarks = ({ rowsOf, key, changed }) => {
        const rowOf = (id) => rowsOf().find((candidate) => candidate[key] === id);
        const byId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
        return {
            async recordRendering(id, rendering) {
                let row = rowOf(id);
                if (!row) {
                    row = {
                        [key]: id,
                        ...rendering,
                        archivedAt: null,
                        deliveryClaimedAt: null,
                        deliveredAt: null,
                        deliveredTo: null,
                    };
                    rowsOf().push(row);
                }
                if (row.checksum !== rendering.checksum) {
                    throw changed(id, row.checksum, rendering.checksum);
                }
                return structuredClone(row);
            },
            writes: {
                async replaceRendering(id, rendering, replaced) {
                    const row = rowOf(id);
                    if (!row || row.checksum !== replaced || row.archivedAt !== null) return null;
                    Object.assign(row, rendering);
                    return structuredClone(row);
                },
                async markArchived(id, at, checksum) {
                    const row = rowOf(id);
                    if (!row || row.checksum !== checksum || row.archivedAt !== null) return false;
                    row.archivedAt = at;
                    return true;
                },
                async claimDelivery(id, at, staleBefore) {
                    const row = rowOf(id);
                    if (!row || row.archivedAt === null || row.deliveredAt !== null) return false;
                    if (row.deliveryClaimedAt !== null && row.deliveryClaimedAt >= staleBefore) {
                        return false;
                    }
                    row.deliveryClaimedAt = at;
                    return true;
                },
                async markDelivered(id, { claimedAt, at, to }) {
                    const row = rowOf(id);
                    if (!row || row.archivedAt === null || row.deliveredAt !== null) return false;
                    if (row.deliveryClaimedAt?.getTime() !== claimedAt.getTime()) return false;
                    Object.assign(row, { deliveredAt: at, deliveredTo: to });
                    return true;
                },
                async releaseDelivery(id, claimedAt) {
                    const row = rowOf(id);
                    if (!row || row.deliveredAt !== null) return;
                    if (row.deliveryClaimedAt?.getTime() === claimedAt.getTime()) {
                        row.deliveryClaimedAt = null;
                    }
                },
            },
            async find(id) {
                const row = rowOf(id);
                return row ? structuredClone(row) : null;
            },
            /** Of `ids`, those whose file the archive has not confirmed, page by page. */
            awaiting(ids, { limit, after }) {
                return ids
                    .filter((id) => after === undefined || id > after)
                    .filter((id) => !rowOf(id) || rowOf(id).archivedAt === null)
                    .sort(byId)
                    .slice(0, limit);
            },
            async awaitingDelivery({ limit, after }, isDue = () => true) {
                return rowsOf()
                    .filter((row) => row.archivedAt !== null && row.deliveredAt === null)
                    .map((row) => row[key])
                    .filter((id) => isDue(id) && (after === undefined || id > after))
                    .sort(byId)
                    .slice(0, limit);
            },
        };
    };
    const invoiceDocuments = renderingMarks({
        rowsOf: () => state.invoiceDocuments,
        key: 'invoiceId',
        changed: subscriptionInvoiceDocumentChanged,
    });

    const subscriptionInvoiceRepository = {
        async listSubscriptionsWithUninvoicedCharges({ limit, after }) {
            const groups = Map.groupBy(uninvoiced(), (charge) =>
                [charge.subscriptionId, charge.contractId, charge.bookedAt.toISOString()].join('|'),
            );
            const due = new Set();
            for (const charges of groups.values()) {
                if (charges.some((charge) => charge.amountNet !== 0)) {
                    due.add(charges[0].subscriptionId);
                }
            }
            return [...due]
                .filter((subscriptionId) => after === undefined || subscriptionId > after)
                .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
                .slice(0, limit);
        },
        async listUninvoicedCharges(subscriptionId) {
            return uninvoiced()
                .filter((charge) => charge.subscriptionId === subscriptionId)
                .sort((a, b) => a.periodStart.getTime() - b.periodStart.getTime());
        },
        async issue(invoice) {
            refuseUnwritableLines(invoice, 0);
            const id = nextId('invoice');
            return invoiceRead(writeInvoice(invoice, { id, chainId: id, chainStep: 0 }));
        },
        async findById(id) {
            const row = state.invoices.find((candidate) => candidate.id === id);
            return row ? invoiceRead(row) : null;
        },
        async holdChain(invoiceId) {
            const head = state.invoices.find((row) => row.id === invoiceId);
            if (!head) return null;
            const invoices = state.invoices
                .filter((row) => row.chainId === head.chainId)
                .sort((a, b) => a.chainStep - b.chainStep);
            const ids = new Set(invoices.map((row) => row.id));
            return subscriptionInvoiceChainOf(
                invoices.map(invoiceRead),
                state.cancellations
                    .filter((row) => ids.has(row.cancelledInvoiceId))
                    .map(toSubscriptionInvoiceCancellationRecord),
            );
        },
        async issueCancellation(write) {
            const cancelled = state.invoices.find((row) => row.id === write.cancelledInvoiceId);
            if (!cancelled) throw new Error(`invoice '${write.cancelledInvoiceId}' does not exist`);
            if (state.cancellations.some((row) => row.cancelledInvoiceId === cancelled.id)) {
                throw subscriptionInvoiceAlreadyCancelled(cancelled.number);
            }
            refuseUnwritableLines(write.cancellation, cancelled.chainStep + 1);
            if (write.replacement)
                refuseUnwritableLines(write.replacement, cancelled.chainStep + 2);
            const cancellation = writeInvoice(write.cancellation, {
                id: nextId('invoice'),
                chainId: cancelled.chainId,
                chainStep: cancelled.chainStep + 1,
            });
            const replacement =
                write.replacement &&
                writeInvoice(write.replacement, {
                    id: nextId('invoice'),
                    chainId: cancelled.chainId,
                    chainStep: cancelled.chainStep + 2,
                });
            const row = subscriptionInvoiceCancellationColumns(write, {
                id: nextId('cancellation'),
                cancellationInvoiceId: cancellation.id,
                replacementInvoiceId: replacement?.id ?? null,
            });
            state.cancellations.push(row);
            return {
                cancellation: toSubscriptionInvoiceCancellationRecord(row),
                cancellationInvoice: invoiceRead(cancellation),
                replacement: replacement && invoiceRead(replacement),
            };
        },
        async findCancellation(invoiceId) {
            const row =
                state.cancellations.find((each) => each.cancelledInvoiceId === invoiceId) ??
                state.cancellations.find(
                    (each) =>
                        each.cancellationInvoiceId === invoiceId ||
                        each.replacementInvoiceId === invoiceId,
                );
            return row ? toSubscriptionInvoiceCancellationRecord(row) : null;
        },
        async findCancellationById(cancellationId) {
            const row = state.cancellations.find((each) => each.id === cancellationId);
            return row ? toSubscriptionInvoiceCancellationRecord(row) : null;
        },
        async listCancellations(invoiceIds) {
            return state.cancellations
                .filter(
                    (each) =>
                        invoiceIds.includes(each.cancelledInvoiceId) ||
                        invoiceIds.includes(each.cancellationInvoiceId) ||
                        invoiceIds.includes(each.replacementInvoiceId),
                )
                .map(toSubscriptionInvoiceCancellationRecord);
        },
        async listBySubscriber(subscriberId) {
            return state.invoices
                .filter((row) => row.subscriberId === subscriberId)
                .sort((a, b) => b.numberYear - a.numberYear || b.numberSequence - a.numberSequence)
                .map(invoiceRead);
        },
        async listIssued(range, { limit, after }) {
            const named =
                after === undefined ? undefined : state.invoices.find((row) => row.id === after);
            const following = issuedWithin(range)
                .filter((row) => !named || byRegisterOrder(row, named) > 0)
                .sort(byRegisterOrder);
            return {
                invoices: following.slice(0, limit).map((row) => {
                    const cancellation = state.cancellations.find(
                        (each) => each.cancelledInvoiceId === row.id,
                    );
                    const cancelledBy =
                        cancellation &&
                        state.invoices.find(
                            (each) => each.id === cancellation.cancellationInvoiceId,
                        );
                    return {
                        invoice: invoiceRead(row),
                        cancelledBy: cancelledBy
                            ? { invoiceId: cancelledBy.id, number: cancelledBy.number }
                            : null,
                    };
                }),
                hasMore: following.length > limit,
            };
        },
        async listIssuedAmounts(range) {
            return issuedWithin(range).map(toIssuedInvoiceAmounts);
        },
        async findByNumber(number) {
            const row = state.invoices.find((candidate) => candidate.number === number);
            return row ? invoiceRead(row) : null;
        },
        async findByIds(ids) {
            return state.invoices.filter((row) => ids.includes(row.id)).map(invoiceRead);
        },
        async listIssuedNumberPrefixes() {
            return [...new Set(state.invoices.map((row) => row.numberPrefix))].sort().slice(0, 2);
        },
        async issuedOperations() {
            return documentOperationsOf(state.invoices.map((row) => row.testOperation));
        },
        async recordRendering(invoiceId, rendering) {
            if (!state.invoices.some((row) => row.id === invoiceId)) {
                throw new Error(`invoice '${invoiceId}' does not exist`);
            }
            return invoiceDocuments.recordRendering(invoiceId, rendering);
        },
        ...invoiceDocuments.writes,
        findDocument: invoiceDocuments.find,
        async findDocuments(invoiceIds) {
            const found = await Promise.all(invoiceIds.map((id) => invoiceDocuments.find(id)));
            return found.filter((document) => document !== null);
        },
        async listAwaitingDocument(page) {
            return invoiceDocuments.awaiting(
                state.invoices.map((row) => row.id),
                page,
            );
        },
        listAwaitingDelivery: invoiceDocuments.awaitingDelivery,
        async listArchivedDocuments(invoiceIds) {
            const archived = new Set(
                state.invoiceDocuments
                    .filter((row) => row.archivedAt !== null)
                    .map((row) => row.invoiceId),
            );
            return [...new Set(invoiceIds)].filter((id) => archived.has(id)).sort();
        },
    };

    // The archive: a file per invoice, written once, as the table's triggers keep it.
    const invoiceArchive = {
        async store(document) {
            if (!state.invoices.some((row) => row.id === document.invoiceId)) {
                throw new Error(`invoice '${document.invoiceId}' does not exist`);
            }
            const stored = state.invoiceArchive.find((row) => row.invoiceId === document.invoiceId);
            if (!stored) {
                state.invoiceArchive.push(structuredClone(document));
                return;
            }
            if (stored.checksum !== document.checksum) {
                throw subscriptionInvoiceDocumentChanged(
                    document.invoiceId,
                    stored.checksum,
                    document.checksum,
                );
            }
        },
        async read(invoiceId) {
            const row = state.invoiceArchive.find((candidate) => candidate.invoiceId === invoiceId);
            return row ? toArchivedInvoiceDocument(structuredClone(row)) : null;
        },
        // Nothing in memory changes a file it keeps.
        async protectionProblem() {
            return null;
        },
    };

    // The terms: one file per version, written once, as the table's triggers keep it.
    const termsArchive = {
        async store(terms) {
            const stored = state.termsVersions.find((row) => row.version === terms.version);
            if (!stored) {
                state.termsVersions.push(structuredClone(terms));
                return;
            }
            if (stored.checksum !== terms.checksum) {
                throw termsVersionChanged(terms.version, stored.checksum, terms.checksum);
            }
        },
        async read(version) {
            const row = state.termsVersions.find((candidate) => candidate.version === version);
            return row ? toArchivedTermsVersion(structuredClone(row)) : null;
        },
        // Nothing in memory changes a version it keeps.
        async protectionProblem() {
            return null;
        },
    };

    // A contract's confirmation: the writes of an invoice's document, keyed by
    // its contract, over the contracts due one.
    const confirmations = renderingMarks({
        rowsOf: () => state.contractConfirmations,
        key: 'contractId',
        changed: contractConfirmationChanged,
    });
    const isDueAConfirmation = (contractId) => !state.contractsDueNoConfirmation.has(contractId);
    const contractConfirmationRepository = {
        async recordRendering(contractId, rendering) {
            if (!state.contracts.some((row) => row.id === contractId)) {
                throw new Error(`contract '${contractId}' does not exist`);
            }
            return confirmations.recordRendering(contractId, rendering);
        },
        ...confirmations.writes,
        // The file's columns alone: the operation recorded with the first rendering stays.
        async replaceRendering(contractId, rendering, replaced) {
            const { checksum, mediaType, fileName, size, renderedAt } = rendering;
            const file = { checksum, mediaType, fileName, size, renderedAt };
            return confirmations.writes.replaceRendering(contractId, file, replaced);
        },
        find: confirmations.find,
        async recordedOperations() {
            return documentOperationsOf(
                state.contractConfirmations.map((row) => row.testOperation),
            );
        },
        async listAwaitingConfirmation(page) {
            const due = state.contracts.map((row) => row.id).filter(isDueAConfirmation);
            return confirmations.awaiting(due, page);
        },
        listAwaitingDelivery: (page) => confirmations.awaitingDelivery(page, isDueAConfirmation),
        async listStandings(contractIds) {
            const standings = [];
            for (const contractId of [...new Set(contractIds)].sort()) {
                if (!state.contracts.some((row) => row.id === contractId)) continue;
                standings.push({
                    contractId,
                    due: isDueAConfirmation(contractId),
                    confirmation: await confirmations.find(contractId),
                });
            }
            return standings;
        },
    };

    // Its file, one per contract, written once, as the table's triggers keep it.
    const contractConfirmationArchive = {
        async store(confirmation) {
            if (!state.contracts.some((row) => row.id === confirmation.contractId)) {
                throw new Error(`contract '${confirmation.contractId}' does not exist`);
            }
            const archive = state.contractConfirmationArchive;
            const stored = archive.find((row) => row.contractId === confirmation.contractId);
            if (!stored) {
                archive.push(structuredClone(confirmation));
            } else if (stored.checksum !== confirmation.checksum) {
                throw contractConfirmationChanged(
                    confirmation.contractId,
                    stored.checksum,
                    confirmation.checksum,
                );
            }
        },
        async read(contractId) {
            const row = state.contractConfirmationArchive.find(
                (candidate) => candidate.contractId === contractId,
            );
            return row ? toArchivedContractConfirmation(structuredClone(row)) : null;
        },
        // Nothing in memory changes a confirmation it keeps.
        async protectionProblem() {
            return null;
        },
    };

    // The attempts to collect an invoice: one open, and none after one
    // succeeded, decided in one synchronous step as the indexes decide it.
    const unsettled = new Set(UNSETTLED_COLLECTION_STATUSES);
    /** The attempts what follows is decided for: a failure, and a reversal. */
    const followedUp = new Set(FOLLOWED_UP_COLLECTION_STATUSES);
    /**
     * What is still pursued of the invoice: what it owes after what is settled
     * against it — nothing where it is cancelled or a cancellation invoice —,
     * less what stands written off of it.
     */
    const pursuedOf = (invoice) =>
        stillPursuedOf(
            owedByInvoice(
                Number(invoice.totalGross),
                state.settlements
                    .filter((row) => row.invoiceId === invoice.id)
                    .map(settledAmountOf),
                correctedStateOf(invoice.id),
            ),
            state.writeOffs
                .filter((row) => row.invoiceId === invoice.id)
                .map((row) => toInvoiceWriteOffRecord(structuredClone(row))),
        );
    /** Whether something of the invoice is still pursued. */
    const stillOwes = (invoice) => pursuedOf(invoice) > 0;
    /**
     * Whether another invoice of `invoiceId`'s chain holds an attempt with
     * `paymentMethodId` back: one of its attempts is on its way, or a reversal
     * was made on that payment method.
     */
    const heldBackByItsChain = (invoiceId, paymentMethodId) => {
        const chain = chainInvoiceIdsOf(invoiceId);
        return state.invoiceCollections.some(
            (row) =>
                row.invoiceId !== invoiceId &&
                chain.has(row.invoiceId) &&
                (unsettled.has(row.status) ||
                    (row.status === 'REVERSED' && row.paymentMethodId === paymentMethodId)),
        );
    };
    const writeNextCollection = (invoiceId, refuses, columns) => {
        const invoice = state.invoices.find((row) => row.id === invoiceId);
        if (!invoice) {
            throw new Error(`invoice '${invoiceId}' does not exist`);
        }
        const owed = pursuedOf(invoice);
        if (owed <= 0) return null;
        const earlier = state.invoiceCollections.filter((row) => row.invoiceId === invoiceId);
        if (refuses(earlier)) return null;
        const written = columns(lastCollectionOf(earlier) + 1, owed);
        if (heldBackByItsChain(invoiceId, written.paymentMethodId)) return null;
        const row = {
            id: nextId('collection'),
            ...written,
            paymentRef: null,
            failureReason: null,
            failureCode: null,
            resolvedAt: null,
            announcedAt: null,
            followedUpAt: null,
        };
        state.invoiceCollections.push(row);
        return toInvoiceCollectionRecord(structuredClone(row));
    };
    const pageOf = (ids, { limit, after }) =>
        ids
            .filter((id) => after === undefined || id > after)
            .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
            .slice(0, limit);
    const invoiceCollectionRepository = {
        async listDue(today, page) {
            const due = state.invoices.filter((invoice) => {
                const document = state.invoiceDocuments.find((row) => row.invoiceId === invoice.id);
                const chain = chainInvoiceIdsOf(invoice.id);
                const entered = state.paymentMethods.some(
                    (method) =>
                        method.subscriberId === invoice.subscriberId && method.status === 'ACTIVE',
                );
                return (
                    (invoice.payment !== null || entered) &&
                    stillOwes(invoice) &&
                    document?.deliveredAt &&
                    (invoice.collectionDate === null || invoice.collectionDate <= today) &&
                    !state.invoiceCollections.some((row) => row.invoiceId === invoice.id) &&
                    !correctedStateOf(invoice.id).cancelled &&
                    !state.invoiceCollections.some(
                        (row) => chain.has(row.invoiceId) && unsettled.has(row.status),
                    )
                );
            });
            return pageOf(
                due.map((invoice) => invoice.id),
                page,
            );
        },
        async startAttempt(attempt) {
            return writeNextCollection(attempt.invoiceId, refusesFirstAttempt, (number, amount) =>
                invoiceCollectionColumns(attempt, number, amount),
            );
        },
        async plan(plan) {
            return writeNextCollection(
                plan.invoiceId,
                (earlier) => refusesPlannedAttempt(earlier, plan.after),
                (number, amount) => plannedCollectionColumns(plan, number, amount),
            );
        },
        async announce(id, collectOn, at) {
            const row = state.invoiceCollections.find((candidate) => candidate.id === id);
            if (!row || row.status !== 'SCHEDULED' || row.announcedAt !== null) return false;
            Object.assign(row, { collectOn, announcedAt: at });
            return true;
        },
        async submitPlanned(id, at) {
            const row = state.invoiceCollections.find((candidate) => candidate.id === id);
            if (!row || row.status !== 'SCHEDULED') return null;
            if (!stillOwes(state.invoices.find((invoice) => invoice.id === row.invoiceId))) {
                return null;
            }
            Object.assign(row, { status: 'SUBMITTED', submittedAt: at, heldAt: at });
            return sentCollectionOf(toInvoiceCollectionRecord(structuredClone(row)));
        },
        async withdraw(id, at) {
            const row = state.invoiceCollections.find((candidate) => candidate.id === id);
            if (!row || row.status !== 'SCHEDULED') return false;
            Object.assign(row, { status: 'WITHDRAWN', resolvedAt: at });
            return true;
        },
        async listPlanned(page) {
            return pageOf(
                state.invoiceCollections
                    .filter((row) => row.status === 'SCHEDULED')
                    .map((row) => row.id),
                page,
            );
        },
        async listToFollowUp(page) {
            return pageOf(
                state.invoiceCollections
                    .filter((row) => followedUp.has(row.status) && row.followedUpAt === null)
                    .map((row) => row.id),
                page,
            );
        },
        async listCollectableAgain(page) {
            const collectable = state.invoices.filter((invoice) => {
                const last = state.invoiceCollections
                    .filter((row) => row.invoiceId === invoice.id)
                    .sort((a, b) => b.attempt - a.attempt)[0];
                const inUse = state.paymentMethods.find(
                    (method) =>
                        method.subscriberId === invoice.subscriberId && method.status === 'ACTIVE',
                );
                const chain = chainInvoiceIdsOf(invoice.id);
                return (
                    last !== undefined &&
                    inUse !== undefined &&
                    (last.status === 'WITHDRAWN' ||
                        (followedUp.has(last.status) && last.followedUpAt !== null)) &&
                    inUse.id !== last.paymentMethodId &&
                    !state.invoiceCollections.some(
                        (row) =>
                            chain.has(row.invoiceId) &&
                            row.status === 'REVERSED' &&
                            (row.followedUpAt === null || row.paymentMethodId === inUse.id),
                    ) &&
                    stillOwes(invoice)
                );
            });
            return pageOf(
                collectable.map((invoice) => invoice.id),
                page,
            );
        },
        async markFollowedUp(id, at) {
            const row = state.invoiceCollections.find((candidate) => candidate.id === id);
            if (!row || !followedUp.has(row.status) || row.followedUpAt !== null) return false;
            row.followedUpAt = at;
            return true;
        },
        async markReversed(id, at) {
            const row = state.invoiceCollections.find((candidate) => candidate.id === id);
            if (!row || !REVERSIBLE_COLLECTION_STATUSES.includes(row.status)) return false;
            Object.assign(row, { status: 'REVERSED', resolvedAt: at, followedUpAt: null });
            return true;
        },
        async recordOutcome(id, outcome, at) {
            const row = state.invoiceCollections.find((candidate) => candidate.id === id);
            if (!row) return false;
            if (unsettled.has(row.status)) {
                Object.assign(row, collectionOutcomeColumns(outcome, at));
                return true;
            }
            if (outcome.status !== 'succeeded' || row.status !== 'FAILED') return false;
            const ofInvoice = state.invoiceCollections.filter(
                (other) => other.invoiceId === row.invoiceId,
            );
            for (const planned of ofInvoice.filter((other) => other.status === 'SCHEDULED')) {
                Object.assign(planned, { status: 'WITHDRAWN', resolvedAt: at });
            }
            if (
                ofInvoice.some(
                    (other) =>
                        other.id !== id &&
                        (unsettled.has(other.status) || other.status === 'SUCCEEDED'),
                )
            ) {
                return false;
            }
            Object.assign(row, collectionOutcomeColumns(outcome, at));
            return true;
        },
        async abandonPaid(id, at) {
            const row = state.invoiceCollections.find((candidate) => candidate.id === id);
            if (!row || row.status !== 'SUBMITTED') return 'settled';
            if (stillOwes(state.invoices.find((invoice) => invoice.id === row.invoiceId))) {
                row.heldAt = at;
                return 'resend';
            }
            Object.assign(row, collectionOutcomeColumns(COLLECTION_NOT_SENT_PAID, at));
            return 'abandoned';
        },
        async hold(id, heldBefore, at) {
            const row = state.invoiceCollections.find((candidate) => candidate.id === id);
            if (!row || !unsettled.has(row.status) || row.heldAt >= heldBefore) return false;
            row.heldAt = at;
            return true;
        },
        async listUnsettled({ submittedBefore, pendingBefore }, page) {
            const open = state.invoiceCollections.filter(
                (row) =>
                    (row.status === 'SUBMITTED' && row.heldAt < submittedBefore) ||
                    (row.status === 'PENDING' && row.heldAt < pendingBefore),
            );
            return pageOf(
                open.map((row) => row.id),
                page,
            );
        },
        async findById(id) {
            const row = state.invoiceCollections.find((candidate) => candidate.id === id);
            return row ? toInvoiceCollectionRecord(structuredClone(row)) : null;
        },
        async findByKey(attemptKey) {
            const row = state.invoiceCollections.find(
                (candidate) => candidate.attemptKey === attemptKey,
            );
            return row ? toInvoiceCollectionRecord(structuredClone(row)) : null;
        },
        async accountsInUse() {
            return [
                ...new Set(
                    state.invoiceCollections
                        .filter((row) => unsettled.has(row.status))
                        .map((row) => row.gatewayAccount),
                ),
            ].sort();
        },
        async typesInUse() {
            return openCollectionTypesOf(
                state.invoiceCollections
                    .filter((row) => OPEN_COLLECTION_STATUSES.includes(row.status))
                    .map((row) => row.paymentMethodType),
            );
        },
        async listByInvoice(invoiceId) {
            return state.invoiceCollections
                .filter((row) => row.invoiceId === invoiceId)
                .sort((a, b) => a.attempt - b.attempt)
                .map((row) => toInvoiceCollectionRecord(structuredClone(row)));
        },
        async listByInvoices(invoiceIds) {
            return state.invoiceCollections
                .filter((row) => invoiceIds.includes(row.invoiceId))
                .map((row) => toInvoiceCollectionRecord(structuredClone(row)));
        },
    };

    // Payments, credits and what pays them out. Every method decides in one
    // synchronous step, as the turn and the unique indexes decide it.
    const invoiceOf = (invoiceId) => {
        const invoice = state.invoices.find((row) => row.id === invoiceId);
        if (!invoice) throw new Error(`invoice '${invoiceId}' does not exist`);
        return invoice;
    };
    const owedOnInvoice = (invoice) =>
        owedByInvoice(
            Number(invoice.totalGross),
            state.settlements.filter((row) => row.invoiceId === invoice.id).map(settledAmountOf),
            correctedStateOf(invoice.id),
        );
    // A payment leaves one credit of its own and one per cancellation, as the
    // two unique indexes keep it; an invoice leaves one.
    const writeCredit = (invoice, amount, origin, at) => {
        const cancellationId = origin.originCancellationId ?? null;
        const taken = state.credits.some(
            (row) =>
                (origin.originPaymentId &&
                    row.originPaymentId === origin.originPaymentId &&
                    row.originCancellationId === cancellationId) ||
                (origin.originInvoiceId && row.originInvoiceId === origin.originInvoiceId),
        );
        if (taken) return null;
        const row = {
            id: nextId('credit'),
            subscriberId: invoice.subscriberId,
            tenantId: invoice.tenantId,
            amount: amount.toFixed(2),
            currency: invoice.currency,
            originPaymentId: origin.originPaymentId ?? null,
            originInvoiceId: origin.originInvoiceId ?? null,
            originReversalId: origin.originReversalId ?? null,
            originCancellationId: cancellationId,
            createdAt: at,
        };
        refuseARowForAJoinedSubscriber('subscriber_credits', row.subscriberId);
        state.credits.push(row);
        return toSubscriberCreditRecord(structuredClone(row));
    };
    const standingsOf = (subscriberId, currency) =>
        state.credits
            .filter(
                (row) =>
                    row.subscriberId === subscriberId &&
                    (currency === null || row.currency === currency),
            )
            .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
            .map((row) => {
                const credit = toSubscriberCreditRecord(structuredClone(row));
                const entries = state.creditEntries
                    .filter((entry) => entry.creditId === row.id)
                    .map((entry) => toSubscriberCreditEntryRecord(structuredClone(entry)));
                return { credit, entries, open: openOfCredit(credit.amount, entries) };
            });
    const writeRefundEntries = (refund, kind, parts, at) => {
        for (const part of parts) {
            if (
                state.creditEntries.some(
                    (row) =>
                        row.refundId === refund.id &&
                        row.creditId === part.creditId &&
                        row.kind === kind,
                )
            ) {
                continue;
            }
            state.creditEntries.push({
                id: nextId('credit-entry'),
                ...refundEntryColumns(part.creditId, refund, kind, part.amount, at),
            });
        }
    };
    const openCase = (opened) => {
        if (
            opened.kind === 'REFUND_UNMATCHED' &&
            state.cases.some((row) => row.refundId === opened.about.id)
        ) {
            return null;
        }
        const row = { id: nextId('case'), ...reconciliationCaseColumns(opened) };
        refuseARowForAJoinedSubscriber('subscriber_reconciliation_cases', row.subscriberId);
        state.cases.push(row);
        return toSubscriberReconciliationCaseRecord(structuredClone(row));
    };
    const closeCasesOf = (names, note, at, only) =>
        state.cases
            .filter((row) => names(row) && row.closedAt === null)
            .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1))
            .filter((row) => !only || only.includes(row.id))
            .map((row) => {
                Object.assign(row, { closedAt: at, closedBy: null, note });
                return toSubscriberReconciliationCaseRecord(structuredClone(row));
            });
    const settlementsOf = (matches) =>
        state.settlements
            .filter(matches)
            .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1))
            .map((row) => ({ invoiceId: row.invoiceId, amount: settledAmountOf(row) }));
    const writeSettlement = (invoiceId, payment, kind, amount, reversal, at) => {
        state.settlements.push({
            id: nextId('settlement'),
            invoiceId,
            paymentId: payment.id,
            kind,
            amount: amount.toFixed(2),
            reversalId: reversal.id,
            recordedAt: at,
        });
    };
    // What the payment brought, as a withdrawal of it reads it now: the
    // credits it left — its surplus, and its share of a cancelled invoice the
    // replacement did not take —, what it still settles on each invoice, and
    // the open credits other payments of those invoices' chains left.
    const broughtBy = (payment) => {
        const taken = state.reversals
            .filter((row) => row.paymentId === payment.id)
            .reduce((sum, row) => sum + centsOf(Number(row.fromCredit)), 0);
        const standings = standingsOf(payment.subscriberId, null);
        const own = reversibleCreditsOf(
            standings
                .filter((each) => isOwnCreditOf(each.credit, payment.id))
                .map((each) => ({
                    creditId: each.credit.id,
                    amount: each.credit.amount,
                    createdAt: each.credit.createdAt,
                    open: each.open,
                })),
            taken / 100,
        );
        const invoices = netByInvoice(settlementsOf((row) => row.paymentId === payment.id)).map(
            (net) => ({ invoiceId: net.invoiceId, left: net.amount }),
        );
        const chains = new Set(invoices.flatMap((each) => [...chainInvoiceIdsOf(each.invoiceId)]));
        const others = new Set(
            state.payments
                .filter((row) => row.id !== payment.id && chains.has(row.invoiceId))
                .map((row) => row.id),
        );
        const covering = standings
            .filter((each) => others.has(each.credit.origin.paymentId))
            .map((each) => ({ creditId: each.credit.id, open: each.open }));
        return { own, invoices, covering };
    };
    const writeTaken = (reversal, taken, at) => {
        for (const part of taken.credits) {
            state.creditEntries.push({
                id: nextId('credit-entry'),
                ...reversalEntryColumns(part.creditId, reversal, 'REVERSAL', part.amount, at),
            });
        }
        for (const part of taken.invoices) {
            writeSettlement(
                part.invoiceId,
                { id: reversal.paymentId },
                'REVERSAL',
                part.amount,
                reversal,
                at,
            );
        }
    };
    const reversalCaseOf = (reversal, payment, unmatched, at) =>
        unmatched > 0
            ? openCase({
                  kind: 'REVERSAL_UNMATCHED',
                  amount: unmatched,
                  currency: payment.currency,
                  payment,
                  about: reversal,
                  at,
              })
            : null;
    // The cover given back to the credit that gave it, and its reversal taking
    // it as a withdrawal of its payment would without that credit.
    const liftCover = (cover, at) => {
        const covered = toSubscriberReversalRecord(
            structuredClone(state.reversals.find((row) => row.id === cover.reversalId)),
        );
        const payment = toSubscriberPaymentRecord(
            structuredClone(state.payments.find((row) => row.id === covered.paymentId)),
        );
        state.creditEntries.push({
            id: nextId('credit-entry'),
            ...reversalEntryColumns(
                cover.creditId,
                covered,
                'REVERSAL_TAKEN_BACK',
                cover.amount,
                at,
            ),
        });
        const brought = broughtBy(payment);
        const parts = withdrawalParts(
            cover.amount,
            brought.own,
            brought.invoices,
            brought.covering,
        );
        writeTaken(
            covered,
            { credits: [...parts.credits, ...parts.covering], invoices: parts.invoices },
            at,
        );
        const row = state.reversals.find((each) => each.id === covered.id);
        row.fromCredit = (
            (centsOf(Number(row.fromCredit)) + centsOf(parts.fromCredit)) /
            100
        ).toFixed(2);
        return {
            reversalId: covered.id,
            paymentId: covered.paymentId,
            amount: cover.amount,
            credits: parts.credits,
            covering: parts.covering,
            invoices: parts.invoices,
            unmatched: parts.unmatched,
            case: reversalCaseOf(covered, payment, parts.unmatched, at),
        };
    };
    const withdrawReversal = (reversal, payment, amount, at) => {
        const brought = broughtBy(payment);
        const parts = withdrawalParts(amount, brought.own, brought.invoices, brought.covering);
        const ownIds = new Set(
            state.reversals.filter((row) => row.paymentId === payment.id).map((row) => row.id),
        );
        const covers = brought.own.flatMap((credit) =>
            coversOf(
                state.creditEntries
                    .filter((row) => row.creditId === credit.creditId)
                    .map((row) => toSubscriberCreditEntryRecord(structuredClone(row))),
                ownIds,
            ).map((cover) => ({ creditId: credit.creditId, ...cover })),
        );
        const { lifted, unmatched } = coversLifted(parts, covers);
        const takenOfOwn = new Map();
        for (const part of [...parts.credits, ...lifted]) {
            takenOfOwn.set(
                part.creditId,
                (takenOfOwn.get(part.creditId) ?? 0) + centsOf(part.amount),
            );
        }
        const ownParts = brought.own
            .filter((credit) => (takenOfOwn.get(credit.creditId) ?? 0) > 0)
            .map((credit) => ({
                creditId: credit.creditId,
                amount: takenOfOwn.get(credit.creditId) / 100,
            }));
        writeTaken(
            reversal,
            { credits: [...ownParts, ...parts.covering], invoices: parts.invoices },
            at,
        );
        // Lifted once the withdrawal is written, so a lifted cover is taken
        // again of what the covering credits still hold after it.
        const uncovered = lifted.map((cover) => liftCover(cover, at));
        return {
            fromCredit: parts.fromCredit,
            withdrawal: {
                credits: ownParts,
                covering: parts.covering,
                invoices: parts.invoices,
                uncovered,
                unmatched,
                case: reversalCaseOf(reversal, payment, unmatched, at),
            },
        };
    };
    const reinstateReversal = (reversal, payment, amount, at) => {
        const cases = state.cases
            .filter((row) => row.reversalId === reversal.id)
            .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1))
            .map((row) => toSubscriberReconciliationCaseRecord(structuredClone(row)));
        const unmatched = cases.reduce((sum, each) => sum + centsOf(each.amount), 0);
        // What earlier give-backs covered of them, as the reversal recorded it.
        const coveredBefore = centsOf(reversal.reinstatedToCases);
        const entries = state.creditEntries
            .filter((row) => row.reversalId === reversal.id)
            .map((row) => toSubscriberCreditEntryRecord(structuredClone(row)));
        const parts = reinstatementParts(amount, {
            unmatched: (unmatched - coveredBefore) / 100,
            credits: inWithdrawalOrder(
                paidOutByCredit(entries),
                state.credits.map((row) => toSubscriberCreditRecord(structuredClone(row))),
                payment.id,
            ).map((part) => ({
                creditId: part.creditId,
                left: part.amount,
            })),
            invoices: reopenedByStanding(
                netByInvoice(settlementsOf((row) => row.reversalId === reversal.id)),
                new Map(
                    netByInvoice(settlementsOf((row) => row.reversalId === reversal.id)).map(
                        (net) => [net.invoiceId, standingInvoiceIdOf(net.invoiceId)],
                    ),
                ),
            ).map((reopened) => ({
                ...reopened,
                owed: owedOnInvoice(invoiceOf(reopened.invoiceId)),
            })),
        });
        const closedCases = closeCasesOf(
            (row) => row.reversalId === reversal.id,
            CASE_CLOSED_REVERSAL_GIVEN_BACK,
            at,
            casesCovered(cases, (coveredBefore + centsOf(parts.covered)) / 100),
        );
        for (const part of parts.credits) {
            state.creditEntries.push({
                id: nextId('credit-entry'),
                ...reversalEntryColumns(
                    part.creditId,
                    reversal,
                    'REVERSAL_TAKEN_BACK',
                    part.amount,
                    at,
                ),
            });
        }
        for (const part of parts.invoices) {
            writeSettlement(part.invoiceId, payment, 'REINSTATEMENT', part.amount, reversal, at);
        }
        const credit =
            parts.credited > 0
                ? writeCredit(payment, parts.credited, { originReversalId: reversal.id }, at)
                : null;
        return {
            reinstatement: {
                closedCases,
                credits: parts.credits,
                invoices: parts.invoices,
                credit,
            },
            toCases: parts.covered,
        };
    };
    const recordReversal = (reported) => {
        const paymentRow = state.payments.find(
            (row) =>
                row.gatewayAccount === reported.gatewayAccount &&
                row.gatewayRef === reported.paymentRef,
        );
        if (!paymentRow) return { outcome: 'unknown-payment' };
        const payment = toSubscriberPaymentRecord(structuredClone(paymentRow));
        if (reported.currency !== payment.currency) {
            throw new Error(`reversal in ${reported.currency}, payment in ${payment.currency}`);
        }
        let row = state.reversals.find(
            (candidate) =>
                candidate.gatewayAccount === reported.gatewayAccount &&
                candidate.gatewayRef === reported.gatewayRef,
        );
        if (!row) {
            row = { id: nextId('reversal'), ...subscriberReversalColumns(reported, payment) };
            refuseARowForAJoinedSubscriber('subscriber_reversals', row.subscriberId);
            state.reversals.push(row);
        }
        let reversal = toSubscriberReversalRecord(structuredClone(row));
        if (reversal.paymentId !== payment.id) {
            throw new Error(`reversal ${reported.gatewayRef} is another payment's`);
        }
        let withdrawal = null;
        const withdrawn = centsOf(reported.withdrawn) - centsOf(reversal.amount);
        if (withdrawn > 0) {
            const taken = withdrawReversal(reversal, payment, withdrawn / 100, reported.at);
            reversal = {
                ...reversal,
                amount: reported.withdrawn,
                fromCredit: (centsOf(reversal.fromCredit) + centsOf(taken.fromCredit)) / 100,
            };
            Object.assign(row, {
                amount: reversal.amount.toFixed(2),
                fromCredit: reversal.fromCredit.toFixed(2),
            });
            withdrawal = taken.withdrawal;
        }
        let reinstatement = null;
        const given =
            Math.min(centsOf(reported.reinstated), centsOf(reversal.amount)) -
            centsOf(reversal.reinstated);
        if (given > 0) {
            const givenBack = reinstateReversal(reversal, payment, given / 100, reported.at);
            reinstatement = givenBack.reinstatement;
            reversal = {
                ...reversal,
                reinstated: (centsOf(reversal.reinstated) + given) / 100,
                reinstatedToCases:
                    (centsOf(reversal.reinstatedToCases) + centsOf(givenBack.toCases)) / 100,
                reinstatedAt: reported.at,
            };
            Object.assign(row, {
                reinstated: reversal.reinstated.toFixed(2),
                reinstatedToCases: reversal.reinstatedToCases.toFixed(2),
                reinstatedAt: reported.at,
            });
        }
        if (!withdrawal && !reinstatement) return { outcome: 'unchanged', reversal };
        return { outcome: 'recorded', reversal, withdrawal, reinstatement };
    };
    /** The invoice rows something of which is still pursued, as `pursuedOf` reads them. */
    const owingRows = () => state.invoices.filter((row) => pursuedOf(row) > 0);
    /** By due date, then by number within its year. */
    const byDueOrder = (a, b) =>
        (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0) ||
        a.numberYear - b.numberYear ||
        a.numberSequence - b.numberSequence;
    /** By when the credit arose, then by id. */
    const byCreatedOrder = (a, b) =>
        a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    /** Every credit that still holds something, with what. */
    const openCreditStandings = () =>
        [...new Set(state.credits.map((row) => row.subscriberId))]
            .flatMap((subscriberId) => standingsOf(subscriberId, null))
            .filter(({ open }) => open > 0);
    const pageOfId = (id) => state.paymentPages.find((row) => row.id === id);
    /** `row` read back as the table keeps it: the reader refuses what its checks refuse. */
    const readPage = (row) => toInvoicePaymentPageRecord(structuredClone(row));
    const readLink = (row) => toInvoicePaymentLinkRecord(structuredClone(row));
    /** Writes `columns` on page `id` where it stands in one of `statuses`, and says whether it did. */
    const changePage = (id, statuses, columns) => {
        const row = pageOfId(id);
        if (!row || !statuses.includes(row.status)) return false;
        readPage({ ...row, ...columns });
        Object.assign(row, columns);
        return true;
    };
    const invoicePaymentLinkRepository = {
        async recordLink(link) {
            const row = { id: nextId('payment-link'), ...invoicePaymentLinkColumns(link) };
            invoiceOf(link.invoiceId);
            if (state.paymentLinks.some(({ tokenHash }) => tokenHash === row.tokenHash)) {
                throw new Error('subscription_invoice_payment_links: a digest of another link');
            }
            state.paymentLinks.push(row);
            return readLink(row);
        },
        async findLinkByTokenHash(tokenHash) {
            const row = state.paymentLinks.find((link) => link.tokenHash === tokenHash);
            return row ? readLink(row) : null;
        },
        async listLinks(invoiceIds) {
            const inOrder = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
            return state.paymentLinks
                .filter((row) => invoiceIds.includes(row.invoiceId))
                .sort(
                    (a, b) =>
                        inOrder(a.invoiceId, b.invoiceId) ||
                        a.sentAt - b.sentAt ||
                        inOrder(a.id, b.id),
                )
                .map(readLink);
        },
        async openPage(page) {
            invoiceOf(page.invoiceId);
            const seq = nextPaymentPageSeq(
                state.paymentPages.filter((row) => row.invoiceId === page.invoiceId),
            );
            if (seq === null) return null;
            const row = { id: nextId('payment-page'), ...invoicePaymentPageColumns(page, seq) };
            state.paymentPages.push(row);
            return readPage(row);
        },
        async recordOpened(id, { pageRef, url, payableUntil }) {
            const page = pageOfId(id);
            if (!page) return false;
            const { gatewayAccount } = page;
            const other = state.paymentPages.find(
                (row) =>
                    row.id !== id &&
                    row.gatewayAccount === gatewayAccount &&
                    row.pageRef === pageRef,
            );
            if (other) throw sharedPageRefError({ id, pageRef, gatewayAccount }, other.id);
            return changePage(id, PAYMENT_PAGE_STATUSES_BEFORE.OPEN, {
                status: 'OPEN',
                pageRef,
                url,
                payableUntil,
            });
        },
        async recordFailed(id, at) {
            return changePage(id, PAYMENT_PAGE_STATUSES_BEFORE.FAILED, {
                status: 'FAILED',
                resolvedAt: at,
            });
        },
        async recordAsked(id, lastAskedAt, at) {
            const page = pageOfId(id);
            if (!page || page.askedAt?.getTime() !== lastAskedAt?.getTime()) return false;
            return changePage(id, ASKABLE_PAYMENT_PAGE_STATUSES, { askedAt: at });
        },
        async recordGivenUp(id, at) {
            return changePage(id, ['OPEN'], { status: 'ENDED', resolvedAt: at });
        },
        async resolvePage(id, resolution, at) {
            return changePage(
                id,
                PAYMENT_PAGE_STATUSES_BEFORE[resolution.status],
                paymentPageResolutionColumns(resolution, at),
            );
        },
        async findPageByKey(attemptKey) {
            const row = state.paymentPages.find((page) => page.attemptKey === attemptKey);
            return row ? readPage(row) : null;
        },
        async listUnsettled({ now, openedBefore, askedBefore }, { limit, after = '' }) {
            const notAskedSince = (row) => row.askedAt === null || row.askedAt <= askedBefore;
            return state.paymentPages
                .filter(
                    (row) =>
                        (row.status === 'OPENING' && row.openedAt <= openedBefore) ||
                        (row.status === 'OPEN' && row.payableUntil <= now && notAskedSince(row)) ||
                        (row.status === 'PENDING' && notAskedSince(row)),
                )
                .map((row) => row.attemptKey)
                .filter((key) => key > after)
                .sort()
                .slice(0, limit);
        },
        async listPages(invoiceIds) {
            return state.paymentPages
                .filter((row) => invoiceIds.includes(row.invoiceId))
                .sort((a, b) =>
                    a.invoiceId === b.invoiceId
                        ? a.seq - b.seq
                        : a.invoiceId < b.invoiceId
                          ? -1
                          : 1,
                )
                .map(readPage);
        },
        async accountsInUse() {
            const live = state.paymentPages.filter((row) =>
                LIVE_PAYMENT_PAGE_STATUSES.includes(row.status),
            );
            return [...new Set(live.map((row) => row.gatewayAccount))].sort();
        },
    };
    const subscriberPaymentRepository = {
        async recordPayment(payment) {
            const invoice = invoiceOf(payment.invoiceId);
            if (invoice.currency !== payment.currency) {
                throw new Error(`payment in ${payment.currency}, invoice in ${invoice.currency}`);
            }
            if (
                state.payments.some(
                    (row) =>
                        row.gatewayAccount === payment.gatewayAccount &&
                        row.gatewayRef === payment.gatewayRef,
                )
            ) {
                return null;
            }
            if (
                payment.paymentPageId &&
                !state.paymentPages.some((page) => page.id === payment.paymentPageId)
            ) {
                throw new Error(`subscriber_payments: no page ${payment.paymentPageId}`);
            }
            if (!(payment.reversibleUntil instanceof Date)) {
                throw new Error('subscriber_payments."reversibleUntil" is required');
            }
            const row = { id: nextId('payment'), ...subscriberPaymentColumns(payment, invoice) };
            // It settles the invoice that stands in the chain: a replacement,
            // where the invoice it was collected for was cancelled, or none.
            const standingId = standingInvoiceIdOf(invoice.id);
            const standing = standingId === null ? null : invoiceOf(standingId);
            const owed = standing ? owedOnInvoice(standing) : 0;
            refuseARowForAJoinedSubscriber('subscriber_payments', row.subscriberId);
            state.payments.push(row);
            const recorded = toSubscriberPaymentRecord(structuredClone(row));
            const { settles, credits } = paymentSettlement(recorded.amount, owed);
            if (standing && settles > 0) {
                state.settlements.push({
                    id: nextId('settlement'),
                    invoiceId: standing.id,
                    paymentId: recorded.id,
                    kind: 'PAYMENT',
                    amount: settles.toFixed(2),
                    recordedAt: payment.at,
                });
            }
            const credit =
                credits > 0
                    ? writeCredit(invoice, credits, { originPaymentId: recorded.id }, payment.at)
                    : null;
            return { payment: recorded, settled: settles, credit };
        },
        async creditInvoice(invoiceId, at) {
            const invoice = invoiceOf(invoiceId);
            const gross = Number(invoice.totalGross);
            if (gross >= 0) return null;
            // The invoice a cancellation invoice cancels takes its total back.
            if (correctedStateOf(invoice.id).isCancellation) return null;
            return writeCredit(invoice, -gross, { originInvoiceId: invoice.id }, at);
        },
        async sharesOf(invoiceId) {
            return paymentSharesOf(
                state.settlements
                    .filter((row) => row.invoiceId === invoiceId)
                    .map((row) => ({ paymentId: row.paymentId, amount: settledAmountOf(row) })),
                new Map(
                    state.payments.map((row) => [
                        row.id,
                        toSubscriberPaymentRecord(structuredClone(row)).recordedAt,
                    ]),
                ),
            );
        },
        async moveShares(move) {
            const cancelled = invoiceOf(move.cancelledInvoiceId);
            const settle = (kind, invoiceId, paymentId, amount) =>
                state.settlements.push({
                    id: nextId('settlement'),
                    invoiceId,
                    paymentId,
                    kind,
                    amount: amount.toFixed(2),
                    reversalId: null,
                    cancellationId: move.cancellationId,
                    recordedAt: move.at,
                });
            for (const part of move.parts) {
                settle('MOVED_OUT', cancelled.id, part.paymentId, part.movedOut);
                if (move.replacementInvoiceId && part.movedIn > 0) {
                    settle('MOVED_IN', move.replacementInvoiceId, part.paymentId, part.movedIn);
                }
            }
            const credits = [];
            for (const part of move.parts) {
                if (part.credited <= 0) continue;
                const credit = writeCredit(
                    cancelled,
                    part.credited,
                    { originPaymentId: part.paymentId, originCancellationId: move.cancellationId },
                    move.at,
                );
                if (credit) credits.push(credit);
            }
            return credits;
        },
        async listUncredited(page) {
            return pageOf(
                state.invoices
                    .filter(
                        (invoice) =>
                            Number(invoice.totalGross) < 0 &&
                            !correctedStateOf(invoice.id).isCancellation &&
                            !state.credits.some((row) => row.originInvoiceId === invoice.id),
                    )
                    .map((invoice) => invoice.id),
                page,
            );
        },
        async recordRefund(refund) {
            const paymentRow = state.payments.find(
                (row) =>
                    row.gatewayAccount === refund.gatewayAccount &&
                    row.gatewayRef === refund.paymentRef,
            );
            if (!paymentRow) return { outcome: 'unknown-payment' };
            const payment = toSubscriberPaymentRecord(structuredClone(paymentRow));
            if (refund.currency !== payment.currency) {
                throw new Error(`refund in ${refund.currency}, payment in ${payment.currency}`);
            }
            const existing = state.refunds.find(
                (row) =>
                    row.gatewayAccount === refund.gatewayAccount &&
                    row.gatewayRef === refund.gatewayRef,
            );
            if (!existing) {
                const row = { id: nextId('refund'), ...subscriberRefundColumns(refund, payment) };
                refuseARowForAJoinedSubscriber('subscriber_refunds', row.subscriberId);
                state.refunds.push(row);
                const recorded = toSubscriberRefundRecord(structuredClone(row));
                if (isEndedRefund(recorded.status)) {
                    return {
                        outcome: 'recorded',
                        refund: recorded,
                        parts: [],
                        unmatched: 0,
                        case: null,
                    };
                }
                const { parts, unmatched } = refundParts(
                    recorded.amount,
                    payment.id,
                    standingsOf(payment.subscriberId, recorded.currency).map(
                        ({ credit, open }) => ({
                            id: credit.id,
                            origin: credit.origin,
                            createdAt: credit.createdAt,
                            open,
                        }),
                    ),
                );
                writeRefundEntries(recorded, 'REFUND', parts, recorded.recordedAt);
                const opened =
                    unmatched > 0
                        ? openCase({
                              kind: 'REFUND_UNMATCHED',
                              amount: unmatched,
                              currency: recorded.currency,
                              payment,
                              about: recorded,
                              at: recorded.recordedAt,
                          })
                        : null;
                return { outcome: 'recorded', refund: recorded, parts, unmatched, case: opened };
            }
            const before = toSubscriberRefundRecord(structuredClone(existing));
            if (isEndedRefund(before.status) || refund.status === before.status) {
                return { outcome: 'unchanged', refund: before };
            }
            const ends = isEndedRefund(refund.status);
            Object.assign(existing, { status: refund.status, endedAt: ends ? refund.at : null });
            const restated = toSubscriberRefundRecord(structuredClone(existing));
            if (!ends) return { outcome: 'unchanged', refund: restated };
            const parts = state.creditEntries
                .filter((row) => row.refundId === existing.id && row.kind === 'REFUND')
                .map((row) => {
                    const entry = toSubscriberCreditEntryRecord(structuredClone(row));
                    return { creditId: entry.creditId, amount: entry.amount };
                });
            writeRefundEntries(restated, 'REFUND_FAILED', parts, refund.at);
            const closedCases = closeCasesOf(
                (row) => row.refundId === existing.id,
                CASE_CLOSED_REFUND_ENDED,
                refund.at,
            );
            return { outcome: 'given-back', refund: restated, parts, closedCases };
        },
        async recordPayout(payout) {
            const [standing] = state.credits
                .filter((row) => row.id === payout.creditId)
                .map((row) => standingsOf(row.subscriberId, null))
                .flat()
                .filter((each) => each.credit.id === payout.creditId);
            if (!standing) return { outcome: 'unknown-credit' };
            if (standing.credit.subscriberId !== payout.subscriberId) {
                return { outcome: 'another-subscriber' };
            }
            if (centsOf(payout.amount) > centsOf(standing.open)) {
                return { outcome: 'exceeds-open', open: standing.open };
            }
            const row = { id: nextId('credit-entry'), ...payoutEntryColumns(payout) };
            state.creditEntries.push(row);
            return {
                outcome: 'recorded',
                entry: toSubscriberCreditEntryRecord(structuredClone(row)),
                open: (centsOf(standing.open) - centsOf(payout.amount)) / 100,
            };
        },
        async listCredits(subscriberId) {
            return standingsOf(subscriberId, null);
        },
        async findPaymentById(id) {
            const row = state.payments.find((candidate) => candidate.id === id);
            return row ? toSubscriberPaymentRecord(structuredClone(row)) : null;
        },
        async findReversalById(id) {
            const row = state.reversals.find((candidate) => candidate.id === id);
            return row ? toSubscriberReversalRecord(structuredClone(row)) : null;
        },
        async findPaymentByRef(gatewayAccount, gatewayRef) {
            const row = state.payments.find(
                (candidate) =>
                    candidate.gatewayAccount === gatewayAccount &&
                    candidate.gatewayRef === gatewayRef,
            );
            return row ? toSubscriberPaymentRecord(structuredClone(row)) : null;
        },
        async listPaymentsByInvoice(invoiceId) {
            return state.payments
                .filter((row) => row.invoiceId === invoiceId)
                .map((row) => toSubscriberPaymentRecord(structuredClone(row)));
        },
        async listBySubscriber(subscriberId) {
            return state.payments
                .filter((row) => row.subscriberId === subscriberId)
                .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1))
                .map((row) => toSubscriberPaymentRecord(structuredClone(row)));
        },
        async listRefundsByPayments(paymentIds) {
            return state.refunds
                .filter((row) => paymentIds.includes(row.paymentId))
                .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1))
                .map((row) => toSubscriberRefundRecord(structuredClone(row)));
        },
        async owedBy(invoiceId) {
            const invoice = state.invoices.find((row) => row.id === invoiceId);
            return invoice ? owedOnInvoice(invoice) : null;
        },
        async recordWriteOffEntry(entry) {
            const row = { id: nextId('write-off'), ...invoiceWriteOffColumns(entry) };
            const written = writeOffAsTheTableKeepsIt(row);
            const takenBackAlready = state.writeOffs.some(
                (each) =>
                    (row.joinId !== null &&
                        each.invoiceId === row.invoiceId &&
                        each.joinId === row.joinId) ||
                    (row.settlementId !== null && each.settlementId === row.settlementId),
            );
            if (takenBackAlready) return null;
            state.writeOffs.push(row);
            return written;
        },
        async listWriteOffs(invoiceIds) {
            return state.writeOffs
                .filter((row) => invoiceIds.includes(row.invoiceId))
                .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1))
                .map((row) => toInvoiceWriteOffRecord(structuredClone(row)));
        },
        async listSettlements(invoiceIds) {
            // Not every write here names what a store's column holds as null.
            const rows = state.settlements
                .filter((row) => invoiceIds.includes(row.invoiceId))
                .map((row) => ({
                    ...row,
                    reversalId: row.reversalId ?? null,
                    cancellationId: row.cancellationId ?? null,
                }));
            return invoiceSettlementsOf(rows, state.payments, state.reversals);
        },
        async owedByInvoices(invoiceIds) {
            return state.invoices
                .filter((invoice) => invoiceIds.includes(invoice.id))
                .map((invoice) => ({ invoiceId: invoice.id, owed: owedOnInvoice(invoice) }));
        },
        async listOpenInvoices({ limit, after, overdueOn }) {
            const named =
                after === undefined ? undefined : state.invoices.find((row) => row.id === after);
            const following = owingRows()
                .filter((row) => overdueOn === undefined || row.dueDate < overdueOn)
                .filter((row) => !named || byDueOrder(row, named) > 0)
                .sort(byDueOrder);
            return {
                invoices: following
                    .slice(0, limit)
                    .map((row) => ({ invoiceId: row.id, owed: pursuedOf(row) })),
                hasMore: following.length > limit,
            };
        },
        async listOpenCredits({ limit, after }) {
            const named =
                after === undefined ? undefined : state.credits.find((row) => row.id === after);
            const following = openCreditStandings()
                .filter(({ credit }) => !named || byCreatedOrder(credit, named) > 0)
                .sort((a, b) => byCreatedOrder(a.credit, b.credit));
            return {
                credits: following.slice(0, limit).map(({ credit, open }) => ({ credit, open })),
                hasMore: following.length > limit,
            };
        },
        async openItemTotals(today) {
            const sums = new Map();
            for (const row of owingRows()) {
                const sum = sums.get(row.currency) ?? { owed: 0, overdue: 0 };
                const owed = centsOf(pursuedOf(row));
                sum.owed += owed;
                if (row.dueDate < today) sum.overdue += owed;
                sums.set(row.currency, sum);
            }
            const open = new Map();
            for (const { credit, open: left } of openCreditStandings()) {
                open.set(credit.currency, (open.get(credit.currency) ?? 0) + centsOf(left));
            }
            const byCurrency = (a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
            return {
                invoices: [...sums].sort(byCurrency).map(([currency, sum]) => ({
                    currency,
                    owed: sum.owed / 100,
                    overdue: sum.overdue / 100,
                })),
                credits: [...open]
                    .sort(byCurrency)
                    .map(([currency, cents]) => ({ currency, open: cents / 100 })),
            };
        },
        async recordReversal(reported) {
            return recordReversal(reported);
        },
        async listCases(filter, page) {
            const open = filter.state === 'open';
            const found = state.cases
                .filter(
                    (row) =>
                        (row.closedAt === null) === open &&
                        (filter.subscriberId === undefined ||
                            row.subscriberId === filter.subscriberId),
                )
                .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1));
            const from = page.after ? found.findIndex((row) => row.id === page.after) + 1 : 0;
            return found
                .slice(from, from + page.limit)
                .map((row) => toSubscriberReconciliationCaseRecord(structuredClone(row)));
        },
        async closeCase(close) {
            const row = state.cases.find((candidate) => candidate.id === close.caseId);
            if (!row) return { outcome: 'unknown-case' };
            if (row.closedAt !== null) {
                return {
                    outcome: 'already-closed',
                    case: toSubscriberReconciliationCaseRecord(structuredClone(row)),
                };
            }
            Object.assign(row, { closedAt: close.at, closedBy: close.closedBy, note: close.note });
            return {
                outcome: 'closed',
                case: toSubscriberReconciliationCaseRecord(structuredClone(row)),
            };
        },
        async accountsHoldingCredits() {
            const accounts = new Set();
            for (const row of state.credits) {
                const paymentId =
                    row.originPaymentId ??
                    state.reversals.find((each) => each.id === row.originReversalId)?.paymentId;
                const payment = state.payments.find((each) => each.id === paymentId);
                if (!payment) continue;
                const [standing] = standingsOf(row.subscriberId, null).filter(
                    (each) => each.credit.id === row.id,
                );
                if (standing && standing.open > 0) accounts.add(payment.gatewayAccount);
            }
            return [...accounts].sort();
        },
    };

    return {
        adapter: {
            capabilities: {
                transactions: true,
                pessimisticLocking: false,
                rowLevelSecurity: false,
                advisoryLocks: false,
            },
            transactionRunner,
            subscriptionRepository,
            planVersionRepository,
            paymentEventLog,
            subscriberPaymentMethodRepository,
            subscriberLedgerRepository,
            subscriptionInvoiceRepository,
            invoiceArchive,
            termsArchive,
            contractConfirmationRepository,
            contractConfirmationArchive,
            invoiceCollectionRepository,
            subscriberPaymentRepository,
            invoicePaymentLinkRepository,
            promoCodeRepository,
            promoCodeRedemptionRepository,
            promoCodeHoldRepository,
            audit,
            auditQuery,
            mfa,
            tenantSubscriptionWrite,
            promoSubscriptionLookup,
            subscriptionBundleRepository,
            planRepository,
            bundleRepository,
            subscriptionContractRepository,
            subscriberRepository,
            subscriberJoinRepository,
            checkoutOfferRepository,
            appliedSettings,
            maintenanceWindows,
            installationMark,
            tenantAccessHolds,
            subscriptionEnds,
            subscriptionNotices,
            tenantDeletions,
            subscriberShrinks,
            versionRetirements,
            bundleVersionRetirements,
            featureWithdrawals,
            subscriptionUsage,
        },
        seed,
        async reset() {
            state = freshState();
        },
    };
}

/** Whether `version` takes bookings at `asOf`: it has begun, and it has not ended. */
function takesBookingsAt(version, asOf) {
    if (version.validFrom && new Date(version.validFrom) > asOf) return false;
    return !(version.endsAt && new Date(version.endsAt) <= asOf);
}

/** `AuditQuery.actorTag`: a tag exactly, or a pattern with a star at either end, without case. */
function actorTagMatches(tag, pattern) {
    const leading = pattern.startsWith('*');
    const trailing = pattern.length > 1 && pattern.endsWith('*');
    if (!leading && !trailing) return tag === pattern;
    const literal = pattern.slice(leading ? 1 : 0, trailing ? -1 : undefined).toLowerCase();
    const value = tag.toLowerCase();
    if (leading && trailing) return value.includes(literal);
    return leading ? value.endsWith(literal) : value.startsWith(literal);
}
