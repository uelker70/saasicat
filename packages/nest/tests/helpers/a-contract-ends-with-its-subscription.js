// A subscription ended twice over: the tenant's cancellation for a day weeks
// ahead, and an end at once that brings it forward while the cancellation's
// contract is still being ended — or an operator of the application who moves
// the end later. Each way writes the subscription first and ends the contract
// after it (`endOnCancellation`), and the contract has to end where the
// subscription does, whichever of them writes it last (`SC-CANC-018`). Run over
// the in-memory ports here and over both shipped adapters against PostgreSQL in
// theirs, since only a database proves that a write of the subscription waits
// for the lock the end of its contract holds.
//
// `installation` is what each of them hands in: the platform's `ports` —
// `transactions`, `contracts`, and `lockedSubscriptions`, the subscriptions the
// lock reads — the application's subscription write `writes`, its
// `subscribers`, and `updates`, by which a route or a job of the application's
// own writes columns of the subscription on a connection of its own.

import assert from 'node:assert/strict';

import {
    BookingLock,
    SubscriptionContractFreezeService,
    givenPlanCatalogSource,
} from '../../dist/billing/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';
import { FakeSubscriptionContractRepository } from '../../dist/testing/index.js';
import { aJournal } from './charge-journal.js';
import { ISSUER_PARTY } from './contract-parties.js';
import { line } from './invoice-run.js';
import { rowLocks, rowsUnder, runnerOf } from './row-locks.js';
import { NOTHING_CACHED } from './subscription-bundle-routes.js';
import { SUBSCRIPTION, TENANT, V3 } from './subscription-return.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';
import { discountsFromTheContract } from './discounts-as-charged.js';

const DAY_MS = 86_400_000;

/**
 * The subscription as it runs before anybody ends it, for a database to keep
 * and for the one in memory: on STANDARD, nothing declared.
 */
export const A_RUNNING_SUBSCRIPTION = {
    id: SUBSCRIPTION,
    tenantId: TENANT,
    plan: V3.planId,
    billingCycle: 'MONTHLY',
    status: 'ACTIVE',
    isPilot: false,
    planVersionId: V3.id,
    canceledAt: null,
    canceledEffectiveAt: null,
};

/**
 * The moments of one test, read off the clock the freeze reads it by: the end
 * at once now, the cancellation landing three weeks ahead, the day an operator
 * moves it to two months ahead, and the contract in force since a quarter ago.
 * A contract ended on a day already past is ended with its status, and one
 * ended ahead keeps it until that day.
 */
export function momentsFromNow() {
    const now = Date.now();
    return {
        declaredAt: new Date(now - DAY_MS),
        endsAtOnce: new Date(now),
        landsAt: new Date(now + 21 * DAY_MS),
        movedTo: new Date(now + 60 * DAY_MS),
        inForceFrom: new Date(now - 90 * DAY_MS),
    };
}

/**
 * One installation in memory, its one subscription `subscription`: the row, its
 * lock, the contracts and the account.
 */
export function anInstallationInMemory(subscription = A_RUNNING_SUBSCRIPTION) {
    const locks = rowLocks();
    const row = { ...subscription };
    // A write of the row waits for its lock, as an `UPDATE` waits for
    // `FOR NO KEY UPDATE`, and holds it for its one statement — or goes on the
    // transaction it is handed, which keeps it.
    const statement = async (write, onTx) => {
        if (onTx) {
            await locks.take(row.tenantId, onTx);
            return write();
        }
        const tx = { who: 'statement' };
        await locks.take(row.tenantId, tx);
        try {
            return write();
        } finally {
            locks.letGo(tx);
        }
    };
    const cancellation = () => ({
        canceledAt: row.canceledAt,
        canceledEffectiveAt: row.canceledEffectiveAt,
        status: row.status,
    });
    return {
        ports: {
            transactions: runnerOf(locks, 'lock'),
            contracts: new FakeSubscriptionContractRepository(),
            lockedSubscriptions: rowsUnder(locks, async (tenantId) =>
                tenantId === row.tenantId ? { ...row } : null,
            ),
            subscriptions: {
                findForTenant: async (tenantId) =>
                    tenantId === row.tenantId ? { ...row, planVersion: V3 } : null,
            },
            ledger: aJournal(),
        },
        subscribers: {
            findByTenantId: async () => ({
                id: 'subscriber-t1',
                customerNumber: '10001',
                legalName: 'Fahrschule Weber',
            }),
        },
        writes: {
            cancelSubscription: (tenantId, input, tx) =>
                statement(() => {
                    const claimed = row.canceledAt === null && row.canceledEffectiveAt === null;
                    if (claimed) {
                        row.canceledAt = input.canceledAt;
                        row.canceledEffectiveAt = input.effectiveAt;
                        if (input.terminateNow) row.status = 'CANCELED';
                    }
                    return { ...cancellation(), alreadyCanceled: !claimed };
                }, tx),
            endNow: (tenantId, input, tx) =>
                statement(() => {
                    const ended =
                        row.canceledEffectiveAt?.getTime() ===
                        input.expectedCanceledEffectiveAt.getTime();
                    if (ended) {
                        Object.assign(row, {
                            canceledAt: input.at,
                            canceledEffectiveAt: input.at,
                            status: 'CANCELED',
                        });
                    }
                    return { ...cancellation(), ended };
                }, tx),
        },
        updates: (columns) =>
            statement(() => {
                Object.assign(row, columns);
            }),
    };
}

