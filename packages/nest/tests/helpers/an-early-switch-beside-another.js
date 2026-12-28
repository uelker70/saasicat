// The early switch to the replacement of a retired plan version, beside whatever
// else the tenant asks for at the same moment, and one the database fails
// halfway through or as it commits. That the switch, the ends of its add-ons
// and its contract stand together or not at all, and who waits for whom, only a
// database shows, so these run over both shipped adapters against PostgreSQL in
// theirs, on the tenant of `a-plan-change-beside-another.js`.
//
// The tenant pays 49 for STANDARD, whose version is retired from 16 February
// 2027 for BUSINESS at 89, which includes DMS. The switch costs nothing until
// then: its contract holds the 40 between them.

import assert from 'node:assert/strict';

import { RetirementSwitchService } from '../../dist/billing/index.js';
import {
    CHANGED_MEANWHILE,
    DMS_ENDED_LATE,
    NOT_WRITTEN,
    REST_OF_DMS,
    TEN_DAYS_LATE,
    aPaidMonth,
    assertAccountHolds,
    assertChangedOnce,
    besideAComposedChange,
    besideAnOpenChange,
    codeOf,
    monthNotCharged,
    monthOf,
    nextMonthOf,
    theRenewalMovesThePlan,
    versionBound,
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
import { renewedAt } from './a-due-change-made-late.js';
import { utc } from './charge-journal.js';
import { ADD_ONS, addOn } from './covered-add-ons.js';
import { followed, valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const { standard: STANDARD, business: BUSINESS } = PLANS;
const A_QUARTER_HOUR = 15 * 60_000;
const TOLD_ON = utc('2026-11-17');
const RETIRED_FROM = utc('2027-02-16');
const HELD = BUSINESS.monthlyNet - STANDARD.monthlyNet;
/** 12 a month beside STANDARD and 20 beside BUSINESS. */
const SCAN = addOn('bv-scan', 'Scan', ['SCAN'], 12, {
    pricingOverrides: [{ planId: BUSINESS.key, monthlyNet: '20.00', yearlyNet: null }],
});
/** 7 a month beside STANDARD and 9 beside BUSINESS. */
const TEXT = addOn('bv-text', 'Text', ['TEXT'], 7, {
    pricingOverrides: [{ planId: BUSINESS.key, monthlyNet: '9.00', yearlyNet: null }],
});

/** A plan version as the notice of a retirement names it. */
const toldOf = ({ id, key, version = 1, features, monthlyNet, yearlyNet }) => ({
    planKey: key,
    planVersionId: id,
    version,
    features,
    quotas: {},
    monthlyNet,
    yearlyNet,
    validUntil: null,
    endsAt: null,
});

/**
 * Records that the tenant of `world` was told, on 17 November, that its version
 * `retired` is replaced by `replacement` from the day `on`.
 */
export async function toldOfTheRetirement(world, { retired, replacement, on }) {
    const [{ id: subscriptionId }] = await world.rows('subscriptions', TENANT);
    await inserted(world.pool, 'subscription_notices', {
        id: 'notice-1',
        tenantId: TENANT,
        subscriptionId,
        kind: 'version-retired',
        subject: retired.id,
        content: {
            kind: 'version-retired',
            tenantId: TENANT,
            subscriptionId,
            retirementId: 'retirement-1',
            retired: toldOf(retired),
            replacement: toldOf(replacement),
            changes: [],
            billingCycle: 'MONTHLY',
            effectiveAt: on.toISOString(),
            lastDayToCancel: new Date(on.getTime() - 1).toISOString().slice(0, 10),
        },
        createdAt: TOLD_ON,
        deliveredAt: TOLD_ON,
        recipients: JSON.stringify(['anna@kundin.example']),
        channel: 'email',
    });
}

/**
 * The tenant of `aPaidMonth`, told that its version is retired for
 * `replacement` on `retiredFrom`, and `switchesEarly()`, its early switch to
 * BUSINESS.
 */
export async function aTenantTold(
    t,
    installation,
    addOns,
    { replacement = BUSINESS, retiredFrom = RETIRED_FROM, alsoSold } = {},
) {
    const world = await aPaidMonth(t, installation, addOns, { retiresVersions: true, alsoSold });
    await toldOfTheRetirement(world, { retired: STANDARD, replacement, on: retiredFrom });
    const switches = world.provided(RetirementSwitchService);
    return { ...world, switchesEarly: () => switches.switchNow(TENANT, BUSINESS.id) };
}

/** That the tenant runs on BUSINESS under one contract, which bills it and `addOns` and holds the 40. */
async function assertSwitchedOnce(world, ...addOns) {
    await assertChangedOnce(world, ...addOns);
    const contracts = await world.rows('subscription_contracts', TENANT);
    const { id } = contracts.find(({ status }) => status === 'active');
    const lines = await world.rows('contract_line_items', TENANT);
    const held = lines.filter(
        (line) => line.contractId === id && line.sourceKey.startsWith('retirement-hold:'),
    );
    assert.deepEqual(
        held.map(({ priceNet }) => Number(priceNet)),
        [-HELD],
    );
}

const FAILURES = {
    contract: (world, work) => withEveryRowRefused(world, 'contract_line_items', work),
    commit: withEveryCommitRefused,
};

/**
 * A switch the database refuses at its contract, or as it commits: nothing of
 * it stands, and asked for again it is written whole. BUSINESS includes DMS,
 * which ends, and the account credits its rest and charges nothing.
 */
export async function assertAFailedSwitchLeavesThePlan(t, installation, failingAt) {
    const world = await aTenantTold(t, installation, [CALENDAR, DMS]);
    const before = await world.stored();

    const refused = await FAILURES[failingAt](world, () => codeOf(followed(world.switchesEarly())));

    assert.deepEqual(refused, NOT_WRITTEN);
    assert.deepEqual(await world.stored(), before);

    await world.switchesEarly();

    await assertSwitchedOnce(world, CALENDAR);
    const bookings = await world.rows('subscription_bundles', TENANT);
    const running = bookings.filter((booking) => booking.canceledEffectiveAt === null);
    assert.deepEqual(
        running.map(({ id }) => id),
        [bookingOf(CALENDAR)],
    );
    await assertAccountHolds(world, [
        monthOf('plan', STANDARD),
        monthOf('bundle', CALENDAR),
        monthOf('bundle', DMS),
        REST_OF_DMS,
    ]);
}

/**
 * A switch beside two add-ons that cost more beside BUSINESS: the contract
 * holds a line for each beside that of the plan, which the rows give back, so
 * every month that starts before the date costs what it did, and the one that
 * starts on it what the replacement costs. A second run writes nothing.
 */
export async function assertASwitchHoldsThePriceOfEachAddOn(t, installation) {
    const world = await aTenantTold(t, installation, [SCAN, TEXT], { alsoSold: [SCAN, TEXT] });

    await world.switchesEarly();

    const contracts = await world.rows('subscription_contracts', TENANT);
    const { id } = contracts.find(({ status }) => status === 'active');
    const lines = await world.rows('contract_line_items', TENANT);
    assert.deepEqual(
        lines
            .filter((held) => held.contractId === id && held.metadata?.priceHold)
            .map(({ priceNet, metadata: { priceHold } }) => [
                priceHold.subscriptionBundleId ?? 'plan',
                Number(priceNet),
                priceHold.besidePlan ?? null,
                priceHold.heldAsBeside ?? null,
            ])
            .sort(),
        [
            [bookingOf(SCAN), -8, BUSINESS.key, STANDARD.key],
            [bookingOf(TEXT), -2, BUSINESS.key, STANDARD.key],
            ['plan', -HELD, null, null],
        ].sort(),
    );
    const costs = (from, until, held = []) => [
        ['plan', 89, from, until],
        ['bundle', 20, from, until],
        ['bundle', 9, from, until],
        ...held.map((net) => ['discount', -net, from, until]),
    ];
    // The account names what is held apart: 49, 12 and 7 are left of the three.
    const allThree = [HELD, 8, 2];
    const account = [monthOf('plan', STANDARD), monthOf('bundle', SCAN), monthOf('bundle', TEXT)];
    await assertAccountHolds(world, account);
    for (const month of [
        costs('2026-12-16', '2027-01-16', allThree),
        costs('2027-01-16', '2027-02-16', allThree),
        costs('2027-02-16', '2027-03-16'),
    ]) {
        const [[, , from]] = month;
        t.mock.timers.setTime(utc(from).getTime() + A_QUARTER_HOUR);
        await renewedAt(world, new Date());
        account.push(...month);
        await assertAccountHolds(world, account);
        const written = await world.stored();
        assert.deepEqual(await world.charge(), []);
        assert.deepEqual(await world.stored(), written);
    }
}

/** Two switches at once, as a page sent twice makes them: the second waits, and is refused. */
export async function assertASecondSwitchIsRefused(t, installation) {
    const world = await aTenantTold(t, installation, [CALENDAR]);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.switchesEarly,
        world.switchesEarly,
    );

    assert.equal((await valueOf(earlier)).planVersionId, BUSINESS.id);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    await assertSwitchedOnce(world, CALENDAR);
    await assertAccountHolds(world, [monthOf('plan', STANDARD), monthOf('bundle', CALENDAR)]);
}

/** The switch first: the booking waits, is decided on the replacement, and joins its contract. */
export async function assertABookingWaitsForTheSwitch(t, installation) {
    const world = await aTenantTold(t, installation, []);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.switchesEarly,
        () => {
            world.aSecondLater();
            return world.book(CALENDAR);
        },
    );

    assert.equal((await valueOf(earlier)).planVersionId, BUSINESS.id);
    assert.equal((await valueOf(later)).bundleVersionId, CALENDAR.id);
    await assertSwitchedOnce(world, CALENDAR);
}

