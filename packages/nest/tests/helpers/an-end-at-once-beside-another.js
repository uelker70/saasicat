// An add-on ended at once because one of its features is withdrawn, beside
// whatever else its tenant asks for at the same moment, and one the database
// fails. That the record its credit is reckoned from, the end and the contract
// without it stand together or not at all, and who waits for whom, only a
// database shows, so these run over both shipped adapters against PostgreSQL in
// theirs, on the tenant of `a-plan-change-beside-another.js`.
//
// The tenant pays 49 for STANDARD and 15 for DMS, was told on 17 November that
// DMS is withdrawn from 1 December, and ends it on that day, halfway through
// the month paid: 7.50 come back.

import assert from 'node:assert/strict';

import { EndAtOnceService } from '../../dist/billing/index.js';
import {
    REST_OF_DMS,
    aPaidMonth,
    assertAccountHolds,
    codeOf,
    monthNotCharged,
    monthOf,
} from './a-plan-change-beside-another.js';
import {
    TENANT,
    bookingOf,
    contractsOf,
    day,
    inserted,
    secondWaitsForFirst,
    withEveryCommitRefused,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { followed, valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const { standard: STANDARD } = PLANS;
const BOOKING = bookingOf(DMS);
export const WITHDRAWAL = 'withdrawal-1';
const TOLD_ON = utc('2026-11-17');
const ENDED_ON = '2026-12-01';
const PAID_UNTIL = '2026-12-16';
export const CONFIRMED = { by: 'web:user-1:tenant-self-service' };

const NOT_WRITTEN = [503, 'FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN'];
export const TERMS_CHANGED = [409, 'CANCELLATION_TERMS_CHANGED'];

/** What an end writes, in the order it does, each by the table the database can refuse it in. */
export const WRITES = {
    'the record of the end': 'subscription_notices',
    'the end of the add-on': 'subscription_bundles',
    'the contract without it': 'contract_line_items',
};

/** The month of STANDARD and that of DMS, with the rest of it credited. */
const ENDED_ACCOUNT = [monthOf('plan', STANDARD), monthOf('bundle', DMS), REST_OF_DMS];

/**
 * Records that the feature of `sold` is withdrawn from 1 December, and that the
 * tenant was told of the line that holds it: its plan, or the booking named.
 */
export async function toldOfAWithdrawal(world, sold, subscriptionBundleId = null) {
    const [featureKey] = sold.features;
    const effectiveFrom = utc(ENDED_ON);
    await inserted(world.pool, 'feature_withdrawals', {
        id: WITHDRAWAL,
        featureKey,
        reason: 'The provider stops it',
        effectiveFrom,
        announcedAt: TOLD_ON,
        announcedBy: 'operator-1',
        toldAt: TOLD_ON,
    });
    const [{ id: subscriptionId }] = await world.rows('subscriptions', TENANT);
    const kind = 'feature-withdrawn';
    await inserted(world.pool, 'subscription_notices', {
        id: 'notice-withdrawal',
        tenantId: TENANT,
        subscriptionId,
        kind,
        subject: WITHDRAWAL,
        content: {
            kind,
            tenantId: TENANT,
            subscriptionId,
            withdrawalId: WITHDRAWAL,
            featureKey,
            effectiveFrom: effectiveFrom.toISOString(),
            lines: [{ subscriptionBundleId }],
        },
        createdAt: TOLD_ON,
        deliveredAt: TOLD_ON,
        recipients: JSON.stringify(['anna@kundin.example']),
        channel: 'email',
    });
}

/** The tenant of `aPaidMonth` with DMS, told of the withdrawal, and `ends()`, its end of it at once. */
async function aTenantEnding(t, installation) {
    const world = await aPaidMonth(t, installation, [DMS], { retiresVersions: true });
    await toldOfAWithdrawal(world, DMS, BOOKING);
    const endings = world.provided(EndAtOnceService);
    return {
        ...world,
        ends: () => endings.end(TENANT, WITHDRAWAL, BOOKING, new Date(), CONFIRMED),
    };
}

/** The records of an end at once the tenant is told by and the credit is reckoned from. */
export async function endsRecorded({ pool }) {
    const { rows } = await pool.query(
        `SELECT "subject", "content"->>'endedAt' AS "endedAt" FROM "subscription_notices"
          WHERE "tenantId" = $1 AND "kind" = 'ended-at-once'`,
        [TENANT],
    );
    return rows.map(({ subject, endedAt }) => [subject, day(endedAt)]);
}

async function endOfTheBooking(world) {
    const bookings = await world.rows('subscription_bundles', TENANT);
    return day(bookings.find(({ id }) => id === BOOKING).canceledEffectiveAt);
}

/** That DMS ended on 1 December, once on record, under one contract in force, which bills STANDARD and `addOns`. */
async function assertEndedOnce(world, ...addOns) {
    assert.equal(await endOfTheBooking(world), ENDED_ON);
    const records = await endsRecorded(world);
    assert.equal(records.length, 1);
    assert.equal(records[0][1], ENDED_ON);
    const inForce = (await contractsOf(world)).filter(({ status }) => status === 'active');
    const billed = [STANDARD, ...addOns].map(({ id, monthlyNet }) => [id, Number(monthlyNet)]);
    assert.deepEqual(
        inForce.map(({ from, until, names }) => [from, until, names]),
        [[ENDED_ON, null, billed.sort()]],
    );
}

/** That nothing of a refused end stands: no end, no record of one, no contract, no credit. */
async function assertNothingEnded(world, before) {
    assert.deepEqual(await world.stored(), before);
    assert.deepEqual(await endsRecorded(world), []);
}

/** That the end asked for again is written whole and credited once. */
async function assertTheNextEndIsWhole(world) {
    await world.ends();
    await assertEndedOnce(world);
    await assertAccountHolds(world, ENDED_ACCOUNT);
}

/** An end whose write to `table` the database refuses, what comes before it written by then. */
export async function assertAFailedWriteLeavesTheAddOn(t, installation, table) {
    const world = await aTenantEnding(t, installation);
    const before = await world.stored();

    const refused = await withEveryRowRefused(world, table, () => codeOf(followed(world.ends())));

    assert.deepEqual(refused, NOT_WRITTEN);
    await assertNothingEnded(world, before);
    await assertTheNextEndIsWhole(world);
}

/** An end the database refuses as it commits, with everything of it written. */
export async function assertAFailedCommitLeavesTheAddOn(t, installation) {
    const world = await aTenantEnding(t, installation);
    const before = await world.stored();

    const refused = await withEveryCommitRefused(
        world,
        () => codeOf(followed(world.ends())),
        'subscription_bundles',
    );

    assert.deepEqual(refused, NOT_WRITTEN);
    await assertNothingEnded(world, before);
    await assertTheNextEndIsWhole(world);
}

/** Two ends at once, as a page sent twice makes them: the second waits, and is refused. */
export async function assertASecondEndIsRefused(t, installation) {
    const world = await aTenantEnding(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.ends,
        world.ends,
    );

    assert.equal((await valueOf(earlier)).creditNet, 7.5);
    assert.deepEqual(await codeOf(later), TERMS_CHANGED);
    await assertEndedOnce(world);
    await assertAccountHolds(world, ENDED_ACCOUNT);
}

/** Half the month of the calendar, booked on 1 December. */
const HALF_OF_THE_CALENDAR = ['bundle', 5, ENDED_ON, PAID_UNTIL];

/** The booking first: the end waits, is refused with nothing of it written, and made again leaves the booking in the contract. */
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
    assert.equal(await endOfTheBooking(world), null);
    assert.deepEqual(await endsRecorded(world), []);
    world.aSecondLater();
    await world.ends();
    await assertEndedOnce(world, CALENDAR);
    await assertAccountHolds(world, [...ENDED_ACCOUNT, HALF_OF_THE_CALENDAR]);
}

/** The end first: a booking waits, is decided on what runs then, and joins the contract. */
export async function assertABookingWaitsForTheEnd(t, installation) {
    const world = await aTenantEnding(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.ends,
        () => {
            world.aSecondLater();
            return world.book(CALENDAR);
        },
    );

    assert.equal((await valueOf(earlier)).creditNet, 7.5);
    assert.equal((await valueOf(later)).bundleVersionId, CALENDAR.id);
    await assertEndedOnce(world, CALENDAR);
    await assertAccountHolds(world, [...ENDED_ACCOUNT, HALF_OF_THE_CALENDAR]);
}

/**
 * The end first, written and not committed: a run finds the reduction of the
 * withdrawal in no contract and waits at the one the end replaces. It then
 * leaves the contract of the end as it is, and whichever of the two charges the
 * account first, the month of the add-on is on it once and its rest credited
 * once.
 */
export async function assertARunWaitsForTheEnd(t, installation) {
    const world = await aTenantEnding(t, installation);
    await monthNotCharged(world);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.ends,
        world.charge,
    );

    await valueOf(later);
    assert.equal((await valueOf(earlier)).creditNet, 7.5);
    await assertEndedOnce(world);
    await assertAccountHolds(world, ENDED_ACCOUNT);
}
