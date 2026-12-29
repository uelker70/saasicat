// What the contract in force misses of a subscription that runs, and the
// contract the account writes for it.
//
// The account is read without the lock on the subscription, and a tenant or
// another run may change plan, take a newer version or book an add-on while it
// is: the subscription read then names what the contracts read a moment later
// no longer do, and nothing is missing at all. So that reading only says that a
// closer look is due, and where nothing is missing no lock is taken. What is
// missing is read again as the contract is composed, and the contract is
// written under the lock while all of it still stands (`BookingLock`), or not
// at all. A contract written over the one a change has just written would send
// the subscriber a second confirmation, and lose what only that one records,
// such as a price held until a date (`SC-PRIC-157`).

import type { Logger } from '@nestjs/common';
import type {
    BillingCycle,
    ContractAgreement,
    SubscriptionBundleRecord,
    SubscriptionContractRecord,
    SubscriptionNoticeRecord,
    SubscriptionUsageRecord,
    TransactionContext,
} from '@saasicat/core';

import { cancellationHasLanded } from '../../entitlement/landed-cancellation.js';
import { latestAgreementOf } from '../../subscription-contract/contract-agreement.js';
import { isNoneToSucceed } from '../../subscription-contract/subscription-contract.service.js';
import { untilItsContractHolds } from '../a-change-a-run-makes.js';
import type { BookingLock } from '../booking-lock.js';
import type { ContractFreezePort, ContractOfAChange } from '../contract-freeze.tokens.js';
import {
    composeTheContract,
    ContractNotWritten,
    RefusedByItsContract,
    writeTheContract,
} from '../contract-of-a-change.js';
import { coveredAddOnEndsOf, type CoveredAddOnEnd } from '../covered-add-on-lines.js';
import { intendedContractOf } from '../freeze-contract-after.js';
import {
    bookingsTheContractMisses,
    contractNamingAnotherPlan,
    endsNoContractNames,
} from './charge-derivation.js';

/** The records an account is compared with its contracts by, as the account reads them. */
export interface WhatRuns {
    readonly subscription: SubscriptionUsageRecord;
    readonly bookings: readonly SubscriptionBundleRecord[];
    readonly told: readonly SubscriptionNoticeRecord[];
}

type ContractInForce = Pick<SubscriptionContractRecord, 'effectiveFrom'>;

/** What the contract in force misses of `WhatRuns`. */
interface MissedByTheContract {
    readonly bookings: readonly SubscriptionBundleRecord[];
    /** The contract in force, where it names another version than the one bound, or another rhythm. */
    readonly stale: ContractInForce | null;
    /** The ends of add-ons by a change that no contract names. */
    readonly ends: readonly CoveredAddOnEnd[];
}

/**
 * What the contract in force at `at` misses of what runs then: a running
 * booking, the plan version bound or the rhythm billed in, or the end of a
 * booking by a change made since it took effect. What is bound and billed is
 * compared as of `readAt`, when it was read, though the account may be brought
 * up to an earlier `at`. Null where it misses nothing, and where no contract is
 * written for it: in a trial, and once the subscription has ended.
 */
export function whatTheContractMisses(
    { subscription, bookings, told }: WhatRuns,
    contracts: readonly SubscriptionContractRecord[],
    { at, readAt }: { readonly at: Date; readonly readAt: Date },
): MissedByTheContract | null {
    if (subscription.status === 'TRIAL' || cancellationHasLanded(subscription, at)) return null;
    const missed = {
        bookings: bookingsTheContractMisses(contracts, bookings, at),
        stale: contractNamingAnotherPlan(
            contracts,
            {
                planVersionId: subscription.planVersion?.id ?? null,
                // SAFETY: the column behind it is the `BillingCycle` enum in the canonical schema.
                billingCycle: subscription.billingCycle as BillingCycle,
            },
            readAt,
        ),
        ends: endsNoContractNames(contracts, bookings, coveredAddOnEndsOf(told), at),
    };
    const isComplete =
        missed.bookings.length === 0 && missed.stale === null && missed.ends.length === 0;
    return isComplete ? null : missed;
}

/** An account as it is looked at again: what runs, and its contracts. */
export interface AccountLookedAt {
    readonly runs: WhatRuns;
    readonly contracts: readonly SubscriptionContractRecord[];
}

/** What the contract that is missing is written with. */
export interface WritesWhatIsMissed {
    readonly freeze: ContractFreezePort;
    readonly lock: Pick<BookingLock, 'decideUntilItHolds'>;
    readonly logger: Pick<Logger, 'error'>;
}

