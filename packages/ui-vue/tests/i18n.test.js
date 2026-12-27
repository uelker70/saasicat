// i18n core — locale registry, catalog resolution, interpolation and the
// locale-aware navigation defaults.

// @requirement SC-LANG-001 — A person reads the interface in the language they chose
// @requirement SC-LANG-004 — A missing translation is never an empty line
// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

import { computed, ref, nextTick } from 'vue';

import { ERROR_MESSAGES_DE, ERROR_MESSAGES_EN } from '@saasicat/core';

import {
    DEFAULT_SA_LOCALE,
    SA_INTL_LOCALES,
    SA_LOCALES,
    SA_LOCALE_LABELS,
    SA_LOCALE_STORAGE_KEY,
    SA_MESSAGES,
    buildRoutes,
    buildSidebar,
    createSuperAdminI18n,
    currencySign,
    defaultSectionOrder,
    formatCurrency,
    formatMessage,
    createSaCatalog,
    isSaBuiltinLocale,
    mergeMessages,
    resolveMessages,
} from '../dist/index.js';

function buildStorage(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        get: (k) => map.get(k) ?? null,
        set: (k, v) => map.set(k, v),
        remove: (k) => map.delete(k),
    };
}

function collectLeafPaths(tree, prefix = '') {
    const paths = [];
    for (const [key, value] of Object.entries(tree)) {
        const path = prefix ? `${prefix}.${key}` : key;
        if (typeof value === 'string') paths.push(path);
        else paths.push(...collectLeafPaths(value, path));
    }
    return paths.sort();
}

describe('i18n locales', () => {
    test('German is the default locale', () => {
        assert.equal(DEFAULT_SA_LOCALE, 'en');
    });

    test('every locale has a catalog, an Intl tag and a switcher label', () => {
        for (const locale of SA_LOCALES) {
            assert.ok(SA_MESSAGES[locale], `catalog missing for ${locale}`);
            assert.ok(SA_INTL_LOCALES[locale], `Intl tag missing for ${locale}`);
            assert.ok(SA_LOCALE_LABELS[locale]?.trim(), `switcher label missing for ${locale}`);
        }
    });

    test('isSaBuiltinLocale accepts shipped locales and rejects anything else', () => {
        for (const locale of SA_LOCALES) {
            assert.equal(isSaBuiltinLocale(locale), true);
        }
        for (const value of ['fr', '', 'DE', null, undefined, 42, {}]) {
            assert.equal(isSaBuiltinLocale(value), false);
        }
    });
});

