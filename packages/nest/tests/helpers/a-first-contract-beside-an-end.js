// The first contract of a subscription at the moment that subscription ends
// (`SC-SUB-063`): an add-on is booked, the contract that follows it is composed,
// and the end is written before the contract is, while it is, or after. No
// contract ran to carry the end to whoever writes this one, so what decides is
// the lock on the subscription both are written under. Run over the in-memory
// ports here and over both shipped adapters against PostgreSQL in theirs, since
// only a database shows that the end waits, and that a contract whose write
// fails leaves nothing.
//
// `installation` is the one of `a-contract-ends-with-its-subscription.js`.

import assert from 'node:assert/strict';

import { givenPlanCatalogSource } from '../../dist/billing/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';
import { aContractFreeze } from './a-contract-freeze.js';
import { aContractInForce, partiesOf } from './a-contract-ends-with-its-subscription.js';
import { withPort } from './a-return-beside-a-deletion.js';
import { discountsFromTheContract } from './discounts-as-charged.js';
import { NOTHING_CACHED } from './subscription-bundle-routes.js';
import { CATALOG, TENANT, V3 } from './subscription-return.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const DAY_MS = 86_400_000;

/** The contract service over `installation`, every contract with its one subscriber. */
export function contractServiceOver({ ports, subscribers }) {
    return new SubscriptionContractService(
        ports.contracts,
        {
            requireForTenant: () => subscribers.findByTenantId(TENANT),
            contractPartyFor: async () => ({
                parties: await partiesOf(subscribers),
                origin: null,
            }),
        },
        ports.transactions,
    );
}

/** The freeze over `installation`: the subscription is on STANDARD, nothing booked beside it. */
export function firstContractsOver(installation) {
    const { ports } = installation;
    const contracts = contractServiceOver(installation);
    return aContractFreeze({
        catalogs: givenPlanCatalogSource(CATALOG),
        entitlements: {
            ...NOTHING_CACHED,
            computeContractLimits: async () => ({
                limits: { plan: V3.planId, quotas: {}, features: new Set(V3.features) },
                leftOutBundleVersionIds: [],
            }),
        },
        contracts,
        source: {
            findBoundPlanVersion: async () => V3,
            loadBookedBundles: async () => ({ lineItems: [], bundleVersionIds: [] }),
        },
        discounts: discountsFromTheContract(contracts),
        plans: { findVersionById: async () => V3 },
        subscriptionRows: ports.lockedSubscriptions,
        transactions: ports.transactions,
    });
}

/** The first contract of the tenant from `from`, written by a caller that read no end, followed. */
const writingTheFirst = (installation, from) =>
    followed(
        firstContractsOver(installation).freezeOnPlanChange(
            TENANT,
            V3.planId,
            'MONTHLY',
            from,
            null,
        ),
    );

/** Ends the subscription at once at `at`, as its row then stands. */
const endedAt = (at) => ({ status: 'CANCELED', canceledAt: at, canceledEffectiveAt: at });

/** The tenant's contracts, each as `[from, until, status]`. */
const contractsKept = async ({ ports }) =>
    (await ports.contracts.list({ tenantId: TENANT })).map((contract) => [
        contract.effectiveFrom.getTime(),
        contract.effectiveUntil?.getTime() ?? null,
        contract.status,
    ]);

/** What a return and a deletion ask: nothing of the tenant runs from `at` on. */
const assertNothingRunsFrom = async (installation, at) =>
    assert.equal(
        await contractServiceOver(installation).runningFrom(TENANT, at),
        null,
        'a contract runs past the end of its subscription',
    );

/**
 * The subscription is written to `columns` between the moment its first
 * contract from `from` is composed and the moment that has the lock; what the
 * contract came to.
 */
async function writtenOnceTheRowMoved(installation, from, columns) {
    const locking = stoppedBefore(installation.ports.transactions, 'run');
    const writing = writingTheFirst(withPort(installation, 'transactions', locking.port), from);
    await untilStopped(locking, writing);
    await installation.updates(columns).finally(locking.goOn);
    return writing.outcome;
}

/** How long the end lies before the start of the contract, in milliseconds. */
export const ENDS_BY_ITS_START = { 'a moment before': 1, 'at the very moment of': 0 };

/** The subscription is over as its first contract would begin: none is written. */
export async function assertNoneForASubscriptionThatIsOver(installation, earlier) {
    const from = new Date();
    const endsAt = new Date(from.getTime() - earlier);

    const { error } = await writtenOnceTheRowMoved(installation, from, endedAt(endsAt));

    const refusal = error?.getResponse?.();
    assert.equal(refusal?.code, 'SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED', String(error));
    assert.deepEqual(refusal.params, { tenantId: TENANT, at: from.toISOString() });
    assert.deepEqual(await contractsKept(installation), []);
}

/**
 * The subscription ended at once a moment after its first contract begins: the
 * contract is written for that moment and `terminated`, as the end would have
 * left it had the contract come first.
 */
