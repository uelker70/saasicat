// NavBuilder — derives the sidebar structure and the router mount points from
// a loaded `AdminManifest`. Platform standard pages have known
// routes (`/admin/tenants`, `/admin/subscriptions`, …); consumer
// `projectPages` are resolved to Vue components via the static
// `extensions:` map.
//
// Capability filter: sidebar items are only delivered when the
// respective `requiredCapability` in the manifest is set to `true` (or is
// not required at all). The manifest is Discovery, not security — the server
// enforces the routes independently.

import type { AdminManifest, StandardPageKey } from '@saasicat/core';

import { DEFAULT_SA_LOCALE, isSaBuiltinLocale, type SaLocale } from './i18n/locale.js';
import { navMessages, type SaNavMessages } from './i18n/messages/nav.js';

/**
 * Default routes for the platform standard pages. Consumers may override this
 * via the `standardPageRoutes` option (e.g. `/admin/users` →
 * `/admin/team`).
 */
export const DEFAULT_STANDARD_PAGE_ROUTES: Record<StandardPageKey, string> = {
    dashboard: '/admin/dashboard',
    tenants: '/admin/tenants',
    subscribers: '/admin/subscribers',
    invoices: '/admin/invoices',
    openItems: '/admin/open-items',
    contracts: '/admin/contracts',
    subscriptions: '/admin/subscriptions',
    promoCodes: '/admin/promo-codes',
    plans: '/admin/plans',
    audit: '/admin/audit',
    users: '/admin/users',
    pilots: '/admin/pilots',
    discovery: '/admin/discovery',
    bundles: '/admin/bundles',
    marketingCatalog: '/admin/marketing-catalog',
    platformEmail: '/admin/platform-email',
    platformEmailHistory: '/admin/platform-email-history',
    settings: '/admin/settings',
    maintenance: '/admin/maintenance',
    featureWithdrawals: '/admin/feature-withdrawals',
    reconciliation: '/admin/reconciliation',
};

function isSupportedStandardPageKey(key: string): key is StandardPageKey {
    // `Object.hasOwn` is ES2022 and this file is compiled by consumers.
    // See `attach-cause.ts` for why the floor is ES2021.
    return Object.prototype.hasOwnProperty.call(DEFAULT_STANDARD_PAGE_ROUTES, key);
}

export interface BuildRouteEntry {
    /** Stable identifier — the key for standard pages, the `id` for project pages. */
    id: string;
    /** Route path (`/admin/...`). */
    path: string;
    /** Visible for the UI. */
    label: string;
    icon?: string;
    /** The section it stands in, by the name the active language gives it. */
    navSection?: string;
    /** Lookup key in the `extensions:` map (project) or the platform standard map. */
    componentKey: string;
    /** Required capability or null. */
    requiredCapability: string | null;
    /** Platform standard page (`true`) or project page (`false`). */
    isStandard: boolean;
    /** Hint for anticipatory lazy loading. */
    prefetchOnIdle?: boolean;
}

export interface NavBuilderOptions {
    /**
     * UI locale for the default labels and section names, default `'en'`.
     * Hand `buildSidebar()` the same language: the routes carry their sections
     * by name.
     *
     * Only resolves the two catalogs the platform ships. Prefer `nav`, which
     * carries app overrides and app-supplied languages as well.
     */
    locale?: SaLocale;
    /**
     * Resolved `nav` namespace, as `useSuperAdminI18n().messages.value.nav`
     * hands it out. Wins over `locale`, and is the only way the sidebar sees
     * `i18n.overrides` or a language the app added itself.
     */
    nav?: SaNavMessages;
    /**
     * Optional: overrides the default routes for certain standard pages.
     * Consumers set this if they want an alternative URL structure.
     */
    standardPageRoutes?: Partial<Record<StandardPageKey, string>>;
    /**
     * Per-page label overrides layered over the locale defaults.
     */
    standardPageLabels?: Partial<Record<StandardPageKey, string>>;
    /** Default icons for standard pages. */
    standardPageIcons?: Partial<Record<StandardPageKey, string>>;
    /**
     * The section a standard page stands in, where it is not the platform's
     * choice: a platform section by its word (`'billing'`), or an own one.
     */
    standardPageNavSection?: Partial<Record<StandardPageKey, string>>;
    /**
     * Optional: set of known `componentKey`s from the shell's `extensions:`
     * map. ProjectPages whose `componentKey` is not contained here
     * are filtered out — they would otherwise appear in the sidebar but on
     * click be redirected by the catch-all (silent dead link).
     * Consumers without an `extensions:` map omit the field → as before.
     */
    availableExtensions?: Set<string>;
}

