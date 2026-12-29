// The step a run makes of an add-on booking at its date: onto the version it
// was told it moves onto, or took itself for the end of its term, or, where the
// plan of that day and the other add-ons hold that version whole, its end in
// place of the move (`heldAtItsDate`).
//
// The step and the contract it writes are one. All of it is decided before the
// lock an add-on booking takes on the subscription, the contract composed with
// it, and written under that lock on one transaction (`BookingLock`): where any
// of it fails, nothing is written, and the booking stands as it stood. Where
// the subscription, its bookings or its contracts moved between the decision
// and the lock, or what the contract was composed from did, the step is decided
// again against what they are now, at the time it is by then. So an add-on
// cancelled in that moment no longer holds the version, and the booking moves
// after all; and one cancelled for a later day itself moves with that
// cancellation, and ends on that day.
//
// A switch the subscriber scheduled is made only while it is still scheduled as
// the step has it, and what was scheduled is cleared on the same transaction:
// after the end where the booking ends, whose write holds the booking to the
// switch it was read with (`bookingIsStillOn`).
//
// A step waits for one of the plan due by its moment that a run is still to make
// (`SC-CHG-055`): made ahead of it, the contract of that one would already name
// the version the add-on reached later, and price the time between the two with
// it. Waiting is no failure, and no audit entry says it: what holds the step of
// the plan up is recorded with that one. Something the tenant does has the step
// made all the same (`passesThePlan`).
//
// The step counts from its date, however late the run comes. The contract
// begins when it is written, in place of one agreed until then, and records what
// the subscriber agreed to by scheduling the switch; else what that one does,
// since nobody agreed to anything new.

import { ConflictException } from '@nestjs/common';
import type {
    AddOnEndedBy,
    ContractAgreement,
    SubscriptionBundleRecord,
    SubscriptionBundleRepository,
    SubscriptionUsagePort,
    SubscriptionUsageRecord,
} from '@saasicat/core';

import { cancellationLandsAt } from '../entitlement/landed-cancellation.js';
import {
    asItsEndLeavesIt,
    countingOnFrom,
    lastMomentRunning,
    lateContractBeginsAt,
    whyNotConcluded,
    writeTheContractDueFirst,
    type NotConcluded,
} from './a-change-a-run-makes.js';
import { heldAtItsDate, type HeldAtItsDateSources } from './add-on-held-at-its-date.js';
import { StandingMoved, type BookingLock, type UnderTheBookingLock } from './booking-lock.js';
import { bookingOverBy } from './bundle-retirement-reach.js';
import type { UnreadPlans } from './bundle-version-offer.service.js';
import type { NamedAsDue } from './changes-named-as-due.js';
import type {
    ContractFreezePort,
    ContractOfAChange,
    MarksOfAChange,
} from './contract-freeze.tokens.js';
import {
    composeTheContract,
    ContractMoved,
    RefusedByItsContract,
    writeTheContract,
} from './contract-of-a-change.js';
import type { CoveredAddOn, CoveredAddOnEndService } from './end-covered-add-ons.js';
import { contractUnlessTrialOf, wouldWriteAFirstContract } from './freeze-contract-after.js';
import type { PlanStepsWaitedForService } from './plan-steps-waited-for.service.js';

/** What a step is decided from and written with. */
export interface AddOnStepSources extends Omit<HeldAtItsDateSources, 'bookings' | 'bundles'> {
    readonly lock: Pick<BookingLock, 'decideUntilItHolds'>;
    readonly bookings: SubscriptionBundleRepository;
    readonly subscriptions: Pick<SubscriptionUsagePort, 'findForTenant'>;
    readonly contractFreeze: ContractFreezePort | null;
    /** Null only for a run built by hand: its steps then wait for none of the plan. */
    readonly planSteps: Pick<PlanStepsWaitedForService, 'dueStepsOf'> | null;
    /** Null, as `bundles`, only for a run built by hand: it then moves every booking. */
    readonly addOnEnds: CoveredAddOnEndService | null;
    readonly bundles: HeldAtItsDateSources['bundles'] | null;
}

