// The menu of the administration, as an operator meets it in the shell: the
// section of the page they are on stands open, a click on another opens that
// one instead, and going to a page opens its section again.

import { afterEach, describe, expect, test } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';

import AdminLayout from '../../src/layouts/AdminLayout.vue';
import DashboardPage from '../../src/pages/DashboardPage.vue';
import SubscribersPage from '../../src/pages/SubscribersPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import {
    createSuperAdminI18n,
    SUPER_ADMIN_I18N_KEY,
    type SuperAdminI18nOptions,
} from '../../src/vue/use-super-admin-i18n.js';
import { manifestOf, type ProjectPage } from './support/manifest-of-pages.js';
import { provideStubResources } from './support/stub-resources.js';

const mounted: { unmount: () => void }[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
});

const page = (id: string, navSection?: string, label = id): ProjectPage => ({
    id,
    label,
    route: `/admin/${id}`,
    componentKey: id,
    navSection,
});

const MANIFEST = manifestOf([
    'dashboard',
    'tenants',
    'subscribers',
    'invoices',
    'openItems',
    'plans',
    'bundles',
    'audit',
]);

/** A third language, based on English and translated in part. */
const THIRD_LANGUAGE: SuperAdminI18nOptions['additionalLocales'] = {
    xx: {
        label: 'Xx',
        intlLocale: 'en-GB',
        basedOn: 'en',
        messages: {
            nav: {
                sections: { customers: 'Klientoj' },
                projectSections: { Referenzdaten: 'Referencoj' },
            },
        },
    },
};

async function openShell(
    path: string,
    props: Record<string, unknown> = {},
    i18nOptions: SuperAdminI18nOptions = {},
) {
    const router = createRouter({
        history: createMemoryHistory(),
        routes: [
            { path: '/admin/dashboard', component: DashboardPage },
            { path: '/admin/subscribers', component: SubscribersPage },
            { path: '/:rest(.*)', component: { template: '<div />' } },
        ],
    });
    await router.push(path);
    const i18n = createSuperAdminI18n({
        locale: 'en',
        persist: false,
        additionalLocales: THIRD_LANGUAGE,
        ...i18nOptions,
    });
    const manifest = 'manifest' in props ? props.manifest : MANIFEST;
    const wrapper = mountWithQuasar(AdminLayout, {
        props: { ...props, manifest },
        global: {
            plugins: [router],
            provide: {
                ...provideStubResources({
                    dashboard: { kpi: async () => ({ value: 0 }) },
                    subscribers: { list: async () => ({ subscribers: [], next: null }) },
                }),
                [SUPER_ADMIN_I18N_KEY]: i18n,
            },
        },
    });
    mounted.push(wrapper);
    await flushPromises();

    const menu = wrapper.find('nav');
    const heads = () => menu.findAll('button');
    const head = (name: string) => {
        const found = heads().find((h) => h.find('span').text() === name);
        if (!found) throw new Error(`no section head "${name}"`);
        return found;
    };
    const entries = (list: { findAll: typeof menu.findAll }) =>
        list.findAll('a').map((a) => a.findAll('.q-item__section')[1]!.text());
    return {
        wrapper,
        router,
        i18n,
        menu,
        head,
        headNames: () => heads().map((h) => h.find('span').text()),
        openHeads: () =>
            heads()
                .filter((h) => h.attributes('aria-expanded') === 'true')
                .map((h) => h.find('span').text()),
        /** The entries an operator can see. */
        shown: () =>
            menu
                .findAll('ul')
                .filter((list) => list.isVisible())
                .flatMap(entries),
        /** What carries `aria-current`, and with which value. */
        current: () =>
            menu
                .findAll('[aria-current]')
                .filter((el) => el.isVisible())
                .map((el) => `${el.element.tagName} ${el.attributes('aria-current')}`),
        async press(name: string) {
            await head(name).trigger('click');
            await flushPromises();
        },
        async goTo(next: string) {
            await router.push(next);
            await flushPromises();
        },
    };
}

