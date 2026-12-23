import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { FakeSubscriptionBundleRepository } from '../dist/testing/index.js';

// The shipped fake answers `openFirstPeriod` as the persistence contract
// requires of a real store, so a test written against it meets the null a
// booking that is billed, cancelled or somebody else's gets in production.

const PERIOD = {
    periodStart: new Date('2026-11-16T00:00:00.000Z'),
    periodEnd: new Date('2026-12-16T00:00:00.000Z'),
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
        open: (id = booking.id, subscriptionId = 'sub-1') =>
            repository.openFirstPeriod(id, { subscriptionId, ...PERIOD }),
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

    test('never of a booking cancelled, of another subscription, or not there', async () => {
        const { repository, booking, open } = await aBooking();

        assert.equal(await open(booking.id, 'sub-2'), null);
        assert.equal(await open('sub-bundle-none'), null);
        assert.deepEqual(await repository.findById(booking.id), booking);

        const cancelled = await repository.cancel(booking.id, {
            canceledAt: new Date('2026-11-10T00:00:00.000Z'),
            canceledEffectiveAt: new Date('2099-01-01T00:00:00.000Z'),
        });
        assert.equal(await open(), null);
        assert.deepEqual(await repository.findById(booking.id), cancelled);
    });
});
