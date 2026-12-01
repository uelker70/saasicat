// Where the platform keeps the record of each reduction of a subscriber to
// what its documents need (`subscriber-shrink.types.ts`), with the subscriber.

import type {
    GatewayCustomerToForget,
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
    /** The subscriber's reduction under way, or `null`. */
    findOpen(subscriberId: string, tx?: TransactionContext): Promise<SubscriberShrinkRecord | null>;
    /** Every reduction of the subscriber, the latest begun first. */
    listFor(subscriberId: string): Promise<SubscriberShrinkRecord[]>;
}
