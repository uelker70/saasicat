// Fake adapters for platform service tests.
//
// In-memory implementations of the adapter ports for unit tests in the
// platform package and in consumers that want to test the platform services
// without running against a real DB.

import type {
    CalendarDay,
    GatewayCustomerToForget,
    ShrunkContactField,
    SubscriberShrinkClose,
    SubscriberShrinkFailure,
    SubscriberShrinkNotBegun,
    SubscriberShrinkRecord,
    SubscriberShrinkRepository,
    CommercialRecordCounts,
    NewTenantDeletionRecord,
    TenantCount,
    TenantDeletionFailure,
    TenantDeletionByOperator,
    TenantDeletionHeldPastDay,
    TenantDeletionLossAccepted,
    TenantDeletionRecord,
    TenantDeletionRecordHalt,
    TenantDeletionRecordPort,
    InstallationMark,
    InstallationMarkPort,
    NewTenantAccessHold,
    NewSubscriptionEnd,
    NewSubscriptionEndAnnouncement,
    NewTenantExportDownload,
    SubscriptionEnd,
    SubscriptionEndAnnouncement,
    SubscriptionEndPort,
    TenantExportDownload,
    TenantAccessHold,
    TenantAccessHoldKind,
    TenantAccessHoldPort,
    BundleListFilter,
    BundleRepository,
    ContractRegisterRecordPage,
    ContractRegisterWindow,
    BundleRow,
    BundleVersionRow,
    CreateBundleData,
    CreateBundleVersionDraftData,
    CreateMarketingProjectionData,
    CreatePlanData,
    CreatePlanVersionDraftData,
    MarketingProjectionFilter,
    MarketingProjectionRepository,
    MarketingProjectionRow,
    PlanListFilter,
    PlanRepository,
    PlanRow,
    PlanVersionRecord,
    PlanVersionRepository,
    PlanVersionRow,
    CancelSubscriptionBundleData,
    CreateSubscriberData,
    CreateSubscriptionBundleData,
    EffectiveLimitsSnapshot,
    NewSubscriptionContractData,
    OpenFirstPeriodInput,
    OpenNextPeriodInput,
    RunningContractIssuers,
    SubscriberBusinessStatusData,
    SubscriberBusinessStatusResult,
    SubscriberContactChange,
    SubscriberCorrectionData,
    SubscriberCorrectionRecord,
    SubscriberCorrectionResult,
    SubscriberJoinMoves,
    SubscriberJoinRecord,
    SubscriberJoinRepository,
    SubscriberJoinSide,
    SubscriberJoinState,
    SubscriberJoinWrite,
    SubscriberRecord,
    SubscriberRepository,
    SubscriberSearch,
    SubscriberSearchPage,
    RecordedVatIdCheck,
    SubscriberTaxOriginChangeRecord,
    SubscriberTenantLinkRecord,
    SubscriberVatIdCheckRecord,
    SubscriberWithCurrentCheck,
    TaxOriginWrite,
    VatIdCheck,
    SubscriptionContractFilter,
    SubscriptionContractRecord,
    SubscriptionContractRepository,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionRecord,
    SubscriptionRepository,
    SupersedeSubscriptionContractData,
    TerminateSubscriptionContractData,
    TransactionContext,
    TransactionRunner,
    UpdateBundleData,
    UpdateBundleVersionDraftData,
    UpdateMarketingProjectionData,
    UpdatePlanData,
    UpdatePlanVersionDraftData,
    VersionChange,
} from '@saasicat/core';
import {
    ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES,
    OPERATOR_DELETION_CATEGORIES,
    operatorReasonRefusal,
    PLATFORM_DELETION_HOLDS,
    contactHeldBy,
    forgottenCustomersOf,
    shrinkForgottenColumn,
    withCustomerForgotten,
    catalogVersionAlreadyPublished,
    bundleKeyTaken,
    catalogDraftExists,
    catalogVersionGone,
    marketingProjectionTaken,
    planKeyTaken,
    bookingIsStillInPeriod,
    bookingIsStillOn,
    cancellationStandsAsRead,
    subscriptionBundleAlreadyCancelled,
    subscriptionBundleGone,
    subscriptionBundleMovedMeanwhile,
    subscriptionContractClosed,
    subscriptionContractGone,
    contractInsideWindow,
    formatCustomerNumber,
    identityCorrectionDelta,
    keepsVatIdCheck,
    taxOriginWrite,
    tenantLinksInOrder,
    isVersionActiveAt,
} from '@saasicat/core';

/**
 * In-memory FakeSubscriptionRepository — stores subscriptions by
 * `tenantId` and returns them as a read snapshot. Lock semantics are not
 * emulated (`findByTenantIdLocked` delegates to `findByTenantId`).
 *
 * Test setup:
 *
 *     const repo = new FakeSubscriptionRepository();
 *     repo.set({ id: 'sub-1', tenantId: 't1', plan: 'STANDARD', ... });
 */
export class FakeSubscriptionRepository implements SubscriptionRepository {
    private readonly byTenantId = new Map<string, SubscriptionRecord>();
    /**
     * Test stubs for the `countBy*` editability methods. Tests set them
     * directly; default 0 (= "no subscription binds the version" →
     * published-but-future versions are editable when they are latest-in-chain
     * and validFrom lies in the future).
     */
    private readonly planVersionCounts = new Map<string, number>();
    private readonly bundleVersionCounts = new Map<string, number>();

    set(record: SubscriptionRecord): void {
        this.byTenantId.set(record.tenantId, record);
    }

    delete(tenantId: string): void {
        this.byTenantId.delete(tenantId);
    }

    clear(): void {
        this.byTenantId.clear();
        this.planVersionCounts.clear();
        this.bundleVersionCounts.clear();
    }

    /** Test helper: force the number of subscriptions for a PlanVersion. */
    setPlanVersionCount(planVersionId: string, count: number): void {
        this.planVersionCounts.set(planVersionId, count);
    }

    /** Test helper: force the number of subscriptions for a BundleVersion. */
    setBundleVersionCount(bundleVersionId: string, count: number): void {
        this.bundleVersionCounts.set(bundleVersionId, count);
    }

    async findByTenantId(tenantId: string): Promise<SubscriptionRecord | null> {
        return this.byTenantId.get(tenantId) ?? null;
    }

    async findByTenantIdLocked(
        tenantId: string,
        _tx: TransactionContext,
    ): Promise<SubscriptionRecord | null> {
        return this.findByTenantId(tenantId);
    }

    async countByPlanVersionId(planVersionId: string): Promise<number> {
        return this.planVersionCounts.get(planVersionId) ?? 0;
    }

    async countByBundleVersionId(bundleVersionId: string): Promise<number> {
        return this.bundleVersionCounts.get(bundleVersionId) ?? 0;
    }
}

/**
 * In-memory FakeSubscriptionBundleRepository — stores
 * `subscription_bundles` entries by id. `add` / `cancel` are
 * fail-fast (no re-cancel); the minimum-term default comes from the service
 * (not implemented yet today — tests set the field explicitly).
 *
 * Test setup:
 *
 *     const repo = new FakeSubscriptionBundleRepository();
 *     const row = await repo.add({ subscriptionId: 's1',
 *         bundleVersionId: 'bv1', startedAt: new Date() });
 */
export class FakeSubscriptionBundleRepository implements SubscriptionBundleRepository {
    private readonly byId = new Map<string, SubscriptionBundleRecord>();
    private nextId = 1;

    private now(): Date {
        return new Date('2026-01-01T00:00:00.000Z');
    }

    clear(): void {
        this.byId.clear();
    }

    async listBySubscription(
        subscriptionId: string,
        _tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord[]> {
        return [...this.byId.values()]
            .filter((r) => r.subscriptionId === subscriptionId)
            .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    }

    async findById(
        subscriptionBundleId: string,
        _tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        return this.byId.get(subscriptionBundleId) ?? null;
    }

    async listActiveBySubscription(
        subscriptionId: string,
        asOf: Date = new Date(),
    ): Promise<SubscriptionBundleRecord[]> {
        return [...this.byId.values()].filter(
            (r) =>
                r.subscriptionId === subscriptionId &&
                (r.canceledAt === null ||
                    (r.canceledEffectiveAt !== null &&
                        r.canceledEffectiveAt.getTime() > asOf.getTime())),
        );
    }

    /** Holds no lock, so the caller's transaction is taken and left unused. */
    async add(
        data: CreateSubscriptionBundleData,
        _tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const id = `sub-bundle-${this.nextId++}`;
        const createdAt = this.now();
        const row: SubscriptionBundleRecord = {
            id,
            subscriptionId: data.subscriptionId,
            bundleVersionId: data.bundleVersionId,
            startedAt: data.startedAt,
            minimumTermEndsAt: data.minimumTermEndsAt ?? null,
            canceledAt: null,
            canceledEffectiveAt: null,
            billingCycle: data.billingCycle ?? null,
            currentPeriodStart: data.currentPeriodStart ?? null,
            currentPeriodEnd: data.currentPeriodEnd ?? null,
            pendingBundleVersionId: null,
            pendingVersionEffectiveAt: null,
            pendingAgreement: null,
            agreement: data.agreement ? { ...data.agreement } : null,
            createdAt,
            updatedAt: createdAt,
        };
        this.byId.set(id, row);
        return row;
    }

    /** Holds no lock, so the caller's transaction is taken and left unused. */
    async cancel(
        subscriptionBundleId: string,
        data: CancelSubscriptionBundleData,
        _tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const existing = this.byId.get(subscriptionBundleId);
        if (!existing) throw subscriptionBundleGone(subscriptionBundleId);
        if (existing.canceledAt !== null) {
            throw subscriptionBundleAlreadyCancelled(subscriptionBundleId);
        }
        if (
            (data.whileOn && !bookingIsStillOn(existing, data.whileOn)) ||
            (data.whilePeriod && !bookingIsStillInPeriod(existing, data.whilePeriod))
        ) {
            throw subscriptionBundleMovedMeanwhile(subscriptionBundleId);
        }
        const updated: SubscriptionBundleRecord = {
            ...existing,
            canceledAt: data.canceledAt,
            canceledEffectiveAt: data.canceledEffectiveAt,
            updatedAt: this.now(),
        };
        this.byId.set(subscriptionBundleId, updated);
        return updated;
    }

    async reactivate(
        subscriptionBundleId: string,
        _tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const existing = this.byId.get(subscriptionBundleId);
        if (!existing) {
            throw new Error(`SubscriptionBundle '${subscriptionBundleId}' not found`);
        }
        const updated: SubscriptionBundleRecord = {
            ...existing,
            canceledAt: null,
            canceledEffectiveAt: null,
            updatedAt: this.now(),
        };
        this.byId.set(subscriptionBundleId, updated);
        return updated;
    }

    /** Holds no lock, so the caller's transaction is taken and left unused. */
    async openFirstPeriod(
        subscriptionBundleId: string,
        input: OpenFirstPeriodInput,
        _tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const existing = this.byId.get(subscriptionBundleId);
        if (
            existing?.subscriptionId !== input.subscriptionId ||
            existing.currentPeriodStart !== null ||
            existing.currentPeriodEnd !== null ||
            !cancellationStandsAsRead(existing, input.whileCancellation)
        ) {
            return null;
        }
        return this.inPeriod(existing, input);
    }

    /** Holds no lock, as `openFirstPeriod`. */
    async openNextPeriod(
        subscriptionBundleId: string,
        input: OpenNextPeriodInput,
        _tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const existing = this.byId.get(subscriptionBundleId);
        if (
            existing?.subscriptionId !== input.subscriptionId ||
            existing.currentPeriodEnd?.getTime() !== input.expectedPeriodEnd.getTime() ||
            !cancellationStandsAsRead(existing, input.whileCancellation)
        ) {
            return null;
        }
        return this.inPeriod(existing, input);
    }

    private inPeriod(
        booking: SubscriptionBundleRecord,
        { periodStart, periodEnd }: OpenFirstPeriodInput,
    ): SubscriptionBundleRecord {
        const updated: SubscriptionBundleRecord = {
            ...booking,
            currentPeriodStart: periodStart,
            currentPeriodEnd: periodEnd,
            updatedAt: this.now(),
        };
        this.byId.set(booking.id, updated);
        return updated;
    }

    async countActiveByBundleVersionId(
        bundleVersionId: string,
        asOf: Date = new Date(),
    ): Promise<number> {
        let n = 0;
        for (const r of this.byId.values()) {
            if (r.bundleVersionId !== bundleVersionId) continue;
            if (r.canceledAt === null) n += 1;
            else if (
                r.canceledEffectiveAt !== null &&
                r.canceledEffectiveAt.getTime() > asOf.getTime()
            ) {
                n += 1;
            }
        }
        return n;
    }
}

/**
 * In-memory FakeSubscriptionContractRepository — models the V3
 * append-only contract schema. `create` clones snapshots deeply enough for
 * immutability tests; `terminate` only changes status/effectiveUntil.
 */
export class FakeSubscriptionContractRepository implements SubscriptionContractRepository {
    private readonly byId = new Map<string, SubscriptionContractRecord>();
    private nextContractId = 1;
    private nextLineItemId = 1;

