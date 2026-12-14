// The one transaction a tenant's deletion begins in, whoever begins it: the run
// on its day (`SC-PRIV-022`), or the operator with their own hand, before the
// day (`SC-ADM-020`) or past it where the platform held it (`SC-ADM-061`). It
// writes the record and the `deleting` reason, which stops everybody of the
// tenant, the operator acting as it included, from then on; erasing is the
// run's alone, so that whatever stops a deletion under way finds one way to go
// on.
//
// It locks the reason the deletion begins on first, as the tenant's return
// (`SC-CANC-039`) and the operator's suspension (`TenantAccessService.suspend`)
// do: of any two of them, the one that comes second waits, sees what the first
// wrote and gives way. Only then, in a statement of its own, is every reason of
// the tenant read and locked: a statement that waits for a row sees that row as
// the other left it, but none the other added, such as a suspension. The ends
// are read on the transaction too, and whoever begins the deletion decides on
// all of it once more.

import type {
    SubscriptionEnd,
    SubscriptionEndPort,
    TenantAccessHold,
    TenantAccessHoldPort,
    TenantDeletionByOperator,
    TenantDeletionHeldPastDay,
    TenantDeletionRecord,
    TenantDeletionRecordPort,
    TenantEraser,
    TenantKeepLine,
    TransactionContext,
    TransactionRunner,
} from '@saasicat/core';

import { referencesOf } from '../../tenant-access/hold-references.js';
import type { DecidingEnd } from '../deciding-end.js';

/** What a deletion is begun in. */
export interface DeletionBeginningStores {
    readonly transactions: TransactionRunner;
    readonly holds: Pick<TenantAccessHoldPort, 'lockOpen' | 'lockAllOf' | 'record'>;
    readonly ends: Pick<SubscriptionEndPort, 'listFor'>;
    readonly records: Pick<TenantDeletionRecordPort, 'begin'>;
    readonly erasers: readonly TenantEraser[];
}

/** A deletion to begin: the end that decides it, with the reason that names it, and who begins it. */
export interface DeletionToBegin extends DecidingEnd {
    readonly subscriberId: string;
    /** What the application said the tenant keeps itself. */
    readonly keep: readonly TenantKeepLine[];
    readonly now: Date;
    /**
     * What held it past its day as whoever begins it found it, for the record
     * where no run has kept a finding with the end; null where they found
     * nothing, as a run that begins it has.
     */
    readonly foundPastDay: TenantDeletionHeldPastDay | null;
    /** The operator's own deletion; null where the run begins it. */
    readonly byOperator: TenantDeletionByOperator | null;
    /** Who holds the tenant back from then on: the run's tag, or a role, never a person. */
    readonly recordedBy: string;
}

/** The tenant as it stands once its deletion has the lock. */
export interface StandingUnderTheLock {
    /** Every reason of the tenant, lifted ones included. */
    readonly reasons: readonly TenantAccessHold[];
    /** The ends that stand of the subscriptions its open `ended` reasons name. */
    readonly ends: readonly SubscriptionEnd[];
}

/**
 * Begins `deletion` in one transaction and returns its record as `begun`. Once
 * the locks are held, `heldBy` is asked on the same transaction what keeps the
 * deletion from beginning: an answer begins nothing and is returned as `held`,
 * and what it throws takes the transaction back and is thrown as it is. Null
 * where the reason or the end the deletion begins on no longer stands, or where
 * a deletion of the tenant began before this one.
 */
export async function beginDeletion<Held>(
    stores: DeletionBeginningStores,
    deletion: DeletionToBegin,
    heldBy: (standing: StandingUnderTheLock, tx: TransactionContext) => Promise<Held | null>,
): Promise<{ readonly begun: TenantDeletionRecord } | { readonly held: Held } | null> {
    const { end, ended, now } = deletion;
    return stores.transactions.run(async (tx) => {
        if (!(await stores.holds.lockOpen(ended.id, tx))) return null;
        const reasons = await stores.holds.lockAllOf(end.tenantId, tx);
        const open = reasons.filter((reason) => reason.liftedAt === null);
        const ends = await stores.ends.listFor(
            [...new Set([end.subscriptionId, ...referencesOf(open, 'ended')])],
            tx,
        );
        const held = await heldBy({ reasons, ends }, tx);
        if (held !== null) return { held };
        // Read here for what held the deletion as well: another instance may
        // have kept its finding since the end was first read, and the first one
        // kept is the one the record carries.
        const standing = ends.find((candidate) => candidate.id === end.id);
        if (!standing) return null;
        const record = await stores.records.begin(
            {
                tenantId: end.tenantId,
                subscriberId: deletion.subscriberId,
                subscriptionId: end.subscriptionId,
                subscriptionEndId: end.id,
                deletesOn: end.deletesOn,
                exportOfferedFrom: end.recordedAt,
                exportBlockedBySuspension: suspendedBetween(reasons, end.endsAt, now),
                heldPastDay: standing.deletionHeld ?? deletion.foundPastDay,
                byOperator: deletion.byOperator,
                keep: deletion.keep,
                startedAt: now,
                stores: stores.erasers.map((eraser, position) => ({
                    store: eraser.name,
                    position,
                })),
            },
            tx,
        );
        if (!record) return null;
        await stores.holds.record(
            {
                tenantId: end.tenantId,
                kind: 'deleting',
                reference: end.subscriptionId,
                note: null,
                since: now,
                recordedBy: deletion.recordedBy,
            },
            tx,
        );
        return { begun: record };
    });
}

/** Whether a suspension is open among `holds`, the reasons of one tenant. */
export function isSuspended(holds: readonly TenantAccessHold[]): boolean {
    return holds.some((hold) => hold.kind === 'suspended' && hold.liftedAt === null);
}

/**
 * Whether a suspension held at some moment between `endsAt` and `now`: its
 * span, open until it was lifted, meets the span the export was offered in
 * (`SC-PRIV-024`).
 */
export function suspendedBetween(
    holds: readonly TenantAccessHold[],
    endsAt: Date,
    now: Date,
): boolean {
    return holds.some(
        (hold) => hold.kind === 'suspended' && hold.since < now && (hold.liftedAt ?? now) > endsAt,
    );
}
