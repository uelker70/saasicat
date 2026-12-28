// The contract a change of plan or version ends in, written with the change.
//
// A change and its contract are one (`SC-CHG-036`). Left standing without its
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
import {
    BILLING_ERROR_CODES,
    type ContractAgreement,
    type CreateSubscriptionContractData,
    type TransactionContext,
} from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';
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
 * The refusal of a change whose contract could not be composed or written for
 * no reason of its own: a store failed, no version it could name is to be
 * read, or the change left the subscription on another version. `error` is for
 * the log; the answer carries none of it.
 */
export class ContractNotWritten extends ServiceUnavailableException {
    constructor(readonly error: unknown) {
        super(codedError(BILLING_ERROR_CODES.PLAN_CHANGE_CONTRACT_NOT_WRITTEN, {}));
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
 * The contract `change` of `tenantId` concludes as `intended`, composed before
 * anything is written, or null where the change ends in none: without a freeze
 * port, and in a trial (`intended` null), whose contract is written when it
 * converts. Throws `RefusedByItsContract` where the contract has a reason of
 * its own, and `ContractNotWritten` where it could not be composed.
 */
export async function composeTheContract(
    contractFreeze: ContractFreezePort | null,
    tenantId: string,
    change: ChangeOfAContract,
    intended: IntendedContract | null,
): Promise<ContractOfAChange | null> {
    if (!contractFreeze) return null;
    if (!intended) {
        await contractFreeze.assertPartyFor(tenantId, null);
        return null;
    }
    let composed: ContractOfAChange | null;
    try {
        composed = await contractFreeze.composeForAChange(tenantId, change, intended);
    } catch (error) {
        if (error instanceof HttpException) throw new RefusedByItsContract(error);
        throw new ContractNotWritten(error);
    }
    if (composed) return { ...composed, next: pricedFromItsDate(composed.next, change.boundAt) };
    const named = change.planVersionId ?? 'none named';
    throw new ContractNotWritten(
        new Error(
            `No version of plan '${change.plan}' (${named}) can be read that the change would ` +
                'bind, so no contract can name it.',
        ),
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
 * nothing where the change ends in none. Throws where it is not written, which
 * rolls the change back: `ContractMoved`, the contract's own refusal, or
 * `ContractNotWritten`.
 */
export async function writeTheContract(
    contractFreeze: ContractFreezePort | null,
    contract: ContractOfAChange | null,
    tx: TransactionContext,
    agreed?: ContractAgreement,
): Promise<void> {
    if (!contractFreeze || !contract) return;
    let written: boolean;
    try {
        written = await contractFreeze.writeOfAChange(contract, tx, agreed);
    } catch (error) {
        throw asRefusal(error);
    }
    if (!written) throw new ContractMoved();
}

/**
 * Decides a change a tenant asks for and writes it with its contract under the
 * lock (`BookingLock.writeAsDecided`). A contract that refuses the change is
 * answered under the lock too, before anything is written. Where a store fails
 * once it is decided — writing the change, an end, the contract, or committing
 * them — nothing of it stands, and the tenant is answered with
 * `PLAN_CHANGE_CONTRACT_NOT_WRITTEN`; what the store threw goes to the log,
 * named by `what`. A change that ends in no contract throws what the store
 * threw.
 */
export async function writeWithItsContract<
    D extends { readonly contract: ContractOfAChange | null },
    R,
>(
    { lock, logger, what }: { lock: BookingLock; logger: Pick<Logger, 'error'>; what: string },
    tenantId: string,
    at: Date,
    decide: DecideABooking<D>,
    write: WriteABooking<D, R>,
): Promise<BookingWrittenUnderTheLock<D, R>> {
    let endsInAContract = false;
    try {
        const { written } = await lock.writeAsDecided(
            tenantId,
            at,
            async (moment, moved): Promise<D | RefusedByItsContract> => {
                try {
                    const decided = await decide(moment, moved);
                    endsInAContract = decided.contract !== null;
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
        const refusal = endsInAContract ? asRefusal(error) : error;
        if (refusal instanceof ContractNotWritten) {
            logger.error(
                `Nothing of ${what} of tenant ${tenantId} was written: ${String(refusal.error)}`,
            );
        }
        throw refusal;
    }
}

/** `error` where it refuses with a reason, or a store's failure as `ContractNotWritten`. */
function asRefusal(error: unknown): HttpException {
    return error instanceof HttpException ? error : new ContractNotWritten(error);
}
