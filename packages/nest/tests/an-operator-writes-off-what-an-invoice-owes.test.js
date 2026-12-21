// What an invoice still owes, written off by the operator once its subscriber
// has no live tenant: an entry of its own with the day in the installation's
// zone, the amount and the reason, the invoice left as it was issued, a
// collection only planned withdrawn with it — and every case it is refused in,
// with its code and the values a screen names it by, nothing written then.
//
// Over an installation in memory whose invoices, attempts and payments are kept
// as the persistence contract holds both adapters to keep them, and a gateway
// whose answers each test writes. The races against PostgreSQL are the
// persistence's own.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { INVOICE_ERROR_CODES, INVOICE_WRITE_OFF_REASON_MAX_LENGTH, toCents } from '@saasicat/core';

import { InvoiceWriteOffService } from '../dist/billing/index.js';
import {
    COLLECTING_SETTINGS,
    FIRST_RUN,
    anInvoiceToCollect,
    clockAt,
    clockFrom,
    quietLog,
} from './helpers/invoice-collection.js';
import { succeeded } from './helpers/money-events.js';
import { MAIN_ACCOUNT, RollbackRunner } from './helpers/payments.js';

/** 10:00 in Berlin on 20 March, when the operator writes the invoice off. */
const WRITTEN_OFF_AT = new Date('2026-03-20T09:00:00.000Z');

const REASON = 'Insolvency proceedings opened, AG Köln, 12 IN 345/27.';

const OPERATOR = 'operator:anna';

/** The coded answer an operator reads, as its status, code and values. */
async function refusalOf(attempt) {
    try {
        await attempt;
    } catch (error) {
        const body = error.getResponse?.();
        return [error.getStatus?.(), body?.code, body?.params];
    }
    throw new Error('it was not refused');
}

/**
 * The write-off over `installation`: its invoices, the journal's turn of the
 * account, its subscribers, payments and attempts, and `deletions` as the
 * records of each tenant's deletion.
 */
function writeOffsOver(
    installation,
    { deletions = [], ledger = installation.ledger, invoices = installation.store } = {},
) {
    const service = new InvoiceWriteOffService(
        invoices,
        ledger,
        installation.subscribers,
        installation.payments,
        installation.collections,
        COLLECTING_SETTINGS,
        new RollbackRunner([installation.payments]),
        {
            findForSubscriber: async (subscriberId) =>
                structuredClone(deletions.filter((each) => each.subscriberId === subscriberId)),
        },
    );
    service.onModuleInit();
    return service;
}

/**
 * `t1`'s February invoice, its subscriber paying by `method` and live for no
 * tenant since its deletion closed on 10 March; `before` runs while the
 * tenant is still live.
 */
async function anInvoiceOfAFormerCustomer(method = 'card', before = async () => {}) {
    const installation = await anInvoiceToCollect(method);
    await before(installation);
    await installation.subscriberRepository.unlinkTenant(
        't1',
        new Date('2026-03-10T09:00:00.000Z'),
    );
    return installation;
}

/** What the installation holds of entries and attempts, to see that nothing was written. */
const heldBy = ({ payments, collections }) => [
    payments.writeOffs.length,
    collections.attempts.map((each) => each.status),
];

