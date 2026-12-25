// The join of a returning customer's new subscriber into the earlier one,
// beside what else writes the rows it moves at the same moment: a payment the
// gateway reports, for the returning customer's invoice or for the earlier
// one's written off; a refund; a reversal and the gateway giving it back; a
// change of contract; the cancellation of an invoice; a write-off; a payment
// method the gateway confirms; and a payout the operator records. Each
// race is run in both orders, the first one in the order that hurts: the other
// party takes the rows it locks before it names the subscriber, and is held
// there until the join is seen waiting. No side is aborted, the join is made
// once, and whoever waited decides on what the other wrote — or, where it read
// the subscriber before the join and writes it after, is refused by the
// database and writes at the earlier subscriber on its next attempt
// (`SC-ADM-050`). Run over both shipped adapters against PostgreSQL, since only
// a database shows who waits for whom.
//
// `ports` are those of `a-write-off-beside-another.js`, and `watch` the
// `lockWatch` of `locks-in-the-database.js` over the same database.

import assert from 'node:assert/strict';

import { toCents } from '@saasicat/core';

import {
    InvoicePaymentService,
    SubscriberCreditService,
    WriteOffTakingBackService,
} from '../../dist/billing/index.js';
import {
    PaymentGatewayRegistry,
    SubscriberPaymentMethodService,
} from '../../dist/payments/index.js';
import { SubscriberService } from '../../dist/subscriber/index.js';
import { SubscriptionContractService } from '../../dist/subscription-contract/index.js';
import {
    AT,
    CONTACT,
    LEFT,
    SETTINGS,
    aLateSuccess,
    aReturningSubscriber,
    anInvoicedMonth,
    joinOver,
    refusalOf,
    stoppedAtTheSecondTurn,
} from './a-write-off-beside-another.js';
import { standard } from './an-invoiced-account.js';
import { refundReported, reversalReported } from './money-events.js';
import { MAIN_ACCOUNT, ScriptedGateway, confirmation } from './payments.js';
import { followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

/** The tables whose rows a join moves that the races below write beside it. */
const MOVED = [
    'subscriber_tenants',
    'subscription_contracts',
    'subscription_invoices',
    'subscriber_payments',
    'subscriber_credits',
    'subscriber_refunds',
    'subscriber_reversals',
    'subscriber_payment_methods',
    'subscriber_payment_method_setups',
];

/** What the guard of a join answers a row written for a subscriber joined with. */
const JOINED_TAKES_NOTHING = 'was joined into another subscriber and takes nothing more';

/** `joins`, counting how often a join held the subscribers: once, where nothing aborted it. */
export function countedHolds(joins) {
    let holds = 0;
    return {
        holds: () => holds,
        port: new Proxy(joins, {
            get(target, name) {
                if (name === 'hold') {
                    return (...args) => {
                        holds += 1;
                        return target.hold(...args);
                    };
                }
                const value = target[name];
                return typeof value === 'function' ? value.bind(target) : value;
            },
        }),
    };
}

/** The message and code of `error` and of what caused it, as one text. */
const textOf = (error) =>
    [error.message, error.code, error.cause?.message, error.cause?.code].join(' ');

/** Fails where `outcome` ended in an error, naming a deadlock as one. */
function assertNotAborted({ error }, what) {
    if (!error) return;
    assert.fail(
        /deadlock|40P01/.test(textOf(error))
            ? `${what} was aborted for a deadlock: ${error.message}`
            : `${what} failed: ${error.stack ?? error}`,
    );
}

/** That `outcome` was refused by the database for naming a subscriber that was joined. */
function assertRefusedForTheJoinedSubscriber({ error }, what) {
    assert.ok(error, `${what} was not refused`);
    assert.ok(
        textOf(error).includes(JOINED_TAKES_NOTHING),
        `${what} failed otherwise: ${error.stack}`,
    );
}

/** That the join ended well and held the subscribers once: nothing aborted it, it was not tried again. */
function assertJoinedOnce(join, counted) {
    assertNotAborted(join, 'the join');
    assert.equal(counted.holds(), 1, 'the join was aborted and tried once more');
}

/** That every row of the tables a join moves names `subscriberId`. */
async function assertEverythingAt(watch, subscriberId) {
    for (const table of MOVED) {
        const named = await watch.subscribersIn(table);
        assert.deepEqual(
            named.filter((id) => id !== subscriberId),
            [],
            `${table} names another subscriber`,
        );
    }
}

/** The payment service as the gateway's callback runs it, over `ports`. */
function paymentServiceOf(ports) {
    return new InvoicePaymentService(
        ports.collections,
        ports.payments,
        new WriteOffTakingBackService(ports.invoices, ports.payments, SETTINGS),
        new PaymentGatewayRegistry(SETTINGS, { [MAIN_ACCOUNT]: new ScriptedGateway('stripe') }),
    );
}

/** `event`, reported by the gateway through `report` of the payment service, in a transaction of its own. */
const reported = (ports, report, event) =>
    ports.transactions.run((tx) =>
        paymentServiceOf(ports)[report](event, {
            tx,
            gatewayAccount: MAIN_ACCOUNT,
            provider: 'stripe',
            afterCommit: () => {},
        }),
    );

/** The key of the attempt that collected the invoice of `month` last. */
async function attemptKeyOf(ports, month) {
    const attempts = await ports.collections.listByInvoice(month.invoice.id);
    return attempts.at(-1).attemptKey;
}

/**
 * The returning customer: a subscriber with a live tenant, a contract and an
 * invoice — `from` — and the earlier subscriber it is joined into, which has
 * no live tenant — `into`.
 */
async function aReturnWithAnInvoice(ports) {
    const month = await anInvoicedMonth(ports, { former: false });
    const earlier = await month.subscribers.createForTenant('t0', {
        legalName: 'Fahrschule Weber',
        ...CONTACT,
    });
    assert.equal(await ports.subscribers.unlinkTenant('t0', LEFT), true);
    return { month, from: month.subscriber, into: earlier };
}

/**
 * The earlier subscriber, whose invoice stands written off after a collection
 * of it failed, and the returning customer's new one; `paymentOver` is the
 * late report of that collection's success.
 */
async function aReturnToAWriteOff(ports) {
    const month = await anInvoicedMonth(ports);
    const paymentOver = await aLateSuccess(ports, month);
    assertNotAborted(await followed(month.writeOffOver()).outcome, 'the write-off');
    const returning = await aReturningSubscriber(month);
    return { month, paymentOver, from: returning, into: month.subscriber };
}

/**
 * Runs `first` until the database holds it at its write to `table`, then the
 * join until it is seen waiting, then lets `first` write. `first` has taken
 * every row lock it asks for before that write.
 */
async function aJoinBehindAGate({ ports, watch, side, table, first, what }) {
    const counted = countedHolds(ports.joins);
    const gate = await watch.gate(table);
    let other;
    let join;
    try {
        other = followed(first());
        await watch.untilWaiting(1, `${what} at its write to ${table}`, [other]);
        join = followed(joinOver(ports, counted.port, side.from.id, side.into.id));
        await watch.untilWaiting(2, 'the join', [other, join]);
    } finally {
        await gate.open();
    }
    return { other: await other.outcome, join: await join.outcome, counted };
}

/**
 * Runs `first` until it is stopped by `stop`, holding what it locked so far,
 * then the join until it is seen waiting, then lets `first` on.
 */
async function aJoinBehindAStop({ ports, watch, side, stop, first }) {
    const counted = countedHolds(ports.joins);
    const other = followed(first);
    await untilStopped(stop, other);
    let join;
    try {
        join = followed(joinOver(ports, counted.port, side.from.id, side.into.id));
        await watch.untilWaiting(1, 'the join', [other, join]);
    } finally {
        stop.goOn();
    }
    return { other: await other.outcome, join: await join.outcome, counted };
}

/** Holds the join with every lock taken, starts `second` until it is seen waiting, and lets the join on. */
async function aJoinFirst({ ports, watch, side, second, what }) {
    const counted = countedHolds(ports.joins);
    const joining = stoppedBefore(counted.port, 'join');
    const join = followed(joinOver(ports, joining.port, side.from.id, side.into.id));
    await untilStopped(joining, join);
    let other;
    try {
        other = followed(second());
        await watch.untilWaiting(1, what, [other, join]);
    } finally {
        joining.goOn();
    }
    return { other: await other.outcome, join: await join.outcome, counted };
}

/** A late success of the returning customer's invoice holds its chain: the join waits for it. */
export async function assertAJoinWaitsForAPaymentOfTheReturningCustomer(ports, watch) {
    const side = await aReturnWithAnInvoice(ports);
    const paymentOver = await aLateSuccess(ports, side.month);

    const { other, join, counted } = await aJoinBehindAGate({
        ports,
        watch,
        side,
        table: 'subscriber_payments',
        first: () => paymentOver(ports.collections),
        what: 'the payment',
    });

    assertNotAborted(other, 'the payment');
    assertJoinedOnce(join, counted);
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), 0);
    await assertEverythingAt(watch, side.into.id);
}

