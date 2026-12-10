// An add-on a change holds whole ends together with the record the account
// credits its rest from: both on one transaction, the end first, so a booking
// that does not end leaves no record, and the record names the version it
// ended on. A caller with a transaction of its own hands it in, and says what a
// booking that moved does to the rest — refuses the change, or leaves the
// others ended; a caller without one has every end of the call undone. The
// bookings end in the order of their
// ids, so two transactions ending the same ones never wait for each other in a
// circle.
//
// The service is the platform's own; the bookings and the notices are kept in
// memory over one account (`helpers/charge-journal.js`), on a transaction
// runner that undoes what a rolled-back transaction wrote.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { subscriptionBundleAlreadyCancelled } from '@saasicat/core';
import { CoveredAddOnEndService } from '../dist/billing/index.js';
import { anAccount, utc } from './helpers/charge-journal.js';
import { bookingStore, cancellationOf, ends, transactionsOver } from './helpers/covered-add-ons.js';
import { TransactionsHeldToTheirConnection } from './helpers/transactions-held-to-their-connection.js';

const NOVEMBER = utc('2026-11-01');
const DECEMBER = utc('2026-12-01');
const AT = utc('2026-11-16');

/**
 * A tenant on `sub-1` with DMS and Calendar booked from 1 November
 * (`booking-1`, `booking-2`), and the service that ends them over `store`
 * options (`bookingStore`); `notices` replaces the account's notice store.
 */
function aTenant({ store: storeOptions = {}, notices = null } = {}) {
    const account = anAccount({ subscription: { currentPeriodStart: NOVEMBER } });
    for (const bundleVersionId of ['bv-dms', 'bv-calendar']) {
        account.book({
            bundleVersionId,
            startedAt: NOVEMBER,
            currentPeriodStart: NOVEMBER,
            currentPeriodEnd: DECEMBER,
            createdAt: NOVEMBER,
        });
    }
    const store = bookingStore(account, storeOptions);
    const transactions = transactionsOver(account);
    const service = new CoveredAddOnEndService(transactions, store, notices ?? account.notices);
    return { account, store, transactions, service };
}

/** The ends a plan change asks for, of the bookings `ids`, in that order. */
const asked = (ids, overrides = {}) => ({
    tenantId: 't1',
    subscriptionId: 'sub-1',
    addOns: ids.map((subscriptionBundleId) => ({
        subscriptionBundleId,
        bundleName: subscriptionBundleId,
        coveredBy: 'Business',
    })),
    at: AT,
    by: { kind: 'plan-change', planKey: 'BUSINESS' },
    recorded: true,
    ...overrides,
});

const ENDED = [AT, AT];
const RUNNING = [null, null];

describe('an end and its record, on the transaction handed in', () => {
    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('read, ended and recorded on that transaction, and nowhere beside it', async () => {
        const held = new TransactionsHeldToTheirConnection();
        const { account, store } = aTenant();
        const service = new CoveredAddOnEndService(
            held.runner(),
            held.held(store, 'bookings'),
            held.held(account.notices, 'notices'),
        );

        const written = await held
            .runner()
            .run((tx) => service.end(asked(['booking-1', 'booking-2']), tx));

        assert.deepEqual(held.refused, []);
        assert.deepEqual(
            written.ended.map((one) => one.subscriptionBundleId),
            ['booking-1', 'booking-2'],
        );
        assert.deepEqual(ends(account), [
            ['booking-1', AT.toISOString()],
            ['booking-2', AT.toISOString()],
        ]);
    });

    test('the bookings end in the order of their ids, whatever order the change names them in', async () => {
        const { store, transactions, service } = aTenant();

        await transactions.run((tx) => service.end(asked(['booking-2', 'booking-1']), tx));

        assert.deepEqual(
            store.writes.map(([write, id]) => [write, id]),
            [
                ['cancel', 'booking-1'],
                ['cancel', 'booking-2'],
            ],
        );
    });

    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('a booking that moved is not ended and leaves no record; the others are ended and recorded, and what to do is the caller’s', async () => {
        const { account, transactions, service } = aTenant({
            store: { refused: { 'booking-2': subscriptionBundleAlreadyCancelled } },
        });

        const written = await transactions.run((tx) =>
            service.end(asked(['booking-1', 'booking-2']), tx),
        );

        assert.deepEqual(written.changed, ['booking-2']);
        assert.deepEqual(ends(account), [['booking-1', AT.toISOString()]]);
    });

    test('a booking of another subscription is not ended, whatever id the change names', async () => {
        const { account, transactions, service } = aTenant();
        const stranger = account.book({
            subscriptionId: 'sub-2',
            bundleVersionId: 'bv-dms',
            startedAt: NOVEMBER,
            createdAt: NOVEMBER,
        });

        const written = await transactions.run((tx) => service.end(asked([stranger.id]), tx));

        assert.deepEqual(written, { ended: [], changed: [stranger.id] });
        assert.deepEqual(cancellationOf(stranger), RUNNING);
        assert.deepEqual(ends(account), []);
    });

    test('a booking whose cancellation lands by the moment, or names no day it lands, is not ended', async () => {
        const { account, store, transactions, service } = aTenant();
        const [landed, undated] = account.bookings;
        Object.assign(landed, { canceledAt: utc('2026-11-10'), canceledEffectiveAt: AT });
        // Written before a cancellation named the day it lands.
        Object.assign(undated, { canceledAt: utc('2026-11-10'), canceledEffectiveAt: null });

        const written = await transactions.run((tx) =>
            service.end(asked([landed.id, undated.id]), tx),
        );

        assert.deepEqual(written, { ended: [], changed: [landed.id, undated.id] });
        assert.deepEqual(store.writes, []);
        assert.deepEqual(ends(account), []);
    });
});

