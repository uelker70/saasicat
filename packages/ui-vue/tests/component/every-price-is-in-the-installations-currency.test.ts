// An installation that sells in another currency than the euro reads that one on
// every page and in every form that writes its own prices: plans, add-ons,
// promo codes, and the dialogs that move or lower them. What the pages say
// where it sells in euro is asserted beside each of them.

import type { VueWrapper } from '@vue/test-utils';
import { afterEach, beforeAll, describe, expect, test } from 'vitest';
import type { Component } from 'vue';

import PlanMatrix from '../../src/features/plan/PlanMatrix.vue';
import PromoCodeCreateDialog from '../../src/internal/dialogs/PromoCodeCreateDialog.vue';
import PromoCodeDetailPage from '../../src/pages/PromoCodeDetailPage.vue';
import PromoCodesPage from '../../src/pages/PromoCodesPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_MANIFEST_KEY } from '../../src/vue/super-admin-context.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import {
    addOnVersion,
    mountAddOnsPage,
    openCreating,
    openTheAddOn,
    pressPublish,
} from './support/add-ons-page.js';
import { settle } from './support/dialog-flow.js';
import { manifestIn } from './support/manifest-of-pages.js';
import { storedVersion } from './support/plan-area-app.js';
import {
    loadThePages,
    openPlans,
    openThePlan,
    openTheReview,
    press,
    type PlansApp,
} from './support/plans-page.js';
import { provideStubResources } from './support/stub-resources.js';

beforeAll(loadThePages);

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

/** One space of any kind: `Intl` writes a no-break one between a number and its currency. */
const plain = (text: string) => text.split(/\s/).filter(Boolean).join(' ');

/** Everything on screen: the page, its dialogs, and what an empty field suggests. */
function screenOf(wrapper: VueWrapper): string {
    const suggestions = wrapper
        .findAll('[placeholder]')
        .map((field) => field.attributes('placeholder'));
    return plain([wrapper.text(), document.body.textContent, ...suggestions].join(' '));
}

const PRICE = '1234.00';
const NEXT = '1300.00';
const VERSIONS = {
    versions: [
        storedVersion('v-1', { monthlyNet: PRICE, features: ['export'] }),
        storedVersion('v-2', {
            version: 2,
            features: ['export'],
            monthlyNet: NEXT,
            publishedAt: null,
            changeNote: 'Dearer.',
            validFrom: '2099-01-01',
        }),
    ],
};
const FRANCS = { currency: 'CHF', server: VERSIONS };

function shown(app: PlansApp): VueWrapper {
    mounted.push(app.wrapper);
    return app.wrapper;
}

function mountAt(component: Component, props: object, promoCodes = {}): VueWrapper {
    const wrapper = mountWithQuasar(component, {
        attachTo: document.body,
        props,
        global: {
            provide: {
                [SUPER_ADMIN_I18N_KEY]: createSuperAdminI18n({ locale: 'en' }),
                [SUPER_ADMIN_MANIFEST_KEY]: () => manifestIn('CHF'),
                ...provideStubResources({ promoCodes }),
            },
        },
    });
    mounted.push(wrapper);
    return wrapper;
}

const PROMO = {
    id: 'c-1',
    code: 'SPRING',
    status: 'ACTIVE',
    valueType: 'ABSOLUTE',
    value: '7.50',
    maxRedemptions: null,
    redemptionsCount: 3,
    heldCount: 0,
    validUntil: null,
    minimumPlanAmountGross: '49.00',
    allowZeroInvoice: true,
};
const STATS = {
    code: 'SPRING',
    validations: 1,
    redemptions: { active: 1, total: 1, reversed: 0, expired: 0 },
    held: 0,
    revenueDeductionGross: '240.50',
};

async function addOns(): Promise<VueWrapper> {
    const page = mountAddOnsPage({
        currency: 'CHF',
        versions: [
            addOnVersion({
                publishedAt: '2026-01-20T12:00:00.000Z',
                validFrom: '2026-01-20T00:00:00.000Z',
                monthlyNet: '8.00',
            }),
            addOnVersion({ id: 'v-2', version: 2, changeNote: '' }),
        ],
    });
    mounted.push(page.wrapper);
    return page.wrapper;
}

const promoCode = (): VueWrapper =>
    mountAt(
        PromoCodeDetailPage,
        { id: 'c-1', options: {} },
        { detail: async () => ({ promo: PROMO, redemptions: [], stats: STATS }) },
    );

