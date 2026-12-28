// The move of an add-on to its replacement on the date its version is retired,
// beside an add-on booked at the same moment, and one the database fails at its
// contract. That the booking's move and its contract stand together or not at
// all, and who waits for whom, only a database shows, so these run over both
// shipped adapters against PostgreSQL in theirs, on the tenant of
// `a-plan-change-beside-another.js`.
//
// The tenant pays 49 for STANDARD and 10 for the calendar from 16 November.
// Version 2 at 12 replaces it from 16 December, the end of the month paid.

import assert from 'node:assert/strict';

import { BundleRetirementMoveService } from '../../dist/billing/index.js';
import { renewedAt } from './a-due-change-made-late.js';
import { aPaidMonth, assertAccountHolds, monthOf } from './a-plan-change-beside-another.js';
import {
    CALENDAR_2,
    TENANT,
    contractsOf,
    secondWaitsForFirst,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { toldOfItsReplacement, versionBooked } from './an-add-on-switch-beside-another.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const { standard: STANDARD } = PLANS;
const RETIRED_FROM = '2026-12-16';
/** The quarter-hourly run that comes first on the date. */
const FIRST_RUN = new Date(utc(RETIRED_FROM).getTime() + 15 * 60_000);
const MOVED = { moved: 1, failed: 0 };
const FAILED = { moved: 0, failed: 1 };

/** The tenant told of the retirement; `runs()` makes the moves due by the time it is. */
async function aMoveDue(t, installation) {
    const world = await aPaidMonth(t, installation, [CALENDAR], { retiresVersions: true });
    await toldOfItsReplacement(world, utc(RETIRED_FROM));
    const moves = world.provided(BundleRetirementMoveService);
    const at = (moment) => t.mock.timers.setTime(moment.getTime());
    at(FIRST_RUN);
    await renewedAt(world, FIRST_RUN);
    return {
        ...world,
        runs: () => moves.moveDue(new Date()),
        aSecondLater: () => at(new Date(FIRST_RUN.getTime() + 1_000)),
    };
}

/** What the run wrote to the audit log, each entry as its action and why. */
const recorded = async (world) =>
    (await world.rows('audit_logs', TENANT))
        .filter(({ action }) => action.startsWith('BUNDLE_VERSION_RETIREMENT_MOVE'))
        .map(({ action, changes }) => [action, changes.reason ?? null])
        .sort();

/** That the calendar runs on version 2 under one contract, which bills it, the plan and `addOns`. */
async function assertMovedOnce(world, ...addOns) {
    assert.equal(await versionBooked(world), CALENDAR_2.id);
    const inForce = (await contractsOf(world)).filter(({ status }) => status === 'active');
    assert.deepEqual(
        inForce.map(({ names }) => names.filter(([id]) => id !== null).sort()),
        [[STANDARD, CALENDAR_2, ...addOns].map((one) => [one.id, Number(one.monthlyNet)]).sort()],
    );
}

const nextMonthOf = (source, { monthlyNet }) => [
    source,
    Number(monthlyNet),
    RETIRED_FROM,
    '2027-01-16',
];
const CHARGED = [
    monthOf('plan', STANDARD),
    monthOf('bundle', CALENDAR),
    nextMonthOf('plan', STANDARD),
    nextMonthOf('bundle', CALENDAR_2),
];

/** A move the database refuses at its contract: nothing of it stands, and the next run writes it whole. */
export async function assertAFailedAddOnMoveLeavesTheVersion(t, installation) {
    const world = await aMoveDue(t, installation);
    const { audit_logs: _before, ...before } = await world.stored();

    const failed = await withEveryRowRefused(world, 'contract_line_items', world.runs);

    assert.deepEqual(failed, FAILED);
    const { audit_logs: _after, ...after } = await world.stored();
    assert.deepEqual(after, before);
    assert.deepEqual(await recorded(world), [
        ['BUNDLE_VERSION_RETIREMENT_MOVE_FAILED', 'contract-not-written'],
    ]);

    assert.deepEqual(await world.runs(), MOVED);

    await assertMovedOnce(world);
    await assertAccountHolds(world, CHARGED);
}

/** An add-on booked first: the move waits, is decided again in the same run, and its contract names it. */
export async function assertAnAddOnMoveFollowsABooking(t, installation) {
    const world = await aMoveDue(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_bundles',
        () => world.book(DMS),
        () => {
            world.aSecondLater();
            return world.runs();
        },
    );

    assert.equal((await valueOf(earlier)).bundleVersionId, DMS.id);
    assert.deepEqual(await valueOf(later), MOVED);
    assert.deepEqual(await recorded(world), [['BUNDLE_VERSION_RETIREMENT_MOVE', null]]);
    await assertMovedOnce(world, DMS);
}

/** The move first: an add-on booked waits, is decided beside the replacement, and joins its contract. */
export async function assertABookingWaitsForAnAddOnMove(t, installation) {
    const world = await aMoveDue(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.runs,
        () => {
            world.aSecondLater();
            return world.book(DMS);
        },
    );

    assert.deepEqual(await valueOf(earlier), MOVED);
    assert.equal((await valueOf(later)).bundleVersionId, DMS.id);
    await assertMovedOnce(world, DMS);
}
