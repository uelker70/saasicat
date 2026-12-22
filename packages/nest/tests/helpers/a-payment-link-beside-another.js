// The mailing of a payment link, beside what else holds the subscriber's
// account or the invoice's chain at the same moment (`SC-ADM-069`): the join of
// a returning customer, a payment the gateway reports, a second link, and the
// operator's write-off. Each waits for the turn the other holds and decides on
// what the other wrote. Run
// over both shipped adapters against PostgreSQL, since only a database shows
// that they wait — and that the link, whose row refers to an invoice the
// sending holds, is written on the transaction that holds it.
//
// `ports` is what `a-write-off-beside-another.js` takes, and `links` and
// `notices`.

import assert from 'node:assert/strict';

import { INVOICE_ERROR_CODES } from '@saasicat/core';

import { InvoicePaymentLinkService } from '../../dist/billing/index.js';
import {
    AT,
    CONTACT,
    LEFT,
    SETTINGS,
    aLateSuccess,
    aReturningSubscriber,
    accountsHeld,
    anInvoicedMonth,
    joinOver,
    refusalOf,
} from './a-write-off-beside-another.js';
import { PAYMENT_LINK } from './invoice-payment-links.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const OPERATOR = 'anna';

/**
 * A month invoiced, `sendOver(over)`, which mails a link for it over the ports
 * `over` names instead of the adapter's — `over.handedOn` is what the mail waits
 * for —, and `mailed`, whom each was mailed to.
 */
export async function aMonthToMailALinkFor(ports, { former = true } = {}) {
    const month = await anInvoicedMonth(ports, { former });
    const mailed = [];
    return {
        ...month,
        mailed,
        sendOver: (over = {}) =>
            new InvoicePaymentLinkService(
                ports.invoices,
                over.ledger ?? ports.ledger,
                month.subscribers,
                ports.payments,
                ports.collections,
                over.links ?? ports.links,
                ports.notices,
                {
                    tell: async ({ to }) => {
                        await over.handedOn;
                        mailed.push(to);
                    },
                },
                {
                    ...SETTINGS,
                    payments: { ...SETTINGS.payments, invoicePaymentLink: PAYMENT_LINK },
                },
                ports.transactions,
                ports.deletions,
                null,
            ).send(month.invoice.id, OPERATOR, AT),
        /** The links of the invoice as they are kept, each with whether its mail went out. */
        async links() {
            const notices = await ports.notices.listForSubscription(month.invoice.subscriptionId);
            const delivered = notices.filter((notice) => notice.deliveredAt !== null);
            return (await ports.links.listLinks([month.invoice.id])).map((link) => [
                link.id,
                delivered.some((notice) => notice.subject === link.id),
            ]);
        },
    };
}

/** Refused for the live tenant a join gave the subscriber, nothing written or mailed. */
async function assertRefusedForTheTenant(month, sending) {
    assert.deepEqual(refusalOf(await sending.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE,
        { number: month.invoice.number },
    ]);
    assert.deepEqual([await month.links(), month.mailed], [[], []]);
}

/**
 * A join gives the former customer a live tenant, holding both subscribers, its
 * rows not moved yet: the sending waits, and is refused for the tenant the join
 * gave.
 */
