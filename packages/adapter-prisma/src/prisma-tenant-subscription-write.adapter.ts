import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    ApplyOnboardingSelectionInput,
    CancelSubscriptionInput,
    CancelSubscriptionResult,
    ConvertTrialInput,
    ConvertTrialResult,
    ApplyOnboardingSelectionResult,
    EndNowInput,
    EndTrialInput,
    EndSubscriptionNowResult,
    ImmediatePlanChangeInput,
    PromoCodeRedemptionRecord,
    RedeemPromoInTransactionCallback,
    ScheduledPlanChangeInput,
    StartAgainInput,
    StartAgainResult,
    TenantSubscriptionWritePort,
    TransactionContext,
} from '@saasicat/core';
import {
    NO_SCHEDULED_CHANGE,
    columnsClaimedByPutBack,
    columnsOfPeriodOpened,
    columnsPutBack,
    pendingAgreementColumns,
    type ScheduledChangeColumns,
    buildActivePlanVersionWhere,
    noActivePlanVersion,
    scheduledChangeAfterWrite,
    specialTermsOf,
    subscriptionGone,
    type SpecialTermFields,
} from '@saasicat/core';
import { PRISMA_CLIENT_TOKEN, type PrismaModelDelegateLike } from './prisma-client-token.js';
import {
    createPrismaPlanBindingResolver,
    getPrismaDelegate,
    PRISMA_SCHEMA_OPTIONS_TOKEN,
    resolvePrismaSchemaOptions,
    type PrismaPlanBindingResolver,
    type PrismaSchemaOptions,
    type ResolvedPrismaSchemaOptions,
} from './prisma-plan-binding.js';

/** DB columns this adapter reads back from `subscriptions`. */
interface SubscriptionDbRow {
    id: string;
    plan: string;
    billingCycle: string;
    status: string;
    canceledAt: Date | null;
    canceledEffectiveAt: Date | null;
    currentPeriodEnd: Date | null;
    pendingPlan: string | null;
    pendingBillingCycle: string | null;
    pendingEffectiveAt: Date | null;
    pendingChangeVersionId: string | null;
    pendingTermsVersion: string | null;
    pendingCancellationNoticeDays: number | null;
    pendingAgreedAt: Date | null;
    /** Present where plan versions are synchronized. */
    planVersionId?: string | null;
}

interface PlanVersionIdentityDbRow {
    id: string;
    planId: string;
    endsAt: Date | null;
    validFrom: Date | null;
}

/**
 * Whether a quoted version can be booked for `planId` on `asOf`: it belongs to
 * that plan, it has begun, and it has not ended. A version whose window has
 * closed because a successor was published is still bookable — that is the
 * version a customer was quoted before the successor, which is the point.
 */
function bookableOn(version: PlanVersionIdentityDbRow, planId: string, asOf: Date): boolean {
    if (version.planId !== planId) return false;
    if (version.validFrom && version.validFrom > asOf) return false;
    return !(version.endsAt && version.endsAt <= asOf);
}

/** Refuses `what`, which names `planVersionId`, where the schema option keeps this write from binding one. */
function bindsNoVersion(what: string, planVersionId: string): Error {
    return new Error(
        `${what} names plan version ${planVersionId}, and this write binds no version: ` +
            '`tenantSubscription.synchronizePlanVersion` is false.',
    );
}

/** Structural minimum of the root client; model delegates are configurable. */
interface TransactionalPrismaClient {
    $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T>;
}

/** The raw statements a return takes beside the configurable subscription delegate. */
interface RawSubscriptionClient {
    $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
    $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
}

/** What `startAgain` answers where it claims nothing. */
const NOTHING_STARTED: StartAgainResult = { claimed: false, endedSpecialTerms: [] };

function rawClientOf(client: unknown): RawSubscriptionClient {
    // SAFETY: a Prisma client, and the transaction client its `$transaction`
    // hands out, both carry `$queryRaw` and `$executeRaw`.
    return client as RawSubscriptionClient;
}

/**
 * Locks the tenant's subscription row for the rest of the transaction `client`
 * is on, and reads the fields that hold its special terms; null where the
 * tenant has no subscription. Addresses the canonical physical `subscriptions`
 * table, as the locked read of the subscription repository does, and takes
 * the lock that read takes, `FOR NO KEY UPDATE`: the write changes no key of
 * the row, so a booking or a promo redemption that only refers to it is not
 * kept waiting, and under the platform's lock the row is not taken any harder
 * than the caller took it.
 */
