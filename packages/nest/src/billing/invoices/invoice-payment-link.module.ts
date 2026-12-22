import {
    BadGatewayException,
    type CanActivate,
    Controller,
    type DynamicModule,
    type ForwardReference,
    Inject,
    Module,
    Param,
    Post,
    Req,
    type Type,
} from '@nestjs/common';
import {
    INVOICE_ERROR_CODES,
    type AdminInvoicePaymentLink,
    type RlsBypassPort,
} from '@saasicat/core';

import { RLS_BYPASS_PORT_TOKEN } from '../../admin/admin.tokens.js';
import { UseRouteGuards } from '../../admin/use-route-guards.decorator.js';
import { WebAuditLogger } from '../../core/web-audit.js';
import { codedError } from '../../errors/coded-error.js';
import { AllowDuringMaintenance } from '../../maintenance/allow-during-maintenance.js';
import { InvoicePaymentLinkController } from './invoice-payment-link.controller.js';
import {
    InvoicePaymentLinkService,
    invoicePaymentLinkAudit,
} from './invoice-payment-link.service.js';

export interface InvoicePaymentLinkModuleOptions {
    /** The same chain the tenant routes of the administration run behind. */
    guards: Array<Type<CanActivate>>;
    /**
     * Must bring `InvoicePaymentLinkService` and `InvoicePaymentLinkUseService`
     * into scope — the module that already provides them, passed as the very
     * object the application imports.
     * The `RlsBypassPort` has to be visible too; `SaaSiCatModule` provides it
     * globally.
     */
    imports: Array<Type<unknown> | DynamicModule | Promise<DynamicModule> | ForwardReference>;
}

function buildInvoicePaymentLinkController(guards: Array<Type<CanActivate>>): Type {
    @Controller('admin')
    @AllowDuringMaintenance()
    @UseRouteGuards(...guards)
    class GeneratedInvoicePaymentLinkController {
        constructor(
            @Inject(InvoicePaymentLinkService)
            private readonly paymentLinks: InvoicePaymentLinkService,
            @Inject(WebAuditLogger)
            private readonly audit: WebAuditLogger,
            // Required: without it the reads would run in the request's
            // row-level scope, and an invoice a policy hides would read as none.
            @Inject(RLS_BYPASS_PORT_TOKEN)
            private readonly rlsBypass: RlsBypassPort,
        ) {}

        /**
         * Mails the subscriber a link to pay the invoice by (`SC-ADM-069`), and
         * records it in the audit log under the operator, a link whose mail was
         * not handed on included: that link exists, and its mail can still go out
         * late. The operator reads such a one as `PAYMENT_LINK_NOT_SENT` (502).
         * Without a second factor, because it moves no money and binds nobody.
         * The answer holds neither the link nor whom it went to.
         */
        @Post('invoices/:invoiceId/payment-link')
        send(
            @Param('invoiceId') invoiceId: string,
            @Req() request: unknown,
        ): Promise<AdminInvoicePaymentLink> {
            return this.rlsBypass.runWithBypass(async () => {
                const sent = await this.paymentLinks.send(
                    invoiceId,
                    this.audit.actorTagFromRequest(request),
                );
                const { entity, entityId, action, changes } = invoicePaymentLinkAudit(sent);
                await this.audit.logFromRequest(request, entity, entityId, action, changes);
                if (!sent.delivered) {
                    throw new BadGatewayException(
                        codedError(INVOICE_ERROR_CODES.PAYMENT_LINK_NOT_SENT, {
                            number: sent.invoice.number,
                        }),
                    );
                }
                return {
                    id: sent.link.id,
                    sentAt: sent.link.sentAt.toISOString(),
                    usableThrough: sent.usableThrough,
                    delivered: sent.delivered,
                };
            });
        }
    }

    return GeneratedInvoicePaymentLinkController;
}

/**
 * The operator's sending of a payment link, reached by the invoice's own id: its
 * tenant is deleted; and the public route a mailed link leads to, which none of
 * `guards` is in front of. Mounted together, so no link is mailed that leads
 * nowhere: where `config/saas.yaml#payments.invoicePaymentLink` says where a link
 * leads, and the application's mail and the store of the links are given.
 */
@Module({})
export class InvoicePaymentLinkModule {
    static forRoot(options: InvoicePaymentLinkModuleOptions): DynamicModule {
        return {
            module: InvoicePaymentLinkModule,
            imports: options.imports,
            providers: [WebAuditLogger],
            controllers: [
                buildInvoicePaymentLinkController(options.guards),
                InvoicePaymentLinkController,
            ],
        };
    }
}
