import { randomUUID } from 'node:crypto';
import {
    SUBSCRIBER_JOIN_TABLE,
    contactHeldBy,
    invoiceWriteOffColumns,
    subscriberJoinGuardsOf,
    subscriberJoinMovedOtherwise,
    subscriberJoinProtectionProblem,
    subscriberJoinReadsWriteOffs,
    subscriberJoinSchemaProblem,
    subscriberJoinTakingBack,
    subscriberJoinWrittenOffOf,
    subscriberTablesOf,
    tenantLinksInOrder,
    toInvoiceWriteOffRecord,
    toSubscriberJoinRecord,
    toSubscriberRecord,
    toSubscriberVatIdCheckRecord,
    utcMidnightOf,
} from '@saasicat/core';
import type {
    CanonicalInvoiceWriteOffRow,
    CanonicalSubscriberJoinRow,
    CanonicalSubscriberRow,
    CanonicalSubscriberVatIdCheckRow,
    SubscriberJoinMoves,
    SubscriberJoinRecord,
    SubscriberJoinRepository,
    SubscriberJoinSide,
    SubscriberJoinState,
    SubscriberContactChange,
    SubscriberIdentityValues,
    SubscriberJoinWrite,
    SubscriberJoinWriteOffReading,
    SubscriberJoinWrittenOff,
    SubscriberOwnedTable,
    TransactionContext,
} from '@saasicat/core';
import type { PrismaModelDelegateLike } from './prisma-client-token.js';
import {
    owedByInvoicesIn,
    type LockedInvoice,
    type OwedPrisma,
} from './prisma-subscriber-payment-rows.js';
import { sql, queryOn } from './sql-piece.js';

/** A subscriber row with every link it has and had. */
type SubscriberJoinDbRow = CanonicalSubscriberRow & {
    currentVatIdCheckId: string | null;
    vatIdSince: Date | null;
    tenants: Array<{ tenantId: string; linkedAt: Date; unlinkedAt: Date | null }>;
};

/** What a join writes on the subscriber it joins into, each member only where it moves. */
type JoinedDetails = SubscriberContactChange &
    SubscriberIdentityValues & {
        business?: boolean | null;
        currentVatIdCheckId?: string | null;
        vatIdSince?: Date | null;
    };

/** The delegate of each table that names a subscriber, by the client's name for it. */
const DELEGATE_OF = {
    subscriber_tenants: 'subscriberTenant',
    subscriber_corrections: 'subscriberCorrection',
    subscriber_tax_origin_changes: 'subscriberTaxOriginChange',
    subscriber_vat_id_checks: 'subscriberVatIdCheck',
    subscriber_payment_methods: 'subscriberPaymentMethod',
    subscriber_payment_method_setups: 'subscriberPaymentMethodSetup',
    subscriber_ledger_entries: 'subscriberLedgerEntry',
    subscription_contracts: 'subscriptionContract',
    subscription_invoices: 'subscriptionInvoice',
    subscriber_payments: 'subscriberPayment',
    subscriber_credits: 'subscriberCredit',
    subscriber_refunds: 'subscriberRefund',
    subscriber_reversals: 'subscriberReversal',
    subscriber_reconciliation_cases: 'subscriberReconciliationCase',
    subscriber_tenant_deletions: 'subscriberTenantDeletion',
    subscriber_shrinks: 'subscriberShrink',
} as const satisfies Record<SubscriberOwnedTable, string>;

type OwnedDelegates = {
    [
        table in SubscriberOwnedTable as (typeof DELEGATE_OF)[table]
    ]: PrismaModelDelegateLike<unknown>;
};

/**
 * Narrow view of a transaction client: the delegates a join reads and writes,
 * and those what stands written off is read with where the schema keeps it.
 */