/** The booking first: the switch waits, is refused with nothing of it written, and made again names the add-on. */
export async function assertTheSwitchWaitsForABooking(t, installation) {
    const world = await aTenantTold(t, installation, []);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_bundles',
        () => world.book(CALENDAR),
        world.switchesEarly,
    );

    assert.equal((await valueOf(earlier)).bundleVersionId, CALENDAR.id);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    assert.equal(await versionBound(world), STANDARD.id);
    world.aSecondLater();
    await world.switchesEarly();
    await assertSwitchedOnce(world, CALENDAR);
}

/** What the tenant paid for the month before, STANDARD and DMS. */
const PAID = [monthOf('plan', STANDARD), monthOf('bundle', DMS)];

/** The tenant of `aTenantTold` with DMS, ten days after the month paid ended, with no renewal come. */
async function aTenantToldLate(t, installation) {
    const world = await aTenantTold(t, installation, [DMS]);
    t.mock.timers.setTime(utc(TEN_DAYS_LATE).getTime());
    return world;
}

/**
 * That the switch made that day is written whole and charged once: BUSINESS
 * bound, DMS ended, one contract from then on, and on the account the month
 * paid, that of DMS begun since and its rest — and once the renewal has come,
 * the plan's month at what was paid before, since the 40 are held.
 */
