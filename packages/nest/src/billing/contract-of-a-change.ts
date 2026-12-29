// The contract a change of plan or version ends in, written with the change —
// the early switch to a retired version's replacement is one, and so is a
// newer version of an add-on, or its early switch, a tenant takes.
//
// A change and its contract are one (`SC-CHG-048`). Left standing without its
// contract, the subscription would name the new plan while the contract in
// force — what the entitlements read first and the account charges from —
// still names the old one: the tenant would pay for what they left, or get
// what they did not pay for. So the contract is composed with the decision,
// before the lock on the subscription, through ports that take no transaction;
// and written under the lock on the transaction the change and the ends of its
// add-ons are written on (`BookingLock`). Where any of them fails, all of them
// roll back, and there is nothing to undo.

import {
    ConflictException,
    HttpException,
    ServiceUnavailableException,
    type Logger,
} from '@nestjs/common';
import type {
    BillingErrorCode,
    CreateSubscriptionContractData,
    TransactionContext,
} from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';
import type { SuccessorAgreement } from '../subscription-contract/contract-agreement.js';
import type { IntendedContract } from '../subscription-contract/subscription-contract.service.js';
import {
    SUBSCRIPTION_CHANGED,
    type BookingLock,
    type BookingWrittenUnderTheLock,
    type DecideABooking,
    type WriteABooking,
} from './booking-lock.js';
import { isRecord } from './charges/charge-entries.js';
import { pricedFromMark } from './charges/contracts-as-priced.js';
import type {
    ChangeOfAContract,
    ContractFreezePort,
    ContractOfAChange,
} from './contract-freeze.tokens.js';

/**
 * Thrown under the lock where what the contract was composed from moved since
 * (`ContractFreezePort.writeOfAChange`), so the change rolls back with it. A
 * tenant is told to look again; a run decides its change again.
 */
export class ContractMoved extends ConflictException {
    constructor() {
        super(SUBSCRIPTION_CHANGED);
    }
}

/**
 * Thrown where the contract of a change could not be composed or written for
 * no reason of its own: a store failed, no version it could name is to be
 * read, or the change left the subscription on another version. `error` is for
 * the log and the audit; what a tenant is answered with is the way's to say
 * (`writeWithItsContract`).
 */
export class ContractNotWritten extends Error {
    constructor(readonly error: unknown) {
        super(String(error));
    }
}

/**
 * Thrown where the contract a change would end in is refused as it is
 * composed, with that refusal. It is final only under the lock, once what the
 * change was decided from is seen to stand: an add-on booked between reading
 * the add-ons a change ends and composing its contract is refused as one the
 * plan already covers, though a change decided afresh would end it.
 */
export class RefusedByItsContract extends Error {
    constructor(readonly refusal: HttpException) {
        super(refusal.message);
    }
}

/**
 * What `ask` answers about the contract of a change: its party, whether one is
 * in force or begins later, or that it was written. A refusal is thrown as it
 * is; anything else that fails there, whatever threw it, as
 * `ContractNotWritten`.
 */
export async function askedOfItsContract<T>(ask: () => Promise<T>): Promise<T> {
    try {
        return await ask();
    } catch (error) {
        const isSaidAlready =
            error instanceof HttpException ||
            error instanceof RefusedByItsContract ||
            error instanceof ContractNotWritten;
        throw isSaidAlready ? error : new ContractNotWritten(error);
    }
}

/**
 * The contract `change` of `tenantId` concludes as `intended`, composed before
 * anything is written, or null where the change ends in none: without a freeze
 * port, and in a trial (`intended` null), whose contract is written when it
 * converts and whose subscriber alone is asked here. Throws
 * `RefusedByItsContract` where the contract has a reason of its own, the
 * subscriber's own refusal in a trial, and `ContractNotWritten` where it could
 * not be composed or the subscriber not be asked.
 */
export async function composeTheContract(
    contractFreeze: ContractFreezePort | null,
    tenantId: string,
    change: ChangeOfAContract,
    intended: IntendedContract | null,
): Promise<ContractOfAChange | null> {
    if (!contractFreeze) return null;
    if (!intended) {
        await askedOfItsContract(() => contractFreeze.assertPartyFor(tenantId, null));
        return null;
    }
    try {
        const boundAt = await pricesFrom(contractFreeze, tenantId, change, intended);
        const composed = await contractFreeze.composeForAChange(
            tenantId,
            { ...change, boundAt },
            intended,
        );
        if (composed) return { ...composed, next: pricedFromItsDate(composed.next, boundAt) };
    } catch (error) {
        if (error instanceof HttpException) throw new RefusedByItsContract(error);
        throw new ContractNotWritten(error);
    }
    const named = change.planVersionId ?? 'none named';
    throw new ContractNotWritten(
        new Error(
            `No version of plan '${change.plan}' (${named}) can be read that the change would ` +
                'bind, so no contract can name it.',
        ),
    );
}

