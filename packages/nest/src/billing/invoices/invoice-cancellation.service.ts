// The correction of an issued invoice (`SC-PRIC-095`): a cancellation invoice
// that states it reversed and asks for nothing, a replacement for what of its
// charges is still owed, and what was paid for it moved onto the replacement —
// or, where the replacement does not take it, into credits — written in one
// transaction, in the turn of the invoice's chain (`SC-PRIC-036`). A collection
// of the cancelled invoice planned and not yet submitted is withdrawn with it.
//
// A line the operator names as not owed, or owed in part, moves by a
// counter-entry written in the same transaction, and each discount that
// reduced it in the share it fell (`SC-PRIC-020`); where nothing is owed any
// more there is no replacement, and everything paid becomes a credit. What the
// corrections leave standing on another invoice — a reduction of the period, the
// credit of its unused rest, the rest a later period set off of it — moves with
// them, as entries the next invoice run issues (`SC-PRIC-136`).
//
// The preview and the cancellation take the same steps, so what the operator
// confirms is what is written (`SC-UI-017`): the preview stops before the first
// write and leaves nothing behind. Both take the turn of the account the
// invoice stands in, read before their transaction; where a join moved the
// invoice to another subscriber meanwhile, they take that one's turn instead,
// once. An invoice of which something stands written off is not cancelled
// (`SC-PRIC-125`).
//
// The replacement names the cancelled invoice's issuer, with a correction of it
// declared in `config/saas.yaml` since (`SC-PRIC-092`), and its subscriber, with
// each correction of the subscriber's legal identity recorded since
// (`SC-SUB-017`) and the details the operator corrects with the cancellation.
// Its tax is decided again for the parties it names over the cancelled
// invoice's charges' period, a VAT identification number counting as validated
// only where the subscriber's record holds that same number with a valid check.
// It is an invoice of its own issue date: the footer lines are those the file
// names then (`SC-PRIC-093`), its payment term runs from it, and it is
// collected with the payment method in use unless what was paid covers it.

import { createHash } from 'node:crypto';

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
    INVOICE_CANCELLATION_REASON_MAX_LENGTH,
    INVOICE_ERROR_CODES,
    canonicalJson,
    contractPartiesOf,
    correctedSubscriberOf,
    directDebitLeadDaysOf,
    draftCancellationInvoice,
    draftCorrectedReplacementInvoice,
    invoiceContentDraftOf,
    invoiceFooterOf,
    invoicePaymentOf,
    lineCorrectionsOf,
    lineStandingsOf,
    movedPaymentParts,
    paidByShares,
    subscriberCorrectedSince,
    sumToCents,
    whatStandsWrittenOff,
    writtenReasonOf,
    writtenReasonProblem,
    writtenReplacementOf,
    type AdminCancelledInvoice,
    type AdminCorrectedInvoiceLine,
    type AdminInvoice,
    type AdminInvoiceCancellationPlan,
    type CorrectedInvoiceLine,
    type CorrectedInvoiceSubscriber,
    type DiscountReduces,
    type InvoiceCancellationRequest,
    type InvoiceLineOwed,
    type InvoiceCollectionRepository,
    type InvoicePaymentShare,
    type InvoiceSubscriberDetail,
    type MovedPaymentPart,
    type NewCorrectionInvoice,
    type NewSubscriberCharge,
    type PlanCatalogSettings,
    type PlannedReplacementInvoice,
    type RlsBypassPort,
    type SubscriberChargeRecord,
    type SubscriberCreditRecord,
    type SubscriberLedgerRepository,
    type SubscriberPaymentMethodRepository,
    type SubscriberPaymentRepository,
    type SubscriptionContractRecord,
    type SubscriptionContractRepository,
    type SubscriptionInvoiceCancellationRecord,
    type SubscriptionInvoiceRecord,
    type SubscriptionInvoiceRepository,
    type TaxTreatment,
    type TransactionContext,
    type TransactionRunner,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { codedError } from '../../errors/coded-error.js';
import { answeringRefusals } from '../../errors/answering-refusals.js';
import { SUBSCRIBER_PAYMENT_METHOD_REPOSITORY_TOKEN } from '../../payments/payments.tokens.js';
import {
    isDeliverableAddress,
    settleInvoiceCorrections,
} from '../../subscriber/subscriber-details.js';
import { SubscriberService } from '../../subscriber/subscriber.service.js';
import {
    CONTRACT_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN,
} from '../../subscription-contract/subscription-contract.tokens.js';
import { TAX_TREATMENTS_TOKEN } from '../../tax/tax.tokens.js';
import type { TaxTreatments } from '../../tax/tax-treatments.js';
import { movesAsInvoiced, movesOfCancellation } from '../charges/cancellation-moves.js';
import type { ChargeDerivationInput } from '../charges/charge-derivation.js';
import { comesOff, entryKeyOf, lineById } from '../charges/charge-entries.js';
import { SubscriberChargeService } from '../charges/subscriber-charge.service.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from '../charges/subscriber-charge.tokens.js';
import { withdrawalReductionOf } from '../feature-withdrawal-lines.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import {
    INVOICE_COLLECTION_REPOSITORY_TOKEN,
    SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN,
} from './invoice-collection.tokens.js';
import { type IssuerNaming, SubscriptionInvoiceService } from './subscription-invoice.service.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';

