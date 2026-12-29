import type { Logger } from '@nestjs/common';
import type { BillingCycle, ContractAgreement, SubscriptionUsageRecord } from '@saasicat/core';

import { cancellationLandsAt, type CancellationDates } from '../entitlement/landed-cancellation.js';
import { hasContractToSucceed } from './a-change-a-run-makes.js';
import {
    isNoneToSucceed,
    type IntendedContract,
} from '../subscription-contract/subscription-contract.service.js';
import type { ContractChangeTerms, ContractFreezePort } from './contract-freeze.tokens.js';

/** The contract a change freezes: the plan and rhythm it leaves, from when, and until when. */
export interface FrozenTerms extends IntendedContract {
    plan: string;
    /**
     * What the subscriber agreed to when they scheduled the change, for one
     * written when it takes effect (`AgreedChangeContractTerms`).
     */
    agreed?: ContractAgreement;
    /**
     * For a contract the platform writes in nobody's place, which succeeds the
     * one in force or is not written (`SuccessorOnlyContractTerms`).
     */
    onlyAsSuccessor?: boolean;
}

/**
 * The contract a change to `sub` freezes from `effectiveFrom`: in `cycle`, the
 * subscription's own rhythm unless the change names another, and ending when
 * the subscription does.
 */
export function intendedContractOf(
    sub: SubscriptionUsageRecord,
    effectiveFrom: Date,
    cycle: BillingCycle = sub.billingCycle as BillingCycle,
): IntendedContract {
    return { effectiveFrom, cycle, endsAt: cancellationLandsAt(sub) };
}

/**
 * The contract a change made to `sub` now freezes, or `null` in a trial: a
 * trial commits to no period, a change made in it freezes nothing, and its
 * contract is frozen when it converts.
 */
export function contractUnlessTrialOf(
    sub: SubscriptionUsageRecord,
    effectiveFrom: Date,
    cycle?: BillingCycle,
): IntendedContract | null {
    return sub.status === 'TRIAL' ? null : intendedContractOf(sub, effectiveFrom, cycle);
}

/**
 * Whether a change of the add-ons of `sub` at `at` ends in a contract of its
 * own. Not in a trial with no contract in force: the platform freezes a trial's
 * contract when it converts, as a plan change in one freezes none
 * (`contractUnlessTrialOf`). A contract the application concluded during the
 * trial is followed by its successor, so that it goes on naming what is booked;
 * one that has not begun is written again from its own start instead
 * (`ContractAheadService`).
 */
export async function addOnsEndInAContract(
    contractFreeze: Pick<ContractFreezePort, 'hasContractInForce'> | null,
    tenantId: string,
    sub: Pick<SubscriptionUsageRecord, 'status'>,
    at: Date,
): Promise<boolean> {
    if (!contractFreeze || sub.status !== 'TRIAL') return true;
    return contractFreeze.hasContractInForce(tenantId, at);
}

/**
 * Whether a contract a run writes for `sub` at `now` would be its first rather
 * than the successor of one in force. The run would conclude it in the
 * subscriber's place, plan and price with it, and the account would charge it
 * (`SC-SUB-055`); a change the subscriber confirms may write one.
 *
 * A contract that begins later is not enough: the run would write one for the
 * time until then. The run that comes once it is in force writes its
 * successor. One that ended with the subscription is (`hasContractToSucceed`):
 * the run's own ends with it too. Not in a trial, whose contract is written
 * when it converts, and not without a freeze port, where nothing is written at
 * all.
 *
 * Asked before the run changes anything, so the common case leaves nothing
 * to undo. The freeze holds the same rule again as it composes and writes
 * (`onlyAsSuccessor`): a contract that ends in between refuses the run's own.
 */
export async function wouldWriteAFirstContract(
    contractFreeze: Pick<ContractFreezePort, 'hasContractInForce'> | null,
    tenantId: string,
    sub: Pick<SubscriptionUsageRecord, 'status'> & CancellationDates,
    now: Date,
): Promise<boolean> {
    if (!contractFreeze || sub.status === 'TRIAL') return false;
    return !(await hasContractToSucceed(contractFreeze, tenantId, sub, now));
}

/**
 * Freezes the successor contract after a change the platform wrote, where the
 * charge journal charges right without it.
 *
 * Non-fatal: the change is already written and stands, and a contract the
 * freeze could not write is logged. Only for a change the journal answers for
 * on its own — it writes the contract itself where the one in force misses a
 * running booking, or names another plan version than the one bound or another
 * rhythm (`SC-PRIC-145`), and it stops charging a booking when the booking
 * ends, whatever the contract says. A change of plan or version is written with its
 * contract (`writeWithItsContract`), and calls of the freeze that only log go
 * through here, so that is checked from the source. Without a freeze port
 * nothing is frozen and entitlements stay resolved from the version bound.
 *
 * Not logged where no contract is due: the subscription is over as this one
 * would begin, or it could only succeed one and none is in force.
 */
export async function freezeHealedByTheJournal(
    contractFreeze: ContractFreezePort | null,
    tenantId: string,
    terms: FrozenTerms,
    change: string,
    logger: Pick<Logger, 'error'>,
): Promise<void> {
    if (!contractFreeze) return;
    try {
        await contractFreeze.freezeOnPlanChange(
            tenantId,
            terms.plan,
            terms.cycle,
            terms.effectiveFrom,
            terms.endsAt,
            ...changeTermsOf(terms),
        );
    } catch (err) {
        if (!isNoneToSucceed(err)) {
            logger.error(
                `Contract freeze after ${change} failed (tenant ${tenantId}): ${String(err)}`,
            );
        }
    }
}

/**
 * Ends the frozen contract at `endsAt`, the moment the subscription's
 * cancellation lands.
 *
 * Non-fatal, as freezing is: the cancellation is already written, and a
 * contract the port could not end is logged. Ending one already ended there is
 * a no-op, so a repeat repairs rather than doubles. Without a freeze port there
 * is no contract to end.
 */
export async function endContractAfter(
    contractFreeze: ContractFreezePort | null,
    tenantId: string,
    endsAt: Date,
    cancellation: string,
    logger: Logger,
): Promise<void> {
    if (!contractFreeze) return;
    try {
        await contractFreeze.endOnCancellation(tenantId, endsAt);
    } catch (err) {
        logger.error(
            `Ending the contract for ${cancellation} failed (tenant ${tenantId}): ${String(err)}`,
        );
    }
}

/** What `terms` hands the freeze beside the plan and the moment, where anything. */
function changeTermsOf(terms: FrozenTerms): [ContractChangeTerms] | [] {
    const onlyAsSuccessor = terms.onlyAsSuccessor === true;
    if (terms.agreed) {
        return [
            onlyAsSuccessor ? { agreed: terms.agreed, onlyAsSuccessor } : { agreed: terms.agreed },
        ];
    }
    return onlyAsSuccessor ? [{ onlyAsSuccessor }] : [];
}