async function lockedSpecialTerms(
    client: unknown,
    tenantId: string,
): Promise<SpecialTermFields | null> {
    const rows = await rawClientOf(client).$queryRaw`
        SELECT "isPilot", "customLimits", "customMonthlyNet" FROM subscriptions
        WHERE "tenantId" = ${tenantId} FOR NO KEY UPDATE`;
    // SAFETY: the statement selects these three columns of the one row a
    // tenant's subscription has, or none.
    const [row] = rows as SpecialTermFields[];
    return row ?? null;
}

/**
 * `TenantSubscriptionWritePort` against a configurable Prisma subscription
 * delegate.
 *
 * `changePlanImmediate` resolves the target plan through the configured plan
 * binding, selects its PlanVersion on sale, and writes `plan` +
 * `planVersionId` in one transaction — the caller's where it passes one: the
 * subscription is bound to the version it was sold, which is what the
 * entitlements and a frozen contract read.
 * `tenantSubscription.synchronizePlanVersion: false` opts out and writes the
 * semantic `plan` and cycle alone — for a schema whose `planVersionId` is kept
 * some other way. `bindsPlanVersion` says which, so a contract freeze can
 * refuse to start beside a write that does not bind.
 *
 * Pure persistence: trial carry-over (#17) and contract freeze (#18) are
 * resolved in the platform `changePlan` path and handed down as plain values —
 * this adapter only writes what it receives.
 *
 * `applyOnboardingSelection` is an explicit opt-in capability. When
 * `tenantSubscription.atomicOnboardingSelection` is true it uses one
 * interactive transaction — the caller's where it passes one — for the
 * subscription write and optional promo callback. In synchronized mode it also
 * binds the concrete PlanVersion.
 */
@Injectable()
export class PrismaTenantSubscriptionWriteAdapter implements TenantSubscriptionWritePort {
    readonly bindsPlanVersion: boolean;
    readonly applyOnboardingSelection?: (
        tenantId: string,
        input: ApplyOnboardingSelectionInput,
        redeemPromo: RedeemPromoInTransactionCallback | null,
        tx?: TransactionContext,
    ) => Promise<ApplyOnboardingSelectionResult>;

    private readonly schema: ResolvedPrismaSchemaOptions;
    private readonly planBinding: PrismaPlanBindingResolver;

    constructor(
        @Inject(PRISMA_CLIENT_TOKEN) private readonly prisma: TransactionalPrismaClient,
        @Optional()
        @Inject(PRISMA_SCHEMA_OPTIONS_TOKEN)
        options?: PrismaSchemaOptions,
    ) {
        this.schema = resolvePrismaSchemaOptions(options);
        this.bindsPlanVersion = this.schema.tenantSubscription.synchronizePlanVersion;
        this.planBinding = createPrismaPlanBindingResolver(options?.planBinding);
        this.assertConfiguration();
        if (this.schema.tenantSubscription.atomicOnboardingSelection) {
            this.applyOnboardingSelection = (tenantId, input, redeemPromo, tx) =>
                this.applyOnboardingSelectionAtomic(tenantId, input, redeemPromo, tx);
        }
    }

    async changePlanImmediate(
        tenantId: string,
        input: ImmediatePlanChangeInput,
        tx?: TransactionContext,
    ): Promise<{ plan: string; billingCycle: string; claimed: boolean }> {
        if (tx) return this.changePlanImmediateInClient(tx, tenantId, input);
        if (this.schema.tenantSubscription.synchronizePlanVersion) {
            return this.prisma.$transaction((own) =>
                this.changePlanImmediateInClient(own, tenantId, input),
            );
        }
        return this.changePlanImmediateInClient(this.prisma, tenantId, input);
    }

