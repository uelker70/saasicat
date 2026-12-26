// A page of the application that the shell cannot show tells the operator so
// in the interface's language, and whoever wired the app what is missing, in
// English.

import { ref, type App } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import { afterEach, describe, expect, test } from 'vitest';
import type { AdminManifest, ProjectPageDef } from '@saasicat/core';

import { SA_MESSAGES } from '../../src/client/i18n/index.js';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { ProjectPageHost } from '../../src/vue/project-page-host.js';
import {
    SUPER_ADMIN_EXTENSIONS_KEY,
    SUPER_ADMIN_MANIFEST_KEY,
    type ExtensionsMap,
} from '../../src/vue/super-admin-context.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { settle } from './support/dialog-flow.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

const REPORTS: ProjectPageDef = {
    id: 'app.reports',
    componentKey: 'reports',
    route: '/admin/reports',
    label: 'Reports',
};

const manifestWith = (projectPages: ProjectPageDef[]): AdminManifest => ({
    schemaVersion: 1,
    project: { key: 'app', displayName: 'App' },
    build: { platformPackageVersion: '1.0.0', appVersion: '1.0.0', manifestHash: 'h' },
    planCatalogSnapshot: { source: 'database', hash: 'h', currency: 'EUR', vatRate: 19, plans: [] },
    capabilities: {},
    navigation: { standardPages: {}, projectPages },
});

async function shownAt(
    locale: 'de' | 'en',
    pages: ProjectPageDef[],
    extensions: ExtensionsMap = {},
) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:any(.*)*', component: ProjectPageHost }],
    });
    await router.push('/admin/reports');
    const wrapper = mountWithQuasar(ProjectPageHost, {
        global: {
            plugins: [
                router,
                (app: App) => {
                    app.provide(
                        SUPER_ADMIN_I18N_KEY,
                        createSuperAdminI18n({ locale: ref(locale) }),
                    );
                    app.provide(SUPER_ADMIN_MANIFEST_KEY, () => manifestWith(pages));
                    app.provide(SUPER_ADMIN_EXTENSIONS_KEY, extensions);
                },
            ],
        },
    });
    mounted.push(wrapper);
    await settle();
    return wrapper;
}

describe.each(['de', 'en'] as const)('a page the shell cannot show (%s)', (locale) => {
    // @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen
    test.each([
        ['the manifest names it and nobody registered it', [REPORTS], 'extensions: map'],
        ['the manifest does not name it', [], 'No manifest definition for /admin/reports'],
    ])('says so to the operator where %s', async (_what, pages, diagnosis) => {
        const wrapper = await shownAt(locale, pages);
        expect(wrapper.find('h2').text()).toBe(SA_MESSAGES[locale].shell.projectPageMissing);
        expect(wrapper.find('p[lang="en"]').text()).toContain(diagnosis);
    });

    test('and nothing of the kind where it is set up', async () => {
        const wrapper = await shownAt(locale, [REPORTS], {
            reports: () => Promise.resolve({ template: '<p>the reports</p>' }),
        });
        expect(wrapper.text()).toBe('the reports');
    });
});
