// The join of a returning customer beside what else writes the rows it moves
// at the same moment (`SC-ADM-050`, `SC-PRIC-125`) — against PostgreSQL,
// through this adapter. That the join and the other party wait for each
// other's locks rather than abort one another, and that whoever waited
// decides on what the other wrote, only a database shows.
//
// Requires SAASICAT_TEST_DATABASE_URL pointing at a DISPOSABLE database, as the
// contract suite does: it drops and recreates the `public` schema.

import { after, beforeEach, describe, test } from 'node:test';

import {
    DrizzleInvoiceCollectionRepository,
    DrizzleSubscriberJoinRepository,
    DrizzleSubscriberLedgerRepository,
    DrizzleSubscriberPaymentMethodRepository,
    DrizzleSubscriberPaymentRepository,
    DrizzleSubscriberRepository,
    DrizzleSubscriberShrinkRepository,
    DrizzleSubscriptionContractRepository,
    DrizzleSubscriptionInvoiceRepository,
    DrizzleTenantDeletionRepository,
    DrizzleTransactionRunner,
} from '../../dist/index.js';
import {
    assertACancellationWaitsForAJoin,
    assertAChangeOfContractWaitsForAJoin,
    assertAConfirmedPaymentMethodWaitsForAJoin,
    assertAJoinWaitsForACancellationBetweenItsTurns,
    assertAJoinWaitsForAChangeOfContract,
    assertAJoinWaitsForAConfirmedPaymentMethod,
    assertAJoinWaitsForALatePaymentOfAWriteOff,
    assertAJoinWaitsForAPaymentOfTheReturningCustomer,
    assertAJoinWaitsForAPayout,
    assertAJoinWaitsForARefund,
    assertAJoinWaitsForAReversal,
    assertAJoinWaitsForAReversalGivenBack,
    assertAJoinWaitsForAWriteOffBetweenItsTurns,
    assertALatePaymentOfAWriteOffWaitsForAJoin,
    assertALatePaymentSettlesWhatAJoinKeptWrittenOff,
    assertAPaymentOfTheReturningCustomerWaitsForAJoin,
    assertAPayoutWaitsForAJoin,
    assertARefundWaitsForAJoin,
    assertAReversalGivenBackWaitsForAJoin,
    assertAReversalWaitsForAJoin,
} from '../../../nest/tests/helpers/a-join-beside-another.js';
import { lockWatch } from '../../../nest/tests/helpers/locks-in-the-database.js';
import { openDisposableDatabase } from './support/disposable-database.mjs';

const { pool, db } = await openDisposableDatabase();
const watch = lockWatch(pool);
await watch.guardJoins();
after(() => pool.end());

const ports = () => ({
    transactions: new DrizzleTransactionRunner(db),
    ledger: new DrizzleSubscriberLedgerRepository(db),
    contracts: new DrizzleSubscriptionContractRepository(db),
    subscribers: new DrizzleSubscriberRepository(db),
    invoices: new DrizzleSubscriptionInvoiceRepository(db),
    payments: new DrizzleSubscriberPaymentRepository(db),
    methods: new DrizzleSubscriberPaymentMethodRepository(db),
    collections: new DrizzleInvoiceCollectionRepository(db),
    joins: new DrizzleSubscriberJoinRepository(db),
    shrinks: new DrizzleSubscriberShrinkRepository(db),
    deletions: new DrizzleTenantDeletionRepository(db),
});

// Every entry, contract, invoice, payment and join refers to its subscriber.
const emptied = () =>
    pool.query('TRUNCATE subscribers, subscription_invoices, subscription_contracts CASCADE');

// @requirement SC-ADM-050 — A join moves everything in one step, and a subscriber joined is given nothing afterwards
describe('a join takes turns with what else writes the rows it moves, against PostgreSQL', () => {
    beforeEach(emptied);

    test('a payment of the returning customer first: the join waits for the chain', () =>
        assertAJoinWaitsForAPaymentOfTheReturningCustomer(ports(), watch));

    test('the join first: the payment waits, and is recorded at the earlier subscriber', () =>
        assertAPaymentOfTheReturningCustomerWaitsForAJoin(ports(), watch));

    test('a refund first: the join waits for the credits', () =>
        assertAJoinWaitsForARefund(ports(), watch));

    test('the join first: the refund waits, is refused, and lands at the earlier subscriber delivered again', () =>
        assertARefundWaitsForAJoin(ports(), watch));

    test('a reversal first: the join waits for the chain', () =>
        assertAJoinWaitsForAReversal(ports(), watch));

    test('the join first: the reversal waits, is refused, and lands at the earlier subscriber delivered again', () =>
        assertAReversalWaitsForAJoin(ports(), watch));

    test('a reversal given back first: the join waits for the chain', () =>
        assertAJoinWaitsForAReversalGivenBack(ports(), watch));

    test('the join first: the giving back waits, is refused, and lands at the earlier subscriber delivered again', () =>
        assertAReversalGivenBackWaitsForAJoin(ports(), watch));

    test('a change of contract between its writes: the join waits for the contract', () =>
        assertAJoinWaitsForAChangeOfContract(ports(), watch));

    test('the join first: the change of contract waits, is refused, and is written at the earlier subscriber made again', () =>
        assertAChangeOfContractWaitsForAJoin(ports(), watch));

    test('a cancellation between its turns: the join waits at the account, and neither is aborted', () =>
        assertAJoinWaitsForACancellationBetweenItsTurns(ports(), watch));

    test('the join first: the cancellation waits, and makes its turn again at the earlier subscriber', () =>
        assertACancellationWaitsForAJoin(ports(), watch));

    test('a payment method confirmed, held before it is recorded: the join waits for the subscriber', () =>
        assertAJoinWaitsForAConfirmedPaymentMethod(ports(), watch));

    test('the join first: the confirmation waits, and records the payment method at the earlier subscriber', () =>
        assertAConfirmedPaymentMethodWaitsForAJoin(ports(), watch));

    // @requirement SC-PRIC-083 — A credit is paid out by the operator, and never offset against a later invoice
    test('a payout first: the join waits for the credit', () =>
        assertAJoinWaitsForAPayout(ports(), watch));

    // @requirement SC-PRIC-083 — A credit is paid out by the operator, and never offset against a later invoice
    test('the join first: the payout waits, is refused for the subscriber joined, and is recorded from the earlier one', () =>
        assertAPayoutWaitsForAJoin(ports(), watch));
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('a join takes turns with what else writes what stands written off, against PostgreSQL', () => {
    beforeEach(emptied);

    test('a late payment of what stands written off first: the join waits for the chain, and takes nothing back', () =>
        assertAJoinWaitsForALatePaymentOfAWriteOff(ports(), watch));

    test('the join first: the late payment waits, and settles what the join took back', () =>
        assertALatePaymentOfAWriteOffWaitsForAJoin(ports(), watch));

    test('a second write-off between its turns: the join waits at the account, and takes both entries back', () =>
        assertAJoinWaitsForAWriteOffBetweenItsTurns(ports(), watch));

    // @requirement SC-ADM-065 — A join names what was written off, and the operator may keep an invoice written off
    test('a late payment after a join that kept the invoice written off settles it, taken back by the payment', () =>
        assertALatePaymentSettlesWhatAJoinKeptWrittenOff(ports()));
});
