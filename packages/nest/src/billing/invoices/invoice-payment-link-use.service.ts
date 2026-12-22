// The use of a payment link (`SC-ADM-069`): whoever follows one, signed in or
// not, is sent to the page of its invoice at the gateway, or to the
// installation's return page with what to say there. A person who came to pay
// never reads an error of the platform: whatever goes wrong ends on the return
// page as `unavailable`, and why it did is in the log.
//
// Where a link leads is decided in the turn of its invoice (`inTurnOfTheInvoice`,
// `pageVerdict`) on what the database holds, and nothing else sends anybody to a
// page. What a decision asks for — a page opened, one asked about, one waited
// for — is done outside every transaction, and the link is decided again on what
// became of it. So a page opened for an invoice that was paid or cancelled
// meanwhile leads nobody there. One whose opening was given up, or that a payment
// was reported on, before the gateway answered is recorded as that and not as
// open: nobody is given its address, so it runs out at the gateway, and a payment
// made on it is recorded all the same by the key it carries.
//
// Anybody who has a link can use it as often as they like (`SC-SEC-021`). What
// that costs is bounded: something that is no token reads nothing, a token nobody
// was sent and a link whose time is over read one row, and of the uses of one link
// at the same moment this process carries out one. A page that can be paid on
// costs no request to the gateway, and one asked about or not opened is not asked
// for again for a minute, whoever follows the link.
//
// Nothing of the request but the token is read, neither a session nor a tenant.
// Every read and write is made inside `RlsBypassPort`: the invoice is a former
// customer's, and whoever pays it belongs to no tenant.

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
    INVOICE_ERROR_CODES,
    PAYMENT_PAGE_OPEN_TIMEOUT_MS,
    isUsablePaymentLink,
    pageVerdict,
    toCents,
    type InvoiceCollectionRepository,
    type InvoicePaymentLinkRecord,
    type InvoicePaymentLinkRepository,
    type InvoicePaymentPageRecord,
    type OpenedInvoicePaymentPage,
    type PaymentLinkReturnState,
    type PlanCatalogInvoicePaymentLink,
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
import { withTimeout } from '../../core/with-timeout.js';
import { MaintenanceService } from '../../maintenance/maintenance.service.js';
import { logGatewayFailure } from '../../payments/gateway-failure.js';
import {
    PaymentGatewayRegistry,
    type NewPaymentMethodAccount,
} from '../../payments/payment-gateway-registry.js';
import { returnUrlSaying } from '../../payments/return-urls.js';
import { SubscriberService } from '../../subscriber/subscriber.service.js';
import { CONTRACT_TRANSACTION_RUNNER_TOKEN } from '../../subscription-contract/subscription-contract.tokens.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from '../charges/subscriber-charge.tokens.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { TENANT_DELETION_RECORD_PORT_TOKEN } from '../tenant-billing.tokens.js';
import {
    INVOICE_COLLECTION_REPOSITORY_TOKEN,
    INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN,
    SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN,
} from './invoice-collection.tokens.js';
import { inTurnOfTheInvoice, type InvoiceInTurn } from './invoice-in-turn.js';
import { InvoicePaymentPageInquiry } from './invoice-payment-page-inquiry.js';
import { withoutPageAddress, withoutPaymentLinkToken } from './mail-failure.js';
import { isPaymentLinkToken, paymentLinkDigestOf } from './payment-link-token.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';

/**
 * How long whoever follows a link waits at most, whatever it takes to find out
 * where it leads. Shorter than the minute a proxy commonly waits for an answer,
 * so they read the installation's page rather than the proxy's.
 */
export const PAYMENT_LINK_ANSWER_TIMEOUT_MS = 50_000;

/**
 * How often one use of a link is decided at most. A page whose time is over is
 * asked about, another is opened and its opening decided on: three. The rest is
 * for a chain with more than one such page, and for a page another process opened
 * or gave up meanwhile.
 */
const DECISIONS_PER_USE = 6;

/** How often a page being opened by somebody else is looked at. */
const LOOKED_AT_EVERY_MS = 250;

/** Where a use of a link leads: to a page at the gateway, or to the return page to be told this. */
type Destination = { page: string } | { state: PaymentLinkReturnState };