    private async changePlanImmediateInClient(
        client: unknown,
        tenantId: string,
        input: ImmediatePlanChangeInput,
    ): Promise<{ plan: string; billingCycle: string; claimed: boolean }> {
        const subscription = this.subscription(client);
        const data: Record<string, unknown> = {
            plan: input.planId,
            billingCycle: input.cycle,
            ...(input.nextStatus ? { status: input.nextStatus } : {}),
            // Opening a window sets the day the subscription is billed on, and its zone.
            ...columnsOfPeriodOpened(input.periodStart, input.periodEnd, input.timeZone),
            // #17: the platform changePlan path computes the carried-over
            // trial end and passes it through; null/undefined leaves the
            // existing trialEndsAt untouched.
            ...(input.trialEndsAt ? { trialEndsAt: input.trialEndsAt } : {}),
        };

        // The binding this write decided from. The claim takes the row only
        // while it still holds, so a rebinding in between — a newer version
        // taken, another change — is not written over.
        let boundVersionId: string | null | undefined;
        // The scheduled change as read, where the write keeps it: the claim
        // then holds the row to it, so one rescheduled in between is not
        // written over with what was read before.
        let scheduledAsRead: ScheduledChangeColumns | undefined;
        if (this.schema.tenantSubscription.synchronizePlanVersion) {
            const current = await subscription.findUnique({ where: { tenantId } });
            if (!current) {
                throw subscriptionGone(tenantId);
            }
            boundVersionId = current.planVersionId ?? null;
            Object.assign(data, scheduledChangeAfterWrite(current, input));
            if (input.keepsPendingChange) scheduledAsRead = scheduledChangeOf(current);
            const unclaimed = {
                plan: current.plan,
                billingCycle: current.billingCycle,
                claimed: false,
            };
            // The binding the caller decided from, where it named one. The
            // claim below holds the row to this read, so the two agreeing here
            // holds it to the caller's.
            if (
                input.expectedPlanVersionId !== undefined &&
                boundVersionId !== input.expectedPlanVersionId
            ) {
                return unclaimed;
            }
            const storagePlanId = await this.planBinding.toStoragePlanId(client, input.planId);
            const keepsVersion =
                input.keepsBoundVersion && current.plan === input.planId && boundVersionId !== null;
            const asOf = input.periodStart ?? new Date();
            const quoted = keepsVersion
                ? null
                : await this.quotedToBind(client, input, storagePlanId, asOf);
            if (!keepsVersion && input.quotedVersionOnly && quoted === null) {
                return unclaimed;
            }
            // A change that names a version of the plan it keeps, which no
            // longer takes bookings when it lands, keeps the version bound: the
            // one in effect by then is one nobody was offered or agreed to.
            const namedVersionGone =
                quoted === null &&
                input.quotedPlanVersionId !== null &&
                current.plan === input.planId &&
                boundVersionId !== null;
            data.planVersionId =
                keepsVersion || namedVersionGone
                    ? boundVersionId
                    : (quoted ??
                      (await this.findTargetPlanVersionId(
                          client,
                          input.planId,
                          storagePlanId,
                          asOf,
                      )));
        } else if (input.quotedVersionOnly) {
            throw new Error(
                `A change for tenant ${tenantId} asked for plan version ` +
                    `${input.quotedPlanVersionId ?? '(none)'} to be bound, and this write binds no ` +
                    'version: `tenantSubscription.synchronizePlanVersion` is false.',
            );
        } else if (input.keepsPendingChange) {
            // Only a retirement's move keeps the change, and a move binds a
            // version, which this write does not.
            throw new Error(
                `A change for tenant ${tenantId} asked to keep the change it has scheduled, and ` +
                    'this write reads no row to keep it from: ' +
                    '`tenantSubscription.synchronizePlanVersion` is false.',
            );
        } else {
            Object.assign(data, NO_SCHEDULED_CHANGE);
        }
        // A change taken back writes the row as it was read, over everything
        // the lines above derived from the change — and only while the row is
        // still as the change left it.
        if (input.putsBack) Object.assign(data, columnsPutBack(input.putsBack));

        // Claimed, not updated: the caller decided against a cancellation state,
        // and this takes the row only while that state still holds. One
        // statement, so a cancellation arriving in between loses the race
        // instead of being written over.
        const claim = await this.claimRow(
            client,
            tenantId,
            input.expectedCanceledAt,
            data,
            boundVersionId,
            {
                ...scheduledAsRead,
                ...(input.putsBack && columnsClaimedByPutBack(input.putsBack)),
            },
        );
        const current = await subscription.findUnique({ where: { tenantId } });
        if (!current) {
            throw subscriptionGone(tenantId);
        }
        return {
            plan: current.plan,
            billingCycle: current.billingCycle,
            claimed: claim.count > 0,
        };
    }