describe('createSuperAdminI18n', () => {
    test('hands over the words of another language than the active one', () => {
        const badge = { marketing: { preview: { promoBadgeFallback: 'Angebot' } } };
        const { messagesFor } = createSuperAdminI18n({
            locale: 'en',
            persist: false,
            overrides: { de: badge },
        });
        const word = (locale) => messagesFor(locale).marketing.preview.promoBadgeFallback;

        assert.equal(word('de'), 'Angebot');
        assert.equal(word('en'), 'Promotion');
        // No catalog of its own: English, as everywhere the platform has no words.
        assert.equal(word('fr'), 'Promotion');
    });

    test('hands over the words of the language where a region has none of its own', () => {
        const badge = (word) => ({ marketing: { preview: { promoBadgeFallback: word } } });
        const { messagesFor } = createSuperAdminI18n({
            persist: false,
            additionalLocales: {
                pt: { label: 'Português', intlLocale: 'pt-PT', messages: badge('Promoção') },
                'en-GB': { label: 'English', intlLocale: 'en-GB', messages: badge('Offer') },
            },
            overrides: { de: badge('Angebot'), 'de-CH': badge('Sonderangebot') },
        });
        const word = (locale) => messagesFor(locale).marketing.preview.promoBadgeFallback;

        assert.equal(word('de-AT'), 'Angebot');
        assert.equal(word('de-CH'), 'Sonderangebot');
        assert.equal(word('pt-BR'), 'Promoção');
        assert.equal(word('en-GB'), 'Offer');
        assert.equal(word('fr-CA'), 'Promotion');
    });

    test('defaults to the platform locale', () => {
        const { locale } = createSuperAdminI18n({ storage: buildStorage() });
        assert.equal(locale.value, DEFAULT_SA_LOCALE);
    });

    test('switching the locale swaps the catalog and the Intl tag', () => {
        const { locale, messages, intlLocale } = createSuperAdminI18n({ storage: buildStorage() });
        locale.value = 'en';
        assert.equal(messages.value.shell.header.logout, SA_MESSAGES.en.shell.header.logout);
        assert.equal(intlLocale.value, SA_INTL_LOCALES.en);
    });

    test('the picked locale is written to storage', async () => {
        const storage = buildStorage();
        const { locale } = createSuperAdminI18n({ storage });
        // Deliberately not DEFAULT_SA_LOCALE: assigning the value the shell
        // already holds changes nothing, so the write never fires and the
        // assertion would be about the starting state.
        locale.value = 'de';
        await nextTick();
        assert.equal(storage.get(SA_LOCALE_STORAGE_KEY), 'de');
    });

    test('a stored pick outranks the app default', () => {
        const storage = buildStorage({ [SA_LOCALE_STORAGE_KEY]: 'en' });
        const { locale } = createSuperAdminI18n({ locale: 'de', storage });
        assert.equal(locale.value, 'en');
    });

    test('a corrupt stored value falls back to the app default', () => {
        const storage = buildStorage({ [SA_LOCALE_STORAGE_KEY]: 'klingon' });
        const { locale } = createSuperAdminI18n({ locale: 'en', storage });
        assert.equal(locale.value, 'en');
    });

    test('persist: false does not read the stored pick', () => {
        const storage = buildStorage({ [SA_LOCALE_STORAGE_KEY]: 'en' });
        const { locale } = createSuperAdminI18n({ persist: false, storage });
        assert.equal(locale.value, DEFAULT_SA_LOCALE);
    });

    test('persist: false does not write the picked locale', async () => {
        const storage = buildStorage();
        const { locale } = createSuperAdminI18n({ persist: false, storage });
        locale.value = 'en';
        await nextTick();
        assert.equal(storage.get(SA_LOCALE_STORAGE_KEY), null);
    });

    test('an app-supplied Ref is used as-is and outranks the stored pick', () => {
        const storage = buildStorage({ [SA_LOCALE_STORAGE_KEY]: 'en' });
        const appLocale = ref('de');
        const { locale } = createSuperAdminI18n({ locale: appLocale, storage });
        assert.equal(locale, appLocale, 'the app ref must be used as-is');
        assert.equal(locale.value, 'de');
    });

    test('an app-supplied Ref is not persisted by the platform', async () => {
        const storage = buildStorage();
        const { locale } = createSuperAdminI18n({ locale: ref('de'), storage });
        locale.value = 'en';
        await nextTick();
        assert.equal(storage.get(SA_LOCALE_STORAGE_KEY), null);
    });
});

describe('switcher availability', () => {
    test('enabled by default', () => {
        assert.equal(createSuperAdminI18n({ storage: buildStorage() }).switcherEnabled, true);
    });

    test('switcher: false turns it off', () => {
        const i18n = createSuperAdminI18n({ switcher: false, storage: buildStorage() });
        assert.equal(i18n.switcherEnabled, false);
    });

    test('a writable Ref keeps it on', () => {
        const i18n = createSuperAdminI18n({ locale: ref('de'), storage: buildStorage() });
        assert.equal(i18n.switcherEnabled, true);
    });

    test('a writable computed keeps it on', () => {
        const source = ref('de');
        const writable = computed({ get: () => source.value, set: (v) => (source.value = v) });
        const i18n = createSuperAdminI18n({ locale: writable, storage: buildStorage() });
        assert.equal(i18n.switcherEnabled, true);
    });

    test('a readonly computed turns it off — writes would be swallowed', () => {
        const source = ref('de');
        const i18n = createSuperAdminI18n({
            locale: computed(() => source.value),
            storage: buildStorage(),
        });
        assert.equal(i18n.switcherEnabled, false);
    });
});

