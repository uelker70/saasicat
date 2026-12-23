import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    CancelledSubscription,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
    TenantSubscriptionUsage,
    TransactionContext,
} from '@saasicat/core';
import { toContractAgreement } from '@saasicat/core';
import {
    PRISMA_CLIENT_TOKEN,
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
import { resolveClient, toStringArray } from './tx.js';

interface SubscriptionUsageClient {
    plan: unknown;
}

/**
 * Rich subscription read adapter for `GET /billing/usage`.
 *
 * It uses flat delegate reads instead of Prisma `include`, so it stays
 * structurally compatible with consumer-generated clients and with the
 * configurable subscription/PlanVersion delegate names.
 */
@Injectable()
export class PrismaSubscriptionUsageAdapter implements SubscriptionUsagePort {
    private readonly binding: PrismaPlanBindingResolver;
    private readonly planVersionDelegateName: string;
    private readonly subscriptionDelegateName: string;

    constructor(
        @Inject(PRISMA_CLIENT_TOKEN) private readonly prisma: SubscriptionUsageClient,
        @Optional()
        @Inject(PRISMA_SCHEMA_OPTIONS_TOKEN)
        options?: PrismaSchemaOptions,
    ) {
        const schema = resolvePrismaSchemaOptions(options);
        this.binding = createPrismaPlanBindingResolver(options?.planBinding);
        this.planVersionDelegateName = schema.delegates.entitlementPlanVersion;
        this.subscriptionDelegateName = schema.tenantSubscription.delegate;
    }

    async findForTenant(
        tenantId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionUsageRecord | null> {
        const client = resolveClient(this.prisma, tx);
        const subscription = await this.subscriptions(client).findUnique({ where: { tenantId } });
        if (!subscription) return null;

        const planVersion = await this.planVersions(client).findUnique({
            where: { id: subscription.planVersionId },
        });
        if (!planVersion) {
            throw new Error(
                `Subscription ${subscription.id} references missing PlanVersion ${subscription.planVersionId}.`,
            );
        }

        return this.toRecord(subscription, planVersion, client);
    }

    /**
     * Two reads whatever the number of subscriptions: the plan's earlier
     * versions, and the subscriptions bound to them.
     */
    async listBoundToEarlierVersions(
        planKey: string,
        version: number,
    ): Promise<TenantSubscriptionUsage[]> {
        const storedPlanId = await this.binding.findStoragePlanId(this.prisma, planKey);
        if (storedPlanId === null) return [];
        const earlier = await this.planVersions().findMany({
            where: { planId: storedPlanId, version: { lt: version } },
        });
        if (earlier.length === 0) return [];
        const bound = new Map(earlier.map((row) => [row.id, row]));
        const subscriptions = await this.subscriptions().findMany({
            where: { planVersionId: { in: [...bound.keys()] } },
            orderBy: { id: 'asc' },
        });
        return Promise.all(
            subscriptions.map(async (subscription) => ({
                tenantId: subscription.tenantId,
                subscription: await this.toRecord(
                    subscription,
                    bound.get(subscription.planVersionId)!,
                ),
            })),
        );
    }

    /** Two reads whatever the number of subscriptions: the subscriptions, and their versions. */
    async listByIds(subscriptionIds: readonly string[]): Promise<TenantSubscriptionUsage[]> {
        if (subscriptionIds.length === 0) return [];
        return this.withTheirVersions(
            await this.subscriptions().findMany({
                where: { id: { in: [...subscriptionIds] } },
                orderBy: { id: 'asc' },
            }),
        );
    }

    /** Two reads whatever the number of tenants: their subscriptions, and the versions of those. */
    async listForTenants(tenantIds: readonly string[]): Promise<TenantSubscriptionUsage[]> {
        if (tenantIds.length === 0) return [];
        return this.withTheirVersions(
            await this.subscriptions().findMany({
                where: { tenantId: { in: [...tenantIds] } },
                orderBy: { id: 'asc' },
            }),
        );
    }

    /** Two reads whatever the number of subscriptions: the version, and the subscriptions on it. */
    async listBoundToVersion(planVersionId: string): Promise<TenantSubscriptionUsage[]> {
        const planVersion = await this.planVersions().findUnique({ where: { id: planVersionId } });
        if (!planVersion) return [];
        const subscriptions = await this.subscriptions().findMany({
            where: { planVersionId },
            orderBy: { id: 'asc' },
        });
        return Promise.all(
            subscriptions.map(async (subscription) => ({
                tenantId: subscription.tenantId,
                subscription: await this.toRecord(subscription, planVersion),
            })),
        );
    }

    /** One read: the subscriptions with either cancellation date set, landed or not. */
    async listCancelled(): Promise<CancelledSubscription[]> {
        const subscriptions = await this.subscriptions().findMany({
            where: { OR: [{ canceledAt: { not: null } }, { canceledEffectiveAt: { not: null } }] },
            orderBy: { id: 'asc' },
        });
        return subscriptions.map((subscription) => ({
            tenantId: subscription.tenantId,
            subscriptionId: subscription.id,
            canceledAt: subscription.canceledAt ?? null,
            canceledEffectiveAt: subscription.canceledEffectiveAt ?? null,
        }));
    }

    /** The subscriptions read, each with the version it is on: one more read for all of them. */
    private async withTheirVersions(
        subscriptions: readonly SubscriptionRowLike[],
    ): Promise<TenantSubscriptionUsage[]> {
        const versionIds = [...new Set(subscriptions.map((row) => row.planVersionId))];
        const versions = new Map(
            (await this.planVersions().findMany({ where: { id: { in: versionIds } } })).map(
                (row) => [row.id, row],
            ),
        );
        return Promise.all(
            subscriptions.map(async (subscription) => {
                const planVersion = versions.get(subscription.planVersionId);
                if (!planVersion) {
                    throw new Error(
                        `Subscription ${subscription.id} references missing PlanVersion ${subscription.planVersionId}.`,
                    );
                }
                return {
                    tenantId: subscription.tenantId,
                    subscription: await this.toRecord(subscription, planVersion),
                };
            }),
        );
    }

    private async toRecord(
        subscription: SubscriptionRowLike,
        planVersion: PlanVersionRowLike,
        client: SubscriptionUsageClient = this.prisma,
    ): Promise<SubscriptionUsageRecord & { id: string }> {
        const planVersionRecord = await this.toPlanVersion(planVersion, client);

        return {
            id: subscription.id,
            // The concrete PlanVersion is authoritative and also normalizes
            // UUID-backed plan bindings to their public plan key.
            plan: planVersionRecord.planId,
            billingCycle: subscription.billingCycle,
            status: subscription.status,
            isPilot: subscription.isPilot,
            pilotEndsAt: subscription.pilotEndsAt ?? null,
            trialEndsAt: subscription.trialEndsAt ?? null,
            startedAt: subscription.startedAt,
            currentPeriodStart: subscription.currentPeriodStart ?? null,
            currentPeriodEnd: subscription.currentPeriodEnd ?? null,
            // Without these three the cancellation rules read a term that is
            // always null and the tenant page shows a cancelled subscription as
            // running: the fields exist on the record, the shipped adapter did
            // not map them, and every consumer using it got the defaults.
            minimumTermUntil: subscription.minimumTermUntil ?? null,
            canceledAt: subscription.canceledAt ?? null,
            canceledEffectiveAt: subscription.canceledEffectiveAt ?? null,
            billingAnchorDay: subscription.billingAnchorDay ?? null,
            billingTimeZone: subscription.billingTimeZone ?? null,
            pendingPlan: subscription.pendingPlan,
            pendingBillingCycle: subscription.pendingBillingCycle ?? null,
            pendingEffectiveAt: subscription.pendingEffectiveAt,
            // Passed through as read: a schema may leave the column out, and
            // "not answered" is not "no version scheduled" — the run that makes
            // a scheduled change holds the version against its query only
            // where this record answers it.
            pendingChangeVersionId: subscription.pendingChangeVersionId,
            pendingAgreement: toContractAgreement(
                {
                    termsVersion: subscription.pendingTermsVersion,
                    cancellationNoticeDays: subscription.pendingCancellationNoticeDays,
                    agreedAt: subscription.pendingAgreedAt,
                },
                `Subscription ${subscription.id}'s scheduled change`,
            ),
            planVersion: planVersionRecord,
            packageSnapshot: subscription.packageSnapshot ?? null,
            checkoutOfferId: subscription.checkoutOfferId ?? null,
        };
    }

    private async toPlanVersion(
        row: PlanVersionRowLike,
        client: SubscriptionUsageClient,
    ): Promise<SubscriptionUsageRecord['planVersion']> {
        return {
            id: row.id,
            planId: await this.binding.toPlanKey(client, row.planId),
            version: row.version,
            publishedAt: row.publishedAt,
            supersededAt: row.supersededAt,
            changeNote: row.changeNote,
            features: toStringArray(row.features),
        };
    }

    private subscriptions(
        client: SubscriptionUsageClient = this.prisma,
    ): PrismaModelDelegateLike<SubscriptionRowLike> {
        return getPrismaDelegate(client, this.subscriptionDelegateName);
    }

    private planVersions(
        client: SubscriptionUsageClient = this.prisma,
    ): PrismaModelDelegateLike<PlanVersionRowLike> {
        return getPrismaDelegate(client, this.planVersionDelegateName);
    }
}
