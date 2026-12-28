import { Inject, Injectable } from '@nestjs/common';
import {
    bookingAgreementColumns,
    pendingAgreementColumns,
    subscriptionBundleAlreadyCancelled,
    subscriptionBundleGone,
    subscriptionBundleMovedMeanwhile,
    toSubscriptionBundleRecord,
    type BookingCancellationRead,
    type BookingPeriodRead,
    type BookingVersionRead,
    type CancelSubscriptionBundleData,
    type CanonicalSubscriptionBundleRow,
    type ContractAgreement,
    type CreateSubscriptionBundleData,
    type EndNowInput,
    type OpenFirstPeriodInput,
    type OpenNextPeriodInput,
    type RestoreCancellationInput,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type TransactionContext,
} from '@saasicat/core';
import { PRISMA_CLIENT_TOKEN, type PrismaModelDelegateLike } from './prisma-client-token.js';

/** Narrow view of the injected client used by this repository. */
interface SubscriptionBundlePrisma {
    subscriptionBundle: PrismaModelDelegateLike<CanonicalSubscriptionBundleRow>;
}

interface SubscriptionBundleClient {
    subscriptionBundle: unknown;
}

/**
 * `SubscriptionBundleRepository` against the canonical `subscription_bundles`
 * junction. Dumb persistence: domain constraints
 * (plan compatibility, minimum-term default, cancellation-window computation)
 * live in the platform's `SubscriptionBundlesService`; `add`/`cancel` here only
 * write what they are handed. "Active" is `canceledAt IS NULL OR
 * canceledEffectiveAt > asOf`, mirroring the port contract.
 */
@Injectable()
export class PrismaSubscriptionBundleRepository implements SubscriptionBundleRepository {
    constructor(
        @Inject(PRISMA_CLIENT_TOKEN)
        private readonly prisma: SubscriptionBundleClient,
    ) {}

    private db(tx?: TransactionContext): SubscriptionBundlePrisma {
        return (tx ?? this.prisma) as unknown as SubscriptionBundlePrisma;
    }

