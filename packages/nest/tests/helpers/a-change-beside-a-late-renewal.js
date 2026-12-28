// The tenant of `a-change-through-its-routes.js` on STANDARD at 49 a month,
// acting once a period is over, with the application's renewal job at that
// moment before the act or after it.

import { toCents } from '@saasicat/core';

import { aTenantChangingItsPlan } from './a-change-through-its-routes.js';
import { utc } from './charge-journal.js';

export const RENEWAL_FIRST = 'the renewal first';
export const CHANGE_FIRST = 'the change first';
export const EITHER_ORDER = [RENEWAL_FIRST, CHANGE_FIRST];

/** What the account holds in all, net, of the entries `counts` picks. */
export const owedOf = (account, counts = () => true) =>
    account.ledger.rows.filter(counts).reduce((cents, row) => cents + toCents(row.amountNet), 0) /
    100;

/**
 * The tenant on STANDARD since `startedAt`, acting at `now` through `act`,
 * with the renewal job at that moment before or after it. `before(tenant)` is
 * what it lived earlier.
 */
export async function actingAt(
    t,
    { startedAt = utc('2026-11-01'), cycle, now, options, before = async () => {} },
    order,
    act,
) {
    const tenant = await aTenantChangingItsPlan(t, {
        startedAt,
        cycle,
        heals: true,
        ...options,
    });
    await before(tenant);
    tenant.at(now);
    if (order === RENEWAL_FIRST) await tenant.account.renew(now);
    const shown = await act(tenant);
    await tenant.account.renew(now);
    return { shown, account: tenant.account, tenant };
}
