// The contracts of a tenant as they price its account, where one of them began
// later than the change it records.
//
// A scheduled change and the move of a retirement count their periods, and
// their prices, from the date the subscriber was shown, however late the run
// comes that makes them. Their contract cannot always begin there: one that
// began since — an add-on booked or cancelled in between — is in force, and
// nothing is written over what was agreed. The contract then begins when it is
// written, and its plan line says from when it prices. Pure, and read only for
// what a period costs: which contract was in force on a day, and which agreement
// it is part of, is still what the contracts say. A contract that ended by its
// date reads as replaced here, so whatever runs as long as an agreement asks the
// contracts as written instead (`contractAgreedFor`).
//
// Neither prices a time nobody agreed to (`agreedTimes`): the time the tenant
// was under a contract, and of the time without one only the gap in which a
// change the subscriber asked for took effect, since its contract would have
// begun there. One that came after it stays uncharged, as it would had the
// change been made on its date: its contract would have ended where the one it
// replaced did. To the move of a retirement nobody agreed, so it prices no gap
// at all (`SC-SUB-055`), and its line says from when it does (`agreedFromOn`).

import { neverInForce, planPricedFrom, type SubscriptionContractRecord } from '@saasicat/core';

import {
    byEffectiveFrom,
    isRetirementLine,
    type AccountEntry,
    type ContractCharged,
} from './charge-entries.js';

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
        if (!wasInForce(contract)) continue;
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
 * The contract whose agreement `charge` falls under, among `contracts` as
 * written; null where none of them priced it. It says which discounts and
 * reductions run in that period.
 *
 * It is the one that priced the period, unless that one was made late and prices
 * a time before it began. Then it is the one that was in force as the period
 * began, or else the next to begin. That is what the subscriber was under, so
 * what runs there comes off the late price as well, and nothing of a later
 * agreement does.
 */
export function contractAgreedFor(
    charge: Pick<AccountEntry, 'contractId' | 'periodStart'>,
    contracts: readonly ContractCharged[],
): ContractCharged | null {
    const { contractId, periodStart } = charge;
    const pricing = contracts.find(({ id }) => id === contractId) ?? null;
    if (!pricing || !planPricedFrom(pricing) || pricing.effectiveFrom <= periodStart) {
        return pricing;
    }
    const inForce = contracts.filter(wasInForce).sort(byEffectiveFrom);
    return (
        inForce.findLast((contract) => isWithin(timeOf(contract), periodStart)) ??
        inForce.find(({ effectiveFrom }) => effectiveFrom > periodStart) ??
        pricing
    );
}

/** A time something was agreed for, start inclusive, end exclusive; null where it runs on. */
interface AgreedTime {
    readonly start: Date;
    readonly end: Date | null;
}

/**
 * The first moment from `from` on, before `until`, that the subscriber agreed
 * to pay for under `contracts`; null where there is none.
 */
export function agreedFromOn(
    contracts: readonly ContractCharged[],
    from: Date,
    until: Date,
): Date | null {
    return agreedTimes(contracts)
        .filter((time) => meets(time, { start: from, end: until }))
        .map(({ start }) => (start > from ? start : from))
        .reduce<Date | null>((first, start) => (first && first <= start ? first : start), null);
}

/** Whether the subscriber agreed to pay for any moment of `period` under `contracts`, as written. */
export function isAgreedToIn(
    contracts: readonly ContractCharged[],
    period: { readonly start: Date; readonly end: Date },
): boolean {
    return agreedTimes(contracts).some((time) => meets(time, period));
}

function meets(time: AgreedTime, period: { readonly start: Date; readonly end: Date }): boolean {
    return time.start < period.end && (time.end === null || period.start < time.end);
}

/**
 * What the subscriber agreed to pay for under `contracts`, as written: the time
 * each was in force, and, where a change they asked for took effect under none
 * and was made later, the time from its date to the next contract.
 */
function agreedTimes(contracts: readonly ContractCharged[]): AgreedTime[] {
    const inForce = contracts.filter(wasInForce).map(timeOf);
    const changedInAGap = lateContracts(contracts)
        .filter(({ contract }) => !isOfAMove(contract))
        .map(({ pricesFrom }) => pricesFrom)
        .filter((at) => !inForce.some((time) => isWithin(time, at)))
        .map((start) => ({
            start,
            end: inForce
                .map((next) => next.start)
                .filter((next) => next > start)
                .reduce<Date | null>(
                    (first, next) => (first && first <= next ? first : next),
                    null,
                ),
        }));
    return [...inForce, ...changedInAGap];
}

function timeOf({ effectiveFrom: start, effectiveUntil: end }: ContractCharged): AgreedTime {
    return { start, end };
}

function isWithin({ start, end }: AgreedTime, at: Date): boolean {
    return start <= at && (end === null || at < end);
}

/** Whether `contract` was ever in force: not one still scheduled, nor one replaced before it began. */
export function wasInForce(contract: ContractCharged): boolean {
    return contract.status !== 'scheduled' && !neverInForce(contract);
}

/** Whether the move of a retirement wrote the plan line of `contract`, or the switch it offers. */
function isOfAMove({ lineItems }: ContractCharged): boolean {
    const plan = lineItems.find(({ kind }) => kind === 'plan');
    return plan !== undefined && isRetirementLine(plan);
}

/**
 * The contract the tenant was last under, where it has ended by `now` and none
 * is in force since; null where one is, and where there never was one.
 */
export function contractEndedBy<
    T extends Pick<SubscriptionContractRecord, 'status' | 'effectiveFrom' | 'effectiveUntil'>,
>(contracts: readonly T[], now: Date): (T & { readonly effectiveUntil: Date }) | null {
    let last: (T & { readonly effectiveUntil: Date }) | null = null;
    for (const contract of contracts) {
        if (contract.status === 'scheduled' || neverInForce(contract)) continue;
        const { effectiveFrom, effectiveUntil } = contract;
        if (effectiveFrom > now) continue;
        if (effectiveUntil === null || effectiveUntil > now) return null;
        if (!last || effectiveUntil > last.effectiveUntil) last = { ...contract, effectiveUntil };
    }
    return last;
}
