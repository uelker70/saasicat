// An add-on moved on its date by a run beside a second run, beside the early
// switch of its plan, and beside the cancellation of the add-on that holds its
// next version, which takes no lock; two moves of one tenant in one moment; and
// an add-on booked while the switch of another is scheduled. Who waits for whom,
// and what the second then decides, only a database shows, so these run over
// both shipped adapters against PostgreSQL in theirs, on the tenants of
// `an-add-on-step-beside-another.js` and `an-add-on-switch-beside-another.js`.

import assert from 'node:assert/strict';

import {
    BundleVersionSwitchRunService,
    RetirementSwitchService,
} from '../../dist/billing/index.js';
import {
    CHANGED_MEANWHILE,
    aPaidMonth,
    assertAccountHolds,
    besideAComposedChange,
    codeOf,
    monthOf,
    versionBound,
} from './a-plan-change-beside-another.js';
import { renewedAt } from './a-due-change-made-late.js';
import {
    CALENDAR_2,
    TENANT,
    bookingOf,
    day,
    secondWaitsForFirst,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import {
    CHARGED,
    LAST_SECOND_BEFORE,
    WAYS,
    aStepDue,
    assertBilledOnce,
    assertMovedOnce,
    nextMonthOf,
    recorded,
    switchScheduled,
} from './an-add-on-step-beside-another.js';
import { toldOfItsReplacement, versionBooked } from './an-add-on-switch-beside-another.js';
import { toldOfTheRetirement } from './an-early-switch-beside-another.js';
import { utc } from './charge-journal.js';
import { ADD_ONS, LATER_VERSIONS, addOn } from './covered-add-ons.js';
import { valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const { standard: STANDARD, business: BUSINESS } = PLANS;
const { dms2AtEighteen: DMS_2 } = LATER_VERSIONS;
const A_RETIREMENT = 'the replacement of a retired version';
const A_SWITCH = 'the version taken for the end of the term';
const DATE = '2026-12-16';
const MONTH_END = '2027-01-16';
/** Cheaper than the calendar booked, and without its reminders, so it is taken for the end of the term. */
const REMINDING = addOn('bv-diary', 'Diary', ['DIARY', 'REMINDERS'], 10);
const PLAIN = {
    ...REMINDING,
    id: 'bv-diary-2',
    version: 2,
    features: ['DIARY'],
    monthlyNet: '8.00',
};
/** Its next version holds nothing Archive lacks. */
const SCAN = addOn('bv-scan', 'Scan', ['SCAN', 'FAX'], 15);
const SCAN_2 = { ...SCAN, id: 'bv-scan-2', version: 2, features: ['SCAN'], monthlyNet: '14.00' };
const ARCHIVE = addOn('bv-archive', 'Archive', ['SCAN', 'EXPORTS'], 12);
const CALENDAR_3 = { ...CALENDAR_2, id: 'bv-calendar-3', version: 3, monthlyNet: '8.00' };

const bookingIn = async (world, version) =>
    (await world.rows('subscription_bundles', TENANT)).find(({ id }) => id === bookingOf(version));

/** Two runs at once, as two instances make them: the second waits, and finds nothing to move. */
async function assertASecondRunFindsNothing(t, installation, way) {
    const world = await aStepDue(t, installation, way);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.runs,
        world.runs,
    );

    const [counted] = Object.keys(WAYS[way].made);
    assert.deepEqual(await valueOf(earlier), WAYS[way].made);
    assert.deepEqual(await valueOf(later), { [counted]: 0, failed: 0 });
    assert.deepEqual(await recorded(world, way), [[WAYS[way].action, null]]);
    await assertMovedOnce(world);
    await assertAccountHolds(world, CHARGED);
}

/** The add-on's move due, and the plan retired from February for BUSINESS, taken early by `switchesEarly()`. */
async function aStepDueAndThePlanRetired(t, installation, way, options) {
    const world = await aStepDue(t, installation, way, options);
    await toldOfTheRetirement(world, {
        retired: STANDARD,
        replacement: BUSINESS,
        on: utc('2027-02-16'),
    });
    const switches = world.provided(RetirementSwitchService);
    return { ...world, switchesEarly: () => switches.switchNow(TENANT, BUSINESS.id) };
}
async function assertBothMade(world, charged = CHARGED) {
    assert.equal(await versionBound(world), BUSINESS.id);
    await assertMovedOnce(world, [], BUSINESS);
    await assertAccountHolds(world, charged);
}
/** The month from the date at 89 less the 40 held until February, once the plan switched before it. */
const CHARGED_ON_BUSINESS = [
    ...CHARGED.filter(([source, , from]) => source !== 'plan' || from !== DATE),
    nextMonthOf('plan', BUSINESS),
    ['discount', STANDARD.monthlyNet - BUSINESS.monthlyNet, DATE, MONTH_END],
];

/** The early switch of the plan in the last second before the date: the run waits, decides again, and its contract names both. */
async function assertAStepFollowsAnEarlySwitch(t, installation, way) {
    const world = await aStepDueAndThePlanRetired(t, installation, way, {
        now: LAST_SECOND_BEFORE,
    });

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.switchesEarly,
        () => {
            world.aSecondLater();
            return world.runs();
        },
    );

    assert.equal((await valueOf(earlier)).planVersionId, BUSINESS.id);
    assert.deepEqual(await valueOf(later), WAYS[way].made);
    assert.deepEqual(await recorded(world, way), [[WAYS[way].action, null]]);
    await renewedAt(world, new Date());
    await assertBothMade(world, CHARGED_ON_BUSINESS);
}

