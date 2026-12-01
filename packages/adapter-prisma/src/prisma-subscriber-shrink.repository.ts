import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
    type CanonicalSubscriberShrinkRow,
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
import { PRISMA_CLIENT_TOKEN, type PrismaModelDelegateLike } from './prisma-client-token.js';

/**
 * Narrow view of the client and of a transaction client, which carry the same
 * delegates: fragment 34's, and the links of a subscriber to its tenants.
 */
interface ShrinkPrisma {
    subscriberShrink: PrismaModelDelegateLike<CanonicalSubscriberShrinkRow>;
    subscriberTenant: Pick<PrismaModelDelegateLike<unknown>, 'count'>;
    $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

/**
 * What the constructor takes: a client that has the delegate of fragment 34
 * and an interactive transaction. A client generated from a schema without
 * fragment 34 fails to compile here rather than at the first run.
 */
interface SubscriberShrinkRepositoryClient {
    subscriberShrink: unknown;
    subscriberTenant: unknown;
    $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
    $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T>;
}

/** The columns a read asks for, named, so a column a later release adds is not read. */
const COLUMNS = {
    id: true,
    subscriberId: true,
    startedAt: true,
    claimedAt: true,
    closedAt: true,
    outcome: true,
    abandonedBecause: true,
    customers: true,
    forgotten: true,
    attempts: true,
    lastFailureCode: true,
    lastFailureAt: true,
} as const;

/**
 * `SubscriberShrinkRepository` against the canonical `subscriber_shrinks`
 * table.
 *
 * Every write that may race another run is one conditional statement naming
 * the state it expects, or runs under the lock of the row it changes, so the
 * database lets one through and the other finds what the first one left.
 */
@Injectable()
export class PrismaSubscriberShrinkRepository implements SubscriberShrinkRepository {
    constructor(
        @Inject(PRISMA_CLIENT_TOKEN) private readonly prisma: SubscriberShrinkRepositoryClient,
    ) {}

    private db(tx?: TransactionContext): ShrinkPrisma {
        // SAFETY: the root client and every transaction client it hands out
        // carry the delegates of fragment 34's and fragment 13's models and
        // `$queryRaw`; rows read back with `COLUMNS` are
        // `CanonicalSubscriberShrinkRow`, and the generated-client test
        // compiles this adapter against a client generated from the fragments.
        return (tx ?? this.prisma) as ShrinkPrisma;
    }

    /**
     * Under the subscriber's lock, which a tenant being linked waits for: the
     * key of its link takes a share of the same row. `skipDuplicates` is `ON
     * CONFLICT DO NOTHING`, so a reduction already open is answered by no row
     * rather than by raising, and the caller's transaction stays usable.
     */
    async begin(
        subscriberId: string,
        customers: readonly GatewayCustomerToForget[],
        at: Date,
        tx: TransactionContext,
    ): Promise<SubscriberShrinkRecord | SubscriberShrinkNotBegun> {
        const db = this.db(tx);
        await db.$queryRaw`SELECT "id" FROM "subscribers" WHERE "id" = ${subscriberId} FOR UPDATE`;
        const linked = await db.subscriberTenant.count({
            where: { subscriberId, unlinkedAt: null },
        });
        if (linked > 0) return 'tenant-linked';
        const [written] = await db.subscriberShrink.createManyAndReturn({
            data: [
                {
                    id: randomUUID(),
                    subscriberId,
                    startedAt: at,
                    customers: gatewayCustomersColumn(customers),
                },
            ],
            skipDuplicates: true,
            select: COLUMNS,
        });
        return written ? toSubscriberShrinkRecord(written) : 'under-way';
    }

    /** One guarded `UPDATE`: of two runs, the second finds the claim fresh and changes nothing. */
    async claim(id: string, at: Date, staleBefore: Date): Promise<SubscriberShrinkRecord | null> {
        const { count } = await this.db().subscriberShrink.updateMany({
            where: {
                id,
                closedAt: null,
                OR: [{ claimedAt: null }, { claimedAt: { lt: staleBefore } }],
            },
            data: { claimedAt: at },
        });
        if (count !== 1) return null;
        const row = await this.db().subscriberShrink.findUnique({
            where: { id },
            select: COLUMNS,
        });
        return row ? toSubscriberShrinkRecord(row) : null;
    }

    async release(id: string, claimedAt: Date): Promise<void> {
        await this.db().subscriberShrink.updateMany({
            where: { id, closedAt: null, claimedAt },
            data: { claimedAt: null },
        });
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
        return this.prisma.$transaction(async (own) => {
            const db = this.db(own);
            await db.$queryRaw`SELECT "id" FROM "subscriber_shrinks" WHERE "id" = ${id} FOR UPDATE`;
            const row = await db.subscriberShrink.findUnique({ where: { id }, select: COLUMNS });
            if (!row || row.closedAt !== null) return;
            const customers = withCustomerForgotten(
                toSubscriberShrinkRecord(row).customers,
                gatewayAccount,
                customerRef,
                at,
            );
            if (!customers) return;
            await db.subscriberShrink.updateMany({
                where: { id },
                data: { customers: gatewayCustomersColumn(customers) },
            });
        });
    }

    /** One statement, so of two failures recorded at once each counts its attempt. */
    async recordFailure(id: string, failure: SubscriberShrinkFailure): Promise<void> {
        await this.db().subscriberShrink.updateMany({
            where: { id, closedAt: null },
            data: {
                lastFailureCode: failure.code,
                lastFailureAt: failure.at,
                attempts: { increment: 1 },
            },
        });
    }

    async findOpen(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberShrinkRecord | null> {
        const row = await this.db(tx).subscriberShrink.findFirst({
            where: { subscriberId, closedAt: null },
            select: COLUMNS,
        });
        return row ? toSubscriberShrinkRecord(row) : null;
    }

    async listFor(subscriberId: string): Promise<SubscriberShrinkRecord[]> {
        const rows = await this.db().subscriberShrink.findMany({
            where: { subscriberId },
            select: COLUMNS,
            orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        });
        return rows.map(toSubscriberShrinkRecord);
    }
}