/** What a decision about a link asks for, before it is decided again, or where the link leads. */
type Step =
    | { kind: 'leads-to'; destination: Destination }
    /** The page was written as `OPENING`; the gateway is asked for it. */
    | { kind: 'open'; page: InvoicePaymentPageRecord; invoiceNumber: string }
    | { kind: 'wait' | 'ask'; page: InvoicePaymentPageRecord };

const UNAVAILABLE: Destination = { state: 'unavailable' };
const NOT_PAYABLE: Destination = { state: 'not-payable' };

@Injectable()
export class InvoicePaymentLinkUseService {
    private readonly logger = new Logger(InvoicePaymentLinkUseService.name);
    /**
     * The uses under way in this process, by the digest of their token: whoever
     * follows a link while it is being decided is answered with it, so a link
     * followed over and over at once holds one connection and one turn of its
     * invoice, not one each.
     */
    private readonly underWay = new Map<string, Promise<string>>();

    constructor(
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: Pick<SubscriptionInvoiceRepository, 'findById' | 'holdChain'>,
        @Inject(SUBSCRIBER_LEDGER_REPOSITORY_TOKEN)
        private readonly ledger: Pick<SubscriberLedgerRepository, 'holdAccount'>,
        @Inject(SubscriberService)
        private readonly subscribers: Pick<SubscriberService, 'requireById'>,
        @Inject(SUBSCRIBER_PAYMENT_REPOSITORY_TOKEN)
        private readonly payments: Pick<SubscriberPaymentRepository, 'owedBy' | 'listWriteOffs'>,
        @Inject(INVOICE_COLLECTION_REPOSITORY_TOKEN)
        private readonly collections: Pick<InvoiceCollectionRepository, 'listByInvoice'>,
        @Inject(INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN)
        private readonly links: InvoicePaymentLinkRepository,
        @Inject(InvoicePaymentPageInquiry)
        private readonly inquiry: Pick<InvoicePaymentPageInquiry, 'ask'>,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'currency' | 'payments'>,
        // Both are there wherever a link is mailed: the recording of payments
        // refuses a start without the one, the write-off one without the other.
        @Optional()
        @Inject(PaymentGatewayRegistry)
        private readonly gateways: Pick<
            PaymentGatewayRegistry,
            'forNewPaymentMethods'
        > | null = null,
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
        // Where row-level security is on, without it every link would read as
        // one nobody was sent.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        // Absent where the application is never locked for maintenance.
        @Optional()
        @Inject(MaintenanceService)
        private readonly maintenance: Pick<MaintenanceService, 'isLocked'> | null = null,
    ) {}

    /**
     * Where whoever follows the link with `token` is sent: the gateway's page,
     * or the return page of `config/saas.yaml` told what to say. Answers for
     * whatever `token` is, and never with an error; both addresses are the
     * gateway's and the configuration's, and nothing of the request is in them.
     */
    follow(token: string): Promise<string> {
        if (!isPaymentLinkToken(token)) return this.answered(null);
        const digest = paymentLinkDigestOf(token);
        const running = this.underWay.get(digest);
        if (running) return running;
        const use = this.answered({ token, digest }).finally(() => this.underWay.delete(digest));
        this.underWay.set(digest, use);
        return use;
    }

    /** The address a link leads to, `followed` being `null` where there was no token. */
    private async answered(followed: { token: string; digest: string } | null): Promise<string> {
        const destination = await withTimeout(
            () => this.lead(followed?.digest ?? null),
            PAYMENT_LINK_ANSWER_TIMEOUT_MS,
        ).catch((error: unknown) => {
            const kept = followed ? withoutPaymentLinkToken(error, followed.token) : error;
            this.logger.error(
                'A payment link could not be followed; whoever did was told to try again later.',
                kept instanceof Error ? kept.stack : String(kept),
            );
            return UNAVAILABLE;
        });
        return 'page' in destination
            ? destination.page
            : returnUrlSaying(this.linkSettings().returnUrl, destination.state);
    }

