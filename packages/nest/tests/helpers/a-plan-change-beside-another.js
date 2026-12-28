// A plan changed at once beside whatever else writes the same subscription, its
// account or its subscriber at the same moment, and one the database fails
// halfway through or as it commits. That the change, the ends of its add-ons
// and its contract stand together or not at all, and who waits for whom, only a
// database shows, so these run over both shipped adapters against PostgreSQL in
// theirs.
//
// `installation` is what each of them hands in, as `a-trial-in-the-database.js`
// takes it, on an empty database. Every race is held at a known point: a party
// is stopped at a write inside its transaction, or at a lock another session
// holds, and let go once the other is seen waiting or has ended.

import assert from 'node:assert/strict';

import { SubscriberChargeService } from '../../dist/billing/index.js';
import { PromoCodesService } from '../../dist/promo/index.js';
import { SubscriberJoinService } from '../../dist/subscriber/index.js';
import { countedHolds } from './a-join-beside-another.js';
import {
    TENANT,
    aTrialInTheDatabase,
    bookingOf,
    charged,
    contractsOf,
    day,
    inserted,
    secondWaitsForFirst,
    withEveryCommitRefused,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS, refusalOf } from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { followed, valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const { standard: STANDARD, business: BUSINESS } = PLANS;
const TRIAL_END = '2026-11-16';
const PAID_UNTIL = '2026-12-16';
/** Halfway through the month paid, fifteen of its thirty days left. */
const CHANGED_ON = '2026-12-01';
const names = (...sold) => sold.map(({ id, monthlyNet }) => [id, Number(monthlyNet)]).sort();
/** The order the rows of a set are compared in, whatever ids they were given. */
const sorted = (entries) => entries.map((entry) => JSON.stringify(entry)).sort();

export const CHANGED_MEANWHILE = [409, 'SUBSCRIPTION_CHANGED'];
export const NOT_WRITTEN = [503, 'PLAN_CHANGE_CONTRACT_NOT_WRITTEN'];
export const codeOf = async (call) => (await refusalOf(valueOf(call))).slice(0, 2);

/**
 * The tenant paying STANDARD and `addOns` for the month from the end of its
 * trial, on 1 December, and what the races are made of. `options` are those of
 * the installation (`aTrialInTheDatabase`).
 */
export async function aPaidMonth(t, installation, addOns = [CALENDAR], options = {}) {
    const world = await aTrialInTheDatabase(t, installation, {
        addOns: addOns.map((one) => [one]),
        ...options,
    });
    await world.convert();
    t.mock.timers.setTime(utc(CHANGED_ON).getTime());
    const plans = world.routes('TenantBillingController');
    const charges = world.provided(SubscriberChargeService);
    return {
        ...world,
        /** The change to BUSINESS a tenant asks for, on the version its page showed. */
        change: (billingCycle = 'MONTHLY') =>
            plans.changePlan(world.request, {
                plan: BUSINESS.key,
                billingCycle,
                planVersionId: BUSINESS.id,
            }),
        charge: () => charges.recordDueCharges(TENANT),
        /**
         * Moves the clock on, for what is written after a contract of
         * 1 December: one follows another only from a later moment.
         */
        aSecondLater: () => t.mock.timers.setTime(utc(CHANGED_ON).getTime() + 1_000),
    };
}

/** The month of `source`, paid as the trial converted. */
export const monthOf = (source, { monthlyNet }) => [
    source,
    Number(monthlyNet),
    TRIAL_END,
    PAID_UNTIL,
];
/** Half the month at BUSINESS less half of it at STANDARD: (89 - 49) / 2. */
const DIFFERENCE = ['plan', 20, CHANGED_ON, PAID_UNTIL];
/** Half the month of DMS, which BUSINESS includes: 15 / 2. */
export const REST_OF_DMS = ['bundle', -7.5, CHANGED_ON, PAID_UNTIL];

/** The version `subscription` of `TENANT` is bound to now. */
export async function versionBound(world) {
    const [subscription] = await world.rows('subscriptions', TENANT);
    return subscription.planVersionId;
}

/**
 * That the tenant runs on BUSINESS, in the month it paid, under one contract
 * from 1 December, which bills it and `addOns`. One that a booking of the same
 * day replaced ran for no day and is passed over.
 */
export async function assertChangedOnce(world, ...addOns) {
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.deepEqual(
        [
            subscription.planVersionId,
            day(subscription.currentPeriodStart),
            day(subscription.currentPeriodEnd),
        ],
        [BUSINESS.id, TRIAL_END, PAID_UNTIL],
    );
    const contracts = await contractsOf(world);
    assert.deepEqual(
        contracts
            .filter(({ from, until }) => from !== until)
            .map(({ status, from, until }) => [status, from, until])
            .sort(),
        [
            ['active', CHANGED_ON, null],
            ['superseded', TRIAL_END, CHANGED_ON],
        ],
    );
    const inForce = contracts.find(({ status }) => status === 'active');
    // A line at nothing names what BUSINESS includes, and no version.
    const billed = inForce.names.filter(([versionId]) => versionId !== null);
    assert.deepEqual(billed, names(BUSINESS, ...addOns));
}

/** That the account holds `entries` and nothing beside them, and a further run adds nothing. */
export async function assertAccountHolds(world, entries) {
    assert.deepEqual(sorted(await charged(world)), sorted(entries));
    assert.deepEqual(await world.charge(), []);
}

/** A change whose write to `table` the database refuses, its contract superseded by then. */
export async function assertAFailedWriteLeavesThePlan(t, installation, table) {
    const world = await aPaidMonth(t, installation, [CALENDAR, DMS]);
    const before = await world.stored();

    const refused = await withEveryRowRefused(world, table, () => codeOf(followed(world.change())));

    assert.deepEqual(refused, NOT_WRITTEN);
    assert.deepEqual(await world.stored(), before);
    await assertTheNextChangeIsWhole(world);
}

/** A change the database refuses as it commits, with everything of it written. */
export async function assertAFailedCommitLeavesThePlan(t, installation) {
    const world = await aPaidMonth(t, installation, [CALENDAR, DMS]);
    const before = await world.stored();

    const refused = await withEveryCommitRefused(world, () => codeOf(followed(world.change())));

    assert.deepEqual(refused, NOT_WRITTEN);
    assert.deepEqual(await world.stored(), before);
    await assertTheNextChangeIsWhole(world);
}

/**
 * That the change asked for again is written whole: BUSINESS includes DMS,
 * which ends, and the account holds each part of it once.
 */
async function assertTheNextChangeIsWhole(world) {
    await world.change();
    await assertChangedOnce(world, CALENDAR);
    const bookings = await world.rows('subscription_bundles', TENANT);
    const covered = bookings.find((booking) => booking.id === bookingOf(DMS));
    assert.equal(day(covered.canceledEffectiveAt), CHANGED_ON);
    await assertAccountHolds(world, [
        monthOf('plan', STANDARD),
        monthOf('bundle', CALENDAR),
        monthOf('bundle', DMS),
        DIFFERENCE,
        REST_OF_DMS,
    ]);
}

/** What the account holds after the change of a tenant that also pays the calendar. */
const CHANGED_ACCOUNT = [monthOf('plan', STANDARD), monthOf('bundle', CALENDAR), DIFFERENCE];

/** Two changes at once, as a page sent twice makes them: the second waits, and is refused. */
export async function assertASecondChangeIsRefused(t, installation) {
    const world = await aPaidMonth(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.change,
        world.change,
    );

    assert.equal((await valueOf(earlier)).immediate, true);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    await assertChangedOnce(world, CALENDAR);
    await assertAccountHolds(world, CHANGED_ACCOUNT);
}

/** The change first: the booking waits, is decided on the new plan, and joins its contract. */
export async function assertABookingWaitsForTheChange(t, installation) {
    const world = await aPaidMonth(t, installation, []);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.change,
        () => {
            world.aSecondLater();
            return world.book(CALENDAR);
        },
    );

    assert.equal((await valueOf(earlier)).immediate, true);
    assert.equal((await valueOf(later)).bundleVersionId, CALENDAR.id);
    await assertChangedOnce(world, CALENDAR);
}