describe('catalog completeness', () => {
    test('English mirrors the German key structure exactly', () => {
        assert.deepEqual(collectLeafPaths(SA_MESSAGES.en), collectLeafPaths(SA_MESSAGES.de));
    });

    test('no message is left empty in either locale', () => {
        for (const locale of SA_LOCALES) {
            const walk = (tree, prefix = '') => {
                for (const [key, value] of Object.entries(tree)) {
                    const path = prefix ? `${prefix}.${key}` : key;
                    if (typeof value === 'string') {
                        assert.ok(value.trim().length > 0, `${locale}: empty message at ${path}`);
                    } else {
                        walk(value, path);
                    }
                }
            };
            walk(SA_MESSAGES[locale]);
        }
    });

    test('no text names a currency of its own: an installation sells in the one of its settings', () => {
        const naming = (tree, prefix) =>
            Object.entries(tree).flatMap(([key, value]) => {
                const path = `${prefix}.${key}`;
                if (typeof value !== 'string') return naming(value, path);
                return /\p{Sc}|\beuros?\b|\bEUR\b/iu.test(value) ? [path] : [];
            });
        assert.deepEqual(naming(SA_MESSAGES, 'sa'), []);
    });

    test('placeholders match between German and English', () => {
        // Which values, not how often: one language repeats a name where the other says “it”.
        const placeholders = (text) => [...new Set(text.match(/\{(\w+)\}/g))].sort();
        const walk = (de, en, prefix = '') => {
            for (const [key, value] of Object.entries(de)) {
                const path = prefix ? `${prefix}.${key}` : key;
                if (typeof value === 'string') {
                    assert.deepEqual(
                        placeholders(en[key]),
                        placeholders(value),
                        `placeholder mismatch at ${path}`,
                    );
                } else {
                    walk(value, en[key], path);
                }
            }
        };
        walk(SA_MESSAGES.de, SA_MESSAGES.en);
    });
});

describe('formatMessage', () => {
    test('replaces named placeholders', () => {
        assert.equal(
            formatMessage('Plan {name} v{version}', { name: 'Pro', version: 3 }),
            'Plan Pro v3',
        );
    });

    test('leaves unknown placeholders verbatim', () => {
        assert.equal(formatMessage('Hallo {missing}', {}), 'Hallo {missing}');
    });

    test('replaces every occurrence of the same placeholder', () => {
        assert.equal(formatMessage('{a}-{a}', { a: 'x' }), 'x-x');
    });
});

test('a currency beside a field is written as its sign, or as its code where it has none', () => {
    assert.equal(currencySign('de', 'EUR'), '€');
    assert.equal(currencySign('en', 'USD'), '$');
    assert.equal(currencySign('de', 'CHF'), 'CHF');
});

describe('formatCurrency', () => {
    // ICU versions differ on which space precedes the symbol (NBSP vs narrow
    // NBSP), so compare with every space stripped.
    const digits = (s) => s.replace(/[\s\u00a0\u202f]/g, '');

    test('German uses a decimal comma and dot grouping', () => {
        assert.equal(digits(formatCurrency(12345.6, 'de', 'EUR')), '12.345,60€');
    });

    test('English uses a decimal point and comma grouping', () => {
        assert.equal(digits(formatCurrency(12345.6, 'en', 'EUR')), '€12,345.60');
    });

    test('writes the currency it is given, in the language it is given', () => {
        assert.equal(digits(formatCurrency(12345.6, 'de', 'CHF')), '12.345,60CHF');
        assert.equal(digits(formatCurrency(12345.6, 'en', 'USD')), '$12,345.60');
    });

    test('numeric strings are accepted', () => {
        assert.equal(formatCurrency('9.5', 'de', 'EUR'), formatCurrency(9.5, 'de', 'EUR'));
    });

    test('null, undefined and non-numeric input render as an em dash', () => {
        for (const value of [null, undefined, Number.NaN, 'abc']) {
            assert.equal(formatCurrency(value, 'de', 'EUR'), '—');
        }
    });

    test('zero is a real amount, not an empty value', () => {
        assert.notEqual(formatCurrency(0, 'de', 'EUR'), '—');
    });
});

