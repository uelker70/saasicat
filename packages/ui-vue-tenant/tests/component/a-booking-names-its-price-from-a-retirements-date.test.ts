// @requirement SC-SUB-062 — A retirement names what each add-on costs from its date

// An add-on booked while the plan version is being retired costs what the
// dialog shows only until the subscription has moved. The dialog says so before
// the booking is confirmed: from when the subscription continues on which
// version, and what the add-on costs from its first period after that.

import { afterEach, describe, expect, test } from 'vitest';
import { mount } from '@vue/test-utils';
import { computed, nextTick, type App } from 'vue';
import type { BundleAddPreviewShape } from '@saasicat/ui-vue';

import BundlePreviewDialog from '../../src/tenant-plan-section/BundlePreviewDialog.vue';
import { defaultTenantPlanSectionI18n } from '../../src/default-i18n';
import { TENANT_I18N_KEY } from '../../src/tenant-i18n';

const mounted: { unmount(): void }[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = '';
});

const PREVIEW: BundleAddPreviewShape = {
    action: 'add',
    bundle: {
        bundleVersionId: 'bv-1',
        bundleKey: 'WAREHOUSE',
        label: 'Lager',
        features: [],
        quotas: {},
    },
    billingCycle: 'MONTHLY',
    blockers: [],
    warnings: [],
    proration: null,
    nextPeriodPriceNet: 5,
    priceAtRetirement: {
        planDay: '2027-01-15',
        planKey: 'BUSINESS',
        planVersion: 3,
        fromDay: '2027-02-01',
        priceNet: 3,
    },
    minimumTermMonths: 0,
    minimumTermEndsAt: null,
    minimumTermEndsDays: null,
    firstPeriodEnd: null,
    firstPeriodEndDays: null,
    endsWithPlanAt: null,
    endsWithPlanDays: null,
    missingRequires: [],
    redundantFeatures: [],
};

async function theDialog(
    preview: BundleAddPreviewShape,
    { locale = 'de', planLabel }: { locale?: string; planLabel?: (key: string) => string } = {},
) {
    const inTheTenantsWords = {
        install: (app: App) =>
            app.provide(
                TENANT_I18N_KEY,
                computed(() => defaultTenantPlanSectionI18n(locale)),
            ),
    };
    mounted.push(
        mount(BundlePreviewDialog, {
            attachTo: document.body,
            global: { plugins: [inTheTenantsWords] },
            props: {
                modelValue: true,
                preview,
                loading: false,
                error: null,
                submitting: false,
                subscriptionStatus: 'ACTIVE',
                formatCurrency: (n: number) => `€ ${n.toFixed(2)}`,
                formatDate: (iso: string) => iso.slice(0, 10),
                featureLabel: (key: string) => key,
                planLabel,
            },
        }),
    );
    await nextTick();
    return document.body
        .querySelector('.sp-bundle-preview__price-at-retirement')
        ?.textContent?.trim();
}

const named = () => 'Business';

describe('the booking dialog, while the plan version is being retired', () => {
    test('says from when the add-on costs what beside the replacement, by the name of its plan', async () => {
        expect(await theDialog(PREVIEW, { planLabel: named })).toBe(
            'Ab dem 2027-01-15 läuft Ihr Abonnement auf Business (Version 3) weiter. Lager kostet dann ab dem 2027-02-01 € 3.00 netto/Monat.',
        );
    });

    test('says it in English, by the plan’s key where no name is known, and in the rhythm booked', async () => {
        expect(await theDialog({ ...PREVIEW, billingCycle: 'YEARLY' }, { locale: 'en' })).toBe(
            'From 2027-01-15 your subscription continues on BUSINESS (version 3). Lager then costs € 3.00 net/year from 2027-02-01.',
        );
    });

    test('says nothing where the price stays, nor for a server that does not state it', async () => {
        expect(await theDialog({ ...PREVIEW, priceAtRetirement: null })).toBeUndefined();
        expect(await theDialog({ ...PREVIEW, priceAtRetirement: undefined })).toBeUndefined();
    });
});
