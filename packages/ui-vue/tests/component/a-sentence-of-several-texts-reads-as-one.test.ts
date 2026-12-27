// A sentence the page puts together from several texts.
//
// A name out of the code, a language key or a tenant stands in the middle of
// it, and each text on its own looks right. Only the sentence as it is read
// shows a missing space, a word that no longer fits or a quotation mark of the
// other language.

// @requirement SC-LANG-005 — Every string on a screen follows the language that was chosen

import type { VueWrapper } from '@vue/test-utils';
import { afterEach, describe, expect, test } from 'vitest';
import { ref, type App, type Component } from 'vue';

import SuperAdminSetupWizard from '../../src/auth/SuperAdminSetupWizard.vue';
import type { HttpClient } from '../../src/client/types.js';
import TenantActionConfirmDialog from '../../src/features/tenant/TenantActionConfirmDialog.vue';
import DiscoveryFeatureCard from '../../src/internal/discovery-page/DiscoveryFeatureCard.vue';
import DiscoveryQuotaCard from '../../src/internal/discovery-page/DiscoveryQuotaCard.vue';
import DiscoveryPage from '../../src/pages/DiscoveryPage.vue';
import { mountWithQuasar } from '../../src/testing/mount-with-quasar.js';
import {
    SUPER_ADMIN_BRAND_KEY,
    SUPER_ADMIN_ENDPOINTS_KEY,
    SUPER_ADMIN_HTTP_KEY,
} from '../../src/vue/super-admin-context.js';
import { createSuperAdminI18n, SUPER_ADMIN_I18N_KEY } from '../../src/vue/use-super-admin-i18n.js';
import { settle } from './support/dialog-flow.js';
import { provideStubResources } from './support/stub-resources.js';

type Locale = 'de' | 'en';

const mounted: VueWrapper[] = [];
afterEach(() => {
    while (mounted.length) mounted.pop()?.unmount();
    document.body.innerHTML = '';
});

async function mountIn(
    locale: Locale,
    page: Component,
    props: object,
    setUp: { provide?: object; install?: (app: App) => void } = {},
): Promise<VueWrapper> {
    const wrapper = mountWithQuasar(page, {
        attachTo: document.body,
        props,
        global: {
            provide: setUp.provide,
            plugins: [
                (app: App) => {
                    app.provide(
                        SUPER_ADMIN_I18N_KEY,
                        createSuperAdminI18n({ locale: ref(locale) }),
                    );
                    setUp.install?.(app);
                },
            ],
        },
    });
    mounted.push(wrapper);
    await settle();
    return wrapper;
}

/** The text of what `selector` finds anywhere on the screen, with single spaces. */
function read(selector: string): string {
    const text = document.querySelector(selector)?.textContent ?? '';
    return text.split(/\s/).filter(Boolean).join(' ');
}

const ENTRY = {
    label: 'Export',
    description: null,
    icon: null,
    tier: null,
    replaces: [],
    successorKey: null,
    approvedAt: null,
    i18n: {},
};

