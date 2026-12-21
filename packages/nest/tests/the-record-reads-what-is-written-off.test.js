// What the subscriber's record, the rule that keeps a subscriber's data and
// the tenant's list read of an invoice once part of it is written off: the
// record what is still pursued, beside each entry, and the amount a write-off
// is confirmed against; the rule no claim for what is written off; the tenant
// nothing to pay for it.
//
// Over an installation in memory whose invoices, attempts and payments are kept
// as the persistence contract holds both adapters to keep them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { toCents } from '@saasicat/core';

import {
    SubscriberClaimsReadingService,
    SubscriberReconciliationService,
    TenantInvoiceService,
} from '../dist/billing/index.js';
import {
    COLLECTING_SETTINGS,
    FIRST_RUN,
    clockFrom,
    quietLog,
} from './helpers/invoice-collection.js';
import {
    OPERATOR,
    REASON,
    WRITTEN_OFF_AT,
    anInvoiceOfAFormerCustomer,
    writeOffsOver,
} from './helpers/invoice-write-offs.js';
import { reversalReported, succeeded } from './helpers/money-events.js';
import { MAIN_ACCOUNT, signedCallback } from './helpers/payments.js';

/** The next day, when what a reversal opened again is written off. */
const A_DAY_LATER = new Date('2026-03-21T09:00:00.000Z');

/** `total` less `paid`, in the currency's units, counted in cents. */
const less = (total, paid) => (toCents(total) - toCents(paid)) / 100;

/** `invoice` as the subscriber's record lists it. */
async function inTheRecord({ payments, store, subscriberRepository }, invoice) {
    const record = new SubscriberReconciliationService(
        payments,
        store,
        subscriberRepository,
        COLLECTING_SETTINGS,
    );
    const { invoices } = await record.paymentsOf(invoice.subscriberId);
    return invoices.find((each) => each.id === invoice.id);
}

/**
 * `t1`'s February invoice, 20 of it paid by card while `t1` was live and the
 * rest written off once it was not.
 */
async function partlyPaidAndWrittenOff() {
    const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
        at.gateway.answers.push(succeeded(at.invoice, 'pi_1', 20));
        await at.collect(FIRST_RUN);
    });
    const { invoice } = installation;
    await writeOffsOver(installation).writeOff(
        invoice.id,
        { reason: REASON, shownOwed: less(invoice.totalGross, 20) },
        OPERATOR,
        WRITTEN_OFF_AT,
    );
    return installation;
}

/** The 20 paid by card taken back by the bank, as the gateway reports it. */
async function theTwentyReversed(installation) {
    quietLog();
    const [paid] = installation.collections.attempts;
    await installation.callbacks.handle(
        MAIN_ACCOUNT,
        signedCallback(
            reversalReported('evt_r1', paid.attemptKey, {
                reversalRef: 'du_1',
                paymentRef: 'pi_1',
                withdrawnCents: 2000,
            }),
        ),
    );
}

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
// @requirement SC-ADM-067 — An invoice in the record names its replacement and says where its payment stands
describe('the subscriber’s record of an invoice written off', () => {
    clockFrom(FIRST_RUN);

    test('lists the entry beside it, with its day, amount and reason, and owes nothing', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice } = installation;
        const written = await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        const listed = await inTheRecord(installation, invoice);

        assert.deepEqual(
            [listed.owed, listed.payment, listed.writeOffs],
            [
                0,
                { kind: 'written-off', on: '2026-03-20', amount: invoice.totalGross },
                [
                    {
                        id: written.entry.id,
                        kind: 'WRITE_OFF',
                        amount: invoice.totalGross,
                        day: '2026-03-20',
                        reason: REASON,
                        occasion: null,
                    },
                ],
            ],
        );
    });

    test('lists no entry beside an invoice nothing of which was written off', async () => {
        const installation = await anInvoiceOfAFormerCustomer();

        const listed = await inTheRecord(installation, installation.invoice);

        assert.deepEqual([listed.owed, listed.writeOffs], [installation.invoice.totalGross, []]);
    });

    test('shows what a reversal opened again, and a write-off of it is confirmed against that amount', async () => {
        const installation = await partlyPaidAndWrittenOff();
        const { invoice } = installation;
        await theTwentyReversed(installation);
        const shown = await inTheRecord(installation, invoice);

        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: 'The administrator took the payment back.', shownOwed: shown.owed },
            OPERATOR,
            A_DAY_LATER,
        );
        const listed = await inTheRecord(installation, invoice);

        assert.equal(shown.owed, 20);
        assert.deepEqual(
            [listed.owed, listed.payment, listed.writeOffs.map(({ amount, day }) => [amount, day])],
            [
                0,
                { kind: 'written-off', on: '2026-03-21', amount: invoice.totalGross },
                [
                    [less(invoice.totalGross, 20), '2026-03-20'],
                    [20, '2026-03-21'],
                ],
            ],
        );
    });
});