/** The change first: a booking of what the new plan includes waits, and is refused as covered. */
export async function assertABookingTheNewPlanIncludesIsRefused(t, installation) {
    const world = await aPaidMonth(t, installation, []);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.change,
        () => {
            world.aSecondLater();
            return world.book(DMS);
        },
    );

    assert.equal((await valueOf(earlier)).immediate, true);
    assert.deepEqual(await codeOf(later), [422, 'BUNDLE_ALREADY_COVERED']);
    assert.deepEqual(await world.rows('subscription_bundles', TENANT), []);
    await assertChangedOnce(world);
}

/** The booking first: the change waits, and is refused with nothing of it written. */
export async function assertTheChangeWaitsForABooking(t, installation) {
    const world = await aPaidMonth(t, installation, []);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_bundles',
        () => world.book(CALENDAR),
        world.change,
    );

    assert.equal((await valueOf(earlier)).bundleVersionId, CALENDAR.id);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    assert.equal(await versionBound(world), STANDARD.id);
    world.aSecondLater();
    await world.change();
    await assertChangedOnce(world, CALENDAR);
}

/** Takes the month of `source`, the add-on's or the plan's, off the account again, as one no run has charged yet. */
export const monthNotCharged = ({ pool }, source = 'bundle') =>
    pool.query('DELETE FROM "subscriber_ledger_entries" WHERE "source" = $1', [source]);

