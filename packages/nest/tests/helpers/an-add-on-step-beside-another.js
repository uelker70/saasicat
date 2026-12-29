// An add-on moved on its date by a run — to its replacement, once its version is
// retired, or to the version its tenant took for the end of its term — beside an
// add-on booked at the same moment, and one the database fails at its contract.
// That the booking's move and its contract stand together or not at all, and who
// waits for whom, only a database shows, so these run over both shipped adapters
// against PostgreSQL in theirs, on the tenant of `a-plan-change-beside-another.js`.
//
// The tenant pays 49 for STANDARD and 10 for the calendar from 16 November.
// It runs on version 2 at 12 from 16 December, the end of the month paid.

import assert from 'node:assert/strict';

import {
    BundleRetirementMoveService,
    BundleVersionSwitchRunService,
    SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN,
} from '../../dist/billing/index.js';
import { renewedAt } from './a-due-change-made-late.js';
import {
    CHANGED_MEANWHILE,
    aPaidMonth,
    assertAccountHolds,
    codeOf,
    monthOf,
} from './a-plan-change-beside-another.js';
import {
    CALENDAR_2,
    TENANT,
    bookingOf,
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
const BOOKING = bookingOf(CALENDAR);
const THE_DATE = '2026-12-16';
/** The quarter-hourly run that comes first on the date. */
const FIRST_RUN = new Date(utc(THE_DATE).getTime() + 15 * 60_000);
/** Nothing is due yet, so what the tenant does then is asked no second time. */
export const LAST_SECOND_BEFORE = new Date(utc(THE_DATE).getTime() - 1_000);

/** Schedules the calendar's switch to `onto` for the date, as the tenant takes it. */
export async function switchScheduled(world, onto = CALENDAR_2) {
    const scheduled = await world
        .provided(SUBSCRIPTION_BUNDLE_REPOSITORY_TOKEN)
        .scheduleVersion(BOOKING, {
            from: CALENDAR.id,
            to: onto.id,
            effectiveAt: utc(THE_DATE),
            agreement: { termsVersion: null, cancellationNoticeDays: 0, agreedAt: new Date() },
        });
    assert.equal(scheduled.pendingBundleVersionId, onto.id, 'premise: it is scheduled');
}

/**
 * Each run that moves an add-on on its date: what has it due, how it is asked,
 * what it counts, and the audit actions of a move made and one that failed.
 */
export const WAYS = {
    'the replacement of a retired version': {
        due: (world) => toldOfItsReplacement(world, utc(THE_DATE)),
        run: (world) => world.provided(BundleRetirementMoveService).moveDue(new Date()),
        made: { moved: 1, failed: 0 },
        failed: { moved: 0, failed: 1 },
        action: 'BUNDLE_VERSION_RETIREMENT_MOVE',
    },
    'the version taken for the end of the term': {
        due: (world) => switchScheduled(world),
        run: (world) => world.provided(BundleVersionSwitchRunService).switchDue(new Date()),
        made: { switched: 1, failed: 0 },
        failed: { switched: 0, failed: 1 },
        action: 'BUNDLE_VERSION_SWITCH',
    },
};

/**
 * The tenant whose add-on is due to move by `way`; `runs()` makes the moves due
 * by the time it is. It has booked `addOns`, versions of `alsoSold` among them,
 * and what `due` says is due. The clock stands at `now`, and `aSecondLater()`
 * after the first run on the date.
 */
export async function aStepDue(
    t,
    installation,
    way,
    { addOns = [CALENDAR], alsoSold = [], due = WAYS[way].due, now = FIRST_RUN } = {},
) {
    const { run } = WAYS[way];
    const options = { retiresVersions: true, alsoSold };
    const world = await aPaidMonth(t, installation, addOns, options);
    await due(world);
    const at = (moment) => t.mock.timers.setTime(moment.getTime());
    at(now);
    await renewedAt(world, now);
    return {
        ...world,
        runs: () => run(world),
        aSecondLater: () => at(new Date(FIRST_RUN.getTime() + 1_000)),
    };
}

/** What the run wrote to the audit log, each entry as its action and why. */
export const recorded = async (world, way) =>
    (await world.rows('audit_logs', TENANT))
        .filter(({ action }) => action.startsWith(WAYS[way].action))
        .map(({ action, changes }) => [action, changes.reason ?? null])
        .sort();

/** That one contract is in force, which bills `sold` and nothing beside them. */
export async function assertBilledOnce(world, ...sold) {
    const inForce = (await contractsOf(world)).filter(({ status }) => status === 'active');
    assert.deepEqual(
        inForce.map(({ names }) => names.filter(([id]) => id !== null).sort()),
        [sold.map((one) => [one.id, Number(one.monthlyNet)]).sort()],
    );
}

/** That the calendar runs on version 2 under one contract, which bills it, the `plan` and `addOns`. */
export async function assertMovedOnce(world, addOns = [], plan = STANDARD) {
    assert.equal(await versionBooked(world), CALENDAR_2.id);
    const booking = (await world.rows('subscription_bundles', TENANT)).find(
        ({ id }) => id === BOOKING,
    );
    assert.equal(booking.pendingBundleVersionId, null, 'nothing stays scheduled');
    await assertBilledOnce(world, plan, CALENDAR_2, ...addOns);
}

/** The month from the date, of `source`. */
export const nextMonthOf = (source, { monthlyNet }) => [
    source,
    Number(monthlyNet),
    THE_DATE,
    '2027-01-16',
];
/** Both months, the second on version 2. */
export const CHARGED = [
    monthOf('plan', STANDARD),
    monthOf('bundle', CALENDAR),
    nextMonthOf('plan', STANDARD),
    nextMonthOf('bundle', CALENDAR_2),
];

/** A move the database refuses at its contract: nothing of it stands, and the next run writes it whole. */
export async function assertAFailedAddOnStepLeavesTheVersion(t, installation, way) {
    const world = await aStepDue(t, installation, way);
    const { audit_logs: _before, ...before } = await world.stored();

    const failed = await withEveryRowRefused(world, 'contract_line_items', world.runs);

    assert.deepEqual(failed, WAYS[way].failed);
    const { audit_logs: _after, ...after } = await world.stored();
    assert.deepEqual(after, before);
    assert.deepEqual(await recorded(world, way), [
        [`${WAYS[way].action}_FAILED`, 'contract-not-written'],
    ]);

    assert.deepEqual(await world.runs(), WAYS[way].made);

    await assertMovedOnce(world);
    await assertAccountHolds(world, CHARGED);
}

/** An add-on booked in the last second before the date: the move waits, is decided again in the same run, and its contract names it. */
export async function assertAnAddOnStepFollowsABooking(t, installation, way) {
    const world = await aStepDue(t, installation, way, { now: LAST_SECOND_BEFORE });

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
    assert.deepEqual(await valueOf(later), WAYS[way].made);
    assert.deepEqual(await recorded(world, way), [[WAYS[way].action, null]]);
    await assertMovedOnce(world, [DMS]);
}

/** The move first: an add-on booked waits, is refused with nothing booked, and booked again joins its contract. */
export async function assertABookingWaitsForAnAddOnStep(t, installation, way) {
    const world = await aStepDue(t, installation, way);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.runs,
        () => world.book(DMS),
    );

    assert.deepEqual(await valueOf(earlier), WAYS[way].made);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    await assertMovedOnce(world);
    world.aSecondLater();
    assert.equal((await world.book(DMS)).bundleVersionId, DMS.id);
    await assertMovedOnce(world, [DMS]);
}
