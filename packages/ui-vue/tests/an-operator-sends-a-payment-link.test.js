// The operator sends a former customer a link to pay an invoice by from its
// record: at which invoices it is offered, whom the mail is said to go to, what
// is said of each link and of each page opened for the invoice, the request of
// the subscribers descriptor, and the flow — sent once however often it is
// confirmed, the record read again after every answer, and a link whose mail did
// not go out told apart from a refusal.
//
// The path is the one `@saasicat/nest` serves
// (`POST /admin/invoices/{invoiceId}/payment-link`);
// `tests/openapi-covers-the-implementation.test.js` holds it to the contract
// from the other side.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { ref } from 'vue';
import { INVOICE_ERROR_CODES, PAYMENT_PAGE_OPENING_LEASE_MS } from '@saasicat/core';

import {
    AdminError,
    PAYMENT_WAYS_IN_A_ROW,
    PAYMENT_WAY_TONE,
    bindResource,
    isPayableByLink,
    isPaymentLinkNotSent,
    latestPaymentWaysOf,
    paymentLinkRecipientOf,
    paymentPageStateOf,
    paymentWayCountOf,
    paymentWaysOf,
    subscribersResource,
    useInvoicePaymentLink,
} from '../dist/index.js';

const NOW = new Date('2026-12-18T14:00:00.000Z');

/** The moment `ms` before `NOW`, ISO 8601. */
const before = (ms) => new Date(NOW.getTime() - ms).toISOString();

const pageOf = (overrides = {}) => ({
    id: 'page-1',
    status: 'OPEN',
    amount: 59,
    currency: 'EUR',
    paymentMethodType: null,
    openedAt: '2026-12-18T13:02:00.000Z',
    payableUntil: '2026-12-19T13:02:00.000Z',
    resolvedAt: null,
    ...overrides,
});

const linkOf = (overrides = {}) => ({
    id: 'link-1',
    sentAt: '2026-12-15T09:00:00.000Z',
    usableThrough: '2026-12-29',
    delivered: true,
    ...overrides,
});

/** R-2026-00412, open with 59.00. */
const invoiceOf = (overrides = {}) => ({
    id: 'invoice-412',
    number: 'R-2026-00412',
    currency: 'EUR',
    owed: 59,
    correction: null,
    paymentPages: [],
    ...overrides,
});

const refusalOf = (code, status = 409) =>
    new AdminError({ status, code, body: { code, params: { number: 'R-2026-00412' } } });

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('the invoices a payment link is offered at', () => {
    for (const [what, overrides, offered] of [
        ['one that owes all of its total', {}, true],
        ['one that owes a cent', { owed: 0.01 }, true],
        ['one that owes nothing', { owed: 0 }, false],
        ['one money brought beyond what it still owed', { owed: -20 }, false],
        [
            'one a payment made on a page of is on its way',
            { paymentPages: [pageOf({ status: 'PENDING' })] },
            false,
        ],
        ['one with a page still open', { paymentPages: [pageOf()] }, true],
        ['one whose page ended', { paymentPages: [pageOf({ status: 'ENDED' })] }, true],
    ]) {
        test(`${what}: ${offered ? 'offered' : 'not offered'}`, () => {
            assert.equal(isPayableByLink(invoiceOf(overrides)), offered);
        });
    }
});

