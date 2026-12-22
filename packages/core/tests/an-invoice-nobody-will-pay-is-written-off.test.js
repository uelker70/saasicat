// What of an invoice is written off and what is still pursued: the standing the
// operator's record and the tenant's list read, whether the operator may write
// off what an invoice owes now, and an entry as a store reads it back. The
// invoice is R-1 over 59.00, due on 2026-12-01; every day is Berlin's.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    INVOICE_ERROR_CODES,
    invoiceStandingsOf,
    invoiceWriteOffColumns,
    invoiceWriteOffRefusal,
    stillPursuedOf,
    subscriberClaimsOf,
    tenantAccountOf,
    toInvoiceWriteOffRecord,
    writtenOffOf,
} from '../dist/index.js';

const CLOCK = { today: '2026-12-22', timeZone: 'Europe/Berlin' };

function invoice(id, totalGross = 59) {
    return {
        id,
        number: `R-${id}`,
        totalGross,
        dueDate: '2026-12-01',
        correction: null,
        currency: 'EUR',
    };
}

function settlement(kind, amount, at, { invoiceId = '1', paymentId = 'pay-1' } = {}) {
    return { invoiceId, kind, amount, recordedAt: new Date(at), payment: { id: paymentId } };
}

const writtenOff = (amount, day, invoiceId = '1') => ({
    invoiceId,
    kind: 'WRITE_OFF',
    amount,
    day,
});
const takenBack = (amount, day, invoiceId = '1') => ({
    invoiceId,
    kind: 'TAKEN_BACK',
    amount,
    day,
});

/** Where R-1's payment stands after `settlements` and `writeOffs`. */
function paymentOf({ settlements = [], writeOffs = [], invoices = [invoice('1')] } = {}) {
    const read = invoiceStandingsOf({ invoices, settlements, credits: [], writeOffs }, CLOCK);
    return read.find((each) => each.invoice.id === '1').standing.payment;
}

