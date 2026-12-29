// The lock an add-on booking is written under: the row of the tenant's
// subscription, `SELECT … FOR NO KEY UPDATE` on the installation's transaction
// runner — the lock `enforceLimit` takes, the one the conclusion of a checkout
// offer takes before it reads the add-ons running, and the one a change of
// plan or plan version is written under, made on a tenant's request or by the
// runs that make a scheduled change or a retirement's move on its date. So is a
// change of the version an add-on runs on, or its end in place of one: taken by
// a tenant, now or for the end of its term, and made on its date by the runs;
// and so are a cancellation of the subscription, its end or an add-on's at
// once, the conversion of a trial, and the contract the account writes where the
// one in force misses what runs.
// Whichever comes second waits for the first to commit, and reads what it
// wrote. A write that only refers to the row, such as a booking or a promo
// redemption on another connection, does not wait for it; what keeps a booking
// from slipping past a holder is that every booking takes the lock first. What
// keeps a tenant's first contract from outliving the subscription is that the
// freeze writes that one under the lock too.
//
// A write is decided before the lock and written under it. The decision
// reads through the application's own ports, which take no transaction; the
// write goes on the lock's transaction, and so does everything read under the
// lock. A store that confines a request to its tenant inside a transaction
// (row-level security) refuses a read beside the transaction it runs in, so
// nothing under the lock reads anywhere else. What the decision stood on — the
// subscription, the bookings running and the tenant's contracts running — is
// read again under the lock; where any of them moved, nothing is written. The
// contracts belong to it because a checkout offer concluded for a subscription
// that already exists writes its contract under the lock and may leave the
// subscription row and the bookings as they were: a decision taken before it
// would otherwise be written beside an agreement it never read. A booking is
// then decided afresh (`book`); a change of plan or plan version, or an add-on
// switch, a tenant asks for is refused as changed (`writeAsDecided`), since the page priced it and
// named the add-ons it ends, and a decision taken again could charge or end
// something nobody was shown. A change a run makes on its date was shown to
// nobody at that moment, so it is decided afresh too, at that date; where it
// never holds still, the run leaves it for its next pass and refuses nobody
// (`decideUntilItHolds`). A write that finds something moved once it writes —
// an add-on it ends that a run moved meanwhile — throws, rolling back with the
// transaction, and is not decided again: what moved is what was decided on.
//
// What none of those rows says is said by whoever finds it (`StandingMoved`):
// the account holds a period charged since a cancellation was decided, or an
// add-on moved while its period was charged. It counts as any of them moved.
//
// The end of a contract when its subscription ends is written under the same
// lock, and from the subscription as it stands there rather than from a
// decision (`writeAsItStands`): the end at once, the cancellation and the
// application's own routes each write the end into the subscription row, which
// waits for the lock, so the contract ends where the subscription ends as the
// last of them wrote it.
//
// What is written under the lock changes what the tenant holds, so the
// tenant's cached entitlements are dropped once it commits, never before: a
// read in between would cache what is about to change.
//
// Nothing under the lock takes it: the inner write would wait for the row the
// outer one holds, and the outer one for the inner. The database sees only the
// inner one wait, on a connection whose holder is idle, so it reports no
// deadlock and both stand until a timeout. So taking it there throws at once
// (`heldHere`), which rolls the outer write back.

import { AsyncLocalStorage } from 'node:async_hooks';
import { isDeepStrictEqual } from 'node:util';

import { ConflictException, Inject, Injectable, Optional } from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
    type SubscriptionContractRecord,
    type SubscriptionContractRepository,
    type SubscriptionRecord,
    type SubscriptionRepository,
    type TransactionContext,
    type TransactionRunner,
} from '@saasicat/core';

import type { EntitlementService } from '../entitlement/entitlement.service.js';
import {
    ENTITLEMENT_SERVICE_TOKEN,
    SUBSCRIPTION_REPOSITORY_TOKEN,
    TRANSACTION_RUNNER_TOKEN,
} from '../entitlement/entitlement.tokens.js';
import { contractRunsFrom } from '../subscription-contract/contract-runs-from.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../subscription-contract/subscription-contract.tokens.js';
import { compareBookingIds } from './booking-id-order.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';

/** A write that would land beside another subscription than it was decided for: nothing is written, and the page reads again. */
export const SUBSCRIPTION_CHANGED = {
    code: BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
    message: 'This subscription changed while the request was being decided. Reload it.',
};

