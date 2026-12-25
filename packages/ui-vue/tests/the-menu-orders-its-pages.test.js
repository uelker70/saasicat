// How the menu is ordered and what it calls things, in every language it can
// be read in: the two the platform ships and one an application adds, which is
// based on English and translated in part.

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import {
    DEFAULT_STANDARD_PAGE_ROUTES,
    buildRoutes,
    buildSidebar,
    createSaCatalog,
    defaultSectionOrder,
    navSectionName,
} from '../dist/index.js';

const LANGUAGES = ['de', 'en', 'xx'];

/** The third language, as an application writes it: some words, not all. */
const THIRD_LANGUAGE = {
    label: 'Xx',
    intlLocale: 'en-GB',
    basedOn: 'en',
    messages: {
        nav: {
            pages: { tenants: 'Tenantoj' },
            sections: { billing: 'Fakturado' },
            projectPages: { makes: 'Markoj' },
            projectSections: { Referenzdaten: 'Referencoj' },
        },
    },
};

/** The `nav` words of each language, with an application's own on top. */
function wordsOf(language, overrides) {
    return createSaCatalog({
        additionalLocales: { xx: THIRD_LANGUAGE },
        overrides,
    }).messagesFor(language).nav;
}

function manifestOf(standardPages, projectPages = []) {
    return {
        capabilities: {},
        navigation: {
            standardPages: Object.fromEntries(
                standardPages.map((page) => [page, { enabled: true }]),
            ),
            projectPages: projectPages.map((page) => ({
                label: page.id,
                route: `/admin/${page.id}`,
                componentKey: page.id,
                ...page,
            })),
        },
    };
}

/** The menu as a reader sees it: `[section, [entry, …]]` from top to bottom. */
function menuOf(manifest, nav, { sectionOrder, ...options } = {}) {
    return buildSidebar(buildRoutes(manifest, { nav, ...options }), sectionOrder, nav).map((s) => [
        s.section,
        s.items.map((item) => item.label),
    ]);
}
const sectionsOf = (...args) => menuOf(...args).map(([section]) => section);

// In the order the platform's own manifest serves them.
const ALL_PAGES = [
    'dashboard',
    'tenants',
    'subscribers',
    'contracts',
    'subscriptions',
    'users',
    'pilots',
    'invoices',
    'openItems',
    'reconciliation',
    'plans',
    'bundles',
    'promoCodes',
    'marketingCatalog',
    'discovery',
    'featureWithdrawals',
    'settings',
    'maintenance',
    'platformEmail',
    'platformEmailHistory',
    'audit',
];

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
describe('the menu of the platform’s own pages', () => {
    test('names every page the platform has', () => {
        assert.deepEqual([...ALL_PAGES].sort(), Object.keys(DEFAULT_STANDARD_PAGE_ROUTES).sort());
    });

    test('in English', () => {
        assert.deepEqual(menuOf(manifestOf(ALL_PAGES), wordsOf('en')), [
            ['Overview', ['Dashboard']],
            [
                'Tenants',
                ['All tenants', 'Subscribers', 'Contracts', 'Subscriptions', 'Users', 'Pilots'],
            ],
            ['Billing', ['Invoices', 'Open items', 'Unmatched payments']],
            [
                'Plans & add-ons',
                [
                    'Plans',
                    'Add-ons',
                    'Promo codes',
                    'Pricing page',
                    'Features',
                    'Withdrawn features',
                ],
            ],
            [
                'Operations',
                ['Settings', 'Maintenance', 'Email sender', 'Email history', 'Audit log'],
            ],
        ]);
    });

    test('in German', () => {
        assert.deepEqual(menuOf(manifestOf(ALL_PAGES), wordsOf('de')), [
            ['Übersicht', ['Dashboard']],
            [
                'Mandanten',
                [
                    'Alle Mandanten',
                    'Vertragspartner',
                    'Verträge',
                    'Abonnements',
                    'Benutzer',
                    'Piloten',
                ],
            ],
            ['Abrechnung', ['Rechnungen', 'Offene Posten', 'Ungeklärte Zahlungen']],
            [
                'Pläne & Pakete',
                [
                    'Pläne',
                    'Zusatzpakete',
                    'Promo-Codes',
                    'Preisseite',
                    'Funktionen',
                    'Zurückgezogene Funktionen',
                ],
            ],
            [
                'Betrieb',
                ['Einstellungen', 'Wartung', 'E-Mail-Absender', 'E-Mail-Verlauf', 'Protokoll'],
            ],
        ]);
    });

    // @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
    test('in a language translated in part, the rest is English and nothing is blank', () => {
        const menu = menuOf(manifestOf(ALL_PAGES), wordsOf('xx'));
        assert.deepEqual(
            menu.map(([section]) => section),
            ['Overview', 'Tenants', 'Fakturado', 'Plans & add-ons', 'Operations'],
        );
        assert.deepEqual(menu[1][1].slice(0, 2), ['Tenantoj', 'Subscribers']);
        assert.ok(menu.flat(2).every((word) => word.trim().length > 0));
    });

    test('billing is there only where something is in it', () => {
        const words = wordsOf('en');
        assert.deepEqual(sectionsOf(manifestOf(['dashboard', 'tenants']), words), [
            'Overview',
            'Tenants',
        ]);
        assert.deepEqual(menuOf(manifestOf(['invoices']), words), [['Billing', ['Invoices']]]);
    });

    test('a backend that lists the pages in another order changes the order in a section only', () => {
        const menu = menuOf(manifestOf([...ALL_PAGES].reverse()), wordsOf('en'));
        assert.deepEqual(
            menu.map(([section]) => section),
            ['Overview', 'Tenants', 'Billing', 'Plans & add-ons', 'Operations'],
        );
        assert.deepEqual(menu[2][1], ['Unmatched payments', 'Open items', 'Invoices']);
    });
});