/**
 * A run that charges the account first: the change waits for the account, is
 * then decided on what the run wrote, and both are charged once.
 */
export async function assertTheChangeWaitsForACharge(t, installation) {
    const world = await aPaidMonth(t, installation);
    await monthNotCharged(world);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscriber_ledger_entries',
        world.charge,
        world.change,
    );

    assert.equal((await valueOf(earlier)).length, 1);
    assert.equal((await valueOf(later)).immediate, true);
    await assertChangedOnce(world, CALENDAR);
    await assertAccountHolds(world, CHANGED_ACCOUNT);
}

/** Runs `beside` to its end while the change `asked` for is stopped with its contract half written, and lets the change on. */
export async function besideAnOpenChange(world, beside, asked = world.change) {
    const gate = await world.watch.gate('contract_line_items');
    const change = followed(asked());
    try {
        await world.watch.untilWaiting(1, 'the change at its contract', [change]);
        return { other: await beside(), change };
    } finally {
        await gate.open();
        await change.outcome;
    }
}

/**
 * The change first, its contract superseded and not committed: a run that
 * charges the account neither waits for it nor is aborted, charges what the
 * contract it reads bills, and the change is charged on top of it.
 */
export async function assertAChargeGoesOnBesideTheChange(t, installation) {
    const world = await aPaidMonth(t, installation);

    const { other, change } = await besideAnOpenChange(world, async () => {
        await monthNotCharged(world);
        return world.charge();
    });

    assert.deepEqual(
        other.map(({ source, amountNet }) => [source, amountNet]),
        [['bundle', 10]],
    );
    assert.equal((await valueOf(change)).immediate, true);
    await assertChangedOnce(world, CALENDAR);
    await assertAccountHolds(world, CHANGED_ACCOUNT);
}

/** Ten percent off the plan for three months. */
const CODE = 'TENOFF';

/** The code, on sale, and what redeems it for the subscription of `TENANT`. */
async function aCodeToRedeem(world) {
    await inserted(world.pool, 'promo_codes', {
        id: 'promo-1',
        code: CODE,
        valueType: 'PERCENT',
        value: 10,
        durationType: 'MONTHS',
        durationValue: 3,
        firstTimeCustomersOnly: false,
        createdById: 'operator-1',
        updatedAt: utc(TRIAL_END),
    });
    const [subscription] = await world.rows('subscriptions', TENANT);
    const redeeming = { code: CODE, tenantId: TENANT, subscriptionId: subscription.id };
    return () => world.provided(PromoCodesService).redeem(redeeming);
}

/** The codes the contract in force takes off. */
async function codesInForce(world) {
    const contracts = await world.rows('subscription_contracts', TENANT);
    const { id } = contracts.find(({ status }) => status === 'active');
    const lines = await world.rows('contract_line_items', TENANT);
    return lines
        .filter((line) => line.contractId === id && line.kind === 'discount')
        .map((line) => line.sourceKey);
}

const SUBSCRIPTION_HELD = [
    'SELECT 1 FROM "subscriptions" WHERE "tenantId" = $1 FOR NO KEY UPDATE',
    [TENANT],
];