/**
 * The platform's freeze over `installation`, ending contracts through
 * `contracts` under the lock on the subscription. Nothing it composes is read
 * here: ending a contract writes no successor.
 */
export function freezeOver({ ports }, contracts = ports.contracts) {
    const lock = new BookingLock(
        ports.transactions,
        ports.lockedSubscriptions,
        null,
        NOTHING_CACHED,
    );
    const contractService = new SubscriptionContractService(contracts, null);
    return new SubscriptionContractFreezeService(
        givenPlanCatalogSource({
            schemaVersion: 1,
            app: { name: 'Notes' },
            currency: 'EUR',
            vatRate: 19,
            plans: [],
        }),
        NOTHING_CACHED,
        contractService,
        {},
        discountsFromTheContract(contractService),
        undefined,
        null,
        null,
        null,
        null,
        null,
        null,
        lock,
    );
}

/** The parties of a contract with the tenant's subscriber, as `subscribers` keeps it. */
export async function partiesOf(subscribers) {
    const { id, customerNumber, legalName } = await subscribers.findByTenantId(TENANT);
    return {
        subscriberId: id,
        subscriber: {
            customerNumber,
            legalName,
            vatId: null,
            taxNumber: null,
            addressLine1: null,
            addressLine2: null,
            postalCode: null,
            city: null,
            country: null,
        },
        issuer: { ...ISSUER_PARTY },
    };
}

/**
 * The contract in force since `from`, open-ended, concluded with the tenant's
 * subscriber at fourteen days of notice — or as `overrides` says.
 */
export async function aContractInForce({ ports, subscribers }, from, overrides = {}) {
    return ports.contracts.create({
        tenantId: TENANT,
        status: 'active',
        effectiveFrom: from,
        effectiveUntil: null,
        parties: await partiesOf(subscribers),
        cancellationNoticeDays: 14,
        termsVersion: null,
        agreedAt: from,
        priceSnapshot: {
            currency: 'EUR',
            billingCycle: 'monthly',
            subtotalNet: 49,
            discountNet: 0,
            totalNet: 49,
            vatRate: 19,
            totalGross: 49,
        },
        lineItems: [line('plan', 'STANDARD', 49)],
        ...overrides,
    });
}

/** The tenant's cancellation for `landsAt`, declared at `declaredAt`, as the cancellation writes it. */
export async function cancelled({ writes }, { declaredAt, landsAt }) {
    const written = await writes.cancelSubscription(TENANT, {
        canceledAt: declaredAt,
        effectiveAt: landsAt,
        terminateNow: false,
    });
    assert.equal(written.alreadyCanceled, false);
}

/**
 * The end at once at `endsAtOnce`, as it is made where a cancellation for
 * `landsAt` is declared: the subscription brought forward under its lock, then
 * its contract ended under the lock taken again.
 */
async function endedAtOnce(
    installation,
    { endsAtOnce, landsAt },
    freeze = freezeOver(installation),
) {
    const { transactions, lockedSubscriptions } = installation.ports;
    const written = await transactions.run(async (tx) => {
        await lockedSubscriptions.findByTenantIdLocked(TENANT, tx);
        return installation.writes.endNow(
            TENANT,
            { at: endsAtOnce, expectedCanceledEffectiveAt: landsAt },
            tx,
        );
    });
    assert.equal(written.ended, true, 'the end at once found the cancellation moved');
    await freeze.endOnCancellation(TENANT, endsAtOnce);
}

/**
 * Asserts that the subscription ends at `endsAt`, and `contract` with it —
 * ended with its status where that moment has passed.
 */
async function assertBothEndAt({ ports }, contract, endsAt) {
    const subscription = await ports.lockedSubscriptions.findByTenantId(TENANT);
    const stored = await ports.contracts.findById(contract.id);
    assert.deepEqual(
        {
            subscription: subscription.canceledEffectiveAt?.toISOString(),
            contract: stored.effectiveUntil?.toISOString(),
        },
        { subscription: endsAt.toISOString(), contract: endsAt.toISOString() },
        'the contract does not end where the subscription does',
    );
    assert.equal(stored.status, endsAt <= new Date() ? 'terminated' : 'active');
}

/**
 * Without a race: the cancellation ends its contract on the day it lands,
 * and leaves it in force until then.
 */