    /**
     * Follows the link whose token has `digest` to its end. While the
     * application is locked for maintenance nothing but the lock is read, and
     * nothing is written (`SC-OPS-018`): it is asked before the link is read,
     * before each decision, whenever a page somebody else has opened is looked
     * at, and once the gateway answered, which may take long enough for the lock
     * to begin meanwhile.
     */
    private async lead(digest: string | null): Promise<Destination> {
        if (await this.isLocked()) return UNAVAILABLE;
        if (digest === null) return NOT_PAYABLE;
        const link = await this.across(() => this.links.findLinkByTokenHash(digest));
        if (!link || !isUsablePaymentLink(link.usableUntil, new Date())) return NOT_PAYABLE;
        let foundOpen: string | null = null;
        for (let decisions = 0; decisions < DECISIONS_PER_USE; decisions += 1) {
            if (await this.isLocked()) return UNAVAILABLE;
            const step = await this.decide(link, foundOpen);
            if (step.kind === 'leads-to') return step.destination;
            if (step.kind === 'open') {
                if (!(await this.open(step.page, step.invoiceNumber))) return UNAVAILABLE;
            } else if (step.kind === 'ask') {
                const { kind } = await this.inquiry.ask(step.page, this.mayWrite);
                if (kind === 'held-back') return UNAVAILABLE;
                if (kind === 'open') foundOpen = step.page.id;
            } else if (!(await this.wasOpened(step.page))) {
                return UNAVAILABLE;
            }
        }
        this.logger.warn(
            `Payment link ${link.id} led to no answer in ${DECISIONS_PER_USE} decisions; whoever ` +
                'followed it was told to try again later.',
        );
        return UNAVAILABLE;
    }

