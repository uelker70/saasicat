// What the gateway reports about money, recorded against the invoices: the
// outcome of a collection, or of a page somebody paid an invoice on, with the
// payment it brought, a refund the operator made in the gateway, a reversal
// that takes a payment back and the gateway giving it back, and the credit an
// invoice whose total is negative leaves (`SC-PRIC-029`, `SC-PRIC-083`,
// `SC-PRIC-084`, `SC-PRIC-086`).
//
// An outcome arrives two ways — the gateway's callback, and the platform
// asking the gateway about an attempt or a page — and both record it here, on
// one transaction: the payment with what it settles, in the invoice's turn,
// and the attempt or the page settled with it (`SC-PRIC-036`). However often
// and in whatever order a payment is reported, it is recorded once, by its
// gateway account and the gateway's reference; the database holds that, so of
// two reports at the same moment one records it and the other finds it
// recorded. The invoice's turn comes first and the row of the attempt or the
// page after it, everywhere, so none of them waits for the other in a circle.
//
// The key the gateway keeps with the money says which of the two brought it
// (`isInvoicePaymentPageKey`). A payment that fails on a page is told to
// nobody: nothing was collected from the subscriber, and whoever paid was there.
// One that is taken back after it was made on one opens its invoice again, and
// what the subscriber is told of it is recorded on the transaction that records
// the reversal (`afterAPagePaymentWasTakenBack`), since no attempt is left
// behind for a run to find.
//
// Money beyond what an invoice is still pursued for, after part of it was
// written off, takes the write-off back on the same transaction
// (`WriteOffTakingBackService`, `SC-PRIC-125`).
//
// What is written to the audit log follows once the transaction committed, and
// only from the report that recorded it.
//
// Platform-wide: a callback has no tenant, and `PaymentCallbackService` opens
// its transaction inside `RlsBypassPort`, as the run opens its own.