/** The join first: the payment waits for the invoice's chain, and is recorded at the earlier subscriber. */
export async function assertAPaymentOfTheReturningCustomerWaitsForAJoin(ports, watch) {
    const side = await aReturnWithAnInvoice(ports);
    const paymentOver = await aLateSuccess(ports, side.month);

    const { other, join, counted } = await aJoinFirst({
        ports,
        watch,
        side,
        second: () => paymentOver(ports.collections),
        what: 'the payment',
    });

    assertJoinedOnce(join, counted);
    assertNotAborted(other, 'the payment');
    assert.equal(other.value.payment.payment.subscriberId, side.into.id);
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), 0);
    await assertEverythingAt(watch, side.into.id);
}

/** The write-off entries of `month`'s invoice, as `[kind, amount, occasion]`. */
async function entriesOf(ports, month) {
    return (await ports.payments.listWriteOffs([month.invoice.id])).map((entry) => [
        entry.kind,
        entry.amount,
        entry.occasion,
    ]);
}

/**
 * A late success of the earlier subscriber's invoice, written off, holds its
 * chain: the join waits for it, and finds nothing written off any more.
 */
export async function assertAJoinWaitsForALatePaymentOfAWriteOff(ports, watch) {
    const side = await aReturnToAWriteOff(ports);
    const { paymentOver } = side;
    const gross = side.month.invoice.totalGross;

    const { other, join, counted } = await aJoinBehindAGate({
        ports,
        watch,
        side,
        table: 'subscriber_payments',
        first: () => paymentOver(ports.collections),
        what: 'the payment',
    });

    assertNotAborted(other, 'the payment');
    assertJoinedOnce(join, counted);
    assert.deepEqual(await entriesOf(ports, side.month), [
        ['WRITE_OFF', gross, null],
        ['TAKEN_BACK', gross, 'PAID'],
    ]);
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), 0);
}

