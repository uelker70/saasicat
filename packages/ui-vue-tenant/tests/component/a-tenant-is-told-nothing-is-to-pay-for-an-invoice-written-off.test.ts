import { describe, expect, test } from 'vitest';
import type { TenantInvoice } from '@saasicat/core';

import { defaultTenantPlanSectionI18n } from '../../src/default-i18n';
import { invoiceRowsOf } from '../../src/tenant-billing-section/invoice-rows';

// An invoice the operator keeps written off reads in the tenant's list as one
// for which nothing is to be paid: the sentence names no amount, no day and no
// reason, and does not say that it was written off.

const FORMATS = {
    formatDate: (iso: string) => `[${iso.slice(0, 10)}]`,
    formatCurrency: (amount: number) => `€${amount.toFixed(2)}`,
};

const WRITTEN_OFF: TenantInvoice = {
    id: 'i-1',
    number: 'R-2026-00412',
    issueDate: '2026-06-01',
    servicePeriod: { from: '2026-06-01', until: '2026-06-30' },
    dueDate: '2026-06-15',
    totalGross: 59,
    currency: 'EUR',
    issuer: { legalName: 'Systemhaus Nord GmbH' },
    correction: null,
    cancelledBy: null,
    replacedBy: null,
    payment: { kind: 'written-off', on: '2026-12-10', amount: 39 },
    testOperation: false,
    documentArchived: true,
};

describe('an invoice written off, in the tenant’s list', () => {
    for (const [locale, sentence, writtenOff] of [
        ['de', 'Für diese Rechnung ist nichts zu zahlen.', 'ausgebucht'],
        ['en', 'There is nothing to pay for this invoice.', 'written off'],
    ] as const) {
        test(`says in ${locale} that nothing is to pay, and nothing more`, () => {
            const [row] = invoiceRowsOf(
                [WRITTEN_OFF],
                defaultTenantPlanSectionI18n(locale),
                FORMATS,
            );

            expect(row?.payment).toBe(sentence);
            expect(row?.payment.toLowerCase()).not.toContain(writtenOff);
            expect(row?.payment).not.toMatch(/39|2026|€/);
        });
    }
});
