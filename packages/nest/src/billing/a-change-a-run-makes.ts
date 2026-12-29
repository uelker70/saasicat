// What the runs that make a change on its date share, whichever change it is:
// the contract it takes the place of and the time the one written late begins
// at, deciding again where what the contract was composed from moved, why a
// contract was not concluded, as the audit entry says it and tells it from the
// next failure, and what whoever has a due change made first is told of it. A
// file of its own, so that one run can make another one's change first: imported
// from each other, the two would meet a class that is not declared yet.

import { HttpException } from '@nestjs/common';

import { cancellationLandsAt, type CancellationDates } from '../entitlement/landed-cancellation.js';
import { isNoneToSucceed } from '../subscription-contract/subscription-contract.service.js';
import { addOnNamedIn } from './add-on-fits-plan.js';
import { BOOKING_ATTEMPTS } from './booking-lock.js';
import { ContractMoved, ContractNotWritten } from './contract-of-a-change.js';
import type { ContractFreezePort } from './contract-freeze.tokens.js';
import { partyRefusalByCode, partyRefusalOf, type PartyRefusal } from './party-refusal.js';

/**
 * What became of a change that was due before another one, which a tenant asks
 * for or a run makes: `none-due` where nothing had to be made, `made` where the
 * subscription no longer stands as it was read, and `not-made` where the change
 * stays due.
 */
export type DueChangeFirst = 'none-due' | 'made' | 'not-made';

/**
 * A step due on a subscription that the platform tried to make and could not,
 * though it can be made once its cause is removed: a retirement's move, or the
 * change a subscriber scheduled, which waits for a move due before it and is
 * tried in vain with it. A store that failed as it was asked what is due counts
 * as well.
 *
 * Not a step nobody tried: a change no run of the installation makes, or one the
 * application does not name as due or describes otherwise. Nor a move whose
 * cause nobody removes: whoever is refused for it would be refused for good.
 */
export interface TriedInVain {
    /**
     * What its contract refused it with, for a scheduled change with that change
     * named beside it (`scheduledChange`); null where something failed, so that
     * trying again may help.
     */
    readonly refusal: HttpException | null;
}

/**
 * What became of a retirement's move that was due before a change of plan:
 * tried in vain, `not-made` where it stays due and refuses nothing, and `unread`
 * where a store failed before it was known whether one is due still. No move is
 * waited for then, and none is known to be out of the way.
 */
export type DueMoveFirst = DueChangeFirst | TriedInVain | 'unread';

/**
 * What became of the change a subscriber scheduled, tried before something they
 * do: `stands` where their subscription is still as it was read and nothing was
 * tried in vain, `made` where it no longer is, or the change tried in vain.
 * That one says whether the subscription moved all the same: the move of a
 * retirement due before the change may have been made, and stays made.
 */
export type ChangeTriedFirst = 'stands' | 'made' | (TriedInVain & { readonly isMoved: boolean });

/** Whether the subscription no longer stands as it was read, once `tried` was. */
export function hasMoved(tried: ChangeTriedFirst): boolean {
    return typeof tried === 'object' ? tried.isMoved : tried === 'made';
}

/** Why the contract of a change was not concluded, as its audit entry says it. */
export type ContractFailure =
    | {
          readonly reason: 'contract-refused';
          readonly code: string | null;
          readonly params?: unknown;
      }
    | { readonly reason: 'contract-not-written'; readonly error: string };

/**
 * Why a change a run makes was not made on account of its contract, as its
 * audit entry says it: the contract, the party it cannot name, by what is wrong
 * with it, none in force to succeed, or a store that failed beside it.
 */
export type NotConcluded =
    | ContractFailure
    | { readonly reason: PartyRefusal; readonly missing?: unknown }
    | { readonly reason: 'no-contract' }
    | { readonly reason: 'failed'; readonly error: string };

/**
 * The time it is while something begun at `now` works, counted on from that
 * moment. Begun once, and handed on to whatever is made on the way: a second one
 * begun from the same `now` would start over there, and find no contract in
 * force where one was concluded while the work went on.
 */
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

/** The first moment after `moment` a contract's dates can name. */
export function momentAfter(moment: Date): Date {
    return new Date(moment.getTime() + 1);
}

/** `now`, or the last moment the subscription still ran where it has ended by then. */
export function lastMomentRunning(cancellation: CancellationDates, now: Date): Date {
    const endsAt = cancellationLandsAt(cancellation);
    return endsAt && endsAt <= now ? momentBefore(endsAt) : now;
}

/**
 * Whether a contract is in force for a change a run makes to succeed: now, or
 * at the last moment the subscription still ran where it has ended by `now`.
 * That one ended with the subscription and was agreed until then, so a change
 * due before that end is still owed under it. A subscription ended at once
 * leaves none: its contract is over, whenever it is asked for.
 */
