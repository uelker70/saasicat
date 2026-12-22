// What the collections brought, in memory, as the persistence contract holds
// both adapters to keep it: a payment once by its gateway account and
// reference, settling what its invoice owes and crediting the rest, a refund
// divided across the credits — the one its payment left first, then the
// oldest — and given back once when it fails, a payout never beyond what a
// credit owes, a reversal that takes back the credit first and opens the
// invoice with the rest, given back part for part, and the cases nothing
// matched; and, where an invoice is cancelled, a cancelled invoice and its
// cancellation owing nothing, a payment settling the invoice that stands in the
// chain, and each payment's share moving onto the replacement. Each method
// decides in one synchronous step, as the turn does.

import {
    CASE_CLOSED_REFUND_ENDED,
    CASE_CLOSED_REVERSAL_GIVEN_BACK,
    REOPENING_SETTLEMENT_KINDS,
    casesCovered,
    coversLifted,
    coversOf,
    inWithdrawalOrder,
    invoiceWriteOffColumns,
    isEndedRefund,
    isOwnCreditOf,
    netByInvoice,
    openOfCredit,
    owedByInvoice,
    paidOutByCredit,
    paymentSharesOf,
    paymentSettlement,
    refundParts,
    reinstatementParts,
    reopenedByStanding,
    reversalPeriodOf,
    reversibleCreditsOf,
    stillPursuedOf,
    subscriberPaymentColumns,
    toCents,
    toInvoiceWriteOffRecord,
    toSubscriberPaymentRecord,
    withdrawalParts,
} from '@saasicat/core';

/**
 * The end of the reversal period a test's payment recorded at `at` keeps where
 * the test asks nothing of it: 120 days, counted in Berlin.
 */
export const reversibleUntilOf = (at) => reversalPeriodOf(at, 120, 'Europe/Berlin').reversibleUntil;

/**
 * `invoice`, paid already by `payment`, paid a second time at `at` by
 * `pi_twice` of the same account: nothing is owed any more, so all of the
 * second payment is a credit. Returns that payment.
 */
export async function paidASecondTime(installation, { invoice, payment }, at) {
    const recorded = await installation.payments.recordPayment({
        invoiceId: invoice.id,
        collectionId: installation.collections.attempts[0].id,
        gatewayAccount: payment.gatewayAccount,
        provider: 'stripe',
        gatewayRef: 'pi_twice',
        amount: invoice.totalGross,
        currency: invoice.currency,
        at,
        reversibleUntil: reversibleUntilOf(at),
    });
    return recorded.payment;
}

/** A refund at the gateway of all of `payment`, reported as `status` at `at`. */
export const refundOfAll = (payment, status, at) => ({
    gatewayAccount: payment.gatewayAccount,
    gatewayRef: `re_${payment.gatewayRef}`,
    paymentRef: payment.gatewayRef,
    amount: payment.amount,
    currency: payment.currency,
    status,
    at,
});

/** A payment is written with the end of its reversal period, as the column requires it. */
function refuseAPaymentWithoutItsReversalEnd(payment) {
    if (!(payment.reversibleUntil instanceof Date)) {
        throw new Error('subscriber_payments."reversibleUntil" is required');
    }
}

/** What a settlement takes off what its invoice owes: a reversal adds to it. */
const signed = (each) =>
    REOPENING_SETTLEMENT_KINDS.includes(each.kind) ? -each.amount : each.amount;

export class MemorySubscriberPayments {
    /**
     * `invoices` is the invoice store's list, which every payment is settled
     * against, and `cancellations` its cancellations.
     */
    constructor(invoices, cancellations = []) {
        this.invoices = invoices;
        this.cancellations = cancellations;
        this.payments = [];
        this.settlements = [];
        this.credits = [];
        this.entries = [];
        this.refunds = [];
        this.reversals = [];
        this.cases = [];
        this.writeOffs = [];
        this.counter = 0;
    }

    snapshot() {
        const { payments, settlements, credits, entries, refunds, reversals, cases, writeOffs } =
            this;
        return structuredClone({
            payments,
            settlements,
            credits,
            entries,
            refunds,
            reversals,
            cases,
            writeOffs,
        });
    }

    restore(saved) {
        Object.assign(this, saved);
    }