/**
 * From when the contract of `change` prices: from the moment the change is
 * bound, however late the contract begins. One made only in place of a contract
 * in force was agreed to by nobody, so it prices no time before the tenant was
 * under one again. Decided here, for every way alike, and before the contract
 * is composed: it then names the add-ons and counts the discounts of that time,
 * and states to the subscriber the day the account charges from.
 */
async function pricesFrom(
    contractFreeze: Pick<ContractFreezePort, 'underContractFrom'>,
    tenantId: string,
    { boundAt, onlyAsSuccessor }: ChangeOfAContract,
    { effectiveFrom }: IntendedContract,
): Promise<Date> {
    if (!onlyAsSuccessor || boundAt >= effectiveFrom) return boundAt;
    return (
        (await contractFreeze.underContractFrom(tenantId, boundAt, effectiveFrom)) ?? effectiveFrom
    );
}

/**
 * The contract `next` of a change that takes effect at `at`. One that begins
 * later says on its plan line that it prices from there (`contractsAsPriced`).
 * Said here, for every freeze port alike: one that left it out would charge the
 * days in between at the price the change replaced, and nothing would say so.
 */
function pricedFromItsDate(
    next: CreateSubscriptionContractData,
    at: Date,
): CreateSubscriptionContractData {
    const mark = pricedFromMark(at, next.effectiveFrom);
    if (!mark) return next;
    return {
        ...next,
        lineItems: next.lineItems.map((line) => {
            if (line.kind !== 'plan') return line;
            const noted = isRecord(line.metadata) ? line.metadata : null;
            return { ...line, metadata: { ...noted, ...mark } };
        }),
    };
}

/**
 * Writes `contract` on `tx`, the transaction its change is written on, or
 * nothing where the change ends in none, agreed as
 * `ContractFreezePort.writeOfAChange` says. Throws where it is not written, which
 * rolls the change back: `ContractMoved`, the contract's own refusal, or
 * `ContractNotWritten`.
 */
export async function writeTheContract(
    contractFreeze: ContractFreezePort | null,
    contract: ContractOfAChange | null,
    tx: TransactionContext,
    agreed?: SuccessorAgreement,
): Promise<void> {
    if (!contractFreeze || !contract) return;
    const written = await askedOfItsContract(() =>
        contractFreeze.writeOfAChange(contract, tx, agreed),
    );
    if (!written) throw new ContractMoved();
}

/** The way a tenant asks for a change through: what it is written under, and how it says that a store failed. */
export interface WayOfAChange {
    readonly lock: BookingLock;
    readonly logger: Pick<Logger, 'error'>;
    /** The change as the log names it, such as `a plan change`. */
    readonly what: string;
    readonly notWritten: BillingErrorCode;
}

/**
 * Decides a change a tenant asks for and writes it with its contract under the
 * lock (`BookingLock.writeAsDecided`). A contract that refuses the change is
 * answered under the lock too, before anything is written. Where a store fails
 * once it is decided — writing the change, an end, the contract, or committing
 * them — nothing of it stands, and the tenant is answered `503` with
 * `notWritten`, the code of the way asked for, also where the change ends in no
 * contract: one scheduled, or made in a trial. So they are where the contract
 * could not be composed. What the store threw goes to the log, named by `what`.
 */
export async function writeWithItsContract<
    D extends { readonly contract: ContractOfAChange | null },
    R,
>(
    { lock, logger, what, notWritten }: WayOfAChange,
    tenantId: string,
    at: Date,
    decide: DecideABooking<D>,
    write: WriteABooking<D, R>,
): Promise<BookingWrittenUnderTheLock<D, R>> {
    let isDecided = false;
    try {
        const { written } = await lock.writeAsDecided(
            tenantId,
            at,
            async (moment, moved): Promise<D | RefusedByItsContract> => {
                try {
                    const decided = await decide(moment, moved);
                    isDecided = true;
                    return decided;
                } catch (error) {
                    if (error instanceof RefusedByItsContract) return error;
                    throw error;
                }
            },
            async (decided, tx, running) => {
                if (decided instanceof RefusedByItsContract) throw decided.refusal;
                return { decided, written: await write(decided, tx, running) };
            },
        );
        return written;
    } catch (error) {
        if (error instanceof HttpException) throw error;
        const isOfTheContract = error instanceof ContractNotWritten;
        if (!isDecided && !isOfTheContract) throw error;
        const thrown = isOfTheContract ? error.error : error;
        logger.error(`Nothing of ${what} of tenant ${tenantId} was written: ${String(thrown)}`);
        throw new ServiceUnavailableException(codedError(notWritten, {}));
    }
}