/** The contract that is missing, composed, or why it could not be, which counts once all it was read from stands. */
type ContractDecided =
    | {
          readonly contract: ContractOfAChange | null;
          readonly agreed: ContractAgreement | undefined;
      }
    | { readonly failure: unknown };

/**
 * Writes the contract the one in force misses, in its place, for the account
 * of `tenantId` that was found to miss something at `at` as read at `readAt`;
 * `look` reads that account again. Nothing where that finds nothing missing any
 * more, or no subscription; where what it reads moved at each of
 * `BOOKING_ATTEMPTS` looks, which is the next run's to see; and where no contract
 * in force at `at` can be succeeded any more, since it ended or a change took
 * its place meanwhile: this one is written in nobody's place and would conclude
 * one the subscriber never did (`SC-SUB-055`). A failure is logged and not
 * thrown: the rest is charged, and the next run tries again.
 */
export async function writeWhatTheContractMisses(
    { freeze, lock, logger }: WritesWhatIsMissed,
    tenantId: string,
    { at, readAt }: { readonly at: Date; readonly readAt: Date },
    look: () => Promise<AccountLookedAt | null>,
): Promise<void> {
    const decide = async (): Promise<ContractDecided | null> => {
        const account = await look();
        if (!account) return null;
        const missed = whatTheContractMisses(account.runs, account.contracts, { at, readAt });
        return (
            missed && composed(freeze, tenantId, account.runs.subscription, missed, { at, readAt })
        );
    };
    const write = async (decided: ContractDecided | null, tx: TransactionContext) => {
        if (!decided) return;
        if ('failure' in decided) throw decided.failure;
        await writeTheContract(freeze, decided.contract, tx, decided.agreed);
    };
    try {
        await untilItsContractHolds(() => lock.decideUntilItHolds(tenantId, at, decide, write));
    } catch (error) {
        if (isNoneToSucceed(error)) return;
        const thrown = error instanceof ContractNotWritten ? error.error : error;
        logger.error(
            `Contract freeze after what the contract in force misses failed (tenant ${tenantId}): ` +
                String(thrown),
        );
    }
}

/** The contract for `missed`, on the plan `subscription` is on, as the change that left it out would have written it. */
async function composed(
    freeze: ContractFreezePort,
    tenantId: string,
    subscription: SubscriptionUsageRecord,
    { bookings, stale }: MissedByTheContract,
    { at, readAt }: { readonly at: Date; readonly readAt: Date },
): Promise<ContractDecided> {
    const from = stale ? changeMissedFrom(stale, subscription, readAt) : at;
    const bound = subscription.planVersion;
    try {
        const contract = await composeTheContract(
            freeze,
            tenantId,
            {
                plan: bound.planId,
                // The version bound stays, and nothing ends or moves with it.
                planVersionId: null,
                boundAt: from,
                addOnsEnding: [],
                addOnsEndAt: from,
                addOnsLeftOut: [],
                addOnMoved: null,
                terms: null,
                // Written in nobody's place: it takes that of the contract in
                // force, or is not written.
                onlyAsSuccessor: true,
            },
            intendedContractOf(subscription, from),
        );
        const named = contract?.next.originalPlanVersionId;
        if (contract && named !== bound.id) {
            // Where none can be read as bound, the freeze names the one on sale.
            throw new Error(
                `The subscription is bound to plan version '${bound.id}', and the contract would ` +
                    `name '${named}'.`,
            );
        }
        // What the subscriber agreed to by the latest of the bookings missed,
        // as the contract of that booking would have recorded.
        return { contract, agreed: latestAgreementOf(bookings) };
    } catch (error) {
        return { failure: error instanceof RefusedByItsContract ? error.refusal : error };
    }
}

/**
 * When the change the contract in force misses took effect, as far as the
 * records tell: the window it opened, where that began after the contract —
 * onboarding and a scheduled change open one at the moment they are written —
 * and otherwise now. The contract written for it then prices the window the
 * change opened, at the version it bound, and not the one it left. The row still
 * holds that window at a renewal that comes late, because a renewal charges
 * before it moves the window.
 */
function changeMissedFrom(
    stale: ContractInForce,
    subscription: SubscriptionUsageRecord,
    now: Date,
): Date {
    const opened = subscription.currentPeriodStart;
    return opened !== null && opened > stale.effectiveFrom && opened <= now ? opened : now;
}
