import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    BookingLock,
    SubscriptionContractFreezeService,
    givenPlanCatalogSource,
} from '../dist/billing/index.js';
import { boundPlanVersion } from './helpers/subscription-fixtures.js';
import { discountsFromTheContract } from './helpers/discounts-as-charged.js';
import { NAMES_AS_WRITTEN } from './helpers/features-of-the-code.js';

// A frozen contract is the agreed service, and it ends when the subscription
// does — not when the customer says so.
//
// Those are months apart for an ordinary cancellation, and both mistakes are
// available. Leaving the contract active for ever outlives the agreement: the
// invoice side reads a live contract while entitlement resolution grants
// nothing. Terminating it on the spot does the opposite and is worse, because
// it takes effect the moment somebody DECLARES — the customer is still under
// contract, still paying, and the agreement has vanished from every lookup.
//
// The repository already asks its question as a window: `effectiveFrom <= asOf`
// and `effectiveUntil` null or after it. So a contract given an end in the
// future answers correctly on both sides of that date with nothing scheduled to
// flip it. This suite asserts findability rather than the status argument,
// because findability is what the invoice side actually reads.

const DAY = 86_400_000;
const ACTIVE_STATUSES = new Set(['active', 'scheduled']);

/** A store that answers `findActiveByTenantId` the way the adapter does. */
function contractStore() {
    const row = {
        id: 'c1',
        tenantId: 't1',
        status: 'active',
        effectiveFrom: new Date(Date.now() - 90 * DAY),
        effectiveUntil: null,
        lineItems: [],
        entitlementSnapshot: null,
    };
    const created = [];
    const onTransactions = [];
    return {
        row,
        created,
        onTransactions,
        async assertPartyFor() {},
        async create(data) {
            created.push(data);
            return { ...data, id: `c${created.length + 1}`, lineItems: [] };
        },
        async findActiveByTenantId(tenantId, asOf, tx) {
            onTransactions.push(['findActiveByTenantId', tx]);
            if (row.tenantId !== tenantId) return null;
            if (!ACTIVE_STATUSES.has(row.status)) return null;
            if (row.effectiveFrom > asOf) return null;
            if (row.effectiveUntil !== null && row.effectiveUntil <= asOf) return null;
            return row;
        },
        async list() {
            return [row];
        },
        async toEndAt(tenantId, endsAt, tx) {
            return this.findActiveByTenantId(tenantId, endsAt, tx);
        },
        async terminateAsRead(contract, data, tx) {
            onTransactions.push(['terminate', tx]);
            assert.equal(contract.id, row.id);
            row.effectiveUntil = data.effectiveUntil;
            if (data.status !== null) row.status = data.status;
            return row;
        },
        async writeSuccessor(previous, data, at) {
            if (previous) {
                assert.equal(previous.id, row.id);
                row.effectiveUntil = at;
                row.status = 'superseded';
            }
            return this.create(data);
        },
    };
}

/** The transaction the lock on t1's subscription hands out. */
const THE_LOCKS_TX = { holds: 'the lock on the subscription of t1' };

/**
 * The lock on t1's subscription, which ends at `endsAt` — or runs on, where
 * null —, as declared at `declaredAt`, the day before unless named, noting in `lockedReads` the transaction of each read under it. The
 * freeze ends the contract where the subscription ends as read there.
 */
function lockOn(endsAt, lockedReads = [], declaredAt = endsAt && new Date(endsAt.getTime() - DAY)) {
    const subscription = {
        id: 's1',
        tenantId: 't1',
        canceledAt: declaredAt,
        canceledEffectiveAt: endsAt,
    };
    const rows = {
        findByTenantId: async () => subscription,
        async findByTenantIdLocked(_tenantId, tx) {
            lockedReads.push(tx);
            return subscription;
        },
    };
    return new BookingLock({ run: (work) => work(THE_LOCKS_TX) }, rows, null, {
        ...NAMES_AS_WRITTEN,
        invalidateTenant() {},
    });
}