    clear(): void {
        this.byId.clear();
        this.nextContractId = 1;
        this.nextLineItemId = 1;
    }

    async list(filter: SubscriptionContractFilter): Promise<SubscriptionContractRecord[]> {
        return [...this.byId.values()]
            .filter((row) => !filter.tenantId || row.tenantId === filter.tenantId)
            .filter((row) => !filter.tenantIds || filter.tenantIds.includes(row.tenantId))
            .filter((row) => !filter.subscriberId || row.subscriberId === filter.subscriberId)
            .filter((row) => !filter.status || row.status === filter.status)
            .filter((row) => !filter.asOf || this.isActiveAt(row, filter.asOf))
            .filter((row) => !filter.runningFrom || this.runsFrom(row, filter.runningFrom))
            .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())
            .map((row) => this.cloneRecord(row));
    }

    async findById(contractId: string): Promise<SubscriptionContractRecord | null> {
        const row = this.byId.get(contractId);
        return row ? this.cloneRecord(row) : null;
    }

    async findActiveByTenantId(
        tenantId: string,
        asOf: Date = new Date(),
    ): Promise<SubscriptionContractRecord | null> {
        const active = [...this.byId.values()]
            .filter((row) => row.tenantId === tenantId)
            .filter((row) => this.isActiveAt(row, asOf))
            .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0];
        return active ? this.cloneRecord(active) : null;
    }

    async findByOriginalOfferId(offerId: string): Promise<SubscriptionContractRecord | null> {
        // Map order is insertion order, which is creation order here.
        const first = [...this.byId.values()].find((row) => row.originalOfferId === offerId);
        return first ? this.cloneRecord(first) : null;
    }

    async create(data: NewSubscriptionContractData): Promise<SubscriptionContractRecord> {
        const now = new Date();
        const id = `contract-${this.nextContractId++}`;
        const row: SubscriptionContractRecord = {
            id,
            tenantId: data.tenantId,
            subscriberId: data.parties.subscriberId,
            subscriber: { ...data.parties.subscriber },
            issuer: data.parties.issuer ? { ...data.parties.issuer } : null,
            partiesMigrated: data.partiesMigrated ?? false,
            taxTreatment: data.taxTreatment
                ? { ...data.taxTreatment, adapter: { ...data.taxTreatment.adapter } }
                : null,
            cancellationNoticeDays: data.cancellationNoticeDays,
            termsVersion: data.termsVersion,
            agreedAt: new Date(data.agreedAt),
            status: data.status ?? 'active',
            effectiveFrom: new Date(data.effectiveFrom),
            effectiveUntil: data.effectiveUntil ? new Date(data.effectiveUntil) : null,
            originalOfferId: data.originalOfferId ?? null,
            originalPlanVersionId: data.originalPlanVersionId ?? null,
            originalBundleVersionIds: [...(data.originalBundleVersionIds ?? [])],
            entitlementSnapshot: data.entitlementSnapshot
                ? cloneEntitlementSnapshot(data.entitlementSnapshot)
                : null,
            priceSnapshot: { ...data.priceSnapshot },
            promotionSnapshots: [...(data.promotionSnapshots ?? [])],
            promoCodeSnapshots: [...(data.promoCodeSnapshots ?? [])],
            termsSnapshot: data.termsSnapshot ? { ...data.termsSnapshot } : null,
            lineItems: data.lineItems.map((item) => ({
                ...item,
                id: `contract-line-${this.nextLineItemId++}`,
                contractId: id,
                minimumTermUntil: item.minimumTermUntil ? new Date(item.minimumTermUntil) : null,
                featuresSnapshot: [...item.featuresSnapshot],
                quotaEffectsSnapshot: { ...item.quotaEffectsSnapshot },
                metadata: item.metadata ? { ...item.metadata } : null,
                createdAt: now,
            })),
            createdAt: now,
            updatedAt: now,
        };
        this.byId.set(id, row);
        return this.cloneRecord(row);
    }

    async terminate(
        contractId: string,
        data: TerminateSubscriptionContractData,
    ): Promise<SubscriptionContractRecord> {
        const existing = this.byId.get(contractId);
        if (!existing || existing.tenantId !== data.tenantId) {
            throw subscriptionContractGone(contractId);
        }
        if (!ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES.includes(existing.status)) {
            throw subscriptionContractClosed(contractId, existing.status);
        }
        const updated: SubscriptionContractRecord = {
            ...existing,
            // Null means "end it by date": the row keeps the status it has and
            // leaves the active window when `effectiveUntil` passes.
            status: data.status ?? existing.status,
            effectiveUntil: new Date(data.effectiveUntil),
            updatedAt: new Date(),
        };
        this.byId.set(contractId, updated);
        return this.cloneRecord(updated);
    }

    async supersede(
        contractId: string,
        data: SupersedeSubscriptionContractData,
    ): Promise<SubscriptionContractRecord | null> {
        const existing = this.byId.get(contractId);
        if (!existing || existing.tenantId !== data.tenantId) return null;
        const asRead = data.readStatus ? [data.readStatus] : ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES;
        if (!asRead.includes(existing.status)) return null;
        if (existing.effectiveUntil?.getTime() !== data.readEffectiveUntil?.getTime()) return null;
        const updated: SubscriptionContractRecord = {
            ...existing,
            status: 'superseded',
            effectiveUntil: new Date(data.at),
            updatedAt: new Date(),
        };
        this.byId.set(contractId, updated);
        return this.cloneRecord(updated);
    }

    async listRegister(page: {
        window: ContractRegisterWindow;
        limit: number;
        after?: string;
    }): Promise<ContractRegisterRecordPage> {
        const latestFirst = (a: SubscriptionContractRecord, b: SubscriptionContractRecord) =>
            b.effectiveFrom.getTime() - a.effectiveFrom.getTime() ||
            b.createdAt.getTime() - a.createdAt.getTime() ||
            (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
        const ordered = [...this.byId.values()]
            .filter((row) => contractInsideWindow(row, page.window))
            .sort(latestFirst);
        const cursor = page.after === undefined ? undefined : this.byId.get(page.after);
        const rest = cursor ? ordered.filter((row) => latestFirst(row, cursor) > 0) : ordered;
        return {
            contracts: rest.slice(0, page.limit).map((row) => this.cloneRecord(row)),
            hasMore: rest.length > page.limit,
        };
    }

    async listRunningIssuers(
        limit: number,
        asOf: Date = new Date(),
    ): Promise<RunningContractIssuers> {
        const running = [...this.byId.values()]
            .filter((row) => row.status === 'active' || row.status === 'scheduled')
            .filter((row) => row.effectiveUntil === null || row.effectiveUntil > asOf)
            // The same tie-break the adapters use, `createdAt` included: this
            // fake is what a consumer's own tests run against, and an order it
            // decides differently is a test that passes here and fails there.
            .sort(
                (a, b) =>
                    a.effectiveFrom.getTime() - b.effectiveFrom.getTime() ||
                    a.createdAt.getTime() - b.createdAt.getTime() ||
                    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
            );
        return {
            total: running.length,
            contracts: running.slice(0, limit).map((row) => ({
                id: row.id,
                tenantId: row.tenantId,
                issuerLegalName: row.issuer?.legalName ?? null,
                effectiveFrom: new Date(row.effectiveFrom),
            })),
        };
    }

    private runsFrom(row: SubscriptionContractRecord, at: Date): boolean {
        return (
            ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES.includes(row.status) &&
            (row.effectiveUntil === null || row.effectiveUntil.getTime() > at.getTime())
        );
    }

    private isActiveAt(row: SubscriptionContractRecord, asOf: Date): boolean {
        if (row.status !== 'active' && row.status !== 'scheduled') return false;
        return (
            row.effectiveFrom.getTime() <= asOf.getTime() &&
            (row.effectiveUntil === null || row.effectiveUntil.getTime() > asOf.getTime())
        );
    }

    private cloneRecord(row: SubscriptionContractRecord): SubscriptionContractRecord {
        return {
            ...row,
            subscriber: { ...row.subscriber },
            issuer: row.issuer ? { ...row.issuer } : null,
            effectiveFrom: new Date(row.effectiveFrom),
            effectiveUntil: row.effectiveUntil ? new Date(row.effectiveUntil) : null,
            originalBundleVersionIds: [...row.originalBundleVersionIds],
            entitlementSnapshot: row.entitlementSnapshot
                ? cloneEntitlementSnapshot(row.entitlementSnapshot)
                : null,
            priceSnapshot: { ...row.priceSnapshot },
            promotionSnapshots: [...row.promotionSnapshots],
            promoCodeSnapshots: [...row.promoCodeSnapshots],
            termsSnapshot: row.termsSnapshot ? { ...row.termsSnapshot } : null,
            agreedAt: new Date(row.agreedAt),
            lineItems: row.lineItems.map((item) => ({
                ...item,
                minimumTermUntil: item.minimumTermUntil ? new Date(item.minimumTermUntil) : null,
                featuresSnapshot: [...item.featuresSnapshot],
                quotaEffectsSnapshot: { ...item.quotaEffectsSnapshot },
                metadata: item.metadata ? { ...item.metadata } : null,
                createdAt: new Date(item.createdAt),
            })),
            createdAt: new Date(row.createdAt),
            updatedAt: new Date(row.updatedAt),
        };
    }
}

/**
 * In-memory FakeSubscriberRepository — one live subscriber per tenant, customer
 * numbers counted from 10001 like the canonical schema, every tenant link kept
 * once it is closed, and corrections recorded with the values they replaced.
 * No transactions: `tx` is accepted and ignored.
 */
export class FakeSubscriberRepository implements SubscriberRepository {
    /** Where the canonical schema starts counting (`sql/constraints.postgres.sql`). */
    static readonly FIRST_CUSTOMER_NUMBER = 10001;

    private readonly byId = new Map<string, SubscriberRecord>();
    private readonly corrections: SubscriberCorrectionRecord[] = [];
    private readonly taxOriginChanges: SubscriberTaxOriginChangeRecord[] = [];
    private nextTaxOriginChangeId = 1;
    private readonly vatIdChecks: SubscriberVatIdCheckRecord[] = [];
    /** Which recorded check counts now, by subscriber. */
    private readonly currentVatIdCheck = new Map<string, string>();
    /** Since when the VAT id is held, by subscriber, where a correction set it. */
    private readonly vatIdSince = new Map<string, Date>();
    private nextSequence = FakeSubscriberRepository.FIRST_CUSTOMER_NUMBER;
    private nextCorrectionId = 1;
    /** The number each subscriber was assigned, apart from its prefix, as the schema keeps it. */
    private readonly numbers = new Map<string, { prefix: string; sequence: number }>();
    private readonly links: Array<SubscriberTenantLinkRecord & { subscriberId: string }> = [];
    /** The subscribers a join emptied, which the database's guard keeps as the join left them. */
    private readonly joined = new Set<string>();

