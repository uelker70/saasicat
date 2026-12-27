<template>
    <q-layout view="lHh Lpr lFf" class="sa-admin-layout">
        <q-header elevated class="sa-admin-header">
            <!-- Inside the header: it is fixed to the top of the window, so
                 anything placed before it stands behind it. -->
            <div v-if="isProduction" class="sa-admin-banner sa-admin-banner--prod">
                <q-icon name="warning" size="14px" />
                {{ msg.header.productionWarning }}
            </div>
            <MaintenanceLockBanner :enabled="maintenanceEnabled" :to="maintenanceRoute" />
            <q-toolbar class="q-py-sm">
                <q-btn
                    flat
                    dense
                    round
                    icon="menu"
                    :aria-label="msg.drawer.menu"
                    @click="leftDrawerOpen = !leftDrawerOpen"
                />
                <q-toolbar-title class="text-weight-bold">
                    {{ currentPageTitle }}
                    <div class="sa-admin-header__sub">{{ msg.header.subtitle }}</div>
                </q-toolbar-title>
                <q-space />
                <slot name="header-actions" />
                <LocaleSwitcher class="q-mr-sm" />
                <ThemeSwitcher class="q-mr-sm" />
                <q-badge class="sa-admin-badge q-mr-sm">{{ msg.header.roleBadge }}</q-badge>
                <div class="sa-admin-user">
                    <q-avatar size="32px" class="sa-admin-user__avatar">
                        {{ initials }}
                    </q-avatar>
                    <div class="column items-start q-mr-sm sa-admin-user__name">
                        <div class="text-body2 text-weight-semibold">{{ userName }}</div>
                        <div class="text-caption sa-admin-user__email">{{ userEmail }}</div>
                    </div>
                    <q-btn flat round dense icon="logout" size="sm" @click="onLogoutClick">
                        <q-tooltip>{{ msg.header.logout }}</q-tooltip>
                    </q-btn>
                </div>
            </q-toolbar>
        </q-header>

        <q-drawer
            v-model="leftDrawerOpen"
            show-if-above
            bordered
            :width="240"
            class="sa-admin-drawer"
        >
            <div class="sa-admin-drawer__stack">
                <div class="sa-admin-drawer__brand">
                    <div class="sa-admin-drawer__logo">{{ brand.logoText }}</div>
                    <div>
                        <div class="sa-admin-drawer__brand-name">{{ brand.name }}</div>
                        <div class="sa-admin-drawer__brand-tag">
                            {{ brand.tag }} v{{ adminUiVersion }}
                        </div>
                    </div>
                </div>

                <AdminDrawerMenu :sections="navSections" />

                <div v-if="docUrl || $slots['drawer-footer']" class="sa-admin-drawer__footer">
                    <slot name="drawer-footer">
                        <a
                            v-if="docUrl"
                            class="sa-admin-drawer__doc"
                            :href="docUrl"
                            target="_blank"
                            rel="noopener"
                        >
                            <q-icon name="menu_book" size="14px" /> {{ msg.drawer.docs }}
                        </a>
                    </slot>
                </div>
            </div>
        </q-drawer>

        <q-page-container>
            <!-- The document's only <main>. Pages must not add one of their
                 own, and must not use QPage, which renders <main> itself. -->
            <main :class="['sa-admin-content', { 'sa-admin-content--fullbleed': isFullbleed }]">
                <router-view />
            </main>
        </q-page-container>
    </q-layout>
</template>

<script setup lang="ts">
import { computed, inject, ref, getCurrentInstance } from 'vue';
import { useRoute } from 'vue-router';
import { MAINTENANCE_CAPABILITY, type AdminManifest, type StandardPageKey } from '@saasicat/core';
import {
    buildRoutes,
    buildSidebar,
    navSectionName,
    standardPageRouteOf,
} from '../client/nav-builder.js';
import { navPlaceOf } from '../client/nav-place.js';
import MaintenanceLockBanner from '../internal/maintenance/MaintenanceLockBanner.vue';
import AdminDrawerMenu from '../internal/shell/AdminDrawerMenu.vue';
import type { DrawerItem, DrawerSection } from '../internal/shell/types.js';
import LocaleSwitcher from '../ui/page/LocaleSwitcher.vue';
import ThemeSwitcher from '../ui/page/ThemeSwitcher.vue';
import { SUPER_ADMIN_BRAND_KEY, SUPER_ADMIN_MANIFEST_KEY } from '../vue/super-admin-context.js';
import { useSaMessages, useSuperAdminI18n } from '../vue/use-super-admin-i18n.js';
import { useSignOut } from '../vue/use-sign-out.js';
import { provideStandardPageRoutes } from '../vue/standard-page-routes.js';
import { ADMIN_UI_VERSION } from '../client/version.js';

