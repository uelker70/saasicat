// An add-on moved to its next version at the tenant's request, beside whatever
// else the tenant asks for at the same moment, and one the database fails at its
// contract. That the booking's move and its contract stand together or not at
// all, and who waits for whom, only a database shows, so these run over both
// shipped adapters against PostgreSQL in theirs, on the tenant of
// `a-plan-change-beside-another.js`.
//
// The tenant pays 49 for STANDARD and 10 for the calendar, and moves it to
// version 2 at 12 on 1 December, halfway through the month paid: because they
// take the newer version offered, which costs 1 for the rest of the month, or
// early, before it replaces version 1 on 16 February 2027, which costs nothing
// until then.

import assert from 'node:assert/strict';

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
    inserted,
    secondWaitsForFirst,
    withEveryRowRefused,
} from './a-trial-in-the-database.js';
import { PLANS } from './a-trial-to-convert.js';
import { utc } from './charge-journal.js';
import { ADD_ONS } from './covered-add-ons.js';
import { followed, valueOf } from './two-at-one-lock.js';

const { calendar: CALENDAR, dms: DMS } = ADD_ONS;
const TOLD_ON = utc('2026-11-17');
const RETIRED_FROM = utc('2027-02-16');
const DAY = 86_400_000;
const BOOKING = bookingOf(CALENDAR);
const NOT_WRITTEN = [503, 'BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN'];
/** Half the month at 12 less half of it at 10. */
const DIFFERENCE = ['bundle', 1, '2026-12-01', '2026-12-16'];
/** What the early switch holds until the date: the 2 between the versions. */
const HELD = [null, -2];

/** A version of an add-on as the notice of its retirement names it. */
const toldOf = ({ id, bundleId, bundleKey, label, version = 1, features, monthlyNet }) => ({
    bundleId,
    bundleKey,
    label,
    bundleVersionId: id,
    version,
    features,
    quotas: {},
    monthlyNet: Number(monthlyNet),
    yearlyNet: null,
    pricingOverrides: [],
    validUntil: null,
    endsAt: null,
});

/**
 * Records that the tenant was told, on 17 November, that `replacement` replaces
 * its `retired` from `retiredFrom`: version 2 its calendar, in February, unless
 * named.
 */
export async function toldOfItsReplacement(
    world,
    retiredFrom = RETIRED_FROM,
    { retired = CALENDAR, replacement = CALENDAR_2 } = {},
) {
    const booking = bookingOf(retired);
    const [{ id: subscriptionId }] = await world.rows('subscriptions', TENANT);
    await inserted(world.pool, 'subscription_notices', {
        id: `notice-${retired.id}`,
        tenantId: TENANT,
        subscriptionId,
        kind: 'bundle-version-retired',
        subject: `${retired.id}:${booking}`,
        content: {
            kind: 'bundle-version-retired',
            tenantId: TENANT,
            subscriptionId,
            subscriptionBundleId: booking,
            retirementId: `retirement-${retired.id}`,
            retired: toldOf(retired),
            replacement: toldOf(replacement),
            changes: [],
            billingCycle: 'MONTHLY',
            effectiveAt: retiredFrom.toISOString(),
            lastDayToCancel: new Date(retiredFrom.getTime() - DAY).toISOString().slice(0, 10),
        },
        createdAt: TOLD_ON,
        deliveredAt: TOLD_ON,
        recipients: JSON.stringify(['anna@kundin.example']),
        channel: 'email',
    });
}

/** Each way a tenant moves the add-on, what it is charged at once, and what its contract holds. */
export const WAYS = {
    'a newer version taken': {
        options: {},
        prepare: async () => {},
        take: (routes, request) =>
            routes.acceptVersionOffer(request, BOOKING, { bundleVersionId: CALENDAR_2.id }),
        charged: [DIFFERENCE],
        held: [],
    },
    'the early switch to a replacement': {
        options: { retiresVersions: true },
        prepare: (world) => toldOfItsReplacement(world),
        take: (routes, request) =>
            routes.switchToReplacement(request, BOOKING, { bundleVersionId: CALENDAR_2.id }),
        charged: [],
        held: [HELD],
    },
};

/** The tenant of `aPaidMonth` with the calendar, and `switches()`, its move of it by `way`. */
async function aTenantSwitching(t, installation, way) {
    const { options, prepare, take } = WAYS[way];
    const world = await aPaidMonth(t, installation, [CALENDAR], options);
    await prepare(world);
    const routes = world.routes('GeneratedTenantSubscriptionBundlesController');
    return { ...world, switches: () => take(routes, world.request) };
}

/** The version the booking of the calendar is on. */
export async function versionBooked(world) {
    const bookings = await world.rows('subscription_bundles', TENANT);
    return bookings.find(({ id }) => id === BOOKING).bundleVersionId;
}

/** That the calendar runs on version 2 under one contract, which bills it, the plan and `addOns`. */
async function assertSwitchedOnce(world, way, ...addOns) {
    assert.equal(await versionBooked(world), CALENDAR_2.id);
    const inForce = (await contractsOf(world)).filter(({ status }) => status === 'active');
    const billed = [PLANS.standard, CALENDAR_2, ...addOns];
    const byText = (lines) => lines.map((line) => JSON.stringify(line)).sort();
    assert.deepEqual(
        inForce.map(({ names }) => byText(names)),
        [
            byText([
                ...billed.map(({ id, monthlyNet }) => [id, Number(monthlyNet)]),
                ...WAYS[way].held,
            ]),
        ],
    );
}

/** A switch the database refuses at its contract: nothing of it stands, and asked for again it is whole. */
export async function assertAFailedAddOnSwitchLeavesTheVersion(t, installation, way) {
    const world = await aTenantSwitching(t, installation, way);
    const before = await world.stored();

    const refused = await withEveryRowRefused(world, 'contract_line_items', () =>
        codeOf(followed(world.switches())),
    );

    assert.deepEqual(refused, NOT_WRITTEN);
    assert.deepEqual(await world.stored(), before);

    await world.switches();

    await assertSwitchedOnce(world, way);
    await assertAccountHolds(world, [
        monthOf('plan', PLANS.standard),
        monthOf('bundle', CALENDAR),
        ...WAYS[way].charged,
    ]);
}

/** An add-on booked first: the switch waits, is refused with nothing of it written, and made again names it. */
export async function assertAnAddOnSwitchWaitsForABooking(t, installation, way) {
    const world = await aTenantSwitching(t, installation, way);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'subscription_bundles',
        () => world.book(DMS),
        world.switches,
    );

    assert.equal((await valueOf(earlier)).bundleVersionId, DMS.id);
    assert.deepEqual(await codeOf(later), CHANGED_MEANWHILE);
    assert.equal(await versionBooked(world), CALENDAR.id);
    world.aSecondLater();
    await world.switches();
    await assertSwitchedOnce(world, way, DMS);
}

/** The switch first: an add-on booked waits, is decided beside the new version, and joins its contract. */
export async function assertABookingWaitsForAnAddOnSwitch(t, installation, way) {
    const world = await aTenantSwitching(t, installation, way);

    const { earlier, later } = await secondWaitsForFirst(
        world,
        'contract_line_items',
        world.switches,
        () => {
            world.aSecondLater();
            return world.book(DMS);
        },
    );

    assert.equal((await valueOf(earlier)).bundleVersionId, CALENDAR_2.id);
    assert.equal((await valueOf(later)).bundleVersionId, DMS.id);
    await assertSwitchedOnce(world, way, DMS);
}
