// The number of tenants on a plan, in the matrix and in the review of a
// version. The list of plans is measured in the browser (`plan-list.spec.ts`).

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import { afterEach, describe, expect, test } from 'vitest';
import { ref, type Component } from 'vue';

import PlanMatrix from '../../src/features/plan/PlanMatrix.vue';
import PlanReview from '../../src/features/plan/PlanReview.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

const PLAN = { id: 'pl-1', planKey: 'PRO', label: 'Pro', description: null, sortOrder: 1 };
const VERSION = {
    id: 'v-1',
    planId: PLAN.id,
    version: 1,
    features: [],
    bundles: [],
    quotas: {},
    monthlyNet: '10.00',
    yearlyNet: '100.00',
    marketed: true,
    publishedAt: '2026-01-01T00:00:00.000Z',
    supersededAt: null,
    validFrom: '2026-01-01T00:00:00.000Z',
    validUntil: null,
    endsAt: null,
};

const VIEWS: ReadonlyArray<[string, Component, object]> = [
    [
        'the matrix',
        PlanMatrix,
        {
            plans: [PLAN],
            versionsByPlanId: { [PLAN.id]: [VERSION] },
            tenantCountsByPlanKey: { PRO: 1284 },
        },
    ],
    ['the review', PlanReview, { plan: PLAN, version: VERSION, tenantImpactCount: 1284 }],
];

describe.each(VIEWS)('%s', (_name, view, props) => {
    test.each([
        ['de', '1.284'],
        ['en', '1,284'],
    ])('in %s writes %s', (locale, written) => {
        const i18n = createSuperAdminI18n({ locale: ref(locale) });
        const wrapper = mountWithQuasar(view, {
            props,
            global: { provide: { [SUPER_ADMIN_I18N_KEY]: i18n } },
        });
        mounted.push(wrapper);

        expect(wrapper.text()).toContain(written);
        expect(wrapper.text()).not.toContain('1284');
    });
});