import {
    Inject,
    Injectable,
    Logger,
    type OnApplicationBootstrap,
    type OnModuleInit,
    Optional,
} from '@nestjs/common';
import {
    isInvoicePaymentPageKey,
    stillPursuedOf,
    type CollectionFailureReason,
    type CollectionOutcome,
    type CreditPart,
    type InvoiceCollectionRecord,
    type InvoiceCollectionRepository,
    type InvoicePart,
    type InvoicePaymentLinkRepository,
    type InvoicePaymentPageOutcome,
    type InvoicePaymentPageRecord,
    type InvoicePaymentPageResolution,
    type LiftedCover,
    type PaymentMethodType,
    type ReconciliationCaseKind,
    type RecordedSubscriberPayment,
    type RecordedSubscriberRefund,
    type RecordedSubscriberReversal,
    type ReversalWithdrawal,
    type RlsBypassPort,
    type SubscriberCreditRecord,
    type SubscriberPaymentRepository,
    type SubscriberReconciliationCaseRecord,
    type SubscriberReversalRecord,
    type SubscriptionInvoiceRepository,
    type TransactionContext,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { AdminAuditService, platformJobActor } from '../../admin/admin-audit.service.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { actorTagOf } from '../../core/web-audit.js';
import {
    PaymentCallbackService,
    type CollectionReportedEvent,
    type PaymentEventContext,
    type PaymentEventEffect,
    type PaymentMoneyEventHandler,
    type RefundReportedEvent,
    type ReversalReportedEvent,
} from '../../payments/payment-callback.service.js';
import { PaymentGatewayRegistry } from '../../payments/payment-gateway-registry.js';
import {
    INVOICE_COLLECTION_REPOSITORY_TOKEN,
    INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN,
    SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN,
} from './invoice-collection.tokens.js';
import { OverdueInvoiceService } from './overdue-invoice.service.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';
import {
    WriteOffTakingBackService,
    type WriteOffTakenBackByMoney,
} from './write-off-taking-back.service.js';

const JOB = 'subscription-invoices';
const GATEWAY = 'payment-gateway';

/** How many invoices one page of crediting reads. */
const PAGE_SIZE = 100;

/** What recording the outcome of an attempt or a page did, on the transaction it was recorded on. */
export interface RecordedCollectionOutcome {
    /** Whether this report settled the attempt or the page, or moved it on its way; `false` where another did first. */
    settled: boolean;
    /** The payment a success brought, where this report recorded it. */
    payment: RecordedSubscriberPayment | null;
    /** What that payment took back of what stood written off of the invoice it settled. */
    takenBack: WriteOffTakenBackByMoney[];
}

/** What became of a page once nobody pays on it at the moment: every answer but that it is still open. */
export type SettledPageOutcome = Exclude<InvoicePaymentPageOutcome, { status: 'open' }>;

/** What brought money, as an audit entry about its invoice names it: an attempt or a page, by its number. */
type BroughtBy = { attempt: number } | { page: number };

/** An attempt or a page an outcome was reported for, as the log and the audit name it. */
interface ReportedFor {
    invoiceId: string;
    invoiceNumber: string;
    gatewayAccount: string;
    /** In the log: `collection attempt …`, or `payment page 2`. */
    name: string;
    /** Where it stood before the report. */
    status: string;
    broughtBy: BroughtBy;
}

/** A payment made on a page, taken back so that an invoice is open again. */
export interface PagePaymentTakenBack {
    /** The invoice the page was opened for; the one open again stands in its chain. */
    invoiceId: string;
    /** The key of the page, which a payment on it is told by. */
    attemptKey: string;
    paymentId: string;
    /** When the reversal was recorded. */
    at: Date;
}

/** Decides, on the transaction of the reversal, what follows a payment made on a page and taken back. */
export type PagePaymentTakenBackListener = (
    takenBack: PagePaymentTakenBack,
    context: Pick<PaymentEventContext, 'tx' | 'afterCommit'>,
) => Promise<void>;

/** What a payment is recorded with beside what the gateway said of it. */
type PaidFor = {
    invoiceId: string;
    gatewayAccount: string;
    provider: string;
    reversibleUntil: Date;
} & ({ collectionId: string } | { paymentPageId: string });

/** The attempt or the page of this installation's that a reported key names. */
type Holder =
    | { kind: 'attempt'; attempt: InvoiceCollectionRecord }
    | { kind: 'page'; page: InvoicePaymentPageRecord };

/** What an audit entry about money records. */
type MoneyAudit =
    | {
          entity: 'SubscriptionInvoice';
          action: 'SUBSCRIPTION_INVOICE_COLLECTION_FAILED';
          changes: BroughtBy & {
              number: string;
              reason: CollectionFailureReason;
              gatewayCode: string | null;
          };
      }
    | {
          entity: 'SubscriptionInvoice';
          action: 'SUBSCRIPTION_INVOICE_PAYMENT_RECORDED';
          changes: BroughtBy & {
              number: string;
              paymentRef: string;
              amount: number;
              currency: string;
              settled: number;
          };
      }
    | {
          entity: 'SubscriptionInvoice';
          action: 'SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK';
          changes: {
              number: string;
              amount: number;
              currency: string;
              occasion: 'PAID';
              settlementId: string;
          };
      }
    | {
          entity: 'Subscriber';
          action: 'SUBSCRIBER_CREDIT_RECORDED';
          changes: {
              creditId: string;
              amount: number;
              currency: string;
              origin: SubscriberCreditRecord['origin'];
          };
      }
    | {
          entity: 'Subscriber';
          action: 'SUBSCRIBER_REFUND_RECORDED' | 'SUBSCRIBER_REFUND_GIVEN_BACK';
          changes: {
              refundRef: string;
              paymentRef: string;
              amount: number;
              currency: string;
              status: string;
              parts: CreditPart[];
          };
      }
    | {
          entity: 'Subscriber';
          action: 'SUBSCRIBER_REFUND_UNMATCHED';
          changes: {
              refundRef: string;
              paymentRef: string;
              unmatched: number;
              currency: string;
              caseId: string | null;
          };
      }
    | {
          entity: 'Subscriber';
          action: 'SUBSCRIBER_REVERSAL_RECORDED';
          changes: {
              reversalRef: string;
              paymentRef: string;
              withdrawn: number;
              currency: string;
              /** What it took of each credit the payment left. */
              credits: CreditPart[];
              covering: CreditPart[];
              invoices: InvoicePart[];
              /** Each cover lifted, with the case it opened by its id. */
              uncovered: (Omit<LiftedCover, 'case'> & { caseId: string | null })[];
              unmatched: number;
          };
      }
    | {
          entity: 'Subscriber';
          action: 'SUBSCRIBER_REVERSAL_UNMATCHED';
          changes: {
              reversalRef: string;
              paymentRef: string;
              unmatched: number;
              currency: string;
              caseId: string | null;
          };
      }
    | {
          entity: 'Subscriber';
          action: 'SUBSCRIBER_REVERSAL_GIVEN_BACK';
          changes: {
              reversalRef: string;
              paymentRef: string;
              givenBack: number;
              currency: string;
              credits: CreditPart[];
              invoices: InvoicePart[];
          };
      }
    | {
          entity: 'Subscriber';
          action: 'SUBSCRIBER_RECONCILIATION_CASE_CLOSED';
          changes: {
              caseId: string;
              kind: ReconciliationCaseKind;
              amount: number;
              currency: string;
              note: string | null;
          };
      };

@Injectable()
export class InvoicePaymentService
    implements PaymentMoneyEventHandler, OnModuleInit, OnApplicationBootstrap
{
    private readonly logger = new Logger(InvoicePaymentService.name);
    private pagePaymentTakenBack: PagePaymentTakenBackListener | null = null;

    constructor(
        @Inject(INVOICE_COLLECTION_REPOSITORY_TOKEN)
        private readonly collections: InvoiceCollectionRepository,
        @Inject(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN)
        private readonly payments: SubscriberPaymentRepository,
        @Inject(WriteOffTakingBackService)
        private readonly takingBack: WriteOffTakingBackService,
        // Both from `PaymentsModule`; required to start, and optional here
        // only so that the start can say what is missing: see `onModuleInit`.
        @Optional()
        @Inject(PaymentGatewayRegistry)
        private readonly gateways: PaymentGatewayRegistry | null = null,
        @Optional()
        @Inject(PaymentCallbackService)
        private readonly callbacks: PaymentCallbackService | null = null,
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
        // Provided beside this service: a payment that settles an invoice
        // unpaid on its due date lifts what it held back at once.
        @Optional()
        @Inject(OverdueInvoiceService)
        private readonly overdue: OverdueInvoiceService | null = null,
        // Without the pages none was ever opened here, and a key that names one
        // is another installation's.
        @Optional()
        @Inject(INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN)
        private readonly pages: InvoicePaymentLinkRepository | null = null,
        // Read for the number of the invoice a page is for, which an attempt
        // keeps itself.
        @Optional()
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: Pick<SubscriptionInvoiceRepository, 'findById'> | null = null,
    ) {}

    /** Takes the gateway's events about money; refuses to start without the payments to take them from. */
    onModuleInit(): void {
        if (!this.callbacks || !this.gateways) {
            throw new Error(
                'Recording what invoices brought needs PaymentsModule, wired globally as it is by ' +
                    'default, whose callbacks report it.',
            );
        }
        this.callbacks.handleMoneyWith(this);
    }

    /**
     * Has `listener` decide what follows a payment made on a page and taken
     * back, in the transaction that records the reversal: told and recorded
     * stand or fall together. The collection of invoices registers itself here,
     * since it depends on this service.
     */
    afterAPagePaymentWasTakenBack(listener: PagePaymentTakenBackListener): void {
        this.pagePaymentTakenBack = listener;
    }

    /**
     * Refuses the start where a credit not paid out is held at an account the
     * configuration no longer names: a refund the operator makes there would
     * never reach the credit, which could then be paid out twice
     * (`SC-PRIC-030`). Read platform-wide, at a boot with no tenant, through
     * the RLS bypass.
     */
    async onApplicationBootstrap(): Promise<void> {
        const held = await readAcrossTenants(this.rlsBypass, () =>
            this.payments.accountsHoldingCredits(),
        );
        const unconfigured = this.gateways!.unconfigured(held);
        if (unconfigured.length === 0) return;
        throw new Error(
            `Credits not paid out are held at ${unconfigured.map((name) => `'${name}'`).join(', ')}, ` +
                'which config/saas.yaml#payments.accounts no longer names. List each account again, ' +
                'with its gateway bound, until its credits are paid out — by a refund there, or a ' +
                "payout recorded on the tenant's page.",
        );
    }

    /**
     * Records what became of `attempt` on `tx`: a success's payment first, in
     * its invoice's turn, with what it takes back of a write-off, then the
     * attempt. Returns what this report recorded; report it with
     * `reportOutcome` once `tx` committed.
     */
    async recordOutcome(
        attempt: InvoiceCollectionRecord,
        outcome: CollectionOutcome,
        tx: TransactionContext,
    ): Promise<RecordedCollectionOutcome> {
        const at = new Date();
        const brought =
            outcome.status === 'succeeded'
                ? await this.recordPaid(
                      outcome,
                      {
                          invoiceId: attempt.invoiceId,
                          collectionId: attempt.id,
                          gatewayAccount: attempt.gatewayAccount,
                          provider: this.providerOf(attempt.gatewayAccount),
                          reversibleUntil: this.reversibleUntilOf(
                              attempt.paymentMethodType,
                              `attempt ${attempt.id}`,
                              at,
                          ),
                      },
                      at,
                      tx,
                  )
                : NOTHING_BROUGHT;
        const settled = await this.collections.recordOutcome(attempt.id, outcome, at, tx);
        return { settled, ...brought };
    }

    /**
     * Records what became of `page` on `tx`, as `recordOutcome` records it of
     * an attempt: a payment made on it first, in its invoice's turn, whatever
     * the page stood at — it was paid while the page was open, however late it
     * is reported —, then the page. Its reversal period is that of what the
     * gateway says was paid with, since no payment method of the subscriber's
     * was. Report it with `reportPageOutcome` once `tx` committed.
     */
    async recordPageOutcome(
        page: InvoicePaymentPageRecord,
        outcome: SettledPageOutcome,
        tx: TransactionContext,
    ): Promise<RecordedCollectionOutcome> {
        const at = new Date();
        const brought =
            outcome.status === 'succeeded'
                ? await this.recordPaid(
                      outcome,
                      {
                          invoiceId: page.invoiceId,
                          paymentPageId: page.id,
                          gatewayAccount: page.gatewayAccount,
                          provider: page.provider,
                          reversibleUntil: this.reversibleUntilOf(
                              outcome.paymentMethodType,
                              `payment page ${page.id}`,
                              at,
                          ),
                      },
                      at,
                      tx,
                  )
                : NOTHING_BROUGHT;
        const settled = await this.pageRepository().resolvePage(
            page.id,
            pageResolutionOf(outcome),
            at,
            tx,
        );
        return { settled, ...brought };
    }

    /**
     * Records the payment a success brought at `at`, once, with what it settles
     * and what that takes back of a write-off: the one way money reaches an
     * invoice, whatever brought it.
     */
    private async recordPaid(
        outcome: Extract<CollectionOutcome, { status: 'succeeded' }>,
        paidFor: PaidFor,
        at: Date,
        tx: TransactionContext,
    ): Promise<Pick<RecordedCollectionOutcome, 'payment' | 'takenBack'>> {
        const payment = await this.payments.recordPayment(
            {
                ...paidFor,
                gatewayRef: outcome.paymentRef,
                amount: outcome.amountCents / 100,
                currency: outcome.currency,
                at,
            },
            tx,
        );
        if (!payment) return NOTHING_BROUGHT;
        return {
            payment,
            takenBack: await this.takingBack.takeBackWhatAPaymentBrought(payment.payment, at, tx),
        };
    }

    /**
     * The first moment a payment by `type`, recorded for `recordedFor` at
     * `at`, can no longer be reversed. The start refuses an installation whose
     * methods in use lack their period, so a method without one here is an
     * exception, as is a kind of payment SaaSiCat does not know, which only a
     * page can bring (`null`); such a payment is given the longest period there
     * is rather than none, and the log says why.
     */
    private reversibleUntilOf(type: PaymentMethodType | null, recordedFor: string, at: Date): Date {
        const { reversibleUntil, period } = this.gateways!.reversalPeriodEndOf(type, at);
        if (type === null) {
            this.logger.warn(
                `[${GATEWAY}] A payment by a method SaaSiCat does not know was recorded for ` +
                    `${recordedFor}: it keeps the longest reversal period, ${period.days} days.`,
            );
        } else if (period.source !== 'configured') {
            this.logger.warn(
                `[${GATEWAY}] A payment by '${type}' was recorded for ${recordedFor}, and ` +
                    `config/saas.yaml#payments.reversalDays.${type} names no reversal period: ` +
                    `it keeps the longest one, ${period.days} days.`,
            );
        }
        return reversibleUntil;
    }

    /**
     * Logs and audits what a report recorded, after its transaction committed:
     * a failure this report settled, and a payment it recorded — with the
     * credit it left. A payment for an attempt already settled otherwise is
     * recorded all the same, since the money arrived, and said loudly.
     */
    async reportOutcome(
        attempt: InvoiceCollectionRecord,
        outcome: CollectionOutcome,
        recorded: RecordedCollectionOutcome,
    ): Promise<void> {
        await this.report(
            {
                invoiceId: attempt.invoiceId,
                invoiceNumber: attempt.invoiceNumber,
                gatewayAccount: attempt.gatewayAccount,
                name: `collection attempt ${attempt.attemptKey}`,
                status: attempt.status,
                broughtBy: { attempt: attempt.attempt },
            },
            outcome,
            recorded,
        );
    }

    /** `reportOutcome` for a page; one that is over without a payment is logged alone. */
    async reportPageOutcome(
        page: InvoicePaymentPageRecord,
        outcome: SettledPageOutcome,
        recorded: RecordedCollectionOutcome,
    ): Promise<void> {
        if (!recorded.settled && !recorded.payment) return;
        const invoice = await this.invoices?.findById(page.invoiceId);
        if (!invoice) throw new Error(`Invoice ${page.invoiceId} has a page and does not exist.`);
        if (outcome.status === 'ended' || outcome.paymentRef === null) {
            this.logger.log(
                `Payment page ${page.seq} of invoice ${invoice.number} is over, and no payment on it arrived.`,
            );
            return;
        }
        await this.report(
            {
                invoiceId: page.invoiceId,
                invoiceNumber: invoice.number,
                gatewayAccount: page.gatewayAccount,
                name: `payment page ${page.seq}`,
                status: page.status,
                broughtBy: { page: page.seq },
            },
            outcome,
            recorded,
        );
    }

    private async report(
        about: ReportedFor,
        outcome: CollectionOutcome,
        recorded: RecordedCollectionOutcome,
    ): Promise<void> {
        const { invoiceId, invoiceNumber } = about;
        if (outcome.status === 'failed' && recorded.settled) {
            this.logger.warn(
                `Invoice ${invoiceNumber} was not paid (${about.name}): ` +
                    `${outcome.reason}${outcome.gatewayCode ? ` (${outcome.gatewayCode})` : ''}.`,
            );
            await this.writeAudit(invoiceId, {
                entity: 'SubscriptionInvoice',
                action: 'SUBSCRIPTION_INVOICE_COLLECTION_FAILED',
                changes: {
                    number: invoiceNumber,
                    ...about.broughtBy,
                    reason: outcome.reason,
                    gatewayCode: outcome.gatewayCode,
                },
            });
            return;
        }
        const { payment } = recorded;
        if (outcome.status !== 'succeeded' || !payment) return;
        if (!recorded.settled) {
            this.logger.error(
                `Payment ${outcome.paymentRef} at '${about.gatewayAccount}' was reported for ` +
                    `${about.name}, which was settled before as ${about.status}; the payment is ` +
                    `recorded against invoice ${invoiceNumber} all the same.`,
            );
        } else {
            this.logger.log(`Invoice ${invoiceNumber} was paid (${about.name}).`);
        }
        await this.writeAudit(invoiceId, {
            entity: 'SubscriptionInvoice',
            action: 'SUBSCRIPTION_INVOICE_PAYMENT_RECORDED',
            changes: {
                number: invoiceNumber,
                ...about.broughtBy,
                paymentRef: payment.payment.gatewayRef,
                amount: payment.payment.amount,
                currency: payment.payment.currency,
                settled: payment.settled,
            },
        });
        if (payment.credit) await this.auditCredit(payment.credit);
        await this.auditTakenBack(recorded.takenBack);
        // Where this fails, the event stays recorded, and the next run lifts
        // what the payment settled. Lifted as the actor the payment is audited
        // as, so the reason's record names what lifted it.
        if (payment.settled > 0) {
            await this.overdue?.liftSettled(
                invoiceId,
                new Date(),
                actorTagOf(platformJobActor(JOB)),
            );
        }
    }

    /**
     * What became of a collection, or of a payment made on a page, as the
     * gateway reported it on its own.
     */
    async collectionReported(
        event: CollectionReportedEvent,
        context: PaymentEventContext,
    ): Promise<PaymentEventEffect> {
        const { outcome } = event;
        const holder = await this.holderOf(event, 'the outcome', context);
        if (!holder) return 'nothing-to-do';
        if (holder.kind === 'page') {
            const { page } = holder;
            const recorded = await this.recordPageOutcome(page, outcome, context.tx);
            context.afterCommit(() => this.reportPageOutcome(page, outcome, recorded));
            return tookEffect(recorded);
        }
        const { attempt } = holder;
        if (attempt.paymentRef !== null && attempt.paymentRef !== outcome.paymentRef) {
            this.logger.error(
                `Payment event ${event.eventId} reports ${String(outcome.paymentRef)} for ` +
                    `collection attempt ${attempt.attemptKey}, which ${attempt.paymentRef} ` +
                    'was recorded for; nothing was recorded.',
            );
            return 'nothing-to-do';
        }
        const recorded = await this.recordOutcome(attempt, outcome, context.tx);
        context.afterCommit(() => this.reportOutcome(attempt, outcome, recorded));
        return tookEffect(recorded);
    }

    /**
     * The attempt or the page `event` reports `what` of. One this installation
     * does not hold — another at the same account sees its own events, and this
     * one's too —, or one another account was asked for, is not this
     * callback's to act on: it is said in the log and answered with `null`.
     */
    private async holderOf(
        event: { eventId: string; attemptKey: string },
        what: string,
        context: PaymentEventContext,
    ): Promise<Holder | null> {
        const { attemptKey } = event;
        const holder = await this.findHolder(attemptKey, context.tx);
        const held = holder && (holder.kind === 'page' ? holder.page : holder.attempt);
        if (held?.gatewayAccount === context.gatewayAccount) return holder;
        this.logger.warn(
            `Payment event ${event.eventId} at '${context.gatewayAccount}' reports ${what} of ` +
                `${nameOf(attemptKey)}, which ` +
                `${held ? 'was sent to another account' : 'this installation does not hold'}; nothing was recorded.`,
        );
        return null;
    }

    private async findHolder(attemptKey: string, tx: TransactionContext): Promise<Holder | null> {
        if (isInvoicePaymentPageKey(attemptKey)) {
            const page = (await this.pages?.findPageByKey(attemptKey, tx)) ?? null;
            return page && { kind: 'page', page };
        }
        const attempt = await this.collections.findByKey(attemptKey, tx);
        return attempt && { kind: 'attempt', attempt };
    }

    /**
     * A refund the operator made in the gateway, recorded against the payment
     * it pays back. A payment of SaaSiCat's that is not recorded yet — its
     * success still on its way — is answered with an error, so the gateway
     * delivers the refund again once it is.
     */
    async refundReported(
        event: RefundReportedEvent,
        context: PaymentEventContext,
    ): Promise<PaymentEventEffect> {
        const { refund } = event;
        const holder = await this.holderOf(event, `refund ${refund.refundRef}`, context);
        if (!holder) return 'nothing-to-do';
        const recorded = await this.payments.recordRefund(
            {
                gatewayAccount: context.gatewayAccount,
                gatewayRef: refund.refundRef,
                paymentRef: refund.paymentRef,
                amount: refund.amountCents / 100,
                currency: refund.currency,
                status: refundStatusOf(refund.status),
                at: new Date(),
            },
            context.tx,
        );
        if (recorded.outcome === 'unknown-payment') {
            throw new Error(
                `Refund ${refund.refundRef} at '${context.gatewayAccount}' pays back payment ` +
                    `${refund.paymentRef} of ${nameOf(event.attemptKey)}, which is not ` +
                    'recorded yet; the gateway delivers the refund again.',
            );
        }
        if (recorded.outcome === 'unchanged') return 'nothing-to-do';
        context.afterCommit(() => this.reportRefund(recorded, refund.paymentRef));
        return 'took-effect';
    }

    /**
     * A reversal the gateway reported — a returned direct debit, a chargeback
     * — or the gateway giving it back, recorded against the payment it takes
     * back. Where it opens the payment's invoice again, the attempt that
     * collected it is marked reversed in the same transaction, so the invoice
     * is collected anew only with another payment method (`SC-PRIC-129`), and
     * what follows a payment made on a page is decided there as well; where
     * the gateway gives it back, what that brings beyond what an invoice is
     * still pursued for takes its write-off back, also in that transaction. A
     * payment of SaaSiCat's that is not recorded yet is answered with an
     * error, so the gateway delivers the reversal again once it is.
     */
    async reversalReported(
        event: ReversalReportedEvent,
        context: PaymentEventContext,
    ): Promise<PaymentEventEffect> {
        const { reversal } = event;
        const holder = await this.holderOf(event, `reversal ${reversal.reversalRef}`, context);
        if (!holder) return 'nothing-to-do';
        const at = new Date();
        const recorded = await this.payments.recordReversal(
            {
                gatewayAccount: context.gatewayAccount,
                gatewayRef: reversal.reversalRef,
                paymentRef: reversal.paymentRef,
                currency: reversal.currency,
                withdrawn: reversal.withdrawnCents / 100,
                reinstated: reversal.reinstatedCents / 100,
                at,
            },
            context.tx,
        );
        if (recorded.outcome === 'unknown-payment') {
            throw new Error(
                `Reversal ${reversal.reversalRef} at '${context.gatewayAccount}' takes back payment ` +
                    `${reversal.paymentRef} of ${nameOf(event.attemptKey)}, which is not ` +
                    'recorded yet; the gateway delivers the reversal again.',
            );
        }
        if (recorded.outcome === 'unchanged') return 'nothing-to-do';
        if (recorded.withdrawal) {
            const opened = await this.markWhatOpened(
                recorded.reversal,
                recorded.withdrawal,
                at,
                context.tx,
            );
            if (opened && holder.kind === 'page') {
                await this.followPagePaymentTakenBack(
                    holder.page,
                    recorded.reversal.paymentId,
                    at,
                    context,
                );
            }
        }
        const takenBack = recorded.reinstatement
            ? await this.takingBack.takeBackWhatAGivingBackBrought(
                  recorded.reversal,
                  recorded.reinstatement,
                  at,
                  context.tx,
              )
            : [];
        context.afterCommit(() => this.reportReversal(recorded, reversal.paymentRef, takenBack));
        return 'took-effect';
    }

    /**
     * Marks reversed, where a withdrawal opened an invoice again — itself, or
     * through a cover it lifted —, the attempt whose payment it took back, the
     * attempts whose payments the lifted covers stood for, and every attempt of
     * that invoice that succeeded: none of them settles it any more, and one
     * that succeeded would keep every other attempt from being made
     * (`SC-PRIC-129`, `SC-PRIC-090`). Returns whether an invoice was opened.
     */
    private async markWhatOpened(
        reversal: SubscriberReversalRecord,
        withdrawal: ReversalWithdrawal,
        at: Date,
        tx: TransactionContext,
    ): Promise<boolean> {
        const opened = new Set(
            [...withdrawal.invoices, ...withdrawal.uncovered.flatMap((each) => each.invoices)].map(
                (part) => part.invoiceId,
            ),
        );
        if (opened.size === 0) return false;
        const attempts = new Set<string>();
        for (const paymentId of new Set([
            reversal.paymentId,
            ...withdrawal.uncovered.map((each) => each.paymentId),
        ])) {
            const payment = await this.payments.findPaymentById(paymentId, tx);
            // A payment made on a page has no attempt to mark.
            if (payment?.collectionId) attempts.add(payment.collectionId);
        }
        for (const invoiceId of opened) {
            for (const attempt of await this.collections.listByInvoice(invoiceId, tx)) {
                if (attempt.status === 'SUCCEEDED') attempts.add(attempt.id);
            }
        }
        for (const id of attempts) await this.collections.markReversed(id, at, tx);
        return true;
    }

    private async followPagePaymentTakenBack(
        page: InvoicePaymentPageRecord,
        paymentId: string,
        at: Date,
        context: PaymentEventContext,
    ): Promise<void> {
        const { invoiceId, attemptKey } = page;
        if (!this.pagePaymentTakenBack) {
            this.logger.warn(
                `[${GATEWAY}] The payment made on ${nameOf(attemptKey)} was taken back, and nothing ` +
                    'is wired that tells the subscriber: their invoice is open again.',
            );
            return;
        }
        await this.pagePaymentTakenBack({ invoiceId, attemptKey, paymentId, at }, context);
    }

    /**
     * Whether something of the invoice is still pursued: it owes something
     * after what is settled against it and what stands written off of it
     * (`stillPursuedOf`). One that owes nothing — a payment came for it, a late
     * one included, or it is written off — is collected no further.
     */
    async owes(invoiceId: string): Promise<boolean> {
        const owed = await this.pursuedOf(invoiceId);
        return owed === null || owed > 0;
    }

    /**
     * What is still pursued of the invoice, what the subscriber is told it
     * owes: what it owes after what is settled against it, less what stands
     * written off of it. Throws for one that does not exist.
     */
    async owed(invoiceId: string, tx?: TransactionContext): Promise<number> {
        const owed = await this.pursuedOf(invoiceId, tx);
        if (owed === null) throw new Error(`Invoice ${invoiceId} does not exist.`);
        return owed;
    }

    /**
     * Whether a join took back what stood written off of the invoice after
     * `since`: the customer returned, and the payment method it brought counts
     * as one entered at the join (`SC-PRIC-125`). A write-off taken back by
     * money is not, since that money settled what it took back.
     */
    async takenBackByAJoinAfter(
        invoiceId: string,
        since: Date,
        tx?: TransactionContext,
    ): Promise<boolean> {
        const entries = await this.payments.listWriteOffs([invoiceId], tx);
        return entries.some(
            (entry) =>
                entry.kind === 'TAKEN_BACK' &&
                entry.occasion === 'JOINED' &&
                entry.recordedAt > since,
        );
    }

    /**
     * When a payment made on a page was last taken back from one of
     * `invoiceIds`, the invoices of one chain; `null` where none was. No attempt
     * is reversed by it, so no attempt says that the invoice was opened again.
     */
    async pagePaymentTakenBackAt(
        invoiceIds: readonly string[],
        tx?: TransactionContext,
    ): Promise<Date | null> {
        let last: Date | null = null;
        for (const settlement of await this.payments.listSettlements(invoiceIds, tx)) {
            if (settlement.kind !== 'REVERSAL') continue;
            if (last && settlement.recordedAt <= last) continue;
            const payment = await this.payments.findPaymentById(settlement.payment.id, tx);
            if (payment?.paymentPageId) last = settlement.recordedAt;
        }
        return last;
    }

    /**
     * Whether the payment `paymentId` had opened one of `invoiceIds` before
     * `at`: a reversal that grows opens more of what it opened first.
     */
    async wasTakenBackBefore(
        paymentId: string,
        invoiceIds: readonly string[],
        at: Date,
        tx: TransactionContext,
    ): Promise<boolean> {
        const settlements = await this.payments.listSettlements(invoiceIds, tx);
        return settlements.some(
            (each) =>
                each.kind === 'REVERSAL' && each.payment.id === paymentId && each.recordedAt < at,
        );
    }

    /** What is still pursued of the invoice, `null` where it does not exist. */
    private async pursuedOf(invoiceId: string, tx?: TransactionContext): Promise<number | null> {
        const owed = await this.payments.owedBy(invoiceId, tx);
        if (owed === null) return null;
        return stillPursuedOf(owed, await this.payments.listWriteOffs([invoiceId], tx));
    }

    /**
     * Credits every invoice whose total is negative and that is not credited
     * yet, and returns how many it credited. A run calls it after issuing, so
     * a credit stands within the quarter of an hour its invoice was issued in.
     */
    async creditDue(): Promise<number> {
        return readAcrossTenants(this.rlsBypass, async () => {
            let credited = 0;
            let after: string | undefined;
            for (;;) {
                const page = await this.payments.listUncredited({ limit: PAGE_SIZE, after });
                for (const invoiceId of page) {
                    const credit = await this.payments.creditInvoice(invoiceId, new Date());
                    if (!credit) continue;
                    credited += 1;
                    await this.auditCredit(credit);
                }
                if (page.length < PAGE_SIZE) return credited;
                after = page[page.length - 1];
            }
        });
    }

    private async reportRefund(
        recorded: Exclude<RecordedSubscriberRefund, { outcome: 'unknown-payment' | 'unchanged' }>,
        paymentRef: string,
    ): Promise<void> {
        const { refund } = recorded;
        await this.writeAudit(refund.subscriberId, {
            entity: 'Subscriber',
            action:
                recorded.outcome === 'recorded'
                    ? 'SUBSCRIBER_REFUND_RECORDED'
                    : 'SUBSCRIBER_REFUND_GIVEN_BACK',
            changes: {
                refundRef: refund.gatewayRef,
                paymentRef,
                amount: refund.amount,
                currency: refund.currency,
                status: refund.status,
                parts: recorded.parts,
            },
        });
        if (recorded.outcome === 'given-back') {
            await this.auditClosedCases(refund.subscriberId, recorded.closedCases);
            return;
        }
        if (recorded.unmatched === 0) return;
        this.logger.warn(
            `Refund ${refund.gatewayRef} at '${refund.gatewayAccount}' pays out ` +
                `${recorded.unmatched.toFixed(2)} ${refund.currency} that no credit of subscriber ` +
                `${refund.subscriberId} owes; it is the operator's to reconcile.`,
        );
        await this.writeAudit(refund.subscriberId, {
            entity: 'Subscriber',
            action: 'SUBSCRIBER_REFUND_UNMATCHED',
            changes: {
                refundRef: refund.gatewayRef,
                paymentRef,
                unmatched: recorded.unmatched,
                currency: refund.currency,
                caseId: recorded.case?.id ?? null,
            },
        });
    }

    /**
     * Logs and audits what a reversal took back, what the gateway gave back of
     * it, and what that took back of a write-off.
     */
    private async reportReversal(
        recorded: Extract<RecordedSubscriberReversal, { outcome: 'recorded' }>,
        paymentRef: string,
        takenBack: readonly WriteOffTakenBackByMoney[],
    ): Promise<void> {
        const { reversal, withdrawal, reinstatement } = recorded;
        const about = { reversalRef: reversal.gatewayRef, paymentRef, currency: reversal.currency };
        if (withdrawal) {
            this.logger.warn(
                `Reversal ${reversal.gatewayRef} at '${reversal.gatewayAccount}' took back ` +
                    `payment ${paymentRef}: ${reversal.amount.toFixed(2)} ${reversal.currency} ` +
                    'withdrawn so far.',
            );
            await this.writeAudit(reversal.subscriberId, {
                entity: 'Subscriber',
                action: 'SUBSCRIBER_REVERSAL_RECORDED',
                changes: {
                    ...about,
                    withdrawn: reversal.amount,
                    credits: withdrawal.credits,
                    covering: withdrawal.covering,
                    invoices: withdrawal.invoices,
                    uncovered: withdrawal.uncovered.map(({ case: opened, ...lifted }) => ({
                        ...lifted,
                        caseId: opened?.id ?? null,
                    })),
                    unmatched: withdrawal.unmatched,
                },
            });
            if (withdrawal.unmatched > 0) {
                await this.writeAudit(reversal.subscriberId, {
                    entity: 'Subscriber',
                    action: 'SUBSCRIBER_REVERSAL_UNMATCHED',
                    changes: {
                        ...about,
                        unmatched: withdrawal.unmatched,
                        caseId: withdrawal.case?.id ?? null,
                    },
                });
            }
            await this.auditLiftedUnmatched(reversal, withdrawal.uncovered);
        }
        if (!reinstatement) return;
        this.logger.log(
            `Reversal ${reversal.gatewayRef} at '${reversal.gatewayAccount}' was given back: ` +
                `${reversal.reinstated.toFixed(2)} ${reversal.currency} so far.`,
        );
        await this.writeAudit(reversal.subscriberId, {
            entity: 'Subscriber',
            action: 'SUBSCRIBER_REVERSAL_GIVEN_BACK',
            changes: {
                ...about,
                givenBack: reversal.reinstated,
                credits: reinstatement.credits,
                invoices: reinstatement.invoices,
            },
        });
        await this.auditClosedCases(reversal.subscriberId, reinstatement.closedCases);
        if (reinstatement.credit) await this.auditCredit(reinstatement.credit);
        await this.auditTakenBack(takenBack);
    }

    /**
     * Audits what a lifted cover met that matched nothing — a credit of its
     * payment already paid out, or more than that payment brought — as the
     * earlier reversal's, which the case it opened is about.
     */
    private async auditLiftedUnmatched(
        reversal: SubscriberReversalRecord,
        uncovered: readonly LiftedCover[],
    ): Promise<void> {
        for (const lifted of uncovered) {
            if (lifted.unmatched <= 0) continue;
            const payment = await this.payments.findPaymentById(lifted.paymentId);
            const about = {
                reversalRef: lifted.case?.gatewayRef ?? lifted.reversalId,
                paymentRef: payment?.gatewayRef ?? lifted.paymentId,
                currency: reversal.currency,
            };
            this.logger.warn(
                `Reversal ${about.reversalRef} of payment ${about.paymentRef}, its cover lifted, ` +
                    `took ${lifted.unmatched.toFixed(2)} ${reversal.currency} that matches nothing; ` +
                    "it is the operator's to reconcile.",
            );
            await this.writeAudit(reversal.subscriberId, {
                entity: 'Subscriber',
                action: 'SUBSCRIBER_REVERSAL_UNMATCHED',
                changes: { ...about, unmatched: lifted.unmatched, caseId: lifted.case?.id ?? null },
            });
        }
    }

    /** Audits the cases SaaSiCat closed because the money they were about came back. */
    private async auditClosedCases(
        subscriberId: string,
        closed: readonly SubscriberReconciliationCaseRecord[],
    ): Promise<void> {
        for (const each of closed) {
            await this.writeAudit(subscriberId, {
                entity: 'Subscriber',
                action: 'SUBSCRIBER_RECONCILIATION_CASE_CLOSED',
                changes: {
                    caseId: each.id,
                    kind: each.kind,
                    amount: each.amount,
                    currency: each.currency,
                    note: each.note,
                },
            });
        }
    }

    /** Logs and audits each write-off money took back, once its transaction committed. */
    private async auditTakenBack(takenBack: readonly WriteOffTakenBackByMoney[]): Promise<void> {
        for (const { invoice, entry } of takenBack) {
            this.logger.log(
                `Of invoice ${invoice.number}, ${entry.amount.toFixed(2)} ${invoice.currency} ` +
                    'written off was taken back: money the gateway brought settled it.',
            );
            await this.writeAudit(invoice.id, {
                entity: 'SubscriptionInvoice',
                action: 'SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK',
                changes: {
                    number: invoice.number,
                    amount: entry.amount,
                    currency: invoice.currency,
                    occasion: entry.occasion,
                    settlementId: entry.settlementId,
                },
            });
        }
    }

    private async auditCredit(credit: SubscriberCreditRecord): Promise<void> {
        await this.writeAudit(credit.subscriberId, {
            entity: 'Subscriber',
            action: 'SUBSCRIBER_CREDIT_RECORDED',
            changes: {
                creditId: credit.id,
                amount: credit.amount,
                currency: credit.currency,
                origin: credit.origin,
            },
        });
    }

    private pageRepository(): InvoicePaymentLinkRepository {
        if (!this.pages) throw new Error('A payment page is read without what keeps them.');
        return this.pages;
    }

    private providerOf(account: string): string {
        const entry = this.gateways?.account(account);
        if (!entry) {
            throw new Error(
                `Collection attempts were sent to '${account}', which config/saas.yaml#payments.accounts ` +
                    'no longer names.',
            );
        }
        return entry.provider;
    }

    /** Writes an audit entry; a write that fails is said loudly and changes nothing recorded. */
    private async writeAudit(entityId: string, entry: MoneyAudit): Promise<void> {
        try {
            await this.audit?.log({
                actor: platformJobActor(entry.entity === 'Subscriber' ? GATEWAY : JOB),
                entity: entry.entity,
                entityId,
                action: entry.action,
                changes: entry.changes,
            });
        } catch (error) {
            this.logger.error(
                `Writing the audit entry ${entry.action} for ${entry.entity} ${entityId} failed.`,
                error instanceof Error ? error.stack : String(error),
            );
        }
    }
}

/** What an outcome brings that is no success, or that another report recorded first. */
const NOTHING_BROUGHT: Pick<RecordedCollectionOutcome, 'payment' | 'takenBack'> = {
    payment: null,
    takenBack: [],
};

/** What `outcome` leaves its page as. */
function pageResolutionOf(outcome: SettledPageOutcome): InvoicePaymentPageResolution {
    switch (outcome.status) {
        case 'succeeded':
        case 'pending':
            return {
                status: outcome.status === 'succeeded' ? 'PAID' : 'PENDING',
                paymentRef: outcome.paymentRef,
                paymentMethodType: outcome.paymentMethodType,
            };
        case 'failed':
            return { status: 'ENDED', paymentRef: outcome.paymentRef };
        case 'ended':
            return { status: 'ENDED', paymentRef: null };
    }
}

function tookEffect(recorded: RecordedCollectionOutcome): PaymentEventEffect {
    return recorded.settled || recorded.payment ? 'took-effect' : 'nothing-to-do';
}

/** What the key of an attempt or a page names, for the log. */
function nameOf(attemptKey: string): string {
    return `${isInvoicePaymentPageKey(attemptKey) ? 'payment page' : 'collection attempt'} ${attemptKey}`;
}

function refundStatusOf(
    status: RefundReportedEvent['refund']['status'],
): 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'CANCELED' {
    switch (status) {
        case 'pending':
            return 'PENDING';
        case 'succeeded':
            return 'SUCCEEDED';
        case 'failed':
            return 'FAILED';
        case 'canceled':
            return 'CANCELED';
    }
}
