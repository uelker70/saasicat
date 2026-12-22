// An operator's write-off beside what else holds the subscriber's account or
// the invoice's chain at the same moment (`SC-PRIC-125`) — against PostgreSQL,
// through this adapter. That each waits for the turn the other holds, and
// decides on what the other wrote, only a database shows; so does that the two
// turns, taken in one order everywhere, never hold each other up for good.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    DrizzleInvoiceCollectionRepository,
    DrizzleSubscriberJoinRepository,
    DrizzleSubscriberLedgerRepository,
    DrizzleSubscriberPaymentRepository,
    DrizzleSubscriberRepository,
    DrizzleSubscriberShrinkRepository,
    DrizzleSubscriptionContractRepository,
    DrizzleSubscriptionInvoiceRepository,
    DrizzleTenantDeletionRepository,
    DrizzleTransactionRunner,
} from '../../dist/index.js';
import {
    assertACancellationWaitsForAWriteOffWithoutADeadlock,
    assertADeletionBegunMeanwhileLetsNoWriteOffThrough,
    assertAJoinWaitsForAWriteOff,
    assertAPaymentWaitsForAWriteOff,
    assertAReductionWaitsForAWriteOff,
    assertASecondWriteOffWaitsForTheFirst,
    assertAWriteOffTakesTheTurnOfTheAccountAJoinMovedTheInvoiceTo,
    assertAWriteOffWaitsForACancellation,
    assertAWriteOffWaitsForAJoin,
    assertAWriteOffWaitsForAPayment,
} from '../../../nest/tests/helpers/a-write-off-beside-another.js';
import { openDisposableDatabase } from './support/disposable-database.mjs';

const { pool, db } = await openDisposableDatabase();
after(() => pool.end());

const ports = () => ({
    transactions: new DrizzleTransactionRunner(db),
    ledger: new DrizzleSubscriberLedgerRepository(db),
    contracts: new DrizzleSubscriptionContractRepository(db),
    subscribers: new DrizzleSubscriberRepository(db),
    invoices: new DrizzleSubscriptionInvoiceRepository(db),
    payments: new DrizzleSubscriberPaymentRepository(db),
    collections: new DrizzleInvoiceCollectionRepository(db),
    joins: new DrizzleSubscriberJoinRepository(db),
    shrinks: new DrizzleSubscriberShrinkRepository(db),
    deletions: new DrizzleTenantDeletionRepository(db),
});

// Every entry, contract, invoice, payment and deletion refers to its subscriber.
const emptied = () =>
    pool.query('TRUNCATE subscribers, subscription_invoices, subscription_contracts CASCADE');

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a write-off takes turns with what else writes the account or the chain, against PostgreSQL', () => {
    beforeEach(emptied);

    test('a second write-off waits, and is refused for an invoice that owes nothing', () =>
        assertASecondWriteOffWaitsForTheFirst(ports()));

    test('a payment first: the write-off waits, and is refused for what the payment settled', () =>
        assertAWriteOffWaitsForAPayment(ports()));

    test('the write-off first: the payment waits, and its money counts once', () =>
        assertAPaymentWaitsForAWriteOff(ports()));

    test('a join first: the write-off waits, and is refused for the tenant the join gave', () =>
        assertAWriteOffWaitsForAJoin(ports()));

    test('the write-off first: the join waits, and takes the entry back', () =>
        assertAJoinWaitsForAWriteOff(ports()));

    test('a join moving the invoice: the write-off takes the turn of the account it moved to', () =>
        assertAWriteOffTakesTheTurnOfTheAccountAJoinMovedTheInvoiceTo(ports()));

    test('a cancellation first: the write-off waits, and is refused for an invoice cancelled', () =>
        assertAWriteOffWaitsForACancellation(ports()));

    test('the write-off between its turns: a cancellation waits, and neither is aborted', () =>
        assertACancellationWaitsForAWriteOffWithoutADeadlock(ports()));

    test('the write-off first: a reduction waits to begin, and begins after it', () =>
        assertAReductionWaitsForAWriteOff(ports()));

    test('a deletion begun after the deletions were read lets no write-off through', () =>
        assertADeletionBegunMeanwhileLetsNoWriteOffThrough(ports()));
});
