import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    bookingIsStillInPeriod,
    bookingIsStillOn,
    cancellationStandsAsRead,
} from '../dist/index.js';

/** `moment`, a millisecond later. */
const justAfter = (moment) => new Date(moment.getTime() + 1);

const SWITCH_AT = new Date('2026-07-01T00:00:00.000Z');

/** A booking read on version `v1` with a switch to `v2` scheduled for `SWITCH_AT`. */
const READ = {
    bundleVersionId: 'v1',
    pendingBundleVersionId: 'v2',
    pendingVersionEffectiveAt: SWITCH_AT,
};

/** A booking read on version `v1` with no switch scheduled. */
const READ_WITHOUT_SWITCH = {
    bundleVersionId: 'v1',
    pendingBundleVersionId: null,
    pendingVersionEffectiveAt: null,
};

describe('a booking still stands where it was read', () => {
    test('on the same version, with the same switch at the same moment', () => {
        assert.equal(
            bookingIsStillOn({ ...READ, pendingVersionEffectiveAt: new Date(SWITCH_AT) }, READ),
            true,
            'a moment is compared by its time, not by the object holding it',
        );
        assert.equal(bookingIsStillOn({ ...READ_WITHOUT_SWITCH }, READ_WITHOUT_SWITCH), true);
    });

    for (const [what, booking, read] of [
        ['moved to another version', { ...READ, bundleVersionId: 'v3' }, READ],
        ['its switch now aims at another version', { ...READ, pendingBundleVersionId: 'v4' }, READ],
        [
            'its switch now takes effect at another moment',
            { ...READ, pendingVersionEffectiveAt: new Date('2026-08-01T00:00:00.000Z') },
            READ,
        ],
        ['its switch was cleared', READ_WITHOUT_SWITCH, READ],
        ['a switch was scheduled', READ, READ_WITHOUT_SWITCH],
    ]) {
        test(`not where ${what}`, () => {
            assert.equal(bookingIsStillOn(booking, read), false);
        });
    }
});

const PERIOD_END = new Date('2026-12-01T13:00:00.000Z');

describe('a booking is still in the period it was read in', () => {
    for (const [what, booking, read, expected] of [
        ['whose period ends at the same moment', new Date(PERIOD_END), PERIOD_END, true],
        ['without a period, read without one', null, null, true],
        ['whose period ends a millisecond later', justAfter(PERIOD_END), PERIOD_END, false],
        ['given its first period since', PERIOD_END, null, false],
        ['that has no period any more', null, PERIOD_END, false],
    ]) {
        test(`${what}: ${expected}`, () => {
            assert.equal(
                bookingIsStillInPeriod({ currentPeriodEnd: booking }, { currentPeriodEnd: read }),
                expected,
            );
        });
    }
});

const DECLARED_AT = new Date('2026-05-10T08:15:30.123Z');
const EFFECTIVE_AT = new Date('2026-06-01T00:00:00.456Z');

/** A booking read as not cancelled. */
const READ_UNCANCELLED = { canceledAt: null, canceledEffectiveAt: null };

/** A booking read as cancelled at `DECLARED_AT`, for `EFFECTIVE_AT`. */
const READ_CANCELLED = { canceledAt: DECLARED_AT, canceledEffectiveAt: EFFECTIVE_AT };

// @requirement SC-BUN-112 — A version switch moves an add-on only while its cancellation stands as it was read
describe("a booking's cancellation still stands as it was read", () => {
    test('with none where none was read', () => {
        assert.equal(cancellationStandsAsRead({ ...READ_UNCANCELLED }, READ_UNCANCELLED), true);
    });

    test('declared at the same moment and taking effect at the same moment', () => {
        assert.equal(
            cancellationStandsAsRead(
                {
                    canceledAt: new Date(DECLARED_AT),
                    canceledEffectiveAt: new Date(EFFECTIVE_AT),
                },
                READ_CANCELLED,
            ),
            true,
            'a moment is compared by its time, not by the object holding it',
        );
    });

    for (const [what, booking, read] of [
        ['it was cancelled', READ_CANCELLED, READ_UNCANCELLED],
        ['its cancellation was taken back', READ_UNCANCELLED, READ_CANCELLED],
        [
            'it ended at once',
            { canceledAt: justAfter(DECLARED_AT), canceledEffectiveAt: justAfter(DECLARED_AT) },
            READ_CANCELLED,
        ],
        [
            'its cancellation takes effect a millisecond later',
            { ...READ_CANCELLED, canceledEffectiveAt: justAfter(EFFECTIVE_AT) },
            READ_CANCELLED,
        ],
        [
            'its cancellation was declared a millisecond later, for the same moment',
            { ...READ_CANCELLED, canceledAt: justAfter(DECLARED_AT) },
            READ_CANCELLED,
        ],
    ]) {
        test(`not where ${what}`, () => {
            assert.equal(cancellationStandsAsRead(booking, read), false);
        });
    }
});
