import { Inject, Injectable } from '@nestjs/common';
import type {
    CanonicalSubscriberChargeRow,
    NewSubscriberCharge,
    SubscriberChargeRecord,
    SubscriberLedgerRepository,
    TransactionContext,
} from '@saasicat/core';
import {
    assertCorrectionsFitTheirCharges,
    correctedChargeIdsOf,
    subscriberChargeColumns,
    toSubscriberChargeRecord,
} from '@saasicat/core';
import { PRISMA_CLIENT_TOKEN, type PrismaModelDelegateLike } from './prisma-client-token.js';

/** Narrow view of the client and of a transaction client, which carry the same delegate. */
interface LedgerPrisma {
    $queryRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
    subscriberLedgerEntry: PrismaModelDelegateLike<CanonicalSubscriberChargeRow> & {
        /** `INSERT … ON CONFLICT DO NOTHING RETURNING *`, which PostgreSQL supports. */
        createManyAndReturn(args: {
            data: ReturnType<typeof subscriberChargeColumns>[];
            skipDuplicates: boolean;
        }): Promise<CanonicalSubscriberChargeRow[]>;
    };
}

interface LedgerClient {
    subscriberLedgerEntry: unknown;
}

/** `SubscriberLedgerRepository` against `subscriber_ledger_entries`. Append-only. */
@Injectable()
export class PrismaSubscriberLedgerRepository implements SubscriberLedgerRepository {
    constructor(
        @Inject(PRISMA_CLIENT_TOKEN)
        private readonly prisma: LedgerClient,
    ) {}

    private db(tx?: TransactionContext): LedgerPrisma {
        return (tx ?? this.prisma) as unknown as LedgerPrisma;
    }

    /**
     * The subscriber's row stands for the account, which has none of its own.
     * `FOR NO KEY UPDATE`, not `FOR UPDATE`: an entry, an invoice or a payment
     * refers to the row by a foreign key, whose `KEY SHARE` would wait for the
     * latter.
     */
    async holdAccount(subscriberId: string, tx: TransactionContext): Promise<void> {
        await this.db(tx)
            .$queryRaw`SELECT "id" FROM "subscribers" WHERE "id" = ${subscriberId} FOR NO KEY UPDATE`;
    }

    /**
     * One statement, `skipDuplicates` being `ON CONFLICT DO NOTHING`: a charge
     * another caller wrote first — committed or still in flight — is waited for
     * and skipped rather than raised, and only what this call wrote comes back.
     * It names no conflict target, so it suppresses every unique key; the only
     * one besides the natural key is the primary key, a uuid made per row here.
     * A correction among them is checked against the charge it names first.
     */
    async recordCharges(
        charges: readonly NewSubscriberCharge[],
        tx?: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        if (charges.length === 0) return [];
        const data = charges.map(subscriberChargeColumns);
        assertCorrectionsFitTheirCharges(charges, await this.correctedChargesOf(charges, tx));
        const rows = await this.db(tx).subscriberLedgerEntry.createManyAndReturn({
            data,
            skipDuplicates: true,
        });
        return rows.map(toSubscriberChargeRecord);
    }

    private async correctedChargesOf(
        charges: readonly NewSubscriberCharge[],
        tx?: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        const ids = correctedChargeIdsOf(charges);
        if (ids.length === 0) return [];
        const rows = await this.db(tx).subscriberLedgerEntry.findMany({
            where: { id: { in: ids } },
        });
        return rows.map(toSubscriberChargeRecord);
    }

    async listBySubscription(
        subscriptionId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        const rows = await this.db(tx).subscriberLedgerEntry.findMany({
            where: { subscriptionId },
            orderBy: [
                { periodStart: 'asc' },
                { source: 'asc' },
                { sourceRef: 'asc' },
                { origin: 'asc' },
            ],
        });
        return rows.map(toSubscriberChargeRecord);
    }

    async listBySubscriber(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        const rows = await this.db(tx).subscriberLedgerEntry.findMany({
            where: { subscriberId },
            // The subscription between the period and the rest, so two
            // subscriptions' charges of one period keep one order in every store.
            orderBy: [
                { periodStart: 'asc' },
                { subscriptionId: 'asc' },
                { source: 'asc' },
                { sourceRef: 'asc' },
                { origin: 'asc' },
            ],
        });
        return rows.map(toSubscriberChargeRecord);
    }
}
