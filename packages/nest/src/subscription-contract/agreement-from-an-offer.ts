// Whether the agreement a checkout offer concluded still runs: the offer's
// contract, or one that replaced it successor by successor, in force at a
// moment or beginning after it. A successor is what
// `SubscriptionContractService.writeSuccessor` leaves: its predecessor is
// `superseded` and ends at the very moment it begins. A contract that ended by
// its date is not superseded and has no successor, so a return after an end
// begins a new agreement, even one written at that same moment.

import type { SubscriptionContractRecord } from '@saasicat/core';

import { contractRunsFrom } from './contract-runs-from.js';

type ChainLink = Pick<
    SubscriptionContractRecord,
    'id' | 'status' | 'effectiveFrom' | 'effectiveUntil' | 'originalOfferId'
>;

/** An agreement concluded from an offer that still runs: the offer's contract, and the one it runs on. */
export interface AgreementFromAnOffer<T extends ChainLink> {
    /** The contract the offer was concluded into. */
    readonly concluded: T;
    /** The contract of its chain in force at the moment, or the first one beginning after it. */
    readonly running: T;
}

/**
 * The agreement among `contracts` — one tenant's, all of them — concluded from
 * an offer that still runs at `at`, or null where none does. Of several, the
 * offer concluded last.
 */
export function agreementFromAnOffer<T extends ChainLink>(
    contracts: readonly T[],
    at: Date,
): AgreementFromAnOffer<T> | null {
    const offers = contracts
        .filter((contract) => contract.originalOfferId !== null)
        .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime());
    for (const concluded of offers) {
        const running = runningSuccessorOf(concluded, contracts, at);
        if (running) return { concluded, running };
    }
    return null;
}

/**
 * Of `first` and its successors among `contracts`, the earliest that runs from
 * `at`. Two successions at one moment leave a contract that begins and ends
 * there, and is its own successor by the moments alone: each contract is
 * visited once.
 */
function runningSuccessorOf<T extends ChainLink>(
    first: T,
    contracts: readonly T[],
    at: Date,
): T | null {
    const visited = new Set<string>([first.id]);
    const chain: T[] = [first];
    for (let index = 0; index < chain.length; index++) {
        const link = chain[index];
        const endsAt = link.status === 'superseded' ? link.effectiveUntil : null;
        if (endsAt === null) continue;
        for (const next of contracts) {
            if (visited.has(next.id) || next.effectiveFrom.getTime() !== endsAt.getTime()) continue;
            visited.add(next.id);
            chain.push(next);
        }
    }
    const running = chain
        .filter((contract) => contractRunsFrom(contract, at))
        .sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime());
    return running[0] ?? null;
}
