// What an invoice its subscriber will not pay still owes, written off by the
// operator once the subscriber has no live tenant (`SC-PRIC-125`,
// `SC-ADM-064`): an entry of its own with the day in the installation's zone,
// the amount and the reason, and the invoice stays as it was issued — the
// claim stands in law, the operator only stops pursuing it. A collection of it
// only planned is withdrawn with it.
//
// Decided and written in one transaction, in the invoice's turn
// (`inTurnOfTheInvoice`). The write-off is confirmed against the amount the
// operator was shown, and refused with the amount owed now where it moved
// meanwhile. Where nothing but a page whose time is over stands in its way, the
// gateway is asked what became of the page, outside the transaction, and the
// write-off is decided again on what it said.
//
// Platform-wide: the invoice is a former customer's, read and written inside
// `RlsBypassPort`.

import {
    ConflictException,
    Inject,
    Injectable,
    type OnModuleInit,
    Optional,
    UnprocessableEntityException,
} from '@nestjs/common';
import {
    INVOICE_ERROR_CODES,
    INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
    dayInZone,
    installationZoneOf,
    invoiceWriteOffRefusal,
    stillPursuedOf,
    writtenReasonOf,
    writtenReasonProblem,
    type InvoiceCollectionRecord,
    type InvoiceCollectionRepository,
    type InvoicePaymentPageRecord,
    type InvoiceWriteOffRecord,
    type InvoiceWriteOffRefusal,
    type InvoiceWriteOffRequest,
    type PlanCatalogSettings,
    type PlatformErrorBody,
    type RlsBypassPort,
    type SubscriberLedgerRepository,
    type SubscriberPaymentRepository,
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
import { inTurnOfTheInvoice, type InvoiceInTurn } from './invoice-in-turn.js';
import { InvoiceWaysToPay } from './invoice-ways-to-pay.js';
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

/** The answer `refusal` is given with, its days named as days. */
function answerTo({
    code,
    params,
    moneyParams,
    dayParams,
}: InvoiceWriteOffRefusal): PlatformErrorBody {
    const body = codedError(code, params, moneyParams);
    return dayParams ? { ...body, dayParams } : body;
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
 * What one turn came to: the write-off written, or nothing written and why —
 * with the pages the gateway is to be asked about first, where it is only those
 * that stand in the way.
 */
type Decision =
    | { written: WrittenOffInvoice }
    | { refusal: InvoiceWriteOffRefusal; toAskAbout: readonly InvoicePaymentPageRecord[] };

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
        // Absent where the installation keeps no payment links, and so nobody
        // was mailed one and no page is open.
        @Optional()
        @Inject(InvoiceWaysToPay)
        private readonly waysToPay: Pick<InvoiceWaysToPay, 'read' | 'findOutAbout'> | null = null,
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
     * collection of its chain on its way, a payment link or a page it can still
     * be paid by, and an amount shown that is not what it owes now. With
     * `PAYMENT_GATEWAY_FAILED` (502) where the gateway does not say what became
     * of a page whose time is over. Nothing is written off then.
     */
    async writeOff(
        invoiceId: string,
        request: InvoiceWriteOffRequest,
        writtenBy: string,
        now: Date = new Date(),
    ): Promise<WrittenOffInvoice> {
        let decision = await this.inTurn(invoiceId, request, writtenBy, now);
        if ('refusal' in decision && decision.toAskAbout.length > 0) {
            await this.waysToPay?.findOutAbout(decision.toAskAbout);
            decision = await this.inTurn(invoiceId, request, writtenBy, now);
        }
        if ('refusal' in decision) throw new ConflictException(answerTo(decision.refusal));
        return decision.written;
    }

    /** One turn of the invoice, decided and, where nothing refuses it, written. */
    private inTurn(
        invoiceId: string,
        request: InvoiceWriteOffRequest,
        writtenBy: string,
        now: Date,
    ): Promise<Decision> {
        return readAcrossTenants(this.rlsBypass, () =>
            inTurnOfTheInvoice(
                {
                    invoices: this.invoices,
                    ledger: this.ledger,
                    subscribers: this.subscribers,
                    payments: this.payments,
                    collections: this.collections,
                    deletions: this.deletions,
                },
                this.runner(),
                invoiceId,
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE,
                (turn) => this.decide(turn, request, writtenBy, now),
            ),
        );
    }

    /** Decides and writes the write-off of the invoice in `turn`, on the turn's transaction. */
    private async decide(
        turn: InvoiceInTurn,
        request: InvoiceWriteOffRequest,
        writtenBy: string,
        now: Date,
    ): Promise<Decision> {
        const { invoice, standing, attempts, tx } = turn;
        const reason = writtenReasonOf(request.reason);
        if (writtenReasonProblem(reason) !== null) {
            throw new UnprocessableEntityException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID, {
                    number: invoice.number,
                    max: INVOICE_WRITE_OFF_REASON_MAX_LENGTH,
                }),
            );
        }
        const ways = await this.waysToPay?.read(turn, now);
        const refusal = invoiceWriteOffRefusal(
            { ...standing, stillPayable: ways?.stillPayable ?? null },
            request.shownOwed,
        );
        if (refusal) {
            const isForAPage =
                refusal.code === INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN;
            return { refusal, toAskAbout: isForAPage && ways ? ways.toAskAbout : [] };
        }
        const withdrawnCollections = await this.withdrawPlanned(attempts, now, tx);
        const entry = await this.payments.recordWriteOffEntry(
            {
                kind: 'WRITE_OFF',
                invoiceId: invoice.id,
                amount: stillPursuedOf(standing.invoice.owed, standing.writeOffs),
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