/**
 * The join first: the late success waits for the chain, finds the write-off
 * taken back by the join, and settles the invoice without a second entry.
 */
export async function assertALatePaymentOfAWriteOffWaitsForAJoin(ports, watch) {
    const side = await aReturnToAWriteOff(ports);
    const { paymentOver } = side;
    const gross = side.month.invoice.totalGross;

    const { other, join, counted } = await aJoinFirst({
        ports,
        watch,
        side,
        second: () => paymentOver(ports.collections),
        what: 'the payment',
    });

    assertJoinedOnce(join, counted);
    assertNotAborted(other, 'the payment');
    assert.deepEqual(await entriesOf(ports, side.month), [
        ['WRITE_OFF', gross, null],
        ['TAKEN_BACK', gross, 'JOINED'],
    ]);
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), 0);
}

/**
 * A join that keeps the earlier subscriber's invoice written off writes no
 * entry for it; a late success of its collection then settles what stood
 * written off, taken back by that payment rather than by the join.
 */
export async function assertALatePaymentSettlesWhatAJoinKeptWrittenOff(ports) {
    const side = await aReturnToAWriteOff(ports);
    const gross = side.month.invoice.totalGross;
    const keep = [
        { invoiceId: side.month.invoice.id, reason: 'Discharge of residual debt granted' },
    ];

    await joinOver(ports, ports.joins, side.from.id, side.into.id, keep);
    const kept = await entriesOf(ports, side.month);
    await side.paymentOver(ports.collections);

    assert.deepEqual(kept, [['WRITE_OFF', gross, null]]);
    assert.deepEqual(await entriesOf(ports, side.month), [
        ['WRITE_OFF', gross, null],
        ['TAKEN_BACK', gross, 'PAID'],
    ]);
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), 0);
}

