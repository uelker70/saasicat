// Where the platform keeps the record of each reduction of a subscriber to
// what its documents need (`subscriber-shrink.types.ts`), with the subscriber.

import type {
    GatewayCustomerToForget,
    SubscriberShrinkClose,
    SubscriberShrinkFailure,
    SubscriberShrinkRecord,
} from '../subscriber-shrink.types.js';
import type { TransactionContext } from './core-ports.types.js';

/**
 * Why a reduction did not begin: the subscriber has a tenant linked, which
 * needs its details, or a reduction of it is under way already.
 */
export type SubscriberShrinkNotBegun = 'tenant-linked' | 'under-way';

/**
 * The record of each reduction of a subscriber. A reduction calls the gateway
 * between its beginning and its close, so it may outlast one run and meet
 * another: every write that may race is one the store lets a single caller
 * through.
 */
export interface SubscriberShrinkRepository {
    /**
     * The subscribers a reduction may have something to do for, by id, a page
     * at a time after `after`: no tenant linked, not joined into another, and
     * holding something to forget — a contact field but the country, a payment
     * method, a setup of one, or a notice delivered to one of its tenants
     * whose recipients are kept. Whether a claim keeps one of them is not
     * asked here.
     */
    listCandidates(page: { limit: number; after?: string }): Promise<string[]>;
    /**
     * The subscribers whose reduction began and has not closed, by id, a page
     * at a time after `after`, whatever became of them since: a tenant linked
     * meanwhile takes a subscriber out of the candidates, and its reduction
     * still has to be closed.
     */
    listUnderWay(page: { limit: number; after?: string }): Promise<string[]>;
    /**
     * Whether the subscriber holds something a reduction forgets, tenant
     * linked or not: what makes one without a tenant a candidate, asked of
     * one subscriber.
     */
    holdsSomethingToForget(subscriberId: string, tx?: TransactionContext): Promise<boolean>;
    /**
     * The gateway customers of the subscriber's payment methods and setups,
     * each once per account with its payment method references, none of them
     * forgotten: what `begin` is handed, read on the same transaction.
     */
    gatewayCustomersOf(
        subscriberId: string,
        tx?: TransactionContext,
    ): Promise<GatewayCustomerToForget[]>;
    /**
     * Begins a reduction of the subscriber on `tx`, under the subscriber's
     * lock: it names the gateway customers to forget, none of them forgotten
     * yet. Nothing is written where a tenant is linked to the subscriber or a
     * reduction of it is open; the answer says which.
     */
    begin(
        subscriberId: string,
        customers: readonly GatewayCustomerToForget[],
        at: Date,
        tx: TransactionContext,
    ): Promise<SubscriberShrinkRecord | SubscriberShrinkNotBegun>;
    /**
     * Takes an open reduction on for one run: of two runs, one. Returns the
     * record as the claim found it, or `null` where another run holds it —
     * its claim younger than `staleBefore` —, it is closed, or there is none.
     */
    claim(id: string, at: Date, staleBefore: Date): Promise<SubscriberShrinkRecord | null>;
    /** Lets go of the claim taken at `claimedAt`; a claim another run took since stays. */
    release(id: string, claimedAt: Date): Promise<void>;
    /**
     * Records that the gateway confirmed the customer gone. The first moment
     * stands; a customer the reduction does not name changes nothing.
     */
    markCustomerForgotten(
        id: string,
        gatewayAccount: string,
        customerRef: string,
        at: Date,
    ): Promise<void>;
    /** Records the failure a run met, as a code, and counts the attempt. */
    recordFailure(id: string, failure: SubscriberShrinkFailure): Promise<void>;
    /**
     * Closes an open reduction on `tx`, under the subscriber's lock, and
     * returns it as it closed; `null` where it is closed already or there is
     * none.
     *
     * Reduced: the contact fields but the country are emptied, and the
     * payment methods and setups at the customers the gateway confirmed gone
     * are deleted — a row at another customer stays, and the subscriber is a
     * candidate again for it. Nothing is forgotten where a tenant is linked by
     * now: the answer is `'tenant-linked'`, and the reduction stays open for
     * the caller to abandon.
     *
     * Abandoned: the contact stays; only the rows at the customers confirmed
     * gone are deleted, since nothing can be collected with them any more.
     *
     * Either way the record then names no gateway reference, and says in
     * numbers what was forgotten.
     */
    close(
        id: string,
        close: SubscriberShrinkClose,
        at: Date,
        tx: TransactionContext,
    ): Promise<SubscriberShrinkRecord | 'tenant-linked' | null>;
    /** The subscriber's reduction under way, or `null`. */
    findOpen(subscriberId: string, tx?: TransactionContext): Promise<SubscriberShrinkRecord | null>;
    /** Every reduction of the subscriber, the latest begun first. */
    listFor(subscriberId: string): Promise<SubscriberShrinkRecord[]>;
}