    #id(prefix) {
        this.counter += 1;
        return `${prefix}-${this.counter}`;
    }

    /** Records a settlement as both adapters do: with an id and the moment it was recorded. */
    #settle(at, settlement) {
        this.settlements.push({
            id: this.#id('settlement'),
            reversalId: null,
            cancellationId: null,
            ...settlement,
            recordedAt: at,
        });
    }

    #invoice(invoiceId) {
        const invoice = this.invoices.find((each) => each.id === invoiceId);
        if (!invoice) throw new Error(`no invoice ${invoiceId}`);
        return invoice;
    }

    #owed(invoice) {
        return owedByInvoice(
            invoice.totalGross,
            this.settlements.filter((each) => each.invoiceId === invoice.id).map(signed),
            {
                cancelled: this.cancellations.some(
                    (each) => each.cancelledInvoiceId === invoice.id,
                ),
                isCancellation: this.cancellations.some(
                    (each) => each.cancellationInvoiceId === invoice.id,
                ),
            },
        );
    }

    /** The invoice that stands in the chain of `invoiceId`, or `null` where a cancellation left none. */
    #standing(invoiceId) {
        let standing = invoiceId;
        for (;;) {
            const cancellation = this.cancellations.find(
                (each) => each.cancelledInvoiceId === standing,
            );
            if (!cancellation) return this.#invoice(standing);
            if (cancellation.replacementInvoiceId === null) return null;
            standing = cancellation.replacementInvoiceId;
        }
    }

    async sharesOf(invoiceId) {
        return paymentSharesOf(
            this.settlements
                .filter((each) => each.invoiceId === invoiceId)
                .map((each) => ({ paymentId: each.paymentId, amount: signed(each) })),
            new Map(this.payments.map((each) => [each.id, each.recordedAt])),
        );
    }

    async moveShares(move) {
        const cancelled = this.#invoice(move.cancelledInvoiceId);
        for (const part of move.parts) {
            this.#settle(move.at, {
                invoiceId: cancelled.id,
                paymentId: part.paymentId,
                kind: 'MOVED_OUT',
                amount: part.movedOut,
                cancellationId: move.cancellationId,
            });
            if (move.replacementInvoiceId && part.movedIn > 0) {
                this.#settle(move.at, {
                    invoiceId: move.replacementInvoiceId,
                    paymentId: part.paymentId,
                    kind: 'MOVED_IN',
                    amount: part.movedIn,
                    cancellationId: move.cancellationId,
                });
            }
        }
        const credits = [];
        for (const part of move.parts) {
            if (part.credited <= 0) continue;
            const credit = this.#credit(
                cancelled,
                part.credited,
                {
                    kind: 'cancellation',
                    cancellationId: move.cancellationId,
                    paymentId: part.paymentId,
                },
                move.at,
            );
            if (credit) credits.push(credit);
        }
        return credits;
    }

    #credit(invoice, amount, origin, createdAt) {
        const key =
            origin.kind === 'payment'
                ? origin.paymentId
                : origin.kind === 'invoice'
                  ? origin.invoiceId
                  : null;
        if (key !== null && this.credits.some((each) => each.originKey === key)) return null;
        const credit = {
            id: this.#id('credit'),
            subscriberId: invoice.subscriberId,
            tenantId: invoice.tenantId,
            amount,
            currency: invoice.currency,
            origin,
            createdAt,
            originKey: key,
        };
        this.credits.push(credit);
        const { originKey: _key, ...record } = credit;
        return structuredClone(record);
    }

    #standings(subscriberId) {
        return this.credits
            .filter((each) => each.subscriberId === subscriberId)
            .map(({ originKey: _key, ...credit }) => {
                const entries = this.entries.filter((each) => each.creditId === credit.id);
                return {
                    credit: structuredClone(credit),
                    entries: structuredClone(entries),
                    open: openOfCredit(credit.amount, entries),
                };
            });
    }

    async recordPayment(payment) {
        const invoice = this.#invoice(payment.invoiceId);
        if (invoice.currency !== payment.currency) throw new Error('another currency');
        const taken = this.payments.some(
            (each) =>
                each.gatewayAccount === payment.gatewayAccount &&
                each.gatewayRef === payment.gatewayRef,
        );
        if (taken) return null;
        refuseAPaymentWithoutItsReversalEnd(payment);
        const { at } = payment;
        const recorded = toSubscriberPaymentRecord({
            id: this.#id('payment'),
            ...subscriberPaymentColumns(payment, invoice),
        });
        // It settles the invoice that stands in the chain: a replacement, where
        // the invoice it was collected for was cancelled, or none.
        const standing = this.#standing(invoice.id);
        const { settles, credits } = paymentSettlement(
            payment.amount,
            standing ? this.#owed(standing) : 0,
        );
        this.payments.push(recorded);
        if (standing && settles > 0) {
            this.#settle(at, {
                invoiceId: standing.id,
                paymentId: recorded.id,
                kind: 'PAYMENT',
                amount: settles,
                reversalId: null,
            });
        }
        const credit =
            credits > 0
                ? this.#credit(invoice, credits, { kind: 'payment', paymentId: recorded.id }, at)
                : null;
        return { payment: structuredClone(recorded), settled: settles, credit };
    }

    #isCancellation(invoiceId) {
        return this.cancellations.some((each) => each.cancellationInvoiceId === invoiceId);
    }

    async creditInvoice(invoiceId, at) {
        const invoice = this.#invoice(invoiceId);
        if (invoice.totalGross >= 0 || this.#isCancellation(invoiceId)) return null;
        return this.#credit(invoice, -invoice.totalGross, { kind: 'invoice', invoiceId }, at);
    }

    async listUncredited({ limit, after }) {
        return this.invoices
            .filter(
                (invoice) =>
                    invoice.totalGross < 0 &&
                    !this.#isCancellation(invoice.id) &&
                    !this.credits.some((each) => each.originKey === invoice.id) &&
                    (after === undefined || invoice.id > after),
            )
            .map((invoice) => invoice.id)
            .sort()
            .slice(0, limit);
    }

    async recordRefund(refund) {
        const payment = this.payments.find(
            (each) =>
                each.gatewayAccount === refund.gatewayAccount &&
                each.gatewayRef === refund.paymentRef,
        );
        if (!payment) return { outcome: 'unknown-payment' };
        if (refund.currency !== payment.currency) throw new Error('another currency');
        const known = this.refunds.find(
            (each) =>
                each.gatewayAccount === refund.gatewayAccount &&
                each.gatewayRef === refund.gatewayRef,
        );
        if (known) return this.#restate(known, refund);
        const ends = isEndedRefund(refund.status);
        const written = {
            id: this.#id('refund'),
            subscriberId: payment.subscriberId,
            paymentId: payment.id,
            gatewayAccount: refund.gatewayAccount,
            gatewayRef: refund.gatewayRef,
            amount: refund.amount,
            currency: refund.currency,
            status: refund.status,
            recordedAt: refund.at,
            endedAt: ends ? refund.at : null,
        };
        this.refunds.push(written);
        if (ends)
            return {
                outcome: 'recorded',
                refund: structuredClone(written),
                parts: [],
                unmatched: 0,
                case: null,
            };
        const open = this.#standings(payment.subscriberId)
            .filter(({ credit }) => credit.currency === refund.currency)
            .map(({ credit, open: owed }) => ({ ...credit, open: owed }));
        const { parts, unmatched } = refundParts(refund.amount, payment.id, open);
        this.#entries(written, 'REFUND', parts, refund.at);
        const opened =
            unmatched > 0
                ? this.#openCase('REFUND_UNMATCHED', unmatched, payment, written, refund.at)
                : null;
        return {
            outcome: 'recorded',
            refund: structuredClone(written),
            parts,
            unmatched,
            case: opened,
        };
    }

    #restate(known, refund) {
        if (isEndedRefund(known.status) || known.status === refund.status) {
            return { outcome: 'unchanged', refund: structuredClone(known) };
        }
        const ends = isEndedRefund(refund.status);
        Object.assign(known, { status: refund.status, endedAt: ends ? refund.at : null });
        if (!ends) return { outcome: 'unchanged', refund: structuredClone(known) };
        const parts = this.entries
            .filter((each) => each.refundId === known.id && each.kind === 'REFUND')
            .map(({ creditId, amount }) => ({ creditId, amount }));
        this.#entries(known, 'REFUND_FAILED', parts, refund.at);
        const closedCases = this.#closeCases(
            (each) => each.refundId === known.id,
            CASE_CLOSED_REFUND_ENDED,
            refund.at,
        );
        return { outcome: 'given-back', refund: structuredClone(known), parts, closedCases };
    }

    #openCase(kind, amount, payment, about, at) {
        const opened = {
            id: this.#id('case'),
            subscriberId: payment.subscriberId,
            tenantId: payment.tenantId,
            kind,
            amount,
            currency: payment.currency,
            paymentId: payment.id,
            refundId: kind === 'REFUND_UNMATCHED' ? about.id : null,
            reversalId: kind === 'REFUND_UNMATCHED' ? null : about.id,
            gatewayAccount: about.gatewayAccount,
            gatewayRef: about.gatewayRef,
            recordedAt: at,
            closedAt: null,
            closedBy: null,
            note: null,
        };
        this.cases.push(opened);
        return structuredClone(opened);
    }

    #closeCases(names, note, at, only) {
        return this.cases
            .filter((each) => names(each) && each.closedAt === null)
            .filter((each) => !only || only.includes(each.id))
            .map((each) => {
                Object.assign(each, { closedAt: at, closedBy: null, note });
                return structuredClone(each);
            });
    }

    #entries(refund, kind, parts, recordedAt) {
        for (const { creditId, amount } of parts) {
            this.entries.push({
                id: this.#id('entry'),
                creditId,
                kind,
                amount,
                refundId: refund.id,
                reversalId: null,
                reference: refund.gatewayRef,
                paidOn: null,
                recordedBy: null,
                note: null,
                recordedAt,
            });
        }
    }

    async recordPayout(payout) {
        const credit = this.credits.find((each) => each.id === payout.creditId);
        if (!credit) return { outcome: 'unknown-credit' };
        if (credit.subscriberId !== payout.subscriberId) return { outcome: 'another-subscriber' };
        const owed = openOfCredit(
            credit.amount,
            this.entries.filter((each) => each.creditId === credit.id),
        );
        if (toCents(payout.amount) > toCents(owed)) return { outcome: 'exceeds-open', open: owed };
        const entry = {
            id: this.#id('entry'),
            creditId: payout.creditId,
            kind: 'PAYOUT',
            amount: payout.amount,
            refundId: null,
            reversalId: null,
            reference: payout.reference,
            paidOn: payout.paidOn,
            recordedBy: payout.recordedBy,
            note: payout.note,
            recordedAt: payout.at,
        };
        this.entries.push(entry);
        return {
            outcome: 'recorded',
            entry: structuredClone(entry),
            open: (toCents(owed) - toCents(payout.amount)) / 100,
        };
    }

    async listCredits(subscriberId) {
        return this.#standings(subscriberId);
    }

    async listSettlements(invoiceIds) {
        return structuredClone(
            this.settlements
                .filter((each) => invoiceIds.includes(each.invoiceId))
                .map((each) => {
                    const payment = this.payments.find((one) => one.id === each.paymentId);
                    const reversal =
                        each.reversalId === null
                            ? null
                            : this.reversals.find((one) => one.id === each.reversalId);
                    return {
                        ...each,
                        payment: {
                            id: payment.id,
                            provider: payment.provider,
                            gatewayAccount: payment.gatewayAccount,
                            gatewayRef: payment.gatewayRef,
                        },
                        reversal: reversal && { id: reversal.id, gatewayRef: reversal.gatewayRef },
                    };
                }),
        );
    }

    /**
     * Writes an entry as the table keeps it: refused where its checks or its
     * keys refuse it, nothing where its join or settlement took back already.
     */
    async recordWriteOffEntry(entry) {
        const row = { id: this.#id('write-off'), ...invoiceWriteOffColumns(entry) };
        const written = toInvoiceWriteOffRecord(row);
        this.#invoice(row.invoiceId);
        if (
            row.settlementId !== null &&
            !this.settlements.some((each) => each.id === row.settlementId)
        ) {
            throw new Error(`no settlement ${row.settlementId}`);
        }
        const takenBackAlready = this.writeOffs.some(
            (each) =>
                (row.joinId !== null &&
                    each.invoiceId === row.invoiceId &&
                    each.joinId === row.joinId) ||
                (row.settlementId !== null && each.settlementId === row.settlementId),
        );
        if (takenBackAlready) return null;
        this.writeOffs.push(row);
        return structuredClone(written);
    }

    async listWriteOffs(invoiceIds) {
        return this.writeOffs
            .filter((each) => invoiceIds.includes(each.invoiceId))
            .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1))
            .map((each) => toInvoiceWriteOffRecord(structuredClone(each)));
    }

    async findPaymentById(id) {
        const found = this.payments.find((each) => each.id === id);
        return found ? structuredClone(found) : null;
    }

    async findReversalById(id) {
        const found = this.reversals.find((each) => each.id === id);
        return found ? structuredClone(found) : null;
    }

    async findPaymentByRef(gatewayAccount, gatewayRef) {
        const found = this.payments.find(
            (each) => each.gatewayAccount === gatewayAccount && each.gatewayRef === gatewayRef,
        );
        return found ? structuredClone(found) : null;
    }

    async listPaymentsByInvoice(invoiceId) {
        return structuredClone(this.payments.filter((each) => each.invoiceId === invoiceId));
    }

    async listBySubscriber(subscriberId) {
        return structuredClone(
            this.payments
                .filter((each) => each.subscriberId === subscriberId)
                .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1)),
        );
    }

    async listRefundsByPayments(paymentIds) {
        return structuredClone(
            this.refunds
                .filter((each) => paymentIds.includes(each.paymentId))
                .sort((a, b) => a.recordedAt - b.recordedAt || (a.id < b.id ? -1 : 1)),
        );
    }

    /** What is still pursued of the invoice: what it owes less what stands written off of it. */
    #pursued(invoice) {
        return stillPursuedOf(
            this.#owed(invoice),
            this.writeOffs
                .filter((each) => each.invoiceId === invoice.id)
                .map((each) => toInvoiceWriteOffRecord(structuredClone(each))),
        );
    }

    /** Whether something of the invoice is still pursued, as the attempts' turn reads it. */
    stillOwes(invoiceId) {
        const invoice = this.invoices.find((each) => each.id === invoiceId);
        return invoice ? this.#pursued(invoice) > 0 : true;
    }

    /** What is still pursued of the invoice, which an attempt is written for in its turn. */
    pursuedBy(invoiceId) {
        const invoice = this.invoices.find((each) => each.id === invoiceId);
        return invoice ? this.#pursued(invoice) : null;
    }

    async owedBy(invoiceId) {
        const invoice = this.invoices.find((each) => each.id === invoiceId);
        return invoice ? this.#owed(invoice) : null;
    }

    async owedByInvoices(invoiceIds) {
        return this.invoices
            .filter((invoice) => invoiceIds.includes(invoice.id))
            .map((invoice) => ({ invoiceId: invoice.id, owed: this.#owed(invoice) }));
    }

    // The open items, as the port promises them and the persistence contract
    // holds both adapters to: by due date and number, by when a credit arose.
    async listOpenInvoices({ limit, after, overdueOn }) {
        const byDue = (a, b) =>
            (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : 0) ||
            a.numberYear - b.numberYear ||
            a.numberSequence - b.numberSequence;
        const named =
            after === undefined ? undefined : this.invoices.find((each) => each.id === after);
        const following = this.invoices
            .filter((invoice) => this.#pursued(invoice) > 0)
            .filter((invoice) => overdueOn === undefined || invoice.dueDate < overdueOn)
            .filter((invoice) => !named || byDue(invoice, named) > 0)
            .sort(byDue);
        return {
            invoices: following
                .slice(0, limit)
                .map((invoice) => ({ invoiceId: invoice.id, owed: this.#pursued(invoice) })),
            hasMore: following.length > limit,
        };
    }

    async listOpenCredits({ limit, after }) {
        const byCreated = (a, b) =>
            a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
        const named =
            after === undefined ? undefined : this.credits.find((each) => each.id === after);
        const following = this.#openStandings()
            .filter(({ credit }) => !named || byCreated(credit, named) > 0)
            .sort((a, b) => byCreated(a.credit, b.credit));
        return {
            credits: following.slice(0, limit).map(({ credit, open }) => ({ credit, open })),
            hasMore: following.length > limit,
        };
    }

    async openItemTotals(today) {
        const invoices = new Map();
        for (const invoice of this.invoices) {
            const owed = toCents(this.#pursued(invoice));
            if (owed <= 0) continue;
            const sum = invoices.get(invoice.currency) ?? { owed: 0, overdue: 0 };
            sum.owed += owed;
            if (invoice.dueDate < today) sum.overdue += owed;
            invoices.set(invoice.currency, sum);
        }
        const credits = new Map();
        for (const { credit, open } of this.#openStandings()) {
            credits.set(credit.currency, (credits.get(credit.currency) ?? 0) + toCents(open));
        }
        const byCurrency = (a, b) => (a[0] < b[0] ? -1 : 1);
        return {
            invoices: [...invoices].sort(byCurrency).map(([currency, sum]) => ({
                currency,
                owed: sum.owed / 100,
                overdue: sum.overdue / 100,
            })),
            credits: [...credits]
                .sort(byCurrency)
                .map(([currency, cents]) => ({ currency, open: cents / 100 })),
        };
    }

    #openStandings() {
        return [...new Set(this.credits.map((each) => each.subscriberId))]
            .flatMap((subscriberId) => this.#standings(subscriberId))
            .filter(({ open }) => open > 0);
    }

    async recordReversal(reported) {
        const payment = this.payments.find(
            (each) =>
                each.gatewayAccount === reported.gatewayAccount &&
                each.gatewayRef === reported.paymentRef,
        );
        if (!payment) return { outcome: 'unknown-payment' };
        if (reported.currency !== payment.currency) throw new Error('another currency');
        let reversal = this.reversals.find(
            (each) =>
                each.gatewayAccount === reported.gatewayAccount &&
                each.gatewayRef === reported.gatewayRef,
        );
        if (!reversal) {
            reversal = {
                id: this.#id('reversal'),
                subscriberId: payment.subscriberId,
                tenantId: payment.tenantId,
                paymentId: payment.id,
                gatewayAccount: reported.gatewayAccount,
                gatewayRef: reported.gatewayRef,
                amount: 0,
                currency: reported.currency,
                fromCredit: 0,
                reinstated: 0,
                reinstatedToCases: 0,
                recordedAt: reported.at,
                reinstatedAt: null,
            };
            this.reversals.push(reversal);
        }
        let withdrawal = null;
        const withdrawn = toCents(reported.withdrawn) - toCents(reversal.amount);
        if (withdrawn > 0) {
            const taken = this.#withdraw(reversal, payment, withdrawn / 100, reported.at);
            reversal.amount = reported.withdrawn;
            reversal.fromCredit = (toCents(reversal.fromCredit) + toCents(taken.fromCredit)) / 100;
            withdrawal = taken.withdrawal;
        }
        let reinstatement = null;
        const given =
            Math.min(toCents(reported.reinstated), toCents(reversal.amount)) -
            toCents(reversal.reinstated);
        if (given > 0) {
            const givenBack = this.#reinstate(reversal, payment, given / 100, reported.at);
            reinstatement = givenBack.reinstatement;
            reversal.reinstated = (toCents(reversal.reinstated) + given) / 100;
            reversal.reinstatedToCases =
                (toCents(reversal.reinstatedToCases) + toCents(givenBack.toCases)) / 100;
            reversal.reinstatedAt = reported.at;
        }
        if (!withdrawal && !reinstatement) {
            return { outcome: 'unchanged', reversal: structuredClone(reversal) };
        }
        return {
            outcome: 'recorded',
            reversal: structuredClone(reversal),
            withdrawal,
            reinstatement,
        };
    }

    /**
     * What `payment` brought, as a withdrawal of it reads it now: the credits it
     * left, what it still settles on each invoice, and the open credits other
     * payments for those invoices left.
     */
    #brought(payment) {
        const taken = this.reversals
            .filter((each) => each.paymentId === payment.id)
            .reduce((sum, each) => sum + toCents(each.fromCredit), 0);
        const openOf = (credit) =>
            openOfCredit(
                credit.amount,
                this.entries.filter((each) => each.creditId === credit.id),
            );
        const own = reversibleCreditsOf(
            this.credits
                .filter((each) => isOwnCreditOf(each, payment.id))
                .map((each) => ({
                    creditId: each.id,
                    amount: each.amount,
                    createdAt: each.createdAt,
                    open: openOf(each),
                })),
            taken / 100,
        );
        const invoices = netByInvoice(
            this.settlements
                .filter((each) => each.paymentId === payment.id)
                .map((each) => ({ invoiceId: each.invoiceId, amount: signed(each) })),
        ).map((net) => ({ invoiceId: net.invoiceId, left: net.amount }));
        const others = new Set(
            this.payments
                .filter(
                    (each) =>
                        each.id !== payment.id &&
                        invoices.some((invoice) => invoice.invoiceId === each.invoiceId),
                )
                .map((each) => each.id),
        );
        const covering = this.credits
            .filter((each) => others.has(each.originKey))
            .sort((a, b) => a.createdAt - b.createdAt)
            .map((each) => ({ creditId: each.id, open: openOf(each) }));
        return { own, invoices, covering };
    }

    #writeTaken(reversal, credits, invoices, at) {
        for (const part of credits) this.#reversalEntry(reversal, 'REVERSAL', part, at);
        for (const part of invoices) {
            this.#settle(at, {
                invoiceId: part.invoiceId,
                paymentId: reversal.paymentId,
                kind: 'REVERSAL',
                amount: part.amount,
                reversalId: reversal.id,
            });
        }
    }

    #withdraw(reversal, payment, amount, at) {
        const brought = this.#brought(payment);
        const parts = withdrawalParts(amount, brought.own, brought.invoices, brought.covering);
        const own = new Set(
            this.reversals.filter((each) => each.paymentId === payment.id).map((each) => each.id),
        );
        const covers = brought.own.flatMap((credit) =>
            coversOf(
                this.entries.filter((each) => each.creditId === credit.creditId),
                own,
            ).map((cover) => ({ creditId: credit.creditId, ...cover })),
        );
        const { lifted, unmatched } = coversLifted(parts, covers);
        const takenOfOwn = new Map();
        for (const part of [...parts.credits, ...lifted]) {
            takenOfOwn.set(
                part.creditId,
                (takenOfOwn.get(part.creditId) ?? 0) + toCents(part.amount),
            );
        }
        const credits = brought.own
            .filter((credit) => (takenOfOwn.get(credit.creditId) ?? 0) > 0)
            .map((credit) => ({
                creditId: credit.creditId,
                amount: takenOfOwn.get(credit.creditId) / 100,
            }));
        this.#writeTaken(reversal, [...credits, ...parts.covering], parts.invoices, at);
        const uncovered = lifted.map((cover) => this.#lift(cover, at));
        const opened =
            unmatched > 0
                ? this.#openCase('REVERSAL_UNMATCHED', unmatched, payment, reversal, at)
                : null;
        return {
            fromCredit: parts.fromCredit,
            withdrawal: {
                credits,
                covering: parts.covering,
                invoices: parts.invoices,
                uncovered,
                unmatched,
                case: opened,
            },
        };
    }

    /**
     * The cover given back to the credit that gave it, and its reversal taking
     * it as a withdrawal of its payment would without that credit.
     */
    #lift(cover, at) {
        const covered = this.reversals.find((each) => each.id === cover.reversalId);
        const payment = this.payments.find((each) => each.id === covered.paymentId);
        this.#reversalEntry(
            covered,
            'REVERSAL_TAKEN_BACK',
            { creditId: cover.creditId, amount: cover.amount },
            at,
        );
        const brought = this.#brought(payment);
        const parts = withdrawalParts(
            cover.amount,
            brought.own,
            brought.invoices,
            brought.covering,
        );
        this.#writeTaken(covered, [...parts.credits, ...parts.covering], parts.invoices, at);
        covered.fromCredit = (toCents(covered.fromCredit) + toCents(parts.fromCredit)) / 100;
        return {
            reversalId: covered.id,
            paymentId: covered.paymentId,
            amount: cover.amount,
            credits: parts.credits,
            covering: parts.covering,
            invoices: parts.invoices,
            unmatched: parts.unmatched,
            case:
                parts.unmatched > 0
                    ? this.#openCase('REVERSAL_UNMATCHED', parts.unmatched, payment, covered, at)
                    : null,
        };
    }

    #reinstate(reversal, payment, amount, at) {
        const cases = this.cases.filter((each) => each.reversalId === reversal.id);
        const unmatched = cases.reduce((sum, each) => sum + toCents(each.amount), 0);
        const coveredBefore = toCents(reversal.reinstatedToCases);
        const parts = reinstatementParts(amount, {
            unmatched: (unmatched - coveredBefore) / 100,
            credits: inWithdrawalOrder(
                paidOutByCredit(this.entries.filter((each) => each.reversalId === reversal.id)),
                this.credits,
                payment.id,
            ).map((part) => ({ creditId: part.creditId, left: part.amount })),
            invoices: (() => {
                const nets = netByInvoice(
                    this.settlements
                        .filter((each) => each.reversalId === reversal.id)
                        .map((each) => ({ invoiceId: each.invoiceId, amount: signed(each) })),
                );
                const standing = new Map(
                    nets.map((net) => [net.invoiceId, this.#standing(net.invoiceId)?.id ?? null]),
                );
                return reopenedByStanding(nets, standing).map((reopened) => ({
                    ...reopened,
                    owed: this.#owed(this.#invoice(reopened.invoiceId)),
                }));
            })(),
        });
        const closedCases = this.#closeCases(
            (each) => each.reversalId === reversal.id,
            CASE_CLOSED_REVERSAL_GIVEN_BACK,
            at,
            casesCovered(cases, (coveredBefore + toCents(parts.covered)) / 100),
        );
        for (const part of parts.credits)
            this.#reversalEntry(reversal, 'REVERSAL_TAKEN_BACK', part, at);
        for (const part of parts.invoices) {
            this.#settle(at, {
                invoiceId: part.invoiceId,
                paymentId: payment.id,
                kind: 'REINSTATEMENT',
                amount: part.amount,
                reversalId: reversal.id,
            });
        }
        const credit =
            parts.credited > 0
                ? this.#credit(
                      payment,
                      parts.credited,
                      { kind: 'reversal', reversalId: reversal.id },
                      at,
                  )
                : null;
        return {
            reinstatement: {
                closedCases,
                credits: parts.credits,
                invoices: parts.invoices,
                credit,
            },
            toCases: parts.covered,
        };
    }

    #reversalEntry(reversal, kind, part, recordedAt) {
        this.entries.push({
            id: this.#id('entry'),
            creditId: part.creditId,
            kind,
            amount: part.amount,
            refundId: null,
            reversalId: reversal.id,
            reference: reversal.gatewayRef,
            paidOn: null,
            recordedBy: null,
            note: null,
            recordedAt,
        });
    }

    async listCases(filter, { limit, after }) {
        const found = this.cases.filter(
            (each) =>
                (each.closedAt === null) === (filter.state === 'open') &&
                (filter.subscriberId === undefined || each.subscriberId === filter.subscriberId),
        );
        const from = after ? found.findIndex((each) => each.id === after) + 1 : 0;
        return structuredClone(found.slice(from, from + limit));
    }

    async closeCase(close) {
        const found = this.cases.find((each) => each.id === close.caseId);
        if (!found) return { outcome: 'unknown-case' };
        if (found.closedAt !== null)
            return { outcome: 'already-closed', case: structuredClone(found) };
        Object.assign(found, { closedAt: close.at, closedBy: close.closedBy, note: close.note });
        return { outcome: 'closed', case: structuredClone(found) };
    }

    async accountsHoldingCredits() {
        const accounts = new Set();
        for (const { credit, open } of this.credits.flatMap((each) =>
            this.#standings(each.subscriberId).filter((standing) => standing.credit.id === each.id),
        )) {
            const paymentId =
                credit.origin.kind === 'payment'
                    ? credit.origin.paymentId
                    : credit.origin.kind === 'reversal'
                      ? this.reversals.find((each) => each.id === credit.origin.reversalId)
                            ?.paymentId
                      : null;
            const payment = this.payments.find((each) => each.id === paymentId);
            if (payment && open > 0) accounts.add(payment.gatewayAccount);
        }
        return [...accounts].sort();
    }
}
