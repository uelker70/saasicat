// Whether a contract runs from a moment on: in force at that moment, or
// beginning after it. A first contract from that moment would run beside it
// (`SC-MKT-034`), and a tenant whose subscription ended at that moment is not
// deleted while it runs, nor reminded of a deletion it is not due for
// (`SC-PRIV-026`).

import {
    ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES,
    type SubscriptionContractRecord,
    type SubscriptionContractRepository,
    type SubscriptionEnd,
    type TransactionContext,
} from '@saasicat/core';

/** Whether `contract` is in force at `at` or begins after it. */
export function contractRunsFrom(
    contract: Pick<SubscriptionContractRecord, 'status' | 'effectiveUntil'>,
    at: Date,
): boolean {
    return (
        ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES.includes(contract.status) &&
        (contract.effectiveUntil === null || contract.effectiveUntil > at)
    );
}

/**
 * Whether `contract` ran past `at` and was ended since: with its subscription,
 * or by an operator or the application. `contractRunsFrom` does not find it,
 * since it runs no more; but it was in force at `at`, and a contract written
 * later from that moment takes its place. One that was superseded is none such:
 * its successor took its place already.
 */
export function wasEndedPast(
    { status, effectiveFrom, effectiveUntil }: SubscriptionContractRecord,
    at: Date,
): boolean {
    return (
        status === 'terminated' &&
        effectiveFrom < at &&
        effectiveUntil !== null &&
        effectiveUntil > at
    );
}

/** The one of `contracts` in force at `at`, or the one that was and is ended since (`wasEndedPast`). */
export function contractInForceThen(
    contracts: readonly SubscriptionContractRecord[],
    at: Date,
): SubscriptionContractRecord | null {
    return (
        contracts.find(
            (contract) => contract.effectiveFrom <= at && contractRunsFrom(contract, at),
        ) ??
        contracts.find((contract) => wasEndedPast(contract, at)) ??
        null
    );
}

/** The earliest of `contracts` in force at `at` or beginning after it, or null where none is. */
export function earliestRunningFrom(
    contracts: readonly SubscriptionContractRecord[],
    at: Date,
): SubscriptionContractRecord | null {
    return (
        contracts
            .filter((contract) => contractRunsFrom(contract, at))
            .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime())[0] ?? null
    );
}

/**
 * The contract of `tenantId` in force at `at`, or — where a successor took
 * that one's place at a later moment — the successor, which runs on. Null
 * where neither is: a contract that begins later and replaced none in force
 * at `at` is not it. On `tx` where the caller holds one.
 */
export async function inForceOrSucceededSince(
    contracts: Pick<SubscriptionContractRepository, 'findActiveByTenantId' | 'list'>,
    tenantId: string,
    at: Date,
    tx?: TransactionContext,
): Promise<SubscriptionContractRecord | null> {
    const inForce = await contracts.findActiveByTenantId(tenantId, at, tx);
    if (inForce) return inForce;
    const ofTheTenant = await contracts.list({ tenantId }, tx);
    const replacedSince = ofTheTenant.some(
        (contract) =>
            contract.status === 'superseded' &&
            contract.effectiveFrom <= at &&
            contract.effectiveUntil !== null &&
            contract.effectiveUntil > at,
    );
    return replacedSince ? earliestRunningFrom(ofTheTenant, at) : null;
}

/** What the contracts of a tenant whose subscription ended say of its deletion. */
export interface ContractsBesideAnEnd {
    /**
     * One in force at the end or beginning after it, or null where none is: the
     * contract the end closed stops at it.
     */
    readonly running: SubscriptionContractRecord | null;
    /** Whether the tenant has a contract or had one: without any, nothing was ever charged. */
    readonly everContracted: boolean;
}

/**
 * The contracts of `end`'s tenant beside that end, in one read, on `tx` where it
 * is given; none where the installation keeps no contracts.
 */
export async function contractsBesideAnEnd(
    contracts: Pick<SubscriptionContractRepository, 'list'> | null,
    end: Pick<SubscriptionEnd, 'tenantId' | 'endsAt'>,
    tx?: TransactionContext,
): Promise<ContractsBesideAnEnd> {
    const ofTheTenant = (await contracts?.list({ tenantId: end.tenantId }, tx)) ?? [];
    return {
        running: ofTheTenant.find((contract) => contractRunsFrom(contract, end.endsAt)) ?? null,
        everContracted: ofTheTenant.length > 0,
    };
}

/** The contract of `end`'s tenant that runs past the end (`contractsBesideAnEnd`), or null. */
export async function contractRunningPast(
    contracts: Pick<SubscriptionContractRepository, 'list'> | null,
    end: Pick<SubscriptionEnd, 'tenantId' | 'endsAt'>,
): Promise<SubscriptionContractRecord | null> {
    return (await contractsBesideAnEnd(contracts, end)).running;
}