describe('the menu of the administration', () => {
    test('opens at the section of the page, and at no other', async () => {
        const shell = await openShell('/admin/tenants');
        expect(shell.headNames()).toEqual(['Tenants', 'Billing', 'Plans & add-ons']);
        expect(shell.openHeads()).toEqual(['Tenants']);
        expect(shell.shown()).toEqual(['Dashboard', 'All tenants', 'Subscribers', 'Audit log']);
        expect(shell.current()).toEqual(['A page']);
    });

    test('opens another section on a click, closes the first and goes nowhere', async () => {
        const shell = await openShell('/admin/tenants');
        await shell.press('Billing');
        expect(shell.openHeads()).toEqual(['Billing']);
        expect(shell.shown()).toEqual(['Dashboard', 'Invoices', 'Open items', 'Audit log']);
        expect(shell.router.currentRoute.value.path).toBe('/admin/tenants');
    });

    test('closes the open section on a click, which still says that the page is in it', async () => {
        const shell = await openShell('/admin/tenants');
        await shell.press('Tenants');
        expect(shell.openHeads()).toEqual([]);
        expect(shell.current()).toEqual(['BUTTON true']);
        expect(shell.head('Tenants').classes()).toContain('sa-admin-drawer__section--current');
        expect(shell.head('Billing').classes()).not.toContain('sa-admin-drawer__section--current');
    });

    test('opens the section of a page the reader goes to, whatever they had opened', async () => {
        const shell = await openShell('/admin/tenants');
        await shell.press('Billing');
        await shell.goTo('/admin/plans');
        expect(shell.openHeads()).toEqual(['Plans & add-ons']);
        await shell.goTo('/admin/tenants');
        expect(shell.openHeads()).toEqual(['Tenants']);
    });

    test('keeps the section the reader opened while the page only changes its query', async () => {
        const shell = await openShell('/admin/tenants');
        await shell.press('Billing');
        await shell.goTo('/admin/tenants?q=acme');
        expect(shell.openHeads()).toEqual(['Billing']);
    });

    test('counts a record below a list to its entry', async () => {
        const shell = await openShell('/admin/tenants/acme');
        expect(shell.openHeads()).toEqual(['Tenants']);
        expect(shell.menu.find('.sa-admin-drawer__item--active').text()).toContain('All tenants');
        expect(shell.current()).toEqual(['A true']);
    });

    test('opens nothing for a page it does not name', async () => {
        const shell = await openShell('/admin/elsewhere');
        expect(shell.openHeads()).toEqual([]);
        expect(shell.current()).toEqual([]);
        await shell.press('Billing');
        expect(shell.openHeads()).toEqual(['Billing']);
    });

    test('heads its sections with buttons that say what they open', async () => {
        const shell = await openShell('/admin/tenants');
        expect(shell.menu.attributes('aria-label')).toBe('Main menu');
        for (const name of shell.headNames()) {
            const head = shell.head(name);
            expect(head.element.tagName).toBe('BUTTON');
            expect(head.attributes('type')).toBe('button');
            const list = shell.menu.find(`[id="${head.attributes('aria-controls')}"]`);
            expect(list.element.tagName).toBe('UL');
            expect(list.isVisible()).toBe(head.attributes('aria-expanded') === 'true');
        }
    });
});