/** What cancelling an invoice writes, as the preview shows it and the cancellation writes it. */
export interface InvoiceCancellationPlan extends AdminInvoiceCancellationPlan {
    cancelled: SubscriptionInvoiceRecord;
    cancellation: NewCorrectionInvoice;
    /** `null` where nothing of the cancelled invoice is owed any more. */
    replacement: PlannedReplacementInvoice | null;
    /** The counter-entries the cancellation writes, in the order of the lines they move. */
    counterEntries: NewSubscriberCharge[];
    /** The entries behind `accountMoves`, in the same order. */
    accountEntries: NewSubscriberCharge[];
    /** The operator's corrections, each with the value it replaced; `null` where none. */
    correctedSubscriber: CorrectedInvoiceSubscriber | null;
    /** How each payment's share of the cancelled invoice moves, the oldest first. */
    moves: MovedPaymentPart[];
}

/** The audit action a cancellation is recorded under (`SC-ADM-020`). */
export const INVOICE_CANCELLED_AUDIT_ACTION = 'SUBSCRIPTION_INVOICE_CANCELLED';

/**
 * The audit entry of a cancellation, whoever made it — an operator's route or
 * the command line. It names the invoices, the reason, which lines moved from
 * what to what, what else moved in the account and which details were
 * corrected, and whether an address to deliver to was given; the address and
 * the corrected values stand on the cancellation itself.
 */
export function invoiceCancellationAudit(cancelled: CancelledInvoice): {
    entity: 'SubscriptionInvoice';
    entityId: string;
    action: typeof INVOICE_CANCELLED_AUDIT_ACTION;
    changes: {
        tenantId: string;
        number: string | null;
        cancellationNumber: string;
        replacementNumber: string | null;
        reason: string;
        corrected: string[];
        correctedLines: AdminCorrectedInvoiceLine[];
        deliverToGiven: boolean;
        paidOnIssue: number;
        credited: number;
        withdrawnCollections: number;
        accountMoves: Pick<SubscriberChargeRecord, 'id' | 'origin' | 'source' | 'amountNet'>[];
    };
} {
    const { cancellation, cancellationInvoice, replacement } = cancelled;
    return {
        entity: 'SubscriptionInvoice',
        entityId: cancellation.cancelledInvoiceId,
        action: INVOICE_CANCELLED_AUDIT_ACTION,
        changes: {
            tenantId: cancellationInvoice.tenantId,
            number: cancellationInvoice.correction?.of.number ?? null,
            cancellationNumber: cancellationInvoice.number,
            replacementNumber: replacement?.number ?? null,
            reason: cancellation.reason,
            corrected: Object.keys(cancellation.correctedSubscriber ?? {}),
            correctedLines: cancelled.lines.filter((line) => line.becomes !== line.standsAt),
            deliverToGiven: cancellation.deliverTo !== null,
            paidOnIssue: replacement?.paidOnIssue ?? 0,
            credited: cancelled.credits.reduce((sum, credit) => sumToCents(sum, credit.amount), 0),
            withdrawnCollections: cancelled.withdrawnCollections,
            accountMoves: cancelled.accountEntries.map(({ id, origin, source, amountNet }) => ({
                id,
                origin,
                source,
                amountNet,
            })),
        },
    };
}

/** What a cancellation wrote. */
export interface CancelledInvoice extends AdminCancelledInvoice {
    cancellation: SubscriptionInvoiceCancellationRecord;
    cancellationInvoice: SubscriptionInvoiceRecord;
    /** `null` where nothing of the cancelled invoice was owed any more. */
    replacement: SubscriptionInvoiceRecord | null;
    /** The counter-entries it wrote. */
    counterEntries: SubscriberChargeRecord[];
    /** The entries behind `accountMoves`, in the same order. */
    accountEntries: SubscriberChargeRecord[];
    credits: SubscriberCreditRecord[];
    /** The collections of the cancelled invoice that were planned and are not made. */
    withdrawnCollections: number;
}

/**
 * Thrown in a turn whose invoice a join moved to another subscriber after it
 * was read, so the account whose turn was taken is not the one it stands in.
 * `inItsTurn` takes the turn again; it never leaves the service.
 */
class MovedBeforeItsTurn extends Error {
    constructor(readonly number: string) {
        super(`Invoice ${number} was moved to another subscriber before its turn.`);
    }
}

/** What the preview and the cancellation read before their transaction (`readBeside`). */
interface ReadBeside {
    readonly issuerOf: IssuerNaming;
    /** Whose account the invoice stands in, `null` where there is no such invoice. */
    readonly subscriberId: string | null;
    /** What a run would read of the account, `null` where none reaches the subscription. */
    readonly account: ChargeDerivationInput | null;
}

