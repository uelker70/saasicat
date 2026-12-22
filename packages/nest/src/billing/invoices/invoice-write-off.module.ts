import {
    Body,
    type CanActivate,
    Controller,
    type DynamicModule,
    type ForwardReference,
    HttpCode,
    Inject,
    Module,
    Param,
    Post,
    Req,
    type Type,
} from '@nestjs/common';
import { IsOptional } from 'class-validator';
import {
    type AdminWrittenOffInvoice,
    type InvoiceWriteOffRequest,
    type RlsBypassPort,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { EnforceMfa } from '../../admin/enforce-mfa.decorator.js';
import { UseRouteGuards } from '../../admin/use-route-guards.decorator.js';
import { WebAuditLogger } from '../../core/web-audit.js';
import { AllowDuringMaintenance } from '../../maintenance/allow-during-maintenance.js';
import {
    InvoiceWriteOffService,
    type WrittenOffInvoice,
    invoiceWriteOffAudit,
} from './invoice-write-off.service.js';

/**
 * `POST admin/invoices/:invoiceId/write-off` — what the operator gives a
 * write-off (`SC-ADM-064`). Both fields are declared and not judged: the
 * write-off settles them itself — the reason present, of one line, at most
 * `INVOICE_WRITE_OFF_REASON_MAX_LENGTH` once trimmed, refused with
 * `SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID`; the amount shown nothing
 * but what the invoice owes now to the cent, refused with
 * `SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED` — whether or not the
 * application installs a `ValidationPipe`, and however it converts.
 */
export class WriteOffInvoiceDto implements InvoiceWriteOffRequest {
    @IsOptional()
    reason!: string;

    @IsOptional()
    shownOwed!: number;
}

export interface InvoiceWriteOffModuleOptions {
    /** The same chain the tenant routes of the administration run behind. */
    guards: Array<Type<CanActivate>>;
    /**
     * Must bring `InvoiceWriteOffService` into scope — the module that
     * already provides it, passed as the very object the application imports.
     * The `RlsBypassPort` and the second factor have to be visible too;
     * `SaaSiCatModule` provides them globally.
     */
    imports: Array<Type<unknown> | DynamicModule | Promise<DynamicModule> | ForwardReference>;
}

/** The answer of a write-off: what the operator's record shows of the entry. */
function answerOf({
    invoice,
    entry,
    withdrawnCollections,
}: WrittenOffInvoice): AdminWrittenOffInvoice {
    return {
        invoiceId: invoice.id,
        number: invoice.number,
        entry: {
            id: entry.id,
            kind: entry.kind,
            amount: entry.amount,
            day: entry.day,
            reason: entry.reason,
            occasion: entry.occasion,
        },
        withdrawnCollections,
    };
}

function buildInvoiceWriteOffController(guards: Array<Type<CanActivate>>): Type {
    @Controller('admin')
    @AllowDuringMaintenance()
    @UseRouteGuards(...guards)
    class GeneratedInvoiceWriteOffController {
        constructor(
            @Inject(InvoiceWriteOffService)
            private readonly writeOffs: InvoiceWriteOffService,
            @Inject(WebAuditLogger)
            private readonly audit: WebAuditLogger,
            // Required: without it the reads would run in the request's
            // row-level scope, and an invoice a policy hides would read as none.
            @Inject(RLS_BYPASS_PORT_TOKEN)
            private readonly rlsBypass: RlsBypassPort,
        ) {}

        /**
         * Writes off what the invoice still owes, with the second factor
         * (`SC-ADM-064`), and records it in the audit log under the operator
         * with its reason. Keyed by the invoice alone: its tenant is deleted.
         */
        @Post('invoices/:invoiceId/write-off')
        @HttpCode(200)
        @EnforceMfa()
        writeOff(
            @Param('invoiceId') invoiceId: string,
            @Body() body: WriteOffInvoiceDto,
            @Req() request: unknown,
        ): Promise<AdminWrittenOffInvoice> {
            return this.rlsBypass.runWithBypass(async () => {
                const written = await this.writeOffs.writeOff(
                    invoiceId,
                    body,
                    this.audit.actorTagFromRequest(request),
                );
                const { entity, entityId, action, changes } = invoiceWriteOffAudit(written);
                await this.audit.logFromRequest(request, entity, entityId, action, changes);
                return answerOf(written);
            });
        }
    }

    return GeneratedInvoiceWriteOffController;
}

/**
 * The operator's write-off of what an invoice still owes, reached by the
 * invoice's own id. Mounted where the platform shows tenants and records what
 * invoices' collections brought: only there does anything record what an
 * invoice still owes.
 */
@Module({})
export class InvoiceWriteOffModule {
    static forRoot(options: InvoiceWriteOffModuleOptions): DynamicModule {
        return {
            module: InvoiceWriteOffModule,
            imports: options.imports,
            providers: [WebAuditLogger],
            controllers: [buildInvoiceWriteOffController(options.guards)],
        };
    }
}
