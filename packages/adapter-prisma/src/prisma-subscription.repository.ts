import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    customLimitsReader,
    type SubscriptionRecord,
    type SubscriptionRepository,
    type TransactionContext,
} from '@saasicat/core';
import {
    PRISMA_CLIENT_TOKEN,
    type PlanRowLike,
    type PlanVersionRowLike,
    type PrismaModelDelegateLike,
    type SubscriptionRowLike,
} from './prisma-client-token.js';
import {
    PRISMA_SCHEMA_OPTIONS_TOKEN,
    createPrismaPlanBindingResolver,
    getPrismaDelegate,
    resolvePrismaSchemaOptions,
    type PrismaPlanBindingResolver,
    type PrismaSchemaOptions,
} from './prisma-plan-binding.js';
import { toQuotaMap, toStringArray } from './tx.js';

const ACTIVE_STATUSES = ['ACTIVE', 'TRIAL'];

interface SubscriptionBundleDbRow {
    bundleVersionId: string;
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
}

/** Root-client fields used directly; subscription and PlanVersion delegates are configurable. */
interface SubscriptionRepositoryClient {
    /** Used by normalized semantic-key ↔ UUID binding. */
    plan: unknown;
}

/** Narrow transaction/root view used by repository operations. */
interface SubscriptionPrisma {
    plan: PrismaModelDelegateLike<PlanRowLike>;
    $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

/**
 * `SubscriptionRepository` against the canonical `subscriptions` +
 * `plan_versions` tables.
 *
 * BundleVersion booking counts are an optional capability. Configure
 * `tenantSubscription.subscriptionBundleDelegate` for schemas carrying the
 * `subscription_bundles` junction; without it the platform keeps affected
 * versions frozen (fail-closed).
 */
@Injectable()
export class PrismaSubscriptionRepository implements SubscriptionRepository {
    readonly countByBundleVersionId?: (bundleVersionId: string) => Promise<number>;

    private readonly logger = new Logger(PrismaSubscriptionRepository.name);
    /** Limits in the platform's shape; an unread shape is logged once per subscription. */
    private readonly customLimitsOf = customLimitsReader((line) => this.logger.warn(line));
    private readonly binding: PrismaPlanBindingResolver;
    private readonly planVersionDelegateName: string;
    private readonly subscriptionDelegateName: string;
    private readonly subscriptionBundleDelegateName: string | false;

    constructor(
        @Inject(PRISMA_CLIENT_TOKEN) private readonly prisma: SubscriptionRepositoryClient,
        @Optional()
        @Inject(PRISMA_SCHEMA_OPTIONS_TOKEN)
        options?: PrismaSchemaOptions,
    ) {
        const schema = resolvePrismaSchemaOptions(options);
        this.binding = createPrismaPlanBindingResolver(options?.planBinding);
        this.planVersionDelegateName = schema.delegates.entitlementPlanVersion;
        this.subscriptionDelegateName = schema.tenantSubscription.delegate;
        this.subscriptionBundleDelegateName = schema.tenantSubscription.subscriptionBundleDelegate;
        if (this.subscriptionBundleDelegateName) {
            this.countByBundleVersionId = (bundleVersionId) =>
                this.countActiveBundleBindings(bundleVersionId);
        }
    }

    private db(tx?: TransactionContext): SubscriptionPrisma {
        return (tx ?? this.prisma) as unknown as SubscriptionPrisma;
    }

    async findByTenantId(tenantId: string): Promise<SubscriptionRecord | null> {
        return this.loadByTenantId(this.db(), tenantId);
    }

    async findByTenantIdLocked(
        tenantId: string,
        tx: TransactionContext,
    ): Promise<SubscriptionRecord | null> {
        const db = this.db(tx);
        // Row lock first — serializes, for the rest of the transaction, every
        // transaction that locks the same tenant (enforceLimit(), an add-on
        // booking, the conclusion of an offer). `FOR NO KEY UPDATE`, not
        // `FOR UPDATE`: the holder changes no key of the row, so a write that
        // only refers to it — a booking, a promo redemption, whose foreign key
        // takes `KEY SHARE` — goes through, while a second locker and a write
        // of the row itself still wait. With `FOR UPDATE` a conclusion holding
        // the row and waiting on a promo code would deadlock with a redemption
        // of that code holding it and waiting on the row. This intentionally
        // targets the canonical physical `subscriptions` table even when the
        // Prisma model delegate has another name (via @@map("subscriptions")).
        await db.$queryRaw`SELECT id FROM subscriptions WHERE "tenantId" = ${tenantId} FOR NO KEY UPDATE`;
        return this.loadByTenantId(db, tenantId);
    }

    async countByPlanVersionId(planVersionId: string): Promise<number> {
        // Single COUNT over both FK columns — two separate queries would race. A
        // version a scheduled change will bind is booked as much as one bound.
        return this.subscriptions(this.db()).count({
            where: { OR: [{ planVersionId }, { pendingChangeVersionId: planVersionId }] },
        });
    }

