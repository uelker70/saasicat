// The platform's own values as the administration calls them: how a
// subscription stands, what a user may do, how a quota is enforced, and what
// stands under the application's name. A value the platform does not define is
// the application's, and reads as it was sent.

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import type { VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, test } from 'vitest';
import { ref, type Component } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import SuperAdminLoginPage from '../../src/auth/SuperAdminLoginPage.vue';
import DiscoveryQuotaCard from '../../src/internal/discovery-page/DiscoveryQuotaCard.vue';
import SubscriptionsPage from '../../src/pages/SubscriptionsPage.vue';
import TenantDetailPage from '../../src/pages/TenantDetailPage.vue';
import UsersPage from '../../src/pages/UsersPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import KvBlock from '../../src/ui/data/KvBlock.vue';
import {
    SUPER_ADMIN_BRAND_KEY,
    SUPER_ADMIN_ENDPOINTS_KEY,
    SUPER_ADMIN_HTTP_KEY,
    SUPER_ADMIN_LOGIN_ADAPTER_KEY,
} from '../../src/vue/super-admin-context.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { settle } from './support/dialog-flow.js';
import { provideStubResources, type ResourceStubs } from './support/stub-resources.js';

type Locale = 'de' | 'en';

const mounted: VueWrapper[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function mountIn(
    locale: Locale,
    page: Component,
    options: { stubs?: ResourceStubs; props?: object } = {},
): Promise<VueWrapper> {
    const wrapper = mountWithQuasar(page, {
        props: options.props,
        global: {
            provide: {
                ...provideStubResources(options.stubs ?? {}),
                // SAFETY: an injection key is a symbol; Vue types it as its own interface.
                [SUPER_ADMIN_I18N_KEY as symbol]: createSuperAdminI18n({ locale: ref(locale) }),
            },
        },
    });
    mounted.push(wrapper);
    await settle();
    return wrapper;
}

const cellsOf = (wrapper: VueWrapper) =>
    wrapper.findAll('tbody tr').map((row) => row.findAll('td').map((cell) => cell.text()));

const STATUSES = {
    TRIAL: { de: 'Testphase', en: 'Trial' },
    ACTIVE: { de: 'Aktiv', en: 'Active' },
    PAST_DUE: { de: 'Zahlung überfällig', en: 'Payment overdue' },
    CANCELED: { de: 'Gekündigt', en: 'Cancelled' },
    PENDING_SALES: { de: 'Wartet auf Vertrieb', en: 'Waiting for sales' },
    ON_ICE: { de: 'ON_ICE', en: 'ON_ICE' },
};

describe.each(['de', 'en'] as const)('in %s', (locale) => {
    test('the subscriptions list says how each subscription stands', async () => {
        const wrapper = await mountIn(locale, SubscriptionsPage, {
            stubs: {
                subscriptions: {
                    list: async () => [
                        ...Object.keys(STATUSES).map((status) => ({
                            id: status,
                            tenant: { slug: status },
                            plan: 'PRO',
                            status,
                        })),
                        { id: 'none', tenant: { slug: 'none' }, plan: 'PRO' },
                    ],
                },
                tenants: {},
            },
        });

        expect(cellsOf(wrapper).map((cells) => cells[2])).toEqual([
            ...Object.values(STATUSES).map((names) => names[locale]),
            '—',
        ]);
    });

    test.each(Object.entries(STATUSES))(
        'a tenant’s page says how a subscription in %s stands',
        async (status, names) => {
            const wrapper = await mountIn(locale, TenantDetailPage, {
                props: { slug: 'meier' },
                stubs: {
                    tenants: {
                        detail: async () => ({
                            id: 't-1',
                            slug: 'meier',
                            name: 'Meier GmbH',
                            subscription: { plan: 'PRO', status },
                            users: [],
                        }),
                    },
                },
            });

            const shown = wrapper
                .findAllComponents(KvBlock)
                .find((fact) => fact.props('label') === 'Status');
            expect(shown?.props('value')).toBe(names[locale]);
        },
    );
});

describe('a role', () => {
    const user = (role: string) => ({
        id: role,
        email: `${role.toLowerCase()}@example.com`,
        firstName: null,
        lastName: null,
        role,
        isActive: true,
        lastLoginAt: null,
        tenant: null,
    });
    const ROLES = [user('SUPER_ADMIN'), user('ACCOUNTANT')];

    test.each([
        ['de', 'Administrator der Plattform'],
        ['en', 'Platform administrator'],
    ] as const)(
        'of the platform reads "%s: %s", an application’s own as sent',
        async (locale, name) => {
            const list = await mountIn(locale, UsersPage, {
                stubs: { users: { list: async () => ROLES } },
            });
            const tenant = await mountIn(locale, TenantDetailPage, {
                props: { slug: 'meier' },
                stubs: {
                    tenants: {
                        detail: async () => ({
                            id: 't-1',
                            slug: 'meier',
                            name: 'Meier GmbH',
                            subscription: null,
                            users: ROLES,
                        }),
                    },
                },
            });

            for (const page of [list, tenant]) {
                const [admin, own] = cellsOf(page);
                expect(admin).toContain(name);
                expect(own).toContain('ACCOUNTANT');
            }
        },
    );
});

describe('a quota', () => {
    const cardOf = (locale: Locale, quota: object) =>
        mountIn(locale, DiscoveryQuotaCard, {
            props: {
                quota: {
                    quotaKey: 'notes',
                    label: 'Notes',
                    description: null,
                    unit: 'notes',
                    enforcementMode: 'hard',
                    usageProvider: 'NotesUsage',
                    replaces: [],
                    successorKey: null,
                    discoveryStatus: 'approved',
                    i18n: {},
                    ...quota,
                },
                activeLocales: ['de'],
                expanded: false,
            },
        });

    test.each([
        ['de', 'hard', 'feste Grenze'],
        ['de', 'soft', 'Richtwert'],
        ['en', 'hard', 'fixed limit'],
        ['en', 'soft', 'guideline'],
        ['de', 'observed', 'observed'],
    ] as const)('in %s that is %s reads "%s"', async (locale, enforcementMode, name) => {
        const card = await cardOf(locale, { enforcementMode });

        expect(card.find('.sa-chip').text()).toBe(name);
    });

    test.each(['hard', 'soft'])('that is %s says when nobody counts its usage', async (mode) => {
        const card = await cardOf('de', { enforcementMode: mode, usageProvider: null });

        expect(card.find('.sa-qc__warning').exists()).toBe(true);
    });
});

describe('what stands under the name on the sign-in page', () => {
    /** The page, the installation's answer to be given: `boot` resolves to it or rejects. */
    async function signIn(
        locale: Locale,
        brand: { tag?: string },
        boot: Promise<object>,
    ): Promise<VueWrapper> {
        const wrapper = mountWithQuasar(SuperAdminLoginPage, {
            global: {
                plugins: [
                    createRouter({
                        history: createMemoryHistory(),
                        routes: [{ path: '/:rest(.*)', component: { template: '<div />' } }],
                    }),
                ],
                provide: Object.fromEntries([
                    [SUPER_ADMIN_I18N_KEY, createSuperAdminI18n({ locale: ref(locale) })],
                    [SUPER_ADMIN_BRAND_KEY, { name: 'NotesApp', logoText: 'NA', ...brand }],
                    [
                        SUPER_ADMIN_ENDPOINTS_KEY,
                        {
                            apiBase: '/api/admin',
                            publicBootEndpoint: '/api/admin/boot',
                            manifestEndpoint: '/api/admin/manifest',
                        },
                    ],
                    [
                        SUPER_ADMIN_HTTP_KEY,
                        async () => {
                            const body = { needsSetup: false, project: await boot };
                            return {
                                status: 200,
                                headers: { get: () => null },
                                json: async () => body,
                                text: async () => JSON.stringify(body),
                            };
                        },
                    ],
                    [SUPER_ADMIN_LOGIN_ADAPTER_KEY, { login: async () => undefined }],
                ]),
            },
        });
        mounted.push(wrapper);
        await settle();
        return wrapper;
    }
    const shownIn = (wrapper: VueWrapper) => wrapper.find('.sa-login-brand__tag').text();
    const tagOf = async (locale: Locale, brand: { tag?: string }, project: object = {}) =>
        shownIn(await signIn(locale, brand, Promise.resolve(project)));

    test.each([
        ['de', 'Verwaltung'],
        ['en', 'Administration'],
    ] as const)('in %s is "%s" where the application names nothing', async (locale, tag) => {
        expect(await tagOf(locale, {})).toBe(tag);
    });

    test('is what the application names', async () => {
        expect(await tagOf('de', { tag: 'Leitstand' })).toBe('Leitstand');
    });

    test('is the label of the running installation before either', async () => {
        expect(await tagOf('de', { tag: 'Leitstand' }, { label: 'Console' })).toBe('Console');
    });

    test('is left open until the installation answered, so no word is replaced', async () => {
        let answer: (project: object) => void = () => {};
        const wrapper = await signIn(
            'de',
            {},
            new Promise((resolve) => {
                answer = resolve;
            }),
        );
        expect(shownIn(wrapper)).toBe('');

        answer({ label: 'Console' });
        await settle();

        expect(shownIn(wrapper)).toBe('Console');
    });

    test('is the word of the page where the installation does not answer', async () => {
        const wrapper = await signIn('de', {}, Promise.reject(new Error('Failed to fetch')));

        expect(shownIn(wrapper)).toBe('Verwaltung');
    });
});
