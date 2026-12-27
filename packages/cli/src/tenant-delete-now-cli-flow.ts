// TenantDeleteNowCliFlow — `<app> tenants delete-now`.
//
// Deletes a tenant with the operator's own hand: before its deletion day for a
// legal reason, or after it where only the platform still holds it: a pilot, a
// suspended tenant, or one whose change of plan is due and not made
// (`SC-ADM-075`):
//
//     <app> tenants delete-now weber                # shows what would be deleted
//     <app> tenants delete-now weber --apply --preview <digest> \
//         --name "Fahrschule Weber" --category abuse --reason "…"   # deletes it
//
// Without `--apply` it writes nothing: the preview is the command, and the
// deletion the second one, which the preview names with its digest. That holds
// the deletion to what was looked at (`SC-UI-017`): where anything of it has
// changed since, the command is refused and shows how it stands now.
//
// `--apply` asks for the second factor (`SC-ADM-019`) and, against production, a
// confirmation, both before the tenant is looked up. Whether the tenant may be
// deleted, and whether the name, the kind of reason and the reason hold, is the
// platform's to say: what was typed goes to it as it is. It records the
// deletion in the audit log under the operator; this flow adds nothing there.

import { Inject, Injectable, Optional } from '@nestjs/common';
import {
    installationZoneOf,
    type AdminTenantDeletionBegun,
    type AdminTenantDeletionPreview,
    type PlanCatalogSettings,
    type RlsBypassPort,
} from '@saasicat/core';
import {
    PLAN_CATALOG_SETTINGS_TOKEN,
    RLS_BYPASS_PORT_TOKEN,
    TenantOperatorDeletionService,
} from '@saasicat/nest';
import { AdminResourcesService } from '@saasicat/nest/platform';

import { acrossTenants } from './across-tenants.js';
import { CliContextService } from './cli-context.service.js';
import { refusalsAsCliErrors } from './cli-refusals.js';
import { confirmedOperator } from './confirmed-operator.js';
import { deleteNowPreviewText, deletionBegunText } from './tenant-delete-now-text.js';

export interface TenantDeleteNowOptions {
    as?: string;
    yes?: boolean;
    /** Delete the tenant; without it nothing is written. */
    apply?: boolean;
    /** The digest of the preview that was looked at. */
    preview?: string;
    /** The tenant's name, typed by the operator. */
    name?: string;
    /** The kind of reason, one of those the preview lists. */
    category?: string;
    /** The reason in the operator's words. */
    reason?: string;
}

@Injectable()
export class TenantDeleteNowCliFlow {
    constructor(
        @Inject(CliContextService) private readonly ctx: CliContextService,
        @Inject(AdminResourcesService) private readonly tenants: AdminResourcesService,
        @Inject(TenantOperatorDeletionService)
        private readonly deletions: TenantOperatorDeletionService,
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN)
        private readonly settings: Pick<PlanCatalogSettings, 'timeZone'>,
        @Optional()
        @Inject(RLS_BYPASS_PORT_TOKEN)
        private readonly rlsBypass: RlsBypassPort | null = null,
    ) {}

    /**
     * What deleting the tenant now would do, or why it cannot be deleted by hand
     * (`refusal`). Writes nothing; asks for the operator's identity, because it
     * reads a tenant's data, and for neither the second factor nor a
     * confirmation. Refused with exit code 1 where there is no such tenant, and
     * 4 where the application does not say what the tenant has to keep.
     */
    async preview(
        slug: string,
        options: TenantDeleteNowOptions,
    ): Promise<AdminTenantDeletionPreview> {
        await this.ctx.ensureSuperAdmin(this.ctx.resolveIdentity(options.as));
        return this.reaching(options, async () =>
            this.deletions.preview(await this.tenants.getTenantDetail(slug)),
        );
    }

    /**
     * Deletes the tenant as the options confirm it, with the second factor and,
     * against production, a confirmation, both before anything is looked up:
     * from then on nobody acts in the tenant, and the next run erases its data.
     * Refused as the service refuses: exit code 6 where the tenant cannot be
     * deleted by hand or the preview stands no longer, 4 where the application
     * does not answer, 1 for everything that was typed.
     */
    async apply(slug: string, options: TenantDeleteNowOptions): Promise<AdminTenantDeletionBegun> {
        const actor = await confirmedOperator(this.ctx, options);
        const confirmation = {
            previewDigest: options.preview,
            typedName: options.name,
            category: options.category,
            reason: options.reason,
        };
        return this.reaching(options, async () =>
            this.deletions.confirm(await this.tenants.getTenantDetail(slug), confirmation, actor),
        );
    }

    /** What the preview shows, for the terminal. */
    formatPreview(preview: AdminTenantDeletionPreview, options: TenantDeleteNowOptions): string {
        return deleteNowPreviewText(preview, { as: options.as, timeZone: this.timeZone });
    }

    /** What the deletion began, for the terminal. */
    formatBegun(slug: string, begun: AdminTenantDeletionBegun): string {
        return deletionBegunText(slug, begun, this.timeZone);
    }

    private get timeZone(): string {
        return installationZoneOf(this.settings);
    }

    /** Runs `act` across tenants, its refusals with the exit codes of a command. */
    private reaching<T>(options: TenantDeleteNowOptions, act: () => Promise<T>): Promise<T> {
        return refusalsAsCliErrors(
            'TENANT_DELETION_REFUSED',
            () => acrossTenants(this.rlsBypass, act),
            (preview) =>
                // SAFETY: the one refusal of this service with a `preview` carries the answer
                // `preview` gives now (`TENANT_DELETION_PREVIEW_CHANGED`).
                this.formatPreview(preview as AdminTenantDeletionPreview, options),
        );
    }
}
