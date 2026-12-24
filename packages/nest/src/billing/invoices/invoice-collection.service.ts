// The run that collects the invoices that announced how they are paid, and
// decides what follows when a collection fails or its payment is reversed
// (`SC-PRIC-101`, `SC-PRIC-127`, `SC-PRIC-129`).
//
// It first takes on the attempts that are not settled: one whose answer was
// lost is asked about at the gateway, and sent again as the same request under
// the same key only where the gateway holds nothing under it; a direct debit
// on its way is asked about once an hour (`SC-PRIC-034`). So are the pages an
// invoice is paid on by whoever follows its link, once their time is over or a
// payment on them is on its way (`InvoicePaymentPageInquiry`).
//
// An invoice somebody can pay on such a page, or whose payment there is on its
// way, is left alone by the run and by paying now, and so is what would follow
// a failure or a reversal of it: collected beside the page, it would be paid
// twice. Once the page is over without a payment the next run takes it up
// where it stood, a planned collection whose day has come included.
//
// It collects the invoices that reached the subscriber and have no attempt
// yet: by card at once, by direct debit from the day the invoice announced. One
// whose payment method in use is another than it named, or whose direct debit
// reached the subscriber less than the lead time before its day, is planned
// instead.
//
// It then follows each failure up, once: where the reason can pass the same
// payment method is planned once more, where another payment method replaced
// it that one is planned — each only where it reaches the account by the
// invoice's due date, after which the platform starts nothing of its own —,
// and the subscriber's notice is recorded from what was planned, with the day
// the tenant is read-only from where nothing was. A reversal that opened an
// invoice again is followed up as well, once no other attempt of the invoice
// is on its way: the subscriber's notice is recorded, and nothing of the
// invoice is planned again with a payment method one of its payments was
// reversed on. A payment made on a page that is taken back leaves no attempt to
// follow up: its notice is recorded with the reversal, on the callback's
// transaction, for a subscriber who has a live tenant, and a run sends it. An
// invoice whose last attempt failed or was reversed and was
// followed up is planned again with another payment method the subscriber
// entered since, or with one in use that reaches the account by the due date;
// one whose last plan was withdrawn for a replacement, with that.
//
// It tells the subscriber of every failure and reversal not yet told, and last takes up
// what is planned. A planned attempt whose payment method is no longer in use
// is withdrawn; a planned direct debit is announced to the subscriber first —
// after the failure before it reached them — and its day is fixed when the
// announcement goes out, the lead time after and never earlier than planned,
// so it cannot be announced too late (`SC-PRIC-028`); what is due is sent.
//
// Each attempt is started or taken up in the invoice's turn and written as
// submitted before its request leaves (`SC-PRIC-036`), so of several instances
// one sends it, and a request that left is never followed by a second one under
// a new key without the gateway having been asked. What the subscriber is told
// goes to their invoice email and is recorded with the other notices, each
// once; one not sent is tried again by the next run. A failure or a reversal of
// a subscriber left with no tenant and no address is recorded as told to nobody.
//
// Platform-wide, so inside `RlsBypassPort`.