async function assertSwitchedLate(world) {
    assert.equal(await versionBound(world), BUSINESS.id);
    const [booking] = await world.rows('subscription_bundles', TENANT);
    assert.equal(day(booking.canceledEffectiveAt), TEN_DAYS_LATE);
    const inForce = (await contractsOf(world)).filter(({ status }) => status === 'active');
    assert.deepEqual(
        inForce.map(({ from, until }) => [from, until]),
        [[TEN_DAYS_LATE, null]],
    );
    await theRenewalMovesThePlan(world.pool);
    await world.charge();
    await assertAccountHolds(world, [...PAID, ...DMS_ENDED_LATE, nextMonthOf('plan', STANDARD)]);
}

/** With nothing beside it, the switch charges the add-on it ends and credits its rest, and nothing else. */
export async function assertALateSwitchChargesTheAddOnItEnds(t, installation) {
    const world = await aTenantToldLate(t, installation);

    await world.switchesEarly();

    await assertAccountHolds(world, [...PAID, ...DMS_ENDED_LATE]);
    await assertSwitchedLate(world);
}

/**
 * A run that charges the account first: the switch waits for the account, and
 * charges what the run left.
 */
export async function assertALateSwitchWaitsForACharge(t, installation) {
    const world = await aTenantToldLate(t, installation);
    await monthNotCharged(world);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscriber_ledger_entries',
        world.charge,
        world.switchesEarly,
    );

    assert.equal((await valueOf(earlier)).length, 1);
    assert.equal((await valueOf(later)).planVersionId, BUSINESS.id);
    await assertSwitchedLate(world);
}

/**
 * The switch first, the month of DMS charged and its contract not committed: a
 * run neither waits for it nor charges that month again, and charges what else
 * is due.
 */
export async function assertAChargeGoesOnBesideALateSwitch(t, installation) {
    const world = await aTenantToldLate(t, installation);
    await monthNotCharged(world, 'plan');

    const { other, change } = await besideAnOpenChange(world, world.charge, world.switchesEarly);

    assert.deepEqual(
        other.map(({ source, amountNet }) => [source, amountNet]),
        [['plan', Number(STANDARD.monthlyNet)]],
    );
    assert.equal((await valueOf(change)).planVersionId, BUSINESS.id);
    await assertSwitchedLate(world);
}

/**
 * A late renewal that moves the plan on after the switch charged DMS and before
 * it holds the subscription: refused as changed, that month is charged once,
 * and made again the switch costs the same.
 */
export async function assertARenewalMeanwhileRefusesALateSwitch(t, installation) {
    const world = await aTenantToldLate(t, installation);

    const refused = await besideAComposedChange(world, theRenewalMovesThePlan, world.switchesEarly);

    assert.deepEqual(await codeOf(refused), CHANGED_MEANWHILE);
    assert.equal(await versionBound(world), STANDARD.id);
    await world.charge();
    await assertAccountHolds(world, [
        ...PAID,
        nextMonthOf('plan', STANDARD),
        nextMonthOf('bundle', DMS),
    ]);
    await world.switchesEarly();
    await assertSwitchedLate(world);
}
