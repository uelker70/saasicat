import type { DynamicModule } from '@nestjs/common';

import { InvoiceCancellationModule } from '../../billing/invoices/invoice-cancellation.module.js';
import { InvoiceDocumentModule } from '../../billing/invoices/invoice-document.module.js';
import { InvoicePaymentLinkModule } from '../../billing/invoices/invoice-payment-link.module.js';
import { InvoiceWriteOffModule } from '../../billing/invoices/invoice-write-off.module.js';
import type { SaaSiCatModuleOptions } from '../module-options.js';

import { adminResourceGuards } from './admin-resources.js';
import { optionsOf, type CompositionContext } from './context.js';
import { servesSubscriberCredits } from './subscriber-credits.js';

/**
 * Whether the operator is offered an invoice's document and its cancellation:
 * the administration shows tenants and invoices are issued. The routes and the
 * capabilities that announce them all ask this, so none can exist without the
 * others; a cancellation needs the archived document (`SC-PRIC-095`).
 */
export function servesInvoiceDocuments(options: SaaSiCatModuleOptions): boolean {
    return Boolean(
        options.adminResources && optionsOf(options.tenantBilling).chargeJournal?.invoices,
    );
}

/**
 * Whether the operator is offered a tenant's contracts with their
 * confirmations, and the confirmation's download: wherever invoice documents
 * are, since invoices do not start without the confirmations.
 */
export function servesContractConfirmations(options: SaaSiCatModuleOptions): boolean {
    return (
        servesInvoiceDocuments(options) &&
        Boolean(optionsOf(options.tenantBilling).chargeJournal?.invoices?.confirmations)
    );
}

/**
 * Whether the operator is offered the write-off of what an invoice still owes
 * beside its cancellation: where, besides, what the collections bring is
 * recorded, since only that records what an invoice still owes. The route and
 * the capability that announces it both ask this.
 */
export function servesInvoiceWriteOffs(options: SaaSiCatModuleOptions): boolean {
    return servesInvoiceDocuments(options) && servesSubscriberCredits(options);
}

/**
 * What an application has to wire for the operator to mail a payment link, by
 * the option each is given in, and whether it is there: everything the write-off
 * beside it needs (`servesInvoiceWriteOffs`), the application's invoice mail, and
 * somewhere the links are kept.
 */
export function partsOfPaymentLinks(options: SaaSiCatModuleOptions): Record<string, boolean> {
    const invoices = optionsOf(options.tenantBilling).chargeJournal?.invoices;
    const stores = options.persistence?.entitlement;
    const wiring = 'tenantBilling.chargeJournal.invoices';
    return {
        adminResources: Boolean(options.adminResources),
        [wiring]: Boolean(invoices),
        [`${wiring}.collections`]: Boolean(invoices?.collections),
        [`${wiring}.payments or persistence.entitlement.subscriberPaymentRepository`]: Boolean(
            invoices?.payments ?? stores?.subscriberPaymentRepository,
        ),
        [`${wiring}.mail`]: Boolean(invoices?.mail),
        [`${wiring}.paymentLinks or persistence.entitlement.invoicePaymentLinkRepository`]: Boolean(
            invoices?.paymentLinks ?? stores?.invoicePaymentLinkRepository,
        ),
    };
}

/**
 * Whether payment links are served: where `config/saas.yaml` says where one
 * leads. Everything else they need is there then, or the start was refused
 * (`payments.requires-what-a-payment-link-needs`). The operator's route, the
 * public one a link leads to and the capability that announces them all ask
 * this (`SC-ADM-069`).
 */
export function servesInvoicePaymentLinks({
    options,
    catalog,
}: Pick<CompositionContext, 'options' | 'catalog'>): boolean {
    return (
        Boolean(catalog.payments?.invoicePaymentLink) &&
        Object.values(partsOfPaymentLinks(options)).every(Boolean)
    );
}

/**
 * The operator's download of an invoice's archived document, the
 * cancellation of an issued invoice with its preview, the write-off of what an
 * invoice still owes where payments are recorded, and the mailing of a link to
 * pay it by where the file says where one leads.
 *
 * Runs after `composeAdminResources` and `composeTenantBilling`, and imports
 * the modules they built rather than building its own: the invoices, the
 * renderer, the archive and the mail are tenant billing's, the tenant lookup
 * the administration's.
 */
export function composeInvoiceDocuments(ctx: CompositionContext): DynamicModule[] {
    const { adminResourcesModule, tenantBillingModule } = ctx.shared;
    if (!servesInvoiceDocuments(ctx.options) || !adminResourcesModule || !tenantBillingModule) {
        return [];
    }
    const applicationImports =
        optionsOf(ctx.options.adminResources).imports ?? ctx.options.imports ?? [];
    const guards = adminResourceGuards(ctx.options);
    return [
        InvoiceDocumentModule.forRoot({
            guards,
            // The administration's tenants too, which the contracts of one are read beside.
            imports: [adminResourcesModule, tenantBillingModule, ...applicationImports],
            // Required with invoices: the start refuses invoices without them.
            confirmations: servesContractConfirmations(ctx.options),
        }),
        InvoiceCancellationModule.forRoot({
            guards,
            imports: [adminResourcesModule, tenantBillingModule, ...applicationImports],
        }),
        ...(servesInvoiceWriteOffs(ctx.options)
            ? [
                  InvoiceWriteOffModule.forRoot({
                      guards,
                      imports: [adminResourcesModule, tenantBillingModule, ...applicationImports],
                  }),
              ]
            : []),
        ...(servesInvoicePaymentLinks(ctx)
            ? [
                  InvoicePaymentLinkModule.forRoot({
                      guards,
                      imports: [adminResourcesModule, tenantBillingModule, ...applicationImports],
                  }),
              ]
            : []),
    ];
}
