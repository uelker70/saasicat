import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { bookingIsStillOn } from '../dist/index.js';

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
