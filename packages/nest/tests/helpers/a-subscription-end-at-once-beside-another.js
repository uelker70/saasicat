// A subscription ended at once because a feature of its plan is withdrawn,
// beside whatever else its tenant asks for at the same moment, one the database
// fails, and the run that records it. That the record its credit is reckoned
// from and the end stand together or not at all, and who waits for whom, only a
// database shows, so these run over both shipped adapters against PostgreSQL in
// theirs, on the tenant of `a-plan-change-beside-another.js`.
//
// The tenant pays 49 for STANDARD, was told on 17 November that a feature of it
// is withdrawn from 1 December, and ends the subscription on that day, halfway
// through the month paid: 24.50 come back.

import assert from 'node:assert/strict';

import {
    EndAtOnceService,
    SubscriptionEndService,
    SubscriptionReturnService,
} from '../../dist/billing/index.js';
import {
    aPaidMonth,
    assertAccountHolds,
    codeOf,
    monthNotCharged,
    monthOf,
} from './a-plan-change-beside-another.js';
import {
    TENANT,
    contractsOf,
    day,
    secondWaitsForFirst,
    withEveryCommitRefused,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import {
    CONFIRMED,
    TERMS_CHANGED,
    WITHDRAWAL,
    endsRecorded,
    toldOfAWithdrawal,
} from './an-end-at-once-beside-another.js';
import { ADD_ONS } from './covered-add-ons.js';
import { followed, valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR } = ADD_ONS;
const { standard: STANDARD } = PLANS;
const STARTED_ON = '2026-11-16';
const ENDED_ON = '2026-12-01';
const PAID_UNTIL = '2026-12-16';
const ADMIN = { userId: 'user-1', email: null, source: 'web', context: 'tenant-return' };

/** What an end writes under the lock, in the order it does, each by the table the database can refuse it in. */
export const WRITES = {
    'the record of the end': 'subscription_notices',
    'the end of the subscription': 'subscriptions',
};

const PAID = monthOf('plan', STANDARD);
/** Half the month of STANDARD. */
const REST_OF_THE_PLAN = ['plan', -24.5, ENDED_ON, PAID_UNTIL];

/**
 * The tenant of `aPaidMonth` told of the withdrawal; `ends()` is its end of the
 * subscription at once, `recordsTheEnds()` the run that records it, and
 * `comesBack()` taking STANDARD out again.
 */
async function aTenantEnding(t, installation) {
    const world = await aPaidMonth(t, installation, [], { retiresVersions: true });
    await toldOfAWithdrawal(world, STANDARD);
    const endings = world.provided(EndAtOnceService);
    const run = world.provided(SubscriptionEndService);
    const returns = world.provided(SubscriptionReturnService);
    return {
        ...world,
        run,
        ends: () => endings.end(TENANT, WITHDRAWAL, null, new Date(), CONFIRMED),
        recordsTheEnds: () => run.recordEnded(new Date()),
        comesBack: () =>
            returns.takeOut(
                TENANT,
                { plan: STANDARD.key, billingCycle: 'MONTHLY', planVersionId: STANDARD.id },
                ADMIN,
                new Date(),
            ),
    };
}

/** The day the subscription ends on; null while it runs. */
async function endOfTheSubscription(world) {
    const [subscription] = await world.rows('subscriptions', TENANT);
    return day(subscription.canceledEffectiveAt);
}

const termsOf = async (world) =>
    (await contractsOf(world)).map(({ status, from, until }) => [status, from, until]);

/** The day each end on record landed on, those its tenant came back from left out. */
async function endsOnRecord({ pool }) {
    const { rows } = await pool.query(
        'SELECT to_jsonb(e) AS row FROM "subscription_ends" e WHERE e."liftedAt" IS NULL',
    );
    return rows.map(({ row }) => day(row.endsAt));
}

/** That the subscription ended on 1 December with its contract, once on record. */
async function assertEndedOnce(world) {
    assert.equal(await endOfTheSubscription(world), ENDED_ON);
    const records = await endsRecorded(world);
    assert.deepEqual(
        records.map(([, endedOn]) => endedOn),
        [ENDED_ON],
    );
    assert.deepEqual((await termsOf(world)).at(-1), ['terminated', STARTED_ON, ENDED_ON]);
}

/** That nothing of a refused end stands, and one asked for again is written whole and credited once. */
async function assertOnlyTheNextEndStands(world, before) {
    assert.deepEqual(await world.stored(), before);
    assert.deepEqual(await endsRecorded(world), []);
    await world.ends();
    await assertEndedOnce(world);
    await assertAccountHolds(world, [PAID, REST_OF_THE_PLAN]);
}

/** That `call` failed as the database did, and not as a refusal of the platform's. */
async function assertFailedAsTheDatabaseDid(call) {
    const { error } = await call.outcome;
    assert.ok(error, 'it was written');
    assert.equal(error.getStatus, undefined, String(error));
}

/** An end whose write to `table` the database refuses, what comes before it written by then. */
export async function assertAFailedWriteLeavesTheSubscription(t, installation, table) {
    const world = await aTenantEnding(t, installation);
    const before = await world.stored();

    await withEveryRowRefused(world, table, () =>
        assertFailedAsTheDatabaseDid(followed(world.ends())),
    );

    await assertOnlyTheNextEndStands(world, before);
}

/** An end the database refuses as it commits, with everything of it written. */
export async function assertAFailedCommitLeavesTheSubscription(t, installation) {
    const world = await aTenantEnding(t, installation);
    const before = await world.stored();

    await withEveryCommitRefused(world, () => assertFailedAsTheDatabaseDid(followed(world.ends())));

    await assertOnlyTheNextEndStands(world, before);
}

/** Two ends at once, as a page sent twice makes them: the second waits, and is refused. */
export async function assertASecondEndIsRefused(t, installation) {
    const world = await aTenantEnding(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_notices',
        world.ends,
        world.ends,
    );

    assert.equal((await valueOf(earlier)).creditNet, 24.5);
    assert.deepEqual(await codeOf(later), TERMS_CHANGED);
    await assertEndedOnce(world);
    await assertAccountHolds(world, [PAID, REST_OF_THE_PLAN]);
}

/** The booking first: the end waits, is refused with nothing of it written, and made again credits the add-on as well. */
export async function assertTheEndWaitsForABooking(t, installation) {
    const world = await aTenantEnding(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_bundles',
        () => world.book(CALENDAR),
        world.ends,
    );

    assert.equal((await valueOf(earlier)).bundleVersionId, CALENDAR.id);
    assert.deepEqual(await codeOf(later), TERMS_CHANGED);
    assert.equal(await endOfTheSubscription(world), null);
    assert.deepEqual(await endsRecorded(world), []);
    world.aSecondLater();
    const { creditNet } = await world.ends();
    assert.equal(creditNet, 29.5, 'the rest of STANDARD and the half month of the calendar');
    assert.equal(await endOfTheSubscription(world), ENDED_ON);
}

/** The end first: a booking waits, and is refused beside a subscription that ended. */
export async function assertABookingWaitsForTheEnd(t, installation) {
    const world = await aTenantEnding(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_notices',
        world.ends,
        () => world.book(CALENDAR),
    );

    assert.equal((await valueOf(earlier)).creditNet, 24.5);
    const { error } = await later.outcome;
    assert.ok(error, 'it was booked on a subscription that ended');
    assert.deepEqual(await world.rows('subscription_bundles', TENANT), []);
    await assertEndedOnce(world);
    await assertAccountHolds(world, [PAID, REST_OF_THE_PLAN]);
}

/** A run that charges the month while the end is written: the month is charged and its rest credited once. */
export async function assertARunBesideTheEndChargesOnce(t, installation) {
    const world = await aTenantEnding(t, installation);
    await monthNotCharged(world, 'plan');

    const [{ creditNet }] = await Promise.all([world.ends(), world.charge()]);

    assert.equal(creditNet, 24.5);
    await assertEndedOnce(world);
    await assertAccountHolds(world, [PAID, REST_OF_THE_PLAN]);
}

/**
 * A contract the database refuses to end leaves the end standing, and a run it
 * refuses it for as well records no end. The next run ends the contract on the
 * day the subscription ended, and records the end.
 */
export async function assertTheRunEndsAContractLeftOpen(t, installation) {
    const world = await aTenantEnding(t, installation);

    await withEveryRowRefused(world, 'subscription_contracts', async () => {
        await world.ends();
        await assert.rejects(world.recordsTheEnds());
    });

    assert.equal(await endOfTheSubscription(world), ENDED_ON);
    assert.deepEqual((await termsOf(world)).at(-1), ['active', STARTED_ON, null]);
    assert.deepEqual(await endsOnRecord(world), []);
    world.aSecondLater();
    assert.deepEqual(await world.recordsTheEnds(), { ended: 1 });
    await assertEndedOnce(world);
    assert.deepEqual(await endsOnRecord(world), [ENDED_ON]);
    await assertAccountHolds(world, [PAID, REST_OF_THE_PLAN]);
}

/**
 * The tenant comes back while another instance of the run, which read the end
 * before it did, is recording it: the run waits for the return, finds a
 * subscription that runs, and leaves the contract of the return in force.
 */
export async function assertARunLeavesTheContractOfAReturn(t, installation) {
    const world = await aTenantEnding(t, installation);
    await world.ends();
    await world.recordsTheEnds();
    const [{ id: subscriptionId, tenantId, canceledEffectiveAt }] = await world.rows(
        'subscriptions',
        TENANT,
    );
    const readByTheRun = { subscriptionId, tenantId, endsAt: new Date(`${canceledEffectiveAt}Z`) };
    world.aSecondLater();

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.comesBack,
        () => world.run.recordEndOf(readByTheRun, new Date(), 'job:platform:subscription-ends'),
    );

    await valueOf(earlier);
    // It answers no end, since none stands.
    assert.match(String((await later.outcome).error), /answers none for it/);
    assert.equal(await endOfTheSubscription(world), null);
    assert.deepEqual((await termsOf(world)).sort(), [
        ['active', ENDED_ON, null],
        ['terminated', STARTED_ON, ENDED_ON],
    ]);
    assert.deepEqual(await endsOnRecord(world), []);
    const { rows: open } = await world.pool.query(
        'SELECT "id" FROM "tenant_access_holds" WHERE "tenantId" = $1 AND "liftedAt" IS NULL',
        [TENANT],
    );
    assert.deepEqual(open, [], 'the tenant is not held again');
}
