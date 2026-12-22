// A payment made on a page at the gateway, beside what else holds the turn of
// the invoice's chain at the same moment: the same payment reported twice, the
// operator's write-off, the cancellation of the invoice; and a page opened
// beside a tenant who pays now, or the run that collects; and the payment taken
// back, reported twice. Each waits for the
// turn the other holds and decides on what the other wrote, and the row of the
// page is written last, so none of them holds what the other waits for. Run over
// both shipped adapters against PostgreSQL, since only a database shows that
// they wait. Only a database shows either that what the subscriber is told of a
// payment taken back is written with the reversal, or not at all.
//
// `ports` is what `a-write-off-beside-another.js` takes, `links` and `notices`
// included.

import assert from 'node:assert/strict';

import { INVOICE_ERROR_CODES, PAYMENT_PAGE_GIVEN_UP_AFTER_MS, toCents } from '@saasicat/core';

import {
    InvoiceCollectionService,
    InvoicePaymentPageInquiry,
    InvoicePaymentService,
    WriteOffTakingBackService,
} from '../../dist/billing/index.js';
import { PaymentGatewayRegistry } from '../../dist/payments/index.js';
import {
    AT,
    LEFT,
    SETTINGS,
    anInvoicedMonth,
    moneyOf,
    refusalOf,
} from './a-write-off-beside-another.js';
import { reversalReported } from './money-events.js';
import { MAIN_ACCOUNT, ScriptedGateway } from './payments.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const DAY_MS = 24 * 60 * 60_000;

/** The payment of the whole invoice made on its page, as the gateway reports it. */
const paidOn = (month) => ({
    status: 'succeeded',
    paymentRef: 'pi_page',
    amountCents: toCents(month.invoice.totalGross),
    currency: 'EUR',
    paymentMethodType: 'card',
});

const opened = (ports, page, payableUntil) =>
    ports.links.recordOpened(page.id, {
        pageRef: 'cs_1',
        url: 'https://gateway.example/pay/cs_1',
        payableUntil,
    });

const newPageOf = (month) => ({
    invoiceId: month.invoice.id,
    gatewayAccount: MAIN_ACCOUNT,
    provider: 'stripe',
    amount: month.invoice.totalGross,
    currency: 'EUR',
    at: LEFT,
});

/** Records payments over `ports`, the pages in `links`. */
function moneyServiceOver(ports, links, gateways) {
    return new InvoicePaymentService(
        ports.collections,
        ports.payments,
        new WriteOffTakingBackService(ports.invoices, ports.payments, SETTINGS),
        gateways,
        null,
        null,
        null,
        null,
        links,
        ports.invoices,
    );
}

const gatewaysOf = (gateway = new ScriptedGateway('stripe')) =>
    new PaymentGatewayRegistry(SETTINGS, { [MAIN_ACCOUNT]: gateway });

/**
 * A month invoiced to a former customer, a page of it open until
 * `payableUntil`, and `reportOver(links)`, which records the payment made on it: what the
 * gateway's callback runs, in a transaction of its own.
 */
async function aMonthPaidOnAPage(
    ports,
    { former = true, payableUntil = new Date(Date.now() + DAY_MS) } = {},
) {
    const month = await anInvoicedMonth(ports, { former });
    const page = await ports.transactions.run((tx) => ports.links.openPage(newPageOf(month), tx));
    assert.equal(await opened(ports, page, payableUntil), true);
    return {
        ...month,
        page,
        reportOver: (links = ports.links) => {
            const money = moneyServiceOver(ports, links, gatewaysOf());
            return ports.transactions.run((tx) => money.recordPageOutcome(page, paidOn(month), tx));
        },
        pageStatus: async () => (await ports.links.listPages([month.invoice.id]))[0].status,
    };
}

/** The open credits of the invoice's subscriber. */
const creditsOf = async (ports, month) =>
    (await ports.payments.listCredits(month.subscriber.id)).map((credit) => credit.open);

/**
 * The first report holds the chain, the page not written yet: the second
 * waits, finds the payment recorded, and records nothing.
 */