interface JoinPrisma
    extends Omit<OwnedDelegates, 'subscriptionInvoice'>, Omit<OwedPrisma, 'subscriptionInvoice'> {
    subscriptionInvoice: PrismaModelDelegateLike<WrittenOffInvoiceRow>;
    subscriber: PrismaModelDelegateLike<SubscriberJoinDbRow>;
    subscriberVatIdCheck: PrismaModelDelegateLike<CanonicalSubscriberVatIdCheckRow>;
    subscriberJoin: PrismaModelDelegateLike<CanonicalSubscriberJoinRow>;
    subscriptionInvoiceWriteOff: PrismaModelDelegateLike<CanonicalInvoiceWriteOffRow>;
    $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

/** An invoice as a join names it beside what stands written off of it. */
interface WrittenOffInvoiceRow extends LockedInvoice {
    number: string;
}

/**
 * What the client must have whatever the schema adopts: the subscribers, which
 * every schema keeps, and raw queries. The delegates of the other tables are
 * asked for at the start (`protectionProblem`), because a schema may leave them
 * out.
 */
interface SubscriberJoinClient {
    subscriber: unknown;
    $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
}

/**
 * `SubscriberJoinRepository` against `subscriber_joins` and every table that
 * names a subscriber the schema holds: those of a model `notAdopted` leaves
 * out are neither counted nor moved. Built by `prismaPersistence()`, which
 * hands it the models it was told the schema leaves out.
 */
export class PrismaSubscriberJoinRepository implements SubscriberJoinRepository {
    private readonly tables: SubscriberOwnedTable[];
    private readonly readsWriteOffs: boolean;

    constructor(
        private readonly prisma: SubscriberJoinClient,
        notAdopted: readonly string[] = [],
    ) {
        this.tables = subscriberTablesOf(notAdopted);
        this.readsWriteOffs = subscriberJoinReadsWriteOffs(notAdopted);
    }

    private db(tx?: TransactionContext): JoinPrisma {
        // SAFETY: the root client and every transaction client it hands out
        // carry the delegate of every model the schema adopts and `$queryRaw`;
        // only the tables `subscriberTablesOf` keeps are reached, and the
        // generated-client test compiles this adapter against the fragments.
        return (tx ?? this.prisma) as JoinPrisma;
    }

    async hold(
        fromSubscriberId: string,
        intoSubscriberId: string,
        tx: TransactionContext,
    ): Promise<SubscriberJoinState | null> {
        const db = this.db(tx);
        await this.lockInTurn(db, fromSubscriberId, intoSubscriberId);
        const from = await this.sideOf(db, fromSubscriberId);
        const into = await this.sideOf(db, intoSubscriberId);
        if (!from || !into) return null;
        const moving: SubscriberJoinMoves = {};
        for (const table of this.tables) {
            moving[table] = await db[DELEGATE_OF[table]].count({
                where: { subscriberId: fromSubscriberId },
            });
        }
        const reading = await this.writeOffReadingOf(db, [fromSubscriberId, intoSubscriberId]);
        const writtenOffOf = (subscriberId: string): SubscriberJoinWrittenOff[] =>
            reading ? subscriberJoinWrittenOffOf(reading, subscriberId) : [];
        return {
            from,
            into,
            moving,
            writtenOff: writtenOffOf(intoSubscriberId),
            writtenOffMoving: writtenOffOf(fromSubscriberId),
        };
    }

    /**
     * Takes the locks a join holds, in the one order every other writer of
     * the rows it moves can wait in: both subscribers first by their ids,
     * `FOR NO KEY UPDATE`, which turns away a write-off, a cancellation and a
     * correction while a payment, an invoice run and every foreign key still
     * pass; then the turns of the chains of `from`'s invoices and of `into`'s
     * with something written off, by id; `from`'s credits and contracts,
     * which a refund and a change of contract lock before they name the
     * subscriber; and last both subscribers `FOR UPDATE`, which waits for
     * every write that named one of them and turns away the next.
     */
    private async lockInTurn(db: JoinPrisma, from: string, into: string): Promise<void> {
        await db.$queryRaw`
            SELECT "id" FROM "subscribers"
             WHERE "id" IN (${from}, ${into})
             ORDER BY "id" FOR NO KEY UPDATE`;
        if (this.tables.includes('subscription_invoices')) {
            const intoWrittenOff = this.readsWriteOffs
                ? sql`OR "id" IN (
                      SELECT i."chainId" FROM "subscription_invoices" i
                       WHERE i."subscriberId" = ${into}
                         AND EXISTS (
                             SELECT 1 FROM "subscription_invoice_write_offs" w
                              WHERE w."invoiceId" = i."id"))`
                : sql``;
            await queryOn(db)`
                SELECT "id" FROM "subscription_invoices"
                 WHERE "id" IN (
                       SELECT "chainId" FROM "subscription_invoices"
                        WHERE "subscriberId" = ${from})
                       ${intoWrittenOff}
                 ORDER BY "id" FOR UPDATE`;
        }
        if (this.tables.includes('subscriber_credits')) {
            await db.$queryRaw`
                SELECT "id" FROM "subscriber_credits"
                 WHERE "subscriberId" = ${from}
                 ORDER BY "id" FOR NO KEY UPDATE`;
        }
        if (this.tables.includes('subscription_contracts')) {
            await db.$queryRaw`
                SELECT "id" FROM "subscription_contracts"
                 WHERE "subscriberId" = ${from}
                 ORDER BY "id" FOR NO KEY UPDATE`;
        }
        await db.$queryRaw`
            SELECT "id" FROM "subscribers"
             WHERE "id" IN (${from}, ${into})
             ORDER BY "id" FOR UPDATE`;
    }

    /**
     * What stands written off of the invoices of `subscriberIds`, as core
     * reads it: each invoice with an entry, what it owes, its entries and the
     * joins that kept one of them written off. `null` where the schema keeps
     * no write-offs.
     */
    private async writeOffReadingOf(
        db: JoinPrisma,
        subscriberIds: readonly string[],
    ): Promise<SubscriberJoinWriteOffReading | null> {
        if (!this.readsWriteOffs) return null;
        const entries = (
            await db.subscriptionInvoiceWriteOff.findMany({
                where: { invoice: { subscriberId: { in: [...subscriberIds] } } },
            })
        ).map(toInvoiceWriteOffRecord);
        const invoiceIds = [...new Set(entries.map((entry) => entry.invoiceId))];
        if (invoiceIds.length === 0) return { invoices: [], owed: [], entries: [], keepings: [] };
        const invoices = await db.subscriptionInvoice.findMany({
            where: { id: { in: invoiceIds } },
            select: {
                id: true,
                subscriberId: true,
                tenantId: true,
                number: true,
                totalGross: true,
                currency: true,
                chainId: true,
            },
        });
        const keepings: unknown = await db.$queryRaw`
            SELECT "id", "joinedAt", "keptWriteOffs" FROM "subscriber_joins"
             WHERE EXISTS (
                   SELECT 1 FROM jsonb_array_elements("keptWriteOffs") AS kept
                    WHERE kept ->> 'invoiceId' = ANY(${invoiceIds}::text[]))`;
        return {
            invoices,
            owed: await owedByInvoicesIn(db, invoiceIds),
            entries,
            keepings: Array.isArray(keepings) ? keepings.filter(isKeepingRow) : [],
        };
    }

    private async sideOf(db: JoinPrisma, subscriberId: string): Promise<SubscriberJoinSide | null> {
        const row = await db.subscriber.findUnique({
            where: { id: subscriberId },
            include: { tenants: { select: { tenantId: true, linkedAt: true, unlinkedAt: true } } },
        });
        if (!row) return null;
        const links = tenantLinksInOrder(row.tenants);
        const live = links.find((link) => link.unlinkedAt === null);
        const joined = await db.subscriberJoin.findUnique({
            where: { fromSubscriberId: subscriberId },
        });
        const check = row.currentVatIdCheckId
            ? await db.subscriberVatIdCheck.findUnique({ where: { id: row.currentVatIdCheckId } })
            : null;
        return {
            subscriber: toSubscriberRecord(row, live?.tenantId ?? null),
            links,
            joinedIntoId: joined?.intoSubscriberId ?? null,
            countingVatIdCheck: check ? toSubscriberVatIdCheckRecord(check) : null,
            paymentMethodsInUse: await db.subscriberPaymentMethod.count({
                where: { subscriberId, status: 'ACTIVE' },
            }),
            // A schema without the deletions keeps none to be under way.
            deletionsUnderWay: this.tables.includes('subscriber_tenant_deletions')
                ? await db.subscriberTenantDeletion.count({
                      where: { subscriberId, closedAt: null },
                  })
                : 0,
            // Nor one without the reductions any to be under way.
            reductionUnderWay:
                this.tables.includes('subscriber_shrinks') &&
                (await db.subscriberShrink.count({ where: { subscriberId, closedAt: null } })) > 0,
        };
    }

    async join(write: SubscriberJoinWrite, tx: TransactionContext): Promise<SubscriberJoinRecord> {
        const db = this.db(tx);
        const { plan, joinedAt, joinedBy, reason } = write;
        const from = plan.fromSubscriberId;
        const into = plan.intoSubscriberId;
        // First: one payment method in use per subscriber is a unique index,
        // and the one moving in is in use.
        if (plan.paymentMethodsOutOfUse > 0) {
            const { count } = await db.subscriberPaymentMethod.updateMany({
                where: { subscriberId: into, status: 'ACTIVE' },
                data: { status: 'REPLACED', replacedAt: joinedAt },
            });
            if (count !== plan.paymentMethodsOutOfUse) {
                throw subscriberJoinMovedOtherwise(
                    'subscriber_payment_methods in use',
                    plan.paymentMethodsOutOfUse,
                    count,
                );
            }
        }
        for (const table of this.tables) {
            const counted = plan.moving[table] ?? 0;
            const { count } = await db[DELEGATE_OF[table]].updateMany({
                where: { subscriberId: from },
                data: { subscriberId: into },
            });
            if (count !== counted) throw subscriberJoinMovedOtherwise(table, counted, count);
        }

        const joined = await db.subscriber.findUnique({ where: { id: from } });
        const details: JoinedDetails = { ...plan.contact, ...plan.identity?.corrected };
        if (plan.business !== undefined) details.business = plan.business;
        if (plan.vatIdCheck === 'adopted') {
            details.currentVatIdCheckId = plan.adoptedVatIdCheckId;
            details.vatIdSince = joined?.vatIdSince ?? null;
        } else if (plan.vatIdCheck === 'ended') {
            details.currentVatIdCheckId = null;
            details.vatIdSince = joinedAt;
        }
        if (Object.keys(details).length > 0) {
            await db.subscriber.update({ where: { id: into }, data: details });
        }
        // Its check went with the rest, and counts for the other subscriber
        // now. Its contact is emptied but the country: what the other one
        // takes of it is there, and a subscriber joined takes no change
        // afterwards, so nothing could reduce it to what its documents need.
        const leaves: Record<string, null> = {};
        for (const field of joined ? contactHeldBy(joined) : []) leaves[field] = null;
        if (joined?.currentVatIdCheckId) leaves.currentVatIdCheckId = null;
        if (Object.keys(leaves).length > 0) {
            await db.subscriber.update({ where: { id: from }, data: leaves });
        }
        if (plan.identity) {
            await db.subscriberCorrection.create({
                data: {
                    subscriberId: into,
                    previous: plan.identity.previous,
                    corrected: plan.identity.corrected,
                    reason,
                    correctedBy: joinedBy,
                    correctedAt: joinedAt,
                },
            });
        }
        if (plan.taxOrigin) {
            await db.subscriberTaxOriginChange.create({
                data: {
                    subscriberId: into,
                    previous: plan.taxOrigin.previous,
                    changed: plan.taxOrigin.changed,
                    changedBy: joinedBy,
                    changedAt: joinedAt,
                    reason,
                },
            });
        }
        const row = await db.subscriberJoin.create({
            data: {
                fromSubscriberId: from,
                intoSubscriberId: into,
                reason,
                joinedBy,
                joinedAt,
                digest: write.digest,
                moved: plan.moving,
                keptWriteOffs: plan.keptWrittenOff,
            },
        });
        // After the join's row, which each entry names as its cause.
        const takingBack = subscriberJoinTakingBack(write, row.id);
        if (takingBack.length > 0) {
            await db.subscriptionInvoiceWriteOff.createMany({
                data: takingBack.map((entry) => {
                    const { day, ...columns } = invoiceWriteOffColumns(entry);
                    return { id: randomUUID(), ...columns, day: utcMidnightOf(day) };
                }),
            });
        }
        return toSubscriberJoinRecord(row);
    }

    async listFor(subscriberIds: readonly string[]): Promise<SubscriberJoinRecord[]> {
        if (subscriberIds.length === 0) return [];
        const rows = await this.db().subscriberJoin.findMany({
            where: {
                OR: [
                    { fromSubscriberId: { in: [...subscriberIds] } },
                    { intoSubscriberId: { in: [...subscriberIds] } },
                ],
            },
        });
        return rows.map(toSubscriberJoinRecord);
    }

    async protectionProblem(): Promise<string | null> {
        const client: unknown = this.prisma;
        const reached = [SUBSCRIBER_JOIN_TABLE.table, ...this.tables];
        const present: unknown = await this.db().$queryRaw`
            SELECT owned AS "table" FROM unnest(${reached}::text[]) AS owned
             WHERE to_regclass(owned) IS NOT NULL`;
        const inDatabase = Array.isArray(present)
            ? present.filter(isTableRow).map((row) => row.table)
            : [];
        const missing = reached.filter(
            (table) =>
                !inDatabase.includes(table) ||
                !hasDelegate(
                    client,
                    table === SUBSCRIBER_JOIN_TABLE.table ? 'subscriberJoin' : DELEGATE_OF[table],
                ),
        );
        const schema = subscriberJoinSchemaProblem(missing);
        if (schema) return schema;
        const guarded = subscriberJoinGuardsOf(this.tables).map((guard) => guard.table);
        // Enabled is `O`, as triggers fire by default, or `A`, always; `D` is
        // disabled, and `R` fires only in a session that replicates.
        const rows: unknown = await this.db().$queryRaw`
            SELECT owned AS "table", t.tgname::text AS "name"
              FROM unnest(${guarded}::text[]) AS owned
              JOIN pg_trigger t ON t.tgrelid = to_regclass(owned)
             WHERE t.tgenabled IN ('O', 'A')`;
        const enabled = Array.isArray(rows) ? rows.filter(isTriggerRow) : [];
        return subscriberJoinProtectionProblem(this.tables, (table) =>
            enabled.filter((row) => row.table === table).map((row) => row.name),
        );
    }
}

/** Whether the client carries a delegate `name` that counts: the schema it was generated from adopts the model. */
function hasDelegate(client: unknown, name: keyof OwnedDelegates | 'subscriberJoin'): boolean {
    // The client's delegates are not all own properties of it, so `in` asks.
    if (typeof client !== 'object' || client === null || !(name in client)) return false;
    // SAFETY: `name in client` held just above, so the client has the member
    // the index reads; what it is, the line after asks.
    const delegate: unknown = (client as Partial<JoinPrisma>)[name];
    return typeof delegate === 'object' && delegate !== null && 'count' in delegate;
}

function isKeepingRow(row: unknown): row is { id: string; joinedAt: Date; keptWriteOffs: unknown } {
    return (
        typeof row === 'object' &&
        row !== null &&
        typeof Object.getOwnPropertyDescriptor(row, 'id')?.value === 'string' &&
        Object.getOwnPropertyDescriptor(row, 'joinedAt')?.value instanceof Date &&
        Object.getOwnPropertyDescriptor(row, 'keptWriteOffs') !== undefined
    );
}

function isTableRow(row: unknown): row is { table: string } {
    return (
        typeof row === 'object' &&
        row !== null &&
        typeof Object.getOwnPropertyDescriptor(row, 'table')?.value === 'string'
    );
}

function isTriggerRow(row: unknown): row is { table: string; name: string } {
    return (
        typeof row === 'object' &&
        row !== null &&
        typeof Object.getOwnPropertyDescriptor(row, 'table')?.value === 'string' &&
        typeof Object.getOwnPropertyDescriptor(row, 'name')?.value === 'string'
    );
}
