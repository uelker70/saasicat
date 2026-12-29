// The confirmation a subscriber keeps of the contract they are bound by
// (`SC-AUD-016`): rendered from the contract, archived and mailed the way an
// invoice's document is (`ArchivedFileRun`), with the terms of the version the
// contract records attached.
//
// Every contract written since confirmations exist is due one, and none
// written before is (`confirmationDue`). A confirmation is made in the
// operation the installation's mark says when it is first rendered — a
// contract written before the installation was marked included — and that
// operation is recorded with the rendering: every later rendering and its mail
// read it from the record, whatever the mark says by then.
//
// A contract that does not say who its parties were when it was written is
// held, like its invoices; so is one whose terms the archive does not hold,
// since the subscriber is owed both together. Platform-wide, so inside
// `RlsBypassPort`.

import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    type OnModuleInit,
    Optional,
} from '@nestjs/common';
import {
    CONTRACT_ERROR_CODES,
    adminContractDossierOf,
    adminContractInvoicesOf,
    adminContractLinesOf,
    adminSubscriberContractsOf,
    confirmationStateOf,
    contractPartiesOf,
    installationOperationOf,
    invoiceFooterOf,
    type AdminContractIntegrity,
    type AdminContractSourceState,
    type AdminSubscriberContractDossier,
    type AdminSubscriberContracts,
    type ContractConfirmationStanding,
    type ContractConfirmationArchivePort,
    type ContractConfirmationRecord,
    type ContractConfirmationRenderer,
    type ContractConfirmationRepository,
    type InstallationMarkPort,
    type InvoiceDocument,
    type InvoiceMailPort,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriptionContractRecord,
    type SubscriptionContractRepository,
    type SubscriptionInvoiceRepository,
    type TermsArchivePort,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { AdminAuditService } from '../../admin/admin-audit.service.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { codedError } from '../../errors/coded-error.js';
import { SubscriberService } from '../../subscriber/subscriber.service.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../../subscription-contract/subscription-contract.tokens.js';
import { TERMS_ARCHIVE_TOKEN } from '../../terms/terms.tokens.js';
import {
    ArchivedFileRun,
    Held,
    type ArchivingRun,
    type MailingRun,
} from '../archived-files/archived-file-run.js';
import { INVOICE_MAIL_PORT_TOKEN } from '../invoices/invoice-document.tokens.js';
import { InvoiceOperationCheck } from '../invoices/invoicing-start.js';
import { SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN } from '../invoices/subscription-invoice.tokens.js';
import { installationMarkNotWired } from '../deletion/installation-mark-option.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { INSTALLATION_MARK_PORT_TOKEN } from '../tenant-billing.tokens.js';
import {
    CONTRACT_CONFIRMATION_ARCHIVE_TOKEN,
    CONTRACT_CONFIRMATION_RENDERER_TOKEN,
    CONTRACT_CONFIRMATION_REPOSITORY_TOKEN,
} from './contract-confirmation.tokens.js';
import type { ContractSourceLookup } from './contract-source-lookup.js';

@Injectable()
export class ContractConfirmationService implements OnModuleInit {
    private readonly run: ArchivedFileRun<SubscriptionContractRecord, ContractConfirmationRecord>;
    /** The zone the days of a contract are read in; invoicing requires one. */
    private readonly timeZone: string | undefined;

    constructor(
        @Inject(CONTRACT_CONFIRMATION_REPOSITORY_TOKEN)
        private readonly confirmations: ContractConfirmationRepository,
        @Inject(CONTRACT_CONFIRMATION_RENDERER_TOKEN)
        renderer: ContractConfirmationRenderer,
        @Inject(CONTRACT_CONFIRMATION_ARCHIVE_TOKEN)
        private readonly archive: ContractConfirmationArchivePort,
        @Inject(INVOICE_MAIL_PORT_TOKEN)
        mail: InvoiceMailPort,
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: SubscriptionContractRepository,
        @Inject(SubscriberService)
        private readonly subscribers: SubscriberService,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        settings: PlanCatalogSettings,
        // The terms the contracts record; the start refuses contracts that
        // record terms without an archive for them.
        @Optional()
        @Inject(TERMS_ARCHIVE_TOKEN)
        terms: TermsArchivePort | null = null,
        // The runs are the installation's, not a tenant's.
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(AdminAuditService)
        audit: AdminAuditService | null = null,
        // The invoices a contract's dossier names. Provided wherever
        // confirmations are, which invoicing alone wires.
        @Optional()
        @Inject(SUBSCRIPTION_INVOICE_REPOSITORY_TOKEN)
        private readonly invoices: SubscriptionInvoiceRepository | null = null,
        // Required to start: see `onModuleInit`. Bound wherever invoices are,
        // which require it too.
        @Optional()
        @Inject(INSTALLATION_MARK_PORT_TOKEN)
        private readonly marks: InstallationMarkPort | null = null,
        // Registered wherever invoices are; refuses in an operator's command
        // line what the application's start refused.
        @Optional()
        @Inject(InvoiceOperationCheck)
        private readonly operations: InvoiceOperationCheck | null = null,
    ) {
        this.timeZone = settings.timeZone;
        /** The archived terms of the version `contract` records, or `null` where it records none. */
        const termsOf = async (contract: SubscriptionContractRecord) => {
            if (!contract.termsVersion) return null;
            const kept = await terms?.read(contract.termsVersion);
            if (kept) return kept;
            throw new Held({
                code: CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_TERMS_NOT_ARCHIVED,
                params: { contractId: contract.id, version: contract.termsVersion },
            });
        };
        this.run = new ArchivedFileRun({
            job: 'contract-confirmations',
            entity: 'SubscriptionContract',
            logger: new Logger(ContractConfirmationService.name),
            fileOfId: (id) => `the confirmation of contract ${id}`,
            nameOf: (contract) => `the confirmation of contract ${contract.id}`,
            idOf: (contract) => contract.id,
            auditOf: (contract) => ({
                tenantId: contract.tenantId,
                subscriberId: contract.subscriberId,
            }),
            load: (id) => contracts.findById(id),
            operationOf: async (contract, recorded) =>
                recorded ? recorded.testOperation : this.markSaysTestOperation(),
            render: async (contract, { testOperation }) => {
                const issuer = contract.issuer;
                if (contract.partiesMigrated || !issuer) {
                    throw new Held({
                        code: CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_PARTIES_UNCONFIRMED,
                        params: { contractId: contract.id },
                        final: true,
                    });
                }
                await termsOf(contract);
                const subscriber = await subscribers.getById(contract.subscriberId);
                const configured = contractPartiesOf(subscriber, subscribers.issuerNamed()).issuer;
                return renderer.render({
                    contract,
                    footer: invoiceFooterOf(issuer, configured, settings.invoicing?.footer ?? []),
                    // Required with a tax adapter, which invoicing requires.
                    timeZone: settings.timeZone!,
                    testOperation,
                });
            },
            // The tax adapter judges invoices; a confirmation is the contract's
            // own statement, checked by nobody but its renderer.
            check: async () => {},
            recipient: async (contract) =>
                (await subscribers.getById(contract.subscriberId)).invoiceEmail,
            send: async (contract, to, confirmation, { testOperation }) => {
                const documents: InvoiceDocument[] = [confirmation];
                const kept = await termsOf(contract);
                if (kept) {
                    documents.push({
                        content: kept.content,
                        mediaType: kept.mediaType,
                        fileName: kept.fileName,
                    });
                }
                await mail.deliverConfirmation({ contract, to, documents, testOperation });
            },
            marks: {
                find: (id) => confirmations.find(id),
                recordRendering: (id, rendering, { testOperation }) =>
                    confirmations.recordRendering(id, { ...rendering, testOperation }),
                replaceRendering: (id, rendering, replaced) =>
                    confirmations.replaceRendering(id, rendering, replaced),
                markArchived: (id, at, checksum) => confirmations.markArchived(id, at, checksum),
                claimDelivery: (id, at, staleBefore) =>
                    confirmations.claimDelivery(id, at, staleBefore),
                markDelivered: (id, delivery) => confirmations.markDelivered(id, delivery),
                releaseDelivery: (id, claimedAt) => confirmations.releaseDelivery(id, claimedAt),
                listAwaitingArchive: (page) => confirmations.listAwaitingConfirmation(page),
                listAwaitingDelivery: (page) => confirmations.listAwaitingDelivery(page),
            },
            archive: {
                store: (contractId, file) => archive.store({ ...file, contractId }),
                read: (contractId) => archive.read(contractId),
            },
            codes: {
                changed: CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_CHANGED,
                mismatch: CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_MISMATCH,
                noAddress: CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_NO_INVOICE_EMAIL,
            },
            actions: {
                held: 'CONTRACT_CONFIRMATION_HELD',
                rerendered: 'CONTRACT_CONFIRMATION_RERENDERED',
                mismatch: 'CONTRACT_CONFIRMATION_MISMATCH',
                deliveryHeld: 'CONTRACT_CONFIRMATION_DELIVERY_HELD',
                deliveryFailed: 'CONTRACT_CONFIRMATION_DELIVERY_FAILED',
            },
            fileParams: (contract) => ({ contractId: contract.id }),
            addressParams: (contract) => ({ subscriberId: contract.subscriberId }),
            audit,
        });
    }

    /**
     * Refuses to start beside an archive that would let a confirmation it
     * keeps be changed: what the subscriber was sent would be kept only until
     * somebody changed it, and nothing would say so.
     *
     * And without the installation's mark: each confirmation records whether
     * it is made in a test operation, as the mark says it, and without the mark
     * a test installation's confirmations would be recorded as live.
     */
    async onModuleInit(): Promise<void> {
        const problems: string[] = [];
        const problem = await this.archive.protectionProblem();
        if (problem) problems.push(problem);
        if (!this.marks) {
            problems.push(
                installationMarkNotWired(
                    'confirmations record whether they are made in a test operation',
                ),
            );
        }
        if (problems.length > 0) {
            throw new Error(`Contract confirmations cannot start:\n- ${problems.join('\n- ')}`);
        }
    }

    /** Renders and archives the confirmation of every contract due one and still waiting for it. */
    async archiveDue(now: Date): Promise<ArchivingRun> {
        return readAcrossTenants(this.rlsBypass, () => this.run.archiveDue(now));
    }

    /** Mails every archived confirmation not yet handed to the mail and held by no other run. */
    async deliverDue(): Promise<MailingRun> {
        return readAcrossTenants(this.rlsBypass, () => this.run.deliverDue());
    }

    /**
     * The archived confirmation of a contract, after checking it against the
     * checksum recorded when it was rendered. Refused with
     * `SUBSCRIPTION_CONTRACT_NOT_FOUND` (404) for no such contract,
     * `CONTRACT_CONFIRMATION_NOT_ARCHIVED` (409) for one with no archived
     * confirmation, and `CONTRACT_CONFIRMATION_MISMATCH` (409) for a file that
     * does not match — which is not handed out but written to the audit log
     * for the operator.
     */
    async confirmationOf(contractId: string): Promise<InvoiceDocument> {
        const found = await readAcrossTenants(this.rlsBypass, () => this.run.handOut(contractId));
        switch (found.kind) {
            case 'file':
                return found.file;
            case 'unknown':
                throw contractNotFound(contractId);
            case 'waiting':
                throw new ConflictException(
                    codedError(CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_NOT_ARCHIVED, {
                        contractId,
                    }),
                );
            case 'mismatch':
                throw new ConflictException(
                    codedError(CONTRACT_ERROR_CODES.CONTRACT_CONFIRMATION_MISMATCH, { contractId }),
                );
        }
    }

    /**
     * The subscriber's contracts — in force, superseded and ended, whichever
     * tenant each was for — the newest first, each with where its confirmation
     * stands (`SC-AUD-016`). Refused where there is no such subscriber.
     */
    async contractsOf(subscriberId: string): Promise<AdminSubscriberContracts> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const { contracts, standings } = await this.contractsAndStandingsOf(subscriberId);
            return { contracts: adminSubscriberContractsOf(contracts, standings, this.zone()) };
        });
    }

    /**
     * One of the subscriber's contracts as it was frozen (`SC-ADM-041`): its
     * lines with where each came from, the invoices issued under it, and
     * whether its archived confirmation still matches the checksum recorded
     * when it was rendered — checked here, by reading the file. Refused with
     * `SUBSCRIBER_NOT_FOUND` for no such subscriber, and with
     * `SUBSCRIPTION_CONTRACT_NOT_FOUND` for a contract that is not this
     * subscriber's, another subscriber's included.
     *
     * `sources` answers where a line's source stands in today's catalogue;
     * without one, no line says.
     */
    async dossierOf(
        subscriberId: string,
        contractId: string,
        sources: ContractSourceLookup | null,
    ): Promise<AdminSubscriberContractDossier> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const { subscriber, contracts, standings } =
                await this.contractsAndStandingsOf(subscriberId);
            const contract = contracts.find((candidate) => candidate.id === contractId);
            const view = adminSubscriberContractsOf(contracts, standings, this.zone()).find(
                (candidate) => candidate.id === contractId,
            );
            if (!contract || !view) throw contractNotFound(contractId);
            const standing = standings.find((candidate) => candidate.contractId === contractId);
            const fromCatalog = contract.lineItems.filter((line) => line.kind !== 'discount');
            const states = new Map<string, AdminContractSourceState | null>(
                await Promise.all(
                    fromCatalog.map(
                        async (line): Promise<[string, AdminContractSourceState | null]> => [
                            line.id,
                            sources ? await sources.stateOf(line) : null,
                        ],
                    ),
                ),
            );
            const issued = this.invoices ? await this.invoices.listBySubscriber(subscriber.id) : [];
            return adminContractDossierOf({
                contract,
                view,
                lines: adminContractLinesOf(contract, (line) => states.get(line.id) ?? null),
                invoices: adminContractInvoicesOf(issued, contract.id),
                integrity: await this.integrityOf(contract.id, standing),
            });
        });
    }

    private async contractsAndStandingsOf(subscriberId: string) {
        const subscriber = await this.subscribers.requireById(subscriberId);
        const contracts = await this.contracts.list({ subscriberId: subscriber.id });
        const standings = await this.confirmations.listStandings(
            contracts.map((contract) => contract.id),
        );
        return { subscriber, contracts, standings };
    }

    /**
     * Whether the contract's archived confirmation is the file recorded for it,
     * read the way its download reads it: a file that does not match is
     * written to the audit log once, as there.
     */
    private async integrityOf(
        contractId: string,
        standing: ContractConfirmationStanding | undefined,
    ): Promise<AdminContractIntegrity> {
        if (standing && confirmationStateOf(standing) === 'not-due') return 'not-due';
        const found = await this.run.handOut(contractId);
        switch (found.kind) {
            case 'file':
                return 'intact';
            case 'mismatch':
                return 'mismatch';
            case 'waiting':
                return 'waiting';
            case 'unknown':
                throw contractNotFound(contractId);
        }
    }

    /**
     * Whether the installation's mark says it is a test operation, read for a
     * confirmation's first rendering; a database nobody marked is live.
     */
    private async markSaysTestOperation(): Promise<boolean> {
        if (!this.marks) {
            throw new Error(
                'Confirmations cannot be made without the mark of the installation; the start refuses this.',
            );
        }
        await this.operations?.checkBeforeIssuing();
        return installationOperationOf(await this.marks.find()) === 'test';
    }

    private zone(): string {
        if (!this.timeZone) {
            throw new Error(
                "A contract's days are read in config/saas.yaml's timeZone, which invoicing " +
                    'requires and this installation does not name.',
            );
        }
        return this.timeZone;
    }
}

/** No contract `contractId`, or none the reader may see. */
export function contractNotFound(contractId: string): NotFoundException {
    return new NotFoundException(
        codedError(CONTRACT_ERROR_CODES.SUBSCRIPTION_CONTRACT_NOT_FOUND, { contractId }),
    );
}
