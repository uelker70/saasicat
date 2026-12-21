// A cancellation of an invoice of which something stands written off is
// refused, its preview too, naming what is written off and the day; and a
// cancellation whose invoice a join moved to another subscriber between the
// read and the turn of its account takes that subscriber's turn instead, once.
//
// Over an installation in memory whose invoices, attempts and payments are kept
// as the persistence contract holds both adapters to keep them.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { INVOICE_ERROR_CODES, toCents } from '@saasicat/core';

import { FIRST_RUN, clockFrom, quietLog } from './helpers/invoice-collection.js';
import {
    OPERATOR,
    REASON,
    WRITTEN_OFF_AT,
    anInvoiceOfAFormerCustomer,
    writeOffsOver,
} from './helpers/invoice-write-offs.js';
import { reversalReported, succeeded } from './helpers/money-events.js';
import { MAIN_ACCOUNT, signedCallback } from './helpers/payments.js';

/** 10:00 in Berlin on 25 March, when the operator cancels the invoice. */
const CANCELLED_AT = new Date('2026-03-25T09:00:00.000Z');

const REQUEST = { reason: 'The billing address was wrong.' };

/** The coded answer an operator reads, as its status, code, values and the days among them. */
async function refusalOf(attempt) {
    try {
        await attempt;
    } catch (error) {
        const body = error.getResponse?.();
        return [error.getStatus?.(), body?.code, body?.params, body?.dayParams, body?.moneyParams];
    }
    throw new Error('it was not refused');
}

/** What the installation holds of invoices and cancellations, to see that nothing was written. */
const heldBy = ({ store }) => [store.invoices.length, store.cancellations.length];

/** `total` less `paid`, in the currency's units, counted in cents. */
const less = (total, paid) => (toCents(total) - toCents(paid)) / 100;

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('an invoice of which something stands written off', () => {
    clockFrom(FIRST_RUN);

    test('is not cancelled, nor previewed, naming the amount and the day; nothing is written', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, cancellation } = installation;
        installation.mailed(invoice.id, FIRST_RUN);
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );
        const before = heldBy(installation);
        const refused = [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF,
            {
                number: invoice.number,
                amount: invoice.totalGross,
                currency: 'EUR',
                day: '2026-03-20',
            },
            ['day'],
            ['amount'],
        ];

        assert.deepEqual(
            await refusalOf(cancellation.preview(invoice.id, REQUEST, CANCELLED_AT)),
            refused,
        );
        assert.deepEqual(
            await refusalOf(cancellation.cancel(invoice.id, REQUEST, OPERATOR, CANCELLED_AT)),
            refused,
        );
        assert.deepEqual(heldBy(installation), before);
    });

    // @requirement SC-UI-033 — Every amount a refusal names is written in its currency, as the page writes money
    test('names the amount written off to the cent, with its currency, in the server’s sentence', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, cancellation } = installation;
        installation.mailed(invoice.id, FIRST_RUN);
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        await assert.rejects(
            cancellation.cancel(invoice.id, REQUEST, OPERATOR, CANCELLED_AT),
            (error) => {
                assert.equal(
                    error.getResponse().message,
                    `Of invoice ${invoice.number}, ${invoice.totalGross.toFixed(2)} EUR is written off (2026-03-20). An invoice written off is not cancelled.`,
                );
                return true;
            },
        );
    });

    test('is not cancelled while what a reversal opened again is owed beside it', async () => {
        quietLog();
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.gateway.answers.push(succeeded(at.invoice, 'pi_1', 20));
            await at.collect(FIRST_RUN);
        });
        const { invoice, cancellation, collections } = installation;
        installation.mailed(invoice.id, FIRST_RUN);
        const rest = less(invoice.totalGross, 20);
        await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: rest },
            OPERATOR,
            WRITTEN_OFF_AT,
        );
        await installation.callbacks.handle(
            MAIN_ACCOUNT,
            signedCallback(
                reversalReported('evt_r1', collections.attempts[0].attemptKey, {
                    reversalRef: 'du_1',
                    paymentRef: 'pi_1',
                    withdrawnCents: 2000,
                }),
            ),
        );

        assert.deepEqual(
            await refusalOf(cancellation.cancel(invoice.id, REQUEST, OPERATOR, CANCELLED_AT)),
            [
                409,
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF,
                { number: invoice.number, amount: rest, currency: 'EUR', day: '2026-03-20' },
                ['day'],
                ['amount'],
            ],
        );
    });
});

