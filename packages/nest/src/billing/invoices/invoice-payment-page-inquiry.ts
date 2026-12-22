// Finds out what became of the pages invoices are paid on, where no report
// says it. A page nobody paid on is over without a word from every gateway, and
// a payment's report can be lost; while such a page counts as live its invoice
// is collected no other way, so somebody has to ask (`PaymentGateway`
// `findInvoicePaymentPage`): the quarter-hourly run about every page whose time
// is over and every one with a payment on its way, as often as it asks about a
// collection, and whoever needs one page's answer now.
//
// The gateway is asked outside every transaction, once per page and
// `PAYMENT_PAGE_ASK_INTERVAL_MS`, whoever asks. What it answers is recorded as
// its report would be (`InvoicePaymentService.recordPageOutcome`), so an answer
// and a report of the same payment record it once.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    INVOICE_COLLECTION_ASK_EVERY_MS,
    PAYMENT_PAGE_GIVEN_UP_AFTER_MS,
    PAYMENT_PAGE_OPENING_LEASE_MS,
    PAYMENT_PAGE_OPEN_TIMEOUT_MS,
    isAbandonedPage,
    isPayablePage,
    livePageOf,
    mayAskAboutPage,
    type InvoicePaymentLinkRepository,
    type InvoicePaymentPageOutcome,
    type InvoicePaymentPageRecord,
    type RlsBypassPort,
    type TransactionContext,
    type TransactionRunner,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { withTimeout } from '../../core/with-timeout.js';
import { PaymentGatewayRegistry } from '../../payments/payment-gateway-registry.js';
import { PAYMENT_TRANSACTION_RUNNER_TOKEN } from '../../payments/payments.tokens.js';
import { INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN } from './invoice-collection.tokens.js';
import { InvoicePaymentService } from './invoice-payment.service.js';

/** What asking about a page came to. */
export type PaymentPageInquiry =
    /** It can still be paid on, whatever its time says. */
    | { kind: 'open' }
    /** What became of it is recorded; read it again. */
    | { kind: 'recorded' }
    /** Not asked: there is nothing to ask about it, or it was asked about a moment ago. */
    | { kind: 'not-asked' }
    /** Whoever asked may write nothing now, so nothing was recorded of it. */
    | { kind: 'held-back' }
    /** The gateway did not say. */
    | { kind: 'unanswered'; error: unknown };

/** A page as the gateway opened it, which nobody is known to have paid on. */
type OpenPageRecord = Extract<InvoicePaymentPageRecord, { status: 'OPEN' }>;

const ALWAYS = (): Promise<boolean> => Promise.resolve(true);

@Injectable()
export class InvoicePaymentPageInquiry {
    private readonly logger = new Logger(InvoicePaymentPageInquiry.name);

