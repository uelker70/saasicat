// A cancellation and a run of the account at one moment (`SC-PRIC-136`) —
// against PostgreSQL, through this adapter. That each waits for the turn of the
// account the other holds, and reads what the other wrote, only a database
// shows; so does that nothing else either of them locks is shared.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    DrizzleSubscriberLedgerRepository,
    DrizzleSubscriberRepository,
    DrizzleSubscriptionContractRepository,
    DrizzleSubscriptionInvoiceRepository,
    DrizzleTransactionRunner,
} from '../../dist/index.js';
import {
    assertACancellationWaitsForAReturn,
    assertACancellationWaitsForTheRun,
    assertAReturnWaitsForTheCancellation,
    assertARunWaitsForTheCancellation,
    assertWithoutTheTurnTheyPassEachOther,
} from '../../../nest/tests/helpers/a-cancellation-beside-a-run.js';
import { openDisposableDatabase } from './support/disposable-database.mjs';

const { pool, db } = await openDisposableDatabase();
after(() => pool.end());

const ports = () => ({
    transactions: new DrizzleTransactionRunner(db),
    ledger: new DrizzleSubscriberLedgerRepository(db),
    contracts: new DrizzleSubscriptionContractRepository(db),
    subscribers: new DrizzleSubscriberRepository(db),
    invoices: new DrizzleSubscriptionInvoiceRepository(db),
});

// Every entry, contract and invoice refers to its subscriber.
const emptied = () =>
    pool.query('TRUNCATE subscribers, subscription_invoices, subscription_contracts CASCADE');

// @requirement SC-PRIC-136 — A cancellation takes back what it leaves a rest credited or set off too high
describe('a cancellation and a run of the account take turns, against PostgreSQL', () => {
    beforeEach(emptied);

    test('the end’s run first: the cancellation waits, and takes back what it credited', () =>
        assertACancellationWaitsForTheRun(ports()));

    test('the cancellation first: the end’s run waits, and credits what the month still costs', () =>
        assertARunWaitsForTheCancellation(ports()));

    test('without the turn the two pass each other, and the credit stays', () =>
        assertWithoutTheTurnTheyPassEachOther(ports()));
});

// @requirement SC-PRIC-152 — A tenant coming back reads its first invoice, and what is charged beside it
describe('a cancellation and a return take turns, against PostgreSQL', () => {
    beforeEach(emptied);

    test('the return first: the cancellation waits, and takes back what the return set off', () =>
        assertACancellationWaitsForAReturn(ports()));

    test('the cancellation first: the return waits, and compares and charges what is due then', () =>
        assertAReturnWaitsForTheCancellation(ports()));
});
