// The menu for a shell of the application's own: `useNav` calls the pages and
// sections what the interface calls them, so the menu and the title of a page
// say one name there too.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { createApp, ref } from 'vue';

import { SUPER_ADMIN_I18N_KEY, createSuperAdminI18n, SA_MESSAGES, useNav } from '../dist/index.js';

const MANIFEST = {
    capabilities: {},
    navigation: {
        standardPages: Object.fromEntries(
            ['dashboard', 'tenants', 'invoices', 'plans', 'audit'].map((page) => [
                page,
                { enabled: true },
            ]),
        ),
        projectPages: [
            {
                id: 'app.makes',
                label: 'Marken',
                route: '/admin/makes',
                componentKey: 'app.makes',
                navSection: 'Referenzdaten',
            },
        ],
    },
};

const I18N = {
    persist: false,
    additionalLocales: {
        xx: {
            label: 'Xx',
            intlLocale: 'en-GB',
            basedOn: 'en',
            messages: {
                nav: {
                    pages: { tenants: 'Tenantoj' },
                    sections: { customers: 'Klientoj' },
                    projectPages: { 'app.makes': 'Markoj' },
                    projectSections: { Referenzdaten: 'Referencoj' },
                },
            },
        },
    },
    overrides: {
        en: {
            nav: { pages: { tenants: 'Dealerships' }, sections: { customers: 'Dealers' } },
        },
    },
};

/** `useNav` in an interface that speaks `locale`, and its menu as `[section, [entry, …]]`. */
function navIn(locale, options, manifest = ref(MANIFEST)) {
    const i18n = createSuperAdminI18n({ ...I18N, locale });
    const app = createApp({});
    app.provide(SUPER_ADMIN_I18N_KEY, i18n);
    const nav = app.runWithContext(() => useNav(manifest, options));
    return {
        i18n,
        nav,
        menu: () => nav.sidebar.value.map((s) => [s.section, s.items.map((item) => item.label)]),
    };
}

// @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
describe('the menu of a shell of the application’s own', () => {
    test('says the names the installation gives, in the platform’s order', () => {
        assert.deepEqual(navIn('en').menu(), [
            ['Overview', ['Dashboard']],
            ['Dealers', ['Dealerships']],
            ['Billing', ['Invoices']],
            ['Plans & add-ons', ['Plans']],
            ['Operations', ['Audit log']],
            ['Referenzdaten', ['Marken']],
        ]);
    });

    test('says the names of a language the application adds, and follows the switcher', () => {
        const { i18n, nav, menu } = navIn('en');
        i18n.locale.value = 'xx';
        assert.deepEqual(menu(), [
            ['Overview', ['Dashboard']],
            ['Klientoj', ['Tenantoj']],
            ['Billing', ['Invoices']],
            ['Plans & add-ons', ['Plans']],
            ['Operations', ['Audit log']],
            ['Referencoj', ['Markoj']],
        ]);
        assert.equal(nav.routes.value.find((r) => r.id === 'tenants').label, 'Tenantoj');
        i18n.locale.value = 'de';
        assert.deepEqual(menu()[1], ['Mandanten', ['Alle Mandanten']]);
    });

    test('reads the platform’s words where the caller names a language', () => {
        for (const [locale, section] of [
            ['en', ['Tenants', ['All tenants']]],
            ['de', ['Mandanten', ['Alle Mandanten']]],
            ['unknown', ['Tenants', ['All tenants']]],
        ]) {
            const { menu } = navIn('xx', { locale });
            assert.deepEqual(menu()[1], section, locale);
        }
    });

    test('reads the words the caller hands it, before any language', () => {
        const words = {
            ...SA_MESSAGES.de.nav,
            sections: { ...SA_MESSAGES.de.nav.sections, customers: 'Autohäuser' },
        };
        for (const options of [{ nav: words }, { nav: words, locale: 'en' }]) {
            assert.deepEqual(navIn('en', options).menu().slice(0, 3), [
                ['Übersicht', ['Dashboard']],
                ['Autohäuser', ['Alle Mandanten']],
                ['Abrechnung', ['Rechnungen']],
            ]);
        }
    });

    test('is empty until the manifest is there', () => {
        const manifest = ref(null);
        const { menu, nav } = navIn('en', {}, manifest);
        assert.deepEqual(menu(), []);
        assert.deepEqual(nav.routes.value, []);
        manifest.value = MANIFEST;
        assert.equal(menu().length, 6);
    });
});
