// A held pilot comes back after its deletion day at the moment its deletion
// could begin (`SC-CANC-039`). The platform holds the deletion while the
// application marks the pilot, so the two meet only where the mark is taken off
// while the return is under way: whichever locks the reason the end put the
// tenant in first acts, and the other gives way. Run over the in-memory ports
// here and over both shipped adapters against PostgreSQL in theirs, since only
// a database proves the lock, and that the return reads the pilot as it stands
// once it has it.
//
// `installation` is what each of them hands in: the platform's `ports` with the
// application's subscriptions among them, its `subscribers`, the subscription
// write `writes`, and `takeTheMarkOff`, by which the application ends the pilot
// on a connection of its own.

import assert from 'node:assert/strict';

import { SubscriptionReturnService, givenPlanCatalogSource } from '../../dist/billing/index.js';
import { THIS_INSTALLATION } from './installation-mark.js';
import {
    ADMIN,
    ADMIN_TAG,
    CATALOG,
    DELETES_ON,
    ENDED,
    STANDARD_MONTHLY,
    SUBSCRIPTION,
    SubscriptionRow,
    TENANT,
    V3,
    WEEKS_AFTER_THE_DAY,
} from './subscription-return.js';
import {
    LockingHolds,
    ZONE,
    aDatabase,
    aSubscriberForEveryTenant,
    endedAt,
    setUp,
} from './tenant-deletion.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

/** The version of STANDARD the pilot was on and comes back on, for a database to keep. */
export const THE_VERSION_ON_SALE = {
    id: V3.id,
    planId: V3.planId,
    version: 3,
    features: V3.features,
    quotas: V3.quotas,
    monthlyNet: V3.monthlyNet,
    yearlyNet: V3.yearlyNet,
    marketed: true,
    changeNote: 'On sale',
    publishedAt: new Date('2026-01-01T00:00:00.000Z'),
};

/** The pilot's subscription, which ended at `ENDED`, for a database to keep. */
export const THE_PILOTS_SUBSCRIPTION = {
    id: SUBSCRIPTION,
    tenantId: TENANT,
    plan: V3.planId,
    billingCycle: STANDARD_MONTHLY.billingCycle,
    status: 'ACTIVE',
    isPilot: true,
    planVersionId: V3.id,
    canceledAt: new Date('2026-08-20T09:00:00.000Z'),
    canceledEffectiveAt: ENDED,
};

/** One installation in memory, its one subscription a pilot that ended. */
export function anInstallationInMemory() {
    const subscription = new SubscriptionRow({ isPilot: true });
    return {
        ports: { ...aDatabase(), holds: new LockingHolds(), subscriptions: subscription },
        subscribers: aSubscriberForEveryTenant(),
        writes: subscription,
        takeTheMarkOff: async () => {
            subscription.row.isPilot = false;
        },
    };
}

/** Marks the database as this installation's and ends the pilot's subscription in it. */
export async function anEndedPilot({ ports }) {
    await ports.marks.markIfUnmarked({
        identifier: THIS_INSTALLATION,
        markedAt: ENDED,
        markedBy: 'cli:ops',
    });
    await endedAt(ports, TENANT, {
        subscriptionId: SUBSCRIPTION,
        endsAt: ENDED,
        deletesOn: DELETES_ON,
    });
}

/**
 * The tenant's administrator taking the subscription out at `at`, followed. What
 * a purchase asks beside the tenant's state — the catalogue, what the tenant
 * uses — stands in, and no contract is kept.
 */
export function comingBack({ ports, writes }, at = WEEKS_AFTER_THE_DAY) {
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
    );
    return followed(returns.takeOut(TENANT, STANDARD_MONTHLY, ADMIN, at));
}

/** The run that deletes tenants, six weeks after the deletion day, followed. */
async function deleting({ ports, subscribers }) {
    const run = await setUp({ shared: ports, subscribers });
    return followed(run.service.deleteDue(WEEKS_AFTER_THE_DAY));
}

