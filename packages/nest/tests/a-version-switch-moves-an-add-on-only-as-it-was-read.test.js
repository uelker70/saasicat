// A newer add-on version taken beside a booking whose cancellation changed
// between the moment the switch read it and the moment it writes: a run or
// another booking ended it, the tenant cancelled it in another tab, or took a
// cancellation back.
//
// The first cases are t1's monthly booking of Reports v1 (9.90 a month, 10
// reports) beside a yearly Standard plan, its period ending on 1 November; v2
// is on sale from 1 October. It is 15 October. The last ones run over the
// platform's own contract freeze, booking route and account
// (`helpers/a-tenant-changing-its-plan.js`): t1 on Standard with DMS version 1
// (15 a month) booked and charged from 1 November, version 2 — which brings
// the calendar at the same price — on sale beside it. It is 16 November.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { BundleVersionOfferService, BundleVersionSwitchService } from '../dist/billing/index.js';
import { PLAN_WORLD, aTenant } from './helpers/a-tenant-changing-its-plan.js';
import { catalogueOf, rejection, subscriptionOf } from './helpers/add-on-retirement-fixtures.js';
import {
    ADD_ONS,
    LATER_VERSIONS,
    contractFreezeOver,
    credits,
    ends,
    entitlementsOf,
} from './helpers/covered-add-ons.js';
import {
    BOOKED,
    IMPROVEMENT,
    NOW,
    TAKES_AWAY,
    bookedOf,
    bookingIn,
    bookingStore,
    offering,
} from './helpers/add-on-offer-fixtures.js';

const PERIOD_END = new Date('2026-11-01T00:00:00.000Z');
/** A second before the switch is asked for: when the other write committed. */
const A_MOMENT_BEFORE = new Date(NOW.getTime() - 1000);
const TEN_DAYS_AGO = new Date('2026-10-05T09:00:00.000Z');

/** The cancellations a booking is read with, or finds itself with at the write. */
const NONE = { canceledAt: null, canceledEffectiveAt: null };
const ENDED = { canceledAt: A_MOMENT_BEFORE, canceledEffectiveAt: A_MOMENT_BEFORE };
const FOR_THE_PERIOD_END = { canceledAt: TEN_DAYS_AGO, canceledEffectiveAt: PERIOD_END };
const DECLARED_JUST_NOW = { canceledAt: A_MOMENT_BEFORE, canceledEffectiveAt: PERIOD_END };
/** Cancelled ten days ago too, for a later day: its minimum term was read anew. */
const FOR_A_LATER_DAY = {
    canceledAt: TEN_DAYS_AGO,
    canceledEffectiveAt: new Date('2026-12-01T00:00:00.000Z'),
};

/**
 * The world of a booking read with the cancellation `read`, where another
 * request of the tenant's — or a run — commits `lands` between the switch's
 * read of the booking and its write. `lands: null` leaves it as read.
 */
function movedMeanwhile({ read = NONE, lands, ...options }) {
    const rows = [bookedOf('t1', read)];
    const store = bookingStore(rows);
    let pending = lands;
    for (const write of ['moveToVersion', 'scheduleVersion']) {
        const written = store[write];
        store[write] = async (...args) => {
            if (pending) rows[0] = { ...rows[0], ...pending };
            pending = null;
            return written(...args);
        };
    }
    return offering({ store, bookings: rows, ...options });
}

/**
 * What the request `promise` is answered with: the status, code and offer of
 * its refusal, or — for an error that is no refusal — the 500 it becomes.
 */
async function refusedWith(promise) {
    const error = await rejection(promise);
    if (typeof error.getResponse !== 'function') return { status: 500, error: error.message };
    const { code, offer } = error.getResponse();
    return { status: error.getStatus(), code, offer };
}

const cancellationOf = ({ canceledAt, canceledEffectiveAt }) => ({
    canceledAt,
    canceledEffectiveAt,
});

