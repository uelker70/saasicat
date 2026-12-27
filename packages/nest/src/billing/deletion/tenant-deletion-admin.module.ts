import {
    Body,
    type CanActivate,
    Controller,
    type DynamicModule,
    type ForwardReference,
    Get,
    HttpCode,
    Inject,
    Module,
    Param,
    Post,
    Req,
    type Type,
} from '@nestjs/common';
import { IsOptional } from 'class-validator';
import type {
    AdminChangesNotMade,
    AdminSubscriberDeletions,
    AdminSubscriberShrink,
    AdminTenantDeletion,
    AdminTenantDeletionBegun,
    AdminTenantDeletionPreview,
    RlsBypassPort,
} from '@saasicat/core';

import { AdminResourcesService } from '../../admin/admin-resources.module.js';
import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { EnforceMfa } from '../../admin/enforce-mfa.decorator.js';
import { UseRouteGuards } from '../../admin/use-route-guards.decorator.js';
import { WebAuditLogger } from '../../core/web-audit.js';
import { AllowDuringMaintenance } from '../../maintenance/allow-during-maintenance.js';
import { ChangesNotMadeService } from '../changes-not-made.service.js';
import type { OperatorDeletionConfirmation } from './operator-deletion-confirmation.js';
import { SubscriberShrinkReadingService } from './subscriber-shrink-reading.service.js';
import { TenantDeletionReadingService } from './tenant-deletion-reading.service.js';
import { TenantOperatorDeletionService } from './tenant-operator-deletion.service.js';

/**
 * `POST admin/tenants/:slug/deletion` — what the operator confirms the deletion
 * of a tenant with (`SC-ADM-019`, `SC-ADM-020`).
 *
 * Declared and not judged: `TenantOperatorDeletionService` refuses each part
 * with a code of its own, whether or not the application installs a
 * `ValidationPipe`. `@IsOptional()` is what keeps one that strips undeclared
 * fields from dropping these, and `unknown` what keeps one that converts from
 * turning a number into a reason.
 */
export class DeleteTenantNowDto implements OperatorDeletionConfirmation {
    @IsOptional()
    previewDigest?: unknown;

    @IsOptional()
    typedName?: unknown;

    @IsOptional()
    category?: unknown;

    @IsOptional()
    reason?: unknown;
}

export interface TenantDeletionAdminModuleOptions {
    /** The same chain the tenant routes of the administration run behind. */
    guards: Array<Type<CanActivate>>;
    /**
     * Must bring `AdminResourcesService`, `TenantDeletionReadingService`,
     * `TenantOperatorDeletionService`, `SubscriberShrinkReadingService` and
     * `ChangesNotMadeService` into scope — the modules that already provide
     * them, passed as the very objects the application imports, so that no
     * adapter is built a second time. The
     * `RlsBypassPort` and the second factor have to be visible too;
     * `SaaSiCatModule` provides them globally.
     */
    imports: Array<Type<unknown> | DynamicModule | Promise<DynamicModule> | ForwardReference>;
}