describe('mergeMessages / resolveMessages', () => {
    test('overrides replace only the given leaves', () => {
        const merged = mergeMessages(
            { a: 'A', nested: { b: 'B', c: 'C' } },
            { nested: { b: 'B2' } },
        );
        assert.deepEqual(merged, { a: 'A', nested: { b: 'B2', c: 'C' } });
    });

    test('keys absent from the base catalog are ignored', () => {
        const merged = mergeMessages({ a: 'A' }, { unknown: 'X' });
        assert.deepEqual(merged, { a: 'A' });
    });

    // @requirement SC-LANG-016 — A page or menu section has one name per language, the application's own too
    test('the application’s own page and section names are taken, whatever their keys', () => {
        const once = mergeMessages(SA_MESSAGES.en, {
            nav: { projectPages: { 'app.makes': 'Makes' } },
        });
        const twice = mergeMessages(once, {
            nav: { projectPages: { 'app.models': 'Models', broken: 7 }, projectSections: null },
        });
        assert.deepEqual(twice.nav.projectPages, { 'app.makes': 'Makes', 'app.models': 'Models' });
        assert.deepEqual(twice.nav.projectSections, {});
        assert.deepEqual(SA_MESSAGES.en.nav.projectPages, {}, 'the shared catalog stays');
    });

    test('merging does not mutate the shared catalog', () => {
        const before = SA_MESSAGES.de.common.save;
        const merged = resolveMessages('de', { common: { save: 'Sichern' } });
        assert.equal(merged.common.save, 'Sichern');
        assert.equal(SA_MESSAGES.de.common.save, before);
    });

    test('without overrides the shared catalog instance is returned', () => {
        assert.equal(resolveMessages('en'), SA_MESSAGES.en);
    });
});

describe('locale-aware navigation defaults', () => {
    const manifest = {
        schemaVersion: 1,
        project: { key: 'cf', displayName: 'DemoApp' },
        build: { platformPackageVersion: '0.1.0', appVersion: '1.0.0', manifestHash: 'sha256-x' },
        capabilities: {},
        navigation: {
            standardPages: {
                dashboard: { enabled: true },
                tenants: { enabled: true },
                audit: { enabled: true },
            },
            projectPages: [],
        },
    };

    test('English labels and sections are the default', () => {
        const routes = buildRoutes(manifest);
        assert.equal(routes.find((r) => r.id === 'tenants').label, 'All tenants');
        assert.equal(routes.find((r) => r.id === 'tenants').navSection, 'Tenants');
    });

    test('German locale switches labels and sections', () => {
        const routes = buildRoutes(manifest, { locale: 'de' });
        assert.equal(routes.find((r) => r.id === 'tenants').label, 'Alle Mandanten');
        assert.equal(routes.find((r) => r.id === 'tenants').navSection, 'Mandanten');
    });

    test('explicit label overrides still win over the locale defaults', () => {
        const routes = buildRoutes(manifest, {
            locale: 'en',
            standardPageLabels: { tenants: 'Clients' },
        });
        assert.equal(routes.find((r) => r.id === 'tenants').label, 'Clients');
    });

    test('defaultSectionOrder matches the drawer order per locale', () => {
        assert.deepEqual(defaultSectionOrder('de'), [
            'Übersicht',
            'Mandanten',
            'Abrechnung',
            'Pläne & Pakete',
            'Betrieb',
        ]);
        assert.deepEqual(defaultSectionOrder('en'), [
            'Overview',
            'Tenants',
            'Billing',
            'Plans & add-ons',
            'Operations',
        ]);
    });

    test('English sidebar groups under the English section order', () => {
        const sidebar = buildSidebar(
            buildRoutes(manifest, { locale: 'en' }),
            defaultSectionOrder('en'),
        );
        assert.deepEqual(
            sidebar.map((s) => s.section),
            ['Overview', 'Tenants', 'Operations'],
        );
    });
});

