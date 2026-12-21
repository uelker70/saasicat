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
    PrismaInvoiceCollectionRepository,
    PrismaSubscriberJoinRepository,
    PrismaSubscriberLedgerRepository,
    PrismaSubscriberPaymentRepository,
    PrismaSubscriberRepository,
    PrismaSubscriberShrinkRepository,
    PrismaSubscriptionContractRepository,
    PrismaSubscriptionInvoiceRepository,
    PrismaTenantDeletionRepository,
    PrismaTransactionRunner,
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
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

testDatabaseUrl();
const PrismaClient = generatedPrismaClient('a-write-off-beside-another');
const prisma = new PrismaClient();
after(() => prisma.$disconnect());

const ports = () => ({
    transactions: new PrismaTransactionRunner(prisma),
    ledger: new PrismaSubscriberLedgerRepository(prisma),
    contracts: new PrismaSubscriptionContractRepository(prisma),
    subscribers: new PrismaSubscriberRepository(prisma),
    invoices: new PrismaSubscriptionInvoiceRepository(prisma),
    payments: new PrismaSubscriberPaymentRepository(prisma),
    collections: new PrismaInvoiceCollectionRepository(prisma),
    joins: new PrismaSubscriberJoinRepository(prisma),
    shrinks: new PrismaSubscriberShrinkRepository(prisma),
    deletions: new PrismaTenantDeletionRepository(prisma),
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a write-off takes turns with what else writes the account or the chain, against PostgreSQL', () => {
    beforeEach(() => rebuildFromReferenceSchema(prisma));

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
