// Whoever holds a payment link can use it, so its token leaves the platform in
// the one message handed to the application's mail: not in the log, not in the
// audit log, not in the record of the notices or of the links, not in what the
// operator is answered — and not where the mail refuses the message and says so
// with the message in it.
//
// Over the installation in memory; the logger is the framework's own, and every
// argument it is handed is read.

import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

import { InvoicePaymentLinkModule, PAYMENT_LINK_MAIL_TIMEOUT_MS } from '../dist/billing/index.js';
import { FIRST_RUN, clockFrom } from './helpers/invoice-collection.js';
import { anyLineLogged } from './helpers/invoice-paid-on-a-page.js';
import {
    SENT_AT,
    anInvoiceLeftOpen,
    digestOf,
    paymentLinksOver,
    tokenIn,
} from './helpers/invoice-payment-links.js';
import { OPERATOR } from './helpers/invoice-write-offs.js';

/**
 * One link sent over the route, through a mail that ends as `answer` makes it
 * with the message it was handed: what the operator was answered, and everything
 * the platform wrote.
 */
async function sentThrough(answer = () => {}) {
    const handed = [];
    const mail = {
        async tell(message) {
            handed.push(message);
            return answer(message);
        },
    };
    const installation = await anInvoiceLeftOpen();
    const logged = anyLineLogged();
    const audited = [];
    const service = paymentLinksOver(installation, { mail });
    const [Controller] = InvoicePaymentLinkModule.forRoot({ guards: [], imports: [] }).controllers;
    const route = new Controller(
        { send: (invoiceId, sentBy) => service.send(invoiceId, sentBy, SENT_AT) },
        {
            actorTagFromRequest: () => OPERATOR,
            logFromRequest: async (_request, ...entry) => audited.push(entry),
        },
        { runWithBypass: (work) => work() },
    );
    const answerOf = await route.send(installation.invoice.id, {}).catch((error) => ({
        status: error.getStatus(),
        body: error.getResponse(),
        said: [error.message, error.stack, String(error.cause)],
    }));
    const [message] = handed;
    return {
        url: message.notice.url,
        token: tokenIn(message),
        logged,
        places: {
            'the answer': answerOf,
            'the audit log': audited,
            'the record of the notices': [...installation.notices.rows.values()],
            'the record of the links': installation.pages.links,
            'the log': logged,
        },
    };
}

/** How many characters of a token next to each other count as part of it. */
const PART = 8;

/** Which of `places` hold `token` or a part of it, by their names. */
const placesHolding = (places, token) =>
    Object.keys(places).filter((name) => holds(places[name], token));

/** Whether `place` holds `token`, or a part of it. */
function holds(place, token, length = PART) {
    const text = JSON.stringify(place);
    for (let from = 0; from + length <= token.length; from += 1) {
        if (text.includes(token.slice(from, from + length))) return true;
    }
    return false;
}