    async createForTenant(data: CreateSubscriberData): Promise<SubscriberRecord | null> {
        if (this.liveFor(data.tenantId)) return null;
        const now = new Date();
        const sequence = this.nextSequence++;
        const { tenantId, customerNumberPrefix, ...details } = data;
        const record: SubscriberRecord = {
            ...details,
            id: `subscriber-${sequence}`,
            customerNumber: formatCustomerNumber(customerNumberPrefix, sequence),
            tenantId,
            migrated: false,
            createdAt: now,
            updatedAt: now,
        };
        this.byId.set(record.id, record);
        this.numbers.set(record.id, { prefix: customerNumberPrefix, sequence });
        this.links.push({ subscriberId: record.id, tenantId, linkedAt: now, unlinkedAt: null });
        return { ...record };
    }

    /**
     * Closes the subscriber's live tenant link at `at`, as the deletion of its
     * tenant does (`unlinkTenant`), named by the subscriber: a test that needs
     * a subscriber without a live tenant calls this rather than deleting one.
     */
    closeTenantLink(subscriberId: string, at: Date = new Date()): void {
        const live = this.links.find(
            (link) => link.subscriberId === subscriberId && link.unlinkedAt === null,
        );
        if (live) this.unlink(live, at);
    }

    /**
     * Links the subscriber to `tenantId` from `at`, as a join gives the
     * subscriber it joins into the tenant of the one joined: a test that needs
     * a subscriber to gain a tenant calls this rather than joining two.
     */
    linkTenant(subscriberId: string, tenantId: string, at: Date = new Date()): void {
        const record = this.byId.get(subscriberId);
        if (!record)
            throw new Error(`Linking ${tenantId}: subscriber ${subscriberId} is not kept.`);
        this.links.push({ subscriberId, tenantId, linkedAt: at, unlinkedAt: null });
        this.byId.set(subscriberId, { ...record, tenantId, updatedAt: at });
    }

    async unlinkTenant(tenantId: string, unlinkedAt: Date): Promise<boolean> {
        const live = this.links.find(
            (link) => link.tenantId === tenantId && link.unlinkedAt === null,
        );
        if (!live) return false;
        this.unlink(live, unlinkedAt);
        return true;
    }

    private unlink(live: SubscriberTenantLinkRecord & { subscriberId: string }, at: Date): void {
        live.unlinkedAt = at;
        const record = this.byId.get(live.subscriberId);
        if (record) this.byId.set(live.subscriberId, { ...record, tenantId: null });
    }

    async search(search: SubscriberSearch): Promise<SubscriberSearchPage> {
        const { terms } = search;
        const matches = (record: SubscriberRecord): boolean => {
            if (!terms) return true;
            const number = this.numbers.get(record.id);
            const wanted = terms.customerNumber;
            return (
                record.legalName.toLowerCase().includes(terms.legalName.toLowerCase()) ||
                (wanted !== null &&
                    number?.sequence === wanted.sequence &&
                    (wanted.prefix === null ||
                        number.prefix.toLowerCase() === wanted.prefix.toLowerCase())) ||
                (terms.vatId !== null && record.vatId === terms.vatId)
            );
        };
        const sequenceOf = (id: string): number => this.numbers.get(id)?.sequence ?? 0;
        const after = search.after === undefined ? undefined : this.numbers.get(search.after);
        const found = [...this.byId.values()]
            .filter(matches)
            .filter((record) => !search.withoutLiveTenant || record.tenantId === null)
            .filter((record) => !after || sequenceOf(record.id) < after.sequence)
            .sort((a, b) => sequenceOf(b.id) - sequenceOf(a.id));
        return {
            subscribers: found.slice(0, search.limit).map((record) => ({ ...record })),
            hasMore: found.length > search.limit,
        };
    }

    async listTenantLinks(subscriberId: string): Promise<SubscriberTenantLinkRecord[]> {
        return tenantLinksInOrder(
            this.links
                .filter((link) => link.subscriberId === subscriberId)
                .map(({ tenantId, linkedAt, unlinkedAt }) => ({ tenantId, linkedAt, unlinkedAt })),
        );
    }

    async findById(subscriberId: string): Promise<SubscriberRecord | null> {
        const record = this.byId.get(subscriberId);
        return record ? { ...record } : null;
    }

    async findByIds(ids: readonly string[]): Promise<SubscriberRecord[]> {
        return ids.flatMap((id) => {
            const record = this.byId.get(id);
            return record ? [{ ...record }] : [];
        });
    }

    async findByTenantId(tenantId: string): Promise<SubscriberRecord | null> {
        const record = this.liveFor(tenantId);
        return record ? { ...record } : null;
    }

    async updateContact(
        subscriberId: string,
        change: SubscriberContactChange,
        changedBy: string,
    ): Promise<SubscriberRecord | null> {
        const record = this.byId.get(subscriberId);
        if (!record) return null;
        this.refuseAJoinedSubscriber(subscriberId);
        const changedAt = new Date();
        const origin = taxOriginWrite(record, { country: change.country });
        const updated = { ...record, ...change, updatedAt: changedAt };
        this.byId.set(subscriberId, updated);
        this.recordTaxOriginChange(subscriberId, origin, changedBy, changedAt, null);
        return { ...updated };
    }

    async correctIdentity(
        subscriberId: string,
        data: SubscriberCorrectionData,
    ): Promise<SubscriberCorrectionResult | null> {
        const record = this.byId.get(subscriberId);
        if (!record) return null;
        const delta = identityCorrectionDelta(record, data.corrected);
        if (Object.keys(delta.corrected).length === 0) {
            return { subscriber: { ...record }, correction: null };
        }
        this.refuseAJoinedSubscriber(subscriberId);
        const changedAt = new Date();
        const origin = taxOriginWrite(record, { vatId: delta.corrected.vatId });
        const updated = {
            ...record,
            ...delta.corrected,
            updatedAt: changedAt,
        } as SubscriberRecord;
        this.byId.set(subscriberId, updated);
        if (origin.endsCountingVatIdCheck) {
            this.currentVatIdCheck.delete(subscriberId);
            this.vatIdSince.set(subscriberId, changedAt);
        }
        this.recordTaxOriginChange(subscriberId, origin, data.correctedBy, changedAt, data.reason);
        const correction: SubscriberCorrectionRecord = {
            id: `correction-${this.nextCorrectionId++}`,
            subscriberId,
            previous: delta.previous,
            corrected: delta.corrected,
            reason: data.reason,
            correctedBy: data.correctedBy,
            correctedAt: changedAt,
        };
        this.corrections.push(correction);
        return { subscriber: { ...updated }, correction: { ...correction } };
    }

    async listCorrections(subscriberId: string): Promise<SubscriberCorrectionRecord[]> {
        return this.corrections
            .filter((correction) => correction.subscriberId === subscriberId)
            .reverse()
            .map((correction) => ({ ...correction }));
    }

    async changeBusinessStatus(
        subscriberId: string,
        data: SubscriberBusinessStatusData,
    ): Promise<SubscriberBusinessStatusResult | null> {
        const record = this.byId.get(subscriberId);
        if (!record) return null;
        const origin = taxOriginWrite(record, { business: data.business });
        if (!origin.moved) return { subscriber: { ...record }, change: null };
        this.refuseAJoinedSubscriber(subscriberId);
        const changedAt = new Date();
        const updated = { ...record, business: data.business, updatedAt: changedAt };
        this.byId.set(subscriberId, updated);
        const change = this.recordTaxOriginChange(
            subscriberId,
            origin,
            data.changedBy,
            changedAt,
            data.reason,
        );
        return { subscriber: { ...updated }, change };
    }

    async recordVatIdCheck(
        subscriberId: string,
        check: VatIdCheck,
    ): Promise<RecordedVatIdCheck | null> {
        const record = this.byId.get(subscriberId);
        if (!record) return null;
        this.refuseAJoinedSubscriber(subscriberId);
        const recorded: SubscriberVatIdCheckRecord = {
            ...check,
            confirmation: { ...check.confirmation },
            id: `vat-id-check-${this.vatIdChecks.length + 1}`,
            subscriberId,
            recordedAt: new Date(),
        };
        this.vatIdChecks.push(recorded);
        const counting = this.countingCheck(subscriberId);
        const held = { vatId: record.vatId, vatIdSince: this.vatIdSince.get(subscriberId) ?? null };
        if (!keepsVatIdCheck(held, counting, recorded)) {
            return { recorded: { ...recorded }, current: counting && { ...counting } };
        }
        this.currentVatIdCheck.set(subscriberId, recorded.id);
        return { recorded: { ...recorded }, current: { ...recorded } };
    }

    async findCurrentVatIdCheck(subscriberId: string): Promise<SubscriberVatIdCheckRecord | null> {
        const counting = this.countingCheck(subscriberId);
        return counting && { ...counting };
    }

    async listVatIdChecks(subscriberId: string): Promise<SubscriberVatIdCheckRecord[]> {
        return this.vatIdChecks
            .filter((check) => check.subscriberId === subscriberId)
            .reverse()
            .sort((a, b) => b.checkedAt.getTime() - a.checkedAt.getTime())
            .map((check) => ({ ...check }));
    }

    async listForTenants(tenantIds: readonly string[]): Promise<SubscriberWithCurrentCheck[]> {
        return [...new Set(tenantIds)].flatMap((tenantId) => {
            const record = this.liveFor(tenantId);
            if (!record) return [];
            const counting = this.countingCheck(record.id);
            return [
                {
                    subscriber: { ...record },
                    currentVatIdCheck: counting && { ...counting },
                },
            ];
        });
    }

    async listTaxOriginChanges(subscriberId: string): Promise<SubscriberTaxOriginChangeRecord[]> {
        return this.taxOriginChanges
            .filter((change) => change.subscriberId === subscriberId)
            .reverse()
            .map((change) => ({ ...change }));
    }

    /**
     * Refused as the triggers of `1.0-a-subscriber-is-joined.postgres.sql`
     * refuse it in a database: a subscriber joined into another takes no
     * change and no row. A write that read the subscriber before the join and
     * writes after it fails here as it would there.
     */
    private refuseAJoinedSubscriber(subscriberId: string): void {
        if (!this.joined.has(subscriberId)) return;
        throw new Error(
            `Subscriber ${subscriberId} was joined into another subscriber and takes nothing ` +
                'more: the write is refused, and belongs to the subscriber it was joined into.',
        );
    }

    private countingCheck(subscriberId: string): SubscriberVatIdCheckRecord | null {
        const id = this.currentVatIdCheck.get(subscriberId);
        return this.vatIdChecks.find((check) => check.id === id) ?? null;
    }

    private recordTaxOriginChange(
        subscriberId: string,
        origin: TaxOriginWrite,
        changedBy: string,
        changedAt: Date,
        reason: string | null,
    ): SubscriberTaxOriginChangeRecord | null {
        if (!origin.moved) return null;
        const change: SubscriberTaxOriginChangeRecord = {
            id: `tax-origin-change-${this.nextTaxOriginChangeId++}`,
            subscriberId,
            previous: origin.previous,
            changed: origin.changed,
            changedBy,
            changedAt,
            reason,
        };
        this.taxOriginChanges.push(change);
        return { ...change };
    }

    private liveFor(tenantId: string): SubscriberRecord | undefined {
        return [...this.byId.values()].find((record) => record.tenantId === tenantId);
    }

    /** Whether a tenant is linked to the subscriber now. */
    hasLiveTenant(subscriberId: string): boolean {
        return this.links.some(
            (link) => link.subscriberId === subscriberId && link.unlinkedAt === null,
        );
    }

