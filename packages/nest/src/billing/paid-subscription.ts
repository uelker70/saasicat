import type { SubscriptionUsageRecord } from '@saasicat/core';

import { subscriptionHasEnded } from '../entitlement/landed-cancellation.js';

/** What of a subscription says whether it is one its subscriber pays for. */
export type SubscriptionStanding = Pick<
    SubscriptionUsageRecord,
    'status' | 'isPilot' | 'canceledAt' | 'canceledEffectiveAt'
>;

/**
 * Whether a subscription is one its subscriber pays for at `now`, so that a
 * contract has to say what it costs. A pilot and a trial cost nothing, one
 * that waits for the sales team has nothing agreed yet, and one that ended is
 * paid no more; a cancellation still ahead leaves it paid until it lands.
 *
 * Everything else counts as paid, a status this list does not know as well: a
 * subscription shown without need is looked at once, one left out is charged
 * by nobody and said by nobody.
 */
export function isPaidSubscription(subscription: SubscriptionStanding, now: Date): boolean {
    if (subscription.isPilot) return false;
    if (subscription.status === 'TRIAL' || subscription.status === 'PENDING_SALES') return false;
    return !subscriptionHasEnded(subscription, now);
}
