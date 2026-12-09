// The tax a tenant is told an amount is charged at, before they confirm it.
//
// Every amount a change quotes is net (`SC-PRIC-056`); what comes on top is the
// treatment the tax adapter decides for the tenant's subscriber over the period
// the invoice will cover, asked the same way the invoice asks it. Where no
// adapter is bound the rate is the file's `vatRate`, which names no kind.
// Neither form carries the adapter's `note`: that sentence belongs on the
// contract and the invoice, worded for the document, not for the page.

import type { SubscriberErrorCode, TaxErrorCode } from './error-codes.js';
import type { SubscriberInvoiceAddressField } from './subscriber.types.js';
import type { TaxTreatmentKind } from './tax.types.js';

/**
 * The tax an amount the tenant confirms is charged at, as the server decides it
 * now:
 *
 * - `decided` — the tax adapter's treatment for the tenant's subscriber: its
 *   kind and its rate in per cent, `0` for every kind that charges no tax.
 * - `file` — no tax adapter is bound, and the rate is `vatRate` of
 *   `config/saas.yaml`.
 * - `undecided` — an adapter is bound and decides nothing yet: the fields of
 *   the invoice address still empty (`missing`), or the adapter's sentence
 *   where it supports no treatment for the subscriber (`refusal`). Both empty
 *   for a tenant that has no subscriber.
 */
export type QuotedTax =
    | { readonly basis: 'decided'; readonly kind: TaxTreatmentKind; readonly rate: number }
    | { readonly basis: 'file'; readonly rate: number }
    | {
          readonly basis: 'undecided';
          readonly missing: readonly SubscriberInvoiceAddressField[];
          readonly refusal: string | null;
      };

/**
 * What an answer about a change the tenant confirms states beside the amounts
 * it quotes net. Both are left out by a server that does not state them — an
 * older one, or one without the subscribers to decide them for.
 */
export interface QuotedTaxView {
    /** The tax the amounts are charged at, over the period the invoice for them covers. */
    readonly tax?: QuotedTax;
    /**
     * What is left to pay now (`dueNet`) with its tax: the gross the invoice for
     * it states, where it is charged now as one invoice of its own at a rate the
     * tax adapter decided above 0. Null where it is not — a credit set off
     * against it is on another invoice, nothing is charged now, the rate is 0 or
     * the file's, or the change is refused.
     */
    readonly dueGross?: number | null;
}

/**
 * The refusal a change meets for the tax of the subscriber its contract names,
 * worded as the write refuses it — the same code and the same values: the
 * invoice address still has gaps (`SUBSCRIBER_IDENTITY_INCOMPLETE`, `missing`),
 * or the tax adapter supports no treatment for the subscriber
 * (`TAX_TREATMENT_NOT_SUPPORTED`, `adapter` and `reason`).
 */
export interface QuotedTaxRefusal {
    readonly code: Extract<
        SubscriberErrorCode | TaxErrorCode,
        'SUBSCRIBER_IDENTITY_INCOMPLETE' | 'TAX_TREATMENT_NOT_SUPPORTED'
    >;
    /** English, from the shipped catalogue; a page resolves the code in its own language. */
    readonly message: string;
    readonly params: Readonly<Record<string, string | readonly string[]>>;
}

/**
 * `QuotedTaxView` for an answer that has no blockers of its own: beside the
 * tax, the refusal its confirmation meets for that tax, where the change ends
 * in a contract. Left out with `tax`.
 */
export interface QuotedTaxBlockersView extends QuotedTaxView {
    readonly blockers?: readonly QuotedTaxRefusal[];
}
