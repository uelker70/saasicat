// What the runs that make a change on its date share, whichever change it is:
// the contract it takes the place of and the time the one written late begins
// at, deciding again where what the contract was composed from moved, why a
// contract was not concluded, as the audit entry says it, and what whoever has a
// due change made first is told of it. A file of its own, so that one run can
// make another one's change first: imported from each other, the two would meet
// a class that is not declared yet.

import { HttpException } from '@nestjs/common';

import { cancellationLandsAt, type CancellationDates } from '../entitlement/landed-cancellation.js';
import { BOOKING_ATTEMPTS } from './booking-lock.js';
import { ContractMoved, ContractNotWritten } from './contract-of-a-change.js';
import type { ContractFreezePort } from './contract-freeze.tokens.js';

/**
 * What became of a change that was due before another one, which a tenant asks
 * for or a run makes: `none-due` where nothing had to be made, `made` where the
 * subscription no longer stands as it was read, and `not-made` where the change
 * stays due.
 */
export type DueChangeFirst = 'none-due' | 'made' | 'not-made';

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

type ContractsInForce = Pick<ContractFreezePort, 'hasContractInForce'>;

/**
 * Whether a contract is in force for a change a run makes to succeed: now, or
 * at the last moment the subscription still ran where it has ended by `now`.
 * That one ended with the subscription and was agreed until then, so a change
 * due before that end is still owed under it. A subscription ended at once
 * leaves none: its contract is over, whenever it is asked for.
 */
export function hasContractToSucceed(
    contractFreeze: ContractsInForce,
    tenantId: string,
    cancellation: CancellationDates,
    now: Date,
): Promise<boolean> {
    return contractFreeze.hasContractInForce(tenantId, lastMomentRunning(cancellation, now));
}

/**
 * When the contract of a change begins that a run makes after its date and that
 * keeps the subscription's period: at `now`, or just before the end where the
 * subscription has ended by then, so it ends with it. Never at the date itself:
 * what was agreed and charged since then stands. A contract cannot be ended at
 * the moment it began, so where one began in that very millisecond, a
 * millisecond later.
 *
 * Just before the end is the moment before the last one it ran: a change the
 * subscriber scheduled for after the date is made next, and its contract needs
 * a moment of its own between this one's beginning and the end.
 */
export async function lateContractBeginsAt(
    contractFreeze: ContractsInForce | null,
    tenantId: string,
    cancellation: CancellationDates,
    now: Date,
): Promise<Date> {
    const latest = lastMomentRunning(cancellation, now);
    const moment = latest < now ? momentBefore(latest) : now;
    if (!contractFreeze) return moment;
    const beganAtIt =
        (await contractFreeze.hasContractInForce(tenantId, moment)) &&
        !(await contractFreeze.hasContractInForce(tenantId, momentBefore(moment)));
    return beganAtIt ? new Date(moment.getTime() + 1) : moment;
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
