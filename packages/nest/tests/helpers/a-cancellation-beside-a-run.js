// The operator's cancellation of a month's invoice beside what else writes the
// subscriber's account, at one moment: the run that charges it, and the return
// that compares what it will ask with what its page showed (`SC-PRIC-120`).
// Each reads the journal and writes what follows from it, and neither writes a
// row the other reads (`SC-PRIC-136`). Run over the in-memory ports here and over both shipped
// adapters against PostgreSQL in theirs, since only a database proves that the
// two wait for each other.
//
// `ports` is what each of them hands in: `transactions`, `ledger`, `contracts`,
// `subscribers` and `invoices`, as the application binds them. The subscription
// itself, the withdrawal it was told of and everything else stay in memory.

import assert from 'node:assert/strict';

import { contractPartiesOf } from '@saasicat/core';

import {
    InvoiceCancellationService,
    SubscriptionInvoiceService,
    TaxTreatments,
} from '../../dist/billing/index.js';
import { SubscriberService } from '../../dist/subscriber/index.js';
import { FakeInstallationMarkRepository } from '../../dist/testing/index.js';
import { APRIL, APRILS_WINDOW, EXPORT_WITHDRAWN, on, standard } from './an-invoiced-account.js';
import { aJournal, anAccount } from './charge-journal.js';
import {
    ADDRESS,
    INVOICING_SETTINGS,
    ISSUER,
    anInvoicingInstallation,
    invoicingAdapter,
} from './invoice-run.js';
import { rowLocks, runnerOf } from './row-locks.js';
import { assertWaits, followed, stoppedBefore, untilStopped } from './two-at-one-lock.js';

const ENDED = on('04-20');
const CANCELLED = on('04-22');
const BACK = on('04-16');

/** The ports in memory: one lock per subscriber, held until the transaction that took it ends. */
export function portsInMemory() {
    const locks = rowLocks();
    const { store, journal, contracts, subscriberRepository } = anInvoicingInstallation();
    return {
        transactions: runnerOf(locks, 'transaction'),
        ledger: { ...aJournal(journal), holdAccount: locks.take },
        contracts,
        subscribers: subscriberRepository,
        invoices: store,
    };
}

/**
 * April charged at 49, invoiced and its document archived, over `ports`: the
 * account, the contract it was charged under, and `cancellationOver`, which
 * cancels the month's invoice at `at` over a ledger of the test's.
 */
async function anInvoicedMonth(ports) {
    const { transactions, ledger, contracts, invoices } = ports;
    const taxes = new TaxTreatments(INVOICING_SETTINGS, invoicingAdapter());
    const subscribers = new SubscriberService(ports.subscribers, INVOICING_SETTINGS, taxes);
    const subscriber = await subscribers.createForTenant('t1', {
        legalName: 'Fahrschule Weber',
        ...ADDRESS,
        invoiceEmail: 'billing@example.com',
    });
    const account = anAccount({
        subscription: APRILS_WINDOW,
        subscriber,
        parties: contractPartiesOf(subscriber, ISSUER),
        contracts,
        ledger,
        transactions,
    });
    const contract = await account.contract({ effectiveFrom: APRIL, lineItems: [standard()] });
    await account.charge(APRIL);

    const issuing = new SubscriptionInvoiceService(
        invoices,
        contracts,
        ledger,
        subscribers,
        taxes,
        INVOICING_SETTINGS,
        null,
        null,
        null,
        null,
        new FakeInstallationMarkRepository(),
    );
    await issuing.issueDue(APRIL);
    const [april] = await invoices.listBySubscriber(subscriber.id);
    await archived(invoices, april);

    return {
        account,
        contract,
        cancellationOver: (journal, owed, at = CANCELLED) =>
            new InvoiceCancellationService(
                invoices,
                journal,
                subscribers,
                issuing,
                taxes,
                INVOICING_SETTINGS,
                transactions,
                null,
                null,
                null,
                null,
                contracts,
                account.serviceOver(journal),
            ).cancel(
                april.id,
                {
                    reason: 'Not owed in full',
                    lines: [{ position: april.lines[0].position, owed }],
                },
                'anna',
                at,
            ),
        /** The plan's entries, as `[origin, amount]`, by the day they are for. */
        entries: async () =>
            (await ledger.listBySubscription('sub-1')).map((row) => [row.origin, row.amountNet]),
    };
}

