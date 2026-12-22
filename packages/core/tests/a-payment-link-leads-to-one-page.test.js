// Where following a payment link leads, decided on what was read of its
// invoice: 59.00 € open, the link sent on 15 December 2026 and usable to the
// end of the 29th in Berlin.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    PAYMENT_PAGE_ASK_INTERVAL_MS,
    PAYMENT_PAGE_OPENING_LEASE_MS,
    PAYMENT_PAGE_OPEN_TIMEOUT_MS,
    PAYMENT_PAGE_RETRY_AFTER_MS,
    collectionAttemptKey,
    invoicePaymentPageKeyOf,
    isInvoicePaymentPageKey,
    isPayablePage,
    livePageOf,
    mayAskAboutPage,
    pageVerdict,
} from '../dist/index.js';

const NOW = new Date('2026-12-18T13:02:00.000Z');
const USABLE_UNTIL = new Date('2026-12-29T23:00:00.000Z');
const DAY = 24 * 60 * 60_000;

/** The moment `ms` after `NOW`, or before it. */
const at = (ms) => new Date(NOW.getTime() + ms);
/** The moment `ms` after `moment`. */
const after = (moment, ms) => new Date(moment.getTime() + ms);

const page = (seq, fields) => ({
    id: `page-${seq}`,
    invoiceId: 'invoice-1',
    seq,
    attemptKey: invoicePaymentPageKeyOf('invoice-1', seq),
    gatewayAccount: 'stripe-main',
    provider: 'stripe',
    amount: 59,
    currency: 'EUR',
    openedAt: at(-60_000),
    askedAt: null,
    paymentRef: null,
    paymentMethodType: null,
    pageRef: `cs_${seq}`,
    url: `https://pay.example/cs_${seq}`,
    payableUntil: at(DAY),
    resolvedAt: null,
    ...fields,
});
const unopened = { pageRef: null, url: null, payableUntil: null };
const opening = (seq, openedAt) => page(seq, { status: 'OPENING', openedAt, ...unopened });
const open = (seq, fields) => page(seq, { status: 'OPEN', ...fields });
const pending = (seq) => page(seq, { status: 'PENDING', paymentRef: 'pi_1' });
const paid = (seq) =>
    page(seq, { status: 'PAID', paymentRef: 'pi_1', paymentMethodType: 'card', resolvedAt: NOW });
const ended = (seq) => page(seq, { status: 'ENDED', resolvedAt: at(-1000) });
const failed = (seq, resolvedAt) => page(seq, { status: 'FAILED', resolvedAt, ...unopened });

/** What was read of an invoice that owes 59.00 € and that nothing collects. */
const reading = ({ invoice, ...rest } = {}) => ({
    linkUsableUntil: USABLE_UNTIL,
    invoice: { id: 'invoice-1', cancelled: false, owed: 59, ...invoice },
    writeOffs: [],
    deletionUnderWay: false,
    tenantLive: false,
    collectionUnderWay: false,
    pages: [],
    foundOpen: null,
    ...rest,
});
const verdictOn = (state, now = NOW) => pageVerdict(reading(state), now);

const opens = (amount, abandoned = null) => ({ kind: 'open', amount, abandoned });
const says = (state) => ({ kind: 'state', state });

describe('a link to an invoice nobody has a page for', () => {
    test('opens one over what the invoice owes', () => {
        assert.deepEqual(verdictOn({}), opens(59));
    });

    test('opens one over what is still pursued of it, where part of it is written off', () => {
        const writeOffs = [{ kind: 'WRITE_OFF', amount: 39 }];
        assert.deepEqual(verdictOn({ writeOffs }), opens(20));
    });
});