/**
 * Runs `beside` to its end after the change was decided and its contract
 * composed, and before it holds the subscription: another session holds the
 * row until then, and commits what `beside` writes through its client. Answers
 * how the change ended. `asked` is another request that waits for the row
 * `held` locks.
 */
export async function besideAComposedChange(
    world,
    beside,
    asked = world.change,
    held = SUBSCRIPTION_HELD,
) {
    const other = await world.watch.transaction();
    let change;
    let ends = 'ROLLBACK';
    try {
        await other.client.query(...held);
        change = followed(asked());
        await world.watch.untilWaiting(1, 'the request at the row held', [change]);
        await beside(other.client);
        ends = 'COMMIT';
    } finally {
        await other.end(ends);
        await change?.outcome;
    }
    return change;
}

/**
 * A code redeemed after the contract was composed and before the change holds
 * the subscription: a redemption takes no turn on the subscription, so the
 * change reads it again there, is refused, and names the code when it is made
 * again.
 */
export async function assertACodeRedeemedMeanwhileRefusesTheChange(t, installation) {
    const world = await aPaidMonth(t, installation);
    const redeem = await aCodeToRedeem(world);

    const change = await besideAComposedChange(world, redeem);

    assert.deepEqual(await codeOf(change), CHANGED_MEANWHILE);
    assert.equal(await versionBound(world), STANDARD.id);
    assert.equal((await contractsOf(world)).length, 1);
    await world.change();
    await assertChangedOnce(world, CALENDAR);
    assert.deepEqual(await codesInForce(world), [CODE]);
}

/** Ten days after the month paid ended, 21 of the 31 days of the next one left. */
export const TEN_DAYS_LATE = '2026-12-26';
const NEXT_PAID_UNTIL = '2027-01-16';

/** The month after the one paid, of `source`. */
export const nextMonthOf = (source, { monthlyNet }) => [
    source,
    Number(monthlyNet),
    PAID_UNTIL,
    NEXT_PAID_UNTIL,
];

/** What the renewal job writes of the plan on that day. */
export const theRenewalMovesThePlan = (renewal) =>
    renewal.query(
        'UPDATE "subscriptions" SET "currentPeriodStart" = $2, "currentPeriodEnd" = $3 ' +
            'WHERE "tenantId" = $1',
        [TENANT, PAID_UNTIL, NEXT_PAID_UNTIL],
    );

/**
 * The application's renewal job comes ten days late and moves the window on
 * after a change into a year charged the month in between and before it holds
 * the subscription: the change is refused as changed, that month is charged
 * once, and made again the change sets its rest off.
 */
export async function assertARenewalMeanwhileRefusesAChangeIntoAYear(t, installation) {
    const world = await aPaidMonth(t, installation, []);
    t.mock.timers.setTime(utc(TEN_DAYS_LATE).getTime());
    const intoAYear = () => world.change('YEARLY');
    const paid = monthOf('plan', STANDARD);
    const next = nextMonthOf('plan', STANDARD);

    const change = await besideAComposedChange(world, theRenewalMovesThePlan, intoAYear);

    assert.deepEqual(await codeOf(change), CHANGED_MEANWHILE);
    assert.equal(await versionBound(world), STANDARD.id);
    await assertAccountHolds(world, [paid, next]);
    await intoAYear();
    assert.equal(await versionBound(world), BUSINESS.id);
    // 890 a year less 21 of 31 days of the 49.
    await assertAccountHolds(world, [paid, next, ['plan', 856.81, TEN_DAYS_LATE, '2027-12-26']]);
}

/**
 * A change into a year ten days after the month paid ended, with no renewal
 * come: it charges the month in between and moves the add-on on to it itself,
 * and does not take that for another request's write.
 */
