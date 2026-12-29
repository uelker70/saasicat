// The run that issues the invoices the charge journal is owed (`SC-PRIC-096`).
//
// It reads the subscriptions with a charge to invoice, page by page, and issues
// one invoice for each group of their charges — the charges booked at the same
// moment under the same contract. An invoice is put together from what holds on
// its issue date: the subscriber as its record stands, the issuer of the
// contract (`SC-PRIC-092`), the treatment the tax adapter decides for the
// subscriber now (`SC-PRIC-043`), the tax by the adapter's rule
// (`SC-PRIC-041`), its days in the installation's time zone (`SC-PRIC-045`),
// and the subscriber's payment method it is collected with — a direct debit on
// the day it announces, the lead time after the issue date (`SC-PRIC-028`),
// and whether the installation is a test operation, as its mark says when the
// run begins. The adapter checks its content before the number is drawn
// (`SC-PRIC-027`), and the store draws the number in the transaction that
// writes the invoice (`SC-PRIC-072`).
//
// A group that cannot be invoiced yet is held rather than guessed at: a
// subscriber whose invoice address has gaps (`SC-PRIC-032`), one the adapter
// supports no treatment for (`SC-PRIC-039`), a contract that does not say who
// its parties were when it was concluded (`SC-AUD-020`), content the law
// requires and the invoice lacks, or a direct debit without the mandate
// reference the invoice has to announce (`SC-PRIC-028`). Each is logged on
// every run and written to the audit log once per process; the charges wait on
// no invoice, and the invoice takes the next number on the first run after what
// held it is put right — which, for a contract that does not say who its
// parties were, never comes.
//
// Platform-wide, so inside `RlsBypassPort`. Several instances may run it at
// once: a charge another one invoiced first is passed over.

