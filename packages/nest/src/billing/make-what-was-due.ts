// What is due on a subscription and not made yet, made before something a
// tenant does takes its place: a change of plan, a return after the end, the
// end of the whole subscription at once, or a cancellation that has landed as it
// is declared. Afterwards a run may find no contract to make it under, and the
// days it waited would cost something else than the tenant was told.
//
// And before something they do ends an add-on while the subscription runs on:
// its end at once, or the booking of another that includes it. From the date of
// what is due the account waits, so the rest of the add-on would be shown as
// nothing and credited later at the price beside the plan that follows.
//
// The steps due on the add-ons beside the plan are made as well, in the order of
// the dates (`SC-CHG-055`): those before a step of the plan along with it, the
// others once the plan is done. What the tenant does would otherwise be shown
// and priced beside an add-on they have paid another price for since. All of it
// is one answer, so they are asked again once.
//
// Before any of them comes the contract an activation still owes (`SC-CHG-057`):
// every step is made in place of a contract, and what the tenant does would
// conclude one from that day on and leave the days before charged by nobody, or
// at what the tenant left. So whoever has nothing else due is asked again for it as well.
//
// A change that was tried and could not be made refuses what takes its place: a
// plan chosen, or a new subscription after the end. Decided beside the plan that
// stands, it would hold the tenant to what they had given up, for as long as a
// whole year that is over, because the platform failed. So does one that waits
// for a retirement's move that was tried and could not be made, unless nobody
// removes the cause. Refused, it costs them nothing, and they can try again.
// So does the contract of an activation, which any contract the change ends in
// would settle; the end of an add-on at once writes one as well, and is refused
// for the same reason. Nothing holds up who leaves, and a step of an add-on that
// cannot be made refuses nobody anything.