    /**
     * The subscribers a reduction may have something to do for, as far as this
     * fake knows: no tenant linked, not joined into another.
     */
    withoutLiveTenant(): SubscriberRecord[] {
        return [...this.byId.values()]
            .filter((record) => !this.joined.has(record.id) && !this.hasLiveTenant(record.id))
            .map((record) => ({ ...record }));
    }

    /** Empties the contact a reduction forgets, and says which fields held a value. */
    forgetContact(subscriberId: string, at: Date): ShrunkContactField[] {
        const record = this.byId.get(subscriberId);
        if (!record) return [];
        const held = contactHeldBy(record);
        const emptied = Object.fromEntries(held.map((field) => [field, null]));
        this.byId.set(subscriberId, { ...record, ...emptied, updatedAt: at });
        return held;
    }

    /** A subscriber as a join reads it, without what only the join repository knows. */
    joinSideOf(
        subscriberId: string,
    ): Pick<SubscriberJoinSide, 'subscriber' | 'links' | 'countingVatIdCheck'> | null {
        const record = this.byId.get(subscriberId);
        if (!record) return null;
        return {
            subscriber: { ...record },
            links: tenantLinksInOrder(
                this.links
                    .filter((link) => link.subscriberId === subscriberId)
                    .map(({ tenantId, linkedAt, unlinkedAt }) => ({
                        tenantId,
                        linkedAt,
                        unlinkedAt,
                    })),
            ),
            countingVatIdCheck: this.countingCheck(subscriberId),
        };
    }

    /** How many rows of the tables this fake keeps name the subscriber. */
    ownedBy(subscriberId: string): SubscriberJoinMoves {
        const of = (rows: ReadonlyArray<{ subscriberId: string }>) =>
            rows.filter((row) => row.subscriberId === subscriberId).length;
        return {
            subscriber_tenants: of(this.links),
            subscriber_corrections: of(this.corrections),
            subscriber_tax_origin_changes: of(this.taxOriginChanges),
            subscriber_vat_id_checks: of(this.vatIdChecks),
        };
    }

    /** Applies a join `planSubscriberJoin` decided, as an adapter writes it. */
    applyJoin(write: SubscriberJoinWrite): void {
        const { plan, joinedAt, joinedBy, reason } = write;
        const from = plan.fromSubscriberId;
        const into = plan.intoSubscriberId;
        const record = this.byId.get(into);
        const joined = this.byId.get(from);
        if (!record || !joined) throw new Error(`Joining ${from} into ${into}: one is not kept.`);
        for (const rows of [
            this.links,
            this.corrections,
            this.taxOriginChanges,
            this.vatIdChecks,
        ]) {
            for (const row of rows) if (row.subscriberId === from) row.subscriberId = into;
        }
        const live = this.links.find(
            (link) => link.subscriberId === into && link.unlinkedAt === null,
        );
        const updated: SubscriberRecord = {
            ...record,
            ...plan.contact,
            ...plan.identity?.corrected,
            tenantId: live?.tenantId ?? null,
            updatedAt: joinedAt,
        };
        if (plan.business !== undefined) updated.business = plan.business;
        this.byId.set(into, updated);
        // Its contact is emptied but the country: what the other one takes of
        // it is there, and a subscriber joined takes no change afterwards.
        const emptied = Object.fromEntries(contactHeldBy(joined).map((field) => [field, null]));
        this.byId.set(from, { ...joined, ...emptied, tenantId: null, updatedAt: joinedAt });
        this.joined.add(from);
        if (plan.vatIdCheck === 'adopted' && plan.adoptedVatIdCheckId) {
            this.currentVatIdCheck.set(into, plan.adoptedVatIdCheckId);
            const since = this.vatIdSince.get(from);
            if (since) this.vatIdSince.set(into, since);
            else this.vatIdSince.delete(into);
        } else if (plan.vatIdCheck === 'ended') {
            this.currentVatIdCheck.delete(into);
            this.vatIdSince.set(into, joinedAt);
        }
        this.currentVatIdCheck.delete(from);
        if (plan.identity) {
            this.corrections.push({
                id: `correction-${this.nextCorrectionId++}`,
                subscriberId: into,
                previous: plan.identity.previous,
                corrected: plan.identity.corrected,
                reason,
                correctedBy: joinedBy,
                correctedAt: joinedAt,
            });
        }
        if (plan.taxOrigin) {
            this.taxOriginChanges.push({
                id: `tax-origin-change-${this.nextTaxOriginChangeId++}`,
                subscriberId: into,
                previous: plan.taxOrigin.previous,
                changed: plan.taxOrigin.changed,
                changedBy: joinedBy,
                changedAt: joinedAt,
                reason,
            });
        }
    }
}

/**
 * In-memory FakeSubscriberJoinRepository over a `FakeSubscriberRepository`:
 * the links, corrections, changes of the tax origin and checks of the VAT id
 * it keeps move with a join, and the join is recorded. The other tables that
 * name a subscriber live in no fake here, so a join counts none of them, and no
 * payment method is in use. Deletions under way are read from the
 * `FakeTenantDeletionRepository` it is given, and none is without one; whether
 * a reduction of a subscriber is under way is asked of `reducing`, and none is
 * without it. No
 * database, so nothing to guard: a write after a join is refused by the
 * database's triggers (`SC-ADM-027`), which only the persistence contract
 * reaches.
 */
export class FakeSubscriberJoinRepository implements SubscriberJoinRepository {
    private readonly joins: SubscriberJoinRecord[] = [];
    private nextJoinId = 1;

    constructor(
        private readonly subscribers: FakeSubscriberRepository,
        private readonly tenantDeletions: Pick<
            FakeTenantDeletionRepository,
            'deletions'
        > | null = null,
        private readonly reducing: (subscriberId: string) => boolean = () => false,
    ) {}

    async hold(
        fromSubscriberId: string,
        intoSubscriberId: string,
    ): Promise<SubscriberJoinState | null> {
        const side = (subscriberId: string): SubscriberJoinSide | null => {
            const kept = this.subscribers.joinSideOf(subscriberId);
            if (!kept) return null;
            const joined = this.joins.find((join) => join.fromSubscriberId === subscriberId);
            return {
                ...kept,
                joinedIntoId: joined?.intoSubscriberId ?? null,
                paymentMethodsInUse: 0,
                deletionsUnderWay: (this.tenantDeletions?.deletions ?? []).filter(
                    (deletion) =>
                        deletion.subscriberId === subscriberId && deletion.closedAt === null,
                ).length,
                reductionUnderWay: this.reducing(subscriberId),
            };
        };
        const from = side(fromSubscriberId);
        const into = side(intoSubscriberId);
        if (!from || !into) return null;
        // No fake here keeps an invoice's write-offs, so none stands to take back.
        return {
            from,
            into,
            moving: this.subscribers.ownedBy(fromSubscriberId),
            writtenOff: [],
            writtenOffMoving: [],
        };
    }

    async join(write: SubscriberJoinWrite): Promise<SubscriberJoinRecord> {
        this.subscribers.applyJoin(write);
        const join: SubscriberJoinRecord = {
            id: `join-${this.nextJoinId++}`,
            fromSubscriberId: write.plan.fromSubscriberId,
            intoSubscriberId: write.plan.intoSubscriberId,
            reason: write.reason,
            joinedBy: write.joinedBy,
            joinedAt: write.joinedAt,
            digest: write.digest,
            moved: { ...write.plan.moving },
        };
        this.joins.push(join);
        return { ...join };
    }

    async listFor(subscriberIds: readonly string[]): Promise<SubscriberJoinRecord[]> {
        return this.joins
            .filter(
                (join) =>
                    subscriberIds.includes(join.fromSubscriberId) ||
                    subscriberIds.includes(join.intoSubscriberId),
            )
            .map((join) => ({ ...join }));
    }

    async protectionProblem(): Promise<string | null> {
        return null;
    }
}

/**
 * In-memory FakePlanVersionRepository — stores one PlanVersion per `planId`,
 * the most recently set, and answers it as the version on sale whatever the
 * moment. Real window semantics are tested against an adapter or against
 * `FakePlanRepository`, which keeps several versions per plan key.
 */
export class FakePlanVersionRepository implements PlanVersionRepository {
    private readonly byPlanId = new Map<string, PlanVersionRecord>();

    set(record: PlanVersionRecord): void {
        this.byPlanId.set(record.planId, record);
    }

    clear(): void {
        this.byPlanId.clear();
    }

    async findActive(
        planId: string,
        _asOf?: Date,
        _tx?: TransactionContext,
    ): Promise<PlanVersionRecord | null> {
        return this.byPlanId.get(planId) ?? null;
    }
}

/**
 * In-memory `TenantAccessHoldPort` for tests: one open reason per tenant, kind
 * and reference, as the partial unique index holds it in the database, and a
 * lift that lands once. Starts empty, so every tenant is open until a test
 * records a reason.
 */
export class FakeTenantAccessHoldRepository implements TenantAccessHoldPort {
    readonly holds: TenantAccessHold[] = [];
    private nextId = 1;

    async listOpen(tenantId: string, _tx?: TransactionContext): Promise<TenantAccessHold[]> {
        return this.open().filter((hold) => hold.tenantId === tenantId);
    }

    async listOpenFor(tenantIds: readonly string[]): Promise<TenantAccessHold[]> {
        return this.open().filter((hold) => tenantIds.includes(hold.tenantId));
    }

    async listTenantIdsHeldBy(kinds: readonly TenantAccessHoldKind[]): Promise<string[]> {
        const held = this.open().filter((hold) => kinds.includes(hold.kind));
        return [...new Set(held.map((hold) => hold.tenantId))];
    }

    async record(hold: NewTenantAccessHold): Promise<TenantAccessHold | null> {
        const taken = this.open().some(
            (open) =>
                open.tenantId === hold.tenantId &&
                open.kind === hold.kind &&
                open.reference === hold.reference,
        );
        if (taken) return null;
        const recorded: TenantAccessHold = {
            ...hold,
            id: `hold-${this.nextId++}`,
            liftedAt: null,
            liftedBy: null,
        };
        this.holds.push(recorded);
        return { ...recorded };
    }

    async lift(id: string, liftedAt: Date, liftedBy: string): Promise<TenantAccessHold | null> {
        const hold = this.holds.find((candidate) => candidate.id === id && !candidate.liftedAt);
        if (!hold) return null;
        hold.liftedAt = liftedAt;
        hold.liftedBy = liftedBy;
        return { ...hold };
    }

    async listAllOf(tenantId: string): Promise<TenantAccessHold[]> {
        return oldestFirst(
            this.holds.filter((hold) => hold.tenantId === tenantId),
            (hold) => hold.since,
        );
    }

    /** One caller at a time runs here, so the lock is the check alone. */
    async lockOpen(id: string): Promise<TenantAccessHold | null> {
        const hold = this.open().find((candidate) => candidate.id === id);
        return hold ? { ...hold } : null;
    }

    /** One caller at a time runs here, so the lock is the read alone. */
    async lockAllOf(tenantId: string): Promise<TenantAccessHold[]> {
        return this.listAllOf(tenantId);
    }

    async replaceActors(
        replacements: readonly { id: string; recordedBy: string; liftedBy: string | null }[],
    ): Promise<void> {
        for (const { id, recordedBy, liftedBy } of replacements) {
            const hold = this.holds.find((candidate) => candidate.id === id);
            if (hold) Object.assign(hold, { recordedBy, liftedBy });
        }
    }

    async forgetNotes(tenantId: string): Promise<void> {
        for (const hold of this.holds) {
            if (hold.tenantId === tenantId) hold.note = null;
        }
    }

    private open(): TenantAccessHold[] {
        return this.holds
            .filter((hold) => hold.liftedAt === null)
            .sort((a, b) => a.since.getTime() - b.since.getTime());
    }
}

