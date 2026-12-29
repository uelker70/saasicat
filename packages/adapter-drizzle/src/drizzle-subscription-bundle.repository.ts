import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gt, isNull, lte, or, type SQL } from 'drizzle-orm';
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
import { DRIZZLE_DB_TOKEN, resolveDb, type DrizzleClient } from './client.js';
import { columnIs } from './column-is.js';
import { subscriptionBundles } from './schema.js';

/**
 * `SubscriptionBundleRepository` against the canonical `subscription_bundles`
 * table — the junction between a subscription and the add-ons booked on it.
 *
 * Dumb persistence on purpose. What a booking may commit to, when its period
 * ends and whether a cancellation is allowed are decided above this layer; an
 * adapter that decided any of it would stop being interchangeable with the
 * ones that do not. The only judgement here is what "active" means, and that
 * is the same predicate the port documents: no cancellation, or one whose
 * effective date is still ahead.
 */
@Injectable()
export class DrizzleSubscriptionBundleRepository implements SubscriptionBundleRepository {
    constructor(@Inject(DRIZZLE_DB_TOKEN) private readonly db: DrizzleClient) {}

    async listBySubscription(
        subscriptionId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord[]> {
        const rows = await resolveDb(this.db, tx)
            .select()
            .from(subscriptionBundles)
            .where(eq(subscriptionBundles.subscriptionId, subscriptionId))
            // Newest first, as the port says and `adapter-prisma` does. Without
            // an ORDER BY, PostgreSQL is free to return any order it likes, and
            // the tenant's "My bundles" list keeps whatever the repository
            // handed over — so the page would reorder itself between reloads
            // for no reason a reader could see.
            .orderBy(desc(subscriptionBundles.startedAt));
        return rows.map(toSubscriptionBundleRecord);
    }

    async listOfVersion(bundleVersionId: string): Promise<SubscriptionBundleRecord[]> {
        const rows = await this.db
            .select()
            .from(subscriptionBundles)
            .where(eq(subscriptionBundles.bundleVersionId, bundleVersionId))
            .orderBy(desc(subscriptionBundles.startedAt), asc(subscriptionBundles.id));
        return rows.map(toSubscriptionBundleRecord);
    }

    async findById(
        subscriptionBundleId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const rows = await resolveDb(this.db, tx)
            .select()
            .from(subscriptionBundles)
            .where(eq(subscriptionBundles.id, subscriptionBundleId))
            .limit(1);
        return rows[0] ? toSubscriptionBundleRecord(rows[0]) : null;
    }

    async listActiveBySubscription(
        subscriptionId: string,
        asOf: Date = new Date(),
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord[]> {
        const rows = await resolveDb(this.db, tx)
            .select()
            .from(subscriptionBundles)
            .where(and(eq(subscriptionBundles.subscriptionId, subscriptionId), stillActive(asOf)));
        return rows.map(toSubscriptionBundleRecord);
    }

    async add(
        data: CreateSubscriptionBundleData,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const now = new Date();
        const rows = await resolveDb(this.db, tx)
            .insert(subscriptionBundles)
            .values({
                id: randomUUID(),
                subscriptionId: data.subscriptionId,
                bundleVersionId: data.bundleVersionId,
                startedAt: data.startedAt ?? now,
                minimumTermEndsAt: data.minimumTermEndsAt ?? null,
                billingCycle: data.billingCycle ?? null,
                currentPeriodStart: data.currentPeriodStart ?? null,
                currentPeriodEnd: data.currentPeriodEnd ?? null,
                ...bookingAgreementColumns(data.agreement),
                canceledAt: null,
                canceledEffectiveAt: null,
                updatedAt: now,
            })
            .returning();
        return toSubscriptionBundleRecord(rows[0]);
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
        // two requests passing that check together. The loser would then move
        // an effective date the tenant has already been told — the one field in
        // this row that decides when they stop being billed.
        const db = resolveDb(this.db, tx);
        const rows = await db
            .update(subscriptionBundles)
            .set({
                canceledAt: data.canceledAt,
                canceledEffectiveAt: data.canceledEffectiveAt,
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(subscriptionBundles.id, subscriptionBundleId),
                    isNull(subscriptionBundles.canceledAt),
                    ...standingOn(data.whileOn),
                    ...standingIn(data.whilePeriod),
                ),
            )
            .returning();
        if (rows[0]) return toSubscriptionBundleRecord(rows[0]);
        // Nothing claimed: the row is gone, or another request cancelled it or
        // moved it between the caller's read and this write. A read on the
        // write's own transaction says which: beside it, the read would miss
        // what the transaction itself wrote first.
        const [row] = await db
            .select({ canceledAt: subscriptionBundles.canceledAt })
            .from(subscriptionBundles)
            .where(eq(subscriptionBundles.id, subscriptionBundleId))
            .limit(1);
        if (!row) throw subscriptionBundleGone(subscriptionBundleId);
        throw row.canceledAt === null && (data.whileOn || data.whilePeriod)
            ? subscriptionBundleMovedMeanwhile(subscriptionBundleId)
            : subscriptionBundleAlreadyCancelled(subscriptionBundleId);
    }

    async moveToVersion(
        subscriptionBundleId: string,
        from: string,
        to: string,
        options?: { whileCancellation?: BookingCancellationRead },
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const rows = await resolveDb(this.db, tx)
            .update(subscriptionBundles)
            .set({ bundleVersionId: to, updatedAt: new Date() })
            .where(
                and(
                    eq(subscriptionBundles.id, subscriptionBundleId),
                    eq(subscriptionBundles.bundleVersionId, from),
                    ...cancelledAs(options?.whileCancellation),
                ),
            )
            .returning();
        return rows[0] ? toSubscriptionBundleRecord(rows[0]) : null;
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
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const rows = await resolveDb(this.db, tx)
            .update(subscriptionBundles)
            .set({
                pendingBundleVersionId: switchTo.to,
                pendingVersionEffectiveAt: switchTo.effectiveAt,
                ...pendingAgreementColumns(switchTo.agreement),
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(subscriptionBundles.id, subscriptionBundleId),
                    eq(subscriptionBundles.bundleVersionId, switchTo.from),
                    isNull(subscriptionBundles.pendingBundleVersionId),
                    ...cancelledAs(switchTo.whileCancellation),
                ),
            )
            .returning();
        return rows[0] ? toSubscriptionBundleRecord(rows[0]) : null;
    }

    async unscheduleVersion(
        subscriptionBundleId: string,
        to: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const rows = await resolveDb(this.db, tx)
            .update(subscriptionBundles)
            .set({
                pendingBundleVersionId: null,
                pendingVersionEffectiveAt: null,
                ...pendingAgreementColumns(null),
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(subscriptionBundles.id, subscriptionBundleId),
                    eq(subscriptionBundles.pendingBundleVersionId, to),
                ),
            )
            .returning();
        return rows[0] ? toSubscriptionBundleRecord(rows[0]) : null;
    }

    async listScheduledVersionsDue(asOf: Date): Promise<SubscriptionBundleRecord[]> {
        const rows = await this.db
            .select()
            .from(subscriptionBundles)
            .where(lte(subscriptionBundles.pendingVersionEffectiveAt, asOf))
            .orderBy(
                asc(subscriptionBundles.pendingVersionEffectiveAt),
                asc(subscriptionBundles.id),
            );
        return rows.map(toSubscriptionBundleRecord);
    }

    /**
     * One guarded `UPDATE`: the effective date the caller read is in the
     * `WHERE`, so a cancellation moved or reinstated between the read and the
     * write returns no row instead of being overwritten.
     */
    async endNow(
        subscriptionBundleId: string,
        input: EndNowInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const [row] = await resolveDb(this.db, tx)
            .update(subscriptionBundles)
            .set({ canceledAt: input.at, canceledEffectiveAt: input.at, updatedAt: new Date() })
            .where(
                and(
                    eq(subscriptionBundles.id, subscriptionBundleId),
                    eq(subscriptionBundles.canceledEffectiveAt, input.expectedCanceledEffectiveAt),
                    ...standingOn(input.whileOn),
                ),
            )
            .returning();
        return row ? toSubscriptionBundleRecord(row) : null;
    }

    /**
     * One guarded `UPDATE`: that the booking has no period and the
     * cancellation the caller read are in the `WHERE`, so one opened, cancelled
     * or reinstated between the read and the write returns no row.
     */
    async openFirstPeriod(
        subscriptionBundleId: string,
        input: OpenFirstPeriodInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const [row] = await resolveDb(this.db, tx)
            .update(subscriptionBundles)
            .set({
                currentPeriodStart: input.periodStart,
                currentPeriodEnd: input.periodEnd,
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(subscriptionBundles.id, subscriptionBundleId),
                    eq(subscriptionBundles.subscriptionId, input.subscriptionId),
                    isNull(subscriptionBundles.currentPeriodStart),
                    isNull(subscriptionBundles.currentPeriodEnd),
                    ...cancelledAs(input.whileCancellation),
                ),
            )
            .returning();
        return row ? toSubscriptionBundleRecord(row) : null;
    }

    /**
     * One guarded `UPDATE`: the end of the period and the cancellation the
     * caller read are in the `WHERE`, so a booking a renewal rolled, or that was
     * cancelled or reinstated, between the read and the write returns no row.
     */
    async openNextPeriod(
        subscriptionBundleId: string,
        input: OpenNextPeriodInput,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord | null> {
        const [row] = await resolveDb(this.db, tx)
            .update(subscriptionBundles)
            .set({
                currentPeriodStart: input.periodStart,
                currentPeriodEnd: input.periodEnd,
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(subscriptionBundles.id, subscriptionBundleId),
                    eq(subscriptionBundles.subscriptionId, input.subscriptionId),
                    eq(subscriptionBundles.currentPeriodEnd, input.expectedPeriodEnd),
                    ...cancelledAs(input.whileCancellation),
                ),
            )
            .returning();
        return row ? toSubscriptionBundleRecord(row) : null;
    }

    /**
     * One guarded `UPDATE`: the moment it was ended at is in the `WHERE`, so a
     * booking that ends otherwise by now returns no row and is left as it is.
     */
    async restoreCancellation(
        subscriptionBundleId: string,
        input: RestoreCancellationInput,
    ): Promise<SubscriptionBundleRecord | null> {
        const [row] = await this.db
            .update(subscriptionBundles)
            .set({
                canceledAt: input.canceledAt,
                canceledEffectiveAt: input.canceledEffectiveAt,
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(subscriptionBundles.id, subscriptionBundleId),
                    eq(subscriptionBundles.canceledAt, input.endedAt),
                    eq(subscriptionBundles.canceledEffectiveAt, input.endedAt),
                ),
            )
            .returning();
        return row ? toSubscriptionBundleRecord(row) : null;
    }

    async reactivate(
        subscriptionBundleId: string,
        tx?: TransactionContext,
    ): Promise<SubscriptionBundleRecord> {
        const rows = await resolveDb(this.db, tx)
            .update(subscriptionBundles)
            .set({ canceledAt: null, canceledEffectiveAt: null, updatedAt: new Date() })
            .where(eq(subscriptionBundles.id, subscriptionBundleId))
            .returning();
        if (!rows[0]) throw new Error(`SubscriptionBundle '${subscriptionBundleId}' not found`);
        return toSubscriptionBundleRecord(rows[0]);
    }

    async countActiveByBundleVersionId(
        bundleVersionId: string,
        asOf: Date = new Date(),
    ): Promise<number> {
        const rows = await this.db
            .select({ id: subscriptionBundles.id })
            .from(subscriptionBundles)
            .where(
                and(eq(subscriptionBundles.bundleVersionId, bundleVersionId), stillActive(asOf)),
            );
        return rows.length;
    }
}

/**
 * Active: nobody asked to cancel it, or the cancellation lands later.
 *
 * The port writes the rule out — `canceledAt IS NULL OR canceledEffectiveAt >
 * NOW()` — and `adapter-prisma` implements exactly that, so this is not a place
 * to have an opinion. Requiring BOTH columns to be null for the first branch
 * looks equivalent and is not: a row with no request date but a past effective
 * date then reads as inactive here and active there, and a tenant on Drizzle
 * would be granted less than the same tenant on Prisma. The shape is incoherent
 * data either way; what matters is that both adapters answer it the same, which
 * is the whole reason the contract exists.
 */
function stillActive(asOf: Date) {
    return or(
        isNull(subscriptionBundles.canceledAt),
        gt(subscriptionBundles.canceledEffectiveAt, asOf),
    );
}

/**
 * The conditions that hold a write to where the booking was read, or none
 * where the caller did not say. Both switch columns are null on a booking
 * without one, so each is compared as `IS NOT DISTINCT FROM` would.
 */
function standingOn(read: BookingVersionRead | undefined): SQL[] {
    if (!read) return [];
    return [
        eq(subscriptionBundles.bundleVersionId, read.bundleVersionId),
        columnIs(subscriptionBundles.pendingBundleVersionId, read.pendingBundleVersionId ?? null),
        columnIs(
            subscriptionBundles.pendingVersionEffectiveAt,
            read.pendingVersionEffectiveAt ?? null,
        ),
    ];
}

/**
 * The condition that holds a write to the period the booking was read in, or
 * none where the caller did not say. A booking without a period has a null
 * column, compared as `IS NOT DISTINCT FROM` would.
 */
function standingIn(read: BookingPeriodRead | undefined): SQL[] {
    return read ? [columnIs(subscriptionBundles.currentPeriodEnd, read.currentPeriodEnd)] : [];
}

/**
 * The conditions that hold a write to the cancellation the booking was read
 * with, or none where the caller did not say. Both columns are null on a
 * booking that is not cancelled, so each is compared as `IS NOT DISTINCT FROM`
 * would, and both are: a cancellation taken back and declared again for the
 * same day is another one.
 */
function cancelledAs(read: BookingCancellationRead | undefined): SQL[] {
    if (!read) return [];
    return [
        columnIs(subscriptionBundles.canceledAt, read.canceledAt),
        columnIs(subscriptionBundles.canceledEffectiveAt, read.canceledEffectiveAt),
    ];
}