/** `total` less `paid`, in the currency's units, counted in cents. */
const less = (total, paid) => (toCents(total) - toCents(paid)) / 100;

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('the operator writes off what an invoice still owes', () => {
    clockFrom(FIRST_RUN);

    test('as an entry of its own with the day, the amount and the reason, the invoice as it was issued', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, payments, money, store } = installation;
        const issued = structuredClone(store.invoices.find((each) => each.id === invoice.id));

        const written = await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: `  ${REASON} `, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        const { id, ...entry } = written.entry;
        assert.equal(typeof id, 'string');
        assert.deepEqual(entry, {
            invoiceId: invoice.id,
            kind: 'WRITE_OFF',
            amount: invoice.totalGross,
            day: '2026-03-20',
            reason: REASON,
            occasion: null,
            joinId: null,
            settlementId: null,
            recordedBy: OPERATOR,
            recordedAt: WRITTEN_OFF_AT,
        });
        assert.deepEqual(await payments.listWriteOffs([invoice.id]), [written.entry]);
        assert.deepEqual(
            [written.invoice.number, written.withdrawnCollections],
            [invoice.number, 0],
        );
        assert.deepEqual(
            store.invoices.find((each) => each.id === invoice.id),
            issued,
            'the invoice was changed',
        );
        assert.equal(await money.owes(invoice.id), false);
        assert.deepEqual((await payments.listOpenInvoices({ limit: 10 })).invoices, []);
    });

    test('on the day the installation’s zone has begun, not the day of UTC', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice } = installation;
        // 00:30 in Berlin on 20 March, still the 19th in UTC.
        const justAfterMidnight = new Date('2026-03-19T23:30:00.000Z');

        const written = await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            justAfterMidnight,
        );

        assert.equal(written.entry.day, '2026-03-20');
    });

    test('partly paid, exactly what is still owed, the payment left standing', async () => {
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.gateway.answers.push(succeeded(at.invoice, 'pi_1', 20));
            await at.collect(FIRST_RUN);
        });
        const { invoice, payments } = installation;
        const owed = less(invoice.totalGross, 20);

        const written = await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: owed },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        assert.equal(written.entry.amount, owed);
        assert.equal(await payments.owedBy(invoice.id), owed, 'the payment was undone');
    });

    test('withdraws a collection of it only planned', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, collections, method } = installation;
        await collections.plan({
            invoiceId: invoice.id,
            after: 0,
            gatewayAccount: MAIN_ACCOUNT,
            paymentMethodId: method.id,
            paymentMethodType: 'card',
            customerRef: method.customerRef,
            paymentMethodRef: method.paymentMethodRef,
            invoiceNumber: invoice.number,
            amount: invoice.totalGross,
            currency: 'EUR',
            collectOn: '2026-03-25',
        });

        const written = await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        assert.equal(written.withdrawnCollections, 1);
        assert.deepEqual(
            collections.attempts.map((each) => each.status),
            ['WITHDRAWN'],
        );
    });

    test('of one subscriber leaves another subscriber’s invoice, live tenant and deletion alone', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, payments } = installation;
        const other = await installation.aPayingSubscriber('t2', 'card');
        const othersInvoice = await installation.anInvoiceMailed(
            other.subscriber.id,
            new Date('2026-03-01T05:15:00.000Z'),
        );
        const deletions = [{ subscriberId: other.subscriber.id, tenantId: 't2', closedAt: null }];

        await writeOffsOver(installation, { deletions }).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        assert.deepEqual(
            (await payments.listWriteOffs([invoice.id, othersInvoice.id])).map(
                (each) => each.invoiceId,
            ),
            [invoice.id],
        );
    });

    test('takes the turn of the subscriber’s account before the turn of the invoice’s chain, on one transaction', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, subscriber, store } = installation;
        const turns = [];
        const ledger = {
            holdAccount: async (subscriberId, tx) => turns.push(['account', subscriberId, tx]),
        };
        const invoices = {
            findById: (id, tx) => store.findById(id, tx),
            holdChain: async (id, tx) => {
                turns.push(['chain', id, tx]);
                return store.holdChain(id, tx);
            },
        };

        await writeOffsOver(installation, { ledger, invoices }).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        assert.deepEqual(
            turns.map(([what, id]) => [what, id]),
            [
                ['account', subscriber.id],
                ['chain', invoice.id],
            ],
        );
        assert.equal(turns[0][2], turns[1][2], 'the turns were taken on two transactions');
    });
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('a write-off whose invoice a join moved before its turn', () => {
    clockFrom(FIRST_RUN);

    /**
     * Moves the invoice to `subscriberIds` in turn, one each time the turn of
     * an account is taken, as a join that commits between the read and the
     * turn moves it; the turns taken are kept in order.
     */
    function movedAtEachTurn(installation, subscriberIds) {
        const moves = [...subscriberIds];
        const held = [];
        const ledger = {
            async holdAccount(subscriberId) {
                held.push(subscriberId);
                const to = moves.shift();
                if (to === undefined) return;
                const invoice = installation.store.invoices.find(
                    (each) => each.id === installation.invoice.id,
                );
                invoice.subscriberId = to;
            },
        };
        return { ledger, held };
    }

    test('takes the turn of the subscriber it was moved to, once, and is decided for that one', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, subscriber } = installation;
        const into = await installation.aPayingSubscriber('t2', 'card');
        const { ledger, held } = movedAtEachTurn(installation, [into.subscriber.id]);

        const refusal = await refusalOf(
            writeOffsOver(installation, { ledger }).writeOff(
                invoice.id,
                { reason: REASON, shownOwed: invoice.totalGross },
                OPERATOR,
                WRITTEN_OFF_AT,
            ),
        );

        assert.deepEqual(held, [subscriber.id, into.subscriber.id]);
        assert.deepEqual(refusal, [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
            { number: invoice.number },
        ]);
        assert.deepEqual(installation.payments.writeOffs, []);
    });

    test('moved to a subscriber whose tenant’s deletion is under way, is refused for that deletion', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice } = installation;
        const into = await installation.aPayingSubscriber('t2', 'card');
        const deletions = [{ subscriberId: into.subscriber.id, tenantId: 't2', closedAt: null }];
        const { ledger } = movedAtEachTurn(installation, [into.subscriber.id]);

        const refusal = await refusalOf(
            writeOffsOver(installation, { ledger, deletions }).writeOff(
                invoice.id,
                { reason: REASON, shownOwed: invoice.totalGross },
                OPERATOR,
                WRITTEN_OFF_AT,
            ),
        );

        assert.deepEqual(refusal, [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY,
            { number: invoice.number },
        ]);
    });

    test('moved to a subscriber with no live tenant either, is written off in that one’s turn', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, subscriber } = installation;
        const into = await installation.aPayingSubscriber('t2', 'card');
        await installation.subscriberRepository.unlinkTenant('t2', WRITTEN_OFF_AT);
        const { ledger, held } = movedAtEachTurn(installation, [into.subscriber.id]);

        const written = await writeOffsOver(installation, { ledger }).writeOff(
            invoice.id,
            { reason: REASON, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        assert.deepEqual(held, [subscriber.id, into.subscriber.id]);
        assert.equal(written.entry.amount, invoice.totalGross);
    });

    test('moved again before the second turn, is refused as an invoice of a live tenant, nothing written', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice } = installation;
        const into = await installation.aPayingSubscriber('t2', 'card');
        const again = await installation.aPayingSubscriber('t3', 'card');
        await installation.subscriberRepository.unlinkTenant('t2', WRITTEN_OFF_AT);
        await installation.subscriberRepository.unlinkTenant('t3', WRITTEN_OFF_AT);
        const { ledger, held } = movedAtEachTurn(installation, [
            into.subscriber.id,
            again.subscriber.id,
        ]);

        const refusal = await refusalOf(
            writeOffsOver(installation, { ledger }).writeOff(
                invoice.id,
                { reason: REASON, shownOwed: invoice.totalGross },
                OPERATOR,
                WRITTEN_OFF_AT,
            ),
        );

        assert.equal(held.length, 2, 'the turn was taken more than twice');
        assert.deepEqual(refusal, [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
            { number: invoice.number },
        ]);
        assert.deepEqual(installation.payments.writeOffs, []);
    });
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('a write-off refused', () => {
    clockFrom(FIRST_RUN);

    /** The write-off of `installation`'s invoice with `request`, refused, and what it left. */
    async function refused(installation, request, options) {
        const before = heldBy(installation);
        const refusal = await refusalOf(
            writeOffsOver(installation, options).writeOff(
                installation.invoice.id,
                { reason: REASON, shownOwed: installation.invoice.totalGross, ...request },
                OPERATOR,
                WRITTEN_OFF_AT,
            ),
        );
        assert.deepEqual(heldBy(installation), before, 'a refused write-off wrote something');
        return refusal;
    }

    test('for no such invoice, with 404', async () => {
        const installation = await anInvoiceOfAFormerCustomer();

        const refusal = await refusalOf(
            writeOffsOver(installation).writeOff(
                'invoice-unknown',
                { reason: REASON, shownOwed: 1 },
                OPERATOR,
                WRITTEN_OFF_AT,
            ),
        );

        assert.deepEqual(refusal, [
            404,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NOT_FOUND,
            { invoiceId: 'invoice-unknown' },
        ]);
    });

    test('while its subscriber has a live tenant', async () => {
        const installation = await anInvoiceToCollect();

        assert.deepEqual(await refused(installation, {}), [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
            { number: installation.invoice.number },
        ]);
    });

    for (const [state, deletion] of [
        ['begun', { halt: null }],
        ['held', { halt: { code: 'commercial-record-short' } }],
    ]) {
        test(`while the deletion of one of its subscriber’s tenants is ${state}`, async () => {
            const installation = await anInvoiceOfAFormerCustomer();
            const deletions = [
                {
                    subscriberId: installation.subscriber.id,
                    tenantId: 't1',
                    closedAt: null,
                    ...deletion,
                },
            ];

            assert.deepEqual(await refused(installation, {}, { deletions }), [
                409,
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY,
                { number: installation.invoice.number },
            ]);
        });
    }

    test('not for a deletion of its subscriber’s tenant that is complete', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const deletions = [
            {
                subscriberId: installation.subscriber.id,
                tenantId: 't1',
                closedAt: new Date('2026-03-10T09:00:00.000Z'),
                halt: null,
            },
        ];

        const written = await writeOffsOver(installation, { deletions }).writeOff(
            installation.invoice.id,
            { reason: REASON, shownOwed: installation.invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        assert.equal(written.entry.amount, installation.invoice.totalGross);
    });

    test('while a collection of it is on its way at the gateway', async () => {
        quietLog();
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.gateway.answers.push({ status: 'pending', paymentRef: 'pi_1' });
            await at.collect(FIRST_RUN);
        });
        assert.deepEqual(
            installation.collections.attempts.map((each) => each.status),
            ['PENDING'],
            'the premise',
        );

        assert.deepEqual(await refused(installation, {}), [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY,
            { number: installation.invoice.number },
        ]);
    });

    test('for a replacement while a collection of the invoice it replaced is on its way', async () => {
        quietLog();
        const installation = await anInvoiceOfAFormerCustomer('sepa_debit', async (at) => {
            at.gateway.answers.push({ status: 'pending', paymentRef: 'pi_debit' });
            await at.collect(clockAt(new Date('2026-02-15T05:00:00.000Z')));
            const { replacement } = await at.cancellation.cancel(
                at.invoice.id,
                { reason: 'The billing address was wrong.' },
                OPERATOR,
                new Date('2026-03-05T09:00:00.000Z'),
            );
            at.replacement = replacement;
        });
        const { replacement, payments, collections } = installation;
        const before = heldBy(installation);

        const refusal = await refusalOf(
            writeOffsOver(installation).writeOff(
                replacement.id,
                { reason: REASON, shownOwed: await payments.owedBy(replacement.id) },
                OPERATOR,
                WRITTEN_OFF_AT,
            ),
        );

        assert.deepEqual(refusal, [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY,
            { number: replacement.number },
        ]);
        assert.deepEqual(
            collections.attempts.map((each) => [each.invoiceId, each.status]),
            [[installation.invoice.id, 'PENDING']],
            'the premise: only the cancelled invoice is on its way',
        );
        assert.deepEqual(heldBy(installation), before);
    });

    test('where a payment came since the amount was shown, naming what it owes now', async () => {
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.gateway.answers.push(succeeded(at.invoice, 'pi_1', 20));
            await at.collect(FIRST_RUN);
        });
        const { invoice } = installation;

        assert.deepEqual(await refused(installation, { shownOwed: invoice.totalGross }), [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED,
            { number: invoice.number, owed: less(invoice.totalGross, 20) },
        ]);
    });

    for (const [shown, of] of [
        ['a cent more', (owed) => (toCents(owed) + 1) / 100],
        ['a cent less', (owed) => (toCents(owed) - 1) / 100],
        ['the amount as text', (owed) => String(owed)],
        ['nothing', () => undefined],
    ]) {
        test(`shown ${shown} than it owes`, async () => {
            const installation = await anInvoiceOfAFormerCustomer();
            const { invoice } = installation;

            assert.deepEqual(await refused(installation, { shownOwed: of(invoice.totalGross) }), [
                409,
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED,
                { number: invoice.number, owed: invoice.totalGross },
            ]);
        });
    }

    test('for an invoice paid in full', async () => {
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.gateway.answers.push(succeeded(at.invoice, 'pi_1'));
            await at.collect(FIRST_RUN);
        });

        assert.deepEqual(await refused(installation, {}), [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
            { number: installation.invoice.number },
        ]);
    });

    test('for an invoice cancelled, and for its cancellation invoice', async () => {
        const installation = await anInvoiceOfAFormerCustomer('card', async (at) => {
            at.cancelled = await at.cancellation.cancel(
                at.invoice.id,
                { reason: 'The billing address was wrong.' },
                OPERATOR,
                new Date('2026-03-05T09:00:00.000Z'),
            );
        });
        const { invoice, cancelled } = installation;

        for (const each of [invoice, cancelled.cancellationInvoice]) {
            const refusal = await refusalOf(
                writeOffsOver(installation).writeOff(
                    each.id,
                    { reason: REASON, shownOwed: each.totalGross },
                    OPERATOR,
                    WRITTEN_OFF_AT,
                ),
            );
            assert.deepEqual(refusal, [
                409,
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
                { number: each.number },
            ]);
        }
        assert.deepEqual(installation.payments.writeOffs, []);
    });

    test('for an invoice written off for all it owes, as the second of two operators finds it', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice, payments } = installation;
        const request = { reason: REASON, shownOwed: invoice.totalGross };
        await writeOffsOver(installation).writeOff(invoice.id, request, OPERATOR, WRITTEN_OFF_AT);

        const refusal = await refusalOf(
            writeOffsOver(installation).writeOff(
                invoice.id,
                request,
                'operator:ben',
                WRITTEN_OFF_AT,
            ),
        );

        assert.deepEqual(refusal, [
            409,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
            { number: invoice.number },
        ]);
        assert.equal(payments.writeOffs.length, 1);
    });
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
// @requirement SC-ADM-059 — A cancellation's reason and delivery address are judged by the platform alone
describe('the reason a write-off gives', () => {
    clockFrom(FIRST_RUN);

    for (const [what, reason] of [
        ['blank', '   '],
        ['missing', undefined],
        ['a number rather than text', 59],
        ['longer than the bound', 'x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH + 1)],
        ['of two lines', 'Insolvency proceedings opened.\nAG Köln.'],
    ]) {
        test(`is refused ${what}, with 422 and the bound`, async () => {
            const installation = await anInvoiceOfAFormerCustomer();
            const { invoice } = installation;

            const refusal = await refusalOf(
                writeOffsOver(installation).writeOff(
                    invoice.id,
                    { reason, shownOwed: invoice.totalGross },
                    OPERATOR,
                    WRITTEN_OFF_AT,
                ),
            );

            assert.deepEqual(refusal, [
                422,
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID,
                { number: invoice.number, max: INVOICE_WRITE_OFF_REASON_MAX_LENGTH },
            ]);
            assert.deepEqual(installation.payments.writeOffs, []);
        });
    }

    test('is kept as written at the bound', async () => {
        const installation = await anInvoiceOfAFormerCustomer();
        const { invoice } = installation;
        const reason = 'x'.repeat(INVOICE_WRITE_OFF_REASON_MAX_LENGTH);

        const written = await writeOffsOver(installation).writeOff(
            invoice.id,
            { reason, shownOwed: invoice.totalGross },
            OPERATOR,
            WRITTEN_OFF_AT,
        );

        assert.equal(written.entry.reason, reason);
    });
});
