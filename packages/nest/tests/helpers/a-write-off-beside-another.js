// An operator's write-off of what an invoice owes, beside what else holds the
// subscriber's account or the invoice's chain at the same moment
// (`SC-PRIC-125`, `SC-ADM-064`): a second write-off, a payment the gateway
// reports, the join of a returning customer, the cancellation of the invoice,
// the beginning of a reduction, and a deletion that begins while the
// write-off is on its way. Each waits for the turn the other holds and decides
// on what the other wrote. Run over both shipped adapters against PostgreSQL,
// since only a database shows that they wait.
//
// `ports` is what each adapter hands in, as an application binds them:
// `transactions`, `ledger`, `contracts`, `subscribers`, `invoices`,
// `payments`, `collections`, `joins`, `shrinks` and `deletions` — and, where
// the installation mails payment links, `links` and `notices`. The subscription
// the invoice was charged under stays in memory.

import assert from 'node:assert/strict';

import { INVOICE_ERROR_CODES, contractPartiesOf, toCents } from '@saasicat/core';

import {
    InvoiceCancellationService,
    InvoicePaymentService,
    InvoiceWaysToPay,
    InvoiceWriteOffService,
    SubscriptionInvoiceService,
    TaxTreatments,
    WriteOffTakingBackService,
} from '../../dist/billing/index.js';
import { PaymentGatewayRegistry } from '../../dist/payments/index.js';
import { SubscriberJoinService, SubscriberService } from '../../dist/subscriber/index.js';
import { FakeInstallationMarkRepository } from '../../dist/testing/index.js';
import { APRIL, APRILS_WINDOW, on, standard } from './an-invoiced-account.js';
import { anAccount } from './charge-journal.js';
import { ADDRESS, INVOICING_SETTINGS, ISSUER, invoicingAdapter } from './invoice-run.js';
import { MAIN_ACCOUNT, ScriptedGateway, paymentsCatalog } from './payments.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

export const SETTINGS = { ...INVOICING_SETTINGS, payments: paymentsCatalog().payments };
export const LEFT = on('04-10');
export const AT = on('04-22');
const REASON = 'Insolvency proceedings closed without assets';
const OPERATOR = 'anna';
export const CONTACT = { ...ADDRESS, invoiceEmail: 'billing@example.com' };

/** The inquiry of a write-off that has no page to ask about. */
const NOTHING_TO_ASK_ABOUT = {
    ask: () => assert.fail('the gateway was asked about a page'),
};

/**
 * April charged at 49 to the subscriber of `tenantId`, invoiced and its
 * document archived, over `ports`. `former` unlinks the tenant afterwards,
 * so the invoice is a former customer's and may be written off.
 */