/** Whether nothing of a switch was written: the booking on v1, no switch scheduled, no contract, no charge. */
function nothingMoved(world, cancellation) {
    const booking = bookingIn(world, 'sb-t1');
    assert.equal(booking.bundleVersionId, BOOKED.id, 'it stays on the version booked');
    assert.equal(booking.pendingBundleVersionId, null, 'no switch is scheduled');
    assert.deepEqual(cancellationOf(booking), cancellation, 'its cancellation stands');
    assert.deepEqual(world.frozen, [], 'no contract is written');
    assert.deepEqual(world.recorded, [], 'nothing is charged');
}

const TRIAL = [subscriptionOf('t1', { status: 'TRIAL', trialEndsAt: new Date('2026-10-31') })];

// @requirement SC-BUN-091 — A version switch moves an add-on only while its cancellation stands as it was read
describe('a version taken at once, beside a booking that ended a moment before', () => {
    test('is refused with the offer as it stands — none — and the booking stays ended on its version', async () => {
        const world = movedMeanwhile({ lands: ENDED });

        const refused = await refusedWith(world.switches.take('t1', 'sb-t1', IMPROVEMENT.id, NOW));

        assert.deepEqual(refused, {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });
        nothingMoved(world, ENDED);
    });

    test('in a trial too, where no contract would have stopped it', async () => {
        const world = movedMeanwhile({ lands: ENDED, subscriptions: TRIAL });

        const refused = await refusedWith(world.switches.take('t1', 'sb-t1', IMPROVEMENT.id, NOW));

        assert.deepEqual(refused, {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });
        nothingMoved(world, ENDED);
    });
});

// @requirement SC-BUN-091 — A version switch moves an add-on only while its cancellation stands as it was read
describe('a version taken for the end of the term, beside a booking that ended a moment before', () => {
    test('is refused with the offer as it stands — none — and no switch is scheduled', async () => {
        const world = movedMeanwhile({ lands: ENDED, versions: [BOOKED, TAKES_AWAY] });

        const refused = await refusedWith(world.switches.take('t1', 'sb-t1', TAKES_AWAY.id, NOW));

        assert.deepEqual(refused, {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });
        nothingMoved(world, ENDED);
    });

    test('nor beside one cancelled meanwhile for the day the switch would be made on', async () => {
        const world = movedMeanwhile({
            lands: DECLARED_JUST_NOW,
            versions: [BOOKED, TAKES_AWAY],
        });

        const refused = await refusedWith(world.switches.take('t1', 'sb-t1', TAKES_AWAY.id, NOW));

        assert.deepEqual(refused, {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });
        nothingMoved(world, DECLARED_JUST_NOW);
    });
});

// @requirement SC-BUN-091 — A version switch moves an add-on only while its cancellation stands as it was read
describe('a version taken at once moves the booking only while its cancellation stands as it was read', () => {
    test('a booking read cancelled for later, and still so, moves and keeps its cancellation', async () => {
        const world = movedMeanwhile({ read: FOR_THE_PERIOD_END, lands: null });

        const result = await world.switches.take('t1', 'sb-t1', IMPROVEMENT.id, NOW);

        assert.equal(result.immediate, true);
        const booking = bookingIn(world, 'sb-t1');
        assert.equal(booking.bundleVersionId, IMPROVEMENT.id);
        assert.deepEqual(cancellationOf(booking), FOR_THE_PERIOD_END);
        assert.equal(world.frozen.length, 1, 'the contract that marks its new line');
    });

    for (const [what, read, lands] of [
        ['cancelled for later meanwhile', NONE, DECLARED_JUST_NOW],
        ['whose cancellation was taken back meanwhile', FOR_THE_PERIOD_END, NONE],
        ['whose cancellation moved to another day meanwhile', FOR_THE_PERIOD_END, FOR_A_LATER_DAY],
    ]) {
        test(`a booking ${what} is not moved: the tenant is told the subscription changed, and may take the offer again`, async () => {
            const world = movedMeanwhile({ read, lands });

            const refused = await refusedWith(
                world.switches.take('t1', 'sb-t1', IMPROVEMENT.id, NOW),
            );

            assert.equal(refused.status, 409);
            assert.equal(refused.code, 'SUBSCRIPTION_CHANGED');
            nothingMoved(world, lands);
            const again = await world.switches.take('t1', 'sb-t1', IMPROVEMENT.id, NOW);
            assert.equal(again.bundleVersionId, IMPROVEMENT.id, 'the offer still stands');
        });
    }
});

