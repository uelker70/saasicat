// The tenant list and the subscription list mark a tenant whose paid
// subscription runs under no contract, and the subscription list, which holds
// every subscription, says how many there are and can show only those. Asked
// only where the platform writes contracts; where the answer cannot be read,
// the page says so instead of seeming to have none.

// @requirement SC-ADM-073 — The operator is shown which subscriptions to be paid for run without a contract
// @requirement SC-ADM-015 — The administration only offers what the application actually has

import { afterEach, describe, expect, test } from 'vitest';
import { ref } from 'vue';

import SubscriptionsPage from '../../src/pages/SubscriptionsPage.vue';
import TenantsPage from '../../src/pages/TenantsPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_MANIFEST_KEY } from '../../src/vue/super-admin-context.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { provideStubResources } from './support/stub-resources.js';

const tenant = (id: string, name: string) => ({
    id,
    slug: id,
    name,
    isActive: true,
    deletedAt: null,
    plan: 'PRO',
});
const TENANTS = [tenant('t-1', 'Northwind'), tenant('t-2', 'Fabrikam'), tenant('t-3', 'Contoso')];
const SUBSCRIPTIONS = TENANTS.map(({ id, slug, name }) => ({
    id: `sub-${id}`,
    tenant: { id, slug, name },
    plan: 'PRO',
    status: 'ACTIVE',
}));

