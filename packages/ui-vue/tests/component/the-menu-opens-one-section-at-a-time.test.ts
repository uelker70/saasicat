// The menu of the administration, as an operator meets it in the shell: the
// section of the page they are on stands open, a click on another opens that
// one instead, and going to a page opens its section again.

import { afterEach, describe, expect, test } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';

import type { AdminManifest } from '@saasicat/core';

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
    props: Partial<InstanceType<typeof AdminLayout>['$props']> = {},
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

/** What the dashboard's tiles are called, in the language of `i18n`. */
async function tileNames(
    manifest: AdminManifest,
    i18n: ReturnType<typeof createSuperAdminI18n>,
): Promise<string[]> {
    const dashboard = mountWithQuasar(DashboardPage, {
        props: { manifest },
        global: {
            provide: {
                ...provideStubResources({ dashboard: { kpi: async () => ({ value: 0 }) } }),
                [SUPER_ADMIN_I18N_KEY]: i18n,
            },
        },
    });
    mounted.push(dashboard);
    await flushPromises();
    return dashboard.findAll('.sa-dashboard__shortcut-title').map((tile) => tile.text());
}

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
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

    // @requirement SC-UI-019 — A row that opens is a control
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

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
describe('what stands in the menu without a head', () => {
    test('a section with a single entry is that entry', async () => {
        const shell = await openShell('/admin/invoices', {
            manifest: manifestOf(['dashboard', 'tenants', 'subscribers', 'invoices']),
        });
        expect(shell.headNames()).toEqual(['Tenants']);
        expect(shell.shown()).toEqual(['Dashboard', 'Invoices']);
        expect(shell.current()).toEqual(['A page']);
    });

    // @requirement SC-ADM-015 — The administration only offers what the application actually has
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

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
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

    // @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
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

    test('stand after the pages of the manifest in a section both fill', async () => {
        const shell = await openShell('/admin/help', { localItems, localItemsSection: 'billing' });
        expect(shell.shown()).toEqual([
            'Dashboard',
            'Invoices',
            'Open items',
            'Help',
            'News',
            'Audit log',
        ]);
    });

    test('stand in a section only they fill where the platform’s order puts it', async () => {
        const manifest = manifestOf(['dashboard', 'tenants', 'subscribers', 'plans', 'bundles']);
        const shell = await openShell('/admin/tenants', {
            manifest,
            localItems,
            localItemsSection: 'billing',
        });
        expect(shell.headNames()).toEqual(['Tenants', 'Billing', 'Plans & add-ons']);
    });

    test('stand in a section only they fill where the application’s order puts it', async () => {
        const order = { sectionOrder: ['overview', 'Links', 'catalog', 'customers', 'billing'] };
        const shell = await openShell('/admin/help', {
            localItems,
            localItemsSection: 'Links',
            ...order,
        });
        expect(shell.headNames()).toEqual(['Links', 'Plans & add-ons', 'Tenants', 'Billing']);
        expect(shell.openHeads()).toEqual(['Links']);

        const unnamed = await openShell('/admin/help', { localItems, ...order });
        expect(unnamed.shown().slice(-2)).toEqual(['Help', 'News']);
    });

    test('stand after the fallback before the manifest is there, whatever their section', async () => {
        const shell = await openShell('/admin/help', {
            manifest: null,
            staticNavFallback: [{ to: '/admin/tenants', icon: 'business', label: 'Tenants' }],
            localItems,
            localItemsSection: 'Links',
            sectionOrder: ['Links', 'customers'],
        });
        expect(shell.headNames()).toEqual([]);
        expect(shell.shown()).toEqual(['Tenants', 'Help', 'News']);
    });
});

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
describe('an entry whose address holds more than a path', () => {
    const reports = [
        { to: '/admin/reports?view=open', icon: 'pending', label: 'Open reports' },
        { to: '/admin/reports?view=closed', icon: 'done', label: 'Closed reports' },
        { to: '/admin/reports/annual#totals', icon: 'functions', label: 'Annual totals' },
        { to: '/admin/händler', icon: 'store', label: 'Dealers' },
    ];
    const openReports = (path: string) =>
        openShell(path, { localItems: reports, localItemsSection: 'Reports' });
    /** Each entry that carries `aria-current`, with its value. */
    const marked = (shell: Awaited<ReturnType<typeof openShell>>) =>
        shell.menu
            .findAll('a[aria-current]')
            .map((a) => [a.findAll('.q-item__section')[1]!.text(), a.attributes('aria-current')]);
    const title = (shell: Awaited<ReturnType<typeof openShell>>) =>
        shell.wrapper.find('.q-toolbar__title').text();

    test('is marked once it is clicked, and its section stays open', async () => {
        const shell = await openReports('/admin/tenants');
        await shell.press('Reports');
        for (const { label } of reports) {
            const link = shell.menu.findAll('a').find((a) => a.text().includes(label))!;
            await link.trigger('click');
            await flushPromises();
            expect(shell.openHeads()).toEqual(['Reports']);
            expect(marked(shell)).toEqual([[label, 'page']]);
            expect(title(shell)).toContain(label);
        }
    });

    test('is found by a path the browser has escaped', async () => {
        const shell = await openReports('/admin/h%C3%A4ndler');
        expect(shell.openHeads()).toEqual(['Reports']);
        expect(marked(shell)).toEqual([['Dealers', 'page']]);
        expect(title(shell)).toContain('Dealers');
    });

    test('is the first of its path where none is the address shown', async () => {
        const shell = await openReports('/admin/reports?view=all');
        expect(marked(shell)).toEqual([['Open reports', 'page']]);
    });

    test('has the pages below it', async () => {
        const shell = await openReports('/admin/reports/2026-7');
        expect(shell.openHeads()).toEqual(['Reports']);
        expect(marked(shell)).toEqual([['Open reports', 'true']]);
        expect(title(shell)).not.toContain('Open reports');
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

    // @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
    // @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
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

    // @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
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

            expect(await tileNames(withDashboard, shell.i18n)).toEqual([name]);
        }
    });
});

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
// @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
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

// @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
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
            expect(await tileNames(MANIFEST, shell.i18n)).toContain(name);
        }
    });
});