describe('a link to an invoice with a live page', () => {
    test('leads to the page that can be paid on', () => {
        assert.deepEqual(verdictOn({ pages: [open(1)] }), { kind: 'redirect', pageId: 'page-1' });
    });

    test('leads to the live page past the ones before it', () => {
        const pages = [ended(1), failed(2, at(-DAY)), open(3)];
        assert.deepEqual(verdictOn({ pages }), { kind: 'redirect', pageId: 'page-3' });
    });

    test('waits for the page somebody else is opening', () => {
        const pages = [opening(1, at(-1000))];
        assert.deepEqual(verdictOn({ pages }), { kind: 'wait', pageId: 'page-1' });
    });

    test('says a payment is on its way where one was made on the page', () => {
        assert.deepEqual(verdictOn({ pages: [pending(1)] }), says('pending'));
    });
});

describe('a page whose time is over', () => {
    const over = (fields) => [open(1, { payableUntil: NOW, ...fields })];

    test('can be paid on to the last moment before its end, and not at it', () => {
        assert.equal(isPayablePage(open(1, { payableUntil: at(1) }), NOW), true);
        assert.equal(isPayablePage(open(1, { payableUntil: NOW }), NOW), false);
        assert.deepEqual(verdictOn({ pages: [open(1, { payableUntil: at(1) })] }), {
            kind: 'redirect',
            pageId: 'page-1',
        });
        assert.deepEqual(verdictOn({ pages: over() }), { kind: 'ask', pageId: 'page-1' });
    });

    test('is asked about once a minute at most, and says it is unavailable between', () => {
        const askedAgo = (ms) => over({ askedAt: at(-ms) });
        assert.deepEqual(
            verdictOn({ pages: askedAgo(PAYMENT_PAGE_ASK_INTERVAL_MS - 1) }),
            says('unavailable'),
        );
        assert.deepEqual(verdictOn({ pages: askedAgo(PAYMENT_PAGE_ASK_INTERVAL_MS) }), {
            kind: 'ask',
            pageId: 'page-1',
        });
        assert.equal(mayAskAboutPage({ askedAt: null }, NOW), true);
    });

    test('is led to all the same where the gateway answered that it is still open', () => {
        const pages = over({ askedAt: NOW });
        assert.deepEqual(verdictOn({ pages, foundOpen: 'page-1' }), {
            kind: 'redirect',
            pageId: 'page-1',
        });
        assert.deepEqual(verdictOn({ pages, foundOpen: 'page-2' }), says('unavailable'));
    });

    test('gives way to a new one over what is pursued now, once the gateway said it ended', () => {
        assert.deepEqual(verdictOn({ invoice: { owed: 39 }, pages: [ended(1)] }), opens(39));
    });

    test('leads nowhere but to paid, where the gateway found a payment on it', () => {
        assert.deepEqual(verdictOn({ invoice: { owed: 0 }, pages: [paid(1)] }), says('paid'));
    });
});

describe('a page the gateway did not open', () => {
    test('is followed by another a minute later, and not before', () => {
        const refusedAgo = (ms) => ({ pages: [failed(1, at(-ms))] });
        assert.deepEqual(
            verdictOn(refusedAgo(PAYMENT_PAGE_RETRY_AFTER_MS - 1)),
            says('unavailable'),
        );
        assert.deepEqual(verdictOn(refusedAgo(PAYMENT_PAGE_RETRY_AFTER_MS)), opens(59));
    });

    test('holds nothing back once a later page ended', () => {
        const pages = [ended(2), failed(1, at(-1))];
        assert.deepEqual(verdictOn({ pages }), opens(59));
    });

    test('is given up once its answer has been awaited for the whole lease, and not before', () => {
        const openedAgo = (ms) => [opening(1, at(-ms))];
        const awaited = openedAgo(PAYMENT_PAGE_OPENING_LEASE_MS - 1);
        const abandoned = openedAgo(PAYMENT_PAGE_OPENING_LEASE_MS);
        assert.equal(livePageOf(awaited, NOW)?.id, 'page-1');
        assert.deepEqual(verdictOn({ pages: awaited }), { kind: 'wait', pageId: 'page-1' });
        assert.equal(livePageOf(abandoned, NOW), null);
        assert.deepEqual(verdictOn({ pages: abandoned }), opens(59, 'page-1'));
    });

    test('is never given up while somebody may still wait for it', () => {
        assert.ok(PAYMENT_PAGE_OPEN_TIMEOUT_MS < PAYMENT_PAGE_OPENING_LEASE_MS);
    });
});