@Injectable()
export class InvoiceCancellationService implements OnModuleInit {
    constructor(
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: SubscriptionInvoiceRepository,
        @Inject(SUBSCRIBER_LEDGER_REPOSITORY_TOKEN)
        private readonly ledger: SubscriberLedgerRepository,
        @Inject(SubscriberService)
        private readonly subscribers: SubscriberService,
        // Names the issuer as an invoice issued now names it.
        @Inject(SubscriptionInvoiceService)
        private readonly issuing: SubscriptionInvoiceService,
        @Inject(TAX_TREATMENTS_TOKEN)
        private readonly taxes: TaxTreatments,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: PlanCatalogSettings,
        // Optional here only so that the start can say why; see `onModuleInit`.
        @Optional()
        @Inject(CONTRACT_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner | null = null,
        // Where invoices are collected: what was paid moves, and a planned
        // collection is withdrawn.
        @Optional()
        @Inject(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN)
        private readonly payments: SubscriberPaymentRepository | null = null,
        @Optional()
        @Inject(INVOICE_COLLECTION_REPOSITORY_TOKEN)
        private readonly collections: InvoiceCollectionRepository | null = null,
        @Optional()
        @Inject(SUBSCRIBER_PAYMENT_METHOD_REPOSITORY_TOKEN)
        private readonly paymentMethods: SubscriberPaymentMethodRepository | null = null,
        // An operator acts across tenants, from a route or from the command
        // line; where row-level security is on, without it the invoice would
        // read as none.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        // Where a discount is said to reduce a booking rather than the plan.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: SubscriptionContractRepository | null = null,
        // What a run reads of the account beside the journal, and so how many
        // days the reductions of the period stand for.
        @Optional()
        @Inject(SubscriberChargeService)
        private readonly charges: Pick<SubscriberChargeService, 'readAccount'> | null = null,
    ) {}

    /**
     * Refuses to start without the transaction a cancellation is written on:
     * written one statement after another, an interruption would leave a
     * cancellation invoice without its replacement, or what was paid on an
     * invoice that no longer stands.
     */
    onModuleInit(): void {
        const missing = [
            ...(this.transactions
                ? []
                : [
                      'cancelling an invoice needs the transaction the contracts are written on: ' +
                          'give `contractFreeze.transactionRunner`, which `SaaSiCatModule` passes ' +
                          'from the persistence bundle.',
                  ]),
            ...(this.contracts
                ? []
                : [
                      'cancelling an invoice reads the contract lines its discounts came from: ' +
                          'bind `SubscriptionContractRepository`, which tenant billing does.',
                  ]),
        ];
        if (missing.length === 0) return;
        throw new Error(`Invoices cannot start:\n${missing.map((line) => `- ${line}`).join('\n')}`);
    }

    /**
     * What cancelling invoice `invoiceId` would write at `now`, computed as
     * the cancellation computes it; nothing is written. Refused as the
     * cancellation is.
     */
    preview(
        invoiceId: string,
        request: InvoiceCancellationRequest,
        now: Date = new Date(),
    ): Promise<InvoiceCancellationPlan> {
        return readAcrossTenants(this.rlsBypass, () =>
            this.inItsTurn(invoiceId, now, (beside) =>
                this.runner().run((tx) => this.planIn(invoiceId, request, now, beside, tx)),
            ),
        );
    }

    /**
     * Invoice `invoiceId` with its lines, each with what its charge stands at
     * and whether a cancellation may correct it, by the rule the cancellation
     * settles the operator's lines by (`SC-ADM-035`). Refused with
     * `SUBSCRIPTION_INVOICE_NOT_FOUND` (404) for no such invoice.
     */
    invoiceOf(invoiceId: string): Promise<AdminInvoice> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const invoice = await this.invoices.findById(invoiceId);
            if (!invoice) {
                throw new NotFoundException(
                    codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NOT_FOUND, { invoiceId }),
                );
            }
            const standings = lineStandingsOf(
                invoice,
                await this.ledger.listBySubscription(invoice.subscriptionId),
            );
            return {
                id: invoice.id,
                number: invoice.number,
                issuedAt: invoice.issuedAt.toISOString(),
                dueDate: invoice.dueDate,
                currency: invoice.currency,
                totalNet: invoice.totalNet,
                totalTax: invoice.totalTax,
                totalGross: invoice.totalGross,
                lines: standings.map(({ line, standsAt, correctable }) => ({
                    position: line.position,
                    title: line.title,
                    origin: line.origin,
                    source: line.source,
                    periodFrom: line.periodFrom,
                    periodUntil: line.periodUntil,
                    amountNet: line.amountNet,
                    taxRate: line.taxRate,
                    correctedPosition: line.correctedPosition,
                    correctsPosition: line.correctsPosition,
                    standsAt: standsAt / 100,
                    correctable,
                })),
            };
        });
    }

    /**
     * The invoice numbered `number`, as an operator reads it off the document,
     * with the tenant it was issued for — one deleted since included —, or
     * `null` where no invoice is so numbered. A number is unique across the
     * installation, so it names one invoice without its tenant.
     */
    invoiceNumbered(number: string): Promise<{ invoiceId: string; tenantId: string } | null> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const invoice = await this.invoices.findByNumber(number);
            return invoice && { invoiceId: invoice.id, tenantId: invoice.tenantId };
        });
    }

    /**
     * Cancels invoice `invoiceId` at `now`, for `cancelledBy`, whichever
     * tenant it was for — one deleted since included. Refused with
     * `SUBSCRIPTION_INVOICE_NOT_FOUND` (404) for no such invoice,
     * `SUBSCRIPTION_INVOICE_ALREADY_CANCELLED`
     * (409) for one cancelled already, `SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF`
     * (409) for one of which something stands written off,
     * `SUBSCRIPTION_INVOICE_NOT_YET_ARCHIVED` (409) while its document is not
     * archived, `SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED` (409)
     * where joins moved it twice while it was cancelled, and with `422` for a reason
     * that is blank, longer than one line allows or too long, a correction the
     * subscriber's record would not hold, an address that is no email address,
     * a cancellation invoice, an invoice that states a credit, a subscriber
     * reached by no address, and a replacement that could not be issued — its
     * content incomplete for the tax adapter, a direct debit without its
     * mandate, a treatment the adapter does not support. Nothing is written
     * then, and no number is drawn.
     */
    cancel(
        invoiceId: string,
        request: InvoiceCancellationRequest,
        cancelledBy: string,
        now: Date = new Date(),
    ): Promise<CancelledInvoice> {
        return readAcrossTenants(this.rlsBypass, () =>
            this.inItsTurn(invoiceId, now, (beside) =>
                this.cancelIn(invoiceId, request, cancelledBy, now, beside),
            ),
        );
    }

    /**
     * `attempt` from what was read beside invoice `invoiceId`, read again and
     * tried once more where a join moved the invoice to another subscriber
     * between the read and the turn of its account. Moved again meanwhile, it
     * is refused with `SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED`
     * (409), nothing written: a join moves an invoice once, into the
     * subscriber it gives a live tenant, and a second move is a second join.
     */
    private async inItsTurn<T>(
        invoiceId: string,
        now: Date,
        attempt: (beside: ReadBeside) => Promise<T>,
    ): Promise<T> {
        const first = await this.turnOf(invoiceId, now, attempt);
        if ('done' in first) return first.done;
        const second = await this.turnOf(invoiceId, now, attempt);
        if ('done' in second) return second.done;
        throw new ConflictException(
            codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED, {
                number: second.moved,
            }),
        );
    }

    /** One turn of `attempt`, or the number of the invoice a join moved before it. */
    private async turnOf<T>(
        invoiceId: string,
        now: Date,
        attempt: (beside: ReadBeside) => Promise<T>,
    ): Promise<{ done: T } | { moved: string }> {
        const beside = await this.readBeside(invoiceId, now);
        try {
            return { done: await attempt(beside) };
        } catch (error) {
            if (error instanceof MovedBeforeItsTurn) return { moved: error.number };
            throw error;
        }
    }

    private cancelIn(
        invoiceId: string,
        request: InvoiceCancellationRequest,
        cancelledBy: string,
        now: Date,
        beside: ReadBeside,
    ): Promise<CancelledInvoice> {
        return this.runner().run(async (tx) => {
            const plan = await this.planIn(invoiceId, request, now, beside, tx);
            refuseChangedSincePreview(plan, request.previewDigest);
            const counterEntries = await this.written(plan.counterEntries, plan, tx);
            const accountEntries = await this.written(plan.accountEntries, plan, tx);
            const issued = await answeringRefusals(
                () =>
                    this.invoices.issueCancellation(
                        {
                            cancelledInvoiceId: invoiceId,
                            cancellation: plan.cancellation,
                            replacement: plan.replacement
                                ? writtenReplacementOf(
                                      plan.replacement,
                                      counterEntries.map((entry) => entry.id),
                                  )
                                : null,
                            reason: plan.reason,
                            correctedSubscriber: plan.correctedSubscriber,
                            deliverTo: plan.deliverTo,
                            cancelledBy,
                            cancelledAt: now,
                        },
                        tx,
                    ),
                {
                    [INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_ALREADY_CANCELLED]: (refusal) =>
                        new ConflictException({
                            code: refusal.code,
                            message: refusal.message,
                            params: refusal.params,
                        }),
                },
            );
            const replacement = issued.replacement;
            if ((replacement === null) !== (plan.replacement === null)) {
                throw new Error(
                    `The cancellation of ${invoiceId} wrote ${replacement ? 'a' : 'no'} replacement ` +
                        `where it planned ${plan.replacement ? 'one' : 'none'}.`,
                );
            }
            const credits = this.payments
                ? await this.payments.moveShares(
                      {
                          cancellationId: issued.cancellation.id,
                          cancelledInvoiceId: invoiceId,
                          replacementInvoiceId: replacement?.id ?? null,
                          parts: plan.moves,
                          at: now,
                      },
                      tx,
                  )
                : [];
            return {
                ...issued,
                replacement,
                lines: plan.lines,
                counterEntries,
                accountMoves: plan.accountMoves,
                accountEntries,
                credits,
                withdrawnCollections: await this.withdrawPlanned(invoiceId, now, tx),
            };
        });
    }

    /**
     * What both steps read before their transaction, through ports that take
     * none: who the issuer is named as, and what a run would read of the
     * account. The journal is not among it: that is read on the transaction,
     * so what is moved is moved from where it stands then.
     */
    private async readBeside(invoiceId: string, now: Date): Promise<ReadBeside> {
        const issuerOf = await this.issuing.issuerNaming();
        const invoice = await this.invoices.findById(invoiceId);
        // The turn of its chain answers that there is none, not this read.
        if (!invoice) return { issuerOf, subscriberId: null, account: null };
        const { subscriberId, tenantId, subscriptionId } = invoice;
        const account = this.charges
            ? await this.charges.readAccount(tenantId, subscriptionId, now)
            : null;
        return { issuerOf, subscriberId, account };
    }

    /**
     * Writes `entries` of `plan` on `tx`, in their order. A counter-entry and
     * a moved rest name the cancelled invoice in their source reference, which a
     * cancellation is made of once, and a reduction's move is numbered after
     * those the journal holds, so none is there already; one that was would be a
     * cancellation that did not take its turn.
     */
    private async written(
        entries: readonly NewSubscriberCharge[],
        plan: InvoiceCancellationPlan,
        tx: TransactionContext,
    ): Promise<SubscriberChargeRecord[]> {
        if (entries.length === 0) return [];
        const written = new Map(
            (await this.ledger.recordCharges(entries, tx)).map((each) => [entryKeyOf(each), each]),
        );
        return entries.map((entry) => {
            const record = written.get(entryKeyOf(entry));
            if (!record) {
                throw new Error(
                    `The ${entry.origin} entry ${entry.sourceRef} of the cancellation of ` +
                        `${plan.cancelled.number} is in the journal already.`,
                );
            }
            return record;
        });
    }

    /**
     * The steps both take, in the turn of the subscriber's account and then of
     * the invoice's chain on `tx`, every read on it but what was read `beside`
     * it before: a read while it runs would see neither what the cancellation
     * wrote nor the tenant an installation's row-level security set on it.
     */
    private async planIn(
        invoiceId: string,
        request: InvoiceCancellationRequest,
        now: Date,
        beside: ReadBeside,
        tx: TransactionContext,
    ): Promise<InvoiceCancellationPlan> {
        if (beside.subscriberId) await this.ledger.holdAccount(beside.subscriberId, tx);
        const chain = await this.invoices.holdChain(invoiceId, tx);
        const cancelled = chain?.invoices.find((invoice) => invoice.id === invoiceId);
        if (!chain || !cancelled) {
            throw new NotFoundException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NOT_FOUND, { invoiceId }),
            );
        }
        // The turn taken was of the account it stood in when it was read.
        if (cancelled.subscriberId !== beside.subscriberId) {
            throw new MovedBeforeItsTurn(cancelled.number);
        }
        const given = settledRequestOf(request, cancelled.number);
        await this.refuseUncancellable(cancelled, chain.cancellations, given.deliverTo, tx);
        const journal = await this.ledger.listBySubscription(cancelled.subscriptionId, tx);
        // Every contract of the tenant, whatever its status and however long the
        // tenant has been gone: the journal names its lines.
        const contracts = await this.contractRepository().list(
            { tenantId: cancelled.tenantId },
            tx,
        );
        const corrections = lineCorrectionsOf(
            cancelled,
            settledLinesOf(request.lines ?? [], cancelled, journal),
            {
                journal,
                reduces: discountReductions(cancelled, contracts, journal),
                reason: given.reason,
                bookedAt: now,
            },
        );
        const accountEntries = movesOfCancellation({
            invoiceId,
            invoicedChargeIds: new Set(cancelled.lines.map(({ chargeId }) => chargeId)),
            subscriptionId: cancelled.subscriptionId,
            journal,
            counterEntries: corrections.counterEntries,
            contracts,
            account: beside.account,
            at: now,
        });
        const subscriber = correctedSubscriberOf(
            subscriberCorrectedSince(
                cancelled.subscriber,
                await this.subscribers.listCorrections(cancelled.subscriberId, tx),
                cancelled.issuedAt,
            ),
            given.corrections,
        );
        const configured = contractPartiesOf(
            await this.subscribers.requireById(cancelled.subscriberId, tx),
            this.subscribers.issuerNamed(),
        ).issuer;
        const issuer = beside.issuerOf(cancelled.issuer, configured);
        const method = (await this.paymentMethods?.findActive(cancelled.subscriberId, tx)) ?? null;
        const shares: InvoicePaymentShare[] = this.payments
            ? await this.payments.sharesOf(invoiceId, tx)
            : [];
        // Required with a tax adapter, which invoicing requires.
        const invoicing = this.settings.invoicing!;
        const issue = {
            issuedAt: now,
            timeZone: this.settings.timeZone!,
            numberPrefix: invoicing.numberPrefix,
        };
        // Nothing owed any more needs no treatment: there is no replacement.
        const replacement = corrections.lines.every((line) => line.becomes === 0)
            ? null
            : draftCorrectedReplacementInvoice(
                  cancelled,
                  {
                      ...issue,
                      subscriber: subscriber.subscriber,
                      issuer,
                      footer: invoiceFooterOf(issuer, configured, invoicing.footer ?? []),
                      treatment: await this.treatmentOf(
                          cancelled,
                          journal,
                          subscriber.subscriber,
                          issuer,
                          tx,
                      ),
                      tax: (lines) => this.taxes.invoiceTax(lines),
                      paymentTermDays: invoicing.paymentTermDays,
                      directDebitLeadDays: directDebitLeadDaysOf(invoicing),
                      payment: invoicePaymentOf(method),
                      paid: paidByShares(shares),
                  },
                  corrections,
              );
        if (replacement) this.refuseUnissuable(cancelled, replacement, method?.id ?? null);
        const moves = movedPaymentParts(shares, replacement?.totalGross ?? 0);
        const plan = {
            cancelled,
            cancellation: draftCancellationInvoice(cancelled, issue),
            replacement,
            lines: corrections.lines.map(inCurrencyUnits),
            counterEntries: corrections.counterEntries,
            accountMoves: movesAsInvoiced(accountEntries, {
                charges: journal,
                contracts,
                timeZone: issue.timeZone,
            }),
            accountEntries,
            correctedSubscriber: subscriber.corrected,
            moves,
            movedIn: moves.reduce((sum, part) => sumToCents(sum, part.movedIn), 0),
            credited: moves.reduce((sum, part) => sumToCents(sum, part.credited), 0),
            reason: given.reason,
            deliverTo: given.deliverTo,
        };
        return { ...plan, digest: previewDigestOf(plan) };
    }

    /**
     * Refuses an invoice a cancellation does not correct (`SC-PRIC-095`,
     * `SC-PRIC-036`), and one of which something stands written off
     * (`SC-PRIC-125`).
     */
    private async refuseUncancellable(
        invoice: SubscriptionInvoiceRecord,
        cancellations: readonly SubscriptionInvoiceCancellationRecord[],
        deliverTo: string | null,
        tx: TransactionContext,
    ): Promise<void> {
        const params = { number: invoice.number };
        if (invoice.correction?.kind === 'cancellation') {
            throw new UnprocessableEntityException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_IS_CANCELLATION, params),
            );
        }
        if (cancellations.some((each) => each.cancelledInvoiceId === invoice.id)) {
            throw new ConflictException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_ALREADY_CANCELLED, params),
            );
        }
        // Its replacement would state the credit again, and be credited again.
        if (invoice.totalGross < 0) {
            throw new UnprocessableEntityException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_STATES_A_CREDIT, params),
            );
        }
        const writtenOff = this.payments
            ? whatStandsWrittenOff(await this.payments.listWriteOffs([invoice.id], tx))
            : null;
        if (writtenOff) {
            throw new ConflictException({
                ...codedError(
                    INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF,
                    {
                        ...params,
                        amount: writtenOff.amount,
                        currency: invoice.currency,
                        day: writtenOff.on,
                    },
                    ['amount'],
                ),
                dayParams: ['day'],
            });
        }
        const document = await this.invoices.findDocument(invoice.id, tx);
        if (!document?.archivedAt) {
            throw new ConflictException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NOT_YET_ARCHIVED, params),
            );
        }
        const record = await this.subscribers.requireById(invoice.subscriberId, tx);
        if (!record.invoiceEmail && deliverTo === null) {
            throw new UnprocessableEntityException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NO_DELIVERY_ADDRESS, {
                    ...params,
                    subscriberId: invoice.subscriberId,
                }),
            );
        }
    }

    /**
     * Refuses a replacement that asks for less than nothing, which the
     * corrections left a credit, and one that the run would hold rather than
     * issue: a direct debit whose mandate reference cannot be announced
     * (`SC-PRIC-028`), and content the tax adapter requires and the replacement
     * lacks (`SC-PRIC-027`).
     */
    private refuseUnissuable(
        cancelled: SubscriptionInvoiceRecord,
        replacement: PlannedReplacementInvoice,
        methodId: string | null,
    ): void {
        if (replacement.totalGross < 0) {
            throw new UnprocessableEntityException(
                codedError(
                    INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CORRECTION_LEAVES_A_CREDIT,
                    {
                        number: cancelled.number,
                        totalGross: replacement.totalGross,
                        currency: cancelled.currency,
                    },
                    ['totalGross'],
                ),
            );
        }
        const owed = sumToCents(replacement.totalGross, -replacement.paidOnIssue);
        if (methodId !== null && !replacement.payment && owed > 0) {
            throw new UnprocessableEntityException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_MANDATE_MISSING, {
                    paymentMethodId: methodId,
                }),
            );
        }
        const missing = this.taxes.invoiceContentGaps(invoiceContentDraftOf(replacement));
        if (missing.length > 0) {
            throw new UnprocessableEntityException(
                codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CONTENT_INCOMPLETE, {
                    adapter: replacement.taxTreatment.adapter.name,
                    missing: [...missing],
                }),
            );
        }
    }

    /**
     * The treatment the tax adapter decides for the parties the replacement
     * names, over the period the cancelled invoice's charges cover. A case the
     * adapter does not support is refused with its `422`.
     */
    private async treatmentOf(
        cancelled: SubscriptionInvoiceRecord,
        journal: readonly SubscriberChargeRecord[],
        subscriber: SubscriptionInvoiceRecord['subscriber'],
        issuer: SubscriptionInvoiceRecord['issuer'],
        tx: TransactionContext,
    ): Promise<TaxTreatment> {
        const origin = await this.subscribers.taxOriginOfParty(
            cancelled.subscriberId,
            subscriber,
            tx,
        );
        const applied = this.taxes.decide(origin, periodOf(cancelled, journal), {
            country: issuer.country,
            vatId: issuer.vatId,
        });
        // Invoicing starts only beside a tax adapter, which decides every treatment.
        if (!applied.treatment) throw new Error('No tax adapter decided a treatment.');
        return applied.treatment;
    }

    private contractRepository(): SubscriptionContractRepository {
        // `onModuleInit` refuses a start without it.
        if (!this.contracts) throw new Error('Cancelling an invoice needs the contracts.');
        return this.contracts;
    }

    /**
     * Withdraws the collections of the cancelled invoice planned and not yet
     * submitted, so none of them is (`SC-PRIC-095`); one already submitted is
     * left to its answer, and holds the replacement back until then.
     */
    private async withdrawPlanned(
        invoiceId: string,
        now: Date,
        tx: TransactionContext,
    ): Promise<number> {
        if (!this.collections) return 0;
        let withdrawn = 0;
        for (const attempt of await this.collections.listByInvoice(invoiceId, tx)) {
            if (attempt.status !== 'SCHEDULED') continue;
            if (await this.collections.withdraw(attempt.id, now, tx)) withdrawn += 1;
        }
        return withdrawn;
    }

    private runner(): TransactionRunner {
        // `onModuleInit` refuses a start without it.
        if (!this.transactions)
            throw new Error('Cancelling an invoice needs a transaction runner.');
        return this.transactions;
    }
}

