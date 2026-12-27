# Build the admin frontend

The SuperAdmin UI is a Vue 3 + Quasar application that you own and the platform
fills: it ships the pages, the shell, the theme and the data layer, and your
app supplies auth, routes and its own screens.

`pnpm create saasicat-admin` writes all of this for you. Read on when you are
adding the admin to an application that already exists, or when you want to know
what the scaffolder wrote.

## Bundler: dedupe the peers — do this first

Add this to your Vite config before anything else in this chapter:

```ts
export default defineConfig({
    resolve: {
        // Exactly one copy of each. See below for why.
        dedupe: ['vue', 'vue-router', 'pinia', 'quasar'],
    },
    // …
});
```

**Why it is not optional.** `createSuperAdminApp()` _creates_ the router, the
Pinia instance and the Quasar plugin. Your own pages then read them back with
`useRoute()`, `useRouter()` and store hooks. Those APIs work by **module
identity** — `inject` with a key that is a module-level symbol — so two copies of
a library do not share one.

The package ships its pages as `.vue` **source**, so their
`import … from 'vue-router'` resolves relative to the package while your files
resolve relative to your app. If both resolve to different installs, the bundle
contains both.

**The symptom is not an error message.** `inject` returns `undefined`, so the
first thing that touches it throws somewhere unrelated:

```text
TypeError: Cannot read properties of undefined (reading 'params')
```

The shell renders — header, drawer, navigation — and the content area is blank.
Pages that read no route params keep working, so it looks like one broken page
rather than a broken wiring. `create-saasicat-admin` emits the `dedupe` block
for you; a hand-wired app has to add it.

The list is this package's `peerDependencies`, and that is the rule rather than a
coincidence: a peer dependency _is_ the declaration that the host owns exactly
one.

## Platform Loaders

Every request the admin UI makes goes through one `HttpClient`, so your app's auth,
base URL and retry logic apply everywhere. The package ships both implementations —
you do not write the adapter.

**If your app already has an axios instance**, hand it over. It keeps its
interceptors, so the auth header you already inject applies unchanged:

```ts
// services/platform-loaders.ts
import { createAxiosHttpClient, createPlatformLoaders } from '@saasicat/ui-vue';
import { api } from './api'; // your axios instance, baseURL '/api/v1'

export const ADMIN_ENDPOINTS = { apiBase: '/api/v1/admin' };

// The platform passes fully-qualified paths and your instance already carries
// `/api/v1`, so strip it back off or it is sent twice.
export const platformHttpClient = createAxiosHttpClient(api, { stripPrefix: '/api/v1' });

export const loaders = createPlatformLoaders({
    endpoints: ADMIN_ENDPOINTS,
    http: platformHttpClient,
    storageKeyPrefix: 'myapp:',
});
```

**If it does not**, use the `fetch` client and give it a headers hook. The hook runs
per request, so a token that changes between calls is picked up without rebuilding
anything:

```ts
import { createFetchHttpClient } from '@saasicat/ui-vue';

export const platformHttpClient = createFetchHttpClient({
    headers: () => {
        const token = localStorage.getItem('myapp-admin-token');
        return token ? { Authorization: `Bearer ${token}` } : {};
    },
});
```

Two things worth knowing about both adapters:

- **No HTTP status throws.** A 304 is a cache hit, a 402 carries a limit payload, a
  409 carries a conflict — the platform reads the status itself, so every response is
  handed over intact. Only a failure with no response rejects, and the adapter
  rethrows what it caught: the `TypeError` from `fetch`, the original rejection from
  axios. It becomes an `AdminError` with `status: 0` one layer up, where the
  platform's callers pass it through `toAdminError` — so catch it there, or read
  `isTransportFailure(err)` if you are calling an adapter directly.
- **A transport failure is marked only where it can be proved.** `fetch` rejects only
  when no response arrived, so `createFetchHttpClient` marks every rejection it
  catches. `createAxiosHttpClient` marks the ones axios itself reports as "the request
  was made and nothing came back" — its own `isAxiosError` brand with a `request` and
  no `response`, which is a refused connection, a DNS failure, a timeout or an abort.
  Everything else keeps its own words: an interceptor that answers a 401 with
  `new Error('session expired')` reaches your operator with that sentence rather than
  with "check your connection".
- `createAxiosHttpClient` is typed **structurally** and does not import axios, so
  `@saasicat/ui-vue` adds no dependency to your install.

**A download asks for bytes.** The operator downloads an invoice's archived document
and a contract's confirmation from the subscriber's record. Such a request carries `binary: true`,
and its response hands the file over through `bytes()`, which both adapters implement:
`fetch` reads the body as it arrived, axios is asked for an `arraybuffer` for that
request alone. A client of your own that leaves `bytes()` out serves every other
request as before, and a download through it says so instead of saving a file decoded
as text.

