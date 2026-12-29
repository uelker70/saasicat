// The deletion of a tenant the operator begins with their own hand: before its
// day and for a legal reason — abuse, an order from an authority, the tenant's
// own request (`SC-ADM-019`, `SC-ADM-020`) —, or from its day on where only the
// platform holds it: a pilot, a suspended tenant, one whose change of plan is
// due and not made, or one whose account cannot be read (`SC-ADM-075`). Nothing
// is charged for it first: what is not charged by then is given up with the
// tenant, which is why the run waits in the last two cases and only the operator
// may decide it.
//
// A deletion cannot be taken back, so it takes two steps. The preview says which
// tenant it is, the day its end announced, what holds the deletion, what its
// account comes to that nobody has charged yet and the deletion takes along
// (`SC-ADM-080`), what the tenant has to keep itself and whether it took its
// export, with a fingerprint of all of it; or why the tenant cannot be deleted
// by hand (`operatorDeletionRefusal`). The confirmation names that fingerprint,
// the tenant's name as typed, the kind of reason and its text. It is weighed
// anew, and what changed since the preview is refused with the preview as it
// stands.
//
// Confirming begins the deletion and erases nothing: it writes the record and
// closes the tenant for everybody, in the transaction the run begins one in
// (`beginDeletion`), and the next run erases store by store as it does on the
// day. Under that transaction's locks the tenant is weighed once more on what it
// reads itself. Whether the subscription is a pilot, whether a change of its plan
// is due, what its account comes to and what the tenant keeps are read just
// before it: the application answers them, at its own pace and on no transaction
// of the platform's. So is which downloads the export had; one taken in that
// moment is the tenant's gain and keeps nothing from being right. Where nothing
// holds the tenant any more on its day, nothing begins here: the next run takes
// it.
//
// The record names the operator by role and keeps their reason as written; who
// it was is the audit log's to say (`SC-PRIV-029`). Past the day it also says
// since when the deletion was held and by what: as a run first found it, or as
// the operator did by confirming where no run had.
//
// Platform-wide: runs inside `RlsBypassPort`, from a page and from the command
// line alike.

import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    Optional,
    ServiceUnavailableException,
} from '@nestjs/common';
import {
    TENANT_DELETION_ERROR_CODES,
    assertOneTenant,
    downloadBelongsToEnd,
    installationZoneOf,
    tenantsBeingDeleted,
    type AdminActor,
    type AdminTenantDeletionBegun,
    type AdminTenantDeletionPreview,
    type AdminTenantDeletionPreviewAllowed,
    type DeletionActorRole,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type SubscriberRepository,
    type SubscriptionContractRepository,
    type SubscriptionEndPort,
    type SubscriptionUsagePort,
    type TenantAccessHold,
    type TenantAccessHoldPort,
    type TenantDeletionRecord,
    type TenantDeletionRecordPort,
    type TenantEraser,
    type TenantKeepLine,
    type TenantKeepReportPort,
    type TransactionContext,
    type TransactionRunner,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { AdminAuditService } from '../../admin/admin-audit.service.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { codedError } from '../../errors/coded-error.js';
import { contractsBesideAnEnd } from '../../subscription-contract/contract-runs-from.js';
import { SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN } from '../../subscription-contract/subscription-contract.tokens.js';
import { referencesOf } from '../../tenant-access/hold-references.js';
import { TENANT_ACCESS_HOLDS_TOKEN } from '../../tenant-access/tenant-access.tokens.js';
import { SubscriberChargeService } from '../charges/subscriber-charge.service.js';
import { decidingEnds, type DecidingEnd } from '../deciding-end.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import {
    PENDING_PLAN_QUERY_PORT_TOKEN,
    SUBSCRIPTION_END_PORT_TOKEN,
    SUBSCRIPTION_USAGE_PORT_TOKEN,
    TENANT_DELETION_RECORD_PORT_TOKEN,
    TENANT_DELETION_SUBSCRIBERS_TOKEN,
    TENANT_DELETION_TRANSACTION_RUNNER_TOKEN,
    TENANT_ERASERS_TOKEN,
    TENANT_KEEP_REPORT_PORT_TOKEN,
    type PendingPlanQueryPort,
} from '../tenant-billing.tokens.js';
import {
    AccountReader,
    NOTHING_UNCHARGED,
    type AccountsWorkedOut,
} from './account-of-an-ended-tenant.js';
import { InstallationMarkService } from './installation-mark.service.js';
import { keepFailureCodeOf, whatATenantKeeps } from './keep-report.js';
import { confirmedPreview, previewChanged } from './operator-confirmation.js';
import {
    confirmedByOperator,
    type OperatorDeletionConfirmation,
} from './operator-deletion-confirmation.js';
import {
    heldPastDayAt,
    previewOf,
    refusedPreview,
    type At,
    type ReadBeside,
    type Standing,
    type TenantToDelete,
} from './operator-deletion-preview.js';
import { PilotReader } from './pilots-among-ends.js';
import { beginDeletion, type StandingUnderTheLock } from './tenant-deletion-beginning.js';
import { KEEP_REPORT_READ_TIMEOUT_MS } from './tenant-keep-reading.service.js';

