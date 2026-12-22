// The mailing and the use of a payment link beside what else holds the subscriber's account
// or the invoice's chain at the same moment (`SC-ADM-069`) — against PostgreSQL,
// through this adapter. That each waits for the turn the other holds, and
// decides on what the other wrote, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    PrismaInvoiceCollectionRepository,
    PrismaInvoicePaymentLinkRepository,
    PrismaSubscriberJoinRepository,
    PrismaSubscriberLedgerRepository,
    PrismaSubscriberPaymentRepository,
    PrismaSubscriberRepository,
    PrismaSubscriptionContractRepository,
    PrismaSubscriptionInvoiceRepository,
    PrismaSubscriptionNoticeRepository,
    PrismaTenantDeletionRepository,
    PrismaTransactionRunner,
} from '../../dist/index.js';
import {
    assertAJoinWaitsForAPaymentLink,
    assertAMailedPaymentLinkHoldsUpAWriteOff,
    assertAPaymentLinkTakesTheTurnOfTheAccountAJoinMovedTheInvoiceTo,
    assertAPaymentLinkWaitsForAJoin,
    assertAPaymentLinkWaitsForAPayment,
    assertAPaymentLinkWaitsForAWriteOff,
    assertASecondPaymentLinkWaitsForTheFirst,
    assertAWriteOffWaitsForAPaymentLink,
} from '../../../nest/tests/helpers/a-payment-link-beside-another.js';
import {
    assertAPaymentLinkWaitsForTheUseOfAnother,
    assertASecondUseOfALinkWaitsForTheFirst,
    assertAUseOfALinkWaitsForAJoin,
    assertAUseOfALinkWaitsForAPayment,
    assertAUseOfALinkWaitsForAWriteOff,
    assertAUseOfALinkWaitsForTheMailingOfAnother,
    assertAWriteOffWaitsForAUseOfALink,
    assertManyUsesOfALinkOpenOnePage,
} from '../../../nest/tests/helpers/a-payment-link-followed-beside-another.js';
import { generatedPrismaClient, rebuildFromReferenceSchema, testDatabaseUrl } from './database.js';

testDatabaseUrl();
const PrismaClient = generatedPrismaClient('a-payment-link-beside-another');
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
    links: new PrismaInvoicePaymentLinkRepository(prisma),
    notices: new PrismaSubscriptionNoticeRepository(prisma),
    deletions: new PrismaTenantDeletionRepository(prisma),
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link takes turns with what else writes the account or the chain, against PostgreSQL', () => {
    beforeEach(() => rebuildFromReferenceSchema(prisma));

    test('a join first: the sending waits, and is refused for the tenant the join gave', () =>
        assertAPaymentLinkWaitsForAJoin(ports()));

    test('the sending first: the join waits, and the link stays mailed', () =>
        assertAJoinWaitsForAPaymentLink(ports()));

    test('a join moving the invoice: the sending takes the turn of the account it moved to', () =>
        assertAPaymentLinkTakesTheTurnOfTheAccountAJoinMovedTheInvoiceTo(ports()));

    test('a payment first: the sending waits, and is refused for what the payment settled', () =>
        assertAPaymentLinkWaitsForAPayment(ports()));

    test('a second link waits for the first, and is mailed beside it', () =>
        assertASecondPaymentLinkWaitsForTheFirst(ports()));

    test('a second use of a link waits for the first, and both lead to its page', () =>
        assertASecondUseOfALinkWaitsForTheFirst(ports()));

    test('five uses of a link at once open one page', () =>
        assertManyUsesOfALinkOpenOnePage(ports()));

    test('a payment first: the use waits, and says that the invoice is paid', () =>
        assertAUseOfALinkWaitsForAPayment(ports()));

    test('a join first: the use waits, and leads to no page', () =>
        assertAUseOfALinkWaitsForAJoin(ports()));

    test('the use first: the sending of another link waits, and is mailed', () =>
        assertAPaymentLinkWaitsForTheUseOfAnother(ports()));

    test('the sending of another link first: the use waits, and leads to its page', () =>
        assertAUseOfALinkWaitsForTheMailingOfAnother(ports()));

    test('the sending first: a write-off waits, and is written while the link is still being mailed', () =>
        assertAWriteOffWaitsForAPaymentLink(ports()));

    test('a write-off first: the sending waits, and is refused for an invoice written off', () =>
        assertAPaymentLinkWaitsForAWriteOff(ports()));

    test('a link mailed: a write-off is refused, naming its last day', () =>
        assertAMailedPaymentLinkHoldsUpAWriteOff(ports()));

    test('the use first: a write-off waits, and is refused for the page that is opened', () =>
        assertAWriteOffWaitsForAUseOfALink(ports()));

    test('a write-off first: the use waits, and leads to no page', () =>
        assertAUseOfALinkWaitsForAWriteOff(ports()));
});