describe('the catalogue of features', () => {
    const open = (locale: Locale) =>
        mountIn(
            locale,
            DiscoveryPage,
            { activeLocales: ['de'] },
            {
                provide: provideStubResources({
                    catalog: {
                        capabilities: async () => [
                            { capabilityKey: 'export.csv', featureKey: null, codeStatus: 'active' },
                            {
                                capabilityKey: 'export.xml',
                                featureKey: null,
                                codeStatus: 'retired',
                            },
                        ],
                        features: async () => [],
                        quotas: async () => [],
                    },
                    discovery: { read: async () => ({ status: 'unchanged' }) },
                }),
            },
        );

    test.each([
        [
            'de',
            'Was der Code zurzeit umsetzt. Erst was freigegeben ist, kann in Pläne und Zusatzpakete.',
        ],
        [
            'en',
            'What the code currently implements. Only what is approved can go into plans and add-ons.',
        ],
    ] as const)('in %s says what it lists', async (locale, sentence) => {
        await open(locale);

        expect(read('.sa-page-head__sub')).toBe(sentence);
    });

    test.each([
        [
            'de',
            'Diesen Bausteinen fehlt die Angabe feature: in @ImplementsCapability im Code. Erst wenn sie dort einer Funktion zugeordnet sind, können sie verkauft werden.',
        ],
        [
            'en',
            'These capabilities are missing the feature: tag in the @ImplementsCapability decorator — add the feature assignment in the code, otherwise they cannot be sold.',
        ],
    ] as const)('in %s says what a part without a feature lacks', async (locale, sentence) => {
        await open(locale);

        expect(read('.sa-discovery__orphan-hint')).toBe(sentence);
    });

    test.each([
        ['de', 'aus Bausteinen im Code: 1'],
        ['en', 'from capabilities in the code: 1'],
    ] as const)('in %s counts only the parts the code still has', async (locale, sentence) => {
        await open(locale);

        expect(read('.sa-discovery')).toContain(sentence);
    });

    test('says what to do with a feature that is to be reviewed again', async () => {
        await mountIn('de', DiscoveryFeatureCard, {
            feature: { ...ENTRY, featureKey: 'EXPORT', discoveryStatus: 'outdated' },
            capabilities: [],
            owners: [],
            declaredAtByKey: {},
            activeLocales: ['de'],
            expanded: true,
        });

        expect(read('.sa-fc__banner')).toContain(
            'Seit der letzten Freigabe hat sich der Code geändert, oder jemand hat die Funktion zur erneuten Prüfung vorgemerkt. Bitte Stammdaten und Bausteine prüfen und erneut freigeben.',
        );
    });

    test('says what to do with a quota that is to be reviewed again', async () => {
        await mountIn('de', DiscoveryQuotaCard, {
            quota: {
                ...ENTRY,
                quotaKey: 'notes',
                unit: 'notes',
                enforcementMode: 'hard',
                discoveryStatus: 'outdated',
                usageProvider: 'NotesUsage',
            },
            activeLocales: ['de'],
            expanded: true,
        });

        expect(read('.sa-qc__banner')).toContain(
            'Seit der letzten Freigabe hat sich das Kontingent im Code geändert (Einheit, Art der Grenze, Zählung, zugeordnete Funktion oder ersetzte Kontingente), oder jemand hat es zur erneuten Prüfung vorgemerkt. Bitte prüfen und erneut freigeben.',
        );
    });

    test.each([
        ['de', 'NotesUsage', 'Einheit notes · Gezählt von NotesUsage'],
        ['de', null, 'Einheit notes · Gezählt von niemandem'],
        ['en', 'NotesUsage', 'Unit notes · Counted by NotesUsage'],
        ['en', null, 'Unit notes · Counted by nobody'],
    ] as const)('in %s says who counts a quota: %s', async (locale, usageProvider, sentence) => {
        await mountIn(locale, DiscoveryQuotaCard, {
            quota: {
                ...ENTRY,
                quotaKey: 'notes',
                unit: 'notes',
                enforcementMode: 'hard',
                discoveryStatus: 'approved',
                usageProvider,
            },
            activeLocales: ['de'],
            expanded: false,
        });

        expect(read('.sa-qc__sub')).toBe(sentence);
    });
});

describe('the initial setup', () => {
    test.each([
        [
            'de',
            'Es gibt noch keinen Administrator der Plattform. Bitte das Token aus SETUP_TOKEN eingeben, das auf dem Server gesetzt ist, und das erste Konto anlegen.',
        ],
        [
            'en',
            'There is no platform administrator yet. Enter the SETUP_TOKEN set by the operator and create the first account.',
        ],
    ] as const)('in %s says which token it asks for', async (locale, sentence) => {
        const noServer: HttpClient = () => Promise.reject(new TypeError('Failed to fetch'));
        await mountIn(
            locale,
            SuperAdminSetupWizard,
            {},
            {
                install: (app) => {
                    app.provide(SUPER_ADMIN_HTTP_KEY, noServer);
                    app.provide(SUPER_ADMIN_BRAND_KEY, { name: 'NotesApp', logoText: 'N' });
                    app.provide(SUPER_ADMIN_ENDPOINTS_KEY, {
                        apiBase: '/api/admin',
                        publicBootEndpoint: '/api/admin/boot',
                        manifestEndpoint: '/api/admin/manifest',
                    });
                },
            },
        );

        expect(read('.sa-setup-hint')).toBe(sentence);
    });
});

describe('an action on a tenant', () => {
    test.each([
        ['de', 'Aktion Sperren für Mandant Meier GmbH.'],
        ['en', 'Action Sperren for tenant Meier GmbH.'],
    ] as const)('in %s says what it does to whom', async (locale, sentence) => {
        await mountIn(locale, TenantActionConfirmDialog, {
            modelValue: true,
            def: { id: 'suspend', actionKey: 'tenants.suspend', label: 'Sperren' },
            row: { id: 't-1', slug: 'meier', name: 'Meier GmbH' },
        });

        expect(read('.tenant-action-confirm__lead')).toBe(sentence);
    });
});
