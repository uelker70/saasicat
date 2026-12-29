// The contract an activation still owes, written by whoever comes first while
// another comes for it at the same moment (`SC-CHG-057`): two runs of the
// account, a run beside a booking, a cancellation or an end at once. One
// contract is written, from the day of the activation; where that comes before
// the activation has booked its add-ons, the activation's own takes its place
// from the same day, and where the contract before it ended with the
// subscription in the meantime, it takes that one's place all the same. That
// the second waits for the first, that the activation and its record of the
// contract stand or fall together, and that a store hands the record back as it
// was written, only a database shows, so these run over both shipped adapters
// against PostgreSQL in theirs, on the tenant of `a-trial-in-the-database.js`.

import assert from 'node:assert/strict';

import {
    CONTRACT_FREEZE_PORT_TOKEN,
    OnboardingAddOnsService,
    SubscriberChargeService,
} from '../../dist/billing/index.js';
import {
    TENANT,
    aTrialInTheDatabase,
    charged,
    contractsOf,
    day,
    secondWaitsForFirst,
    withEveryCommitRefused,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR } = ADD_ONS;
const { business: BUSINESS, standard: STANDARD } = PLANS;
const ACTIVATED_ON = '2026-11-16';
const PAID_UNTIL = '2026-12-16';
const THREE_DAYS_LATER = '2026-11-19';
const THE_MONTH = ['plan', Number(STANDARD.monthlyNet), ACTIVATED_ON, PAID_UNTIL];

/** A tenant without a trial, a contract or a charge, which activates STANDARD at its version on sale. */
async function aTenantToActivate(t, installation) {
    const world = await aTrialInTheDatabase(t, installation, {
        subscription: { status: 'ACTIVE', trialEndsAt: null },
    });
    const plans = world.routes('TenantBillingController');
    const charges = world.provided(SubscriberChargeService);
    const notices = async () => {
        const { rows } = await world.pool.query(
            `SELECT "kind", "content" FROM "subscription_notices" ORDER BY "kind"`,
        );
        return rows.filter(({ kind }) => kind === 'activation-contract-due');
    };
    return {
        ...world,
        activates: (chosen = {}) =>
            plans.completeOnboardingSubscription(world.request, {
                plan: STANDARD.key,
                billingCycle: 'MONTHLY',
                ...chosen,
            }),
        charge: () => charges.recordDueCharges(TENANT),
        notices,
        at: (moment) => t.mock.timers.setTime(utc(moment).getTime()),
    };
}

/** That tenant three days after it activated STANDARD, whose contract the database refused. */
async function activatedWithoutItsContract(t, installation) {
    const world = await aTenantToActivate(t, installation);
    await withEveryRowRefused(world, 'subscription_contracts', world.activates);
    assert.deepEqual(await contractsOf(world), []);
    assert.equal((await world.notices()).length, 1);
    world.at(THREE_DAYS_LATER);
    return world;
}

/** What each contract bills from which day to which, the earliest first. */
const billedBy = async (world) =>
    (await contractsOf(world))
        .map(({ status, from, until, names }) => [from, until, status, names.map(([id]) => id)])
        .sort();

async function assertAccountHolds(world, entries) {
    assert.deepEqual((await charged(world)).sort(), entries.sort());
    assert.deepEqual(await world.charge(), []);
}

/** Two runs at once: the second waits, and the contract is written once, from the activation. */
export async function assertTwoRunsWriteItOnce(t, installation) {
    const world = await activatedWithoutItsContract(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.charge,
        world.charge,
    );

    const written = [...(await valueOf(earlier)), ...(await valueOf(later))];
    assert.equal(written.length, 1);
    assert.deepEqual(await billedBy(world), [[ACTIVATED_ON, null, 'active', [STANDARD.id]]]);
    await assertAccountHolds(world, [THE_MONTH]);
}

/** A run first: the booking waits, and its contract follows the one from the activation. */
export async function assertABookingFollowsTheContractOfARun(t, installation) {
    const world = await activatedWithoutItsContract(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.charge,
        () => world.book(CALENDAR),
    );

    await valueOf(earlier);
    assert.equal((await valueOf(later)).bundleVersionId, CALENDAR.id);
    await assertBothArePriced(world);
}

/** The booking first: refused once, for it wrote the contract, and the run that waited writes no second. */
export async function assertARunLeavesTheContractOfABooking(t, installation) {
    const world = await activatedWithoutItsContract(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        () => world.book(CALENDAR),
        world.charge,
    );

    const { error } = await earlier.outcome;
    assert.deepEqual([error?.getStatus?.(), error?.getResponse?.().code], REFUSED_ONCE);
    await valueOf(later);
    assert.deepEqual(await billedBy(world), [[ACTIVATED_ON, null, 'active', [STANDARD.id]]]);
    assert.equal((await world.book(CALENDAR)).bundleVersionId, CALENDAR.id);
    await assertBothArePriced(world);
}
const REFUSED_ONCE = [409, 'SUBSCRIPTION_CHANGED'];

/** STANDARD from the activation, and the calendar beside it from its booking. */
async function assertBothArePriced(world) {
    assert.deepEqual(await billedBy(world), [
        [ACTIVATED_ON, THREE_DAYS_LATER, 'superseded', [STANDARD.id]],
        [THREE_DAYS_LATER, null, 'active', [CALENDAR.id, STANDARD.id].sort()],
    ]);
    // 27 of the 30 days of the month paid.
    const restOfTheMonth = (Number(CALENDAR.monthlyNet) * 27) / 30;
    await assertAccountHolds(world, [
        THE_MONTH,
        ['bundle', restOfTheMonth, THREE_DAYS_LATER, PAID_UNTIL],
    ]);
}

