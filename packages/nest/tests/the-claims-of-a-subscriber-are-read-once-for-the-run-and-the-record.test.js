// Whether a subscriber with no tenant left still keeps its contact data and
// payment methods is decided from what is left between it and the operator: a
// charge no invoice names yet, an invoice that still owes, a credit still to be
// paid out, a refund the gateway has not settled, a payment that can still be
// reversed. One service reads that, for
// the run that reduces a subscriber and for the record that shows why it has
// not been — read twice, the record would one day call a subscriber due that
// the run keeps. The run decides in the transaction that closes a reduction,
// so every read takes the transaction it is given.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { SubscriberClaimsReadingService } from '../dist/billing/index.js';
import {
    COLLECTING_SETTINGS,
    FIRST_RUN,
    ISSUED,
    aCollectingInstallation,
    after,
    clockAt,
    clockFrom,
} from './helpers/invoice-collection.js';
import { paidASecondTime, refundOfAll } from './helpers/subscriber-payments.js';
import { TransactionsHeldToTheirConnection } from './helpers/transactions-held-to-their-connection.js';

/** When the tenant of the subscriber was deleted and its link ended. */
const UNLINKED = new Date('2026-03-31T22:00:00.000Z');

/** The charge journal as the port the service reads: every charge of one subscriber. */
const ledgerOf = (journal) => ({
    listBySubscriber: async (subscriberId) =>
        structuredClone(journal.filter((charge) => charge.subscriberId === subscriberId)),
});

/**
 * An installation with one subscriber charged its February and no tenant left,
 * and the service over its stores. `holds` says whether the subscriber holds
 * something a reduction forgets; `without` leaves stores out, as a schema that
 * does not adopt them does.
 */
async function aFormerSubscriber({ holds = true, linked = false, without = [] } = {}) {
    const installation = aCollectingInstallation();
    const paying = await installation.aPayingSubscriber('t1', 'card');
    if (!linked) await installation.subscriberRepository.unlinkTenant('t1', UNLINKED);
    const kept = (name, port) => (without.includes(name) ? null : port);
    const service = new SubscriberClaimsReadingService(
        installation.subscriberRepository,
        { holdsSomethingToForget: async () => holds },
        kept('ledger', ledgerOf(installation.journal)),
        kept('invoices', installation.store),
        kept('payments', installation.payments),
        COLLECTING_SETTINGS,
    );
    const id = paying.subscriber.id;
    return {
        ...installation,
        ...paying,
        service,
        id,
        read: (now = FIRST_RUN) => service.read(id, now),
        /** The February invoice, issued and mailed. */
        invoiced: () => installation.anInvoiceMailed(id, ISSUED),
        /** The February invoice paid by the card, at the first run. */
        async paid() {
            const invoice = await installation.anInvoiceMailed(id, ISSUED);
            clockAt(FIRST_RUN);
            await installation.collect(FIRST_RUN);
            await installation.collect(clockAt(after(FIRST_RUN, { minutes: 15 })));
            const [payment] = await installation.payments.listPaymentsByInvoice(invoice.id);
            assert.ok(payment, 'the invoice was not paid');
            return { invoice, payment };
        },
        /**
         * The February invoice paid by the card, and paid a second time by
         * `pi_twice`: nothing is owed any more, so all of the second is a
         * credit.
         */
        async paidTwice() {
            const paid = await this.paid();
            const at = after(FIRST_RUN, { minutes: 45 });
            return { ...paid, twice: await paidASecondTime(installation, paid, at) };
        },
    };
}

