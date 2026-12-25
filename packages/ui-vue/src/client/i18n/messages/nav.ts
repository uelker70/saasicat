// translation-catalogue: the German half of this file is German on purpose.
// The menu's words: what each standard page and each of the platform's sections
// is called, and what the application calls its own. The menu and the title of
// a page read the same entry, so they cannot say two things.

import type { StandardPageKey } from '@saasicat/core';

import { defineMessages } from '../define.js';
import type { SaBuiltinLocale } from '../locale.js';

// Type alias (not interface) so the shape keeps an implicit index signature
// and stays assignable to `MessageTree`.
export type SaNavMessages = {
    readonly pages: Record<StandardPageKey, string>;
    readonly sections: {
        readonly overview: string;
        readonly customers: string;
        readonly billing: string;
        readonly catalog: string;
        readonly system: string;
    };
    /**
     * The application's own pages: a project page's `id` in the manifest, and
     * its name in this language. A page without an entry keeps the `label` the
     * manifest gives it.
     */
    readonly projectPages: Readonly<Record<string, string>>;
    /**
     * The application's own sections: the section as `navSection` writes it,
     * and its name in this language. Without an entry it is called what
     * `navSection` says.
     */
    readonly projectSections: Readonly<Record<string, string>>;
};

export const navMessages: Record<SaBuiltinLocale, SaNavMessages> = defineMessages(
    {
        pages: {
            dashboard: 'Dashboard',
            tenants: 'Alle Mandanten',
            subscribers: 'Vertragspartner',
            invoices: 'Rechnungen',
            openItems: 'Offene Posten',
            contracts: 'Verträge',
            subscriptions: 'Abonnements',
            promoCodes: 'Promo-Codes',
            plans: 'Pläne',
            audit: 'Protokoll',
            users: 'Benutzer',
            pilots: 'Piloten',
            discovery: 'Funktionen',
            bundles: 'Zusatzpakete',
            marketingCatalog: 'Preisseite',
            platformEmail: 'E-Mail-Absender',
            platformEmailHistory: 'E-Mail-Verlauf',
            settings: 'Einstellungen',
            maintenance: 'Wartung',
            featureWithdrawals: 'Zurückgezogene Funktionen',
            reconciliation: 'Ungeklärte Zahlungen',
        },
        sections: {
            overview: 'Übersicht',
            customers: 'Mandanten',
            billing: 'Abrechnung',
            catalog: 'Pläne & Pakete',
            system: 'Betrieb',
        },
        projectPages: {},
        projectSections: {},
    },
    {
        pages: {
            dashboard: 'Dashboard',
            tenants: 'All tenants',
            subscribers: 'Subscribers',
            invoices: 'Invoices',
            openItems: 'Open items',
            contracts: 'Contracts',
            subscriptions: 'Subscriptions',
            promoCodes: 'Promo codes',
            plans: 'Plans',
            audit: 'Audit log',
            users: 'Users',
            pilots: 'Pilots',
            discovery: 'Features',
            bundles: 'Add-ons',
            marketingCatalog: 'Pricing page',
            platformEmail: 'Email sender',
            platformEmailHistory: 'Email history',
            settings: 'Settings',
            maintenance: 'Maintenance',
            featureWithdrawals: 'Withdrawn features',
            reconciliation: 'Unmatched payments',
        },
        sections: {
            overview: 'Overview',
            customers: 'Tenants',
            billing: 'Billing',
            catalog: 'Plans & add-ons',
            system: 'Operations',
        },
        projectPages: {},
        projectSections: {},
    },
);
