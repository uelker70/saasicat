// The operator writes off what one of a subscriber's invoices still owes from
// its record: at which invoices it is offered, the request the input makes,
// the amount a refusal names, the credit the subscriber still holds beside it,
// each entry the record lists beside the invoice, the request of the
// subscribers descriptor, and the flow — the amount shown confirmed behind the
// second factor, the record read again once after every answer, and what the
// invoice owes since put in place of the amount shown after a refusal.
//
// The path is the one `@saasicat/nest` serves
// (`POST /admin/invoices/{invoiceId}/write-off`);
// `tests/openapi-covers-the-implementation.test.js` holds it to the contract
// from the other side.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ref } from 'vue';
import { INVOICE_ERROR_CODES, PAYMENT_ERROR_CODES } from '@saasicat/core';

import {
    AdminError,
    bindResource,
    emptyWriteOffDraft,
    isWriteOffAskable,
    isWriteOffable,
    movedOwedOf,
    openCreditOf,
    subscribersResource,
    invoicePaymentCellOf,
    useInvoiceWriteOff,
    writeOffRequestOf,
} from '../dist/index.js';

/** R-2026-00412 over 59.00, of which 39.00 is still pursued once 20.00 was paid. */
const invoiceOf = (overrides = {}) => ({
    id: 'invoice-412',
    number: 'R-2026-00412',
    currency: 'EUR',
    owed: 39,
    ...overrides,
});

const REASON = 'Insolvency proceedings opened, AG Köln, 12 IN 345/27.';

/** What the write-off answers: the entry over 39.00, and a planned collection withdrawn. */
const WRITTEN = {
    invoiceId: 'invoice-412',
    number: 'R-2026-00412',
    entry: {
        id: 'wo-1',
        kind: 'WRITE_OFF',
        amount: 39,
        day: '2026-12-10',
        reason: REASON,
        occasion: null,
    },
    withdrawnCollections: 1,
};