**If your own client or interceptor knows a request never left, say so.** Call
`markTransportFailure(err)` before rejecting — the fetch adapter does exactly that. A
replacement error carries no evidence either way, and the platform will not guess:
`new Error('cannot reach api')` after a dead socket and `new Error('session expired')`
after a 401 are the same object to everything downstream, so marking both would cost
the second one the only explanation it had. `isAxiosNoResponseError(err)` is exported
if you want the reading the axios adapter uses.

One case needs a word from you. `res.json()` has to know whether your instance hands
over the body as it arrived or a value it already parsed, and it reads that off the
config axios echoes on the response — correctly for a stock instance and for each of
`responseType: 'text'`, `transformResponse: []`, `transformResponse: null` and
`transitional: { forcedJSONParsing: false }`. If you replaced `transformResponse` with
a pipeline of your own, that reading no longer works: your array and axios's echo
identically, one opaque function each, so say which it is.

```ts
const api = axios.create({ transformResponse: [(data) => data] }); // hands over text

export const platformHttpClient = createAxiosHttpClient(api, {
    stripPrefix: '/api/v1',
    responseBody: 'raw', // 'decoded' if your pipeline parses
});
```

Leave `responseBody` alone otherwise — the default reads the response and needs no
help.

If the instance you hand over sets `responseType: 'arraybuffer'` or `'blob'`, the
body is decoded as UTF-8 and read like any other undecoded body — nothing to
configure. `responseType: 'stream'` is refused: a stream can be read once and not
synchronously, so neither `json()` nor `text()` could keep its promise.

`responseBody` also settles the one body that is otherwise ambiguous. Axios's own
transform turns a zero-byte response and the two bytes `""` — valid JSON meaning the
empty string — into the same empty `data`, and nothing on the response tells the two
apart. Left at `'auto'`, `res.json()` reads an empty `data` as no body and throws,
which is what `Response.json()` does. Say `responseBody: 'decoded'` and it is read as
the value your instance produced, so a `""` body arrives as `''` — and so does a
zero-byte one, because that is the same tie seen from the other side.

## Manifest Store

```ts
// stores/manifest.ts
import { createManifestStore } from '@saasicat/ui-vue';
import { loaders } from '../services/platform-loaders';

export const useManifestStore = createManifestStore({
    loader: loaders.manifestLoader,
    id: 'admin-manifest',
});
```

## Router

`createAdminRoutes()` supplies the shell every SuperAdmin app has: a public
`/login`, a fail-closed `/admin-error`, and `/admin` with its index redirect and
the catch-all that mounts manifest-declared project pages in the right order.
`standardAdminChildren()` fills in the platform's own screens.

```ts
// router/routes.ts
import type { RouteRecordRaw } from 'vue-router';
import { createAdminRoutes } from '@saasicat/ui-vue';
import { standardAdminChildren } from '@saasicat/ui-vue/pages';
import SuperAdminLoginPage from '@saasicat/ui-vue/auth/SuperAdminLoginPage.vue';
import AdminLayout from '@saasicat/ui-vue/layouts/AdminLayout.vue';
import AdminManifestErrorPage from '@saasicat/ui-vue/pages/AdminManifestErrorPage.vue';

export const appRoutes: RouteRecordRaw[] = createAdminRoutes({
    loginPage: SuperAdminLoginPage,
    adminLayout: AdminLayout,
    adminErrorPage: AdminManifestErrorPage,
    children: standardAdminChildren(),
});
```

Pass your own routes to `standardAdminChildren()` and yours win on a matching
path — that is how you replace one standard page without giving up the others:

```ts
children: standardAdminChildren([{ path: 'tenants', component: MyTenantsPage }]);
```

The error page is imported statically on purpose: a screen that reports a failed
load must not be behind a load of its own.

## App Bootstrap

```ts
// main.ts
import { createSuperAdminApp } from '@saasicat/ui-vue/quasar';
import { type SuperAdminLoginAdapter, type ActionsMap } from '@saasicat/ui-vue';
import App from './App.vue';
import { appRoutes } from './router/routes';
import { ADMIN_ENDPOINTS, platformHttpClient } from './services/platform-loaders';
import { adminApi } from './services/admin-api';
import { useAuthStore, isAuthenticated } from './stores/auth';
import { useManifestStore } from './stores/manifest';

const loginAdapter: SuperAdminLoginAdapter = {
    async login(email, password) {
        const result = await useAuthStore().login(email, password);
        return result.ok ? { ok: true } : { ok: false, code: result.reason };
    },
};

const actions: ActionsMap = {
    'tenants.suspend': (i) => adminApi.tenants.suspend(i.row.slug, i.payload),
    'tenants.reactivate': (i) => adminApi.tenants.reactivate(i.row.slug),
    'myapp.tenants.export': (i) => adminApi.tenants.export(i.row.slug),
    // … list all actions declared in the manifest
};

const app = createSuperAdminApp({
    rootComponent: App,
    brand: { logoText: 'MA', name: 'MyApp Admin' },
    endpoints: ADMIN_ENDPOINTS,
    appRoutes,
    loginAdapter,
    actions,
    // The platform pages issue their own requests. Without the client they have
    // no way to carry your auth — the shell refuses to boot rather than
    // falling back to a bare `fetch()`.
    http: platformHttpClient,
    authGuard: { isAuthenticated, onUnauthenticated: () => '/login' },
    manifestGuard: {
        // Lazy store access: Pinia exists once createSuperAdminApp() has run.
        ensureLoaded: () => useManifestStore().ensureLoaded(),
        getManifest: () => useManifestStore().manifest,
        errorRoute: '/admin-error',
    },
});

app.mount('#app');
```

