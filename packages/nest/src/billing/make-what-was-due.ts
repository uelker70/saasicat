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
//
// A change that was tried and could not be made refuses what takes its place: a
// plan chosen, or a new subscription after the end. Decided beside the plan that
// stands, it would hold the tenant to what they had given up, for as long as a
// whole year that is over, because the platform failed. Refused, it costs them
// nothing, and they can try again. Nothing holds up who leaves, or what ends an
// add-on alone.

import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import { BILLING_ERROR_CODES, type SubscriptionUsageRecord } from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';
import { countingOnFrom, hasMoved } from './a-change-a-run-makes.js';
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

/** What became of what was due, for something the tenant does that stands on it. */
export interface WhatItStandsOn {
    /** Whether the subscription as read no longer stands, also where it is refused. */
    readonly isMoved: boolean;
    /**
     * What they are refused with where the change they scheduled was tried in
     * vain: its contract's own refusal, which names the change beside it
     * (`scheduledChange`), so that they read what to put right, or `503` where
     * something failed. Null where nothing refuses them.
     */
    readonly refusal: HttpException | null;
}

/**
 * Makes the change scheduled on `read` and the move of a retirement that are
 * due at `now`, in the order of their dates, and answers whether `read` no
 * longer stands. The change makes the move on either side of it; where there
 * is none, or it cannot be made, the move is made without it. Never throws:
 * what cannot be made holds the tenant up in nothing.
 */
export async function makesWhatWasDue(
    makers: MakesWhatIsDue,
    tenantId: string,
    read: SubscriptionUsageRecord,
    now: Date,
    does: WhatTheTenantDoes = {},
): Promise<boolean> {
    const clock = countingOnFrom(now);
    const change = await makers.dueChanges?.makeDueChangeOf(tenantId, read, now, clock);
    if (change && hasMoved(change)) return true;
    return makesTheMove(makers, tenantId, read, now, { ...does, clock });
}

/**
 * The same, for what takes the place of the change they scheduled and stands on
 * it: a plan chosen, or a new subscription after the end. Where that change was
 * tried in vain, `refusal` is what they are refused with, and no move is made
 * ahead of the change. One due before it may have been made all the same, so
 * both are answered: whoever showed amounts shows them again first, and nobody
 * goes past the refusal.
 */
export async function makesWhatItStandsOn(
    makers: MakesWhatIsDue,
    tenantId: string,
    read: SubscriptionUsageRecord,
    now: Date,
): Promise<WhatItStandsOn> {
    const clock = countingOnFrom(now);
    const change = await makers.dueChanges?.makeDueChangeOf(tenantId, read, now, clock);
    if (typeof change === 'object') {
        return { isMoved: change.isMoved, refusal: change.refusal ?? somethingFailed() };
    }
    const isMoved =
        change === 'made' || (await makesTheMove(makers, tenantId, read, now, { clock }));
    return { isMoved, refusal: null };
}

/** Makes the move of a retirement that is due on `read`, and answers whether `read` no longer stands. */
async function makesTheMove(
    { dueMoves }: MakesWhatIsDue,
    tenantId: string,
    read: SubscriptionUsageRecord,
    now: Date,
    {
        clock,
        aheadOfItsChange = true,
        endsAt = null,
    }: WhatTheTenantDoes & { readonly clock: () => Date },
): Promise<boolean> {
    const options = { clock, aheadOfItsChange, endsAt };
    return (await dueMoves?.makeDueMoveOf(tenantId, read, now, options)) === 'made';
}

function somethingFailed(): HttpException {
    return new ServiceUnavailableException(
        codedError(BILLING_ERROR_CODES.PLAN_CHANGE_CONTRACT_NOT_WRITTEN, {}),
    );
}
