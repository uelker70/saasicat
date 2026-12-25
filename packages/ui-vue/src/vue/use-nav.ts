// useNav — Vue 3 composable over NavBuilder.
//
// Wraps a reactive `Ref<AdminManifest | null>` (typically from
// `useManifest()`) and returns reactive `routes` + `sidebar` ComputedRefs.

import { computed, type ComputedRef, type Ref } from 'vue';
import type { AdminManifest } from '@saasicat/core';
import {
    type BuildRouteEntry,
    type NavBuilderOptions,
    type SidebarSection,
    buildRoutes,
    buildSidebar,
    defaultSectionOrder,
} from '../client/nav-builder.js';
import { useSuperAdminI18n } from './use-super-admin-i18n.js';

export interface UseNavResult {
    /** List of all routes available via the manifest — filtered by capabilities. */
    routes: ComputedRef<BuildRouteEntry[]>;
    /** Drawer items, grouped by navSection. */
    sidebar: ComputedRef<SidebarSection[]>;
}

export function useNav(
    manifest: Ref<AdminManifest | null>,
    options: NavBuilderOptions = {},
): UseNavResult {
    const { messages } = useSuperAdminI18n();
    // The words of the interface carry the application's overrides and languages.
    // A language the caller names instead has the platform's words only.
    const nav = computed(
        () => options.nav ?? (options.locale === undefined ? messages.value.nav : undefined),
    );
    const routes = computed<BuildRouteEntry[]>(() => {
        if (!manifest.value) return [];
        return buildRoutes(manifest.value, { ...options, nav: nav.value });
    });
    const sidebar = computed<SidebarSection[]>(() =>
        nav.value
            ? buildSidebar(routes.value, undefined, nav.value)
            : buildSidebar(routes.value, defaultSectionOrder(options.locale)),
    );
    return { routes, sidebar };
}