### What the sign-in page says

Your login adapter answers why nobody was signed in, and the page words it:

| your adapter                                   | the page says                                                                                |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| returns `BAD_CREDENTIALS`                      | its own sentence for it, in the operator's language                                          |
| returns `NOT_SUPER_ADMIN`                      | its own sentence for it, in the operator's language                                          |
| returns another code, or none                  | the `message` as you wrote it, else that signing in failed                                   |
| throws what the server answered                | that answer, worded as any other refusal; for a `401` without a code, that signing in failed |
| throws because the server could not be reached | that the request could not be completed, and to check the connection                         |
| throws any other error                         | that signing in failed                                                                       |

The page knows that the server could not be reached from an error of axios without a response, and
from what `defaultHttpClient` throws. A client of your own marks such an error with
`markTransportFailure`. The text of an error without a server's answer is never shown. So word
`message` in the operator's language, and return it instead of throwing it.

## Colour Scheme (Light / Dark)

The shell ships both themes. `createSuperAdminApp` wires them; the option is
there when you want to steer it:

```ts
const app = createSuperAdminApp({
    // …
    theme: { scheme: 'system' }, // 'light' | 'dark' | 'system' (default), or a Ref
});

app.theme.scheme.value = 'dark'; // switch at runtime
app.theme.resolved.value; // 'light' | 'dark' — what 'system' means right now
```

`'system'` subscribes to `prefers-color-scheme` rather than reading it once, so
an open tab follows the machine when somebody switches at sunset. Pass a `Ref`
instead to keep the value in your own store — the platform then does not persist
it, because it is yours. Inside any component, `useSaTheme()` returns the same
context.

**Out of the box** the `AdminLayout` header, the login card and the first-run
setup card each render a `ThemeSwitcher` offering light, dark and system. The
pick is stored under `saasicat.theme.scheme` and survives reloads. Drop the
control for a deployment that ships one appearance — or hand over a readonly
`computed` and it hides itself rather than presenting a dead switch:

```ts
createSuperAdminApp({ theme: { switcher: false } });
```

Below `sm` (600px) the header shows both switchers as icons without their
labels, and drops the role badge and the signed-in name and email — the badge
repeats the subtitle under the title, and the name costs that title the room it
needs. The avatar and the sign-out button stay: a header that runs out of room
shortens what it says before it removes anything you can press.

Several apps on one origin share that storage key. Separate them with
`theme.storageKeyPrefix: 'admin:'`, mirroring `i18n.storageKeyPrefix`. To place
the switcher in your own chrome as well — it renders nothing when disabled, so
it needs no guard around it:

```ts
import ThemeSwitcher from '@saasicat/ui-vue/ui/page/ThemeSwitcher.vue';
```

**You may already be done.** The bridge is two-directional: your own
`$q.dark.set(true)` moves the platform, and a switch here moves Quasar. Both
have to move together or half the screen ends up in the wrong theme — the
stylesheet paints the platform's surfaces, Quasar paints its own cards, dialogs
and steppers.

Note what that means for `'system'`. A hard `$q.dark.set(true)` or
`$q.dark.set(false)` is an instruction, so it replaces a `'system'` pick with
the scheme you named — there is no way to say "dark now, machine again later".
`$q.dark.set('auto')` says the same thing `'system'` does and arrives as
`'system'`, so an app with its own three-way control does not freeze the
operator's choice. That holds even when the scheme you name is the one
`'system'` was already resolving to — the bridge asks whether it wrote a value
itself, not whether the colour on screen changed. The one call it cannot read is
one that repeats the mode Quasar already holds (`$q.dark.set(true)` while it is
already `true`): nothing changes for the bridge to see, so the pick stays
`'system'`. Set `app.theme.scheme.value` when it has to stick.

For the same reason the stylesheet does **not** answer `prefers-color-scheme` on
its own: it cannot see Quasar's half. That is why following the operating system
lives in the composable, where both halves move together.

**`app.dispose()`** releases the OS subscription and the bridge. It only matters
where a shell is torn down while the page survives — hot reload, a
micro-frontend, two shells in one document. Without it the old bridge keeps
writing to the document at the next theme change and can overrule the new shell.