/** What the audit log names a deletion under, as the run's entries do. */
const AUDITED_ENTITY = 'TenantDeletion';

/** The audit log's key for a deletion the operator began before its day. */
const BROUGHT_FORWARD = 'TENANT_DELETION_BROUGHT_FORWARD';

/** The audit log's key for a deletion the platform held past its day and the operator let go on. */
const RELEASED = 'TENANT_DELETION_RELEASED';

/** The operator in rows that outlive the tenant: by role, never by name (`SC-PRIV-029`). */
const OPERATOR_ROLE: DeletionActorRole = 'operator';

@Injectable()
export class TenantOperatorDeletionService {
    private readonly logger = new Logger('SaaSiCat.TenantDeletion');
    private readonly pilots: PilotReader;
    private readonly accounts: AccountReader;

    constructor(
        @Inject(TENANT_ERASERS_TOKEN) private readonly erasers: readonly TenantEraser[],
        @Inject(TENANT_KEEP_REPORT_PORT_TOKEN) private readonly keep: TenantKeepReportPort,
        @Inject(TENANT_DELETION_RECORD_PORT_TOKEN)
        private readonly records: Pick<TenantDeletionRecordPort, 'begin'>,
        @Inject(TENANT_DELETION_SUBSCRIBERS_TOKEN)
        private readonly subscribers: Pick<SubscriberRepository, 'findByTenantId'>,
        @Inject(TENANT_DELETION_TRANSACTION_RUNNER_TOKEN)
        private readonly transactions: TransactionRunner,
        @Inject(SUBSCRIPTION_END_PORT_TOKEN)
        private readonly ends: Pick<SubscriptionEndPort, 'listFor' | 'listExportDownloadsFor'>,
        @Inject(InstallationMarkService)
        private readonly marks: Pick<InstallationMarkService, 'verdict'>,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        @Inject(SUBSCRIPTION_USAGE_PORT_TOKEN)
        subscriptions: Pick<SubscriptionUsagePort, 'listByIds'>,
        // Absent only where tenant billing is wired by hand without
        // `SaaSiCatModule`. Whether a tenant's subscription ended cannot be
        // told then, so nothing is answered (`keptReasons`).
        @Optional()
        @Inject(TENANT_ACCESS_HOLDS_TOKEN)
        private readonly holds: Pick<
            TenantAccessHoldPort,
            'listAllOf' | 'lockOpen' | 'lockAllOf' | 'record'
        > | null = null,
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
        // Absent where the installation keeps no contracts.
        @Optional()
        @Inject(SUBSCRIPTION_CONTRACT_REPOSITORY_TOKEN)
        private readonly contracts: Pick<SubscriptionContractRepository, 'list'> | null = null,
        // Present where a run makes scheduled changes, which a due deletion then
        // waits for.
        @Optional()
        @Inject(PENDING_PLAN_QUERY_PORT_TOKEN)
        private readonly scheduledChanges: PendingPlanQueryPort | null = null,
        // Absent where the installation keeps no account of its subscribers.
        @Optional()
        @Inject(SubscriberChargeService)
        charges: AccountsWorkedOut | null = null,
    ) {
        this.pilots = new PilotReader(subscriptions, this.logger);
        this.accounts = new AccountReader(charges, this.logger);
    }

    /**
     * What the operator is shown of `tenant` before deleting it at `now`, or why
     * they cannot: a refusal is part of the answer, worded and coded as the
     * confirmation would be refused. Writes nothing. The application is asked
     * what the tenant keeps only where the deletion could begin; where it does
     * not answer there is no preview either, since the record of the deletion
     * carries those lines (`TENANT_DELETION_KEEP_NOT_ANSWERED`, `503`).
     */
    async preview(
        tenant: TenantToDelete,
        now: Date = new Date(),
    ): Promise<AdminTenantDeletionPreview> {
        assertOneTenant(tenant.id);
        const { preview } = await readAcrossTenants(this.rlsBypass, () =>
            this.weigh(tenant, this.at(now)),
        );
        return preview;
    }