    /** One decision, in the turn of the link's invoice; `foundOpen` as `pageVerdict` takes it. */
    private decide(link: InvoicePaymentLinkRecord, foundOpen: string | null): Promise<Step> {
        return this.across(() =>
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
                link.invoiceId,
                INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PAYMENT_LINK_TENANT_LIVE,
                (turn) => this.stepOf(turn, link, foundOpen),
            ),
        );
    }

    private async stepOf(
        { invoice, chain, standing, tx }: InvoiceInTurn,
        link: InvoicePaymentLinkRecord,
        foundOpen: string | null,
    ): Promise<Step> {
        const now = new Date();
        const pages = await this.links.listPages(
            chain.invoices.map((each) => each.id),
            tx,
        );
        const verdict = pageVerdict(
            {
                linkUsableUntil: link.usableUntil,
                invoice: {
                    id: invoice.id,
                    cancelled: isCancelledOrCancels(invoice, chain),
                    owed: standing.invoice.owed,
                },
                writeOffs: standing.writeOffs,
                deletionUnderWay: standing.deletionUnderWay,
                tenantLive: standing.tenantLive,
                collectionUnderWay: standing.collectionUnderWay,
                pages,
                foundOpen,
            },
            now,
        );
        if (verdict.kind === 'state') return leadsTo({ state: verdict.state });
        if (verdict.kind === 'open') return this.writeOpening(invoice, verdict, now, tx);
        const page = pages.find((each) => each.id === verdict.pageId);
        if (!page) throw new Error(`Payment page ${verdict.pageId} was decided on and not read.`);
        if (verdict.kind !== 'redirect') return { kind: verdict.kind, page };
        if (page.url === null) throw new Error(`Payment page ${page.attemptKey} is open nowhere.`);
        // As a URL writes it: an address is sent as a header, which takes no
        // letter beyond ASCII.
        return leadsTo({ page: new URL(page.url).href });
    }

    /**
     * Writes the invoice's next page, before the gateway is asked for it. None
     * for an invoice in another currency than the installation's: no link is
     * mailed for one either.
     */
    private async writeOpening(
        invoice: SubscriptionInvoiceRecord,
        { amount, abandoned }: { amount: number; abandoned: string | null },
        now: Date,
        tx: TransactionContext,
    ): Promise<Step> {
        if (invoice.currency !== this.settings.currency) return leadsTo(NOT_PAYABLE);
        const account = this.account();
        if (abandoned !== null) await this.links.recordFailed(abandoned, now, tx);
        const page = await this.links.openPage(
            {
                invoiceId: invoice.id,
                gatewayAccount: account.name,
                provider: account.provider,
                amount,
                currency: invoice.currency,
                at: now,
            },
            tx,
        );
        if (!page) throw new Error(`Invoice ${invoice.number} has a live page that was not read.`);
        return { kind: 'open', page, invoiceNumber: invoice.number };
    }

    /**
     * Has the gateway open `page` and records what it answered; `false`, and
     * nothing recorded, where the application was locked meanwhile: the page
     * stays `OPENING` until its opening counts as given up. Where the page is
     * `OPENING` no more once the gateway answered, nobody is sent to what it
     * opened.
     */
    private async open(page: InvoicePaymentPageRecord, invoiceNumber: string): Promise<boolean> {
        const opened = await this.openedByTheGateway(page, invoiceNumber);
        if (!(await this.mayWrite())) return false;
        if (opened === null) {
            await this.across(() => this.links.recordFailed(page.id, new Date()));
            return true;
        }
        const isRecorded = await this.across(() => this.links.recordOpened(page.id, opened)).catch(
            (error: unknown) => {
                throw withoutPageAddress(error, opened.url);
            },
        );
        if (isRecorded) return true;
        this.logger.warn(
            `The gateway of '${page.gatewayAccount}' opened payment page ${page.attemptKey} after ` +
                'its opening was given up or a payment on it was reported. Nobody is sent there; ' +
                'a payment made on it is recorded all the same.',
        );
        return true;
    }

    /** Where the gateway opened `page`; `null`, and logged, where it did not say so in time. */
    private async openedByTheGateway(
        page: InvoicePaymentPageRecord,
        invoiceNumber: string,
    ): Promise<OpenedInvoicePaymentPage | null> {
        const { returnUrl } = this.linkSettings();
        const account = this.account();
        try {
            const opened = await withTimeout(
                () =>
                    account.gateway.openInvoicePaymentPage({
                        attemptKey: page.attemptKey,
                        invoiceId: page.invoiceId,
                        invoiceNumber,
                        amountCents: toCents(page.amount),
                        currency: page.currency,
                        methods: account.methods,
                        successUrl: returnUrlSaying(returnUrl, 'completed'),
                        cancelUrl: returnUrlSaying(returnUrl, 'cancelled'),
                    }),
                PAYMENT_PAGE_OPEN_TIMEOUT_MS,
            );
            if (!URL.canParse(opened.url)) throw new Error('its page has no address');
            return opened;
        } catch (error) {
            logGatewayFailure(
                account.name,
                `did not open payment page ${page.attemptKey}`,
                error,
                this.logger,
            );
            return null;
        }
    }

    /**
     * Whether what somebody else is having the gateway open was answered while it
     * was waited for, however it was: that is decided on. Looked at outside every
     * transaction, so nobody who writes the page waits for this, and not at all
     * once the application is locked, which the wait is long enough for.
     */
    private async wasOpened({ attemptKey }: InvoicePaymentPageRecord): Promise<boolean> {
        for (let waited = 0; waited < PAYMENT_PAGE_OPEN_TIMEOUT_MS; waited += LOOKED_AT_EVERY_MS) {
            await pause(LOOKED_AT_EVERY_MS);
            if (await this.isLocked()) return false;
            const page = await this.across(() => this.links.findPageByKey(attemptKey));
            if (page?.status !== 'OPENING') return true;
        }
        return false;
    }

    /** Whether a use of a link may write: never while the application is locked. */
    private readonly mayWrite = async (): Promise<boolean> => !(await this.isLocked());

    private isLocked(): Promise<boolean> {
        return this.maintenance?.isLocked() ?? Promise.resolve(false);
    }

    private across<T>(work: () => Promise<T>): Promise<T> {
        return readAcrossTenants(this.rlsBypass, work);
    }

    /** The account a page is opened at, which the start has checked is there. */
    private account(): NewPaymentMethodAccount {
        const account = this.gateways?.forNewPaymentMethods();
        if (!account) {
            throw new Error(
                'A payment link opens its page at the account that takes new payment methods, ' +
                    'and none does.',
            );
        }
        return account;
    }

    private linkSettings(): PlanCatalogInvoicePaymentLink {
        const link = this.settings.payments?.invoicePaymentLink;
        if (!link) {
            throw new Error(
                'A payment link needs config/saas.yaml#payments.invoicePaymentLink, which names ' +
                    'the page whoever follows one ends on.',
            );
        }
        return link;
    }

    private runner(): TransactionRunner {
        if (!this.transactions) {
            throw new Error('Following a payment link needs a transaction runner.');
        }
        return this.transactions;
    }
}

function pause(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function leadsTo(destination: Destination): Step {
    return { kind: 'leads-to', destination };
}

/** Whether `invoice` was cancelled, or is the invoice that cancels another. */
function isCancelledOrCancels(
    invoice: SubscriptionInvoiceRecord,
    { cancellations }: SubscriptionInvoiceChain,
): boolean {
    return (
        invoice.correction?.kind === 'cancellation' ||
        cancellations.some((each) => each.cancelledInvoiceId === invoice.id)
    );
}
