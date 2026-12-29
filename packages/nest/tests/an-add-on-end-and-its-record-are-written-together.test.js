// An add-on a change holds whole ends together with the record the account
// credits its rest from: both on one transaction, the end first, so a booking
// that does not end leaves no record, and the record names the version it
// ended on. The transaction is the caller's, who says what a booking that moved
// does to the rest: refuses the change, or leaves the others ended. The
// bookings end in the order of their ids, so two transactions ending the same
// ones never wait for each other in a circle.
//
// The service is the platform's own; the bookings and the notices are kept in
// memory over one account (`helpers/charge-journal.js`), on a transaction
// runner that undoes what a rolled-back transaction wrote.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';

import { BILLING_ERROR_CODES, subscriptionBundleAlreadyCancelled } from '@saasicat/core';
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
    const service = new CoveredAddOnEndService(store, notices ?? account.notices);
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
    // @requirement SC-BUN-111 — An add-on's end and the record its credit is read from are written together
    test('read, ended and recorded on that transaction, and nowhere beside it', async () => {
        const held = new TransactionsHeldToTheirConnection();
        const { account, store } = aTenant();
        const service = new CoveredAddOnEndService(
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

    // @requirement SC-BUN-111 — An add-on's end and the record its credit is read from are written together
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

/**
 * Has `end` end `asked`, one of the two ways a change ends add-ons under its
 * lock: on a transaction of `transactions`, beside the bookings `store` reads
 * running.
 */
const underTheLock = ({ service, store, transactions }, end, asked) =>
    transactions.run(async (tx) =>
        service[end](asked, { tx, running: await store.listActiveBySubscription('sub-1', AT) }),
    );
const allUnderTheLock = (tenant, ids) => underTheLock(tenant, 'endUnderTheLock', asked(ids));
const eachUnderTheLock = (tenant, ids) => underTheLock(tenant, 'endEachUnderTheLock', asked(ids));

describe('all of them or none, on the transaction of the lock', () => {
    // @requirement SC-BUN-111 — An add-on's end and the record its credit is read from are written together
    test('where the second moved, the first is not ended either, nothing is recorded, and the change is refused as changed', async () => {
        const tenant = aTenant({
            store: { refused: { 'booking-2': subscriptionBundleAlreadyCancelled } },
        });
        const { account, transactions } = tenant;

        await assert.rejects(
            allUnderTheLock(tenant, ['booking-1', 'booking-2']),
            (error) => error.response?.code === BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
        );

        assert.deepEqual(account.bookings.map(cancellationOf), [RUNNING, RUNNING]);
        assert.deepEqual(ends(account), []);
        assert.equal(transactions.rolledBack, 1);
    });

    // @requirement SC-BUN-111 — An add-on's end and the record its credit is read from are written together
    test('where the store fails on the second, nothing is ended or recorded, and the failure is thrown', async () => {
        const down = new Error('the booking store is down');
        const tenant = aTenant({ store: { fails: { 'booking-2': down } } });
        const { account } = tenant;

        await assert.rejects(
            allUnderTheLock(tenant, ['booking-1', 'booking-2']),
            (error) => error === down,
        );

        assert.deepEqual(account.bookings.map(cancellationOf), [RUNNING, RUNNING]);
        assert.deepEqual(ends(account), []);
    });

    // @requirement SC-BUN-111 — An add-on's end and the record its credit is read from are written together
    test('where the record cannot be written, no booking stays ended', async () => {
        const down = new Error('the notice store is down');
        const tenant = aTenant({ notices: { record: () => Promise.reject(down) } });
        const { account } = tenant;

        await assert.rejects(
            allUnderTheLock(tenant, ['booking-1', 'booking-2']),
            (error) => error === down,
        );

        assert.deepEqual(account.bookings.map(cancellationOf), [RUNNING, RUNNING]);
    });

    test('ended once, a second call is refused as changed, writes nothing and records nothing again', async () => {
        const tenant = aTenant();
        const { account, store } = tenant;
        const ended = await allUnderTheLock(tenant, ['booking-1', 'booking-2']);
        const written = store.writes.length;

        await assert.rejects(
            allUnderTheLock(tenant, ['booking-1', 'booking-2']),
            (error) => error.response?.code === BILLING_ERROR_CODES.SUBSCRIPTION_CHANGED,
        );

        assert.deepEqual(ended, [
            { subscriptionBundleId: 'booking-1', endedAt: AT },
            { subscriptionBundleId: 'booking-2', endedAt: AT },
        ]);
        assert.equal(store.writes.length, written);
        assert.deepEqual(account.bookings.map(cancellationOf), [ENDED, ENDED]);
        assert.equal(ends(account).length, 2);
    });

    test('nothing to end, or no subscription named to end it of: nothing is read, ended or refused', async () => {
        const { store, service } = aTenant();
        const reads = [];
        store.listActiveBySubscription = async (...args) => reads.push(args);
        const lock = { tx: {}, running: [] };

        assert.deepEqual(await service.endUnderTheLock(asked([]), lock), []);
        const ofNobody = asked(['booking-1'], { subscriptionId: null });
        assert.deepEqual(await service.endUnderTheLock(ofNobody, lock), []);

        assert.deepEqual([reads, store.writes], [[], []]);
    });
});

describe('each that stands, on the transaction of the lock', () => {
    // @requirement SC-BUN-111 — An add-on's end and the record its credit is read from are written together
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

    // @requirement SC-BUN-111 — An add-on's end and the record its credit is read from are written together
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
