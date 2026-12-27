# @saasicat/ui-vue-tenant

## What this is

The tenant-facing half of SaaSiCat's Vue UI: the plan section a customer sees in
their own application, the billing section, the plan-change wizard, the
onboarding configurator and the bundle store.

## What this is not

Not the admin UI. These components render inside **your** application, under
your branding and in your customer's language — the plan section, the
plan-change wizard, the onboarding configurator, the bundle store.

Not a build output. The package ships source only, so your Vite and TypeScript
configuration compiles it; there is no `dist/` to import from.

## Why this is not part of `@saasicat/ui-vue`

Different audience, and everything else follows from that.

`@saasicat/ui-vue` renders the **operator's** admin — one shell, the operator's
language and branding, released whenever the platform is. These components
render **inside the customer's product**, under the customer's branding, in the
customer's language, on the customer's release schedule. Folding them together
would mean every breaking change in the admin forces a migration in the middle
of a customer-facing product.

It also makes i18n a different contract. The admin has one catalog the operator
picks a language from; here the strings belong to the host app, which is why
`provideTenantI18n()` takes them rather than `useSaMessages()` supplying them. A
tenant's subscription page inheriting the operator's German default is the bug
that shape prevents.

## Entry points

| Entry     | What is in it                                                       |
| --------- | ------------------------------------------------------------------- |
| `./*.vue` | The components, straight from `src/` — your build compiles them.    |
| `./*.js`  | The `.ts` beside them: `tenant-i18n`, the shared types and helpers. |

There is no root entry and no `dist/`: a package that ships source has nothing
to re-export.

## Installation

```bash
pnpm add @saasicat/ui-vue-tenant
```

`vue`, `@saasicat/ui-vue` and `@saasicat/core` are peer dependencies. **No UI
framework** — these components are built from plain elements and the theme's CSS
custom properties, so embedding a plan section costs you Vue and a stylesheet,
not a framework decision you already made differently.

`@saasicat/ui-vue` is here for types, composables and the theme, not for
components. Its own `quasar` peer is declared optional, so installing this
package does not ask you for it either. The reasoning is
[ADR 0010](../../docs/explanation/adr/0010-tenant-ui-without-quasar.md), and
`tests/the-tenant-package-needs-no-quasar.test.js` keeps it true — including the
utility classes a prefix check would miss.

## Usage

Two sections, for two questions a tenant asks at different times. The plan
section answers what it booked and what that costs; mount it on the page where
the tenant changes its plan. The billing section holds what the subscriber pays
with and whom it is billed to; mount it under whatever your navigation calls
billing, and tell the plan section to leave the payment method out, so it is in
one place:

```vue
<script setup lang="ts">
import TenantBillingSection from '@saasicat/ui-vue-tenant/TenantBillingSection.vue';
import TenantPlanSection from '@saasicat/ui-vue-tenant/TenantPlanSection.vue';
</script>

<template>
    <!-- Settings → Plan -->
    <TenantPlanSection
        :http="http"
        :format-currency="formatCurrency"
        :format-date="formatDate"
        :show-payment-method="false"
    />

    <!-- Settings → Billing -->
    <TenantBillingSection
        :http="http"
        :format-date="formatDate"
        :format-currency="formatCurrency"
    />
</template>
```

Where the plan has a newer version than the one the subscription is bound to,
the plan section offers it beside the plan: both versions side by side, what
kind of offer it is and when a switch would take effect — then the switch, by
one click for an improvement and after a question for anything that costs more
or takes something away. Taking it needs the tenant's administrator; anyone
else of the tenant sees the offer without the way to take it, and is told once
that the account's administration makes changes to the subscription. The same
holds for every other change the section offers: what a change would cost is
open to every signed-in user, making it is the administrator's. The offer has
no deadline and nothing to decline.