/** The step a booking is due to make. */
export interface AddOnStep {
    readonly tenantId: string;
    readonly subscriptionId: string;
    readonly subscriptionBundleId: string;
    /** The version it leaves, and the only one it is made from. */
    readonly from: string;
    readonly to: string;
    /** The date the step counts from, however late the run comes. */
    readonly at: Date;
    /** How the record of an end in place of the move says what ended the booking. */
    readonly endedBy: AddOnEndedBy;
    /** How the contract's line for the booking says why it is on the version moved onto. */
    readonly marks: MarksOfAChange;
    /**
     * Whether it is the switch the subscriber scheduled for the end of the term:
     * then it is made only while it is scheduled to `to` at `at`, and cleared
     * with it, and its contract records what they agreed to by scheduling it.
     */
    readonly wasScheduled: boolean;
}

/** What a run makes its steps with. */
export interface MakingAddOnSteps {
    /** The time it is by then, counted on from the moment the run began at. */
    readonly clock: () => Date;
    /** The bookings whose step was not made because what holds the version cannot be read, said once a run. */
    readonly unread: UnreadPlans;
    /** Whose scheduled change the application's query names as due, asked once a run. */
    readonly named: NamedAsDue;
    /**
     * Whether a step is made though one of the plan due before it is not: what a
     * tenant does waits for none, and has made first what could be made.
     */
    readonly passesThePlan: boolean;
    /** Where what the tenant does ends the subscription, by now; null where nothing does. */
    readonly endsAt: Date | null;
}

/** What a run begun at `now` makes its steps with, which a tenant's action has made as `does` says. */
export function makingAt(
    now: Date,
    planSteps: Pick<PlanStepsWaitedForService, 'namedBy'> | null,
    does: Partial<Omit<MakingAddOnSteps, 'unread'>> = {},
): MakingAddOnSteps {
    return {
        clock: does.clock ?? countingOnFrom(now),
        unread: new Map(),
        named: does.named ?? planSteps?.namedBy(now) ?? (async () => new Set()),
        passesThePlan: does.passesThePlan ?? false,
        endsAt: does.endsAt ?? null,
    };
}

/** Whether a step of `at` is due by `now` and comes before `before`, where something else comes then. */
export function isDueBefore(at: Date, before: Date | null, now: Date): boolean {
    return at <= now && (before === null || at < before);
}

/** Why a step was not made, as its audit entry and the log say it. */
export type AddOnStepFailure =
    | NotConcluded
    | { readonly reason: 'subscription-moved' | 'held-not-read' }
    | { readonly reason: 'add-on-not-ended'; readonly error: string };

/**
 * What became of a step: the booking moved, or ended, by what holds the version;
 * `left-due` where it no longer stands as the step was told for it, and a later
 * run asks afresh; or why it was not made, with nothing written.
 */
export type AddOnStepMade =
    | { readonly outcome: 'moved' }
    | { readonly outcome: 'left-due' }
    | { readonly outcome: 'ended'; readonly coveredBy: string; readonly endedAt: Date }
    | { readonly outcome: 'failed'; readonly failure: AddOnStepFailure };

/** A step as decided before the lock: what it was read from, the add-on it ends in place of moving it, and its contract. */
interface StepDecided {
    readonly sub: SubscriptionUsageRecord;
    readonly booking: SubscriptionBundleRecord;
    /** Null where the booking moves. */
    readonly held: CoveredAddOn | null;
    /** Null in a trial, and where no contracts are frozen. */
    readonly contract: ContractOfAChange | null;
}

/** Thrown where a step is not made, before or under the lock: with why, or none where it is left due. */
class StepNotMade extends Error {
    constructor(readonly failure: AddOnStepFailure | null) {
        super('The step of the add-on was not made.');
    }
}

/**
 * Makes `step` with its contract, or nothing of it. Never throws: a store that
 * fails on the way fails this one step, which leaves the run to the others.
 */
export async function makeTheStepOfAnAddOn(
    sources: AddOnStepSources,
    step: AddOnStep,
    making: MakingAddOnSteps,
): Promise<AddOnStepMade> {
    try {
        await assertItHasItsContract(sources, step);
        const made = await sources.lock.decideUntilItHolds(
            step.tenantId,
            step.at,
            () => decide(sources, step, making),
            (decided, tx, running) => write(sources, step, decided, { tx, running }),
        );
        return made?.written ?? { outcome: 'failed', failure: { reason: 'subscription-moved' } };
    } catch (error) {
        const failure =
            error instanceof StepNotMade
                ? error.failure
                : ({ reason: 'failed', error: String(error) } as const);
        return failure ? { outcome: 'failed', failure } : { outcome: 'left-due' };
    }
}

