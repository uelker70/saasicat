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

import { RetirementMoveService, SubscriberChargeService } from '../../dist/billing/index.js';
import { renewedAt } from './a-due-change-made-late.js';
import {
    CHANGED_MEANWHILE,
    assertAccountHolds,
    codeOf,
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
import { ADD_ONS, addOn } from './covered-add-ons.js';
import { aTenantTold } from './an-early-switch-beside-another.js';
import { valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const { standard: STANDARD, business: BUSINESS } = PLANS;
export const STANDARD_2 = { ...STANDARD, id: 'pv-standard-2', version: 2, monthlyNet: '52.00' };
/** 5 a month beside STANDARD and 3 beside BUSINESS. */
const WAREHOUSE = addOn('bv-warehouse', 'Warehouse', ['WAREHOUSE'], 5, {
    pricingOverrides: [{ planId: BUSINESS.key, monthlyNet: '3.00', yearlyNet: null }],
});
const RETIRED_FROM = '2026-12-16';
const NEXT_END = '2027-01-16';
const SECOND_END = '2027-02-16';
/** The quarter-hourly run that comes first on the date. */
export const FIRST_RUN = new Date(utc(RETIRED_FROM).getTime() + 15 * 60_000);
export const MOVED = { moved: 1, failed: 0 };
const FAILED = { moved: 0, failed: 1 };
export const NOTHING_DUE = { moved: 0, failed: 0 };

/** The month from the date the version is retired. */
const nextMonthOf = (source, { monthlyNet }) => [
    source,
    Number(monthlyNet),
    RETIRED_FROM,
    NEXT_END,
];

/** The last second before the date: nothing is due yet. */
const LAST_SECOND_BEFORE = new Date(utc(RETIRED_FROM).getTime() - 1_000);

/**
 * The tenant told of the retirement for `replacement`, at `now`; `runs()` makes
 * the moves due by the time it is.
 */
export async function aMoveDue(t, installation, addOns, replacement = BUSINESS, now = FIRST_RUN) {
    const told = { replacement, retiredFrom: utc(RETIRED_FROM), alsoSold: [WAREHOUSE] };
    const world = await aTenantTold(t, installation, addOns, told);
    const moves = world.provided(RetirementMoveService);
    const at = (moment) => t.mock.timers.setTime(moment.getTime());
    at(now);
    await renewedAt(world, now);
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
 * which BUSINESS includes, ends on the date, and nothing of it was charged from
 * there although the renewal came first.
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
    await assertAccountHolds(world, [...PAID_BEFORE, monthOf('bundle', DMS), ...PAID_AFTER]);
}

const PAID_WITH_WAREHOUSE = [monthOf('plan', STANDARD), monthOf('bundle', WAREHOUSE)];
const FROM_THE_DATE = [
    nextMonthOf('plan', BUSINESS),
    ['bundle', 3, RETIRED_FROM, NEXT_END],
    ['plan', Number(BUSINESS.monthlyNet), NEXT_END, SECOND_END],
    ['bundle', 3, NEXT_END, SECOND_END],
];

/**
 * An add-on that costs 5 beside the version retired and 3 beside BUSINESS, once
 * two renewals came before any run: neither month is charged until the move is
 * made, and each then costs 3.
 */
export async function assertAnAddOnCostsTheReplacementsPrice(t, installation) {
    const world = await aMoveDue(t, installation, [WAREHOUSE]);
    world.at(utc('2027-01-20'));
    await renewedAt(world, new Date());
    await assertAccountHolds(world, PAID_WITH_WAREHOUSE);

    assert.deepEqual(await world.runs(), MOVED);

    await assertAccountHolds(world, [...PAID_WITH_WAREHOUSE, ...FROM_THE_DATE]);
}

/** The renewal that charges the account and the run at one moment: the month costs 3, once. */
export async function assertTheAccountBesideTheRunChargesOnce(t, installation) {
    const world = await aMoveDue(t, installation, [WAREHOUSE]);

    const [run] = await Promise.all([world.runs(), world.charge(), world.charge()]);
    await world.charge();

    assert.deepEqual(run, MOVED);
    await assertAccountHolds(world, [...PAID_WITH_WAREHOUSE, ...FROM_THE_DATE.slice(0, 2)]);
}

/**
 * What a deletion charges while the move is due, since none comes for a
 * subscription that is gone: each month from the date at the lower of what was
 * paid and what was announced, 49 of 89 for the plan and 3 of 5 for the add-on.
 */
export async function assertADeletionChargesWhatWaited(t, installation) {
    const world = await aMoveDue(t, installation, [WAREHOUSE]);
    const now = utc('2027-01-20');
    world.at(now);
    const account = world.provided(SubscriberChargeService);
    const named = await account.workOutDueCharges(TENANT, now);

    const written = await account.recordChargesBeforeErasing(TENANT, now);

    const amounts = (charges) =>
        charges.map(({ amountNet }) => Number(amountNet)).sort((one, other) => one - other);
    assert.deepEqual(amounts([...named.charges, ...named.awaitingRenewal]), [3, 3, 49, 49]);
    assert.deepEqual(amounts(written), [3, 3, 49, 49]);
    await assertAccountHolds(world, [
        ...PAID_WITH_WAREHOUSE,
        nextMonthOf('plan', STANDARD),
        ['bundle', 3, RETIRED_FROM, NEXT_END],
        ['plan', 49, NEXT_END, SECOND_END],
        ['bundle', 3, NEXT_END, SECOND_END],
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

/** An add-on booked in the last second before the date: the move waits, is decided again, and its contract names the add-on. */
export async function assertTheMoveFollowsABooking(t, installation) {
    const world = await aMoveDue(t, installation, [], BUSINESS, LAST_SECOND_BEFORE);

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

/** The move first: an add-on booked waits, is refused with nothing booked, and booked again joins the contract. */
export async function assertABookingWaitsForTheMove(t, installation) {
    const world = await aMoveDue(t, installation, []);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.runs,
        () => world.book(CALENDAR),
    );

    assert.deepEqual(await valueOf(earlier), MOVED);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    await assertMovedOnce(world);
    world.at(new Date(FIRST_RUN.getTime() + 1_000));
    assert.equal((await world.book(CALENDAR)).bundleVersionId, CALENDAR.id);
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