import {
    HttpException,
    Inject,
    Injectable,
    Logger,
    type OnModuleInit,
    Optional,
} from '@nestjs/common';
import {
    INVOICE_ERROR_CODES,
    directDebitLeadDaysOf,
    draftSubscriptionInvoice,
    invoiceContentDraftOf,
    invoiceGroupsOf,
    invoiceFooterOf,
    invoiceIssuerOf,
    invoicePaymentOf,
    installationOperationOf,
    isPersistenceRefusal,
    type AppliedSettingsPort,
    type ContractIssuerParty,
    type InvoiceGroup,
    type InstallationMarkPort,
    type IssuerHistoryStep,
    type NewSubscriptionInvoice,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriberLedgerRepository,
    type SubscriberPaymentMethodRepository,
    type SubscriptionContractRepository,
    type SubscriptionInvoiceIssuer,
    type SubscriptionInvoiceRepository,
    type TaxTreatment,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { AdminAuditService, platformJobActor } from '../../admin/admin-audit.service.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { SUBSCRIBER_PAYMENT_METHOD_REPOSITORY_TOKEN } from '../../payments/payments.tokens.js';
import { APPLIED_SETTINGS_PORT_TOKEN } from '../../settings/settings.tokens.js';
import { SubscriberService } from '../../subscriber/subscriber.service.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../../subscription-contract/subscription-contract.tokens.js';
import { TAX_TREATMENTS_TOKEN } from '../../tax/tax.tokens.js';
import type { TaxPeriod, TaxTreatments } from '../../tax/tax-treatments.js';
import { installationMarkNotWired } from '../deletion/installation-mark-option.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { chargeTitles } from '../charges/discount-titles.js';
import { SUBSCRIBER_LEDGER_REPOSITORY_TOKEN } from '../charges/subscriber-charge.tokens.js';
import { INSTALLATION_MARK_PORT_TOKEN } from '../tenant-billing.tokens.js';
import { AuditedOnce } from './audited-once.js';
import { InvoiceOperationCheck } from './invoicing-start.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from './subscription-invoice.tokens.js';

/** The name the run writes its audit entries under: `job:platform:subscription-invoices`. */
const JOB = 'subscription-invoices';

/** How many subscriptions one page of the run reads. */
const PAGE_SIZE = 100;

/** What holds a group of charges back from its invoice, as a coded refusal says it. */
export interface InvoiceHold {
    code: string;
    params: Record<string, unknown>;
    /** Set where nothing recorded later lifts the hold, so no later run can. */
    final?: true;
}

/** What a run did. */
export interface SubscriptionInvoiceRun {
    issued: number;
    /** Groups held back by what is missing; each is asked about again by the next run. */
    held: number;
    /** Groups that failed for another reason; each is tried again by the next run. */
    failed: number;
}

type GroupOutcome = 'issued' | 'held' | 'failed' | 'taken';

/** Thrown inside a group to hold it; never leaves the service. */
class Held extends Error {
    constructor(readonly hold: InvoiceHold) {
        super(hold.code);
    }
}

/**
 * The issuer an invoice names for a party copied as `copy` — a contract's, or
 * the invoice a replacement replaces —: `configured`, the issuer the running
 * configuration names, where a correction declared since connects the copy to
 * it, otherwise the copy (`SC-PRIC-092`).
 */
export type IssuerNaming = (
    copy: ContractIssuerParty,
    configured: ContractIssuerParty | null,
) => SubscriptionInvoiceIssuer;

@Injectable()
export class SubscriptionInvoiceService implements OnModuleInit {
    private readonly logger = new Logger(SubscriptionInvoiceService.name);
    /** The holds this process wrote to the audit log; see `AuditedOnce`. */
    private readonly auditedHolds = new AuditedOnce();
    /** The final holds this process has logged. */
    private readonly loggedHolds = new AuditedOnce();

    constructor(
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: SubscriptionInvoiceRepository,
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: SubscriptionContractRepository,
        // The journal the invoices are issued from, whole: it says what of a
        // discount still ran in the period charged.
        @Inject(SUBSCRIBER_LEDGER_REPOSITORY_TOKEN)
        private readonly ledger: Pick<SubscriberLedgerRepository, 'listBySubscription'>,
        @Inject(SubscriberService)
        private readonly subscribers: SubscriberService,
        @Inject(TAX_TREATMENTS_TOKEN)
        private readonly taxes: TaxTreatments,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: PlanCatalogSettings,
        // Required to start, and optional here only so that the start can say
        // why rather than fail on a missing provider: see `onModuleInit`.
        @Optional()
        @Inject(APPLIED_SETTINGS_PORT_TOKEN)
        private readonly appliedSettings: AppliedSettingsPort | null = null,
        // The run is the installation's, not a tenant's.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
        // Where `PaymentsModule` is wired; required to start where the file
        // names payment accounts, see `onModuleInit`.
        @Optional()
        @Inject(SUBSCRIBER_PAYMENT_METHOD_REPOSITORY_TOKEN)
        private readonly paymentMethods: SubscriberPaymentMethodRepository | null = null,
        // Required to start, as the record of the applied settings is: see
        // `onModuleInit`. Bound with the deletion's brake, which every
        // installation serving tenants through `SaaSiCatModule` wires.
        @Optional()
        @Inject(INSTALLATION_MARK_PORT_TOKEN)
        private readonly marks: InstallationMarkPort | null = null,
        // Registered beside this service; refuses in an operator's command
        // line what the application's start refused.
        @Optional()
        @Inject(InvoiceOperationCheck)
        private readonly operations: InvoiceOperationCheck | null = null,
    ) {}

    /**
     * Refuses to start without the record of the applied settings. The range
     * belongs to one issuer (`SC-PRIC-072`), and only against the record does a
     * start refuse a change of the issuer's legal identity nobody declared a
     * correction of: without it, another legal entity named in
     * `config/saas.yaml` would number on in the range of the one before. The
     * record also keeps the corrections an invoice follows (`SC-PRIC-092`).
     *
     * Refuses, too, an installation that takes payment methods and gives this
     * run no way to read them: its invoices would announce no collection, and
     * nothing would say why none is ever collected.
     *
     * And one whose mark this run cannot read. Each invoice records whether
     * the installation is a test operation, as the mark says it; without the
     * mark every invoice would be recorded as live, a test installation's as
     * well, and nothing would say so.
     */
    onModuleInit(): void {
        const problems: string[] = [];
        if (!this.appliedSettings) {
            problems.push(
                'invoices need the record of the applied settings, which holds the issuer to one ' +
                    'legal entity and keeps its declared corrections: adopt `AppliedSettings` and ' +
                    '`SettingsChange` (12-applied-settings.prisma), which the persistence bundle ' +
                    'then binds, or bind your own in `adapters.appliedSettings`.',
            );
        }
        if (!this.marks) {
            problems.push(
                installationMarkNotWired(
                    'invoices record whether they are issued in a test operation',
                ),
            );
        }
        if (this.settings.payments && !this.paymentMethods) {
            problems.push(
                'config/saas.yaml names payment accounts, and the invoices cannot read the payment ' +
                    'methods they are collected with: wire PaymentsModule globally, as it is by ' +
                    'default, beside the tenant billing module.',
            );
        }
        if (problems.length === 0) return;
        throw new Error(
            `Invoices cannot start:\n${problems.map((problem) => `- ${problem}`).join('\n')}`,
        );
    }

    /** Issues every invoice the charge journal is owed at `now`. */
    async issueDue(now: Date): Promise<SubscriptionInvoiceRun> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const history = await this.issuerHistory();
            // Read once for the run: every invoice it issues says the same.
            const testOperation = await this.testOperation();
            const run: SubscriptionInvoiceRun = { issued: 0, held: 0, failed: 0 };
            let after: string | undefined;
            for (;;) {
                const page = await this.invoices.listSubscriptionsWithUninvoicedCharges({
                    limit: PAGE_SIZE,
                    after,
                });
                for (const subscriptionId of page) {
                    const charges = await this.invoices.listUninvoicedCharges(subscriptionId);
                    for (const group of invoiceGroupsOf(charges)) {
                        const outcome = await this.issueGroup(group, now, history, testOperation);
                        if (outcome !== 'taken') run[outcome] += 1;
                    }
                }
                if (page.length < PAGE_SIZE) return run;
                after = page.at(-1);
            }
        });
    }

    private async issueGroup(
        group: InvoiceGroup,
        now: Date,
        history: readonly IssuerHistoryStep[],
        testOperation: boolean,
    ): Promise<GroupOutcome> {
        try {
            const invoice = await this.invoiceOf(group, now, history, testOperation);
            const issued = await this.invoices.issue(invoice);
            this.logger.log(
                `Invoice ${issued.number} issued to subscriber ${issued.subscriberId} for ` +
                    `contract ${issued.contractId}.`,
            );
            return 'issued';
        } catch (error) {
            if (error instanceof Held) {
                await this.held(group, error.hold);
                return 'held';
            }
            if (
                isPersistenceRefusal(error) &&
                error.code === INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CHARGE_INVOICED
            ) {
                return 'taken';
            }
            this.logger.error(
                `The invoice for contract ${group.contractId} booked at ` +
                    `${group.bookedAt.toISOString()} failed; the next run tries again.`,
                error instanceof Error ? error.stack : String(error),
            );
            return 'failed';
        }
    }

    /** What the charges of `group` are called, read from the account where a discount is among them. */
    private async titlesIn(
        { charges }: InvoiceGroup,
        tenantId: string,
    ): Promise<ReturnType<typeof chargeTitles> | undefined> {
        const discount = charges.find(({ source }) => source === 'discount');
        if (!discount) return undefined;
        return chargeTitles({
            charges: await this.ledger.listBySubscription(discount.subscriptionId),
            contracts: await this.contracts.list({ tenantId }),
            // Required with a tax adapter, which invoicing requires.
            timeZone: this.settings.timeZone!,
        });
    }

    private async invoiceOf(
        group: InvoiceGroup,
        now: Date,
        history: readonly IssuerHistoryStep[],
        testOperation: boolean,
    ): Promise<NewSubscriptionInvoice> {
        const [first] = group.charges;
        const contract = await this.contracts.findById(group.contractId);
        if (!contract) throw new Error(`Contract ${group.contractId} does not exist.`);
        const copy = contract.issuer;
        if (contract.partiesMigrated || !copy) {
            throw new Held({
                code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED,
                params: { contractId: contract.id },
                final: true,
            });
        }
        const { parties, origin } = await held(() =>
            this.subscribers.invoicePartyOf(first!.subscriberId),
        );
        const issuer = invoiceIssuerOf(copy, parties.issuer, history);
        // Decided for the party the invoice names, which is not the file's
        // issuer where nothing recorded connects the contract's copy to it.
        const treatment = treatmentOf(
            await held(async () =>
                this.taxes.decide(origin, periodOf(group), {
                    country: issuer.country,
                    vatId: issuer.vatId,
                }),
            ),
        );
        const invoicing = this.settings.invoicing!;
        const method = (await this.paymentMethods?.findActive(first!.subscriberId)) ?? null;
        const invoice = draftSubscriptionInvoice({
            group,
            contractLines: contract.lineItems,
            titleOf: await this.titlesIn(group, contract.tenantId),
            tenantId: first!.tenantId,
            subscriberId: first!.subscriberId,
            subscriber: parties.subscriber,
            issuer,
            footer: invoiceFooterOf(issuer, parties.issuer, invoicing.footer ?? []),
            testOperation,
            treatment,
            tax: (lines) => this.taxes.invoiceTax(lines),
            issuedAt: now,
            // Required with a tax adapter, which invoicing requires.
            timeZone: this.settings.timeZone!,
            numberPrefix: invoicing.numberPrefix,
            paymentTermDays: invoicing.paymentTermDays,
            payment: invoicePaymentOf(method),
            directDebitLeadDays: directDebitLeadDaysOf(invoicing),
        });
        // A direct debit whose gateway named no mandate reference cannot be
        // announced (`SC-PRIC-028`). Issued without a collection, the invoice
        // could only be corrected by cancelling it; held, it is issued with its
        // announcement once the payment method is replaced.
        if (method && !invoice.payment && invoice.totalGross > 0) {
            throw new Held({
                code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_MANDATE_MISSING,
                params: { paymentMethodId: method.id },
            });
        }
        const missing = this.taxes.invoiceContentGaps(invoiceContentDraftOf(invoice));
        if (missing.length > 0) {
            throw new Held({
                code: INVOICE_ERROR_CODES.SUBSCRIPTION_INVOICE_CONTENT_INCOMPLETE,
                params: { adapter: treatment.adapter.name, missing: [...missing] },
            });
        }
        return invoice;
    }

    /**
     * How an invoice issued now names its issuer, from the settings changes
     * as recorded now. A cancellation asks before its transaction opens: it
     * records no settings change, and so reads nothing beside the transaction
     * once it is open.
     */
    async issuerNaming(): Promise<IssuerNaming> {
        const history = await this.issuerHistory();
        return (copy, configured) => invoiceIssuerOf(copy, configured, history);
    }

    /** Whether the installation's mark says it is a test operation; a database nobody marked is live. */
    private async testOperation(): Promise<boolean> {
        if (!this.marks) {
            throw new Error(
                'Invoices cannot be issued without the mark of the installation; the start refuses this.',
            );
        }
        await this.operations?.checkBeforeIssuing();
        return installationOperationOf(await this.marks.find()) === 'test';
    }

    /** The recorded settings changes, the oldest first; none without the record. */
    private async issuerHistory(): Promise<IssuerHistoryStep[]> {
        if (!this.appliedSettings) return [];
        // The port lists them in the order the database numbered them, the
        // latest first. Their `noticedAt` is each recording start's own clock,
        // which can run behind an earlier start's, so it orders nothing.
        return [...(await this.appliedSettings.listChanges())].reverse();
    }

    private async held(group: InvoiceGroup, hold: InvoiceHold): Promise<void> {
        const [first] = group.charges;
        const said =
            `The invoice for contract ${group.contractId} booked at ` +
            `${group.bookedAt.toISOString()} is held: ${hold.code} ${JSON.stringify(hold.params)}.`;
        const key = `${group.contractId}|${group.bookedAt.toISOString()}|${hold.code}`;
        if (hold.final) {
            await this.loggedHolds.record(key, async () => {
                this.logger.warn(`${said} Nothing recorded later changes that.`);
                return true;
            });
        } else {
            this.logger.warn(`${said} The next run tries again.`);
        }
        await this.auditedHolds.record(key, async () => {
            try {
                await this.audit?.log({
                    actor: platformJobActor(JOB),
                    entity: 'SubscriptionContract',
                    entityId: group.contractId,
                    action: 'SUBSCRIPTION_INVOICE_HELD',
                    changes: {
                        tenantId: first!.tenantId,
                        subscriberId: first!.subscriberId,
                        subscriptionId: first!.subscriptionId,
                        bookedAt: group.bookedAt.toISOString(),
                        code: hold.code,
                        params: hold.params,
                    },
                });
                return true;
            } catch (error) {
                // The hold stands either way; the lost record of it is said loudly.
                this.logger.error(
                    `Writing the audit entry SUBSCRIPTION_INVOICE_HELD for contract ${group.contractId} failed.`,
                    error instanceof Error ? error.stack : String(error),
                );
                return false;
            }
        });
    }
}