export async function assertAChangeIntoAYearMovesItsAddOnsOn(t, installation) {
    const world = await aPaidMonth(t, installation);
    t.mock.timers.setTime(utc(TEN_DAYS_LATE).getTime());

    await world.change('YEARLY');

    assert.equal(await versionBound(world), BUSINESS.id);
    const [booking] = await world.rows('subscription_bundles', TENANT);
    assert.deepEqual(
        [day(booking.currentPeriodStart), day(booking.currentPeriodEnd)],
        [PAID_UNTIL, NEXT_PAID_UNTIL],
    );
    await assertAccountHolds(world, [
        monthOf('plan', STANDARD),
        monthOf('bundle', CALENDAR),
        nextMonthOf('plan', STANDARD),
        nextMonthOf('bundle', CALENDAR),
        ['plan', 856.81, TEN_DAYS_LATE, '2027-12-26'],
    ]);
}

/** DMS, which BUSINESS includes, for that month, and 21 of its 31 days back. */
export const DMS_ENDED_LATE = [
    nextMonthOf('bundle', DMS),
    ['bundle', -10.16, TEN_DAYS_LATE, NEXT_PAID_UNTIL],
];
/** The plan for that month: STANDARD, and 40 more for BUSINESS for those 21 days. */
const PLAN_RENEWED_LATE = [
    nextMonthOf('plan', STANDARD),
    ['plan', 27.1, TEN_DAYS_LATE, NEXT_PAID_UNTIL],
];

/**
 * A change in the same rhythm ten days after the month paid ended, with no
 * renewal come: it charges the add-on it ends for the month in between and
 * credits its rest, and leaves the plan, the change in it included, to the
 * renewal.
 */
export async function assertAnUpgradeChargesTheAddOnItEnds(t, installation) {
    const world = await aPaidMonth(t, installation, [DMS]);
    t.mock.timers.setTime(utc(TEN_DAYS_LATE).getTime());

    await world.change();

    assert.equal(await versionBound(world), BUSINESS.id);
    const [booking] = await world.rows('subscription_bundles', TENANT);
    assert.equal(day(booking.canceledEffectiveAt), TEN_DAYS_LATE);
    const byTheChange = [monthOf('plan', STANDARD), monthOf('bundle', DMS), ...DMS_ENDED_LATE];
    await assertAccountHolds(world, byTheChange);

    await theRenewalMovesThePlan(world.pool);
    await world.charge();
    await assertAccountHolds(world, [...byTheChange, ...PLAN_RENEWED_LATE]);
}

/**
 * A late renewal that moves the plan on after such a change charged the add-on
 * and before it holds the subscription: it is refused as changed, the add-on's
 * month is charged once, and made again it costs the same.
 */
export async function assertARenewalMeanwhileRefusesAnUpgrade(t, installation) {
    const world = await aPaidMonth(t, installation, [DMS]);
    t.mock.timers.setTime(utc(TEN_DAYS_LATE).getTime());

    const change = await besideAComposedChange(world, theRenewalMovesThePlan);

    assert.deepEqual(await codeOf(change), CHANGED_MEANWHILE);
    assert.equal(await versionBound(world), STANDARD.id);
    await world.charge();
    const paid = [monthOf('plan', STANDARD), monthOf('bundle', DMS)];
    await assertAccountHolds(world, [
        ...paid,
        nextMonthOf('plan', STANDARD),
        nextMonthOf('bundle', DMS),
    ]);
    await world.change();
    await assertAccountHolds(world, [...paid, ...DMS_ENDED_LATE, ...PLAN_RENEWED_LATE]);
}

/**
 * The day the month paid ended, two hours after it did: until the next is
 * charged, a cancellation leaves at its end.
 */
const THAT_MORNING = new Date('2026-12-16T10:00:00.000Z');

/**
 * `world` with its periods from eight to eight, under a contract that agreed to
 * no notice, and `cancel()`, its tenant's declaration. The clock is the caller's.
 */
export async function endingAtEight(world) {
    await world.pool.query('UPDATE "subscription_contracts" SET "cancellationNoticeDays" = 0');
    for (const [table, start, end] of [
        ['subscriptions', 'currentPeriodStart', 'currentPeriodEnd'],
        ['subscription_bundles', 'currentPeriodStart', 'currentPeriodEnd'],
        ['subscriber_ledger_entries', 'periodStart', 'periodEnd'],
    ]) {
        await world.pool.query(
            `UPDATE "${table}" SET "${start}" = "${start}" + interval '8 hours', ` +
                `"${end}" = "${end}" + interval '8 hours'`,
        );
    }
    const account = world.routes('TenantBillingController');
    return { ...world, cancel: () => account.cancelSubscription(world.request, {}) };
}

