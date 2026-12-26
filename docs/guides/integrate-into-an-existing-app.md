# Migrating an existing app to the standard stack

This is the migration recipe for a production-shaped NestJS application with
hand-wired platform modules, application-specific adapters and its own
SuperAdmin controllers. It records the recurring integration risks in the
order they should be addressed.

> The quickstart (`docs/quickstart.md`) covers a **new** app. This document is
> for an app that already wired the fine-grained modules by hand.

---

## What the standard stack does and does not cover

`SaaSiCatModule.forRoot(defineSaaSiCat({...}))` composes plan catalog,
entitlements, discovery, admin manifest, catalog, tenant billing, subscription
bundles, promo codes and the standard admin resources. It also composes
`SetupModule`, `AdminStatsModule`, `CheckoutOfferModule` and
`SubscriptionContractModule` when their options are enabled.

**Where your application creates a tenant, it creates the tenant's subscriber** — the party the
tenant's contracts are concluded with — in the same transaction, with
`SubscriberService.createForTenant(tenantId, { legalName, … }, tx)` from
`@saasicat/nest/subscriber`. SaaSiCat creates no tenants, so it cannot do this for you, and every
way a contract arises refuses a tenant without one. The other party is yours: an application that
concludes contracts does not start until `config/saas.yaml` names its `issuer`
([your own side of every contract](wire-the-backend.md#your-own-side-of-every-contract)).

**Where tenant billing is on, your application hands over a tenant's full export** through a
`TenantDataExportPort` of its own, passed as `tenantBilling.subscriptionEnds.export`, or declares
there that it delivers the export itself (`{ deliveredBy: 'application' }`); the start is refused
with neither (`subscription-ends.requires-export`). Once a tenant's subscription has ended, its
administrator takes the file until the data is deleted — from `GET /billing/export`, or from your
own download, which reports each one that went out in full — and the platform records every
download (`SC-PRIV-020`). An application that already exports a tenant for its operator wraps that
collector; where it is keyed by something other than the tenant id, such as a slug, the port looks
the key up from the id first. An export too large to hold in memory, such as a ZIP of every
document, is the one your application delivers itself
([the tenant takes its export](wire-the-backend.md#a-subscription-that-ended)).

**Where tenant billing is on, your application also sends the notices the platform decides are
due** through a `SubscriptionNoticePort` of its own, passed as `tenantBilling.notices.port`; the
start is refused without it (`subscription-notices.requires-port`). Once a tenant's subscription has
ended its users no longer sign in, so the reminders before its data is deleted, at the lead times
`config/saas.yaml` names as `tenantBilling.endOfSubscription.reminderDaysBefore`, are how its
administrators learn the day (`SC-CANC-038`). An application that already mails its tenants'
administrators wraps that mailer: the port finds them, words the message, sends it and answers to
whom and how; the platform keeps the record
([notices to a tenant's administrators](wire-the-backend.md#notices-to-a-tenants-administrators)).

**Where tenant billing is on, your application erases a tenant on its deletion day** through
erasers of its own, one `TenantEraser` per store — its files, then the database whose rows find
them — passed as `tenantBilling.subscriptionEnds.deletion.erasers`, and reports what a tenant has
to keep for obligations of its own through a `TenantKeepReportPort` passed as `deletion.keep`; the
start is refused without either (`subscription-ends.requires-erasers`,
`subscription-ends.requires-keep-report`). The platform decides the day, deletes only in a database
marked as the installation's, holds the subscriber's contracts, invoices and payments against every
store and keeps the record of the deletion (`SC-PRIV-022`). An application that already deletes
tenants in a run of its own turns its steps into erasers and retires the run
([erase a tenant's stores](wire-the-backend.md#erase-a-tenants-stores)).

Expect the savings to come from **wiring**, not from your domain code.
Application-specific workflows, controllers and adapters stay in the consumer
because the platform cannot know their domain semantics or database shape.

---

## Step 0 — upgrade first, simplify second

Bump `@saasicat/*` to the target version and get green **before** touching any
wiring. Mixing an upgrade with a refactor makes every failure ambiguous.

Verify: `pnpm -r typecheck && pnpm -r build && <your unit tests>`.

---

## Step 1 — build the persistence bundle

One file, one responsibility. `prismaPersistence()` covers the canonical ports;
everything below it is a deliberate deviation that must carry its reason.

```ts
const base = prismaPersistence({
    client: PrismaService,
    schema: YOUR_PRISMA_SCHEMA_OPTIONS, // plan binding, delegates
    adminResources: false, // see step 5
});

export const PERSISTENCE: SaaSiCatPersistenceAdapter = {
    ...base,
    promo: {
        ...base.promo!,
        // The default expiry sweep has no `deletedAt: null` filter and would
        // stamp EXPIRED on soft-deleted codes.
        promoCodeRepository: fromPrisma((p) => new AppPromoCodeRepository(p)),
    },
};
```

**Watch for:** if your app currently registers the platform adapters as Nest
class providers with `@Inject(PRISMA_*_OPTIONS)` tokens, those options no longer
apply — the bundle constructs the repositories directly. Pass them through
`prismaPersistence()` options instead. Anything you cannot reach that way needs
the spread-override shown above.

---

## Step 2 — the import rule (and why it is now only a convention)

Nest matches modules and providers **by class reference**. Historically the CJS
build copied shared modules into every entry, so `MfaService` from
`@saasicat/nest` and from `@saasicat/nest/platform` were different classes, and
composing `SetupModule` with `SaaSiCatModule` failed at boot with
_"MfaService is not available in the SetupModule module"_.

Since the shared-bundle build (`CONTRIBUTING.md` → _One bundle, many entries_)
every entry hands out the same objects, so this no longer bites. **Still import
platform things from `@saasicat/nest/platform`** when you use `SaaSiCatModule` —
it keeps the composition readable and is guaranteed correct.

If you ever see `UnknownDependenciesException` naming a platform class, this is
the first thing to check.

---

## Step 3 — map every option before deleting anything

Go through your `app.module.ts` option by option. Most map directly. The ones
that surprised us:

| Your wiring                                                                     | Standard stack                                  | Note                                                                                                |
| ------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `PlanCatalogModule.forRoot({app, currency, vatRate, tenantBilling, marketing})` | `dbCatalog: { path: 'config/saas.yaml' }`       | the settings come from the file; plans from the read sink                                           |
| `EntitlementModule.forRoot({...repos, resolutionConfig})`                       | `entitlement: { resolutionConfig }`             | repos come from the bundle                                                                          |
| `PublicCatalogModule.forRoot(...)`                                              | `catalog: { publicCatalog: true }`              | on by default                                                                                       |
| `PromoCodesModule.forRoot({includePublicController: true})`                     | `promoCodes: { includePublicController: true }` | **default flips to `false`** — set it explicitly or you silently lose `POST /billing/promo/preview` |
| `CatalogModule.forRoot({strictModeCheckMode})`                                  | `catalog: { strictModeCheckMode }`              | **platform default is `blocking`** — pass yours verbatim                                            |

Two defaults are inverted relative to the fine-grained modules. Both fail
quietly. Diff your route list before and after.

---

## Step 4 — route collisions abort the boot

Fastify raises `FST_ERR_DUPLICATED_ROUTE` — there is no "first one wins". If you
keep an app-owned controller on a path the platform also mounts, turn the
platform one off:

- `includeManifestController: false` — you serve `/admin/manifest` yourself
- `promoCodes: { adminController: false }` — you serve `/admin/promo-codes` yourself
- `adminResources: { includeController: false }` — you serve `admin/tenants`, `admin/users`,
  `admin/audit` and `admin/subscriptions` yourself, and keep the operator's billing pages (below)
- `adminResources: false` — turns those billing pages off as well: the invoice register and
  documents, the cancellation, the contracts, the subscriber's record and account, the open items,
  the credits and the reconciliation are only mounted beside `adminResources`

Delete the app controller **and** flip the flag in the same commit, never in two.

---

## Step 5 — think twice about `adminResources: true`

`PrismaAdminResourcesAdapter` reads `tenant.isActive`, `tenant.deletedAt`,
`user.firstName/lastName`, `user.isActive` and a direct `tenant.users` relation,
and it looks for `tenant`/`user`/`subscription` delegates.

Those are **defaults, not requirements**. If your models are called something
else, map them:

```ts
persistence: prismaPersistence({
    client: PrismaService,
    adminResources: {
        delegates: { tenant: 'organization', user: 'account' },
        fields: {
            tenant: { isActive: 'enabled', slug: 'handle', users: 'members' },
            // Prisma names a relation field after what it points at, so an app
            // whose tenant model is `Organization` usually calls this one
            // `organization` — on its own User model, which is why the delegate
            // mapping above does not cover it.
            user: {
                email: 'mail',
                firstName: 'givenName',
                tenant: 'organization',
            },
        },
    },
}),
```

A mapped delegate that does not exist on your client fails at construction and
the error lists the delegates your client does have — so a typo shows up at
boot, not on the first request to the tenants page.

What the mapping does not change is the **shape**. A consumer with an m:n
tenant-user relation, or tenants that have no activity flag at all, keeps its own
controllers and turns the platform's off — or implements `AdminResourcesPort`
directly, which needs no new controllers or DTOs.

Keeping your own controllers does not cost you the operator's billing pages
(`SC-ADM-057`). Turn the option on without its controller, and give it the two
lookups those pages find a tenant through:

```ts
adminResources: {
    includeController: false,
    // An AdminTenantLookupPort: a full AdminResourcesPort answers it too.
    resources: {
        getTenantDetail: (slug) => tenants.detailBySlug(slug), // AdminTenantDetail | null
        findTenantsByIds: (ids) => tenants.summariesByIds(ids), // soft-deleted ones included
    },
},
```

None of `GET admin/tenants`, `GET admin/tenants/:slug`, the `suspend` and
`reactivate` routes, `GET admin/users`, `GET admin/audit` and
`GET admin/subscriptions` is mounted then, so yours start beside the platform's.
The routes are yours, but the platform's access state is not: a `suspended` hold is
what `TenantAccessService.enforce` refuses a tenant on (`SC-ADM-062`), and the reasons a
tenant is held back — a suspension, an overdue invoice, an ended subscription
(`SC-ADM-053`) — come with the tenant's detail. So let your own suspend, reactivate and
tenant detail routes delegate to `AdminResourcesService.suspendTenant`,
`reactivateTenant` and `getTenantDetail`, which need only the two lookups above; a
suspension written only to your own tenant row is not enforced by the platform, and your
detail page does not show the overdue invoices the billing pages create. The manifest
still announces those pages, and the pages of `@saasicat/ui-vue` read the same paths: where
you mount them, your routes answer them in the shapes `@saasicat/core` names. Without `resources` the
persistence bundle's port is used; with neither, the start is refused and says
which two methods to write.

Turning it on also costs pagination (`AdminTenantListFilter` has no page size,
hard cap 200) and MFA on the write routes. A suspension is kept by the platform
(`TenantAccessHold`) and writes nothing of the application's. The tenant's detail
answers `accessReasons` beside `access`: every reason the tenant is held back
for, the oldest first, with an unpaid invoice named by its number where invoices
are wired (`SC-ADM-053`), and an ended subscription with the day the tenant's data is deleted and
every download of its export (`SC-CANC-037`); `TenantDetailPage` lists them under "Access".
Where the tenant's deletion stands is not part of the detail: the platform serves it at a route of
its own, `GET admin/tenants/:slug/deletion`, mounted with the billing pages, and beside it
`GET admin/tenants/:slug/changes-not-made`, which changes of the tenant's plan are due and were not
made (`SC-ADM-076`), so a detail page of your own reads both from there
([What the operator sees](wire-the-backend.md#what-the-operator-sees)).

---

## Step 6 — global guards run before controller-local ones

If your app authenticates in a **controller-local** guard (`@UseGuards(JwtAuthGuard, …)`),
set `globalFeatureGuard: false`. Otherwise the platform binds `StaticFeatureGuard`
as a global `APP_GUARD`, it runs before your auth guard, sees no `request.user`
and 403s every `@RequireFeature` route.

> **Then bind a feature guard yourself — this step is not optional.**
> `globalFeatureGuard: false` removes the only feature-enforcing `APP_GUARD`.
> Without a replacement, `@RequireFeature` degrades to inert markup and every
> annotated route serves unlicensed traffic, silently and with no failing test.
>
> ```ts
> // the guard the option unbinds — from @saasicat/nest/platform
> @UseGuards(JwtAuthGuard, StaticFeatureGuard)
> ```
>
> Apps on the V3 entitlement stack bind `FeatureGuard` from
> `@saasicat/nest/billing` instead — a _different_ class, backed by
> `ENTITLEMENT_SERVICE_TOKEN` rather than the static plan catalog. Pick the one
> matching your entitlement path; binding neither is the failure mode above.
>
> Verify it: call one `@RequireFeature` route with a tenant whose plan lacks
> that feature and confirm you get a 403.

The quota interceptor stays global either way — interceptors run _after_ all
guards, so it does see the authenticated request.

**Under row-level security** the feature guards and the quota interceptor read
the tenant's plan through your `RlsBypassPort`, by the tenant id they are given
(`SC-SEC-022`): `StaticFeatureGuard` and the interceptor through
`SubscriptionPlanResolver`, `FeatureGuard` through `EntitlementService`. They
run before your interceptor opens the tenant's frame and read the same plan
there as inside it; there is nothing to wire. Two reads behind them are yours
and run in whatever frame the platform calls them in:

- **`QuotaProvider.count(tenantId)`**, which the quota interceptor calls. Count
  by the `tenantId` it passes, in a frame of your own for that tenant, or
  register the interceptor that opens the frame so that it runs before the
  platform's. Nest runs global interceptors in the order it finds them: a
  singleton `APP_INTERCEPTOR` in your root module's own `providers` runs first,
  then those of the imported modules in import order, then any added with
  `app.useGlobalInterceptors(...)` in `main.ts`, and request-scoped ones last.
  Only the first of these runs before the platform's, which sits in the
  `SaaSiCatModule` import; a module of yours imported before `SaaSiCatModule`
  works as well. The platform cannot tell which of your interceptors opens the
  frame, so it does not check the order for you.
- **An `adapters.planResolver` of your own**, which `StaticFeatureGuard` calls
  before any interceptor runs, and the quota interceptor again. Read by the
  `tenantId` it passes, in a frame of your own for that tenant or through your
  bypass.

---

## Step 7 — do not forget the second bootstrap

If a CLI boots its own Nest graph, import the **same** SaaSiCat configuration or
derive a CLI-specific configuration from the **same** persistence bundle and
identity constant as the HTTP app. Duplicated identity values can drift
silently; because the manifest hash covers them, HTTP and CLI output will no
longer match.

---

## Step 8 — the only verification that counts is a boot

Unit tests may not catch this class of bug. Dependency and routing failures can
survive a green typecheck and unit suite, then appear only when the process
actually starts:

1. A read-sink provider that no longer existed — the unit test happened to
   override exactly that token, so it was blind to it.
2. The duplicate-route abort from step 4.
3. A broken CLI bootstrap.

Boot the app against a real database, then check:

```bash
curl -s -o /dev/null -w '%{http_code}' localhost:PORT/api/v1/health          # 200
curl -s -o /dev/null -w '%{http_code}' localhost:PORT/api/v1/billing/plans   # 200
curl -s -X POST .../api/v1/billing/promo/preview                             # 400, not 404
<your-cli> manifest hash                                                     # boots, matches the app
```

A `404` where you expect a validation error means the route was never mounted.
That distinction is the whole point of the exercise.