    constructor(
        @Inject(INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN)
        private readonly pages: InvoicePaymentLinkRepository,
        @Inject(InvoicePaymentService)
        private readonly payments: InvoicePaymentService,
        // Both from `PaymentsModule`; `InvoiceCollectionService`, which is
        // provided wherever this is, refuses the start without them.
        @Optional()
        @Inject(PaymentGatewayRegistry)
        private readonly gateways: PaymentGatewayRegistry | null = null,
        @Optional()
        @Inject(PAYMENT_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner | null = null,
        // A page is of any tenant's invoice, and of one whose tenant is gone.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
    ) {}

    /** The gateway accounts a live page is held at. */
    accountsInUse(): Promise<string[]> {
        return this.pages.accountsInUse();
    }

    /** The pages a run asks about at this moment, by their key, a page of them at a time. */
    listDue(page: { limit: number; after?: string }): Promise<string[]> {
        const now = new Date();
        const ago = (ms: number) => new Date(now.getTime() - ms);
        return this.pages.listUnsettled(
            {
                now,
                openedBefore: ago(PAYMENT_PAGE_OPENING_LEASE_MS),
                askedBefore: ago(INVOICE_COLLECTION_ASK_EVERY_MS),
            },
            page,
        );
    }

    /** The page `attemptKey` names, read on the caller's `tx`. */
    byKey(attemptKey: string, tx: TransactionContext): Promise<InvoicePaymentPageRecord | null> {
        return this.pages.findPageByKey(attemptKey, tx);
    }

    /** `ask` about the page `attemptKey` names. */
    async askByKey(attemptKey: string): Promise<PaymentPageInquiry> {
        const page = await this.across(() => this.pages.findPageByKey(attemptKey));
        return page ? this.ask(page) : { kind: 'not-asked' };
    }

    /**
     * Finds out what became of `page` and records it. A page whose opening
     * nobody awaits any more is given up without asking: no answer named where
     * it is, so nobody was sent there. A gateway that does not answer leaves
     * the page as it is, for the next one to ask, until the page's time has
     * been over for `PAYMENT_PAGE_GIVEN_UP_AFTER_MS`. Never called inside a
     * transaction: the gateway is asked, and outside the bypass of the tenant
     * policy, which only what is read and written here needs.
     *
     * `mayWrite` is asked before anything is written, and again once the
     * gateway answered, which may take as long as
     * `PAYMENT_PAGE_OPEN_TIMEOUT_MS`. Whoever is held to the maintenance lock
     * says there whether it holds; an operator, who works while it does, does
     * not. What is not recorded then is found out by whoever asks next.
     */
    async ask(
        page: InvoicePaymentPageRecord,
        mayWrite: () => Promise<boolean> = ALWAYS,
    ): Promise<PaymentPageInquiry> {
        const now = new Date();
        const isAbandoned = isAbandonedPage(page, now);
        if (!isAbandoned && !isToAskAbout(page, now)) return { kind: 'not-asked' };
        if (!(await mayWrite())) return { kind: 'held-back' };
        if (isAbandoned) {
            await this.across(() => this.pages.recordFailed(page.id, now));
            return { kind: 'recorded' };
        }
        if (!(await this.across(() => this.pages.recordAsked(page.id, page.askedAt, now)))) {
            return { kind: 'not-asked' };
        }
        let answer: InvoicePaymentPageOutcome;
        try {
            answer = await withTimeout(() => this.answerOf(page), PAYMENT_PAGE_OPEN_TIMEOUT_MS);
        } catch (error) {
            return this.unanswered(page, error, now, mayWrite);
        }
        if (answer.status === 'open') return { kind: 'open' };
        if (!(await mayWrite())) return { kind: 'held-back' };
        const outcome = answer;
        await this.across(async () => {
            const recorded = await this.runner().run((tx) =>
                this.payments.recordPageOutcome(page, outcome, tx),
            );
            await this.payments.reportPageOutcome(page, outcome, recorded);
        });
        return { kind: 'recorded' };
    }

    /** What asking about `page` came to where its gateway threw `error` or did not answer in time. */
    private async unanswered(
        page: InvoicePaymentPageRecord,
        error: unknown,
        now: Date,
        mayWrite: () => Promise<boolean>,
    ): Promise<PaymentPageInquiry> {
        if (isToGiveUp(page, now)) {
            if (!(await mayWrite())) return { kind: 'held-back' };
            if (await this.across(() => this.giveUp(page))) return { kind: 'recorded' };
        }
        this.logger.error(
            `The gateway of '${page.gatewayAccount}' did not say what became of payment ` +
                `page ${page.attemptKey}; it is asked again.`,
            error instanceof Error ? error.stack : String(error),
        );
        return { kind: 'unanswered', error };
    }

    /**
     * Ends `page`, whose gateway did not say what became of it and whose time
     * has been over for long enough, and returns whether it did. One a payment
     * was reported on while the gateway was asked is that report's.
     */
    private async giveUp(page: OpenPageRecord): Promise<boolean> {
        const ended = await this.runner().run(async (tx) => {
            const current = await this.pages.findPageByKey(page.attemptKey, tx);
            if (current?.status !== 'OPEN') return false;
            return (await this.payments.recordPageOutcome(page, { status: 'ended' }, tx)).settled;
        });
        if (!ended) return false;
        this.logger.warn(
            `The gateway of '${page.gatewayAccount}' does not say what became of payment page ` +
                `${page.attemptKey}, which could be paid on until ` +
                `${page.payableUntil.toISOString()}. It counts as ended, and its invoice can be ` +
                'paid another way; a payment on it reported later is recorded all the same.',
        );
        return true;
    }

    /**
     * The page one of `invoiceIds` can be paid on, or whose payment is on its
     * way, once the gateway was asked about each whose time is over; `null`
     * where there is none, and nothing would be paid twice by collecting. A
     * page stays in the way until the gateway said that it is over: that its
     * time has passed does not say that nobody paid.
     */
    async liveBeside(invoiceIds: readonly string[]): Promise<InvoicePaymentPageRecord | null> {
        const now = new Date();
        const pages = await this.pages.listPages(invoiceIds);
        let asked = false;
        for (const page of pages) {
            const isOver = page.status === 'OPEN' && !isPayablePage(page, now);
            if (!isOver && !isAbandonedPage(page, now)) continue;
            asked = (await this.ask(page)).kind === 'recorded' || asked;
        }
        return livePageOf(asked ? await this.pages.listPages(invoiceIds) : pages, now);
    }

    /**
     * Whether `liveBeside` finds one, asking nobody: for whoever holds the
     * invoices' turn, on its `tx`, and for the run, which asked already.
     */
    async isLiveBeside(invoiceIds: readonly string[], tx?: TransactionContext): Promise<boolean> {
        return livePageOf(await this.pages.listPages(invoiceIds, tx), new Date()) !== null;
    }

    private async answerOf(page: InvoicePaymentPageRecord): Promise<InvoicePaymentPageOutcome> {
        const account = this.gateways?.account(page.gatewayAccount);
        if (!account) {
            throw new Error(
                `The payment account '${page.gatewayAccount}' is not configured, and holds a payment page.`,
            );
        }
        if (page.pageRef === null) {
            throw new Error(
                `Payment page ${page.attemptKey} was paid on before its opening was answered, and ` +
                    'names no page to ask about; its report is awaited.',
            );
        }
        return account.gateway.findInvoicePaymentPage({
            pageRef: page.pageRef,
            attemptKey: page.attemptKey,
        });
    }

    private across<T>(work: () => Promise<T>): Promise<T> {
        return readAcrossTenants(this.rlsBypass, work);
    }

    private runner(): TransactionRunner {
        if (!this.transactions) {
            throw new Error('Asking about payment pages started without what records the answers.');
        }
        return this.transactions;
    }
}

/** Whether the gateway knows something of `page` that is not recorded yet, and may be asked at `now`. */
function isToAskAbout(page: InvoicePaymentPageRecord, now: Date): boolean {
    return (page.status === 'OPEN' || page.status === 'PENDING') && mayAskAboutPage(page, now);
}

/**
 * Whether the time of `page` has been over for so long that it counts as ended
 * where its gateway still does not say what became of it.
 */
function isToGiveUp(page: InvoicePaymentPageRecord, now: Date): page is OpenPageRecord {
    if (page.status !== 'OPEN') return false;
    return now.getTime() - page.payableUntil.getTime() >= PAYMENT_PAGE_GIVEN_UP_AFTER_MS;
}
