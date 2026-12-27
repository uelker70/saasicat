// A tenant that subscribes again while a feature of the plan it chooses is
// withdrawn, or about to be, concludes without a reduction and without the
// right to end at once because of it. So the dialog says it beside the price,
// before the button that agrees to it: which feature, from when, until when
// where that is known, and why — each day the one the server named.

import { afterEach, describe, expect, test } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import type { FeatureWithdrawalMark } from '@saasicat/core';
import { SUPER_ADMIN_I18N_KEY, createSuperAdminI18n } from '@saasicat/ui-vue';

import TenantPlanSection from '../../src/TenantPlanSection.vue';
import {
    CONFIRM,
    PLANS,
    PREVIEW,
    SUBSCRIBE_AGAIN,
    TERMS,
    aTenantThatCanComeBack,
    buttonIn,
    chooseStandard,
    click,
    dialog,
    formatCurrency,
    formatDate,
    mountBanner,
    mounted,
    openAndChoose,
    toAdministrator,
    unmountAll,
    type Answer,
} from './support/an-ended-tenant.js';
import { aRunningSubscription } from './support/running-subscription.js';
import { answeredMark } from './support/server-days.js';

const REASON = 'The export service was switched off.';
const REGISTRY = 'GET /billing/feature-registry';

/** STANDARD with the export and the reports, beside BASIC with the reports alone. */
const OFFERED = [
    { ...PLANS[0]!, features: ['EXPORT', 'REPORTS'] },
    { ...PLANS[0]!, id: 'BASIC', name: 'Basic', monthlyNet: 29, features: ['REPORTS'] },
];

type MarkAsRead = Omit<FeatureWithdrawalMark, 'effectiveFromDays' | 'liftedFromDays'>;

/** Withdrawn since midnight into 1 July in Berlin, which in UTC is still June. */
const SINCE_JULY: MarkAsRead = {
    reason: REASON,
    effectiveFrom: '2026-06-30T22:00:00.000Z',
    liftedFrom: null,
};

const registryWith = (...withdrawn: MarkAsRead[]) => ({
    EXPORT: {
        label: 'Data export',
        description: '',
        icon: '',
        ...(withdrawn.length > 0 && { withdrawn: withdrawn.map(answeredMark) }),
    },
    REPORTS: { label: 'Reports', description: '', icon: '' },
});

/** The routes of a tenant that can come back to `OFFERED`, the export withdrawn as `withdrawn` says. */
const routesWith = (withdrawn: MarkAsRead[], extra: Record<string, Answer[]> = {}) =>
    aTenantThatCanComeBack({
        'GET /billing/plans': [[200, OFFERED]],
        [REGISTRY]: [[200, registryWith(...withdrawn)]],
        ...extra,
    });

const said = () => dialog()?.querySelector('.sp-return__withdrawn') ?? null;
const textOf = (node: Node | null | undefined) => node?.textContent?.trim();
/** Each feature the dialog says is missing: its name, then each badge and reason beside it. */
const featuresSaid = () =>
    [...(said()?.querySelectorAll('li') ?? [])].map((item) => [
        textOf(item.firstChild),
        ...[...item.querySelectorAll('.sp-withdrawn-mark > span')].map(textOf),
    ]);

afterEach(unmountAll);