/**
 * In-memory `SubscriptionEndPort` for tests: at most one end and one
 * announcement of a subscription not lifted, and none twice for one moment, as
 * the unique keys hold them in the database, and every download of the export,
 * as no key refuses one. What held a deletion past its day is kept once, and
 * refused where the checks of the table refuse it. Starts empty. A row a test
 * pushes without `liftedAt` or `deletionHeld` stands and was held by nothing,
 * as one written before the columns were.
 */
export class FakeSubscriptionEndRepository implements SubscriptionEndPort {
    readonly ends: SubscriptionEnd[] = [];
    readonly announcements: SubscriptionEndAnnouncement[] = [];
    readonly downloads: TenantExportDownload[] = [];
    private nextId = 1;

    async record(end: NewSubscriptionEnd): Promise<SubscriptionEnd | null> {
        if (keptAlready(this.ends, end)) return null;
        const recorded: SubscriptionEnd = {
            ...end,
            id: `end-${this.nextId++}`,
            liftedAt: null,
            deletionHeld: null,
        };
        this.ends.push(recorded);
        return { ...recorded };
    }

    async listFor(
        subscriptionIds: readonly string[],
        _tx?: TransactionContext,
    ): Promise<SubscriptionEnd[]> {
        return this.ends
            .filter((end) => standing(end) && subscriptionIds.includes(end.subscriptionId))
            .map((end) => ({ ...end }));
    }

    async listDeletingAfter(day: CalendarDay): Promise<SubscriptionEnd[]> {
        return this.ends
            .filter((end) => standing(end) && end.deletesOn > day)
            .sort((a, b) =>
                a.deletesOn !== b.deletesOn
                    ? a.deletesOn < b.deletesOn
                        ? -1
                        : 1
                    : a.subscriptionId < b.subscriptionId
                      ? -1
                      : 1,
            )
            .map((end) => ({ ...end }));
    }

    async announce(
        announcement: NewSubscriptionEndAnnouncement,
    ): Promise<SubscriptionEndAnnouncement | null> {
        if (keptAlready(this.announcements, announcement)) return null;
        const announced: SubscriptionEndAnnouncement = {
            ...announcement,
            id: `announcement-${this.nextId++}`,
            liftedAt: null,
        };
        this.announcements.push(announced);
        return { ...announced };
    }

    async listAnnouncedFor(
        subscriptionIds: readonly string[],
    ): Promise<SubscriptionEndAnnouncement[]> {
        return this.announcements
            .filter(
                (announced) =>
                    standing(announced) && subscriptionIds.includes(announced.subscriptionId),
            )
            .map((announced) => ({ ...announced }));
    }

    async lift(subscriptionId: string, liftedAt: Date): Promise<boolean> {
        const ofIt = (row: { subscriptionId: string; liftedAt?: Date | null }) =>
            row.subscriptionId === subscriptionId && standing(row);
        const end = this.ends.find(ofIt);
        if (!end) return false;
        end.liftedAt = liftedAt;
        const announced = this.announcements.find(ofIt);
        if (announced) announced.liftedAt = liftedAt;
        return true;
    }

    async recordDeletionHeld(
        endId: string,
        held: TenantDeletionHeldPastDay,
        _tx?: TransactionContext,
    ): Promise<boolean> {
        const end = this.ends.find((candidate) => candidate.id === endId && standing(candidate));
        if (!end || end.deletionHeld) return false;
        refuseAHoldTheDatabaseWould('subscription_ends', held);
        end.deletionHeld = structuredClone(held);
        return true;
    }

    async recordExportDownload(download: NewTenantExportDownload): Promise<TenantExportDownload> {
        const recorded: TenantExportDownload = { ...download, id: `download-${this.nextId++}` };
        this.downloads.push(recorded);
        return { ...recorded };
    }

    async listExportDownloadsFor(
        subscriptionIds: readonly string[],
    ): Promise<TenantExportDownload[]> {
        return this.downloads
            .filter((download) => subscriptionIds.includes(download.subscriptionId))
            .sort(
                (a, b) =>
                    a.downloadedAt.getTime() - b.downloadedAt.getTime() ||
                    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
            )
            .map((download) => ({ ...download }));
    }

    async listEndsOfTenant(tenantId: string): Promise<SubscriptionEnd[]> {
        return oldestFirst(
            this.ends.filter((end) => end.tenantId === tenantId),
            (end) => end.recordedAt,
        );
    }

    async listAnnouncedOfTenant(tenantId: string): Promise<SubscriptionEndAnnouncement[]> {
        return oldestFirst(
            this.announcements.filter((announced) => announced.tenantId === tenantId),
            (announced) => announced.announcedAt,
        );
    }

    async listExportDownloadsOfTenant(tenantId: string): Promise<TenantExportDownload[]> {
        return oldestFirst(
            this.downloads.filter((download) => download.tenantId === tenantId),
            (download) => download.downloadedAt,
        );
    }

    async replaceActors(replacements: {
        readonly ends: readonly { readonly id: string; readonly recordedBy: string }[];
        readonly announcements: readonly { readonly id: string; readonly announcedBy: string }[];
        readonly downloads: readonly {
            readonly id: string;
            readonly downloadedBy: string;
            readonly downloadedByUserId: string;
        }[];
    }): Promise<void> {
        for (const { id, recordedBy } of replacements.ends) {
            const end = this.ends.find((candidate) => candidate.id === id);
            if (end) end.recordedBy = recordedBy;
        }
        for (const { id, announcedBy } of replacements.announcements) {
            const announced = this.announcements.find((candidate) => candidate.id === id);
            if (announced) announced.announcedBy = announcedBy;
        }
        for (const { id, downloadedBy, downloadedByUserId } of replacements.downloads) {
            const download = this.downloads.find((candidate) => candidate.id === id);
            if (download) Object.assign(download, { downloadedBy, downloadedByUserId });
        }
    }
}

/** Throws where the checks of `table` refuse `held` as what held a deletion past its day. */
function refuseAHoldTheDatabaseWould(table: string, held: TenantDeletionHeldPastDay): void {
    const known = held.by.every((hold) => PLATFORM_DELETION_HOLDS.includes(hold));
    if (held.by.length === 0 || !known) {
        throw new Error(
            `${table}: what held a deletion past its day names at least one hold, and only ` +
                `${PLATFORM_DELETION_HOLDS.join(' or ')}.`,
        );
    }
}

/** Throws where the checks of a deletion's record refuse `reason`, written by the operator. */
function refuseAReasonTheDatabaseWould(reason: string): void {
    const refused = operatorReasonRefusal(reason);
    if (refused)
        throw new Error(`subscriber_tenant_deletions: an operator's reason is ${refused}.`);
}

/** Throws where the checks of a deletion's record refuse the operator's own deletion. */
function refuseAnOperatorsDeletionTheDatabaseWould(byOperator: TenantDeletionByOperator): void {
    if (!OPERATOR_DELETION_CATEGORIES.includes(byOperator.category) || !byOperator.confirmedAt) {
        throw new Error(
            "subscriber_tenant_deletions: the operator's own deletion names when it was " +
                `confirmed and one of ${OPERATOR_DELETION_CATEGORIES.join(', ')}.`,
        );
    }
    refuseAReasonTheDatabaseWould(byOperator.reason);
}

/** Whether an end or announcement stands: not lifted, or pushed by a test without the field. */
function standing(row: { liftedAt?: Date | null }): boolean {
    return !row.liftedAt;
}

/** Whether `rows` hold one of `next`'s subscription it would stand beside or repeat. */
function keptAlready(
    rows: readonly { subscriptionId: string; endsAt: Date; liftedAt?: Date | null }[],
    next: { subscriptionId: string; endsAt: Date },
): boolean {
    return rows.some(
        (row) =>
            row.subscriptionId === next.subscriptionId &&
            (standing(row) || row.endsAt.getTime() === next.endsAt.getTime()),
    );
}

/** Copies of `rows`, the oldest by `at` first, then by id. */
function oldestFirst<Row extends { id: string }>(
    rows: readonly Row[],
    at: (row: Row) => Date,
): Row[] {
    return rows
        .map((row) => ({ ...row }))
        .sort(
            (a, b) => at(a).getTime() - at(b).getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        );
}

/**
 * In-memory `InstallationMarkPort` for tests: at most one mark, written where
 * none stands and replaced only while the mark the caller read still stands, as
 * the conditional writes hold it in the database. Starts unmarked.
 */
export class FakeInstallationMarkRepository implements InstallationMarkPort {
    private mark: InstallationMark | null = null;

    async find(): Promise<InstallationMark | null> {
        return this.mark && { ...this.mark };
    }

    async markIfUnmarked(mark: InstallationMark): Promise<InstallationMark> {
        this.mark ??= { ...mark };
        return { ...this.mark };
    }

    async replace(
        current: Pick<InstallationMark, 'identifier' | 'testOperation'>,
        mark: InstallationMark,
    ): Promise<InstallationMark | null> {
        if (
            this.mark?.identifier !== current.identifier ||
            this.mark.testOperation !== current.testOperation
        ) {
            return null;
        }
        this.mark = { ...mark };
        return { ...this.mark };
    }
}

/** No commercial record at all: what a subscriber nobody invoiced counts. */
const NO_COMMERCIAL_RECORD: CommercialRecordCounts = {
    subscriber: 0,
    contracts: 0,
    charges: 0,
    invoices: 0,
    payments: 0,
    credits: 0,
};

/** A record and its stores, as a writer may change them; the port hands out copies. */
type MutableDeletion = {
    -readonly [Key in keyof TenantDeletionRecord]: TenantDeletionRecord[Key];
} & {
    stores: {
        store: string;
        position: number;
        countedAt: Date | null;
        counts: readonly TenantCount[];
        erasedAt: Date | null;
    }[];
};

/** A reduction as this fake keeps it. */
type MutableShrink = {
    -readonly [Key in keyof SubscriberShrinkRecord]: SubscriberShrinkRecord[Key];
};

/**
 * What a subscriber holds at the gateways, which lives in no fake here: a
 * test that keeps payment methods of its own hands them to
 * `FakeSubscriberShrinkRepository` through this.
 */
export interface FakeGatewayCustomers {
    /** The gateway customers of the subscriber's payment methods and setups. */
    customersOf(subscriberId: string): GatewayCustomerToForget[];
    /** Deletes the subscriber's payment methods and setups at `customers`, and counts them. */
    forget(
        subscriberId: string,
        customers: readonly GatewayCustomerToForget[],
    ): { paymentMethods: number; paymentMethodSetups: number };
}

/**
 * In-memory `SubscriberShrinkRepository` for tests: one open reduction per
 * subscriber, as the partial unique index holds it in the database, claims
 * that hold until they go stale, each gateway customer marked forgotten once,
 * and a close that empties the contact of the `FakeSubscriberRepository` it
 * is given. Without one it knows no subscriber: none is a candidate, none has
 * a tenant linked, and a close has no contact to empty. Payment methods live
 * in no fake here, so a subscriber has a gateway customer only where
 * `gatewayCustomers` says so. A transaction is the caller's, so nothing here
 * rolls back.
 */
export class FakeSubscriberShrinkRepository implements SubscriberShrinkRepository {
    readonly reductions: MutableShrink[] = [];
    private nextId = 1;

    constructor(
        private readonly subscribers: FakeSubscriberRepository | null = null,
        private readonly gatewayCustomers: FakeGatewayCustomers | null = null,
    ) {}

    /** Whether a reduction of the subscriber is under way, as a join asks it. */
    reducing(subscriberId: string): boolean {
        return this.open(subscriberId) !== undefined;
    }

    async listCandidates(page: { limit: number; after?: string }): Promise<string[]> {
        const after = page.after;
        return (this.subscribers?.withoutLiveTenant() ?? [])
            .filter((subscriber) => this.holds(subscriber))
            .map((subscriber) => subscriber.id)
            .filter((id) => after === undefined || id > after)
            .sort()
            .slice(0, page.limit);
    }