import { HttpException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { BILLING_ERROR_CODES, type SubscriptionUsageRecord } from '@saasicat/core';

import { codedError } from '../errors/coded-error.js';
import { countingOnFrom, hasMoved } from './a-change-a-run-makes.js';
import type { BundleVersionSwitchRunService } from './bundle-version-switch-run.service.js';
import type { ContractFreezePort } from './contract-freeze.tokens.js';
import type { PendingPlanMaterializationService } from './pending-plan-materialization.service.js';
import type { RetirementMoveService } from './retirement-move.service.js';

/** Who makes what is due. An installation may have any of them without the others. */
export interface MakesWhatIsDue {
    /** Null where no contracts are frozen. */
    readonly dueContracts: Pick<ContractFreezePort, 'writeContractDue'> | null;
    /** Null where nothing makes the changes subscribers schedule. */
    readonly dueChanges: Pick<PendingPlanMaterializationService, 'makeDueChangeOf'> | null;
    /** Null where plan versions are not retired. */
    readonly dueMoves: Pick<RetirementMoveService, 'makeDueMoveOf'> | null;
    /** Null where no add-ons are sold, or no notices are kept. */
    readonly dueAddOnSteps: Pick<BundleVersionSwitchRunService, 'makeDueStepsOf'> | null;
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
     * What they are refused with where the contract of their activation could not
     * be written, or the change they scheduled was tried in vain: the refusal of
     * that contract, of the change's, or of that of the move it waits for, which
     * names the change beside it (`scheduledChange`), so that they read what to
     * put right, or `503` where something failed. Null where nothing refuses them.
     */
    readonly refusal: HttpException | null;
}

const logger = new Logger('MakesWhatIsDue');

/**
 * Writes the contract an activation still owes, and makes the change scheduled on
 * `read`, the move of a retirement and the steps of the add-ons that are due at
 * `now`, in the order of their dates, and answers whether `read`, its contract or
 * an add-on beside it no longer stands. The change makes the move on either side
 * of it; where there is none, or it cannot be made, the move is made without it.
 * Never throws: what cannot be made holds the tenant up in nothing.
 */
export async function makesWhatWasDue(
    makers: MakesWhatIsDue,
    tenantId: string,
    read: SubscriptionUsageRecord,
    now: Date,
    does: WhatTheTenantDoes = {},
): Promise<boolean> {
    const clock = countingOnFrom(now);
    const contract = await writesTheContractDue(makers, tenantId);
    const change = await makers.dueChanges?.makeDueChangeOf(tenantId, read, now, clock);
    const isPlanMoved =
        (change && hasMoved(change)) ||
        (await makesTheMove(makers, tenantId, read, now, { ...does, clock }));
    const areAddOnsMoved = await makesTheAddOnSteps(makers, tenantId, now, { ...does, clock });
    return contract === 'written' || isPlanMoved || areAddOnsMoved;
}

/**
 * The same, for what takes the place of the change they scheduled and stands on
 * it: a plan chosen, or a new subscription after the end. Where the contract of
 * their activation could not be written, or that change was tried in vain,
 * `refusal` is what they are refused with, and nothing is made ahead of either.
 * What was due before it may have been made all the same, so both are answered:
 * whoever showed amounts shows them again first, and nobody goes past the refusal.
 */
export async function makesWhatItStandsOn(
    makers: MakesWhatIsDue,
    tenantId: string,
    read: SubscriptionUsageRecord,
    now: Date,
): Promise<WhatItStandsOn> {
    const clock = countingOnFrom(now);
    const contract = await writesTheContractDue(makers, tenantId);
    if (typeof contract === 'object') return { isMoved: false, refusal: contract.refusal };
    const isWritten = contract === 'written';
    const change = await makers.dueChanges?.makeDueChangeOf(tenantId, read, now, clock);
    if (typeof change === 'object') {
        return {
            isMoved: isWritten || change.isMoved,
            refusal: change.refusal ?? somethingFailed(),
        };
    }
    const isPlanMoved =
        change === 'made' || (await makesTheMove(makers, tenantId, read, now, { clock }));
    const areAddOnsMoved = await makesTheAddOnSteps(makers, tenantId, now, { clock });
    return { isMoved: isWritten || isPlanMoved || areAddOnsMoved, refusal: null };
}

/**
 * Writes the contract an activation of `tenantId` still owes, and answers whether
 * it did, or, where it could not, what a change that would take its place is
 * refused with. The log says why, since nobody else does where it holds nobody up.
 */
export async function writesTheContractDue(
    { dueContracts }: Pick<MakesWhatIsDue, 'dueContracts'>,
    tenantId: string,
): Promise<'none-due' | 'written' | { readonly refusal: HttpException }> {
    try {
        return (await dueContracts?.writeContractDue(tenantId)) ? 'written' : 'none-due';
    } catch (error) {
        logger.error(
            `The contract of tenant ${tenantId}'s activation is due and could not be written; ` +
                'whatever charges the tenant next tries again.',
            error instanceof Error ? error.stack : String(error),
        );
        return { refusal: error instanceof HttpException ? error : somethingFailed() };
    }
}

/**
 * Makes the move of a retirement that is due on `read`, with what was due before
 * it on the add-ons, and answers whether `read` or one of them no longer stands.
 */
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
    let isAddOnMoved = false;
    const move = await dueMoves?.makeDueMoveOf(tenantId, read, now, {
        clock,
        aheadOfItsChange,
        endsAt,
        passesAddOnSteps: true,
        onAddOnStepMade: () => {
            isAddOnMoved = true;
        },
    });
    return isAddOnMoved || move === 'made';
}

/**
 * Makes the steps still due on the add-ons, whatever became of the plan's, and
 * answers whether a booking no longer stands.
 */
async function makesTheAddOnSteps(
    { dueAddOnSteps }: MakesWhatIsDue,
    tenantId: string,
    now: Date,
    { clock, endsAt = null }: WhatTheTenantDoes & { readonly clock: () => Date },
): Promise<boolean> {
    const steps = await dueAddOnSteps?.makeDueStepsOf(tenantId, now, {
        clock,
        endsAt,
        passesThePlan: true,
    });
    return steps?.isMoved ?? false;
}

function somethingFailed(): HttpException {
    return new ServiceUnavailableException(
        codedError(BILLING_ERROR_CODES.PLAN_CHANGE_CONTRACT_NOT_WRITTEN, {}),
    );
}