// @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
describe('a section written by its word', () => {
    test('is that section in every language, for a page of the application', () => {
        const manifest = manifestOf(
            ['invoices', 'audit'],
            [{ id: 'datev', navSection: 'billing' }],
        );
        for (const language of LANGUAGES) {
            const words = wordsOf(language);
            assert.deepEqual(
                menuOf(manifest, words)[0],
                [words.sections.billing, [words.pages.invoices, 'datev']],
                language,
            );
        }
    });

    test('is that section for a page of the platform the application moves', () => {
        for (const language of LANGUAGES) {
            const words = wordsOf(language);
            assert.deepEqual(
                menuOf(manifestOf(['contracts', 'invoices']), words, {
                    standardPageNavSection: { contracts: 'billing' },
                }),
                [[words.sections.billing, [words.pages.contracts, words.pages.invoices]]],
                language,
            );
        }
    });

    test('written by the name one language gives it, is that section in that language only', () => {
        const manifest = manifestOf(['invoices'], [{ id: 'datev', navSection: 'Abrechnung' }]);
        assert.deepEqual(menuOf(manifest, wordsOf('de')), [
            ['Abrechnung', ['Rechnungen', 'datev']],
        ]);
        assert.deepEqual(menuOf(manifest, wordsOf('en')), [
            ['Billing', ['Invoices']],
            ['Abrechnung', ['datev']],
        ]);
    });

    test('a word that is no section’s stays the name of a section of its own', () => {
        const words = wordsOf('en');
        for (const written of ['Reference data', 'constructor', '__proto__', 'Billing data', '']) {
            assert.equal(navSectionName(written, words), written);
        }
    });
});

// @requirement SC-UI-035 — The menu groups the pages by what they concern, and opens at the page shown
describe('the order the application gives the sections', () => {
    const manifest = manifestOf(
        ['dashboard', 'tenants', 'invoices', 'plans', 'audit'],
        [{ id: 'makes', navSection: 'Referenzdaten' }],
    );

    test('by word, by name and mixed, in every language', () => {
        for (const language of LANGUAGES) {
            const words = wordsOf(language);
            const { overview, customers, billing, catalog, system } = words.sections;
            const own = navSectionName('Referenzdaten', words);
            const expected = [system, own, billing, catalog, customers, overview];

            for (const sectionOrder of [
                ['system', 'Referenzdaten', 'billing', 'catalog', 'customers', 'overview'],
                expected,
                ['system', own, billing, 'catalog', customers, 'overview'],
            ]) {
                assert.deepEqual(
                    sectionsOf(manifest, words, { sectionOrder }),
                    expected,
                    `${language}: ${sectionOrder.join(', ')}`,
                );
            }
        }
    });

    test('that does not know billing leaves it at the end, and loses nothing', () => {
        const words = wordsOf('de', {
            de: { nav: { sections: { catalog: 'Tarife & Pakete' } } },
        });
        const { overview, customers, catalog, system } = words.sections;
        assert.deepEqual(
            sectionsOf(manifest, words, {
                sectionOrder: [overview, customers, catalog, 'Referenzdaten', system],
            }),
            ['Übersicht', 'Mandanten', 'Tarife & Pakete', 'Referenzdaten', 'Betrieb', 'Abrechnung'],
        );
    });

    test('that names a section twice shows it once', () => {
        assert.deepEqual(
            sectionsOf(manifest, wordsOf('en'), {
                sectionOrder: ['billing', 'Billing', 'overview'],
            }).filter((section) => section === 'Billing'),
            ['Billing'],
        );
    });

    test('the platform’s own is the same by its names and by its words', () => {
        for (const language of LANGUAGES) {
            const words = wordsOf(language);
            assert.deepEqual(
                sectionsOf(manifest, words, { sectionOrder: defaultSectionOrder(words) }),
                sectionsOf(manifest, words),
            );
        }
    });
});

