// The contracts of a tenant as they price its account, where one of them began
// later than the change it records.
//
// A scheduled change counts its periods, and its price, from the date the
// subscriber was shown, however late the run comes that makes it. Its contract
// cannot always begin there: one that began since — an add-on booked or
// cancelled in between — is in force, and nothing is written over what was
// agreed. The contract then begins when it is written, and its plan line says
// from when it prices. Pure, and read nowhere but in the account: which
// contract was in force on a day is still what the contracts say.

import { neverInForce } from '@saasicat/core';

import { isRecord, type ContractCharged } from './charge-entries.js';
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
 */
export function lateContracts<T extends ContractCharged>(
    contracts: readonly T[],
): LateContract<T>[] {
    const late = new Map<number, LateContract<T>>();
    for (const contract of [...contracts].sort(byEffectiveFrom)) {
        if (contract.status === 'scheduled' || neverInForce(contract)) continue;
        const pricesFrom = pricedFromOf(contract);
        if (!pricesFrom || pricesFrom >= contract.effectiveFrom) continue;
        if (!late.has(pricesFrom.getTime())) {
            late.set(pricesFrom.getTime(), { contract, pricesFrom });
        }
    }
    return [...late.values()];
}

/**
 * `contracts` with the window each prices in for the one it was in force in:
 * a late contract from the date of its change, the one before it up to there,
 * and those that began in between nowhere. These stay in the list, in force on
 * no day, because the account may hold charges under their lines.
 */
export function contractsAsPriced<T extends ContractCharged>(
    contracts: readonly T[],
): readonly T[] {
    return lateContracts(contracts).reduce<readonly T[]>(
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

/** From when the plan line of `contract` says it prices, or null where it says nothing. */
function pricedFromOf({ lineItems }: Pick<ContractCharged, 'lineItems'>): Date | null {
    const plan = lineItems.find(({ kind }) => kind === 'plan');
    if (!isRecord(plan?.metadata) || typeof plan.metadata.pricedFrom !== 'string') return null;
    const pricesFrom = new Date(plan.metadata.pricedFrom);
    return Number.isNaN(pricesFrom.getTime()) ? null : pricesFrom;
}
