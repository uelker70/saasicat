import { SUBSCRIBER_CONTACT_FIELDS } from '@saasicat/core';
import type { TenantBillingContactField } from '@saasicat/ui-vue';

/** The name the billing details card gives each contact field. */
export interface BillingContactLabelsI18n {
    billingDetailsAddressLine1: string;
    billingDetailsAddressLine2: string;
    billingDetailsPostalCode: string;
    billingDetailsCity: string;
    billingDetailsCountry: string;
    billingDetailsInvoiceEmail: string;
}

const LABEL_KEYS: Record<TenantBillingContactField, keyof BillingContactLabelsI18n> = {
    addressLine1: 'billingDetailsAddressLine1',
    addressLine2: 'billingDetailsAddressLine2',
    postalCode: 'billingDetailsPostalCode',
    city: 'billingDetailsCity',
    country: 'billingDetailsCountry',
    invoiceEmail: 'billingDetailsInvoiceEmail',
};

/** The label the billing details card shows `field` under. */
export function billingContactLabelOf(
    field: TenantBillingContactField,
    i18n: BillingContactLabelsI18n,
): string {
    return i18n[LABEL_KEYS[field]];
}

/**
 * The label of a field a server names by its key, so a sentence elsewhere
 * names it as the card does; the key itself where it names no field the card
 * knows, because a field left out would read as nothing missing.
 */
export function billingFieldNamed(name: string, i18n: BillingContactLabelsI18n): string {
    const field = SUBSCRIBER_CONTACT_FIELDS.find((known) => known === name);
    return field === undefined ? name : billingContactLabelOf(field, i18n);
}
