// A retirement's move on its date, beside whatever else writes the subscription
// at the same moment, and one the database fails halfway through or that comes
// only after the subscription ended. That the move, the ends of its add-ons and
// its contract stand together or not at all, and who waits for whom, only a
// database shows, so these run over both shipped adapters against PostgreSQL in
// theirs, on the tenant of `an-early-switch-beside-another.js`.
//
// The tenant pays 49 for STANDARD from 16 November, whose version is retired
// from 16 December, the end of the month paid: for BUSINESS at 89, which
// includes DMS, or for a version of STANDARD at 52.

import assert from 'node:assert/strict';

import { RetirementMoveService } from '../../dist/billing/index.js';
import { renewedAt } from './a-due-change-made-late.js';
import {
    REST_OF_DMS,
    assertAccountHolds,
    endingAtEight,
    monthOf,
} from './a-plan-change-beside-another.js';
import {
    TENANT,
    bookingOf,
    contractsOf,
    day,
    planOnSale,
    secondWaitsForFirst,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { aTenantTold } from './an-early-switch-beside-another.js';
import { valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const { standard: STANDARD, business: BUSINESS } = PLANS;
const STANDARD_2 = { ...STANDARD, id: 'pv-standard-2', version: 2, monthlyNet: '52.00' };
const RETIRED_FROM = '2026-12-16';
const NEXT_END = '2027-01-16';
/** The quarter-hourly run that comes first on the date. */
const FIRST_RUN = new Date(utc(RETIRED_FROM).getTime() + 15 * 60_000);
const MOVED = { moved: 1, failed: 0 };
const FAILED = { moved: 0, failed: 1 };
const NOTHING_DUE = { moved: 0, failed: 0 };

/** The month from the date the version is retired. */
const nextMonthOf = (source, { monthlyNet }) => [
    source,
    Number(monthlyNet),
    RETIRED_FROM,
    NEXT_END,
];

/** The tenant told of the retirement for `replacement`; `runs()` makes the moves due by the time it is. */
async function aMoveDue(t, installation, addOns, replacement = BUSINESS) {
    const told = { replacement, retiredFrom: utc(RETIRED_FROM) };
    const world = await aTenantTold(t, installation, addOns, told);
    const moves = world.provided(RetirementMoveService);
    const at = (moment) => t.mock.timers.setTime(moment.getTime());
    at(FIRST_RUN);
    await renewedAt(world, FIRST_RUN);
    return { ...world, at, runs: () => moves.moveDue(new Date()) };
}

/** What the run wrote to the audit log, each entry as its action and why. */
const recorded = async (world) =>
    (await world.rows('audit_logs', TENANT))
        .filter(({ action }) => action.startsWith('PLAN_VERSION_RETIREMENT_MOVE'))
        .map(({ action, changes }) => [action, changes.reason ?? null])
        .sort();

/** That the tenant runs on BUSINESS from the date, under one contract that bills it and `addOns`. */
async function assertMovedOnce(world, ...addOns) {
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.equal(subscription.planVersionId, BUSINESS.id);
    const inForce = (await contractsOf(world)).filter(({ status }) => status === 'active');
    assert.deepEqual(
        inForce.map(({ from, until, names }) => [from, until, names.filter(([id]) => id !== null)]),
        [
            [
                RETIRED_FROM,
                null,
                [BUSINESS, ...addOns].map((sold) => [sold.id, Number(sold.monthlyNet)]).sort(),
            ],
        ],
    );
}

const PAID_BEFORE = [monthOf('plan', STANDARD), monthOf('bundle', CALENDAR)];
const PAID_AFTER = [nextMonthOf('plan', BUSINESS), nextMonthOf('bundle', CALENDAR)];

/**
 * A move the database refuses at its contract: the subscription stays on the
 * version retired and every add-on runs on. The next run writes it whole: DMS,
 * which BUSINESS includes, ends on the date.
 */
export async function assertAFailedMoveLeavesThePlan(t, installation) {
    const world = await aMoveDue(t, installation, [CALENDAR, DMS]);
    const { audit_logs: _before, ...before } = await world.stored();

    const failed = await withEveryRowRefused(world, 'contract_line_items', world.runs);

    assert.deepEqual(failed, FAILED);
    const { audit_logs: _after, ...after } = await world.stored();
    assert.deepEqual(after, before);
    assert.deepEqual(await recorded(world), [
        ['PLAN_VERSION_RETIREMENT_MOVE_FAILED', 'contract-not-written'],
    ]);

    assert.deepEqual(await world.runs(), MOVED);

    await assertMovedOnce(world, CALENDAR);
    const bookings = await world.rows('subscription_bundles', TENANT);
    const dms = bookings.find(({ id }) => id === bookingOf(DMS));
    assert.equal(day(dms.canceledEffectiveAt), RETIRED_FROM);
    const [source, , ...days] = nextMonthOf('bundle', DMS);
    await assertAccountHolds(world, [
        ...PAID_BEFORE,
        monthOf('bundle', DMS),
        ...PAID_AFTER,
        // Charged by the renewal before the run came, and given back whole.
        nextMonthOf('bundle', DMS),
        [source, 2 * REST_OF_DMS[1], ...days],
    ]);
}

/** Two runs at once, as two instances make them: the second waits, and finds nothing to move. */
export async function assertASecondRunMovesNothing(t, installation) {
    const world = await aMoveDue(t, installation, [CALENDAR]);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.runs,
        world.runs,
    );

    assert.deepEqual(await valueOf(earlier), MOVED);
    assert.deepEqual(await valueOf(later), NOTHING_DUE);
    assert.deepEqual(await recorded(world), [['PLAN_VERSION_RETIREMENT_MOVE', null]]);
    await assertMovedOnce(world, CALENDAR);
    await assertAccountHolds(world, [...PAID_BEFORE, ...PAID_AFTER]);
}

/** An add-on booked first: the move waits, is decided again, and its contract names the add-on. */
export async function assertTheMoveFollowsABooking(t, installation) {
    const world = await aMoveDue(t, installation, []);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_bundles',
        () => world.book(CALENDAR),
        () => {
            world.at(new Date(FIRST_RUN.getTime() + 1_000));
            return world.runs();
        },
    );

    assert.equal((await valueOf(earlier)).bundleVersionId, CALENDAR.id);
    assert.deepEqual(await valueOf(later), MOVED);
    assert.deepEqual(await recorded(world), [['PLAN_VERSION_RETIREMENT_MOVE', null]]);
    await assertMovedOnce(world, CALENDAR);
}

