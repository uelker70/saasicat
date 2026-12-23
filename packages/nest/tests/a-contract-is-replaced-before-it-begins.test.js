// A contract concluded ahead of its start is written again from that start when
// the add-ons booked beside it change. The one before it ends as it begins: it
// binds nobody on any day, so it is due no confirmation, and the customer is
// sent the one of the contract that holds. What the contract grants moves with
// its lines, and what the application recorded beyond them stays.

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { START, aTenantWithAContractAhead } from './helpers/a-contract-ahead.js';
import { utc } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';

const DAY_AFTER = utc('2026-11-17');

/** Every supersession the store is asked for from here on. */
function supersessionsOf({ account }) {
    const asked = [];
    const { supersede } = account.contracts;
    account.contracts.supersede = function record(id, data, tx) {
        asked.push(data);
        return supersede.call(this, id, data, tx);
    };
    return asked;
}

/** The booking of `version`, as the store holds it, and the contract that follows it. */
async function booksAndFollows({ account, contractsAhead }, version, fields = {}) {
    account.book({ bundleVersionId: version.id, startedAt: new Date(), ...fields });
    return contractsAhead.followAfterwards('t1', account.subscription.id);
}

/** Records `snapshot` on the contract as the application would have when it was concluded. */
function recording(tenant, snapshot) {
    const [contract] = tenant.account.contracts.byId.values();
    contract.entitlementSnapshot = { plan: 'STANDARD', ...snapshot };
}

describe('the confirmation', () => {
    test('of a contract replaced before it begins is due no more', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const asked = supersessionsOf(tenant);

        await booksAndFollows(tenant, ADD_ONS.calendar);

        assert.deepEqual(asked, [
            { tenantId: 't1', at: START, readEffectiveUntil: null, confirmationDue: false },
        ]);
    });

    test('of a contract that ran is left as it is', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const contract = await tenant.standing();
        tenant.at(DAY_AFTER);
        const asked = supersessionsOf(tenant);
        const next = { ...tenant.contracts.dataOf(contract), effectiveFrom: DAY_AFTER };

        await tenant.contracts.writeSuccessor(contract, next, DAY_AFTER);

        assert.deepEqual(asked, [{ tenantId: 't1', at: DAY_AFTER, readEffectiveUntil: null }]);
    });
});

describe('a contract that cannot be replaced before it begins', () => {
    /** Replaces `contract` by itself, with `changes`. */
    const replace = ({ contracts }, contract, changes = {}) =>
        contracts.replaceBeforeItBegins(
            contract,
            { ...contracts.dataOf(contract), ...changes },
            {},
        );

    test('has begun: it is what was charged for its days', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const contract = await tenant.standing();
        tenant.at(START);

        await assert.rejects(
            replace(tenant, contract),
            (error) => error.getStatus() === 409 && isChanged(error),
        );

        assert.deepEqual(await tenant.all(), [contract]);
    });

    test('was replaced since it was read', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        const contract = await tenant.standing();
        await booksAndFollows(tenant, ADD_ONS.calendar);
        const before = await tenant.all();

        await assert.rejects(replace(tenant, contract), isChanged);

        assert.deepEqual(await tenant.all(), before);
    });

    for (const [what, changes] of [
        ['would begin on another day', { effectiveFrom: DAY_AFTER }],
        ['would be another tenant’s', { tenantId: 't2' }],
    ]) {
        test(what, async (t) => {
            const tenant = await aTenantWithAContractAhead(t);
            const contract = await tenant.standing();

            await assert.rejects(replace(tenant, contract, changes), /the same tenant/);

            assert.deepEqual(await tenant.all(), [contract]);
        });
    }

    const isChanged = (error) => error.response?.code === 'SUBSCRIPTION_CONTRACT_CHANGED';
});