export async function assertItEndsWithAnEndAtOnce(installation) {
    const from = new Date(Date.now() - 1);
    const endsAt = new Date(from.getTime() + 1);

    const { error } = await writtenOnceTheRowMoved(installation, from, endedAt(endsAt));

    assert.ifError(error);
    assert.deepEqual(await contractsKept(installation), [
        [from.getTime(), endsAt.getTime(), 'terminated'],
    ]);
    await assertNothingRunsFrom(installation, endsAt);
}

/** The subscription is cancelled for a day ahead: its first contract runs until then. */
export async function assertItEndsOnTheDayACancellationLands(installation) {
    const from = new Date();
    const landsAt = new Date(from.getTime() + 21 * DAY_MS);

    const { error } = await writtenOnceTheRowMoved(installation, from, {
        canceledAt: from,
        canceledEffectiveAt: landsAt,
    });

    assert.ifError(error);
    assert.deepEqual(await contractsKept(installation), [
        [from.getTime(), landsAt.getTime(), 'active'],
    ]);
    await assertNothingRunsFrom(installation, landsAt);
}

/**
 * The cancellation the contract was composed for is withdrawn: it runs on, as
 * the subscription does.
 */
export async function assertItRunsOnWhereTheCancellationIsWithdrawn(installation) {
    const from = new Date();
    await installation.updates({
        canceledAt: from,
        canceledEffectiveAt: new Date(from.getTime() + 21 * DAY_MS),
    });

    const { error } = await writtenOnceTheRowMoved(installation, from, {
        canceledAt: null,
        canceledEffectiveAt: null,
    });

    assert.ifError(error);
    assert.deepEqual(await contractsKept(installation), [[from.getTime(), null, 'active']]);
}

/** The contract has the lock first: the end waits for it, and ends it. */
export async function assertAnEndWaitsForTheFirstContract(installation) {
    const from = new Date(Date.now() - 1);
    const endsAt = new Date(from.getTime() + 1);
    const creating = stoppedBefore(installation.ports.contracts, 'create');

    const writing = writingTheFirst(withPort(installation, 'contracts', creating.port), from);
    await untilStopped(creating, writing);
    const ending = followed(installation.updates(endedAt(endsAt)));
    // Let through either way, or its transaction would stay open.
    await assertWaits(ending, 'the end').finally(creating.goOn);
    assert.ifError((await writing.outcome).error);
    assert.ifError((await ending.outcome).error);
    await firstContractsOver(installation).endOnCancellation(TENANT, endsAt);

    assert.deepEqual(await contractsKept(installation), [
        [from.getTime(), endsAt.getTime(), 'terminated'],
    ]);
}

/**
 * Two changes write the tenant's first contract, the later a moment after the
 * earlier and composed while that one is being written: the later waits, finds
 * it and succeeds it, so that one runs.
 */
export async function assertTheSecondOfTwoSucceedsTheFirst(installation) {
    const from = new Date();
    const later = new Date(from.getTime() + 5);
    const creating = stoppedBefore(installation.ports.contracts, 'create');

    const first = writingTheFirst(withPort(installation, 'contracts', creating.port), from);
    await untilStopped(creating, first);
    const second = writingTheFirst(installation, later);
    await assertWaits(second, 'the second contract').finally(creating.goOn);

    assert.ifError((await first.outcome).error);
    assert.ifError((await second.outcome).error);
    const kept = await contractsKept(installation);
    assert.deepEqual(
        kept.sort(([one], [other]) => one - other),
        [
            [from.getTime(), later.getTime(), 'superseded'],
            [later.getTime(), null, 'active'],
        ],
    );
}

/**
 * The tenant came back while the contract of a change made before the end was
 * on its way: the contract of the return runs, and none is written beside it.
 */
export async function assertNoneBesideTheContractOfAReturn(installation) {
    const from = new Date(Date.now() - DAY_MS);
    const { ports } = installation;
    const locking = stoppedBefore(ports.transactions, 'run');
    const writing = writingTheFirst(withPort(installation, 'transactions', locking.port), from);
    await untilStopped(locking, writing);

    const returned = await aContractInForce(installation, new Date()).finally(locking.goOn);

    const { error } = await writing.outcome;
    assert.equal(
        error?.getResponse?.().code,
        'SUBSCRIPTION_CONTRACT_CHANGED',
        `a contract was written beside the one of the return: ${String(error)}`,
    );
    assert.deepEqual(await contractsKept(installation), [
        [returned.effectiveFrom.getTime(), null, 'active'],
    ]);
}

/** The contract is written, and its end is not: neither stays. Only against a database, which takes it back. */
export async function assertAFailedEndLeavesNoContract(installation) {
    const from = new Date(Date.now() - 1);
    await installation.updates(endedAt(new Date(from.getTime() + 1)));
    const failing = new Proxy(installation.ports.contracts, {
        get(target, name) {
            if (name === 'terminate') return () => Promise.reject(new Error('connection reset'));
            const value = target[name];
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });

    const { error } = await writingTheFirst(withPort(installation, 'contracts', failing), from)
        .outcome;

    assert.match(String(error), /connection reset/);
    assert.deepEqual(await contractsKept(installation), []);
}
