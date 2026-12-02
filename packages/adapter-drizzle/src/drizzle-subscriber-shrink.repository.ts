import { randomUUID } from 'node:crypto';
import {
    and,
    asc,
    desc,
    eq,
    exists,
    gt,
    isNotNull,
    isNull,
    lt,
    notExists,
    or,
    sql,
} from 'drizzle-orm';
import {
    type GatewayCustomerToForget,
    type OptionalCanonicalModel,
    type SubscriberShrinkClose,
    type SubscriberShrinkFailure,
    type SubscriberShrinkNotBegun,
    type SubscriberShrinkRecord,
    type SubscriberShrinkRepository,
    type TransactionContext,
    SHRUNK_CONTACT_FIELDS,
    contactHeldBy,
    forgottenCustomersOf,
    gatewayCustomersColumn,
    gatewayCustomersToForget,
    shrinkForgottenColumn,
    toSubscriberShrinkRecord,
    withCustomerForgotten,
} from '@saasicat/core';
import { resolveDb, type DrizzleClient } from './client.js';
import {
    subscriberJoins,
    subscriberPaymentMethodSetups,
    subscriberPaymentMethods,
    subscriberShrinks,
    subscriberTenants,
    subscribers,
    subscriptionNotices,
} from './schema.js';

/** The values that empty the contact fields a reduction forgets. */
const EMPTIED = Object.fromEntries(SHRUNK_CONTACT_FIELDS.map((field) => [field, null]));

/**
 * `SubscriberShrinkRepository` against the canonical `subscriber_shrinks`
 * table.
 *
 * Every write that may race another run is one conditional statement naming
 * the state it expects, or runs under the lock of the row it changes, so the
 * database lets one through and the other finds what the first one left.
 */
export class DrizzleSubscriberShrinkRepository implements SubscriberShrinkRepository {
    private readonly joinsKept: boolean;

    constructor(
        private readonly db: DrizzleClient,
        notAdopted: readonly OptionalCanonicalModel[] = [],
    ) {
        this.joinsKept = !notAdopted.includes('SubscriberJoin');
    }

    /**
     * One statement. A notice names its tenant, not its subscriber, so the
     * notices of a subscriber are those of the tenants it was linked to. A
     * subscriber joined into another is left out: it takes no row, so no
     * reduction could begin for it.
     */
    async listCandidates(page: { limit: number; after?: string }): Promise<string[]> {
        const linked = this.db
            .select({ id: subscriberTenants.id })
            .from(subscriberTenants)
            .where(
                and(
                    eq(subscriberTenants.subscriberId, subscribers.id),
                    isNull(subscriberTenants.unlinkedAt),
                ),
            );
        const joined = this.db
            .select({ id: subscriberJoins.id })
            .from(subscriberJoins)
            .where(eq(subscriberJoins.fromSubscriberId, subscribers.id));
        const rows = await this.db
            .select({ id: subscribers.id })
            .from(subscribers)
            .where(
                and(
                    gt(subscribers.id, page.after ?? ''),
                    notExists(linked),
                    this.joinsKept ? notExists(joined) : undefined,
                    this.holdsSomething(this.db),
                ),
            )
            .orderBy(asc(subscribers.id))
            .limit(page.limit);
        return rows.map((row) => row.id);
    }

    async listUnderWay(page: { limit: number; after?: string }): Promise<string[]> {
        const rows = await this.db
            .select({ subscriberId: subscriberShrinks.subscriberId })
            .from(subscriberShrinks)
            .where(
                and(
                    isNull(subscriberShrinks.closedAt),
                    gt(subscriberShrinks.subscriberId, page.after ?? ''),
                ),
            )
            .orderBy(asc(subscriberShrinks.subscriberId))
            .limit(page.limit);
        return rows.map((row) => row.subscriberId);
    }

    async holdsSomethingToForget(subscriberId: string, tx?: TransactionContext): Promise<boolean> {
        const db = resolveDb(this.db, tx);
        const [holding] = await db
            .select({ id: subscribers.id })
            .from(subscribers)
            .where(and(eq(subscribers.id, subscriberId), this.holdsSomething(db)))
            .limit(1);
        return holding !== undefined;
    }

    /**
     * What makes a subscriber hold something a reduction forgets, as a
     * condition on `subscribers`: a candidate and a subscriber asked about are
     * judged by the same lines.
     */
    private holdsSomething(db: DrizzleClient) {
        const ofSubscriber = eq(subscriberTenants.subscriberId, subscribers.id);
        const methods = db
            .select({ id: subscriberPaymentMethods.id })
            .from(subscriberPaymentMethods)
            .where(eq(subscriberPaymentMethods.subscriberId, subscribers.id));
        const setups = db
            .select({ id: subscriberPaymentMethodSetups.id })
            .from(subscriberPaymentMethodSetups)
            .where(eq(subscriberPaymentMethodSetups.subscriberId, subscribers.id));
        const told = db
            .select({ id: subscriptionNotices.id })
            .from(subscriberTenants)
            .innerJoin(
                subscriptionNotices,
                eq(subscriptionNotices.tenantId, subscriberTenants.tenantId),
            )
            .where(
                and(
                    ofSubscriber,
                    isNotNull(subscriptionNotices.deliveredAt),
                    isNull(subscriptionNotices.recipientsForgottenAt),
                ),
            );
        return or(
            ...SHRUNK_CONTACT_FIELDS.map((field) => isNotNull(subscribers[field])),
            exists(methods),
            exists(setups),
            exists(told),
        );
    }