Which colours change and which deliberately do not — the brand, the dark chrome —
is in the [design guide](../explanation/design-guide.md#dark-mode), along with the rule for
overriding a role.

## A Standard Page Loads Its Own Data

A standard page needs no data and no callbacks from you
([why](../explanation/adr/0008-resource-ports-over-props.md)). It reads and writes through the
platform's resources, with the `http` client of your bootstrap, and takes the languages of your
project from the manifest. Mounting it is enough. What you want different goes on its route:

```ts
import DiscoveryPage from '@saasicat/ui-vue/pages/DiscoveryPage.vue';

children: standardAdminChildren([
    {
        path: 'discovery',
        component: DiscoveryPage,
        props: {
            activeLocales: ['de', 'en'],
            resources: { catalog: { context: { apiBase: '/api/v1/partner-admin' } } },
        },
    },
]);
```

- **`activeLocales`** narrows the languages a feature or a quota is translated into on this page.
  Without it they are the manifest's `project.availableLocales`. `BundlesPage` takes it in its
  `options`.
- **`resources`** changes where this page gets its data: the address, the `http` client, or single
  operations. A page that reads several resources takes them by name, as here; the props of each page
  say which. A client with a `baseURL` of its own reaches only addresses below it, so for another one
  hand the page its `http` as well.

To change a resource for every page, use `resourceOverrides` in the bootstrap instead
([Overriding one operation](#overriding-one-operation)). Both hold at once: what a page is given is
added to what the application has overridden. Where a value has to be computed, mount a page of your
own that renders the platform's and hands it its props.

**The plans page and the pricing page are the exception.** They make most of their calls with the
`http` client of the bootstrap directly, and neither `resources` nor `resourceOverrides` reaches
those. Through the resources go only the audit trail and the retiring of a version on the plans page,
and the settings of the pricing page. Divert the others, such as the publishing of a plan version, in
that client.

> **Anti-pattern:** Copying code from the standard pages into the consumer. Then the UI
> drifts on platform updates and you lose the i18n/action synchronization. Shared
> logic belongs in the platform packages — the app wrapper stays thin.

## The Menu

`AdminLayout` builds the menu from the manifest: the platform's pages where the manifest serves
them, and the pages you contribute. It groups them into five sections. Each section has a word that
is the same in every language, and a name that the language gives it:

| Word        | In English      | What stands in it                                                       |
| ----------- | --------------- | ----------------------------------------------------------------------- |
| `overview`  | Overview        | the dashboard                                                           |
| `customers` | Tenants         | tenants, subscribers, contracts, subscriptions, users, pilots           |
| `billing`   | Billing         | invoices, open items, unmatched payments                                |
| `catalog`   | Plans & add-ons | plans, add-ons, promo codes, pricing page, features, withdrawn features |
| `system`    | Operations      | settings, maintenance, email sender, email history, audit log           |

**One section is open at a time:** the one the page shown stands in, until somebody opens another.
An entry stays marked on the pages below its list, such as `/admin/tenants/acme`. **A section with
a single entry is that entry**, without a heading to open: the dashboard always, and the invoices
where an installation has nothing else to show under Billing. The heading appears with the second
entry.

**Put a page of your own into a section** with `navSection` in your manifest contribution:

```ts
projectPages: [
    {
        id: 'myapp.exports',
        route: '/admin/exports',
        label: 'Accounting exports',
        icon: 'ios_share',
        navSection: 'billing',
        componentKey: 'myapp.exports',
        requiredCapability: 'exports.read',
    },
],
```

One of the five words is that section in every language. Anything else is the name of a section of
your own, `'Reference data'` for instance, and pages that write the same name stand together. A page
without `navSection` stands above all sections.

**Order the sections, or move a standard page,** in a layout of your own that wraps the platform's.
Hand it to `createAdminRoutes` as `adminLayout`:

```vue
<!-- layouts/MyAdminLayout.vue -->
<template>
    <AdminLayout :section-order="SECTION_ORDER" :standard-page-nav-section="MOVED" />
</template>

<script setup lang="ts">
import AdminLayout from '@saasicat/ui-vue/layouts/AdminLayout.vue';

const SECTION_ORDER = ['overview', 'customers', 'billing', 'Reference data', 'catalog', 'system'];
const MOVED = { contracts: 'billing' };
</script>
```

A section the order leaves out stands after the others, in alphabetical order. Entries that come
from the frontend alone go through `localItems`, with `localItemsSection` for their section; without
one they stand at the end of the menu.

`navSection`, `sectionOrder`, `standardPageNavSection` and `localItemsSection` read a section alike.
**Write the word, not the name.** `'Billing'` finds the platform's section only while the interface
is English; in every other language it is a section of your own that happens to be called Billing.

**A page is called what the menu calls it.** A standard page takes its title from `nav.pages`, the
entry the menu reads, and so does its tile on the dashboard. Rename it there and all three follow
([Change individual words](#ui-language-i18n)). These have a title of their own: a record opened
from a list, the plans page while it shows something other than its list, and the pages you hand a
title (`UsersPage` in its `options`, `PlatformEmailPage` and `EmailHistoryPage` as `title`). Leave
that title out unless it should differ from the menu.

**Move a standard page to another address** with `standardPageRoutes` on `AdminLayout`, and mount the
page there. The menu, the links from other pages and the dashboard's tiles follow it. With `tenants`
and `subscribers` the page of a single record moves as well, because every link to one is built from
the address of its list. With `:standard-page-routes="{ tenants: '/admin/clubs' }"`, mount both:

```ts
children: standardAdminChildren([
    { path: 'clubs', component: adminPages.TenantsPage },
    { path: 'clubs/:slug', component: adminPages.TenantDetailPage },
]);
```

`adminPages` comes from `@saasicat/ui-vue/pages`. For `subscribers` the two are `SubscribersPage` and,
with `/:id`, `SubscriberRecordPage`.

With `plans` its editor and its review move along: they are children of the page, and it leads to
them below its own address. Mounted as `adminPages.PlansPage`, it brings them with it, as with
`:standard-page-routes="{ plans: '/admin/offers' }"`:

```ts
children: standardAdminChildren([{ path: 'offers', component: adminPages.PlansPage }]);
```

`standardAdminChildren()` recognises the page by that name alone. At another address than `plans`,
every other component needs the two steps listed with it: a page of your own around the plans page,
and also `PlansPage.vue` imported directly:

```ts
children: standardAdminChildren([
    {
        path: 'offers',
        component: MyPlansPage,
        children: [
            { path: 'version/edit', component: adminPages.PlanVersionEditorPage },
            { path: 'version/review', component: adminPages.PlanReviewPage },
        ],
    },
]);
```

## UI Language (i18n)

The platform ships two complete catalogs — **German** (the reference that fixes
the key structure) and **English** — and deliberately nothing beyond that. Which
of them your app offers, whether it adds languages of its own, and what wording
it prefers is your decision, not the platform's. There is no `vue-i18n`
dependency: the catalogs are plain typed objects, so you get autocompletion and
a compile error when a key is missing.

**Out of the box** the `AdminLayout` header, the login card and the first-run
setup card each render a `LocaleSwitcher` offering both languages by their own
name. The pick is stored under `sa:locale` and survives reloads; when the browser
denies storage access, switching still works for the session. Switching
re-renders every catalog text, the menu and its sections, and
`Intl` formatting follows along.

**Offer fewer languages.** Narrow the set and the switcher disappears on its own
— a control with one option is noise:

```ts
createSuperAdminApp({ i18n: { locales: ['en'] } });
```

The starting locale follows: an English-only app starts in English without
setting `locale`. A stored pick for a language you no longer offer is ignored.

**Add your own language.** No fork, no platform release:

```ts
createSuperAdminApp({
    i18n: {
        additionalLocales: {
            fr: {
                label: 'Français', // shown in the switcher
                intlLocale: 'fr-FR', // for dates and numbers
                basedOn: 'en', // fills whatever you leave out
                messages: { common: { save: 'Enregistrer' } },
            },
        },
    },
});
```

`messages` is a deep partial, so a translation is usable from its first key
onwards — untranslated keys render in `basedOn` (default `'en'`) instead of
showing blanks. Order the switcher with `locales: ['fr', 'en']`.

**Change individual words** without adding a language. Everything not listed
keeps the platform text:

```ts
createSuperAdminApp({
    i18n: {
        overrides: {
            en: {
                nav: {
                    sections: { customers: 'Dealerships' },
                    pages: { tenants: 'All dealerships' },
                },
            },
            de: {
                nav: {
                    sections: { customers: 'Autohäuser' },
                    pages: { tenants: 'Alle Autohäuser' },
                },
            },
        },
    },
});
```

A name under `nav.pages` is the entry in the menu, the title of the page and its tile on the
dashboard at once.

**Name your own pages and sections in each language** in the same place. `projectPages` takes the
`id` of a page in the manifest, `projectSections` the section as `navSection` writes it:

```ts
createSuperAdminApp({
    i18n: {
        overrides: {
            de: {
                nav: {
                    projectPages: { 'myapp.makes': 'Marken' },
                    projectSections: { 'Reference data': 'Referenzdaten' },
                },
            },
        },
        additionalLocales: {
            fr: {
                label: 'Français',
                intlLocale: 'fr-FR',
                messages: {
                    nav: {
                        projectPages: { 'myapp.makes': 'Marques' },
                        projectSections: { 'Reference data': 'Données de référence' },
                    },
                },
            },
        },
    },
});
```

Where a language names nothing, the manifest's text stands: the `label` of the page, and the section
as it is written there. These two branches are the only ones that take keys of yours; everywhere else
in the catalogue a key the platform does not know is a compile error, and is ignored where nothing
compiles it. The title inside your page is yours: read `nav.projectPages` with
`useSaMessages('nav')`, or word it yourself.

**An added language does not read your overrides of another one.** `basedOn: 'en'` fills its gaps
with the platform's English, not with what you wrote under `overrides.en`. Say it again for the
added language, in its `messages` or under `overrides.fr`: the words you changed, and the names of
your own pages and sections.

**Refusals read in the chosen language too.** A refusal the platform answers with a code — a
cancellation of an invoice whose document is not archived yet, say — is worded from `errors.codes`,
the platform's catalogue of every code in German and English, with the values the refusal carries. A
value that is a word of the platform's own, such as `MONTHLY`, is written by its name in
`errors.values`.
The server's English message shows instead where the code is not in that catalogue, as on a route
of your own, or where a value the sentence names did not come with the refusal. An added language
words the codes under `errors.codes` like any other key; one it leaves out reads in `basedOn`. A page
of your own says a failure the same way with `useAdminErrorText()`: it returns a function that turns
what was caught into that sentence.

**Choosing the starting language** — `'en'` when offered, otherwise the first
entry of `locales`. This is the default for a user who has not picked yet; a
stored pick outranks it. Three ways to take control:

```ts
// (a) No persistence: every reload starts at `locale` again.
createSuperAdminApp({ i18n: { locale: 'en', persist: false } });

// (b) No switcher at all, even with several languages on offer.
createSuperAdminApp({ i18n: { switcher: false } });

// (c) The app owns the value — e.g. bound to a user-profile setting. The
//     platform then neither reads nor writes storage; persisting is on you.
const uiLocale = ref<SaLocale>(loadUserPreference() ?? 'de');
const app = createSuperAdminApp({ i18n: { locale: uiLocale } });
uiLocale.value = 'en'; // or: app.i18n.locale.value = 'en'
```

Hand over a readonly `computed` and the switcher hides itself rather than
presenting a control whose writes go nowhere.

Several apps on one origin share the `sa:locale` key. Separate them with
`i18n.storageKeyPrefix: 'admin:'`, mirroring `createPlatformLoaders`.

To place the switcher in your own chrome as well — it renders nothing when
disabled, so it needs no guard around it:

```ts
import LocaleSwitcher from '@saasicat/ui-vue/ui/page/LocaleSwitcher.vue';
```

**Reading messages in your own components:**

```ts
import { useSaMessages, useSuperAdminI18n } from '@saasicat/ui-vue';

const msg = useSaMessages('tenants'); // namespace-focused
const { locale, intlLocale } = useSuperAdminI18n();
```

In the template `{{ msg.list.empty }}`, in the script `msg.value.list.empty`.
For placeholders use `formatMessage(msg.value.detail.accessNote, { note })`. Outside
a shell (isolated mounts, unit tests) the composables fall back to a default
instance, so no setup is required.

**Tenant-facing pages** (`@saasicat/ui-vue-tenant`) are embedded in the
consumer's own app rather than the SuperAdmin shell and therefore keep their
prop-based map (`TenantPlanSectionI18n`). They ship a German **and** an English
default (`DEFAULT_I18N_DE` / `DEFAULT_I18N_EN`, selected by
`defaultTenantPlanSectionI18n(locale)`); the `i18n` prop still overrides
individual keys.

That app needs one import that the SuperAdmin shell already has:

```ts
import '@saasicat/ui-vue/theme.css';
```

The tenant pages read the same colour roles as the admin — which is what lets
one `brand.color` brand both — and without the stylesheet those roles resolve to
nothing. The file is safe to load next to your own design: every selector in it is either
a `.sa-`-prefixed class of ours or sits under `.sa-page`, so nothing reaches an
element of yours unless you use our class names. There is no bare element rule.
See `examples/notesapp/web/src/main.ts`.

It also will not change your app's appearance behind your back. The dark theme
fires on `$q.dark.set(true)` or on an explicit `data-sa-theme`, never on the
operating system — the stylesheet cannot see Quasar's cards and steppers, so it
must not decide for them. To follow the OS in an embedded app, say so:
`bindSaThemeToDocument(createSaTheme())` moves both halves together.

**Adding a language to the platform itself** — as opposed to your app — means
extending `SA_LOCALES`/`SA_INTL_LOCALES`/`SA_LOCALE_LABELS` and adding a variant
per namespace under `packages/ui-vue/src/client/i18n/messages/`.
The German object is the reference structure; the compiler rejects a translation
with missing or extra keys. For a single app, `additionalLocales` is the shorter
road.

## Days

Every day the administration shows is a day of the installation (`SC-ADM-048`). The manifest names
the installation's `timeZone` as `config/saas.yaml` sets it, and the pages read it from there:

- **A moment something happened** — a collection attempt sent, a credit opened, a contract
  concluded, a login — is shown as the day it falls on in that zone. An attempt sent at 00:30 on
  2 November in Berlin is on 2 November for an operator in Berlin and one in New York alike.
- **A moment something ends at** — a period, a trial, a minimum term — is shown as the last day it
  still covers: a period that ends at midnight before 1 December ends with 30 November.
- **A day somebody picked** in a date field and stored as that day's UTC midnight — a version's
  validity, a pilot's end — is that day in every zone, and "today" in a form is the installation's
  today. The platform stores a version's days itself; a pilot's end is stored by your server,
  because [the pilot routes are yours](#the-pilot-routes-are-yours): they receive the end as a
  calendar day (`YYYY-MM-DD`) and hand `pilotEndsAt` back as that day's UTC midnight, which is what
  `new Date(endsAt)` makes of it. An end stored at your own zone's midnight shows as the day before
  east of Greenwich.

Where the file names no zone, the days are UTC days. The pages read the manifest through
`manifestGuard.getManifest` (see the setup above); an app that passes none shows UTC days whatever
the file names. A moment shown with its time of day is the reader's, with the zone named. A page of
your own asks for the same days with `useInstallationDays()` — `ofMoment`, `lastBefore`, `stored`
and `today` — or the framework-free `dayOfMoment`, `lastDayBefore`, `storedDayOf` and `todayIn`;
`formatDay` writes a calendar day (`YYYY-MM-DD`) and no longer reads one off an ISO moment.

### A tenant's days

The tenant's components in `@saasicat/ui-vue-tenant` write the days the server names
(`SC-UI-028`): beside each moment a tenant is shown as a day, an answer carries its days in the
installation's zone as `<moment>Days` — `until`, the last day of what the moment ends, and `from`,
the first of what it begins. A pilot's end is a day somebody picked, the same in every zone, and comes
as `pilotEndsDay`. The components hand your `formatDate` noon of that day in the viewer's
zone, so a formatter that reads an instant in the viewer's zone, as `toLocaleDateString` without a
`timeZone` does, writes the named day wherever the viewer is. Which answers carry them is listed in
the [upgrade guide](upgrade-to-1.0.md#every-day-a-tenant-is-shown-is-a-day-of-the-installation).

## Promo-Code Days

A promo code's first and last day reach the browser as instants: your server turned the day an
operator picked into the start or the end of that day in a zone of its own. The administration reads
them back in the zone you name, so that the list, the edit dialog and the detail page show the day
that was picked, and a code saved with something else changed sends neither day back
(`SC-PROMO-031`):

```ts
createSuperAdminApp({
    // …
    promoCodes: { timeZone: 'Europe/Berlin' },
});
```

Name the zone your server converts days in. Leave it out, and the days are read in UTC — the zone the
platform's own promo-code routes store a day at midnight of — whatever zone the browser is in. This
is the zone a promo day is stored in, not the installation's day of the section above, and the two
need not be the same. A
redemption's moment on the detail page is shown with the zone it is read in. A name the browser
cannot read stops `createSuperAdminApp` at start.

## Overriding one operation

When one call has to go somewhere else — a legacy host, an approval recorded
around a publish — override that one operation and keep the rest:

```ts
createSuperAdminApp({
    http: platformHttp,
    resourceOverrides: {
        bundleVersions: {
            ops: {
                publish: async (next, versionId, options) => {
                    await recordApproval(versionId);
                    return next(versionId, options);
                },
            },
        },
    },
});
```

`next` is the platform's own implementation, so the wrapper decides what happens
around it rather than replacing it. Every other operation is untouched.

`createAdminResourceClient` is still exported for an app that wants to call the
admin API from its own code rather than through a page.

## The pilot routes are yours

`PilotsPage` and its dialogs call routes your server serves, under the admin API base:
`GET pilots`, `GET pilots/review`, `POST pilots/create`, `PATCH pilots/:slug`,
`POST pilots/:slug/extend` and `POST pilots/:slug/revoke`. A route behind the second factor reads
its code from the `X-Mfa-Code` header. The shapes are `PilotRow`, `PilotCreatePayload` and
`PilotEditPayload` from `@saasicat/ui-vue`.

`POST pilots/create` receives `tenant`, `admin` and `pilot`, and `subscriber`: the address of the
pilot's subscriber, in the subscriber's own field names — `addressLine1`, `addressLine2`,
`postalCode`, `city` and `country` (two letters, upper case). Each input stops where the platform
would refuse the line, at `subscriberContactMaxLengthOf` from `@saasicat/core`. The dialog sends the
fields entered, trimmed, and leaves `subscriber` out where none was. Where the manifest says
`subscriberAddressRequired` — `config/saas.yaml` names a tax adapter, so a contract names its
subscriber only with the full address — the dialog does not submit until the street, postal code,
city and country are given; otherwise they are optional (`SC-SPEC-010`). Each input stops where the
platform would refuse the value the route passes on: the name at the legal name's bound, the VAT
number at a tax identifier's (`subscriberIdentityMaxLengthOf`, `SC-SUB-050`).

It answers `PilotCreateResult`: the tenant's `slug`, and `initialPassword` where the operator left
the field empty and the server generated the password. The page shows that password once, in a
dialog that stays until the operator confirms it (`SC-ADM-008`), and nothing shows it again. Answer
without `initialPassword` where the operator chose the password: the dialog then does not open. The
form tells the operator to pass the password on, because the platform sends no email; an application
whose route sends one says so by overriding `pilots.createDialog.sectionAdminSub` in both languages
([UI language](#ui-language-i18n)).

The route creates the pilot's subscriber with that address. Ask
`SubscriberService.assessNewSubscriber` before the transaction that creates it, and give
`createForTenant` what it answers
([the tax adapter](wire-the-backend.md#the-tax-adapter)):

```ts
import { installationZoneOf } from '@saasicat/core';
import { contractTaxPeriod } from '@saasicat/nest/billing';

// The first period of the contract the pilot's subscriber will have, counted in
// the installation's zone (`settings` is what PLAN_CATALOG_SETTINGS_TOKEN provides).
const period = contractTaxPeriod(
    { effectiveFrom: new Date(), billingCycle: 'MONTHLY' },
    installationZoneOf(settings),
);
const details = { legalName: body.tenant.name, vatId: body.tenant.vatId, ...body.subscriber };
const assessed = await subscribers.assessNewSubscriber(details, period);
await subscribers.createForTenant(tenantId, assessed, tx);
```

Under a tax adapter it refuses an incomplete address with `422 SUBSCRIBER_IDENTITY_INCOMPLETE`,
naming the empty fields, before the adapter is asked (`SC-SUB-048`) — the refusal every contract
would meet later. Where your `ValidationPipe` sets `forbidNonWhitelisted`, declare `subscriber` in the
route's DTO, or a pilot created with an address is refused with `400`.

Revoking a pilot can delete its tenant: a pilot holds the deletion of a tenant whose subscription
has ended, and once its day has come, the next run after the revocation deletes it without another
reminder (`SC-PRIV-030`). Where the manifest announces `deletions.read`, the page reads where the
deletion stands before it asks for the confirmation, and the dialog says what the revocation does to
it (`SC-ADM-071`). The tenant pages do the same for `tenants.reactivate`, because a suspension holds
the deletion as well, and for `pilots.revoke` in the tenant list. A dialog of your own reads it with
`useDeletionHoldRelease`: `read(slug, 'pilot')` or `read(slug, 'suspended')` answers with the
`sentence` to show, `null` where there is nothing to say, or with `null` in place of an answer where
another tenant was asked about since.

The dialogs show what the route answered: a refusal with a platform code reads as the catalogue's
sentence in the interface's language, a refusal of your own as its `message`, and anything else by
its status. A `401` refusing the code keeps the prompt for the second factor open; one saying
`MFA_NOT_SET_UP` or `NOT_AUTHENTICATED` closes it and is said in the dialog.

## The tenant-facing feature gate

For your app's own tenant UI (not the SuperAdmin), the platform provides
three building blocks that work together:

```ts
// main.ts of the tenant app
import { provideEntitlement, useTenantManifest } from '@saasicat/ui-vue';

const manifest = useTenantManifest({ endpoint: '/api/v1/tenant/manifest' });
// manifest.value → { planId, features, quotas, navigation }
// manifest.hasFeature('NOTES') → boolean

// If you keep using the older useEntitlement:
provideEntitlement(app, manifest); // FeatureGate + router guard use it
```

Then control visibility declaratively in templates:

```vue
<template>
    <FeatureGate feature="NOTES">
        <RouterLink to="/notes">Notes</RouterLink>
        <template #fallback>
            <span class="muted">Upgrade to Pro for notes</span>
        </template>
    </FeatureGate>
</template>

<script setup>
import FeatureGate from '@saasicat/ui-vue/ui/entitlement/FeatureGate.vue';
</script>
```

And block routes:

```ts
import { buildFeatureRouterGuard } from '@saasicat/ui-vue';

router.beforeEach(
    buildFeatureRouterGuard({
        getEntitlement: () => manifest,
        redirectTo: '/upgrade',
    }),
);

// Route meta:
{ path: '/notes', component: NotesPage, meta: { requiresFeature: 'NOTES' } }
```

> **Security note:** the frontend feature gate is **convenience, not
> protection**. The actual protection lives in the backend
> (`@RequireFeature` + `@EnforceQuota`). The frontend only hides
> buttons the backend would reject anyway.