    async schedulePlanChange(
        tenantId: string,
        input: ScheduledPlanChangeInput,
        tx?: TransactionContext,
    ): Promise<{ claimed: boolean }> {
        // Same claim as the immediate path: a change scheduled against a
        // subscription that has since been cancelled would sit in the row until
        // its date, and land inside — or past — a term that is already ending.
        // And, where the caller named them, the binding and the change already
        // scheduled it decided from. A write that binds no version has no
        // binding to hold the row to.
        const binds = this.schema.tenantSubscription.synchronizePlanVersion;
        const claim = await this.subscription(tx ?? this.prisma).updateMany({
            where: {
                tenantId,
                canceledAt: input.expectedCanceledAt,
                ...(binds && input.expectedPlanVersionId !== undefined
                    ? { planVersionId: input.expectedPlanVersionId }
                    : {}),
                ...(input.expectedPendingPlan !== undefined
                    ? { pendingPlan: input.expectedPendingPlan }
                    : {}),
            },
            data: {
                pendingPlan: input.pendingPlan,
                pendingBillingCycle: input.pendingBillingCycle,
                pendingEffectiveAt: input.pendingEffectiveAt,
                pendingChangeVersionId: input.pendingChangeVersionId,
                ...pendingAgreementColumns(input.pendingAgreement),
            },
        });
        return { claimed: claim.count > 0 };
    }

    /** In the caller's transaction where one is given, and in one of its own otherwise. */
    private async applyOnboardingSelectionAtomic(
        tenantId: string,
        input: ApplyOnboardingSelectionInput,
        redeemPromo: RedeemPromoInTransactionCallback | null,
        callersTx?: TransactionContext,
    ): Promise<ApplyOnboardingSelectionResult> {
        const selectIn = async (tx: unknown): Promise<ApplyOnboardingSelectionResult> => {
            const data: Record<string, unknown> = {
                plan: input.planId,
                billingCycle: input.cycle,
                ...NO_SCHEDULED_CHANGE,
                ...(input.nextStatus ? { status: input.nextStatus } : {}),
                ...columnsOfPeriodOpened(input.periodStart, input.periodEnd, input.timeZone),
            };
            if (this.schema.tenantSubscription.synchronizePlanVersion) {
                const storagePlanId = await this.planBinding.toStoragePlanId(tx, input.planId);
                data.planVersionId = await this.findTargetPlanVersionId(
                    tx,
                    input.planId,
                    storagePlanId,
                    input.periodStart ?? new Date(),
                );
            }

            // The same conditional claim as the sequential path. Inside the
            // transaction, so a cancellation arriving mid-onboarding either
            // loses to it or takes the row before it and turns this into a
            // no-op the caller is told about.
            const claim = await this.claimRow(tx, tenantId, input.expectedCanceledAt, data);
            const updated = await this.subscription(tx).findUnique({ where: { tenantId } });
            if (!updated) {
                throw subscriptionGone(tenantId);
            }
            if (claim.count === 0) {
                return {
                    plan: updated.plan,
                    billingCycle: updated.billingCycle,
                    subscriptionId: updated.id,
                    promoRedemption: null,
                    claimed: false,
                };
            }
            let promoRedemption: PromoCodeRedemptionRecord | null = null;
            if (redeemPromo) {
                promoRedemption = await redeemPromo(tx, updated.id);
            }
            return {
                plan: updated.plan,
                billingCycle: updated.billingCycle,
                subscriptionId: updated.id,
                promoRedemption,
                claimed: true,
            };
        };
        if (callersTx) return selectIn(callersTx);
        return this.prisma.$transaction(selectIn);
    }

