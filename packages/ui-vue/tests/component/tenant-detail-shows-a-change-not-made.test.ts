// The tenant detail says above everything else which change of the tenant's plan
// is due and was not made, since when, what that means for what is charged and
// why — and shows nothing at all where every change was made.
//
// Mounted through a router, the way an app mounts the page, against a stubbed
// registry: the test says what the server answers and reads what the operator
// is shown. The days are written for the catalog's English, `en-US`.

// @requirement SC-ADM-078 — The operator is shown a change of plan that is due and was not made

import type { AdminChangeNotMade, AdminChangeNotMadeReason } from '@saasicat/core';
import { afterEach, describe, expect, test } from 'vitest';
import { defineComponent } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import TenantDetailPage from '../../src/pages/TenantDetailPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_MANIFEST_KEY } from '../../src/vue/super-admin-context.js';
import { provideStubResources } from './support/stub-resources.js';

const nameOf = (slug: string) => `Tenant ${slug}`;

const NO_PRICE: AdminChangeNotMadeReason = {
    reason: 'contract-refused',
    recordedAt: '2026-07-01T06:15:00.000Z',
    code: 'BUNDLE_NOT_PRICED_FOR_THIS_PLAN',
    params: { bundleName: 'Archive', billingCycle: 'MONTHLY', planKey: 'STARTER' },
};
const NO_PARTY: AdminChangeNotMadeReason = {
    reason: 'no-party',
    recordedAt: '2026-07-03T06:15:00.000Z',
    code: null,
    params: null,
};
/** Due at the first moment of 1 July in Berlin, which UTC still calls June. */
const CHANGE: AdminChangeNotMade = {
    kind: 'scheduled-change',
    since: '2026-06-30T22:00:00.000Z',
    charging: 'nothing',
    subscriptionEnded: false,
    reasons: [NO_PRICE],
};

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function settle(): Promise<void> {
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

async function mountPage(
    answer: (slug: string) => Promise<readonly AdminChangeNotMade[]>,
    { served = true }: { served?: boolean } = {},
) {
    const asked: string[] = [];
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/admin/tenants/:slug', component: TenantDetailPage }],
    });
    await router.push('/admin/tenants/wien');
    await router.isReady();
    // SAFETY: the key is the symbol the page injects its manifest under, typed
    // as Vue's injection key rather than as a symbol.
    const manifestKey = SUPER_ADMIN_MANIFEST_KEY as symbol;
    const manifest = {
        timeZone: 'Europe/Berlin',
        capabilities: { 'subscriptions.changesNotMade': served },
    };
    const wrapper = mountWithQuasar(defineComponent({ template: '<router-view />' }), {
        global: {
            plugins: [router],
            provide: {
                ...provideStubResources({
                    tenants: {
                        detail: async (slug: string) => ({
                            id: `t-${slug}`,
                            slug,
                            name: nameOf(slug),
                            isActive: true,
                            users: [],
                        }),
                        changesNotMade: async (slug: string) => {
                            asked.push(slug);
                            return answer(slug);
                        },
                    },
                }),
                [manifestKey]: () => manifest,
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    const notices = () => wrapper.findAll('.sa-banner--warning');
    return { wrapper, router, asked, notices };
}

describe('the tenant detail shows a change of plan that was not made', () => {
    test('first on the page, with its day in the installation’s zone, what is charged and why', async () => {
        const { wrapper, notices } = await mountPage(async () => [CHANGE]);

        expect(notices()).toHaveLength(1);
        const text = notices()[0]?.text() ?? '';
        expect(text).toContain('Change of plan for 07/01/2026 not made');
        expect(text).toContain('Nothing has been charged since.');
        expect(text).toContain('The add-on “Archive” has no monthly price for the STARTER plan.');
        expect(text).toContain('Recorded on 07/01/2026');
        expect(text).toContain('The next run tries again.');
        expect(text).not.toContain('BUNDLE_NOT_PRICED');
        const page = wrapper.text();
        expect(page.indexOf('Change of plan')).toBeLessThan(page.indexOf('Master data'));
    });

    test('several reasons are a list, the newest first; one is none', async () => {
        const { notices } = await mountPage(async () => [
            { ...CHANGE, reasons: [NO_PARTY, NO_PRICE] },
        ]);

        const items = notices()[0]?.findAll('li') ?? [];
        expect(items).toHaveLength(2);
        expect(items[0]?.text()).toContain('The tenant has no subscriber. Add one.');
        expect(items[1]?.text()).toContain('The add-on “Archive” has no monthly price');
    });

    test('what helps stands once, after two add-ons refused for the same', async () => {
        const params = { bundleName: 'Shipping', billingCycle: 'MONTHLY', planKey: 'STARTER' };
        const { notices } = await mountPage(async () => [
            { ...CHANGE, reasons: [{ ...NO_PRICE, params }, NO_PRICE] },
        ]);

        const text = notices()[0]?.text() ?? '';
        const inOrder = [
            '“Shipping”',
            '“Archive”',
            'the tenant can cancel but not choose another plan.',
        ].map((part) => text.indexOf(part));
        expect(inOrder).not.toContain(-1);
        expect(inOrder).toEqual(inOrder.toSorted((a, b) => a - b));
        expect(text.split('the tenant can cancel but not choose another plan.')).toHaveLength(2);
    });

    test('a move and a change are two notices, in the order they came', async () => {
        const { notices } = await mountPage(async () => [
            { ...CHANGE, kind: 'retirement-move', charging: 'nothing', reasons: [NO_PARTY] },
            CHANGE,
        ]);

        expect(notices().map((notice) => notice.find('.sa-banner__title').text())).toEqual([
            'Move to the new plan version on 07/01/2026 not made',
            'Change of plan for 07/01/2026 not made',
        ]);
    });

    test('where nothing is due there is no notice, and no place kept for one', async () => {
        const { wrapper, asked } = await mountPage(async () => []);

        expect(asked).toEqual(['wien']);
        expect(wrapper.find('.sa-changes-not-made').exists()).toBe(false);
    });

    test('where the platform does not serve it, nothing is asked and nothing shown', async () => {
        const { wrapper, asked } = await mountPage(async () => [CHANGE], { served: false });

        expect(asked).toEqual([]);
        expect(wrapper.find('.sa-changes-not-made').exists()).toBe(false);
    });

    test('a read that fails says so beside the page, and asks again on retry', async () => {
        let failing = true;
        const { wrapper, asked, notices } = await mountPage(async () => {
            if (failing) throw new Error('offline');
            return [CHANGE];
        });

        const banner = wrapper.find('.sa-changes-not-made .sa-banner--negative');
        expect(banner.text()).toContain('Whether a change of plan is outstanding could not be');
        expect(wrapper.text()).toContain('Master data');

        failing = false;
        await banner
            .findAll('button')
            .find((button) => button.text() === 'Retry')
            ?.trigger('click');
        await settle();

        expect(asked).toEqual(['wien', 'wien']);
        expect(notices()).toHaveLength(1);
        expect(wrapper.find('.sa-changes-not-made .sa-banner--negative').exists()).toBe(false);
    });

    test('the next tenant under the same page shows its own, not the one before', async () => {
        const { wrapper, router, asked, notices } = await mountPage(async (slug) =>
            slug === 'wien' ? [CHANGE] : [],
        );
        expect(notices()).toHaveLength(1);

        await router.push('/admin/tenants/graz');
        await settle();

        expect(asked).toEqual(['wien', 'graz']);
        expect(wrapper.text()).toContain(nameOf('graz'));
        expect(notices()).toHaveLength(0);
    });
});