/** The returning customer paid ten more than its invoice: the payment, and the credit it left. */
async function aReturnWithACredit(ports) {
    const side = await aReturnWithAnInvoice(ports);
    const gross = side.month.invoice.totalGross;
    const paymentOver = await aLateSuccess(ports, side.month, {
        amount: (toCents(gross) + 1000) / 100,
    });
    assertNotAborted(await followed(paymentOver(ports.collections)).outcome, 'the payment');
    const refund = refundReported('evt_refund', await attemptKeyOf(ports, side.month), {
        refundRef: 're_1',
        paymentRef: 'pi_1',
        amountCents: 1000,
    });
    return { ...side, refundOver: () => reported(ports, 'refundReported', refund) };
}

/** What stands open of the credits of `subscriberId`. */
async function openCreditsOf(ports, subscriberId) {
    return (await ports.payments.listCredits(subscriberId)).map((standing) => standing.open);
}

/** A refund of the credit holds the credits: the join waits for them. */
export async function assertAJoinWaitsForARefund(ports, watch) {
    const side = await aReturnWithACredit(ports);

    const { other, join, counted } = await aJoinBehindAGate({
        ports,
        watch,
        side,
        table: 'subscriber_refunds',
        first: side.refundOver,
        what: 'the refund',
    });

    assertNotAborted(other, 'the refund');
    assertJoinedOnce(join, counted);
    assert.deepEqual(await openCreditsOf(ports, side.into.id), [0]);
    await assertEverythingAt(watch, side.into.id);
}

/**
 * The join first: the refund waits for the credits, having read its payment
 * before, and is refused for the subscriber joined; delivered again, it pays
 * the credit out at the earlier subscriber.
 */
export async function assertARefundWaitsForAJoin(ports, watch) {
    const side = await aReturnWithACredit(ports);

    const { other, join, counted } = await aJoinFirst({
        ports,
        watch,
        side,
        second: side.refundOver,
        what: 'the refund',
    });

    assertJoinedOnce(join, counted);
    assertRefusedForTheJoinedSubscriber(other, 'the refund');
    assert.deepEqual(await openCreditsOf(ports, side.into.id), [10]);
    assertNotAborted(await followed(side.refundOver()).outcome, 'the refund delivered again');
    assert.deepEqual(await openCreditsOf(ports, side.into.id), [0]);
    await assertEverythingAt(watch, side.into.id);
}

/** The returning customer paid its invoice; the gateway reverses the payment and may give it back. */
async function aReturnWithAPayment(ports) {
    const side = await aReturnWithAnInvoice(ports);
    const paymentOver = await aLateSuccess(ports, side.month);
    assertNotAborted(await followed(paymentOver(ports.collections)).outcome, 'the payment');
    const attemptKey = await attemptKeyOf(ports, side.month);
    const withdrawnCents = toCents(side.month.invoice.totalGross);
    const reversal = (reinstatedCents) =>
        reversalReported(`evt_reversal_${reinstatedCents}`, attemptKey, {
            reversalRef: 'dp_1',
            paymentRef: 'pi_1',
            withdrawnCents,
            reinstatedCents,
        });
    return {
        ...side,
        reversalOver: () => reported(ports, 'reversalReported', reversal(0)),
        givingBackOver: () => reported(ports, 'reversalReported', reversal(withdrawnCents)),
    };
}