// @requirement SC-ADM-066 — An operator lists what subscribers still owe and are still owed, across every tenant
describe('what an invoice partly written off still owes', () => {
    clockFrom(FIRST_RUN);

    test('is read in the open items as the subscriber’s record reads it', async () => {
        const installation = await partlyPaidAndWrittenOff();
        const { invoice, payments } = installation;
        await theTwentyReversed(installation);

        const listed = await inTheRecord(installation, invoice);
        const { invoices: open } = await payments.listOpenInvoices({ limit: 10 });

        assert.deepEqual(
            [listed.owed, listed.payment.owed, open.map((each) => [each.invoiceId, each.owed])],
            [20, 20, [[invoice.id, 20]]],
        );
    });
});

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('the claims of a former customer whose invoice is written off', () => {
    clockFrom(FIRST_RUN);

    /** What is left between the subscriber of `installation` and the operator at the write-off. */
    async function claimsOf(installation) {
        const reading = new SubscriberClaimsReadingService(
            installation.subscriberRepository,
            { holdsSomethingToForget: async () => true },
            null,
            installation.store,
            installation.payments,
            COLLECTING_SETTINGS,
        );
        const read = await reading.read(installation.invoice.subscriberId, WRITTEN_OFF_AT);
        return read.claims.filter((claim) => claim.kind === 'invoice-owed');
    }

    test('hold the subscriber no longer for what is written off', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice } = installation;
        const before = await claimsOf(installation);
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        assert.deepEqual(
            [before.map((claim) => claim.owed), await claimsOf(installation)],
            [[invoice.totalGross], []],
        );
    });

    test('hold it for what a reversal opened again after the write-off', async () => {
        const installation = await partlyPaidAndWrittenOff();
        await theTwentyReversed(installation);

        assert.deepEqual(
            (await claimsOf(installation)).map((claim) => claim.owed),
            [20],
        );
    });
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
// @requirement SC-ADM-067 — An invoice in the record names its replacement and says where its payment stands
describe('the tenant’s list of an invoice written off', () => {
    clockFrom(FIRST_RUN);

    test('says nothing is to pay for it, names neither amount nor day nor the write-off, and counts it among nothing owed', async () => {
        const installation = await anInvoiceOfAFormerCustomer('card');
        const { invoice, payments, store } = installation;
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );
        // Its tenant reads it as a join that keeps it written off leaves it:
        // the subscriber reached through a live tenant again (`SC-ADM-065`).
        const tenants = new TenantInvoiceService(
            { findByTenantId: async () => ({ id: invoice.subscriberId }) },
            store,
            null,
            payments,
            null,
            null,
            COLLECTING_SETTINGS,
        );

        const { invoices } = await tenants.page('t1');
        const { balances } = await tenants.accountOf('t1');

        const read = invoices.find((each) => each.id === invoice.id);
        assert.deepEqual([read.payment, balances], [{ kind: 'nothing-to-pay' }, []]);
        // The invoice's own figures stay, its total among them; what the
        // operator wrote off, on which day and why is not the tenant's to read.
        const answered = JSON.stringify(read);
        for (const kept of ['2026-03-20', REASON, 'written', 'WRITE_OFF']) {
            assert.ok(!answered.includes(kept), `the tenant reads ${kept}: ${answered}`);
        }
    });
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('money given back after a write-off, beyond what is still pursued', () => {
    clockFrom(FIRST_RUN);

    /**
     * The 20 paid by card reversed, written off in turn, and given back by the
     * bank afterwards: the invoice owes less after its settlements than stood
     * written off of it, by 20, which the giving back took back.
     */
    async function givenBackAfterAWriteOff() {
        const installation = await partlyPaidAndWrittenOff();
        await theTwentyReversed(installation);
        await writeOffsOver(installation).writeOff(
            installation.invoice.id,
            { reason: 'The administrator took the payment back.', shownOwed: 20 },
            OPERATOR,
            A_DAY_LATER,
        );
        const [paid] = installation.collections.attempts;
        await installation.callbacks.handle(
            MAIN_ACCOUNT,
            signedCallback(
                reversalReported('evt_r2', paid.attemptKey, {
                    reversalRef: 'du_1',
                    paymentRef: 'pi_1',
                    withdrawnCents: 2000,
                    reinstatedCents: 2000,
                }),
            ),
        );
        return installation;
    }

    test('is read by the record as written off for what it did not bring, owing nothing, and offers nothing to write off', async () => {
        const installation = await givenBackAfterAWriteOff();
        const { invoice } = installation;

        const listed = await inTheRecord(installation, invoice);

        assert.deepEqual(
            [listed.owed, listed.payment],
            [
                0,
                {
                    kind: 'written-off',
                    on: '2026-03-21',
                    amount: less(invoice.totalGross, 20),
                },
            ],
        );
        await assert.rejects(
            () =>
                writeOffsOver(installation).writeOff(
                    invoice.id,
                    { reason: REASON, shownOwed: listed.owed },
                    OPERATOR,
                    A_DAY_LATER,
                ),
            (error) => error.getResponse().code === 'SUBSCRIPTION_INVOICE_OWES_NOTHING',
        );
    });

    test('holds no claim on the subscriber, and the tenant reads it as nothing owed', async () => {
        const installation = await givenBackAfterAWriteOff();
        const { invoice, payments, store } = installation;
        const reading = new SubscriberClaimsReadingService(
            installation.subscriberRepository,
            { holdsSomethingToForget: async () => true },
            null,
            store,
            payments,
            COLLECTING_SETTINGS,
        );
        const tenants = new TenantInvoiceService(
            { findByTenantId: async () => ({ id: invoice.subscriberId }) },
            store,
            null,
            payments,
            null,
            null,
            COLLECTING_SETTINGS,
        );

        const read = await reading.read(invoice.subscriberId, A_DAY_LATER);
        const { balances } = await tenants.accountOf('t1');

        assert.deepEqual(
            [read.claims.filter((claim) => claim.kind === 'invoice-owed'), balances],
            [[], []],
        );
    });
});