describe('what stands in the menu without a head', () => {
    test('a section with a single entry is that entry', async () => {
        const shell = await openShell('/admin/invoices', {
            manifest: manifestOf(['dashboard', 'tenants', 'subscribers', 'invoices']),
        });
        expect(shell.headNames()).toEqual(['Tenants']);
        expect(shell.shown()).toEqual(['Dashboard', 'Invoices']);
        expect(shell.current()).toEqual(['A page']);
    });

    test('a section whose pages the operator may not see is not there', async () => {
        const shell = await openShell('/admin/tenants', {
            manifest: manifestOf(
                ['tenants', 'subscribers', 'invoices', 'openItems'],
                [],
                ['invoices', 'openItems'],
            ),
        });
        expect(shell.headNames()).toEqual(['Tenants']);
    });

    test('entries whose section has no name', async () => {
        const manifest = manifestOf(
            ['tenants', 'subscribers'],
            [page('makes', ''), page('models', '')],
        );
        const shell = await openShell('/admin/makes', { manifest });
        expect(shell.headNames()).toEqual(['Tenants']);
        expect(shell.shown()).toEqual(['makes', 'models']);
    });

    test('everything before the manifest is there, and nothing where nothing is given', async () => {
        const flat = [
            { to: '/admin/dashboard', icon: 'dashboard', label: 'Dashboard' },
            { to: '/admin/tenants', icon: 'business', label: 'Tenants' },
        ];
        const before = await openShell('/admin/tenants', {
            manifest: null,
            staticNavFallback: flat,
        });
        expect(before.headNames()).toEqual([]);
        expect(before.shown()).toEqual(['Dashboard', 'Tenants']);

        const bare = await openShell('/admin/tenants', { manifest: null });
        expect(bare.headNames()).toEqual([]);
        expect(bare.shown()).toEqual([]);
        await bare.wrapper.setProps({ manifest: MANIFEST });
        expect(bare.openHeads()).toEqual(['Tenants']);
    });
});

describe('entries the application adds beside the manifest', () => {
    const localItems = [
        { to: '/admin/help', icon: 'help', label: 'Help' },
        { to: '/admin/news', icon: 'campaign', label: 'News' },
    ];

    test('stand at the end as they are, without a section or with a blank one', async () => {
        for (const props of [{}, { localItemsSection: '' }]) {
            const shell = await openShell('/admin/help', { localItems, ...props });
            expect(shell.headNames()).toEqual(['Tenants', 'Billing', 'Plans & add-ons']);
            expect(shell.shown().slice(-2)).toEqual(['Help', 'News']);
        }
    });

    test('fold like any other under a section of their own', async () => {
        const shell = await openShell('/admin/help', { localItems, localItemsSection: 'Links' });
        expect(shell.headNames().at(-1)).toBe('Links');
        expect(shell.openHeads()).toEqual(['Links']);
    });

    test('join a section of the platform by its word, in every language', async () => {
        const shell = await openShell('/admin/help', { localItems, localItemsSection: 'billing' });
        for (const [locale, name] of [
            ['en', 'Billing'],
            ['de', 'Abrechnung'],
            ['xx', 'Billing'],
        ] as const) {
            shell.i18n.locale.value = locale;
            await flushPromises();
            expect(shell.openHeads()).toEqual([name]);
            expect(shell.shown()).toEqual(expect.arrayContaining(['Help', 'News']));
        }
    });
});

describe('the menu in another language', () => {
    const manifest = manifestOf(
        ['tenants', 'subscribers', 'invoices', 'openItems'],
        [page('makes', 'Referenzdaten', 'Marken'), page('models', 'Referenzdaten', 'Modelle')],
    );
    const overrides: SuperAdminI18nOptions['overrides'] = {
        en: {
            nav: {
                projectPages: { makes: 'Makes' },
                projectSections: { Referenzdaten: 'Reference data' },
            },
        },
        xx: { nav: { projectPages: { makes: 'Markoj' } } },
    };

    test('keeps the section open that the reader opened, a platform one or an own one', async () => {
        const shell = await openShell('/admin/tenants', { manifest }, { overrides });
        const inLanguage = async (locale: string) => {
            shell.i18n.locale.value = locale;
            await flushPromises();
            return shell.openHeads();
        };

        await shell.press('Reference data');
        expect(await inLanguage('de')).toEqual(['Referenzdaten']);
        expect(await inLanguage('xx')).toEqual(['Referencoj']);
        expect(shell.shown()).toEqual(['Markoj', 'Modelle']);

        await shell.press('Klientoj');
        expect(await inLanguage('de')).toEqual(['Mandanten']);
        expect(await inLanguage('en')).toEqual(['Tenants']);
    });

    test('names the application’s own page alike in the header and on the dashboard', async () => {
        const withDashboard = manifestOf(['dashboard'], [page('makes', undefined, 'Marken')]);
        for (const [locale, name] of [
            ['en', 'Makes'],
            ['de', 'Marken'],
            ['xx', 'Markoj'],
        ] as const) {
            const shell = await openShell(
                '/admin/dashboard',
                { manifest: withDashboard },
                { locale, overrides },
            );
            expect(shell.shown()).toContain(name);
            await shell.goTo('/admin/makes');
            expect(shell.wrapper.find('.q-toolbar__title').text()).toContain(name);

            const dashboard = mountWithQuasar(DashboardPage, {
                props: { manifest: withDashboard },
                global: {
                    provide: {
                        ...provideStubResources({ dashboard: { kpi: async () => ({ value: 0 }) } }),
                        [SUPER_ADMIN_I18N_KEY]: shell.i18n,
                    },
                },
            });
            mounted.push(dashboard);
            await flushPromises();
            expect(dashboard.find('.sa-dashboard__shortcut-title').text()).toBe(name);
        }
    });
});

