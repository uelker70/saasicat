// The steps of a subscription's plan that are due and not made: the change its
// subscriber scheduled, and the move of a retirement it was told of.
//
// Only a step a run is still to make is waited for. A change the subscriber's
// cancellation settles, one in an installation that makes no scheduled changes,
// and a move without a contract to succeed stay due with nobody to make them:
// whoever waited for one could wait for good. Only a move asks for a contract;
// the run that makes scheduled changes makes them without one too. The account
// waits for a move without one all the same, since the next contract brings it
// (`SubscriberChargeService`).

import {
    NO_SCHEDULED_CHANGE,
    type SubscriptionNoticeRecord,
    type SubscriptionUsageRecord,
} from '@saasicat/core';

import type { PlanInRhythmAhead } from './add-on-fits-plan.js';
import { dueRetirementMovesOf } from './retirement-notices.js';
import { changeWaitedFor } from './scheduled-change.js';

/** What tells whether a run of the installation still makes a step that is due. */
export interface PlanStepsAreMade {
    /** Whether a run makes the changes subscribers schedule. */
    readonly changesAreMade: boolean;
    /**
     * Whether a move that is due is waited for. A run makes one only where a
     * contract is in force for it to succeed, at the last moment the
     * subscription runs (`hasContractToSucceed`), or the installation keeps
     * none.
     */
    readonly movesAreWaitedFor: boolean;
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
    { changesAreMade, movesAreWaitedFor, timeZone }: PlanStepsAreMade,
): Date | null {
    if (sub.status === 'TRIAL') return null;
    const change = changeWaitedFor(sub, now, timeZone, changesAreMade);
    const moves = movesAreWaitedFor
        ? dueRetirementMovesOf(records, sub, now).map(({ effectiveAt }) => new Date(effectiveAt))
        : [];
    return [...(change ? [change] : []), ...moves].reduce<Date | null>(
        (earliest, date) => (earliest && earliest <= date ? earliest : date),
        null,
    );
}

/**
 * The plans `sub` still gets to, as `read` lists them (`PlansAhead`), and `sub`
 * as they are counted for (`planAt`). A step that is due counts as made where
 * it is still to come (`areStillToCome`), and in a trial, whose conversion
 * makes it. Where nothing ever makes it, the subscription stays on the plan and
 * in the rhythm it has, so only what lies ahead of `now` counts.
 */
export async function plansStillAheadOf<P extends PlanInRhythmAhead>(
    read: (subscription: SubscriptionUsageRecord) => Promise<readonly P[]>,
    sub: SubscriptionUsageRecord,
    now: Date,
    { areStillToCome }: { readonly areStillToCome: boolean },
): Promise<{
    readonly subscription: SubscriptionUsageRecord;
    readonly ahead: readonly P[];
}> {
    const stillMade = areStillToCome || sub.status === 'TRIAL';
    const isNeverMade = (from: Date | null) => !stillMade && from !== null && from <= now;
    const subscription = isNeverMade(sub.pendingEffectiveAt)
        ? { ...sub, ...NO_SCHEDULED_CHANGE }
        : sub;
    const ahead = await read(subscription);
    return { subscription, ahead: ahead.filter(({ from }) => !isNeverMade(from)) };
}
