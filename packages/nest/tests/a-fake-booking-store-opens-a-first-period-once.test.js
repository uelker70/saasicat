import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { FakeSubscriptionBundleRepository } from '../dist/testing/index.js';

// The shipped fake answers `openFirstPeriod` as the persistence contract
// requires of a real store, so a test written against it meets the null a
// booking that is billed, cancelled since it was read or somebody else's gets
// in production.

const PERIOD = {
    periodStart: new Date('2026-11-16T00:00:00.000Z'),
    periodEnd: new Date('2026-12-16T00:00:00.000Z'),
};

const CANCELLED = {
    canceledAt: new Date('2026-11-10T00:00:00.000Z'),
    canceledEffectiveAt: new Date('2099-01-01T00:00:00.000Z'),
};

async function aBooking(written = {}) {
    const repository = new FakeSubscriptionBundleRepository();
    const booking = await repository.add({
        subscriptionId: 'sub-1',
        bundleVersionId: 'bv-1',
        startedAt: new Date('2026-11-01T00:00:00.000Z'),
        minimumTermEndsAt: null,
        agreement: null,
        ...written,
    });
    return {
        repository,
        booking,
        open: ({ id = booking.id, subscriptionId = 'sub-1', read = booking } = {}) =>
            repository.openFirstPeriod(id, { subscriptionId, whileCancellation: read, ...PERIOD }),
    };
}

describe('the fake booking store opens a first period', () => {
    test('of a booking made without one, and changes nothing else of it', async () => {
        const { repository, booking, open } = await aBooking();

        const opened = await open();

        assert.deepEqual(opened, {
            ...booking,
            currentPeriodStart: PERIOD.periodStart,
            currentPeriodEnd: PERIOD.periodEnd,
        });
        assert.deepEqual(await repository.findById(booking.id), opened);
    });

    test('only once', async () => {
        const { open } = await aBooking();
        await open();

        assert.equal(await open(), null);
    });

    for (const written of [
        { currentPeriodStart: PERIOD.periodStart },
        { currentPeriodEnd: PERIOD.periodEnd },
    ]) {
        test(`never over ${Object.keys(written)[0]} alone`, async () => {
            const { repository, booking, open } = await aBooking(written);

            assert.equal(await open(), null);
            assert.deepEqual(await repository.findById(booking.id), booking);
        });
    }

    test('of a booking read as cancelled for a later day, which keeps its cancellation', async () => {
        const { repository, booking, open } = await aBooking();
        const cancelled = await repository.cancel(booking.id, CANCELLED);

        assert.deepEqual(await open({ read: cancelled }), {
            ...cancelled,
            currentPeriodStart: PERIOD.periodStart,
            currentPeriodEnd: PERIOD.periodEnd,
        });
    });

    test('never of a booking whose cancellation moved since it was read', async () => {
        const { repository, booking, open } = await aBooking();
        const cancelled = await repository.cancel(booking.id, CANCELLED);

        assert.equal(await open(), null, 'cancelled since');
        assert.deepEqual(await repository.findById(booking.id), cancelled);

        await repository.reactivate(booking.id);
        assert.equal(await open({ read: cancelled }), null, 'reinstated since');
    });

    test('never of a booking of another subscription, or one not there', async () => {
        const { repository, booking, open } = await aBooking();

        assert.equal(await open({ subscriptionId: 'sub-2' }), null);
        assert.equal(await open({ id: 'sub-bundle-none' }), null);
        assert.deepEqual(await repository.findById(booking.id), booking);
    });
});
