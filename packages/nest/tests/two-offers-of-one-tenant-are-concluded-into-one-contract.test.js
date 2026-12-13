// A tenant in its trial concludes two different checkout offers at the same
// moment, from two tabs. Neither sees the other's contract before it commits,
// so the question whether one runs already is asked under the lock on the
// tenant's subscription: the second waits there, and is refused by what the
// first wrote.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    anOfferFor,
    concludedFor,
    startingTheSubscription,
} from './helpers/offer-for-a-tenant-that-ended.js';
import { assertWaited, race, rowLocks, rowsUnder, runnerOf } from './helpers/row-locks.js';
import { RETURN_AT, aTenantThatEnded, contractsOf } from './helpers/subscription-return.js';

const IN_ITS_TRIAL = {
    status: 'TRIAL',
    startedAt: new Date('2026-10-01T08:00:00.000Z'),
    trialEndsAt: RETURN_AT,
    canceledAt: null,
    canceledEffectiveAt: null,
};

/** An open offer of `tenant`, concluded by `who` under the lock of `locks` on its subscription. */
async function offerConcludedBy(tenant, locks, who) {
    const { offers, offer, statusOf } = await anOfferFor(tenant, {
        transactions: runnerOf(locks, who, () => {}, tenant.transactions),
        subscriptionRows: rowsUnder(locks, async () => structuredClone(tenant.subscription.row)),
    });
    const run = () =>
        offers.conclude(
            offer.id,
            concludedFor(RETURN_AT),
            startingTheSubscription(tenant, RETURN_AT),
        );
    return { who, run, statusOf };
}

// @requirement SC-MKT-034 — A tenant's checkout offers conclude one first contract, never a second beside it
describe('two offers concluded for one tenant at the same moment', () => {
    test('become one contract: the second waits for the first, and is refused beside it', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: RETURN_AT });
        const tenant = await aTenantThatEnded({ ended: false, row: IN_ITS_TRIAL });
        const locks = rowLocks();
        const first = await offerConcludedBy(tenant, locks, 'first tab');
        const second = await offerConcludedBy(tenant, locks, 'second tab');

        const [concluded, refused] = await race(locks, first, second);

        assertWaited(locks, 'second tab', 'first tab');
        assert.equal(concluded.status, 'fulfilled', concluded.reason?.message);
        assert.equal(refused.reason?.response?.code, 'CHECKOUT_OFFER_CONTRACT_IN_FORCE');
        assert.equal(refused.reason.response.params.contractId, concluded.value.contract.id);
        assert.deepEqual(
            (await contractsOf(tenant)).map((contract) => contract.id),
            [concluded.value.contract.id],
        );
        assert.deepEqual([first.statusOf(), second.statusOf()], ['consumed', 'open']);
    });
});