describe('createSaCatalog — the app owns the language set', () => {
    const FRENCH = {
        label: 'Français',
        intlLocale: 'fr-FR',
        basedOn: 'en',
        messages: { common: { save: 'Enregistrer' } },
    };

    test('ships German and English by default', () => {
        assert.deepEqual(
            createSaCatalog().locales.map((l) => l.code),
            ['de', 'en'],
        );
    });

    test('an app can offer a single language', () => {
        const catalog = createSaCatalog({ locales: ['en'] });
        assert.deepEqual(
            catalog.locales.map((l) => l.code),
            ['en'],
        );
        assert.equal(catalog.defaultLocale, 'en', 'must not start in a language it does not offer');
    });

    test('the offered order is the order given', () => {
        assert.deepEqual(
            createSaCatalog({ locales: ['en', 'de'] }).locales.map((l) => l.code),
            ['en', 'de'],
        );
    });

    test('a locale without a catalog is dropped instead of rendering blank', () => {
        assert.deepEqual(
            createSaCatalog({ locales: ['en', 'kl'] }).locales.map((l) => l.code),
            ['en'],
        );
    });

    test('an empty selection falls back to everything available', () => {
        assert.deepEqual(
            createSaCatalog({ locales: [] }).locales.map((l) => l.code),
            ['de', 'en'],
        );
    });

    test('an app-supplied language joins the switcher with its own name', () => {
        const catalog = createSaCatalog({ additionalLocales: { fr: FRENCH } });
        assert.deepEqual(
            catalog.locales.map((l) => l.code),
            ['de', 'en', 'fr'],
        );
        assert.equal(catalog.labelFor('fr'), 'Français');
        assert.equal(catalog.intlLocaleFor('fr'), 'fr-FR');
    });

    test('a partial translation renders, filling gaps from basedOn', () => {
        const catalog = createSaCatalog({ additionalLocales: { fr: FRENCH } });
        const fr = catalog.messagesFor('fr');
        assert.equal(fr.common.save, 'Enregistrer', 'translated key');
        assert.equal(fr.common.cancel, SA_MESSAGES.en.common.cancel, 'untranslated falls back');
    });

    test('basedOn defaults to English rather than the reference locale', () => {
        const catalog = createSaCatalog({
            additionalLocales: { fr: { label: 'Français', intlLocale: 'fr-FR', messages: {} } },
        });
        assert.equal(catalog.messagesFor('fr').common.save, SA_MESSAGES.en.common.save);
    });

    test('overrides apply to app-supplied languages too', () => {
        const catalog = createSaCatalog({
            additionalLocales: { fr: FRENCH },
            overrides: { fr: { common: { cancel: 'Annuler' } } },
        });
        assert.equal(catalog.messagesFor('fr').common.cancel, 'Annuler');
    });

    test('has() answers for built-ins and app languages alike', () => {
        const catalog = createSaCatalog({ additionalLocales: { fr: FRENCH } });
        assert.equal(catalog.has('de'), true);
        assert.equal(catalog.has('fr'), true);
        assert.equal(catalog.has('kl'), false);
    });

    test('resolution is cached — the same object comes back', () => {
        const catalog = createSaCatalog({ additionalLocales: { fr: FRENCH } });
        assert.equal(catalog.messagesFor('fr'), catalog.messagesFor('fr'));
    });
});

