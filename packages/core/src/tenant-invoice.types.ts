// What a tenant's users holding the billing permission read of their
// subscription's invoices and contract confirmations (`SC-UI-022`,
// `SC-UI-024`): every invoice of their subscriber, an earlier tenant's joined
// into it included, with where it stands; and the confirmations beside them.
// Every day is the installation's, named by the server (`SC-UI-028`).

import type { InvoicePaymentStanding, InvoiceReference } from './invoice-standing.js';
import type { SubscriptionInvoiceCorrectionKind } from './subscription-invoice.types.js';
import type { CalendarDay } from './zoned-day.js';

/** How many invoices one page of a tenant's list holds. */
export const TENANT_INVOICE_PAGE_SIZE = 50;

/**
 * Where an invoice's payment stands, as its tenant reads it: as the operator's
 * record reads it (`InvoicePaymentStanding`), but that an invoice of which
 * nothing else is pursued because it is written off is one for which there is
 * `nothing-to-pay` — no amount, no day, no reason. The claim stands in law; the
 * Systemhaus explains no waiver, so a page an integrator builds from this
 * answer cannot name one either (`SC-PRIC-125`). An invoice written off in part
 * names in `owed` what its tenant is still asked to pay. That this is less than
 * the unpaid rest can be read from the total beside it, and is not explained.
 */
export type TenantInvoicePaymentStanding =
    Exclude<InvoicePaymentStanding, { kind: 'written-off' }> | { kind: 'nothing-to-pay' };

/** One invoice of the tenant's subscription, as its list shows it. */
export interface TenantInvoice {
    id: string;
    number: string;
    issueDate: CalendarDay;
    /** The first and the last day its charges cover. */
    servicePeriod: { from: CalendarDay; until: CalendarDay };
    dueDate: CalendarDay;
    totalGross: number;
    currency: string;
    /** Who issued it, by the legal name the invoice names (`SC-UI-022`). */
    issuer: { legalName: string };
    /** What it corrects, on a cancellation invoice or a replacement; `null` otherwise. */
    correction: { kind: SubscriptionInvoiceCorrectionKind; of: InvoiceReference } | null;
    cancelledBy: InvoiceReference | null;
    replacedBy: InvoiceReference | null;
    /** Where its payment stands; `null` for an invoice cancelled, a cancellation invoice and one of nothing. */
    payment: TenantInvoicePaymentStanding | null;
    /**
     * Whether it was issued in a test operation, and is no invoice for VAT
     * purposes; its list names it a test (`SC-UI-029`).
     */
    testOperation: boolean;
    /**
     * Whether its document is archived and can be downloaded; until then the
     * invoice is listed and its download is not offered (`SC-AUD-014`).
     */
    documentArchived: boolean;
}

/** One page of the tenant's invoices, the newest first; `next` continues it, `null` at the end. */
export interface TenantInvoicePage {
    invoices: TenantInvoice[];
    next: string | null;
}

/** One contract of the tenant's subscription whose conclusion or change is confirmed. */
export interface TenantContractConfirmation {
    contractId: string;
    /** The day the contract was concluded, or the change made, it confirms. */
    concludedOn: CalendarDay;
    /** The first day it is in force. */
    firstDay: CalendarDay;
    /** The title of the plan it was concluded on, as frozen; `null` for a contract without a plan line. */
    planTitle: string | null;
    /** Whether the confirmation is archived and can be downloaded; until then it is being made. */
    archived: boolean;
    /**
     * Whether it was made in a test operation, and confirms no contract; its
     * list names it a test (`SC-UI-029`). `null` until it is first rendered.
     */
    testOperation: boolean | null;
}

/** The tenant's contract confirmations, the newest first. */
export interface TenantContractConfirmations {
    confirmations: TenantContractConfirmation[];
}