    async listUnderWay(page: { limit: number; after?: string }): Promise<string[]> {
        const after = page.after;
        return this.reductions
            .filter((reduction) => reduction.closedAt === null)
            .map((reduction) => reduction.subscriberId)
            .filter((id) => after === undefined || id > after)
            .sort()
            .slice(0, page.limit);
    }

    async holdsSomethingToForget(subscriberId: string): Promise<boolean> {
        const subscriber = await this.subscribers?.findById(subscriberId);
        return subscriber ? this.holds(subscriber) : false;
    }

    async gatewayCustomersOf(subscriberId: string): Promise<GatewayCustomerToForget[]> {
        return this.gatewayCustomers?.customersOf(subscriberId) ?? [];
    }

    async begin(
        subscriberId: string,
        customers: readonly GatewayCustomerToForget[],
        at: Date,
    ): Promise<SubscriberShrinkRecord | SubscriberShrinkNotBegun> {
        if (this.subscribers?.hasLiveTenant(subscriberId)) return 'tenant-linked';
        if (this.open(subscriberId)) return 'under-way';
        const begun: MutableShrink = {
            id: `shrink-${this.nextId++}`,
            subscriberId,
            startedAt: at,
            closedAt: null,
            outcome: null,
            abandonedBecause: null,
            customers: customers.map((customer) => ({ ...customer })),
            forgotten: null,
            attempts: 0,
            claimedAt: null,
            lastFailure: null,
        };
        this.reductions.push(begun);
        return { ...begun };
    }

    async claim(id: string, at: Date, staleBefore: Date): Promise<SubscriberShrinkRecord | null> {
        const kept = this.openById(id);
        if (!kept || (kept.claimedAt !== null && kept.claimedAt >= staleBefore)) return null;
        kept.claimedAt = at;
        return { ...kept };
    }

    async release(id: string, claimedAt: Date): Promise<void> {
        const kept = this.openById(id);
        if (kept?.claimedAt?.getTime() === claimedAt.getTime()) kept.claimedAt = null;
    }

    async markCustomerForgotten(
        id: string,
        gatewayAccount: string,
        customerRef: string,
        at: Date,
    ): Promise<void> {
        const kept = this.openById(id);
        if (!kept) return;
        kept.customers =
            withCustomerForgotten(kept.customers, gatewayAccount, customerRef, at) ??
            kept.customers;
    }

    async recordFailure(id: string, failure: SubscriberShrinkFailure): Promise<void> {
        const kept = this.openById(id);
        if (!kept) return;
        kept.lastFailure = { ...failure };
        kept.attempts += 1;
    }

    async close(
        id: string,
        close: SubscriberShrinkClose,
        at: Date,
    ): Promise<SubscriberShrinkRecord | 'tenant-linked' | null> {
        const kept = this.openById(id);
        if (!kept) return null;
        const shrinks = close.outcome === 'shrunk';
        if (shrinks && this.subscribers?.hasLiveTenant(kept.subscriberId)) return 'tenant-linked';
        const gone = forgottenCustomersOf(kept.customers);
        const deleted = this.gatewayCustomers?.forget(kept.subscriberId, gone) ?? {
            paymentMethods: 0,
            paymentMethodSetups: 0,
        };
        const contact = shrinks
            ? (this.subscribers?.forgetContact(kept.subscriberId, at) ?? [])
            : [];
        Object.assign(kept, {
            closedAt: at,
            claimedAt: null,
            outcome: close.outcome,
            abandonedBecause: close.outcome === 'abandoned' ? close.because : null,
            forgotten: shrinkForgottenColumn({
                contact,
                ...deleted,
                notices: close.outcome === 'shrunk' ? close.notices : 0,
                customers: kept.customers,
            }),
            customers: [],
        });
        return { ...kept };
    }

    async findOpen(subscriberId: string): Promise<SubscriberShrinkRecord | null> {
        const kept = this.open(subscriberId);
        return kept ? { ...kept } : null;
    }

    async listFor(subscriberId: string): Promise<SubscriberShrinkRecord[]> {
        return this.reductions
            .filter((kept) => kept.subscriberId === subscriberId)
            .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
            .map((kept) => ({ ...kept }));
    }

    private holds(subscriber: SubscriberRecord): boolean {
        return (
            contactHeldBy(subscriber).length > 0 ||
            (this.gatewayCustomers?.customersOf(subscriber.id).length ?? 0) > 0
        );
    }

    private open(subscriberId: string): MutableShrink | undefined {
        return this.reductions.find(
            (kept) => kept.subscriberId === subscriberId && kept.closedAt === null,
        );
    }

    private openById(id: string): MutableShrink | undefined {
        return this.reductions.find((kept) => kept.id === id && kept.closedAt === null);
    }
}

/**
 * In-memory `TenantDeletionRecordPort` for tests: one record per tenant, as
 * the unique key holds it in the database, claims that hold until they go
 * stale and that no halted record takes, and counts and confirmations recorded
 * once. What the checks of the table refuse is refused here. What the commercial
 * record counts is the test's to say through `commercialRecord`, which may
 * count the test's own in-memory stores; none at all unless it says. A
 * transaction is the caller's, so nothing here rolls back.
 */
export class FakeTenantDeletionRepository implements TenantDeletionRecordPort {
    readonly deletions: MutableDeletion[] = [];
    commercialRecord: (
        subscriberId: string,
    ) => CommercialRecordCounts | Promise<CommercialRecordCounts> = () => ({
        ...NO_COMMERCIAL_RECORD,
    });
    private nextId = 1;

    async begin(record: NewTenantDeletionRecord): Promise<TenantDeletionRecord | null> {
        if (this.deletions.some((row) => row.tenantId === record.tenantId)) return null;
        const heldPastDay = structuredClone(record.heldPastDay ?? null);
        if (heldPastDay) refuseAHoldTheDatabaseWould('subscriber_tenant_deletions', heldPastDay);
        const byOperator = structuredClone(record.byOperator ?? null);
        if (byOperator) refuseAnOperatorsDeletionTheDatabaseWould(byOperator);
        const row: MutableDeletion = {
            ...structuredClone(record),
            heldPastDay,
            byOperator,
            id: `deletion-${this.nextId++}`,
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
        this.deletions.push(row);
        return structuredClone(row);
    }

    async findForTenants(tenantIds: readonly string[]): Promise<TenantDeletionRecord[]> {
        return this.deletions
            .filter((row) => tenantIds.includes(row.tenantId))
            .map((row) => structuredClone(row));
    }

    async findForSubscriber(subscriberId: string): Promise<TenantDeletionRecord[]> {
        return this.deletions
            .filter((row) => row.subscriberId === subscriberId)
            .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
            .map((row) => structuredClone(row));
    }

    async claim(id: string, now: Date, staleBefore: Date): Promise<TenantDeletionRecord | null> {
        const row = this.open(id);
        if (!row || row.halt !== null) return null;
        if (row.claimedAt !== null && row.claimedAt >= staleBefore) return null;
        row.claimedAt = now;
        return structuredClone(row);
    }

    async renew(id: string, claimedAt: Date, now: Date): Promise<boolean> {
        const row = this.open(id);
        if (row?.claimedAt?.getTime() !== claimedAt.getTime()) return false;
        row.claimedAt = now;
        return true;
    }

    async release(id: string, claimedAt: Date): Promise<void> {
        const row = this.open(id);
        if (row?.claimedAt?.getTime() === claimedAt.getTime()) row.claimedAt = null;
    }

    async recordCounts(
        id: string,
        store: string,
        counts: readonly TenantCount[],
        at: Date,
    ): Promise<void> {
        const part = this.part(id, store);
        if (!part || part.countedAt !== null) return;
        Object.assign(part, { countedAt: at, counts: structuredClone([...counts]) });
    }

    async recordErased(id: string, store: string, at: Date): Promise<void> {
        const part = this.part(id, store);
        if (part && part.erasedAt === null) part.erasedAt = at;
    }

    async recordCommercial(
        id: string,
        which: 'before' | 'after',
        counts: CommercialRecordCounts,
    ): Promise<void> {
        const row = this.deletions.find((candidate) => candidate.id === id);
        if (!row) return;
        if (which === 'before') row.commercialBefore = { ...counts };
        else row.commercialAfter = { ...counts };
    }

    async recordFailure(
        id: string,
        failure: TenantDeletionFailure,
        halt: TenantDeletionRecordHalt | null,
    ): Promise<void> {
        const row = this.deletions.find((candidate) => candidate.id === id);
        if (!row) return;
        Object.assign(row, {
            lastFailure: { ...failure },
            attempts: row.attempts + 1,
            halt: halt ?? row.halt,
        });
    }

    async resume(
        id: string,
        haltedAt: Date,
        at: Date,
        accepted: TenantDeletionLossAccepted | null,
        _tx?: TransactionContext,
    ): Promise<boolean> {
        const row = this.open(id);
        if (!row || row.halt === null) return false;
        if (row.lastFailure?.at.getTime() !== haltedAt.getTime()) return false;
        if (accepted) refuseAReasonTheDatabaseWould(accepted.reason);
        const resumption = { at, lossAccepted: structuredClone(accepted) };
        Object.assign(row, {
            halt: null,
            lastFailure: null,
            claimedAt: null,
            resumptions: [...row.resumptions, resumption],
        });
        return true;
    }

    async close(id: string, at: Date): Promise<boolean> {
        const row = this.open(id);
        if (!row) return false;
        row.closedAt = at;
        return true;
    }

    async countCommercialRecord(subscriberId: string): Promise<CommercialRecordCounts> {
        return this.commercialRecord(subscriberId);
    }

    private open(id: string): MutableDeletion | undefined {
        return this.deletions.find((row) => row.id === id && row.closedAt === null);
    }

    private part(id: string, store: string): MutableDeletion['stores'][number] | undefined {
        return this.deletions
            .find((row) => row.id === id)
            ?.stores.find((part) => part.store === store);
    }
}

/**
 * Fake TransactionRunner for tests — runs the callback function directly
 * and passes a sentinel `tx` value. No rollback behavior, no atomic
 * guarantees — tests that need to check the tx semantics should run
 * against a real DB.
 */
export class FakeTransactionRunner implements TransactionRunner {
    /** Sentinel value passed through as the TransactionContext. */
    static readonly TX_SENTINEL = Symbol.for('saasicat/nest/FakeTransactionRunner.tx');

    runCount = 0;

    async run<T>(fn: (tx: TransactionContext) => Promise<T>): Promise<T> {
        this.runCount += 1;
        return fn(FakeTransactionRunner.TX_SENTINEL);
    }
}

/**
 * In-memory implementation of `BundleRepository` for tests of the
 * `BundlesService`. Implements the partial unique constraints (max. 1
 * draft per bundle) and the publish semantics (previous live gets
 * superseded) as pure-JS logic.
 */
export class FakeBundleRepository implements BundleRepository {
    private readonly bundles = new Map<string, BundleRow>();
    private readonly versions = new Map<string, BundleVersionRow>();
    private nextId = 1;

    private genId(prefix: string): string {
        // A real UUID format is expected by the ParseUUIDPipe at the
        // controller boundary; tests that call the service directly do not
        // need it — here we emit deterministic, valid UUIDs.
        const n = this.nextId++;
        const suffix = n.toString(16).padStart(12, '0');
        return `${prefix}aaaa-aaaa-aaaa-aaaa-${suffix}`;
    }

    private nowIso(): string {
        return new Date().toISOString();
    }

    // Test helpers
    seedBundle(row: BundleRow): void {
        this.bundles.set(row.id, row);
    }

    seedVersion(row: BundleVersionRow): void {
        this.versions.set(row.id, row);
    }

    clear(): void {
        this.bundles.clear();
        this.versions.clear();
    }

    // ─── Master operations ───

    async list(filter: BundleListFilter): Promise<BundleRow[]> {
        const excludeDeleted = filter.excludeDeleted ?? true;
        return [...this.bundles.values()].filter((b) => !excludeDeleted || b.deletedAt === null);
    }