/** Throws `StepNotMade` where the contract the step would succeed is due and cannot be written. */
async function assertItHasItsContract(
    { contractFreeze }: AddOnStepSources,
    { tenantId }: AddOnStep,
): Promise<void> {
    try {
        await writeTheContractDueFirst(contractFreeze, tenantId);
    } catch (error) {
        throw new StepNotMade(whyNotConcluded(error));
    }
}

/**
 * Whether `step` waits for one of the plan of `sub`, due by its moment, that a
 * run is still to make at `now`; on the same day the plan's comes first.
 */
export async function waitsForThePlan(
    planSteps: AddOnStepSources['planSteps'],
    { tenantId, at }: Pick<AddOnStep, 'tenantId' | 'at'>,
    sub: SubscriptionUsageRecord,
    now: Date,
    { named, passesThePlan }: Pick<MakingAddOnSteps, 'named' | 'passesThePlan'>,
): Promise<boolean> {
    if (passesThePlan || !planSteps) return false;
    const { waitedForSince } = await planSteps.dueStepsOf(tenantId, sub, now, named);
    return waitedForSince !== null && waitedForSince <= at;
}

/**
 * Decides `step` at the time it is, before the lock: the subscription and the
 * booking read again, whether the booking ends in place of moving, and the
 * contract the step ends in. A step that cannot be made throws `StepNotMade`;
 * one whose contract cannot be composed answers it instead, which is final only
 * under the lock (`RefusedByItsContract`).
 */
async function decide(
    sources: AddOnStepSources,
    step: AddOnStep,
    making: MakingAddOnSteps,
): Promise<StepDecided | StepNotMade> {
    const { contractFreeze } = sources;
    const { tenantId, at } = step;
    const now = making.clock();
    const sub = await sources.subscriptions.findForTenant(tenantId);
    const booking = await sources.bookings.findById(step.subscriptionBundleId);
    if (
        sub?.id !== step.subscriptionId ||
        booking?.bundleVersionId !== step.from ||
        (step.wasScheduled && !isScheduledAs(booking, step)) ||
        bookingOverBy(booking, cancellationLandsAt(sub), now)
    ) {
        throw new StepNotMade(null);
    }
    if (await waitsForThePlan(sources.planSteps, step, sub, now, making)) {
        throw new StepNotMade(null);
    }
    const ending = await asItsEndLeavesIt(contractFreeze, tenantId, sub, making);
    // With none to succeed, the contract would be one nobody concluded
    // (`SC-BUN-092`).
    if (await wouldWriteAFirstContract(contractFreeze, tenantId, ending, now)) {
        throw new StepNotMade({ reason: 'no-contract' });
    }
    const held = await heldInstead(sources, step, sub, booking, making.unread);
    if (held === 'unread') throw new StepNotMade({ reason: 'held-not-read' });
    const begins = await lateContractBeginsAt(contractFreeze, tenantId, ending, {
        from: lastMomentRunning(ending, now),
        now,
    });
    try {
        const contract = await composeTheContract(
            contractFreeze,
            tenantId,
            {
                plan: sub.planVersion.planId,
                // The version bound stays: only the add-on moves or ends.
                planVersionId: null,
                boundAt: begins,
                addOnsEnding: held ? [held] : [],
                addOnsEndAt: at,
                addOnsLeftOut: [],
                addOnMoved: held ? null : { subscriptionBundleId: booking.id, to: step.to },
                terms: held ? null : step.marks,
                onlyAsSuccessor: true,
            },
            contractUnlessTrialOf(sub, begins),
        );
        return { sub, booking, held, contract };
    } catch (error) {
        const refused = error instanceof RefusedByItsContract ? error.refusal : error;
        return new StepNotMade(whyNotConcluded(refused));
    }
}

