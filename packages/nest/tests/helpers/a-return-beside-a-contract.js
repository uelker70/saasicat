// A tenant comes back at the moment another contract of it is written, by a
// path of the application's own that asks the freeze nothing (`SC-SUB-063`).
// The return looked for one before it began to write and found none; what
// decides is what it finds on its own transaction, once it has written the
// subscription. Only against a database: that a statement of the return sees
// what another connection committed since its transaction began, and that all of
// it is taken back, no store in memory shows.
//
// `installation` is the one of `a-return-beside-a-deletion.js`.

import assert from 'node:assert/strict';

import { SubscriptionReturnService, givenPlanCatalogSource } from '../../dist/billing/index.js';
import { aContractInForce } from './a-contract-ends-with-its-subscription.js';
import { contractServiceOver, firstContractsOver } from './a-first-contract-beside-an-end.js';
import { anEndedPilot, assertNothingCameBack } from './a-return-beside-a-deletion.js';
import {
    ADMIN,
    CATALOG,
    STANDARD_MONTHLY,
    TENANT,
    V3,
    WEEKS_AFTER_THE_DAY,
} from './subscription-return.js';
import { ZONE } from './tenant-deletion.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

/** The tenant's administrator taking the subscription out, with the contract the platform writes, followed. */
function comingBackUnderAContract(installation) {
    const { ports, writes } = installation;
    const returns = new SubscriptionReturnService(
        ports.subscriptions,
        writes,
        ports.ends,
        ports.transactions,
        givenPlanCatalogSource(CATALOG),
        ZONE,
        { invalidateTenant: () => {} },
        { blockersOfStartingAgain: async () => [] },
        ports.holds,
        { findActivePlanVersion: async () => V3 },
        null,
        firstContractsOver(installation),
        contractServiceOver(installation),
    );
    return followed(returns.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, WEEKS_AFTER_THE_DAY));
}

/** The tenant's contracts, by id, each with when it ends. */
const contractsKept = async ({ ports }) =>
    (await ports.contracts.list({ tenantId: TENANT })).map(({ id, effectiveUntil }) => [
        id,
        effectiveUntil,
    ]);

/** The return is refused, and the subscription, its end, its reason and the contract written meanwhile stand as they were. */
async function assertRefusedWithNothingWritten(installation, returning, written) {
    const { error } = await returning.outcome;
    assert.equal(error?.response?.code, 'SUBSCRIPTION_CONTRACT_CHANGED', String(error));
    await assertNothingCameBack(installation);
    const [reason] = await installation.ports.holds.listOpen(TENANT);
    assert.equal(reason.kind, 'ended');
    assert.deepEqual(await contractsKept(installation), [[written.id, null]]);
}

/** Where no other contract is written, the return writes its own: what the refusals below are told apart from. */
export async function assertAReturnAloneWritesItsContract(installation) {
    await anEndedPilot(installation);

    const { error } = await comingBackUnderAContract(installation).outcome;

    assert.ifError(error);
    const [contract, ...others] = await installation.ports.contracts.list({ tenantId: TENANT });
    assert.deepEqual(others, []);
    assert.deepEqual(
        [contract.effectiveFrom, contract.effectiveUntil],
        [WEEKS_AFTER_THE_DAY, null],
    );
}

/** The contract is written and committed once the return holds its reason, on a connection of its own. */
export async function assertAContractCommittedMeanwhileRefusesTheReturn(installation) {
    await anEndedPilot(installation);
    const starting = stoppedBefore(installation.writes, 'startAgain');

    const returning = comingBackUnderAContract({ ...installation, writes: starting.port });
    await untilStopped(starting, returning);
    const written = await aContractInForce(installation, WEEKS_AFTER_THE_DAY).finally(
        starting.goOn,
    );

    await assertRefusedWithNothingWritten(installation, returning, written);
}

/**
 * The contract is written under the lock on the subscription, still open as the
 * return comes to write: the return waits for it, and finds the contract.
 */
export async function assertAContractUnderTheLockRefusesTheReturn(installation) {
    const { ports } = installation;
    await anEndedPilot(installation);
    const written = Promise.withResolvers();
    const released = Promise.withResolvers();
    const writing = followed(
        ports.transactions.run(async (tx) => {
            await ports.lockedSubscriptions.findByTenantIdLocked(TENANT, tx);
            const onTheLock = {
                ...installation,
                ports: { contracts: { create: (data) => ports.contracts.create(data, tx) } },
            };
            written.resolve(await aContractInForce(onTheLock, WEEKS_AFTER_THE_DAY));
            await released.promise;
        }),
    );
    const contract = await written.promise;

    const returning = comingBackUnderAContract(installation);
    // Let through either way, or its transaction would stay open.
    await assertWaits(returning, 'the return').finally(released.resolve);
    assert.ifError((await writing.outcome).error);

    await assertRefusedWithNothingWritten(installation, returning, contract);
}