    async listBySubscription(
        subscriptionId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord[]> {
        const rows = await this.db(tx).subscriptionBundle.findMany({
            where: { subscriptionId },
            orderBy: { startedAt: 'desc' },
        });
        return rows.map(toSubscriptionBundleRecord);
    }

    async listOfVersion(bundleVersionId: string): Promise<SubscriptionBundleRecord[]> {
        const rows = await this.db().subscriptionBundle.findMany({
            where: { bundleVersionId },
            orderBy: [{ startedAt: 'desc' }, { id: 'asc' }],
        });
        return rows.map(toSubscriptionBundleRecord);
    }

    async moveToVersion(
        subscriptionBundleId: string,
        from: string,
        to: string,
        options?: { whileCancellation?: BookingCancellationRead },
    ): Promise<SubscriptionBundleRecord | null> {
        const { count } = await this.db().subscriptionBundle.updateMany({
            where: {
                id: subscriptionBundleId,
                bundleVersionId: from,
                ...cancelledAs(options?.whileCancellation),
            },
            data: { bundleVersionId: to },
        });
        if (count === 0) return null;
        const row = await this.db().subscriptionBundle.findUnique({
            where: { id: subscriptionBundleId },
        });
        return row ? toSubscriptionBundleRecord(row) : null;
    }

    async scheduleVersion(
        subscriptionBundleId: string,
        switchTo: {
            from: string;
            to: string;
            effectiveAt: Date;
            agreement: ContractAgreement;
            whileCancellation?: BookingCancellationRead;
        },
    ): Promise<SubscriptionBundleRecord | null> {
        const { count } = await this.db().subscriptionBundle.updateMany({
            where: {
                id: subscriptionBundleId,
                bundleVersionId: switchTo.from,
                pendingBundleVersionId: null,
                ...cancelledAs(switchTo.whileCancellation),
            },
            data: {
                pendingBundleVersionId: switchTo.to,
                pendingVersionEffectiveAt: switchTo.effectiveAt,
                ...pendingAgreementColumns(switchTo.agreement),
            },
        });
        return count === 0 ? null : this.findById(subscriptionBundleId);
    }

    async unscheduleVersion(
        subscriptionBundleId: string,
        to: string,
    ): Promise<SubscriptionBundleRecord | null> {
        const { count } = await this.db().subscriptionBundle.updateMany({
            where: { id: subscriptionBundleId, pendingBundleVersionId: to },
            data: {
                pendingBundleVersionId: null,
                pendingVersionEffectiveAt: null,
                ...pendingAgreementColumns(null),
            },
        });
        return count === 0 ? null : this.findById(subscriptionBundleId);
    }

    async listScheduledVersionsDue(asOf: Date): Promise<SubscriptionBundleRecord[]> {
        const rows = await this.db().subscriptionBundle.findMany({
            where: { pendingVersionEffectiveAt: { lte: asOf } },
            orderBy: [{ pendingVersionEffectiveAt: 'asc' }, { id: 'asc' }],
        });
        return rows.map(toSubscriptionBundleRecord);
    }

    /**
     * One guarded `UPDATE`: the effective date the caller read is in the
     * `WHERE`, so a cancellation moved or reinstated between the read and the
     * write leaves the count at zero instead of being overwritten.
     */
    async endNow(
        subscriptionBundleId: string,
        input: EndNowInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const { count } = await this.db(tx).subscriptionBundle.updateMany({
            where: {
                id: subscriptionBundleId,
                canceledEffectiveAt: input.expectedCanceledEffectiveAt,
                ...standingOn(input.whileOn),
            },
            data: { canceledAt: input.at, canceledEffectiveAt: input.at },
        });
        return count === 0 ? null : this.asWritten(subscriptionBundleId, tx);
    }

    /**
     * One guarded `UPDATE`: that the booking has no period and the
     * cancellation the caller read are in the `WHERE`, so one opened, cancelled
     * or reinstated between the read and the write leaves the count at zero.
     */
    async openFirstPeriod(
        subscriptionBundleId: string,
        input: OpenFirstPeriodInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const { count } = await this.db(tx).subscriptionBundle.updateMany({
            where: {
                id: subscriptionBundleId,
                subscriptionId: input.subscriptionId,
                currentPeriodStart: null,
                currentPeriodEnd: null,
                ...cancelledAs(input.whileCancellation),
            },
            data: { currentPeriodStart: input.periodStart, currentPeriodEnd: input.periodEnd },
        });
        return count === 0 ? null : this.asWritten(subscriptionBundleId, tx);
    }

    /**
     * One guarded `UPDATE`: the end of the period and the cancellation the
     * caller read are in the `WHERE`, so a booking a renewal rolled, or that was
     * cancelled or reinstated, between the read and the write leaves the count
     * at zero.
     */
    async openNextPeriod(
        subscriptionBundleId: string,
        input: OpenNextPeriodInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const { count } = await this.db(tx).subscriptionBundle.updateMany({
            where: {
                id: subscriptionBundleId,
                subscriptionId: input.subscriptionId,
                currentPeriodEnd: input.expectedPeriodEnd,
                ...cancelledAs(input.whileCancellation),
            },
            data: { currentPeriodStart: input.periodStart, currentPeriodEnd: input.periodEnd },
        });
        return count === 0 ? null : this.asWritten(subscriptionBundleId, tx);
    }

    /**
     * The booking as a write on `tx` left it. On the write's own client, and
     * not through `findById`: a store that overrides that read for its own
     * requests may answer from beside the transaction, with the row as it
     * stood before the write.
     */
    private async asWritten(
        subscriptionBundleId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const row = await this.db(tx).subscriptionBundle.findUnique({
            where: { id: subscriptionBundleId },
        });
        return row ? toSubscriptionBundleRecord(row) : null;
    }

    /**
     * One guarded `UPDATE`: the moment it was ended at is in the `WHERE`, so a
     * booking that ends otherwise by now is left as it is.
     */
    async restoreCancellation(
        subscriptionBundleId: string,
        input: RestoreCancellationInput,
    ): Promise<SubscriptionBundleRecord | null> {
        const { count } = await this.db().subscriptionBundle.updateMany({
            where: {
                id: subscriptionBundleId,
                canceledAt: input.endedAt,
                canceledEffectiveAt: input.endedAt,
            },
            data: {
                canceledAt: input.canceledAt,
                canceledEffectiveAt: input.canceledEffectiveAt,
            },
        });
        return count === 0 ? null : this.findById(subscriptionBundleId);
    }

    async findById(
        subscriptionBundleId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const row = await this.db(tx).subscriptionBundle.findUnique({
            where: { id: subscriptionBundleId },
        });
        return row ? toSubscriptionBundleRecord(row) : null;
    }

    async listActiveBySubscription(
        subscriptionId: string,
        asOf: Date = new Date(),
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord[]> {
        const rows = await this.db(tx).subscriptionBundle.findMany({
            where: {
                subscriptionId,
                OR: [{ canceledAt: null }, { canceledEffectiveAt: { gt: asOf } }],
            },
            orderBy: { startedAt: 'desc' },
        });
        return rows.map(toSubscriptionBundleRecord);
    }

    async add(
        data: CreateSubscriptionBundleData,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const row = await this.db(tx).subscriptionBundle.create({
            data: {
                subscriptionId: data.subscriptionId,
                bundleVersionId: data.bundleVersionId,
                startedAt: data.startedAt,
                minimumTermEndsAt: data.minimumTermEndsAt ?? null,
                billingCycle: data.billingCycle ?? null,
                currentPeriodStart: data.currentPeriodStart ?? null,
                currentPeriodEnd: data.currentPeriodEnd ?? null,
                ...bookingAgreementColumns(data.agreement),
            },
        });
        return toSubscriptionBundleRecord(row);
    }

    async cancel(
        subscriptionBundleId: string,
        data: CancelSubscriptionBundleData,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        // Conditional on the booking still being uncancelled, so a second
        // request cannot overwrite the first one's dates, and on where the
        // caller read it, so an end is never dated by a period that is over.
        //
        // The service checks first and answers `SUBSCRIPTION_BUNDLE_ALREADY_
        // CANCELLED`, which handles the ordinary case; what it cannot handle is
        // two requests passing that check together. The loser would then move an
        // effective date the tenant has already been told — the one field in
        // this row that decides when they stop being billed.
        const { count } = await this.db(tx).subscriptionBundle.updateMany({
            where: {
                id: subscriptionBundleId,
                canceledAt: null,
                ...standingOn(data.whileOn),
                ...standingIn(data.whilePeriod),
            },
            data: {
                canceledAt: data.canceledAt,
                canceledEffectiveAt: data.canceledEffectiveAt,
            },
        });
        // On the write's own transaction: beside it, the read would answer the
        // row as it was before the write, and a store confined to a tenant
        // inside the transaction refuses it.
        const row = await this.db(tx).subscriptionBundle.findUnique({
            where: { id: subscriptionBundleId },
        });
        // Nothing claimed: the row is gone, or another request cancelled it or
        // moved it between the caller's read and this write. The read says which.
        if (!row) throw subscriptionBundleGone(subscriptionBundleId);
        if (count === 0) {
            throw row.canceledAt === null && (data.whileOn || data.whilePeriod)
                ? subscriptionBundleMovedMeanwhile(subscriptionBundleId)
                : subscriptionBundleAlreadyCancelled(subscriptionBundleId);
        }
        return toSubscriptionBundleRecord(row);
    }

    async reactivate(
        subscriptionBundleId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const row = await this.db(tx).subscriptionBundle.update({
            where: { id: subscriptionBundleId },
            data: { canceledAt: null, canceledEffectiveAt: null },
        });
        return toSubscriptionBundleRecord(row);
    }

    async countActiveByBundleVersionId(
        bundleVersionId: string,
        asOf: Date = new Date(),
    ): Promise<number> {
        return this.db().subscriptionBundle.count({
            where: {
                bundleVersionId,
                OR: [{ canceledAt: null }, { canceledEffectiveAt: { gt: asOf } }],
            },
        });
    }
}

/**
 * The `WHERE` that holds a write to where the booking was read, or nothing
 * where the caller did not say. A `null` here is Prisma's `IS NULL`, so a
 * booking read without a switch matches only while it still has none.
 */
function standingOn(read: BookingVersionRead | undefined) {
    if (!read) return {};
    return {
        bundleVersionId: read.bundleVersionId,
        pendingBundleVersionId: read.pendingBundleVersionId ?? null,
        pendingVersionEffectiveAt: read.pendingVersionEffectiveAt ?? null,
    };
}

/**
 * The `WHERE` that holds a write to the period the booking was read in, or
 * nothing where the caller did not say. A `null` here is Prisma's `IS NULL`,
 * so a booking read without a period matches only while it still has none.
 */
function standingIn(read: BookingPeriodRead | undefined) {
    return read ? { currentPeriodEnd: read.currentPeriodEnd } : {};
}

/**
 * The `WHERE` that holds a write to the cancellation the booking was read
 * with, or nothing where the caller did not say. A `null` here is Prisma's
 * `IS NULL`, so a booking read as not cancelled matches only while it still is
 * not, and both moments are compared: a cancellation taken back and declared
 * again for the same day is another one.
 */
function cancelledAs(read: BookingCancellationRead | undefined) {
    if (!read) return {};
    return { canceledAt: read.canceledAt, canceledEffectiveAt: read.canceledEffectiveAt };
}