describe('an installation that sells in francs reads francs', () => {
    test.each<[string, () => Promise<VueWrapper>, string[]]>([
        ['in the list of plans', async () => shown(await openPlans(FRANCS)), ['CHF 1,234']],
        [
            'on the page of a plan',
            async () => shown(await openThePlan(FRANCS)),
            ['CHF 1,234', 'CHF 1,300'],
        ],
        [
            'where plans are compared',
            async () =>
                mountAt(PlanMatrix, {
                    plans: [{ id: 'pl-1', planKey: 'PRO', label: 'Pro', sortOrder: 1 }],
                    versionsByPlanId: { 'pl-1': VERSIONS.versions.slice(0, 1) },
                }),
            ['CHF 1,234'],
        ],
        [
            'in the editor of a plan',
            async () => {
                const app = await openThePlan(FRANCS);
                await press(app, 'Edit draft');
                return shown(app);
            },
            ['CHF 1,300', 'CHF/month', 'CHF/year'],
        ],
        [
            'in the review of a plan',
            async () => {
                const app = await openThePlan(FRANCS);
                await openTheReview(app);
                return shown(app);
            },
            ['CHF 1,300'],
        ],
        [
            'where a plan is published',
            async () => {
                const app = await openThePlan(FRANCS);
                await press(app, 'Publish');
                return shown(app);
            },
            ['CHF 1,234', 'CHF 1,300'],
        ],
        [
            'at the versions of an add-on and in their editor',
            async () => {
                const page = await addOns();
                await openTheAddOn();
                return page;
            },
            ['CHF 8', 'CHF/month', 'CHF/year', 'CHF 8.25', 'raised by 4 CHF'],
        ],
        [
            'where an add-on is published',
            async () => {
                const page = mountAddOnsPage({ currency: 'CHF', versions: [addOnVersion()] });
                mounted.push(page.wrapper);
                await openTheAddOn();
                await pressPublish();
                return page.wrapper;
            },
            ['CHF 9.90'],
        ],
        [
            'where an add-on is created',
            async () => {
                const page = await addOns();
                await openCreating();
                return page;
            },
            ['CHF/month', 'CHF/year'],
        ],
        [
            'in the list of promo codes',
            async () => mountAt(PromoCodesPage, {}, { list: async () => [PROMO] }),
            ['CHF 7.50'],
        ],
        [
            'on the page of a promo code',
            async () => promoCode(),
            ['CHF 7.50', 'CHF 49', '(CHF gross)', 'Allow CHF 0 invoice'],
        ],
    ])('%s', async (_where, open, prices) => {
        const wrapper = await open();
        await settle();

        const screen = screenOf(wrapper);
        for (const price of prices) expect(screen).toContain(price);
        expect(screen).not.toContain('€');
    });

    test('what a promo code has cost comes without a currency and is written without one', async () => {
        const wrapper = promoCode();
        await settle();

        const { text } = wrapper
            .findAllComponents({ name: 'KvBlock' })
            .map((fact) => ({ label: fact.props('label'), text: plain(fact.text()) }))
            .find(({ label }) => label === 'Revenue deduction, gross')!;
        expect(text).toContain('240.50');
        expect(text).not.toMatch(/CHF|€/);
    });

    test('in the form of a promo code, at its kind, its fields and its preview', async () => {
        const wrapper = mountAt(PromoCodeCreateDialog, {
            modelValue: true,
            submit: async () => {},
        });
        await settle();
        const kind = [...document.querySelectorAll<HTMLElement>('.pc-type-opt')].find((option) =>
            option.textContent?.includes('Fixed'),
        );
        kind?.click();
        document
            .querySelector<HTMLElement>('.sa-accordion button, .q-expansion-item .q-item')
            ?.click();
        await settle();

        const screen = screenOf(wrapper);
        for (const text of ['Fixed CHF', '−x CHF', 'Discount in CHF']) {
            expect(screen).toContain(text);
        }
        expect(plain(document.querySelector('.pc-preview__disc')?.textContent ?? '')).toMatch(
            /^−\d+ CHF$/,
        );
        expect(screen).toContain('(CHF gross)');
        expect(screen).toContain('Allow CHF 0 invoice');
        expect(screen).not.toContain('€');
    });
});
