// What an invoice its subscriber will not pay still owes, written off by the
// operator once the subscriber has no live tenant (`SC-PRIC-125`,
// `SC-ADM-064`): an entry of its own with the day in the installation's zone,
// the amount and the reason, and the invoice stays as it was issued — the
// claim stands in law, the operator only stops pursuing it. A collection of it
// only planned is withdrawn with it.
//
// Decided and written in one transaction, in the turn of the subscriber's
// account and then of the invoice's chain, the order every path that takes
// both takes them in (`SubscriberLedgerRepository.holdAccount`): a payment, a
// reversal, a cancellation or a join of the subscriber waits for it or is
// waited for, so what is decided is what stands when the entry is written
// (`SC-PRIC-036`). The write-off is confirmed against the amount the operator
// was shown, and refused with the amount owed now where it moved meanwhile.
//
// Platform-wide: the invoice is a former customer's, read and written inside
// `RlsBypassPort`.

import {
    ConflictException,
    Inject,
    Injectable,
    NotFoundException,
    type OnModuleInit,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import {
    INVOICE_ERROR_CODES,
    INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    UNSETTLED_COLLECTION_STATUSES,
    dayInZone,
    installationZoneOf,
    invoiceWriteOffRefusal,
    stillPursuedOf,
    writtenReasonOf,
    writtenReasonProblem,
    type InvoiceCollectionRecord,
    type InvoiceCollectionRepository,
    type InvoiceWriteOffRecord,
    type InvoiceWriteOffRequest,
    type InvoiceWriteOffState,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriberLedgerRepository,
    type SubscriberPaymentRepository,
    type SubscriptionInvoiceChain,
    type SubscriptionInvoiceRecord,
    type SubscriptionInvoiceRepository,
    type TenantDeletionRecordPort,
    type TransactionContext,
    type TransactionRunner,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { codedError } from '../../errors/coded-error.js';
import { SubscriberService } from '../../subscriber/subscriber.service.js';
import { CONTRACT_TRANSACTION_RUNNER_TOKEN } from '../../subscription-contract/subscription-contract.tokens.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from '../charges/subscriber-charge.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { TENANT_DELETION_RECORD_PORT_TOKEN } from '../tenant-billing.tokens.js';
import {
    INVOICE_COLLECTION_REPOSITORY_TOKEN,
    SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN,
} from './invoice-collection.tokens.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';

/** The audit action a write-off is recorded under (`SC-ADM-064`). */
export const INVOICE_WRITTEN_OFF_AUDIT_ACTION = 'SUBSCRIPTION_INVOICE_WRITTEN_OFF';

/**
 * The audit entry of a write-off: the invoice by its number and the tenant it
 * was for, what was written off on which day, the operator's reason, and how
 * many of its collections that were only planned were withdrawn with it.
 */
export function invoiceWriteOffAudit(written: WrittenOffInvoice): {
    entity: 'SubscriptionInvoice';
    entityId: string;
    action: typeof INVOICE_WRITTEN_OFF_AUDIT_ACTION;
    changes: {
        tenantId: string;
        number: string;
        entryId: string;
        amount: number;
        currency: string;
        day: string;
        reason: string;
        withdrawnCollections: number;
    };
} {
    const { invoice, entry } = written;
    return {
        entity: 'SubscriptionInvoice',
        entityId: invoice.id,
        action: INVOICE_WRITTEN_OFF_AUDIT_ACTION,
        changes: {
            tenantId: invoice.tenantId,
            number: invoice.number,
            entryId: entry.id,
            amount: entry.amount,
            currency: invoice.currency,
            day: entry.day,
            reason: entry.reason,
            withdrawnCollections: written.withdrawnCollections,
        },
    };
}

/** What a write-off wrote. */
export interface WrittenOffInvoice {
    /** The invoice as it was issued, which the write-off leaves as it is. */
    invoice: SubscriptionInvoiceRecord;
    entry: Extract<InvoiceWriteOffRecord, { kind: 'WRITE_OFF' }>;
    /** The collections of the invoice's chain that were planned and are not made. */
    withdrawnCollections: number;
}

/**
 * What one turn came to: the write-off, or the subscriber a join moved the
 * invoice to after it was read, whose account's turn was not the one taken.
 */
type TurnOutcome = { written: WrittenOffInvoice } | { movedTo: string; number: string };

/**
 * What a turn reads before its transaction: whose account the invoice stands
 * in, and whether the deletion of one of that subscriber's tenants is open.
 */
interface ReadBeside {
    readonly subscriberId: string;
    readonly deletionUnderWay: boolean;
}

@Injectable()
export class InvoiceWriteOffService implements OnModuleInit {
    constructor(
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: Pick<SubscriptionInvoiceRepository, 'findById' | 'holdChain'>,
        @Inject(SUBSCRIBER_LEDGER_REPOSITORY_TOKEN)
        private readonly ledger: Pick<SubscriberLedgerRepository, 'holdAccount'>,
        @Inject(SubscriberService)
        private readonly subscribers: Pick<SubscriberService, 'requireById'>,
        @Inject(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN)
        private readonly payments: Pick<
            SubscriberPaymentRepository,
            'owedBy' | 'listWriteOffs' | 'recordWriteOffEntry'
        >,
        @Inject(INVOICE_COLLECTION_REPOSITORY_TOKEN)
        private readonly collections: Pick<
            InvoiceCollectionRepository,
            'listByInvoice' | 'withdraw'
        >,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        // Optional here only so that the start can say why; see `onModuleInit`.
        @Optional()
        @Inject(CONTRACT_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner | null = null,
        // Absent where no tenant is ever deleted, and so none is being.
        @Optional()
        @Inject(TENANT_DELETION_RECORD_PORT_TOKEN)
        private readonly deletions: Pick<
            TenantDeletionRecordPort,
            'findForSubscriber'
        > | null = null,
        // An operator acts across tenants; where row-level security is on,
        // without it the invoice would read as none.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
    ) {}

    /**
     * Refuses to start without the transaction a write-off is decided and
     * written on: outside it, a payment could settle the invoice between the
     * decision and the entry, and the entry write off what was paid.
     */
    onModuleInit(): void {
        if (this.transactions) return;
        throw new Error(
            'Invoices cannot start:\n- writing off an invoice needs the transaction the ' +
                'contracts are written on: give `contractFreeze.transactionRunner`, which ' +
                '`SaaSiCatModule` passes from the persistence bundle.',
        );
    }

    /**
     * Writes off what invoice `invoiceId` still owes at `now`, for
     * `writtenBy`, whichever tenant it was for. Refused with
     * `SUBSCRIPTION_INVOICE_NOT_FOUND` (404) for no such invoice,
     * `SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID` (422) for a reason that
     * is not one line of text within its bound, and with `409` as
     * `invoiceWriteOffRefusal` decides: an invoice that owes nothing, a
     * deletion of one of its subscriber's tenants under way, a live tenant, a
     * collection of its chain on its way, and an amount shown that is not what
     * it owes now. Nothing is written then.
     */
    writeOff(
        invoiceId: string,
        request: InvoiceWriteOffRequest,
        writtenBy: string,
        now: Date = new Date(),
    ): Promise<WrittenOffInvoice> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const read = await this.invoices.findById(invoiceId);
            const first = await this.inTurn(
                invoiceId,
                request,
                writtenBy,
                now,
                read && (await this.readBeside(read.subscriberId)),
            );
            if ('written' in first) return first.written;
            // A join moved the invoice between the read and the turn: the turn
            // of the account it stands in now is taken instead, once.
            const second = await this.inTurn(
                invoiceId,
                request,
                writtenBy,
                now,
                await this.readBeside(first.movedTo),
            );
            if ('written' in second) return second.written;
            // Moved by another join meanwhile. A join moves an invoice only to
            // the subscriber it gives a live tenant (`SC-ADM-027`), so it is
            // refused as an invoice of one.
            throw new ConflictException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE, {
                    number: second.number,
                }),
            );
        });
    }

    /**
     * Whether the deletion of one of `subscriberId`'s tenants is open, read
     * before the turn through a port that takes no transaction. A deletion is
     * open only while its tenant is linked, and closes the link in the
     * transaction that closes it, so what the turn reads of the subscriber
     * refuses either way; this read only says which of the two refusals it is.
     */
    private async readBeside(subscriberId: string): Promise<ReadBeside> {
        const deletions = (await this.deletions?.findForSubscriber(subscriberId)) ?? [];
        return {
            subscriberId,
            deletionUnderWay: deletions.some((deletion) => deletion.closedAt === null),
        };
    }

    /**
     * One turn: the account of the subscriber `read` names, then the
     * invoice's chain, on one transaction, and every read after them on it.
     */
    private inTurn(
        invoiceId: string,
        request: InvoiceWriteOffRequest,
        writtenBy: string,
        now: Date,
        read: ReadBeside | null,
    ): Promise<TurnOutcome> {
        return this.runner().run(async (tx) => {
            if (read) await this.ledger.holdAccount(read.subscriberId, tx);
            const chain = await this.invoices.holdChain(invoiceId, tx);
            const invoice = chain?.invoices.find((each) => each.id === invoiceId);
            if (!chain || !invoice) {
                throw new NotFoundException(
                    codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NOT_FOUND, { invoiceId }),
                );
            }
            if (invoice.subscriberId !== read?.subscriberId) {
                return { movedTo: invoice.subscriberId, number: invoice.number };
            }
            const reason = writtenReasonOf(request.reason);
            if (writtenReasonProblem(reason) !== null) {
                throw new UnprocessableEntityException(
                    codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID, {
                        number: invoice.number,
                        max: INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
                    }),
                );
            }
            const attempts = await this.attemptsOf(chain, tx);
            const state = await this.stateOf(invoice, read.deletionUnderWay, attempts, tx);
            const refusal = invoiceWriteOffRefusal(state, request.shownOwed);
            if (refusal) {
                throw new ConflictException(
                    codedError(refusal.code, refusal.params, refusal.moneyParams),
                );
            }
            const withdrawnCollections = await this.withdrawPlanned(attempts, now, tx);
            const entry = await this.payments.recordWriteOffEntry(
                {
                    kind: 'WRITE_OFF',
                    invoiceId,
                    amount: stillPursuedOf(state.invoice.owed, state.writeOffs),
                    day: dayInZone(now, installationZoneOf(this.settings)),
                    reason,
                    occasion: null,
                    joinId: null,
                    settlementId: null,
                    recordedBy: writtenBy,
                    recordedAt: now,
                },
                tx,
            );
            // Only a taking back names what may have taken back already.
            if (entry?.kind !== 'WRITE_OFF') {
                throw new Error(`The write-off of ${invoice.number} was not written.`);
            }
            return { written: { invoice, entry, withdrawnCollections } };
        });
    }

    /** What the write-off of `invoice` is decided on, read in its turn but for the deletions. */
    private async stateOf(
        invoice: SubscriptionInvoiceRecord,
        deletionUnderWay: boolean,
        attempts: readonly InvoiceCollectionRecord[],
        tx: TransactionContext,
    ): Promise<InvoiceWriteOffState> {
        const owed = await this.payments.owedBy(invoice.id, tx);
        if (owed === null) throw new Error(`Invoice ${invoice.id} is in its chain and not there.`);
        const subscriber = await this.subscribers.requireById(invoice.subscriberId, tx);
        return {
            invoice: { number: invoice.number, owed, currency: invoice.currency },
            writeOffs: await this.payments.listWriteOffs([invoice.id], tx),
            deletionUnderWay,
            tenantLive: subscriber.tenantId !== null,
            collectionUnderWay: attempts.some((attempt) =>
                UNSETTLED_COLLECTION_STATUSES.includes(attempt.status),
            ),
        };
    }

    /**
     * Every attempt of every invoice of `chain`: the money of one on its way
     * for an invoice the chain replaced settles the invoice that stands.
     */
    private async attemptsOf(
        chain: SubscriptionInvoiceChain,
        tx: TransactionContext,
    ): Promise<InvoiceCollectionRecord[]> {
        const attempts: InvoiceCollectionRecord[] = [];
        for (const invoice of chain.invoices) {
            attempts.push(...(await this.collections.listByInvoice(invoice.id, tx)));
        }
        return attempts;
    }

    /** Withdraws the attempts among `attempts` only planned, so none of them is made. */
    private async withdrawPlanned(
        attempts: readonly InvoiceCollectionRecord[],
        now: Date,
        tx: TransactionContext,
    ): Promise<number> {
        let withdrawn = 0;
        for (const attempt of attempts) {
            if (attempt.status !== 'SCHEDULED') continue;
            if (await this.collections.withdraw(attempt.id, now, tx)) withdrawn += 1;
        }
        return withdrawn;
    }

    private runner(): TransactionRunner {
        // `onModuleInit` refuses a start without it.
        if (!this.transactions)
            throw new Error('Writing off an invoice needs a transaction runner.');
        return this.transactions;
    }
}