export async function assertACancellationEndsItsContractWhereItLands(installation) {
    const moments = momentsFromNow();
    const contract = await aContractInForce(installation, moments.inForceFrom);

    await cancelled(installation, moments);
    await freezeOver(installation).endOnCancellation(TENANT, moments.landsAt);

    await assertBothEndAt(installation, contract, moments.landsAt);
}

/**
 * The end at once comes while the cancellation's contract is being ended:
 * it waits for the lock the cancellation holds, and the contract follows it.
 */
export async function assertAnEndAtOnceWhileTheCancellationEndsTheContract(installation) {
    const moments = momentsFromNow();
    const contract = await aContractInForce(installation, moments.inForceFrom);
    await cancelled(installation, moments);
    const ending = stoppedBefore(installation.ports.contracts, 'terminate');

    const cancelling = followed(
        freezeOver(installation, ending.port).endOnCancellation(TENANT, moments.landsAt),
    );
    await untilStopped(ending, cancelling);
    const atOnce = followed(endedAtOnce(installation, moments));
    // Let through either way, or its transaction would stay open.
    await assertWaits(atOnce, 'the end at once').finally(ending.goOn);

    assert.ifError((await cancelling.outcome).error);
    assert.ifError((await atOnce.outcome).error);
    await assertBothEndAt(installation, contract, moments.endsAtOnce);
}

/**
 * The cancellation's contract is to be ended while the end at once ends it:
 * it waits for the lock the end at once holds, and leaves the contract where
 * the end at once put it.
 */
export async function assertTheCancellationWhileAnEndAtOnceEndsTheContract(installation) {
    const moments = momentsFromNow();
    const contract = await aContractInForce(installation, moments.inForceFrom);
    await cancelled(installation, moments);
    const ending = stoppedBefore(installation.ports.contracts, 'terminate');

    const atOnce = followed(
        endedAtOnce(installation, moments, freezeOver(installation, ending.port)),
    );
    await untilStopped(ending, atOnce);
    const cancelling = followed(
        freezeOver(installation).endOnCancellation(TENANT, moments.landsAt),
    );
    // Let through either way, or its transaction would stay open.
    await assertWaits(cancelling, 'the cancellation').finally(ending.goOn);

    assert.ifError((await atOnce.outcome).error);
    assert.ifError((await cancelling.outcome).error);
    await assertBothEndAt(installation, contract, moments.endsAtOnce);
}

/**
 * The contract store `contracts`, noting in `calls` each read and write with
 * the transaction it was handed.
 */
function noting(contracts, calls) {
    const noted =
        (name) =>
        (...args) => {
            calls.push([name, args.at(-1)]);
            return contracts[name](...args);
        };
    return {
        findById: noted('findById'),
        findActiveByTenantId: noted('findActiveByTenantId'),
        list: noted('list'),
        terminate: noted('terminate'),
    };
}

/**
 * The contract is read and ended on the transaction that holds the lock, and
 * on no other connection: a database that refuses a query beside an open
 * transaction, as one whose tenants are separated by row-level security does,
 * would refuse a read beside it (`SC-COMP-025`).
 */
export async function assertTheContractIsReadAndEndedOnTheLocksTransaction(installation) {
    const moments = momentsFromNow();
    const contract = await aContractInForce(installation, moments.inForceFrom);
    await cancelled(installation, moments);
    const handedOut = [];
    const transactions = {
        run: (work) =>
            installation.ports.transactions.run((tx) => {
                handedOut.push(tx);
                return work(tx);
            }),
    };
    const calls = [];

    await freezeOver(
        { ports: { ...installation.ports, transactions } },
        noting(installation.ports.contracts, calls),
    ).endOnCancellation(TENANT, moments.landsAt);

    assert.equal(handedOut.length, 1, 'one transaction, the lock');
    assert.deepEqual(
        calls.map(([name, tx]) => [name, tx === handedOut[0]]),
        [
            ['findActiveByTenantId', true],
            ['terminate', true],
        ],
        'the contract was read or ended beside the transaction that holds the lock',
    );
    await assertBothEndAt(installation, contract, moments.landsAt);
}

/**
 * The application's operator moves the end later and ends the contract there
 * through `terminate`, which moves an end either way. The cancellation's own
 * end of the contract, coming after it with the day it had written, follows
 * the subscription and leaves the contract where the operator put it.
 */
export async function assertAnEndAnOperatorMovedLaterStands(installation) {
    const moments = momentsFromNow();
    const contract = await aContractInForce(installation, moments.inForceFrom);
    await cancelled(installation, moments);

    await installation.updates({ canceledEffectiveAt: moments.movedTo });
    const moved = await installation.ports.contracts.terminate(contract.id, {
        tenantId: TENANT,
        effectiveUntil: moments.movedTo,
        status: null,
    });
    assert.equal(moved.effectiveUntil?.toISOString(), moments.movedTo.toISOString());
    await freezeOver(installation).endOnCancellation(TENANT, moments.landsAt);

    await assertBothEndAt(installation, contract, moments.movedTo);
}