// SuperAdmin layout — universal platform shell for all consumer apps.
// CSS classes `sa-admin-*` with BEM convention; apps can override any class
// with equal specificity in their own CSS.
//
// App-specific bits via props:
//   - `brandLogoText`     : 2-letter abbreviation (e.g. 'ma', 'da')
//   - `brandName`         : 'DemoApp' / 'ClubApp' / …
//   - `brandTag`          : what stands under the name; the word of the
//                           catalog by default, `shell.header.brandTag`
//   - `manifest`          : loaded AdminManifest (or null before auth)
//   - `staticNavFallback` : sidebar before manifest load (no flicker)
//   - `localItems`        : additional sidebar items not present in the
//                           manifest
//   - `availableExtensions` : set for ProjectPage capability filter
//   - `standardPageRoutes`: override per StandardPageKey (e.g.
//                           `dashboard` → '/admin/' instead of '/admin/dashboard');
//                           the navigation, the lock strip and a page's link
//                           to another standard page all follow it
//   - `pageTitleResolver` : (path) => string mapping for the header title
//   - `userName` / `userEmail` / `userInitials` : display
//   - `isProduction`      : shows red production banner
//   - `docUrl`            : optional footer link
//
// Slots:
//   - `#header-actions`   : additional buttons on the right before the badge
//                           (e.g. NotificationBell)
//   - `#drawer-footer`    : custom footer (overrides default doc link)

export type SidebarItem = DrawerItem;

const props = withDefaults(
    defineProps<{
        /**
         * Branding. Optional — when the layout is mounted as a route component
         * inside `createSuperAdminApp({ brand })`, these default to the
         * provided brand and only need passing to override it.
         */
        brandLogoText?: string;
        brandName?: string;
        brandTag?: string;
        manifest?: AdminManifest | null;
        staticNavFallback?: readonly SidebarItem[];
        localItems?: readonly SidebarItem[];
        /**
         * The section `localItems` stand in: a platform section by its word
         * (`'billing'`), or an own one by name. There they follow the pages of
         * the manifest, and the section takes its place in the order of the
         * menu. Default `null`: in none, at the end of the menu.
         */
        localItemsSection?: string | null;
        availableExtensions?: Set<string>;
        standardPageRoutes?: Partial<Record<StandardPageKey, string>>;
        /**
         * The section a standard page stands in, where it is not the
         * platform's choice; written as in `localItemsSection`.
         */
        standardPageNavSection?: Partial<Record<StandardPageKey, string>>;
        /**
         * The sections from top to bottom, written as in `localItemsSection`:
         * `overview`, `customers`, `billing`, `catalog`, `system` and your own.
         * Sections not listed follow alphabetically.
         */
        sectionOrder?: readonly string[];
        pageTitleResolver?: (path: string) => string | null;
        userName?: string;
        userEmail?: string;
        userInitials?: string;
        isProduction?: boolean;
        docUrl?: string;
        adminPathPrefix?: string;
    }>(),
    {
        staticNavFallback: () => [],
        localItems: () => [],
        localItemsSection: null,
        adminPathPrefix: '/admin',
        isProduction: false,
    },
);

const emit = defineEmits<{
    (e: 'logout'): void;
}>();

const signOut = useSignOut();
const instance = getCurrentInstance();

/**
 * Signs out, and only emits instead when the app is actually listening.
 *
 * The layout is mounted as a plain route record in every consumer we have
 * (`{ path: '/admin', component: AdminLayout }`), and a route record attaches
 * no listeners — so `emit('logout')` alone made the header's sign-out button
 * do nothing at all. Apps that pass `@logout` keep full control.
 */
function onLogoutClick(): void | Promise<void> {
    // Both spellings: `@logout` lands on `onLogout`, `@logout.once` on
    // `onLogoutOnce`. Checking only the first would run the platform default
    // and never emit — silently ignoring a listener the consumer did attach.
    const listeners = instance?.vnode.props ?? {};
    if (listeners.onLogout || listeners.onLogoutOnce) {
        emit('logout');
        return;
    }
    return signOut();
}

