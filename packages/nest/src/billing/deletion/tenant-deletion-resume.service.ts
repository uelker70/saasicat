// The operator resumes a deletion that was halted because part of its
// subscriber's commercial record was gone after a store erased (`SC-PRIV-031`).
// Invoices and payments have to be kept for years, so no run goes on with such a
// deletion by itself. The operator puts back what is missing and resumes it; or
// they know why it is missing, write that down, and accept exactly the loss they
// were shown.
//
// The preview says what is missing: the record as it was before the first store
// erased, or as the operator accepted it last, beside the record as it is
// counted now. Resuming names the fingerprint of that preview and counts anew:
// what changed since is refused with the preview as it stands, so nobody accepts
// a loss they did not see. The loss accepted and its reason stay on the record of
// the deletion, beside the counts of before and beside every loss accepted
// earlier, for whoever has to show one day why a document is gone. Who resumed it
// is the audit log's to say (`SC-PRIV-029`).
//
// Nothing is erased here: the next run claims the deletion and goes on with the
// next store. It counts against what the operator accepted, so a further loss
// halts the deletion again.
//
// A tenant is named by its id and not by its slug: the store that erases the
// tenant's own row may have done so before the deletion was halted, and the
// application finds no tenant by its slug then.
//
// Platform-wide: runs inside `RlsBypassPort`. Counted outside it, a commercial
// record that row-level security hides would look lost.

