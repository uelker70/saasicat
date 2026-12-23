// The conversion of a trial that ran out beside whatever else writes the same
// subscription at the same moment, and one the database fails halfway through.
// That whoever comes second waits for the lock on the subscription and decides
// on what the first committed, and that a conversion is there whole or not at
// all, only a database shows, so these run over both shipped adapters against
// PostgreSQL in theirs.
//
// `installation` is what each of them hands in, as `a-trial-in-the-database.js`
// takes it, on an empty database. Every race is held at a known point: the
// first party is stopped at a write inside its transaction, and let go once
// the second is seen waiting in the database.

import assert from 'node:assert/strict';

import {
    CALENDAR_2,
    NEIGHBOUR,
    TENANT,
    aTrialInTheDatabase,
    bookingOf,
} from './a-trial-in-the-database.js';
import {
    AN_HOUR_LATE,
    PLANS,
    TRIAL_ENDED,
    agreedAt,
    refusalOf,
    secondsAfter,
} from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { followed } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const { standard: STANDARD, business: BUSINESS } = PLANS;
const PERIOD = ['2026-11-16', '2026-12-16'];
const paid = (source, { monthlyNet }) => [source, Number(monthlyNet), ...PERIOD];
const day = (stored) => stored?.slice(0, 'YYYY-MM-DD'.length) ?? null;
/** The order the rows of a set are compared in, whatever ids they were given. */
const sorted = (entries) => entries.map((entry) => JSON.stringify(entry)).sort();

/** The value a followed call came to, or its refusal thrown. */
async function valueOf(call) {
    const { value, error } = await call.outcome;
    if (error) throw error;
    return value;
}

/**
 * Runs `first` until it is stopped at its write to `table`, inside its
 * transaction, starts `second`, and lets `first` go on once `second` is seen
 * waiting for it. Both have ended when this answers, or throws: a transaction
 * left open would hold up the next test's empty database.
 */
async function secondWaitsForFirst({ watch }, table, first, second) {
    const gate = await watch.gate(table);
    const earlier = followed(first());
    let later;
    try {
        await watch.untilWaiting(1, `the first call at ${table}`, [earlier]);
        later = followed(second());
        await watch.untilWaiting(2, 'the second call at the subscription', [earlier, later]);
    } finally {
        await gate.open();
        await earlier.outcome;
        await later?.outcome;
    }
    return { earlier, later };
}

/**
 * Converts the trial while another transaction holds what `holds` locks, lets
 * that one make its `change` and commit once the conversion is seen waiting,
 * and answers how the conversion ended.
 */
async function convertedBesideAChange({ watch, convert }, { holds, change = null }) {
    const other = await watch.transaction();
    let converting;
    let end = 'ROLLBACK';
    try {
        await other.client.query(...holds);
        converting = followed(convert());
        await watch.untilWaiting(1, 'the conversion', [converting]);
        if (change) await other.client.query(...change);
        end = 'COMMIT';
    } finally {
        await other.end(end);
        await converting?.outcome;
    }
    return converting;
}

/** The charges of `TENANT`, each as `[source, net, from, until]`. */
async function charged({ rows }) {
    const entries = await rows('subscriber_ledger_entries', TENANT);
    return entries.map((entry) => [
        entry.source,
        entry.amountNet,
        day(entry.periodStart),
        day(entry.periodEnd),
    ]);
}

/** The contracts of `TENANT` in force on some day, each with the versions its lines name, and their prices. */
async function contractsOf({ rows }) {
    const lines = await rows('contract_line_items', TENANT);
    const contracts = await rows('subscription_contracts', TENANT);
    return contracts
        .filter(({ effectiveFrom, effectiveUntil }) => effectiveUntil !== effectiveFrom)
        .map(({ id, status, effectiveFrom, effectiveUntil }) => ({
            id,
            status,
            from: day(effectiveFrom),
            until: day(effectiveUntil),
            names: lines
                .filter((line) => line.contractId === id)
                .map((line) => [line.sourceVersionId, line.priceNet])
                .sort(),
        }));
}

