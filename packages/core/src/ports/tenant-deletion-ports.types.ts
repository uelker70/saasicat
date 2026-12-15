// The ports behind the deletion of a tenant (`SC-PRIV-022`): the application's
// erasers, one per store, and its report of what the tenant keeps itself — and
// where the platform keeps the record of each deletion, with the subscriber.

import type {
    CommercialRecordCounts,
    NewTenantDeletionRecord,
    TenantCount,
    TenantDeletionFailure,
    TenantDeletionLossAccepted,
    TenantDeletionRecord,
    TenantDeletionRecordHalt,
    TenantKeepLine,
} from '../tenant-deletion.types.js';
import type { TransactionContext } from './core-ports.types.js';

/**
 * Erases one of the application's stores for one tenant: its database, its
 * files, a search index. The platform calls the erasers in the order the
 * application lists them, every one's `count` before the first `erase`, and
 * only with an identifier `tenantIdProblem` accepts; begin each method with
 * `assertOneTenant(tenantId)` all the same (`SC-PRIV-016`), since the platform
 * cannot hold the application's code to it.
 *
 * The platform calls the erasers inside `RlsBypassPort`, as it does its other
 * work across tenants: under row-level security that honours the bypass, a
 * store's statements reach every tenant's rows, and the identifier in their
 * condition is all that bounds them.
 *
 * `erase` may be called again for a store that erased already — a call whose
 * answer was lost, or a run that stopped and was repeated — so what is already
 * gone is done: resolve (`SC-PRIV-018`). A store too large to erase in one
 * call's time makes progress on each call, in batches for instance, and the
 * next run calls again.
 */
export interface TenantEraser {
    /**
     * The store's name, stable across releases: the record keeps its counts
     * under it. A stable key (`isTenantDeletionKey`), unique in the list.
     */
    readonly name: string;
    /** What the store holds for `tenantId` now, by category; called once, before any store erases. */
    count(tenantId: string): Promise<readonly TenantCount[]>;
    /** Erases everything the store holds for `tenantId`. What is already gone is done: resolve. */
    erase(tenantId: string): Promise<void>;
}

/**
 * Reports what a tenant has to keep for obligations of its own, such as
 * receipts under a retention period (`SC-PRIV-022`): one line per category,
 * with a count and the category's words. The platform shows the lines in the
 * banner of the read-only period, hands them to every reminder and keeps them
 * in the deletion record; they do not stop the deletion. A tenant with nothing
 * to keep is answered with no lines.
 */
export interface TenantKeepReportPort {
    keep(tenantId: string): Promise<readonly TenantKeepLine[]>;
}

/**
 * Keeps the record of each tenant's deletion with its subscriber
 * (`SC-PRIV-029`): one per tenant, with a part per store.
 *
 * A deletion may take longer than a run, and several instances may run at
 * once, so a run claims a record before it works on it, renews the claim
 * before each store, and lets go of it when it stops; a claim older than its
 * lease is taken over. Each write is conditional on what the caller read, and
 * a part already recorded is not recorded again. An adapter translates; it
 * does not decide.
 */
export interface TenantDeletionRecordPort {
    /**
     * Writes `record` with its stores, unclaimed, where the tenant has none —
     * in the caller's transaction where one is given — and returns it as
     * stored. Returns null where the tenant has one already: of two
     * concurrent calls exactly one writes.
     */
    begin(
        record: NewTenantDeletionRecord,
        tx?: TransactionContext,
    ): Promise<TenantDeletionRecord | null>;
    /** The records of those of `tenantIds` that have one, in one read. */
    findForTenants(tenantIds: readonly string[]): Promise<TenantDeletionRecord[]>;
    /** Every record of `subscriberId`, the most recently begun first. */
    findForSubscriber(subscriberId: string): Promise<TenantDeletionRecord[]>;
    /**
     * Claims the open record `id` for this run at `now`, where no halt is kept
     * on it and no run holds it or the run that does took it on before
     * `staleBefore`. Returns it as claimed, or null where it is closed or
     * halted or another run holds a fresh claim — of two concurrent calls
     * exactly one claims it. A run that read the record before it was halted
     * is refused here, so none works on it until `resume` (`SC-PRIV-031`).
     */
    claim(id: string, now: Date, staleBefore: Date): Promise<TenantDeletionRecord | null>;
    /**
     * Moves the claim taken at `claimedAt` to `now`. Returns false where the
     * record is no longer held by it: the claim went stale and another run
     * took it on.
     */
    renew(id: string, claimedAt: Date, now: Date): Promise<boolean>;
    /** Lets go of the claim taken at `claimedAt`; does nothing where another holds the record. */
    release(id: string, claimedAt: Date): Promise<void>;
    /**
     * Records what `store` counted at `at`, where it has not counted yet. The
     * first counts stand: a store counted again after it erased would count
     * nothing (`SC-PRIV-018`).
     */
    recordCounts(
        id: string,
        store: string,
        counts: readonly TenantCount[],
        at: Date,
    ): Promise<void>;
    /** Records that `store` confirmed at `at`, where it has not confirmed yet. */
    recordErased(id: string, store: string, at: Date): Promise<void>;
    /**
     * Records the commercial record counted `before` the first store, or
     * `after` the last — or after the store that took part of it along.
     */
    recordCommercial(
        id: string,
        which: 'before' | 'after',
        counts: CommercialRecordCounts,
    ): Promise<void>;
    /**
     * Records `failure` as the last one, counts one attempt more, and keeps
     * `halt` where one is given. Null leaves the record as it is: the next run
     * goes on where nothing halts it, and a halt kept already is `resume`'s
     * alone to take away.
     */
    recordFailure(
        id: string,
        failure: TenantDeletionFailure,
        halt: TenantDeletionRecordHalt | null,
    ): Promise<void>;
    /**
     * Takes the halt of the open record `id` away at `at` and keeps that the
     * operator resumed it, after the resumptions already there, so that the
     * next run goes on (`SC-PRIV-031`). `accepted` is the loss the operator
     * accepts with it, or null where the commercial record is whole again; a
     * loss accepted earlier stays, and the record is still counted against it.
     * Both are written in one transaction, the caller's where one is given.
     *
     * `haltedAt` names the halt the operator was shown, by the moment of its
     * last failure (`lastFailure.at`), and only that halt is taken away: a
     * deletion resumed and halted again since carries a later failure. The
     * halt itself names no more, since `recordFailure` keeps every halt with
     * its failure in one write.
     *
     * With the halt go the failure that led to it and the claim of the run
     * that halted it, which does nothing more to the record. The attempts stay
     * counted: they bound nothing, and say how often a run failed at it.
     *
     * Returns false, and changes nothing, where the record is not halted, its
     * last failure is not the one at `haltedAt`, it is closed, or it is not
     * there — of two concurrent calls exactly one resumes it.
     */
    resume(
        id: string,
        haltedAt: Date,
        at: Date,
        accepted: TenantDeletionLossAccepted | null,
        tx?: TransactionContext,
    ): Promise<boolean>;
    /**
     * Closes the open record `id` at `at`, in the caller's transaction where
     * one is given. Returns false where it was closed already.
     */
    close(id: string, at: Date, tx?: TransactionContext): Promise<boolean>;
    /**
     * Counts the commercial record of `subscriberId`: the subscriber itself,
     * its contracts, charges, invoices, payments and credits. A model the
     * schema does not adopt counts 0, before as after.
     */
    countCommercialRecord(subscriberId: string): Promise<CommercialRecordCounts>;
}