import {
    ConflictException,
    Inject,
    Injectable,
    Logger,
    NotFoundException,
    Optional,
} from '@nestjs/common';
import {
    TENANT_DELETION_ERROR_CODES,
    dayInZone,
    installationZoneOf,
    withDays,
    type AdminActor,
    type AdminTenantDeletionResumed,
    type AdminTenantDeletionResumptionPreview,
    type AdminTenantDeletionResumptionPreviewAllowed,
    type PlanCatalogSettings,
    type RlsBypassPort,
    type TenantDeletionRecordPort,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { AdminAuditService } from '../../admin/admin-audit.service.js';
import { readAcrossTenants } from '../../admin/read-across-tenants.js';
import { codedError } from '../../errors/coded-error.js';
import { PLAN_CATALOG_SETTINGS_TOKEN } from '../plan-catalog.module.js';
import { TENANT_DELETION_RECORD_PORT_TOKEN } from '../tenant-billing.tokens.js';
import { InstallationMarkService } from './installation-mark.service.js';
import { confirmedPreview, previewChanged } from './operator-confirmation.js';
import {
    acceptedLoss,
    resumptionPreviewOf,
    type DeletionResumptionConfirmation,
    type HaltedDeletion,
} from './tenant-deletion-resumption.js';

/** What the audit log names a deletion under, as the run's entries do. */
const AUDITED_ENTITY = 'TenantDeletion';

/** The audit log's key for a halted deletion the operator resumed. */
const RESUMED = 'TENANT_DELETION_RESUMED';

@Injectable()
export class TenantDeletionResumeService {
    private readonly logger = new Logger('SaaSiCat.TenantDeletion');

    constructor(
        @Inject(TENANT_DELETION_RECORD_PORT_TOKEN)
        private readonly records: Pick<
            TenantDeletionRecordPort,
            'findForTenants' | 'countCommercialRecord' | 'resume'
        >,
        @Inject(InstallationMarkService)
        private readonly marks: Pick<InstallationMarkService, 'verdict'>,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
        @Optional()
        @Inject(AdminAuditService)
        private readonly audit: AdminAuditService | null = null,
    ) {}

    /**
     * What is missing of the commercial record of the halted deletion of
     * `tenantId`, counted now. Where the installation's mark keeps it from being
     * resumed, that is part of the answer as `refusal`. Writes nothing.
     *
     * Refused where there is no halted deletion to show: `404` where none of
     * this tenant has begun (`TENANT_DELETION_NOT_FOUND`), `409` where it has
     * closed (`TENANT_DELETION_CLOSED`) or is not halted
     * (`TENANT_DELETION_NOT_HALTED`).
     */
    async preview(tenantId: string): Promise<AdminTenantDeletionResumptionPreview> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const { preview } = await this.weigh(tenantId);
            return preview;
        });
    }

    /**
     * Resumes the halted deletion of `tenantId` at `now` as `actor` confirmed it:
     * the next run goes on with it, counting against the loss accepted here.
     *
     * Refused, with nothing written, in this order: where there is no halted
     * deletion, as for the preview; where the installation's mark holds it
     * (`409`, the preview's `refusal`); where the confirmation names another
     * preview than the one that stands (`TENANT_DELETION_PREVIEW_CHANGED`,
     * `409`, with the one that does as `preview`); where parts are missing and
     * the loss is not accepted, or accepted although nothing is missing (`409`);
     * and where the reason of a loss accepted cannot be kept (`422`).
     */
    async resume(
        tenantId: string,
        confirmation: DeletionResumptionConfirmation,
        actor: AdminActor,
        now: Date = new Date(),
    ): Promise<AdminTenantDeletionResumed> {
        return readAcrossTenants(this.rlsBypass, async () => {
            const { deletion, preview } = await this.weigh(tenantId);
            const confirmed = confirmedPreview<AdminTenantDeletionResumptionPreviewAllowed>(
                preview,
                confirmation.previewDigest,
            );
            const lossAccepted = acceptedLoss(confirmed, confirmation);
            const { at: haltedAt } = deletion.lastFailure;
            if (!(await this.records.resume(deletion.id, haltedAt, now, lossAccepted))) {
                // Somebody else resumed it first, and a run may have halted it
                // again since. Whoever did has committed, so what stands now
                // says which.
                const { preview: since } = await this.weigh(tenantId);
                if (since.refusal !== null) throw new ConflictException(since.refusal);
                throw previewChanged(since);
            }
            await this.audited(deletion, confirmed, actor);
            return {
                tenantId: deletion.tenantId,
                ...withDays({ at: now.toISOString(), lossAccepted }, ['at'], this.timeZone),
            };
        });
    }

    private get timeZone(): string {
        return installationZoneOf(this.settings);
    }

    /** The halted deletion of `tenantId` and its preview, its commercial record counted now. */
    private async weigh(
        tenantId: string,
    ): Promise<{ deletion: HaltedDeletion; preview: AdminTenantDeletionResumptionPreview }> {
        const deletion = await this.haltedDeletionOf(tenantId);
        const counted = await this.records.countCommercialRecord(deletion.subscriberId);
        const verdict = await this.marks.verdict();
        return {
            deletion,
            preview: resumptionPreviewOf(deletion, counted, verdict, this.timeZone),
        };
    }

    private async haltedDeletionOf(tenantId: string): Promise<HaltedDeletion> {
        const [deletion] = await this.records.findForTenants([tenantId]);
        if (!deletion) {
            throw new NotFoundException(
                codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_NOT_FOUND, { tenantId }),
            );
        }
        const { halt, lastFailure, closedAt } = deletion;
        if (closedAt) {
            const closedOn = dayInZone(closedAt, this.timeZone);
            throw new ConflictException({
                ...codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_CLOSED, {
                    tenantId,
                    closedOn,
                }),
                dayParams: ['closedOn'],
            });
        }
        if (halt === null) {
            throw new ConflictException(
                codedError(TENANT_DELETION_ERROR_CODES.TENANT_DELETION_NOT_HALTED, { tenantId }),
            );
        }
        // `recordFailure` keeps a halt only with its failure, and the failure
        // is what a resumption names the halt by.
        if (lastFailure === null) {
            throw new Error(
                `The halted deletion of tenant ${tenantId} has no failure that halted it.`,
            );
        }
        return { ...deletion, halt, lastFailure };
    }

    /**
     * Writes to the audit log that `actor` resumed `deletion`, with what was
     * missing as they `confirmed` it: nothing where the commercial record was
     * whole again. Best effort: the deletion is resumed and the next run takes
     * it, so a log that cannot be written must not answer that it failed.
     */
    private async audited(
        deletion: HaltedDeletion,
        { halt, store, lost }: AdminTenantDeletionResumptionPreviewAllowed,
        actor: AdminActor,
    ): Promise<void> {
        if (!this.audit) return;
        const { id, tenantId, subscriptionId, deletesOn } = deletion;
        try {
            await this.audit.log({
                actor,
                entity: AUDITED_ENTITY,
                entityId: id,
                action: RESUMED,
                changes: { subscriptionId, deletesOn, halt, store, lost: [...lost] },
                tenantId,
            });
        } catch (error) {
            this.logger.error(
                `The audit record of ${RESUMED} for tenant ${tenantId} could not be written; ` +
                    'its deletion is resumed, and the next run goes on with it.',
                error instanceof Error ? error.stack : String(error),
            );
        }
    }
}