// @requirement SC-PRIC-036 — What an invoice owes and how it is paid changes one step at a time
describe('a cancellation whose invoice a join moved before its turn', () => {
    clockFrom(FIRST_RUN);

    /**
     * The cancellation over `installation`'s journal, with the invoice moved
     * to `subscriberIds` in turn, one each time the turn of an account is
     * taken, as a join that commits between the read and the turn moves it;
     * the turns taken are kept in order.
     */
    function movedAtEachTurn(installation, subscriberIds) {
        const moves = [...subscriberIds];
        const held = [];
        const cancellation = installation.cancellationOver({
            ...installation.ledger,
            async holdAccount(subscriberId) {
                held.push(subscriberId);
                const to = moves.shift();
                if (to === undefined) return;
                const invoice = installation.store.invoices.find(
                    (each) => each.id === installation.invoice.id,
                );
                invoice.subscriberId = to;
            },
        });
        cancellation.onModuleInit();
        return { cancellation, held };
    }

    /** `t1`'s February invoice, mailed, and `t2`'s subscriber a join may move it to. */
    async function anInvoiceAndAnotherSubscriber() {
        const installation = await anInvoiceOfAFormerCustomer();
        installation.mailed(installation.invoice.id, FIRST_RUN);
        const into = await installation.aPayingSubscriber('t2', 'card');
        return { ...installation, into: into.subscriber };
    }

    test('takes the turn of the subscriber it was moved to, once, and cancels it there', async () => {
        const installation = await anInvoiceAndAnotherSubscriber();
        const { invoice, subscriber, into } = installation;
        const { cancellation, held } = movedAtEachTurn(installation, [into.id]);

        const cancelled = await cancellation.cancel(invoice.id, REQUEST, OPERATOR, CANCELLED_AT);

        assert.deepEqual(held, [subscriber.id, into.id]);
        assert.deepEqual(
            [cancelled.cancellationInvoice.subscriberId, cancelled.replacement?.subscriberId],
            [into.id, into.id],
        );
    });

    test('previews it in the turn of the subscriber it was moved to', async () => {
        const installation = await anInvoiceAndAnotherSubscriber();
        const { invoice, subscriber, into } = installation;
        const { cancellation, held } = movedAtEachTurn(installation, [into.id]);

        const preview = await cancellation.preview(invoice.id, REQUEST, CANCELLED_AT);

        assert.deepEqual(held, [subscriber.id, into.id]);
        assert.equal(typeof preview.digest, 'string');
    });

    test('moved again before the second turn, is refused, and nothing is written', async () => {
        const installation = await anInvoiceAndAnotherSubscriber();
        const { invoice, into } = installation;
        const again = await installation.aPayingSubscriber('t3', 'card');
        const { cancellation, held } = movedAtEachTurn(installation, [
            into.id,
            again.subscriber.id,
        ]);
        const before = heldBy(installation);

        const refusal = await refusalOf(
            cancellation.cancel(invoice.id, REQUEST, OPERATOR, CANCELLED_AT),
        );

        assert.equal(held.length, 2, 'the turn was taken more than twice');
        assert.deepEqual(refusal, [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED,
            { number: invoice.number },
            undefined,
            undefined,
        ]);
        assert.deepEqual(heldBy(installation), before);
    });
});
