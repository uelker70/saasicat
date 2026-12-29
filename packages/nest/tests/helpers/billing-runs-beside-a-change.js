// A billing run beside a change the tenant of `a-change-through-its-routes.js`
// makes on 16 November: before it is written, after it, and halfway through as
// it is — the account has read the subscription, and the contracts not yet.
// Whichever it is, the months cost what they cost without one.

import assert from 'node:assert/strict';

import { CHANGE } from './a-change-composed-ahead.js';

const A_MOMENT = 5;

export const aMomentLater = (tenant) => tenant.at(new Date(Date.now() + A_MOMENT));

/** Runs the account while it has read the subscription and not yet the contracts, with `work` in between. */
export async function chargedAround(tenant, work, now) {
    const { contracts } = tenant.account;
    const list = contracts.list.bind(contracts);
    let pending = work;
    contracts.list = async (...args) => {
        // The account asks for every contract, the lock for those running.
        const meanwhile = args[0].runningFrom ? null : pending;
        if (meanwhile) pending = null;
        await meanwhile?.();
        return list(...args);
    };
    await tenant.account.charge(now);
    assert.equal(pending, null, 'premise: the run read the contracts after the change');
}

/** By name, what runs beside a change of `tenant` that `make()` makes. */
export const BILLING_RUNS = {
    'no billing run beside it': (tenant, make) => make(),
    'a billing run before it is written': async (tenant, make) => {
        tenant.beforeTheLock(() => tenant.account.charge(new Date()));
        await make();
    },
    'a billing run after it': async (tenant, make) => {
        await make();
        aMomentLater(tenant);
        await tenant.account.charge(new Date());
    },
    'a billing run that read the subscription before it and the contracts after': (tenant, make) =>
        chargedAround(tenant, make, CHANGE),
    'such a run whose time is later than the change': (tenant, make) =>
        chargedAround(
            tenant,
            async () => {
                await make();
                aMomentLater(tenant);
            },
            new Date(CHANGE.getTime() + A_MOMENT),
        ),
};
