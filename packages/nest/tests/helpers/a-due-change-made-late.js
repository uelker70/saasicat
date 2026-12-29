// A scheduled plan change made after its date, by the platform an application
// starts: the renewal ran first, a run could not write the change, or the
// tenant cancelled or booked an add-on before any run came. That the account
// waits meanwhile and holds the price shown from the date on, with the
// subscription, its add-ons and its contract beside it, is read from the rows,
// so these run over both shipped adapters against PostgreSQL in theirs.
//
// `installation` is what `a-trial-in-the-database.js` takes, on an empty
// database.

import assert from 'node:assert/strict';

import {
    PendingPlanMaterializationService,
    SubscriberChargeService,
    computeNextBundlePeriod,
    computeNextPeriod,
} from '../../dist/billing/index.js';
import {
    TENANT,
    aTrialInTheDatabase,
    bookingOf,
    charged,
    contractsOf,
    day,
    storedMoment,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS, addOn, refusedWith } from './covered-add-ons.js';

const { calendar: CALENDAR } = ADD_ONS;
/** 20 a month, and holds everything the calendar does. */
const PLANNER = addOn('bv-planner', 'Planner', ['CALENDAR', 'PLAN'], 20);
const { standard: STANDARD, business: BUSINESS } = PLANS;
/** The end of the trial, from which BUSINESS is paid by the month. */
const PAID_FROM = '2026-11-16';
const CHOSEN_ON = '2026-12-01';
/** The end of the month paid, which the change is scheduled for. */
const DUE_ON = '2026-12-16';
const A_MONTH_LATER = '2027-01-16';
const TWO_MONTHS_LATER = '2027-02-16';
const MADE_ON = '2027-01-20';
const CANCELLED_ON = '2026-12-20';
const BOOKED_ON = '2026-12-20';
const MADE_BEFORE_THE_MONTH_ENDS = '2027-01-05';

const movedTo = (moment, columns) =>
    Object.fromEntries(columns.map((column) => [column, storedMoment(moment[column])]));
const WINDOW = ['currentPeriodStart', 'currentPeriodEnd'];
const ENDS = ['canceledAt', 'canceledEffectiveAt'];

/** Writes `window` to the row `id` of `table`; nothing where the period on it still runs. */
async function windowWritten(pool, table, id, window) {
    if (!window) return;
    const columns = Object.keys(window);
    await pool.query(
        `UPDATE "${table}" SET ${columns.map((name, index) => `"${name}" = $${index + 2}`)} ` +
            'WHERE "id" = $1',
        [id, ...Object.values(window).map((moment) => moment?.toISOString() ?? null)],
    );
}

/** The renewal of an application at `now`, as the guide writes it: every window that is over, then the account. */
export async function renewedAt(world, now) {
    const [row] = await world.rows('subscriptions', TENANT);
    const subscription = {
        ...row,
        ...movedTo(row, [...WINDOW, ...ENDS, 'pendingEffectiveAt']),
    };
    const plan = {
        ...subscription,
        endsAt: subscription.canceledEffectiveAt ?? subscription.canceledAt,
    };
    await windowWritten(world.pool, 'subscriptions', row.id, computeNextPeriod(subscription, now));
    for (const booked of await world.rows('subscription_bundles', TENANT)) {
        const booking = {
            ...booked,
            ...movedTo(booked, [...WINDOW, ...ENDS, 'startedAt', 'minimumTermEndsAt']),
        };
        const next = computeNextBundlePeriod(booking, plan, now);
        await windowWritten(world.pool, 'subscription_bundles', booked.id, next);
    }
    return world.provided(SubscriberChargeService).recordDueCharges(TENANT, now);
}

/**
 * A tenant paying BUSINESS and the calendar by the month since 16 November, who
 * chose on 1 December to move to STANDARD, which is scheduled for the 16th; and
 * the jobs of its application, each at the moment it is handed.
 */