    async gatewayCustomersOf(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<GatewayCustomerToForget[]> {
        const db = resolveDb(this.db, tx);
        const methods = await db
            .select({
                gatewayAccount: subscriberPaymentMethods.gatewayAccount,
                customerRef: subscriberPaymentMethods.customerRef,
                paymentMethodRef: subscriberPaymentMethods.paymentMethodRef,
            })
            .from(subscriberPaymentMethods)
            .where(eq(subscriberPaymentMethods.subscriberId, subscriberId));
        const setups = await db
            .select({
                gatewayAccount: subscriberPaymentMethodSetups.gatewayAccount,
                customerRef: subscriberPaymentMethodSetups.customerRef,
            })
            .from(subscriberPaymentMethodSetups)
            .where(eq(subscriberPaymentMethodSetups.subscriberId, subscriberId));
        return gatewayCustomersToForget(methods, setups);
    }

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

    /**
     * The subscriber's lock first, then the reduction's row, the order `begin`
     * takes them in: a tenant being linked waits, so what is decided here
     * still holds when it is written.
     */
    async close(
        id: string,
        close: SubscriberShrinkClose,
        at: Date,
        tx: TransactionContext,
    ): Promise<SubscriberShrinkRecord | 'tenant-linked' | null> {
        const db = resolveDb(this.db, tx);
        const [found] = await db
            .select({ subscriberId: subscriberShrinks.subscriberId })
            .from(subscriberShrinks)
            .where(eq(subscriberShrinks.id, id));
        if (!found) return null;
        const subscriberId = found.subscriberId;
        const [held] = await db
            .select()
            .from(subscribers)
            .where(eq(subscribers.id, subscriberId))
            .for('update');
        const [row] = await db
            .select()
            .from(subscriberShrinks)
            .where(eq(subscriberShrinks.id, id))
            .for('update');
        if (!row || row.closedAt !== null) return null;
        const { customers } = toSubscriberShrinkRecord(row);
        const shrinks = close.outcome === 'shrunk';
        if (shrinks) {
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
        }
        // Only the rows at a customer the gateway confirmed gone: one at
        // another customer can still be collected with, or still has to be
        // forgotten there first.
        const gone = forgottenCustomersOf(customers);
        let paymentMethods = 0;
        let paymentMethodSetups = 0;
        if (gone.length > 0) {
            const deletedMethods = await db
                .delete(subscriberPaymentMethods)
                .where(
                    and(
                        eq(subscriberPaymentMethods.subscriberId, subscriberId),
                        or(
                            ...gone.map((customer) =>
                                and(
                                    eq(
                                        subscriberPaymentMethods.gatewayAccount,
                                        customer.gatewayAccount,
                                    ),
                                    eq(subscriberPaymentMethods.customerRef, customer.customerRef),
                                ),
                            ),
                        ),
                    ),
                )
                .returning({ id: subscriberPaymentMethods.id });
            const deletedSetups = await db
                .delete(subscriberPaymentMethodSetups)
                .where(
                    and(
                        eq(subscriberPaymentMethodSetups.subscriberId, subscriberId),
                        or(
                            ...gone.map((customer) =>
                                and(
                                    eq(
                                        subscriberPaymentMethodSetups.gatewayAccount,
                                        customer.gatewayAccount,
                                    ),
                                    eq(
                                        subscriberPaymentMethodSetups.customerRef,
                                        customer.customerRef,
                                    ),
                                ),
                            ),
                        ),
                    ),
                )
                .returning({ id: subscriberPaymentMethodSetups.id });
            paymentMethods = deletedMethods.length;
            paymentMethodSetups = deletedSetups.length;
        }
        const contact = shrinks && held ? contactHeldBy(held) : [];
        if (contact.length > 0) {
            await db
                .update(subscribers)
                .set({ ...EMPTIED, updatedAt: at })
                .where(eq(subscribers.id, subscriberId));
        }
        const [closed] = await db
            .update(subscriberShrinks)
            .set({
                closedAt: at,
                claimedAt: null,
                outcome: close.outcome,
                abandonedBecause: close.outcome === 'abandoned' ? close.because : null,
                customers: [],
                forgotten: shrinkForgottenColumn({
                    contact,
                    paymentMethods,
                    paymentMethodSetups,
                    notices: close.outcome === 'shrunk' ? close.notices : 0,
                    customers,
                }),
            })
            .where(eq(subscriberShrinks.id, id))
            .returning();
        return closed ? toSubscriberShrinkRecord(closed) : null;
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
