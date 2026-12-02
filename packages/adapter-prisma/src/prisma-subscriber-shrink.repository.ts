import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
    type CanonicalSubscriberShrinkRow,
    type GatewayCustomerPlace,
    type GatewayCustomerToForget,
    type OptionalCanonicalModel,
    type ShrunkContactField,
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
import { PRISMA_CLIENT_TOKEN, type PrismaModelDelegateLike } from './prisma-client-token.js';

/** The contact fields of a subscriber a reduction empties, as its row holds them. */
type ContactRow = Record<ShrunkContactField, string | null>;

/**
 * Narrow view of the client and of a transaction client, which carry the same
 * delegates: fragment 34's, the subscriber with the links to its tenants, and
 * its payment methods with their setups.
 */
interface ShrinkPrisma {
    subscriberShrink: PrismaModelDelegateLike<CanonicalSubscriberShrinkRow>;
    subscriber: PrismaModelDelegateLike<ContactRow>;
    subscriberTenant: Pick<PrismaModelDelegateLike<unknown>, 'count'>;
    subscriberPaymentMethod: PrismaModelDelegateLike<
        GatewayCustomerPlace & { paymentMethodRef: string }
    >;
    subscriberPaymentMethodSetup: PrismaModelDelegateLike<GatewayCustomerPlace>;
    /** Only where the schema adopts fragment 27. */
    subscriberJoin?: PrismaModelDelegateLike<{ fromSubscriberId: string }>;
    $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

/**
 * What the constructor takes: a client that has the delegate of fragment 34
 * and an interactive transaction. A client generated from a schema without
 * fragment 34 fails to compile here rather than at the first run.
 */
interface SubscriberShrinkRepositoryClient {
    subscriberShrink: unknown;
    subscriber: unknown;
    subscriberTenant: unknown;
    subscriberPaymentMethod: unknown;
    subscriberPaymentMethodSetup: unknown;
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

/** The contact fields a reduction empties, as a `select` and as the values that empty them. */
const CONTACT = Object.fromEntries(SHRUNK_CONTACT_FIELDS.map((field) => [field, true]));
const EMPTIED = Object.fromEntries(SHRUNK_CONTACT_FIELDS.map((field) => [field, null]));

/** The ids a raw query answered with. */
function idsOf(rows: unknown): string[] {
    if (!Array.isArray(rows)) return [];
    return rows.flatMap((row: unknown) => {
        const id =
            typeof row === 'object' && row !== null
                ? Object.getOwnPropertyDescriptor(row, 'id')?.value
                : undefined;
        return typeof id === 'string' ? [id] : [];
    });
}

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
    private readonly joinsKept: boolean;

    constructor(
        @Inject(PRISMA_CLIENT_TOKEN) private readonly prisma: SubscriberShrinkRepositoryClient,
        notAdopted: readonly OptionalCanonicalModel[] = [],
    ) {
        this.joinsKept = !notAdopted.includes('SubscriberJoin');
    }

    private db(tx?: TransactionContext): ShrinkPrisma {
        // SAFETY: the root client and every transaction client it hands out
        // carry the delegates of the models of fragments 34, 13 and 14 and
        // `$queryRaw`; rows read back with `COLUMNS` are
        // `CanonicalSubscriberShrinkRow`, and the generated-client test
        // compiles this adapter against a client generated from the fragments.
        return (tx ?? this.prisma) as ShrinkPrisma;
    }

    /**
     * A page of those that hold something, without the ones joined into
     * another: a subscriber joined takes no row, so no reduction could begin
     * for it. Where that leaves a full page short, the pages after it fill
     * it, so a page is short only where nothing follows.
     */
    async listCandidates(page: { limit: number; after?: string }): Promise<string[]> {
        const candidates: string[] = [];
        let after = page.after ?? '';
        for (;;) {
            const holding = await this.holdingAfter(after, page.limit);
            candidates.push(...(await this.notJoined(holding)));
            const last = holding.at(-1);
            if (holding.length < page.limit || candidates.length >= page.limit || !last) break;
            after = last;
        }
        return candidates.slice(0, page.limit);
    }

    async listUnderWay(page: { limit: number; after?: string }): Promise<string[]> {
        const rows = await this.db().subscriberShrink.findMany({
            where: { closedAt: null, subscriberId: { gt: page.after ?? '' } },
            select: { subscriberId: true },
            orderBy: { subscriberId: 'asc' },
            take: page.limit,
        });
        return rows.map((row) => row.subscriberId);
    }

    /**
     * One statement, which Prisma's query API cannot express: a notice names
     * its tenant, not its subscriber, so the notices of a subscriber are those
     * of the tenants it was linked to.
     */
    private holdingAfter(after: string, limit: number): Promise<string[]> {
        return this.holding(this.db(), { after, limit, only: null });
    }

