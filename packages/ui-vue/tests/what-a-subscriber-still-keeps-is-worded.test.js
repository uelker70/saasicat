// What a subscriber still keeps once its tenants are gone, in the catalogue's
// words: the state for its pill, one sentence for what the state says, every
// claim by what the subscriber's documents name, and every reduction by what
// it forgot. The platform decides the state (`subscriberShrinkStatusOf` in
// core); these only word it, with the page's own way of writing a day, a
// moment, a number and an amount.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    SA_MESSAGES,
    SUBSCRIBER_SHRINK_STATE_TONE,
    subscriberShrinkRecordRows,
    subscriberShrinkWording,
} from '../dist/index.js';

const EN = SA_MESSAGES.en.subscribers.record.personalData;
const DE = SA_MESSAGES.de.subscribers.record.personalData;
const LABELS_EN = SA_MESSAGES.en.subscribers.subscriber;
const LABELS_DE = SA_MESSAGES.de.subscribers.subscriber;
const WRITE = {
    day: (day) => `[${day}]`,
    moment: (iso) => `<${iso}>`,
    count: (value) => `#${value}`,
    money: (amount, currency) => `${amount} ${currency}`,
};

const BEGUN = '2027-05-04T02:15:00.000Z';
const CLOSED = '2027-05-04T02:17:00.000Z';

const FORGOTTEN = {
    contact: ['addressLine1', 'postalCode', 'city', 'invoiceEmail'],
    paymentMethods: 2,
    paymentMethodSetups: 1,
    notices: 3,
    gatewayCustomers: [
        { gatewayAccount: 'stripe-main', count: 1 },
        { gatewayAccount: 'stripe-old', count: 0 },
    ],
};

const NOTHING_FORGOTTEN = {
    contact: [],
    paymentMethods: 0,
    paymentMethodSetups: 0,
    notices: 0,
    gatewayCustomers: [],
};

const wordingOf = (status, messages = EN, labels = LABELS_EN) =>
    subscriberShrinkWording(status, messages, labels, WRITE);

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('where a subscriber’s reduction stands, in words', () => {
    test('says nothing of a subscriber with a live tenant', () => {
        assert.equal(wordingOf({ kind: 'live' }), null);
    });

    test('says in one sentence that nothing is kept, and that everything is due', () => {
        assert.deepEqual(wordingOf({ kind: 'nothing-held' }), {
            label: 'Nothing kept',
            lines: [EN.nothingHeld],
            items: [],
        });
        assert.deepEqual(wordingOf({ kind: 'due' }), {
            label: 'Due',
            lines: [EN.due],
            items: [],
        });
    });

    test('names every claim that keeps the data: the invoice and its amount, the day, never an identifier', () => {
        const wording = wordingOf({
            kind: 'held',
            claims: [
                { kind: 'invoice-owed', number: 'RE-2026-0012', owed: 119, currency: 'EUR' },
                { kind: 'payment-reversible', lastDay: '2027-05-03' },
                { kind: 'charge-to-invoice', bookedOn: '2026-12-01' },
                { kind: 'invoice-to-refund', number: 'RE-2026-0013' },
                { kind: 'credit-to-refund', open: 20, currency: 'CHF' },
                { kind: 'refund-pending', amount: 40, currency: 'EUR' },
            ],
        });

        assert.equal(wording.label, 'Kept');
        assert.deepEqual(wording.lines, [EN.held]);
        assert.deepEqual(wording.items, [
            'Invoice RE-2026-0012 still owes 119 EUR.',
            'A payment can still be reversed; the last day of its period is [2027-05-03].',
            'Charges of [2026-12-01] are on no invoice yet.',
            'Invoice RE-2026-0013 is still to be refunded.',
            'A credit of 20 CHF is still to be paid out.',
            'A refund of 40 EUR is not yet completed at the payment gateway.',
        ]);
    });

    test('says what holds a reduction, each reason in its own sentence', () => {
        const halts = [
            'installation-unmarked',
            'installation-differs',
            'gateway-account-unconfigured',
        ];

        const lines = halts.map((halt) => wordingOf({ kind: 'halted', halt }));

        assert.deepEqual(
            lines.map((wording) => [wording.label, wording.lines]),
            halts.map((halt) => ['Held', [EN.halt[halt]]]),
        );
        assert.equal(new Set(lines.map((wording) => wording.lines[0])).size, 3);
    });

    test('says since when one is under way, and only then what is left and what failed', () => {
        const running = (rest) =>
            wordingOf({
                kind: 'running',
                startedAt: BEGUN,
                customersLeft: 0,
                lastFailure: null,
                ...rest,
            });

        assert.deepEqual(running({}).lines, [`Forgetting began on <${BEGUN}>.`]);
        assert.deepEqual(
            running({ customersLeft: 2, lastFailure: { code: 'timeout', at: CLOSED } }).lines,
            [
                `Forgetting began on <${BEGUN}>.`,
                'Customers at a gateway not yet confirmed deleted: #2.',
                `Last failure on <${CLOSED}>: timeout. The next run tries again.`,
            ],
        );
    });

    test('says when a subscriber was reduced and what it lost, leaving out what it lost none of', () => {
        const wording = wordingOf({ kind: 'shrunk', closedAt: CLOSED, forgotten: FORGOTTEN });

        assert.equal(wording.label, 'Forgotten');
        assert.deepEqual(wording.lines, [`Forgotten on <${CLOSED}>.`]);
        assert.deepEqual(wording.items, [
            'Contact fields: Street and number, Postal code, City, Invoice email',
            'Payment methods: #2',
            'Setups of a payment method that were begun: #1',
            'Recipients of notices: #3',
            'Customers at the payment account stripe-main: #1',
        ]);
    });

    test('words each state in German as well, with the field names of the master data', () => {
        const wording = wordingOf(
            { kind: 'shrunk', closedAt: CLOSED, forgotten: FORGOTTEN },
            DE,
            LABELS_DE,
        );

        assert.equal(wording.label, 'Vergessen');
        assert.equal(
            wording.items[0],
            'Kontaktfelder: Straße und Hausnummer, PLZ, Ort, Rechnungs-E-Mail',
        );
        assert.equal(
            wordingOf(
                {
                    kind: 'held',
                    claims: [{ kind: 'invoice-owed', number: 'RE-1', owed: 5, currency: 'EUR' }],
                },
                DE,
                LABELS_DE,
            ).items[0],
            'Rechnung RE-1 ist mit 5 EUR offen.',
        );
        assert.equal(
            wordingOf(
                { kind: 'held', claims: [{ kind: 'refund-pending', amount: 40, currency: 'EUR' }] },
                DE,
                LABELS_DE,
            ).items[0],
            'Eine Erstattung von 40 EUR ist beim Zahlungsanbieter noch nicht abgeschlossen.',
        );
    });

    test('has a tone for every state it words', () => {
        assert.deepEqual(
            Object.keys(SUBSCRIBER_SHRINK_STATE_TONE).sort(),
            Object.keys(EN.state).sort(),
        );
    });
});

