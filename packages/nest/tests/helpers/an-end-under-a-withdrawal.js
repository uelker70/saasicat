// A withdrawal the tenant of `a-change-through-its-routes.js` was told of, and
// the end at once it lets them declare.

import { DECEMBER, JANUARY } from './a-change-composed-ahead.js';

const CONFIRMED = { by: 'web:admin@t1.example:tenant-self-service' };

/**
 * `tenant`, told that `featureKey` is withdrawn from `from`, January unless
 * named: `endsIt()` ends the subscription for it, or its first add-on where
 * `endsAddOn`, and `showsIt()` is what the question before it says.
 * `reductionNet` is what the notice takes off its price: left out, a line of
 * nothing the contract still misses, and with `null` none.
 */
export function endsAtOnceUnder(
    tenant,
    { featureKey, endsAddOn = false, from = JANUARY, reductionNet },
) {
    const { account, endsAtOnce } = tenant;
    const subscriptionBundleId = endsAddOn ? account.bookings[0].id : null;
    account.toldOfWithdrawal({
        id: 'fw-1',
        featureKey,
        effectiveFrom: from,
        announcedAt: from < DECEMBER ? from : DECEMBER,
        liftedFrom: null,
        liftedAt: null,
    });
    Object.assign(account.told.at(-1).content, {
        tenantId: 't1',
        lines: [{ subscriptionBundleId, reductionNet }],
    });
    return {
        ...tenant,
        showsIt: () => endsAtOnce.preview('t1', 'fw-1', subscriptionBundleId, new Date()),
        endsIt: () => endsAtOnce.end('t1', 'fw-1', subscriptionBundleId, new Date(), CONFIRMED),
    };
}