describe('the order of the sections', () => {
    const manifest = manifestOf([
        'dashboard',
        'tenants',
        'subscribers',
        'invoices',
        'openItems',
        'plans',
        'bundles',
        'settings',
        'maintenance',
        'audit',
    ]);

    // None of these is alphabetical: that is how the sections stand when the
    // order or its language does not arrive.
    test('is the platform’s in every language', async () => {
        for (const [locale, heads, entries] of [
            [
                'de',
                ['Mandanten', 'Abrechnung', 'Pläne & Pakete', 'Betrieb'],
                ['Dashboard', 'Alle Mandanten', 'Vertragspartner'],
            ],
            [
                'xx',
                ['Klientoj', 'Billing', 'Plans & add-ons', 'Operations'],
                ['Dashboard', 'All tenants', 'Subscribers'],
            ],
        ] as const) {
            const shell = await openShell('/admin/tenants', { manifest }, { locale });
            expect(shell.headNames()).toEqual(heads);
            expect(shell.shown()).toEqual(entries);
        }
    });

    test('is the application’s where it gives one, with the pages it puts elsewhere', async () => {
        const props = {
            manifest,
            sectionOrder: ['overview', 'catalog', 'customers', 'system', 'billing'],
            standardPageNavSection: { audit: 'customers' },
        };
        for (const [locale, heads, entries] of [
            [
                'de',
                ['Pläne & Pakete', 'Mandanten', 'Betrieb', 'Abrechnung'],
                ['Dashboard', 'Alle Mandanten', 'Vertragspartner', 'Protokoll'],
            ],
            [
                'xx',
                ['Plans & add-ons', 'Klientoj', 'Operations', 'Billing'],
                ['Dashboard', 'All tenants', 'Subscribers', 'Audit log'],
            ],
        ] as const) {
            const shell = await openShell('/admin/tenants', props, { locale });
            expect(shell.headNames()).toEqual(heads);
            expect(shell.shown()).toEqual(entries);
        }
    });
});

describe('the title of a page', () => {
    test('is the menu’s name for it, in every language and where the application renames it', async () => {
        for (const [locale, overrides, name] of [
            ['en', undefined, 'Subscribers'],
            ['de', undefined, 'Vertragspartner'],
            ['xx', undefined, 'Subscribers'],
            ['en', { en: { nav: { pages: { subscribers: 'Customers' } } } }, 'Customers'],
            ['xx', { xx: { nav: { pages: { subscribers: 'Abonantoj' } } } }, 'Abonantoj'],
        ] as const) {
            const shell = await openShell('/admin/subscribers', {}, { locale, overrides });
            expect(shell.wrapper.find('h1').text()).toBe(name);
            expect(shell.menu.find('[aria-current="page"]').text()).toContain(name);
        }
    });
});
