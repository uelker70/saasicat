import { describe, expect, test } from 'vitest';
import type { PlanChangePreviewIssueShape } from '@saasicat/ui-vue';

import { DEFAULT_I18N_DE, DEFAULT_I18N_EN } from '../../src/default-i18n.js';
import { issueSentence, refusalMessage } from '../../src/refusal-of.js';

// Two reasons a change cannot be confirmed are the tenant's to remove, in its
// billing details: an invoice address with gaps, and a case the tax adapter
// cannot work out. The tenant reads them as the billing details card says them
// — the empty fields by the card's names, and where to add them — never the
// operator's sentence about "the subscriber" and "the tax adapter", which is
// what the catalogue says. Every other reason reads as the catalogue says it.

const formatDate = (iso: string) => iso.slice(0, 10);

const incomplete = (missing: readonly string[]): PlanChangePreviewIssueShape => ({
    code: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
    message: "The subscriber's billing address is not complete yet.",
    params: { missing },
});
const TAX_REFUSED: PlanChangePreviewIssueShape = {
    code: 'TAX_TREATMENT_NOT_SUPPORTED',
    message: 'The tax adapter tax-de does not support this case: consumer abroad',
    params: { adapter: 'tax-de', reason: 'consumer abroad' },
};
const refused = (body: unknown) => Object.assign(new Error('422'), { body });

// @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
describe('an address with gaps', () => {
    test('names the empty fields as the billing details card does, and where to add them', () => {
        expect(
            issueSentence(incomplete(['addressLine1', 'city']), DEFAULT_I18N_DE, formatDate),
        ).toBe(
            'Ihre Rechnungsadresse ist noch nicht vollständig. Bitte ergänzen Sie unter „Rechnungsdaten“: Straße und Hausnummer, Ort.',
        );
    });

    test('in English', () => {
        expect(issueSentence(incomplete(['postalCode']), DEFAULT_I18N_EN, formatDate)).toBe(
            'Your billing address is not complete yet. Please add under “Billing details”: Postal code.',
        );
    });

    test('a field the card does not know is named by what the server sent, not left out', () => {
        expect(issueSentence(incomplete(['city', 'region']), DEFAULT_I18N_DE, formatDate)).toBe(
            'Ihre Rechnungsadresse ist noch nicht vollständig. Bitte ergänzen Sie unter „Rechnungsdaten“: Ort, region.',
        );
    });

    test('without the fields it names, the catalogue says it', () => {
        expect(issueSentence(incomplete([]), DEFAULT_I18N_EN, formatDate)).toBe(
            DEFAULT_I18N_EN.issueMessages.SUBSCRIBER_IDENTITY_INCOMPLETE,
        );
    });

    test('a write refused with it reads the same', () => {
        expect(
            refusalMessage(
                refused({
                    code: 'SUBSCRIBER_IDENTITY_INCOMPLETE',
                    params: { missing: ['country'] },
                }),
                DEFAULT_I18N_DE,
                formatDate,
                (amount) => String(amount),
            ),
        ).toBe(
            'Ihre Rechnungsadresse ist noch nicht vollständig. Bitte ergänzen Sie unter „Rechnungsdaten“: Land.',
        );
    });
});

// @requirement SC-PRIC-112 — What would refuse a confirmation for its tax is said before the tenant confirms
describe('a case the tax adapter cannot work out', () => {
    test('reads as the billing details card says it, without the adapter', () => {
        const sentence = issueSentence(TAX_REFUSED, DEFAULT_I18N_DE, formatDate);
        expect(sentence).toBe(
            'Für Ihren Fall können wir die Umsatzsteuer noch nicht berechnen (consumer abroad). Bitte melden Sie sich bei uns.',
        );
        expect(sentence).not.toContain('Steueradapter');
        expect(sentence).not.toContain('tax-de');
    });

    test('in English', () => {
        expect(issueSentence(TAX_REFUSED, DEFAULT_I18N_EN, formatDate)).toBe(
            'We cannot work out the VAT for your case yet (consumer abroad). Please get in touch with us.',
        );
    });
});

describe('every other reason', () => {
    test('reads as the catalogue says it', () => {
        expect(
            issueSentence(
                {
                    code: 'QUOTA_OVER_TARGET',
                    message: 'Current usage 11 exceeds the target limit 5.',
                    params: { used: '11', targetMax: 5, quotaKey: 'vehicles', planName: 'Basic' },
                },
                DEFAULT_I18N_EN,
                formatDate,
            ),
        ).toBe(
            'Current usage 11 exceeds the limit of 5 (vehicles) you would have on the Basic plan. Please reduce usage first.',
        );
    });
});