/** A reversal holds the chain of the invoice and the credits: the join waits for the chain. */
export async function assertAJoinWaitsForAReversal(ports, watch) {
    const side = await aReturnWithAPayment(ports);

    const { other, join, counted } = await aJoinBehindAGate({
        ports,
        watch,
        side,
        table: 'subscriber_reversals',
        first: side.reversalOver,
        what: 'the reversal',
    });

    assertNotAborted(other, 'the reversal');
    assertJoinedOnce(join, counted);
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), side.month.invoice.totalGross);
    await assertEverythingAt(watch, side.into.id);
}

/**
 * The join first: the reversal waits for the chain, having read its payment
 * before, and is refused for the subscriber joined; delivered again, it opens
 * the invoice at the earlier subscriber.
 */
export async function assertAReversalWaitsForAJoin(ports, watch) {
    const side = await aReturnWithAPayment(ports);

    const { other, join, counted } = await aJoinFirst({
        ports,
        watch,
        side,
        second: side.reversalOver,
        what: 'the reversal',
    });

    assertJoinedOnce(join, counted);
    assertRefusedForTheJoinedSubscriber(other, 'the reversal');
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), 0);
    assertNotAborted(await followed(side.reversalOver()).outcome, 'the reversal delivered again');
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), side.month.invoice.totalGross);
    await assertEverythingAt(watch, side.into.id);
}

/** The gateway gives back the reversal recorded before: the join waits for the chain. */
export async function assertAJoinWaitsForAReversalGivenBack(ports, watch) {
    const side = await aReturnWithAPayment(ports);
    assertNotAborted(await followed(side.reversalOver()).outcome, 'the reversal');

    const { other, join, counted } = await aJoinBehindAGate({
        ports,
        watch,
        side,
        table: 'subscriber_reversals',
        first: side.givingBackOver,
        what: 'the giving back',
    });

    assertNotAborted(other, 'the giving back');
    assertJoinedOnce(join, counted);
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), 0);
    await assertEverythingAt(watch, side.into.id);
}

/**
 * The join first: the giving back waits for the chain, having read its
 * payment before, and is refused for the subscriber joined; delivered again,
 * it settles the invoice at the earlier subscriber.
 */
export async function assertAReversalGivenBackWaitsForAJoin(ports, watch) {
    const side = await aReturnWithAPayment(ports);
    assertNotAborted(await followed(side.reversalOver()).outcome, 'the reversal');

    const { other, join, counted } = await aJoinFirst({
        ports,
        watch,
        side,
        second: side.givingBackOver,
        what: 'the giving back',
    });

    assertJoinedOnce(join, counted);
    assertRefusedForTheJoinedSubscriber(other, 'the giving back');
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), side.month.invoice.totalGross);
    assertNotAborted(
        await followed(side.givingBackOver()).outcome,
        'the giving back delivered again',
    );
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), 0);
    await assertEverythingAt(watch, side.into.id);
}

/**
 * A change of the returning customer's contract, as a change of plan writes
 * it: the contract in force superseded at `AT` and its successor written, for
 * the subscriber the tenant is read with on the change's transaction, through
 * `contracts`.
 */
async function aChangeOfContract(ports, side, contracts) {
    const previous = await ports.contracts.findActiveByTenantId('t1', AT);
    const data = side.month.account.contractData({ effectiveFrom: AT, lineItems: [standard(59)] });
    const next = {
        ...data,
        // What the one line adds up to, at 19 %.
        priceSnapshot: { ...data.priceSnapshot, subtotalNet: 59, totalNet: 59, totalGross: 70.21 },
    };
    return new SubscriptionContractService(
        contracts,
        side.month.subscribers,
        ports.transactions,
    ).writeSuccessor(previous, next, AT);
}

/** The contracts of the tenant, as `[status, subscriberId]`, by their status. */
async function contractsOf(ports) {
    return (await ports.contracts.list({ tenantId: 't1' }))
        .map((contract) => [contract.status, contract.subscriberId])
        .sort(([one], [other]) => one.localeCompare(other, 'en'));
}

/**
 * The change has superseded the contract in force and not yet written its
 * successor: the join waits for the contract, and moves both.
 */