const DEFAULT_ICONS: Record<StandardPageKey, string> = {
    dashboard: 'dashboard',
    tenants: 'business',
    subscribers: 'contact_page',
    invoices: 'receipt_long',
    openItems: 'pending_actions',
    contracts: 'history_edu',
    subscriptions: 'card_membership',
    promoCodes: 'local_activity',
    plans: 'workspace_premium',
    audit: 'history',
    users: 'people',
    pilots: 'flight_takeoff',
    discovery: 'travel_explore',
    bundles: 'inventory_2',
    marketingCatalog: 'campaign',
    platformEmail: 'mail',
    platformEmailHistory: 'mark_email_read',
    settings: 'tune',
    maintenance: 'construction',
    featureWithdrawals: 'block',
    reconciliation: 'rule',
};

/**
 * The word a platform section goes by, whatever the language calls it:
 * `overview`, `customers`, `billing`, `catalog`, `system`.
 */
type SectionKey = keyof SaNavMessages['sections'];

/** The platform's sections, from top to bottom of the menu. */
const SECTION_ORDER: readonly SectionKey[] = [
    'overview',
    'customers',
    'billing',
    'catalog',
    'system',
];

const PAGE_SECTIONS: Record<StandardPageKey, SectionKey> = {
    dashboard: 'overview',
    tenants: 'customers',
    subscribers: 'customers',
    contracts: 'customers',
    subscriptions: 'customers',
    users: 'customers',
    pilots: 'customers',
    invoices: 'billing',
    openItems: 'billing',
    reconciliation: 'billing',
    plans: 'catalog',
    bundles: 'catalog',
    promoCodes: 'catalog',
    marketingCatalog: 'catalog',
    discovery: 'catalog',
    featureWithdrawals: 'catalog',
    settings: 'system',
    maintenance: 'system',
    platformEmail: 'system',
    platformEmailHistory: 'system',
    audit: 'system',
};

/**
 * The catalog to draw labels from. `nav` wins because it already carries app
 * overrides and app-supplied languages; `locale` only ever reaches the two
 * catalogs the platform ships.
 */
function resolveNav(options: NavBuilderOptions): SaNavMessages {
    return options.nav ?? builtinNav(options.locale);
}

/** An unknown locale falls back rather than crashing the whole sidebar. */
function builtinNav(locale: SaLocale | undefined): SaNavMessages {
    return navMessages[isSaBuiltinLocale(locale) ? locale : DEFAULT_SA_LOCALE];
}

/** The entry a caller-supplied word has in `entries`, never one it inherits. */
function ownEntry(entries: Readonly<Record<string, string>>, word: string): string | undefined {
    return Object.prototype.hasOwnProperty.call(entries, word) ? entries[word] : undefined;
}

/**
 * What the menu calls the section somebody wrote down — in the manifest's
 * `navSection`, in `standardPageNavSection`, `sectionOrder` or
 * `localItemsSection`. All four are read by this one rule: a platform section's
 * word gives that section in every language; anything else is the name of a
 * section, translated where `nav.projectSections` knows it. Written as the name
 * a language gives a platform section, it therefore meets that section in that
 * language only.
 */
export function navSectionName(written: string, nav: SaNavMessages): string {
    return ownEntry(nav.sections, written) ?? (ownEntry(nav.projectSections, written) || written);
}

/**
 * The platform's section names from top to bottom of the menu, in the language
 * of `locale` or of a resolved `nav` catalog. For an order of your own, name the
 * sections by their words instead (`'customers'`, `'billing'`, …): those hold in
 * every language.
 */
export function defaultSectionOrder(
    locale: SaLocale | SaNavMessages = DEFAULT_SA_LOCALE,
): readonly string[] {
    const { sections } = typeof locale === 'string' ? builtinNav(locale) : locale;
    return SECTION_ORDER.map((key) => sections[key]);
}

/**
 * Where each standard page answers: the route `overrides` names for it, and
 * its default route where it names none. The navigation is built from it, and
 * a page that links to another resolves the link by it, so the two cannot
 * disagree.
 */
export function standardPageRouteOf(
    overrides: Partial<Record<StandardPageKey, string>> | undefined,
): (key: StandardPageKey) => string {
    return (key) => overrides?.[key] ?? DEFAULT_STANDARD_PAGE_ROUTES[key];
}

/**
 * Whether the manifest serves the standard page `key`: it is enabled, and the
 * capability it names, where it names one, is given. The navigation offers
 * exactly these, and a page that links to another asks the same question.
 */
export function servesStandardPage(manifest: AdminManifest, key: StandardPageKey): boolean {
    const page = manifest.navigation?.standardPages?.[key];
    if (!page?.enabled) return false;
    const capability = page.requiredCapability ?? null;
    return !capability || manifest.capabilities?.[capability] === true;
}

