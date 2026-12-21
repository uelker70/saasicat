// A `subscriber_joins` row as both adapters read it, and what they read it into.

import { stillPursuedOf, whatStandsWrittenOff } from './invoice-write-off.js';
import type { InvoiceWriteOffRecord, NewInvoiceWriteOff } from './invoice-write-off.types.js';
import {
    SUBSCRIBER_OWNED_TABLES,
    type SubscriberJoinKeep,
    type SubscriberJoinMoves,
    type SubscriberJoinRecord,
    type SubscriberJoinWrite,
    type SubscriberJoinWrittenOff,
} from './subscriber-join.types.js';

/** A `subscriber_joins` row with the columns every adapter selects. */
export interface CanonicalSubscriberJoinRow {
    id: string;
    fromSubscriberId: string;
    intoSubscriberId: string;
    reason: string;
    joinedBy: string;
    joinedAt: Date;
    digest: string;
    moved: unknown;
}

/**
 * What moved, read back from its JSON column: every table it names that names
 * a subscriber, with a whole count. Anything else is left out rather than
 * passed on as a count nobody can read.
 */
export function toSubscriberJoinMoves(value: unknown): SubscriberJoinMoves {
    const moves: SubscriberJoinMoves = {};
    if (typeof value !== 'object' || value === null) return moves;
    for (const { table } of SUBSCRIBER_OWNED_TABLES) {
        const count: unknown = Object.getOwnPropertyDescriptor(value, table)?.value;
        if (typeof count === 'number' && Number.isInteger(count) && count >= 0)
            moves[table] = count;
    }
    return moves;
}

export function toSubscriberJoinRecord(row: CanonicalSubscriberJoinRow): SubscriberJoinRecord {
    return {
        id: row.id,
        fromSubscriberId: row.fromSubscriberId,
        intoSubscriberId: row.intoSubscriberId,
        reason: row.reason,
        joinedBy: row.joinedBy,
        joinedAt: row.joinedAt,
        digest: row.digest,
        moved: toSubscriberJoinMoves(row.moved),
    };
}

/** Why a join wrote another number of rows than it counted for `table`, as an error to throw. */
export function subscriberJoinMovedOtherwise(table: string, counted: number, moved: number): Error {
    return new Error(
        `Joining subscribers moved ${moved} rows of ${table}, where it counted ${counted}; nothing ` +
            'was written. A row-level policy hiding rows from the platform moves fewer: the join ' +
            'runs in the bypass the platform reads across tenants with.',
    );
}

/**
 * The invoices a join kept written off, read back from its `keptWriteOffs`
 * column: each with the operator's reason. A row of another shape — written by
 * hand or by a later release — stops the read and names the join, rather than
 * an invoice the operator kept being read as one nobody kept, and taken back.
 */
export function keptWriteOffsOf(value: unknown, joinId: string): SubscriberJoinKeep[] {
    const misshapen = () =>
        new Error(
            `subscriber_joins row '${joinId}' keeps written off what is not a list of ` +
                'invoices, each with its id and a reason.',
        );
    if (!Array.isArray(value)) throw misshapen();
    return value.map((each: unknown) => {
        if (typeof each !== 'object' || each === null) throw misshapen();
        const invoiceId: unknown = Object.getOwnPropertyDescriptor(each, 'invoiceId')?.value;
        const reason: unknown = Object.getOwnPropertyDescriptor(each, 'reason')?.value;
        if (typeof invoiceId !== 'string' || typeof reason !== 'string' || reason === '') {
            throw misshapen();
        }
        return { invoiceId, reason };
    });
}

/** An earlier join as what it kept written off is read: its id, when, and its column as it came. */
export interface SubscriberJoinKeeping {
    id: string;
    joinedAt: Date;
    keptWriteOffs: unknown;
}

/**
 * What a join reads of the subscribers' invoices that hold entries: each
 * invoice, what it owes after its settlements (`owedByInvoice`), its entries,
 * and every join that kept one of them written off.
 */
export interface SubscriberJoinWriteOffReading {
    invoices: readonly { id: string; subscriberId: string; number: string; currency: string }[];
    owed: readonly { invoiceId: string; owed: number }[];
    entries: readonly Pick<InvoiceWriteOffRecord, 'invoiceId' | 'kind' | 'amount' | 'day'>[];
    keepings: readonly SubscriberJoinKeeping[];
}

/**
 * Each invoice of `subscriberId` in `reading` of which something stands
 * written off, by its number and then its id, so every store names them in one
 * order: what stands, the day of its latest write-off, what is pursued beside
 * it, and — where joins kept it written off — the reason the latest of them
 * gave. An invoice whose entries leave nothing written off is not named.
 */
export function subscriberJoinWrittenOffOf(
    reading: SubscriberJoinWriteOffReading,
    subscriberId: string,
): SubscriberJoinWrittenOff[] {
    const kept = reading.keepings.flatMap((join) =>
        keptWriteOffsOf(join.keptWriteOffs, join.id).map((each) => ({
            ...each,
            joinedAt: join.joinedAt,
        })),
    );
    return reading.invoices
        .filter((invoice) => invoice.subscriberId === subscriberId)
        .flatMap((invoice): SubscriberJoinWrittenOff[] => {
            const entries = reading.entries.filter((entry) => entry.invoiceId === invoice.id);
            const standing = whatStandsWrittenOff(entries);
            if (!standing) return [];
            const owed = reading.owed.find((each) => each.invoiceId === invoice.id);
            if (!owed) {
                throw new Error(
                    `What invoice '${invoice.id}' owes was not read beside its write-offs.`,
                );
            }
            const latest = kept
                .filter((each) => each.invoiceId === invoice.id)
                .reduce<(typeof kept)[number] | null>(
                    (last, each) => (last && last.joinedAt >= each.joinedAt ? last : each),
                    null,
                );
            return [
                {
                    invoiceId: invoice.id,
                    number: invoice.number,
                    currency: invoice.currency,
                    amount: standing.amount,
                    on: standing.on,
                    stillOwed: stillPursuedOf(owed.owed, entries),
                    keptBefore: latest && { reason: latest.reason, joinedAt: latest.joinedAt },
                },
            ];
        })
        .sort((a, b) => byCodePoints(a.number, b.number) || byCodePoints(a.invoiceId, b.invoiceId));
}

/**
 * The entries a join writes once its row stands, one for each invoice whose
 * write-off it takes back: all that stands written off of it, named after the
 * join `joinId`, on the join's day and by its operator (`SC-PRIC-125`).
 */
export function subscriberJoinTakingBack(
    write: SubscriberJoinWrite,
    joinId: string,
): NewInvoiceWriteOff[] {
    return write.plan.takenBack.map(({ invoiceId, amount }) => ({
        invoiceId,
        amount,
        kind: 'TAKEN_BACK',
        reason: null,
        occasion: 'JOINED',
        joinId,
        settlementId: null,
        day: write.joinedOn,
        recordedBy: write.joinedBy,
        recordedAt: write.joinedAt,
    }));
}

/**
 * Two texts in the order of their code points: the same on every server,
 * where a comparison by locale follows the zone and language it runs in.
 */
function byCodePoints(a: string, b: string): number {
    if (a === b) return 0;
    return a < b ? -1 : 1;
}