export async function assertASecondReportOfAPaymentWaitsForTheFirst(ports) {
    const month = await aMonthPaidOnAPage(ports);
    const settling = stoppedBefore(ports.links, 'resolvePage');

    const first = followed(month.reportOver(settling.port));
    await untilStopped(settling, first);
    const second = followed(month.reportOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(second, 'the second report').finally(settling.goOn);

    const recorded = [await first.outcome, await second.outcome].map(({ value, error }) => {
        assert.ifError(error);
        return [value.settled, value.payment !== null];
    });
    assert.deepEqual(recorded, [
        [true, true],
        [false, false],
    ]);
    assert.deepEqual(await moneyOf(ports, month), { owed: 0, paid: [month.invoice.totalGross] });
    assert.deepEqual(await creditsOf(ports, month), []);
    assert.equal(await month.pageStatus(), 'PAID');
}

/** The payment holds the chain: the write-off waits, and is refused for an invoice paid. */
export async function assertAWriteOffWaitsForAPagePayment(ports) {
    const month = await aMonthPaidOnAPage(ports);
    const settling = stoppedBefore(ports.links, 'resolvePage');

    const payment = followed(month.reportOver(settling.port));
    await untilStopped(settling, payment);
    const writeOff = followed(month.writeOffOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(writeOff, 'the write-off').finally(settling.goOn);

    assert.ifError((await payment.outcome).error);
    assert.deepEqual(refusalOf(await writeOff.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
        { number: month.invoice.number },
    ]);
    assert.deepEqual(await month.entries(), []);
    assert.deepEqual(await moneyOf(ports, month), { owed: 0, paid: [month.invoice.totalGross] });
    assert.equal(await month.pageStatus(), 'PAID');
}

/**
 * The gateway said that nobody paid on the page, and the write-off holds the
 * turns: a payment made there after all waits, and takes back what was written
 * off.
 */
export async function assertAPagePaymentWaitsForAWriteOff(ports) {
    const month = await aMonthPaidOnAPage(ports);
    const nobodyPaid = { status: 'ENDED', paymentRef: null };
    assert.equal(await ports.links.resolvePage(month.page.id, nobodyPaid, LEFT), true);
    const writing = stoppedBefore(ports.payments, 'recordWriteOffEntry');

    const writeOff = followed(month.writeOffOver({ payments: writing.port }));
    await untilStopped(writing, writeOff);
    const payment = followed(month.reportOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(payment, 'the payment').finally(writing.goOn);

    assert.ifError((await writeOff.outcome).error);
    assert.ifError((await payment.outcome).error);
    assert.deepEqual(await month.entries(), [
        ['WRITE_OFF', month.invoice.totalGross],
        ['TAKEN_BACK', month.invoice.totalGross],
    ]);
    assert.deepEqual(await moneyOf(ports, month), { owed: 0, paid: [month.invoice.totalGross] });
    assert.equal(await month.pageStatus(), 'PAID');
}

/**
 * The time of the page is over and nobody reported the payment made on it: the
 * write-off has the gateway asked before it takes the turns — the payment that
 * is recorded then takes them too, and would wait for the write-off for good —
 * and is refused for an invoice paid.
 */
export async function assertAWriteOffRecordsAPaymentNobodyReportedFirst(ports) {
    const month = await aMonthPaidOnAPage(ports, { payableUntil: LEFT });
    const gateway = new ScriptedGateway('stripe');
    gateway.pageAnswers.set('cs_1', paidOn(month));
    const gateways = gatewaysOf(gateway);
    const inquiry = new InvoicePaymentPageInquiry(
        ports.links,
        moneyServiceOver(ports, ports.links, gateways),
        gateways,
        ports.transactions,
        null,
    );

    const writeOff = followed(month.writeOffOver({ inquiry }));

    assert.deepEqual(refusalOf(await writeOff.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
        { number: month.invoice.number },
    ]);
    assert.equal(gateway.askedPages.length, 1);
    assert.deepEqual(await month.entries(), []);
    assert.deepEqual(await moneyOf(ports, month), { owed: 0, paid: [month.invoice.totalGross] });
    assert.equal(await month.pageStatus(), 'PAID');
}

/**
 * A direct debit is reported while the gateway is asked for the last time what
 * became of the page, and not committed yet when the page is given up: the page
 * is the payment's, and keeps the invoice from being collected beside it.
 */
export async function assertAPageIsNotGivenUpOverAPaymentOnItsWay(ports) {
    const month = await aMonthPaidOnAPage(ports, {
        payableUntil: new Date(Date.now() - PAYMENT_PAGE_GIVEN_UP_AFTER_MS),
    });
    const gateway = new ScriptedGateway('stripe');
    const gateways = gatewaysOf(gateway);
    const money = moneyServiceOver(ports, ports.links, gateways);
    const inquiry = new InvoicePaymentPageInquiry(
        ports.links,
        money,
        gateways,
        ports.transactions,
        null,
    );
    const page = await ports.links.findPageByKey(month.page.attemptKey);
    const debit = { status: 'pending', paymentRef: 'pi_page', paymentMethodType: 'sepa_debit' };
    const committing = Promise.withResolvers();
    let report;
    gateway.findInvoicePaymentPage = async () => {
        const written = Promise.withResolvers();
        report = followed(
            ports.transactions.run(async (tx) => {
                const { settled } = await money.recordPageOutcome(page, debit, tx);
                written.resolve();
                await committing.promise;
                return settled;
            }),
        );
        await written.promise;
        throw new Error('no such page');
    };

    const inquired = followed(inquiry.ask(page));
    // Let through either way, or its transaction would stay open.
    await assertWaits(inquired, 'giving the page up').finally(committing.resolve);

    const { value, error } = await inquired.outcome;
    assert.ifError(error);
    assert.deepEqual(await report.outcome, { value: true });
    assert.equal(value.kind, 'unanswered');
    assert.equal(await month.pageStatus(), 'PENDING');
}

/** What a cancellation reads where invoices are collected, so what was paid moves. */
const collecting = ({ payments, collections }) => ({ payments, collections });

/** The money of a cancelled invoice paid on its page, whichever came first: once, all of it a credit. */
async function assertPaidAndCancelled(ports, month) {
    assert.deepEqual(await moneyOf(ports, month), { owed: 0, paid: [month.invoice.totalGross] });
    assert.deepEqual(await creditsOf(ports, month), [month.invoice.totalGross]);
    assert.equal(await month.pageStatus(), 'PAID');
}

/** The payment holds the chain: the cancellation waits, and credits what was paid. */
export async function assertACancellationWaitsForAPagePayment(ports) {
    const month = await aMonthPaidOnAPage(ports);
    const settling = stoppedBefore(ports.links, 'resolvePage');

    const payment = followed(month.reportOver(settling.port));
    await untilStopped(settling, payment);
    const cancellation = followed(month.cancellationOver(ports.ledger, collecting(ports)));
    // Let through either way, or its transaction would stay open.
    await assertWaits(cancellation, 'the cancellation').finally(settling.goOn);

    assert.ifError((await payment.outcome).error);
    assert.ifError((await cancellation.outcome).error);
    await assertPaidAndCancelled(ports, month);
}

/** The cancellation holds the turns: the payment waits, and is a credit in full. */
export async function assertAPagePaymentWaitsForACancellation(ports) {
    const month = await aMonthPaidOnAPage(ports);
    const correcting = stoppedBefore(ports.ledger, 'recordCharges');

    const cancellation = followed(month.cancellationOver(correcting.port, collecting(ports)));
    await untilStopped(correcting, cancellation);
    const payment = followed(month.reportOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(payment, 'the payment').finally(correcting.goOn);

    assert.ifError((await cancellation.outcome).error);
    assert.ifError((await payment.outcome).error);
    await assertPaidAndCancelled(ports, month);
}

/** The payment methods of a store in which every subscriber pays by one card. */
const EVERYBODY_BY_CARD = {
    findActive: async (subscriberId) => ({
        id: 'pm-1',
        subscriberId,
        status: 'ACTIVE',
        gatewayAccount: MAIN_ACCOUNT,
        provider: 'stripe',
        customerRef: 'cus_1',
        paymentMethodRef: 'pm_card_1',
        type: 'card',
        brand: 'visa',
        last4: '4242',
        expiryMonth: 12,
        expiryYear: 2029,
        country: 'DE',
        bankCode: null,
        mandateReference: null,
        confirmedAt: LEFT,
    }),
};

/**
 * A month invoiced and mailed to a tenant with a card in use, whose invoice the
 * tenant pays now, or the run collects as it announced, over `collections`.
 */
async function aTenantPayingByCard(ports) {
    const month = await anInvoicedMonth(ports, {
        former: false,
        paymentMethods: EVERYBODY_BY_CARD,
    });
    const { id } = month.invoice;
    assert.equal(await ports.invoices.claimDelivery(id, LEFT, LEFT), true);
    const mailed = { claimedAt: LEFT, at: LEFT, to: 'billing@example.com' };
    assert.equal(await ports.invoices.markDelivered(id, mailed), true);
    const gateway = new ScriptedGateway('stripe');
    const gateways = gatewaysOf(gateway);
    const money = moneyServiceOver(ports, ports.links, gateways);
    const collectingOver = (collections) =>
        new InvoiceCollectionService(
            collections,
            ports.invoices,
            SETTINGS,
            gateways,
            EVERYBODY_BY_CARD,
            null,
            null,
            { listUndelivered: async () => [] },
            null,
            month.subscribers,
            money,
            ports.transactions,
            null,
            null,
            new InvoicePaymentPageInquiry(ports.links, money, gateways, ports.transactions, null),
        );
    return {
        ...month,
        gateway,
        payNowOver: (collections = ports.collections) =>
            collectingOver(collections).payNow('t1', AT),
        runOver: (collections = ports.collections) => collectingOver(collections).collectDue(AT),
        /** Opens a page in the chain's turn, unless an attempt is on its way: `null` then. */
        openPageOver: (links = ports.links) =>
            ports.transactions.run(async (tx) => {
                await ports.invoices.holdChain(id, tx);
                const attempts = await ports.collections.listByInvoice(id, tx);
                if (attempts.some((each) => each.status === 'SUBMITTED')) return null;
                return links.openPage({ ...newPageOf(month), at: new Date() }, tx);
            }),
    };
}

/** The page is being opened: `charge` waits, and charges nothing beside it. */
async function assertAChargeWaitsForAPageBeingOpened(ports, charge, what) {
    const month = await aTenantPayingByCard(ports);
    const opening = stoppedBefore(ports.links, 'openPage');

    const page = followed(month.openPageOver(opening.port));
    await untilStopped(opening, page);
    const charging = followed(charge(month));
    // Let through either way, or its transaction would stay open.
    await assertWaits(charging, what).finally(opening.goOn);

    assert.ok((await page.outcome).value, 'the page was not opened');
    assert.ifError((await charging.outcome).error);
    assert.deepEqual(month.gateway.collections, []);
}

/** `charge` is about to send the attempt that `method` marks sent: the page waits to be opened, and is not. */
async function assertAPageWaitsForACharge(ports, method, charge) {
    const month = await aTenantPayingByCard(ports);
    const sending = stoppedBefore(ports.collections, method);
    // Never answered while the page is asked for: the charge stays on its way.
    month.gateway.answers.push(new Error('the connection was reset'));

    const charging = followed(charge(month, sending.port));
    await untilStopped(sending, charging);
    const page = followed(month.openPageOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(page, 'the page').finally(sending.goOn);

    assert.ifError((await charging.outcome).error);
    assert.equal(month.gateway.collections.length, 1);
    assert.deepEqual(await page.outcome, { value: null });
}

const payNow = (month, collections) => month.payNowOver(collections);
const run = (month, collections) => month.runOver(collections);

export const assertPayingNowWaitsForAPageBeingOpened = (ports) =>
    assertAChargeWaitsForAPageBeingOpened(ports, payNow, 'paying now');

export const assertAPageWaitsForATenantPayingNow = (ports) =>
    assertAPageWaitsForACharge(ports, 'submitPlanned', payNow);

export const assertTheRunWaitsForAPageBeingOpened = (ports) =>
    assertAChargeWaitsForAPageBeingOpened(ports, run, 'the run');

export const assertAPageWaitsForTheRun = (ports) =>
    assertAPageWaitsForACharge(ports, 'startAttempt', run);

/**
 * A month paid on a page, by the customer of a live tenant or by a `former`
 * one, and `takenBackOver(notices)`, which records that the gateway took the
 * payment back: what its callback runs, in a transaction of its own, `beforeCommit`
 * being the last thing in it.
 */
async function aPagePaymentToTakeBack(ports, { former = false } = {}) {
    const month = await aMonthPaidOnAPage(ports, { former });
    await month.reportOver();
    const event = reversalReported('evt_d1', month.page.attemptKey, {
        reversalRef: 'du_1',
        paymentRef: 'pi_page',
        withdrawnCents: toCents(month.invoice.totalGross),
    });
    return {
        ...month,
        takenBackOver: (notices = ports.notices, beforeCommit = async () => {}) => {
            const gateways = gatewaysOf();
            const money = moneyServiceOver(ports, ports.links, gateways);
            new InvoiceCollectionService(
                ports.collections,
                ports.invoices,
                SETTINGS,
                gateways,
                EVERYBODY_BY_CARD,
                null,
                null,
                notices,
                { tell: async () => {} },
                month.subscribers,
                money,
                ports.transactions,
                null,
                null,
                new InvoicePaymentPageInquiry(
                    ports.links,
                    money,
                    gateways,
                    ports.transactions,
                    null,
                ),
            ).onModuleInit();
            return ports.transactions.run(async (tx) => {
                const effect = await money.reversalReported(event, {
                    tx,
                    gatewayAccount: MAIN_ACCOUNT,
                    provider: 'stripe',
                    afterCommit: () => {},
                });
                await beforeCommit();
                return effect;
            });
        },
        /** What the subscriber is to be told, by the key it is told once by. */
        toTell: async () =>
            (await ports.notices.listForSubscription(month.invoice.subscriptionId)).map(
                ({ kind, subject, content }) => [kind, subject, content.owed],
            ),
        owed: () => ports.payments.owedBy(month.invoice.id),
    };
}

/**
 * The first report holds the chain, the notice not written yet: the second
 * waits, finds the payment taken back, and the subscriber is told once.
 */
export async function assertASecondReversalWaitsAndIsToldOnce(ports) {
    const month = await aPagePaymentToTakeBack(ports);
    const telling = stoppedBefore(ports.notices, 'record');

    const first = followed(month.takenBackOver(telling.port));
    await untilStopped(telling, first);
    const second = followed(month.takenBackOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(second, 'the second report').finally(telling.goOn);

    assert.deepEqual(
        [await first.outcome, await second.outcome],
        [{ value: 'took-effect' }, { value: 'nothing-to-do' }],
    );
    const { totalGross } = month.invoice;
    assert.equal(await month.owed(), totalGross);
    assert.deepEqual(await month.toTell(), [
        ['collection-reversed', month.page.attemptKey, totalGross],
    ]);
}

/** Undone, the reversal leaves no notice behind; delivered again, it is recorded with it. */
export async function assertAReversalAndItsNoticeStandOrFallTogether(ports) {
    const month = await aPagePaymentToTakeBack(ports);

    await assert.rejects(
        month.takenBackOver(ports.notices, () => Promise.reject(new Error('undone'))),
        /undone/,
    );
    assert.deepEqual([await month.owed(), await month.toTell()], [0, []]);

    await month.takenBackOver();
    assert.equal(await month.owed(), month.invoice.totalGross);
    assert.equal((await month.toTell()).length, 1);
}

/** A customer whose tenant is deleted has no billing area to be sent to. */
export async function assertAFormerCustomerIsToldNothingOfAReversal(ports) {
    const month = await aPagePaymentToTakeBack(ports, { former: true });

    await month.takenBackOver();

    assert.equal(await month.owed(), month.invoice.totalGross);
    assert.deepEqual(await month.toTell(), []);
}
