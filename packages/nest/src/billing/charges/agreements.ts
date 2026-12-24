// Which contracts of a subscription are one agreement. Pure. What was agreed to
// in one — a discount, a reduction for a feature withdrawn — ends with it.

import { neverInForce } from '@saasicat/core';

import { sameInstant, type ContractCharged } from './charge-entries.js';

/** What a contract says of when it runs, and which of two from one moment was written first. */
type ContractDated = Pick<
    ContractCharged,
    'status' | 'effectiveFrom' | 'effectiveUntil' | 'createdAt'
>;

/**
 * When the agreement `contract` is part of ends: where it, or the last of the
 * contracts that replaced it, reaches an end of its own. Null where it runs
 * on. A contract that was replaced is `superseded` and ends nothing — a plan
 * change, a newer version, an offer taken while the subscription runs, an end
 * taken back before its day. One that ended by its date has no successor, and
 * a subscription started again after it is under another agreement, even from
 * that same moment (`agreementFromAnOffer` reads it the same).
 */
export function agreementEndOf(
    contract: ContractDated,
    contracts: readonly ContractDated[],
): Date | null {
    return endedWhereItBegan(contract, contracts)
        ? contract.effectiveFrom
        : firstEndAfter(contract.effectiveFrom, contracts);
}

/**
 * Whether the agreement of a contract in force on no day ended where that
 * contract begins: an end that lands no later than a contract's start ends it
 * as it begins (`endAsItBegins`). One replaced before it began is part of what
 * replaced it, so it ended there where one written after it did; one written
 * after that is part of what was concluded from there on.
 */
function endedWhereItBegan(contract: ContractDated, contracts: readonly ContractDated[]): boolean {
    return (
        neverInForce(contract) &&
        contracts.some(
            (other) =>
                other.status !== 'superseded' &&
                neverInForce(other) &&
                sameInstant(other.effectiveFrom, contract.effectiveFrom) &&
                other.createdAt >= contract.createdAt,
        )
    );
}

/** The first end after `from` that a contract reaches by its own date. */
function firstEndAfter(from: Date, contracts: readonly ContractDated[]): Date | null {
    let endsAt: Date | null = null;
    for (const { status, effectiveUntil: end } of contracts) {
        if (status === 'superseded' || end === null || end <= from) continue;
        if (endsAt === null || end < endsAt) endsAt = end;
    }
    return endsAt;
}

/** Whether two agreements end at the same moment, or neither does: whether they are one. */
export function isSameEnd(a: Date | null, b: Date | null): boolean {
    return a === b || (a !== null && sameInstant(a, b));
}

/** The agreement a contract written from some moment on is part of. */
export interface AgreementAt<T> {
    /** Its contracts so far; none where the contract to be written concludes it. */
    readonly contracts: readonly T[];
    /** When it was concluded; null for the first of the subscription. */
    readonly concludedAt: Date | null;
}

/**
 * The agreement a contract from `at` on is part of, among `contracts`; `ended`
 * is when the subscription is recorded to have ended, which is all that tells
 * of an agreement no contract was written for. A later one than the first was
 * concluded when the earliest of its contracts was agreed to, or at `at` where
 * that is still to be written.
 */
export function agreementAt<T extends ContractDated & { readonly agreedAt: Date }>(
    contracts: readonly T[],
    at: Date,
    ended: readonly Date[],
): AgreementAt<T> {
    const endsAt = firstEndAfter(at, contracts);
    const own = contracts.filter((one) => isSameEnd(agreementEndOf(one, contracts), endsAt));
    const isLater =
        ended.some((end) => end <= at) ||
        contracts.some(
            ({ status, effectiveUntil }) =>
                status !== 'superseded' && effectiveUntil !== null && effectiveUntil <= at,
        );
    if (!isLater) return { contracts: own, concludedAt: null };
    const agreed = own.map(({ agreedAt, effectiveFrom }) =>
        Math.min(agreedAt.getTime(), effectiveFrom.getTime()),
    );
    return { contracts: own, concludedAt: new Date(Math.min(at.getTime(), ...agreed)) };
}