const PAID_20 = settlement('PAYMENT', 20, '2026-12-01T09:00:00Z');
const REVERSED_20 = settlement('REVERSAL', 20, '2026-12-20T09:00:00Z');

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
// @requirement SC-ADM-067 — An invoice in the record names its replacement and says where its payment stands
describe('an invoice written off', () => {
    test('for all it owes stands written off on the day, for its total', () => {
        assert.deepEqual(paymentOf({ writeOffs: [writtenOff(59, '2026-12-10')] }), {
            kind: 'written-off',
            on: '2026-12-10',
            amount: 59,
        });
    });

    test('after a payment in part stands written off for the rest', () => {
        assert.deepEqual(
            paymentOf({ settlements: [PAID_20], writeOffs: [writtenOff(39, '2026-12-10')] }),
            { kind: 'written-off', on: '2026-12-10', amount: 39 },
        );
    });

    test('is open again by what a reversal opened, and only that is owed', () => {
        assert.deepEqual(
            paymentOf({
                settlements: [PAID_20, REVERSED_20],
                writeOffs: [writtenOff(39, '2026-12-10')],
            }),
            { kind: 'reversed', on: '2026-12-20', owed: 20, overdue: true },
        );
    });

    test('a second time for what a reversal opened stands written off in full, on the day of the later write-off', () => {
        // The store lists the later write-off first: the day is the later one
        // whatever order the entries come in.
        assert.deepEqual(
            paymentOf({
                settlements: [PAID_20, REVERSED_20],
                writeOffs: [writtenOff(20, '2026-12-21'), writtenOff(39, '2026-12-10')],
            }),
            { kind: 'written-off', on: '2026-12-21', amount: 59 },
        );
    });

    test('whose reversal the gateway gave back owes nothing again, and the write-off stands', () => {
        assert.deepEqual(
            paymentOf({
                settlements: [
                    PAID_20,
                    REVERSED_20,
                    settlement('REINSTATEMENT', 20, '2026-12-28T09:00:00Z'),
                ],
                writeOffs: [writtenOff(39, '2026-12-10')],
            }),
            { kind: 'written-off', on: '2026-12-10', amount: 39 },
        );
    });

    test('in full after a reversal, then given back, stands written off for what money did not settle', () => {
        assert.deepEqual(
            paymentOf({
                settlements: [
                    PAID_20,
                    REVERSED_20,
                    settlement('REINSTATEMENT', 20, '2026-12-28T09:00:00Z'),
                ],
                writeOffs: [
                    writtenOff(39, '2026-12-10'),
                    writtenOff(20, '2026-12-21'),
                    takenBack(20, '2026-12-28'),
                ],
            }),
            { kind: 'written-off', on: '2026-12-21', amount: 39 },
        );
    });

    test('and paid in part late stands written off for what the payment did not settle', () => {
        assert.deepEqual(
            paymentOf({
                settlements: [settlement('PAYMENT', 20, '2026-12-28T09:00:00Z')],
                writeOffs: [writtenOff(59, '2026-12-10'), takenBack(20, '2026-12-28')],
            }),
            { kind: 'written-off', on: '2026-12-10', amount: 39 },
        );
    });

    test('and paid late in full is paid on the day the money arrived', () => {
        // Money brought beyond what the invoice owed — 70.00 on 59.00 — settles
        // the same 59.00 and leaves the rest a credit, which no settlement
        // names: its standing is this one.
        assert.deepEqual(
            paymentOf({
                settlements: [settlement('PAYMENT', 59, '2026-12-28T09:00:00Z')],
                writeOffs: [writtenOff(59, '2026-12-10'), takenBack(59, '2026-12-28')],
            }),
            { kind: 'paid', on: '2026-12-28' },
        );
    });

    test('after a reversal, and paid late beyond what was open, stands written off for what is left', () => {
        assert.deepEqual(
            paymentOf({
                settlements: [
                    PAID_20,
                    REVERSED_20,
                    settlement('PAYMENT', 30, '2026-12-28T09:00:00Z', { paymentId: 'pay-2' }),
                ],
                writeOffs: [writtenOff(39, '2026-12-10'), takenBack(10, '2026-12-28')],
            }),
            { kind: 'written-off', on: '2026-12-10', amount: 29 },
        );
    });

    test('paid late in full and reversed then is owed in full again', () => {
        assert.deepEqual(
            paymentOf({
                settlements: [
                    settlement('PAYMENT', 59, '2026-12-28T09:00:00Z'),
                    settlement('REVERSAL', 59, '2027-01-05T09:00:00Z'),
                ],
                writeOffs: [writtenOff(59, '2026-12-10'), takenBack(59, '2026-12-28')],
            }),
            { kind: 'reversed', on: '2027-01-05', owed: 59, overdue: true },
        );
    });

    test('does not move another invoice of the subscriber', () => {
        const invoices = [invoice('1'), invoice('2')];
        assert.deepEqual(paymentOf({ invoices, writeOffs: [writtenOff(59, '2026-12-10', '2')] }), {
            kind: 'open',
            owed: 59,
            overdue: true,
        });
    });
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('what of an invoice is pursued, at the cent', () => {
    for (const [owed, writeOff, standing] of [
        [59, 0.01, { kind: 'open', owed: 58.99, overdue: true }],
        [59, 58.99, { kind: 'open', owed: 0.01, overdue: true }],
        [59, 59, { kind: 'written-off', on: '2026-12-10', amount: 59 }],
        [0.01, 0.01, { kind: 'written-off', on: '2026-12-10', amount: 0.01 }],
    ]) {
        test(`of ${owed} with ${writeOff} written off`, () => {
            const invoices = [invoice('1', owed)];
            assert.deepEqual(
                paymentOf({ invoices, writeOffs: [writtenOff(writeOff, '2026-12-10')] }),
                standing,
            );
        });
    }

    test('adds in cents what binary fractions would not', () => {
        const entries = [
            { kind: 'WRITE_OFF', amount: 0.1 },
            { kind: 'WRITE_OFF', amount: 0.2 },
        ];
        assert.equal(writtenOffOf(entries), 0.3);
        assert.equal(stillPursuedOf(0.3, entries), 0);
    });

    test('counts a taking back against what stands written off', () => {
        const entries = [
            { kind: 'WRITE_OFF', amount: 59 },
            { kind: 'TAKEN_BACK', amount: 20 },
        ];
        assert.equal(writtenOffOf(entries), 39);
        assert.equal(stillPursuedOf(59, entries), 20);
    });
});

describe('an invoice written off keeps nothing of its subscriber', () => {
    const invoices = [invoice('1'), invoice('2')];
    const standings = invoiceStandingsOf(
        {
            invoices,
            settlements: [
                PAID_20,
                settlement('PAYMENT', 20, '2026-12-01T09:00:00Z', { invoiceId: '2' }),
                settlement('REVERSAL', 20, '2026-12-20T09:00:00Z', { invoiceId: '2' }),
            ],
            credits: [],
            writeOffs: [writtenOff(39, '2026-12-10'), writtenOff(39, '2026-12-10', '2')],
        },
        CLOCK,
    );

    // @requirement SC-PRIV-032 — A subscriber with no live tenant and no claim left keeps only what its documents need
    test('and holds its data no longer, while what a reversal opened holds it', () => {
        const claims = subscriberClaimsOf({
            uninvoicedCharges: [],
            invoices: standings,
            credits: [],
            refunds: [],
            payments: [],
            now: new Date('2026-12-22T12:00:00Z'),
        });
        assert.deepEqual(claims, [
            { kind: 'invoice-owed', invoiceId: '2', number: 'R-2', owed: 20, currency: 'EUR' },
        ]);
    });

    // @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
    test('and its account owes only what a reversal opened', () => {
        assert.deepEqual(tenantAccountOf(standings, []).balances, [
            { currency: 'EUR', owed: 20, overdue: 20, credit: 0 },
        ]);
    });
});

/** A state in which R-1 owes `owed` and may be written off, with `over` on top. */
function state(over = {}) {
    return {
        invoice: { number: 'R-1', owed: 59, currency: 'EUR' },
        writeOffs: [],
        deletionUnderWay: false,
        tenantLive: false,
        collectionUnderWay: false,
        stillPayable: null,
        ...over,
    };
}

const refused = (code, params = { number: 'R-1' }) => ({ code, params });

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('the operator writes off what an invoice still owes', () => {
    test('once nothing stands in the way, confirmed against the amount shown', () => {
        assert.equal(invoiceWriteOffRefusal(state(), 59), null);
    });

    test('a cent, where a cent is what it owes', () => {
        assert.equal(
            invoiceWriteOffRefusal(
                state({ invoice: { number: 'R-1', owed: 0.01, currency: 'EUR' } }),
                0.01,
            ),
            null,
        );
    });

    test('what a reversal opened after an earlier write-off, as an entry of its own', () => {
        const reopened = state({ writeOffs: [{ kind: 'WRITE_OFF', amount: 39 }] });
        assert.equal(invoiceWriteOffRefusal(reopened, 20), null);
    });

    for (const [what, over] of [
        [
            'paid, cancelled or a cancellation invoice',
            { invoice: { number: 'R-1', owed: 0, currency: 'EUR' } },
        ],
        ['stating a credit', { invoice: { number: 'R-1', owed: -10, currency: 'EUR' } }],
        ['written off for all it owes', { writeOffs: [{ kind: 'WRITE_OFF', amount: 59 }] }],
        [
            'written off for all it owes in two entries',
            {
                writeOffs: [
                    { kind: 'WRITE_OFF', amount: 39 },
                    { kind: 'WRITE_OFF', amount: 20 },
                ],
            },
        ],
    ]) {
        test(`not for an invoice ${what}, which owes nothing`, () => {
            assert.deepEqual(
                invoiceWriteOffRefusal(state(over), 59),
                refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING),
            );
        });
    }

    test('again for a write-off taken back, which is owed again', () => {
        const back = state({
            writeOffs: [
                { kind: 'WRITE_OFF', amount: 59 },
                { kind: 'TAKEN_BACK', amount: 59 },
            ],
        });
        assert.equal(invoiceWriteOffRefusal(back, 59), null);
    });

    test('not while the deletion of a tenant of its subscriber is under way', () => {
        assert.deepEqual(
            invoiceWriteOffRefusal(state({ deletionUnderWay: true }), 59),
            refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY),
        );
    });

    test('not while its subscriber has a live tenant', () => {
        assert.deepEqual(
            invoiceWriteOffRefusal(state({ tenantLive: true }), 59),
            refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE),
        );
    });

    test('not while a collection of it, or of one it replaced, is on its way', () => {
        assert.deepEqual(
            invoiceWriteOffRefusal(state({ collectionUnderWay: true }), 59),
            refused(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY),
        );
    });

    for (const shown of [59.01, 58.99, 20, '59', null, undefined, Number.NaN]) {
        test(`not against ${typeof shown === 'string' ? `"${shown}"` : String(shown)} shown, naming what it owes now`, () => {
            assert.deepEqual(invoiceWriteOffRefusal(state({ writeOffs: [] }), shown), {
                code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED,
                params: { number: 'R-1', owed: 59, currency: 'EUR' },
                moneyParams: ['owed'],
            });
        });
    }

    test('not against the whole amount shown once a reversal opened only part of it', () => {
        const reopened = state({ writeOffs: [{ kind: 'WRITE_OFF', amount: 39 }] });
        assert.deepEqual(invoiceWriteOffRefusal(reopened, 59), {
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED,
            params: { number: 'R-1', owed: 20, currency: 'EUR' },
            moneyParams: ['owed'],
        });
    });
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('a write-off refused for more than one thing names the first in its order', () => {
    for (const [what, over, shown, code] of [
        [
            'an invoice that owes nothing, before its subscriber',
            {
                invoice: { number: 'R-1', owed: 0, currency: 'EUR' },
                deletionUnderWay: true,
                tenantLive: true,
            },
            0,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
        ],
        [
            'a deletion under way, before a live tenant',
            { deletionUnderWay: true, tenantLive: true },
            59,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY,
        ],
        [
            'a live tenant, before a collection',
            { tenantLive: true, collectionUnderWay: true },
            59,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
        ],
        [
            'a collection, before the amount shown',
            { collectionUnderWay: true },
            20,
            INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY,
        ],
    ]) {
        test(what, () => {
            assert.deepEqual(invoiceWriteOffRefusal(state(over), shown), refused(code));
        });
    }
});

/** A `subscription_invoice_write_offs` row of the shape a write-off takes, with `over` on top. */
function row(over = {}) {
    return {
        id: 'wo-1',
        invoiceId: 'inv-1',
        kind: 'WRITE_OFF',
        amount: '39.00',
        day: '2026-12-10',
        reason: 'Insolvency proceedings opened',
        occasion: null,
        joinId: null,
        settlementId: null,
        recordedBy: 'operator-1',
        recordedAt: new Date('2026-12-10T10:00:00Z'),
        ...over,
    };
}

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('an entry read back', () => {
    test('of a write-off, as Drizzle reads it', () => {
        assert.deepEqual(toInvoiceWriteOffRecord(row()), {
            id: 'wo-1',
            invoiceId: 'inv-1',
            kind: 'WRITE_OFF',
            amount: 39,
            day: '2026-12-10',
            reason: 'Insolvency proceedings opened',
            occasion: null,
            joinId: null,
            settlementId: null,
            recordedBy: 'operator-1',
            recordedAt: new Date('2026-12-10T10:00:00Z'),
        });
    });

    test('of a write-off, as Prisma reads it: a Decimal and a day at midnight UTC', () => {
        const prisma = row({
            amount: { toString: () => '39' },
            day: new Date('2026-12-10T00:00:00Z'),
        });
        const record = toInvoiceWriteOffRecord(prisma);
        assert.equal(record.amount, 39);
        assert.equal(record.day, '2026-12-10');
    });

    test('of a taking back by a join, naming the join', () => {
        const record = toInvoiceWriteOffRecord(
            row({ kind: 'TAKEN_BACK', reason: null, occasion: 'JOINED', joinId: 'join-1' }),
        );
        assert.deepEqual(
            [record.kind, record.occasion, record.joinId, record.settlementId, record.reason],
            ['TAKEN_BACK', 'JOINED', 'join-1', null, null],
        );
    });

    test('of a taking back by money, naming the settlement', () => {
        const record = toInvoiceWriteOffRecord(
            row({ kind: 'TAKEN_BACK', reason: null, occasion: 'PAID', settlementId: 'set-1' }),
        );
        assert.deepEqual(
            [record.kind, record.occasion, record.joinId, record.settlementId, record.reason],
            ['TAKEN_BACK', 'PAID', null, 'set-1', null],
        );
    });

    const takenBackBy = { kind: 'TAKEN_BACK', reason: null };
    for (const [what, over, names] of [
        ['of no amount', { amount: '0.00' }, /not above nothing/],
        ['of less than nothing', { amount: '-5.00' }, /not above nothing/],
        ['of less than a cent', { amount: '0.004' }, /not above nothing/],
        ['of no amount at all', { amount: null }, /not an amount/],
        ['of a kind no release writes', { kind: 'FORGIVEN' }, /kind 'FORGIVEN'/],
        ['without a day', { day: 'soon' }, /not a day/],
        ['of a write-off without a reason', { reason: null }, /without a reason/],
        ['of a write-off with an empty reason', { reason: '' }, /without a reason/],
        ['of a write-off with an occasion', { occasion: 'JOINED' }, /only a taking back/],
        ['of a write-off naming a join', { joinId: 'join-1' }, /only a taking back/],
        ['of a write-off naming a settlement', { settlementId: 'set-1' }, /only a taking back/],
        [
            'of a taking back with a reason',
            { ...takenBackBy, reason: 'x', occasion: 'PAID', settlementId: 'set-1' },
            /only a write-off/,
        ],
        ['of a taking back without an occasion', { ...takenBackBy }, /occasion ''/],
        [
            'of a taking back of an unknown occasion',
            { ...takenBackBy, occasion: 'FORGOTTEN' },
            /occasion 'FORGOTTEN'/,
        ],
        [
            'of a taking back by a join naming none',
            { ...takenBackBy, occasion: 'JOINED' },
            /JOINED/,
        ],
        [
            'of a taking back by a join naming a settlement too',
            { ...takenBackBy, occasion: 'JOINED', joinId: 'join-1', settlementId: 'set-1' },
            /JOINED/,
        ],
        ['of a taking back by money naming none', { ...takenBackBy, occasion: 'PAID' }, /PAID/],
        [
            'of a taking back by money naming a join too',
            { ...takenBackBy, occasion: 'PAID', joinId: 'join-1', settlementId: 'set-1' },
            /PAID/,
        ],
    ]) {
        test(`stops the read, naming its row, ${what}`, () => {
            assert.throws(
                () => toInvoiceWriteOffRecord(row(over)),
                (error) => names.test(error.message) && error.message.includes('wo-1'),
            );
        });
    }
});

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('an entry as a store writes it', () => {
    const RECORDED_AT = new Date('2026-12-10T10:00:00Z');
    for (const [what, cause] of [
        [
            'a write-off',
            {
                kind: 'WRITE_OFF',
                reason: 'Insolvency proceedings opened',
                occasion: null,
                joinId: null,
                settlementId: null,
            },
        ],
        [
            'a taking back by a join',
            {
                kind: 'TAKEN_BACK',
                reason: null,
                occasion: 'JOINED',
                joinId: 'join-1',
                settlementId: null,
            },
        ],
        [
            'a taking back by money',
            {
                kind: 'TAKEN_BACK',
                reason: null,
                occasion: 'PAID',
                joinId: null,
                settlementId: 'set-1',
            },
        ],
    ]) {
        test(`reads back as the entry it was, ${what}`, () => {
            const entry = {
                invoiceId: 'inv-1',
                amount: 39.5,
                day: '2026-12-10',
                recordedBy: 'operator-1',
                recordedAt: RECORDED_AT,
                ...cause,
            };

            const columns = invoiceWriteOffColumns(entry);

            assert.deepEqual(toInvoiceWriteOffRecord({ id: 'wo-1', ...columns }), {
                id: 'wo-1',
                ...entry,
            });
        });
    }
});