export async function assertAJoinWaitsForAChangeOfContract(ports, watch) {
    const side = await aReturnWithAnInvoice(ports);
    const writing = stoppedBefore(ports.contracts, 'create');

    const { other, join, counted } = await aJoinBehindAStop({
        ports,
        watch,
        side,
        stop: writing,
        first: aChangeOfContract(ports, side, writing.port),
    });

    assertNotAborted(other, 'the change of contract');
    assertJoinedOnce(join, counted);
    assert.deepEqual(await contractsOf(ports), [
        ['active', side.into.id],
        ['superseded', side.into.id],
    ]);
    await assertEverythingAt(watch, side.into.id);
}

/**
 * The join first: the change read the tenant's subscriber before the join and
 * waits for the contract, writes its successor for that subscriber, and is
 * refused for the subscriber joined; made again, it is written at the earlier
 * subscriber.
 */
export async function assertAChangeOfContractWaitsForAJoin(ports, watch) {
    const side = await aReturnWithAnInvoice(ports);

    const { other, join, counted } = await aJoinFirst({
        ports,
        watch,
        side,
        second: () => aChangeOfContract(ports, side, ports.contracts),
        what: 'the change of contract',
    });

    assertJoinedOnce(join, counted);
    assertRefusedForTheJoinedSubscriber(other, 'the change of contract');
    assert.deepEqual(await contractsOf(ports), [['active', side.into.id]]);
    const again = followed(aChangeOfContract(ports, side, ports.contracts));
    assertNotAborted(await again.outcome, 'the change made again');
    assert.deepEqual(await contractsOf(ports), [
        ['active', side.into.id],
        ['superseded', side.into.id],
    ]);
}

/** Whether the invoice of `month` stands cancelled. */
async function isCancelled(ports, month) {
    return (await ports.invoices.findCancellation(month.invoice.id)) !== null;
}

/**
 * The cancellation of the returning customer's invoice holds the account and
 * asks for the chain: the join waits at the account, and moves what the
 * cancellation wrote. Were the join to take the chain first, each would hold
 * what the other waits for.
 */
export async function assertAJoinWaitsForACancellationBetweenItsTurns(ports, watch) {
    const side = await aReturnWithAnInvoice(ports);
    const turning = stoppedAtTheSecondTurn(ports);

    const { other, join, counted } = await aJoinBehindAStop({
        ports,
        watch,
        side,
        stop: turning,
        first: side.month.cancellationOver(turning.over.ledger, {
            invoices: turning.over.invoices,
        }),
    });

    assertNotAborted(other, 'the cancellation');
    assertJoinedOnce(join, counted);
    assert.equal(await isCancelled(ports, side.month), true);
    await assertEverythingAt(watch, side.into.id);
}

/**
 * The join first: the cancellation waits for the account it read, finds the
 * invoice moved, and makes its turn again at the earlier subscriber.
 */
export async function assertACancellationWaitsForAJoin(ports, watch) {
    const side = await aReturnWithAnInvoice(ports);

    const { other, join, counted } = await aJoinFirst({
        ports,
        watch,
        side,
        second: () => side.month.cancellationOver(ports.ledger),
        what: 'the cancellation',
    });

    assertJoinedOnce(join, counted);
    assertNotAborted(other, 'the cancellation');
    assert.equal(await isCancelled(ports, side.month), true);
    await assertEverythingAt(watch, side.into.id);
}

/**
 * The earlier subscriber's invoice: twenty paid, the rest written off, and
 * the twenty reversed after it, so twenty are owed again beside what stands
 * written off — and the returning customer's new subscriber.
 */
async function aReturnToAnInvoiceOpenBesideItsWriteOff(ports) {
    const month = await anInvoicedMonth(ports);
    const paymentOver = await aLateSuccess(ports, month, { amount: 20 });
    assertNotAborted(await followed(paymentOver(ports.collections)).outcome, 'the payment');
    const rest = (toCents(month.invoice.totalGross) - 2000) / 100;
    assertNotAborted(await followed(month.writeOffOver({}, rest)).outcome, 'the write-off');
    const reversal = reversalReported('evt_reversal', await attemptKeyOf(ports, month), {
        reversalRef: 'dp_1',
        paymentRef: 'pi_1',
        withdrawnCents: 2000,
    });
    assertNotAborted(
        await followed(reported(ports, 'reversalReported', reversal)).outcome,
        'the reversal',
    );
    const returning = await aReturningSubscriber(month);
    return { month, rest, from: returning, into: month.subscriber };
}