function buildTenantDeletionAdminController(guards: Array<Type<CanActivate>>): Type {
    @Controller('admin')
    @AllowDuringMaintenance()
    @UseRouteGuards(...guards)
    class GeneratedTenantDeletionAdminController {
        constructor(
            @Inject(AdminResourcesService)
            private readonly tenants: AdminResourcesService,
            @Inject(TenantDeletionReadingService)
            private readonly deletions: TenantDeletionReadingService,
            @Inject(TenantOperatorDeletionService)
            private readonly byOperator: TenantOperatorDeletionService,
            @Inject(SubscriberShrinkReadingService)
            private readonly shrinks: SubscriberShrinkReadingService,
            @Inject(ChangesNotMadeService)
            private readonly changes: ChangesNotMadeService,
            @Inject(WebAuditLogger)
            private readonly audit: WebAuditLogger,
            // Required rather than optional: a deletion is read across
            // tenants, and in the request's row-level scope a record a policy
            // hides would read as a deletion that never began. Missing, the
            // module does not start.
            @Inject(RLS_BYPASS_PORT_TOKEN)
            private readonly rlsBypass: RlsBypassPort,
        ) {}

        /**
         * Where the tenant's deletion stands, with its record once begun; null
         * where none has begun and no end decides one. Answers only while the
         * application has the tenant: after the deletion the subscriber's
         * record carries it.
         */
        @Get('tenants/:slug/deletion')
        deletionOf(@Param('slug') slug: string): Promise<{ deletion: AdminTenantDeletion | null }> {
            return this.rlsBypass.runWithBypass(async () => {
                const tenant = await this.tenants.getTenantDetail(slug);
                return { deletion: await this.deletions.ofTenant(tenant.id, new Date()) };
            });
        }

        /**
         * What deleting the tenant now would do and what the confirmation
         * names, or why the operator cannot: before its day, and on it or
         * later where only the platform holds it. Writes nothing.
         */
        @Post('tenants/:slug/deletion/preview')
        @HttpCode(200)
        previewDeletion(@Param('slug') slug: string): Promise<AdminTenantDeletionPreview> {
            return this.rlsBypass.runWithBypass(async () =>
                this.byOperator.preview(await this.tenants.getTenantDetail(slug), new Date()),
            );
        }

        /**
         * Begins the deletion of the tenant as the operator confirmed it, with
         * the second factor (`SC-ADM-019`): from then on nobody acts in it, and
         * the next run erases its data. A lock for maintenance keeps no
         * operator from confirming, but it keeps the run, so what is confirmed
         * under one is erased after it.
         */
        @Post('tenants/:slug/deletion')
        @HttpCode(200)
        @EnforceMfa()
        deleteNow(
            @Param('slug') slug: string,
            @Body() body: DeleteTenantNowDto,
            @Req() request: unknown,
        ): Promise<AdminTenantDeletionBegun> {
            return this.rlsBypass.runWithBypass(async () =>
                this.byOperator.confirm(
                    await this.tenants.getTenantDetail(slug),
                    // A request without a body hands over none, and where no
                    // pipe makes an empty one of it, it is refused as that.
                    body ?? {},
                    this.audit.actorFromRequest(request),
                    new Date(),
                ),
            );
        }

        /**
         * Which changes of the tenant's plan are due and were not made
         * (`SC-ADM-076`); empty where none is, and while a run may still be to
         * come. Names no error a run met, which is the audit log's to hold.
         */
        @Get('tenants/:slug/changes-not-made')
        changesNotMadeOf(@Param('slug') slug: string): Promise<AdminChangesNotMade> {
            return this.rlsBypass.runWithBypass(async () => {
                const tenant = await this.tenants.getTenantDetail(slug);
                return { changesNotMade: await this.changes.ofTenant(tenant.id, new Date()) };
            });
        }

        /** Every deletion of the subscriber's tenants, also of those the application no longer has. */
        @Get('subscribers/:id/deletions')
        deletionsOf(@Param('id') id: string): Promise<AdminSubscriberDeletions> {
            return this.rlsBypass.runWithBypass(() => this.deletions.ofSubscriber(id, new Date()));
        }

        /**
         * What the subscriber still keeps once its tenants are gone and why,
         * with every reduction recorded of it.
         */
        @Get('subscribers/:id/shrink')
        shrinkOf(@Param('id') id: string): Promise<AdminSubscriberShrink> {
            return this.rlsBypass.runWithBypass(() => this.shrinks.ofSubscriber(id, new Date()));
        }
    }

    return GeneratedTenantDeletionAdminController;
}

/**
 * The operator's view of a tenant's deletion, on the tenant's page and in its
 * subscriber's record (`SC-ADM-063`), and of what the subscriber keeps after
 * it, with the deletion the operator begins with their own hand (`SC-ADM-020`).
 * Beside it, which changes of the tenant's plan are due and were not made
 * (`SC-ADM-076`), which a deletion waits for. Mounted where the platform shows the administration's tenants and records the
 * ends of their subscriptions.
 */
@Module({})
export class TenantDeletionAdminModule {
    static forRoot(options: TenantDeletionAdminModuleOptions): DynamicModule {
        return {
            module: TenantDeletionAdminModule,
            imports: options.imports,
            providers: [WebAuditLogger],
            controllers: [buildTenantDeletionAdminController(options.guards)],
        };
    }
}
