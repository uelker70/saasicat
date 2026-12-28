// The contracts of a tenant as they price its account, where one of them began
// later than the change it records.
//
// A scheduled change and the move of a retirement count their periods, and
// their prices, from the date the subscriber was shown, however late the run
// comes that makes them. Their contract cannot always begin there: one that
// began since — an add-on booked or cancelled in between — is in force, and
// nothing is written over what was agreed. The contract then begins when it is
// written, and its plan line says from when it prices. Pure, and read nowhere
// but in the account: which contract was in force on a day is still what the
// contracts say.
//
// A change the subscriber asked for prices from its date whatever was in force
// since: they agreed to it. To the move of a retirement nobody agreed, so it
// prices only the time the tenant was under a contract anyway (`SC-SUB-055`).
// Its line says the first moment of that (`agreedFromOn`), and a period in a gap
// between two contracts is charged by none (`isAgreedToIn`).

import { neverInForce, planPricedFrom } from '@saasicat/core';

import { isRetirementLine, type ContractCharged } from './charge-entries.js';
import { byEffectiveFrom } from './running-discounts.js';

/**
 * What the plan line of a contract from `effectiveFrom` carries for a change
 * that takes effect at `at`: that moment, as an ISO instant. Null where the
 * contract begins no later.
 */
export function pricedFromMark(at: Date, effectiveFrom: Date): { pricedFrom: string } | null {
    return at < effectiveFrom ? { pricedFrom: at.toISOString() } : null;
}

/** A contract that prices from before it began, and since when. */
export interface LateContract<T extends ContractCharged = ContractCharged> {
    readonly contract: T;
    readonly pricesFrom: Date;
}

/**
 * The contracts among `contracts` that price from before they began, one for
 * each change made late, in the order they began. A contract that continues
 * such a one line for line carries its mark on, so the earliest that carries a
 * date is the one the change wrote; the others price from where they begin.
 *
 * Two changes may take effect at the same moment and both be made late: a
 * retirement's move, and a new rhythm on that day. The second then carries the
 * same date and names another plan line, and what holds from there is its own.
 */
export function lateContracts<T extends ContractCharged>(
    contracts: readonly T[],
): LateContract<T>[] {
    const late: LateContract<T>[] = [];
    for (const contract of [...contracts].sort(byEffectiveFrom)) {
        if (contract.status === 'scheduled' || neverInForce(contract)) continue;
        const pricesFrom = planPricedFrom(contract);
        if (!pricesFrom) continue;
        const before = late.findLast((one) => +one.pricesFrom === +pricesFrom);
        if (before && namesTheSamePlan(contract, before.contract)) continue;
        late.push({ contract, pricesFrom });
    }
    return late;
}

/** Whether `one` names the version of the plan that `other` does, in the same rhythm. */
function namesTheSamePlan(one: ContractCharged, other: ContractCharged): boolean {
    const [named, before] = [one, other].map(({ lineItems }) =>
        lineItems.find(({ kind }) => kind === 'plan'),
    );
    return (
        named?.sourceVersionId === before?.sourceVersionId &&
        named?.billingCycle === before?.billingCycle
    );
}

/**
 * `contracts` with the window each prices in for the one it was in force in:
 * a late contract from the date of its change, the one before it up to there,
 * and those that began in between nowhere. These stay in the list, in force on
 * no day, because the account may hold charges under their lines. A late
 * contract that `pricesIt` says no to prices from where it began.
 */
export function contractsAsPriced<T extends ContractCharged>(
    contracts: readonly T[],
    pricesIt: (late: T) => boolean = () => true,
): readonly T[] {
    return lateContracts(contracts)
        .filter(({ contract }) => pricesIt(contract))
        .reduce<readonly T[]>(
            (priced, late) => priced.map((contract) => besideTheLate(contract, late)),
            contracts,
        );
}

/** `contract` as it prices beside `late`. */
function besideTheLate<T extends ContractCharged>(
    contract: T,
    { contract: late, pricesFrom }: LateContract<T>,
): T {
    const { effectiveFrom, effectiveUntil } = contract;
    if (contract.id === late.id) return { ...contract, effectiveFrom: pricesFrom };
    if (effectiveFrom >= late.effectiveFrom || neverInForce(contract)) return contract;
    if (effectiveUntil !== null && effectiveUntil <= pricesFrom) return contract;
    return {
        ...contract,
        status: 'superseded',
        effectiveUntil: effectiveFrom < pricesFrom ? pricesFrom : effectiveFrom,
    };
}

/**
 * The first moment from `from` on, before `until`, that one of `contracts` was
 * agreed for; null where none was.
 */
export function agreedFromOn(
    contracts: readonly ContractCharged[],
    from: Date,
    until: Date,
): Date | null {
    return contracts
        .filter((contract) => isAgreedToIn([contract], { start: from, end: until }))
        .map(beganAsAgreed)
        .reduce<Date | null>((first, began) => {
            const agreed = began > from ? began : from;
            return first && first <= agreed ? first : agreed;
        }, null);
}

/** Whether one of `contracts`, as written, was agreed for any moment from `start` up to `end`. */
export function isAgreedToIn(
    contracts: readonly ContractCharged[],
    { start, end }: { readonly start: Date; readonly end: Date },
): boolean {
    return contracts.some(
        (contract) =>
            contract.status !== 'scheduled' &&
            !neverInForce(contract) &&
            beganAsAgreed(contract) < end &&
            (contract.effectiveUntil === null || start < contract.effectiveUntil),
    );
}

/** From when the subscriber agreed to `contract`: the date of a change they asked for, else its beginning. */
function beganAsAgreed(contract: ContractCharged): Date {
    const plan = contract.lineItems.find(({ kind }) => kind === 'plan');
    const pricesFrom = plan && !isRetirementLine(plan) ? planPricedFrom(contract) : null;
    return pricesFrom ?? contract.effectiveFrom;
}
