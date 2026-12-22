// The mailing and the use of a payment link beside what else holds the subscriber's account
// or the invoice's chain at the same moment (`SC-ADM-069`) — against PostgreSQL,
// through this adapter. That each waits for the turn the other holds, and
// decides on what the other wrote, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    DrizzleInvoiceCollectionRepository,
    DrizzleInvoicePaymentLinkRepository,
    DrizzleSubscriberJoinRepository,
    DrizzleSubscriberLedgerRepository,
    DrizzleSubscriberPaymentRepository,
    DrizzleSubscriberRepository,
    DrizzleSubscriptionContractRepository,
    DrizzleSubscriptionInvoiceRepository,
    DrizzleSubscriptionNoticeRepository,
    DrizzleTenantDeletionRepository,
    DrizzleTransactionRunner,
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
    links: new DrizzleInvoicePaymentLinkRepository(db),
    notices: new DrizzleSubscriptionNoticeRepository(db),
    deletions: new DrizzleTenantDeletionRepository(db),
});

// Every contract, invoice, payment, link and deletion refers to its subscriber.
const emptied = () =>
    pool.query(
        'TRUNCATE subscribers, subscription_invoices, subscription_contracts, subscription_notices CASCADE',
    );

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('a payment link takes turns with what else writes the account or the chain, against PostgreSQL', () => {
    beforeEach(emptied);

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