describe('what the contract grants', () => {
    /** Two quotas: `users` from the plan, 5; `storageGb` from the add-on, 50. */
    const grantsAfterBooking = async (t, recorded, version = ADD_ONS.storage) => {
        const tenant = await aTenantWithAContractAhead(t);
        recording(tenant, recorded);
        await booksAndFollows(tenant, version);
        const { quotas, features } = (await tenant.standing()).entitlementSnapshot;
        return { quotas, features };
    };

    test('gains what the add-on brings', async (t) => {
        assert.deepEqual(
            await grantsAfterBooking(t, { quotas: { users: 5 }, features: ['DASHBOARD'] }),
            { quotas: { users: 5, storageGb: 50 }, features: ['DASHBOARD'] },
        );
    });

    test('keeps what the application granted beyond the lines', async (t) => {
        assert.deepEqual(
            await grantsAfterBooking(t, {
                quotas: { users: 12, storageGb: 3 },
                features: ['DASHBOARD', 'BETA'],
            }),
            { quotas: { users: 12, storageGb: 53 }, features: ['DASHBOARD', 'BETA'] },
        );
    });

    test('stays unlimited where it was', async (t) => {
        assert.deepEqual(
            await grantsAfterBooking(t, {
                quotas: { users: 5, storageGb: -1 },
                features: ['DASHBOARD'],
            }),
            { quotas: { users: 5, storageGb: -1 }, features: ['DASHBOARD'] },
        );
    });

    test('loses what the add-on brought when it goes, and nothing beyond it', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        recording(tenant, { quotas: { users: 5, storageGb: 3 }, features: ['DASHBOARD', 'BETA'] });
        await booksAndFollows(tenant, ADD_ONS.storage);
        tenant.account.bookings[0].canceledEffectiveAt = new Date();

        await tenant.contractsAhead.followAfterwards('t1', tenant.account.subscription.id);

        const { quotas, features } = (await tenant.standing()).entitlementSnapshot;
        assert.deepEqual(
            { quotas, features },
            {
                quotas: { users: 5, storageGb: 3 },
                features: ['DASHBOARD', 'BETA'],
            },
        );
    });

    test('leaves out an add-on that ends after the contract begins, and takes it in again when it runs on', async (t) => {
        const tenant = await aTenantWithAContractAhead(t);
        await booksAndFollows(tenant, ADD_ONS.storage, { canceledEffectiveAt: DAY_AFTER });
        const leftOut = (await tenant.standing()).entitlementSnapshot;
        tenant.account.bookings[0].canceledEffectiveAt = null;

        await tenant.contractsAhead.followAfterwards('t1', tenant.account.subscription.id);

        const again = (await tenant.standing()).entitlementSnapshot;
        assert.deepEqual(
            [leftOut.quotas, leftOut.leftOutBundleVersionIds],
            [{ users: 5 }, ['bv-storage']],
        );
        assert.deepEqual(
            [again.quotas, again.leftOutBundleVersionIds],
            [{ users: 5, storageGb: 50 }, undefined],
        );
    });
});

test('an add-on that ends the moment the contract begins has no line; a moment later it has', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);
    await booksAndFollows(tenant, ADD_ONS.calendar, { canceledEffectiveAt: START });
    assert.equal((await tenant.standing()).lineItems.length, 1);

    tenant.account.bookings[0].canceledEffectiveAt = new Date(START.getTime() + 1);
    await tenant.contractsAhead.followAfterwards('t1', tenant.account.subscription.id);

    assert.equal((await tenant.standing()).lineItems.length, 2);
});

test('a contract that says so already is not written again', async (t) => {
    const tenant = await aTenantWithAContractAhead(t);
    await booksAndFollows(tenant, ADD_ONS.calendar);
    const before = await tenant.all();

    const isThere = await tenant.contractsAhead.followAfterwards(
        't1',
        tenant.account.subscription.id,
    );

    assert.equal(isThere, true);
    assert.deepEqual(await tenant.all(), before);
});

test('without a contract ahead there is nothing to follow', async (t) => {
    const tenant = await aTenantWithAContractAhead(t, { offer: null });

    assert.equal(await booksAndFollows(tenant, ADD_ONS.calendar), false);

    assert.deepEqual(await tenant.all(), []);
});