/**
 * That month, then the subscription ended at once on the 20th under a
 * withdrawal, the run that credits its rest still to come: `runOver` is that
 * run over a ledger of the test's.
 */
async function aMonthEndedAndNotYetCredited(ports) {
    const { account, ...month } = await anInvoicedMonth(ports);
    account.toldOfWithdrawal(EXPORT_WITHDRAWN);
    account.endAtOnce(ENDED);
    return {
        ...month,
        runOver: (journal) => account.serviceOver(journal).recordDueCharges('t1', ENDED),
    };
}

/**
 * That month, then the subscription ended by the operator on the 10th with
 * nothing credited, and its tenant back on the 16th on STANDARD at 59, half of
 * April left. `returnOver` is what a return does to the account in its
 * transaction, over a ledger of the test's: it answers what it compares with
 * the amount its page showed, and charges it.
 */
async function aMonthTheTenantComesBackIn(ports) {
    const { transactions, contracts } = ports;
    const { account, contract, ...month } = await anInvoicedMonth(ports);
    const ended = on('04-10');
    await contracts.terminate(contract.id, {
        tenantId: 't1',
        effectiveUntil: ended,
        status: 'terminated',
    });
    Object.assign(account.subscription, {
        status: 'CANCELED',
        canceledAt: ended,
        canceledEffectiveAt: ended,
    });
    const opening = {
        billingCycle: 'MONTHLY',
        planVersionId: 'pv-standard',
        periodStart: BACK,
        periodEnd: on('05-16'),
        timeZone: 'Europe/Berlin',
        contract: account.contractData({ effectiveFrom: BACK, lineItems: [standard(59)] }),
    };
    return {
        ...month,
        returnOver: (journal) =>
            transactions.run(async (tx) => {
                const charges = account.serviceOver(journal);
                await charges.holdAccountOf('t1', tx);
                const { dueNet } = await charges.chargesOfOpening('t1', opening, tx);
                await contracts.create(opening.contract, tx);
                Object.assign(account.subscription, {
                    status: 'ACTIVE',
                    canceledAt: null,
                    canceledEffectiveAt: null,
                    currentPeriodStart: opening.periodStart,
                    currentPeriodEnd: opening.periodEnd,
                    billingAnchorDay: 16,
                });
                await charges.recordDueChargesOn('t1', BACK, tx);
                return dueNet;
            }),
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

/**
 * The run that credits the end holds the account, its credit not written yet:
 * the cancellation waits, and takes back what the run credits.
 */
export async function assertACancellationWaitsForTheRun(ports) {
    const month = await aMonthEndedAndNotYetCredited(ports);
    const writing = stoppedBefore(ports.ledger, 'recordCharges');

    const run = followed(month.runOver(writing.port));
    await untilStopped(writing, run);
    const cancellation = followed(month.cancellationOver(ports.ledger, 0));
    // Let through either way, or its transaction would stay open.
    await assertWaits(cancellation, 'the cancellation').finally(writing.goOn);

    assert.ifError((await run.outcome).error);
    assert.ifError((await cancellation.outcome).error);
    assert.deepEqual(byOrigin(await month.entries()), [
        ['activation', 49],
        ['correction', -49],
        ['credit', -17.97],
        ['restTakenBack', 17.97],
    ]);
}

/**
 * The cancellation holds the account, what it corrects not written yet: the
 * run that credits the end waits, and credits what April still costs.
 */
export async function assertARunWaitsForTheCancellation(ports) {
    const month = await aMonthEndedAndNotYetCredited(ports);
    const writing = stoppedBefore(ports.ledger, 'recordCharges');

    const cancellation = followed(month.cancellationOver(writing.port, 29));
    await untilStopped(writing, cancellation);
    const run = followed(month.runOver(ports.ledger));
    // Let through either way, or its transaction would stay open.
    await assertWaits(run, 'the run').finally(writing.goOn);

    assert.ifError((await cancellation.outcome).error);
    assert.ifError((await run.outcome).error);
    assert.deepEqual(byOrigin(await month.entries()), [
        ['activation', 49],
        ['correction', -20],
        ['credit', -10.64],
    ]);
}

/**
 * The return holds the account, what it asks compared and not charged yet: the
 * cancellation waits, the return is charged at what was compared, and the
 * cancellation takes back what it set off.
 */
export async function assertACancellationWaitsForAReturn(ports) {
    const month = await aMonthTheTenantComesBackIn(ports);
    const writing = stoppedBefore(ports.ledger, 'recordCharges');

    const returning = followed(month.returnOver(writing.port));
    await untilStopped(writing, returning);
    const cancellation = followed(month.cancellationOver(ports.ledger, 0, BACK));
    // Let through either way, or its transaction would stay open.
    await assertWaits(cancellation, 'the cancellation').finally(writing.goOn);

    const { value: compared, error } = await returning.outcome;
    assert.ifError(error);
    assert.equal(compared, 34.5);
    assert.ifError((await cancellation.outcome).error);
    assert.deepEqual(byOrigin(await month.entries()), [
        ['activation', 49],
        ['correction', -49],
        ['planChange', 34.5],
        ['restTakenBack', 24.5],
    ]);
}

/**
 * The cancellation holds the account, what it corrects not written yet: the
 * return waits, and compares and charges what its plan costs with nothing left
 * of April to set off.
 */
export async function assertAReturnWaitsForTheCancellation(ports) {
    const month = await aMonthTheTenantComesBackIn(ports);
    const writing = stoppedBefore(ports.ledger, 'recordCharges');

    const cancellation = followed(month.cancellationOver(writing.port, 0, BACK));
    await untilStopped(writing, cancellation);
    const returning = followed(month.returnOver(ports.ledger));
    // Let through either way, or its transaction would stay open.
    await assertWaits(returning, 'the return').finally(writing.goOn);

    assert.ifError((await cancellation.outcome).error);
    const { value: compared, error } = await returning.outcome;
    assert.ifError(error);
    assert.equal(compared, 59);
    assert.deepEqual(byOrigin(await month.entries()), [
        ['activation', 49],
        ['correction', -49],
        ['planChange', 59],
    ]);
}

/**
 * The same two where neither takes the account's turn: the cancellation comes
 * to its end while the run is stopped before its write, because the run holds
 * no row and the cancellation only its invoice's chain — and the rest of a
 * month that costs nothing stays credited. What the turn is there for.
 */
export async function assertWithoutTheTurnTheyPassEachOther(ports) {
    const month = await aMonthEndedAndNotYetCredited(ports);
    const turnless = withoutTheTurn(ports.ledger);
    const writing = stoppedBefore(turnless, 'recordCharges');

    const run = followed(month.runOver(writing.port));
    await untilStopped(writing, run);
    const { error } = await followed(month.cancellationOver(turnless, 0)).outcome.finally(
        writing.goOn,
    );

    assert.ifError(error);
    assert.ifError((await run.outcome).error);
    assert.deepEqual(byOrigin(await month.entries()), [
        ['activation', 49],
        ['correction', -49],
        ['credit', -17.97],
    ]);
}

/** `ledger`, with the account's turn taken by nobody. */
function withoutTheTurn(ledger) {
    return new Proxy(ledger, {
        get(target, name) {
            if (name === 'holdAccount') return async () => {};
            const value = target[name];
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
}

const byOrigin = (entries) => entries.toSorted(([a], [b]) => a.localeCompare(b));