describe('a link to an invoice whose subscriber came back, or whose tenant is being deleted', () => {
    const states = {
        'a live tenant': { tenantLive: true },
        'a deletion': { deletionUnderWay: true },
    };

    for (const [what, state] of Object.entries(states)) {
        test(`beside ${what} leads to the page that is open already, by which alone it can be paid`, () => {
            const toThePage = { kind: 'redirect', pageId: 'page-1' };
            assert.deepEqual(verdictOn({ ...state, pages: [open(1)] }), toThePage);
            const over = [open(1, { payableUntil: NOW, askedAt: NOW })];
            assert.deepEqual(verdictOn({ ...state, pages: over }), says('unavailable'));
            assert.deepEqual(verdictOn({ ...state, pages: over, foundOpen: 'page-1' }), toThePage);
        });

        test(`beside ${what} waits for the one being opened, and asks about one whose time is over`, () => {
            assert.deepEqual(verdictOn({ ...state, pages: [opening(1, at(-1000))] }), {
                kind: 'wait',
                pageId: 'page-1',
            });
            assert.deepEqual(verdictOn({ ...state, pages: [open(1, { payableUntil: NOW })] }), {
                kind: 'ask',
                pageId: 'page-1',
            });
        });
    }
});

// The invoice of the link replaces `invoice-0`, cancelled since, whose pages
// a payment can still come from: that payment settles the replacement.
describe('a link to an invoice beside the pages of another of its chain', () => {
    const NONE = 'no page';
    const OVER = 'OPEN, its time over';
    const ASKED = 'OPEN, its time over, asked about a moment ago';
    const LEFT = 'OPENING, given up';
    const pagesBy = {
        [NONE]: () => [],
        OPENING: () => [opening(1, at(-1000))],
        [LEFT]: () => [opening(1, at(-DAY))],
        OPEN: () => [open(1)],
        [OVER]: () => [open(1, { payableUntil: NOW })],
        [ASKED]: () => [open(1, { payableUntil: NOW, askedAt: NOW })],
        PENDING: () => [pending(1)],
        PAID: () => [paid(1)],
        ENDED: () => [ended(1)],
        FAILED: () => [failed(1, at(-1))],
    };
    const ofAnother = (standing) =>
        pagesBy[standing]().map((each) => ({ ...each, id: 'other-1', invoiceId: 'invoice-0' }));

    const own = (kind) => ({ kind, pageId: 'page-1' });
    const other = { kind: 'ask', pageId: 'other-1' };
    /** Where the invoice's own page leads whatever the other's is, but for a payment on its way. */
    const byItsOwn = {
        OPENING: own('wait'),
        OPEN: own('redirect'),
        [OVER]: own('ask'),
        [ASKED]: says('unavailable'),
        PENDING: says('pending'),
    };
    /** Where a live page of the other invoice leads, where the link's own has none. */
    const byTheOther = {
        OPENING: says('unavailable'),
        OPEN: says('unavailable'),
        [OVER]: other,
        [ASKED]: says('unavailable'),
    };
    /** Where the link leads with no live page in the chain. */
    const byNeither = {
        [NONE]: opens(59),
        [LEFT]: opens(59, 'page-1'),
        PAID: opens(59),
        ENDED: opens(59),
        FAILED: says('unavailable'),
    };

    for (const mine of Object.keys(pagesBy)) {
        for (const theirs of Object.keys(pagesBy)) {
            test(`its own ${mine}, the other’s ${theirs}`, () => {
                const expected =
                    theirs === 'PENDING'
                        ? says('pending')
                        : (byItsOwn[mine] ?? byTheOther[theirs] ?? byNeither[mine]);
                const pages = [...ofAnother(theirs), ...pagesBy[mine]()];
                assert.deepEqual(verdictOn({ pages }), expected);
            });
        }
    }

    test('never leads to the other’s page, found open past its time or not', () => {
        const pages = ofAnother(ASKED);
        assert.deepEqual(verdictOn({ pages, foundOpen: 'other-1' }), says('unavailable'));
    });

    test('says so to a subscriber that came back, whom no new page is opened for', () => {
        assert.deepEqual(
            verdictOn({ tenantLive: true, pages: ofAnother('OPEN') }),
            says('not-payable'),
        );
    });
});

