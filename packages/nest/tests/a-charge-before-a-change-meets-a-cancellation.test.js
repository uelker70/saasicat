// A change made before a late renewal charges the period that runs, and only
// then takes the lock on the subscription. A cancellation declared on the day
// that period began reaches back to its beginning, so the two contradict each
// other: whichever is written second has to see what the first wrote. The tenant
// either leaves at the end of the period charged, or is charged for none.
//
// STANDARD at 49 a month and DMS at 15, paid to 14:00 on 1 December. Each race
// is held in memory at the point where the other one comes in between: as the
// lock is about to be taken, or as the account's turn has come.

import 'reflect-metadata';

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { Logger } from '@nestjs/common';

import { BookingLock, StandingMoved } from '../dist/billing/index.js';
import { aTenantChangingItsPlan } from './helpers/a-change-through-its-routes.js';
import { aJournal, anAccount, line } from './helpers/charge-journal.js';
import { ADD_ONS } from './helpers/covered-add-ons.js';
import { SOLD, chargedFor } from './helpers/nights-around-a-change.js';

Logger.overrideLogger(false);

const { dms: DMS, calendar: CALENDAR } = ADD_ONS;
const NOVEMBER = new Date('2026-11-01T14:00:00.000Z');
const DECEMBER = new Date('2026-12-01T14:00:00.000Z');
const JANUARY = new Date('2027-01-01T14:00:00.000Z');
const THAT_AFTERNOON = new Date('2026-12-01T15:00:00.000Z');

/** The tenant that afternoon, its month over and no renewal come. */
async function thatAfternoon(t, options = {}) {
    const tenant = await aTenantChangingItsPlan(t, {
        startedAt: NOVEMBER,
        onSale: SOLD,
        heals: true,
        noticeDays: 0,
        ...options,
    });
    tenant.at(THAT_AFTERNOON);
    return tenant;
}

/** What a change into a year charges before it takes the lock. */
const theChangeCharges = ({ account }) => account.service.recordChargesBefore('t1', THAT_AFTERNOON);

// @requirement SC-PRIC-151 — Every period of a subscription is charged, at the price in force when it starts
// @requirement SC-CANC-045 — Where nothing is left to run, the cancellation lands now, not on a day gone by
describe('a change that charges the next month while a cancellation is decided', () => {
    test('the tenant leaves at the end of the month charged', async (t) => {
        const tenant = await thatAfternoon(t);
        tenant.beforeTheLock(async (attempt) => {
            if (attempt === 1) await theChangeCharges(tenant);
        });

        const { canceledEffectiveAt } = await tenant.cancels();

        assert.deepEqual(canceledEffectiveAt, JANUARY);
        assert.deepEqual(chargedFor(tenant.account), { plan: 98 });
    });

    test('a page that showed the earlier end is asked again', async (t) => {
        const tenant = await thatAfternoon(t);
        const shown = await tenant.wouldCancelTo();
        assert.deepEqual(shown, DECEMBER, 'premise');
        tenant.beforeTheLock(async (attempt) => {
            if (attempt === 1) await theChangeCharges(tenant);
        });

        await assert.rejects(tenant.cancels(shown.toISOString()), (error) => {
            assert.equal(error.response?.code, 'CANCELLATION_TERMS_CHANGED', String(error));
            return true;
        });

        assert.equal(tenant.account.subscription.canceledAt, null);
        assert.deepEqual(await tenant.wouldCancelTo(), JANUARY);
    });

    test('an add-on booked since keeps the end that booking set, and is decided once', async (t) => {
        const tenant = await thatAfternoon(t);
        await tenant.book(CALENDAR);
        tenant.at(new Date('2026-12-01T16:00:00.000Z'));

        const { canceledEffectiveAt } = await tenant.cancels();

        assert.deepEqual(canceledEffectiveAt, new Date('2026-12-01T16:00:00.000Z'));
        assert.equal(tenant.attempts(), 1);
    });
});

/**
 * An account whose turn is taken by whoever charges it. `beside.first()` is
 * committed by another request once that turn was waited for, and what a
 * transaction charged is gone where it throws.
 */
async function anAccountInTurn(addOns = []) {
    const ledger = aJournal();
    const beside = { asked: 0, at: null, first: () => {} };
    ledger.holdAccount = async () => {
        beside.asked += 1;
        if (beside.asked === beside.at) beside.first();
    };
    const transactions = {
        async run(work) {
            const charged = ledger.rows.length;
            try {
                return await work({});
            } catch (error) {
                ledger.rows.splice(charged);
                throw error;
            }
        },
    };
    const account = anAccount({
        ledger,
        transactions,
        subscription: {
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
        },
    });
    for (const [index, { id }] of addOns.entries()) {
        account.book({
            // Listed latest first, as a store lists them, against their ids.
            id: `booking-${addOns.length - index}`,
            bundleVersionId: id,
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
        });
    }
    await account.contract({
        effectiveFrom: NOVEMBER,
        lineItems: [
            line('plan', 'STANDARD', 49, { sourceVersionId: 'pv-standard' }),
            ...addOns.map(({ id, bundleKey, monthlyNet }) =>
                line('bundle', bundleKey, Number(monthlyNet), { sourceVersionId: id }),
            ),
        ],
    });
    await account.charge(NOVEMBER);
    beside.asked = 0;
    return { account, beside };
}