describe('all of them or none', () => {
    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('where the second moved, the first is not ended either, nothing is recorded, and the one that moved is named', async () => {
        const { account, transactions, service } = aTenant({
            store: { refused: { 'booking-2': subscriptionBundleAlreadyCancelled } },
        });

        const result = await service.endAllOrNone(asked(['booking-1', 'booking-2']));

        assert.deepEqual(result, { ended: [], changed: ['booking-2'], stoppedBy: null });
        assert.deepEqual(account.bookings.map(cancellationOf), [RUNNING, RUNNING]);
        assert.deepEqual(ends(account), []);
        assert.equal(transactions.rolledBack, 1);
    });

    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('where the store fails on the second, nothing is ended or recorded, and the failure is answered', async () => {
        const down = new Error('the booking store is down');
        const { account, service } = aTenant({ store: { fails: { 'booking-2': down } } });

        const result = await service.endAllOrNone(asked(['booking-1', 'booking-2']));

        assert.deepEqual(result, { ended: [], changed: [], stoppedBy: { error: down } });
        assert.deepEqual(account.bookings.map(cancellationOf), [RUNNING, RUNNING]);
        assert.deepEqual(ends(account), []);
    });

    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('where the record cannot be written, no booking stays ended', async () => {
        const down = new Error('the notice store is down');
        const { account, service } = aTenant({
            notices: { record: () => Promise.reject(down) },
        });

        const result = await service.endAllOrNone(asked(['booking-1', 'booking-2']));

        assert.deepEqual(result.stoppedBy, { error: down });
        assert.deepEqual(account.bookings.map(cancellationOf), [RUNNING, RUNNING]);
    });

    test('ended once, a second call writes nothing and records nothing again', async () => {
        const { account, store, service } = aTenant();
        const first = await service.endAllOrNone(asked(['booking-1', 'booking-2']));
        const written = store.writes.length;

        const second = await service.endAllOrNone(asked(['booking-1', 'booking-2']));

        assert.deepEqual(
            first.ended.map((one) => one.subscriptionBundleId),
            ['booking-1', 'booking-2'],
        );
        assert.deepEqual(second.ended, []);
        assert.equal(store.writes.length, written);
        assert.deepEqual(account.bookings.map(cancellationOf), [ENDED, ENDED]);
        assert.equal(ends(account).length, 2);
    });

    test('nothing to end opens no transaction', async () => {
        const { transactions, service } = aTenant();

        await service.endAllOrNone(asked([]));
        await service.endAllOrNone(asked(['booking-1'], { subscriptionId: null }));

        assert.equal(transactions.runs, 0);
    });
});

/** Ends `ids` each that stands, under the lock of an activation: on a transaction of `transactions`, beside the bookings `store` reads running. */
const eachUnderTheLock = ({ service, store, transactions }, ids) =>
    transactions.run(async (tx) =>
        service.endEachUnderTheLock(asked(ids), {
            tx,
            running: await store.listActiveBySubscription('sub-1', AT),
        }),
    );

describe('each that stands, on the transaction of the lock', () => {
    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('where the second moved, the first ends and is recorded, and the one that moved runs on, named, with no record', async () => {
        const tenant = aTenant({
            store: { refused: { 'booking-2': subscriptionBundleAlreadyCancelled } },
        });
        const { account } = tenant;

        const result = await eachUnderTheLock(tenant, ['booking-1', 'booking-2']);

        assert.deepEqual(
            result.ended.map((one) => one.subscriptionBundleId),
            ['booking-1'],
        );
        assert.deepEqual(result.changed, ['booking-2']);
        assert.deepEqual(account.bookings.map(cancellationOf), [ENDED, RUNNING]);
        assert.deepEqual(ends(account), [['booking-1', AT.toISOString()]]);
    });

    // @requirement SC-BUN-087 — An add-on's end and the record its credit is read from are written together
    test('where the store fails on the second, the failure is thrown, and the first is not ended either once the transaction rolls back', async () => {
        const down = new Error('the booking store is down');
        const tenant = aTenant({ store: { fails: { 'booking-2': down } } });
        const { account } = tenant;

        await assert.rejects(
            eachUnderTheLock(tenant, ['booking-1', 'booking-2']),
            (error) => error === down,
        );

        assert.deepEqual(account.bookings.map(cancellationOf), [RUNNING, RUNNING]);
        assert.deepEqual(ends(account), []);
    });
});