    /**
     * Begins the deletion of `tenant` at `now` as `actor` confirmed it: from
     * then on nobody acts in the tenant, and the next run erases its data.
     *
     * Refused, with nothing written, in this order: where the tenant cannot be
     * deleted by hand (`409`, the preview's `refusal`); where the confirmation
     * names another preview than the one that stands
     * (`TENANT_DELETION_PREVIEW_CHANGED`, `409`, with the one that does as
     * `preview`); and where the name, the kind of reason or the reason does not
     * hold (`422`).
     */
    async confirm(
        tenant: TenantToDelete,
        confirmation: OperatorDeletionConfirmation,
        actor: AdminActor,
        now: Date = new Date(),
    ): Promise<AdminTenantDeletionBegun> {
        assertOneTenant(tenant.id);
        return readAcrossTenants(this.rlsBypass, async () => {
            const { record, confirmed } = await this.begin(tenant, confirmation, now);
            await this.audited(record, confirmed, actor);
            return {
                tenantId: record.tenantId,
                deletesOn: record.deletesOn,
                startedAt: record.startedAt.toISOString(),
            };
        });
    }

    private async begin(
        tenant: TenantToDelete,
        confirmation: OperatorDeletionConfirmation,
        now: Date,
    ): Promise<{ record: TenantDeletionRecord; confirmed: AdminTenantDeletionPreviewAllowed }> {
        const at = this.at(now);
        const { preview, standing, beside } = await this.weigh(tenant, at);
        const confirmed = confirmedPreview<AdminTenantDeletionPreviewAllowed>(
            preview,
            confirmation.previewDigest,
        );
        const byOperator = confirmedByOperator(confirmed, confirmation, now);
        const { keep } = confirmed;
        const { deciding, subscriber } = standing;
        // Both are among what refuses the operator, so a deletion that can be
        // confirmed has them.
        if (!deciding || !subscriber) {
            throw new Error('A deletion without an end or a subscriber was not refused.');
        }
        const outcome = await beginDeletion<never>(
            {
                transactions: this.transactions,
                holds: this.keptReasons(),
                ends: this.ends,
                records: this.records,
                erasers: this.erasers,
            },
            {
                ...deciding,
                subscriberId: subscriber.id,
                keep,
                now,
                foundPastDay: heldPastDayAt(confirmed, now),
                byOperator,
                recordedBy: OPERATOR_ROLE,
            },
            async (locked, tx) => {
                const underTheLock = await this.standingFrom(tenant.id, locked, tx);
                const found = { tenant, ...underTheLock, ...beside };
                confirmedPreview(previewOf(found, keep, at), confirmation.previewDigest);
                return null;
            },
        );
        if (outcome && 'begun' in outcome) return { record: outcome.begun, confirmed };
        // The end stands no longer, or another deletion of the tenant began
        // first. Whoever came first has committed, so what stands now says it.
        const { preview: since } = await this.weigh(tenant, at);
        if (since.refusal !== null) throw new ConflictException(since.refusal);
        throw previewChanged(since);
    }

    /** Weighs the deletion of `tenant` from what stands now, beside every transaction. */
    private async weigh(
        tenant: TenantToDelete,
        at: At,
    ): Promise<{ preview: AdminTenantDeletionPreview; standing: Standing; beside: ReadBeside }> {
        const standing = await this.standingNow(tenant.id);
        const before = await this.besideOf(standing.deciding, at);
        // Before the application is asked anything: where the deletion is
        // refused, nobody waits for an answer that changes nothing.
        const refused = refusedPreview({ tenant, ...standing, ...before }, at);
        if (refused) return { preview: refused, standing, beside: before };
        const keep = await this.keptBy(tenant.id);
        // Again: the application may have taken its time over the answer, and a
        // pilot may have been marked, a change of plan made or the export taken
        // meanwhile.
        const beside = await this.besideOf(standing.deciding, at);
        return {
            preview: previewOf({ tenant, ...standing, ...beside }, keep, at),
            standing,
            beside,
        };
    }

    private at(now: Date): At {
        return { now, timeZone: installationZoneOf(this.settings) };
    }

    /**
     * The store of the reasons tenants are held back for. Without one no
     * tenant's end could be told, and to answer that none is recorded would be
     * a guess about a deletion that cannot be taken back.
     */
    private keptReasons(): NonNullable<typeof this.holds> {
        if (!this.holds) {
            throw new Error(
                'Nothing keeps the reasons a tenant is held back, so whether its subscription ' +
                    'ended, and with it whether it can be deleted, cannot be told; ' +
                    'SaaSiCatModule provides them.',
            );
        }
        return this.holds;
    }

