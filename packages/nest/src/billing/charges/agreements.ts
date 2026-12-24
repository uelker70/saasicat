// Which contracts of a subscription are one agreement. Pure. What was agreed to
// in one — a discount, a reduction for a feature withdrawn — ends with it.

import { neverInForce, type SubscriptionEnd } from '@saasicat/core';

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

/** When a subscription is recorded to have ended, and when it was started again since. */
type EndRecorded = Pick<SubscriptionEnd, 'endsAt' | 'liftedAt'>;

/** The moment an agreement is asked about. */
export interface AgreementAsked {
    readonly at: Date;
    /**
     * Whether a contract is being written from then on. It concludes the
     * agreement where the subscription was not started again before.
     */
    readonly isBeingWritten: boolean;
}

/** The agreement a subscription is under at some moment. */
export interface AgreementAt<T> {
    /** Its contracts so far; none before the first is written, or where none ever is. */
    readonly contracts: readonly T[];
    /** When it was concluded; null for the first of the subscription. */
    readonly concludedAt: Date | null;
}

/**
 * The agreement a contract from `at` on is part of, among `contracts`; `ended`
 * is when the subscription is recorded to have ended, which is all that tells
 * of an agreement no contract was written for. A later one than the first was
 * concluded when the earliest of its contracts was agreed to. Without one, it
 * was as the subscription was started again, or at `at` by the contract being
 * written. Where nothing says when, the end before it is the last moment known
 * to lie before it: a withdrawal announced after that counts, though the tenant
 * may have been shown it.
 */
export function agreementAt<T extends ContractDated & { readonly agreedAt: Date }>(
    contracts: readonly T[],
    { at, isBeingWritten }: AgreementAsked,
    ended: readonly EndRecorded[],
): AgreementAt<T> {
    const endsAt = firstEndAfter(at, contracts);
    const own = contracts.filter((one) => isSameEnd(agreementEndOf(one, contracts), endsAt));
    const recorded = ended.filter((end) => end.endsAt <= at);
    const lastEnd = latestOf([
        ...recorded.map((end) => end.endsAt),
        ...contracts.flatMap(({ status, effectiveUntil: end }) =>
            status !== 'superseded' && end !== null && end <= at ? [end] : [],
        ),
    ]);
    if (!lastEnd) return { contracts: own, concludedAt: null };
    if (own.length === 0) {
        const startedAgain = latestOf(
            recorded.flatMap(({ liftedAt }) => (liftedAt && liftedAt >= lastEnd ? [liftedAt] : [])),
        );
        return { contracts: own, concludedAt: startedAgain ?? (isBeingWritten ? at : lastEnd) };
    }
    const agreed = own.map(({ agreedAt, effectiveFrom }) =>
        Math.min(agreedAt.getTime(), effectiveFrom.getTime()),
    );
    return { contracts: own, concludedAt: new Date(Math.min(at.getTime(), ...agreed)) };
}

function latestOf(dates: readonly Date[]): Date | null {
    return dates.reduce<Date | null>((last, date) => (last && last >= date ? last : date), null);
}