const endedAtTwo = (row) =>
    Object.assign(row, { canceledAt: THAT_AFTERNOON, canceledEffectiveAt: DECEMBER });

// @requirement SC-PRIC-151 — Every period of a subscription is charged, at the price in force when it starts
describe('a cancellation committed while a change waits for the account', () => {
    test('a change that opens a window charges nothing past the end declared', async () => {
        const { account, beside } = await anAccountInTurn([DMS]);
        // The first turn charges what the row's own window owes.
        beside.at = 2;
        beside.first = () => endedAtTwo(account.subscription);

        await account.service.recordChargesBefore('t1', THAT_AFTERNOON);

        assert.equal(beside.asked, 2, 'premise');
        assert.deepEqual(chargedFor(account), { plan: 49, 'bv-dms': 15 });
    });

    for (const [what, cancelled] of [
        ['the subscription', ({ subscription }) => subscription],
        ['the add-on it ends', ({ bookings }) => bookings[0]],
    ]) {
        test(`one that ends an add-on charges nothing past the end of ${what}`, async () => {
            const { account, beside } = await anAccountInTurn([DMS]);
            beside.at = 1;
            beside.first = () => endedAtTwo(cancelled(account));

            await account.service.recordChargesOfAddOnsBefore('t1', ['booking-1'], THAT_AFTERNOON);

            assert.equal(beside.asked, 1, 'premise');
            assert.deepEqual(chargedFor(account), { plan: 49, 'bv-dms': 15 });
        });
    }

    for (const [what, charges] of [
        [
            'a change that opens a window',
            (service) => service.recordChargesBefore('t1', THAT_AFTERNOON),
        ],
        [
            'one that ends an add-on',
            (service) => service.recordChargesOfAddOnsBefore('t1', ['booking-1'], THAT_AFTERNOON),
        ],
    ]) {
        test(`${what} takes its charge back where the add-on is cancelled as it is charged`, async (t) => {
            const { account } = await anAccountInTurn([DMS]);
            const { ledger } = account;
            const records = ledger.recordCharges;
            t.mock.method(ledger, 'recordCharges', async (charges) => {
                const written = await records(charges);
                if (written.length > 0) endedAtTwo(account.bookings[0]);
                return written;
            });

            await assert.rejects(charges(account.service), StandingMoved);

            assert.deepEqual(chargedFor(account), { plan: 49, 'bv-dms': 15 });
        });
    }
});

// @requirement SC-PRIC-151 — Every period of a subscription is charged, at the price in force when it starts
test('the bookings a change moves on are written in the order of their ids', async () => {
    for (const charges of [
        (service, told) => service.recordChargesBefore('t1', THAT_AFTERNOON, told),
        (service, told) =>
            service.recordChargesOfAddOnsBefore(
                't1',
                ['booking-2', 'booking-1'],
                THAT_AFTERNOON,
                told,
            ),
    ]) {
        const { account } = await anAccountInTurn([DMS, CALENDAR]);
        assert.deepEqual(
            account.bookings.map(({ id }) => id),
            ['booking-2', 'booking-1'],
            'premise',
        );
        const moved = [];

        await charges(account.service, ({ id }) => moved.push(id));

        assert.deepEqual(moved, ['booking-1', 'booking-2']);
    }
});

/** The lock over a subscription that stands still. */
const aLockOverOne = (ran) =>
    new BookingLock(
        { run: (work) => work({}) },
        { findByTenantId: async () => null, findByTenantIdLocked: async () => null },
        null,
        { invalidateTenant: () => ran.push('dropped the entitlements') },
        null,
    );

// @requirement SC-CHG-048 — A plan change made at once is written with its contract, or not at all
describe('what a decision or a write finds moved that no row the lock compares says', () => {
    for (const where of ['the decision', 'the write']) {
        const once = () => {
            let thrown = false;
            return (at) => {
                if (at !== where || thrown) return 'done';
                thrown = true;
                throw new StandingMoved();
            };
        };

        test(`found by ${where}: a booking is decided again`, async () => {
            const step = once();
            const ran = [];
            const { written } = await aLockOverOne(ran).book(
                't1',
                async () => step('the decision'),
                async () => step('the write'),
            );
            assert.equal(written, 'done');
            assert.deepEqual(ran, ['dropped the entitlements']);
        });

        test(`found by ${where}: a change a page showed is refused as changed`, async () => {
            const step = once();
            const ran = [];
            await assert.rejects(
                aLockOverOne(ran).writeAsDecided(
                    't1',
                    THAT_AFTERNOON,
                    async () => step('the decision'),
                    async () => step('the write'),
                ),
                (error) => error.getResponse().code === 'SUBSCRIPTION_CHANGED',
            );
            assert.deepEqual(ran, []);
        });
    }
});