export async function anInvoicedMonth(ports, { former = true, paymentMethods = null } = {}) {
    const { transactions, ledger, contracts, invoices } = ports;
    const taxes = new TaxTreatments(SETTINGS, invoicingAdapter());
    const subscribers = new SubscriberService(ports.subscribers, SETTINGS, taxes);
    const subscriber = await subscribers.createForTenant('t1', {
        legalName: 'Fahrschule Weber',
        ...CONTACT,
    });
    const account = anAccount({
        subscription: APRILS_WINDOW,
        subscriber,
        parties: contractPartiesOf(subscriber, ISSUER),
        contracts,
        ledger,
        transactions,
    });
    await account.contract({ effectiveFrom: APRIL, lineItems: [standard()] });
    await account.charge(APRIL);
    const issuing = new SubscriptionInvoiceService(
        invoices,
        contracts,
        ledger,
        subscribers,
        taxes,
        SETTINGS,
        null,
        null,
        null,
        paymentMethods,
        new FakeInstallationMarkRepository(),
    );
    await issuing.issueDue(APRIL);
    const [invoice] = await invoices.listBySubscriber(subscriber.id);
    await archived(invoices, invoice);
    if (former) assert.equal(await ports.subscribers.unlinkTenant('t1', LEFT), true);

    return {
        subscribers,
        subscriber,
        invoice,
        account,
        /**
         * The write-off of the invoice, over the ports `over` names instead of
         * the adapter's, confirmed against `shownOwed`; `over.inquiry` asks the
         * gateway about its pages.
         */
        writeOffOver: (over = {}, shownOwed = invoice.totalGross) =>
            new InvoiceWriteOffService(
                over.invoices ?? invoices,
                over.ledger ?? ledger,
                subscribers,
                over.payments ?? ports.payments,
                ports.collections,
                SETTINGS,
                transactions,
                ports.deletions,
                null,
                ports.links
                    ? new InvoiceWaysToPay(
                          ports.links,
                          over.inquiry ?? NOTHING_TO_ASK_ABOUT,
                          SETTINGS,
                          ports.notices,
                      )
                    : null,
            ).writeOff(invoice.id, { reason: REASON, shownOwed }, OPERATOR, AT),
        /**
         * Its cancellation in full, over a ledger of the test's and the
         * invoices `over` names; what was paid moves where `over` names the
         * payments and the attempts too.
         */
        cancellationOver: (journal, over = {}) =>
            new InvoiceCancellationService(
                over.invoices ?? invoices,
                journal,
                subscribers,
                issuing,
                taxes,
                SETTINGS,
                transactions,
                over.payments ?? null,
                over.collections ?? null,
                null,
                null,
                contracts,
                account.serviceOver(journal),
            ).cancel(
                invoice.id,
                {
                    reason: 'Not owed',
                    lines: [{ position: invoice.lines[0].position, owed: 0 }],
                },
                OPERATOR,
                AT,
            ),
        /** The write-off entries of the invoice, as `[kind, amount]`. */
        entries: async () =>
            (await ports.payments.listWriteOffs([invoice.id])).map((entry) => [
                entry.kind,
                entry.amount,
            ]),
    };
}

/** Files the document of `invoice` as archived, which its cancellation waits for. */
async function archived(invoices, invoice) {
    const checksum = 'a'.repeat(64);
    await invoices.recordRendering(invoice.id, {
        checksum,
        mediaType: 'application/pdf',
        fileName: `${invoice.number}.pdf`,
        size: 1,
        renderedAt: APRIL,
    });
    assert.equal(await invoices.markArchived(invoice.id, APRIL, checksum), true);
}

/** `[status, code, params]` of what `outcome` was refused with; fails where it was not. */
export function refusalOf({ error }) {
    assert.ok(error, 'it was not refused');
    const body = error.getResponse?.();
    if (!body) throw error;
    return [error.getStatus(), body.code, body.params];
}

/**
 * A card collection of the invoice that failed, and the payment a late report
 * of its success records over `collections`: what the gateway's callback runs,
 * in a transaction of its own.
 */
export async function aLateSuccess(
    ports,
    month,
    { paymentRef = 'pi_1', amount = month.invoice.totalGross } = {},
) {
    const attempt = await ports.collections.startAttempt({
        invoiceId: month.invoice.id,
        gatewayAccount: MAIN_ACCOUNT,
        paymentMethodId: 'pm-1',
        paymentMethodType: 'card',
        customerRef: 'cus_1',
        paymentMethodRef: 'pm_card_1',
        invoiceNumber: month.invoice.number,
        currency: 'EUR',
        at: LEFT,
    });
    assert.ok(attempt, 'the attempt was not started');
    const failed = { status: 'failed', paymentRef, reason: 'other', gatewayCode: null };
    assert.equal(await ports.collections.recordOutcome(attempt.id, failed, LEFT), true);
    const succeeded = {
        status: 'succeeded',
        paymentRef,
        amountCents: toCents(amount),
        currency: 'EUR',
        paymentMethodType: 'card',
    };
    const gateways = new PaymentGatewayRegistry(SETTINGS, {
        [MAIN_ACCOUNT]: new ScriptedGateway('stripe'),
    });
    return (collections) =>
        ports.transactions.run((tx) =>
            new InvoicePaymentService(
                collections,
                ports.payments,
                new WriteOffTakingBackService(ports.invoices, ports.payments, SETTINGS),
                gateways,
            ).recordOutcome(attempt, succeeded, tx),
        );
}

