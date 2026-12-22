// A decision about what an invoice still owes, made on what stands while it is
// made: in the turn of the subscriber's account and then of the invoice's
// chain, on one transaction — the order every path that takes both takes them
// in (`SubscriberLedgerRepository.holdAccount`). A payment, a reversal, a
// cancellation or a join of the subscriber waits for it or is waited for, so
// what is read here is what stands when the decision is written
// (`SC-PRIC-036`). Shared by what an operator decides about an invoice nothing
// collects any more: its write-off, and the mailing of a payment link.

import { ConflictException, NotFoundException } from '@nestjs/common';
import {
    INVOICE_ERROR_CODES,
    UNSETTLED_COLLECTION_STATUSES,
    type InvoiceCollectionRecord,
    type InvoiceCollectionRepository,
    type InvoiceWriteOffState,
    type PlatformErrorCode,
    type SubscriberLedgerRepository,
    type SubscriberPaymentRepository,
    type SubscriberRecord,
    type SubscriptionInvoiceChain,
    type SubscriptionInvoiceRecord,
    type SubscriptionInvoiceRepository,
    type TenantDeletionRecordPort,
    type TransactionContext,
    type TransactionRunner,
} from '@saasicat/core';

import { codedError } from '../../errors/coded-error.js';
import type { SubscriberService } from '../../subscriber/subscriber.service.js';

/** What a turn holds and reads through. */
export interface InvoiceTurnPorts {
    readonly invoices: Pick<SubscriptionInvoiceRepository, 'findById' | 'holdChain'>;
    readonly ledger: Pick<SubscriberLedgerRepository, 'holdAccount'>;
    readonly subscribers: Pick<SubscriberService, 'requireById'>;
    readonly payments: Pick<SubscriberPaymentRepository, 'owedBy' | 'listWriteOffs'>;
    readonly collections: Pick<InvoiceCollectionRepository, 'listByInvoice'>;
    /** `null` where no tenant is ever deleted, and so none is being. */
    readonly deletions: Pick<TenantDeletionRecordPort, 'findForSubscriber'> | null;
}

/** An invoice in its turn: what was read of it, on the transaction the turn is held on. */
export interface InvoiceInTurn {
    readonly invoice: SubscriptionInvoiceRecord;
    readonly chain: SubscriptionInvoiceChain;
    readonly subscriber: SubscriberRecord;
    /**
     * What it owes and what stands in the way of settling it another way, but
     * for its payment links: each decision reads what it needs of them itself.
     */
    readonly standing: Omit<InvoiceWriteOffState, 'stillPayable'>;
    /**
     * Every attempt of every invoice of the chain: the money of one on its way
     * for an invoice the chain replaced settles the invoice that stands.
     */
    readonly attempts: readonly InvoiceCollectionRecord[];
    readonly tx: TransactionContext;
}

/**
 * What one turn came to: what was decided, or the subscriber a join moved the
 * invoice to after it was read, whose account's turn was not the one taken.
 */
type TurnOutcome<T> = { decided: T } | { movedTo: string; number: string };

/**
 * What a turn reads before its transaction: whose account the invoice stands
 * in, and whether the deletion of one of that subscriber's tenants is open.
 */
interface ReadBeside {
    readonly subscriberId: string;
    readonly deletionUnderWay: boolean;
}

/**
 * Runs `decide` on invoice `invoiceId` in its turn and returns what it
 * answers; where it throws, nothing it wrote on the turn's transaction stands.
 * Refused with `SUBSCRIPTION_INVOICE_NOT_FOUND` (404) for no such invoice.
 *
 * A join that moved the invoice between the read and the turn has the turn of
 * the account it stands in now taken instead, once. Moved again meanwhile, it
 * is refused with `tenantLive` (409): a join moves an invoice only to the
 * subscriber it gives a live tenant (`SC-ADM-027`).
 */
export async function inTurnOfTheInvoice<T>(
    ports: InvoiceTurnPorts,
    transactions: TransactionRunner,
    invoiceId: string,
    tenantLive: PlatformErrorCode,
    decide: (turn: InvoiceInTurn) => Promise<T>,
): Promise<T> {
    const read = await ports.invoices.findById(invoiceId);
    const first = await oneTurn(
        ports,
        transactions,
        invoiceId,
        read && (await readBeside(ports, read.subscriberId)),
        decide,
    );
    if ('decided' in first) return first.decided;
    const second = await oneTurn(
        ports,
        transactions,
        invoiceId,
        await readBeside(ports, first.movedTo),
        decide,
    );
    if ('decided' in second) return second.decided;
    throw new ConflictException(codedError(tenantLive, { number: second.number }));
}

/**
 * Whether the deletion of one of `subscriberId`'s tenants is open, read before
 * the turn through a port that takes no transaction. A deletion is open only
 * while its tenant is linked, and closes the link in the transaction that
 * closes it, so what the turn reads of the subscriber refuses either way; this
 * read only says which of the two refusals it is.
 */
async function readBeside(ports: InvoiceTurnPorts, subscriberId: string): Promise<ReadBeside> {
    const deletions = (await ports.deletions?.findForSubscriber(subscriberId)) ?? [];
    return {
        subscriberId,
        deletionUnderWay: deletions.some((deletion) => deletion.closedAt === null),
    };
}

/**
 * One turn: the account of the subscriber `read` names, then the invoice's
 * chain, on one transaction, and every read after them on it.
 */
function oneTurn<T>(
    ports: InvoiceTurnPorts,
    transactions: TransactionRunner,
    invoiceId: string,
    read: ReadBeside | null,
    decide: (turn: InvoiceInTurn) => Promise<T>,
): Promise<TurnOutcome<T>> {
    return transactions.run<TurnOutcome<T>>(async (tx) => {
        if (read) await ports.ledger.holdAccount(read.subscriberId, tx);
        const chain = await ports.invoices.holdChain(invoiceId, tx);
        const invoice = chain?.invoices.find((each) => each.id === invoiceId);
        if (!chain || !invoice) {
            throw new NotFoundException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NOT_FOUND, { invoiceId }),
            );
        }
        if (invoice.subscriberId !== read?.subscriberId) {
            return { movedTo: invoice.subscriberId, number: invoice.number };
        }
        const attempts: InvoiceCollectionRecord[] = [];
        for (const each of chain.invoices) {
            attempts.push(...(await ports.collections.listByInvoice(each.id, tx)));
        }
        const owed = await ports.payments.owedBy(invoice.id, tx);
        if (owed === null) throw new Error(`Invoice ${invoice.id} is in its chain and not there.`);
        const subscriber = await ports.subscribers.requireById(invoice.subscriberId, tx);
        const standing = {
            invoice: { number: invoice.number, owed, currency: invoice.currency },
            writeOffs: await ports.payments.listWriteOffs([invoice.id], tx),
            deletionUnderWay: read.deletionUnderWay,
            tenantLive: subscriber.tenantId !== null,
            collectionUnderWay: attempts.some((attempt) =>
                UNSETTLED_COLLECTION_STATUSES.includes(attempt.status),
            ),
        };
        return { decided: await decide({ invoice, chain, subscriber, standing, attempts, tx }) };
    });
}
