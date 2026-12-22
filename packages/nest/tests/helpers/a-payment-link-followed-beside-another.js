// The use of a payment link, beside what else holds the subscriber's account or
// the invoice's chain at the same moment (`SC-ADM-069`): another use of it in
// another process, the mailing of a second link, a payment the gateway reports,
// the join of a returning customer and the operator's write-off. Each waits for the turn the other holds
// and decides on what the other wrote. Run over both shipped adapters against
// PostgreSQL, since only a database shows that they wait — and that a page is
// open once although two processes were asked for it.
//
// `ports` is what `a-payment-link-beside-another.js` takes. The link is mailed
// by the clock the use of it reads.

import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { INVOICE_ERROR_CODES } from '@saasicat/core';

import { InvoicePaymentLinkUseService } from '../../dist/billing/index.js';
import { PaymentGatewayRegistry } from '../../dist/payments/index.js';
import { aMonthToMailALinkFor } from './a-payment-link-beside-another.js';
import {
    SETTINGS,
    aLateSuccess,
    aReturningSubscriber,
    joinOver,
    moneyOf,
    refusalOf,
} from './a-write-off-beside-another.js';
import { PAYMENT_LINK, digestOf, returnedWith } from './invoice-payment-links.js';
import { MAIN_ACCOUNT, ScriptedGateway } from './payments.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const DAY_MS = 24 * 60 * 60_000;
const PAGE = 'https://gateway.example/pay/cs_page_1';
const LINK_SETTINGS = {
    ...SETTINGS,
    payments: { ...SETTINGS.payments, invoicePaymentLink: PAYMENT_LINK },
};

/**
 * A former customer's month invoiced and a link mailed for it, and
 * `followOver(over)`, which follows the link in a process of its own, over the
 * ports `over` names instead of the adapter's.
 */
async function aMonthALinkWasMailedFor(ports) {
    const month = await aMonthToMailALinkFor(ports);
    const gateway = new ScriptedGateway('stripe');
    const token = randomBytes(32).toString('base64url');
    const link = {
        invoiceId: month.invoice.id,
        tokenHash: digestOf(token),
        sentAt: new Date(),
        usableUntil: new Date(Date.now() + 14 * DAY_MS),
        sentBy: 'anna',
    };
    await ports.transactions.run((tx) => ports.links.recordLink(link, tx));
    return {
        ...month,
        gateway,
        followOver: (over = {}) =>
            new InvoicePaymentLinkUseService(
                ports.invoices,
                ports.ledger,
                month.subscribers,
                ports.payments,
                ports.collections,
                over.links ?? ports.links,
                {
                    ask: () =>
                        assert.fail('the gateway was asked about a page that can be paid on'),
                },
                LINK_SETTINGS,
                new PaymentGatewayRegistry(SETTINGS, { [MAIN_ACCOUNT]: gateway }),
                ports.transactions,
                ports.deletions,
            ).follow(token),
        pages: async () =>
            (await ports.links.listPages([month.invoice.id])).map((page) => page.status),
    };
}

/** The link led to `address`, and no page was opened for it. */
async function assertLedToNoPage(month, use, address) {
    const { value, error } = await use.outcome;
    assert.ifError(error);
    assert.equal(value, address);
    assert.deepEqual([month.gateway.pagesOpened, await month.pages()], [[], []]);
}

/**
 * The first use holds the turns, its page not written yet: the second waits,
 * finds the page, and both lead to it. The gateway was asked for one.
 */