    async countActiveByPlanKey(): Promise<Record<string, number>> {
        const db = this.db();
        const subscriptions = await this.subscriptions(db).findMany({
            // Status alone answers the wrong question. A cancellation that has
            // taken effect leaves the column at ACTIVE — nothing transitions it
            // — so a plan's tenant count in the SuperAdmin UI would carry every
            // customer who ever left.
            //
            // Three branches, because the effective date lives in two places.
            // On a row written before the fields separated it is `canceledAt`
            // and the second column is null; reading only the second excludes
            // that customer on the day they DECLARE, months before they leave,
            // and the migration guide promises no backfill is needed.
            where: {
                status: { in: ACTIVE_STATUSES },
                OR: [
                    { canceledAt: null },
                    { canceledEffectiveAt: { gt: new Date() } },
                    { canceledEffectiveAt: null, canceledAt: { gt: new Date() } },
                ],
            },
            select: { planVersionId: true },
        });
        const versionIds = [
            ...new Set(subscriptions.map((subscription) => subscription.planVersionId)),
        ];
        if (versionIds.length === 0) return {};

        const planVersions = await this.planVersions(db).findMany({
            where: { id: { in: versionIds } },
            select: { id: true, planId: true },
        });
        const planVersionById = new Map(
            planVersions.map((planVersion) => [planVersion.id, planVersion]),
        );
        const storedPlanIds = [...new Set(planVersions.map((planVersion) => planVersion.planId))];
        const planKeyByStoredId = await this.planKeys(db, storedPlanIds);

        const counts: Record<string, number> = {};
        for (const subscription of subscriptions) {
            const planVersion = planVersionById.get(subscription.planVersionId);
            const planKey = planVersion ? planKeyByStoredId.get(planVersion.planId) : undefined;
            // A reference to a plan that is not there fails closed. The
            // concrete PlanVersion, not denormalized Subscription.plan, is the
            // authoritative plan identity.
            if (!planKey) continue;
            counts[planKey] = (counts[planKey] ?? 0) + 1;
        }
        return counts;
    }

    private async countActiveBundleBindings(bundleVersionId: string): Promise<number> {
        if (!this.subscriptionBundleDelegateName) {
            throw new Error('SubscriptionBundle counting is not configured.');
        }
        return getPrismaDelegate<SubscriptionBundleDbRow>(
            this.prisma,
            this.subscriptionBundleDelegateName,
        ).count({
            where: {
                bundleVersionId,
                OR: [{ canceledAt: null }, { canceledEffectiveAt: { gt: new Date() } }],
            },
        });
    }

    private async loadByTenantId(
        db: SubscriptionPrisma,
        tenantId: string,
    ): Promise<SubscriptionRecord | null> {
        const row = await this.subscriptions(db).findUnique({ where: { tenantId } });
        if (!row) return null;
        return this.toRecord(db, row);
    }

    private async toRecord(
        db: SubscriptionPrisma,
        row: SubscriptionRowLike,
    ): Promise<SubscriptionRecord> {
        const planVersion = await this.planVersions(db).findUnique({
            where: { id: row.planVersionId },
        });
        if (!planVersion) {
            throw new Error(
                `Subscription ${row.id} references missing PlanVersion ${row.planVersionId}.`,
            );
        }
        const planKey = await this.binding.toPlanKey(db, planVersion.planId);
        return {
            id: row.id,
            tenantId: row.tenantId,
            // The concrete PlanVersion is authoritative. This also normalizes
            // legacy rows whose denormalized `Subscription.plan` drifted.
            plan: planKey,
            status: row.status,
            isPilot: row.isPilot,
            trialEntitlementPlan: row.trialEntitlementPlan,
            pendingPlan: row.pendingPlan,
            pendingEffectiveAt: row.pendingEffectiveAt,
            customLimits: this.customLimitsOf(row.id, row.customLimits),
            // Entitlement resolution ends a subscription by reading these. An
            // adapter that leaves them out grants a subscription that ended
            // last January everything it had — which is why the port requires
            // them rather than defaulting them to null here.
            canceledAt: row.canceledAt ?? null,
            canceledEffectiveAt: row.canceledEffectiveAt ?? null,
            billingWindow: {
                billingCycle: row.billingCycle,
                currentPeriodStart: row.currentPeriodStart ?? null,
                currentPeriodEnd: row.currentPeriodEnd ?? null,
            },
            pendingBillingCycle: row.pendingBillingCycle ?? null,
            pendingChangeVersionId: row.pendingChangeVersionId ?? null,
            trialEndsAt: row.trialEndsAt ?? null,
            minimumTermUntil: row.minimumTermUntil ?? null,
            planVersionId: row.planVersionId,
            planVersion: {
                planId: planKey,
                quotas: toQuotaMap(planVersion.quotas),
                features: toStringArray(planVersion.features),
            },
        };
    }

    private planVersions(client: unknown): PrismaModelDelegateLike<PlanVersionRowLike> {
        return getPrismaDelegate(client, this.planVersionDelegateName);
    }

    private subscriptions(client: unknown): PrismaModelDelegateLike<SubscriptionRowLike> {
        return getPrismaDelegate(client, this.subscriptionDelegateName);
    }

    /**
     * Maps whatever `PlanVersion.planId` holds onto the semantic plan key.
     *
     * Under `normalized-plan-id` that is a lookup; under `legacy-plan-key` the
     * stored value already is the key and maps to itself — but only for a plan
     * that exists, so a version left behind by a deleted plan drops out of the
     * count instead of inventing one.
     */
    private async planKeys(
        db: SubscriptionPrisma,
        storedPlanIds: string[],
    ): Promise<Map<string, string>> {
        if (storedPlanIds.length === 0) return new Map();

        if (this.binding.mode === 'normalized-plan-id') {
            const plans = await db.plan.findMany({
                where: { id: { in: storedPlanIds } },
                select: { id: true, planKey: true },
            });
            return new Map(plans.map((plan) => [plan.id, plan.planKey]));
        }

        const plans = await db.plan.findMany({
            where: { planKey: { in: storedPlanIds } },
            select: { planKey: true },
        });
        return new Map(plans.map((plan) => [plan.planKey, plan.planKey]));
    }
}