const kindsOf = (reading) => reading.claims.map((claim) => claim.kind);

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('the verdict on a subscriber', () => {
    clockFrom(FIRST_RUN);

    test('is none where there is no such subscriber', async () => {
        const { service } = await aFormerSubscriber();

        assert.equal(await service.read('no-such-subscriber', FIRST_RUN), null);
    });

    test('is live while a tenant is linked, and its claims are read all the same', async () => {
        const { read } = await aFormerSubscriber({ linked: true });

        const reading = await read();

        assert.deepEqual(reading.verdict, { kind: 'live' });
        assert.deepEqual(kindsOf(reading), ['charge-to-invoice']);
    });

    test('is that it holds nothing to forget, whatever claim is left', async () => {
        const { read } = await aFormerSubscriber({ holds: false });

        const reading = await read();

        assert.deepEqual(reading.verdict, { kind: 'nothing-to-forget' });
        assert.deepEqual(kindsOf(reading), ['charge-to-invoice']);
    });

    test('is held with the claims that keep it, and due once none is left', async () => {
        const subscriber = await aFormerSubscriber();
        const { payment } = await subscriber.paid();

        const held = await subscriber.read(after(FIRST_RUN, { minutes: 30 }));
        assert.deepEqual(held.verdict, { kind: 'held', claims: held.claims });
        assert.deepEqual(held.claims, [
            { kind: 'payment-reversible', paymentId: payment.id, until: payment.reversibleUntil },
        ]);

        assert.deepEqual(await subscriber.read(payment.reversibleUntil), {
            verdict: { kind: 'due' },
            claims: [],
        });
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('what keeps a subscriber', () => {
    clockFrom(FIRST_RUN);

    test('is a charge no invoice names yet, of its own and of no other subscriber under the subscription', async () => {
        const subscriber = await aFormerSubscriber();
        const [own] = subscriber.journal;
        // Another subscriber charged under the same subscription.
        const other = await subscriber.aSubscriber('t2');
        subscriber.journal.push({
            ...structuredClone(own),
            id: 'charge-of-the-other',
            subscriberId: other.id,
            bookedAt: after(own.bookedAt, { minutes: 1 }),
        });

        const reading = await subscriber.read();

        assert.deepEqual(reading.claims, [
            {
                kind: 'charge-to-invoice',
                subscriptionId: own.subscriptionId,
                bookedAt: own.bookedAt,
            },
        ]);
        const others = await subscriber.service.read(other.id, FIRST_RUN);
        assert.deepEqual(
            others.claims.map((claim) => [claim.kind, claim.bookedAt]),
            [['charge-to-invoice', after(own.bookedAt, { minutes: 1 })]],
        );
    });

    test('is an invoice that still owes, with what it owes, and no longer its charges', async () => {
        const subscriber = await aFormerSubscriber();
        const invoice = await subscriber.invoiced();

        const reading = await subscriber.read();

        assert.deepEqual(reading.claims, [
            {
                kind: 'invoice-owed',
                invoiceId: invoice.id,
                number: invoice.number,
                owed: invoice.totalGross,
                currency: 'EUR',
            },
        ]);
    });

    test('is a payment to the last moment before its reversal period ends, and not at its end', async () => {
        const subscriber = await aFormerSubscriber();
        const { payment } = await subscriber.paid();
        const end = payment.reversibleUntil;

        assert.deepEqual(kindsOf(await subscriber.read(new Date(end.getTime() - 1))), [
            'payment-reversible',
        ]);
        assert.deepEqual(kindsOf(await subscriber.read(end)), []);
    });

    test('is a credit still to be paid out, beside the payment that left it', async () => {
        const subscriber = await aFormerSubscriber();
        const { invoice } = await subscriber.paidTwice();

        const reading = await subscriber.read(after(FIRST_RUN, { minutes: 50 }));

        assert.deepEqual(kindsOf(reading), [
            'credit-to-refund',
            'payment-reversible',
            'payment-reversible',
        ]);
        const [credit] = reading.claims;
        assert.deepEqual([credit.open, credit.currency], [invoice.totalGross, 'EUR']);
    });
});

// @requirement SC-PRIV-028 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('a refund of a credit', () => {
    clockFrom(FIRST_RUN);

    /**
     * A former subscriber that paid twice, with all of its credit refunded at
     * the gateway, reported as `status`, and a moment after the reversal
     * period of either payment has ended. The refund pays back the second
     * payment, which left the credit, unless `ofTheFirst` says otherwise.
     */
    async function refunded(status, { ofTheFirst = false } = {}) {
        const subscriber = await aFormerSubscriber();
        const { invoice, payment, twice } = await subscriber.paidTwice();
        const paidBack = ofTheFirst ? payment : twice;
        const at = after(FIRST_RUN, { hours: 1 });
        const recorded = await subscriber.payments.recordRefund(
            refundOfAll(paidBack, 'PENDING', at),
        );
        if (status !== 'PENDING') {
            await subscriber.payments.recordRefund(
                refundOfAll(paidBack, status, after(at, { days: 3 })),
            );
        }
        const ended = new Date(
            Math.max(payment.reversibleUntil.getTime(), twice.reversibleUntil.getTime()),
        );
        return { ...subscriber, invoice, refund: recorded.refund, ended };
    }

    test('not yet settled at the gateway keeps the subscriber after every payment’s period, by its amount', async () => {
        const { read, invoice, refund, ended } = await refunded('PENDING');

        const reading = await read(ended);

        const claims = [
            {
                kind: 'refund-pending',
                refundId: refund.id,
                amount: invoice.totalGross,
                currency: 'EUR',
            },
        ];
        assert.deepEqual(reading, { verdict: { kind: 'held', claims }, claims });
    });

    test('of the first payment keeps it just as one of the payment that left the credit', async () => {
        const { read, refund, ended } = await refunded('PENDING', { ofTheFirst: true });

        const reading = await read(ended);

        assert.deepEqual(
            reading.claims.map((claim) => [claim.kind, claim.refundId]),
            [['refund-pending', refund.id]],
        );
    });

    test('that succeeded keeps nothing', async () => {
        const { read, ended } = await refunded('SUCCEEDED');

        assert.deepEqual(await read(ended), { verdict: { kind: 'due' }, claims: [] });
    });

    for (const [status, what] of [
        ['FAILED', 'failed'],
        ['CANCELED', 'was canceled'],
    ]) {
        test(`that ${what} keeps the subscriber by the credit it opened again, and by nothing else`, async () => {
            const { read, invoice, ended } = await refunded(status);

            const reading = await read(ended);

            assert.deepEqual(kindsOf(reading), ['credit-to-refund']);
            assert.equal(reading.claims[0].open, invoice.totalGross);
        });
    }
});

describe('a schema that does not adopt a store', () => {
    clockFrom(FIRST_RUN);

    for (const [what, without, kinds] of [
        ['the invoices', ['invoices'], []],
        ['the charge journal', ['ledger'], []],
        ['the payments', ['payments'], ['charge-to-invoice']],
    ]) {
        test(`keeps no claim that ${what} would hold`, async () => {
            const { read } = await aFormerSubscriber({ without });

            assert.deepEqual(kindsOf(await read()), kinds);
        });
    }

    test('leaves the verdict to what the subscriber holds', async () => {
        const all = ['ledger', 'invoices', 'payments'];

        assert.deepEqual((await (await aFormerSubscriber({ without: all })).read()).verdict, {
            kind: 'due',
        });
        assert.deepEqual(
            (await (await aFormerSubscriber({ without: all, holds: false })).read()).verdict,
            { kind: 'nothing-to-forget' },
        );
    });
});

describe('every read', () => {
    clockFrom(FIRST_RUN);

    /** The service over stores that refuse a query made beside an open transaction. */
    async function overHeldStores() {
        const subscriber = await aFormerSubscriber();
        await subscriber.paid();
        const held = new TransactionsHeldToTheirConnection();
        const service = new SubscriberClaimsReadingService(
            held.held(subscriber.subscriberRepository, 'subscribers'),
            held.held({ holdsSomethingToForget: async () => true }, 'shrinks'),
            held.held(ledgerOf(subscriber.journal), 'ledger'),
            held.held(subscriber.store, 'invoices'),
            held.held(subscriber.payments, 'payments'),
            COLLECTING_SETTINGS,
        );
        return { ...subscriber, held, service };
    }

    test('runs on the transaction it is given', async () => {
        const { held, service, id } = await overHeldStores();

        const reading = await held.runner().run((tx) => service.read(id, FIRST_RUN, tx));

        assert.deepEqual(held.refused, []);
        assert.deepEqual(kindsOf(reading), ['payment-reversible']);
    });

    test('given none inside an open transaction is refused by the stores, the first already', async () => {
        const { held, service, id } = await overHeldStores();

        await assert.rejects(
            held.runner().run(() => service.read(id, FIRST_RUN)),
            /subscribers\.findById ran beside the open transaction/,
        );
    });
});