export async function assertASecondUseOfALinkWaitsForTheFirst(ports) {
    const month = await aMonthALinkWasMailedFor(ports);
    const writing = stoppedBefore(ports.links, 'openPage');

    const first = followed(month.followOver({ links: writing.port }));
    await untilStopped(writing, first);
    const second = followed(month.followOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(second, 'the second use').finally(writing.goOn);

    const led = [await first.outcome, await second.outcome].map(({ value, error }) => {
        assert.ifError(error);
        return value;
    });
    assert.deepEqual(led, [PAGE, PAGE]);
    assert.equal(month.gateway.pagesOpened.length, 1);
    assert.deepEqual(await month.pages(), ['OPEN']);
}

/**
 * Five uses at once, each in a process of its own: one page. No more, because
 * these processes share the one connection pool of the test.
 */
export async function assertManyUsesOfALinkOpenOnePage(ports) {
    const month = await aMonthALinkWasMailedFor(ports);

    const led = await Promise.all(Array.from({ length: 5 }, () => month.followOver()));

    assert.deepEqual(new Set(led), new Set([PAGE]));
    assert.equal(month.gateway.pagesOpened.length, 1);
    assert.deepEqual(await month.pages(), ['OPEN']);
}

/** A late success holds the chain, its attempt not settled yet: the use waits, and reads the invoice as paid. */
export async function assertAUseOfALinkWaitsForAPayment(ports) {
    const month = await aMonthALinkWasMailedFor(ports);
    const paymentOver = await aLateSuccess(ports, month);
    const settling = stoppedBefore(ports.collections, 'recordOutcome');

    const payment = followed(paymentOver(settling.port));
    await untilStopped(settling, payment);
    const use = followed(month.followOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(use, 'the use').finally(settling.goOn);

    assert.ifError((await payment.outcome).error);
    await assertLedToNoPage(month, use, returnedWith('paid'));
    assert.equal((await moneyOf(ports, month)).owed, 0);
}

/** A join gives the former customer a live tenant, holding both accounts: the use waits, and leads to no page. */
export async function assertAUseOfALinkWaitsForAJoin(ports) {
    const month = await aMonthALinkWasMailedFor(ports);
    const returning = await aReturningSubscriber(month);
    const joining = stoppedBefore(ports.joins, 'join');

    const join = followed(joinOver(ports, joining.port, returning.id, month.subscriber.id));
    await untilStopped(joining, join);
    const use = followed(month.followOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(use, 'the use').finally(joining.goOn);

    assert.ifError((await join.outcome).error);
    await assertLedToNoPage(month, use, returnedWith('not-payable'));
}

/**
 * The use holds the turns, its page not written yet: the mailing of another link
 * waits, and is mailed beside the page.
 */
export async function assertAPaymentLinkWaitsForTheUseOfAnother(ports) {
    const month = await aMonthALinkWasMailedFor(ports);
    const writing = stoppedBefore(ports.links, 'openPage');

    const use = followed(month.followOver({ links: writing.port }));
    await untilStopped(writing, use);
    const sending = followed(month.sendOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(sending, 'the sending').finally(writing.goOn);

    assert.deepEqual(await use.outcome, { value: PAGE });
    assert.ifError((await sending.outcome).error);
    assert.deepEqual([month.mailed.length, await month.pages()], [1, ['OPEN']]);
}

/** The mailing of another link holds the turns, its row not written yet: the use waits, and leads to its page. */
export async function assertAUseOfALinkWaitsForTheMailingOfAnother(ports) {
    const month = await aMonthALinkWasMailedFor(ports);
    const writing = stoppedBefore(ports.links, 'recordLink');

    const sending = followed(month.sendOver({ links: writing.port }));
    await untilStopped(writing, sending);
    const use = followed(month.followOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(use, 'the use').finally(writing.goOn);

    assert.ifError((await sending.outcome).error);
    assert.deepEqual(await use.outcome, { value: PAGE });
    assert.deepEqual(await month.pages(), ['OPEN']);
}

/**
 * The use holds the turns, its page not written yet: the write-off waits, and is
 * refused for the page somebody is about to pay on.
 */
export async function assertAWriteOffWaitsForAUseOfALink(ports) {
    const month = await aMonthALinkWasMailedFor(ports);
    const writing = stoppedBefore(ports.links, 'openPage');

    const use = followed(month.followOver({ links: writing.port }));
    await untilStopped(writing, use);
    const writeOff = followed(month.writeOffOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(writeOff, 'the write-off').finally(writing.goOn);

    assert.deepEqual(await use.outcome, { value: PAGE });
    const [status, code] = refusalOf(await writeOff.outcome);
    assert.deepEqual(
        [status, code],
        [409, INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN],
    );
    assert.deepEqual([await month.entries(), await month.pages()], [[], ['OPEN']]);
}

/** The write-off holds the turns: the use waits, and leads to no page of an invoice written off. */
export async function assertAUseOfALinkWaitsForAWriteOff(ports) {
    const month = await aMonthALinkWasMailedFor(ports);
    const writing = stoppedBefore(ports.payments, 'recordWriteOffEntry');

    const writeOff = followed(month.writeOffOver({ payments: writing.port }));
    await untilStopped(writing, writeOff);
    const use = followed(month.followOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(use, 'the use').finally(writing.goOn);

    assert.ifError((await writeOff.outcome).error);
    await assertLedToNoPage(month, use, returnedWith('not-payable'));
}