/**
 * What each discount of `invoice` reduces, as the charge derivation reads it
 * (`comesOff`): one of the bookings `journal` charged, or the plan. A feature
 * withdrawal's reduction keeps its amount (`SC-PRIC-142`).
 */
function discountReductions(
    invoice: SubscriptionInvoiceRecord,
    contracts: readonly SubscriptionContractRecord[],
    journal: readonly SubscriberChargeRecord[],
): (discount: SubscriberChargeRecord) => DiscountReduces {
    const bookings = journal.filter(({ source }) => source === 'bundle');
    return (discount) => {
        const line = lineById(contracts, discount.contractLineItemId);
        if (!line) {
            throw new Error(
                `The discount ${discount.id} on invoice ${invoice.number} names a contract ` +
                    'line that is not there.',
            );
        }
        const booking = bookings.find((charge) => comesOff(discount, line, charge, bookings));
        const reduces: DiscountReduces = booking
            ? { source: 'bundle', subscriptionBundleId: booking.sourceRef }
            : { source: 'plan' };
        return withdrawalReductionOf(line) ? { ...reduces, keepsItsAmount: true } : reduces;
    };
}

/**
 * The fingerprint of what `plan` would write: SHA-256 over its canonical
 * JSON, the moment the two invoices are issued and the entries booked left
 * out. A preview read a minute before the confirmation writes the same
 * invoices and entries a minute later; the issue day stays in, and with it the
 * due date and the number's year it decides.
 */