/** The freeze over `contracts`, for a subscription that ends at `endsAt`, or runs on. */
function service(contracts, endsAt = null, lockedReads = [], declaredAt = undefined) {
    return new SubscriptionContractFreezeService(
        givenPlanCatalogSource({
            schemaVersion: 1,
            app: { name: 'Demo App' },
            currency: 'EUR',
            vatRate: 19,
            plans: [],
        }),
        {
            computeContractLimits: async () => ({
                limits: { plan: 'PRO', quotas: {}, features: new Set() },
                leftOutBundleVersionIds: [],
            }),
            ...NAMES_AS_WRITTEN,
            invalidateTenant() {},
        },
        contracts,
        {
            loadBookedBundles: async () => ({ lineItems: [], bundleVersionIds: [] }),
            findBoundPlanVersion: async () =>
                boundPlanVersion({
                    id: 'PRO',
                    monthlyNet: 49,
                    yearlyNet: 490,
                    features: [],
                    quotas: {},
                }),
        },
        discountsFromTheContract(contracts),
        undefined,
        null,
        null,
        null,
        null,
        null,
        null,
        lockOn(endsAt, lockedReads, declaredAt),
    );
}

// @requirement SC-CANC-018 — The agreed contract ends when the subscription does, not when the customer declares
describe('a cancellation that lands at the end of the term', () => {
    const landsIn20Days = new Date(Date.now() + 20 * DAY);

    test('leaves the contract findable until that date', async () => {
        // The customer is still under it, and still paying for it.
        const contracts = contractStore();

        await service(contracts, landsIn20Days).endOnCancellation('t1', landsIn20Days);

        const today = await contracts.findActiveByTenantId('t1', new Date());
        assert.ok(today, 'the agreement vanished the moment it was declared');
    });

    test('and not one moment past it', async () => {
        const contracts = contractStore();

        await service(contracts, landsIn20Days).endOnCancellation('t1', landsIn20Days);

        const after = await contracts.findActiveByTenantId(
            't1',
            new Date(landsIn20Days.getTime() + 1),
        );
        assert.equal(after, null, 'the contract outlived the subscription');
    });
});

// @requirement SC-CANC-045 — Where nothing is left to run, the cancellation lands now, not on a day gone by
// @requirement SC-CANC-018 — The agreed contract ends when the subscription does, not when the customer declares
describe('a cancellation that lands at once', () => {
    test('ends the contract now, status and all', async () => {
        // Nothing left to run — a trial, or a term already over. There is no
        // window to keep open, and a row left `active` with an end in the past
        // is a state nobody should have to reason about.
        const contracts = contractStore();

        const now = new Date();

        await service(contracts, now, [], now).endOnCancellation('t1', now);

        assert.equal(contracts.row.status, 'terminated');
        assert.equal(await contracts.findActiveByTenantId('t1', new Date()), null);
    });
});

// The contract may be written long after the end: by a repeat, or some hours
// after the period a cancellation lands on. A run still makes under it what was
// due before that end, and finds it by its status and its days.
// @requirement SC-CANC-018 — The agreed contract ends when the subscription does, not when the customer declares
// @requirement SC-SUB-060 — A subscription continues on the replacement at the date it was told
describe('a contract ended after the end of its subscription', () => {
    const ended = new Date(Date.now() - DAY);

    for (const [what, declaredAt] of [
        ['declared a day before that end', new Date(ended.getTime() - DAY)],
        ['declared a millisecond before it', new Date(ended.getTime() - 1)],
        ['declared a millisecond after it', new Date(ended.getTime() + 1)],
        ['of which nothing says when it was declared', null],
    ]) {
        test(`${what}: in force until the end and not after, and not closed`, async () => {
            const contracts = contractStore();

            await service(contracts, ended, [], declaredAt).endOnCancellation('t1', ended);

            const at = (ms) => contracts.findActiveByTenantId('t1', new Date(ended.getTime() + ms));
            assert.equal(contracts.row.status, 'active');
            assert.deepEqual(contracts.row.effectiveUntil, ended);
            assert.deepEqual([(await at(-1))?.id, await at(0)], [contracts.row.id, null]);
        });
    }

    test('declared at that very moment: closed', async () => {
        const contracts = contractStore();

        await service(contracts, ended, [], ended).endOnCancellation('t1', ended);

        assert.equal(contracts.row.status, 'terminated');
    });
});