/**
 * That `TENANT` pays `plan` and `addOns` for the month from the trial's end,
 * each once, every add-on in its first period and none beside them in one,
 * under the contract in force, which this answers.
 */
async function assertPaidOnce(world, plan, ...addOns) {
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.deepEqual(
        [
            subscription.status,
            day(subscription.currentPeriodStart),
            day(subscription.currentPeriodEnd),
        ],
        ['ACTIVE', ...PERIOD],
    );
    const bookings = await world.rows('subscription_bundles', TENANT);
    assert.deepEqual(
        bookings
            .filter((booking) => booking.currentPeriodStart)
            .map((booking) => [
                booking.bundleVersionId,
                day(booking.currentPeriodStart),
                day(booking.currentPeriodEnd),
            ]),
        addOns.map(({ id }) => [id, ...PERIOD]),
    );
    assert.deepEqual(
        sorted(await charged(world)),
        sorted([paid('plan', plan), ...addOns.map((addOn) => paid('bundle', addOn))]),
    );
    const inForce = (await contractsOf(world)).filter(({ status }) => status === 'active');
    assert.deepEqual(
        inForce.map(({ from, names }) => [from, names]),
        [
            [
                PERIOD[0],
                [plan, ...addOns].map(({ id, monthlyNet }) => [id, Number(monthlyNet)]).sort(),
            ],
        ],
    );
    return inForce[0];
}

/** That the conversion wrote `TENANT` one contract, naming `plan` and `addOns`, each paid once. */
async function assertConvertedTo(world, plan, ...addOns) {
    const contract = await assertPaidOnce(world, plan, ...addOns);
    assert.equal((await contractsOf(world)).length, 1);
    return contract;
}

/** Two calls at once: the second waits, and answers what the first wrote. */
export async function assertTwoConversionsAreOne(t, installation) {
    const world = await aTrialInTheDatabase(t, installation, { addOns: [[CALENDAR]] });

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_contracts',
        () => world.convert(),
        () => world.convert(),
    );

    const [first, second] = [await valueOf(earlier), await valueOf(later)];
    const contract = await assertConvertedTo(world, STANDARD, CALENDAR);
    assert.deepEqual(
        [first.converted, first.contract],
        [true, { outcome: 'first', contractId: contract.id }],
    );
    assert.deepEqual(
        [second.converted, second.contract, second.charges],
        [false, { outcome: 'kept', contractId: contract.id }, []],
    );
}

/** The conversion first: the cancellation waits, and ends the paid subscription with its month. */
export async function assertACancellationWaitsForTheConversion(t, installation) {
    const world = await aTrialInTheDatabase(t, installation, { addOns: [[CALENDAR]] });

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_contracts',
        () => world.convert(),
        () => world.cancel(),
    );

    assert.equal((await valueOf(earlier)).converted, true);
    const { canceledEffectiveAt, alreadyCanceled } = await valueOf(later);
    assert.deepEqual([canceledEffectiveAt, alreadyCanceled], [utc(PERIOD[1]), false]);
    const contract = await assertConvertedTo(world, STANDARD, CALENDAR);
    assert.equal(contract.until, PERIOD[1]);
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.equal(day(subscription.canceledEffectiveAt), PERIOD[1]);
}

/**
 * When the cancellation the conversion waits for is declared, and what the
 * conversion is then refused with: one declared in the trial's last second
 * lands as the trial ends, one declared after it at once, and ends the
 * subscription.
 */
const CANCELLATIONS = {
    'in the last second of the trial': {
        declaredAt: secondsAfter(TRIAL_ENDED, -1),
        landsAt: TRIAL_ENDED,
        code: 'TRIAL_CANCELLED',
    },
    'after the trial ended': {
        declaredAt: AN_HOUR_LATE,
        landsAt: AN_HOUR_LATE,
        code: 'SUBSCRIPTION_ENDED',
    },
};