function previewDigestOf(plan: Omit<InvoiceCancellationPlan, 'digest'>): string {
    const timeless = <Invoice extends Pick<NewCorrectionInvoice, 'issuedAt'>>(
        invoice: Invoice,
    ) => ({
        ...invoice,
        issuedAt: null,
    });
    const unbooked = (entries: readonly NewSubscriberCharge[]) =>
        entries.map((entry) => ({ ...entry, bookedAt: null }));
    const held = {
        ...plan,
        cancellation: timeless(plan.cancellation),
        replacement: plan.replacement && timeless(plan.replacement),
        counterEntries: unbooked(plan.counterEntries),
        accountEntries: unbooked(plan.accountEntries),
    };
    return createHash('sha256').update(canonicalJson(held)).digest('hex');
}

/**
 * Refuses a cancellation whose confirmed preview differs from what it would
 * write — a payment came in meanwhile, a correction of the subscriber's legal
 * identity was recorded, the tax treatment moved —, with the new preview, so
 * that what is written is what the operator confirmed (`SC-UI-017`). A request
 * that names no preview, as the command line's, is not held to one.
 */
function refuseChangedSincePreview(
    plan: InvoiceCancellationPlan,
    previewDigest: string | undefined,
): void {
    if (previewDigest === undefined || previewDigest === plan.digest) return;
    throw new ConflictException({
        ...codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CANCELLATION_PREVIEW_CHANGED, {
            number: plan.cancelled.number,
        }),
        preview: plan,
    });
}