/**
 * Thrown by a decision, or by a write under the lock, that finds moved what it
 * stands on where no row the lock compares says so. Nothing of it is written,
 * and the lock goes on as where one of those rows had moved: decides again, or
 * refuses. Where no lock is asked it reaches the caller as that refusal.
 */
export class StandingMoved extends ConflictException {
    constructor() {
        super(SUBSCRIPTION_CHANGED);
    }
}

/**
 * How often a booking, or a change a run makes, is decided before it is given
 * up. Each attempt that loses had a conclusion, a plan change or another
 * booking of the same tenant committed between its decision and its lock; a
 * third in a row is a tenant whose subscription does not hold still: the page
 * reads again, or the run tries at its next pass.
 */
export const BOOKING_ATTEMPTS = 3;

/**
 * Of a contract, what makes it the one it is: which one, its status and its
 * window. A contract that ends by its date keeps all four, so the clock alone
 * moves no standing.
 */
type ContractStanding = Pick<
    SubscriptionContractRecord,
    'id' | 'status' | 'effectiveFrom' | 'effectiveUntil'
>;

/** What a write was decided on: the subscription, the bookings running and the tenant's contracts running from its moment. */
interface BookingStanding {
    readonly subscription: SubscriptionRecord | null;
    readonly running: readonly SubscriptionBundleRecord[];
    readonly contracts: readonly ContractStanding[];
}

/** A write decided, and what writing it answered. */
export interface BookingWrittenUnderTheLock<D, R> {
    readonly decided: D;
    readonly written: R;
}

/** The transaction a write goes on under the lock, and the bookings running as read there. */
export interface UnderTheBookingLock {
    readonly tx: TransactionContext;
    readonly running: readonly SubscriptionBundleRecord[];
}

/**
 * Decides a write made at `at`, before the lock; a refusal throws. A decision
 * that itself moves a booking on to a period already begun, as charging what
 * came before the change does (`recordChargesBefore`), says so to `moved`, or
 * the lock would read its own write as another's.
 */
export type DecideABooking<D> = (
    at: Date,
    moved: (booking: SubscriptionBundleRecord) => void,
) => Promise<D>;

/**
 * Writes what was decided, on the lock's transaction, beside the bookings
 * running at the write's moment as read under the lock: what the decision
 * stood on.
 */
export type WriteABooking<D, R> = (
    decided: D,
    tx: TransactionContext,
    running: readonly SubscriptionBundleRecord[],
) => Promise<R>;

const MOVED = Symbol('moved');

/**
 * Set for whatever a write under a lock calls, and for nothing beside it: the
 * decision before the lock, and another request's own write, do not see it.
 */
const heldHere = new AsyncLocalStorage<true>();

/** Refuses to take the lock from inside a write under it, which nothing would ever let go on. */
function assertNotTakenInside(): void {
    if (!heldHere.getStore()) return;
    throw new Error(
        'The lock on a subscription is taken inside itself; the inner write would wait for its ' +
            'own transaction.',
    );
}