/** The cancellation first: the conversion waits, and is refused with nothing charged. */
export async function assertTheConversionWaitsForACancellation(t, installation, declared) {
    const { declaredAt, landsAt, code } = CANCELLATIONS[declared];
    const world = await aTrialInTheDatabase(t, installation, { addOns: [[CALENDAR]] });

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscriptions',
        () => world.cancel(declaredAt),
        () => world.convert(),
    );

    assert.deepEqual((await valueOf(earlier)).canceledEffectiveAt, landsAt);
    const canceledEffectiveAt = landsAt.toISOString();
    assert.deepEqual(await refusalOf(valueOf(later)), [409, code, { canceledEffectiveAt }]);
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.deepEqual(new Date(`${subscription.canceledEffectiveAt}Z`), landsAt);
    assert.equal(subscription.currentPeriodStart, null);
    const [booking] = await world.rows('subscription_bundles', TENANT);
    assert.equal(booking.currentPeriodStart, null);
    assert.deepEqual([await contractsOf(world), await charged(world)], [[], []]);
}

/**
 * The conversion first: the booking waits, and joins the paid subscription. It
 * begins at its own moment, so the contract naming it follows the
 * conversion's, on the same day.
 */
export async function assertABookingWaitsForTheConversion(t, installation) {
    const world = await aTrialInTheDatabase(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_contracts',
        () => world.convert(),
        () => world.book(CALENDAR),
    );

    assert.equal((await valueOf(earlier)).converted, true);
    assert.equal((await valueOf(later)).bundleVersionId, CALENDAR.id);
    await assertPaidOnce(world, STANDARD, CALENDAR);
}

/** The booking first: the conversion waits, and takes it into its contract. */
export async function assertTheConversionWaitsForABooking(t, installation) {
    const world = await aTrialInTheDatabase(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_bundles',
        () => world.book(CALENDAR),
        () => world.convert(),
    );

    assert.equal((await valueOf(earlier)).bundleVersionId, CALENDAR.id);
    assert.equal((await valueOf(later)).converted, true);
    await assertConvertedTo(world, STANDARD, CALENDAR);
}

const REFUSES_EVERY_ROW = 'refuses_every_row';

/**
 * A conversion whose write to `table` the database refuses, after all it
 * writes before: a change of plan, an add-on the new plan includes, one that
 * goes on, and a contract to replace. Nothing of it stands, and the next call
 * converts the trial whole.
 */
export async function assertAFailedWriteLeavesTheTrial(t, installation, table) {
    const { termsVersion, cancellationNoticeDays, agreedAt: agreed } = agreedAt(utc('2026-11-12'));
    const world = await aTrialInTheDatabase(t, installation, {
        subscription: {
            pendingPlan: BUSINESS.key,
            pendingBillingCycle: 'MONTHLY',
            pendingEffectiveAt: TRIAL_ENDED,
            pendingChangeVersionId: BUSINESS.id,
            pendingTermsVersion: termsVersion,
            pendingCancellationNoticeDays: cancellationNoticeDays,
            pendingAgreedAt: agreed,
        },
        addOns: [[DMS], [CALENDAR]],
        contract: true,
    });
    const before = await world.stored();
    // Not checked against the rows that stand, so only what is written from now on fails.
    await world.pool.query(
        `ALTER TABLE "${table}" ADD CONSTRAINT ${REFUSES_EVERY_ROW} CHECK (false) NOT VALID`,
    );
    try {
        await assert.rejects(world.convert(), (error) =>
            [error.message, error.cause?.message].join().includes(REFUSES_EVERY_ROW),
        );
    } finally {
        await world.pool.query(`ALTER TABLE "${table}" DROP CONSTRAINT ${REFUSES_EVERY_ROW}`);
    }

    assert.deepEqual(await world.stored(), before);
    const { contract } = await world.convert();
    const { id } = await assertConvertedTo(world, BUSINESS, CALENDAR);
    assert.deepEqual(contract, { outcome: 'replaced', contractId: id });
    const bookings = await world.rows('subscription_bundles', TENANT);
    const covered = bookings.find((booking) => booking.id === bookingOf(DMS));
    assert.equal(day(covered.canceledEffectiveAt), PERIOD[0]);
}