    async cancelSubscription(
        tenantId: string,
        input: CancelSubscriptionInput,
        tx?: TransactionContext,
    ): Promise<CancelSubscriptionResult> {
        const subscription = this.subscription(tx ?? this.prisma);
        const sub = await subscription.findUnique({ where: { tenantId } });
        if (!sub) {
            throw subscriptionGone(tenantId);
        }
        // A conditional claim, not an update: `updateMany` with the emptiness of
        // both cancellation columns in its `where` is one statement, so two
        // concurrent declarations cannot both win it. The loser reads back what
        // the winner wrote instead of overwriting it — which matters most
        // exactly where it is hardest to notice, either side of a notice
        // deadline that moves the date by a whole billing cycle.
        //
        // Writes what it is handed. The dates are a commercial decision — the
        // minimum term, the notice period, whether the window had closed — and
        // none of that is visible from here.
        const claimed = await subscription.updateMany({
            where: { tenantId, canceledAt: null, canceledEffectiveAt: null },
            data: {
                canceledAt: input.canceledAt,
                canceledEffectiveAt: input.effectiveAt,
                // Absent means unchanged rather than null: an ordinary
                // cancellation does not touch the commitment it was measured
                // against, and writing the field on every call would erase a
                // term that is still running.
                ...(input.minimumTermUntil ? { minimumTermUntil: input.minimumTermUntil } : {}),
                // Written only when the cancellation is already effective.
                // Restating the status this call read would undo whatever
                // changed it in between — a trial going live between the read
                // and the write came back as `TRIAL`, entitlements and all.
                ...(input.terminateNow ? { status: 'CANCELED' } : {}),
            },
        });
        const current = await subscription.findUnique({ where: { tenantId } });
        if (!current) {
            throw subscriptionGone(tenantId);
        }
        return {
            canceledAt: current.canceledAt ?? null,
            canceledEffectiveAt: current.canceledEffectiveAt ?? null,
            status: current.status,
            alreadyCanceled: claimed.count === 0,
        };
    }

    /**
     * The same conditional claim as `cancelSubscription`, on the effective date
     * the caller read rather than on its absence: a cancellation moved, ended
     * or written between the read and the write leaves the count at zero, and
     * the caller reads back what is stored instead of overwriting it.
     */
    async endNow(tenantId: string, input: EndNowInput): Promise<EndSubscriptionNowResult> {
        const subscription = this.subscription(this.prisma);
        const claimed = await subscription.updateMany({
            where: { tenantId, canceledEffectiveAt: input.expectedCanceledEffectiveAt },
            data: {
                canceledAt: input.at,
                canceledEffectiveAt: input.at,
                status: 'CANCELED',
            },
        });
        const current = await subscription.findUnique({ where: { tenantId } });
        if (!current) {
            throw subscriptionGone(tenantId);
        }
        return {
            ended: claimed.count === 1,
            canceledAt: current.canceledAt ?? null,
            canceledEffectiveAt: current.canceledEffectiveAt ?? null,
            status: current.status,
        };
    }

    /**
     * The same conditional claim as `endNow`, on the landed cancellation the
     * caller read: one that moved, or a subscription never cancelled, leaves
     * the count at zero and nothing written. Not on the status, which a
     * cancellation that landed by its date left as it stood. In the caller's
     * transaction where one is given, so the return's contract and the lifted
     * end share it, and in one of its own otherwise: the row is locked first,
     * so the special terms it answers with are the ones the write ended. A
     * version asked for alone (`quotedVersionOnly`) that takes no bookings by
     * the first period claims nothing either.
     */
    async startAgain(
        tenantId: string,
        input: StartAgainInput,
        tx?: TransactionContext,
    ): Promise<StartAgainResult> {
        const binds = this.schema.tenantSubscription.synchronizePlanVersion;
        const what = `A return for tenant ${tenantId}`;
        if (binds) {
            const version = await this.versionNamed(tx ?? this.prisma, what, input);
            if (
                input.quotedVersionOnly &&
                !bookableOn(version, version.planId, input.periodStart)
            ) {
                return NOTHING_STARTED;
            }
        } else if (input.planVersionId !== null) {
            throw bindsNoVersion(what, input.planVersionId);
        }
        const columns = {
            plan: input.planId,
            billingCycle: input.cycle,
            status: 'ACTIVE',
            ...columnsOfPeriodOpened(input.periodStart, input.periodEnd, input.timeZone),
            canceledAt: null,
            canceledEffectiveAt: null,
            ...NO_SCHEDULED_CHANGE,
            isPilot: false,
            customMonthlyNet: null,
        };
        const startIn = async (client: unknown): Promise<StartAgainResult> => {
            const carried = await lockedSpecialTerms(client, tenantId);
            const claimed = await this.subscription(client).updateMany({
                where: { tenantId, canceledEffectiveAt: input.expectedCanceledEffectiveAt },
                data: binds ? { ...columns, planVersionId: input.planVersionId } : columns,
            });
            if (claimed.count !== 1 || carried === null) return NOTHING_STARTED;
            // Prisma takes no plain null for a JSON column, and this package
            // has no `DbNull` to give it instead.
            await rawClientOf(client).$executeRaw`
                UPDATE subscriptions SET "customLimits" = NULL WHERE "tenantId" = ${tenantId}`;
            return { claimed: true, endedSpecialTerms: specialTermsOf(carried) };
        };
        if (tx) return startIn(tx);
        return this.prisma.$transaction(startIn);
    }