// @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
describe('what the application calls its own pages and sections', () => {
    const manifest = manifestOf(
        ['dashboard'],
        [
            { id: 'makes', label: 'Marken', navSection: 'Referenzdaten' },
            { id: 'models', label: 'Modelle', navSection: 'Referenzdaten' },
        ],
    );
    const own = (overrides, language) => menuOf(manifest, wordsOf(language, overrides)).at(-1);

    test('is what the manifest says where no language names them', () => {
        for (const language of ['de', 'en']) {
            assert.deepEqual(own(undefined, language), ['Referenzdaten', ['Marken', 'Modelle']]);
        }
    });

    test('is what the overrides of the language say, entry by entry', () => {
        const overrides = {
            en: {
                nav: {
                    projectPages: { makes: 'Makes' },
                    projectSections: { Referenzdaten: 'Reference data' },
                },
            },
        };
        assert.deepEqual(own(overrides, 'en'), ['Reference data', ['Makes', 'Modelle']]);
        assert.deepEqual(own(overrides, 'de'), ['Referenzdaten', ['Marken', 'Modelle']]);
    });

    test('is what an added language says, and overrides on top of it add to that', () => {
        assert.deepEqual(own(undefined, 'xx'), ['Referencoj', ['Markoj', 'Modelle']]);
        assert.deepEqual(own({ xx: { nav: { projectPages: { models: 'Modeloj' } } } }, 'xx'), [
            'Referencoj',
            ['Markoj', 'Modeloj'],
        ]);
    });

    test('what an added language leaves out is not taken from the overrides of another', () => {
        const overrides = {
            en: {
                nav: {
                    pages: { subscribers: 'Customers' },
                    sections: { customers: 'Dealerships' },
                    projectPages: { models: 'Models' },
                    projectSections: { Klassen: 'Classes' },
                },
            },
        };
        const mixed = manifestOf(
            ['subscribers'],
            [{ id: 'models', label: 'Modelle', navSection: 'Klassen' }],
        );
        assert.deepEqual(menuOf(mixed, wordsOf('en', overrides)), [
            ['Dealerships', ['Customers']],
            ['Classes', ['Models']],
        ]);
        assert.deepEqual(menuOf(mixed, wordsOf('xx', overrides)), [
            ['Tenants', ['Subscribers']],
            ['Klassen', ['Modelle']],
        ]);
    });

    test('an entry left blank, and one an object inherits, name nothing', () => {
        const blank = {
            en: { nav: { projectPages: { makes: '' }, projectSections: { Referenzdaten: '' } } },
        };
        assert.deepEqual(own(blank, 'en'), ['Referenzdaten', ['Marken', 'Modelle']]);
        assert.deepEqual(
            menuOf(
                manifestOf([], [{ id: 'constructor', label: 'Assembly', navSection: 'toString' }]),
                wordsOf('en'),
            ),
            [['toString', ['Assembly']]],
        );
    });

    test('a page or section the platform does not have cannot be added to its own words', () => {
        const words = wordsOf('en', {
            en: { nav: { pages: { tennants: 'x' }, sections: { biling: 'y' } } },
        });
        assert.equal('tennants' in words.pages, false);
        assert.equal('biling' in words.sections, false);
    });
});