const amountMoved = (params) =>
    new AdminError({
        status: 409,
        code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED,
        body: { code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED, params },
    });

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('the invoices a write-off is offered at', () => {
    for (const [what, owed, offered] of [
        ['one that owes all of its total', 59, true],
        ['one that owes a cent', 0.01, true],
        ['one that owes nothing', 0, false],
        ['one money brought beyond what it still owed', -20, false],
    ]) {
        test(`${what}: ${offered ? 'offered' : 'not offered'}`, () => {
            assert.equal(isWriteOffable({ owed }), offered);
        });
    }
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('the request what the operator entered makes', () => {
    test('the reason trimmed, confirmed against the amount shown', () => {
        assert.deepEqual(writeOffRequestOf({ reason: `  ${REASON} ` }, 39), {
            reason: REASON,
            shownOwed: 39,
        });
    });

    for (const [what, reason, askable] of [
        ['nothing entered', emptyWriteOffDraft().reason, false],
        ['only spaces', '   ', false],
        ['a reason', REASON, true],
    ]) {
        test(`with ${what}: ${askable ? 'asked' : 'not asked yet'}`, () => {
            assert.equal(isWriteOffAskable({ reason }), askable);
        });
    }
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('the amount a refusal says the invoice owes now', () => {
    test('is read where the amount moved since it was shown', () => {
        assert.equal(movedOwedOf(amountMoved({ number: 'R-2026-00412', owed: 19 })), 19);
    });

    for (const [what, failure] of [
        [
            'another refusal',
            new AdminError({
                status: 409,
                code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
                body: { params: { number: 'R-2026-00412', owed: 19 } },
            }),
        ],
        ['the refusal without its values', amountMoved(undefined)],
        ['the refusal naming no amount', amountMoved({ number: 'R-2026-00412' })],
        ['the refusal naming the amount as text', amountMoved({ owed: '19' })],
        ['a failure that is no refusal', new Error('offline')],
    ]) {
        test(`is not read from ${what}`, () => {
            assert.equal(movedOwedOf(failure), null);
        });
    }
});

/** A credit of the subscriber, open by `open`. */
const creditOf = (open, currency = 'EUR') => ({
    id: `credit-${open}`,
    amount: open,
    currency,
    origin: { kind: 'invoice', invoiceNumber: null },
    createdAt: '2026-11-01T09:00:00.000Z',
    open,
    entries: [],
});

describe('the credit the subscriber still holds open beside the invoice', () => {
    test('adds up what each credit in its currency holds open, in cents', () => {
        const credits = {
            credits: [creditOf(0.1), creditOf(0.2), creditOf(0), creditOf(5, 'CHF')],
            timeZone: 'Europe/Berlin',
        };

        assert.equal(openCreditOf(credits, 'EUR'), 0.3);
    });

    test('is nothing where the credits are not read', () => {
        assert.equal(openCreditOf(null, 'EUR'), 0);
    });
});

const WRITE = { day: (day) => `[${day}]`, money: (amount) => `€${amount}` };
const CELL_TEXTS = {
    paymentOpen: 'Open',
    paymentOverdue: 'Overdue',
    paymentOpenPart: 'Open: {owed} of {total}',
    paymentOverduePart: 'Overdue: {owed} of {total}',
    paymentReversed: 'Reversed on {day}',
    paymentPaid: 'Paid on {day}',
    paymentWrittenOff: '{amount} written off on {day}',
    paymentToBeRefunded: 'To be refunded',
    paymentToBeRefundedPart: 'To be refunded: {open} of {total}',
    paymentRefunded: 'Refunded on {day}',
    entryWrittenOff: '{amount} written off on {day}: {reason}',
    entryTakenBack: '{amount} taken back on {day}, {occasion}',
    occasion: { JOINED: 'by a return', PAID: 'by a payment' },
};

const entryOf = (entry) => ({ reason: null, occasion: null, ...entry });

// @requirement SC-PRIC-125 — An invoice nobody will pay is written off, and taken back when its subscriber returns
describe('the payment cell of an invoice in the record', () => {
    test('lists each entry, the earliest first: a write-off with its reason, a taking back with what caused it', () => {
        const writeOffs = [
            { id: 'wo-1', kind: 'WRITE_OFF', amount: 39, day: '2026-12-10', reason: REASON },
            { id: 'wo-2', kind: 'TAKEN_BACK', amount: 20, day: '2026-12-28', occasion: 'PAID' },
            { id: 'wo-3', kind: 'TAKEN_BACK', amount: 19, day: '2028-03-05', occasion: 'JOINED' },
        ].map(entryOf);
        const invoice = {
            totalGross: 59,
            payment: { kind: 'open', owed: 39, overdue: false },
            writeOffs,
        };

        assert.deepEqual(invoicePaymentCellOf(invoice, CELL_TEXTS, WRITE), {
            payment: 'Open: €39 of €59',
            entries: [
                `€39 written off on [2026-12-10]: ${REASON}`,
                '€20 taken back on [2026-12-28], by a payment',
                '€19 taken back on [2028-03-05], by a return',
            ],
        });
    });

    test('lists none beside an invoice nothing of which was ever written off', () => {
        const invoice = {
            totalGross: 59,
            payment: { kind: 'paid', on: '2026-12-01' },
            writeOffs: [],
        };

        assert.deepEqual(invoicePaymentCellOf(invoice, CELL_TEXTS, WRITE), {
            payment: 'Paid on [2026-12-01]',
            entries: [],
        });
    });

    test('says an invoice written off by its one entry once, with the reason', () => {
        const invoice = {
            totalGross: 59,
            payment: { kind: 'written-off', on: '2026-12-10', amount: 59 },
            writeOffs: [
                entryOf({
                    id: 'wo-1',
                    kind: 'WRITE_OFF',
                    amount: 59,
                    day: '2026-12-10',
                    reason: REASON,
                }),
            ],
        };

        assert.deepEqual(invoicePaymentCellOf(invoice, CELL_TEXTS, WRITE), {
            payment: `€59 written off on [2026-12-10]: ${REASON}`,
            entries: [],
        });
    });

    test('says an invoice written off by two entries as it stands, and each entry beside it', () => {
        const invoice = {
            totalGross: 59,
            payment: { kind: 'written-off', on: '2026-12-22', amount: 59 },
            writeOffs: [
                entryOf({
                    id: 'wo-1',
                    kind: 'WRITE_OFF',
                    amount: 39,
                    day: '2026-12-10',
                    reason: REASON,
                }),
                entryOf({
                    id: 'wo-2',
                    kind: 'WRITE_OFF',
                    amount: 20,
                    day: '2026-12-22',
                    reason: 'Reversed.',
                }),
            ],
        };

        assert.deepEqual(invoicePaymentCellOf(invoice, CELL_TEXTS, WRITE), {
            payment: '€59 written off on [2026-12-22]',
            entries: [
                `€39 written off on [2026-12-10]: ${REASON}`,
                '€20 written off on [2026-12-22]: Reversed.',
            ],
        });
    });
});

const CTX = { apiBase: '/api/v1/admin', locale: 'en' };

function answering(status, body) {
    const calls = [];
    const http = (url, init) => {
        calls.push({
            url,
            method: init?.method ?? 'GET',
            body: init?.body === undefined ? undefined : JSON.parse(init.body),
            mfa: init?.headers?.['X-Mfa-Code'] ?? null,
        });
        return Promise.resolve({
            status,
            headers: { get: () => 'application/json' },
            json: async () => body,
            text: async () => JSON.stringify(body),
        });
    };
    return { http, calls };
}

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('the subscribers descriptor', () => {
    test('writes off with the second factor and the amount shown, the invoice escaped', async () => {
        const { http, calls } = answering(200, WRITTEN);
        const request = { reason: REASON, shownOwed: 39 };

        const written = await bindResource(subscribersResource, http, CTX).writeOffInvoice(
            'invoice/412',
            request,
            '123456',
        );

        assert.deepEqual(calls, [
            {
                url: '/api/v1/admin/invoices/invoice%2F412/write-off',
                method: 'POST',
                body: request,
                mfa: '123456',
            },
        ]);
        assert.deepEqual(written, WRITTEN);
    });
});

const serving = (capabilities) => ({ capabilities });
const BOTH = serving({ 'payments.read': true, 'invoices.write-off': true });

/**
 * The write-off in a subscriber's record, every call recorded: it answers
 * `WRITTEN` or throws what `failWith` hands it in turn, and the second factor
 * is answered as `code` after `whilePrompted` has run. `readsAgain` is the
 * invoice as the record reads it after an answer, and `tenantReturns` whether
 * it then reads a live tenant. The record can be read anew by hand: `read`.
 */
function writeOffOf({
    manifest = BOTH,
    liveTenant = false,
    credits = null,
    failWith = [],
    code = '123456',
    whilePrompted,
    readsAgain,
    tenantReturns = false,
} = {}) {
    const calls = [];
    const notices = [];
    const reloads = [];
    const failures = [...failWith];
    const live = ref(liveTenant);
    const read = ref(undefined);
    const readError = ref(null);
    const invoices = {
        writeOffInvoice: async (invoiceId, request, mfaCode) => {
            calls.push(['write-off', invoiceId, request, mfaCode]);
            const failure = failures.shift();
            if (failure) throw failure;
            return WRITTEN;
        },
    };
    const mfa = {
        async run(description, _invalidCode, action) {
            calls.push(['mfa', description]);
            whilePrompted?.(flow);
            if (code === null) return { done: false };
            return { done: true, value: await action(code) };
        },
    };
    const flow = useInvoiceWriteOff(ref(manifest), invoices, {
        notify: (kind, message) => notices.push([kind, message]),
        mfa,
        liveTenant: () => live.value,
        credits: () => credits,
        invoice: (id) => (read.value?.id === id ? read.value : undefined),
        readError: () => readError.value,
        readAgain: async () => {
            await Promise.resolve();
            reloads.push('reloaded');
            // A reading that failed leaves the last one in place.
            if (readsAgain) read.value = readsAgain;
            live.value = liveTenant || tenantReturns;
        },
    });
    return { flow, calls, notices, reloads, read, readError };
}

const DRAFT = { reason: `  ${REASON} ` };

// @requirement SC-ADM-015 — The administration only offers what the application actually has
describe('where writing off is offered', () => {
    for (const [what, capabilities, offered] of [
        ['with the payments and the write-off served', BOTH, true],
        ['with the payments alone', serving({ 'payments.read': true }), false],
        ['with the write-off alone', serving({ 'invoices.write-off': true }), false],
        ['with neither', serving({}), false],
    ]) {
        test(`${what}: ${offered ? 'at an invoice that owes' : 'nowhere'}`, () => {
            const { flow } = writeOffOf({ manifest: capabilities });

            assert.equal(flow.available.value, offered);
            assert.equal(flow.canWriteOff(invoiceOf()), offered);
        });
    }

    // @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
    test('not while the subscriber has a live tenant', () => {
        const { flow } = writeOffOf({ liveTenant: true });

        assert.equal(flow.canWriteOff(invoiceOf()), false);
    });

    // @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
    test('not at an invoice that owes nothing still pursued', () => {
        const { flow } = writeOffOf();

        assert.deepEqual(
            [flow.canWriteOff(invoiceOf({ owed: 0 })), flow.canWriteOff(invoiceOf({ owed: -20 }))],
            [false, false],
        );
    });
});

// @requirement SC-ADM-064 — Writing off an invoice takes the second factor, a written reason and the amount shown
describe('writing off an invoice', () => {
    test('shows what the record showed it owes, and the credit held open in its currency', () => {
        const { flow } = writeOffOf({
            credits: { credits: [creditOf(11), creditOf(4, 'CHF')], timeZone: 'Europe/Berlin' },
        });

        assert.equal(flow.openCredit.value, 0, 'while closed');
        flow.open(invoiceOf());

        assert.deepEqual(
            [flow.target.value?.id, flow.shownOwed.value, flow.openCredit.value],
            ['invoice-412', 39, 11],
        );
        assert.equal(flow.money(39.5), '€39.50');
    });

    test('asks nothing of an input that gives no reason', async () => {
        const { flow, calls } = writeOffOf();
        flow.open(invoiceOf());

        assert.equal(await flow.writeOff({ reason: '   ' }), null);

        assert.deepEqual(calls, []);
    });

    test('asks nothing while no dialog is open', async () => {
        const { flow, calls } = writeOffOf();

        assert.equal(await flow.writeOff(DRAFT), null);

        assert.deepEqual(calls, []);
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('is confirmed behind the second factor against the amount shown, announced, and read again', async () => {
        const { flow, calls, notices, reloads } = writeOffOf();
        flow.open(invoiceOf());

        const written = await flow.writeOff(DRAFT);

        assert.deepEqual(written, WRITTEN);
        assert.deepEqual(calls, [
            ['mfa', 'Write off invoice R-2026-00412. Enter the code from the authenticator app.'],
            ['write-off', 'invoice-412', { reason: REASON, shownOwed: 39 }, '123456'],
        ]);
        assert.deepEqual(notices, [['positive', '€39 of invoice R-2026-00412 written off.']]);
        assert.deepEqual(reloads, ['reloaded']);
        assert.deepEqual([flow.target.value, flow.shownOwed.value], [null, null]);
    });

    test('stepped back from at the second factor writes nothing off, and the dialog stays', async () => {
        const { flow, calls, notices, reloads } = writeOffOf({ code: null });
        flow.open(invoiceOf());

        assert.equal(await flow.writeOff(DRAFT), null);

        assert.equal(calls.filter(([what]) => what === 'write-off').length, 0);
        assert.deepEqual([notices, reloads], [[], []]);
        assert.deepEqual([flow.target.value?.id, flow.shownOwed.value], ['invoice-412', 39]);
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('refused because the amount moved shows what the invoice owes now, where the record cannot be read again', async () => {
        const refusal = amountMoved({ number: 'R-2026-00412', owed: 19 });
        const { flow, notices, reloads } = writeOffOf({ failWith: [refusal] });
        flow.open(invoiceOf());

        await assert.rejects(() => flow.writeOff(DRAFT), refusal);

        assert.deepEqual([flow.target.value?.id, flow.shownOwed.value], ['invoice-412', 19]);
        assert.deepEqual([notices, reloads], [[], ['reloaded']]);
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('confirmed again after such a refusal, is confirmed against the new amount', async () => {
        const { flow, calls } = writeOffOf({
            failWith: [amountMoved({ number: 'R-2026-00412', owed: 19 })],
        });
        flow.open(invoiceOf());
        await assert.rejects(() => flow.writeOff(DRAFT));

        await flow.writeOff(DRAFT);

        assert.equal(calls.at(-1)[2].shownOwed, 19);
    });

    for (const [what, failure] of [
        ['because the amount moved', amountMoved({ number: 'R-2026-00412', owed: 19 })],
        [
            'while a page can still be paid on',
            new AdminError({
                status: 409,
                code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN,
                body: { params: { number: 'R-2026-00412' } },
            }),
        ],
        [
            'because the gateway did not answer',
            new AdminError({
                status: 502,
                code: PAYMENT_ERROR_CODES.PAYMENT_GATEWAY_FAILED,
                body: {},
            }),
        ],
        ['by an answer that never came', new Error('offline')],
    ]) {
        // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
        // @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
        test(`refused ${what}, has the record read again once and is confirmed against what it reads`, async () => {
            const { flow, calls, reloads } = writeOffOf({
                failWith: [failure],
                readsAgain: invoiceOf({ owed: 9 }),
            });
            flow.open(invoiceOf());

            await assert.rejects(() => flow.writeOff(DRAFT), failure);

            assert.deepEqual(reloads, ['reloaded']);
            assert.deepEqual(
                [flow.target.value?.id, flow.shownOwed.value, flow.confirmable.value],
                ['invoice-412', 9, true],
            );
            await flow.writeOff(DRAFT);
            assert.equal(calls.at(-1)[2].shownOwed, 9);
        });
    }

    for (const [what, after] of [
        ['owes nothing any more', { readsAgain: invoiceOf({ owed: 0 }) }],
        ['was paid beyond what it owed', { readsAgain: invoiceOf({ owed: -20 }) }],
        [
            'has a subscriber with a live tenant again',
            { readsAgain: invoiceOf(), tenantReturns: true },
        ],
    ]) {
        // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
        test(`refused for an invoice that ${what}, can be confirmed no more, and asks nothing`, async () => {
            const { flow, calls } = writeOffOf({ failWith: [new Error('offline')], ...after });
            flow.open(invoiceOf());
            assert.equal(flow.confirmable.value, true);
            await assert.rejects(() => flow.writeOff(DRAFT));
            const asked = calls.length;

            assert.equal(await flow.writeOff(DRAFT), null);

            assert.equal(calls.length, asked);
            assert.deepEqual(
                [flow.target.value?.id, flow.confirmable.value],
                ['invoice-412', false],
            );
        });
    }

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('refused with an amount the record could not be read after, follows the record once it is read', async () => {
        const { flow, calls, read, readError } = writeOffOf({
            failWith: [amountMoved({ number: 'R-2026-00412', owed: 19 })],
        });
        flow.open(invoiceOf());
        readError.value = new AdminError({ status: 503 });
        await assert.rejects(() => flow.writeOff(DRAFT));
        assert.deepEqual([flow.shownOwed.value, flow.readError.value?.status], [19, 503]);

        read.value = invoiceOf({ owed: 9 });
        readError.value = null;

        assert.deepEqual([flow.shownOwed.value, flow.readError.value], [9, null]);
        await flow.writeOff(DRAFT);
        assert.equal(calls.at(-1)[2].shownOwed, 9);
    });

    test('refused with an amount newer than what the record still holds, shows the newer one', async () => {
        const { flow, read } = writeOffOf({
            failWith: [amountMoved({ number: 'R-2026-00412', owed: 19 })],
        });
        read.value = invoiceOf({ owed: 39 });
        const stillHeld = read.value;
        flow.open(invoiceOf());

        await assert.rejects(() => flow.writeOff(DRAFT));

        assert.equal(read.value, stillHeld, 'the record holds the older reading');
        assert.equal(flow.shownOwed.value, 19);
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('sends the amount that stood in the dialog when it was confirmed, though the record is read meanwhile', async () => {
        const setup = writeOffOf({
            whilePrompted: () => {
                setup.read.value = invoiceOf({ owed: 9 });
            },
        });
        setup.flow.open(invoiceOf());

        await setup.flow.writeOff(DRAFT);

        assert.equal(setup.calls.at(-1)[2].shownOwed, 39);
    });

    test('reads the record again where the operator asks for it, and asks nothing else', async () => {
        const { flow, calls, reloads } = writeOffOf({ readsAgain: invoiceOf({ owed: 9 }) });
        flow.open(invoiceOf());

        await flow.readAgain();

        assert.deepEqual([calls, reloads, flow.shownOwed.value], [[], ['reloaded'], 9]);
    });

    test('refused otherwise rejects with the refusal, and keeps the amount shown', async () => {
        const refusal = new AdminError({
            status: 409,
            code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY,
            body: { params: { number: 'R-2026-00412' } },
        });
        const { flow, notices } = writeOffOf({ failWith: [refusal] });
        flow.open(invoiceOf());

        await assert.rejects(() => flow.writeOff(DRAFT), refusal);

        assert.deepEqual([flow.shownOwed.value, notices], [39, []]);
    });

    test('for the invoice it was confirmed on, though another is opened during the second factor, which stays open', async () => {
        const other = invoiceOf({ id: 'invoice-413', number: 'R-2026-00413', owed: 59 });
        const { flow, calls } = writeOffOf({ whilePrompted: (opened) => opened.open(other) });
        flow.open(invoiceOf());

        await flow.writeOff(DRAFT);

        assert.equal(calls.at(-1)[1], 'invoice-412');
        assert.deepEqual([flow.target.value?.id, flow.shownOwed.value], ['invoice-413', 59]);
    });

    test('refused for an invoice no longer on screen leaves the amount of the one on screen', async () => {
        const other = invoiceOf({ id: 'invoice-413', number: 'R-2026-00413', owed: 59 });
        const { flow } = writeOffOf({
            failWith: [amountMoved({ number: 'R-2026-00412', owed: 19 })],
            whilePrompted: (opened) => opened.open(other),
            readsAgain: invoiceOf({ owed: 19 }),
        });
        flow.open(invoiceOf());

        await assert.rejects(() => flow.writeOff(DRAFT));

        assert.equal(flow.shownOwed.value, 59);
    });

    test('closed, shows nothing and forgets the amount', () => {
        const { flow } = writeOffOf();
        flow.open(invoiceOf());

        flow.close();

        assert.deepEqual([flow.target.value, flow.shownOwed.value], [null, null]);
    });
});