interface Manifest {
    capabilities: Record<string, boolean>;
}
const ANNOUNCED: Manifest = { capabilities: { 'subscriptions.withoutContract': true } };
const PAGES = [
    ['the tenant list', TenantsPage],
    ['the subscription list', SubscriptionsPage],
] as const;

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function settle(): Promise<void> {
    for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

/** `page` over the three tenants, `withoutContract` answering which of them nobody charges. */
async function mountList(
    page: (typeof PAGES)[number][1],
    {
        withoutContract = async (): Promise<string[]> => [],
        subscriptions = async (): Promise<unknown[]> => SUBSCRIPTIONS,
        manifest = ANNOUNCED,
        locale = 'en',
    } = {},
) {
    const asked: string[][] = [];
    const wrapper = mountWithQuasar(page, {
        global: {
            provide: {
                ...provideStubResources({
                    tenants: {
                        list: async () => ({ items: TENANTS, total: TENANTS.length }),
                        withoutContract: async (ids: readonly string[]) => {
                            asked.push([...ids]);
                            return withoutContract();
                        },
                    },
                    subscriptions: { list: subscriptions },
                }),
                // SAFETY: the key is the symbol the page injects its manifest
                // under, typed as Vue's injection key rather than as a symbol.
                [SUPER_ADMIN_MANIFEST_KEY as symbol]: () => manifest,
                // SAFETY: the key of the language, typed the same way.
                [SUPER_ADMIN_I18N_KEY as symbol]: createSuperAdminI18n({ locale: ref(locale) }),
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    return { wrapper, asked };
}

type Mounted = Awaited<ReturnType<typeof mountList>>['wrapper'];

/** The rows of the list, each as its text. */
const rowTexts = (wrapper: Mounted) => wrapper.findAll('tbody tr').map((row) => row.text());

/** Presses the button of the banner that names `title`. */
async function retryUnder(wrapper: Mounted, title: string): Promise<void> {
    const banner = wrapper.findAll('.sa-banner').find((one) => one.text().includes(title));
    expect(banner, title).toBeDefined();
    await banner?.find('button').trigger('click');
    await settle();
}

const LOAD_FAILED = 'Which subscriptions run without a contract could not be loaded.';

describe.each(PAGES)('%s', (_name, page) => {
    test('marks the tenant nobody charges, and asks once for the page', async () => {
        const { wrapper, asked } = await mountList(page, {
            withoutContract: async () => ['t-2'],
        });

        expect(asked).toEqual([['t-1', 't-2', 't-3']]);
        const [northwind, fabrikam, contoso] = rowTexts(wrapper);
        expect(northwind).not.toContain('No contract');
        expect(fabrikam).toContain('Fabrikam');
        expect(fabrikam).toContain('No contract');
        expect(contoso).not.toContain('No contract');
    });

    test('where the platform writes no contracts it asks nothing and marks nobody', async () => {
        const { wrapper, asked } = await mountList(page, {
            withoutContract: async () => ['t-2'],
            manifest: { capabilities: { 'subscriptions.read': true } },
        });

        expect(asked).toEqual([]);
        expect(wrapper.text()).not.toMatch(/No contract|without a contract/);
    });

    test('says that the answer could not be read, and marks the tenant once it can', async () => {
        let offline = true;
        const { wrapper } = await mountList(page, {
            withoutContract: async () => {
                if (offline) throw new Error('offline');
                return ['t-2'];
            },
        });

        expect(wrapper.text()).toContain(LOAD_FAILED);
        expect(rowTexts(wrapper)).toHaveLength(3);
        expect(wrapper.text()).not.toContain('No contract');

        offline = false;
        await retryUnder(wrapper, LOAD_FAILED);

        expect(wrapper.text()).not.toContain(LOAD_FAILED);
        expect(rowTexts(wrapper)[1]).toContain('No contract');
    });
});

describe('the notice of the subscription list', () => {
    const NOTICE = /subscriptions? runs? without a contract/;

    test('is not there where every subscription has its contract', async () => {
        const { wrapper } = await mountList(SubscriptionsPage);

        expect(wrapper.text()).not.toMatch(NOTICE);
        expect(wrapper.find('.q-toggle').exists()).toBe(false);
    });

    test.each([
        [['t-2'], '1 subscription runs without a contract'],
        [['t-1', 't-3'], '2 subscriptions run without a contract'],
    ])('for %j says "%s"', async (uncharged, notice) => {
        const { wrapper } = await mountList(SubscriptionsPage, {
            withoutContract: async () => uncharged,
        });

        expect(wrapper.text()).toContain(notice);
    });

    test.each([
        [['t-2'], '1 Abonnement läuft ohne Vertrag'],
        [['t-1', 't-3'], '2 Abonnements laufen ohne Vertrag'],
    ])('for %j says it in German: "%s"', async (uncharged, notice) => {
        const { wrapper } = await mountList(SubscriptionsPage, {
            withoutContract: async () => uncharged,
            locale: 'de',
        });

        expect(wrapper.text()).toContain(notice);
        expect(wrapper.text()).toContain('Ohne Vertrag wird nichts berechnet.');
        expect(wrapper.text()).toContain('Nur diese anzeigen');
        expect(rowTexts(wrapper).filter((row) => row.includes('Ohne Vertrag'))).toHaveLength(
            uncharged.length,
        );
    });

    test('its switch shows only those, and all again', async () => {
        const { wrapper } = await mountList(SubscriptionsPage, {
            withoutContract: async () => ['t-3'],
        });
        expect(rowTexts(wrapper)).toHaveLength(3);

        await wrapper.find('.q-toggle').trigger('click');
        expect(rowTexts(wrapper)).toHaveLength(1);
        expect(rowTexts(wrapper)[0]).toContain('Contoso');
        expect(wrapper.text(), 'and it still says how many').toMatch(NOTICE);

        await wrapper.find('.q-toggle').trigger('click');
        expect(rowTexts(wrapper)).toHaveLength(3);
    });

    test('says that the subscriptions could not be read rather than showing none', async () => {
        let offline = true;
        const { wrapper, asked } = await mountList(SubscriptionsPage, {
            subscriptions: async () => {
                if (offline) throw new Error('offline');
                return SUBSCRIPTIONS;
            },
            withoutContract: async () => ['t-1'],
        });
        expect(wrapper.text()).toContain('The subscriptions could not be loaded.');
        expect(asked).toEqual([]);

        offline = false;
        await retryUnder(wrapper, 'The subscriptions could not be loaded.');

        expect(wrapper.text()).not.toContain('could not be loaded');
        expect(rowTexts(wrapper)).toHaveLength(3);
        expect(wrapper.text()).toMatch(NOTICE);
    });
});