/**
 * Runs `read`, turning a coded `422` — the refusal of a subscriber whose
 * invoice address has gaps, or of a case the tax adapter does not support —
 * into a hold. Anything else comes through: a failing read is not an answer.
 */
async function held<T>(read: () => Promise<T>): Promise<T> {
    try {
        return await read();
    } catch (error) {
        const coded = codedRefusalOf(error);
        if (coded) throw new Held(coded);
        throw error;
    }
}

function codedRefusalOf(error: unknown): InvoiceHold | null {
    if (!(error instanceof HttpException) || error.getStatus() !== 422) return null;
    const response = error.getResponse() as { code?: unknown; params?: unknown };
    if (typeof response.code !== 'string') return null;
    const params =
        response.params !== null && typeof response.params === 'object'
            ? (response.params as Record<string, unknown>)
            : {};
    return { code: response.code, params };
}

/** The period an invoice's charges cover: from the first start to the last end. */
function periodOf(group: InvoiceGroup): TaxPeriod {
    const starts = group.charges.map((charge) => charge.periodStart.getTime());
    const ends = group.charges.map((charge) => charge.periodEnd.getTime());
    return { from: new Date(Math.min(...starts)), until: new Date(Math.max(...ends)) };
}

function treatmentOf(applied: { treatment: TaxTreatment | null }): TaxTreatment {
    // Invoicing starts only beside a tax adapter, which decides every treatment.
    if (!applied.treatment) throw new Error('No tax adapter decided a treatment for the invoice.');
    return applied.treatment;
}
