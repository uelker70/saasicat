// A subscriber's record mounted through a router, the way an app mounts the
// page, against a stubbed registry.
//
// The record shows its sections once its head is read, so every test that
// reads a section of it gets the head from here — a subscriber, live for one
// tenant — and stubs only what its section asks the server for.

import { defineComponent, ref } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import SubscriberRecordPage from '../../../src/pages/SubscriberRecordPage.vue';
import { standardPageRouteOf } from '../../../src/client/nav-builder.js';
import { mountWithQuasar } from '../../../src/testing/mount-with-quasar.js';
import {
    STANDARD_PAGE_ROUTES_KEY,
    type StandardPageRoute,
} from '../../../src/vue/standard-page-routes.js';
import { SUPER_ADMIN_MANIFEST_KEY } from '../../../src/vue/super-admin-context.js';
import { SUPER_ADMIN_NOTIFY_KEY } from '../../../src/vue/ui-notify.js';
import {
    createSuperAdminI18n,
    SUPER_ADMIN_I18N_KEY,
} from '../../../src/vue/use-super-admin-i18n.js';
import { provideStubResources, type ResourceStubs } from './stub-resources.js';

/** The subscriber the record is opened on, as the server answers its master data. */
export const SUBSCRIBER = {
    id: 's-1',
    customerNumber: 'K-10001',
    legalName: 'Northwind GmbH',
    addressLine1: 'Hafenstraße 1',
    addressLine2: null,
    postalCode: '20457',
    city: 'Hamburg',
    country: 'DE',
    invoiceEmail: 'invoices@northwind.example',
    business: true,
    vatId: 'DE123456789',
    vatIdValidated: true,
    taxNumber: null,
    migrated: false,
};

/** The head of its record: the subscriber, live for the tenant `northwind`. */
export const RECORD = {
    subscriber: SUBSCRIBER,
    readiness: null,
    tenants: [
        {
            tenantId: 't-1',
            linkedAt: '2026-01-05T09:00:00.000Z',
            unlinkedAt: null,
            known: true,
            slug: 'northwind',
            name: 'Northwind',
            deletedAt: null,
        },
    ],
};

export interface MountedRecordOptions {
    /** The manifest's capabilities beside `subscribers.read`, which the record needs. */
    capabilities?: Record<string, boolean>;
    /** The manifest's standard pages, for a record that links to one of them. */
    standardPages?: Record<string, { enabled: boolean; requiredCapability?: string | null }>;
    /** The subscribers descriptor's operations; `record` answers `RECORD` unless given. */
    subscribers?: ResourceStubs[string];
    /** Which record the route opens. */
    id?: string;
    /** The query the route carries, such as the contract a link opens. */
    query?: Record<string, string>;
    /** Where the notify port puts what it is told. */
    notices?: Array<[string, string]>;
    /** Mounted into the document, for a dialog teleported out of the wrapper. */
    attach?: boolean;
    /** Where the shell put each standard page; the default routes unless given. */
    standardPageRoute?: StandardPageRoute;
    /** The installation's zone, as the manifest names it; none where left out. */
    timeZone?: string;
    /** The language of the administration; English by default. */
    locale?: 'de' | 'en';
}

/** The record page under `/admin/subscribers/:id`, its manifest and notify port provided. */
export async function mountRecord({
    capabilities = {},
    standardPages = {},
    subscribers = {},
    id = 's-1',
    query = {},
    notices = [],
    attach = false,
    standardPageRoute = standardPageRouteOf(undefined),
    timeZone,
    locale = 'en',
}: MountedRecordOptions = {}) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/admin/subscribers/:id', component: SubscriberRecordPage },
            { path: '/:rest(.*)', component: { template: '<div />' } },
        ],
    });
    await router.push({ path: `/admin/subscribers/${id}`, query });
    await router.isReady();
    const manifest = {
        capabilities: { 'subscribers.read': true, ...capabilities },
        navigation: { standardPages, projectPages: [] },
        timeZone,
    };
    // SAFETY: the two keys are the symbols the page injects its manifest and its
    // notify port under, typed as Vue's injection keys rather than as symbols.
    const manifestKey = SUPER_ADMIN_MANIFEST_KEY as symbol;
    // SAFETY: as above, for the notify port.
    const notifyKey = SUPER_ADMIN_NOTIFY_KEY as symbol;
    // SAFETY: as above, for the language.
    const i18nKey = SUPER_ADMIN_I18N_KEY as symbol;
    const mountOptions = {
        global: {
            plugins: [router],
            provide: {
                ...provideStubResources({
                    subscribers: {
                        record: async () => RECORD,
                        // Served with the deletions; a subscriber with a live
                        // tenant has nothing to show there.
                        shrink: async () => ({ status: { kind: 'live' }, records: [] }),
                        ...subscribers,
                    },
                }),
                [manifestKey]: () => manifest,
                [notifyKey]: (kind: string, message: string) => notices.push([kind, message]),
                [STANDARD_PAGE_ROUTES_KEY]: standardPageRoute,
                [i18nKey]: createSuperAdminI18n({ locale: ref(locale) }),
            },
        },
    };
    const wrapper = mountWithQuasar(
        defineComponent({ template: '<router-view />' }),
        attach ? { ...mountOptions, attachTo: document.body } : mountOptions,
    );
    for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    return { wrapper, router, notices };
}

export type MountedRecord = Awaited<ReturnType<typeof mountRecord>>['wrapper'];