Both read the billing routes under `apiPrefix` (default `/billing`) through the
`http` adapter you pass. The billing section shows itself only to a user the
server lets see it — the billing permission, which your
`tenantBilling.billingPermissionGuards` map to your roles — and renders nothing for
anyone else, so show its navigation entry to the same users. At its top it
says what the account owes — what is open and of that overdue — and beside it
the credit to be refunded, never one set off against the other. Beneath, it
lists the invoices the operator issues the tenant under "Invoices for your
subscription", each with where it stands and its archived document once there
is one, and the contract confirmations beside them; it takes `formatDate` and
`formatCurrency` as the plan section does, and hands `formatCurrency` each
amount's currency as a second argument for a formatter that writes a symbol.

Where the platform keeps maintenance windows, wrap the whole application — the sign-in page
included — in `MaintenanceGate`. It announces a window ahead of time and, while the lock holds,
shows one maintenance page instead of the application:

```vue
<MaintenanceGate :http="http" api-base="/api">
    <router-view />
</MaintenanceGate>
```

Hand each refused response to `reportMaintenanceRefusal(status, body)` from `@saasicat/ui-vue`, so
the page appears the moment a request is refused rather than at the next poll. The guide is
[Take the application offline for a deploy](../../docs/guides/take-the-application-offline-for-a-deploy.md).

Behind the sign-in, put `TenantAccessBanner` above the pages. It shows nothing while the tenant is
open; held back, it tells every user why and since when, and lets a user holding the billing
permission pay an unpaid invoice from there. Once the tenant's subscription has ended, it names the
last day the tenant can read and the day its data is deleted on, and offers the tenant's
administrator the tenant's full export as a download, which the server records. Until that day it
also offers the administrator to subscribe again: a dialog states what the new subscription costs —
written by your `formatCurrency`, as on the plan section — and that the deletion is lifted, and
takes it out once confirmed:

```vue
<TenantAccessBanner
    :http="http"
    api-prefix="/billing"
    :format-date="formatDate"
    :format-currency="formatCurrency"
/>
```

`quotaLabel` and `formatQuotaValue` name the quotas of the plans offered, as they do on
`TenantPlanSection`.

Where your application delivers the export from a download of its own
(`subscriptionEnds.export: { deliveredBy: 'application' }` on the server), the server says so in the
tenant's state, and the banner's button starts your download instead of loading a file. Bind it to
`@take-export`; while what it returns is pending the button is busy, and a rejection is told beneath
it as a failed download is. Where nothing is bound, the banner says so in the browser's console as
soon as it offers the export, and pressing the button says the export did not arrive:

```vue
<TenantAccessBanner
    :http="http"
    :format-date="formatDate"
    :format-currency="formatCurrency"
    @take-export="startTenantExport"
/>
```

`MySubscriptionBundlesPage` is a page of its own for the add-ons a tenant booked. It books only what
you hand it as `availableBundles`, the add-ons of `GET public/marketing-catalog`; without them it says
that there is nothing to book. The prices are written by your `formatCurrency`, and
`current-plan-name` is what the page calls the plan an add-on does not go with:

```vue
<MySubscriptionBundlesPage
    billing-endpoint="/api"
    :http="http"
    :available-bundles="catalogue.bundles"
    :current-plan-key="planKey"
    :current-plan-name="planName"
    :format-currency="formatCurrency"
/>
```

Import the platform theme once in your app so these components pick up the
design tokens:

```ts
import '@saasicat/ui-vue/theme.css';
```

## Source, not a build

Like `@saasicat/ui-vue`'s page subpaths, this package hands out `.vue` and `.ts`
from `src/` — here because your bundler already compiles Vue components and a
build step would only add one. Your `tsconfig` therefore compiles these files,
so they stay within **ES2021** — the same language floor the platform package
documents.

## License

[PolyForm Shield 1.0.0](./LICENSE) — source-available, not OSI open source.

## Next

- [Build the admin frontend](../../docs/guides/build-the-admin-frontend.md) — the admin side of the
  same stack
- [Design guide](../../docs/explanation/design-guide.md) — the tokens these components read