/** Two tenants whose trials ran out: converting either leaves every row of the other as it was. */
export async function assertTheOtherTenantIsUntouched(t, installation) {
    const world = await aTrialInTheDatabase(t, installation, {
        addOns: [[CALENDAR]],
        contract: true,
    });

    const inItsTrial = await world.stored(NEIGHBOUR);
    assert.equal((await world.convert(TENANT)).converted, true);
    assert.deepEqual(await world.stored(NEIGHBOUR), inItsTrial);

    const paying = await world.stored(TENANT);
    for (const [table, rows] of Object.entries(paying)) assert.ok(rows.length > 0, table);
    assert.equal((await world.convert(NEIGHBOUR)).converted, true);
    assert.deepEqual(await world.stored(TENANT), paying);
}

const SUBSCRIPTION_HELD = [
    'SELECT 1 FROM "subscriptions" WHERE "tenantId" = $1 FOR NO KEY UPDATE',
    [TENANT],
];
const CANCELLED_FOR_THE_TRIALS_END = {
    canceledAt: utc('2026-11-14').toISOString(),
    canceledEffectiveAt: TRIAL_ENDED.toISOString(),
};
const NOT_CANCELLED = { canceledAt: null, canceledEffectiveAt: null };

/** The statement that sets `columns` of the booking of the calendar. */
const calendarSet = (columns) => [
    `UPDATE "subscription_bundles"
        SET ${Object.keys(columns).map((name, index) => `"${name}" = $${index + 2}`)}
      WHERE "id" = $1`,
    [bookingOf(CALENDAR), ...Object.values(columns)],
];

/**
 * What another request may do to a booking after the conversion read it and
 * before it holds the subscription: how the calendar was booked, what the
 * change writes, and the add-ons paid after it.
 */
const CHANGES_TO_A_BOOKING = {
    cancelled: { change: CANCELLED_FOR_THE_TRIALS_END, paid: [] },
    uncancelled: {
        booked: CANCELLED_FOR_THE_TRIALS_END,
        change: NOT_CANCELLED,
        paid: [CALENDAR],
    },
    switched: { change: { bundleVersionId: CALENDAR_2.id }, paid: [CALENDAR_2] },
};

/** The booking of the calendar `changed` before the conversion holds the subscription: it is decided again. */
export async function assertDecidedAgainOnABooking(t, installation, changed) {
    const { booked = {}, change, paid: after } = CHANGES_TO_A_BOOKING[changed];
    const world = await aTrialInTheDatabase(t, installation, { addOns: [[CALENDAR, booked]] });

    const converting = await convertedBesideAChange(world, {
        holds: SUBSCRIPTION_HELD,
        change: calendarSet(change),
    });

    assert.equal((await valueOf(converting)).converted, true);
    await assertConvertedTo(world, STANDARD, ...after);
}

/**
 * The calendar cancelled while the conversion already holds the subscription,
 * which the cancellation of an add-on does not ask for: its first period is
 * not opened over the cancellation. The call is refused with all of it rolled
 * back, and the next one converts the trial without the add-on.
 */
export async function assertAnAddOnCancelledUnderTheLockIsNotPaid(t, installation) {
    const world = await aTrialInTheDatabase(t, installation, { addOns: [[CALENDAR]] });
    const { subscription_bundles: _, ...before } = await world.stored();

    const converting = await convertedBesideAChange(world, {
        holds: calendarSet(CANCELLED_FOR_THE_TRIALS_END),
    });

    const [status, code] = await refusalOf(valueOf(converting));
    assert.deepEqual([status, code], [409, 'SUBSCRIPTION_CHANGED']);
    const { subscription_bundles: bookings, ...after } = await world.stored();
    assert.deepEqual(after, before);
    assert.deepEqual(
        bookings.map((booking) => booking.currentPeriodStart),
        [null],
    );
    assert.equal((await world.convert()).converted, true);
    await assertConvertedTo(world, STANDARD);
}
