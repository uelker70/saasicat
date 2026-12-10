// The lock an add-on booking is written under: the row of the tenant's
// subscription, `SELECT … FOR NO KEY UPDATE` on the installation's transaction
// runner — the lock `enforceLimit` takes, and the one the conclusion of a
// checkout offer takes before it reads the add-ons running. Whichever of the
// two comes second waits for the first to commit, and reads what it wrote. A
// write that only refers to the row, such as a booking or a promo redemption on
// another connection, does not wait for it; what keeps a booking from slipping
// past a holder is that every booking takes the lock first.
//
// A booking is decided before the lock and written under it. The decision
// reads through the application's own ports, which take no transaction; the
// write goes on the lock's transaction, and so does everything read under the
// lock. A store that confines a request to its tenant inside a transaction
// (row-level security) refuses a read beside the transaction it runs in, so
// nothing under the lock reads anywhere else. What the decision stood on — the
// subscription and the bookings running — is read again under the lock; where
// either moved, nothing is written and the booking is decided afresh. A write
// that finds something moved once it writes — an add-on it ends that a run
// moved meanwhile — throws, rolling back with the transaction, and is not
// decided again: what moved is what the tenant was shown.
//
// What is written under the lock changes what the tenant holds, so the
// tenant's cached entitlements are dropped once it commits, never before: a
// read in between would cache what is about to change.

import { isDeepStrictEqual } from 'node:util';

import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
    BILLING_ERROR_CODES,
    type SubscriptionBundleRecord,
    type SubscriptionBundleRepository,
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
import { compareBookingIds } from './booking-id-order.js';
import { SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN } from './subscription-bundles.tokens.js';

/** A booking that would be written beside another subscription than it was decided for: nothing is written, and the page reads again. */
export const SUBSCRIPTION_CHANGED = {
    code: BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
    message: 'This subscription changed while the request was being decided. Reload it.',
};

/**
 * How often a booking is decided before it is refused as changed. Each
 * attempt that loses had a conclusion, a plan change or another booking of the
 * same tenant committed between its decision and its lock; a third in a row is
 * a tenant whose subscription does not hold still, and the page reads again.
 */
export const BOOKING_ATTEMPTS = 3;

/** What a booking was decided on: the subscription, and the bookings running at its moment. */
interface BookingStanding {
    readonly subscription: SubscriptionRecord | null;
    readonly running: readonly SubscriptionBundleRecord[];
}

/** A booking decided, and what writing it answered. */
export interface BookingWrittenUnderTheLock<D, R> {
    readonly decided: D;
    readonly written: R;
}

/** Decides a booking made at `at`, before the lock; a refusal throws. */
export type DecideABooking<D> = (at: Date) => Promise<D>;

/**
 * Writes what was decided, on the lock's transaction, beside the bookings
 * running at the booking's moment as read under the lock: what the decision
 * stood on.
 */
export type WriteABooking<D, R> = (
    decided: D,
    tx: TransactionContext,
    running: readonly SubscriptionBundleRecord[],
) => Promise<R>;

const MOVED = Symbol('moved');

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
        @Inject(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        private readonly bookings: Pick<SubscriptionBundleRepository, 'listActiveBySubscription'>,
        // Exported with the runner and the subscriptions by the entitlement
        // module, so bound wherever they are.
        @Inject(ENTITLEMENT_SERVICE_TOKEN)
        private readonly entitlements: Pick<EntitlementService, 'invalidateTenant'>,
    ) {}

    /**
     * Decides a booking of `tenantId` and writes it under the lock on its
     * subscription, while the subscription and the bookings running are still
     * as the decision read them; otherwise decides it again, and after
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
        for (let attempt = 0; attempt < BOOKING_ATTEMPTS; attempt++) {
            const at = new Date();
            const read = await this.standingOf(
                await this.subscriptions.findByTenantId(tenantId),
                at,
            );
            const decided = await decide(at);
            const written = await this.transactions.run(async (tx) => {
                const locked = await this.subscriptions.findByTenantIdLocked(tenantId, tx);
                const standing = await this.standingOf(locked, at, tx);
                if (!isDeepStrictEqual(standing, read)) return MOVED;
                return { result: await write(decided, tx, standing.running) };
            });
            if (written === MOVED) continue;
            this.entitlements.invalidateTenant(tenantId);
            return { decided, written: written.result };
        }
        throw new ConflictException(SUBSCRIPTION_CHANGED);
    }

    /** The subscription as read, beside its bookings running at `at`, in one order whichever the store reads them in. */
    private async standingOf(
        subscription: SubscriptionRecord | null,
        at: Date,
        tx?: TransactionContext,
    ): Promise<BookingStanding> {
        const running = subscription
            ? await this.bookings.listActiveBySubscription(subscription.id, at, tx)
            : [];
        return {
            subscription,
            running: [...running].sort((a, b) => compareBookingIds(a.id, b.id)),
        };
    }
}