    /**
     * The version a write that starts a subscription (`what`) binds: the one
     * its contract was composed for, never the one in effect instead. Refuses
     * a write that names none, or one of another plan.
     */
    private async versionNamed(
        client: unknown,
        what: string,
        input: { readonly planId: string; readonly planVersionId: string | null },
    ): Promise<PlanVersionIdentityDbRow> {
        if (input.planVersionId === null) {
            throw new Error(
                `${what} names no plan version, and this write binds one: ` +
                    'the version the new contract was composed for.',
            );
        }
        const storagePlanId = await this.planBinding.toStoragePlanId(client, input.planId);
        const version = await this.planVersions(client).findUnique({
            where: { id: input.planVersionId },
        });
        if (version?.planId !== storagePlanId) {
            throw new Error(
                `${what} names plan version ${input.planVersionId}, ` +
                    `which is not one of ${input.planId}.`,
            );
        }
        return version;
    }

    /**
     * The same conditional claim, on the trial the caller read: still a trial,
     * still ending at `input.trialEndsAt`, and not cancelled. A trial that
     * converted or was cancelled in between leaves the count at zero, and the
     * caller reads back what is stored.
     */
    async endTrial(tenantId: string, input: EndTrialInput): Promise<EndSubscriptionNowResult> {
        const subscription = this.subscription(this.prisma);
        const claimed = await subscription.updateMany({
            where: {
                tenantId,
                status: 'TRIAL',
                trialEndsAt: input.trialEndsAt,
                canceledAt: null,
                canceledEffectiveAt: null,
            },
            data: {
                canceledAt: input.at,
                canceledEffectiveAt: input.trialEndsAt,
                status: 'CANCELED',
            },
        });
        const current = await subscription.findUnique({ where: { tenantId } });
        if (!current) {
            throw subscriptionGone(tenantId);
        }
        return {
            ended: claimed.count === 1,
            canceledAt: current.canceledAt ?? null,
            canceledEffectiveAt: current.canceledEffectiveAt ?? null,
            status: current.status,
        };
    }

    /**
     * The same conditional claim as `endTrial`, on the version the trial is
     * bound to as well, since the contract written beside it names one. In the
     * caller's transaction where one is given; a single statement, so it needs
     * none of its own.
     */
    async convertTrial(
        tenantId: string,
        input: ConvertTrialInput,
        tx?: TransactionContext,
    ): Promise<ConvertTrialResult> {
        const client = tx ?? this.prisma;
        const binds = this.schema.tenantSubscription.synchronizePlanVersion;
        const what = `The conversion of the trial of tenant ${tenantId}`;
        const named = input.planVersionId ?? input.expectedPlanVersionId;
        if (binds) await this.versionNamed(client, what, input);
        else if (named !== null) throw bindsNoVersion(what, named);
        const claimed = await this.subscription(client).updateMany({
            where: {
                tenantId,
                status: 'TRIAL',
                trialEndsAt: input.trialEndsAt,
                canceledAt: null,
                canceledEffectiveAt: null,
                ...(binds && { planVersionId: input.expectedPlanVersionId }),
            },
            data: {
                plan: input.planId,
                billingCycle: input.cycle,
                status: 'ACTIVE',
                ...(binds && { planVersionId: input.planVersionId }),
                ...columnsOfPeriodOpened(input.periodStart, input.periodEnd, input.timeZone),
                ...NO_SCHEDULED_CHANGE,
            },
        });
        return { converted: claimed.count === 1 };
    }

    private subscription(client: unknown): PrismaModelDelegateLike<SubscriptionDbRow> {
        return getPrismaDelegate<SubscriptionDbRow>(
            client,
            this.schema.tenantSubscription.delegate,
        );
    }

    private planVersions(client: unknown): PrismaModelDelegateLike<PlanVersionIdentityDbRow> {
        return getPrismaDelegate<PlanVersionIdentityDbRow>(
            client,
            this.schema.delegates.entitlementPlanVersion,
        );
    }