const route = useRoute();
const msg = useSaMessages('shell');
const { messages } = useSuperAdminI18n();
// Provided by createSuperAdminApp(); null when the layout is mounted
// stand-alone. Grouped into one object so the names cannot shadow the
// same-named props inside the template.
const injectedBrand = inject(SUPER_ADMIN_BRAND_KEY, null);
// Same idea for the manifest: createSuperAdminApp({ manifestGuard: {
// getManifest } }) provides an accessor, so pages mounted straight as route
// components do not have to be wrapped just to thread the prop through.
const injectedManifest = inject(SUPER_ADMIN_MANIFEST_KEY, null);
const activeManifest = computed(() => props.manifest ?? injectedManifest?.() ?? null);

// The lock strip, where the installation keeps maintenance windows.
const maintenanceEnabled = computed(
    () => activeManifest.value?.capabilities?.[MAINTENANCE_CAPABILITY] === true,
);
// Where each standard page answers, read from the props on every call so a
// changed mapping reaches the pages too: the navigation, the lock strip and a
// page linking to another resolve it alike.
const standardPageRoute = (key: StandardPageKey): string =>
    standardPageRouteOf(props.standardPageRoutes)(key);
provideStandardPageRoutes(standardPageRoute);
const maintenanceRoute = computed(() => standardPageRoute('maintenance'));
const brand = computed(() => ({
    logoText: props.brandLogoText ?? injectedBrand?.logoText ?? '',
    name: props.brandName ?? injectedBrand?.name ?? '',
    tag: props.brandTag || injectedBrand?.tag || msg.value.header.brandTag,
}));

const leftDrawerOpen = ref(false);

const adminUiVersion = ADMIN_UI_VERSION;

const initials = computed(() => props.userInitials ?? '');
const userName = computed(() => props.userName ?? '');
const userEmail = computed(() => props.userEmail ?? '');

const isFullbleed = computed(() => route.meta.fullbleed === true);

// Without a manifest, a fallback or local items there is a section and nothing
// in it, and nothing is what the menu shows then.
const navSections = computed<DrawerSection[]>(() =>
    drawerSections().filter((section) => section.items.length > 0),
);

function drawerSections(): DrawerSection[] {
    const m = activeManifest.value;
    if (!m) {
        // Pre-manifest: static fallback + local items as one unnamed
        // section, so that the UI has no flicker before manifest load.
        return [{ title: null, items: [...props.staticNavFallback, ...props.localItems] }];
    }
    // The resolved catalog rather than the bare locale: it carries
    // `i18n.overrides` and languages the app added itself, neither of which the
    // builder can look up from a locale code.
    const nav = messages.value.nav;
    const routes = buildRoutes(m, {
        nav,
        standardPageRoutes: props.standardPageRoutes,
        standardPageNavSection: props.standardPageNavSection,
        availableExtensions: props.availableExtensions,
    });
    const localSection = props.localItemsSection
        ? navSectionName(props.localItemsSection, nav)
        : null;
    // By an id that no page of the manifest can have: theirs hold no colon.
    const localById = new Map(
        localSection ? props.localItems.map((item, index) => [`local:${index}`, item]) : [],
    );
    for (const [id, item] of localById) {
        routes.push({
            id,
            path: item.to,
            label: item.label,
            navSection: localSection ?? undefined,
            componentKey: id,
            requiredCapability: null,
            isStandard: false,
        });
    }
    const result: DrawerSection[] = buildSidebar(routes, props.sectionOrder, nav).map((s) => ({
        title: s.section,
        items: s.items.map(
            (item) =>
                localById.get(item.id) ?? {
                    to: item.path,
                    icon: item.icon ?? 'circle',
                    label: item.label,
                    exact:
                        item.path === props.adminPathPrefix ||
                        item.path === `${props.adminPathPrefix}/`,
                },
        ),
    }));
    if (!localSection) result.push({ title: null, items: [...props.localItems] });
    return result;
}

const currentPageTitle = computed(() => {
    if (props.pageTitleResolver) {
        const t = props.pageTitleResolver(route.path);
        if (t) return t;
    }
    // The entry the menu marks as the page shown. A page below it, such as one
    // tenant's, is not what that entry is called.
    const place = navPlaceOf(navSections.value, route.fullPath);
    const item = place?.section.items.find((entry) => entry === place.entry);
    return item && !place?.below ? item.label : `${brand.value.name} ${brand.value.tag}`;
});
</script>