/** The period the invoice's charges cover: from the first start to the last end. */
function periodOf(
    invoice: SubscriptionInvoiceRecord,
    journal: readonly SubscriberChargeRecord[],
): { from: Date; until: Date } {
    const ids = new Set(invoice.lines.map((line) => line.chargeId));
    const charges = journal.filter((charge) => ids.has(charge.id));
    if (charges.length !== ids.size) {
        throw new Error(`The charges of invoice ${invoice.number} are not all in the journal.`);
    }
    const starts = charges.map((charge) => charge.periodStart.getTime());
    const ends = charges.map((charge) => charge.periodEnd.getTime());
    return { from: new Date(Math.min(...starts)), until: new Date(Math.max(...ends)) };
}

/**
 * The lines the operator names as not owed, or owed in part, settled against
 * `invoice` and what its charges stand at in `journal`, or refused with
 * `422`: a line the invoice has, named once, whose charge asks for something,
 * owed at least nothing and below what it stands at, in whole cents.
 *
 * The request may come from outside TypeScript, so `owed` is held to being a
 * number before it is read as one: `null`, `""` or `false` would multiply to
 * nothing owed and write the whole line off. A refusal names what was given
 * as it was given (`asGiven`), so the text `"1"` is not refused as line 1.
 */
function settledLinesOf(
    given: readonly InvoiceLineOwed[],
    invoice: SubscriptionInvoiceRecord,
    journal: readonly SubscriberChargeRecord[],
): InvoiceLineOwed[] {
    const refused = (
        code: keyof typeof INVOICE_ERROR_CODES,
        params: Record<string, number | string>,
        moneyParams?: readonly string[],
    ) =>
        new UnprocessableEntityException(
            codedError(
                INVOICE_ERROR_CODES[code],
                { number: invoice.number, ...params },
                moneyParams,
            ),
        );
    const standings = lineStandingsOf(invoice, journal);
    const seen = new Set<number>();
    return given.map(({ position, owed }) => {
        const line = standings.find((each) => each.line.position === position);
        if (!line) {
            throw refused('SUBSCRIPTION_INVOICE_LINE_UNKNOWN', { position: asGiven(position) });
        }
        if (seen.has(position))
            throw refused('SUBSCRIPTION_INVOICE_LINE_NAMED_TWICE', { position });
        seen.add(position);
        const { standsAt } = line;
        if (!line.correctable) {
            throw refused('SUBSCRIPTION_INVOICE_LINE_NOT_CORRECTABLE', { position });
        }
        const cents = typeof owed === 'number' ? owed * 100 : Number.NaN;
        if (
            !Number.isFinite(cents) ||
            Math.abs(cents - Math.round(cents)) > 1e-6 ||
            Math.round(cents) < 0 ||
            Math.round(cents) >= standsAt
        ) {
            throw refused(
                'SUBSCRIPTION_INVOICE_LINE_OWED_INVALID',
                {
                    position,
                    owed: asGiven(owed),
                    standsAt: standsAt / 100,
                    currency: invoice.currency,
                },
                ['owed', 'standsAt'],
            );
        }
        return { position, owed: Math.round(cents) / 100 };
    });
}

