// A tenant changes its plan in one tab while it books an add-on in another.
// Both are written under the lock on its subscription, so whichever asks
// second waits for the first to commit and reads what it wrote: a change that
// asks while a booking holds the lock reads the add-on booked, and is refused
// as changed with nothing written, since the page priced it without that
// add-on; a booking that asks while a change holds it reads the plan the
// change wrote, and is refused where that plan holds the add-on whole.
//
// The lock is the test's own (`helpers/row-locks.js`); the tenant, on
// STANDARD at 49 with Business at 99 holding DMS, is
// `helpers/a-tenant-changing-its-plan.js`.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { aTenant } from './helpers/a-tenant-changing-its-plan.js';
import { ADD_ONS, cancellationOf, ends, refusedWith } from './helpers/covered-add-ons.js';
import {
    aLockOver,
    assertWaited,
    race,
    rowLocks,
    untilSettled,
    when,
} from './helpers/row-locks.js';

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('a plan change and a booking for one tenant, one after the other', () => {
    test('a change that asks while a booking holds the lock reads the add-on booked, is refused as changed, and writes nothing', async (t) => {
        const locks = rowLocks();
        const { change, book, account, writes } = await aTenant(t, { addOns: [], locks });

        const [booked, changed] = await race(
            locks,
            { who: 'booking', run: () => book(ADD_ONS.dms) },
            { who: 'change', run: () => change('BUSINESS') },
        );

        assertWaited(locks, 'change', 'booking');
        assert.equal(booked.status, 'fulfilled', String(booked.reason));
        assert.equal(changed.status, 'rejected', 'the change did not see the booking');
        assert.equal(changed.reason.getResponse().code, 'SUBSCRIPTION_CHANGED');
        assert.deepEqual(writes.calls.changes, [], 'the change was written');
        assert.equal(account.subscription.plan, 'STANDARD');
        assert.deepEqual(cancellationOf(account.bookings[0]), [null, null], 'DMS ended');
        assert.deepEqual(ends(account), []);
    });

    test('a booking that asks while a change holds the lock reads the plan it wrote, and is refused where that plan holds the add-on', async (t) => {
        const locks = rowLocks();
        const { change, book, account } = await aTenant(t, { addOns: [], locks });

        const [changed, booked] = await race(
            locks,
            { who: 'change', run: () => change('BUSINESS') },
            { who: 'booking', run: () => book(ADD_ONS.dms) },
        );

        assertWaited(locks, 'booking', 'change');
        assert.equal(changed.status, 'fulfilled', String(changed.reason));
        assert.equal(booked.status, 'rejected', 'DMS was booked beside the plan that holds it');
        assert.equal(booked.reason.getStatus(), 422);
        assert.equal(booked.reason.getResponse().code, 'BUNDLE_ALREADY_COVERED');
        assert.equal(account.subscription.plan, 'BUSINESS');
        assert.deepEqual(account.bookings, []);
    });
});

/** Schedules the change to Business for the year instead, as the subscriber does in another tab. */
const rescheduleForTheYear = (account) => {
    account.subscription.pendingBillingCycle = 'YEARLY';
};

/** How often `who` held the lock on the tenant's subscription. */
const heldBy = (locks, who) =>
    locks.events.filter(([what, holder]) => what === 'holds' && holder === who).length;

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('a scheduled change moved into another rhythm in another tab, while a write is decided', () => {
    test('a change of plan: refused as changed, and nothing of it is written', async (t) => {
        const locks = rowLocks();
        const tenant = await aTenant(t, { locks, meanwhile: rescheduleForTheYear });
        tenant.schedule('BUSINESS');

        await assert.rejects(tenant.change('STANDARD_PLUS'), refusedWith('SUBSCRIPTION_CHANGED'));

        assert.deepEqual(tenant.writes.calls.changes, [], 'the change was written');
        assert.equal(tenant.account.subscription.plan, 'STANDARD');
        assert.equal(tenant.account.subscription.pendingPlan, 'BUSINESS');
        assert.equal(tenant.account.subscription.pendingBillingCycle, 'YEARLY');
        assert.deepEqual(ends(tenant.account), []);
    });

    test('a booking: decided again, and booked', async (t) => {
        const locks = rowLocks();
        const tenant = await aTenant(t, {
            addOns: [],
            locks,
            whileBooking: rescheduleForTheYear,
        });
        tenant.schedule('BUSINESS');

        await tenant.book(ADD_ONS.calendar);

        assert.equal(heldBy(locks, 'booking'), 2, 'the booking was not decided again');
        assert.deepEqual(
            tenant.account.bookings.map((one) => one.bundleVersionId),
            [ADD_ONS.calendar.id],
        );
        assert.equal(tenant.account.subscription.pendingBillingCycle, 'YEARLY');
    });
});

// @requirement SC-BUN-098 — A tenant's writes and the runs wait for each other, and a plan change carries its contract
describe('the lock a change of plan is written under', () => {
    test('is the tenant’s own: a booking of another tenant does not wait for a change that holds it', async () => {
        const locks = rowLocks();
        const rows = {
            t1: { id: 'sub-1', status: 'ACTIVE' },
            t2: { id: 'sub-2', status: 'ACTIVE' },
        };
        const changing = aLockOver(locks, rows, 'change of t1');
        const booking = aLockOver(locks, rows, 'booking of t2');
        const pause = locks.pauseInside('change of t1');

        const changeDone = changing.writeAsDecided(
            't1',
            new Date(),
            async () => 'decided',
            async () => 'written',
        );
        await Promise.race([pause.reached, changeDone]);
        const bookingDone = booking.book(
            't2',
            async () => 'decided',
            async () => 'written',
        );
        await untilSettled(bookingDone);
        pause.letGo();
        const [, booked] = await Promise.all([changeDone, bookingDone]);

        assert.equal(booked.written, 'written');
        assert.ok(
            when(locks.events, 'holds', 'booking of t2') <
                when(locks.events, 'lets go', 'change of t1'),
            `the other tenant waited: ${JSON.stringify(locks.events)}`,
        );
    });
});