<style scoped>
.sa-admin-banner {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--sa-space-3);
    padding: var(--sa-space-2) var(--sa-space-4);
    font-size: var(--sa-text-sm);
    letter-spacing: var(--sa-tracking-wider);
    text-transform: uppercase;
}
.sa-admin-banner--prod {
    /* Invariant on purpose: this strip says "you are on production", and its
     * white text has to stay readable in both themes. The `negative` roles
     * lighten in dark — for text ON dark surfaces — and would take this one to
     * 1.9:1. */
    background: linear-gradient(
        90deg,
        var(--sa-color-inverse-danger),
        var(--sa-color-inverse-danger-strong)
    );
    color: var(--sa-color-inverse-fg);
}

/* The lock strip runs from edge to edge here, where round corners would let the
 * header show through beside it. */
.sa-admin-header > .sa-banner {
    border-radius: 0;
}

.sa-admin-header {
    background: var(
        --sa-admin-header-bg,
        linear-gradient(90deg, var(--sa-color-inverse-bg), var(--sa-color-inverse-surface))
    );
    color: var(--sa-admin-header-fg, var(--sa-color-inverse-fg));
}
/* Quasar's toolbar title truncates its own text, but not a block nested inside
 * it — the subtitle kept its full width and pushed the `nowrap` row past its
 * box. Measured at 390px with the platform's own strings: 11px over, which is
 * a fixed header, so nothing scrolls it back into view. Both lines shrink now,
 * which is what a title is for and a control is not. */
