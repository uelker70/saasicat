# 3 — A page of your own

**About 20 minutes.** At the end, a page that belongs to your application
appears in the menu of the administration — and disappears when the capability
behind it is switched off, without a new build of the frontend.

## The idea

The admin panel renders what the manifest declares. Your backend contributes to
that manifest, so a page of yours is two things: an entry in the contribution,
and a component the frontend can resolve by key.

## Step 1 — Contribute the page

In the manifest contribution `saasicat init` wrote:

```ts
capabilities: {
    'dashboard.read': true,
    'reports.read': true,
},
navigation: {
    projectPages: [
        {
            id: 'notesapp.reports',
            route: '/admin/reports',
            label: 'Reports',
            icon: 'insights',
            componentKey: 'notesapp.reports',
            requiredCapability: 'reports.read',
        },
    ],
},
```

`route` is the address of the page, and `componentKey` is the name the frontend
resolves. `requiredCapability` is the interesting one: the menu shows the page
only while the manifest says `true` for that capability, so your backend decides
which pages an operator sees, and the frontend needs no build for it. It decides
what is shown and protects nothing: your endpoints check for themselves.

## Step 2 — Resolve the component

In the admin application, the `extensions` map is where a key becomes a
component:

```ts
createSuperAdminApp({
    // …
    extensions: {
        'notesapp.reports': () => import('./pages/NotesReportPage.vue'),
    },
});
```

A key with no entry here is not a crash: the catch-all route renders a page
saying which key it could not resolve, which is the failure you want when a
backend and a frontend are deployed minutes apart.

## Step 3 — Build the page from the skeleton

Use the same primitives the platform's own pages use, and yours will not look
like a guest:

```vue
<template>
    <AdminPage>
        <AdminHero title="Reports" subtitle="What your tenants did this month" />
        <AdminBody>
            <AdminSection title="Notes created">
                <AdminTable :rows="rows" :columns="columns" />
            </AdminSection>
        </AdminBody>
    </AdminPage>
</template>
```

The recipe, and the decision rules behind it, are in the
[design guide](../explanation/design-guide.md); the props each component takes
are in [the reference](../reference/ui-primitives.md).

## The proof

1. `Reports` stands in the menu, and opens `/admin/reports`. It names no section,
   so it stands above the dashboard, on its own.
2. Add `navSection: 'billing'` to the page and restart the backend. Reload the
   administration: `Reports` stands under **Billing**, beside the invoices. Where
   the installation shows no invoices, it is the only page there and stands
   without the heading, which appears from the second page on. A name of your
   own, such as `'Analytics'`, makes a section of your own at the end of the
   menu; its heading, too, appears with its second page.
3. Set `'reports.read'` to `false` and restart the backend. Reload: the entry is
   gone. Set it back to `true`, and it returns.

The backend says what there is and the administration follows. That is the only
mechanism here, and it works for pages, KPI cards and tenant actions alike.
[The menu](../guides/build-the-admin-frontend.md#the-menu) has the rest: the
sections of the platform, their order, and your page's name in every language.

Next: [going live](04-going-live.md).