/** The tenant that morning, no renewal come. Its contract names `addOns`, paid for the same month. */
async function theMorningTheMonthEnded(t, installation, addOns = []) {
    const world = await endingAtEight(await aPaidMonth(t, installation, addOns));
    t.mock.timers.setTime(THAT_MORNING.getTime());
    return world;
}

/** The day the subscription of `TENANT` ends; null while it runs on. */
async function endsOn(world) {
    const [{ canceledEffectiveAt }] = await world.rows('subscriptions', TENANT);
    return canceledEffectiveAt && day(canceledEffectiveAt);
}

/**
 * A change charges the month that runs after a cancellation was decided and
 * before it holds the subscription: the cancellation asks the account again and
 * leaves with that month, not with the one before it.
 */
export async function assertACancellationSeesAMonthChargedMeanwhile(t, installation) {
    const world = await theMorningTheMonthEnded(t, installation);
    const charges = world.provided(SubscriberChargeService);

    const cancellation = await besideAComposedChange(
        world,
        () => charges.recordChargesBefore(TENANT, THAT_MORNING),
        world.cancel,
    );

    await valueOf(cancellation);
    assert.equal(await endsOn(world), NEXT_PAID_UNTIL);
    await assertAccountHolds(world, [monthOf('plan', STANDARD), nextMonthOf('plan', STANDARD)]);
}

/**
 * The late renewal opens the next month of an add-on after its cancellation was
 * dated by the month before and before it is written: the cancellation is
 * refused as changed with nothing written, and asked again it ends the add-on
 * with the month opened, which is the last one charged.
 */
export async function assertACancelledAddOnEndsWithTheMonthOpenedMeanwhile(t, installation) {
    const world = await theMorningTheMonthEnded(t, installation, [CALENDAR]);
    const id = bookingOf(CALENDAR);
    const addOns = world.routes('GeneratedTenantSubscriptionBundlesController');
    const cancelTheAddOn = () => addOns.cancel(world.request, id);
    const bookingStored = async () => (await world.rows('subscription_bundles', TENANT))[0];
    const renewal = async (client) => {
        for (const table of ['subscriptions', 'subscription_bundles']) {
            await client.query(
                `UPDATE "${table}" SET "currentPeriodStart" = "currentPeriodEnd", ` +
                    `"currentPeriodEnd" = "currentPeriodEnd" + interval '1 month'`,
            );
        }
    };

    const refused = await besideAComposedChange(world, renewal, cancelTheAddOn, [
        'SELECT 1 FROM "subscription_bundles" WHERE "id" = $1 FOR NO KEY UPDATE',
        [id],
    ]);

    assert.deepEqual(await codeOf(refused), CHANGED_MEANWHILE);
    const standing = await bookingStored();
    assert.equal(day(standing.currentPeriodEnd), NEXT_PAID_UNTIL);
    assert.deepEqual([standing.canceledAt, standing.canceledEffectiveAt], [null, null]);

    await cancelTheAddOn();

    assert.equal(day((await bookingStored()).canceledEffectiveAt), NEXT_PAID_UNTIL);
    await world.charge();
    await assertAccountHolds(world, [
        monthOf('plan', STANDARD),
        monthOf('bundle', CALENDAR),
        nextMonthOf('plan', STANDARD),
        nextMonthOf('bundle', CALENDAR),
    ]);
}

/**
 * The cancellation first, held at its write: a change into a year waits for the
 * account, charges nothing past the end declared, and is refused.
 */
export async function assertAChangeChargesNothingPastAnEndDeclared(t, installation) {
    const world = await theMorningTheMonthEnded(t, installation);

    const { earlier, later } = await secondWaitsForFirst(world, 'subscriptions', world.cancel, () =>
        world.change('YEARLY'),
    );

    await valueOf(earlier);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    assert.equal(await endsOn(world), PAID_UNTIL);
    await assertAccountHolds(world, [monthOf('plan', STANDARD)]);
}

/**
 * A code redeemed after the change read the redemptions under the lock and
 * before it commits: neither waits for the other nor is aborted, and the
 * contract does not name the code.
 */