/** The move first: an add-on booked waits, is decided on the replacement, and joins its contract. */
export async function assertABookingWaitsForTheMove(t, installation) {
    const world = await aMoveDue(t, installation, []);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.runs,
        () => {
            world.at(new Date(FIRST_RUN.getTime() + 1_000));
            return world.book(CALENDAR);
        },
    );

    assert.deepEqual(await valueOf(earlier), MOVED);
    assert.equal((await valueOf(later)).bundleVersionId, CALENDAR.id);
    await assertMovedOnce(world, CALENDAR);
}

/**
 * A run that comes four days after the subscription ended: its contract
 * begins on the date and ends with it, its last month is charged at 52 — 101 with
 * the one before —, and the next run finds nothing.
 */
export async function assertAMoveAfterTheEndIsCharged(t, installation) {
    const world = await aMoveDue(t, installation, [], STANDARD_2);
    await planOnSale(world.pool, STANDARD_2, utc('2026-11-17'));
    world.at(utc('2026-12-20'));
    await world.cancel(utc('2026-12-20'));
    const [cancelled] = await world.rows('subscriptions', TENANT);
    assert.equal(day(cancelled.canceledEffectiveAt), NEXT_END, 'premise: it ends with the month');
    world.at(utc('2027-01-20'));

    assert.deepEqual(await world.runs(), MOVED);
    assert.deepEqual(await world.runs(), NOTHING_DUE);

    const contracts = await contractsOf(world);
    assert.deepEqual(
        contracts.map(({ until, names }) => [until, names.find(([id]) => id !== null)]).sort(),
        [
            [RETIRED_FROM, [STANDARD.id, 49]],
            [NEXT_END, [STANDARD_2.id, 52]],
        ],
    );
    await assertAccountHolds(world, [monthOf('plan', STANDARD), nextMonthOf('plan', STANDARD_2)]);
}

const BOTH_ORDERS = {
    'the tenant first': ({ cancel, runs }) => [cancel, runs],
    'the run first': ({ cancel, runs }) => [runs, cancel],
};

/**
 * A run that comes as the tenant cancels, two hours after a month ended that no
 * run moved yet: whichever writes first, the other waits. The subscription ends
 * with that month and not with the next, it is moved once, and the month is
 * charged at 52, although its contract ends with the cancellation.
 */
export async function assertACancellationBesideTheRunIsChargedOnce(t, installation, order) {
    const world = await endingAtEight(await aMoveDue(t, installation, [], STANDARD_2));
    await planOnSale(world.pool, STANDARD_2, utc('2026-11-17'));
    world.at(new Date(utc(NEXT_END).getTime() + 10 * 60 * 60_000));

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        ...BOTH_ORDERS[order](world),
    );
    await Promise.all([earlier, later].map(valueOf));

    assert.deepEqual(await world.runs(), NOTHING_DUE);
    const [{ canceledEffectiveAt }] = await world.rows('subscriptions', TENANT);
    assert.equal(day(canceledEffectiveAt), NEXT_END);
    assert.deepEqual(await recorded(world), [['PLAN_VERSION_RETIREMENT_MOVE', null]]);
    const contracts = await contractsOf(world);
    const outlivesTheSubscription = ({ until }) => until === null || until > NEXT_END;
    assert.deepEqual(contracts.filter(outlivesTheSubscription), []);
    await assertAccountHolds(world, [monthOf('plan', STANDARD), nextMonthOf('plan', STANDARD_2)]);
}