/**
 * A second write-off of the invoice holds the earlier subscriber's account and
 * asks for the chain the join takes for what stands written off: the join
 * waits at the account, and takes back both entries.
 */
export async function assertAJoinWaitsForAWriteOffBetweenItsTurns(ports, watch) {
    const side = await aReturnToAnInvoiceOpenBesideItsWriteOff(ports);
    const turning = stoppedAtTheSecondTurn(ports);
    const gross = side.month.invoice.totalGross;

    const { other, join, counted } = await aJoinBehindAStop({
        ports,
        watch,
        side,
        stop: turning,
        first: side.month.writeOffOver(turning.over, 20),
    });

    assertNotAborted(other, 'the write-off');
    assertJoinedOnce(join, counted);
    // Both write-offs fall on one day, which leaves their order to their ids.
    const inAnyOrder = (entries) => entries.map((entry) => entry.join(' ')).sort();
    assert.deepEqual(
        inAnyOrder(await entriesOf(ports, side.month)),
        inAnyOrder([
            ['WRITE_OFF', side.rest, null],
            ['WRITE_OFF', 20, null],
            ['TAKEN_BACK', gross, 'JOINED'],
        ]),
    );
    assert.equal(await ports.payments.owedBy(side.month.invoice.id), gross);
}

/** The session of the gateway's form the returning customer opened for a new payment method. */
const SESSION = 'cs_change_1';

/** The reference of the payment method the gateway confirms on that form. */
const CONFIRMED_REF = 'pm_card_new';

/**
 * `event`, the gateway's confirmation of a payment method, handled as its
 * callback handles it — on a transaction of its own, through `methods` —, and
 * what the handler answered.
 */
function confirmed(ports, methods, event) {
    let handler;
    const callbacks = {
        handleSetupsOf: (_kind, registered) => {
            handler = registered;
        },
    };
    new SubscriberPaymentMethodService(
        methods,
        new SubscriberService(ports.subscribers, SETTINGS, null, ports.joins),
        new PaymentGatewayRegistry(SETTINGS, { [MAIN_ACCOUNT]: new ScriptedGateway('stripe') }),
        callbacks,
    ).onModuleInit();
    return ports.transactions.run((tx) =>
        handler.confirmed(event, {
            tx,
            gatewayAccount: MAIN_ACCOUNT,
            provider: 'stripe',
            afterCommit: () => {},
        }),
    );
}

/**
 * The returning customer opened the gateway's form for a new payment method;
 * `confirmedOver` is the gateway's confirmation of it, over `methods`.
 */
async function aReturnWithAPaymentMethodOnItsWay(ports) {
    const side = await aReturnWithAnInvoice(ports);
    await ports.methods.recordSetup({
        subscriberId: side.from.id,
        gatewayAccount: MAIN_ACCOUNT,
        sessionRef: SESSION,
        customerRef: 'cus_1',
        startedAt: LEFT,
    });
    const event = confirmation({
        eventId: 'evt_confirmed',
        sessionRef: SESSION,
        subject: { kind: 'subscriber', subscriberId: side.from.id },
        paymentMethodRef: CONFIRMED_REF,
        occurredAt: AT,
    });
    return { ...side, confirmedOver: (methods) => confirmed(ports, methods, event) };
}

/** That the payment method confirmed is the one in use at `subscriberId`, and the confirmation took effect. */
async function assertConfirmedAt(ports, subscriberId, outcome) {
    assert.equal(outcome.value, 'took-effect');
    const inUse = await ports.methods.findActive(subscriberId);
    assert.equal(inUse?.paymentMethodRef, CONFIRMED_REF);
}

/**
 * The gateway's confirmation of a payment method holds the subscriber its
 * session names and completes the setup, and is held before it records the
 * payment method: the join waits for the subscriber, and moves what the
 * confirmation recorded. Were the confirmation to take the setup before the
 * subscriber, each would hold what the other waits for.
 */