// @requirement SC-BUN-091 — A version switch moves an add-on only while its cancellation stands as it was read
describe('a version taken at once whose contract fails while the booking is cancelled for later', () => {
    test('fails as the contract did: the booking still runs, so nothing else explains it', async (t) => {
        t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
        const world = offering({
            whileFreezing: (rows) => {
                rows[0] = { ...rows[0], ...DECLARED_JUST_NOW };
                throw new Error('the contract store is down');
            },
        });

        await assert.rejects(
            world.switches.take('t1', 'sb-t1', IMPROVEMENT.id, NOW),
            /the contract store is down/,
        );

        nothingMoved(world, DECLARED_JUST_NOW);
    });
});

const DMS_2 = LATER_VERSIONS.dms2;

/**
 * t1 with DMS version 1 booked and charged, version 2 offered beside it, and
 * the switch over the platform's own contract freeze. `beforeTheWrite(tenant)`
 * is what the tenant does in another tab between the switch's read of the
 * booking and its write; `beforeTheContract(tenant)` what it does once the
 * booking has moved and before the switch's contract is written.
 * `heedsTheCancellation: false` is a booking store of the installation's own
 * that ignores the cancellation a move is conditional on; `freeze` are the
 * options of the switch's contract freeze (`contractFreezeOver`).
 */
async function aTenantOfferedDms2(
    t,
    {
        beforeTheWrite = null,
        beforeTheContract = null,
        heedsTheCancellation = true,
        freeze = {},
    } = {},
) {
    const tenant = await aTenant(t, { addOns: [ADD_ONS.dms] });
    const { account, store } = tenant;
    const moves = bookingStore(account.bookings);
    const written = [];
    let pending = beforeTheWrite;
    Object.assign(store, {
        listOfVersion: moves.listOfVersion,
        async moveToVersion(id, from, to, options) {
            const lands = pending;
            pending = null;
            await lands?.(tenant);
            const moved = await moves.moveToVersion(
                id,
                from,
                to,
                heedsTheCancellation ? options : undefined,
            );
            if (moved) written.push(moved.bundleVersionId);
            return moved;
        },
    });
    const entitlements = entitlementsOf(account, PLAN_WORLD);
    const subscription = () => ({
        ...account.subscription,
        planVersion: {
            ...account.subscription.planVersion,
            features: PLAN_WORLD.boundVersionOf(account.subscription).features,
        },
    });
    let reads = 0;
    const usage = {
        async findForTenant() {
            reads += 1;
            // The second read is the switch's own, after it claimed the booking.
            if (reads === 2) await beforeTheContract?.(tenant);
            return subscription();
        },
    };
    const offers = new BundleVersionOfferService(
        store,
        catalogueOf([ADD_ONS.dms, DMS_2, ADD_ONS.premium]),
        { of: async () => [], inRhythmOf: async () => [] },
    );
    const switches = new BundleVersionSwitchService(
        offers,
        usage,
        store,
        entitlements,
        contractFreezeOver(account, store, entitlements, PLAN_WORLD, freeze),
        account.service,
    );
    return {
        ...tenant,
        /** The version of each move of DMS that was written. */
        written,
        dms: () => account.bookings.find((one) => one.bundleVersionId !== ADD_ONS.premium.id),
        take: () => switches.take('t1', 'booking-1', DMS_2.id, new Date()),
        contractInForce: () => account.contracts.findActiveByTenantId('t1', new Date()),
    };
}