/**
 * Returns the list of all routes defined by the current manifest —
 * filtered to the capabilities that the logged-in user has.
 *
 * The consumer shell then builds its Vue router configuration and its
 * sidebar drawer from it.
 */
export function buildRoutes(
    manifest: AdminManifest,
    options: NavBuilderOptions = {},
): BuildRouteEntry[] {
    const routes: BuildRouteEntry[] = [];
    const capabilities = manifest.capabilities ?? {};

    // StandardPages
    const standard = manifest.navigation?.standardPages ?? {};
    const nav = resolveNav(options);
    const routeOf = standardPageRouteOf(options.standardPageRoutes);
    const overrideLabels = { ...nav.pages, ...options.standardPageLabels };
    const overrideIcons = { ...DEFAULT_ICONS, ...options.standardPageIcons };
    const pageSections = { ...PAGE_SECTIONS, ...options.standardPageNavSection };
    const sectionName = (written: string | undefined): string | undefined =>
        written === undefined ? undefined : navSectionName(written, nav);

    for (const key of Object.keys(standard)) {
        // Runtime manifests can come from an older/newer backend or the ETag
        // cache. Ignore standard pages this UI build does not know instead of
        // emitting navigation entries with undefined path/label/icon values.
        if (!isSupportedStandardPageKey(key)) continue;
        if (!servesStandardPage(manifest, key)) continue;
        const cap = standard[key]?.requiredCapability ?? null;
        routes.push({
            id: key,
            path: routeOf(key),
            label: overrideLabels[key],
            icon: overrideIcons[key],
            navSection: sectionName(pageSections[key]),
            componentKey: `platform-${key}`,
            requiredCapability: cap,
            isStandard: true,
        });
    }

    // ProjectPages
    const projectPages = manifest.navigation?.projectPages ?? [];
    const exts = options.availableExtensions;
    for (const p of projectPages) {
        const cap = p.requiredCapability ?? null;
        if (cap && capabilities[cap] !== true) continue;
        if (exts && !exts.has(p.componentKey)) continue;
        routes.push({
            id: p.id,
            path: p.route,
            label: ownEntry(nav.projectPages, p.id) || p.label,
            icon: p.icon,
            navSection: sectionName(p.navSection),
            componentKey: p.componentKey,
            requiredCapability: cap,
            isStandard: false,
            prefetchOnIdle: p.prefetchOnIdle,
        });
    }

    return routes;
}

export interface SidebarItem {
    id: string;
    path: string;
    label: string;
    icon?: string;
}

export interface SidebarSection {
    /** `null` for the default section (items without `navSection`). */
    section: string | null;
    items: SidebarItem[];
}

/**
 * Groups the routes by `navSection` for the drawer.
 *
 * Section order:
 *   1. Default section (`null`) — items without `navSection`.
 *   2. Sections from `sectionOrder` in exactly this order, each written as in
 *      `navSectionName`; by default the platform's own order.
 *   3. Remaining sections alphabetically.
 *
 * `nav` is the catalog the routes were built with, the platform's default
 * language where they were built without one.
 */
export function buildSidebar(
    routes: BuildRouteEntry[],
    sectionOrder: readonly string[] = SECTION_ORDER,
    nav: SaNavMessages = builtinNav(undefined),
): SidebarSection[] {
    const bySection = new Map<string | null, SidebarItem[]>();
    for (const r of routes) {
        const section = r.navSection ?? null;
        const list = bySection.get(section) ?? [];
        list.push({ id: r.id, path: r.path, label: r.label, icon: r.icon });
        bySection.set(section, list);
    }
    const sections: SidebarSection[] = [];
    // Taken out once placed, so a section written twice — by its word and by
    // its name — still stands in the menu once.
    const place = (section: string | null): void => {
        const items = bySection.get(section);
        if (!items) return;
        sections.push({ section, items });
        bySection.delete(section);
    };
    place(null);
    for (const written of sectionOrder) place(navSectionName(written, nav));
    const remaining = [...bySection.keys()]
        .filter((section): section is string => section !== null)
        .sort((a, b) => a.localeCompare(b));
    for (const section of remaining) place(section);
    return sections;
}

/**
 * Returns the Vue component registered for the given `componentKey`.
 * The consumer shell calls this function with its own `extensions:` map.
 * For unknown keys → `null` (the UI then renders a fallback
 * component, e.g. "Component not found in shell build").
 *
 * `extensions` is `Record<string, T>` — `T` is typically a
 * Vue component (either imported directly or as a
 * `defineAsyncComponent` wrapper).
 */
export function resolveExtension<T>(componentKey: string, extensions: Record<string, T>): T | null {
    return extensions[componentKey] ?? null;
}