// @requirement SC-CAT-018 — A withdrawn feature is marked wherever what includes it is shown or concluded
describe('in the dialog a locked tenant opens from the banner', () => {
    test('says beside the price what is missing, since when and why, before the button that agrees', async () => {
        await openAndChoose(await mountBanner(routesWith([SINCE_JULY]).http));

        expect(featuresSaid()).toEqual([
            ['Data export', 'Not available since 1.7.2026', `Reason: ${REASON}`],
        ]);
        const terms = dialog()?.querySelector('.sp-dialog__terms');
        expect(terms?.contains(said()), 'in view with the button, and announced').toBe(true);
        const price = dialog()!.querySelector('.sp-return__price')!;
        expect(price.compareDocumentPosition(said()!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        expect(buttonIn(dialog(), CONFIRM)?.disabled, 'said, and in nobody’s way').toBe(false);
    });

    const cases: Array<[string, MarkAsRead[], string[]]> = [
        [
            'withdrawn from a day ahead',
            [{ ...SINCE_JULY, effectiveFrom: '2998-12-31T23:00:00.000Z' }],
            ['Not available from 1.1.2999', `Reason: ${REASON}`],
        ],
        [
            'withdrawn until a day that is known',
            [{ ...SINCE_JULY, liftedFrom: '2999-01-31T23:00:00.000Z' }],
            ['Not available since 1.7.2026, again from 1.2.2999', `Reason: ${REASON}`],
        ],
        [
            'withdrawn again from the day it returns',
            [
                { ...SINCE_JULY, liftedFrom: '2999-01-31T23:00:00.000Z' },
                {
                    reason: 'A new law.',
                    effectiveFrom: '2999-01-31T23:00:00.000Z',
                    liftedFrom: null,
                },
            ],
            [
                'Not available since 1.7.2026, again from 1.2.2999',
                `Reason: ${REASON}`,
                'Not available from 1.2.2999',
                'Reason: A new law.',
            ],
        ],
    ];
    for (const [what, withdrawn, expected] of cases) {
        test(what, async () => {
            await openAndChoose(await mountBanner(routesWith(withdrawn).http));

            expect(featuresSaid()).toEqual([['Data export', ...expected]]);
        });
    }

    test('says nothing of it where nothing is withdrawn, or no plan is chosen', async () => {
        await openAndChoose(await mountBanner(routesWith([]).http));
        expect(dialog()?.textContent).toContain('59.00 € net/month');
        expect(said()).toBeNull();
        unmountAll();

        const wrapper = await mountBanner(routesWith([SINCE_JULY]).http);
        await click(buttonIn(wrapper.element, SUBSCRIBE_AGAIN));
        expect(dialog()?.textContent).not.toContain('Not available');
    });

    test('is about the plan chosen: gone with a plan that never had it, back with one that has', async () => {
        const basic = { ...TERMS, plan: 'BASIC' };
        const { http } = routesWith([SINCE_JULY], {
            [PREVIEW]: [
                [200, TERMS],
                [200, basic],
                [200, TERMS],
            ],
        });
        await openAndChoose(await mountBanner(http));
        expect(featuresSaid()).toHaveLength(1);

        const card = [...dialog()!.querySelectorAll<HTMLButtonElement>('.sp-model')].find(
            (button) => button.textContent?.includes('Basic'),
        );
        await click(card);
        expect(dialog()?.querySelector('.sp-return__price')?.textContent).toContain('Basic');
        expect(said()).toBeNull();

        await chooseStandard();
        expect(featuresSaid()).toHaveLength(1);
    });

    test('stays when the year is chosen', async () => {
        const yearly = { ...TERMS, billingCycle: 'YEARLY' };
        const { http } = routesWith([SINCE_JULY], {
            [PREVIEW]: [
                [200, TERMS],
                [200, yearly],
            ],
        });
        await openAndChoose(await mountBanner(http));
        await click(buttonIn(dialog(), 'Yearly'));

        expect(dialog()?.querySelector('.sp-return__price')?.textContent).toContain('Yearly');
        expect(featuresSaid()).toHaveLength(1);
    });

    test('is read by whoever may not enter a payment method, and beside what stands in the way', async () => {
        const { http } = routesWith([SINCE_JULY], {
            'GET /billing/access': [[200, toAdministrator({ holdsBillingPermission: false })]],
            [PREVIEW]: [
                [
                    200,
                    {
                        ...TERMS,
                        price: null,
                        blockers: [{ code: 'QUOTA_OVER_TARGET', message: '…', params: {} }],
                        paymentMethodRequired: true,
                    },
                ],
            ],
        });
        await openAndChoose(await mountBanner(http));

        expect(featuresSaid()).toHaveLength(1);
        expect(buttonIn(dialog(), CONFIRM)?.disabled).toBe(true);
    });

    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test('speaks the language chosen', async () => {
        const wrapper = await mountBanner(routesWith([SINCE_JULY]).http, 'de');
        await openAndChoose(wrapper, 'Wieder abonnieren');

        expect(textOf(said()?.querySelector('p'))).toBe(
            'Eingeschränkte Verfügbarkeit in diesem Paket:',
        );
        expect(featuresSaid()).toEqual([
            ['Data export', 'Nicht verfügbar seit 1.7.2026', `Grund: ${REASON}`],
        ]);
    });
});

// @requirement SC-CAT-018 — A withdrawn feature is marked wherever what includes it is shown or concluded
test('in the dialog the plan section opens, from the registry the section read', async () => {
    const { http, calls } = routesWith([SINCE_JULY], {
        'GET /billing/usage': [
            [
                200,
                aRunningSubscription({
                    canceledAt: '2026-08-01T00:00:00.000Z',
                    canceledEffectiveAt: '2026-09-30T00:00:00.000Z',
                }),
            ],
        ],
    });
    const wrapper = mount(TenantPlanSection, {
        props: { http, apiPrefix: '/billing', formatDate, formatCurrency },
        attachTo: document.body,
        global: {
            provide: {
                [SUPER_ADMIN_I18N_KEY]: createSuperAdminI18n({ locale: 'en', persist: false }),
            },
        },
    });
    mounted.push(wrapper);
    await flushPromises();
    await openAndChoose(wrapper);

    expect(featuresSaid()).toEqual([
        ['Data export', 'Not available since 1.7.2026', `Reason: ${REASON}`],
    ]);
    expect(calls.filter(({ key }) => key === REGISTRY)).toHaveLength(1);
});