    private async standingNow(tenantId: string): Promise<Standing> {
        const reasons = await this.keptReasons().listAllOf(tenantId);
        const ends = await this.ends.listFor(referencesOf(reasons.filter(isOpen), 'ended'));
        return this.standingFrom(tenantId, { reasons, ends });
    }

    /** How `tenantId` stands by its `reasons` and `ends`, the rest read on `tx` where it is given. */
    private async standingFrom(
        tenantId: string,
        { reasons, ends }: StandingUnderTheLock,
        tx?: TransactionContext,
    ): Promise<Standing> {
        const open = reasons.filter(isOpen);
        const deciding = decidingEnds(open, ends).get(tenantId) ?? null;
        return {
            begun: tenantsBeingDeleted(open).has(tenantId),
            reasons,
            deciding,
            subscriber: await this.subscribers.findByTenantId(tenantId, tx),
            contracts: deciding && (await contractsBesideAnEnd(this.contracts, deciding.end, tx)),
        };
    }

    private async besideOf(deciding: DecidingEnd | null, at: At): Promise<ReadBeside> {
        const verdict = await this.marks.verdict();
        if (!deciding) return { verdict, ...NOTHING_OF_A_SUBSCRIPTION };
        const { end } = deciding;
        const areMadeByARun = this.scheduledChanges !== null;
        const readings = await this.pilots.readingsOf([end], { ...at, areMadeByARun });
        const uncharged = await this.accounts.unchargedOf(end.tenantId, at.now);
        const downloads = await this.ends.listExportDownloadsFor([end.subscriptionId]);
        return {
            verdict,
            pilot: readings.get(end.id) ?? { isPilot: null, changeDueSince: null },
            uncharged,
            downloads: downloads.filter(
                (download) =>
                    download.tenantId === end.tenantId && downloadBelongsToEnd(download, end),
            ),
        };
    }

    /**
     * What the application says `tenantId` keeps itself, or refused with
     * `TENANT_DELETION_KEEP_NOT_ANSWERED`. Only what a line is made of is passed
     * on: anything else an application adds is in no record, and could differ
     * from one answer to the next.
     */
    private async keptBy(tenantId: string): Promise<TenantKeepLine[]> {
        try {
            const keep = await whatATenantKeeps(this.keep, tenantId, KEEP_REPORT_READ_TIMEOUT_MS);
            return keep.map(({ category, count, labels }) => ({ category, count, labels }));
        } catch (error) {
            this.logger.error(
                `The TenantKeepReportPort did not say what tenant ${tenantId} keeps itself ` +
                    `(${keepFailureCodeOf(error)}), so the operator cannot delete it by hand now.`,
            );
            throw new ServiceUnavailableException(
                codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_KEEP_NOT_ANSWERED),
            );
        }
    }

    /**
     * Writes to the audit log that `actor` brought the deletion forward, or let
     * one go on that was held past its day: then with what held it as it was
     * `confirmed`, which need not be what a run had found first and the record
     * keeps. Best effort: the deletion has begun and cannot be taken back, so a
     * log that cannot be written must not answer the operator that it failed.
     */
    private async audited(
        record: TenantDeletionRecord,
        confirmed: AdminTenantDeletionPreviewAllowed,
        actor: AdminActor,
    ): Promise<void> {
        if (!this.audit) return;
        const { dayHasCome } = confirmed;
        const action = dayHasCome ? RELEASED : BROUGHT_FORWARD;
        const heldBy = confirmed.heldBy.map(({ reason }) => reason);
        try {
            await this.audit.log({
                actor,
                entity: AUDITED_ENTITY,
                entityId: record.id,
                action,
                changes: {
                    subscriptionId: record.subscriptionId,
                    deletesOn: record.deletesOn,
                    category: record.byOperator?.category ?? null,
                    ...(dayHasCome && { heldBy }),
                },
                tenantId: record.tenantId,
            });
        } catch (error) {
            this.logger.error(
                `The audit record of ${action} for tenant ${record.tenantId} could not ` +
                    'be written; its deletion has begun and stands.',
                error instanceof Error ? error.stack : String(error),
            );
        }
    }
}

/** What is read beside a tenant no end decides the deletion of: there is no subscription to read. */
const NOTHING_OF_A_SUBSCRIPTION: Omit<ReadBeside, 'verdict'> = {
    pilot: { isPilot: false, changeDueSince: null },
    uncharged: NOTHING_UNCHARGED,
    downloads: [],
};

const isOpen = (hold: TenantAccessHold): boolean => hold.liftedAt === null;