async function aChangeScheduled(t, installation) {
    const world = await aTrialInTheDatabase(t, installation, {
        subscription: { plan: BUSINESS.key, planVersionId: BUSINESS.id },
        addOns: [[CALENDAR]],
        makesScheduledChanges: true,
        alsoSold: [PLANNER],
    });
    await world.convert();
    const at = (moment) => {
        t.mock.timers.setTime(utc(moment).getTime());
        return utc(moment);
    };
    const changes = world.provided(PendingPlanMaterializationService);

    at(CHOSEN_ON);
    const { immediate } = await world.routes('TenantBillingController').changePlan(world.request, {
        plan: STANDARD.key,
        billingCycle: 'MONTHLY',
        planVersionId: STANDARD.id,
    });
    assert.equal(immediate, false, 'premise: the change waits for the end of the month paid');

    return {
        ...world,
        cancelOn: (moment) => world.cancel(at(moment)),
        bookOn: (moment, version) => {
            at(moment);
            return world.book(version);
        },
        chooseOn: (moment, { key, id }) => {
            at(moment);
            return world.routes('TenantBillingController').changePlan(world.request, {
                plan: key,
                billingCycle: 'MONTHLY',
                planVersionId: id,
            });
        },
        renewOn: (moment) => renewedAt(world, at(moment)),
        makeDueOn: (moment) => changes.materializeDuePlanChanges(at(moment)),
    };
}

const month = (source, net, from, until) => [source, net, from, until];
const PAID_ON_BUSINESS = [
    month('plan', 89, PAID_FROM, DUE_ON),
    month('bundle', 10, PAID_FROM, DUE_ON),
];
const FROM_THE_DATE = [
    month('plan', 49, DUE_ON, A_MONTH_LATER),
    month('bundle', 10, DUE_ON, A_MONTH_LATER),
];
const AND_THE_MONTH_AFTER = [
    month('plan', 49, A_MONTH_LATER, TWO_MONTHS_LATER),
    month('bundle', 10, A_MONTH_LATER, TWO_MONTHS_LATER),
];

/** The order the rows of a set are compared in, whatever ids they were given. */
const sorted = (entries) => entries.map((entry) => JSON.stringify(entry)).sort();
const assertAccountHolds = async (world, entries) =>
    assert.deepEqual(sorted(await charged(world)), sorted(entries));

/** That the tenant is on STANDARD in the month from `from` to `until`, under one contract from the date on. */
async function assertOnStandardIn(world, from, until) {
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.deepEqual(
        [
            subscription.planVersionId,
            subscription.pendingPlan,
            day(subscription.currentPeriodStart),
            day(subscription.currentPeriodEnd),
            subscription.billingAnchorDay,
        ],
        [STANDARD.id, null, from, until, 16],
    );
    const contracts = await contractsOf(world);
    const inForce = contracts.filter(({ status }) => status === 'active');
    assert.deepEqual(
        inForce.map((contract) => [
            contract.from,
            contract.names.find(([id]) => id === STANDARD.id),
        ]),
        [[DUE_ON, [STANDARD.id, 49]]],
    );
}

/** The renewal opens the month first and charges none of it; the run charges it at the price shown. */
export async function assertTheRenewalMayComeFirst(t, installation) {
    const world = await aChangeScheduled(t, installation);

    assert.deepEqual(await world.renewOn(DUE_ON), []);
    await assertAccountHolds(world, PAID_ON_BUSINESS);

    assert.deepEqual(await world.makeDueOn(DUE_ON), { applied: 1 });
    await assertOnStandardIn(world, DUE_ON, A_MONTH_LATER);
    await assertAccountHolds(world, [...PAID_ON_BUSINESS, ...FROM_THE_DATE]);
}

/**
 * The database refuses the contract of the first run, and the next comes five
 * weeks after the date: each month since is charged at the price shown, and
 * the subscription stands in the one that runs.
 */
