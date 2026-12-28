// Two transactions that end the same add-ons lock their rows in the order the
// bookings are taken in, so neither waits for the other in a circle — which
// holds only where every instance of the application sorts alike. The order
// is by UTF-16 code units, which no locale moves: `B…` before `a…`, where a
// collation (`localeCompare`) puts `a…` first.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { BookingLock, CoveredAddOnEndService } from '../dist/billing/index.js';
import { anAccount, utc } from './helpers/charge-journal.js';
import { ADD_ONS, bookingStore, transactionsOver } from './helpers/covered-add-ons.js';

const AT = utc('2026-11-16');
/** Two ids a collation orders one way and code units the other. */
const LOWER = 'a-booking';
const UPPER = 'B-booking';

/** An account with a booking under each id, the lower-case one booked first. */
function twoBookings() {
    const account = anAccount();
    for (const [id, version] of [
        [LOWER, ADD_ONS.dms],
        [UPPER, ADD_ONS.calendar],
    ]) {
        account.book({ id, bundleVersionId: version.id, startedAt: utc('2026-11-01') });
    }
    return { account, store: bookingStore(account) };
}

describe('the bookings of a subscription', () => {
    test('are ordered apart from any collation: the pair this test uses is ordered otherwise by one', () => {
        assert.ok(LOWER.localeCompare(UPPER) < 0, 'the pair does not tell the two orders apart');
        assert.ok(UPPER < LOWER);
    });

    test('are ended in code-unit order', async () => {
        const { account, store } = twoBookings();
        const ends = new CoveredAddOnEndService(store, null);

        await ends.endUnderTheLock(
            {
                tenantId: 't1',
                subscriptionId: 'sub-1',
                addOns: [LOWER, UPPER].map((subscriptionBundleId) => ({
                    subscriptionBundleId,
                    bundleName: subscriptionBundleId,
                    coveredBy: 'the plan',
                })),
                at: AT,
                by: { kind: 'booking', bundleKey: 'PREMIUM' },
                recorded: false,
            },
            { tx: {}, running: await store.listActiveBySubscription('sub-1', AT) },
        );

        assert.deepEqual(
            store.writes.map(([, id]) => id),
            [UPPER, LOWER],
        );
    });

    test('are handed to what is written under the lock in code-unit order', async () => {
        const { account, store } = twoBookings();
        const read = async () => structuredClone(account.subscription);
        const lock = new BookingLock(
            transactionsOver(account),
            { findByTenantId: read, findByTenantIdLocked: read },
            store,
            { invalidateTenant() {} },
        );

        const { written } = await lock.book(
            't1',
            async () => null,
            async (_decided, _tx, running) => running.map((one) => one.id),
        );

        assert.deepEqual(written, [UPPER, LOWER]);
    });
});