@Injectable()
export class BookingLock {
    constructor(
        @Inject(TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner,
        @Inject(SUBSCRIPTION_REPOSITORY_TOKEN)
        private readonly subscriptions: Pick<
            SubscriptionRepository,
            'findByTenantId' | 'findByTenantIdLocked'
        >,
        // Optional: without bookings none runs, and the subscription alone
        // is what a decision stands on.
        @Optional()
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: Pick<
            SubscriptionBundleRepository,
            'listActiveBySubscription'
        > | null = null,
        // Exported with the runner and the subscriptions by the entitlement
        // module, so bound wherever they are.
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: Pick<EntitlementService, 'invalidateTenant'>,
        // Optional: an installation that keeps no contracts concludes no
        // offer into one, and the subscription and its bookings are what a
        // decision stands on.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: Pick<SubscriptionContractRepository, 'list'> | null = null,
    ) {}

    /**
     * Decides a booking of `tenantId` and writes it under the lock on its
     * subscription, while the subscription, the bookings running and the
     * contracts running are still as the decision read them; otherwise
     * decides it again, and after
     * `BOOKING_ATTEMPTS` refuses it with `SUBSCRIPTION_CHANGED`, nothing
     * written. A refusal of the decision or the write is thrown as it is, and
     * a write that throws rolls back with the transaction and is not decided
     * again. Once a write commits, the tenant's cached entitlements are
     * dropped.
     */
    async book<D, R>(
        tenantId: string,
        decide: DecideABooking<D>,
        write: WriteABooking<D, R>,
    ): Promise<BookingWrittenUnderTheLock<D, R>> {
        const written = await this.untilItHolds(tenantId, () => new Date(), decide, write);
        if (written === MOVED) throw new ConflictException(SUBSCRIPTION_CHANGED);
        return written;
    }

    /**
     * Decides a change a run makes for `tenantId` and writes it under the
     * lock on its subscription, as `book` does, with two differences. Every
     * attempt is decided at `at`, the moment the change takes effect however
     * late the run comes, so the bookings running and the contracts running
     * are read at the moment the change reads them. And where what it stood
     * on moved before each of `BOOKING_ATTEMPTS` locks, this answers null,
     * nothing written: nobody was shown the change, so nobody is told to look
     * again, and the run makes it at its next pass. A refusal of the decision
     * or the write is thrown as it is, and a write that throws rolls back with
     * the transaction and is not decided again. Once a write commits, the
     * tenant's cached entitlements are dropped.
     */
    async decideUntilItHolds<D, R>(
        tenantId: string,
        at: Date,
        decide: DecideABooking<D>,
        write: WriteABooking<D, R>,
    ): Promise<BookingWrittenUnderTheLock<D, R> | null> {
        const written = await this.untilItHolds(tenantId, () => at, decide, write);
        return written === MOVED ? null : written;
    }

    /**
     * Decides a change of `tenantId` made at `at` once, and writes it under
     * the lock on its subscription while the subscription, the bookings
     * running at `at` and the contracts running from it are still as the
     * decision read them; otherwise refuses
     * it with `SUBSCRIPTION_CHANGED`, nothing written and nothing decided
     * again. A refusal of the decision or the write is thrown as it is, and a
     * write that throws rolls back with the transaction. Once a write
     * commits, the tenant's cached entitlements are dropped.
     */
    async writeAsDecided<D, R>(
        tenantId: string,
        at: Date,
        decide: DecideABooking<D>,
        write: WriteABooking<D, R>,
    ): Promise<BookingWrittenUnderTheLock<D, R>> {
        const written = await this.attempt(tenantId, at, decide, write);
        if (written === MOVED) throw new ConflictException(SUBSCRIPTION_CHANGED);
        return written;
    }

    /**
     * Writes under the lock on the subscription of `tenantId`, from the
     * subscription as it stands there — handed to `write` as read under the
     * lock, null where the tenant has none — rather than from a decision taken
     * before: nothing is compared and nothing decided again. A write that
     * throws rolls back with the transaction. Once it commits, the tenant's
     * cached entitlements are dropped.
     */
    async writeAsItStands<R>(
        tenantId: string,
        write: (subscription: SubscriptionRecord | null, tx: TransactionContext) => Promise<R>,
    ): Promise<R> {
        assertNotTakenInside();
        const written = await this.underTheLock(async (tx) =>
            write(await this.subscriptions.findByTenantIdLocked(tenantId, tx), tx),
        );
        this.entitlements.invalidateTenant(tenantId);
        return written;
    }

    /**
     * Refuses as changed, on the transaction `tx` of a write under this lock,
     * a write that left the subscription of `tenantId` on another plan version
     * than `planVersionId`, the one it was decided beside. A version is put on
     * sale without this lock, so a store that binds what is on sale as it
     * writes may bind one nobody weighed. A subscription store that does not
     * say which version is bound leaves nothing to compare.
     */
    async assertBoundTo(
        tenantId: string,
        planVersionId: string,
        tx: TransactionContext,
    ): Promise<void> {
        const bound = (await this.subscriptions.findByTenantIdLocked(tenantId, tx))?.planVersionId;
        if (bound && bound !== planVersionId) throw new StandingMoved();
    }

    /**
     * Decisions at the moment `momentOf` names for each attempt, each written
     * under the lock where what it stood on held, until one is written, or
     * `MOVED` after `BOOKING_ATTEMPTS` that were not.
     */
    private async untilItHolds<D, R>(
        tenantId: string,
        momentOf: () => Date,
        decide: DecideABooking<D>,
        write: WriteABooking<D, R>,
    ): Promise<BookingWrittenUnderTheLock<D, R> | typeof MOVED> {
        for (let attempt = 0; attempt < BOOKING_ATTEMPTS; attempt++) {
            const written = await this.attempt(tenantId, momentOf(), decide, write);
            if (written !== MOVED) return written;
        }
        return MOVED;
    }

    /**
     * One decision at `at` and its write under the lock, or `MOVED` where
     * what it stood on moved before the lock was taken: then nothing is
     * written. The standing is read before the decision, so a move the
     * decision itself read is a move too. One it made and told is none, and
     * one the decision or the write found itself is one (`StandingMoved`).
     */
    private async attempt<D, R>(
        tenantId: string,
        at: Date,
        decide: DecideABooking<D>,
        write: WriteABooking<D, R>,
    ): Promise<BookingWrittenUnderTheLock<D, R> | typeof MOVED> {
        try {
            return await this.decideAndWrite(tenantId, at, decide, write);
        } catch (error) {
            if (error instanceof StandingMoved) return MOVED;
            throw error;
        }
    }

    /** Runs `write` on a transaction of its own, during which nothing it calls takes the lock. */
    private underTheLock<R>(write: (tx: TransactionContext) => Promise<R>): Promise<R> {
        return this.transactions.run((tx) => heldHere.run(true, () => write(tx)));
    }

    private async decideAndWrite<D, R>(
        tenantId: string,
        at: Date,
        decide: DecideABooking<D>,
        write: WriteABooking<D, R>,
    ): Promise<BookingWrittenUnderTheLock<D, R> | typeof MOVED> {
        assertNotTakenInside();
        const read = await this.standingOf(
            tenantId,
            await this.subscriptions.findByTenantId(tenantId),
            at,
        );
        const moved = new Map<string, SubscriptionBundleRecord>();
        const decided = await decide(at, (booking) => moved.set(booking.id, booking));
        const expected = {
            ...read,
            running: read.running.map((booking) => inThePeriodOf(moved.get(booking.id), booking)),
        };
        const written = await this.underTheLock(async (tx) => {
            const locked = await this.subscriptions.findByTenantIdLocked(tenantId, tx);
            const standing = await this.standingOf(tenantId, locked, at, tx);
            if (!isDeepStrictEqual(standing, expected)) return MOVED;
            return { result: await write(decided, tx, standing.running) };
        });
        if (written === MOVED) return MOVED;
        this.entitlements.invalidateTenant(tenantId);
        return { decided, written: written.result };
    }

    /**
     * The subscription of `tenantId` as read, beside its bookings running at
     * `at` and its contracts running from `at`, each in one order whichever
     * the store reads them in.
     */
    private async standingOf(
        tenantId: string,
        subscription: SubscriptionRecord | null,
        at: Date,
        tx?: TransactionContext,
    ): Promise<BookingStanding> {
        const running =
            subscription && this.bookings
                ? await this.bookings.listActiveBySubscription(subscription.id, at, tx)
                : [];
        return {
            subscription,
            running: [...running].sort((a, b) => compareBookingIds(a.id, b.id)),
            contracts: await this.contractsRunningFrom(tenantId, at, tx),
        };
    }

    /**
     * The contracts of `tenantId` in force at `at` or beginning after it, as
     * `ContractStanding`, ordered by id. The store is asked for only those
     * (`runningFrom`), so a read under the lock, which every other writer of
     * the tenant waits behind, costs what runs and not the whole history.
     * Ordered by the code-unit order the bookings are compared in, so two
     * reads compare alike whatever order the store hands them out in.
     */
    private async contractsRunningFrom(
        tenantId: string,
        at: Date,
        tx?: TransactionContext,
    ): Promise<readonly ContractStanding[]> {
        if (!this.contracts) return [];
        const listed = await this.contracts.list({ tenantId, runningFrom: at }, tx);
        // Held again here: a store of the application's own that does not
        // know `runningFrom` hands out the whole history, and the history —
        // superseded, terminated, ended by its date — moves nothing a decision
        // stands on.
        return listed
            .filter((contract) => contractRunsFrom(contract, at))
            .map(({ id, status, effectiveFrom, effectiveUntil }) => ({
                id,
                status,
                effectiveFrom,
                effectiveUntil,
            }))
            .sort((a, b) => compareBookingIds(a.id, b.id));
    }
}

/**
 * `booking` in the period `moved` stands in, where the decision moved it. Only
 * the period is taken over: what another request changed of the booking before
 * that still counts as moved.
 */
function inThePeriodOf(
    moved: SubscriptionBundleRecord | undefined,
    booking: SubscriptionBundleRecord,
): SubscriptionBundleRecord {
    if (!moved) return booking;
    const { currentPeriodStart, currentPeriodEnd, updatedAt } = moved;
    return { ...booking, currentPeriodStart, currentPeriodEnd, updatedAt };
}
