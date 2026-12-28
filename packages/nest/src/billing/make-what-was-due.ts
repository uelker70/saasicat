// What is due on a subscription and not made yet, made before something a
// tenant does takes its place: a change of plan, a return after the end, the
// end of the whole subscription at once, or a cancellation that has landed as it
// is declared. Afterwards a run may find no contract to make it under, and the
// account would charge nothing for the days it waited.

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

/**
 * Makes the change scheduled on `read` and the move of a retirement that are
 * due at `now`, in the order of their dates, and answers whether `read` no
 * longer stands. The change makes the move on either side of it; where there
 * is none, or it cannot be made, the move is made without it, and the add-ons
 * a move made before it left to the change are weighed (`makeDueMoveOf`). Never
 * throws: what cannot be made holds the tenant up in nothing.
 *
 * `endsAt` is where what the tenant does ends the subscription, by `now`, where
 * that is known before it is done (`RetirementMoveService.makeDueMoveOf`).
 */
export async function makesWhatWasDue(
    { dueChanges, dueMoves }: MakesWhatIsDue,
    tenantId: string,
    read: SubscriptionUsageRecord,
    now: Date,
    endsAt: Date | null = null,
): Promise<boolean> {
    const clock = countingOnFrom(now);
    const isMoved = (await dueChanges?.makeDueChangeOf(tenantId, read, now, clock)) ?? false;
    const move = await dueMoves?.makeDueMoveOf(tenantId, read, now, {
        clock,
        aheadOfItsChange: true,
        endsAt,
    });
    return isMoved || move === 'made';
}