/** The run first: the early switch waits, is refused with nothing of it written, and made again names both. */
async function assertAnEarlySwitchWaitsForAStep(t, installation, way) {
    const world = await aStepDueAndThePlanRetired(t, installation, way);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.runs,
        world.switchesEarly,
    );

    assert.deepEqual(await valueOf(earlier), WAYS[way].made);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    assert.equal(await versionBound(world), STANDARD.id);
    world.aSecondLater();
    await world.switchesEarly();
    await assertBothMade(world);
}

/** Scan is due to move onto a version Archive holds; `leavesArchive()` cancels Archive for the month's end. */
async function aHeldMoveDue(t, installation) {
    const world = await aStepDue(t, installation, A_RETIREMENT, {
        addOns: [SCAN, ARCHIVE],
        alsoSold: [SCAN, SCAN_2, ARCHIVE],
        due: (tenant) =>
            toldOfItsReplacement(tenant, utc(DATE), { retired: SCAN, replacement: SCAN_2 }),
    });
    const routes = world.routes('GeneratedTenantSubscriptionBundlesController');
    return {
        ...world,
        leavesArchive: () => {
            world.aSecondLater();
            return routes.cancel(world.request, bookingOf(ARCHIVE), {});
        },
    };
}
const PAID_WITH_SCAN = [
    monthOf('plan', STANDARD),
    monthOf('bundle', SCAN),
    monthOf('bundle', ARCHIVE),
    nextMonthOf('plan', STANDARD),
    nextMonthOf('bundle', ARCHIVE),
];

/** Archive cancelled once the run has decided to end Scan, before it holds the subscription: decided again, Scan moves. */
async function assertAStepFollowsACancellation(t, installation) {
    const world = await aHeldMoveDue(t, installation);

    const run = await besideAComposedChange(world, world.leavesArchive, world.runs);

    assert.deepEqual(await valueOf(run), { moved: 1, failed: 0 });
    const scan = await bookingIn(world, SCAN);
    assert.deepEqual([scan.bundleVersionId, scan.canceledEffectiveAt], [SCAN_2.id, null]);
    assert.equal(day((await bookingIn(world, ARCHIVE)).canceledEffectiveAt), MONTH_END);
    await assertAccountHolds(world, [...PAID_WITH_SCAN, nextMonthOf('bundle', SCAN_2)]);
}

/** The run first: Scan ends on its date, and Archive, cancelled before that is committed, ends with its month. */
async function assertACancellationWaitsForAnEnd(t, installation) {
    const world = await aHeldMoveDue(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.runs,
        world.leavesArchive,
    );

    assert.deepEqual(await valueOf(earlier), { moved: 0, failed: 0 });
    await valueOf(later);
    assert.equal(day((await bookingIn(world, SCAN)).canceledEffectiveAt), DATE);
    assert.equal(day((await bookingIn(world, ARCHIVE)).canceledEffectiveAt), MONTH_END);
    await assertAccountHolds(world, PAID_WITH_SCAN);
}

/** Two add-ons of one tenant moved by one run in one millisecond: a contract each, and the last names both. */
async function assertTwoMoveInOneMoment(t, installation) {
    const world = await aStepDue(t, installation, A_RETIREMENT, {
        addOns: [CALENDAR, DMS],
        alsoSold: [DMS_2],
        due: async (tenant) => {
            await toldOfItsReplacement(tenant, utc(DATE));
            await toldOfItsReplacement(tenant, utc(DATE), { retired: DMS, replacement: DMS_2 });
        },
    });

    assert.deepEqual(await world.runs(), { moved: 2, failed: 0 });

    const made = [WAYS[A_RETIREMENT].action, null];
    assert.deepEqual(await recorded(world, A_RETIREMENT), [made, made]);
    await assertMovedOnce(world, [DMS_2]);
    await assertAccountHolds(world, [
        ...CHARGED,
        monthOf('bundle', DMS),
        nextMonthOf('bundle', DMS_2),
    ]);
}

