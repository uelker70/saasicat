// The operator's cancellation of an invoice, and its preview, on an
// installation that refuses a query beside an open transaction. Every store
// the cancellation reaches is held to that, the record of the applied settings
// the issuer is named from among them, so a read that is not handed the
// transaction fails its case by the name of the store and the method.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { InvoiceCancellationService, SubscriptionInvoiceService } from '../dist/billing/index.js';
import { SubscriberService } from '../dist/subscriber/index.js';
import { FakeAppliedSettingsPort } from './helpers/applied-settings-port.js';
import { FIRST_RUN, anInvoiceToCollect, clockFrom } from './helpers/invoice-collection.js';
import { TransactionsHeldToTheirConnection } from './helpers/transactions-held-to-their-connection.js';

/** 10:00 in Berlin on 20 March, when the operator cancels the invoice of February. */
const CANCELLED_AT = new Date('2026-03-20T09:00:00.000Z');

const REQUEST = { reason: 'The billing address was wrong.' };

/**
 * An installation with its February invoice issued and mailed, and a
 * cancellation of it whose every store is held to the transaction it runs in.
 */
async function aCancellationHeldToItsTransaction() {
    const installation = await anInvoiceToCollect();
    const transactions = new TransactionsHeldToTheirConnection();
    const held = (port, name) => transactions.held(port, name);
    const { settings, taxes } = installation;
    const subscribers = new SubscriberService(
        held(installation.subscriberRepository, 'subscribers'),
        settings,
        taxes,
    );
    const issuing = new SubscriptionInvoiceService(
        held(installation.store, 'invoices'),
        held(installation.contracts, 'contracts'),
        held(installation.ledger, 'ledger'),
        subscribers,
        taxes,
        settings,
        held(new FakeAppliedSettingsPort(), 'appliedSettings'),
        null,
        null,
        held(installation.paymentMethods, 'paymentMethods'),
        held(installation.marks, 'marks'),
    );
    const cancellation = new InvoiceCancellationService(
        held(installation.store, 'invoices'),
        held(installation.ledger, 'ledger'),
        subscribers,
        issuing,
        taxes,
        settings,
        transactions.runner(),
        held(installation.payments, 'payments'),
        held(installation.collections, 'collections'),
        held(installation.paymentMethods, 'paymentMethods'),
        null,
        held(installation.contracts, 'contracts'),
    );
    cancellation.onModuleInit();
    return { ...installation, transactions, cancellation };
}

describe('an invoice cancelled where a query beside its transaction is refused', () => {
    clockFrom(FIRST_RUN);

    test('the premise: a store refuses a query beside the open transaction, and takes one on it', async () => {
        const { transactions, store, invoice } = await aCancellationHeldToItsTransaction();
        const invoices = transactions.held(store, 'invoices');
        const runner = transactions.runner();

        await assert.rejects(
            runner.run(() => invoices.findById(invoice.id)),
            /invoices\.findById ran beside the open transaction/,
        );
        const found = await runner.run((tx) => invoices.findById(invoice.id, tx));
        assert.equal(found?.id, invoice.id);
    });

    // @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
    test("is previewed with every read on the preview's transaction", async () => {
        const { transactions, cancellation, invoice } = await aCancellationHeldToItsTransaction();

        const preview = await cancellation.preview(invoice.id, REQUEST, CANCELLED_AT);

        assert.deepEqual(transactions.refused, []);
        assert.ok(preview.replacement, 'the premise: something is still owed, so it is replaced');
    });

    // @requirement SC-PRIC-143 — An issued invoice is never edited; its cancellation reduces no day below its cost
    test('is cancelled with every read and write on its transaction', async () => {
        const { transactions, cancellation, invoice } = await aCancellationHeldToItsTransaction();

        const cancelled = await cancellation.cancel(
            invoice.id,
            REQUEST,
            'operator:anna',
            CANCELLED_AT,
        );

        assert.deepEqual(transactions.refused, []);
        assert.equal(cancelled.cancellation.cancelledInvoiceId, invoice.id);
        assert.ok(cancelled.replacement, 'the premise: something is still owed, so it is replaced');
    });
});