import {
    Inject,
    Injectable,
    Logger,
    type OnApplicationBootstrap,
    type OnModuleInit,
    Optional,
} from '@nestjs/common';
import {
    COLLECTION_NOT_SENT_REVERSED,
    INVOICE_COLLECTION_ASK_EVERY_MS,
    INVOICE_COLLECTION_LEASE_MS,
    INVOICE_ERROR_CODES,
    UNSETTLED_COLLECTION_STATUSES,
    addDaysToDay,
    announcedCollectionDay,
    chargedAgainOn,
    dayInZone,
    directDebitLeadDaysOf,
    isChargedAgain,
    isInvoicePaymentPageKey,
    isRetryableCollectionFailure,
    isStartedByThePlatform,
    plannedCollectionReaches,
    readOnlyFromFor,
    sentCollectionOf,
    standingInvoiceOf,
    toCents,
    toCollectionAnnouncedNotice,
    toCollectionFailedNotice,
    toCollectionReversedNotice,
    type CalendarDay,
    type CollectInvoiceInput,
    type CollectionAnnouncedNotice,
    type CollectionFailedNotice,
    type CollectionReversedNotice,
    type CollectionFailureNext,
    type CollectionFailureReason,
    type CollectionOutcome,
    type InvoiceCollectionNotice,
    type InvoiceCollectionRecord,
    type InvoiceCollectionRepository,
    type InvoiceMailPort,
    type PlannedInvoiceCollection,
    type PaymentMethodType,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubmittedInvoiceCollection,
    type SubscriberPaymentMethodRecord,
    type SubscriberPaymentMethodRepository,
    type SubscriptionInvoiceDocumentRecord,
    type SubscriptionInvoiceRecord,
    type SubscriptionInvoiceRepository,
    type SubscriptionNoticeDelivery,
    type SubscriptionNoticeRecord,
    type SubscriptionNoticeRepository,
    type TransactionContext,
    type TransactionRunner,
    type TenantPaymentStarted,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { AdminAuditService, platformJobActor } from '../../admin/admin-audit.service.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { withTimeout } from '../../core/with-timeout.js';
import {
    missingReversalPeriodSentence,
    typesWithoutReversalPeriod,
} from '../../payments/payment-accounts.js';
import {
    PaymentGatewayRegistry,
    type PaymentGatewayAccount,
} from '../../payments/payment-gateway-registry.js';
import {
    PAYMENT_TRANSACTION_RUNNER_TOKEN,
    SUBSCRIBER_PAYMENT_METHOD_REPOSITORY_TOKEN,
} from '../../payments/payments.tokens.js';
import type { PaymentEventContext } from '../../payments/payment-callback.service.js';
import { SubscriberPaymentMethodService } from '../../payments/subscriber-payment-method.service.js';
import { SubscriberService } from '../../subscriber/subscriber.service.js';
import {
    NOTICE_CLAIM_LEASE_MS,
    NOTICE_DELIVERY_TIMEOUT_MS,
    NoticeSender,
} from '../notice-sender.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN } from '../tenant-billing.tokens.js';
import { AuditedOnce } from './audited-once.js';
import { aboutInvoice } from './about-invoice.js';
import { addressGivenFor } from './invoice-delivery-address.js';
import { INVOICE_MAIL_PORT_TOKEN } from './invoice-document.tokens.js';
import { INVOICE_COLLECTION_REPOSITORY_TOKEN } from './invoice-collection.tokens.js';
import { InvoicePaymentPageInquiry } from './invoice-payment-page-inquiry.js';
import { InvoicePaymentService, type PagePaymentTakenBack } from './invoice-payment.service.js';
import { OverdueInvoiceService } from './overdue-invoice.service.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';

/** The name the run writes its audit entries under: `job:platform:subscription-invoices`. */
const JOB = 'subscription-invoices';

/** How many invoices or attempts one page of the run reads. */
const PAGE_SIZE = 100;

/**
 * How long a gateway may take to answer, before the attempt counts as
 * unanswered. Shorter than the lease, so the run that sent it is done waiting
 * before another may take it on.
 */
export const INVOICE_COLLECTION_TIMEOUT_MS = 60_000;

/** What a collection run did. */
export interface InvoiceCollectionRun {
    /** Attempts the gateway answered as collected. */
    collected: number;
    /** Direct debits on their way. */
    pending: number;
    /** Attempts the gateway answered as failed. */
    failed: number;
    /** Attempts planned: after a failure, or with another payment method than the one tried. */
    planned: number;
    /** Planned direct debits announced to the subscriber. */
    announced: number;
    /** Failures and reversals the subscriber was told of; one that reached nobody is not among them. */
    told: number;
    /** Invoices nothing can collect yet, which wait for a payment method. */
    waiting: number;
    /** Requests without an answer; each is asked about by a run after the lease. */
    unanswered: number;
}

/** Why an invoice is not collected or announced yet: the coded reason and what it names. */
type Waiting =
    | {
          code: typeof INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD;
          params: { subscriberId: string };
      }
    | {
          code: typeof INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_MANDATE_MISSING;
          params: { paymentMethodId: string };
      }
    | {
          code: typeof INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD;
          params: { attemptKey: string };
      };

/** Why an attempt was planned rather than sent at once. */
type PlannedBecause =
    /** The same payment method, once more after a failure whose reason can pass. */
    | 'retry'
    /** The payment method in use is another than the invoice named, or than the one tried. */
    | 'payment-method-replaced'
    /** The invoice named no payment method, and the subscriber entered one since (`SC-PRIC-127`). */
    | 'payment-method-entered'
    /** The invoice reached the subscriber less than the lead time before its direct debit's day. */
    | 'announced-too-late'
    /** The subscriber paid now (`SC-PRIC-128`). */
    | 'started-by-subscriber';

/**
 * Why a planned attempt was withdrawn: a payment settled the invoice since it
 * was planned, its payment method was replaced, or the subscriber paid now
 * instead.
 */
type WithdrawnBecause = 'paid' | 'payment-method-replaced' | 'started-by-subscriber';

/**
 * Who started collecting what is open: a user of `tenantId` paying now, or a
 * payment method the gateway confirmed for the subscriber, which names no
 * tenant of its own.
 */
type CollectionStartedBy =
    { by: 'paying-now'; tenantId: string } | { by: 'payment-method-entered' };

/**
 * A pass over invoices: what it did, and the tenant it acts in where a user
 * of that tenant started it, which every audit entry it writes names
 * (`SC-AUD-021`). A run, or a payment method a gateway confirmed, acts in no
 * tenant.
 */
interface CollectionPass extends InvoiceCollectionRun {
    readonly actingIn?: string;
}

/** What an audit entry about a collection records. */
type CollectionAudit =
    | {
          action: 'SUBSCRIPTION_INVOICE_COLLECTION_PLANNED';
          changes: {
              number: string;
              attempt: number;
              paymentMethodType: PaymentMethodType;
              collectOn: CalendarDay;
              because: PlannedBecause;
          };
      }
    | {
          action: 'SUBSCRIPTION_INVOICE_COLLECTION_ANNOUNCED';
          changes: { number: string; attempt: number; collectOn: CalendarDay };
      }
    | {
          action: 'SUBSCRIPTION_INVOICE_COLLECTION_WITHDRAWN';
          changes: {
              number: string;
              attempt: number;
              paymentMethodId: string;
              because: WithdrawnBecause;
          };
      }
    | {
          action: 'SUBSCRIPTION_INVOICE_COLLECTION_ABANDONED';
          changes: { number: string; attempt: number };
      }
    | {
          action: 'SUBSCRIPTION_INVOICE_COLLECTION_WAITING';
          changes: { number: string } & Waiting;
      };

@Injectable()
export class InvoiceCollectionService implements OnModuleInit, OnApplicationBootstrap {
    private readonly logger = new Logger(InvoiceCollectionService.name);
    private readonly audited = new AuditedOnce();
    private readonly timeoutMs = INVOICE_COLLECTION_TIMEOUT_MS;
    /** Sends what the subscriber is told, once each: through the mail port, to the invoice email. */
    private readonly sender: NoticeSender<InvoiceCollectionNotice> | null;
    /** The notices handed on with nobody to tell, which a run does not count as told. */
    private readonly reachedNobody = new WeakSet<InvoiceCollectionNotice>();

    constructor(
        @Inject(INVOICE_COLLECTION_REPOSITORY_TOKEN)
        private readonly collections: InvoiceCollectionRepository,
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: SubscriptionInvoiceRepository,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: PlanCatalogSettings,
        // Both from `PaymentsModule`; required to start, and optional here only
        // so that the start can say what is missing: see `onModuleInit`.
        @Optional()
        @Inject(PaymentGatewayRegistry)
        private readonly gateways: PaymentGatewayRegistry | null = null,
        @Optional()
        @Inject(SUBSCRIBER_PAYMENT_METHOD_REPOSITORY_TOKEN)
        private readonly paymentMethods: SubscriberPaymentMethodRepository | null = null,
        // The run is the installation's, not a tenant's.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
        // Required to start as well, for what the subscriber is told: kept
        // in the record of the other notices.
        @Optional()
        @Inject(SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN)
        private readonly notices: SubscriptionNoticeRepository | null = null,
        @Optional()
        @Inject(INVOICE_MAIL_PORT_TOKEN)
        private readonly mail: InvoiceMailPort | null = null,
        @Optional()
        @Inject(SubscriberService)
        private readonly subscribers: SubscriberService | null = null,
        // What a collection brought is recorded with its outcome, on one
        // transaction; both are required to start, like the gateways.
        @Optional()
        @Inject(InvoicePaymentService)
        private readonly payments: InvoicePaymentService | null = null,
        @Optional()
        @Inject(PAYMENT_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner | null = null,
        // Where payment methods are replaced: one confirmed collects what is
        // open at once.
        @Optional()
        @Inject(SubscriberPaymentMethodService)
        private readonly paymentMethodChanges: SubscriberPaymentMethodService | null = null,
        // Whether an invoice unpaid on its due date holds its tenant back,
        // which a notice says from when; without it no notice says so.
        @Optional()
        @Inject(OverdueInvoiceService)
        private readonly overdue: OverdueInvoiceService | null = null,
        // Without the pages none was ever opened here, and nothing but an
        // attempt can be on its way.
        @Optional()
        @Inject(InvoicePaymentPageInquiry)
        private readonly pages: InvoicePaymentPageInquiry | null = null,
    ) {
        this.sender = notices
            ? new NoticeSender<InvoiceCollectionNotice>(
                  notices,
                  { deliver: (notice) => this.mailNotice(notice) },
                  { whyNobody: nobodyLeftToTell },
              )
            : null;
    }

    /**
     * Refuses to start without the gateways and the payment methods — an
     * invoice is collected through the account its payment method is held at
     * — and without what tells the subscriber: the record of notices, the
     * invoice mail and the subscribers' invoice email.
     */
    onModuleInit(): void {
        const problems: string[] = [];
        if (
            !this.gateways ||
            !this.paymentMethods ||
            !this.transactions ||
            !this.settings.payments
        ) {
            problems.push(
                'collecting invoices needs the payment accounts under payments in ' +
                    'config/saas.yaml and PaymentsModule, wired globally as it is by default, ' +
                    'which binds a gateway for each account.',
            );
        }
        if (!this.payments) {
            problems.push(
                'collecting invoices records what each collection brought: pass ' +
                    'chargeJournal.invoices.payments, such as ' +
                    'persistence.entitlement.subscriberPaymentRepository.',
            );
        }
        if (!this.notices || !this.mail || !this.subscribers) {
            problems.push(
                'collecting invoices tells the subscriber of a failure and announces a direct ' +
                    'debit again: it records each in the record of notices (`notices.record`) and ' +
                    'sends it through chargeJournal.invoices.mail.',
            );
        }
        if (problems.length > 0) {
            throw new Error(
                `Invoices cannot start:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
            );
        }
        this.paymentMethodChanges?.afterConfirming((subscriberId) =>
            this.collectOpenNow(subscriberId, { by: 'payment-method-entered' }),
        );
        this.payments?.afterAPagePaymentWasTakenBack((takenBack, context) =>
            this.followPagePaymentTakenBack(takenBack, context),
        );
    }

    /**
     * Pays now what the tenant's subscriber owes (`SC-PRIC-128`): every
     * invoice still open, collected as `collectOpenNow` says. A tenant without
     * a subscriber has nothing to pay.
     */
    async payNow(tenantId: string, now: Date = new Date()): Promise<TenantPaymentStarted> {
        const subscriber = await this.subscribers?.findByTenantId(tenantId);
        if (!subscriber) return nothingStarted(false);
        return this.collectOpenNow(subscriber.id, { by: 'paying-now', tenantId }, now);
    }

    /**
     * Collects every invoice of `subscriberId` that still owes something with
     * the payment method in use: what paying now does, and what a payment
     * method the subscriber enters does (`SC-PRIC-127`, `SC-PRIC-128`) — an
     * invoice issued while none was in use included. Paying now collects at
     * once: a card is charged now, a direct debit announced and collected the
     * lead time after. A payment method entered collects as the invoice says:
     * from the day it named, or at once where that day has passed, so
     * replacing a payment method early does not bring a payment forward.
     *
     * Left alone: an invoice not handed to the subscriber yet, to the run that
     * mails it; one whose collection is on its way, or whose direct debit is
     * announced with the payment method in use, which keeps the day the
     * subscriber was told; one that somebody can pay on a page opened for it,
     * or whose payment there is on its way; and one a payment was taken back on
     * with this payment method, which is not collected with it again
     * (`SC-PRIC-129`). Any other collection planned for a later day gives way.
     */
    private async collectOpenNow(
        subscriberId: string,
        startedBy: CollectionStartedBy,
        now: Date = new Date(),
    ): Promise<TenantPaymentStarted> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const methods = this.paymentMethods;
            const method = methods ? await methods.findActive(subscriberId) : null;
            if (!method) return nothingStarted(false);
            const started = nothingStarted(true);
            const run: CollectionPass =
                startedBy.by === 'paying-now'
                    ? { ...emptyRun(), actingIn: startedBy.tenantId }
                    : emptyRun();
            const today = dayInZone(now, this.timeZone());
            const invoices = await this.invoices.listBySubscriber(subscriberId);
            const cancelled = new Set(
                (await this.invoices.listCancellations(invoices.map((invoice) => invoice.id))).map(
                    (cancellation) => cancellation.cancelledInvoiceId,
                ),
            );
            for (const invoice of invoices) {
                if (invoice.correction?.kind === 'cancellation' || cancelled.has(invoice.id)) {
                    continue;
                }
                if (!(await this.recording().payments.owes(invoice.id))) continue;
                if (!(await this.invoices.findDocument(invoice.id))?.deliveredAt) {
                    started.notSentYet += 1;
                    continue;
                }
                const attempts = await this.collections.listByInvoice(invoice.id);
                if (attempts.some((each) => UNSETTLED_COLLECTION_STATUSES.includes(each.status))) {
                    started.onTheirWay += 1;
                    continue;
                }
                const page =
                    (await this.pages?.liveBeside(idsOf(await this.chainOf(invoice)))) ?? null;
                if (page) {
                    if (page.status === 'PENDING') started.onTheirWay += 1;
                    else started.payableOnPage += 1;
                    continue;
                }
                if (reversedOn(attempts).has(method.id)) {
                    started.refused += 1;
                    continue;
                }
                if (directDebitAnnouncedWith(invoice, attempts, method)) {
                    started.onTheirWay += 1;
                    continue;
                }
                const because = plannedBecauseOf(startedBy, invoice);
                for (const later of attempts.filter((each) => each.status === 'SCHEDULED')) {
                    await this.giveWay(invoice, later, because, run);
                }
                const planned = await this.planWith(
                    invoice,
                    attempts.at(-1)?.attempt ?? 0,
                    method,
                    startedBy.by === 'paying-now' ? today : notBeforeItsDay(invoice, today),
                    because,
                    run,
                );
                if (planned) await this.takeUp(planned.id, today, run);
            }
            return { ...started, ...countsOf(run) };
        });
    }

    /**
     * Withdraws a planned collection, which the one the subscriber started
     * takes the place of: by paying now, or with the payment method entered,
     * written as the run writes a replaced one.
     */
    private async giveWay(
        invoice: SubscriptionInvoiceRecord,
        planned: InvoiceCollectionRecord,
        because: PlannedBecause,
        pass: CollectionPass,
    ): Promise<void> {
        if (!(await this.collections.withdraw(planned.id, new Date()))) return;
        await this.auditWithdrawn(
            planned,
            because === 'started-by-subscriber' ? because : 'payment-method-replaced',
            pass.actingIn,
        );
    }

    private async auditWithdrawn(
        attempt: InvoiceCollectionRecord,
        because: WithdrawnBecause,
        actingIn?: string,
    ): Promise<void> {
        await this.writeAudit(
            attempt.invoiceId,
            {
                action: 'SUBSCRIPTION_INVOICE_COLLECTION_WITHDRAWN',
                changes: {
                    number: attempt.invoiceNumber,
                    attempt: attempt.attempt,
                    paymentMethodId: attempt.paymentMethodId,
                    because,
                },
            },
            actingIn,
        );
    }

    /**
     * Refuses the start where an attempt that is not settled was sent to an
     * account the configuration no longer names: only that account can say
     * what became of it, so it would stay open for good, and a direct debit
     * on its way can still be collected or returned there (`SC-PRIC-030`).
     * So does a page somebody can pay on, or whose payment is on its way.
     * And where an attempt that is open collects by a payment method the
     * configuration names no reversal period for: it brings a payment by that
     * method, though the subscriber may have given another since, and the
     * payment has to be told when it stops being reversible. Read
     * platform-wide, at a boot with no tenant, through the RLS bypass.
     */
    async onApplicationBootstrap(): Promise<void> {
        // One after the other: a bypass frame may hold a single connection.
        const open = await readAcrossTenants(this.rlsBypass, async () => ({
            accounts: await this.collections.accountsInUse(),
            pageAccounts: (await this.pages?.accountsInUse()) ?? [],
            types: await this.collections.typesInUse(),
        }));
        const problems: string[] = [];
        const unconfigured = this.gateways!.unconfigured(open.accounts);
        if (unconfigured.length > 0) {
            problems.push(
                `Collections not settled are held at ${unconfigured.map((name) => `'${name}'`).join(', ')}, ` +
                    'which config/saas.yaml#payments.accounts no longer names. List each account again, ' +
                    'with its gateway bound, until its collections have settled.',
            );
        }
        const unasked = this.gateways!.unconfigured(open.pageAccounts);
        if (unasked.length > 0) {
            problems.push(
                `Payment pages not settled are held at ${unasked.map((name) => `'${name}'`).join(', ')}, ` +
                    'which config/saas.yaml#payments.accounts no longer names. List each account again, ' +
                    'with its gateway bound, until its payment pages have settled.',
            );
        }
        for (const type of typesWithoutReversalPeriod(this.gateways!.reversalDays(), open.types)) {
            problems.push(
                missingReversalPeriodSentence(
                    type,
                    `Collections that are open collect by '${type}'`,
                ),
            );
        }
        if (problems.length === 0) return;
        throw new Error(problems.join('\n'));
    }

    /**
     * Settles what is open, collects or plans every invoice due on the day of
     * `now`, decides what follows a failure, tells the subscriber of the
     * failures still untold, and takes up what is planned. What is open is judged by the
     * clock, which stamps every hold, and not by `now`: a cutoff from another
     * clock than the stamp's lets two runs take the same attempt on wherever
     * `now` runs ahead of it. `now` names the day.
     */
    async collectDue(now: Date): Promise<InvoiceCollectionRun> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const run = emptyRun();
            const before = unsettledBefore(new Date());
            await this.eachPage(
                (page) => this.collections.listUnsettled(before, page),
                (id) => this.settleOne(id, run),
            );
            await this.askAboutPages();
            const today = dayInZone(now, this.timeZone());
            await this.eachPage(
                (page) => this.collections.listDue(today, page),
                (invoiceId) => this.collectOne(invoiceId, today, run),
            );
            // A replacement is planned before the failures are followed up, so a
            // failure whose plan was withdrawn is told from its replacement in
            // the same run.
            await this.eachPage(
                (page) => this.collections.listCollectableAgain(page),
                (invoiceId) => this.planAgain(invoiceId, today, run),
            );
            // After the first collections, so a failure among them is told,
            // and what follows it planned, in the same run.
            await this.eachPage(
                (page) => this.collections.listToFollowUp(page),
                (id) => this.followUp(id, today, run),
            );
            // Before what is planned, so the subscriber hears of a failure
            // before the direct debit announced again after it.
            await this.tellUntold(run);
            await this.eachPage(
                (page) => this.collections.listPlanned(page),
                (id) => this.takeUp(id, today, run),
            );
            return run;
        });
    }

    /** Finds out what became of the pages whose time is over, and of the payments on their way there. */
    private async askAboutPages(): Promise<void> {
        const pages = this.pages;
        if (!pages) return;
        await this.eachPage(
            (page) => pages.listDue(page),
            async (attemptKey) => {
                await pages.askByKey(attemptKey);
            },
        );
    }

    /**
     * Whether `invoice`, or another invoice of its chain, can be paid on a
     * page, or a payment there is on its way, so that collecting could pay it
     * twice. Of the chain, since a payment on the page of an invoice cancelled
     * since settles the replacement.
     */
    private async isPayableOnAPage(invoice: SubscriptionInvoiceRecord): Promise<boolean> {
        if (!this.pages) return false;
        return this.pages.isLiveBeside(idsOf(await this.chainOf(invoice)));
    }

    /**
     * What `start` writes of an attempt about to be sent, unless a page of the
     * invoice's chain came to be paid on since it was looked for: decided in
     * the chain's turn, the one a page is opened in, so of the two exactly one
     * goes ahead. `null`, writing nothing, where the page does.
     */
    private startUnlessPaidOnAPage<T>(
        invoiceId: string,
        start: (tx?: TransactionContext) => Promise<T | null>,
    ): Promise<T | null> {
        const pages = this.pages;
        if (!pages) return start();
        return this.recording().transactions.run(async (tx) => {
            const chain = await this.invoices.holdChain(invoiceId, tx);
            if (!chain) throw new Error(`Invoice ${invoiceId} does not exist.`);
            return (await pages.isLiveBeside(idsOf(chain.invoices), tx)) ? null : start(tx);
        });
    }

    /**
     * Whether a payment made on a page of the invoice's chain was taken back
     * and `method` was in use before: what was paid with is not known here, so
     * nothing says that `method` is another, and the platform collects no
     * reversed payment again of its own (`SC-PRIC-129`). The subscriber pays
     * now, or enters a payment method, or the operator sends another link.
     */
    private async leftToTheSubscriber(
        invoice: SubscriptionInvoiceRecord,
        chain: readonly SubscriptionInvoiceRecord[],
        method: SubscriberPaymentMethodRecord,
        tx?: TransactionContext,
    ): Promise<boolean> {
        if (!this.pages) return false;
        const { payments } = this.recording();
        const takenBackAt = await payments.pagePaymentTakenBackAt(idsOf(chain), tx);
        return (
            takenBackAt !== null &&
            method.confirmedAt <= takenBackAt &&
            !(await payments.takenBackByAJoinAfter(invoice.id, takenBackAt, tx))
        );
    }

    /**
     * Collects an invoice that has no attempt yet, as it announced: with the
     * payment method it named, from the day it named. Where that is not how
     * it can be collected, the collection is planned instead — so is one
     * issued without a payment method, once the subscriber entered one: what
     * the confirmation of it collects at once is collected here where that
     * did not happen, its collection having failed or the invoice reaching
     * the mail only later (`SC-PRIC-127`).
     */
    private async collectOne(
        invoiceId: string,
        today: CalendarDay,
        run: InvoiceCollectionRun,
    ): Promise<void> {
        const invoice = await this.invoiceOf(invoiceId);
        if (await this.isPayableOnAPage(invoice)) return;
        const document = await this.invoices.findDocument(invoiceId);
        if (!document) {
            throw new Error(`Invoice ${invoiceId} is due for collection and has no mail.`);
        }
        const method = await this.paymentMethods!.findActive(invoice.subscriberId);
        if (!method) {
            await this.recordWaiting(invoice, noPaymentMethod(invoice), run);
            return;
        }
        if (await this.leftToTheSubscriber(invoice, await this.chainOf(invoice), method)) return;
        if (!invoice.payment) {
            // Only with one the subscriber entered since the invoice was last
            // opened: issued without one, or settled on issue and opened again
            // by a reversal, whose follow-up decided what is collected then. A
            // join that took back what stood written off of it since brought
            // the payment method in use with the returning customer, which
            // counts as entered then however long ago it was confirmed.
            const opened = await this.openedAt(invoice, new Date());
            if (
                method.confirmedAt <= opened &&
                !(await this.recording().payments.takenBackByAJoinAfter(invoice.id, opened))
            ) {
                return;
            }
            await this.planWith(invoice, 0, method, today, 'payment-method-entered', run);
            return;
        }
        if (method.id !== invoice.payment.paymentMethodId) {
            await this.planWith(invoice, 0, method, today, 'payment-method-replaced', run);
            return;
        }
        if (this.announcedTooLate(invoice, document)) {
            await this.planWith(invoice, 0, method, today, 'announced-too-late', run);
            return;
        }
        // Stamped with the moment it is taken on, not the start of the run,
        // for the reason the mail's claim is.
        const attempt = await this.startUnlessPaidOnAPage(invoice.id, (tx) =>
            this.collections.startAttempt(
                {
                    invoiceId: invoice.id,
                    gatewayAccount: method.gatewayAccount,
                    paymentMethodId: method.id,
                    paymentMethodType: method.type,
                    customerRef: method.customerRef,
                    paymentMethodRef: method.paymentMethodRef,
                    invoiceNumber: invoice.number,
                    currency: invoice.currency,
                    at: new Date(),
                },
                tx,
            ),
        );
        // Another instance started it first, or one of its attempts is open.
        if (!attempt) return;
        await this.send(this.accountOf(method.gatewayAccount), sentCollectionOf(attempt), run);
    }

    /**
     * Whether a direct debit cannot be collected on the day its invoice
     * announced: the invoice reached the subscriber less than the lead time
     * before that day, as `config/saas.yaml` names it now.
     */
    private announcedTooLate(
        invoice: SubscriptionInvoiceRecord,
        document: SubscriptionInvoiceDocumentRecord,
    ): boolean {
        if (invoice.collectionDate === null || !document.deliveredAt) return false;
        const deliveredOn = dayInZone(document.deliveredAt, this.timeZone());
        return addDaysToDay(deliveredOn, this.leadDays()) > invoice.collectionDate;
    }

    /** Decides what follows a failed or a reversed attempt, once. */
    private async followUp(
        id: string,
        today: CalendarDay,
        run: InvoiceCollectionRun,
    ): Promise<void> {
        const attempt = await this.collections.findById(id);
        if (attempt?.status === 'REVERSED') {
            await this.followUpReversal(attempt, today, run);
            return;
        }
        await this.followUpFailure(id, today, run);
    }

    /**
     * Decides what follows a reversal that opened the attempt's invoice again,
     * once: records what the subscriber is told — the invoice open again; that
     * it is collected with the payment method now in use where another
     * replaced the reversed one and that reaches the account by the due date,
     * that the subscriber pays it with that one now where it does not, or
     * otherwise that the payment method has to be replaced; and from when the
     * tenant is read-only until it is paid — and marks the attempt. What it
     * says is collected is planned on the same transaction, so the notice and
     * the plan are one decision on one day; otherwise the invoice is planned
     * again only once the subscriber enters another payment method. Where the
     * invoice owes nothing by now — the gateway gave the reversal back, or the
     * subscriber paid —, nobody is told.
     *
     * The invoice open again is the one that stands in the chain of the
     * attempt's: the replacement, where the invoice it collected was cancelled
     * since and the reversal opened the replacement by the payment's share
     * (`SC-PRIC-129`).
     */
    private async followUpReversal(
        reversed: InvoiceCollectionRecord,
        today: CalendarDay,
        run: InvoiceCollectionRun,
    ): Promise<void> {
        if (reversed.followedUpAt !== null) return;
        // From the hold to the mark in the chain's turn: what every invoice of
        // it is collected with decides whether, and how, the subscriber is
        // told, and nothing changes that before the notice is recorded.
        const planned = await this.recording().transactions.run((tx) =>
            this.followUpReversalIn(reversed, today, tx),
        );
        // Audited once the plan is written for good.
        if (planned) {
            await this.auditPlanned(
                planned.invoice,
                planned.attempt,
                'payment-method-replaced',
                run,
            );
        }
    }

    private async followUpReversalIn(
        reversed: InvoiceCollectionRecord,
        today: CalendarDay,
        tx: TransactionContext,
    ): Promise<{ invoice: SubscriptionInvoiceRecord; attempt: InvoiceCollectionRecord } | null> {
        const chain = await this.invoices.holdChain(reversed.invoiceId, tx);
        if (!chain) throw new Error(`Invoice ${reversed.invoiceId} does not exist.`);
        const standing = standingInvoiceOf(chain);
        const owed = standing ? await this.recording().payments.owed(standing.id, tx) : 0;
        if (!standing || owed <= 0) {
            await this.collections.markFollowedUp(reversed.id, new Date(), tx);
            return null;
        }
        const attempts = await this.collections.listByInvoice(reversed.invoiceId, tx);
        const ofChain: InvoiceCollectionRecord[] = [];
        for (const invoice of chain.invoices) {
            ofChain.push(...(await this.collections.listByInvoice(invoice.id, tx)));
        }
        // Attempts reversed together — the one whose payment was taken back,
        // and one that succeeded beside it — tell the subscriber once, from the
        // latest of them.
        const reversedAt = reversed.resolvedAt?.getTime() ?? 0;
        const toldByALater = attempts.some(
            (each) =>
                each.status === 'REVERSED' &&
                each.attempt > reversed.attempt &&
                (each.followedUpAt === null || each.followedUpAt.getTime() >= reversedAt),
        );
        if (toldByALater) {
            await this.collections.markFollowedUp(reversed.id, new Date(), tx);
            return null;
        }
        // Another attempt of the chain on its way may still pay the invoice
        // that stands: the subscriber is told once it settled, so the notice
        // says what follows.
        if (ofChain.some((each) => UNSETTLED_COLLECTION_STATUSES.includes(each.status))) {
            return null;
        }
        // So may somebody who pays on a page opened for it.
        if (await this.pages?.isLiveBeside(idsOf(chain.invoices), tx)) return null;
        const invoice = standing;
        const method = await this.paymentMethods!.findActive(invoice.subscriberId, tx);
        const usable = method !== null && canPayWith(method, ofChain);
        // Collected with the payment method in use where neither the last
        // attempt nor a reversal was made with it, and only where that reaches
        // the account by the due date — planned here, so what the notice says
        // is what was planned.
        const planned =
            usable &&
            method.id !== ofChain.at(-1)?.paymentMethodId &&
            !(await this.leftToTheSubscriber(invoice, chain.invoices, method, tx)) &&
            this.reachesByTheDueDate(method, invoice, today)
                ? await this.collections.plan(
                      planRequestOf(
                          invoice,
                          lastAttemptNumberOf(ofChain, invoice.id),
                          method,
                          today,
                      ),
                      tx,
                  )
                : null;
        const collectedOfItsOwn = planned !== null;
        const notice: CollectionReversedNotice = {
            kind: 'collection-reversed',
            ...aboutInvoice(invoice),
            paymentMethodType: reversed.paymentMethodType,
            owed,
            next: collectedOfItsOwn
                ? { action: 'collected-with-payment-method-in-use' }
                : usable
                  ? { action: 'pay-now' }
                  : { action: 'replace-payment-method' },
            readOnlyFrom: collectedOfItsOwn ? null : this.readOnlyFrom(invoice, today),
        };
        await this.recordReversedNotice(notice, reversed.attemptKey, new Date(), tx);
        await this.collections.markFollowedUp(reversed.id, new Date(), tx);
        return planned ? { invoice, attempt: planned } : null;
    }

    /**
     * Decides, on the transaction of the reversal and in the chain's turn it
     * holds, what follows a payment made on a page and taken back: records what
     * the subscriber is told, once per page, for a run to send. Nothing of the
     * invoice is collected of its own (`leftToTheSubscriber`), so the notice
     * asks for a payment now, or for a payment method that can make one. A
     * subscriber without a live tenant is told nothing: there is no billing
     * area to pay in, and the operator sends them a link. Nor is anybody where
     * nothing of the invoice that stands in the chain is still pursued.
     */
    private async followPagePaymentTakenBack(
        { invoiceId, attemptKey, paymentId, at }: PagePaymentTakenBack,
        { tx, afterCommit }: Pick<PaymentEventContext, 'tx' | 'afterCommit'>,
    ): Promise<void> {
        const { payments } = this.recording();
        const chain = await this.invoices.holdChain(invoiceId, tx);
        if (!chain) throw new Error(`Invoice ${invoiceId} does not exist.`);
        const invoice = standingInvoiceOf(chain);
        const owed = invoice ? await payments.owed(invoice.id, tx) : 0;
        if (!invoice || owed <= 0) return;
        const attempts: InvoiceCollectionRecord[] = [];
        for (const each of chain.invoices) {
            attempts.push(...(await this.collections.listByInvoice(each.id, tx)));
        }
        if (!(await payments.wasTakenBackBefore(paymentId, idsOf(chain.invoices), at, tx))) {
            const withdrawn = await this.closeWhatThePageSettled(attempts, at, tx);
            for (const attempt of withdrawn) {
                afterCommit(() => this.auditWithdrawn(attempt, 'paid'));
            }
        }
        const subscriber = await this.subscribers!.requireById(invoice.subscriberId, tx);
        if (subscriber.tenantId === null) return;
        const page = await this.pages!.byKey(attemptKey, tx);
        const method = await this.paymentMethods!.findActive(invoice.subscriberId, tx);
        const notice: CollectionReversedNotice = {
            kind: 'collection-reversed',
            ...aboutInvoice(invoice),
            paymentMethodType: page?.paymentMethodType ?? null,
            owed,
            next: {
                action:
                    method !== null && canPayWith(method, attempts)
                        ? 'pay-now'
                        : 'replace-payment-method',
            },
            readOnlyFrom: this.readOnlyFrom(invoice, dayInZone(at, this.timeZone())),
        };
        await this.recordReversedNotice(notice, attemptKey, at, tx);
    }

    /**
     * Closes, of the invoice's `attempts`, those the payment on the page had
     * settled and no run came to since: a planned one is withdrawn, and a
     * failure or a reversal needs no following up of its own, since the
     * page's reversal tells what is open. Left standing, they would collect of
     * their own, or tell the subscriber a second time. Returns those withdrawn.
     */
    private async closeWhatThePageSettled(
        attempts: readonly InvoiceCollectionRecord[],
        at: Date,
        tx: TransactionContext,
    ): Promise<InvoiceCollectionRecord[]> {
        const withdrawn: InvoiceCollectionRecord[] = [];
        for (const attempt of attempts) {
            if (attempt.status === 'SCHEDULED') {
                if (await this.collections.withdraw(attempt.id, at, tx)) withdrawn.push(attempt);
            } else if (attempt.status === 'FAILED' || attempt.status === 'REVERSED') {
                await this.collections.markFollowedUp(attempt.id, at, tx);
            }
        }
        return withdrawn;
    }

    /** Records the notice of a payment taken back, by the `key` of the attempt or the page it was made by. */
    private async recordReversedNotice(
        notice: CollectionReversedNotice,
        key: string,
        at: Date,
        tx: TransactionContext,
    ): Promise<void> {
        const { tenantId, subscriptionId, kind } = notice;
        await this.notices!.record(
            [{ tenantId, subscriptionId, kind, subject: key, content: notice }],
            at,
            tx,
        );
    }

    /**
     * Decides what follows a failure, once: plans the next attempt where one
     * is made, then records what the subscriber is told from the attempt that
     * follows — the one planned now, or the one a run that stopped before it
     * recorded the notice planned — and marks the failure last. So the notice
     * always says what was planned, and a run that stops anywhere leaves the
     * failure to be followed up again with the same outcome.
     */
    private async followUpFailure(
        id: string,
        today: CalendarDay,
        run: InvoiceCollectionRun,
    ): Promise<void> {
        const failed = await this.collections.findById(id);
        if (failed?.status !== 'FAILED' || failed.followedUpAt !== null) return;
        // A payment came for the invoice — a late one beside this attempt —, or
        // it was cancelled since and owes nothing: nothing follows, and there
        // is no failure left to tell; a replacement is collected with an
        // announcement of its own. Nor where a payment of the invoice was
        // reversed on this payment method: the reversal's notice tells the
        // subscriber what follows, once.
        if (
            !(await this.recording().payments.owes(failed.invoiceId)) ||
            reversedOn(await this.collections.listByInvoice(failed.invoiceId)).has(
                failed.paymentMethodId,
            )
        ) {
            await this.collections.markFollowedUp(failed.id, new Date());
            return;
        }
        const invoice = await this.invoiceOf(failed.invoiceId);
        // Somebody may still pay it on a page: what follows is decided, and
        // told, once the page is over.
        if (await this.isPayableOnAPage(invoice)) return;
        const next = await this.attemptAfter(invoice, failed, today, run);
        // Not settled yet: followed up again once the replacement is planned.
        if (next === undefined) return;
        const notice: CollectionFailedNotice = {
            kind: 'collection-failed',
            ...aboutInvoice(invoice),
            paymentMethodType: failed.paymentMethodType,
            reason: failureOf(failed).reason,
            next: toldNext(next, await this.canPayNow(invoice)),
            readOnlyFrom:
                next !== null && this.collects(next, invoice, today)
                    ? null
                    : this.readOnlyFrom(invoice, today),
        };
        await this.notices!.record(
            [
                {
                    tenantId: invoice.tenantId,
                    subscriptionId: invoice.subscriptionId,
                    kind: 'collection-failed',
                    subject: failed.attemptKey,
                    content: notice,
                },
            ],
            new Date(),
        );
        await this.collections.markFollowedUp(failed.id, new Date());
    }

    /**
     * The attempt that follows `failed`: the first one after it that still
     * stands — planned by an earlier run, or now with the payment method in
     * use — or `null` where none is made until the payment method is replaced.
     * `undefined` where that is not settled yet: the attempt after it was
     * planned with a payment method no longer in use, or withdrawn for that,
     * and the one in use is planned in its place by a run to come.
     */
    private async attemptAfter(
        invoice: SubscriptionInvoiceRecord,
        failed: InvoiceCollectionRecord,
        today: CalendarDay,
        run: InvoiceCollectionRun,
    ): Promise<InvoiceCollectionRecord | null | undefined> {
        const later = (attempts: readonly InvoiceCollectionRecord[]) =>
            attempts.filter((each) => each.attempt > failed.attempt);
        const attempts = await this.collections.listByInvoice(invoice.id);
        const active = await this.paymentMethods!.findActive(invoice.subscriberId);
        const method = active && !reversedOn(attempts).has(active.id) ? active : null;
        const after = later(attempts);
        const standing = after.find((each) => each.status !== 'WITHDRAWN');
        if (
            standing &&
            (standing.status !== 'SCHEDULED' || standing.paymentMethodId === method?.id)
        ) {
            return standing;
        }
        if (standing || after.length > 0) return method ? undefined : null;
        const decided =
            method &&
            this.nextAfter(failed, attempts, method, failureOf(failed).failedAt, today, invoice);
        if (!method || !decided) return null;
        const planned = await this.planWith(
            invoice,
            failed.attempt,
            method,
            decided.collectOn,
            decided.because,
            run,
        );
        // Where another run planned first, the next run follows its plan up.
        return planned ?? undefined;
    }

    /**
     * Plans an invoice with the payment method that replaced the one its last
     * attempt was made with: after a plan was withdrawn for it, and after a
     * failure or a reversal that was followed up — where the subscriber
     * entered it since, which starts the payment again, or where it reaches
     * the account by the due date (`SC-PRIC-101`). A join that took back what
     * stood written off of the invoice after that follow-up counts as the
     * payment method entered then: the returning customer brought it, though
     * it may have been confirmed before (`SC-PRIC-125`). The payment method in
     * use is read again, since it may have changed since the invoice was
     * listed.
     */
    private async planAgain(
        invoiceId: string,
        today: CalendarDay,
        run: InvoiceCollectionRun,
    ): Promise<void> {
        const attempts = await this.collections.listByInvoice(invoiceId);
        const last = attempts.at(-1);
        const ended =
            last?.status === 'WITHDRAWN' ||
            ((last?.status === 'FAILED' || last?.status === 'REVERSED') &&
                last.followedUpAt !== null);
        const untold = attempts.some(
            (each) => each.status === 'REVERSED' && each.followedUpAt === null,
        );
        if (!last || !ended || untold) return;
        const invoice = await this.invoiceOf(invoiceId);
        const method = await this.paymentMethods!.findActive(invoice.subscriberId);
        if (!method || method.id === last.paymentMethodId || reversedOn(attempts).has(method.id)) {
            return;
        }
        if (await this.isPayableOnAPage(invoice)) return;
        if (await this.leftToTheSubscriber(invoice, await this.chainOf(invoice), method)) return;
        if (
            !enteredAfter(method, last) &&
            !(await this.joinedBackAfter(invoice, last)) &&
            !this.reachesByTheDueDate(method, invoice, today)
        ) {
            return;
        }
        await this.planWith(invoice, last.attempt, method, today, 'payment-method-replaced', run);
    }

    /** Whether a join took back what stood written off of `invoice` after `last` was followed up. */
    private async joinedBackAfter(
        invoice: SubscriptionInvoiceRecord,
        last: InvoiceCollectionRecord,
    ): Promise<boolean> {
        if (last.followedUpAt === null) return false;
        return this.recording().payments.takenBackByAJoinAfter(invoice.id, last.followedUpAt);
    }

    /** Whether `method`, planned from today, reaches the account on or before the invoice's due date. */
    private reachesByTheDueDate(
        method: SubscriberPaymentMethodRecord,
        invoice: SubscriptionInvoiceRecord,
        today: CalendarDay,
    ): boolean {
        return isStartedByThePlatform(
            plannedCollectionReaches(method.type, today, today, this.leadDays()),
            invoice.dueDate,
        );
    }

    /** Whether the attempt `next` reaches the account on or before the invoice's due date. */
    private collects(
        next: InvoiceCollectionRecord,
        invoice: SubscriptionInvoiceRecord,
        today: CalendarDay,
    ): boolean {
        const collectOn = next.collectOn ?? today;
        const reaches =
            next.announcedAt === null
                ? plannedCollectionReaches(
                      next.paymentMethodType,
                      collectOn,
                      today,
                      this.leadDays(),
                  )
                : collectOn;
        return isStartedByThePlatform(reaches, invoice.dueDate);
    }

    /**
     * When `invoice` was last opened: when the last reversal in its chain was
     * followed up, now where one is recorded and not followed up yet — what
     * follows it is still to be decided —, or else when it was issued.
     */
    private async openedAt(invoice: SubscriptionInvoiceRecord, now: Date): Promise<Date> {
        const chain = await this.chainOf(invoice);
        let opened = invoice.issuedAt;
        for (const each of chain) {
            for (const attempt of await this.collections.listByInvoice(each.id)) {
                if (attempt.status !== 'REVERSED') continue;
                const at = attempt.followedUpAt ?? now;
                if (at > opened) opened = at;
            }
        }
        return opened;
    }

    /** Every invoice of the chain of `invoice`, itself among them, outside its turn. */
    private async chainOf(
        invoice: SubscriptionInvoiceRecord,
    ): Promise<SubscriptionInvoiceRecord[]> {
        return (await this.invoices.listBySubscriber(invoice.subscriberId)).filter(
            (each) => each.chainId === invoice.chainId,
        );
    }

    /** Whether the subscriber can pay `invoice` now with the payment method in use (`SC-PRIC-128`). */
    private async canPayNow(invoice: SubscriptionInvoiceRecord): Promise<boolean> {
        const method = await this.paymentMethods!.findActive(invoice.subscriberId);
        return (
            method !== null && canPayWith(method, await this.collections.listByInvoice(invoice.id))
        );
    }

    /**
     * The day `invoice` holds its tenant back from until it is paid, as a
     * notice says it; `null` where unpaid invoices hold no tenant back.
     */
    private readOnlyFrom(
        invoice: SubscriptionInvoiceRecord,
        today: CalendarDay,
    ): CalendarDay | null {
        return this.overdue?.holdsTenantsBack() ? readOnlyFromFor(invoice.dueDate, today) : null;
    }

    /**
     * The attempt that follows a failure where the subscriber has `method` in
     * use: one with it where it replaced the payment method that failed, the
     * same one once more seven days after where the reason can pass — each
     * only where it reaches the account by the invoice's due date
     * (`SC-PRIC-101`) — and otherwise none: the subscriber starts the payment
     * again.
     */
    private nextAfter(
        failed: InvoiceCollectionRecord,
        attempts: readonly InvoiceCollectionRecord[],
        method: SubscriberPaymentMethodRecord,
        failedAt: Date,
        today: CalendarDay,
        invoice: SubscriptionInvoiceRecord,
    ): { collectOn: CalendarDay; because: PlannedBecause } | null {
        const decided = this.attemptDecidedAfter(failed, attempts, method, failedAt, today);
        if (!decided) return null;
        const reaches = plannedCollectionReaches(
            method.type,
            decided.collectOn,
            today,
            this.leadDays(),
        );
        return isStartedByThePlatform(reaches, invoice.dueDate) ? decided : null;
    }

    /** The attempt a failure asks for, before the due date has its say. */
    private attemptDecidedAfter(
        failed: InvoiceCollectionRecord,
        attempts: readonly InvoiceCollectionRecord[],
        method: SubscriberPaymentMethodRecord,
        failedAt: Date,
        today: CalendarDay,
    ): { collectOn: CalendarDay; because: PlannedBecause } | null {
        if (method.id !== failed.paymentMethodId) {
            return { collectOn: today, because: 'payment-method-replaced' };
        }
        if (!isChargedAgain(failed, attempts)) return null;
        return {
            collectOn: chargedAgainOn(dayInZone(failedAt, this.timeZone())),
            because: 'retry',
        };
    }

    /**
     * Plans the invoice's next attempt with `method`, from `collectOn`, as the
     * one after attempt `after` — the last this run read, so a decision made
     * from attempts another run has added to since plans nothing — and
     * returns it, or `null` where nothing was planned.
     */
    private async planWith(
        invoice: SubscriptionInvoiceRecord,
        after: number,
        method: SubscriberPaymentMethodRecord,
        collectOn: CalendarDay,
        because: PlannedBecause,
        run: CollectionPass,
    ): Promise<InvoiceCollectionRecord | null> {
        const planned = await this.collections.plan(
            planRequestOf(invoice, after, method, collectOn),
        );
        // Another instance planned it first, or one of its attempts is open.
        if (!planned) return null;
        await this.auditPlanned(invoice, planned, because, run);
        return planned;
    }

    /** Counts and audits an attempt planned for `invoice`, `because` it is. */
    private async auditPlanned(
        invoice: SubscriptionInvoiceRecord,
        planned: InvoiceCollectionRecord,
        because: PlannedBecause,
        run: CollectionPass,
    ): Promise<void> {
        run.planned += 1;
        await this.writeAudit(
            invoice.id,
            {
                action: 'SUBSCRIPTION_INVOICE_COLLECTION_PLANNED',
                changes: {
                    number: invoice.number,
                    attempt: planned.attempt,
                    paymentMethodType: planned.paymentMethodType,
                    collectOn: plannedDayOf(planned),
                    because,
                },
            },
            run.actingIn,
        );
    }

    /**
     * Takes up a planned attempt: withdraws it where its payment method is no
     * longer in use, announces a direct debit not announced yet, and sends it
     * on its day — or by the first run after it, where the invoice could be
     * paid on a page until then.
     */
    private async takeUp(id: string, today: CalendarDay, run: CollectionPass): Promise<void> {
        const attempt = await this.collections.findById(id);
        if (attempt?.status !== 'SCHEDULED') return;
        const invoice = await this.invoiceOf(attempt.invoiceId);
        const method = await this.paymentMethods!.findActive(invoice.subscriberId);
        const paid = !(await this.recording().payments.owes(invoice.id));
        if (paid || method?.id !== attempt.paymentMethodId) {
            if (!(await this.collections.withdraw(id, new Date()))) return;
            await this.auditWithdrawn(
                attempt,
                paid ? 'paid' : 'payment-method-replaced',
                run.actingIn,
            );
            return;
        }
        if (await this.isPayableOnAPage(invoice)) return;
        if (attempt.paymentMethodType === 'sepa_debit' && attempt.announcedAt === null) {
            await this.announce(attempt, invoice, method, today, run);
            return;
        }
        if (plannedDayOf(attempt) > today) return;
        const submitted = await this.startUnlessPaidOnAPage(invoice.id, (tx) =>
            this.collections.submitPlanned(id, new Date(), tx),
        );
        // Another run took it up first.
        if (!submitted) return;
        await this.send(this.accountOf(submitted.gatewayAccount), submitted, run);
    }

    /**
     * Announces a planned direct debit to the subscriber, for the day the lead
     * time after this one, and not before the day it was planned for; that day
     * is recorded once the announcement went out (`SC-PRIC-028`). One that went
     * out without being recorded — a run that stopped in between — is recorded
     * from what was sent.
     */
    private async announce(
        attempt: InvoiceCollectionRecord,
        invoice: SubscriptionInvoiceRecord,
        method: SubscriberPaymentMethodRecord,
        today: CalendarDay,
        run: CollectionPass,
    ): Promise<void> {
        if (!method.mandateReference) {
            await this.recordWaiting(
                invoice,
                {
                    code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_MANDATE_MISSING,
                    params: { paymentMethodId: method.id },
                },
                run,
            );
            return;
        }
        // The failures and reversals first, then what was told: each is
        // recorded before the plan this announces, so every one is read, and a
        // notice recorded between the two reads is among what was told.
        const attempts = await this.collections.listByInvoice(invoice.id);
        const told = await this.notices!.listForSubscription(invoice.subscriptionId);
        const untold =
            untoldFailure(attempts, told)?.attemptKey ??
            (await this.untoldPagePayment(invoice, told));
        if (untold) {
            await this.recordWaiting(
                invoice,
                {
                    code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD,
                    params: { attemptKey: untold },
                },
                run,
            );
            return;
        }
        const notice: CollectionAnnouncedNotice = {
            kind: 'collection-announced',
            ...aboutInvoice(invoice),
            collectOn: announcedCollectionDay(plannedDayOf(attempt), today, this.leadDays()),
            mandateReference: method.mandateReference,
            last4: method.last4,
        };
        const outcome = await this.sender!.tell(
            notice,
            attempt.attemptKey,
            NOTICE_DELIVERY_TIMEOUT_MS,
        );
        if (outcome === 'told') {
            await this.recordAnnounced(attempt, invoice, notice.collectOn, new Date(), run);
            return;
        }
        if (outcome !== null) return;
        const sent = told.find(
            (record) =>
                record.kind === 'collection-announced' &&
                record.subject === attempt.attemptKey &&
                record.deliveredAt !== null,
        );
        if (!sent?.deliveredAt) return;
        const collectOn = toCollectionAnnouncedNotice(sent.content, sent.id).collectOn;
        await this.recordAnnounced(attempt, invoice, collectOn, sent.deliveredAt, run);
    }

    /**
     * The key of the page whose payment was taken back from an invoice of the
     * chain, where the subscriber is still to be told of it; `null` where there
     * is none. As with a reversed attempt, no direct debit is announced before.
     */
    private async untoldPagePayment(
        invoice: SubscriptionInvoiceRecord,
        told: readonly SubscriptionNoticeRecord[],
    ): Promise<string | null> {
        const untold = told.filter(
            (record) =>
                record.kind === 'collection-reversed' &&
                record.deliveredAt === null &&
                isInvoicePaymentPageKey(record.subject),
        );
        if (untold.length === 0) return null;
        const chain = idsOf(await this.chainOf(invoice));
        const ofChain = untold.find((record) =>
            chain.includes(toCollectionReversedNotice(record.content, record.id).invoiceId),
        );
        return ofChain?.subject ?? null;
    }

    private async recordAnnounced(
        attempt: InvoiceCollectionRecord,
        invoice: SubscriptionInvoiceRecord,
        collectOn: CalendarDay,
        at: Date,
        run: CollectionPass,
    ): Promise<void> {
        if (!(await this.collections.announce(attempt.id, collectOn, at))) return;
        run.announced += 1;
        await this.writeAudit(
            invoice.id,
            {
                action: 'SUBSCRIPTION_INVOICE_COLLECTION_ANNOUNCED',
                changes: { number: invoice.number, attempt: attempt.attempt, collectOn },
            },
            run.actingIn,
        );
    }

    /**
     * Sends the failures and reversals not told yet: recorded, and not sent,
     * or sent and not answered. One that cannot be read or sent is said in the
     * log and left for the next run, and the others go on.
     */
    private async tellUntold(run: InvoiceCollectionRun): Promise<void> {
        const staleBefore = new Date(Date.now() - NOTICE_CLAIM_LEASE_MS);
        for (const { kind, read, about } of TOLD_BY_THE_RUN) {
            const untold = await this.notices!.listUndelivered(kind, staleBefore);
            for (const record of untold) {
                try {
                    const notice = read(record.content, record.id);
                    const outcome = await this.sender!.tell(
                        notice,
                        record.subject,
                        NOTICE_DELIVERY_TIMEOUT_MS,
                    );
                    if (outcome === 'told' && !this.reachedNobody.has(notice)) run.told += 1;
                } catch (error) {
                    this.logger.error(
                        `The notice ${record.id} of ${about} could not be sent; the next run ` +
                            'tries again.',
                        error instanceof Error ? error.stack : String(error),
                    );
                }
            }
        }
    }

    /**
     * Hands a notice to the mail port: about a replacement, for the address
     * given with the cancellation that issued it, where one was, as the
     * replacement itself was sent there; otherwise for the subscriber's invoice
     * email (`SC-PRIC-094`). That is the subscriber the invoice belongs to
     * today: joined into another since the notice was recorded (`SC-ADM-027`),
     * the one the notice names keeps neither a tenant nor an address.
     *
     * Without either, a tenant can still enter an address, so the notice fails
     * and waits for it. With no tenant left that does not happen by itself, and
     * a failure or a reversal is answered as told to nobody: recorded, and not
     * tried again, also where the operator enters an address later — they
     * follow the open invoice up and tell the subscriber themselves. An
     * announcement never is: once it counts as sent, the debit it names is
     * collected (`recordAnnounced`).
     */
    private async mailNotice(notice: InvoiceCollectionNotice): Promise<SubscriptionNoticeDelivery> {
        const invoice = await this.invoices.findById(notice.invoiceId);
        const subscriber = await this.subscribers!.getById(
            invoice?.subscriberId ?? notice.subscriberId,
        );
        const to =
            (invoice ? await addressGivenFor(this.invoices, invoice) : null) ??
            subscriber.invoiceEmail;
        if (!to && subscriber.tenantId === null && notice.kind !== 'collection-announced') {
            this.reachedNobody.add(notice);
            return { recipients: [], channel: 'email' };
        }
        if (!to) {
            throw new Error(
                `Subscriber ${subscriber.id} has no invoice email to tell of ` +
                    `${notice.kind} for invoice ${notice.invoiceNumber}.`,
            );
        }
        await this.mail!.tell({ notice, to });
        return { recipients: [to], channel: 'email' };
    }

    /**
     * Takes on an attempt that is not settled — where no other run took it on
     * since the lease or the last question — and finds out what became of it:
     * from the gateway, and where the gateway holds nothing under its key, by
     * sending the same request again.
     */
    private async settleOne(id: string, run: InvoiceCollectionRun): Promise<void> {
        const found = await this.collections.findById(id);
        if (!found) return;
        const attempt = sentCollectionOf(found);
        // Judged from the moment the hold is stamped with, so that a hold
        // lasts the lease on one clock.
        const at = new Date();
        const before = unsettledBefore(at);
        const heldBefore =
            attempt.status === 'SUBMITTED' ? before.submittedBefore : before.pendingBefore;
        if (!(await this.collections.hold(id, heldBefore, at))) return;
        const account = this.accountOf(attempt.gatewayAccount);
        let answer: CollectionOutcome | null;
        try {
            answer = await withTimeout(
                () =>
                    account.gateway.findCollection({
                        attemptKey: attempt.attemptKey,
                        customerRef: attempt.customerRef,
                        paymentRef: attempt.paymentRef,
                        submittedAt: attempt.submittedAt,
                    }),
                this.timeoutMs,
            );
        } catch (error) {
            this.unanswered(attempt, 'did not say what became of it', error);
            run.unanswered += 1;
            return;
        }
        if (answer) {
            await this.record(attempt, answer, run);
            return;
        }
        if (attempt.status !== 'SUBMITTED') {
            this.logger.error(
                `Collection attempt ${attempt.attemptKey} is on its way, and the gateway of ` +
                    `'${attempt.gatewayAccount}' holds nothing under its key; it is asked again.`,
            );
            run.unanswered += 1;
            return;
        }
        // The request never reached the gateway. Where a payment came for the
        // invoice meanwhile — a late one for an earlier attempt —, nothing is
        // sent again, and nothing where a report settled the attempt in the
        // meantime; otherwise the same request, under the same key, cannot
        // charge twice. A report that arrives after the decision names a
        // request the gateway holds, and a repeat under its key creates
        // nothing new (`PaymentGateway.collect`). Nor is it sent where a
        // payment of the invoice was reversed on its payment method since:
        // that would collect with it again.
        const decided = await this.collections.abandonPaid(attempt.id, new Date());
        if (decided === 'settled') return;
        if (
            decided === 'resend' &&
            reversedOn(await this.collections.listByInvoice(attempt.invoiceId)).has(
                attempt.paymentMethodId,
            )
        ) {
            await this.collections.recordOutcome(
                attempt.id,
                COLLECTION_NOT_SENT_REVERSED,
                new Date(),
            );
            return;
        }
        if (decided === 'abandoned') {
            this.logger.log(
                `Collection attempt ${attempt.attemptKey} is not sent again: invoice ` +
                    `${attempt.invoiceNumber} was paid meanwhile.`,
            );
            await this.writeAudit(attempt.invoiceId, {
                action: 'SUBSCRIPTION_INVOICE_COLLECTION_ABANDONED',
                changes: { number: attempt.invoiceNumber, attempt: attempt.attempt },
            });
            return;
        }
        await this.send(account, attempt, run);
    }

    /** Sends the attempt's request and records the answer; no answer leaves it to a later run. */
    private async send(
        account: PaymentGatewayAccount,
        attempt: SubmittedInvoiceCollection,
        run: InvoiceCollectionRun,
    ): Promise<void> {
        let outcome: CollectionOutcome;
        try {
            outcome = await withTimeout(
                () => account.gateway.collect(requestOf(attempt)),
                this.timeoutMs,
            );
        } catch (error) {
            this.unanswered(attempt, 'did not answer the request', error);
            run.unanswered += 1;
            return;
        }
        await this.record(attempt, outcome, run);
    }

    /**
     * Records what became of an attempt, with the payment a success brought,
     * on one transaction. Where another run or the gateway's callback settled
     * it first, nothing is counted here; what this run recorded is logged and
     * audited once, since only one report records it. What follows a failure
     * is decided by the next run that follows the invoice up.
     */
    private async record(
        attempt: InvoiceCollectionRecord,
        outcome: CollectionOutcome,
        run: InvoiceCollectionRun,
    ): Promise<void> {
        const { payments, transactions } = this.recording();
        const recorded = await transactions.run((tx) =>
            payments.recordOutcome(attempt, outcome, tx),
        );
        await payments.reportOutcome(attempt, outcome, recorded);
        if (!recorded.settled) return;
        if (outcome.status === 'succeeded') run.collected += 1;
        else if (outcome.status === 'pending') run.pending += 1;
        else run.failed += 1;
    }

    /** What records an outcome, which the start made sure of. */
    private recording(): { payments: InvoicePaymentService; transactions: TransactionRunner } {
        const { payments, transactions } = this;
        if (!payments || !transactions) {
            throw new Error('Collecting invoices started without what records its outcomes.');
        }
        return { payments, transactions };
    }

    /** Logs a request whose answer is unknown; a run after the lease asks the gateway about it. */
    private unanswered(attempt: InvoiceCollectionRecord, what: string, error: unknown): void {
        this.logger.error(
            `The gateway of '${attempt.gatewayAccount}' ${what} for collection attempt ` +
                `${attempt.attemptKey}; a run after ${INVOICE_COLLECTION_LEASE_MS / 60_000} minutes ` +
                'asks it what became of it before anything is sent again.',
            error instanceof Error ? error.stack : String(error),
        );
    }

    private async recordWaiting(
        invoice: SubscriptionInvoiceRecord,
        waiting: Waiting,
        run: CollectionPass,
    ): Promise<void> {
        run.waiting += 1;
        this.logger.warn(
            `Invoice ${invoice.number} is not collected yet: ${waiting.code} ` +
                `${JSON.stringify(waiting.params)}.`,
        );
        // Once per invoice, reason and what the reason names: a debit held
        // behind a second failure is a wait of its own.
        await this.audited.record(
            `${invoice.id}|${waiting.code}|${JSON.stringify(waiting.params)}`,
            () =>
                this.writeAudit(
                    invoice.id,
                    {
                        action: 'SUBSCRIPTION_INVOICE_COLLECTION_WAITING',
                        changes: { number: invoice.number, ...waiting },
                    },
                    run.actingIn,
                ),
        );
    }

    /**
     * Writes an audit entry about an invoice, naming `actingIn` where a user
     * of that tenant started what it records; `true` where it was written or
     * there is no audit log. A write that fails is said loudly and leaves the
     * collection as it stands.
     */
    private async writeAudit(
        invoiceId: string,
        entry: CollectionAudit,
        actingIn?: string,
    ): Promise<boolean> {
        try {
            await this.audit?.log({
                actor: platformJobActor(JOB),
                entity: 'SubscriptionInvoice',
                entityId: invoiceId,
                action: entry.action,
                changes: entry.changes,
                tenantId: actingIn,
            });
            return true;
        } catch (error) {
            this.logger.error(
                `Writing the audit entry ${entry.action} for invoice ${invoiceId} failed.`,
                error instanceof Error ? error.stack : String(error),
            );
            return false;
        }
    }

    private async invoiceOf(invoiceId: string): Promise<SubscriptionInvoiceRecord> {
        const invoice = await this.invoices.findById(invoiceId);
        if (!invoice) throw new Error(`Invoice ${invoiceId} has collections and does not exist.`);
        return invoice;
    }

    /** The account an attempt goes to; one the configuration no longer names is not reachable. */
    private accountOf(name: string): PaymentGatewayAccount {
        const account = this.gateways!.account(name);
        if (!account) {
            throw new Error(
                `The payment account '${name}' is not configured, and holds a collection.`,
            );
        }
        return account;
    }

    private leadDays(): number {
        return directDebitLeadDaysOf(this.settings.invoicing ?? {});
    }

    private timeZone(): string {
        // Required with a tax adapter, which invoicing requires.
        return this.settings.timeZone!;
    }

    private async eachPage(
        list: (page: { limit: number; after?: string }) => Promise<string[]>,
        each: (id: string) => Promise<void>,
    ): Promise<void> {
        let after: string | undefined;
        for (;;) {
            const page = await list({ limit: PAGE_SIZE, after });
            for (const id of page) {
                await each(id).catch((error: unknown) => {
                    this.logger.error(
                        `The collection of ${id} could not be handled; the next run tries again.`,
                        error instanceof Error ? error.stack : String(error),
                    );
                });
            }
            if (page.length < PAGE_SIZE) return;
            after = page.at(-1);
        }
    }
}

/**
 * Before when an attempt was last taken on for another run to take it on, seen
 * from `at`: a submitted one after the lease, one on its way after the hour.
 */
function unsettledBefore(at: Date): { submittedBefore: Date; pendingBefore: Date } {
    return {
        submittedBefore: new Date(at.getTime() - INVOICE_COLLECTION_LEASE_MS),
        pendingBefore: new Date(at.getTime() - INVOICE_COLLECTION_ASK_EVERY_MS),
    };
}

/**
 * The payment methods a payment of the invoice was reversed on: none of them
 * collects the invoice again (`SC-PRIC-129`).
 */
function reversedOn(attempts: readonly InvoiceCollectionRecord[]): Set<string> {
    return new Set(
        attempts.filter((each) => each.status === 'REVERSED').map((each) => each.paymentMethodId),
    );
}

function idsOf(invoices: readonly SubscriptionInvoiceRecord[]): string[] {
    return invoices.map((invoice) => invoice.id);
}

/** The request an attempt makes, the same however often it is sent. */
function requestOf(attempt: InvoiceCollectionRecord): CollectInvoiceInput {
    return {
        attemptKey: attempt.attemptKey,
        invoiceId: attempt.invoiceId,
        invoiceNumber: attempt.invoiceNumber,
        amountCents: toCents(attempt.amount),
        currency: attempt.currency,
        customerRef: attempt.customerRef,
        paymentMethodRef: attempt.paymentMethodRef,
        type: attempt.paymentMethodType,
    };
}

/** The notices the run sends once it recorded them, each with its reader. */
const TOLD_BY_THE_RUN = [
    { kind: 'collection-failed', read: toCollectionFailedNotice, about: 'a failed collection' },
    { kind: 'collection-reversed', read: toCollectionReversedNotice, about: 'a reversed payment' },
] as const;

/** Why nobody is told of `notice`, as the log says it. */
function nobodyLeftToTell({ kind, invoiceNumber }: InvoiceCollectionNotice): string {
    return (
        `Nobody is told of ${kind} for invoice ${invoiceNumber}, since its subscriber has no ` +
        'tenant and no invoice email any more'
    );
}

/**
 * The first of the invoice's `attempts` the subscriber is still to be told of:
 * a failure not followed up yet, and a failure or a reversal whose notice is
 * recorded and not delivered. One followed up without a notice — nothing of
 * the invoice was pursued then, as while it stood written off — is told to
 * nobody, and holds nothing: following it up records the notice before it
 * marks the attempt. A failure on a payment method a payment of the invoice
 * was reversed on, and one followed up before a reversal of the invoice, is
 * the reversal's to tell, and holds what the reversal holds. A direct debit
 * announced again waits for it, so the subscriber hears of the failure or the
 * reversal before of the debit that follows it.
 */
function untoldFailure(
    attempts: readonly InvoiceCollectionRecord[],
    told: readonly SubscriptionNoticeRecord[],
): InvoiceCollectionRecord | null {
    const of = (kind: SubscriptionNoticeRecord['kind'], delivered: boolean) =>
        new Set(
            told
                .filter(
                    (record) => record.kind === kind && (!delivered || record.deliveredAt !== null),
                )
                .map((record) => record.subject),
        );
    const failedRecorded = of('collection-failed', false);
    const failedTold = of('collection-failed', true);
    const reversedRecorded = of('collection-reversed', false);
    const reversedTold = of('collection-reversed', true);
    const reversedMethods = reversedOn(attempts);
    const lastReversedAt = Math.max(
        0,
        ...attempts
            .filter((each) => each.status === 'REVERSED')
            .map((each) => each.resolvedAt?.getTime() ?? 0),
    );
    const theReversalsToTell = (failed: InvoiceCollectionRecord) =>
        reversedMethods.has(failed.paymentMethodId) ||
        (failed.followedUpAt !== null && failed.followedUpAt.getTime() <= lastReversedAt);
    return (
        attempts.find(
            (each) =>
                (each.status === 'FAILED' &&
                    (each.followedUpAt === null || failedRecorded.has(each.attemptKey)) &&
                    !failedTold.has(each.attemptKey) &&
                    !theReversalsToTell(each)) ||
                (each.status === 'REVERSED' &&
                    reversedRecorded.has(each.attemptKey) &&
                    !reversedTold.has(each.attemptKey)),
        ) ?? null
    );
}

/** The day a planned attempt is collected from, which its read refuses to be without. */
function plannedDayOf(attempt: InvoiceCollectionRecord): CalendarDay {
    if (attempt.collectOn === null) {
        throw new Error(`The planned collection attempt ${attempt.attemptKey} names no day.`);
    }
    return attempt.collectOn;
}

/** Why a failed attempt failed, and when; a failure is written with both. */
function failureOf(failed: InvoiceCollectionRecord): {
    reason: CollectionFailureReason;
    failedAt: Date;
} {
    if (failed.failureReason === null || failed.resolvedAt === null) {
        throw new Error(
            `The failed collection attempt ${failed.attemptKey} names no reason or day.`,
        );
    }
    return { reason: failed.failureReason, failedAt: failed.resolvedAt };
}

/**
 * What the subscriber is told follows a failure, from the attempt that
 * follows it: a card charged on the day it was planned for, a direct debit
 * announced again, or nothing until the payment method is replaced.
 */
/**
 * What a failure's notice says follows: the attempt after it, or — where none
 * is made — that the subscriber pays now with the payment method in use, or
 * replaces it.
 */
function toldNext(next: InvoiceCollectionRecord | null, canPayNow: boolean): CollectionFailureNext {
    if (next === null) return { action: canPayNow ? 'pay-now' : 'replace-payment-method' };
    if (next.paymentMethodType === 'card') {
        return { action: 'charged-again', on: plannedDayOf(next) };
    }
    return { action: 'announced-again' };
}

function noPaymentMethod(invoice: SubscriptionInvoiceRecord): Waiting {
    return {
        code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD,
        params: { subscriberId: invoice.subscriberId },
    };
}

/**
 * Whether the invoice's direct debit is announced with `method` already: by
 * the invoice itself where nothing was tried yet, or by a planned attempt.
 */
function directDebitAnnouncedWith(
    invoice: SubscriptionInvoiceRecord,
    attempts: readonly InvoiceCollectionRecord[],
    method: SubscriberPaymentMethodRecord,
): boolean {
    if (method.type !== 'sepa_debit') return false;
    if (attempts.length === 0) return invoice.payment?.paymentMethodId === method.id;
    return attempts.some(
        (each) => each.status === 'SCHEDULED' && each.paymentMethodId === method.id,
    );
}

/**
 * Why a collection the subscriber started is planned, as the audit log says
 * it: paying now, or the payment method entered — written as the run writes
 * it, so the reason does not depend on which of the two got there first.
 */
function plannedBecauseOf(
    startedBy: CollectionStartedBy,
    invoice: SubscriptionInvoiceRecord,
): PlannedBecause {
    if (startedBy.by === 'paying-now') return 'started-by-subscriber';
    return invoice.payment ? 'payment-method-replaced' : 'payment-method-entered';
}

/** `today`, or the day the invoice named for its collection where that is later. */
function notBeforeItsDay(invoice: SubscriptionInvoiceRecord, today: CalendarDay): CalendarDay {
    return invoice.collectionDate !== null && invoice.collectionDate > today
        ? invoice.collectionDate
        : today;
}

/** What planning the attempt of `invoice` after attempt `after` with `method`, from `collectOn`, asks the store. */
function planRequestOf(
    invoice: SubscriptionInvoiceRecord,
    after: number,
    method: SubscriberPaymentMethodRecord,
    collectOn: CalendarDay,
): PlannedInvoiceCollection {
    return {
        invoiceId: invoice.id,
        after,
        gatewayAccount: method.gatewayAccount,
        paymentMethodId: method.id,
        paymentMethodType: method.type,
        customerRef: method.customerRef,
        paymentMethodRef: method.paymentMethodRef,
        invoiceNumber: invoice.number,
        currency: invoice.currency,
        collectOn,
    };
}

/** The number of the last of `attempts` made for `invoiceId`, or 0 where none was. */
function lastAttemptNumberOf(
    attempts: readonly InvoiceCollectionRecord[],
    invoiceId: string,
): number {
    return Math.max(
        0,
        ...attempts.filter((each) => each.invoiceId === invoiceId).map((each) => each.attempt),
    );
}

/**
 * Whether `method` can still pay an invoice of `attempts`, as a notice tells
 * the subscriber to try: no payment of it was taken back on it, and none of
 * its attempts with it failed for a reason that cannot pass.
 */
function canPayWith(
    method: SubscriberPaymentMethodRecord,
    attempts: readonly InvoiceCollectionRecord[],
): boolean {
    if (reversedOn(attempts).has(method.id)) return false;
    return !attempts.some(
        (each) =>
            each.status === 'FAILED' &&
            each.paymentMethodId === method.id &&
            each.failureReason !== null &&
            !isRetryableCollectionFailure(each.failureReason),
    );
}

/**
 * Whether the subscriber entered `method` after what followed `last` was
 * decided — starting the payment again (`SC-PRIC-127`) — or `last` is a plan
 * withdrawn for it.
 */
function enteredAfter(
    method: SubscriberPaymentMethodRecord,
    last: InvoiceCollectionRecord,
): boolean {
    if (last.status === 'WITHDRAWN') return true;
    return last.followedUpAt !== null && method.confirmedAt > last.followedUpAt;
}

/** A run that has done nothing yet. */
function emptyRun(): InvoiceCollectionRun {
    return {
        collected: 0,
        pending: 0,
        failed: 0,
        planned: 0,
        announced: 0,
        told: 0,
        waiting: 0,
        unanswered: 0,
    };
}

/** Nothing started yet, with a payment method in use or without one. */
function nothingStarted(paymentMethod: boolean): TenantPaymentStarted {
    return {
        paymentMethod,
        collected: 0,
        pending: 0,
        failed: 0,
        announced: 0,
        onTheirWay: 0,
        payableOnPage: 0,
        refused: 0,
        waiting: 0,
        notSentYet: 0,
    };
}

/** What a run that paid now did, as the subscriber is told it; a lost answer is still to come. */
function countsOf(
    run: InvoiceCollectionRun,
): Pick<TenantPaymentStarted, 'collected' | 'pending' | 'failed' | 'announced' | 'waiting'> {
    return {
        collected: run.collected,
        pending: run.pending + run.unanswered,
        failed: run.failed,
        announced: run.announced,
        waiting: run.waiting,
    };
}