    async findById(bundleId: string): Promise<BundleRow | null> {
        return this.bundles.get(bundleId) ?? null;
    }

    async findByKey(bundleKey: string): Promise<BundleRow | null> {
        for (const b of this.bundles.values()) {
            // Retired bundles included: the unique index does not exclude
            // them, and this answers the database's question.
            if (b.bundleKey === bundleKey) return b;
        }
        return null;
    }

    async create(data: CreateBundleData): Promise<BundleRow> {
        // `bundles_bundleKey_key` in memory — a key is taken once for the
        // whole installation, and a double claim fails here as it would there.
        if (await this.findByKey(data.bundleKey)) throw bundleKeyTaken(data.bundleKey);
        const now = this.nowIso();
        const row: BundleRow = {
            id: this.genId('bbbb'),
            bundleKey: data.bundleKey,
            label: data.label,
            description: data.description ?? null,
            icon: data.icon ?? null,
            sortOrder: data.sortOrder ?? 0,
            i18n: data.i18n ?? {},
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
        };
        this.bundles.set(row.id, row);
        return row;
    }

    async update(bundleId: string, data: UpdateBundleData): Promise<BundleRow> {
        const existing = this.bundles.get(bundleId);
        if (!existing) throw new Error(`Bundle '${bundleId}' not found`);
        const updated: BundleRow = {
            ...existing,
            label: data.label ?? existing.label,
            description: data.description !== undefined ? data.description : existing.description,
            icon: data.icon !== undefined ? data.icon : existing.icon,
            sortOrder: data.sortOrder ?? existing.sortOrder,
            i18n: data.i18n ?? existing.i18n,
            updatedAt: this.nowIso(),
        };
        this.bundles.set(bundleId, updated);
        return updated;
    }

    async softDelete(bundleId: string): Promise<void> {
        const existing = this.bundles.get(bundleId);
        if (!existing) throw new Error(`Bundle '${bundleId}' not found`);
        this.bundles.set(bundleId, { ...existing, deletedAt: this.nowIso() });
    }

    // ─── Version operations ───

    async listVersions(bundleId: string): Promise<BundleVersionRow[]> {
        return [...this.versions.values()]
            .filter((v) => v.bundleId === bundleId)
            .sort((a, b) => a.version - b.version);
    }

    async findVersionById(versionId: string): Promise<BundleVersionRow | null> {
        return this.versions.get(versionId) ?? null;
    }

    async findCurrentDraft(bundleId: string): Promise<BundleVersionRow | null> {
        for (const v of this.versions.values()) {
            if (v.bundleId === bundleId && v.publishedAt === null) return v;
        }
        return null;
    }

    async findLatestLive(bundleId: string): Promise<BundleVersionRow | null> {
        for (const v of this.versions.values()) {
            if (v.bundleId === bundleId && v.publishedAt !== null && v.supersededAt === null) {
                return v;
            }
        }
        return null;
    }

    async findActiveBundleVersion(
        bundleId: string,
        asOf: Date = new Date(),
    ): Promise<BundleVersionRow | null> {
        return onSale(
            [...this.versions.values()].filter((v) => v.bundleId === bundleId),
            asOf,
        );
    }

    async createDraft(data: CreateBundleVersionDraftData): Promise<BundleVersionRow> {
        const draft = await this.findCurrentDraft(data.bundleId);
        if (draft) {
            const bundleKey = (await this.findById(data.bundleId))?.bundleKey ?? data.bundleId;
            throw catalogDraftExists('BundleVersion', bundleKey, draft.version);
        }
        const all = await this.listVersions(data.bundleId);
        const nextVersion = all.length === 0 ? 1 : Math.max(...all.map((v) => v.version)) + 1;
        const now = this.nowIso();
        const row: BundleVersionRow = {
            id: this.genId('vvvv'),
            version: nextVersion,
            baseVersionId: data.baseVersionId ?? null,
            publishedAt: null,
            supersededAt: null,
            publishedChanges: null,
            changeNote: data.changeNote ?? '',
            nonRegressive: true,
            createdByUserId: data.createdByUserId ?? null,
            publishedByUserId: null,
            validFrom: data.validFrom ?? null,
            validUntil: data.validUntil ?? null,
            createdAt: now,
            updatedAt: now,
            bundleId: data.bundleId,
            bundleKey: this.bundles.get(data.bundleId)?.bundleKey ?? '',
            label: this.bundles.get(data.bundleId)?.label ?? '',
            features: data.features,
            quotas: data.quotas ?? {},
            compatibility: data.compatibility ?? {},
            pricingOverrides: data.pricingOverrides ?? [],
            monthlyNet: data.monthlyNet ?? null,
            yearlyNet: data.yearlyNet ?? null,
            marketed: data.marketed ?? true,
        };
        this.versions.set(row.id, row);
        return row;
    }

    async updateDraft(
        versionId: string,
        data: UpdateBundleVersionDraftData,
    ): Promise<BundleVersionRow> {
        const existing = this.versions.get(versionId);
        if (!existing) throw new Error(`BundleVersion '${versionId}' not found`);
        // The service checks editability (draft or published-but-future,
        //). The adapter only persists.
        const updated: BundleVersionRow = {
            ...existing,
            features: data.features ?? existing.features,
            quotas: data.quotas ?? existing.quotas,
            compatibility: data.compatibility ?? existing.compatibility,
            pricingOverrides: data.pricingOverrides ?? existing.pricingOverrides,
            monthlyNet: data.monthlyNet !== undefined ? data.monthlyNet : existing.monthlyNet,
            yearlyNet: data.yearlyNet !== undefined ? data.yearlyNet : existing.yearlyNet,
            marketed: data.marketed ?? existing.marketed,
            changeNote: data.changeNote ?? existing.changeNote,
            validFrom: data.validFrom !== undefined ? data.validFrom : existing.validFrom,
            validUntil: data.validUntil !== undefined ? data.validUntil : existing.validUntil,
            updatedAt: this.nowIso(),
        };
        this.versions.set(versionId, updated);
        return updated;
    }

    async deleteDraft(versionId: string): Promise<void> {
        const existing = this.versions.get(versionId);
        if (!existing) return;
        if (existing.publishedAt !== null) {
            throw catalogVersionAlreadyPublished('BundleVersion', versionId);
        }
        this.versions.delete(versionId);
    }

    async publishDraft(
        versionId: string,
        publishMeta: {
            publishedByUserId: string | null;
            publishedChanges: VersionChange[];
            nonRegressive: boolean;
            validFrom: Date;
            validUntil: Date | null;
        },
    ): Promise<BundleVersionRow> {
        // Refused the way the shipped adapters refuse, so a test of the race
        // path sees the answer the real stack gives rather than a 500.
        const draft = this.versions.get(versionId);
        if (!draft) throw catalogVersionGone('BundleVersion', versionId);
        if (draft.publishedAt !== null) {
            throw catalogVersionAlreadyPublished('BundleVersion', versionId);
        }
        const now = this.nowIso();
        const validFromIso = publishMeta.validFrom.toISOString();
        const validUntilIso = publishMeta.validUntil ? publishMeta.validUntil.toISOString() : null;
        // 1. Previous live → superseded + auto-succession (validUntil =
        //    validFrom of the successor - 1 day), analogous to FakePlanRepository.
        const previous = await this.findLatestLive(draft.bundleId);
        if (previous) {
            const dayMs = 24 * 60 * 60 * 1000;
            const inheritedValidUntil = new Date(
                publishMeta.validFrom.getTime() - dayMs,
            ).toISOString();
            this.versions.set(previous.id, {
                ...previous,
                supersededAt: now,
                validUntil: inheritedValidUntil,
                updatedAt: now,
            });
        }
        // 2. Draft → published
        const published: BundleVersionRow = {
            ...draft,
            publishedAt: now,
            publishedChanges: publishMeta.publishedChanges,
            nonRegressive: publishMeta.nonRegressive,
            publishedByUserId: publishMeta.publishedByUserId,
            validFrom: validFromIso,
            validUntil: validUntilIso,
            updatedAt: now,
        };
        this.versions.set(versionId, published);
        return published;
    }
}

/**
 * In-memory implementation of `MarketingProjectionRepository`. Enforces
 * uniqueness over (`targetType`, `targetVersionId`, `locale`) like the
 * DB schema.
 */
export class FakeMarketingProjectionRepository implements MarketingProjectionRepository {
    private readonly rows = new Map<string, MarketingProjectionRow>();
    private nextId = 1;

    private genId(): string {
        const n = this.nextId++;
        const suffix = n.toString(16).padStart(12, '0');
        return `mmmmaaaa-aaaa-aaaa-aaaa-${suffix}`;
    }

    private nowIso(): string {
        return new Date().toISOString();
    }

    seed(row: MarketingProjectionRow): void {
        this.rows.set(row.id, row);
    }

    clear(): void {
        this.rows.clear();
    }

    async list(filter: MarketingProjectionFilter): Promise<MarketingProjectionRow[]> {
        return [...this.rows.values()].filter((r) => {
            if (filter.targetType && r.targetType !== filter.targetType) return false;
            if (filter.targetVersionId && r.targetVersionId !== filter.targetVersionId)
                return false;
            if (filter.locale && r.locale !== filter.locale) return false;
            return true;
        });
    }

    async findById(id: string): Promise<MarketingProjectionRow | null> {
        return this.rows.get(id) ?? null;
    }

    async findByTarget(
        targetType: string,
        targetVersionId: string,
        locale: string,
    ): Promise<MarketingProjectionRow | null> {
        for (const r of this.rows.values()) {
            if (
                r.targetType === targetType &&
                r.targetVersionId === targetVersionId &&
                r.locale === locale
            ) {
                return r;
            }
        }
        return null;
    }

    async create(data: CreateMarketingProjectionData): Promise<MarketingProjectionRow> {
        const locale = data.locale ?? 'de';
        const existing = await this.findByTarget(data.targetType, data.targetVersionId, locale);
        if (existing) {
            throw marketingProjectionTaken({
                targetType: data.targetType,
                targetVersionId: data.targetVersionId,
                locale,
            });
        }
        const now = this.nowIso();
        const row: MarketingProjectionRow = {
            id: this.genId(),
            targetType: data.targetType,
            targetVersionId: data.targetVersionId,
            locale,
            displayLabel: data.displayLabel,
            description: data.description,
            visible: data.visible ?? true,
            badge: data.badge ?? '',
            topFeatures: data.topFeatures ?? [],
            trialEnabled: data.trialEnabled ?? false,
            trialDays: data.trialDays ?? 30,
            priceTag: data.priceTag ?? null,
            ctaLabel: data.ctaLabel ?? null,
            priority: data.priority ?? 0,
            highlight: data.highlight ?? false,
            createdAt: now,
            updatedAt: now,
        };
        this.rows.set(row.id, row);
        return row;
    }

    async update(id: string, data: UpdateMarketingProjectionData): Promise<MarketingProjectionRow> {
        const existing = this.rows.get(id);
        if (!existing) throw new Error(`MarketingProjection '${id}' not found`);
        const updated: MarketingProjectionRow = {
            ...existing,
            displayLabel: data.displayLabel ?? existing.displayLabel,
            description: data.description ?? existing.description,
            visible: data.visible ?? existing.visible,
            badge: data.badge ?? existing.badge,
            topFeatures: data.topFeatures ?? existing.topFeatures,
            trialEnabled: data.trialEnabled ?? existing.trialEnabled,
            trialDays: data.trialDays ?? existing.trialDays,
            priceTag: data.priceTag !== undefined ? data.priceTag : existing.priceTag,
            ctaLabel: data.ctaLabel !== undefined ? data.ctaLabel : existing.ctaLabel,
            priority: data.priority ?? existing.priority,
            highlight: data.highlight ?? existing.highlight,
            updatedAt: this.nowIso(),
        };
        this.rows.set(id, updated);
        return updated;
    }