/** What the invoice owes and how often it was paid, the money of each payment counted once. */
export async function moneyOf(ports, month) {
    const payments = await ports.payments.listBySubscriber(month.subscriber.id);
    return {
        owed: await ports.payments.owedBy(month.invoice.id),
        paid: payments.map((payment) => payment.amount),
    };
}

/** The ports' ledger and invoices, the write-off stopped where it asks for its second turn. */
export function stoppedAtTheSecondTurn(ports) {
    const reached = Promise.withResolvers();
    const released = Promise.withResolvers();
    let turns = 0;
    const counted = (port, method) =>
        new Proxy(port, {
            get(target, name) {
                const value = target[name];
                if (name !== method)
                    return typeof value === 'function' ? value.bind(target) : value;
                return async (...args) => {
                    turns += 1;
                    if (turns === 2) {
                        reached.resolve();
                        await released.promise;
                    }
                    return target[method](...args);
                };
            },
        });
    return {
        over: {
            ledger: counted(ports.ledger, 'holdAccount'),
            invoices: counted(ports.invoices, 'holdChain'),
        },
        reached: reached.promise,
        goOn: released.resolve,
    };
}

/** The ports' ledger, with the subscribers whose account's turn was taken, in order. */
export function accountsHeld(ledger) {
    const held = [];
    return {
        held,
        ledger: new Proxy(ledger, {
            get(target, name) {
                const value = target[name];
                if (name !== 'holdAccount') {
                    return typeof value === 'function' ? value.bind(target) : value;
                }
                return (subscriberId, tx) => {
                    held.push(subscriberId);
                    return target.holdAccount(subscriberId, tx);
                };
            },
        }),
    };
}

/**
 * The join of the subscriber of `fromId` into the one of `intoId`, over
 * `joins`, keeping written off what `keepWrittenOff` names.
 */
export const joinOver = (ports, joins, fromId, intoId, keepWrittenOff = []) =>
    new SubscriberJoinService(joins, ports.transactions, ports.subscribers).join(
        fromId,
        intoId,
        {
            reason: 'The same driving school, back with a new account',
            kind: 'same-entity',
            keepWrittenOff,
        },
        OPERATOR,
    );

/** The returning customer's new subscriber, with the live tenant the join gives the former one. */
export const aReturningSubscriber = (month) =>
    month.subscribers.createForTenant('t2', { legalName: 'Fahrschule Weber', ...CONTACT });

/**
 * The first write-off holds the turns, its entry not written yet: the second
 * waits, and is refused for an invoice that owes nothing any more.
 */
