// A newer add-on version taken beside a booking whose cancellation changed
// between the moment the switch read it and the moment it writes: a run or
// another booking ended it, the tenant cancelled it in another tab, or took a
// cancellation back.
//
// t1 holds a monthly booking of Reports v1 (9.90 a month, 10 reports) beside a
// yearly Standard plan, its period ending on 1 November; v2 is on sale from 1
// October. It is 15 October. The same over the platform's own contracts and
// account: `an-add-on-switch-and-its-contract-are-one.test.js`.

import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { rejection, subscriptionOf } from './helpers/add-on-retirement-fixtures.js';
import {
    BOOKED,
    IMPROVEMENT,
    NOW,
    TAKES_AWAY,
    bookedOf,
    bookingIn,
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
 * decision and its write. `lands: null` leaves it as read.
 */
function movedMeanwhile({ read = NONE, lands, ...options }) {
    return offering({
        bookings: [bookedOf('t1', read)],
        beforeTheLock: (rows, attempt) => {
            if (lands && attempt === 1) rows[0] = { ...rows[0], ...lands };
        },
        ...options,
    });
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

// What a switch refused under the lock is answered with is asked of the clock.
beforeEach((t) => t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() }));

const TRIAL = [subscriptionOf('t1', { status: 'TRIAL', trialEndsAt: new Date('2026-10-31') })];

// @requirement SC-BUN-112 — A version switch moves an add-on only while its cancellation stands as it was read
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

// @requirement SC-BUN-112 — A version switch moves an add-on only while its cancellation stands as it was read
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

// @requirement SC-BUN-112 — A version switch moves an add-on only while its cancellation stands as it was read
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