describe('a link to an invoice that cannot be paid by it', () => {
    const refused = says('not-payable');

    test('says so for a cancelled invoice, whatever page it has', () => {
        const invoice = { cancelled: true, owed: 0 };
        assert.deepEqual(verdictOn({ invoice }), refused);
        assert.deepEqual(verdictOn({ invoice, pages: [open(1)] }), refused);
    });

    test('says so for one written off for all it owes, and not for one that was paid', () => {
        const writeOffs = [{ kind: 'WRITE_OFF', amount: 59 }];
        assert.deepEqual(verdictOn({ writeOffs }), refused);
        const takenBack = [...writeOffs, { kind: 'TAKEN_BACK', amount: 59 }];
        assert.deepEqual(verdictOn({ invoice: { owed: 0 }, writeOffs: takenBack }), says('paid'));
    });

    test('says so once the subscriber has a tenant again, or a deletion has begun', () => {
        assert.deepEqual(verdictOn({ tenantLive: true }), refused);
        assert.deepEqual(verdictOn({ deletionUnderWay: true }), refused);
        for (const settled of [ended(1), failed(1, at(-1)), opening(1, at(-DAY))]) {
            assert.deepEqual(verdictOn({ tenantLive: true, pages: [settled] }), refused);
        }
    });

    test('says so from the moment the link ends, and not the moment before', () => {
        assert.deepEqual(verdictOn({}, after(USABLE_UNTIL, -1)), opens(59));
        assert.deepEqual(verdictOn({}, USABLE_UNTIL), refused);
    });

    test('says no more than that past the link’s end, of an invoice paid or being paid too', () => {
        assert.deepEqual(verdictOn({ invoice: { owed: 0 } }, USABLE_UNTIL), refused);
        assert.deepEqual(verdictOn({ pages: [pending(1)] }, USABLE_UNTIL), refused);
        assert.deepEqual(verdictOn({ pages: [open(1)] }, USABLE_UNTIL), refused);
    });
});

describe('money for the invoice', () => {
    test('is said to have arrived, by whatever way it came', () => {
        assert.deepEqual(verdictOn({ invoice: { owed: 0 } }), says('paid'));
        assert.deepEqual(verdictOn({ invoice: { owed: 0 }, tenantLive: true }), says('paid'));
    });

    test('is said to be on its way before anything says that the invoice cannot be paid', () => {
        assert.deepEqual(verdictOn({ collectionUnderWay: true }), says('pending'));
        assert.deepEqual(
            verdictOn({ collectionUnderWay: true, pages: [open(1)] }),
            says('pending'),
        );
        assert.deepEqual(verdictOn({ tenantLive: true, pages: [pending(1)] }), says('pending'));
    });
});

describe('the key of a page', () => {
    test('names its invoice and which page of it', () => {
        assert.equal(invoicePaymentPageKeyOf('invoice-1', 2), 'saasicat:page:invoice-1:2');
        for (const seq of [0, -1, 1.5]) {
            assert.throws(() => invoicePaymentPageKeyOf('invoice-1', seq), RangeError);
        }
    });

    test('is told from a collection attempt’s', () => {
        assert.equal(isInvoicePaymentPageKey(invoicePaymentPageKeyOf('invoice-1', 1)), true);
        assert.equal(isInvoicePaymentPageKey(collectionAttemptKey('invoice-1', 1)), false);
    });
});