export async function assertAPaymentLinkWaitsForAJoin(ports) {
    const month = await aMonthToMailALinkFor(ports);
    const returning = await aReturningSubscriber(month);
    const joining = stoppedBefore(ports.joins, 'join');

    const join = followed(joinOver(ports, joining.port, returning.id, month.subscriber.id));
    await untilStopped(joining, join);
    const sending = followed(month.sendOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(sending, 'the sending').finally(joining.goOn);

    assert.ifError((await join.outcome).error);
    await assertRefusedForTheTenant(month, sending);
}

/**
 * The sending holds the former customer's account, its link not written yet: the
 * join waits, and gives the customer a live tenant beside a link that was mailed.
 */
export async function assertAJoinWaitsForAPaymentLink(ports) {
    const month = await aMonthToMailALinkFor(ports);
    const returning = await aReturningSubscriber(month);
    const writing = stoppedBefore(ports.links, 'recordLink');

    const sending = followed(month.sendOver({ links: writing.port }));
    await untilStopped(writing, sending);
    const join = followed(joinOver(ports, ports.joins, returning.id, month.subscriber.id));
    // Let through either way, or its transaction would stay open.
    await assertWaits(join, 'the join').finally(writing.goOn);

    const { value: sent, error } = await sending.outcome;
    assert.ifError(error);
    assert.ifError((await join.outcome).error);
    assert.deepEqual(
        [await month.links(), month.mailed],
        [[[sent.link.id, true]], [CONTACT.invoiceEmail]],
    );
    assert.equal((await ports.subscribers.findById(month.subscriber.id)).tenantId, 't2');
}

/**
 * The invoice is the returning customer's new subscriber's, and a join moves it
 * to the former one while the sending waits for the account it read: the sending
 * takes the turn of the account the invoice stands in now, once, and is refused
 * for that subscriber's live tenant.
 */
export async function assertAPaymentLinkTakesTheTurnOfTheAccountAJoinMovedTheInvoiceTo(ports) {
    const month = await aMonthToMailALinkFor(ports, { former: false });
    const former = await month.subscribers.createForTenant('t0', {
        legalName: 'Fahrschule Weber',
        ...CONTACT,
    });
    assert.equal(await ports.subscribers.unlinkTenant('t0', LEFT), true);
    const joining = stoppedBefore(ports.joins, 'join');
    const turns = accountsHeld(ports.ledger);

    const join = followed(joinOver(ports, joining.port, month.subscriber.id, former.id));
    await untilStopped(joining, join);
    const sending = followed(month.sendOver({ ledger: turns.ledger }));
    // Let through either way, or its transaction would stay open.
    await assertWaits(sending, 'the sending').finally(joining.goOn);

    assert.ifError((await join.outcome).error);
    await assertRefusedForTheTenant(month, sending);
    assert.deepEqual(turns.held, [month.subscriber.id, former.id]);
}

/**
 * A late success holds the invoice's chain, its attempt not settled yet: the
 * sending waits, and is refused for an invoice the payment settled.
 */
export async function assertAPaymentLinkWaitsForAPayment(ports) {
    const month = await aMonthToMailALinkFor(ports);
    const paymentOver = await aLateSuccess(ports, month);
    const settling = stoppedBefore(ports.collections, 'recordOutcome');

    const payment = followed(paymentOver(settling.port));
    await untilStopped(settling, payment);
    const sending = followed(month.sendOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(sending, 'the sending').finally(settling.goOn);

    assert.ifError((await payment.outcome).error);
    assert.deepEqual(refusalOf(await sending.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
        { number: month.invoice.number },
    ]);
    assert.deepEqual([await month.links(), month.mailed], [[], []]);
}

/** The first link holds the turns: the second waits, and is written and mailed beside it. */
export async function assertASecondPaymentLinkWaitsForTheFirst(ports) {
    const month = await aMonthToMailALinkFor(ports);
    const writing = stoppedBefore(ports.links, 'recordLink');

    const first = followed(month.sendOver({ links: writing.port }));
    await untilStopped(writing, first);
    const second = followed(month.sendOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(second, 'the second link').finally(writing.goOn);

    const sent = [await first.outcome, await second.outcome].map(({ value, error }) => {
        assert.ifError(error);
        return value.link.id;
    });
    const links = await month.links();
    assert.deepEqual(links.map(([id]) => id).sort(), sent.sort());
    assert.deepEqual(
        links.map(([, delivered]) => delivered),
        [true, true],
    );
}

/**
 * The sending holds the turns, its link not written yet: the write-off waits,
 * and finds a link nobody was mailed yet, which does not hold it up.
 */
export async function assertAWriteOffWaitsForAPaymentLink(ports) {
    const month = await aMonthToMailALinkFor(ports);
    const writing = stoppedBefore(ports.links, 'recordLink');
    const mail = Promise.withResolvers();

    const sending = followed(month.sendOver({ links: writing.port, handedOn: mail.promise }));
    await untilStopped(writing, sending);
    const writeOff = followed(month.writeOffOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(writeOff, 'the write-off').finally(writing.goOn);

    // Handed on either way, or the sending would wait for it for good.
    const { error } = await writeOff.outcome.finally(mail.resolve);
    assert.ifError(error);
    assert.ifError((await sending.outcome).error);
    assert.deepEqual(await month.entries(), [['WRITE_OFF', month.invoice.totalGross]]);
}

/** The write-off holds the turns: the sending waits, and is refused for an invoice written off. */
export async function assertAPaymentLinkWaitsForAWriteOff(ports) {
    const month = await aMonthToMailALinkFor(ports);
    const writing = stoppedBefore(ports.payments, 'recordWriteOffEntry');

    const writeOff = followed(month.writeOffOver({ payments: writing.port }));
    await untilStopped(writing, writeOff);
    const sending = followed(month.sendOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(sending, 'the sending').finally(writing.goOn);

    assert.ifError((await writeOff.outcome).error);
    assert.deepEqual(refusalOf(await sending.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
        { number: month.invoice.number },
    ]);
    assert.deepEqual([await month.links(), month.mailed], [[], []]);
}

/** A link that was mailed, as the adapter keeps it and its notice, keeps the invoice from being written off. */
export async function assertAMailedPaymentLinkHoldsUpAWriteOff(ports) {
    const month = await aMonthToMailALinkFor(ports);
    const { usableThrough } = await month.sendOver();

    const writeOff = followed(month.writeOffOver());

    assert.deepEqual(refusalOf(await writeOff.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE,
        { number: month.invoice.number, through: usableThrough },
    ]);
    assert.deepEqual(await month.entries(), []);
}