.sa-admin-header :deep(.q-toolbar__title) {
    min-width: 0;
    /* Quasar pads the title 12px on each side, and padding does not shrink: at
     * the narrow end the title itself was already down to nothing while those
     * 24px still pushed the row 11px past its box — the same 11px at 320, 390
     * and 600, which is what gave it away as a fixed contribution rather than
     * an accumulation. The gap to its left is the menu button's own padding. */
    padding-left: 0;
    padding-right: var(--sa-space-3);
}
.sa-admin-header__sub {
    font-size: var(--sa-text-xs);
    color: var(--sa-admin-header-sub, var(--sa-color-inverse-accent));
    font-weight: 400;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.sa-admin-badge {
    background: var(--sa-admin-badge-bg, var(--sa-color-inverse-accent));
    color: var(--sa-admin-badge-fg, var(--sa-color-inverse-accent-fg));
    font-weight: 800;
    letter-spacing: var(--sa-tracking-wider);
    font-size: var(--sa-text-2xs);
    padding: var(--sa-space-2) var(--sa-space-3);
}

.sa-admin-user {
    display: flex;
    align-items: center;
    gap: var(--sa-space-3);
    /* The row's flexible member. Without this the identity block below sits at
     * its content width, and a long name pushes the sign-out button off the
     * end of a `nowrap` toolbar instead of being shortened. */
    min-width: 0;
}
.sa-admin-user__avatar {
    background: var(--sa-admin-user-avatar-bg, var(--sa-color-inverse-accent));
    color: var(--sa-admin-user-avatar-fg, var(--sa-color-inverse-accent-fg));
}
.sa-admin-user__avatar,
.sa-admin-user .q-btn {
    /* The two things in this group that are controls or fixed squares. A flex
     * item shrinks from its own basis, so without this the avatar and the
     * sign-out button donate width to a name they should be donating none to —
     * the same shrink that squeezed the login mark to 0px at 320. */
    flex: none;
}
.sa-admin-user__name {
    line-height: 1.05;
    min-width: 0;
}
/* Text is what shrinking is for; a control is not. Both lines therefore
 * shorten rather than widen the group. */
.sa-admin-user__name > div {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.sa-admin-user__email {
    color: var(--sa-admin-user-email, var(--sa-color-inverse-accent));
}

/* Below `sm` the header row cannot hold everything it holds on a desktop, and
 * the switcher LABELS are the cheapest thing in it: the icon still names the
 * control, the menu still spells every option out, and — unlike hiding the
 * button — the operator can still reach both. The role badge goes with them
 * because the subtitle under the page title already says whose pages these
 * are: it is the platform's own `header.subtitle`, "Platform administration",
 * and it stays on screen at every width. The drawer's brand tag says it a third
 * time by default.
 *
 * `599.98px` is Quasar's `xs` upper bound from `theme/_breakpoints.scss`; a
 * `<style>` block cannot read the SCSS, and a custom property is not
 * substituted inside a media condition. */
/* The switcher labels go one band earlier than everything else.
 *
 * At the `sm` LOWER EDGE the badge, both labels and the identity block all
 * returned at once, and the row was 11px wider than its box — a `position:
 * fixed` header, so nothing scrolls it back. Measured at exactly 600px with a
 * name and an address filled in.
 *
 * The labels are the cheapest of the three at that width for the reason the
 * `xs` block below already gives: the icon names the control and the menu
 * spells every option out.
 *
 * The bound is `lg`, not `sm`, because the row did not fit at `md` either: the
 * same eleven pixels came back the moment the labels did. Two words of chrome
 * are not worth a control pushed off a fixed header, and `1439.98px` is
 * Quasar's `md` upper bound — the labels return on a desktop-wide window.
 *
 * `!important` because the thing being hidden is Quasar's own `.block`
 * utility, which declares `display: block !important` — specificity alone loses
 * to it however long the selector gets. Same reason the active drawer item
 * above carries one. */
@media (max-width: 1439.98px) {
    .sa-admin-header :deep(.sa-locale-switcher .q-btn__content > .block),
    .sa-admin-header :deep(.sa-theme-switcher .q-btn__content > .block) {
        display: none !important;
    }
}

@media (max-width: 599.98px) {
    .sa-admin-badge {
        display: none;
    }
    /* And the operator's own name and address, which at this width would be
     * bought from the page title: measured at 360 with both filled in, the
     * title got 24px — one letter — while the row spelled out an email nobody
     * came to the page to read. The avatar keeps the identity present and the
     * full text is one breakpoint away. The truncation above is what covers
     * the band where the block is shown and space is still tight. */
    .sa-admin-user__name {
        display: none;
    }
}

/* `QDrawer` hands `class` to its scrolling content, an element without this
 * component's scope attribute, so the rule starts at the layout. */
.sa-admin-layout :deep(.sa-admin-drawer) {
    background: var(--sa-admin-drawer-bg, var(--sa-color-inverse-bg));
    color: var(--sa-admin-drawer-fg, var(--sa-color-inverse-fg-muted));
}
/* A label stands as it is written, where an application puts its own buttons
 * too. The theme says so for pages and dialogs (`button.css`), whose classes
 * stand on neither of these. */
.sa-admin-layout :deep(:is(.sa-admin-header, .sa-admin-drawer) :is(.q-btn, .q-tab)) {
    text-transform: none;
}
.sa-admin-drawer__stack {
    display: flex;
    flex-direction: column;
    min-height: 100%;
}

.sa-admin-drawer__brand {
    display: flex;
    align-items: center;
    gap: var(--sa-space-4);
    padding: var(--sa-space-5) var(--sa-space-5);
    border-bottom: 1px solid var(--sa-color-inverse-border);
}
.sa-admin-drawer__logo {
    width: 36px;
    height: 36px;
    border-radius: var(--sa-radius-tile);
    background: var(
        --sa-admin-drawer-logo-bg,
        linear-gradient(
            135deg,
            var(--sa-color-inverse-accent),
            var(--sa-color-inverse-accent-strong)
        )
    );
    color: var(--sa-admin-drawer-logo-fg, var(--sa-color-inverse-accent-fg));
    font-weight: 800;
    display: flex;
    align-items: center;
    justify-content: center;
}
.sa-admin-drawer__brand-name {
    font-weight: 800;
    color: var(--sa-color-inverse-fg);
}
.sa-admin-drawer__brand-tag {
    font-size: var(--sa-text-xs);
    color: var(--sa-admin-drawer-brand-tag, var(--sa-color-inverse-accent));
    text-transform: uppercase;
    letter-spacing: var(--sa-tracking-wider);
}

.sa-admin-drawer__footer {
    padding: var(--sa-space-4) var(--sa-space-5);
    border-top: 1px solid var(--sa-color-inverse-border);
    font-size: var(--sa-text-xs);
    color: var(--sa-color-inverse-fg-muted);
}
.sa-admin-drawer__doc {
    display: inline-flex;
    align-items: center;
    gap: var(--sa-space-2);
    margin-top: var(--sa-space-2);
    color: var(--sa-color-inverse-fg-muted);
    text-decoration: none;
}
.sa-admin-drawer__doc:hover {
    color: var(--sa-admin-drawer-hover-fg, var(--sa-color-inverse-accent));
}

.sa-admin-content {
    max-width: 1600px;
    margin: 0 auto;
    padding: var(--sa-space-5) var(--sa-space-7) var(--sa-space-8);
}
/* A phone: one margin, which is the page's (see `.sa-page` in `base.css`). */
@media (max-width: 599.98px) {
    .sa-admin-content {
        padding: var(--sa-pad-page) var(--sa-pad-page) var(--sa-space-8);
    }
}
.sa-admin-content--fullbleed {
    max-width: none;
    padding: 0;
}
</style>