export async function assertARunThatFailedIsMadeUpFor(t, installation) {
    const world = await aChangeScheduled(t, installation);
    await world.renewOn(DUE_ON);

    const failed = await withEveryRowRefused(world, 'contract_line_items', () =>
        world.makeDueOn(DUE_ON),
    );
    assert.deepEqual(failed, { applied: 0 });
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.deepEqual(
        [subscription.planVersionId, subscription.pendingPlan],
        [BUSINESS.id, STANDARD.key],
    );
    assert.deepEqual(await world.renewOn(MADE_ON), []);
    await assertAccountHolds(world, PAID_ON_BUSINESS);

    assert.deepEqual(await world.makeDueOn(MADE_ON), { applied: 1 });
    await assertOnStandardIn(world, A_MONTH_LATER, TWO_MONTHS_LATER);
    await assertAccountHolds(world, [
        ...PAID_ON_BUSINESS,
        ...FROM_THE_DATE,
        ...AND_THE_MONTH_AFTER,
    ]);
}

/**
 * The database refuses the contract of the change as the tenant chooses BUSINESS
 * after all: the choice is refused with nothing written. Asked again, the change
 * is made and the month charged at its price, and BUSINESS begins at once.
 */
export async function assertAChoiceIsRefusedWithTheChange(t, installation) {
    const world = await aChangeScheduled(t, installation);
    await world.renewOn(DUE_ON);
    const stands = async () => [
        await world.rows('subscriptions', TENANT),
        await world.rows('subscription_bundles', TENANT),
        await contractsOf(world),
        await charged(world),
    ];
    const before = await stands();

    await withEveryRowRefused(world, 'contract_line_items', () =>
        assert.rejects(
            world.chooseOn(CANCELLED_ON, BUSINESS),
            refusedWith('PLAN_CHANGE_CONTRACT_NOT_WRITTEN'),
        ),
    );
    assert.deepEqual(await stands(), before);

    await assert.rejects(
        world.chooseOn(CANCELLED_ON, BUSINESS),
        refusedWith('SUBSCRIPTION_CHANGED'),
    );
    await assertOnStandardIn(world, DUE_ON, A_MONTH_LATER);
    await assertAccountHolds(world, [...PAID_ON_BUSINESS, ...FROM_THE_DATE]);
    const { immediate } = await world.chooseOn(CANCELLED_ON, BUSINESS);
    assert.equal(immediate, true);
}

/** No run came, and the tenant cancels: the change is made first, and the cancellation lands on its month. */
export async function assertACancellationMakesTheDueChangeFirst(t, installation) {
    const world = await aChangeScheduled(t, installation);
    await world.renewOn(DUE_ON);

    await world.cancelOn(CANCELLED_ON);

    await assertOnStandardIn(world, DUE_ON, A_MONTH_LATER);
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.equal(day(subscription.canceledEffectiveAt), A_MONTH_LATER);
    assert.deepEqual(await world.makeDueOn(MADE_ON), { applied: 0 });
    await assertAccountHolds(world, [...PAID_ON_BUSINESS, ...FROM_THE_DATE]);
}

/**
 * No run came by the 20th, and the tenant books Planner, which ends the calendar
 * it holds then: the change is made first, and the tenant is asked again. The run
 * after finds nothing left to make, and the calendar is credited from Planner's
 * booking on.
 */
export async function assertAnAddOnBookedSinceCountsFromItsBooking(t, installation) {
    const world = await aChangeScheduled(t, installation);
    await world.renewOn(DUE_ON);
    await assert.rejects(world.bookOn(BOOKED_ON, PLANNER), refusedWith('SUBSCRIPTION_CHANGED'));
    await assertOnStandardIn(world, DUE_ON, A_MONTH_LATER);
    await world.bookOn(BOOKED_ON, PLANNER);

    assert.deepEqual(await world.makeDueOn(MADE_BEFORE_THE_MONTH_ENDS), { applied: 0 });

    const bookings = await world.rows('subscription_bundles', TENANT);
    const calendar = bookings.find(({ id }) => id === bookingOf(CALENDAR));
    assert.equal(day(calendar.canceledEffectiveAt), BOOKED_ON);
    // 27 of 31 days: Planner at 20 for them, and the calendar's 10 back.
    await assertAccountHolds(world, [
        ...PAID_ON_BUSINESS,
        ...FROM_THE_DATE,
        month('bundle', 17.42, BOOKED_ON, A_MONTH_LATER),
        month('bundle', -8.71, BOOKED_ON, A_MONTH_LATER),
    ]);
}
