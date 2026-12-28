// The steps of a subscription's plan that are due and not made: the change its
// subscriber scheduled, and the move of a retirement it was told of.
//
// Only a step a run is still to make is waited for. A change the subscriber's
// cancellation settles, one in an installation that makes no scheduled changes,
// and a move without a contract to succeed stay due with nobody to make them:
// whoever waited for one would wait for good. Only a move asks for a contract;
// the run that makes scheduled changes makes them without one too.

import type { SubscriptionNoticeRecord, SubscriptionUsageRecord } from '@saasicat/core';

import { dueRetirementMovesOf } from './retirement-notices.js';
import { changeWaitedFor } from './scheduled-change.js';

/** What tells whether a run of the installation still makes a step that is due. */
export interface PlanStepsAreMade {
    /** Whether a run makes the changes subscribers schedule. */
    readonly changesAreMade: boolean;
    /**
     * Whether a contract is in force for a move to succeed, at the last moment
     * the subscription runs (`hasContractToSucceed`), or the installation keeps
     * none.
     */
    readonly isUnderContract: boolean;
    /** The installation's zone. */
    readonly timeZone: string;
}

/**
 * Since when a step of the plan of `sub` is due at `now` that a run is still to
 * make: the earliest date of its scheduled change and of the moves the notices
 * among `records` announced, or null. `records` are none where no plan version
 * is retired. Null in a trial, whose change the conversion makes and which is
 * charged nothing.
 */
export function planStepWaitedForSince(
    sub: SubscriptionUsageRecord,
    records: readonly SubscriptionNoticeRecord[],
    now: Date,
    { changesAreMade, isUnderContract, timeZone }: PlanStepsAreMade,
): Date | null {
    if (sub.status === 'TRIAL') return null;
    const change = changeWaitedFor(sub, now, timeZone, changesAreMade);
    const moves = isUnderContract
        ? dueRetirementMovesOf(records, sub, now).map(({ effectiveAt }) => new Date(effectiveAt))
        : [];
    return [...(change ? [change] : []), ...moves].reduce<Date | null>(
        (earliest, date) => (earliest && earliest <= date ? earliest : date),
        null,
    );
}
