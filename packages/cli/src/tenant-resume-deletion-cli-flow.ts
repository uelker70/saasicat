// TenantResumeDeletionCliFlow — `<app> tenants resume-deletion`.
//
// Resumes a deletion that a run halted because part of the subscriber's
// commercial record was gone after a store erased (`SC-PRIV-031`). Nothing else
// resumes one, and it never goes on by itself:
//
//     <app> tenants resume-deletion <tenant-id>     # shows what is missing
//     <app> tenants resume-deletion <tenant-id> --apply --preview <digest>
//     <app> tenants resume-deletion <tenant-id> --apply --preview <digest> \
//         --accept-loss --reason "…"                # a loss that stays one
//
// The tenant is named by its id, as the run's log names it: its row in the
// application may be among what was erased already, so it is not looked up.
//
// Without `--apply` it writes nothing. `--apply` names the preview by its
// digest, so that a loss is accepted only as it was shown, and asks for the
// second factor (`SC-ADM-019`) and, against production, a confirmation, both
// before the platform is asked anything. What was typed goes to it as it is; it
// counts again, decides, and records the resumption in the audit log under the
// operator, and this flow adds nothing there.

import { Inject, Injectable, Optional } from '@nestjs/common';
import type {
    AdminTenantDeletionResumed,
    AdminTenantDeletionResumptionPreview,
    RlsBypassPort,
} from '@saasicat/core';
import { RLS_BYPASS_PORT_TOKEN, TenantDeletionResumeService } from '@saasicat/nest';

import { acrossTenants } from './across-tenants.js';
import { CliContextService } from './cli-context.service.js';
import { refusalsAsCliErrors } from './cli-refusals.js';
import { confirmedOperator } from './confirmed-operator.js';
import { deletionResumedText, resumptionPreviewText } from './tenant-resume-deletion-text.js';

export interface TenantResumeDeletionOptions {
    as?: string;
    yes?: boolean;
    /** Resume the deletion; without it nothing is written. */
    apply?: boolean;
    /** The digest of the preview that was looked at. */
    preview?: string;
    /** Accept that what the preview shows as missing stays missing. */
    acceptLoss?: boolean;
    /** Why the loss is accepted, in the operator's words. */
    reason?: string;
}

@Injectable()
export class TenantResumeDeletionCliFlow {
    constructor(
        @Inject(CliContextService) private readonly ctx: CliContextService,
        @Inject(TenantDeletionResumeService)
        private readonly resumptions: TenantDeletionResumeService,
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
    ) {}

    /**
     * What is missing of the halted deletion's commercial record, or why it
     * cannot be resumed (`refusal`). Writes nothing; asks for the operator's
     * identity and for neither the second factor nor a confirmation. Refused
     * with exit code 1 where no deletion of this tenant has begun, and 6 where
     * it has closed or is not halted.
     */
    async preview(
        tenantId: string,
        options: TenantResumeDeletionOptions,
    ): Promise<AdminTenantDeletionResumptionPreview> {
        await this.ctx.ensureSuperAdmin(this.ctx.resolveIdentity(options.as));
        return this.reaching(options, () => this.resumptions.preview(tenantId));
    }

    /**
     * Resumes the deletion as the options confirm it, with the second factor
     * and, against production, a confirmation, both before the platform is asked
     * anything: the next run goes on with it. Refused as the service refuses:
     * exit code 6 where it is not halted, a part is missing and not accepted, or
     * the preview stands no longer, 1 for an id nothing was begun under and for
     * a reason that cannot be kept.
     */
    async apply(
        tenantId: string,
        options: TenantResumeDeletionOptions,
    ): Promise<AdminTenantDeletionResumed> {
        const actor = await confirmedOperator(this.ctx, options);
        const confirmation = {
            previewDigest: options.preview,
            acceptLoss: options.acceptLoss,
            reason: options.reason,
        };
        return this.reaching(options, () => this.resumptions.resume(tenantId, confirmation, actor));
    }

    /** What the preview shows, for the terminal. */
    formatPreview(
        preview: AdminTenantDeletionResumptionPreview,
        options: TenantResumeDeletionOptions,
    ): string {
        return resumptionPreviewText(preview, options.as);
    }

    /** What was resumed, for the terminal. */
    formatResumed(resumed: AdminTenantDeletionResumed): string {
        return deletionResumedText(resumed);
    }

    /** Runs `act` across tenants, its refusals with the exit codes of a command. */
    private reaching<T>(options: TenantResumeDeletionOptions, act: () => Promise<T>): Promise<T> {
        return refusalsAsCliErrors(
            'TENANT_DELETION_REFUSED',
            () => acrossTenants(this.rlsBypass, act),
            (preview) =>
                // SAFETY: the one refusal of this service with a `preview` carries the answer
                // `preview` gives now (`TENANT_DELETION_PREVIEW_CHANGED`).
                this.formatPreview(preview as AdminTenantDeletionResumptionPreview, options),
        );
    }
}