const RECIPIENTS = {
    toRecord: 'record {email}',
    toGiven: 'given',
    toGivenOrRecord: 'given or {email}',
    toNobody: 'nobody',
};
const REPLACEMENT = {
    kind: 'replacement',
    of: { invoiceId: 'invoice-411', number: 'R-2026-00411', issueDate: '2026-11-01' },
};

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('whom the mail is said to go to', () => {
    for (const [what, correction, email, said] of [
        ['an invoice of its own', null, 'billing@example.com', 'record billing@example.com'],
        ['an invoice of its own, no email on record', null, null, 'nobody'],
        ['a replacement', REPLACEMENT, 'billing@example.com', 'given or billing@example.com'],
        ['a replacement, no email on record', REPLACEMENT, null, 'given'],
    ]) {
        test(`${what}: ${said}`, () => {
            assert.equal(
                paymentLinkRecipientOf(invoiceOf({ correction }), email, RECIPIENTS),
                said,
            );
        });
    }
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('what became of a page', () => {
    for (const [what, page, state] of [
        [
            'written a moment ago, before the gateway answered',
            { status: 'OPENING', openedAt: before(1000), payableUntil: null },
            'opening',
        ],
        [
            'just inside the time an opening may take',
            {
                status: 'OPENING',
                openedAt: before(PAYMENT_PAGE_OPENING_LEASE_MS - 1),
                payableUntil: null,
            },
            'opening',
        ],
        [
            'whose opening nobody answered in that time',
            {
                status: 'OPENING',
                openedAt: before(PAYMENT_PAGE_OPENING_LEASE_MS),
                payableUntil: null,
            },
            'not-opened',
        ],
        ['that can be paid on', { payableUntil: before(-1) }, 'open'],
        [
            'whose time is over, before the gateway said what became of it',
            { payableUntil: before(0) },
            'unanswered',
        ],
        [
            'a payment on it is on its way',
            { status: 'PENDING', paymentMethodType: 'sepa_debit' },
            'under-way',
        ],
        ['paid', { status: 'PAID', paymentMethodType: 'card' }, 'paid'],
        ['that ran out', { status: 'ENDED' }, 'ended'],
        [
            'whose payment failed',
            { status: 'ENDED', paymentMethodType: 'sepa_debit' },
            'payment-failed',
        ],
        ['the gateway did not open', { status: 'FAILED', payableUntil: null }, 'not-opened'],
    ]) {
        test(`one ${what}: ${state}`, () => {
            assert.equal(paymentPageStateOf(pageOf(page), NOW), state);
        });
    }

    test('what waits for the operator is marked as such: a link not mailed, a page not opened', () => {
        const warned = Object.keys(PAYMENT_WAY_TONE).filter(
            (state) => PAYMENT_WAY_TONE[state] === 'warning',
        );

        assert.deepEqual(warned, ['not-mailed', 'not-opened']);
    });
});

const TEXTS = {
    link: 'Link of {sent} through {through}',
    page: 'Page of {opened} for {amount}',
    state: {
        mailed: 'mailed',
        'not-mailed': 'not mailed',
        opening: 'opening',
        open: 'open through {until}',
        unanswered: 'unanswered',
        'under-way': 'under way',
        paid: 'paid on {on}',
        'payment-failed': 'failed',
        ended: 'ended',
        'not-opened': 'not opened',
    },
    stateWithMethod: '{state} by {method}',
    method: { card: 'card', sepa_debit: 'debit' },
};
const WRITE = {
    day: (day) => `[${day}]`,
    dayOf: (iso) => `[${iso.slice(0, 10)}]`,
    lastDayBefore: (iso) => `<${iso.slice(0, 10)}`,
    money: (amount, currency) => `${amount} ${currency}`,
};
const waysOf = (paymentLinks, paymentPages) =>
    paymentWaysOf({ paymentLinks, paymentPages }, TEXTS, WRITE, NOW);

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('the links and pages listed beside an invoice', () => {
    test('are none where none was sent and none opened', () => {
        assert.deepEqual(waysOf([], []), { links: [], pages: [] });
    });

    test('say of each link when it was sent, its last day and whether its mail went out, the latest first', () => {
        const links = [
            linkOf(),
            linkOf({
                id: 'link-2',
                sentAt: '2026-12-18T09:00:00.000Z',
                usableThrough: '2027-01-01',
                delivered: false,
            }),
        ];

        assert.deepEqual(waysOf(links, []).links, [
            {
                id: 'link-2',
                text: 'Link of [2026-12-18] through [2027-01-01]',
                state: 'not-mailed',
                stateText: 'not mailed',
            },
            {
                id: 'link-1',
                text: 'Link of [2026-12-15] through [2026-12-29]',
                state: 'mailed',
                stateText: 'mailed',
            },
        ]);
        assert.deepEqual(
            links.map((link) => link.id),
            ['link-1', 'link-2'],
            'what the record holds stays in its order',
        );
    });

    test('say of each page its day, its amount and what became of it, with the payment method where one is known', () => {
        const pages = [
            pageOf({ status: 'ENDED', resolvedAt: '2026-12-16T13:02:00.000Z' }),
            pageOf({ id: 'page-2', amount: 39 }),
            pageOf({
                id: 'page-3',
                status: 'PAID',
                paymentMethodType: 'card',
                resolvedAt: '2026-12-18T13:09:00.000Z',
            }),
        ];

        assert.deepEqual(
            waysOf([], pages).pages.map(({ id, text, stateText }) => [id, text, stateText]),
            [
                ['page-3', 'Page of [2026-12-18] for 59 EUR', 'paid on [2026-12-18] by card'],
                ['page-2', 'Page of [2026-12-18] for 39 EUR', 'open through <2026-12-19'],
                ['page-1', 'Page of [2026-12-18] for 59 EUR', 'ended'],
            ],
        );
    });

    for (const [sent, listed] of [
        [PAYMENT_WAYS_IN_A_ROW, PAYMENT_WAYS_IN_A_ROW],
        [PAYMENT_WAYS_IN_A_ROW + 1, PAYMENT_WAYS_IN_A_ROW],
    ]) {
        test(`of ${sent} links and pages each, a row lists the latest ${listed}`, () => {
            const ids = Array.from({ length: sent }, (_, index) => `${index + 1}`);
            const ways = waysOf(
                ids.map((id) => linkOf({ id })),
                ids.map((id) => pageOf({ id })),
            );
            const latest = latestPaymentWaysOf(ways);

            const expected = [...ids].reverse().slice(0, listed);
            assert.deepEqual(
                [latest.links.map(({ id }) => id), latest.pages.map(({ id }) => id)],
                [expected, expected],
            );
            assert.deepEqual(
                [paymentWayCountOf(ways), paymentWayCountOf(latest)],
                [2 * sent, 2 * listed],
            );
        });
    }
});

/** What the sending answers: the link, valid through 1 January. */
const SENT = {
    id: 'link-2',
    sentAt: '2026-12-18T14:00:00.000Z',
    usableThrough: '2027-01-01',
    delivered: true,
};

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('the subscribers descriptor', () => {
    test('sends a link with nothing but the invoice, which it escapes', async () => {
        const calls = [];
        const http = async (url, init) => {
            calls.push({ url, method: init?.method, body: init?.body, headers: init?.headers });
            return {
                status: 201,
                headers: { get: () => 'application/json' },
                json: async () => SENT,
                text: async () => JSON.stringify(SENT),
            };
        };
        const subscribers = bindResource(subscribersResource, http, {
            apiBase: '/api/v1/admin',
            locale: 'en',
        });

        assert.deepEqual(await subscribers.sendInvoicePaymentLink('invoice/412'), SENT);

        assert.deepEqual(calls, [
            {
                url: '/api/v1/admin/invoices/invoice%2F412/payment-link',
                method: 'POST',
                body: undefined,
                headers: { 'content-type': 'application/json' },
            },
        ]);
    });
});

const serving = (capabilities) => ({ capabilities });
const BOTH = serving({ 'payments.read': true, 'invoices.payment-link': true });

/**
 * The sending in a subscriber's record, every call recorded: each request is
 * answered by `answer`, and `records` is what the record reads.
 */
function sendingOf({
    manifest = BOTH,
    liveTenant = false,
    records = new Map(),
    answer = async () => SENT,
} = {}) {
    const calls = [];
    const notices = [];
    const readError = ref(null);
    const flow = useInvoicePaymentLink(
        ref(manifest),
        {
            sendInvoicePaymentLink: (invoiceId) => {
                calls.push(['send', invoiceId]);
                return answer(invoiceId);
            },
        },
        {
            notify: (kind, message) => notices.push([kind, message]),
            liveTenant: () => liveTenant,
            invoice: (id) => records.get(id),
            readError: () => readError.value,
            readAgain: async () => {
                calls.push(['read again']);
            },
        },
    );
    return { flow, calls, notices, readError };
}

// @requirement SC-ADM-015 — The administration only offers what the application actually has
describe('where the sending is offered', () => {
    for (const [what, capabilities, offered] of [
        ['with the payments and the sending served', BOTH, true],
        ['with the payments alone', serving({ 'payments.read': true }), false],
        ['with the sending alone', serving({ 'invoices.payment-link': true }), false],
        ['with neither', serving({}), false],
        ['before the manifest is read', null, false],
    ]) {
        test(`${what}: ${offered ? 'at an invoice that owes' : 'nowhere'}`, () => {
            const { flow } = sendingOf({ manifest: capabilities });

            assert.equal(flow.available.value, offered);
            assert.equal(flow.canSend(invoiceOf()), offered);
        });
    }

    // @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
    test('not while the subscriber has a live tenant', () => {
        assert.equal(sendingOf({ liveTenant: true }).flow.canSend(invoiceOf()), false);
    });

    // @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
    test('not at an invoice that owes nothing still pursued', () => {
        assert.equal(sendingOf().flow.canSend(invoiceOf({ owed: 0 })), false);
    });
});

// @requirement SC-ADM-069 — The operator mails a payment link for an invoice its deleted tenant left open
describe('sending a payment link', () => {
    test('is announced with its last day, closes the dialog and has the record read again', async () => {
        const { flow, calls, notices } = sendingOf();
        flow.open(invoiceOf());

        assert.deepEqual(await flow.send(), SENT);

        assert.deepEqual(calls, [['send', 'invoice-412'], ['read again']]);
        assert.deepEqual(notices, [
            [
                'positive',
                'Payment link for invoice R-2026-00412 sent. It is valid through 01/01/2027.',
            ],
        ]);
        assert.equal(flow.target.value, null);
    });

    test('sends nothing while no dialog is open', async () => {
        const { flow, calls } = sendingOf();

        assert.equal(await flow.send(), null);

        assert.deepEqual(calls, []);
    });

    test('confirmed twice before the server answered, sends one link', async () => {
        const { flow, calls, notices } = sendingOf();
        flow.open(invoiceOf());

        const both = await Promise.all([flow.send(), flow.send()]);

        assert.deepEqual(both, [SENT, SENT]);
        assert.deepEqual(calls, [['send', 'invoice-412'], ['read again']]);
        assert.equal(notices.length, 1);
    });

    test('opened and confirmed again after an answer, sends another', async () => {
        const { flow, calls } = sendingOf();
        flow.open(invoiceOf());
        await flow.send();
        flow.open(invoiceOf());
        await flow.send();

        assert.equal(calls.filter(([what]) => what === 'send').length, 2);
    });

    test('whose mail did not go out keeps the dialog open, says so, and has the record read again', async () => {
        const failure = refusalOf(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, 502);
        const { flow, calls, notices } = sendingOf({ answer: async () => Promise.reject(failure) });
        flow.open(invoiceOf());

        await assert.rejects(() => flow.send(), failure);

        assert.deepEqual([flow.target.value?.id, flow.notSent.value], ['invoice-412', true]);
        assert.deepEqual(calls, [['send', 'invoice-412'], ['read again']]);
        assert.deepEqual(notices, []);
    });

    test('confirmed again after that, no longer says so while it is sent, and closes', async () => {
        const failures = [refusalOf(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, 502)];
        const saidWhileSending = [];
        const { flow } = sendingOf({
            answer: async () => {
                saidWhileSending.push(flow.notSent.value);
                const failure = failures.shift();
                if (failure) throw failure;
                return SENT;
            },
        });
        flow.open(invoiceOf());
        await assert.rejects(() => flow.send());

        await flow.send();

        assert.deepEqual(saidWhileSending, [false, false]);
        assert.deepEqual([flow.target.value, flow.notSent.value], [null, false]);
    });

    for (const [what, failure] of [
        ['a refusal', refusalOf(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_NO_ADDRESS)],
        ['an answer that never came', new Error('offline')],
    ]) {
        test(`${what} is no link left unsent: the dialog stays, and the record is read again`, async () => {
            const { flow, calls } = sendingOf({ answer: async () => Promise.reject(failure) });
            flow.open(invoiceOf());

            await assert.rejects(() => flow.send(), failure);

            assert.deepEqual([flow.target.value?.id, flow.notSent.value], ['invoice-412', false]);
            assert.deepEqual(calls.at(-1), ['read again']);
        });
    }

    test('answered after another invoice was opened, leaves that one open and unsaid', async () => {
        const failure = refusalOf(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, 502);
        for (const answer of [async () => SENT, async () => Promise.reject(failure)]) {
            const { flow } = sendingOf({ answer });
            flow.open(invoiceOf());
            const sending = flow.send();
            flow.open(invoiceOf({ id: 'invoice-413', number: 'R-2026-00413' }));
            await sending.catch(() => null);

            assert.deepEqual([flow.target.value?.id, flow.notSent.value], ['invoice-413', false]);
        }
    });

    // @requirement SC-UI-017 — A confirmation shows the answer to the question actually being asked
    test('the dialog shows the invoice as the record reads it now, and as it was opened where it reads none', () => {
        const records = ref(new Map([['invoice-412', invoiceOf({ owed: 39 })]]));
        const { flow } = sendingOf({ records: { get: (id) => records.value.get(id) } });
        flow.open(invoiceOf());

        assert.equal(flow.target.value?.owed, 39);
        records.value = new Map();
        assert.equal(flow.target.value?.owed, 59);
    });

    test('says why the record could not be read again, and reads it where the operator asks for it', async () => {
        const { flow, calls, readError } = sendingOf();
        flow.open(invoiceOf());
        assert.equal(flow.readError.value, null);

        readError.value = new AdminError({ status: 503 });
        await flow.readAgain();

        assert.equal(flow.readError.value?.status, 503);
        assert.deepEqual(calls, [['read again']]);
    });

    test('closed and opened again, no longer says that a link was not sent', async () => {
        const { flow } = sendingOf({
            answer: async () =>
                Promise.reject(refusalOf(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, 502)),
        });
        flow.open(invoiceOf());
        await assert.rejects(() => flow.send());

        flow.close();
        flow.open(invoiceOf());

        assert.equal(flow.notSent.value, false);
    });

    test('opened for another invoice without being closed, does not say that its link was not sent', async () => {
        const { flow } = sendingOf({
            answer: async () =>
                Promise.reject(refusalOf(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, 502)),
        });
        flow.open(invoiceOf());
        await assert.rejects(() => flow.send());
        assert.equal(flow.notSent.value, true, 'the premise');

        flow.open(invoiceOf({ id: 'invoice-413', number: 'R-2026-00413' }));

        assert.equal(flow.notSent.value, false);
    });

    test('a link not sent is told by its code alone', () => {
        assert.deepEqual(
            [
                refusalOf(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, 502),
                refusalOf('PAYMENT_GATEWAY_FAILED', 502),
                new Error('offline'),
            ].map(isPaymentLinkNotSent),
            [true, false, false],
        );
    });
});