/** A run first: a cancellation waits for the contract it writes, and ends it. */
export async function assertACancellationEndsTheContractOfARun(t, installation) {
    const world = await activatedWithoutItsContract(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.charge,
        () => world.cancel(utc(THREE_DAYS_LATER)),
    );

    await valueOf(earlier);
    await valueOf(later);
    const [subscription] = await world.rows('subscriptions', TENANT);
    assert.deepEqual(await billedBy(world), [
        [ACTIVATED_ON, day(subscription.canceledEffectiveAt), 'active', [STANDARD.id]],
    ]);
    await assertAccountHolds(world, [THE_MONTH]);
}

const CHANGED_ON = '2026-11-17';

/**
 * That tenant, charged on STANDARD since the 16th and on BUSINESS since the
 * 17th, whose contract the database refused, and `endsItsContract`: the
 * subscription is over at once on the 19th, and the contract they left is what
 * there is to end with it.
 */
async function endedOnAPlanWithoutItsContract(t, installation) {
    const world = await aTenantToActivate(t, installation);
    await world.activates();
    await world.charge();
    world.at(CHANGED_ON);
    const activates = () => world.activates({ plan: BUSINESS.key });
    await withEveryRowRefused(world, 'subscription_contracts', activates);
    world.at(THREE_DAYS_LATER);
    const endedAt = utc(THREE_DAYS_LATER);
    await world.pool.query(
        `UPDATE "subscriptions" SET "status" = 'CANCELED', "canceledAt" = $2,
         "canceledEffectiveAt" = $2 WHERE "tenantId" = $1`,
        [TENANT, endedAt.toISOString()],
    );
    const freeze = world.provided(CONTRACT_FREEZE_PORT_TOKEN);
    return { ...world, endsItsContract: () => freeze.endOnCancellation(TENANT, endedAt) };
}

/** One contract after the other: STANDARD for a day, and BUSINESS until the end. */
async function assertOneFollowsTheOther(world) {
    assert.deepEqual(await billedBy(world), [
        [ACTIVATED_ON, CHANGED_ON, 'superseded', [STANDARD.id]],
        [CHANGED_ON, THREE_DAYS_LATER, 'terminated', [BUSINESS.id]],
    ]);
    // BUSINESS opens a month of its own: 89 less the 29 of 30 days left of the
    // 49 paid. Nothing is credited for the end, which the application wrote into
    // the row itself.
    await assertAccountHolds(world, [THE_MONTH, ['plan', 41.63, CHANGED_ON, '2026-12-17']]);
}

/** The contract the tenant left ended with the subscription: the one due takes its place from its own day. */
export async function assertItTakesThePlaceOfOneEndedSince(t, installation) {
    const world = await endedOnAPlanWithoutItsContract(t, installation);
    await world.endsItsContract();
    assert.deepEqual(await billedBy(world), [
        [ACTIVATED_ON, THREE_DAYS_LATER, 'terminated', [STANDARD.id]],
    ]);

    await world.charge();

    await assertOneFollowsTheOther(world);
}

/** That contract ended while a run comes for the one due: the run finds it ended, and takes its place. */
export async function assertARunFollowsTheEndOfTheOneBefore(t, installation) {
    const world = await endedOnAPlanWithoutItsContract(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_contracts',
        world.endsItsContract,
        world.charge,
    );

    await valueOf(earlier);
    await valueOf(later);
    await assertOneFollowsTheOther(world);
}

/**
 * A run between the plan of an activation and the booking of its add-on: the
 * contract it wrote without the add-on ends as it begins, the activation's own
 * runs from the same moment, and the period charged once.
 */
export async function assertTheActivationReplacesTheContractOfARun(t, installation) {
    const world = await aTenantToActivate(t, installation);
    const addOns = world.provided(OnboardingAddOnsService);
    const books = addOns.book.bind(addOns);
    t.mock.method(addOns, 'book', async (...args) => {
        await world.charge();
        return books(...args);
    });

    await world.activates({ bundleVersionIds: [CALENDAR.id] });

    const written = await world.rows('subscription_contracts', TENANT);
    assert.deepEqual(
        written.map(({ status, confirmationDue }) => [status, confirmationDue]).sort(),
        [
            ['active', true],
            ['superseded', false],
        ],
        'the run wrote one, and only the one in its place is confirmed',
    );
    assert.deepEqual(await billedBy(world), [
        [ACTIVATED_ON, null, 'active', [CALENDAR.id, STANDARD.id].sort()],
    ]);
    await assertAccountHolds(world, [
        THE_MONTH,
        ['bundle', Number(CALENDAR.monthlyNet), ACTIVATED_ON, PAID_UNTIL],
    ]);
}

/** What the activation and its record may fail at, each with who refuses it. */
const FAILS_AT = {
    'the record of the contract is refused': (world) =>
        withEveryRowRefused(world, 'subscription_notices', () => outcomeOf(world.activates())),
    'the commit is refused': (world) =>
        withEveryCommitRefused(world, () => outcomeOf(world.activates())),
};
export const AN_ACTIVATION_FAILS_AS = Object.keys(FAILS_AT);
const outcomeOf = (call) =>
    call.then(
        () => null,
        (error) => error,
    );

/** An activation that fails as `how` leaves nothing: no window opened, no record and no contract. */
export async function assertNeitherStandsWithoutTheOther(t, installation, how) {
    const world = await aTenantToActivate(t, installation);
    const before = await world.stored();

    const error = await FAILS_AT[how](world);

    assert.notEqual(error, null, 'the activation went through');
    assert.deepEqual(await world.stored(), before);
    assert.deepEqual(await world.notices(), []);
}