    async delete(id: string): Promise<void> {
        if (!this.rows.has(id)) throw new Error(`MarketingProjection '${id}' not found`);
        this.rows.delete(id);
    }
}

// =============================================================================
// FakePlanRepository — in-memory `Plan` master.
// =============================================================================

export class FakePlanRepository implements PlanRepository {
    private readonly plans = new Map<string, PlanRow>();
    private readonly versions = new Map<string, PlanVersionRow>();
    private nextId = 1;
    private nextVersionId = 1;

    private genId(): string {
        const n = this.nextId++;
        const suffix = n.toString(16).padStart(12, '0');
        return `dddd-aaaa-aaaa-aaaa-aaaa-${suffix}`;
    }

    private genVersionId(): string {
        const n = this.nextVersionId++;
        const suffix = n.toString(16).padStart(12, '0');
        return `eeee-aaaa-aaaa-aaaa-aaaa-${suffix}`;
    }

    private nowIso(): string {
        return new Date().toISOString();
    }

    seed(row: PlanRow): void {
        this.plans.set(row.id, row);
    }

    seedVersion(row: PlanVersionRow): void {
        this.versions.set(row.id, row);
    }

    clear(): void {
        this.plans.clear();
        this.versions.clear();
    }

    async list(filter: PlanListFilter): Promise<PlanRow[]> {
        const excludeDeleted = filter.excludeDeleted ?? true;
        // Soft binding Plan.planKey === PlanVersion.planId (see lifecycle below).
        const liveKeys = filter.onlyPublished
            ? new Set(
                  [...this.versions.values()]
                      .filter((v) => v.publishedAt != null && v.supersededAt == null)
                      .map((v) => v.planId),
              )
            : null;
        return [...this.plans.values()].filter(
            (p) =>
                (!excludeDeleted || p.deletedAt === null) && (!liveKeys || liveKeys.has(p.planKey)),
        );
    }

    async findById(planId: string): Promise<PlanRow | null> {
        return this.plans.get(planId) ?? null;
    }

    async findByKey(planKey: string): Promise<PlanRow | null> {
        for (const p of this.plans.values()) {
            // Retired plans included, for the same reason as bundles: the
            // unique index does not exclude them.
            if (p.planKey === planKey) return p;
        }
        return null;
    }

    async create(data: CreatePlanData): Promise<PlanRow> {
        // `plans_planKey_key` in memory.
        if (await this.findByKey(data.planKey)) throw planKeyTaken(data.planKey);
        const now = this.nowIso();
        const row: PlanRow = {
            id: this.genId(),
            planKey: data.planKey,
            label: data.label,
            description: data.description ?? null,
            icon: data.icon ?? null,
            sortOrder: data.sortOrder ?? 0,
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
        };
        this.plans.set(row.id, row);
        return row;
    }

    async update(planId: string, data: UpdatePlanData): Promise<PlanRow> {
        const existing = this.plans.get(planId);
        if (!existing) throw new Error(`Plan '${planId}' not found`);
        const updated: PlanRow = {
            ...existing,
            label: data.label ?? existing.label,
            description: data.description ?? existing.description,
            icon: data.icon ?? existing.icon,
            sortOrder: data.sortOrder ?? existing.sortOrder,
            updatedAt: this.nowIso(),
        };
        this.plans.set(planId, updated);
        return updated;
    }

    async softDelete(planId: string): Promise<void> {
        const existing = this.plans.get(planId);
        if (!existing) throw new Error(`Plan '${planId}' not found`);
        const updated: PlanRow = {
            ...existing,
            deletedAt: this.nowIso(),
            updatedAt: this.nowIso(),
        };
        this.plans.set(planId, updated);
    }

    async hardDelete(planId: string): Promise<void> {
        const existing = this.plans.get(planId);
        if (!existing) return; // idempotent
        this.plans.delete(planId);
        // Safety net: also clean up any orphaned versions —
        // the service checks this beforehand, here it is only defense-in-depth.
        for (const [id, v] of this.versions.entries()) {
            if (v.planId === existing.planKey) this.versions.delete(id);
        }
    }

    // ─── Lifecycle ───
    // Binding Plan ↔ PlanVersion: PlanVersion.planId === Plan.planKey
    // (soft string reference). Lifecycle methods take planKey
    // as input — the service resolves the plan UUID beforehand.

    async listVersions(planKey: string): Promise<PlanVersionRow[]> {
        return [...this.versions.values()]
            .filter((v) => v.planId === planKey)
            .sort((a, b) => a.version - b.version);
    }

    async findVersionById(versionId: string): Promise<PlanVersionRow | null> {
        return this.versions.get(versionId) ?? null;
    }

    async findCurrentDraft(planKey: string): Promise<PlanVersionRow | null> {
        for (const v of this.versions.values()) {
            if (v.planId === planKey && v.publishedAt === null) return v;
        }
        return null;
    }

    async findLatestLivePlanVersion(planKey: string): Promise<PlanVersionRow | null> {
        const now = Date.now();
        const live = [...this.versions.values()].filter((v) => {
            if (v.planId !== planKey) return false;
            if (v.publishedAt === null) return false;
            if (v.supersededAt !== null) return false;
            if (v.endsAt) {
                const ends = new Date(v.endsAt).getTime();
                if (!Number.isNaN(ends) && ends <= now) return false;
            }
            return true;
        });
        live.sort((a, b) => b.version - a.version);
        return live[0] ?? null;
    }

    async findActivePlanVersion(
        planKey: string,
        asOf: Date = new Date(),
    ): Promise<PlanVersionRow | null> {
        return onSale(
            [...this.versions.values()].filter((v) => v.planId === planKey),
            asOf,
        );
    }

    async createPlanVersionDraft(data: CreatePlanVersionDraftData): Promise<PlanVersionRow> {
        // data.planId is already planKey here (the service has resolved it).
        const planKey = data.planId;
        const versions = [...this.versions.values()].filter((v) => v.planId === planKey);
        // `plan_versions_draft_per_plan` in memory.
        const draft = versions.find((v) => v.publishedAt === null);
        if (draft) throw catalogDraftExists('PlanVersion', planKey, draft.version);
        const nextVersion = versions.reduce((max, v) => Math.max(max, v.version), 0) + 1;
        const now = this.nowIso();
        const row: PlanVersionRow = {
            id: this.genVersionId(),
            planId: planKey,
            version: nextVersion,
            baseVersionId: data.baseVersionId ?? null,
            features: data.features,
            bundles: data.bundles ?? [],
            quotas: data.quotas,
            monthlyNet: data.monthlyNet,
            yearlyNet: data.yearlyNet,
            marketed: data.marketed ?? true,
            publishedAt: null,
            supersededAt: null,
            publishedChanges: null,
            changeNote: data.changeNote ?? '',
            nonRegressive: true,
            validFrom: data.validFrom ?? null,
            validUntil: data.validUntil ?? null,
            endsAt: null,
            createdByUserId: data.createdByUserId ?? null,
            publishedByUserId: null,
            createdAt: now,
            updatedAt: now,
        };
        this.versions.set(row.id, row);
        return row;
    }

    async updatePlanVersionDraft(
        versionId: string,
        data: UpdatePlanVersionDraftData,
    ): Promise<PlanVersionRow> {
        const existing = this.versions.get(versionId);
        if (!existing) throw new Error(`PlanVersion '${versionId}' not found`);
        const updated: PlanVersionRow = {
            ...existing,
            features: data.features ?? existing.features,
            bundles: data.bundles ?? existing.bundles ?? [],
            quotas: data.quotas ?? existing.quotas,
            monthlyNet: data.monthlyNet ?? existing.monthlyNet,
            yearlyNet: data.yearlyNet ?? existing.yearlyNet,
            marketed: data.marketed ?? existing.marketed,
            changeNote: data.changeNote ?? existing.changeNote,
            validFrom: data.validFrom === undefined ? existing.validFrom : data.validFrom,
            validUntil: data.validUntil === undefined ? existing.validUntil : data.validUntil,
            updatedAt: this.nowIso(),
        };
        this.versions.set(versionId, updated);
        return updated;
    }

    async publishPlanVersionDraft(
        versionId: string,
        publishMeta: {
            publishedByUserId: string | null;
            publishedChanges: VersionChange[];
            nonRegressive: boolean;
            validFrom: Date;
            validUntil: Date | null;
        },
    ): Promise<PlanVersionRow> {
        // Claimed like the shipped adapters claim: a version published once is
        // refused, not published again over its first publication.
        const draft = this.versions.get(versionId);
        if (!draft) throw catalogVersionGone('PlanVersion', versionId);
        if (draft.publishedAt !== null) {
            throw catalogVersionAlreadyPublished('PlanVersion', versionId);
        }
        const planKey = draft.planId;
        const now = this.nowIso();
        // Predecessor: supersededAt + auto-succession of validUntil
        // (= validFrom of the successor - 1 day).
        const dayMs = 24 * 60 * 60 * 1000;
        const inheritedValidUntil = new Date(publishMeta.validFrom.getTime() - dayMs).toISOString();
        for (const v of this.versions.values()) {
            if (
                v.planId === planKey &&
                v.publishedAt !== null &&
                v.supersededAt === null &&
                v.id !== versionId
            ) {
                this.versions.set(v.id, {
                    ...v,
                    supersededAt: now,
                    validUntil: v.validUntil ?? inheritedValidUntil,
                    updatedAt: now,
                });
            }
        }
        const published: PlanVersionRow = {
            ...draft,
            publishedAt: now,
            publishedChanges: publishMeta.publishedChanges,
            nonRegressive: publishMeta.nonRegressive,
            publishedByUserId: publishMeta.publishedByUserId,
            validFrom: publishMeta.validFrom.toISOString(),
            validUntil: publishMeta.validUntil ? publishMeta.validUntil.toISOString() : null,
            updatedAt: now,
        };
        this.versions.set(versionId, published);
        return published;
    }

    async deletePlanVersionDraft(versionId: string): Promise<void> {
        const existing = this.versions.get(versionId);
        if (!existing) return;
        if (existing.publishedAt !== null) {
            throw catalogVersionAlreadyPublished('PlanVersion', versionId);
        }
        this.versions.delete(versionId);
    }

    async terminate(versionId: string, endsAt: Date): Promise<PlanVersionRow> {
        const existing = this.versions.get(versionId);
        if (!existing) {
            throw new Error(`FakePlanRepository: PlanVersion '${versionId}' not found`);
        }
        const updated: PlanVersionRow = {
            ...existing,
            endsAt: endsAt.toISOString(),
            updatedAt: this.nowIso(),
        };
        this.versions.set(versionId, updated);
        return updated;
    }
}

function cloneEntitlementSnapshot(snapshot: EffectiveLimitsSnapshot): EffectiveLimitsSnapshot {
    return {
        plan: snapshot.plan,
        quotas: { ...snapshot.quotas },
        features: [...snapshot.features],
        ...(snapshot.leftOutBundleVersionIds
            ? { leftOutBundleVersionIds: [...snapshot.leftOutBundleVersionIds] }
            : {}),
    };
}

/**
 * The version on sale at `asOf` among one plan's or bundle's versions, by the
 * rule the adapters ask the database for: published and inside its window
 * (`isVersionActiveAt`, which also keeps a superseded version without a last
 * day off sale), the latest `validFrom` first — a version without one last —
 * then the highest number.
 */
function onSale<
    T extends {
        publishedAt: string | null;
        validFrom: string | null;
        validUntil: string | null;
        supersededAt: string | null;
        endsAt?: string | null;
        version: number;
    },
>(versions: T[], asOf: Date): T | null {
    const startOf = (v: T): number => (v.validFrom ? new Date(v.validFrom).getTime() : -Infinity);
    const onSaleNow = versions.filter((v) => v.publishedAt !== null && isVersionActiveAt(v, asOf));
    onSaleNow.sort((a, b) => startOf(b) - startOf(a) || b.version - a.version);
    return onSaleNow[0] ?? null;
}
