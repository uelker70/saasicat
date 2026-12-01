import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull, lt, or, sql } from 'drizzle-orm';
import {
    type GatewayCustomerToForget,
    type SubscriberShrinkFailure,
    type SubscriberShrinkNotBegun,
    type SubscriberShrinkRecord,
    type SubscriberShrinkRepository,
    type TransactionContext,
    gatewayCustomersColumn,
    toSubscriberShrinkRecord,
    withCustomerForgotten,
} from '@saasicat/core';
import { resolveDb, type DrizzleClient } from './client.js';
import { subscriberShrinks, subscriberTenants, subscribers } from './schema.js';

/**
 * `SubscriberShrinkRepository` against the canonical `subscriber_shrinks`
 * table.
 *
 * Every write that may race another run is one conditional statement naming
 * the state it expects, or runs under the lock of the row it changes, so the
 * database lets one through and the other finds what the first one left.
 */
export class DrizzleSubscriberShrinkRepository implements SubscriberShrinkRepository {
    constructor(private readonly db: DrizzleClient) {}

    /**
     * Under the subscriber's lock, which a tenant being linked waits for: the
     * key of its link takes a share of the same row. `ON CONFLICT DO NOTHING`
     * answers a reduction already open by no row rather than by raising, so
     * the caller's transaction stays usable.
     */
    async begin(
        subscriberId: string,
        customers: readonly GatewayCustomerToForget[],
        at: Date,
        tx: TransactionContext,
    ): Promise<SubscriberShrinkRecord | SubscriberShrinkNotBegun> {
        const db = resolveDb(this.db, tx);
        await db
            .select({ id: subscribers.id })
            .from(subscribers)
            .where(eq(subscribers.id, subscriberId))
            .for('update');
        const [linked] = await db
            .select({ id: subscriberTenants.id })
            .from(subscriberTenants)
            .where(
                and(
                    eq(subscriberTenants.subscriberId, subscriberId),
                    isNull(subscriberTenants.unlinkedAt),
                ),
            )
            .limit(1);
        if (linked) return 'tenant-linked';
        const [written] = await db
            .insert(subscriberShrinks)
            .values({
                id: randomUUID(),
                subscriberId,
                startedAt: at,
                customers: gatewayCustomersColumn(customers),
            })
            .onConflictDoNothing()
            .returning();
        return written ? toSubscriberShrinkRecord(written) : 'under-way';
    }

    /** One guarded `UPDATE`: of two runs, the second finds the claim fresh and changes nothing. */
    async claim(id: string, at: Date, staleBefore: Date): Promise<SubscriberShrinkRecord | null> {
        const [claimed] = await this.db
            .update(subscriberShrinks)
            .set({ claimedAt: at })
            .where(
                and(
                    eq(subscriberShrinks.id, id),
                    isNull(subscriberShrinks.closedAt),
                    or(
                        isNull(subscriberShrinks.claimedAt),
                        lt(subscriberShrinks.claimedAt, staleBefore),
                    ),
                ),
            )
            .returning();
        return claimed ? toSubscriberShrinkRecord(claimed) : null;
    }

    async release(id: string, claimedAt: Date): Promise<void> {
        await this.db
            .update(subscriberShrinks)
            .set({ claimedAt: null })
            .where(
                and(
                    eq(subscriberShrinks.id, id),
                    isNull(subscriberShrinks.closedAt),
                    eq(subscriberShrinks.claimedAt, claimedAt),
                ),
            );
    }

    /**
     * Read and written under the row's lock, in one transaction: the list is
     * one column, and of two customers confirmed at once neither write may
     * take the other's back.
     */
    markCustomerForgotten(
        id: string,
        gatewayAccount: string,
        customerRef: string,
        at: Date,
    ): Promise<void> {
        return this.db.transaction(async (db) => {
            const [row] = await db
                .select()
                .from(subscriberShrinks)
                .where(eq(subscriberShrinks.id, id))
                .for('update');
            if (!row || row.closedAt !== null) return;
            const customers = withCustomerForgotten(
                toSubscriberShrinkRecord(row).customers,
                gatewayAccount,
                customerRef,
                at,
            );
            if (!customers) return;
            await db
                .update(subscriberShrinks)
                .set({ customers: gatewayCustomersColumn(customers) })
                .where(eq(subscriberShrinks.id, id));
        });
    }

    /** One statement, so of two failures recorded at once each counts its attempt. */
    async recordFailure(id: string, failure: SubscriberShrinkFailure): Promise<void> {
        await this.db
            .update(subscriberShrinks)
            .set({
                lastFailureCode: failure.code,
                lastFailureAt: failure.at,
                attempts: sql`${subscriberShrinks.attempts} + 1`,
            })
            .where(and(eq(subscriberShrinks.id, id), isNull(subscriberShrinks.closedAt)));
    }

    async findOpen(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberShrinkRecord | null> {
        const [row] = await resolveDb(this.db, tx)
            .select()
            .from(subscriberShrinks)
            .where(
                and(
                    eq(subscriberShrinks.subscriberId, subscriberId),
                    isNull(subscriberShrinks.closedAt),
                ),
            )
            .limit(1);
        return row ? toSubscriberShrinkRecord(row) : null;
    }

    async listFor(subscriberId: string): Promise<SubscriberShrinkRecord[]> {
        const rows = await this.db
            .select()
            .from(subscriberShrinks)
            .where(eq(subscriberShrinks.subscriberId, subscriberId))
            .orderBy(desc(subscriberShrinks.startedAt), desc(subscriberShrinks.id));
        return rows.map(toSubscriberShrinkRecord);
    }
}
