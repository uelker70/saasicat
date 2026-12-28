// What the runs that make a change on its date share, whichever change it is:
// the time a contract written late begins at, deciding again where what the
// contract was composed from moved, and why a contract was not concluded, as
// the audit entry says it. A file of its own, so that one run can make another
// one's change first: imported from each other, the two would meet a class
// that is not declared yet.

import { HttpException } from '@nestjs/common';

import { cancellationLandsAt, type CancellationDates } from '../entitlement/landed-cancellation.js';
import { BOOKING_ATTEMPTS } from './booking-lock.js';
import { ContractMoved, ContractNotWritten } from './contract-of-a-change.js';

/** Why the contract of a change was not concluded, as its audit entry says it. */
export type ContractFailure =
    | {
          readonly reason: 'contract-refused';
          readonly code: string | null;
          readonly params?: unknown;
      }
    | { readonly reason: 'contract-not-written'; readonly error: string };

/** The time it is while something begun at `now` works, counted on from that moment. */
export function countingOnFrom(now: Date): () => Date {
    const began = Date.now();
    return () => new Date(now.getTime() + Math.max(0, Date.now() - began));
}

/**
 * The last moment before `moment` a contract's dates can name: they are
 * stored to the millisecond, and a JavaScript date holds no finer time.
 */
export function momentBefore(moment: Date): Date {
    return new Date(moment.getTime() - 1);
}

/** `now`, or the last moment the subscription still ran where it has ended by then. */
export function lastMomentRunning(cancellation: CancellationDates, now: Date): Date {
    const endsAt = cancellationLandsAt(cancellation);
    return endsAt && endsAt <= now ? momentBefore(endsAt) : now;
}

/**
 * What `make` answers, asked again where what the contract was composed from
 * moved under the lock (`ContractMoved`), which the lock does not compare: null
 * where it moved at each of `BOOKING_ATTEMPTS`, as where `make` answers null
 * itself.
 */
export async function untilItsContractHolds<T>(make: () => Promise<T | null>): Promise<T | null> {
    for (let attempt = 0; attempt < BOOKING_ATTEMPTS; attempt++) {
        try {
            return await make();
        } catch (error) {
            if (!(error instanceof ContractMoved)) throw error;
        }
    }
    return null;
}

/** Why a contract was not concluded: what it refused with, or what a store threw. */
export function failureOfTheContract(error: unknown): ContractFailure {
    return error instanceof ContractNotWritten
        ? { reason: 'contract-not-written', error: String(error.error) }
        : refusalOf(error);
}

/** The stable code a contract refused with, and its values, where it gave them. */
function refusalOf(error: unknown): ContractFailure {
    const response: unknown = error instanceof HttpException ? error.getResponse() : null;
    if (typeof response !== 'object' || response === null) {
        return { reason: 'contract-refused', code: null };
    }
    const code = 'code' in response && typeof response.code === 'string' ? response.code : null;
    return 'params' in response && response.params !== undefined
        ? { reason: 'contract-refused', code, params: response.params }
        : { reason: 'contract-refused', code };
}