/** `installation` with `port` in the place of its port `name`. */
export const withPort = (installation, name, port) => ({
    ...installation,
    ports: { ...installation.ports, [name]: port },
});

/** Asserts that the end stands, and the subscription as it ended. */
export async function assertNothingCameBack({ ports }) {
    const [end] = await ports.ends.listFor([SUBSCRIPTION]);
    assert.equal(end.liftedAt, null);
    const subscription = await ports.subscriptions.findForTenant(TENANT);
    assert.deepEqual(subscription.canceledEffectiveAt, ENDED);
}

/** The deletion has the reason first: the return waits for it, and is refused as the tenant is being deleted. */
export async function assertADeletionFirstRefusesTheReturn(installation) {
    const { ports } = installation;
    await anEndedPilot(installation);
    const locking = stoppedBefore(ports.transactions, 'run');
    const beginning = stoppedBefore(ports.records, 'begin');

    const returning = comingBack(withPort(installation, 'transactions', locking.port));
    await untilStopped(locking, returning);
    await installation.takeTheMarkOff();
    const run = await deleting(withPort(installation, 'records', beginning.port));
    await untilStopped(beginning, run);
    locking.goOn();
    // Let through either way, or its transaction would stay open.
    await assertWaits(returning, 'the return').finally(beginning.goOn);

    const { error } = await returning.outcome;
    assert.equal(error?.response?.code, 'TENANT_BEING_DELETED', String(error));
    assert.deepEqual(await run.outcome, { value: { deleted: 1, halted: 0, failed: 0 } });
    await assertNothingCameBack(installation);
}

/** The return has the reason first: the deletion waits for it, finds the tenant back and begins nothing. */
export async function assertAReturnFirstKeepsTheTenant(installation) {
    const { ports } = installation;
    await anEndedPilot(installation);
    const writing = stoppedBefore(installation.writes, 'startAgain');

    const returning = comingBack({ ...installation, writes: writing.port });
    await untilStopped(writing, returning);
    await installation.takeTheMarkOff();
    const run = await deleting(installation);
    // Let through either way, or its transaction would stay open.
    await assertWaits(run, 'the deletion').finally(writing.goOn);

    const { error } = await returning.outcome;
    assert.ifError(error);
    assert.deepEqual(await run.outcome, { value: { deleted: 0, halted: 0, failed: 0 } });
    assert.deepEqual(await ports.records.findForTenants([TENANT]), []);
    assert.deepEqual(await ports.holds.listOpen(TENANT), []);
    const [reason] = await ports.holds.listAllOf(TENANT);
    assert.deepEqual([reason.liftedAt, reason.liftedBy], [WEEKS_AFTER_THE_DAY, ADMIN_TAG]);
    const { status, isPilot, canceledEffectiveAt } =
        await ports.subscriptions.findForTenant(TENANT);
    assert.deepEqual(
        { status, isPilot, canceledEffectiveAt },
        { status: 'ACTIVE', isPilot: false, canceledEffectiveAt: null },
    );
}

/**
 * The mark is taken off while the return waits for the lock, and no deletion
 * has begun: the return reads the pilot once it has the lock, and is refused by
 * the day that applies again.
 */
export async function assertAMarkTakenOffMeanwhileRefusesTheReturn(installation) {
    const { ports } = installation;
    await anEndedPilot(installation);
    const [reason] = await ports.holds.listOpen(TENANT);
    const locked = Promise.withResolvers();
    const released = Promise.withResolvers();
    const holding = ports.transactions.run(async (tx) => {
        await ports.holds.lockOpen(reason.id, tx);
        locked.resolve();
        await released.promise;
    });
    await locked.promise;

    const returning = comingBack(installation);
    await assertWaits(returning, 'the return')
        .then(installation.takeTheMarkOff)
        .finally(released.resolve);
    await holding;

    const { error } = await returning.outcome;
    assert.equal(error?.response?.code, 'TENANT_RETURN_DELETION_DAY_REACHED', String(error));
    assert.deepEqual(error.response.params, { deletesOn: DELETES_ON });
    await assertNothingCameBack(installation);
}
