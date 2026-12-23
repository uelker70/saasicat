import type { SubscriptionUsageRecord } from '@saasicat/core';

import { subscriptionHasEnded } from '../entitlement/landed-cancellation.js';

/** What of a subscription says whether a contract has to say what it costs. */
export type SubscriptionStanding = Pick<
    SubscriptionUsageRecord,
    'status' | 'isPilot' | 'trialEndsAt' | 'canceledAt' | 'canceledEffectiveAt'
>;

const DAY_MS = 86_400_000;

/**
 * How long a trial that ran out is left to the application, which decides
 * whether it converts or ends. It does so in a run of its own, commonly once a
 * day, so a trial that ran out since the last one is no finding; the second day
 * is for a run that failed.
 */
const DAYS_TO_DECIDE_ON_A_TRIAL = 2;

/**
 * Whether a subscription is one its subscriber has to pay for at `now`, so that
 * a contract has to say what it costs. A pilot and a trial cost nothing, one
 * that waits for the sales team has nothing agreed yet, and one that ended is
 * paid no more; a cancellation still ahead leaves it paid until it lands. A
 * trial that ran out keeps what it grants until the application converts or
 * ends it, so one nobody decided on is used for nothing.
 *
 * Everything else counts, a status this list does not know as well: a
 * subscription shown without need is looked at once, one left out is charged
 * by nobody and said by nobody.
 */
export function needsAContract(subscription: SubscriptionStanding, now: Date): boolean {
    if (subscription.isPilot || subscriptionHasEnded(subscription, now)) return false;
    if (subscription.status === 'TRIAL') return isUndecidedTrial(subscription, now);
    return subscription.status !== 'PENDING_SALES';
}

function isUndecidedTrial({ trialEndsAt }: SubscriptionStanding, now: Date): boolean {
    if (trialEndsAt === null) return false;
    return now.getTime() - trialEndsAt.getTime() >= DAYS_TO_DECIDE_ON_A_TRIAL * DAY_MS;
}
