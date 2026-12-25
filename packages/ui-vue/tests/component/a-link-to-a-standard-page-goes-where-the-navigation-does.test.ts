// A page that links to another standard page — the record to the catalogue,
// back to its list, the dashboard's tiles — resolves the link through the routes the shell's
// navigation is built from, so the two never disagree: the shell provides its
// `standardPageRoutes`, and where nothing does, every page is at its default.

// @requirement SC-ADM-015 — The administration only offers what the application actually has

import { afterEach, describe, expect, test } from 'vitest';
import type { StandardPageKey } from '@saasicat/core';
import { defineComponent, h, type Component } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { flushPromises } from '@vue/test-utils';

import { standardPageRouteOf } from '../../src/client/nav-builder.js';
import AdminLayout from '../../src/layouts/AdminLayout.vue';
import DashboardPage from '../../src/pages/DashboardPage.vue';
import SubscribersPage from '../../src/pages/SubscribersPage.vue';
import TenantDetailPage from '../../src/pages/TenantDetailPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import {
    STANDARD_PAGE_ROUTES_KEY,
    useStandardPageRoute,
} from '../../src/vue/standard-page-routes.js';
import { SUPER_ADMIN_MANIFEST_KEY } from '../../src/vue/super-admin-context.js';
import { manifestOf } from './support/manifest-of-pages.js';
import { provideStubResources, type ResourceStubs } from './support/stub-resources.js';
import { mountRecord, RECORD, SUBSCRIBER } from './support/subscriber-record.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
});

const PAGES: StandardPageKey[] = ['tenants', 'plans', 'subscribers'];

/** Prints where three standard pages answer, as the page it stands in for resolves them. */
const LinkingPage = defineComponent({
    setup() {
        const routeOf = useStandardPageRoute();
        return () => h('p', { class: 'resolved' }, PAGES.map((page) => routeOf(page)).join(' '));
    },
});

describe('a link from one standard page to another', () => {
    test('below the shell, goes where the shell’s navigation puts the page', async () => {
        const router = createRouter({
            history: createMemoryHistory(),
            routes: [{ path: '/', component: LinkingPage }],
        });
        await router.push('/');
        const wrapper = mountWithQuasar(AdminLayout, {
            props: {
                standardPageRoutes: { tenants: '/admin/clubs', plans: '/admin/katalog/plaene' },
            },
            global: { plugins: [router], provide: provideStubResources({}) },
        });
        mounted.push(wrapper);
        await flushPromises();

        expect(wrapper.find('.resolved').text()).toBe(
            '/admin/clubs /admin/katalog/plaene /admin/subscribers',
        );
    });

    test('outside any shell, goes to each page’s default route', () => {
        const wrapper = mountWithQuasar(LinkingPage);
        mounted.push(wrapper);

        expect(wrapper.find('.resolved').text()).toBe(
            '/admin/tenants /admin/plans /admin/subscribers',
        );
    });
});

/** `page` at `address`, below a shell that put the pages where `routes` says. */
async function openPage(
    page: Component,
    address: { pattern: string; path: string },
    stubs: ResourceStubs,
    routes: Partial<Record<StandardPageKey, string>>,
) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: address.pattern, component: page },
            { path: '/:rest(.*)', component: { template: '<div />' } },
        ],
    });
    await router.push(address.path);
    await router.isReady();
    const wrapper = mountWithQuasar(defineComponent({ template: '<router-view />' }), {
        global: {
            plugins: [router],
            provide: {
                ...provideStubResources(stubs),
                [STANDARD_PAGE_ROUTES_KEY]: standardPageRouteOf(routes),
                [SUPER_ADMIN_MANIFEST_KEY]: () => ({
                    capabilities: { 'subscribers.read': true },
                }),
            },
        },
    });
    mounted.push(wrapper);
    await flushPromises();
    return { wrapper, router };
}

const TENANT_PAGE = { pattern: '/admin/tenants/:slug', path: '/admin/tenants/acme' };

describe('a tenant’s page', () => {
    test('goes back to the list of tenants where the shell put it', async () => {
        const { wrapper, router } = await openPage(
            TenantDetailPage,
            TENANT_PAGE,
            { tenants: { detail: async () => null, subscriber: async () => null } },
            { tenants: '/admin/clubs' },
        );

        await wrapper.find('header button').trigger('click');
        await flushPromises();

        expect(router.currentRoute.value.path).toBe('/admin/clubs');
    });
});

describe('a record is linked to beside its list, wherever the shell put that', () => {
    const routes = { subscribers: '/admin/customers', tenants: '/admin/clubs' };

    test('a subscriber’s, from the list of subscribers', async () => {
        const row = { ...SUBSCRIBER, liveTenant: null };
        const { wrapper } = await openPage(
            SubscribersPage,
            { pattern: '/admin/customers', path: '/admin/customers' },
            { subscribers: { list: async () => ({ subscribers: [row], next: null }) } },
            routes,
        );

        expect(wrapper.find('a[href="/admin/customers/s-1"]').exists()).toBe(true);
    });

    test('a subscriber’s, from its tenant', async () => {
        const { wrapper } = await openPage(
            TenantDetailPage,
            TENANT_PAGE,
            {
                tenants: {
                    detail: async () => ({ id: 't-1', slug: 'acme', name: 'Acme', users: [] }),
                    subscriber: async () => ({ subscriber: SUBSCRIBER, readiness: null }),
                },
            },
            routes,
        );

        expect(wrapper.find('a[href="/admin/customers/s-1"]').exists()).toBe(true);
    });

    test('a tenant’s, from its subscriber', async () => {
        const { wrapper } = await mountRecord({
            standardPageRoute: standardPageRouteOf(routes),
            subscribers: { record: async () => RECORD },
        });
        mounted.push(wrapper);

        expect(wrapper.find('a[href="/admin/clubs/northwind"]').exists()).toBe(true);
    });
});

describe('a tile of the dashboard', () => {
    // The application's own page is named like a standard page, and is still at
    // the address the manifest gives it.
    const MANIFEST = manifestOf(
        ['dashboard', 'tenants', 'plans'],
        [
            {
                id: 'plans',
                label: 'Floor plans',
                route: '/admin/floor-plans',
                componentKey: 'floor-plans',
            },
        ],
    );

    async function tilesBelow(provide: Record<symbol, unknown>) {
        const wrapper = mountWithQuasar(DashboardPage, {
            props: { manifest: MANIFEST },
            global: {
                provide: {
                    ...provideStubResources({ dashboard: { kpi: async () => ({ value: 0 }) } }),
                    ...provide,
                },
            },
        });
        mounted.push(wrapper);
        await flushPromises();
        return wrapper.findAll('a.sa-dashboard__shortcut').map((tile) => tile.attributes('href'));
    }

    test('goes where the shell put the page, and an own page where the manifest puts it', async () => {
        const routes = { tenants: '/admin/clubs', plans: '/admin/katalog/plaene' };

        expect(
            await tilesBelow({ [STANDARD_PAGE_ROUTES_KEY as symbol]: standardPageRouteOf(routes) }),
        ).toEqual(['/admin/clubs', '/admin/katalog/plaene', '/admin/floor-plans']);
    });

    test('goes to the page’s default route where the shell put it nowhere else', async () => {
        expect(await tilesBelow({})).toEqual([
            '/admin/tenants',
            '/admin/plans',
            '/admin/floor-plans',
        ]);
    });
});