    /**
     * The conditional claim on the tenant's row, shared by both plan-changing
     * writes. Where it carries a plan version, a failure says so: a
     * subscription model without a `planVersionId` column makes Prisma answer
     * with an unknown argument that names neither the binding nor the way out.
     * The original error stays the cause, and a claim without a version fails
     * as it always did.
     */
    private async claimRow(
        client: unknown,
        tenantId: string,
        expectedCanceledAt: Date | null | undefined,
        data: Record<string, unknown>,
        boundVersionId?: string | null,
        alsoExpected?: Partial<ReturnType<typeof columnsClaimedByPutBack>>,
    ): Promise<{ count: number }> {
        try {
            return await this.subscription(client).updateMany({
                where: {
                    tenantId,
                    canceledAt: expectedCanceledAt,
                    ...(boundVersionId === undefined ? {} : { planVersionId: boundVersionId }),
                    ...alsoExpected,
                },
                data,
            });
        } catch (error) {
            if (!('planVersionId' in data)) throw error;
            throw new Error(
                `The plan change for tenant ${tenantId} could not be written with its plan version ` +
                    'bound. A plan change binds the version by default; if the subscription model ' +
                    'has no `planVersionId` column, set `tenantSubscription.synchronizePlanVersion: false`.',
                { cause: error },
            );
        }
    }

    private async findTargetPlanVersionId(
        client: unknown,
        planKey: string,
        storagePlanId: string,
        asOf: Date,
    ): Promise<string> {
        // The version on sale at `asOf`, by the rule every price and catalogue
        // reads (`PlanRepository.findActivePlanVersion`).
        const target = await this.planVersions(client).findFirst({
            where: {
                planId: storagePlanId,
                ...buildActivePlanVersionWhere(asOf, { withEndsAt: true }),
            },
            orderBy: [{ validFrom: { sort: 'desc', nulls: 'last' } }, { version: 'desc' }],
        });
        if (!target) throw noActivePlanVersion(planKey, asOf);
        return target.id;
    }

    /**
     * The version a change was quoted at, while it can still be booked for its
     * plan on the day the change takes effect (`bookableOn`) — or, where the
     * write puts a binding back (`restoresQuotedVersion`), while it is one of
     * that plan's. Null otherwise, and the version in effect is bound. A version
     * ended by then takes no new bookings (`SC-PLAN-016`), and putting a
     * subscription back on it is none.
     */
    private async quotedToBind(
        client: unknown,
        input: ImmediatePlanChangeInput,
        storagePlanId: string,
        asOf: Date,
    ): Promise<string | null> {
        if (!input.quotedPlanVersionId) return null;
        const quoted = await this.planVersions(client).findUnique({
            where: { id: input.quotedPlanVersionId },
        });
        if (!quoted) return null;
        const binds = input.restoresQuotedVersion
            ? quoted.planId === storagePlanId
            : bookableOn(quoted, storagePlanId, asOf);
        return binds ? input.quotedPlanVersionId : null;
    }

    private assertConfiguration(): void {
        if (!this.schema.tenantSubscription.synchronizePlanVersion) return;
        // Binding reads the plan-version model on every plan change. Resolved
        // here, a schema without one stops the start and names it, rather than
        // failing the first upgrade with an error thrown from inside the write.
        try {
            this.planVersions(this.prisma);
        } catch (error) {
            throw new Error(
                `${error instanceof Error ? error.message : String(error)} A plan change binds ` +
                    'the plan version by default; a schema without a plan-version model sets ' +
                    '`tenantSubscription.synchronizePlanVersion: false`.',
                { cause: error },
            );
        }
    }
}

/** The scheduled change a row holds, as the claim compares it. */
function scheduledChangeOf(row: ScheduledChangeColumns): ScheduledChangeColumns {
    return {
        pendingPlan: row.pendingPlan,
        pendingBillingCycle: row.pendingBillingCycle,
        pendingEffectiveAt: row.pendingEffectiveAt,
        pendingChangeVersionId: row.pendingChangeVersionId,
        pendingTermsVersion: row.pendingTermsVersion,
        pendingCancellationNoticeDays: row.pendingCancellationNoticeDays,
        pendingAgreedAt: row.pendingAgreedAt,
    };
}