/** Whether the booking is still scheduled to switch to `to` at `at`. */
export function isScheduledAs(
    booking: SubscriptionBundleRecord,
    { to, at }: Pick<AddOnStep, 'to' | 'at'>,
): boolean {
    return (
        booking.pendingBundleVersionId === to &&
        booking.pendingVersionEffectiveAt?.getTime() === at.getTime()
    );
}

/** The add-on to end in place of its move, or null where it moves (`heldAtItsDate`). */
async function heldInstead(
    { bundles, addOnEnds, ...sources }: AddOnStepSources,
    { to, at }: AddOnStep,
    subscription: SubscriptionUsageRecord,
    booking: SubscriptionBundleRecord,
    unread: UnreadPlans,
): Promise<CoveredAddOn | null | 'unread'> {
    if (!addOnEnds || !bundles) return null;
    return heldAtItsDate({ ...sources, bundles }, { subscription, booking, to, at }, unread);
}

/**
 * Moves or ends the booking on the lock's transaction, and writes the contract
 * there. A booking that moved under the lock, by a write that takes none, or
 * something the contract was composed from, has the step decided again
 * (`StandingMoved`); a store that fails fails it. Either way the transaction
 * rolls back with the step.
 */
async function write(
    sources: AddOnStepSources,
    step: AddOnStep,
    decided: StepDecided | StepNotMade,
    lock: UnderTheBookingLock,
): Promise<AddOnStepMade> {
    if (decided instanceof StepNotMade) throw decided;
    const { held, contract } = decided;
    const made = held
        ? await end(sources, step, decided, held, lock)
        : await move(sources, step, decided, lock);
    if (step.wasScheduled) await clear(sources, step, lock);
    try {
        await writeTheContract(
            sources.contractFreeze,
            contract,
            lock.tx,
            agreementOf(step, decided),
        );
    } catch (error) {
        if (error instanceof ContractMoved) throw new StandingMoved();
        throw new StepNotMade(whyNotConcluded(error));
    }
    return made;
}

/** Moves the booking while it stands on the version it leaves, its cancellation as it was read. */
async function move(
    { bookings }: AddOnStepSources,
    { from, to }: AddOnStep,
    { booking }: StepDecided,
    { tx }: UnderTheBookingLock,
): Promise<AddOnStepMade> {
    // `moveToVersion` is required wherever a booking is due to move.
    const moved = await bookings.moveToVersion!(
        booking.id,
        from,
        to,
        { whileCancellation: booking },
        tx,
    );
    if (!moved) throw new StandingMoved();
    return { outcome: 'moved' };
}

/** Clears what was scheduled, now that the booking was switched or ended. */
async function clear(
    { bookings }: AddOnStepSources,
    { subscriptionBundleId, to }: AddOnStep,
    { tx }: UnderTheBookingLock,
): Promise<void> {
    // `unscheduleVersion` is required wherever a switch can be scheduled.
    if (!(await bookings.unscheduleVersion!(subscriptionBundleId, to, tx))) {
        throw new StandingMoved();
    }
}

/** What the contract of the step records as agreed: what the switch was scheduled with, or what the last contract does. */
function agreementOf(
    { wasScheduled }: AddOnStep,
    { booking }: StepDecided,
): ContractAgreement | 'kept' {
    return (wasScheduled && booking.pendingAgreement) || 'kept';
}

/** Ends the booking at the date in place of its move, recorded for the account to credit from. */
async function end(
    { addOnEnds }: AddOnStepSources,
    { tenantId, subscriptionId, at, endedBy }: AddOnStep,
    { sub }: StepDecided,
    held: CoveredAddOn,
    lock: UnderTheBookingLock,
): Promise<AddOnStepMade> {
    try {
        // Present wherever `heldInstead` answers an add-on to end.
        const [ended] = await addOnEnds!.endUnderTheLock(
            {
                tenantId,
                subscriptionId,
                addOns: [held],
                at,
                by: endedBy,
                // A trial was charged nothing, and its add-on ends with
                // nothing to credit.
                recorded: sub.status !== 'TRIAL',
            },
            lock,
        );
        return { outcome: 'ended', coveredBy: held.coveredBy, endedAt: ended?.endedAt ?? at };
    } catch (error) {
        if (error instanceof ConflictException) throw new StandingMoved();
        throw new StepNotMade({ reason: 'add-on-not-ended', error: String(error) });
    }
}