export function hasContractToSucceed(
    contractFreeze: Pick<ContractFreezePort, 'hasContractInForce'>,
    tenantId: string,
    cancellation: CancellationDates,
    now: Date,
): Promise<boolean> {
    return contractFreeze.hasContractInForce(tenantId, lastMomentRunning(cancellation, now));
}

/**
 * Has the contract an activation still owes written before a run makes something
 * of `tenantId` in place of a contract (`SC-CHG-057`): found missing, the step
 * would be refused for having none to succeed, or conclude one itself from its
 * own date on. Throws as a contract does that a run cannot conclude
 * (`whyNotConcluded`), and the step then stays due.
 */
export async function writeTheContractDueFirst(
    contractFreeze: Pick<ContractFreezePort, 'writeContractDue'> | null,
    tenantId: string,
): Promise<void> {
    try {
        await contractFreeze?.writeContractDue(tenantId);
    } catch (error) {
        throw error instanceof HttpException ? error : new ContractNotWritten(error);
    }
}

/**
 * `sub` as something its tenant does leaves it, which ends it at `endsAt`, by
 * now: what is made before that succeeds the contract in force at that end. Not
 * where that contract was replaced since, as by the cancellation of an add-on
 * between the end and now: nothing succeeds it any more, and what is made takes
 * the place of the one in force now.
 */
export async function asItsEndLeavesIt<S extends CancellationDates>(
    contractFreeze: Pick<ContractFreezePort, 'hasContractInForce'> | null,
    tenantId: string,
    sub: S,
    { clock, endsAt }: { readonly clock: () => Date; readonly endsAt: Date | null },
): Promise<S> {
    if (!endsAt || !contractFreeze) return sub;
    const ended = endedAt(sub, endsAt);
    const isInForce = await hasContractToSucceed(contractFreeze, tenantId, ended, clock());
    return isInForce ? ended : sub;
}

/** `sub`, ended at `endsAt`. */
export function endedAt<S extends CancellationDates>(sub: S, endsAt: Date): S {
    return { ...sub, canceledAt: endsAt, canceledEffectiveAt: endsAt };
}

/**
 * When the contract of a change begins that a run makes at `now`, after its
 * date: at `from`, unless the contract whose place it takes began then or
 * since. Nothing can end a contract at the moment it began or before it, so it
 * then begins as the run makes the change, a millisecond later where that
 * contract began in this very one.
 *
 * Where the subscription has ended by `now`, that is a millisecond after the
 * contract in force at the end began, and not a moment counted back from the
 * end. A change and a retirement's move can both be made after the end, in
 * either order, each in place of the contract the one before wrote: however many
 * there are, each begins after the last and leaves the next one room.
 *
 * One that begins later than its change says from when it prices
 * (`contractsAsPriced`). Neither charges a period again: from the date of a
 * change of plan the account waits with all of them, and what is charged before
 * stands as it was charged, though this contract names another price from its
 * first day (`SC-PRIC-153`).
 */
export async function lateContractBeginsAt(
    contractFreeze: Pick<ContractFreezePort, 'contractInForceSince'> | null,
    tenantId: string,
    cancellation: CancellationDates,
    { from, now }: { readonly from: Date; readonly now: Date },
): Promise<Date> {
    const latest = lastMomentRunning(cancellation, now);
    const since = (await contractFreeze?.contractInForceSince(tenantId, latest)) ?? null;
    if (!since || since < from) return from;
    const next = momentAfter(since);
    const hasEnded = latest < now;
    return hasEnded || next > now ? next : now;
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

/**
 * Why the contract of a change a run makes was not concluded: with none in
 * force to succeed, the party it cannot name, its own refusal, or a store that
 * failed. So it is in a trial, which ends in none and asks for the party alone.
 * Whatever failed beside the contract fails the change.
 */
export function whyNotConcluded(error: unknown): NotConcluded {
    if (isNoneToSucceed(error)) return { reason: 'no-contract' };
    if (!(error instanceof HttpException || error instanceof ContractNotWritten)) {
        return { reason: 'failed', error: String(error) };
    }
    const failure = failureOfTheContract(error);
    if (failure.reason === 'contract-refused' && partyRefusalByCode(failure.code ?? '')) {
        const { reason, extra } = partyRefusalOf(error);
        return { ...extra, reason };
    }
    return failure;
}

/**
 * What tells one failure of a change from another where each is recorded once:
 * the reason, by the code a contract refused with and the add-on it refused it
 * for. So a change refused anew for another reason, or for the next add-on once
 * the first is put right, is recorded anew.
 */
export function failureToldApart({
    reason,
    code = null,
    params = null,
}: {
    readonly reason: string;
    readonly code?: string | null;
    readonly params?: unknown;
}): readonly [reason: string, code: string | null, addOn: string | null] {
    return [reason, code, addOnNamedIn(params)];
}