export async function assertASecondWriteOffWaitsForTheFirst(ports) {
    const month = await anInvoicedMonth(ports);
    const writing = stoppedBefore(ports.payments, 'recordWriteOffEntry');

    const first = followed(month.writeOffOver({ payments: writing.port }));
    await untilStopped(writing, first);
    const second = followed(month.writeOffOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(second, 'the second write-off').finally(writing.goOn);

    assert.ifError((await first.outcome).error);
    assert.deepEqual(refusalOf(await second.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
        { number: month.invoice.number },
    ]);
    assert.deepEqual(await month.entries(), [['WRITE_OFF', month.invoice.totalGross]]);
}

/**
 * A late success holds the invoice's chain, its attempt not settled yet: the
 * write-off waits, and is refused for an invoice the payment settled.
 */
export async function assertAWriteOffWaitsForAPayment(ports) {
    const month = await anInvoicedMonth(ports);
    const paymentOver = await aLateSuccess(ports, month);
    const settling = stoppedBefore(ports.collections, 'recordOutcome');

    const payment = followed(paymentOver(settling.port));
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
}

/**
 * The write-off holds the turns, its entry not written yet: the late success
 * waits, its money settles the invoice once, and takes back what the entry
 * wrote off, reading it on the payment's own transaction.
 */
export async function assertAPaymentWaitsForAWriteOff(ports) {
    const month = await anInvoicedMonth(ports);
    const paymentOver = await aLateSuccess(ports, month);
    const writing = stoppedBefore(ports.payments, 'recordWriteOffEntry');

    const writeOff = followed(month.writeOffOver({ payments: writing.port }));
    await untilStopped(writing, writeOff);
    const payment = followed(paymentOver(ports.collections));
    // Let through either way, or its transaction would stay open.
    await assertWaits(payment, 'the payment').finally(writing.goOn);

    assert.ifError((await writeOff.outcome).error);
    assert.ifError((await payment.outcome).error);
    assert.deepEqual(await month.entries(), [
        ['WRITE_OFF', month.invoice.totalGross],
        ['TAKEN_BACK', month.invoice.totalGross],
    ]);
    assert.deepEqual(await moneyOf(ports, month), { owed: 0, paid: [month.invoice.totalGross] });
}

/**
 * A join gives the former customer a live tenant, holding both subscribers,
 * its rows not moved yet: the write-off waits, and is refused for the tenant
 * the join gave.
 */
export async function assertAWriteOffWaitsForAJoin(ports) {
    const month = await anInvoicedMonth(ports);
    const returning = await aReturningSubscriber(month);
    const joining = stoppedBefore(ports.joins, 'join');

    const join = followed(joinOver(ports, joining.port, returning.id, month.subscriber.id));
    await untilStopped(joining, join);
    const writeOff = followed(month.writeOffOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(writeOff, 'the write-off').finally(joining.goOn);

    assert.ifError((await join.outcome).error);
    assert.deepEqual(refusalOf(await writeOff.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
        { number: month.invoice.number },
    ]);
    assert.deepEqual(await month.entries(), []);
}

/**
 * The write-off holds the former customer's account, its entry not written
 * yet: the join waits, reads the entry once it stands, and takes it back as it
 * moves the customer back (`SC-PRIC-125`).
 */
export async function assertAJoinWaitsForAWriteOff(ports) {
    const month = await anInvoicedMonth(ports);
    const returning = await aReturningSubscriber(month);
    const writing = stoppedBefore(ports.payments, 'recordWriteOffEntry');

    const writeOff = followed(month.writeOffOver({ payments: writing.port }));
    await untilStopped(writing, writeOff);
    const join = followed(joinOver(ports, ports.joins, returning.id, month.subscriber.id));
    // Let through either way, or its transaction would stay open.
    await assertWaits(join, 'the join').finally(writing.goOn);

    assert.ifError((await writeOff.outcome).error);
    assert.ifError((await join.outcome).error);
    assert.deepEqual(await month.entries(), [
        ['WRITE_OFF', month.invoice.totalGross],
        ['TAKEN_BACK', month.invoice.totalGross],
    ]);
    assert.equal((await ports.subscribers.findById(month.subscriber.id)).tenantId, 't2');
}

/**
 * The invoice is the returning customer's new subscriber's, and a join moves
 * it to the former one while the write-off waits for the account it read:
 * the write-off takes the turn of the account the invoice stands in now, once,
 * and is refused for that subscriber's live tenant.
 */
export async function assertAWriteOffTakesTheTurnOfTheAccountAJoinMovedTheInvoiceTo(ports) {
    const month = await anInvoicedMonth(ports, { former: false });
    const former = await month.subscribers.createForTenant('t0', {
        legalName: 'Fahrschule Weber',
        ...CONTACT,
    });
    assert.equal(await ports.subscribers.unlinkTenant('t0', LEFT), true);
    const joining = stoppedBefore(ports.joins, 'join');
    const turns = accountsHeld(ports.ledger);

    const join = followed(joinOver(ports, joining.port, month.subscriber.id, former.id));
    await untilStopped(joining, join);
    const writeOff = followed(month.writeOffOver({ ledger: turns.ledger }));
    // Let through either way, or its transaction would stay open.
    await assertWaits(writeOff, 'the write-off').finally(joining.goOn);

    assert.ifError((await join.outcome).error);
    assert.deepEqual(refusalOf(await writeOff.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
        { number: month.invoice.number },
    ]);
    assert.deepEqual(turns.held, [month.subscriber.id, former.id]);
    assert.deepEqual(await month.entries(), []);
}

/**
 * The cancellation holds the account and the chain, what it corrects not
 * written yet: the write-off waits, and is refused for an invoice cancelled.
 */
export async function assertAWriteOffWaitsForACancellation(ports) {
    const month = await anInvoicedMonth(ports);
    const correcting = stoppedBefore(ports.ledger, 'recordCharges');

    const cancellation = followed(month.cancellationOver(correcting.port));
    await untilStopped(correcting, cancellation);
    const writeOff = followed(month.writeOffOver());
    // Let through either way, or its transaction would stay open.
    await assertWaits(writeOff, 'the write-off').finally(correcting.goOn);

    assert.ifError((await cancellation.outcome).error);
    assert.deepEqual(refusalOf(await writeOff.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_OWES_NOTHING,
        { number: month.invoice.number },
    ]);
    assert.deepEqual(await month.entries(), []);
}

/**
 * The write-off holds its first turn and asks for its second while a
 * cancellation asks for the account: the two take the account before the
 * chain, so the cancellation waits and neither is aborted. In the other order
 * each would hold what the other waits for, and the database would abort one.
 */
export async function assertACancellationWaitsForAWriteOffWithoutADeadlock(ports) {
    const month = await anInvoicedMonth(ports);
    const turning = stoppedAtTheSecondTurn(ports);

    const writeOff = followed(month.writeOffOver(turning.over));
    await untilStopped(turning, writeOff);
    const cancellation = followed(month.cancellationOver(ports.ledger));
    // Let through either way, or its transaction would stay open.
    await assertWaits(cancellation, 'the cancellation').finally(turning.goOn);

    assert.ifError((await writeOff.outcome).error);
    assert.ifError((await cancellation.outcome).error);
    assert.deepEqual(await month.entries(), [['WRITE_OFF', month.invoice.totalGross]]);
}

/**
 * The write-off holds the former customer's account, its entry not written
 * yet: a reduction of the subscriber waits to begin, and begins after it.
 */
export async function assertAReductionWaitsForAWriteOff(ports) {
    const month = await anInvoicedMonth(ports);
    const writing = stoppedBefore(ports.payments, 'recordWriteOffEntry');

    const writeOff = followed(month.writeOffOver({ payments: writing.port }));
    await untilStopped(writing, writeOff);
    const reduction = followed(
        ports.transactions.run(async (tx) =>
            ports.shrinks.begin(
                month.subscriber.id,
                await ports.shrinks.gatewayCustomersOf(month.subscriber.id, tx),
                AT,
                tx,
            ),
        ),
    );
    // Let through either way, or its transaction would stay open.
    await assertWaits(reduction, 'the reduction').finally(writing.goOn);

    assert.ifError((await writeOff.outcome).error);
    const { value: begun, error } = await reduction.outcome;
    assert.ifError(error);
    assert.equal(begun.subscriberId, month.subscriber.id);
    assert.deepEqual(await month.entries(), [['WRITE_OFF', month.invoice.totalGross]]);
}

/**
 * A deletion of the subscriber's tenant begins after the write-off read the
 * deletions and before it takes its turn: it begins only for a tenant still
 * linked, so the write-off reads the live tenant in its turn and is refused.
 */
export async function assertADeletionBegunMeanwhileLetsNoWriteOffThrough(ports) {
    const month = await anInvoicedMonth(ports, { former: false });
    const turning = stoppedBefore(ports.ledger, 'holdAccount');

    const writeOff = followed(month.writeOffOver({ ledger: turning.port }));
    await untilStopped(turning, writeOff);
    const begun = await ports.deletions
        .begin({
            tenantId: 't1',
            subscriberId: month.subscriber.id,
            subscriptionId: 'sub-1',
            subscriptionEndId: 'end-1',
            deletesOn: '2026-05-22',
            exportOfferedFrom: AT,
            exportBlockedBySuspension: false,
            keep: [],
            startedAt: AT,
            stores: [{ store: 'files', position: 0 }],
        })
        .finally(turning.goOn);

    assert.ok(begun, 'the deletion did not begin');
    assert.deepEqual(refusalOf(await writeOff.outcome), [
        409,
        INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
        { number: month.invoice.number },
    ]);
    assert.deepEqual(await month.entries(), []);
}