// @requirement SC-CANC-019 — Recording a cancellation is never blocked by something that follows it
describe('a tenant with no contract at all', () => {
    test('is not an error', async () => {
        // The premise: the port is optional and most installations have no
        // contracts. Ending nothing must stay quiet.
        const contracts = contractStore();
        contracts.row.tenantId = 'somebody-else';

        const now = new Date();

        await service(contracts, now).endOnCancellation('t1', now);

        assert.equal(contracts.row.effectiveUntil, null);
    });
});

// @requirement SC-MKT-020 — A contract agreed after a cancellation ends when that cancellation does
describe('a contract frozen after the cancellation', () => {
    // A plan change on a cancelled subscription is allowed, and every plan
    // change supersedes the contract with a fresh one. Left uncapped, that
    // successor loses the ending — the repair holds exactly until the next
    // change, which is the kind of fix that looks done and is not.
    const landsIn20Days = new Date(Date.now() + 20 * DAY);

    test('inherits the ending rather than starting open', async () => {
        const contracts = contractStore();
        const svc = service(contracts, landsIn20Days);

        await svc.endOnCancellation('t1', landsIn20Days);
        await svc.freezeOnPlanChange('t1', 'PRO', 'MONTHLY', new Date(), landsIn20Days);

        assert.deepEqual(contracts.created.at(-1)?.effectiveUntil, landsIn20Days);
    });

    test('while a subscription with no ending freezes open, as before', async () => {
        // The premise: the successor inherits an ending, it does not invent one.
        const contracts = contractStore();

        await service(contracts).freezeOnPlanChange('t1', 'PRO', 'MONTHLY', new Date(), null);

        assert.equal(contracts.created.at(-1)?.effectiveUntil, null);
    });
});

// @requirement SC-CANC-012 — Declaring the same cancellation twice does not move it
describe('a cancellation that was already recorded', () => {
    // Two ways to arrive here, and neither reaches the hook on the write path:
    // a row written before that hook existed, and a retry after the
    // subscription write succeeded while the non-fatal contract call did not.
    // Only the request that WINS the cancellation write runs the repair, so a
    // second attempt has to do it too or nothing ever will.
    test('is repaired on the next attempt rather than reported and left', async () => {
        const contracts = contractStore();

        // Nobody capped it: the contract is open, the cancellation is stored.
        assert.equal(contracts.row.effectiveUntil, null);

        const landsIn20Days = new Date(Date.now() + 20 * DAY);

        await service(contracts, landsIn20Days).endOnCancellation('t1', landsIn20Days);

        assert.notEqual(contracts.row.effectiveUntil, null);
    });
});

// @requirement SC-CANC-018 — The agreed contract ends when the subscription does, not when the customer declares
describe('the end a contract is given', () => {
    const landsIn20Days = new Date(Date.now() + 20 * DAY);

    test('is read from the subscription under the lock, and the contract read and ended on its transaction', async () => {
        const contracts = contractStore();
        const lockedReads = [];

        await service(contracts, landsIn20Days, lockedReads).endOnCancellation('t1', landsIn20Days);

        assert.deepEqual(lockedReads, [THE_LOCKS_TX]);
        assert.deepEqual(contracts.onTransactions, [
            ['findActiveByTenantId', THE_LOCKS_TX],
            ['terminate', THE_LOCKS_TX],
        ]);
    });

    test('is none where the subscription records no end any more, and the contract runs on', async () => {
        // Started again between the call's write and its contract: what the
        // subscription says when the contract is written is what counts.
        const contracts = contractStore();

        await service(contracts, null).endOnCancellation('t1', landsIn20Days);

        assert.deepEqual([contracts.row.effectiveUntil, contracts.row.status], [null, 'active']);
    });
});