// @requirement SC-SEC-021 — A payment link reveals nothing but where it leads
describe('the token of a payment link', () => {
    clockFrom(FIRST_RUN);
    afterEach(() => mock.restoreAll());

    test('is in nothing the platform keeps, logs or answers where the mail went out', async () => {
        const { token, places } = await sentThrough();

        const { 'the log': _log, ...written } = places;
        for (const [name, place] of Object.entries(written)) {
            assert.notEqual(place.length, 0, `the premise: ${name} says something of the link`);
        }
        assert.deepEqual(placesHolding(places, token), []);
    });

    test('is found by its digest, which is all that is kept of it', async () => {
        const { token, places } = await sentThrough();

        assert.deepEqual(
            places['the record of the links'].map((link) => link.tokenHash),
            [digestOf(token)],
        );
    });

    /** What a mail client says of a message it could not send, the link in it. */
    const said = {
        'in its message': ({ notice }) => new Error(`rejected: ${notice.url}`),
        'in its stack': ({ notice }) => {
            const error = new Error('rejected');
            error.stack = `Error: rejected\n    at send (${notice.url})`;
            return error;
        },
        'in its cause': ({ notice }) =>
            new Error('rejected', { cause: new Error(`550 body was: ${notice.url}`) }),
        'in the cause of its cause': ({ notice }) =>
            new Error('rejected', {
                cause: new Error('smtp', { cause: `550 body was: ${notice.url}` }),
            }),
        'in what is no error': ({ notice }) => `rejected: ${notice.url}`,
        'written as a parameter of another address': ({ notice }) =>
            new Error(`https://mail.example/open?u=${encodeURIComponent(notice.url)}`),
        'with every character of it escaped': (message) =>
            new Error(`rejected: ${escaped(tokenIn(message))}`),
        'escaped twice': (message) =>
            new Error(`rejected: ${encodeURIComponent(escaped(tokenIn(message)))}`),
        'cut off': (message) => new Error(`rejected: ${tokenIn(message).slice(0, 30)}…`),
        'broken over two lines, as a mail body breaks one': (message) =>
            new Error(`${tokenIn(message).slice(0, 5)}=\r\n${tokenIn(message).slice(5)}`),
        'in a body written as base64': ({ notice }) => new Error(inBase64(`Zahlen: ${notice.url}`)),
        'in such a body, a byte further on': ({ notice }) =>
            new Error(inBase64(`Zahlen:  ${notice.url} .`)),
        'in such a body, two bytes further on': ({ notice }) =>
            new Error(inBase64(`Zahlen:   ${notice.url} ..`)),
    };
    /** `text` as a mail body holds it in base64: lines of 76 characters. */
    const inBase64 = (text) =>
        Buffer.from(text)
            .toString('base64')
            .replace(/.{76}/g, (line) => `${line}\r\n`);
    const escaped = (text) =>
        [...text].map((each) => `%${each.charCodeAt(0).toString(16).padStart(2, '0')}`).join('');

    for (const [how, errorOf] of Object.entries(said)) {
        test(`is nowhere where the mail refuses the message with the link ${how}`, async () => {
            const { token, logged, places } = await sentThrough((message) => {
                throw errorOf(message);
            });

            assert.equal(places['the answer'].status, 502);
            const read = decodedTwice(JSON.stringify(logged)).replaceAll('=\\r\\n', '');
            assert.ok(logged.length > 0, 'the premise: the failure is logged');
            assert.equal(holds(read, token), false, read);
            for (const body of read.replaceAll('\\r\\n', '').split(/[^\w+/]+/)) {
                for (const shift of [0, 1, 2, 3]) {
                    const decoded = Buffer.from(body.slice(shift), 'base64').toString('latin1');
                    assert.equal(holds(decoded, token), false, `${body} reads ${decoded}`);
                }
            }
            assert.deepEqual(placesHolding(places, token), []);
        });
    }

    /** `text` with its URL escapes undone twice, where they are well formed. */
    function decodedTwice(text) {
        const once = (value) =>
            value
                .split('%')
                .map((part, at) => {
                    if (at === 0) return part;
                    const code = Number.parseInt(part.slice(0, 2), 16);
                    return Number.isNaN(code)
                        ? `%${part}`
                        : String.fromCharCode(code) + part.slice(2);
                })
                .join('');
        return once(once(text));
    }

    test('is nowhere where the mail refuses the message after the operator was answered', async () => {
        mock.timers.reset();
        mock.timers.enable({ apis: ['Date', 'setTimeout'], now: SENT_AT });
        let refuse;
        let asked;
        const wasAsked = new Promise((resolve) => {
            asked = resolve;
        });
        const sending = sentThrough(
            (message) =>
                new Promise((_resolve, reject) => {
                    refuse = () => reject(new Error(`rejected: ${message.notice.url}`));
                    asked();
                }),
        );
        await wasAsked;
        await new Promise((resolve) => setImmediate(resolve));
        mock.timers.tick(PAYMENT_LINK_MAIL_TIMEOUT_MS);
        const { token, logged, places } = await sending;
        const before = logged.length;

        refuse();
        await new Promise((resolve) => setImmediate(resolve));

        assert.equal(places['the answer'].status, 502);
        assert.ok(logged.length > before, 'the premise: the late failure is logged');
        assert.deepEqual(placesHolding(places, token), []);
    });

    test('leaves the reason the mail gave readable, the recipient out of it', async () => {
        const { logged } = await sentThrough(({ to, notice }) => {
            throw new Error(`550 5.1.1 <${to.toUpperCase()}>: mailbox full, body ${notice.url}`, {
                cause: new Error(`to=${encodeURIComponent(to)} refused by mx1.example`),
            });
        });

        const text = JSON.stringify(logged);
        assert.ok(text.includes('mailbox full'), text);
        assert.ok(text.includes('refused by mx1.example'), text);
        assert.ok(!text.toLowerCase().includes('billing@t1.example'), text);
        assert.ok(!text.toLowerCase().includes('billing%40t1.example'), text);
    });

    /** How many characters of what the mail said are kept, and what stands behind them. */
    const KEPT = 10_000;
    const CUT_OFF = ' [cut off]';

    /** What is logged of a failure whose stack is `stackOf` the message and nothing else. */
    async function loggedOf(stackOf) {
        const { token, logged } = await sentThrough((message) => {
            const error = new Error('rejected');
            error.stack = stackOf(message);
            throw error;
        });
        const text = logged.flat().find((each) => each.startsWith('x'));
        assert.ok(text, 'the premise: the stack is logged');
        return { token, text };
    }

    test('stands in a text kept whole to its bound, and cut off beyond it', async () => {
        const atTheBound = await loggedOf(() => 'x'.repeat(KEPT));
        const beyond = await loggedOf(() => 'x'.repeat(KEPT + 1));

        assert.equal(atTheBound.text, 'x'.repeat(KEPT));
        assert.equal(beyond.text, `${'x'.repeat(KEPT)}${CUT_OFF}`);
    });

    test('leaves no part of itself where the text is cut off within it', async () => {
        for (let from = KEPT - 50; from <= KEPT + 30; from += 5) {
            const { token, text } = await loggedOf(
                (message) => `${'x'.repeat(from)}${tokenIn(message)}${'x'.repeat(100)}`,
            );

            assert.equal(holds(text, token), false, `from ${from}: ${text.slice(from - 5)}`);
            assert.ok(text.length <= KEPT + CUT_OFF.length);
        }
    });

    test('leaves no part of the recipient where the text is cut off within the address', async () => {
        for (const written of [(to) => to, encodeURIComponent]) {
            for (let from = KEPT - 25; from <= KEPT + 25; from += 1) {
                const { text } = await loggedOf(
                    ({ to }) => `${'x'.repeat(from)}${written(to)}${'x'.repeat(100)}`,
                );

                // `billing@…` is the only one of them all with a `b`.
                assert.ok(!text.includes('b'), `from ${from}: ${text.slice(from - 5)}`);
            }
        }
    });

    test('leaves no part of the recipient where a token left out before it draws the cut nearer', async () => {
        for (let from = KEPT - 75; from <= KEPT - 15; from += 1) {
            const { text } = await loggedOf(
                (message) =>
                    `x${tokenIn(message)}${'x'.repeat(from)}${message.to}${'x'.repeat(100)}`,
            );

            assert.ok(!text.includes('b'), `from ${from}: ${text.slice(from - 5)}`);
        }
    });

    test('is out of a text of megabytes, of which no more is read than is kept', async () => {
        const started = performance.now();
        const { token, text } = await loggedOf(({ to, notice }) =>
            `x ${notice.url} <${to}> `.repeat(50_000),
        );

        // Milliseconds where it is cut first; read whole, it holds the process for many seconds.
        assert.ok(performance.now() - started < 5_000, 'the text was read whole');

        assert.equal(holds(text, token), false);
        assert.ok(!text.includes('billing@'), text.slice(-200));
        assert.ok(text.length <= KEPT + CUT_OFF.length);
        assert.ok(text.endsWith(CUT_OFF));
    });

    test('is not said to be tried again: no run sends it', async () => {
        const { logged } = await sentThrough(() => {
            throw new Error('the mail server refused the message');
        });

        const text = JSON.stringify(logged);
        assert.ok(text.includes('nothing sends it again by itself'), text);
        assert.ok(!text.includes('the next run tries again'), text);
    });
});