export async function assertAJoinWaitsForAConfirmedPaymentMethod(ports, watch) {
    const side = await aReturnWithAPaymentMethodOnItsWay(ports);
    const recording = stoppedBefore(ports.methods, 'recordConfirmed');

    const { other, join, counted } = await aJoinBehindAStop({
        ports,
        watch,
        side,
        stop: recording,
        first: side.confirmedOver(recording.port),
    });

    assertNotAborted(other, 'the confirmation');
    assertJoinedOnce(join, counted);
    await assertConfirmedAt(ports, side.into.id, other);
    await assertEverythingAt(watch, side.into.id);
}

/**
 * The join first: the confirmation waits for the subscriber its session
 * names, finds the setup moved, and records the payment method at the earlier
 * subscriber.
 */
export async function assertAConfirmedPaymentMethodWaitsForAJoin(ports, watch) {
    const side = await aReturnWithAPaymentMethodOnItsWay(ports);

    const { other, join, counted } = await aJoinFirst({
        ports,
        watch,
        side,
        second: () => side.confirmedOver(ports.methods),
        what: 'the confirmation',
    });

    assertJoinedOnce(join, counted);
    assertNotAborted(other, 'the confirmation');
    await assertConfirmedAt(ports, side.into.id, other);
    await assertEverythingAt(watch, side.into.id);
}

/** The day the payout left, in the installation's zone. */
const PAID_ON = '2026-04-22';

/**
 * The payout of ten the operator records against `creditId` from the record
 * of `subscriberId`, as the route records it.
 */
const aPayoutOf = (ports, subscriberId, creditId) =>
    new SubscriberCreditService(ports.payments, ports.invoices, ports.subscribers, SETTINGS).payOut(
        subscriberId,
        creditId,
        { amount: 10, reference: 'TRF-2026-0042', paidOn: PAID_ON, note: null },
        'anna',
    );

/** The returning customer's credit of ten, by its id. */
async function theCreditOf(ports, side) {
    const [standing] = await ports.payments.listCredits(side.from.id);
    return standing.credit.id;
}

/** A payout holds the credit: the join waits for it, and moves the credit paid out. */
export async function assertAJoinWaitsForAPayout(ports, watch) {
    const side = await aReturnWithACredit(ports);
    const creditId = await theCreditOf(ports, side);

    const { other, join, counted } = await aJoinBehindAGate({
        ports,
        watch,
        side,
        table: 'subscriber_credit_entries',
        first: () => aPayoutOf(ports, side.from.id, creditId),
        what: 'the payout',
    });

    assertNotAborted(other, 'the payout');
    assertJoinedOnce(join, counted);
    assert.deepEqual(await openCreditsOf(ports, side.into.id), [0]);
    await assertEverythingAt(watch, side.into.id);
}

/**
 * The join first: the payout recorded from the returning customer's record
 * waits for the credit, finds it the earlier subscriber's, and is refused for
 * the subscriber joined, writing nothing; recorded again from the earlier
 * subscriber's record, it pays the credit out.
 */
export async function assertAPayoutWaitsForAJoin(ports, watch) {
    const side = await aReturnWithACredit(ports);
    const creditId = await theCreditOf(ports, side);

    const { other, join, counted } = await aJoinFirst({
        ports,
        watch,
        side,
        second: () => aPayoutOf(ports, side.from.id, creditId),
        what: 'the payout',
    });

    assertJoinedOnce(join, counted);
    assert.deepEqual(refusalOf(other), [
        409,
        'SUBSCRIBER_JOINED',
        { customerNumber: side.from.customerNumber },
    ]);
    assert.deepEqual(await openCreditsOf(ports, side.into.id), [10]);
    assertNotAborted(
        await followed(aPayoutOf(ports, side.into.id, creditId)).outcome,
        'the payout recorded again',
    );
    assert.deepEqual(await openCreditsOf(ports, side.into.id), [0]);
    await assertEverythingAt(watch, side.into.id);
}
