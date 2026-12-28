import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { BILLING_ERROR_CODES, isPersistenceRefusal } from '@saasicat/core';
import { FakeSubscriptionBundleRepository } from '../dist/testing/index.js';

// The shipped fake answers `cancel` with `whileOn` and `whilePeriod` as the
// persistence contract requires of a real store, so a test written against it
// meets the refusal a moved booking gets in production.

const CANCELLATION = {
    canceledAt: new Date('2026-05-10T00:00:00.000Z'),
    canceledEffectiveAt: new Date('2026-06-01T00:00:00.000Z'),
};

async function aBooking() {
    const repository = new FakeSubscriptionBundleRepository();
    const booking = await repository.add({
        subscriptionId: 'sub-1',
        bundleVersionId: 'bv-1',
        startedAt: new Date('2026-02-01T00:00:00.000Z'),
        minimumTermEndsAt: null,
        agreement: null,
    });
    return { repository, booking };
}

describe('the fake booking store ends a booking only where it was read', () => {
    test('a cancellation for where the booking stands is written', async () => {
        const { repository, booking } = await aBooking();

        const cancelled = await repository.cancel(booking.id, {
            ...CANCELLATION,
            whileOn: booking,
            whilePeriod: booking,
        });

        assert.equal(cancelled.canceledEffectiveAt, CANCELLATION.canceledEffectiveAt);
    });

    for (const [what, conditions] of [
        [
            'a version the booking is not on',
            (booking) => ({ whileOn: { ...booking, bundleVersionId: 'bv-0' } }),
        ],
        [
            'a period the booking is not in',
            () => ({ whilePeriod: { currentPeriodEnd: new Date('2026-06-01T00:00:00.000Z') } }),
        ],
    ]) {
        test(`a cancellation for ${what} is refused as moved, and writes nothing`, async () => {
            const { repository, booking } = await aBooking();

            await assert.rejects(
                () => repository.cancel(booking.id, { ...CANCELLATION, ...conditions(booking) }),
                (error) =>
                    isPersistenceRefusal(error) &&
                    error.code === BILLING_ERROR_CODES.SUBSCRIPTION_BUNDLE_VERSION_MOVED,
            );
            assert.equal((await repository.findById(booking.id))?.canceledAt, null);
        });
    }
});
