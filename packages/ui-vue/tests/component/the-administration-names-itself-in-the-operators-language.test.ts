// The frame around every page says whose pages these are: a word under the name
// of the application, the title of a page the menu does not name, and the strip
// that says the changes are real. Each follows the operator's language, and what
// the application names itself stays.

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import { afterEach, describe, expect, test } from 'vitest';
import { nextTick } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

import AdminLayout from '../../src/layouts/AdminLayout.vue';
import { ADMIN_UI_VERSION } from '../../src/client/version.js';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import { SUPER_ADMIN_BRAND_KEY } from '../../src/vue/super-admin-context.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { manifestOf } from './support/manifest-of-pages.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
});

interface Shell {
    locale?: 'de' | 'en';
    path?: string;
    /** What `createSuperAdminApp({ brand })` provides; without it the layout stands alone. */
    brand?: { tag?: string } | null;
    props?: Partial<InstanceType<typeof AdminLayout>['$props']>;
}

async function openShell({ locale = 'en', path = '/admin/tenants', brand = {}, props }: Shell) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:rest(.*)', component: { template: '<div />' } }],
    });
    await router.push(path);
    const i18n = createSuperAdminI18n({ locale, persist: false });
    const wrapper = mountWithQuasar(AdminLayout, {
        props: { manifest: manifestOf(['tenants']), ...props },
        global: {
            plugins: [router],
            provide: Object.fromEntries([
                [SUPER_ADMIN_I18N_KEY, i18n],
                ...(brand
                    ? [[SUPER_ADMIN_BRAND_KEY, { name: 'NotesApp', logoText: 'NA', ...brand }]]
                    : []),
            ]),
        },
    });
    mounted.push(wrapper);
    return {
        i18n,
        tag: () => wrapper.find('.sa-admin-drawer__brand-tag').text(),
        title: () => wrapper.find('.q-toolbar__title').text(),
        strip: () => wrapper.find('.sa-admin-banner--prod'),
    };
}

describe('what stands under the name in the menu', () => {
    test.each([
        ['de', 'Verwaltung'],
        ['en', 'Administration'],
    ] as const)('in %s is "%s" where the application names nothing', async (locale, word) => {
        const shell = await openShell({ locale });

        expect(shell.tag()).toBe(`${word} v${ADMIN_UI_VERSION}`);
    });

    test('changes with the language', async () => {
        const shell = await openShell({ locale: 'en' });

        shell.i18n.locale.value = 'de';
        await nextTick();

        expect(shell.tag()).toContain('Verwaltung');
    });

    test('is the word of the catalogue where the layout stands alone', async () => {
        const shell = await openShell({ locale: 'de', brand: null });

        expect(shell.tag()).toContain('Verwaltung');
    });

    test('is what the application names, in every language', async () => {
        const shell = await openShell({ locale: 'de', brand: { tag: 'Leitstand' } });
        expect(shell.tag()).toContain('Leitstand');

        shell.i18n.locale.value = 'en';
        await nextTick();

        expect(shell.tag()).toContain('Leitstand');
    });

    test('is the layout’s own before the application’s', async () => {
        const shell = await openShell({
            brand: { tag: 'Leitstand' },
            props: { brandTag: 'Console' },
        });

        expect(shell.tag()).toContain('Console');
    });

    test('is the word of the catalogue where the application names an empty one, as on the sign-in page', async () => {
        const shell = await openShell({ brand: { tag: '' } });

        expect(shell.tag()).toContain('Administration');
    });
});

describe('the title of a page the menu does not name', () => {
    test.each([
        ['de', {}, 'NotesApp Verwaltung'],
        ['en', {}, 'NotesApp Administration'],
        ['en', { tag: 'Cockpit' }, 'NotesApp Cockpit'],
    ] as const)('in %s with %o is "%s"', async (locale, brand, title) => {
        const shell = await openShell({ locale, brand, path: '/admin/tenants/t-1' });

        expect(shell.title()).toContain(title);
    });
});

describe('the strip over a running installation', () => {
    test.each([
        ['de', 'Echter Betrieb. Änderungen wirken sofort auf echte Mandanten.'],
        ['en', 'Live operation. Changes take effect at once for real tenants.'],
    ] as const)('in %s says its sentence and nothing else', async (locale, sentence) => {
        const shell = await openShell({ locale, props: { isProduction: true } });

        expect(shell.strip().text().replace('warning', '').trim()).toBe(sentence);
    });

    test('is not there elsewhere', async () => {
        const shell = await openShell({});

        expect(shell.strip().exists()).toBe(false);
    });
});