    /**
     * The subscribers that hold something a reduction forgets: without a
     * tenant linked and after `after`, a page of them; or `only`, linked or
     * not. One statement for both, so a candidate and a subscriber asked about
     * are judged by the same lines.
     */
    private async holding(
        db: ShrinkPrisma,
        ask: { after: string; limit: number; only: string | null },
    ): Promise<string[]> {
        const rows = await db.$queryRaw`
            SELECT s."id"
              FROM "subscribers" s
             WHERE s."id" > ${ask.after}
               AND (   s."id" = ${ask.only}
                    OR (${ask.only}::text IS NULL AND NOT EXISTS (
                           SELECT 1 FROM "subscriber_tenants" live
                            WHERE live."subscriberId" = s."id" AND live."unlinkedAt" IS NULL)))
               AND (   s."addressLine1" IS NOT NULL
                    OR s."addressLine2" IS NOT NULL
                    OR s."postalCode" IS NOT NULL
                    OR s."city" IS NOT NULL
                    OR s."invoiceEmail" IS NOT NULL
                    OR EXISTS (
                           SELECT 1 FROM "subscriber_payment_methods" method
                            WHERE method."subscriberId" = s."id")
                    OR EXISTS (
                           SELECT 1 FROM "subscriber_payment_method_setups" setup
                            WHERE setup."subscriberId" = s."id")
                    OR EXISTS (
                           SELECT 1
                             FROM "subscriber_tenants" was
                             JOIN "subscription_notices" notice ON notice."tenantId" = was."tenantId"
                            WHERE was."subscriberId" = s."id"
                              AND notice."deliveredAt" IS NOT NULL
                              AND notice."recipientsForgottenAt" IS NULL))
             ORDER BY s."id"
             LIMIT ${ask.limit}`;
        return idsOf(rows);
    }

    async holdsSomethingToForget(subscriberId: string, tx?: TransactionContext): Promise<boolean> {
        const found = await this.holding(this.db(tx), { after: '', limit: 1, only: subscriberId });
        return found.length > 0;
    }

    /** `ids` without the subscribers joined into another, in their order. */
    private async notJoined(ids: readonly string[]): Promise<string[]> {
        const joins = this.db().subscriberJoin;
        if (!this.joinsKept || !joins || ids.length === 0) return [...ids];
        const joined = await joins.findMany({
            where: { fromSubscriberId: { in: [...ids] } },
            select: { fromSubscriberId: true },
        });
        const gone = new Set(joined.map((join) => join.fromSubscriberId));
        return ids.filter((id) => !gone.has(id));
    }

    async gatewayCustomersOf(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<GatewayCustomerToForget[]> {
        const db = this.db(tx);
        const methods = await db.subscriberPaymentMethod.findMany({
            where: { subscriberId },
            select: { gatewayAccount: true, customerRef: true, paymentMethodRef: true },
        });
        const setups = await db.subscriberPaymentMethodSetup.findMany({
            where: { subscriberId },
            select: { gatewayAccount: true, customerRef: true },
        });
        return gatewayCustomersToForget(methods, setups);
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
        const db = this.db(tx);
        const found = await db.subscriberShrink.findUnique({ where: { id }, select: COLUMNS });
        if (!found) return null;
        const subscriberId = found.subscriberId;
        await db.$queryRaw`SELECT "id" FROM "subscribers" WHERE "id" = ${subscriberId} FOR UPDATE`;
        await db.$queryRaw`SELECT "id" FROM "subscriber_shrinks" WHERE "id" = ${id} FOR UPDATE`;
        const row = await db.subscriberShrink.findUnique({ where: { id }, select: COLUMNS });
        if (!row || row.closedAt !== null) return null;
        const { customers } = toSubscriberShrinkRecord(row);
        const shrinks = close.outcome === 'shrunk';
        if (shrinks) {
            const linked = await db.subscriberTenant.count({
                where: { subscriberId, unlinkedAt: null },
            });
            if (linked > 0) return 'tenant-linked';
        }
        // Only the rows at a customer the gateway confirmed gone: one at
        // another customer can still be collected with, or still has to be
        // forgotten there first.
        const gone = forgottenCustomersOf(customers).map(({ gatewayAccount, customerRef }) => ({
            gatewayAccount,
            customerRef,
        }));
        const theirs = { where: { subscriberId, OR: gone } };
        const paymentMethods =
            gone.length > 0 ? (await db.subscriberPaymentMethod.deleteMany(theirs)).count : 0;
        const paymentMethodSetups =
            gone.length > 0 ? (await db.subscriberPaymentMethodSetup.deleteMany(theirs)).count : 0;
        const held = shrinks
            ? await db.subscriber.findUnique({ where: { id: subscriberId }, select: CONTACT })
            : null;
        const contact = held ? contactHeldBy(held) : [];
        if (contact.length > 0) {
            await db.subscriber.updateMany({ where: { id: subscriberId }, data: EMPTIED });
        }
        const closed = await db.subscriberShrink.update({
            where: { id },
            data: {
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
            },
            select: COLUMNS,
        });
        return toSubscriberShrinkRecord(closed);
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
