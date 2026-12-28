// What is due on a subscription and not made yet, made before something a
// tenant does takes its place: a change of plan, a return after the end, the
// end of the whole subscription at once, or a cancellation that has landed as it
// is declared. Afterwards a run may find no contract to make it under, and the
// account would charge nothing for the days it waited.
//
// And before something they do ends an add-on while the subscription runs on:
// its end at once, or the booking of another that includes it. From the date of
// what is due the account waits, so the rest of the add-on would be shown as
// nothing and credited later at the price beside the plan that follows.

import type { SubscriptionUsageRecord } from '@saasicat/core';

import { countingOnFrom } from './a-change-a-run-makes.js';
import type { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import type { RetirementMoveService } from './retirement-move.service.js';

/** Who makes what is due. An installation may have either without the other. */
export interface MakesWhatIsDue {
    /** Null where nothing makes the changes subscribers schedule. */
    readonly dueChanges: Pick<PendingPlanMaterializationService, 'makeDueChangeOf'> | null;
    /** Null where plan versions are not retired. */
    readonly dueMoves: Pick<RetirementMoveService, 'makeDueMoveOf'> | null;
}

/** What the tenant does beside what is due. */
export interface WhatTheTenantDoes {
    /**
     * Whether it takes the place of the change they scheduled, or settles it;
     * true unless said otherwise. Where it only ends an add-on, the change stays
     * theirs, and the move of a retirement comes ahead of none due before it, as
     * in the run.
     */
    readonly aheadOfItsChange?: boolean;
    /**
     * Where it ends the subscription, by `now`, where that is known before it is
     * done (`RetirementMoveService.makeDueMoveOf`).
     */
    readonly endsAt?: Date | null;
}

/**
 * Makes the change scheduled on `read` and the move of a retirement that are
 * due at `now`, in the order of their dates, and answers whether `read` no
 * longer stands. The change makes the move on either side of it; where there
 * is none, or it cannot be made, the move is made without it. Never throws:
 * what cannot be made holds the tenant up in nothing.
 */
export async function makesWhatWasDue(
    { dueChanges, dueMoves }: MakesWhatIsDue,
    tenantId: string,
    read: SubscriptionUsageRecord,
    now: Date,
    { aheadOfItsChange = true, endsAt = null }: WhatTheTenantDoes = {},
): Promise<boolean> {
    const clock = countingOnFrom(now);
    if (await dueChanges?.makeDueChangeOf(tenantId, read, now, clock)) return true;
    const move = await dueMoves?.makeDueMoveOf(tenantId, read, now, {
        clock,
        aheadOfItsChange,
        endsAt,
    });
    return move === 'made';
}