/** The run of the switches alone, where a retirement of that day has not moved the add-on: both are made, in order. */
async function assertASwitchMakesTheMoveOwedFirst(t, installation) {
    const world = await aStepDue(t, installation, A_SWITCH, {
        alsoSold: [CALENDAR_3],
        due: async (tenant) => {
            await toldOfItsReplacement(tenant, utc(DATE));
            await switchScheduled(tenant, CALENDAR_3);
        },
    });

    assert.deepEqual(await world.runs(), WAYS[A_SWITCH].made);

    for (const way of [A_RETIREMENT, A_SWITCH]) {
        assert.deepEqual(await recorded(world, way), [[WAYS[way].action, null]]);
    }
    assert.equal(await versionBooked(world), CALENDAR_3.id);
    await assertBilledOnce(world, STANDARD, CALENDAR_3);
    await assertAccountHolds(world, [
        monthOf('plan', STANDARD),
        monthOf('bundle', CALENDAR),
        nextMonthOf('plan', STANDARD),
        nextMonthOf('bundle', CALENDAR_3),
    ]);
}

/** The tenant offered a version of its diary for the end of the term; `schedules()` takes it. */
async function aTenantOfferedLess(t, installation) {
    const world = await aPaidMonth(t, installation, [REMINDING], {
        retiresVersions: true,
        alsoSold: [REMINDING, PLAIN],
    });
    const routes = world.routes('GeneratedTenantSubscriptionBundlesController');
    return {
        ...world,
        schedules: () =>
            routes.acceptVersionOffer(world.request, bookingOf(REMINDING), {
                bundleVersionId: PLAIN.id,
            }),
    };
}
/** That the switch stands scheduled, and one run on its date has a contract name `PLAIN` and DMS. */
async function assertScheduledBesideDms(t, world) {
    const diary = await bookingIn(world, REMINDING);
    assert.deepEqual(
        [diary.bundleVersionId, diary.pendingBundleVersionId, day(diary.pendingVersionEffectiveAt)],
        [REMINDING.id, PLAIN.id, DATE],
    );
    await assertBilledOnce(world, STANDARD, REMINDING, DMS);
    t.mock.timers.setTime(utc(DATE).getTime() + 1_000);
    const run = world.provided(BundleVersionSwitchRunService);
    assert.deepEqual(await run.switchDue(new Date()), WAYS[A_SWITCH].made);
    await assertBilledOnce(world, STANDARD, PLAIN, DMS);
}

/** An add-on booked first: the switch asked for waits, is refused as changed, and asked again is scheduled. */
async function assertASchedulingWaitsForABooking(t, installation) {
    const world = await aTenantOfferedLess(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_bundles',
        () => world.book(DMS),
        world.schedules,
    );

    assert.equal((await valueOf(earlier)).bundleVersionId, DMS.id);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    assert.equal((await bookingIn(world, REMINDING)).pendingBundleVersionId, null);
    await world.schedules();
    await assertScheduledBesideDms(t, world);
}

/** The switch scheduled first: an add-on booked waits, and joins the contract beside the version that runs. */
async function assertABookingWaitsForAScheduling(t, installation) {
    const world = await aTenantOfferedLess(t, installation);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_bundles',
        world.schedules,
        () => {
            world.aSecondLater();
            return world.book(DMS);
        },
    );

    assert.equal((await valueOf(earlier)).immediate, false);
    assert.equal((await valueOf(later)).bundleVersionId, DMS.id);
    await assertScheduledBesideDms(t, world);
}

const forEachWay = (assertion) =>
    Object.keys(WAYS).map((way) => [way, (t, installation) => assertion(t, installation, way)]);
/** What runs beside a step due by either way: `what` it shows, and what asserts it. */
const BY_EITHER_WAY = [
    [
        'two runs at once: one moves and charges once, the other waits and finds nothing due',
        assertASecondRunFindsNothing,
    ],
    [
        'the early switch of the plan just before the date: the run waits, decides again, and its contract names both',
        assertAStepFollowsAnEarlySwitch,
    ],
    [
        'the run first: the early switch of the plan waits, is refused as changed, and made again names both',
        assertAnEarlySwitchWaitsForAStep,
    ],
];

/** Each case, as what it shows and the assertion that takes the test and the installation. */
export const CASES = [
    ...BY_EITHER_WAY.flatMap(([what, assertion]) =>
        forEachWay(assertion).map(([way, run]) => [`${what} (${way})`, run]),
    ),
    [
        'the add-on holding the next version cancelled once the run has decided: decided again, the booking moves',
        assertAStepFollowsACancellation,
    ],
    [
        'the add-on holding the next version cancelled as the run writes: the booking ends on its date',
        assertACancellationWaitsForAnEnd,
    ],
    [
        'two moves of one tenant in one millisecond: both made, each charged once',
        assertTwoMoveInOneMoment,
    ],
    [
        'the run of the switches alone: the move a retirement owes comes first, in one millisecond',
        assertASwitchMakesTheMoveOwedFirst,
    ],
    [
        'an add-on booked first: a switch taken for the end of the term waits, is refused, and asked again is scheduled',
        assertASchedulingWaitsForABooking,
    ],
    [
        'a switch scheduled first: an add-on booked waits, and both stand in the contract of the date',
        assertABookingWaitsForAScheduling,
    ],
];
