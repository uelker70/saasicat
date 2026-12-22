// A payment made on a page at the gateway beside what else holds the turn of
// the invoice's chain at the same moment — against PostgreSQL, through this
// adapter. That each waits for the other and decides on what it wrote, and that
// the page written last never holds up what holds the chain, only a database
// shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    DrizzleInvoiceCollectionRepository,
    DrizzleInvoicePaymentLinkRepository,
    DrizzleSubscriberLedgerRepository,
    DrizzleSubscriberPaymentRepository,
    DrizzleSubscriberRepository,
    DrizzleSubscriptionContractRepository,
    DrizzleSubscriptionInvoiceRepository,
    DrizzleTenantDeletionRepository,
    DrizzleTransactionRunner,
} from '../../dist/index.js';
import {
    assertACancellationWaitsForAPagePayment,
    assertAPagePaymentWaitsForACancellation,
    assertAPagePaymentWaitsForAWriteOff,
    assertAPageWaitsForATenantPayingNow,
    assertAPageWaitsForTheRun,
    assertASecondReportOfAPaymentWaitsForTheFirst,
    assertAWriteOffWaitsForAPagePayment,
    assertPayingNowWaitsForAPageBeingOpened,
    assertTheRunWaitsForAPageBeingOpened,
} from '../../../nest/tests/helpers/a-page-payment-beside-another.js';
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
    links: new DrizzleInvoicePaymentLinkRepository(db),
    deletions: new DrizzleTenantDeletionRepository(db),
});

// Every entry, contract, invoice, payment and deletion refers to its subscriber.
const emptied = () =>
    pool.query('TRUNCATE subscribers, subscription_invoices, subscription_contracts CASCADE');

// @requirement SC-PRIC-029 — A payment is recorded against its invoice once the gateway has confirmed it
describe('a payment made on a page takes turns with what else writes the chain, against PostgreSQL', () => {
    beforeEach(emptied);

    test('a second report of the payment waits for the first, and records nothing', () =>
        assertASecondReportOfAPaymentWaitsForTheFirst(ports()));

    // @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
    test('the payment first: a write-off waits, and is refused for what the payment settled', () =>
        assertAWriteOffWaitsForAPagePayment(ports()));

    // @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
    test('a write-off first: the payment waits, and takes the entry back', () =>
        assertAPagePaymentWaitsForAWriteOff(ports()));

    test('the payment first: a cancellation waits, and what was paid is a credit', () =>
        assertACancellationWaitsForAPagePayment(ports()));

    test('a cancellation first: the payment waits, and is a credit', () =>
        assertAPagePaymentWaitsForACancellation(ports()));

    test('a page being opened: paying now waits, and charges nothing beside it', () =>
        assertPayingNowWaitsForAPageBeingOpened(ports()));

    test('paying now first: the page waits, and finds the charge on its way', () =>
        assertAPageWaitsForATenantPayingNow(ports()));

    test('a page being opened: the run waits, and collects nothing beside it', () =>
        assertTheRunWaitsForAPageBeingOpened(ports()));

    test('the run first: the page waits, and finds its first collection on its way', () =>
        assertAPageWaitsForTheRun(ports()));
});