export async function assertACodeRedeemedBesideTheWriteIsNotNamed(t, installation) {
    const world = await aPaidMonth(t, installation);
    const redeem = await aCodeToRedeem(world);

    const { other, change } = await besideAnOpenChange(world, redeem);

    assert.equal(other.promoCodeId, 'promo-1');
    assert.equal((await valueOf(change)).immediate, true);
    await assertChangedOnce(world, CALENDAR);
    assert.deepEqual(await codesInForce(world), []);
}

/**
 * The subscriber of `TENANT` and the earlier one it is joined into, which has
 * no live tenant, beside the join itself, counted.
 */
async function aReturn(world, { persistence }) {
    const { subscriberRepository, subscriberJoinRepository } = persistence.entitlement;
    const { rlsBypass, transactionRunner } = persistence.core;
    const across = (work) => rlsBypass.runWithBypass(work);
    await world.watch.guardJoins();
    const into = await across(async () => {
        const earlier = await subscriberRepository.createForTenant({
            tenantId: 't0',
            legalName: `Tenant ${TENANT}`,
        });
        await subscriberRepository.unlinkTenant('t0', utc(TRIAL_END));
        return earlier.id;
    });
    const { id: from } = await across(() => subscriberRepository.findByTenantId(TENANT));
    const counted = countedHolds(subscriberJoinRepository);
    const joins = new SubscriberJoinService(
        counted.port,
        transactionRunner,
        subscriberRepository,
        rlsBypass,
    );
    const why = { reason: 'The same customer, back with a new account', kind: 'same-entity' };
    return {
        from,
        into,
        join: () => joins.join(from, into, why, 'operator:1'),
        /** That the join was made, and at its first attempt: nothing aborted it. */
        async assertJoinedOnce(call) {
            assert.equal((await valueOf(call)).join.intoSubscriberId, into);
            assert.equal(counted.holds(), 1, 'the join was aborted and tried once more');
        },
        async assertContractsMoved() {
            const contracts = await world.rows('subscription_contracts', TENANT);
            const named = contracts.map(({ subscriberId }) => subscriberId);
            assert.deepEqual([...new Set(named)], [into]);
        },
    };
}

/** That the account, brought up to date, holds the change once, whoever charged it. */
async function assertChargedInTheEnd(world) {
    await world.charge();
    await assertAccountHolds(world, CHANGED_ACCOUNT);
}

/** The change first: the join waits for the contract it replaces, and moves both contracts. */
export async function assertAJoinWaitsForTheChange(t, installation) {
    const world = await aPaidMonth(t, installation);
    const returning = await aReturn(world, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.change,
        returning.join,
    );

    assert.equal((await valueOf(earlier)).immediate, true);
    await returning.assertJoinedOnce(later);
    await assertChangedOnce(world, CALENDAR);
    await returning.assertContractsMoved();
    await assertChargedInTheEnd(world);
}

/**
 * The join first: the change read the subscriber before it and waits at the
 * contract it replaces. Its own names a subscriber joined by then, so nothing
 * of the change is written; made again, it is written at the earlier one.
 */
export async function assertTheChangeWaitsForAJoin(t, installation) {
    const world = await aPaidMonth(t, installation);
    const returning = await aReturn(world, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscriber_joins',
        returning.join,
        world.change,
    );

    await returning.assertJoinedOnce(earlier);
    assert.deepEqual(await codeOf(later), NOT_WRITTEN);
    assert.equal(await versionBound(world), STANDARD.id);
    assert.equal((await contractsOf(world)).length, 1);
    await world.change();
    await assertChangedOnce(world, CALENDAR);
    await returning.assertContractsMoved();
    await assertChargedInTheEnd(world);
}

/**
 * A join made after the change was decided and before it holds the
 * subscription: the change names its party under the lock, and is written at
 * the earlier subscriber.
 */
export async function assertTheChangeFollowsAJoinMadeMeanwhile(t, installation) {
    const world = await aPaidMonth(t, installation);
    const returning = await aReturn(world, installation);

    const change = await besideAComposedChange(world, returning.join);

    assert.equal((await valueOf(change)).immediate, true);
    await assertChangedOnce(world, CALENDAR);
    await returning.assertContractsMoved();
    await assertChargedInTheEnd(world);
}