// @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
describe('the reductions of a subscriber, in words', () => {
    const record = (overrides = {}) => ({
        startedAt: BEGUN,
        closedAt: CLOSED,
        outcome: 'shrunk',
        abandonedBecause: null,
        forgotten: FORGOTTEN,
        attempts: 0,
        lastFailure: null,
        ...overrides,
    });
    const rowsOf = (records) => subscriberShrinkRecordRows(records, EN, LABELS_EN, WRITE);

    test('are none where none was begun', () => {
        assert.deepEqual(rowsOf([]), []);
    });

    test('say of one that closed when it began and closed, and what it forgot', () => {
        const [row] = rowsOf([record()]);

        assert.equal(row.line, `Begun on <${BEGUN}>, closed on <${CLOSED}>. Forgotten:`);
        assert.equal(row.forgot.length, 5);
    });

    test('say of one under way only that it began', () => {
        assert.deepEqual(rowsOf([record({ closedAt: null, outcome: null, forgotten: null })]), [
            { line: `Begun on <${BEGUN}>, not closed yet.`, forgot: [] },
        ]);
    });

    test('say why one was abandoned, and that it forgot nothing where it forgot nothing', () => {
        const rows = rowsOf([
            record({
                outcome: 'abandoned',
                abandonedBecause: 'tenant-linked',
                forgotten: NOTHING_FORGOTTEN,
            }),
            record({ outcome: 'abandoned', abandonedBecause: 'claim-arose' }),
        ]);

        assert.deepEqual(rows[0], {
            line: `Begun on <${BEGUN}>, abandoned on <${CLOSED}>: a tenant was linked again. Forgotten until then:`,
            forgot: ['Nothing.'],
        });
        assert.match(rows[1].line, /something is open again/);
        assert.equal(rows[1].forgot.length, 5);
    });

    test('keep the order they are given in', () => {
        const rows = rowsOf([record({ closedAt: null, outcome: null, forgotten: null }), record()]);

        assert.deepEqual(
            rows.map((row) => row.forgot.length),
            [0, 5],
        );
    });
});