/** `line` in the invoice's currency, as every amount the administration reads is. */
function inCurrencyUnits(line: CorrectedInvoiceLine): AdminCorrectedInvoiceLine {
    return { position: line.position, standsAt: line.standsAt / 100, becomes: line.becomes / 100 };
}

/**
 * A value of the request as its refusal names it: a number as the number, and
 * anything else as the JSON that carried it, so `"1"` does not read as line 1
 * and `null` leaves no gap in the sentence.
 */
function asGiven(value: unknown): number | string {
    if (typeof value === 'number') return value;
    return JSON.stringify(value) ?? String(value);
}

/**
 * The operator's request with each part settled, or refused with `422`: a
 * reason of one line (`writtenReasonProblem`), a correction that holds as the
 * subscriber's detail does, an address shaped like an email address
 * (`SC-ADM-020`, `SC-PRIC-094`).
 * Settled here alone, whatever the route's pipe passed on: the request DTO
 * declares these parts without judging them (`SC-ADM-059`), so a reason or an
 * address arrives as any JSON value, and anything but text is refused.
 */
function settledRequestOf(
    request: InvoiceCancellationRequest,
    number: string,
): {
    reason: string;
    corrections: Partial<Record<InvoiceSubscriberDetail, string | null>>;
    deliverTo: string | null;
} {
    const reason = writtenReasonOf(request.reason);
    if (writtenReasonProblem(reason) !== null) {
        throw new UnprocessableEntityException(
            codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID, {
                number,
                max: INVOICE_CANCELLATION_REASON_MAX_LENGTH,
            }),
        );
    }
    const given: unknown = request.deliverTo;
    const address = typeof given === 'string' ? given.trim() : '';
    if (
        (given !== undefined && given !== null && typeof given !== 'string') ||
        (address !== '' && !isDeliverableAddress(address))
    ) {
        throw new UnprocessableEntityException(
            codedError(INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID, {
                number,
            }),
        );
    }
    return {
        reason,
        corrections: settleInvoiceCorrections(request.corrections ?? {}),
        deliverTo: address === '' ? null : address,
    };
}