// @requirement SC-BUN-091 — A version switch moves an add-on only while its cancellation stands as it was read
describe('a version taken at once, beside a booking another tab ended by booking what includes it', () => {
    test('is refused with no offer; the end, its credit and the contract of that booking stand', async (t) => {
        // Premium Allround holds DMS whole: booking it ends DMS and credits its rest.
        const tenant = await aTenantOfferedDms2(t, {
            beforeTheWrite: (other) => other.book(ADD_ONS.premium),
        });

        const refused = await refusedWith(tenant.take());

        assert.deepEqual(refused, {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });
        const ended = new Date();
        assert.deepEqual(tenant.written, [], 'it stays on the version booked');
        assert.equal(tenant.dms().bundleVersionId, ADD_ONS.dms.id);
        assert.deepEqual(cancellationOf(tenant.dms()), {
            canceledAt: ended,
            canceledEffectiveAt: ended,
        });
        assert.deepEqual(ends(tenant.account), [['booking-1', ended.toISOString()]]);
        assert.deepEqual(credits(tenant.account), [['booking-1', -7.5]], 'half of November');
        const contract = await tenant.contractInForce();
        assert.deepEqual(
            contract.lineItems
                .filter((item) => item.kind === 'bundle')
                .map((item) => item.sourceKey),
            ['PREMIUM_ALLROUND'],
            'the contract the booking of Premium Allround wrote',
        );
    });
});

// @requirement SC-BUN-091 — A version switch moves an add-on only while its cancellation stands as it was read
describe('a version taken at once, whose booking ended between its move and its contract', () => {
    test('is put back and refused with no offer, rather than fail', async (t) => {
        // Premium Allround holds version 2 whole as well, and is booked once
        // DMS is on it: the end is decided for the version it moved onto.
        const tenant = await aTenantOfferedDms2(t, {
            beforeTheContract: (other) => other.book(ADD_ONS.premium),
        });

        const refused = await refusedWith(tenant.take());

        assert.deepEqual(refused, {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });
        const ended = new Date();
        assert.deepEqual(cancellationOf(tenant.dms()), {
            canceledAt: ended,
            canceledEffectiveAt: ended,
        });
        assert.equal(tenant.dms().bundleVersionId, ADD_ONS.dms.id, 'back on the version it left');
    });

    test('nor does it fail where the booking store moved a booking that had ended', async (t) => {
        const tenant = await aTenantOfferedDms2(t, {
            heedsTheCancellation: false,
            beforeTheWrite: (other) => other.book(ADD_ONS.premium),
        });

        const refused = await refusedWith(tenant.take());

        assert.deepEqual(refused, {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });
        assert.equal(tenant.dms().bundleVersionId, ADD_ONS.dms.id, 'back on the version it left');
        assert.deepEqual(credits(tenant.account), [['booking-1', -7.5]], 'half of November');
    });

    test('nor where the day it was cancelled for came in between', async (t) => {
        const tenant = await aTenantOfferedDms2(t, {
            beforeTheContract: () => t.mock.timers.tick(60_000),
        });
        const cancelled = {
            canceledAt: new Date(),
            canceledEffectiveAt: new Date(Date.now() + 60_000),
        };
        Object.assign(tenant.dms(), cancelled);

        const refused = await refusedWith(tenant.take());

        assert.deepEqual(refused, {
            status: 409,
            code: 'BUNDLE_VERSION_OFFER_CHANGED',
            offer: null,
        });
        assert.equal(tenant.dms().bundleVersionId, ADD_ONS.dms.id, 'back on the version it left');
        assert.deepEqual(cancellationOf(tenant.dms()), cancelled);
    });
});

describe('a version taken at once, over a contract source that names no add-on version on its lines', () => {
    test('fails with the sentence that says so, and the booking is put back', async (t) => {
        const tenant = await aTenantOfferedDms2(t, { freeze: { namesVersions: false } });

        const answered = await refusedWith(tenant.take());

        assert.equal(answered.status, 500, 'an integration mistake is no refusal');
        assert.match(
            answered.error,
            /loadBookedBundles returned no line for that version\. Put the bundle version/,
        );
        assert.equal(tenant.dms().bundleVersionId, ADD_ONS.dms.id, 'back on the version it left');
        assert.deepEqual(cancellationOf(tenant.dms()), NONE);
    });
});