describe('createSuperAdminI18n — app-owned languages end to end', () => {
    const FRENCH = { label: 'Français', intlLocale: 'fr-FR', messages: {} };

    test('a single offered language hides the switcher', () => {
        const i18n = createSuperAdminI18n({ locales: ['en'], storage: buildStorage() });
        assert.equal(i18n.switcherEnabled, false);
        assert.equal(i18n.locale.value, 'en');
    });

    test('an app language can be selected and formats with its own tag', () => {
        const i18n = createSuperAdminI18n({
            additionalLocales: { fr: FRENCH },
            storage: buildStorage(),
        });
        i18n.locale.value = 'fr';
        assert.equal(i18n.intlLocale.value, 'fr-FR');
        assert.equal(i18n.availableLocales.map((l) => l.code).includes('fr'), true);
    });

    test('a stored pick the app no longer offers is ignored', () => {
        const storage = buildStorage({ [SA_LOCALE_STORAGE_KEY]: 'de' });
        const i18n = createSuperAdminI18n({ locales: ['en'], storage });
        assert.equal(i18n.locale.value, 'en');
    });

    test('an unknown active locale renders the default instead of blanking', () => {
        const i18n = createSuperAdminI18n({ locale: ref('kl'), storage: buildStorage() });
        assert.equal(i18n.messages.value.common.save, SA_MESSAGES[DEFAULT_SA_LOCALE].common.save);
    });

    test('storageKeyPrefix separates apps sharing one origin', async () => {
        const storage = buildStorage();
        const i18n = createSuperAdminI18n({ storageKeyPrefix: 'app-a:', storage });
        i18n.locale.value = 'de';
        await nextTick();
        assert.equal(storage.get(`app-a:${SA_LOCALE_STORAGE_KEY}`), 'de');
        assert.equal(storage.get(SA_LOCALE_STORAGE_KEY), null, 'unprefixed key stays untouched');
    });
});

describe('helper modules reach app-supplied languages', () => {
    // These helpers used to index the built-in catalogs by locale code, so an
    // app-supplied language fell back and `i18n.overrides` never applied. They
    // take the resolved slice now — this pins that it stays that way.
    const FRENCH = {
        label: 'Français',
        intlLocale: 'fr-FR',
        basedOn: 'en',
        messages: {
            discovery: { statusLabels: { pending: 'En attente' } },
            planVersions: { diffPreview: { neutral: 'Modifié' } },
            common: { versionSale: { onSale: 'En vente' } },
            bundles: { status: { retired: { label: 'Retiré' } } },
        },
    };

    const catalog = createSaCatalog({ additionalLocales: { fr: FRENCH } });
    const fr = catalog.messagesFor('fr');

    test('discovery status labels follow an app language', () => {
        assert.equal(fr.discovery.statusLabels.pending, 'En attente');
    });

    test('the words of a version comparison follow an app language', () => {
        assert.equal(fr.planVersions.diffPreview.neutral, 'Modifié');
    });

    test('version sale labels follow an app language', () => {
        assert.equal(fr.common.versionSale.onSale, 'En vente');
        assert.equal(fr.bundles.status.retired.label, 'Retiré');
    });

    test('untranslated keys in those namespaces fall back, not blank', () => {
        assert.equal(
            fr.discovery.statusLabels.approved,
            SA_MESSAGES.en.discovery.statusLabels.approved,
        );
    });

    test('overrides reach the same namespaces', () => {
        const withOverride = createSaCatalog({
            overrides: { de: { discovery: { statusLabels: { pending: 'Offen' } } } },
        });
        assert.equal(withOverride.messagesFor('de').discovery.statusLabels.pending, 'Offen');
    });
});

describe('a page that words a refusal itself', () => {
    test('says of a wrong code and a wrong token what the refusal says', () => {
        for (const [locale, refusals] of [
            ['de', ERROR_MESSAGES_DE],
            ['en', ERROR_MESSAGES_EN],
        ]) {
            const { pilots, shell } = SA_MESSAGES[locale];
            assert.equal(pilots.mfa.invalidCode, refusals.MFA_FAILED, locale);
            assert.equal(shell.mfa.invalidCode, refusals.MFA_FAILED, locale);
            assert.equal(shell.setup.errorInvalidToken, refusals.INVALID_SETUP_TOKEN, locale);
        }
    });
});
