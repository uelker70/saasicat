<!-- naming-history: this guide names the pre-1.0 identifiers on purpose — they are what it tells
you to replace. project-key-history: `projectKey` is one of them. translation-catalogue: the German
names the menu had and has are quoted, and only what is quoted may be German. -->

# Migrating to 1.0

## Before every update

This holds for every version, whatever it changes:

1. **Update a test installation first**, and look at what your operators and your tenants use.
2. **Back up the database** before you update the installation your tenants work in.
3. **Restore that backup only until something has been billed again.** If the new version fails right
   away, restore the backup and start the version you had.
4. **After that, stay on the new version** and put the fault right there.

The reason for the last two: a backup loses everything that happened since it was made, such as
charges, invoices, payments and cancellations. Going back without the backup is no way out either,
because an older version does not read everything a newer one wrote. Where a section below says more
about going back, that holds as well.

## Run the codemod

1.0 is the one deliberate break in SaaSiCat's history: phase 4 cut the UI surface to one name
per thing, and phase 5 renamed what had two spellings. Everything below is mechanical, and one
command does almost all of it. Run it from your project, with `@saasicat/cli` installed there: the
codemod is then the one of the version you move to, and the CLI takes `@nestjs/common` and
`nest-commander` from your application. Run through `npx`, which installs neither, it stops before
it reads its arguments.

```bash
pnpm add @saasicat/cli@latest
pnpm exec saasicat codemod v1 --dir=.
```

It runs `v1-imports` (the surface cut), then `v1-rename` (the names), then `v1-project-key` (the
column that left the model), is idempotent, skips `node_modules/` and `dist/`, and **reports rather
than guesses** the cases it cannot decide — they are listed at the end. Run it with `--dry-run`
first if you want to see the count.

One step is **not** in there, because no codemod can do it: your database still has the column.
[The migration below](#projectkey-is-gone-from-the-database) is a SQL file you run once.

## What changed, and what it becomes

### The module class and its option types

| before                                   | after                        |
| ---------------------------------------- | ---------------------------- |
| `SaasPlatformModule`                     | `SaaSiCatModule`             |
| `SaasPlatformModuleOptions`              | `SaaSiCatModuleOptions`      |
| `SaasPlatformAdapters`                   | `SaaSiCatAdapters`           |
| `SaasPlatform<Feature>Options` (11 more) | `SaaSiCat<Feature>Options`   |
| `createSaasPlatformTestModule`           | `createSaaSiCatTestModule`   |
| `SaasicatPersistenceAdapter`             | `SaaSiCatPersistenceAdapter` |
| `SaasicatPersistence<Slice>` (6 types)   | `SaaSiCatPersistence<Slice>` |

`SaaSiCatModule` already existed as an alias; it is now the definition, and the old name is
gone. The codemod rewrites the stem wherever it appears in an identifier.

### The package that stopped being only types

`@saasicat/types` is `@saasicat/core`. It always carried the pure domain logic both sides run —
the error catalogues, `classifyPlanDiff`, the promo arithmetic — and the name promised less than
that; pricing and proration are planned to consolidate there. Every import moves as-is:

| before                                | after                                |
| ------------------------------------- | ------------------------------------ |
| `import { … } from '@saasicat/types'` | `import { … } from '@saasicat/core'` |

The codemod rewrites the specifier **and the dependency in every `package.json` it meets** —
under pnpm an import a manifest does not declare fails to resolve. The range becomes
`^<the CLI's own version>`: a 0.x range like `^0.27.0` names a line `@saasicat/core` was never
on. A `workspace:`, `file:` or `link:` range is reported instead, because it points at a location
only you know. **Then regenerate your lockfile** (`pnpm install`, `npm install` or `yarn install`,
whichever owns it): the codemod changes `package.json` and leaves the lockfile alone, and a CI that
installs with `--frozen-lockfile` refuses the checkout until the two agree. `@saasicat/types` stays
on npm at `0.27.0` for the 0.x line and gets no 1.0.

### Registry keys

Every `Symbol.for` key is `saasicat/<package>/<Name>` now. Four prefixes became one:

| before                            | after                   |
| --------------------------------- | ----------------------- |
| `saas-platform/<Name>`            | `saasicat/nest/<Name>`  |
| `saas-platform-nest/<Name>`       | `saasicat/nest/<Name>`  |
| `saas-platform-cli/<Name>`        | `saasicat/cli/<Name>`   |
| `@saasicat/ui-vue/<KEY>` (inject) | `saasicat/ui-vue/<KEY>` |

If you inject through the exported constants (`MFA_PORT_TOKEN`, `SUPER_ADMIN_HTTP_KEY`, …)
nothing changes for you. If you wrote a key string yourself — `Symbol.for('saas-platform/MfaPort')`
in your own provider — the codemod rewrites it; left alone, that injection would resolve to
nothing at boot. The keys will not be renamed again: see the `Symbol.for` section of
[CONTRIBUTING.md](../../CONTRIBUTING.md).

### One token that meant two things

`FEATURE_UI_REGISTRY_TOKEN` named the public-catalog registry in `@saasicat/nest/billing` and the
SuperAdmin catalog registry in `@saasicat/nest/catalog`. They are
`BILLING_FEATURE_UI_REGISTRY_TOKEN` and `CATALOG_FEATURE_UI_REGISTRY_TOKEN`. The codemod decides
by the entry you imported from; an import from anywhere else is **reported**, because the text
does not say which registry you meant.

### The UI surface (phase 4)

| before                                            | after                                            |
| ------------------------------------------------- | ------------------------------------------------ |
| `@saasicat/ui-vue/pages-standard/*`               | `@saasicat/ui-vue/pages/*.vue`                   |
| `@saasicat/ui-vue/components/<primitive>`         | `@saasicat/ui-vue/ui/<group>/<primitive>.vue`    |
| `@saasicat/ui-vue/components/plan/<tenant part>`  | `@saasicat/ui-vue-tenant/plan/<tenant part>.vue` |
| `@saasicat/ui-vue/components/<admin domain part>` | not published — copy what you need               |
| `@saasicat/ui-vue/pages/AdminLayout.vue`          | `@saasicat/ui-vue/layouts/AdminLayout.vue`       |
| `@saasicat/ui-vue/pages/SuperAdmin*.vue`          | `@saasicat/ui-vue/auth/SuperAdmin*.vue`          |
| `@saasicat/ui-vue/pages-tenant/*`                 | `@saasicat/ui-vue-tenant/*`                      |
| `@saasicat/ui-vue/sa-theme.css`                   | `@saasicat/ui-vue/theme.css`                     |
| `@saasicat/ui-vue/testing-e2e/*`                  | `@saasicat/ui-vue/testing/*`                     |

A domain or page-private component that `components/*` used to hand out has no new home on the
surface; `v1-imports` lists each one it meets. Pages no longer take callback props — they read
the resource registry — so the wiring an app wrote for them can be deleted; `resourceOverrides`
on `createSuperAdminApp()` is the seam for the one call you want diverted. The
`@saasicat/ui-vue` CHANGELOG for the 1.0 candidates carries the full account.

### The admin package brought its framework with it (phase 8)

`@saasicat/ui-vue` ships its components built, and carries `quasar` as its own dependency. Remove
`quasar`, `@quasar/vite-plugin` and `sass` from your admin app — you were installing them to compile
an application you only mount.

**Your imports do not change.** `@saasicat/ui-vue/pages/UsersPage.vue` still resolves: your
typechecker reads the source, your bundler loads the build.

What you do change:

1. **The Quasar plugin leaves your Vite config**, and with it `sassVariables`:

    ```ts
    // before
    plugins: [vue(), quasar({ sassVariables: './src/styles/theme.scss' })],
    // after
    plugins: [vue()],
    ```

2. **Four stylesheet imports** in your entry, replacing the two you had:

    ```ts
    import '@saasicat/ui-vue/quasar.css'; // was: 'quasar/src/css/index.sass'
    import '@saasicat/ui-vue/icons.css'; // was: '@quasar/extras/material-icons/…'
    import '@saasicat/ui-vue/theme.css'; // unchanged
    import '@saasicat/ui-vue/style.css'; // new — the components' own styles
    ```

    Without the last one the pages render unstyled. It exists because the components are compiled
    now: their `<style>` blocks used to be compiled by your build along with everything else.

3. **Your brand colour moves out of Sass.** `$primary` was resolved by your build, and the
   stylesheet is no longer compiled there:

    ```ts
    createSuperAdminApp({
        brand: { logoText: 'na', name: 'NotesApp', color: '#1e40af' },
    });
    ```

    One value moves both namespaces — it writes `--q-primary`, and `--sa-color-accent` reads it.

4. **Delete `src/styles/theme.scss`.** Nothing compiles it any more, and only `$primary` was ever
   yours. `$secondary` and `$accent` were read by nothing. The four status colours are the
   platform's own roles, and asking you to restate them is how they drifted — the scaffolded
   `$warning: #f59e0b` sat beside a `--sa-color-warning` that resolves to `#b45309`, so
   `color="warning"` painted 2.15:1 on white next to a role painting 4.8:1. The platform now points
   Quasar's `--q-positive`, `--q-negative`, `--q-warning` and `--q-info` at `--sa-color-*-solid`
   through `var()`. If you had changed one, change that role — not the one without the suffix:

    | Sass variable you had | Role to override now        |
    | --------------------- | --------------------------- |
    | `$positive`           | `--sa-color-positive-solid` |
    | `$negative`           | `--sa-color-negative-solid` |
    | `$warning`            | `--sa-color-warning-solid`  |
    | `$info`               | `--sa-color-info-solid`     |

    ```css
    :root {
        --sa-color-warning-solid: #b45309;
    }
    ```

    **Write it on `:root`, not on `body`.** The package sets
    `--q-warning: var(--sa-color-warning-solid, …)` inline on `<html>`, and a `var()` inside a
    custom-property declaration is substituted on the element that declaration sits on — so only
    `:root` is in reach. This is the one role you override on a single selector rather than on both
    of the theme's, and it works because the value is the same in either scheme.

    The suffix is the whole point, and it is the one thing to read twice. `--sa-color-warning` is a
    foreground: text and icons, measured against the page, so it goes lighter in the dark theme.
    Quasar uses its variable the other way round — as a background, with white text of its own on
    top — so `--sa-color-warning-solid` carries the same value in both themes. White on the dark
    foreground rung reads 1.67:1. Whatever you put here, keep white legible on it; the shipped
    values run 4.83:1 to 5.48:1.

5. **`resolve.dedupe` loses `quasar`** unless your own application uses Quasar too. If it does, keep
   it: two Quasar instances mean `Dark.set()` in one leaves the other light. It is your singleton
   now rather than this package's peer.

Quasar's stylesheet stays an import you write rather than one the bundle hides, and that is
deliberate: measured against a page that styles itself, it changes 76 computed properties on every
element — the body font, `h1` from 40px to 96px, `box-sizing` globally. You accept that today by
importing it; bundling it would mean you could no longer decline.

The file you import holds no rules of its own: it imports `quasar/dist/quasar.css`, and your
bundler resolves that from the Quasar `@saasicat/ui-vue` installed — the one its components run on,
so stylesheet and markup are always one release
([ADR 0014](../explanation/adr/0014-quasar-stylesheet-by-reference.md)). Vite and webpack's
`css-loader` follow such an import into `node_modules` as they are; a pipeline that does not leaves
the page without Quasar's rules.

### The tenant components dropped their UI framework (phase 7)

`@saasicat/ui-vue-tenant` no longer lists `quasar` as a peer dependency, and its components render
plain elements on the theme's CSS custom properties instead of Quasar's. If you installed Quasar
only to embed a plan section, you can remove it along with `@quasar/vite-plugin` and the Sass
setup that came with it — nothing else in the tenant package needs them.

What that costs you if you had styled around the old markup:

- **The class names changed.** Rules written against `.q-card`, `.q-card-section`, `.q-btn` or
  `.q-badge` inside the tenant surface no longer match. The package's own classes are prefixed
  `sp-`, and the values they read are the `--sa-*` role tokens — overriding a token moves every
  component at once, which is the seam meant for this.
- **`TenantPlanCardHeader` takes `statusTone`, not `statusColor`**, and the values are badge tones
  (`neutral` / `positive` / `negative` / `warning` / `info`) rather than Quasar colour names. Only
  an app that renders that component directly is affected; `TenantPlanSection` passes it itself.
- **The feature matrix no longer draws the registry's icon.** `FeatureUiMeta.icon` is a Quasar icon
  name, so drawing it needed Quasar's icon font. It is handed to a slot instead, and an app that
  wants those glyphs draws them:

    ```vue
    <TenantPlanSection show-feature-matrix>
        <template #feature-icon="{ feature }">
            <YourIcon :name="feature.icon" />
        </template>
    </TenantPlanSection>
    ```

- **Dark mode no longer goes through the `quasar` entry.** `bindSaThemeAttribute(createSaTheme())`
  from `@saasicat/ui-vue` writes the one attribute the role tokens key off.
  `bindSaThemeToDocument` from `@saasicat/ui-vue/quasar` still exists and still adds the second
  half, keeping Quasar's own `Dark` in step — which an app without Quasar has no need of.

The admin package is unchanged here: `@saasicat/ui-vue` still uses Quasar, and still asks for it.

### Defaults that moved

- `DEFAULT_SA_LOCALE` is `'en'`. An app that wants German says so:
  `createSuperAdminApp({ i18n: { locale: 'de' } })`.
- **`createSuperAdminApp({ http })` is required once you mount a standard page.** The pages read
  their data through the resource registry, and the registry is installed only when the app names
  its HTTP client — a bare `fetch` would send every request without your Authorization header and
  fail silently, so the bootstrap refuses to guess. Without `http` the first standard page throws
  `useResource("…"): no resource registry in scope` in its `setup()`; until 0.27 the same app
  worked, because the pages took their loaders as props.

### The subscription table gained two columns

`Subscription` needs `canceledEffectiveAt` and `minimumTermUntil`, both nullable. Add them before
deploying 1.0 — they are what the cancellation rules are read from, and an app whose schema lacks
them fails when someone cancels.

```prisma
model Subscription {
    // …
    canceledAt          DateTime?
    canceledEffectiveAt DateTime?   // new: when the cancellation lands
    minimumTermUntil    DateTime?   // new: the end of what was committed to
}
```

```sql
ALTER TABLE "subscriptions"
    ADD COLUMN "canceledEffectiveAt" TIMESTAMP(3),
    ADD COLUMN "minimumTermUntil"    TIMESTAMP(3);
```

A third column arrives with the billing anchor:

```prisma
model Subscription {
    // …
    billingAnchorDay Int?   // new: the day of the month this is billed on, 1–31
}
```

```sql
ALTER TABLE "subscriptions" ADD COLUMN "billingAnchorDay" INTEGER;
```

A fourth, `billingTimeZone`, records the zone the billing day is a day in. It arrives with its own
migration file, and what to do about it is in
[A billing window is counted in the installation's calendar](#a-billing-window-is-counted-in-the-installations-calendar).

`saasicat schema check --prisma-schema=path/to/schema.prisma` compares your schema against the
shipped fragments and names what is missing; run it before the deploy rather than after.

**No backfill is required.** On a row written before the split, `canceledAt` holds the effective
date and `canceledEffectiveAt` is null, and every reader in the platform applies
`canceledEffectiveAt ?? canceledAt` for exactly that reason — the renewal decision, the cancel
route, the usage projection and entitlement resolution alike. Backfilling is still tidier if you
want one column to mean one thing:

```sql
UPDATE "subscriptions"
   SET "canceledEffectiveAt" = "canceledAt"
 WHERE "canceledAt" IS NOT NULL
   AND "canceledEffectiveAt" IS NULL;
```

`minimumTermUntil` stays null on existing rows and should: null means "no commitment beyond the
period", which is what those subscriptions were sold under. Each renewal sets it from then on.

**If you implement the ports yourself, your build breaks here, on purpose.** Three records require
`canceledAt` and `canceledEffectiveAt` now — `SubscriptionRecord` (entitlement resolution ends a
subscription by reading them), `SubscriptionUsageRecord` (the tenant billing route refuses a plan
change on a subscription that has ended) and `DuePendingPlanChange` (materialisation declines a
change that came due after the end). Each stops compiling until it returns them:

```ts
return {
    // …
    canceledAt: row.canceledAt ?? null,
    canceledEffectiveAt: row.canceledEffectiveAt ?? null,
};
```

They are required rather than optional because the alternative is silent: a record without them
cannot distinguish a subscription that ends next January from one that ended last January, and the
quiet answer is that it keeps everything.

### A subscription is billed on a day, and February no longer takes it

Period boundaries used to read their day from the previous boundary, and the previous boundary had
already been clamped to fit a shorter month. A subscription starting on the 31st was billed on the
28th from its first February onwards — and on the 28th for the rest of its life. Three days lost
once, silently, with every later date measured from the wrong one: the renewal window, the notice
deadline, and the contract end a customer is told about.

`billingAnchorDay` holds the day, is written when a period window opens — as a clock shows it in the
zone the window is opened in, which `billingTimeZone` records beside it — and is never rewritten by
a renewal — reading its own previous result is precisely the drift it exists to stop. The anchor is
a **day number**, clamped down where the month is too short and not consumed by that clamp: an
anchor of 31 gives 28 February and then **31** March; an anchor of 30 gives **30** October, not the
31st. It is "the 30th", not "the end of the month".

**Nothing changes for a row without the column.** `computeNextPeriod` falls back to the day of the
period end, which is today's behaviour, so the migration is additive and an app that does not read
the column keeps exactly what it has. **A backfill is optional and cosmetic**, and only correct
where a subscription has never had its window reopened by a plan change:

```sql
UPDATE "subscriptions"
   SET "billingAnchorDay" = EXTRACT(DAY FROM "currentPeriodStart")
 WHERE "billingAnchorDay" IS NULL
   AND "currentPeriodStart" IS NOT NULL;
```

Leaving it null and letting the next plan change set it is the safer default. The backfill reads the
UTC day of the stored `TIMESTAMP(3)`, which is the calendar a row is counted in while its
`billingTimeZone` is empty; leave that column empty on these rows
([why](#a-billing-window-is-counted-in-the-installations-calendar)).

### A cancellation that has taken effect now ends the entitlements

Until 1.0 nothing on the entitlement path read a cancellation. A subscription whose cancellation
had landed — last month, last year — was granted exactly what it was granted while active: same
plan, same features, same quotas. `FeatureGuard` let it through, and no repository filtered it out.

From 1.0 a landed cancellation grants **nothing**: no features, no quotas. A cancellation that is
merely _declared_ still changes nothing at all, which is the same rule as before — a subscription
cancelled in month three of a year runs, is billed and keeps everything until the term ends.

Two consequences to plan for.

**Some tenants lose access on the day you deploy.** Every subscription whose cancellation has
already landed is affected, and there may be more of them than anyone remembers, because until now
the state had no effect. List them before deploying:

```sql
SELECT "tenantId", "plan", "status",
       COALESCE("canceledEffectiveAt", "canceledAt") AS ended
  FROM subscriptions
 WHERE COALESCE("canceledEffectiveAt", "canceledAt") <= NOW()
 ORDER BY ended;
```

If that list holds a tenant who should still have access, the cancellation is the thing to correct —
not this rule.

**You may keep a floor instead of nothing.** `canceledEntitlementPlan` names a plan a subscription
falls back to once its cancellation lands: a read-only tier a former customer can export from, or a
free plan. It is resolved through the catalog like any other plan and needs an active version;
bundle bookings and custom limits are not added to it, because those belonged to the subscription
that ended.

```ts
EntitlementModule.forRoot({
    resolutionConfig: { canceledEntitlementPlan: 'FREE' },
    // …
});
```

**If you implement the ports yourself**, `SubscriptionRecord` now requires `canceledAt` and
`canceledEffectiveAt`. They are required rather than optional on purpose: an adapter that omits
them cannot tell a subscription that ends next January from one that ended last January, and the
silent answer is the wrong one. `@saasicat/adapter-prisma` and `@saasicat/adapter-drizzle` both
supply them.

### A cancelled add-on ends on its effective date under a contract too

The platform writes a tenant's contract again when an add-on is booked, cancelled or reinstated, and
not when a date arrives. The contract written on cancelling recorded the add-on in its entitlements,
so the add-on's features and quotas stayed granted after its effective date until something wrote
the contract once more. Now that contract keeps the add-on's line — it is billed until its date —
leaves it out of its entitlements and names it there as `leftOutBundleVersionIds`; the booking
grants the add-on until the date, and from the date nothing of it is granted. A remembered answer is
not served past that date either.

- **Contracts written before this release** still carry such an add-on in their entitlements. Write
  each running contract once after deploying, through the `ContractFreezePort` your
  `TenantBillingModule` configures with `contractFreeze`, with the arguments the platform passes
  itself: `freezeOnPlanChange(tenantId, sub.plan, sub.billingCycle, new Date(), endsAt)`, where
  `endsAt` is `sub.canceledEffectiveAt ?? sub.canceledAt ?? null`. A contract with no cancelled
  add-on comes out the same as before. Until then, an add-on cancelled under such a contract is
  counted once, as before, and kept after its date.
- **A job of your own that writes the contract again** once a cancelled add-on's date has passed
  is no longer needed.
- **An installation without `contractFreeze`** writes no contract when an add-on is cancelled, so a
  contract concluded with the add-on keeps granting it; `SC-BUN-034` names that limit.
- **A stand-in for `EntitlementService`** of your own, passed where the freeze injects it, provides
  `computeContractLimits(tenantId, now, catalog, asLeftOn?)`. It answers `limits` and
  `leftOutBundleVersionIds`, and the freeze asks it for the entitlements to record instead of
  `computeLimits`. With `asLeftOn`, `{ version, startsAgain }`, it answers for the subscription on
  that plan version, which a change is about to bind.
- **A contract your application writes itself** — at sign-up, say — needs no change. A snapshot that
  names nothing as left out covers every add-on its contract lists, as before.

### A bundle now runs in step with the plan that pays for it

A booked bundle used to have no period of its own. It was billed alongside the plan by
convention, which held for as long as every bundle was billed in the plan's rhythm — and stopped
holding the moment one was not. Three columns on `subscription_bundles` give it a period it can
state:

```prisma
model SubscriptionBundle {
    // …
    billingCycle       String?     // new: the rhythm this booking is billed in
    currentPeriodStart DateTime?   // new: the window it is billed for
    currentPeriodEnd   DateTime?
}
```

```sql
ALTER TABLE "subscription_bundles"
    ADD COLUMN "billingCycle"       TEXT,
    ADD COLUMN "currentPeriodStart" TIMESTAMP(3),
    ADD COLUMN "currentPeriodEnd"   TIMESTAMP(3);
```

The rule those columns carry is one sentence: **a bundle's periods end on the day the plan's do.**
The first one is short — from the booking to the next occurrence of the plan's billing day — and is
charged pro rata for exactly that stretch. Every period after it ends on the plan's next day: a whole
cycle, in step with the plan for as long as both live, and once a short one where a plan change moved
that day (`SC-BUN-097`). The last one lands on the day the plan ends.

That is arithmetic at the start rather than a repair at the end, and the difference matters: a
bundle whose period outlives its plan has to be trimmed, and a trimmed period is one somebody was
committed to more of than they received. Aligning at booking means the case never arises.

Two consequences follow from the rule rather than from the code:

- **A bundle may run in a shorter rhythm than its plan, never a longer one.** A monthly bundle
  beside a yearly plan lands on the plan's day every month, and on the plan's own boundary in the
  month the plan ends. A yearly bundle beside a monthly plan has no boundary to meet — the plan
  ends twelve times before the bundle's first period does, and each of those is a moment the plan
  could stop and leave the bundle committed with nothing to grant. Booking one is refused with
  `BUNDLE_CYCLE_EXCEEDS_PLAN`, and the preview reports it as a blocker rather than quoting a price.
- **Ending with the plan is not a cancellation.** No notice is given and none is needed, and the
  period the bundle is in when it happens is not refunded. The tenant preview states both before
  the booking is confirmed: the first period's end, the plan's end where there is one, and the
  no-refund rule in words.

**A backfill is required if you have bookings**, and unlike the anchor above it is not cosmetic.
A row with all three columns null is read as "billed with the plan", which is what every existing
booking was — so nothing breaks on the next request. What the null costs is the next renewal: the
booking has no window of its own to advance. Adopting the plan's window is the identity migration,
and from there the arithmetic keeps them aligned:

List what it will touch before running it:

```sql
SELECT sb."id", sb."subscriptionId", s."plan", s."billingCycle", s."currentPeriodEnd"
  FROM "subscription_bundles" AS sb
  JOIN "subscriptions" AS s ON s."id" = sb."subscriptionId"
 WHERE sb."billingCycle" IS NULL
   AND sb."canceledEffectiveAt" IS NULL;
```

```sql
UPDATE "subscription_bundles" AS sb
   SET "billingCycle"       = s."billingCycle",
       "currentPeriodStart" = s."currentPeriodStart",
       "currentPeriodEnd"   = s."currentPeriodEnd"
  FROM "subscriptions" AS s
 WHERE s."id" = sb."subscriptionId"
   AND sb."billingCycle" IS NULL
   AND sb."canceledEffectiveAt" IS NULL;
```

Bookings that have already ended are left alone deliberately: they are history, and rewriting a
period a tenant was billed for changes what the record says happened.

**Your renewal job gains one call.** The platform decides, your cron reads and writes — the same
division of labour `computeNextPeriod` already has for the plan. `computeNextBundlePeriod` answers
with the window a booking should hold now, or `null` when there is nothing to do.

```ts
import { computeNextBundlePeriod } from '@saasicat/nest';

const next = computeNextBundlePeriod(
    booking, // currentPeriodEnd, billingCycle, canceledAt, canceledEffectiveAt
    {
        billingCycle: sub.billingCycle,
        billingAnchorDay: sub.billingAnchorDay,
        billingTimeZone: sub.billingTimeZone,
        currentPeriodStart: sub.currentPeriodStart,
        currentPeriodEnd: sub.currentPeriodEnd,
        endsAt: sub.canceledEffectiveAt ?? sub.canceledAt,
        canceledAt: sub.canceledAt,
        pendingEffectiveAt: sub.pendingEffectiveAt,
        pendingBillingCycle: sub.pendingBillingCycle,
    },
    now,
);
if (next) await bookings.update(booking.id, next);
```

It answers two questions your job cannot tell apart from the outside, because both look like a
booking whose window is not current. The ordinary one is rolling the next period, to the plan's next
day. The other is opening the **first** one: a bundle booked while its plan had no period — during a
trial, or before sales finished — was stored without a window, because there was nothing to align
to. Once the plan has a paid period the booking joins it. Skip that and a monthly bundle booked on
a yearly trial keeps granting its features and never acquires a window to bill them in.

Pass the plan's own window on every call. A booking without a window waits forever where it is
missing, and a yearly booking beside a plan opened anew in another month runs past the plan's year:
only the end of the plan's window says in which month that year ends. `endsAt` is the plan's end —
`canceledEffectiveAt ?? canceledAt`, the same reading every other platform reader applies — and
without it a booking outlives the plan that pays for it, the one state the alignment exists to
prevent. A job that never calls this at all leaves every booking on the period it was made in;
nothing breaks visibly, and the second period is never billed.

The window it returns already accounts for both dates that can end a booking — the plan's end and
the booking's own declared cancellation, whichever comes first — and it is the one period that holds
`now`, so a job that has not run for three months catches up in a single write. The months in
between are on no row: the subscriber's account charges each of them from where it left off. Offer
it ended bookings too: where the end came while your job did not run, it answers once with the last
period up to that end. `canceledAt`, `pendingEffectiveAt` and `pendingBillingCycle` of the plan are
what it decides that from; without them such a booking stays where it is.

**`addBundle` and `previewAddBundle` take an options object.** The second parameter was
`minimumTermMonths?: number`; it is now `{ minimumTermMonths?, billingCycle? }`, because a third
positional optional is how a signature stops being readable. `billingCycle` is the rhythm to bill
the bundle in — omitted means the plan's, and it may never be longer than the plan's:

```ts
// before
await billing.addBundle(bundleVersionId, 12);
// after
await billing.addBundle(bundleVersionId, { minimumTermMonths: 12 });
// and the case that was unreachable until now
await billing.addBundle(bundleVersionId, { billingCycle: 'MONTHLY' });
```

`useTenantSubscriptionBundles().add()` takes the same field. Until it did, no shipped client could
ask for a rhythm, so a bundle priced monthly only read as unpriced to every tenant on a yearly
plan — the headline case the alignment exists for could not be completed with the composables this
package ships. `TenantBundleStore`'s `buy` event carries an optional cycle for the same reason, and
`TenantPlanSection` sends the same one to the preview and to the confirmation, so the two cannot
describe different contracts.

**A plan change can no longer strand an add-on.** A bundle may run in a shorter rhythm than its
plan, never a longer one, and that rule used to be checked only where a bundle is booked. A yearly
add-on bought beside a yearly plan survived a move to a monthly one. Moving to a shorter cycle is
now blocked with `BUNDLE_CYCLE_EXCEEDS_PLAN` while such a booking is active, naming the date it
runs to; cancelling the add-on first lets the change through. It is refused rather than converted
or ended, because ending it early owes the customer the difference and converting it invents a
price nobody agreed to. The check is skipped entirely for a consumer that has not registered the
bundle module.

**A bundle version can no longer be published without a price.** Neither a base price nor any plan
override resolving one is refused with `BUNDLE_VERSION_NO_PRICE`. A priceless published bundle was
bookable and handed over its features for nothing, and no reader downstream could tell that from a
deliberate free add-on. If your catalog holds one, publishing it again is what surfaces it:

```sql
SELECT bv."id", b."bundleKey"
  FROM "bundle_versions" AS bv
  JOIN "bundles" AS b ON b."id" = bv."bundleId"
 WHERE bv."publishedAt" IS NOT NULL
   AND bv."monthlyNet" IS NULL
   AND bv."yearlyNet" IS NULL;
```

Rows it returns still need checking against their pricing overrides — an override that resolves a
price is enough, and the gate accepts it.

**If you implement the ports yourself**, `SubscriptionBundleRecord` gained the three fields and
`CreateSubscriptionBundleData` accepts them. They are optional, and an adapter that omits them
leaves every booking on the pre-1.0 reading.

### The settings that cost money live in `config/saas.yaml`

Two module options are **gone**, and they are gone rather than deprecated:
`cancellationNoticeDays` and `selfServiceBlockedPlans` are now required sections of
`config/saas.yaml`. Passing either one to `TenantBillingModule.forRoot()` refuses the boot with a
sentence saying where it went.

```ts
// before
TenantBillingModule.forRoot({
    cancellationNoticeDays: 30,
    selfServiceBlockedPlans: { asTarget: ['ENTERPRISE'] },
});
// after — nothing here
TenantBillingModule.forRoot({/* … the rest of your wiring … */});
```

```yaml
# config/saas.yaml — after
tenantBilling:
    cancellationNoticeDays:
        monthly: 30
        yearly: 30
    selfServiceBlockedPlans:
        asTarget: [ENTERPRISE]
        asSource: []
```

**Every existing `config/saas.yaml` stops loading until you add the block**, and the loader names
the field it is missing — `tenantBilling.cancellationNoticeDays`, not a schema path. That break is
the point. A fallback would be a second place the value can come from, and an operator reading the
file has to be reading the value that is running, with no "unless somebody passed it in code"
attached.

**Both members of each are required**, and there is no default. A silent `0` is a commercial
decision too, just an invisible one; the same is true of a missing `asTarget`, which would quietly
say that self-service reaches every plan. Write `0` and `[]` where that is what you mean — spelled
out, they are a decision rather than an omission.

Two things follow for the wiring:

- On the **static path** (`planCatalog: loadPlanCatalogFromFile(…)`) there is nothing to do beyond
  editing the file.
- On the **database path** the settings are not in the database and never will be. `dbCatalog`
  names the file and the platform reads them from it — see
  [`dbCatalog` names the file](#dbcatalog-names-the-file).

`saasicat codemod v1` names every place a moved option is still passed, with its file and line. It
does **not** remove them: the value is a term somebody agreed, and deleting it from the code
without writing it into the file would leave the application running on whatever the file happens
to say — the very failure this move exists to prevent. The boot refusal makes sure the report
cannot be acted on halfway.

`saasicat init` writes the block with defaults and prints what it wrote, with the values and the
path, so a new integrator learns where their settings live on the first run rather than from a
boot failure six weeks later.

### A notice period belongs to a rhythm, not to a platform

`cancellationNoticeDays` was also one number for every subscription. It is now one per rhythm,
`monthly` and `yearly`, both required.

One number could not be right for both. A fortnight of notice on a yearly contract is unusual;
three months on a monthly one is void against a consumer under §309 Nr. 9 BGB. **No ceiling is
enforced** — the platform does not know whether an installation serves consumers or businesses, so
the number is yours to choose and this paragraph is what says what it costs.

The rhythm that decides is the **subscription's**, not the plan's: a customer on a yearly
subscription is owed the yearly notice even where the same plan is also sold monthly. Neither
inherits the other, which is why both are required: a file naming only `yearly` is refused rather
than read as `monthly: 0`.

**A notice longer than the period is now served rather than approximated.** It used to be neither
reachable nor honoured: the deadline it computed had always passed, so every declaration was
classified as late, and the remedy was exactly one period — which for 60 days of notice on a
monthly cycle gave the customer between 31 and 60 days depending on the day they happened to
declare. A cancellation now lands on the first period end that actually serves the notice, so a
misconfiguration costs a longer wait instead of a promise the software cannot keep.

**An add-on has no notice period at all.** Cancelling one takes effect at the end of the booking's
own period, or at its minimum term where that runs longer, or at the plan's end where that comes
first — whenever it is declared, including on the last day. That was already the behaviour and is
now the decision: an add-on hangs off the plan that pays for it, its commitment is the minimum
term, and a second waiting period on top is one nobody could explain to a customer. A test refuses
any reference to the notice machinery from the bundle path, so the rule cannot drift back in.

### A contract line records the currency and the tax it was booked with

`ContractLineItem` gains three required columns: `currency`, `taxRate` and `taxAmount`. An
installation configures one currency and one rate at a time, so a line never chooses them — but a
row has to keep meaning what it meant after either is changed, and changing a currency once
contracts exist is a migration rather than an edit precisely because it must not relabel history.

`taxRate` is stored even though net and gross both are, because the ratio between them is not the
rate: it cannot be reproduced for a gross that was rounded, it cannot express an exempt or a
reverse-charge line, and it does not survive a rate change. `taxAmount` is the gap between the
line's own net and gross, so the row cannot disagree with itself and no reader has to round a
second time.

```prisma
model ContractLineItem {
    // …
    currency  String                        // new: ISO 4217, as booked
    taxRate   Decimal @db.Decimal(5, 2)     // new: per cent, as applied
    taxAmount Decimal @db.Decimal(10, 2)    // new: priceGross − priceNet
}
```

**Run the migration once, against your database**, and before `db push` — the columns are NOT NULL,
which `db push` cannot add to a table that already holds rows:

```bash
psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-line-items-record-their-money.postgres.sql
```

It adds the columns, fills them from each line's own contract — `priceSnapshot` already records the
currency and the VAT rate that were agreed, written in the same moment as the lines — and only then
makes them required. It will not invent a currency or a rate: a contract whose snapshot does not
state one, or states a rate that is not a number from 0 to 100, or a rate between 0 and 1 — the
shape of a fraction — **stops the migration and is named**, with nothing half-applied. Running it
again does nothing, and on a database whose schema already has the columns it does nothing at all.

**List what it would refuse, before you run it.** An empty result means it will go through. Run it
against the database as it stands, before the columns exist:

```sql
WITH snapshot AS (
    SELECT c."id", c."tenantId", c."priceSnapshot" AS s,
           jsonb_typeof(c."priceSnapshot" -> 'currency') = 'string'
               AND c."priceSnapshot" ->> 'currency' <> '' AS has_currency,
           CASE WHEN jsonb_typeof(c."priceSnapshot" -> 'vatRate') = 'number'
               THEN (c."priceSnapshot" ->> 'vatRate')::numeric END AS rate
      FROM "subscription_contracts" c
     WHERE EXISTS (SELECT 1 FROM "contract_line_items" li WHERE li."contractId" = c."id")
)
SELECT id, "tenantId", s -> 'currency' AS currency, s -> 'vatRate' AS rate
  FROM snapshot
 WHERE has_currency IS NOT TRUE
    OR rate IS NULL
    OR rate < 0
    OR rate > 100
    OR (rate > 0 AND rate < 1)
 ORDER BY id;
```

Every tax rate in SaaSiCat is a percentage: `19` means 19 %. The migration records the rate a
snapshot states as it stands and converts nothing, so a contract whose `rate` is between 0 and 1 —
a fraction such as `0.19` — is reported and refused. If your application stored rates as fractions,
convert those snapshots to percentages before you run the migration. A line the migration fills
that already carries a `taxRate` of its own, which this query does not read, is held to the same
rule. The query answers for contracts that have line items, which are the ones the
migration fills; to find every snapshot that still states a fraction, run it without its
`WHERE EXISTS` line.

Repair those snapshots to say what was actually agreed — they are the record the lines are filled
from, so a wrong value here becomes a wrong value on every line of that contract.

**Every tax rate is a percentage, and nothing reads it another way.** `config/saas.yaml`,
`priceBreakdown.vatRate` on a checkout offer, `SubscriptionContractPriceSnapshot.vatRate` and
`ContractLineItemRecord.taxRate` all state 19 for 19 %.

- **A `vatRate` between 0 and 1 in `config/saas.yaml`** does not load; it is the shape of a
  fraction.
- **`SubscriptionContractService`** refuses a contract whose `priceSnapshot.vatRate` or any line's
  `taxRate` is not a percentage, with `SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_PERCENT`, whichever way it
  is created. An offer the server priced always passes; create a new offer for one that does not.
- **`vatPercentFromOfferRate` is gone** from `@saasicat/nest/subscription-contract`. Code that
  called it reads the rate as it stands.

**`SubscriptionContractService.create` now refuses a line that disagrees with its contract** —
`SUBSCRIPTION_CONTRACT_LINE_ITEM_TAX_MISMATCH` where `taxAmount` is not exactly
`priceGross - priceNet`, and `SUBSCRIPTION_CONTRACT_LINE_ITEM_CURRENCY_MISMATCH` where the line's
currency is not the one the contract was priced in. Both platform paths satisfy them, so these only
reach you if you build line items yourself and hand them to `create` — a contract is append-only,
and an invoice stating one currency in its total and another on every line is a record nobody can
correct afterwards.

**If you implement the ports yourself, your build breaks here, on purpose.**
`ContractLineItemRecord`
and `InvoiceLineItemSnapshot` require the three fields, so a repository adapter stops compiling
until it reads and writes them. `NewContractLineItemData` requires them too — but the one port a
consumer supplies lines through, `ContractFreezeSourcePort.loadBookedBundles`, deliberately does
**not**: its `lineItems` are `PricedContractLineItem`, which is the same shape without the three.
A source prices what it sells; the platform records the installation's currency and rate. If your
adapter annotates its result as `NewContractLineItemData[]`, drop the annotation or change it:

```ts
import type { ContractFreezeBundleSnapshot } from '@saasicat/nest';

async loadBookedBundles(…): Promise<ContractFreezeBundleSnapshot> {
    const lineItems = booked.map((booking) => ({ …, priceNet, priceGross }));
    return { lineItems, bundleVersionIds };
}
```

### The platform records the configuration it applied

Two tables arrive, both additive: `applied_settings` holds the one row that says which settings the
installation applied at its last start — the resolved values, a fingerprint over them, when they
took effect and from which file — and `settings_changes` holds one row per start that found the
fingerprint moved. `GET /admin/settings` shows both. No setting is ever read out of them: the
record is a mirror of `config/saas.yaml`, never a source of settings. From 1.0 it is read for
one thing that is not a setting — which legal entity the installation last ran as — and there it
decides only whether the start continues (see the issuer section below).

```prisma
model AppliedSettings {
    id          String   @id @default("installation")
    fingerprint String
    settings    Json
    source      String
    appliedAt   DateTime

    @@map("applied_settings")
}
```

**Run `sql/1.0-the-applied-settings-are-recorded.postgres.sql`** once, before `db push` where you
use one — the same way as the other files in this directory:

```bash
psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-the-applied-settings-are-recorded.postgres.sql
```

It creates both tables and the index only where they are missing, and adds the `CHECK` that holds
`applied_settings` to one row. Safe to run again; on a database created from the reference schema it
does nothing at all. Nothing to list beforehand: it changes no rows.

**Run `sql/1.0-a-settings-change-carries-its-order.postgres.sql`** as well, the same way:

```bash
psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-settings-change-carries-its-order.postgres.sql
```

It adds `seq` to `settings_changes`: the order the changes were recorded in, numbered by the
database at each write, which is what the list is read by. Rows already there are numbered in the
order they were listed until now, so nothing changes place; where the column exists the file does
nothing. On the Prisma path the `SettingsChange` model carries
`seq Int @unique @default(autoincrement())`.

**A page appears:** `SettingsPage` at `/admin/settings`, under _Operations_ in the menu, mounted
by `standardAdminChildren()` like the others. It shows what is running, since when and from
where, and what changed at the last start, with the one action of marking a change as seen; it
edits nothing. The sidebar entry stays whoever serves the route: an app that passes
`includeSettingsController: false` answers `GET /admin/settings` itself and keeps the page.

**A route appears:** `GET /admin/settings`, behind `controller.guards` and `SuperAdminGuard` like
the manifest and discovery, answers the resolved settings and the absolute path of
`config/saas.yaml`. An app that already serves that path, or does not want the platform to, passes
`includeSettingsController: false` — the record is kept and compared at boot either way, only the
endpoint is left out.

On the Prisma path, `saasicat schema check` reports the two models until you copy them from
`prisma-fragments/12-applied-settings.prisma` into your `schema.prisma`. An installation whose
persistence adapter provides no `core.appliedSettings` port still starts — the platform says once,
at
boot, that it is not recording — so a custom adapter is not broken by this, only silent until it
implements `AppliedSettingsPort`.

### `dbCatalog` names the file

On the database path, `dbCatalog` **takes the path of `config/saas.yaml`** and nothing else. It
used to take the settings as values — `app`, `currency`, `vatRate`, `tenantBilling`, `marketing`
and `notifications` — and every application forwarded them from the file it had loaded anyway:

```ts
// before
dbCatalog: {
    app: SAAS_CONFIG.app,
    currency: SAAS_CONFIG.currency,
    vatRate: SAAS_CONFIG.vatRate,
    tenantBilling: SAAS_CONFIG.tenantBilling,
    marketing: SAAS_CONFIG.marketing,
},
// after
dbCatalog: { path: 'config/saas.yaml' },
```

The platform reads the file itself. The settings come from it, the plans and the features come
from the read sink, and a `plans:` block still in the file is not read on this path;
`PlanCatalogImporterModule` can bring it into the database. `${NAME}` references resolve from
`process.env` unless `dbCatalog` passes an `env` of its own, exactly as `loadPlanCatalogFromFile`
does.

Why: forwarding by hand held "the file defines, nothing else does" by agreement rather than by
construction. Nothing stopped an application typing a notice period straight into the block, and
the record of the applied settings had no file to name on this path, only a sentence saying the
values came in as code. Now there is nothing in the option to type a setting into, and the record
names the file on both paths.

**A `dbCatalog` that still carries the values refuses the boot** —
`catalog.db-catalog-names-the-file`,
naming what the option takes now — rather than being read: the values it carries are the ones the
operator believes are running. So does one that names the path and still carries a value beside
it, and that refusal names the value: an upgrade that stopped halfway must not run on the file
while looking as if it ran on the value. `saasicat codemod v1` names every such block with its
file and line — the values it carries, or the ones left beside the path — and does not rewrite
it: which file the values were forwarded from is a variable in another module more often than a
literal, and a guess would be wrong quietly. An application that loads the file for its own use
keeps doing so; the platform reads it once more, which costs a parse at start and nothing after.

### Every operator route requires the platform administrator

`SaaSiCatModule.forRoot` runs `SuperAdminGuard` after `controller.guards` on every operator route
it mounts: the administration, the catalogue, discovery, the admin manifest, the settings endpoint,
promo codes and statistics. `controller.guards` establishes who is calling, so it holds
`[JwtAuthGuard]` or its equivalent and not a role check — the tenant manifest falls back to the same
list, and a role check there would lock tenants out of their own manifest.

- **`SuperAdminGuard` listed in `controller.guards`** keeps working; the check runs twice. Drop it
  from there.
- **`controller: { guards: [] }`** no longer leaves these routes without a check. A test that calls
  one needs a signed-in platform administrator on the request.
- **Low-level modules wired by hand** — `CatalogModule`, `DiscoveryModule`, `AdminManifestModule`,
  `SettingsModule`, `PlanCatalogImporterModule` — take their whole guard chain from you as before.
  Make sure it ends in `SuperAdminGuard`.

### Lasting operator actions require the second factor

Publishing a plan or bundle version, ending a plan version, purging a plan, importing a catalogue,
and suspending or reactivating a tenant require a one-time code in the `X-Mfa-Code` header. The
check sits on those handlers rather than in a guard list, so neither `controller.guards`, an
`adminResources.guards` override nor the chain of a module wired by hand can leave it out.

- **Every platform administrator who takes these actions** needs a second factor set up, as the
  setup wizard or the `admin mfa-setup` command from [Extend your CLI](extend-your-cli.md) enrolls
  one. Without it the request is refused with `MFA_NOT_SET_UP`.
- **The shipped plans and bundles pages** ask for the code before each action, and the tenant pages
  already did. A tenant-action handler you register for `tenants.suspend` or `tenants.reactivate`
  has to pass the `mfaCode` it receives on: `suspendTenant(slug, reason, mfaCode)`,
  `reactivateTenant(slug, mfaCode)`, and the same last argument on the `tenants` resource.
- **Your own calls** to `usePlans().hardDelete`, `usePlanVersions().publish`,
  `usePlanVersions().terminateVersion`, `useBundleVersions().publish` or the matching resource
  operations ask for the code first and pass it as the new last argument. `mfaHeader(code)` builds
  the header, and sends nothing for an empty code.
- **`MfaGuard` checks the second factor of the user every other route names for the request**:
  `request.user.sub`, then `request.user.id`, or your `userIdResolver` — see
  [One request names one user, on every route](#one-request-names-one-user-on-every-route).
- **Low-level modules wired by hand** that carry one of these routes — `CatalogModule`,
  `AdminResourcesModule`, `PlanCatalogImporterModule` — need `MfaService` resolvable, which
  `AdminModule` provides; without it the application does not start.

### A checkout offer is priced from the catalogue

`POST /public/checkout-offer`, `PATCH /public/checkout-offer/:id`, `CheckoutOfferService.create` and
`CheckoutOfferService.update` take a selection and nothing else: `planKey`, `billingCycle`,
`bundleVersionIds`, `promoCode`, `locale` and `validUntil`, typed as `CheckoutOfferSelection` and
`CheckoutOfferSelectionUpdate`. The server computes the plan price from the plan version on sale,
each add-on's price for that plan, the promotion the public catalogue picks, the promo code
discount, and the currency and VAT rate from `config/saas.yaml`.

- **A pricing page that posts amounts** drops `priceBreakdown`, `lineItems`,
  `promotionSnapshots`, `promoCodeSnapshot`, `planVersionId`, `promotionId` and `bundles`, and reads
  the amounts back from the offer the route returns. With the usual `ValidationPipe`
  (`whitelist: true`) the old fields are stripped, so nothing breaks at the route; the amounts the
  page computed are simply not used.
- **Code that calls the service with line items**, such as a registration step that builds its own
  plan line, passes the selection instead. The TypeScript types refuse the old input.
- **A promo code** is part of the selection. Rewriting an offer's breakdown after redeeming a code
  is no longer possible and no longer needed: the offer already carries the discount the promo
  module accepts.
- **`priceBreakdown.vatRate`** is a percentage (`19`), as every tax rate is. Code that multiplied by
  `1 + vatRate` computes `1 + vatRate / 100`, and a contract created from an offer takes the rate
  as it stands.
- **Consuming an offer** computes its amounts again from the plan and bundle versions it froze and
  refuses one whose stored amounts differ, or that names no plan version, with
  `CHECKOUT_OFFER_PRICE_NOT_CURRENT`. An offer created before the upgrade can hit this; create it
  again from the same selection. Its promo code is checked with the promo module as it stands at
  consumption, because a code is redeemed when the contract is concluded: a code that expired or ran
  out of redemptions since the offer was priced refuses the offer with
  `CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED`. Conclude the offer rather than consuming it, so a
  refusal leaves nothing half-created (next section).
- **New refusals:** `CHECKOUT_OFFER_PLAN_NOT_OFFERED`, `CHECKOUT_OFFER_BUNDLE_NOT_OFFERED` (with a
  `reason`) and `CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED`.
- **Wiring `CheckoutOfferModule` by hand** needs `planRepository`, and `promotionRepository` for
  promotions; the plan catalogue module has to be registered for the currency and VAT rate, and the
  promo module has to be visible for a promo code. `SaaSiCatModule.forRoot` does all of that itself.

### A checkout offer is concluded with its contract in one step

An application completing a sign-up consumed the offer, started its own subscription and created
the contract, one after the other. A contract refused in the last step, for a tax rate that is not a
percentage or a plan not sold in the rhythm, left a consumed offer and a started subscription with
nothing agreed, and a second attempt skipped the consume and failed the same way.
`CheckoutOfferService.conclude(offerId, options, within)` does all three on one transaction:

```ts
const { contract } = await checkoutOffers.conclude(
    offerId,
    { tenantId, effectiveFrom },
    async (tx, { offer }) => {
        const subscription = await subscriptions.start(tenantId, offer, tx);
        if (offer.promoCode) {
            await promoCodes.redeemInTransaction(
                { code: offer.promoCode, subscriptionId: subscription.id, tenantId, email },
                tx,
            );
        }
    },
);
```

- **What can refuse is asked first**: everything `consume` checks, and the checks the contract is
  held to. Then the offer is consumed, the contract written and `within` run; an error in any of
  them undoes the rest, and the offer stays open for another attempt.
- **Redeem the promo code in `within`**, on `tx`. Before the transaction the code is checked only as
  pricing checks it, and nothing checks it again afterwards, so a redemption that takes the last
  slot no longer refuses the offer it was redeemed for, and one that is refused, for a customer who
  is not new or a code already exhausted, undoes the conclusion.
- **An offer concluded already** answers with its contract when it was concluded for the same
  tenant, and `within` does not run again; for another tenant it is refused with
  `CHECKOUT_OFFER_ALREADY_CONSUMED`. An offer changed after its checks, by another tab on the same
  link, is refused with the new `CHECKOUT_OFFER_CHANGED` and nothing is written: load it and
  conclude again.
- **`SaaSiCatModule.forRoot` wires it** where the persistence bundle has a subscription contract
  repository and a transaction runner. By hand, pass `conclusion: { subscriptionContractRepository,
transactionRunner }` to `CheckoutOfferModule.forRoot`. Without it, `conclude` refuses to run.
- **Your `CheckoutOfferRepository`** writes `consume` on `tx` when one is passed, and only while the
  offer is `open`, refusing it otherwise — one condition on the write, not a read before it. Wire
  it into your persistence contract harness as `checkoutOfferRepository`, which holds both; a
  harness without it declares `gaps: ['checkoutOffers']`.
- **A `SubscriptionContractRepository` of your own** takes `tx` on `create` and implements
  `findByOriginalOfferId`. Both shipped adapters do.

### The configurator's yearly price is the plan version's

The sign-up configurator showed a yearly price of the monthly price times
`ConfiguratorCatalog.cycleDiscount`, while the offer and the contract charge the yearly price the
plan version carries. Where the two differed, say 9.99 a month and 99.00 a year, the configurator
showed 99.90 and a promo code preview worked on that figure. `computeBreakdown` now takes each
model's `yearlyNet`, and the saving it reports is twelve monthly prices minus that, never below
zero.

- **`ConfiguratorCatalog.cycleDiscount` and `ConfiguratorMarketingProvider.getCycleDiscount()` are
  gone.** Delete `getCycleDiscount` from your marketing provider; an object literal typed as the
  provider no longer compiles with it.
- **A registration page that computed a yearly price or a saving from `cycleDiscount`** displays
  the breakdown the server returns, or reads `model.yearlyNet`.
- **A promo discount is taken off in net.** `RegistrationPromoPreview.discountAmount` is the gross
  discount against `subtotalGross`, which is what `PromoCodesService.preview` reckons and what an
  adapter wrapping it returns; `computeBreakdown` converts it at `vatRate` before taking it off,
  as the offer does, and `ConfiguratorPriceBreakdown.discountAmount` is that net figure. An adapter
  that returned a net amount returns the gross one.

### An immediate upgrade keeps the paid period, or starts a longer one today

An immediate upgrade opened a new period on the day of the change, which moved the day the customer
is billed on, while the preview charged the difference over the period that was running. Now the
two agree:

- **In the same rhythm** the new plan runs inside the period already paid. `changePlanImmediate`
  receives no window, so the subscription keeps its `currentPeriodStart`, `currentPeriodEnd` and
  billing day, and the preview's `proration.prorataDeltaNet` is the difference for what is left.
- **Into a longer rhythm** — monthly to yearly — the new period starts today and the billing day
  becomes today, as before — today in the installation's zone, which the row records beside it
  ([A billing window is counted in the installation's calendar](#a-billing-window-is-counted-in-the-installations-calendar)).
  What changes is the price the preview names: the new period in full, less the unused rest of the
  running one at the price paid for it, floored at zero.
  `proration.basis` says which of the two applies, and `proration.remainderNet` is the rest.
- **A subscription with no period yet** still gets its first one on an immediate upgrade, and the
  preview now says so: `basis` is `newPeriod`, with no rest to take off.
- **The price already paid** is the plan line of the contract in force, where contracts are frozen
  (`contractFreeze`), for the difference and for the rest alike. A customer bought at 19 a month is
  credited at 19 after the catalogue has moved to 29. Without contracts the preview prices the
  running plan from the catalogue, as before.

A page of your own that shows `proration` reads `basis`: on `newPeriod`, `targetPriceNet` is the
new period's price and `remainderNet` what it is reduced by. The shipped plan change wizard does
this, with three new catalogue keys — `wizardNewPeriodLine`, `wizardRemainderLine` and
`wizardConfirmDueNow` — which a map of your own passed as `i18n` provides.

### A plan is sold only in a rhythm it carries a price for

A plan without a yearly price is a monthly plan, and one without any price is sold on request. The
tenant's pages showed such a plan at ten monthly prices a year, the plan change accepted it, and
the contract recorded its plan line at 0.00.

- **`PLAN_NOT_SOLD_IN_CYCLE`** is a new plan-change blocker, with `planName`, `planKey` and
  `billingCycle`. The plan change and the onboarding choice refuse such a plan through it, and
  `SubscriptionContractFreezeService.freezeOnPlanChange` refuses it before the contract in force is
  closed. A plan that is not marketed is sold under a special contract and is not affected.
- **A subscription already in such a rhythm is not moved.** Only a catalogue in `config/saas.yaml`
  can hold a marketed plan without a price for a rhythm, because a stored plan version carries
  both, so an installation on the database catalogue has none. With a YAML catalogue, take its
  marketed plans without `yearlyNet`, and those without any price, and find their tenants before
  upgrading:

    ```sql
    SELECT "tenantId", "plan", "billingCycle" FROM "subscriptions"
    WHERE ("plan" IN ('BASIC') AND "billingCycle" = 'YEARLY')  -- plans without yearlyNet
       OR "plan" IN ('CUSTOM');                                -- plans without any price
    ```

    Give each plan the price for the rhythm its tenants are on, or move them to a rhythm it is
    priced for. Until then every contract freeze for them — an add-on booked or cancelled — is
    refused, and its callers only log the refusal, so the contract stops following their bookings.

- **`DEFAULT_YEARLY_FACTOR` and the `yearlyFactor` option of `useSubscriptionDraft` are gone.**
  `DraftPricing.planPriced` says whether the selected plan carries a price for the cycle; a bundle
  without one is neither charged nor sent while that cycle is chosen.
- **`PlanGrid`, `PublicBundleGrid` and `OnboardingConfigurator` take `notSoldInCycle`** in their
  `i18n`; `TenantPlanSectionI18n` gains `wizardNotSoldInCycle`, which the
  shipped German and English maps carry. A card without a price for the cycle says so and cannot be
  chosen.
- **The configurator's promo discount is the server's.** `PromoPreviewValidResponse.price` carries
  `discountNet`, the preview's gross discount on the plan price converted at the installation's VAT
  rate, and `useSubscriptionDraft` takes it off the plan — not off the bundles beside it. Changing
  the plan or the cycle sets the promo state back to `idle`; `OnboardingConfigurator` asks the
  preview again by itself, and a page built on the composable does the same.
- **`PlanCatalogImporterService` skips a plan without `yearlyNet`** with a warning, as it skips one
  without `monthlyNet`, instead of storing ten monthly prices as its yearly price. A stored plan
  version carries both prices; give the plan a yearly price in `saas.yaml`, or publish its version
  in the administration.

### A port the harness leaves out fails the persistence contract

`persistenceAdapterContract` from `@saasicat/persistence-testing` used to report a scenario group
as skipped when the harness did not provide its port or seed writer, so a suite could pass with a
whole group unchecked. That group now fails and names the part. Groups that the adapter's
`capabilities` rule out, such as the lock scenarios with `pessimisticLocking: false`, still skip.

- **A harness that wires every port its adapter ships** changes nothing. What a port ships can
  follow its options: `@saasicat/adapter-prisma` adds `applyOnboardingSelection` only with
  `tenantSubscription.atomicOnboardingSelection`, off by default. Without it `atomicOnboarding` is
  a gap, and with it it is not, so derive `gaps` from the same option instead of writing a constant:
  `gaps: atomicOnboardingSelection ? [] : ['atomicOnboarding']`.
- **A gap name that is not a part of the contract** fails the suite as unknown.
- **A harness that leaves a part out on purpose** lists it in the new `gaps` option:
  `gaps: ['appliedSettings']`. Its scenarios report as skipped, as before. `ContractGap` lists the
  names.
- **A gap listed there that the harness does provide** fails the suite, so the list cannot outlive
  the port it excused.
- **`checkoutOffers` is a gap for both shipped adapters**, which ship no `CheckoutOfferRepository`.
  An application that implements one wires it as `checkoutOfferRepository`; the contract then
  checks that an offer is consumed once and that a consume on a rolled-back transaction leaves it
  open.

### `projectKey` is gone from the database

One installation serves one application. A plan key, a bundle key, a feature key and a quota key
are unique for the whole installation, and nothing carries a project above them.

The column never had a second value to hold. Nothing in the platform could configure a second
project — `config/saas.yaml` names one, `compose/base.ts` resolves it once at boot, and there is no
per-request switch — while `subscriptions.tenantId` is unique installation-wide, so a customer of
two applications in one database could not exist. What the column did do was contradict the schema
beside it: `plan_versions.planId` holds the plan **key** and no project, so two plans sharing a key
shared one version lineage, and `plan_versions_draft_per_plan` then stopped the second one from
opening a draft at all.

**Ten tables lose it:** `plans`, `bundles`, `capability_catalog_entries`,
`feature_catalog_entries`, `quota_catalog_entries`, `marketing_projections`, `marketing_settings`,
`promotions`, `checkout_offers`, `subscription_contracts`. Every `(projectKey, <key>)` unique index
becomes `(<key>)`, and the composite lookup indexes lose their first column.

**Run the migration once, against your database:**

```bash
psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-remove-project-key.postgres.sql
```

**If your dev setup uses `prisma db push`**, run the file before it, not instead of it. `db push`
refuses a change that would drop a column holding data — `Use the --accept-data-loss flag` — and it
is right to: it cannot know whether those rows still matter. Do not add the flag; it would arm every
future schema change to discard data without being asked. Run the migration, which checks the rows
first, and `db push` then has nothing destructive left to do.
`examples/notesapp/prepare-database.sh` does exactly that, in that order.

It opens a transaction and starts with a guard: if those tables between them hold rows under more
than one project key, it **stops and names which table held which** rather than merging rows nobody
meant to merge — two `STANDARD` plans would collide on the new unique index, and which of them
survives is not a decision a migration should take. Delete the rows that do not belong to this
installation, then run it again. It is a one-way door — the values are dropped, not archived — but
running it twice is safe: a table whose column has already gone is skipped, so a second run does
nothing rather than failing.

It is also safe on a **partial** schema. The Prisma fragments are adopted à la carte, and each
table's changes are made only where that table exists — an app that never took `bundles` migrates
the tables it does have instead of rolling the whole thing back.

One thing the migration adds rather than removes: a `CHECK` that keeps `marketing_settings` to a
single row. It used to be a convention resting on a default, and a default does not apply to a
caller that supplies the value.

**In your code**, `v1-project-key` removes what it can decide:

| before                                                          | after                                     |
| --------------------------------------------------------------- | ----------------------------------------- |
| `projectKey: myapp` in `config/saas.yaml`                       | gone — `app.name` is now required instead |
| `dbCatalog: { projectKey, currency, vatRate }`                  | `dbCatalog: { path: 'config/saas.yaml' }` |
| `{ apiBase: '…', projectKey: 'myapp' }` (`SuperAdminEndpoints`) | `{ apiBase: '…' }`                        |
| `?projectKey=…` on a `/catalog/` URL                            | gone — those endpoints no longer read it  |
| `plans.create({ projectKey, planKey, … })`                      | `plans.create({ planKey, … })`            |
| `usePlans({ adminEndpoint, projectKey, http })`                 | `usePlans({ adminEndpoint, http })`       |

**It rewrites two of those and prints the rest.** The two it rewrites need no grammar to decide: a
`?projectKey=` on a `/catalog/` URL — the prefix every endpoint that read it sat under — and the key
in `config/saas.yaml`, a file whose schema this platform owns.

**Your `schema.prisma` it prints too, and does not touch.** If you copied the platform's models
into it — the documented path — it declares `projectKey` fields and `@@unique([projectKey, …])`
indexes of its own. Those have to go, or the generated client queries columns the database no longer
has and the next `db push` tries to put them back. Which fields your models still need is yours to
say, so the codemod names the lines and leaves the edit to you.

**Every object member it prints, by file and line.** Not because the shapes are unclear, but because
telling one apart from a declaration of your own is not something a text scan can do: in TypeScript
`{ projectKey: 'app', apiBase: string }` is a valid _type_ and `{ projectKey: 'app', apiBase: '/a'
}`
is a valid _value_, and they are the same tokens. A codemod that guessed would occasionally delete a
member of your own interface, and you would find out later. So it errs towards leaving work for you
rather than removing yours.

The list it prints is the work: the table above says what each shape becomes, and one editor pass
per shape does it — `projectKey: 'myapp',` appears identically in most places it appears at all.
`old_projectKey` and `projectKeys` are not reported; they are not this identifier.

**Three more things move with it.** `app.name` is now **required** in `config/saas.yaml`: it is the
one place the application names itself, and it is what the manifest and the login page display.
`PublicMarketingCatalogResponse` no longer carries `projectKey`. And four error messages lost the
phrase — `PLAN_ALREADY_EXISTS` now reads `Plan 'STANDARD' already exists`, and its `params` no
longer carry the key. Nothing in the admin UI, the tenant UI, the CLI or the example app read that
parameter, so a message you render from the catalogue is unaffected.

**`saasicat init` renamed its flag** to match: `--project-key` is `--app-key`, and so is
`pnpm create saasicat-admin`'s. It is now what it always did — the slug of the application, used
for the npm package name, the storage prefix and the generated identifiers — and it is no longer
written into `config/saas.yaml`.

### A plan key no plan has reads as nothing

`@saasicat/persistence-testing` checks two reads of `PlanRepository` it did not check before. A key
no plan row has answers `listVersions`, `findCurrentDraft`, `findLatestLivePlanVersion`,
`findActivePlanVersion` and `PlanVersionRepository.findActive` with an empty list or `null`,
not an error: a plan can go between listing the catalogue and reading its versions. A retired plan
keeps its versions readable, because the guard that decides whether a plan may be deleted counts
them.

- **`@saasicat/adapter-prisma` and `@saasicat/adapter-drizzle`** behave that way; nothing to do.
- **An adapter of your own** that throws for an unknown key, or filters retired plans out of those
  reads, fails the new scenario until it answers the same way.

### A contract names the subscriber it is concluded with

A contract hung on the tenant and said nothing about whom it was concluded with, and the fragment
suggested a cascade from the tenant, so deleting a tenant deleted the record of what it had agreed
to. A tenant now holds the application's data, and the **subscriber** is the party to the contract:
a customer number and the master data a contract names ([ADR
0012](../explanation/adr/0012-the-subscriber-owns-the-commercial-record.md)).
A contract belongs to its subscriber and copies both parties on the day it is concluded, and no
contract is written, no plan changed and no add-on booked for a tenant without one.

```prisma
model Subscriber { /* new — 13-subscriber.prisma, with SubscriberTenant and SubscriberCorrection */ }

model SubscriptionContract {
    // …
    subscriberId       String                    // new: the party the contract is with
    subscriberSnapshot Json                      // new: that party, as it stood
    issuerSnapshot     Json?                     // new: the issuer, as config/saas.yaml named it
    partiesMigrated    Boolean @default(false)   // new: the copies were made by the migration
    subscriber Subscriber @relation(fields: [subscriberId], references: [id], onDelete: Restrict)
    // tenant Tenant @relation(…, onDelete: Cascade)   <- remove this line and Tenant's back-relation
}
```

**Remove the relation from `SubscriptionContract` to your `Tenant` model**, and the list of
contracts on `Tenant`. `tenantId` stays as a trace of the tenant the contract was concluded for. A
cascade there deletes the tax record with the tenant, and a restriction keeps the tenant from ever
being deleted. `saasicat schema check` fails while it cascades.

**Run the migration once, against your database**, and before `db push`:

```bash
psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-contract-names-its-subscriber.postgres.sql
```

It creates the three subscriber tables and the new contract columns, gives every tenant that has a
subscription or a contract a subscriber of its own, numbered from 10001 in the order the tenants
came in and marked `migrated`, attaches each contract to it with a copy marked `partiesMigrated`,
and makes the link required. It copies no issuer: it cannot read `config/saas.yaml`. Once the link
is required, a later run by a role that owns the tables does nothing, under row-level security too,
and on a database whose schema already has the tables it does nothing at all. That includes a tenant
created since without a subscriber: your application gives it one, and a tenant created while the
migration was already in place but your application's upgrade was not gets its subscriber from the
statement under "When the migration cannot name a tenant".

Where `subscription_contracts`, `subscriptions` or your tenant table is under row-level security,
run the migration as a role that bypasses it; a role that would see only some of their rows is
stopped before a subscriber is created, with the table named. The three new tables carry no
policy: `subscribers` has no `tenantId`, so a tenant policy for it goes through
`subscriber_tenants`.

The legal name comes from your own tenant table, which the migration finds through the foreign key
you declared on `subscriptions."tenantId"` — or on `subscription_contracts."tenantId"` — and its
`name` column. To number the migrated subscribers with the prefix your installation will use, set
it for the session:

```bash
psql "$DATABASE_URL" -c "SET saasicat.customer_number_prefix = 'K-'" \
     -f node_modules/@saasicat/spec/sql/1.0-a-contract-names-its-subscriber.postgres.sql
```

**List what it will create, before you run it.** Replace `tenants` and `name` with your tenant
table and the column it takes the legal name from:

```sql
SELECT t."tenantId", a."name" AS "legalName"
  FROM (SELECT "tenantId" FROM "subscriptions"
        UNION
        SELECT "tenantId" FROM "subscription_contracts") t
  LEFT JOIN "tenants" a ON a."id" = t."tenantId"
 ORDER BY t."tenantId";
```

A row without a `legalName` is one the migration refuses: it will not name a subscriber after an
identifier.

**When the migration cannot name a tenant.** Without such a foreign key, without a `name` column,
or for a tenant whose row is gone or whose name is empty, the migration stops and names the
tenants. The tables are in place by then. Create those subscribers with this statement, adapted to
where your application keeps the legal name — and for a tenant whose row is gone, with the name from
your own records — then run the migration again:

```sql
CREATE TEMP TABLE saasicat_subscriber_source AS
SELECT t."id" AS tenant_id, btrim(t."name") AS legal_name, gen_random_uuid()::text AS subscriber_id
  FROM "tenants" t
 WHERE (EXISTS (SELECT 1 FROM "subscriptions" s WHERE s."tenantId" = t."id")
        OR EXISTS (SELECT 1 FROM "subscription_contracts" c WHERE c."tenantId" = t."id"))
   AND NOT EXISTS (SELECT 1 FROM "subscriber_tenants" l
                    WHERE l."tenantId" = t."id" AND l."unlinkedAt" IS NULL);

INSERT INTO "subscribers" ("id", "customerNumberPrefix", "legalName", "migrated", "updatedAt")
SELECT subscriber_id, '', legal_name, true, CURRENT_TIMESTAMP
  FROM saasicat_subscriber_source ORDER BY tenant_id;

INSERT INTO "subscriber_tenants" ("id", "subscriberId", "tenantId")
SELECT gen_random_uuid()::text, subscriber_id, tenant_id FROM saasicat_subscriber_source;
```

Put your prefix in place of `''`.

**Create the subscriber wherever your application creates a tenant**, on the same transaction.
SaaSiCat creates no tenants, so it cannot do it for you:

```ts
import { SubscriberService } from '@saasicat/nest/subscriber';

await prisma.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({ data: { name: dto.companyName /* … */ } });
    await subscribers.createForTenant(
        tenant.id,
        { legalName: dto.companyName, vatId: dto.vatId, country: dto.country },
        tx,
    );
});
```

Only the legal name is required; the address, the country (ISO 3166-1 alpha-2), the VAT id, the tax
number and the invoice email are recorded where given. The customer number is assigned then, behind
the prefix `config/saas.yaml` names, and never changes. `SubscriptionContractModule` provides
`SubscriberService`; `SubscriberModule` does on its own.

- **A sign-up** creates the subscriber in `ActivationOrchestrator.activate`, before any contract,
  and returns it: `FinalActivationResult` gains `subscriberId`. Concluding an offer, pass
  `subscriber: subscriberFromRegistration(pending)` to `CheckoutOfferService.conclude`, which
  creates it on the transaction it concludes the offer on; otherwise call `createForTenant` on your
  transaction. See [self-registration](self-registration.md).
- **Refused without a subscriber, with `SUBSCRIBER_REQUIRED`**: `SubscriptionContractService.create`
  and `replaceActiveContract`, `CheckoutOfferService.conclude`, the contract freeze, and — where the
  contract freeze is wired — a plan change and booking or reactivating an add-on, before anything
  is written. Cancelling stays open. `conclude` refuses a `subscriber` for a tenant that has one
  with
  `SUBSCRIBER_ALREADY_EXISTS`.
- **Wiring.** `prismaPersistence` and `drizzlePersistence` supply
  `entitlement.subscriberRepository`, and `SaaSiCatModule.forRoot` wires it wherever contracts are
  written. By hand, `SubscriptionContractModule.forRoot`, the `conclusion` of
  `CheckoutOfferModule.forRoot` and `tenantBilling.contractFreeze` each take `subscriberRepository`
  beside `subscriptionContractRepository`, and refuse to start without it. `SubscriberService` reads
  the prefix and the issuer from `PLAN_CATALOG_SETTINGS_TOKEN`, so a `SubscriptionContractModule`
  wired by hand needs a `PlanCatalogModule` in scope, which `SaaSiCatModule.forRoot` provides
  globally.
- **`ContractFreezePort`** gains `assertPartyFor(tenantId, intended)`, which the plan-change and
  add-on routes call before they write; `intended` is the contract the change ends in. An
  implementation of your own bound to `CONTRACT_FREEZE_PORT_TOKEN` adds it: refuse a tenant without
  a subscriber, as `SubscriptionContractService.assertPartyFor` does.
- **`SubscriptionContractRecord`** gains `subscriberId`, `subscriber` and `issuer` — the parties as
  copied at conclusion, the issuer `null` where none was named — and `partiesMigrated`. A
  `SubscriptionContractRepository` of your own writes `data.parties` on `create`.
- **`config/saas.yaml`** takes an optional `issuer` — `legalName`, and optionally `addressLine1`,
  `addressLine2`, `postalCode`, `city`, `country`, `vatId`, `taxNumber` — which every contract
  copies
  from then on, and `subscribers.customerNumberPrefix`.
- **Your persistence contract harness** wires `subscriberRepository` and the seed writer
  `createSubscriber({ legalName })`, which the contract scenarios need for the party a contract
  names; a harness without the port declares `gaps: ['subscribers']`, and one without the seed
  writer `gaps: ['subscriptionContracts']`.
- **A copy the migration made says so**, with `partiesMigrated`: either party may have changed
  since the contract was concluded, so such a copy is never shown as what was agreed.

### A payment method is taken through a gateway

A payment method is entered in the payment gateway's own form now, and SaaSiCat keeps the gateway's
reference to it for the subscriber. Self-registration activates once the gateway confirmed the
payment method, and the confirmation is claimed and activated on one transaction. How to wire it is
[payment methods through a gateway](wire-the-backend.md#payment-methods-through-a-gateway); what
changes for an application that already runs:

**Run the migration once, against your database**, after
`1.0-a-contract-names-its-subscriber.postgres.sql` and before `db push`:

```bash
psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-payment-method-is-a-gateway-reference.postgres.sql
```

It creates `subscriber_payment_methods` and `subscriber_payment_method_setups`, makes a gateway
event unique per account in
`"PaymentEventLog"` — an event recorded before carries its `provider` as its account — and adds the
billing details, `checkoutGatewayAccount` and `gatewayCustomerRef` to `"PendingRegistration"`. Each
part is skipped where its table is missing, and a second run does nothing. A sign-up whose checkout
started before the migration has no account beside its session and repeats step 4.

Two things that catch people here. The backfill writes `gatewayAccount = provider`, which is right
for the first run — every row came from the one account — and wrong for any down-migration you write
afterwards, where it turns an account name back into a provider name. And **`constraints.postgres.sql`
grows between releases**: it gained
`subscriber_payment_methods_active_per_subscriber` and `payment_event_log_confirmation_per_session`
here. The migration above creates the first itself and the second only where `"PaymentEventLog"`
already exists, so an installation without self-registration never gets it. Run
`constraints.postgres.sql` after every jump, not once at set-up; it is written to be re-run.

**`persistenceAdapterContract` gains two gaps**, `subscriberPaymentMethods` and `paymentEventLog`. An
adapter that provides neither declares both and skips their scenarios; one that provides them
declares nothing and runs all of them. The harness names the gap in its failure message, so the
eighteen red scenarios tell you which line to add.

**Take the new fragment, and drop the old model once nothing writes to it.**
`SubscriptionPaymentMethod` and the enum `SubscriptionPaymentType` are gone from
`01-subscription.prisma`, with `Subscription.paymentMethod`; `SubscriberPaymentMethod` and
`SubscriberPaymentMethodSetup` and `PaymentEventLog` are in `14-payments.prisma`, and `Subscriber`
gains `paymentMethods` and `paymentMethodSetups`. The
migration leaves the old table and its rows alone, because they are your application's. Once your
application no longer writes there:

```sql
DROP TABLE IF EXISTS "subscription_payment_methods";
DROP TYPE IF EXISTS "SubscriptionPaymentType";
```

Nothing here copies those rows into `subscriber_payment_methods`: they hold what a form typed, not a
reference a gateway can charge, so each subscriber gives its payment method again.

**Wiring.**

- **`config/saas.yaml`** takes a `payments` block: the gateway accounts by name, and which one takes
  new payment methods with the `methods` it offers, and the `returnUrlOrigins` a success or cancel
  URL has to be at. `SaaSiCatModule.forRoot` takes
  `payments: { gateways }`, one adapter per account, and `prismaPersistence` and
  `drizzlePersistence` supply the new `persistence.payments` slice. By hand,
  `PaymentsModule.forRoot`
  from `@saasicat/nest/payments` takes the same pieces.
- **Create the application with `rawBody: true`**, and let a global authentication guard return
  early for `isSaaSiCatPublicRoute(reflector, context)`: the gateway's callbacks arrive at
  `POST /webhooks/payment/<account>` without a session and are verified against the exact bytes they
  arrived as.
- **Remove your own payment webhook route.** `PaymentWebhookDto` and
  `PendingRegistrationService.handlePaymentEvent` are gone, with `HandlePaymentEventInput`,
  `HandlePaymentEventResult` and `HandlePaymentEventReason`.
- **`RegistrationModule.forRoot`** no longer takes `paymentProvider` or `paymentEventLog`, and does
  not start without the payments module beside it. `PaymentProvider`, `CheckoutSession` and
  `PaymentEventStatus` are gone from `@saasicat/core`; a gateway adapter implements `PaymentGateway`
  instead, and `DevPaymentGateway` stands in for a dev stub of your own.
- **`ActivationOrchestrator.activate(pending)`** becomes `activate(pending, { tx })`. Write every
  row
  on `tx` and open no transaction of your own; pass `tx` to `CheckoutOfferService.conclude`, which
  now takes it, and to `SubscriberService.createForTenant`.
- **`PendingRegistrationRepository`**: `findByCheckoutSession(sessionId)` becomes
  `findByCheckoutSession(gatewayAccount, sessionId)`, `delete(id, tx)` deletes on the transaction it
  is handed — the activation deletes the sign-up there — and `findOpenCheckoutAccounts(now)` is new.
  Use the transaction: an implementation that ignores it still compiles, and then the sign-up
  survives a rollback it should not have survived. It also means the deletion is now part of the
  activation, so anything in your schema that can make it fail — a foreign key to
  `PendingRegistration`, a trigger — fails the whole activation, and every gateway retry repeats it.
  `PendingRegistration` gains `addressLine1`, `addressLine2`, `postalCode`, `city`, `country`,
  `vatId`, `taxNumber`, `checkoutGatewayAccount` and `gatewayCustomerRef`.
- **`startCheckout`** takes `billingDetails`: `addressLine1`, `postalCode`, `city` and `country` are
  required, and a missing one is refused with `SUBSCRIBER_DETAIL_INVALID`.
  `StartRegistrationCheckoutDto` validates them, and its URLs now require `http` or `https`.
  `subscriberFromRegistration(pending)` copies them onto the subscriber.
- **`PaymentEventLog`** is `claim(claim, tx)` instead of `tryClaim(eventId, payload)`, and the
  adapters implement it; a duplicate answers `false` without raising. So is a confirmation of a
  session the account has confirmed already, whatever its event identifier — the migration adds the
  partial unique index that holds it. `releaseSession(gatewayAccount, eventId, tx)` is the second
  method: it takes the session off a claim whose event changed nothing, so the event that does
  belong to that session is handled rather than answered as a duplicate. `RegistrationAuditEventType`
  loses `PAYMENT_DUPLICATE_IGNORED`: a duplicate callback is handled before any registration code
  sees it, and is logged rather than audited.
- **The tenant's plan page** shows the payment method in use to whoever holds the billing
  permission, and `GET`/`POST /billing/payment-method` require it: the tenant's administrator,
  unless `tenantBilling.billingPermissionGuards` names others (it was `payments.billingPermissionGuards`
  until the invoices joined the billing area; see "A tenant reads its invoices").

**One refusal that needs nothing from you to arrive.** A start refuses when a payment method in use
is held at a gateway account `config/saas.yaml#payments.accounts` no longer names — and until 1.0
that check read `subscriber_payment_methods` without the RLS bypass, so on an installation with a
policy on that table it read nothing and passed. It reads through the bypass now. If you have such a
policy and a stored reference to a retired account, the first restart after this upgrade refuses:
list that account again with its gateway bound, until its subscribers have a payment method at
another one. Nothing in your file or your database has to change for this to be the restart that
finds it.

### A subscriber's account records its charges

New and optional: a journal of what each subscriber owes, one charge per contract line and period,
net, written once. It needs frozen contracts. To adopt it:

1. Add `SubscriberLedgerEntry` from `prisma-fragments/15-subscriber-ledger.prisma` to your schema,
   with the back-relations it names on `Subscriber`, `SubscriptionContract` and `ContractLineItem`.
   Leave them out and `saasicat schema check` lists the model as not adopted; with
   `prismaPersistence()` or `drizzlePersistence()`, pass `notAdopted: ['SubscriberLedgerEntry']`
   and the bundle builds no journal.
2. Run the migration once, before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-subscriber-account-records-its-charges.postgres.sql
    ```

    It creates `subscriber_ledger_entries` and does nothing on a second run, or on a database
    without contracts and subscribers.

3. Configure `tenantBilling.chargeJournal` with the ledger repository beside `contractFreeze` —
   `persistence.entitlement.subscriberLedgerRepository` from either shipped adapter. Without
   `contractFreeze` the module refuses to start and says why.
4. Call `SubscriberChargeService.recordDueCharges(tenantId)` where your application activates a
   subscription, and from its renewal job both before it rolls the windows forward and after — and
   roll them only when the first call succeeded. A window that moved on before anything charged it
   is not charged afterwards. The platform calls it itself after onboarding, an immediate plan
   change and an add-on booking.
5. Check that your `ContractFreezeSourcePort.loadBookedBundles` puts each booking's bundle version
   on its line as `sourceVersionId`. The journal finds a booking's contract line by it, and a line
   without it leaves the booking uncharged.
6. With `adminResources` on, the tenant's detail page shows the account to the operator, served as
   `GET admin/tenants/:slug/charges` and announced as `charges.read`; nothing is mounted for it. The
   read runs inside `RlsBypassPort`, so where the ledger, the subscriptions, the contracts or the
   subscribers carry a row-level policy, check that your implementation of that port lifts it —
   otherwise the section shows an empty account.

Nothing is backfilled: the first call charges the period each subscription is in, and nothing before
it. An add-on booked earlier is charged from that period on, and a discount concluded earlier counts
its periods from there too — a once-only discount is then taken off that period again.

Onboarding now writes the contract after the add-ons it books, so the contract names them. Before,
it named only the plan until the next change wrote it again.

- **A persistence contract harness** gains the `subscriberLedgerRepository` member, which needs
  `subscriptionContractRepository` and `seed.createSubscriber` beside it; a harness without it
  declares `gaps: ['subscriberLedger']`.
- **`@saasicat/spec`** exports `subscriberLedgerSchema` in place of `tenantLedgerSchema`, and the
  schema describes one charge: net, without payments. Nothing in the platform read the old one.

### A subscriber has a tax origin, and a contract records its treatment

The first part of the tax adapter ([ADR 0013](../explanation/adr/0013-tax-law-is-an-adapter.md)):
what an adapter decides a subscriber's tax from, and where its answers are kept. Nothing asks an
adapter yet, so no amount changes.

1. Adopt the fragment changes. On `Subscriber`, the columns `business`, `currentVatIdCheckId` and
   `vatIdSince` and the back-relations `taxOriginChanges` and `vatIdChecks`, with the models
   `SubscriberTaxOriginChange` and `SubscriberVatIdCheck`, and on `SubscriberCorrection` the column
   `seq` (`prisma-fragments/13-subscriber.prisma`); on `SubscriptionContract`, the column
   `taxTreatment` (`prisma-fragments/08-subscription-contract.prisma`). Unlike the charge journal,
   neither model is optional: the shipped subscriber repositories write both, and `notAdopted`
   cannot leave them out.
   `saasicat schema check` now reports a fragment taken halfway — one model of it adopted, another
   left out — as drift, so a schema with `Subscriber` and without the two models fails the check
   rather than the first change of a country in production.
2. Run the two migrations once, before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-subscriber-has-a-tax-origin.postgres.sql
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-correction-carries-its-order.postgres.sql
    ```

    The first adds the four columns and the two tables. The second numbers the corrections already
    recorded in the order they were listed — `correctedAt`, then `id` — so none changes place, and
    the numbering continues after them. Each does nothing on a second run and leaves a database
    without its tables alone.

    Run the second as a role that may read and update every row of `subscriber_corrections`. A
    forced row-level policy binds the table's owner too, and where a policy keeps some corrections
    from the role the file stops before anything changes, naming how many it renumbered of how many
    there are — the others would keep the order the table stores them in. A policy lifted by a
    setting is lifted for the file the same way, as AutohausPro lifts its policies with
    `app.bypass_rls`.

3. Where your subscriber tables carry row-level policies, give the two new tables the policy
   `subscriber_corrections` has: both hold rows of one subscriber, reached through
   `subscriberId`.

Nothing is backfilled. A subscriber's business status stays unknown until it is recorded, no VAT id
counts as checked until it is checked, and a contract concluded before records no treatment.

- **A change of the subscriber's contact details names who makes it.**
  `SubscriberService.changeContact(subscriberId, change, changedBy)` and
  `changeContactOfTenant(tenantId, change, changedBy)` take an actor tag in the form the audit log
  writes — `web:<email>:<context>` for a person — and refuse a call without one with
  `SUBSCRIBER_CHANGE_ACTOR_REQUIRED`. The tenant's own route, `PATCH billing/details`, passes the
  user behind the request, derived as the audit log derives it. Code of your own that calls either
  method names who it acts for.
- **Whether a subscriber is a business** is recorded, never derived from a tax identifier:
  `createForTenant` takes `business` — `true`, `false`, or absent for not stated — and
  `changeBusinessStatus(subscriberId, { business, changedBy, reason })` changes it, with a reason
  ([below](#the-operator-corrects-a-subscribers-tax-identity)). A contact change naming
  `business` is refused with `SUBSCRIBER_BUSINESS_STATUS_NOT_A_CONTACT`. An application that words
  refusals itself adds both new codes.
- **A change of the tax origin is recorded whichever way it arrives** — a contact change of the
  country, a correction of the VAT id, a change of the business status — with who made it, dated
  while the write holds the subscriber's row lock and numbered by the database in the order it was
  written. `listTaxOriginChanges` lists them by that number, the latest written first; on one clock
  the dates follow it, across instances with different clocks they may not. A contact change now
  takes the row lock too, as a correction does.
- **Every check of a VAT id is kept as it was answered**, never rewritten (`recordVatIdCheck`,
  `listVatIdChecks`): a reverse charge rests on the confirmation that held when the invoice was
  issued. Which one counts — the latest completed check of the number the subscriber holds,
  completed since it holds it, none after the number is corrected — is `findCurrentVatIdCheck`,
  and `taxOriginOf(subscriber, check)` from `@saasicat/core` reads the tax origin from it.
- **A VAT id is stored in one form**: upper case, without spaces, dots or hyphens. A number
  entered again in another spelling moves nothing.
- **A correction of the legal identity is dated by the write that makes it**, like a change of the
  tax origin: while it holds the row lock, numbered by the database, and listed by that number
  (`listCorrections`, the latest written first). `SubscriberCorrectionData` no longer carries
  `correctedAt`; a correction that moves the VAT id and the change it records share one date.
- **A `SubscriberRepository` of your own** — AutohausPro keeps one — changes in these places:
    - `updateContact` takes `changedBy` and records a change of the country;
    - `correctIdentity` dates the correction itself while holding the lock, records a change of
      the VAT id with the same date and, when the number moves, clears `currentVatIdCheckId` and
      sets `vatIdSince` to that date;
    - `listCorrections` lists by `seq`, the latest written first;
    - the new methods are `changeBusinessStatus`, `recordVatIdCheck`, `findCurrentVatIdCheck`,
      `listVatIdChecks` and `listTaxOriginChanges`;
    - every write above takes the row lock a correction takes and dates its change while holding
      it.

    `taxOriginWrite` and `keepsVatIdCheck` from `@saasicat/core` answer what a write moves and
    which check counts, so a repository applies the answer rather than deciding it again. The
    persistence contract holds a repository to all of it.

- **A `SubscriptionContractRepository` of your own** writes `taxTreatment` and reads it back, as
  `toSubscriptionContractRecord` does.
- **A record built by hand**, such as a test double's `SubscriberRecord` or
  `SubscriptionContractRecord`, gains `business`, or `taxTreatment`.
- **A persistence contract harness** gains no member: the new scenarios run under the subscribers
  and the contracts. One that empties its tables by name adds `subscriber_tax_origin_changes` and
  `subscriber_vat_id_checks`.

### A tax adapter decides the rate of every contract

An installation can name a tax adapter in `config/saas.yaml` — `@saasicat/tax-de` for an issuer in
Germany ([ADR 0013](../explanation/adr/0013-tax-law-is-an-adapter.md)). It then decides the rate of
every contract from the subscriber's origin, and the rate shown before the subscriber is known. An
installation that names none changes nothing: `vatRate` stays required, and a file naming neither
`vatRate` nor `tax` is refused with the sentence it got before.

To name the German adapter:

1. Record each subscriber's country, and whether it is a business, before the adapter is named. The
   adapter refuses a case it cannot decide, and a subscriber whose country is unknown — or who is
   outside Germany and has not said whether it is a business — gets no new contract: a plan change,
   an activation outside a trial, an add-on booking, a version switch or a retirement's switch
   answers `422 TAX_TREATMENT_NOT_SUPPORTED` before it writes anything. A retirement move that is
   refused this way is logged as `tax-not-supported`.
2. Add `@saasicat/tax-de` and bind its factory where payment gateways are bound:

    ```ts
    import { germanTaxAdapterFactory } from '@saasicat/tax-de';

    SaaSiCatModule.forRoot({
        // …
        tax: { adapter: germanTaxAdapterFactory() },
    });
    ```

3. In `config/saas.yaml`, replace `vatRate` with the time zone the days of a period count in and
   the adapter's name, with what the operator declares to it:

    ```yaml
    timeZone: Europe/Berlin
    tax:
        adapter: '@saasicat/tax-de'
        options:
            smallBusiness: false
    ```

    The file is refused where it names both `vatRate` and `tax`, the start where the file names an
    adapter the application binds no factory for or the other way round, an unknown time zone, or
    an issuer the adapter cannot decide a domestic charge for.

4. Remove every rate the application passes in code: `catalog.publicMarketingCatalog.vatRate`
   (the start refuses it beside an adapter) and `ConfiguratorMarketingProvider.getVatRate` (the
   configurator refuses it). Both now take the adapter's rate for a subscriber in the issuer's
   country, and `GET public/marketing-catalog` says which country with `vatRateShownFor`.
5. Review the promo codes with a fixed amount. One at or above the net price of a plan it applies
   to is refused where it is redeemed once the adapter is named (see below): lower it below the net,
   or allow an invoice of zero where that is meant.

What changes with an adapter:

- **An offer** still shows the rate for a subscriber in the issuer's country. **The contract** it
  becomes is concluded at the rate decided for the subscriber who takes it, records the treatment
  with the adapter's name and version (`taxTreatment`), and keeps the net amounts as offered. A
  business elsewhere in the Union with a validated VAT number is concluded under the reverse charge
  at 0 %, a business outside the Union as not taxable at 0 %.
- **Every later contract** — a plan change, an add-on, a refresh — is decided again from the origin
  as it stands. A contract stating another rate than the decided one is refused with
  `422 SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED`; code that hands `SubscriptionContractService.create`
  lines of its own states the decided rate on each.
- **A promo code with a fixed amount** takes that amount off what the subscriber pays: "10 € off" is
  8.40 € net at 19 % and 10 € net at 0 %. Since a subscriber at 0 % pays the net, an absolute code
  must stay below the lowest **net** price it applies to; `PROMO_WOULD_PRODUCE_ZERO_INVOICE` then
  names `lowestApplicablePlanNet` instead of `lowestApplicablePlanGross`. The same bar holds where a
  code is previewed and redeemed, so a code stored before, or a plan made cheaper since, is refused
  there with `WOULD_PRODUCE_ZERO_INVOICE`.
- **A code and a promotion on the plan** — with an adapter or without — are measured together: an
  offer whose code would take all that the promotion leaves is refused with
  `CHECKOUT_OFFER_PROMO_CODE_NOT_ACCEPTED` (`reason: 'WOULD_PRODUCE_ZERO_INVOICE'`), unless the
  code allows an invoice of zero (`SC-PROMO-030`). The promo preview's `discount` carries
  `allowZeroInvoice` for this.
- **Before a change writes anything** it is asked about the contract it ends in, since an adapter
  may treat a yearly period, or one that starts later, otherwise than a month from today. Code that
  calls `ContractFreezePort.assertPartyFor` or `SubscriptionContractService.assertPartyFor` passes
  that contract as `intended` (`IntendedContract` from `@saasicat/nest/subscription-contract`:
  `effectiveFrom`, `cycle`, `endsAt`), or `null` where the change ends in no contract now — a plan
  change, a version switch or a retirement's move in a trial — and only the party is asked.
- **An application that words refusals itself** adds `TAX_TREATMENT_NOT_SUPPORTED` and
  `SUBSCRIPTION_CONTRACT_TAX_RATE_NOT_DECIDED`.

### A new subscriber is asked about before it exists

Where `config/saas.yaml` names a tax adapter
([previous section](#a-tax-adapter-decides-the-rate-of-every-contract)), a subscriber it cannot
treat is now refused before it exists: a sign-up in step 4, before the payment form opens, and a
subscriber your application creates itself, before the transaction that creates it. A VAT number
is checked only where the treatment depends on it, and the check is kept with the subscriber.

Steps 1 and 2 hold for every installation with self-registration, with an adapter or without:
step 4 writes both columns either way, and refuses — as a wiring error — a repository that does not
give them back.

1. Run `sql/1.0-a-sign-up-keeps-its-vat-id-check.postgres.sql`, or adopt the two new columns of
   `prisma-fragments/09-pending-registration.prisma`: `business` and `vatIdCheck` on
   `PendingRegistration`.
2. Your `PendingRegistrationRepository` writes both and gives them back on every read: `business`
   as `true`, `false` or `null`, `vatIdCheck` as the check, which a JSON column holds;
   `subscriberFromRegistration` reads its date back from text and reads a check it cannot read as
   none.
3. Step 4 sends `business` with the billing details, and shows two new refusals of `startCheckout`:
   `422 TAX_TREATMENT_NOT_SUPPORTED` with the adapter's sentence in `params.reason`, and
   `503 TAX_VAT_ID_CHECK_NOT_COMPLETED`, to be tried again later.
4. Where your application creates a subscriber itself, call
   `SubscriberService.assessNewSubscriber(details, period)` before the transaction and pass what it
   answers to `createForTenant` on that transaction
   ([wire the backend](wire-the-backend.md#the-tax-adapter)). Assessed details — they carry
   `vatIdCheck`, a check or `null` — are created only on a transaction, so a call without one fails
   on its first run, whatever the subscriber's data.
   `NewSubscriberDetails` carries the check as `vatIdCheck`; one for another number than the
   subscriber's is refused with `SUBSCRIBER_DETAIL_INVALID` (`field: 'vatIdCheck'`).

Without an adapter, step 4 keeps `business` and checks nothing. A subscriber created another way —
a backfill, a migration of existing tenants — is not refused here.

### A contract names a subscriber only with its whole address

Where `config/saas.yaml` names a tax adapter, every way a contract comes about — a sign-up, an offer,
a plan change, an add-on, a full re-freeze — refuses a subscriber without the whole address an
invoice names: `422 SUBSCRIBER_IDENTITY_INCOMPLETE`, with the empty fields in `params.missing`. A
refresh that keeps the parties a running contract names is not refused. Without an adapter nothing
changes.

1. Before you deploy with an adapter, fill in the street and number, postal code, city and country
   of every subscriber a sign-up did not create — a backfill, a migration of existing tenants —
   through `SubscriberService.changeContactOfTenant`. `SubscriberService.readinessFor({ tenantId })`
   tells you which are held back and why; the NotesApp's seed fills in only what is missing. A
   scheduled run refused this way — a retirement's move of a plan or an add-on, an add-on switch
   taken for the end of its term — is logged and audited as `identity-incomplete`, with the empty
   fields in `missing`, and the next run makes the change once the address is complete.
2. Your own `SubscriberRepository` implements the new `listForTenants(tenantIds, tx?)`: the live
   subscriber of each tenant named, with the VAT id check that counts now. Both shipped adapters
   have it.
3. Your own `AdminResourcesPort.listSubscriptions` gives each row its `tenant.id` beside `slug` and
   `name`; `PrismaAdminResourcesAdapter` does.
4. An application that words refusals itself adds `SUBSCRIBER_IDENTITY_INCOMPLETE`.
5. Code that called `SubscriberService.contractPartiesFor(tenantId, tx)` calls
   `contractPartyFor(tenantId, { forTaxAdapter }, tx)`: the parties and the tax origin of one read
   of the subscriber, so a rate decided from the origin is decided for the party a contract copies.

What you get: the operator sees a tenant's subscriber beside the tenant, with what holds its next
contract back (`GET admin/tenants/:slug/subscriber`, announced as `subscribers.read`), and the tenant
and subscription lists mark each tenant held back (`GET admin/subscribers/attention`, announced as
`subscribers.attention` only where an adapter decides). Both are mounted wherever `adminResources`
is on and a subscriber repository is composed. `GET` and `PATCH billing/details` answer `business`
and `readiness`, and `TenantBillingSection` shows both to the tenant; an application with a page of
its own for those routes can show them too
([wire the backend](wire-the-backend.md#the-tax-adapter)).

### The operator corrects a subscriber's tax identity

The operator corrects a subscriber's legal name, VAT identification number and tax number, and
whether it acts as a business, on the tenant's page — each with a written reason and the second
factor. Where a tax adapter decides, a VAT number a correction gives is checked with the adapter's
service right after, and the check is kept whatever it found.

1. The change log of the tax origin keeps a `reason`: `SubscriberTaxOriginChange` in
   `prisma-fragments/13-subscriber.prisma` declares it, and
   `1.0-a-subscriber-has-a-tax-origin.postgres.sql`
   ([above](#a-subscriber-has-a-tax-origin-and-a-contract-records-its-treatment)) creates the table
   with it — there is nothing more to run.
2. Your own `SubscriberRepository` writes and reads that `reason`: the correction's reason for a
   change of the VAT id, the business status's reason for a change of it, `null` for a change of the
   country with the contact details.
3. `SubscriberService.changeBusinessStatus` needs `reason`; without one it is refused with
   `SUBSCRIBER_BUSINESS_STATUS_REASON_REQUIRED`.
4. An application that words refusals itself adds `SUBSCRIBER_BUSINESS_STATUS_REASON_REQUIRED`,
   `SUBSCRIBER_VAT_ID_MISSING` and `TAX_VAT_ID_CHECK_NOT_AVAILABLE`.

What you get: `SubscriberService.checkCorrectedVatId(correction)` checks the number a correction
gave, after the correction and outside any transaction, and `checkVatIdOf` the number a subscriber
holds; both keep the check. The operator's routes `POST admin/tenants/:slug/subscriber/identity` and
`…/business-status` (second factor), `…/vat-id-check` and `GET …/history`, announced as
`subscribers.correct` wherever the subscriber view is served; and in `TenantDetailPage` the two
corrections, the check where an adapter decides, and the subscriber's history
([wire the backend](wire-the-backend.md#the-tax-adapter)).

### The operator's own legal identity changes only as a declared correction

`config/saas.yaml#issuer` names the legal entity on your side of every contract, and a contract
copies it the day it is concluded. Its address and contact details still move freely and take effect
at the next start. Its `legalName`, `vatId` and `taxNumber` are the party a contract names, so a
start that finds one of them different from the one the installation recorded refuses, unless the
file declares the change a correction of that same entity:

```yaml
issuer:
    legalName: Example Software AG
    correctionOf:
        legalName: Example Software GmbH
        reason: Change of legal form, registered 2026-07-01
```

`correctionOf` names, for each identity field that moves, the value the record holds — `null` where
it holds none, which is how a tax number assigned later is declared. It is needed only for the start
that carries the change. The refusal names the contracts still running and what each was concluded
under; `<app> doctor` asks the same question before a deploy, as the new
`platform.issuer-identity` check.

**Two things you may not have had to think about before.** Taking the `issuer` block away once an
identity is recorded is refused the same way a changed one is, and it is the one shape a declaration
cannot rescue — `correctionOf` lives inside the block that is gone. That refusal prints the issuer
as the installation recorded it, address included, to write back. And `issuer.legalName`, `vatId`,
`taxNumber` and `correctionOf.reason` no longer accept a value made of whitespace: `vatId: "   "`
validated before 1.0 and now fails at schema validation, before the application assembles.

Nothing else is required of you unless you change that identity — but three things moved with it:

- **`SubscriptionContractRepository` gains `listRunningIssuers(limit, asOf?)`**: how many contracts
  are concluded and not yet over, and the first `limit` of them, oldest first, each with the legal
  name on its issuer copy or `null` where it names none. Running means `active` or `scheduled` and
  not ended at `asOf` — status alone would not do, because an ordinary cancellation writes only
  `effectiveUntil` and nothing flips the status when that day arrives. Both shipped adapters
  implement it; an implementation of your own adds it. The persistence contract covers it.
- **`SUBSCRIBER_IDENTITY_FIELDS` is `LEGAL_IDENTITY_FIELDS`, and `SubscriberIdentityField` is
  `LegalIdentityField`** — the same three fields, now named for what they are: both parties to a
  contract have a legal identity, and the issuer is not a subscriber.
- **`IssuerIdentityInspector` and `IssuerIdentityCheck`** are exported from `@saasicat/nest` and
  `@saasicat/nest/platform`, and both are registered for every configuration. The inspector answers
  the question and acts on nothing — `inspect()` is what `<app> doctor` and a health endpoint of
  your own call, and it is settled once per process. The check is the module hook that turns a
  refusing answer into a boot that does not happen; it has no `inspect()`.

One limit worth stating: the comparison needs the `core.appliedSettings` port, which both shipped
persistence bundles provide. Without it the boot log says once that the issuer is compared with
nothing, and the identity is not guarded. A contract whose party copy the subscriber migration made
names no issuer at all; those neither block a change nor are blocked by one, and are not invoiced
(see the next section).

### A contract is not concluded without an issuer

`config/saas.yaml#issuer` is required wherever your application concludes contracts —
`tenantBilling.contractFreeze`, a checkout offer's `conclusion` or `SubscriptionContractModule` —
and a start without it is refused:

```text
config/saas.yaml names no issuer, and this application concludes contracts: a contract names the
legal entity on your side of it from the day it is concluded. Name it under issuer — its legalName,
and the address and tax identifiers an invoice will carry.
```

Name the block as
[your own side of every contract](wire-the-backend.md#your-own-side-of-every-contract) shows it. An
application that concludes no contracts may still leave it out.

A contract concluded while the file named no issuer keeps naming none, and like one whose parties
the subscriber migration copied it is not invoiced: nothing says who its parties were the day it was
concluded, so its charges stay held with `SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED`. No step
confirms them later, because a copy made afterwards cannot count as what was agreed. Every successor
frozen afresh — such as after a change of plan or of its billing rhythm, an add-on booked or ended,
a move to another version, or `<app> contracts refresh --full` — copies both parties as they stand
that day, and the periods that begin under it are invoiced, whether the subscriber or the operator
made the change. The period running when it is written belongs to the contract in force when that
period began, and stays held with it, as do the periods before. A refresh of its features and a
withdrawn feature carry the contract forward and keep its copy.

`contracts refresh --full` is no way to confirm the parties. It writes a successor only for a
contract whose content would change — its features, its quotas, its plan, or the add-ons it leaves
out — and refuses one whose money would change; a contract that comes out the same keeps its copy,
and its charges stay held. Such contracts exist only where the subscriber migration ran over
contracts concluded before it; an installation that starts on this release concludes every contract
with both parties and holds none. A test installation that holds them and is to issue invoices needs
new contracts, such as new test tenants.

`contractPartiesOf` in `@saasicat/core` takes the issuer as required and always copies one.

### An invoice is issued from the charge journal

New and optional, and switched off until you switch it on: invoices issued from the charge journal,
numbered without gaps in one range per year, each rendered into the file its tax law requires,
archived and mailed to the subscriber. An issued invoice is never edited: a wrong one is corrected
by cancelling it. To adopt it ([wire the backend](wire-the-backend.md#invoices)):

1. Add `SubscriptionInvoice`, `SubscriptionInvoiceLine`, `SubscriptionInvoiceNumber` and
   `SubscriptionInvoiceDocument` from `prisma-fragments/20-subscription-invoice.prisma`, and
   `SubscriptionInvoiceArchive` from `22-subscription-invoice-archive.prisma`, to your schema, with
   the back-relations they name on `Subscriber`, `SubscriptionContract`, `ContractLineItem` and
   `SubscriberLedgerEntry`. They need the charge journal
   ([above](#a-subscribers-account-records-its-charges)). Leave them out and `saasicat schema check`
   lists them as not adopted; with `prismaPersistence()` or `drizzlePersistence()`, pass the four
   models of fragment 20 in `notAdopted` and the bundle builds no invoice repository, and
   `SubscriptionInvoiceArchive` there and it builds no archive.
2. Run the first migration once, before `db push` where you use one, and the second after it:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-an-invoice-is-issued.postgres.sql
    # db push
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-an-invoice-document-is-archived.postgres.sql
    ```

    The first creates the invoices' three tables; the second creates the two of their documents and
    the triggers that refuse every update, delete and truncate of the archive, which `db push`
    cannot create — on a database whose invoices `db push` has only just created, it is the run
    after that finds them. Both do nothing on a second run, nor on a database without the tables
    they need.

3. Name the range and the payment term in `config/saas.yaml` under `invoicing` — `numberPrefix`,
   letters and digits, and `paymentTermDays`, both required. The block needs `tax`, `issuer` and
   `terms` ([the terms are a version and a file](#the-terms-are-a-version-and-a-file)).
   Name what a business letter of yours states beyond the invoice's own content — register court
   and number, managing directors, bank account — as up to six lines under `footer`; an invoice
   copies them on its issue date.
4. Configure `tenantBilling.chargeJournal.invoices` with
   `persistence.entitlement.subscriptionInvoiceRepository` and
   `persistence.entitlement.subscriptionInvoiceArchive` from either shipped adapter,
   `zugferdInvoiceRenderer()` from the new package `@saasicat/invoice-zugferd` — or an
   `InvoiceRenderer` of your own — as `renderer`, and your `InvoiceMailPort` as `mail`. The start
   refuses the wiring without the block and, where tenant billing is configured, the block without
   the wiring; either without a tax adapter, an issuer, a payment gateway (`payments`: an invoice
   would stand open with nothing that could collect it) or the record of the applied settings
   (`AppliedSettings` and `SettingsChange`, which hold the issuer to one legal entity); the wiring
   without a renderer, an archive or a mail; an archive whose triggers are missing or disabled; and
   a prefix other than the one the issued invoices carry.
5. The platform issues, archives and mails every quarter of an hour, which needs `ScheduleModule`;
   with `includeCron: false` your own scheduler calls `SubscriptionInvoiceService.issueDue(now)`,
   then `InvoiceDocumentService.archiveDue(now)` and `deliverDue()`.
6. The runs work across tenants inside `RlsBypassPort`: where the invoice tables, the journal, the
   contracts or the subscribers carry a row-level policy, check that your implementation of that
   port lifts it.
7. Keep `subscription_invoice_archive` in every backup, and the documents for as long as the law
   asks — in Germany 8 years from the end of the year an invoice was issued in.

The first run invoices every charge the journal holds that stands on no invoice, however long ago
its period was, under the next numbers and dated the day of the run. Where the journal already
holds charges that are not to be invoiced, read
[the first run](wire-the-backend.md#invoices) before you switch invoicing on.

A contract whose parties a migration copied — `1.0-a-contract-names-its-subscriber.postgres.sql`
marks them `partiesMigrated` — or that names no issuer is not invoiced: its charges wait, and the
audit log records `SUBSCRIPTION_INVOICE_HELD` with `SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED`
(see [a contract is not concluded without an issuer](#a-contract-is-not-concluded-without-an-issuer)).

One installation is the range of exactly one issuer, and an issuer keeps one range: a second
application issuing for the same issuer is not supported. This replaces `SC-PRIC-023`, under which
two applications of one issuer stayed apart by their prefixes.

- **A tax adapter of your own** implements three more members of `TaxAdapter`:
  `invoiceTax(lines)`, its rule for an invoice's tax per rate; `invoiceContentGaps(draft)`, what the
  law it names requires of an invoice and the draft lacks; and `invoiceDocumentGaps(document,
invoice)`, what a rendered file lacks of the format that law requires, or states otherwise than
  the invoice. `@saasicat/tax-de` has all three, and `taxPerRate` in `@saasicat/core` is the rule
  of EN 16931.
- **A persistence contract harness** gains the `subscriptionInvoiceRepository` member, which needs
  the journal's members beside it, and `invoiceArchive` beside it; a harness without them declares
  `gaps: ['subscriptionInvoices']` or `gaps: ['invoiceArchive']`. Empty
  `subscription_invoice_numbers` between scenarios as well: no foreign key reaches it, so a
  `TRUNCATE … CASCADE` from `subscribers` leaves it, and the next scenario's first number is not 1.
  A test database that ran `1.0-an-invoice-document-is-archived.postgres.sql` refuses that
  `TRUNCATE` at the archive; build it from `reference-schema.postgres.sql`, which has no triggers.
- **An application that words refusals itself** adds `SUBSCRIPTION_INVOICE_CHARGE_INVOICED`,
  `SUBSCRIPTION_INVOICE_CONTENT_INCOMPLETE`, `SUBSCRIPTION_INVOICE_PARTIES_UNCONFIRMED`,
  `SUBSCRIPTION_INVOICE_NOT_FOUND`, `SUBSCRIPTION_INVOICE_DOCUMENT_CHANGED`,
  `SUBSCRIPTION_INVOICE_DOCUMENT_REFUSED`, `SUBSCRIPTION_INVOICE_DOCUMENT_NOT_ARCHIVED`,
  `SUBSCRIPTION_INVOICE_DOCUMENT_MISMATCH` and `SUBSCRIPTION_INVOICE_NO_INVOICE_EMAIL`.

### A subscriber's details are single lines an invoice can carry

Whether you invoice or not: the subscriber API — a new subscriber, a contact change, a correction of
the legal identity — and the billing details of sign-up step 4 refuse a detail that holds a
character XML 1.0 cannot hold, wherever it stands, such as a control character pasted with a name,
and a tab, a line feed or a carriage return inside it, with `422 SUBSCRIBER_DETAIL_INVALID` naming
the field (`SC-PRIC-078`). Whitespace at either end, those three included, is trimmed as before. An
e-invoice carries the subscriber's name and address in its XML, where such a character cannot stand
and a line break reads back as something else.

- **Check the text where your users type it.** A form or DTO of yours that hands text to these paths
  refuses the same before it writes anything of its own — `holdsOnlyXmlCharacters` from
  `@saasicat/core` is the platform's rule for the characters, checked on the text as typed, and a
  tab, line feed or carriage return inside the trimmed text is refused besides. An application
  that stores its own copy first, a company profile for instance, and only then passes the details
  on would otherwise keep what the platform refused, and fail every later save of the same field.
- **An application that words refusals itself** already has `SUBSCRIBER_DETAIL_INVALID`; its
  `field` names the platform's field (`addressLine1`), not your form's label. Sign-up step 1 refuses
  a tenant name by the same rule, and one of nothing but whitespace, with `field: 'tenantName'`,
  since step 4 makes it the legal name; `invoiceEmail` there is the sign-up's e-mail address.

### An invoice says how it is paid

Where you adopted [invoices](#an-invoice-is-issued-from-the-charge-journal): an invoice now records,
when it is issued, the subscriber's payment method in use that it is collected with, and an invoice
collected by SEPA direct debit announces the day it is collected from, with its amount and the
mandate reference (`SC-PRIC-028`). It falls due on that day, the issue date plus
`invoicing.directDebitLeadDays`, rather than the payment term after it (`SC-PRIC-046`). Nothing is
collected yet; collecting follows in this release line.

1. Run the migration once, before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-an-invoice-says-how-it-is-paid.postgres.sql
    ```

    It adds `payment` and `collectionDate` to `subscription_invoices`, both nullable; take the two
    fields of `prisma-fragments/20-subscription-invoice.prisma` into your schema as well. An invoice
    issued before records no payment method and stays due on the day it states. It is collected
    once its subscriber has a payment method in use and it still owes something (`SC-PRIC-127`) —
    from the first quarter-hourly run after the upgrade where the subscriber has one already.
    Nothing in SaaSiCat records a payment made outside it, so an invoice settled that way counts as
    owed and is collected as well. The file does nothing on a second run, nor without the table.

2. Name the lead time under `invoicing` in `config/saas.yaml` where it is not fourteen days:
   `directDebitLeadDays`, in calendar days. **It has to be what the mandate your subscribers accepted
   provides for** — fourteen days is the SEPA rulebook's own notice, and the mandate Stripe shows
   when a direct debit is set up through `@saasicat/payment-stripe` provides for two. With Stripe's
   creditor identifier, Stripe sends its own notice of each debit besides.
3. Where `config/saas.yaml` names `payments`, the invoice run reads the payment methods from
   `PaymentsModule`, which `SaaSiCatModule` composes and which is global by default. The start
   refuses invoices that cannot reach them, since none of them would announce a collection.

- **A renderer of your own** states, for an invoice whose `payment` is a direct debit, the amount,
  `collectionDate` and `payment.mandateReference`, as SEPA asks of the notice before a debit;
  `zugferdInvoiceRenderer()` says it on the page, in German and English, and in the XML as the
  payment means (`59`, or `48` for a card with its last four digits), the payment terms' text and the
  mandate reference. A card is named by its last four digits where a renderer names it at all.
- **A subscriber whose direct debit has no mandate reference** — a gateway that never reported one —
  cannot be announced a debit, so its invoices wait, draw no number, and are issued with their
  announcement once the payment method is replaced: the audit log records
  `SUBSCRIPTION_INVOICE_HELD` with `SUBSCRIPTION_INVOICE_MANDATE_MISSING` and the payment method's
  id. An invoice that asks for nothing is issued all the same.
- **An application that words refusals itself** adds `SUBSCRIPTION_INVOICE_MANDATE_MISSING`.
- **A `SubscriptionInvoiceRepository` of your own** writes and reads the two columns:
  `subscriptionInvoiceColumns` and `toSubscriptionInvoiceRecord` from `@saasicat/core` carry them,
  and the persistence contract reads back an invoice collected by direct debit, one by card, and one
  not collected.

### An invoice is collected through its payment gateway

Where you adopted [invoices](#an-invoice-is-issued-from-the-charge-journal) and `config/saas.yaml`
names `payments`: an invoice that announced how it is paid
([above](#an-invoice-says-how-it-is-paid)) is collected through the gateway account its payment
method is held at, as the fourth step of the quarter-hourly run, once it was mailed — by card at
once, by direct debit from the collection date it announced (`SC-PRIC-127`). A collection that fails
is told to the subscriber and, where its reason can pass and that falls by the due date, tried once
more; past the due date the subscriber starts it again — paying now, or entering a payment method,
which collects it (`SC-PRIC-101`).

1. Add `SubscriptionInvoiceCollection` from `prisma-fragments/23-subscription-invoice-collection.prisma`
   to your schema, with the `collections` back-relation it names on `SubscriptionInvoice`. With
   `prismaPersistence()` or `drizzlePersistence()` leaving it out, pass it in `notAdopted`.
2. Run the migration once, before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-an-invoice-is-collected.postgres.sql
    ```

    It creates `subscription_invoice_collections` with the partial unique index that holds an
    invoice to one attempt open — planned, or sent and not settled — and none after one succeeded,
    which `db push` cannot create. Where the table exists without the columns of a planned
    attempt, it adds them and replaces that index. It does nothing on a second run, nor without
    `subscription_invoices`.

3. Pass `persistence.entitlement.invoiceCollectionRepository` as
   `tenantBilling.chargeJournal.invoices.collections`. The start refuses invoices without it where
   the file names `payments`, since they announce a collection nothing would make, and refuses to
   start while a collection not settled was sent to an account the file no longer names: keep an
   account listed until its collections have settled (`SC-PRIC-030`).
4. What the subscriber is told about collecting is kept with the other notices
   (`subscription_notices`, fragment 17), in `tenantBilling.notices.record`
   ([A tenant is reminded before its data is deleted](#a-tenant-is-reminded-before-its-data-is-deleted)).
   Implement `tell({ notice, to })` on your `InvoiceMailPort` beside `deliver`: it sends a failure —
   with what follows — or a direct debit announced again — with the amount, the day and the mandate
   reference — to the subscriber's invoice email
   ([wire the backend](wire-the-backend.md#collecting-an-invoice)).
5. A restricted Stripe key needs payment intents (write) and charges (read) beside what it had; the
   [package's README](../../packages/payment-stripe/README.md) says how to prove the grant.

- **A gateway of your own** implements `collect(input)` and `findCollection(input)` of
  `PaymentGateway` ([wire the backend](wire-the-backend.md#collecting-an-invoice)): a refusal is a
  `failed` outcome with a `CollectionFailureReason`, and only an answer that says nothing about a
  charge is thrown. `@saasicat/payment-stripe` and `DevPaymentGateway` have both.
- **A persistence contract harness** gains `invoiceCollectionRepository`, beside what the invoice
  and the payment method scenarios need — one of its reads joins `subscriber_payment_methods`; a
  harness without it declares `gaps: ['invoiceCollections']`. Empty
  `subscription_invoice_collections` between scenarios with the invoices.
- **An application that words refusals itself** adds `SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD` and
  `SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD`, which the audit log records under
  `SUBSCRIPTION_INVOICE_COLLECTION_WAITING` for an invoice whose subscriber has no payment method in
  use, and for a direct debit that waits until the subscriber was told of the failure before it.
  `SUBSCRIPTION_INVOICE_COLLECTION_FAILED` records a failed collection with its reason;
  `…_PLANNED`, `…_ANNOUNCED` and `…_WITHDRAWN` record what follows.

### A payment is recorded, and a credit paid out

Where invoices are [collected](#an-invoice-is-collected-through-its-payment-gateway): what a
collection brought is recorded with its outcome — the payment, once, by its gateway account and the
gateway's reference, settling what its invoice owes (`SC-PRIC-029`) — and what a subscriber is owed
is a credit, never offset against a later invoice, which the operator pays out by a refund in the
gateway or a transfer recorded on the tenant's page (`SC-PRIC-083`).

1. Add the five models of `prisma-fragments/24-subscriber-payments.prisma` to your schema, with the
   back-relations it names on `Subscriber`, `SubscriptionInvoice` and
   `SubscriptionInvoiceCollection`. With `prismaPersistence()` or `drizzlePersistence()` leaving them
   out, pass them in `notAdopted` — and leave out `SubscriptionInvoiceCollection` with them, since
   collecting now records what it brings.
2. Run the migration once, before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-payment-is-recorded.postgres.sql
    ```

    It creates the five tables, the unique gateway account and reference of a payment and of a
    refund, and their foreign keys. It does nothing on a second run, nor without
    `subscription_invoice_collections`.

3. `SaaSiCatModule` takes `persistence.entitlement.subscriberPaymentRepository` for
   `tenantBilling.chargeJournal.invoices.payments`; an application wiring `TenantBillingModule`
   itself passes it there. The start refuses collections without it.
4. Subscribe the gateway's webhook to what it reports about money: for Stripe, `payment_intent.*`
   and `refund.*` as [its README](../../packages/payment-stripe/README.md) lists them. A restricted
   Stripe key needs refunds (read) beside what it had.
5. An application with a scheduler of its own calls `InvoicePaymentService.creditDue()` after
   `issueDue(now)`, which credits an invoice whose total is negative.
6. Grant the operators who pay credits out `credits.read` and `credits.payout`, which the manifest
   announces where both are served; the payout asks for the second factor.

- **A gateway of your own** names what it received on a success — `amountCents` and `currency` of
  `CollectionOutcome` — and reports outcomes and refunds through `readCallback` as
  `collection-reported` and `refund-reported`.
- **An `InvoiceCollectionRepository` of your own** implements `findByKey`, and records a success
  reported for an attempt recorded as failed: in the invoice's turn, a planned attempt after it is
  withdrawn and the attempt succeeds, unless another of the invoice's is on its way or succeeded.
  An invoice that owes nothing — its total no more than what `subscription_invoice_settlements`
  holds against it — is collected no further: `startAttempt`, `plan` and `submitPlanned` write
  nothing for it in its turn, and `listCollectableAgain` leaves it out. `abandonPaid` decides, in
  the same turn, what becomes of an attempt whose request never reached the gateway: settled as
  `COLLECTION_NOT_SENT_PAID` where its invoice owes nothing (`'abandoned'`), sent again where it is
  still `SUBMITTED` and the invoice owes (`'resend'`, holding it from that moment), nothing where a
  report settled it or put it on its way meanwhile (`'settled'`). Both `'abandoned'` and `'resend'`
  rest on a write conditioned on the attempt still being `SUBMITTED`, since a failure or a pending
  answer is recorded outside the invoice's turn.
- **A persistence contract harness** gains `subscriberPaymentRepository`, or declares
  `gaps: ['subscriberPayments']`; the collection scenarios need it as well, since an attempt reads
  what the payments settle. Empty the five tables between scenarios with the invoices.
- **An application that words refusals itself** adds `SUBSCRIBER_CREDIT_NOT_FOUND`,
  `SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT` and `SUBSCRIBER_PAYOUT_NOT_MADE_YET`, the payout's refusals. The
  audit log records `SUBSCRIPTION_INVOICE_PAYMENT_RECORDED`, `SUBSCRIBER_CREDIT_RECORDED`,
  `SUBSCRIBER_REFUND_RECORDED`, `SUBSCRIBER_REFUND_GIVEN_BACK`, `SUBSCRIBER_REFUND_UNMATCHED`,
  `SUBSCRIBER_CREDIT_PAID_OUT` and `SUBSCRIPTION_INVOICE_COLLECTION_ABANDONED`.

### A reversal is recorded, and what matched nothing reconciled

Where payments are [recorded](#a-payment-is-recorded-and-a-credit-paid-out): a direct debit the
bank returned and a chargeback are recorded as reversals that take back what the payment brought,
the credit it left first and then what it settled of its invoice (`SC-PRIC-084`); the subscriber
is told, and the invoice is collected again only with another payment method (`SC-PRIC-129`); a
dispute won takes its reversal back, and what was paid meanwhile becomes a credit (`SC-PRIC-086`).
What the gateway reports and no credit matches is a case the operator closes with a note
(`SC-ADM-033`).

1. Take fragment 24 as it ships now — two more models, `SubscriberReversal` and
   `SubscriberReconciliationCase`, and the columns that name a reversal on the settlements, the
   credit entries and the credits — with the two back-relations fragment 13 names on
   `Subscriber`. Where you leave the payments out with `notAdopted`, leave the two new models out
   with them.
2. Run `1.0-a-payment-is-recorded.postgres.sql` once more where its earlier version ran: it
   creates the two tables and adds the three columns, and does nothing on a further run.
3. Subscribe the gateway's webhook to the disputes as well — for Stripe, `charge.dispute.created`,
   `.updated`, `.closed`, `.funds_withdrawn` and `.funds_reinstated`, as
   [its README](../../packages/payment-stripe/README.md) lists them. A restricted Stripe key needs
   disputes (read) beside what it had.
4. Your `InvoiceMailPort.tell` sends a `CollectionReversedNotice` (`kind: 'collection-reversed'`)
   beside the two notices it sent: the invoice open again, what it owes, and whether it is
   collected with the payment method now in use or the subscriber is asked to replace it.
5. Grant the operators who reconcile `reconciliation.read` and `reconciliation.close`, and
   `payments.read` for a tenant's invoices with what each owes; closing a case asks for the second
   factor. The administration gains a standard page, `reconciliation`.
6. The start refuses while a credit not paid out is held at a gateway account
   `config/saas.yaml` no longer names (`SC-PRIC-030`): list the account again until its credits
   are paid out.

- **A gateway of your own** reports reversals through `readCallback` as `reversal-reported`, with
  what the reversal withdrew and what was given back of it, each in total so far, in cents.
- **A `SubscriberPaymentRepository` of your own** implements `recordReversal` — taking an open
  credit another payment for the same invoice left before it opens the invoice (`SC-PRIC-087`),
  lifting the covers a reversed payment's credit gave first (`SC-PRIC-088`; `withdrawalParts`,
  `coversOf`, `coversLifted` and `inWithdrawalOrder` in `@saasicat/core`) —, `listCases`,
  `closeCase`, `owedByInvoices`, `findReversalById` and `accountsHoldingCredits`, opens a case for
  the part of a refund no credit takes and closes it when the refund fails, and counts a
  `REVERSAL` settlement against what an invoice owes — `REOPENING_SETTLEMENT_KINDS` and
  `GIVING_BACK_CREDIT_ENTRY_KINDS` in `@saasicat/core` name the kinds that count the other way.
- **An `InvoiceCollectionRepository` of your own** implements `markReversed` — from `SUCCEEDED`
  or `FAILED` (`REVERSIBLE_COLLECTION_STATUSES`), followed up again —, follows up and collects
  again an attempt in the new status `REVERSED` as it does a failed one, lists no invoice as
  collectable again while one of its reversed attempts is not followed up or its subscriber's
  payment method in use is one a reversed attempt was made with, and counts a `REVERSAL`
  settlement against what an invoice owes in every guard that asks whether it does.
- **A persistence contract harness** runs the new scenarios with the gap it already declares or
  wires; empty the two new tables between scenarios with the payments.
- **An application that words refusals itself** adds `SUBSCRIBER_RECONCILIATION_CASE_NOT_FOUND`
  and `SUBSCRIBER_RECONCILIATION_CASE_CLOSED`. The audit log records
  `SUBSCRIBER_REVERSAL_RECORDED`, `SUBSCRIBER_REVERSAL_UNMATCHED`, `SUBSCRIBER_REVERSAL_GIVEN_BACK`
  and `SUBSCRIBER_RECONCILIATION_CASE_CLOSED`, and `SUBSCRIBER_REFUND_UNMATCHED` names the case it
  opened.

### An invoice record says what it corrects

`SubscriptionInvoiceRecord` gains `correction` — on a cancellation invoice or a replacement, which
invoice it corrects (`of`: its id, number and issue date), whether it cancels or replaces it, and the
reason given — and each of its lines `correctedPosition`, the position of the line it cancels or
replaces, and `correctsPosition`, on the line of a counter-entry the position on the same invoice of
the line whose charge it corrects. All three are `null` on an invoice issued for the charge
journal's charges, which is every invoice a store holds until cancelling one arrives.
`toSubscriptionInvoiceRecord` sets them, so both shipped adapters return them; a
`SubscriptionInvoiceRepository` of your own that builds its records without it adds them as
`null`.

`zugferdInvoiceRenderer()` renders a correction as `SC-PRIC-089` asks: a cancellation as a
"Stornorechnung", never a "Gutschrift", its page stating the cancelled amounts reversed and nothing
to pay, its XML a credit note (type `381`) stating them as the cancelled invoice did; a replacement
as an invoice; both naming the invoice they correct (BT-25, BT-26) and why, each line the line it
stands for, and a counter-entry's line the line it corrects ("Korrektur zu Pos. 2"), in the one
note a line carries (BT-127). `@saasicat/tax-de`'s check of a document refuses one whose type,
figures or reference are not what the invoice records. **A renderer of your own** does the same
before invoices can be cancelled.

### An invoice is cancelled by a cancellation invoice and its replacement

An issued invoice is corrected by cancelling it (`SC-PRIC-118`): a cancellation invoice that states
it reversed and asks for nothing, a replacement for what of its charges is still owed under a new
number, and what was paid for it moved onto the replacement — each payment's share, the oldest
first — or, where the replacement does not take it, a credit for the operator to refund. The
operator may name lines as not owed, or owed at a lower amount (`InvoiceCancellationRequest.lines`):
each moves by a counter-entry, each discount that reduced it in the share it fell — a feature
withdrawal's reduction keeps its amount as far as what is left covers it —, and where nothing is
owed any more there is no replacement. An invoice and the invoices that
correct it are one chain, and whatever changes what an invoice of a chain owes or how it is
collected takes the chain's turn (`SC-PRIC-036`). The operator reads the invoice's lines at
`GET admin/tenants/:slug/invoices/:invoiceId` — each saying what its charge stands at and whether
a cancellation may correct it —, previews and cancels at
`POST admin/tenants/:slug/invoices/:invoiceId/cancellation/preview` and `…/cancellation`, the
second with the second factor, or with `<app> invoices cancel`, `--line` naming a line not owed in
full; the manifest announces all three as `invoices.cancel`
([Cancelling an invoice](wire-the-backend.md#cancelling-an-invoice)). The shipped tenant page
cancels at the invoice, line by line (`SC-ADM-035`), and each invoice of `AdminTenantPayments`
carries `correction` and `cancelledBy`, so a page of your own that lists them can say which is
which.

1. Take fragments 15, 20 and 24 as they ship now: `SubscriptionInvoice` gains `chainId`,
   `chainStep` and `paidOnIssue`, a line `chainStep`, `correctedPosition` and `correctsPosition`
   with the relation `corrects` / `correctedBy` — a charge now stands on one line per step of its
   chain, so `SubscriberLedgerEntry.invoiceLines` is a list —, the
   model `SubscriptionInvoiceCancellation` is new, a settlement gains `cancellationId` and the
   kinds `MOVED_OUT` and `MOVED_IN`, a credit `originCancellationId`, and a reversal
   `reinstatedToCases`. Where `notAdopted` leaves the invoices out, name
   `SubscriptionInvoiceCancellation` with them.
2. Run the migration once, **before** `db push`, after the two it builds on:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-an-invoice-is-cancelled.postgres.sql
    ```

    It gives every invoice issued so far a chain of its own, creates the cancellations, moves the
    unique charge of a line to the unique charge per chain step, gives a line `correctsPosition`
    with its foreign key to the line of the same invoice and the check
    `subscription_invoice_lines_correction_names_its_line` that `constraints.postgres.sql` holds as
    well — a counter-entry's line names the line it corrects, no other line names one; refused with
    a sentence where a line already breaks that —, and lets a payment leave a credit
    of its own and one per cancellation (`subscriber_credits_one_per_payment`, which
    `constraints.postgres.sql` holds as well), and gives each reversal `reinstatedToCases`, what of
    its give-backs covered its cases, as far as what it was given back and what its cases hold
    allow. That is what the release before counted, and the database keeps nothing it could be
    corrected from: where a reversal grew after a give-back before the upgrade, a case it opened
    then reads as covered by that give-back. Look at the open cases of such a reversal on the
    page **Unmatched payments** (`/admin/reconciliation`). It does nothing on a second run, and the
    part about payments nothing where invoices are not collected.

3. The start refuses invoicing without `contractFreeze.transactionRunner`, the transaction a
   cancellation is written on, and without a `SubscriptionContractRepository`, which a
   cancellation reads the contract lines of its discounts from. `SaaSiCatModule` passes the
   persistence bundle's; an application wiring `TenantBillingModule` itself passes its runner
   there.

- **A `SubscriptionInvoiceRepository` of your own** writes `chainId` (the invoice's own id) and
  `chainStep` `0` on `issue`, and implements `holdChain` — the lock on the chain's first invoice,
  then the chain read (`subscriptionInvoiceChainOf`) —, `issueCancellation`, `findCancellation`
  and `findCancellationById`; `toSubscriptionInvoiceRecord` takes the cancellation a row is the
  cancellation invoice or the replacement of. It writes and reads a line's `correctsPosition`
  through `subscriptionInvoiceLineColumns` and `toSubscriptionInvoiceRecord`, which refuse a
  counter-entry's line naming no line and any other line naming one, and writes the lines of an
  invoice so that a line it names is there when the foreign key asks.
- **A `SubscriberPaymentRepository` of your own** counts nothing as owed on a cancelled invoice or
  a cancellation invoice (`owedByInvoice`), settles a payment on the invoice that stands in its
  chain, leaves a cancellation invoice uncredited, implements `sharesOf` and `moveShares`, and
  takes every credit a payment left before it opens an invoice on a reversal (`withdrawalParts`
  takes a list; `ReversalWithdrawal.credit` is `credits`). A cover it lifts is taken as a withdrawal
  of the covered payment would take it without that credit, as everything stands then
  (`SC-PRIC-090`, which supersedes `SC-PRIC-088`): that payment's credits first, then the other open
  credits for its invoices as the withdrawal lifting it left them — so that withdrawal is written
  first —, then what it still settles of them, and a case for the rest, the covered reversal's
  `fromCredit` growing by what it took of its payment's credits. `LiftedCover` says so: it names
  `credits`, `covering`, `invoices`, `unmatched` and `case` where it named one `invoiceId`. A
  give-back covers what a reversal's cases hold beyond its `reinstatedToCases` and adds what it
  covered there, rather than counting every earlier give-back as having covered the cases: a case
  can be opened after one (`subscriberReversalColumns` writes it as `0`).
- **An `InvoiceCollectionRepository` of your own** takes the chain's turn wherever it took the
  invoice's, collects no invoice of a chain while an attempt for one of them is unresolved, and
  none with a payment method one of the chain's payments was reversed on. It writes an attempt
  for what the invoice still owes, read in that turn: `NewInvoiceCollection` and
  `PlannedInvoiceCollection` no longer carry `amount`, and `invoiceCollectionColumns` and
  `plannedCollectionColumns` take it as their third argument.
- **A persistence contract harness** runs the cancellation scenarios with the gaps it declares;
  empty `subscription_invoice_cancellations` between scenarios with the invoices.
- **A renderer of your own** states `paidOnIssue` on a replacement: what was paid (BT-113) and the
  amount due less it, as `zugferdInvoiceRenderer()` does, and on a counter-entry's line the line it
  corrects; `@saasicat/tax-de`'s check refuses a
  document whose prepaid amount or amount due is not what the invoice records.
- **A mail port of your own** sends each invoice to `InvoiceMail.to` as it is given — for a
  cancellation invoice and its replacement, the address given with the cancellation where one was
  — and each notice to `InvoiceNoticeMail.to`, which for a notice about such a replacement is that
  address too. Neither is written onto the record.
- **A CLI of your own** registers `InvoiceCancelCliFlow`, `InvoicesCommands` and
  `InvoicesCancelCommand` from `@saasicat/cli` where invoices are issued
  ([Extend your CLI](extend-your-cli.md)).
- **An application that wires `TenantBillingModule` itself** mounts the routes with
  `InvoiceCancellationModule.forRoot({ guards, imports })`, importing its admin resources module
  and the tenant billing module it built. `InvoiceCancellationPlan` names `reason` and `deliverTo`
  as they are recorded; the service settles both and the corrections before anything else.
  `InvoiceCancellationPlan` and `CancelledInvoice` carry `lines`, what each charge line stands at
  and becomes, net, in the invoice's currency, and `counterEntries`; their `replacement` is `null`
  where nothing is owed any more, and `invoiceCancellationAudit` then names `replacementNumber` as
  `null`. A global `ValidationPipe` with `whitelist` keeps `lines`: `CancelInvoiceDto` declares
  them, each an `InvoiceLineOwedDto`.
- **An application that words refusals itself** adds `SUBSCRIPTION_INVOICE_ALREADY_CANCELLED`,
  `SUBSCRIPTION_INVOICE_NOT_YET_ARCHIVED`, `SUBSCRIPTION_INVOICE_IS_CANCELLATION`,
  `SUBSCRIPTION_INVOICE_STATES_A_CREDIT`, `SUBSCRIPTION_INVOICE_NO_DELIVERY_ADDRESS`,
  `SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID`,
  `SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID`, `SUBSCRIPTION_INVOICE_LINE_UNKNOWN`,
  `SUBSCRIPTION_INVOICE_LINE_NAMED_TWICE`, `SUBSCRIPTION_INVOICE_LINE_NOT_CORRECTABLE`,
  `SUBSCRIPTION_INVOICE_LINE_OWED_INVALID` and `SUBSCRIPTION_INVOICE_CORRECTION_LEAVES_A_CREDIT`,
  and labels the audit action
  `SUBSCRIPTION_INVOICE_CANCELLED`. The audit
  entry `SUBSCRIBER_REVERSAL_RECORDED` names `credits`, every credit of the payment it took from,
  where it named one `credit`, and each of its `uncovered` as `LiftedCover` does, the case by its
  `caseId`; what a lifted cover met that matched nothing is a `SUBSCRIBER_REVERSAL_UNMATCHED` of
  the reversal it covered.

### A correction in the journal names what it corrects

A charge is never edited (`SC-PRIC-020`): where a cancelled invoice asked for a charge that was not
owed, or not in full, a counter-entry says so — a charge of origin `correction` that names the
charge it corrects, the invoice that charge stood on and the reason, and moves that charge towards
nothing: it takes an amount off a charge that asks for one, and gives back part of a discount that
follows it (`counterEntryOf` in `@saasicat/core`). Only that cancellation writes one, and only its
replacement invoices it: the invoice run never does (`SC-PRIC-096`).

1. Take fragment 15 as it ships now: `SubscriberLedgerEntry` gains `correctsChargeId`,
   `correctedInvoiceId` and `correctionReason`, and the relation `corrects` / `correctedBy`.
2. Run the migration once, **before** `db push`, after the one that created the journal:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-the-journal-names-what-a-correction-corrects.postgres.sql
    ```

    It adds the three columns, empty on every charge there is, their index and foreign key, and the
    check `subscriber_ledger_entries_correction_names_its_charge` that `constraints.postgres.sql`
    holds as well: a correction names all three, with a reason that says something, and moves its
    charge by an amount; no other charge names any. It refuses with a sentence where a `correction`
    row is already there that does not, which no release wrote. A second run leaves the database as
    the first one left it — the check is dropped and added again on every run, so a check of its
    name that asks for something else does not stay — and where there is no journal it does nothing.

- **A `SubscriberLedgerRepository` of your own** writes and reads the three columns through
  `subscriberChargeColumns` and `toSubscriberChargeRecord`, which refuse a correction without what
  it corrects, with a reason of blanks or with an amount of nothing, and any other charge with what
  a correction names. Before it writes, it reads the charges the corrections name
  (`correctedChargeIdsOf`) in the same transaction and hands them to
  `assertCorrectionsFitTheirCharges`, which refuses a correction that is not what `counterEntryOf`
  makes of its charge: one in another account, subscription, contract line, source, period or
  currency, one of a correction, or one moving its charge away from nothing or past it.
  `SubscriberChargeRecord` and `NewSubscriberCharge` carry `correction`, `null` on every charge but
  a correction.
- **A `SubscriptionInvoiceRepository` of your own** leaves a correction (`CORRECTION_ORIGIN`) out
  of `listSubscriptionsWithUninvoicedCharges` and `listUninvoicedCharges`.

### A contract records the notice period it was concluded with

A cancellation is judged by the days of notice the contract in force recorded when the subscriber
concluded or changed it (`SC-CANC-026`) — a successor the operator or the platform writes, for a
feature withdrawal, a refresh or a retirement's move, keeps the days of the contract it replaces —,
not by what `config/saas.yaml#tenantBilling.cancellationNoticeDays` names since: the confirmation a
subscriber keeps names the notice period, and a file changed later must not move the day a
cancellation lands. Without a contract in force — an installation that keeps
no contracts, or a subscription nothing was confirmed for — the file decides as before.

1. Take fragment 08 as it ships now: `SubscriptionContract` gains `cancellationNoticeDays`.
2. Run the migration once, **before** `db push`, after
   `1.0-a-contract-names-its-subscriber.postgres.sql`, with the two numbers your file names:

    ```bash
    psql "$DATABASE_URL" \
        -c "SET saasicat.cancellation_notice_days_monthly = 14" \
        -c "SET saasicat.cancellation_notice_days_yearly = 90" \
        -f node_modules/@saasicat/spec/sql/1.0-a-contract-records-its-notice-period.postgres.sql
    ```

    A migration runner of your own sets the two numbers the same way, with `SET` in the session
    before it runs the file, or through the environment of any libpq client:
    `PGOPTIONS="-c saasicat.cancellation_notice_days_monthly=14 -c saasicat.cancellation_notice_days_yearly=90"`.

    Each contract gets the days of its rhythm, read from its `priceSnapshot`; the column is then
    required, with the check `subscription_contracts_notice_is_days` that `constraints.postgres.sql`
    holds as well. It refuses with a sentence where contracts are there and either number is missing,
    where a number is no whole number of days or more than the column holds (2147483647), where a
    contract names no rhythm, and where row-level security hides contracts from the role it runs
    as — nothing is filled then. A second run needs neither number and leaves every contract as the
    first one left it; where there are no contracts yet, it needs neither either.

- **A `SubscriptionContractRepository` of your own** writes `cancellationNoticeDays` from
  `NewSubscriptionContractData` and reads it back through `toSubscriptionContractRecord`, which
  refuses a value that is no whole number of days of at least none.
- **`SubscriptionContractService`** records the days from the settings of `config/saas.yaml`, which
  `SaaSiCatModule` provides; an application that mounts `SubscriptionContractModule` by hand imports
  `PlanCatalogModule` too, or the start is refused with a sentence that says so.
- **An application that wires `TenantBillingModule` itself** and keeps contracts without
  `contractFreeze` — concluded from checkout offers, or written by `SubscriptionContractModule` —
  passes the contract store as `subscriptionContractRepository`: the module that writes the
  contracts is a sibling import whose exports never reach tenant billing, and without the store a
  cancellation reads the file's notice period over a contract that recorded another.
  `SaaSiCatModule` passes the one named for `subscriptionContract` or a checkout offer's
  conclusion, or else the bundle's.

### The terms are a version and a file

Every contract records the version of your terms and the days of notice the subscriber agreed to,
and when (`SC-CFG-038`, `SC-CANC-026`), and the start archives that version's PDF once, so the
confirmation a subscriber keeps (`SC-AUD-016`) names the terms they agreed to and hands them out as
they were. A change the subscriber makes reads both from the file at that moment. A change they
schedule records them when they schedule it, and the contract written when it takes effect records
those, unless they agreed to newer terms since. A successor the operator or the platform writes
without them — a feature withdrawal's reductions, a refresh, a retirement's move at its date —
keeps them from the contract it replaces. A changed file is a new version: the start refuses another
file under a version it has archived.

1. Add `TermsVersion` from `prisma-fragments/25-terms.prisma` to your schema, and take fragments 01,
   08 and 11 as they ship now: `SubscriptionContract` gains `termsVersion` and `agreedAt`,
   `Subscription` and `SubscriptionBundle` the columns in which a scheduled change, a scheduled
   add-on switch and a booking record what was agreed. Leave `TermsVersion` out and
   `saasicat schema check` lists it as not adopted; with `prismaPersistence()` or
   `drizzlePersistence()`, pass `notAdopted: ['TermsVersion']` and the bundle builds no archive —
   the file can then name no terms, and so no invoicing either.
2. Run the migration once, **before** `db push`:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-the-terms-are-a-version-and-a-file.postgres.sql
    ```

    It creates `terms_versions` with the two triggers that refuse every update, delete and truncate
    of it, which `db push` cannot create; adds `termsVersion` to the contracts, empty on every
    contract there is — no version was recorded before, and none is made up —, and `agreedAt`,
    filled with the moment each contract was written and then required; and adds the agreement
    columns to the subscriptions and the bookings, empty: a change scheduled before this release
    takes the file's when it lands. It refuses, and fills nothing, where row-level security hides
    contracts from the role it runs as. A second run changes nothing; a table it does not find is
    skipped with a notice.

3. Name the terms in `config/saas.yaml`, the PDF beside the file or by an absolute path — an
   absolute one where the settings are handed in as code:

    ```yaml
    terms:
        version: '2026-10'
        file: agb-2026-10.pdf
    ```

    A version is letters, digits, `.`, `-` and `_`, at most 32 characters; quote it where YAML would
    read it as a number, which the schema refuses. `invoicing` requires the block. To publish new
    terms, put the new PDF beside the old one and name its version; the old one stays archived for
    the contracts that recorded it.

4. The start archives a version it has not archived before, and refuses a version no file could be
   called, a file it cannot read or that is no PDF, a relative file where the settings came from
   code, terms without an archive, an archive whose triggers are missing or disabled, and another
   file under a version already archived.
5. Keep `terms_versions` in every backup, for as long as a contract that names one of its versions
   is kept.

- **An application that wires the contract modules by hand** — `SubscriptionContractModule`, a
  checkout offer's conclusion, `tenantBilling.contractFreeze` — and names `terms` imports
  `TermsModule.forRoot({ archive })` as well; `SaaSiCatModule` does. Without it contracts do not
  start, since they would record a version nothing archived.
- **A `SubscriptionContractRepository` of your own** writes `termsVersion` and `agreedAt` from
  `NewSubscriptionContractData` and reads them back through `toSubscriptionContractRecord`, which
  refuses a value no version could be called and a moment that is none.
- **A `TenantSubscriptionWritePort` of your own** stores `ScheduledPlanChangeInput.pendingAgreement`
  with the change (`pendingAgreementColumns`) and clears it with it: `NO_SCHEDULED_CHANGE` holds the
  three columns. **A `SubscriptionUsagePort` of your own** reads it back as `pendingAgreement`
  through `toContractAgreement`; without it, a scheduled change takes the file's when it lands.
- **A `SubscriptionBundleRepository` of your own** stores `CreateSubscriptionBundleData.agreement`
  (`bookingAgreementColumns`) and, where it schedules switches, the `agreement` of `scheduleVersion`
  (`pendingAgreementColumns`), clears it in `unscheduleVersion`, and reads both back through
  `toSubscriptionBundleRecord`.
- **An application that writes a successor itself** through
  `SubscriptionContractService.writeSuccessor` passes `agreement: 'kept'` where the operator or the
  platform writes it without the subscriber — it then keeps the version of the terms and the days
  of notice of the contract it replaces, and is refused in another rhythm —, or the
  `ContractAgreement` a change recorded when it was scheduled. A `RetirementContractTerms` names
  its `kind` — `move` at the retirement's date, which keeps them, or the `switch` the subscriber
  took —, and a `ContractFreezePort` of your own receives `AgreedChangeContractTerms`.
- **A `TermsArchivePort` of your own** keeps the versions in storage of your choice: it stores a
  version once, takes the same checksum again as the same write, refuses another one with
  `termsVersionChanged` (`TERMS_VERSION_CHANGED`), and says in `protectionProblem()` why it would
  let a version be changed or removed. Pass it as `adapters.termsArchive`.
- **A persistence contract harness** gains the `termsArchive` member; a harness without it declares
  `gaps: ['termsArchive']`. Empty `terms_versions` between scenarios. A test database that ran the
  migration refuses that `TRUNCATE`; build it from `reference-schema.postgres.sql`, which has no
  triggers.
- **An application that words refusals itself** adds `TERMS_VERSION_CHANGED`.

### Every contract is confirmed to its subscriber

A contract written from this release on gives its subscriber a confirmation to keep (`SC-AUD-016`):
rendered from the contract, archived write-once like an invoice's document, and mailed to the
invoice email with the terms of the version the contract records attached. A contract written
before is not confirmed. Confirmations go with invoices: the start refuses invoicing without them.

1. Add `ContractConfirmation` and `ContractConfirmationArchive` from
   `prisma-fragments/26-contract-confirmation.prisma` to your schema, and take fragment 08 as it
   ships now: `SubscriptionContract` gains `confirmationDue` and the back-relations. The column
   is false by default, so `db push` leaves every contract already there unconfirmed; the
   repositories write it true on every contract they create from now on.
2. Run the migration once, **after** `db push`:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-contract-confirmation-is-archived.postgres.sql
    ```

    It creates the two tables of the confirmations, where they are missing, and the triggers that
    refuse every update, delete and truncate of the archive, which `db push` cannot create. It does
    nothing on a second run, nor on a database without contracts.

3. Pass the renderer beside the invoices; `SaaSiCatModule` takes the record and the archive from
   the persistence bundle:

    ```ts
    import { contractConfirmationRenderer } from '@saasicat/invoice-zugferd';

    invoices: {
        // … as before
        confirmations: { renderer: contractConfirmationRenderer() },
    },
    ```

4. Add `deliverConfirmation({ contract, to, documents })` to your `InvoiceMailPort`: it sends the
   confirmation, and the terms where the contract records a version, as the attachments it is
   handed.
5. The start refuses invoicing without the renderer, without the record or the archive, and beside
   an archive whose triggers are missing or disabled. Keep `contract_confirmation_archive` in every
   backup, for as long as the contracts it confirms are kept.

- **An application that wires `TenantBillingModule` itself** passes
  `chargeJournal.invoices.confirmations` with `renderer`, `repository` and `archive` —
  `persistence.entitlement.contractConfirmationRepository` and `contractConfirmationArchive` — and
  `InvoiceDocumentModule.forRoot({ guards, imports, confirmations: true })` mounts the operator's
  download at `GET admin/contracts/:id/confirmation` and the read of a tenant's contracts at
  `GET admin/tenants/:slug/contracts`; its `imports` then bring the administration's
  `AdminResourcesService` and the `RlsBypassPort` as well, which the read finds the tenant through.
- **A scheduler of your own** (`invoices.includeCron: false`) calls
  `ContractConfirmationService.archiveDue(now)` and then `deliverDue()` beside the invoices' steps.
- **A `SubscriptionContractRepository` of your own** writes `confirmationDue` true on every contract
  it creates — the column's default is false, for the contracts written before —, and a
  **`ContractConfirmationRepository` of your own** lists only the contracts that are due one, and
  answers `listStandings` with whether each contract asked for is due one and where its
  confirmation stands. The
  persistence contract holds both: a contract created through the repository is due a
  confirmation.
- **A persistence contract harness** gains the `contractConfirmationRepository` and
  `contractConfirmationArchive` members and the seed `markContractWrittenBeforeConfirmations`; a
  harness without them declares `gaps: ['contractConfirmations', 'contractConfirmationArchive']`.
  Empty `contract_confirmations` and `contract_confirmation_archive` between scenarios.
- **The administration** shows a tenant's contracts with where each confirmation stands, and
  downloads an archived confirmation and an invoice's archived document beside the tenant, where
  the manifest announces `contracts.read` and `invoices.read` — an invoice's once its document is
  archived, which `AdminTenantInvoice.documentArchived` says. **A `SubscriptionInvoiceRepository`
  of your own** answers `listArchivedDocuments(invoiceIds)` with those whose document the archive
  confirmed. **An `HttpClient` of your own**
  handles `binary: true` and gives its responses `bytes()`, the body as it arrived; without it the
  downloads say so, and every other request works as before. Both shipped clients have it.
- **An application that words refusals itself** adds `CONTRACT_CONFIRMATION_CHANGED`,
  `CONTRACT_CONFIRMATION_MISMATCH`, `CONTRACT_CONFIRMATION_NOT_ARCHIVED`,
  `CONTRACT_CONFIRMATION_PARTIES_UNCONFIRMED`, `CONTRACT_CONFIRMATION_NO_INVOICE_EMAIL` and
  `CONTRACT_CONFIRMATION_TERMS_NOT_ARCHIVED`.

### A subscriber has a record of its own

Everything the operator reads about a subscriber now stands in its record, reached by the
subscriber rather than through its tenant, so it stays reachable once the tenant is gone
(`SC-ADM-021`, `SC-ADM-036`). The administration gains a page of subscribers — searched by a
customer number, a legal name or a VAT number, and narrowed to those without a live tenant — and
each one's record: its master data and corrections, every tenant it was linked to, its charges,
credits, invoices with their cancellation, and contracts. The tenant's page keeps a card that names
the subscriber and leads into its record.

- **The routes moved.** Collections are keyed by the subscriber's id, a single invoice by its own,
  and the routes keyed by a tenant's slug are gone; nothing else answers them.

    | before                                                              | after                                                  |
    | ------------------------------------------------------------------- | ------------------------------------------------------ |
    | `GET admin/tenants/:slug/charges`                                   | `GET admin/subscribers/:id/charges`                    |
    | `GET admin/tenants/:slug/credits`                                   | `GET admin/subscribers/:id/credits`                    |
    | `POST admin/tenants/:slug/credits/:creditId/payouts`                | `POST admin/subscribers/:id/credits/:creditId/payouts` |
    | `GET admin/tenants/:slug/payments`                                  | `GET admin/subscribers/:id/payments`                   |
    | `GET admin/tenants/:slug/contracts`                                 | `GET admin/subscribers/:id/contracts`                  |
    | `GET admin/tenants/:slug/subscriber/history`                        | `GET admin/subscribers/:id/history`                    |
    | `POST admin/tenants/:slug/subscriber/identity`                      | `POST admin/subscribers/:id/identity`                  |
    | `POST admin/tenants/:slug/subscriber/business-status`               | `POST admin/subscribers/:id/business-status`           |
    | `POST admin/tenants/:slug/subscriber/vat-id-check`                  | `POST admin/subscribers/:id/vat-id-check`              |
    | `GET admin/tenants/:slug/invoices/:invoiceId`                       | `GET admin/invoices/:invoiceId`                        |
    | `POST admin/tenants/:slug/invoices/:invoiceId/cancellation/preview` | `POST admin/invoices/:invoiceId/cancellation/preview`  |
    | `POST admin/tenants/:slug/invoices/:invoiceId/cancellation`         | `POST admin/invoices/:invoiceId/cancellation`          |

    `GET admin/tenants/:slug/subscriber` stays, for the card, and `GET admin/subscribers` and
    `GET admin/subscribers/:id` are new. A screen of your own that called the old routes calls the
    new ones; the shipped administration already does.

- **A deletion of a tenant closes its subscriber's link.** A subscriber has no live tenant only once
  `subscriber_tenants.unlinkedAt` is set; the record names a tenant your application no longer has
  as such and does not read the link as ended. The platform's deletion of a tenant closes it
  ([A tenant is deleted on its day through your erasers](#a-tenant-is-deleted-on-its-day-through-your-erasers)).
- **An `AdminResourcesPort` of your own** implements `findTenantsByIds(tenantIds)`: the tenants
  among them your application still has, soft-deleted ones included, in one read. The shipped
  `PrismaAdminResourcesAdapter` does.
- **A `SubscriberRepository` of your own** implements `search` and `listTenantLinks`; **a
  `SubscriberLedgerRepository` of your own** `listBySubscriber`; **a `SubscriptionContractRepository`
  of your own** takes `subscriberId` in its `list` filter. A repository that extends a shipped one
  inherits all of them. **A persistence contract harness** gains the seed `closeTenantLink`, or
  declares `closedTenantLinkSeed` among its gaps.
- **The `@saasicat/ui-vue` names follow.** `subscribersResource` holds the subscriber's operations
  that `tenantsResource` held — `charges`, `credits`, `recordPayout`, `payments`, `contracts`,
  `contractConfirmation`, `invoiceDocument`, `invoice`, `previewInvoiceCancellation`,
  `cancelInvoice`, and the corrections as `history`, `correctIdentity`, `changeBusinessStatus` and
  `checkVatId` —, keyed by the subscriber's or the invoice's id. `useTenantAccount`,
  `useTenantCredits`, `useTenantPayments`, `useTenantContracts` and `useTenantDownloads` are
  `useSubscriberAccount`, `useSubscriberCredits`, `useSubscriberPayments`, `useSubscriberContracts`
  and `useSubscriberDownloads`; `useInvoiceCancellation` takes no tenant. The answers are named
  after the subscriber too: `AdminSubscriberPayments`, `AdminSubscriberInvoice`,
  `AdminSubscriberContracts` and `AdminSubscriberContract`, and `AdminSubscriberCorrected` answers
  an `AdminSubscriberStanding`. An account always names its holder now.
- **An application that overrides texts** moves the record's messages from the `tenants` namespace
  to `subscribers`: `charges`, `credits`, `payments`, `contracts` and `subscriber`.
- **The record's contracts open into what each froze** — a timeline per tenant, and a contract's
  lines, invoices and confirmation at `GET admin/subscribers/:id/contracts/:contractId`
  (`SC-ADM-041`). Nothing is to be wired: where a line came from is asked of the catalogue's own
  plan and bundle repositories. `AdminSubscriberContract` gains `tenantId`, `firstDay`, `lastDay`,
  `neverInForce`, `plan`, `bundles`, `minimumTermUntil` and `change`; a fixture of your own that
  builds one adds them. An application that overrides the `contracts` texts finds the old table's
  `column…` entries gone and the timeline's and the dossier's beside the rest.

### A tenant reads its invoices

The tenant's routes gain `GET /billing/invoices` (fifty a page, the newest first, `?after=`),
`GET /billing/invoices/:id/document`, `GET /billing/contracts` and
`GET /billing/contracts/:id/confirmation`, mounted where invoices are issued, behind the tenant's
authentication and the billing permission. They list every invoice of the session's tenant's
subscriber, an earlier tenant's joined into it included (`SC-PRIC-097`), and answer another
subscriber's invoice or contract `404`.

- **`payments.billingPermissionGuards` moved to `tenantBilling.billingPermissionGuards`.** The
  permission governs the whole billing area, and invoices are issued without a payment gateway.
  The start refuses the old key with a sentence saying where it went; move the guards and delete
  them under `payments`.
- **Under row-level security**, these reads run inside `RlsBypassPort`, by the subscriber's id: an
  earlier tenant's invoices keep that tenant's id after a join (`SC-SEC-022`). Nothing to wire
  where the port is bound.
- **`TenantBillingSection` lists them**, under "Invoices for your subscription" with the issuer
  beneath, each with where it stands, its links to the invoices a cancellation ties it to, and its
  document once archived ("Document follows" until then), and the contract confirmations beside
  them (`SC-UI-022`, `SC-UI-024`). It now **requires `formatDate` and `formatCurrency`**, as
  `TenantPlanSection` does; pass the same two. `useTenantInvoices` in `@saasicat/ui-vue` is the
  composable behind it, for a page of your own. The sentences are catalogue keys
  (`invoicesTitle`, `invoicesIssuedBy`, `invoicePayment…`, `confirmation…`) an application can
  override.

### A tenant reads its account

The tenant's routes gain `GET /billing/account`, mounted beside the invoices and behind the billing
permission like them: per currency, what the subscriber's invoices still owe and of that what is
overdue, and beside it — never set off against it — the credit to be refunded (`SC-PRIC-049`). It is
read from the standings the invoice list shows, so the two never disagree; charges on no invoice yet
are not in it. The rule is `tenantAccountOf` in `@saasicat/core`. Nothing is to be wired: it reads
what the invoice list reads.

- **`TenantBillingSection` shows it at the top**, above the invoices: "Open: …, of that overdue: …"
  and "Credit: …, to be refunded", one line each, and "Nothing is open." where that is so.
  `useTenantAccount` in `@saasicat/ui-vue` is the composable behind it, for a page of your own. The
  sentences are the catalogue keys `accountTitle`, `accountOwed`, `accountOwedOverdue`,
  `accountCredit`, `accountNothingOpen` and `accountLoadFailed`.
- **`formatCurrency` is handed each amount's currency**, ISO 4217, as its second argument — the
  account's and the invoices' alike, since an installation may bill in more than one. A formatter
  that writes a symbol takes it from there; one that takes only the amount keeps working, and writes
  every amount in the currency it knows.
- **A test of your own** that lists the requests the billing section makes finds
  `GET /billing/account` among them.

### Every user of a tenant sees what a change would cost

A plan change's preview (`POST /billing/plan/preview`) and an end at once's
(`GET /billing/feature-withdrawals/:id/end` and `…/bookings/:subscriptionBundleId/end`) no longer
ask for the tenant's administrator: every signed-in user of the tenant reads them, as they read the
plan, the usage and an add-on's preview already (`SC-ADM-026`). Making the change still asks for the
administrator, and is refused `403` with `TENANT_ADMIN_REQUIRED` otherwise. The previews say which
of the two their reader is, by the rule that refusal is made by: `mayChange` on a plan change's and
on an add-on's (`POST /billing/subscription-bundles/preview`, booking and cancelling alike), `mayEnd`
on an end at once's.

- **`PlanChangeWizard`** stops at the preview where `mayChange` is `false`, and says there that the
  change is made by the account's administration, rather than leading its reader on to a refusal.
  The dialog of an end at once does the same where `mayEnd` is `false`, and the add-on dialog where
  its preview's `mayChange` is. Where the field is absent, as from a server before this release, all
  three go on as they did. The sentences are the catalogue keys `wizardChangedByAdministration`,
  `endAtOnceByAdministration` and `bundlePreviewByAdministration`.
- **The actions without a preview** — cancelling the subscription, reinstating an add-on, taking a
  newer version of the plan or of an add-on, and switching away from a retired one — are not shown
  to a user who may not make them. `GET /billing/usage` answers `mayChange` for them, by the same
  rule, and `TenantPlanSection` and `MySubscriptionBundlesPage` say once instead that the
  account's administration makes changes to the subscription (`subscriptionChangesByAdministration`;
  an empty add-ons page says `myBundlesEmpty` without the way to book). `MySubscriptionBundlesPage`
  reads it with `useTenantSubscriptionBundles`' new `readMayChange()`, one `GET /billing/usage`
  when it mounts; where the read fails or the field is absent, the actions stay as they were.
- **A test of your own** that expects a user who is not the administrator to be refused the preview
  now finds it answered, with `mayChange: false` or `mayEnd: false`; one that compares an add-on's
  preview whole finds `mayChange` in it.

### Each invoice in the record says where its payment stands

`GET admin/subscribers/:id/payments` answers each invoice with `replacedBy`, the replacement that
took the place of an invoice cancelled, and `payment`, where its payment stands (`SC-ADM-051`):
`open` or `reversed` with what it still owes and whether it is overdue, `paid` and `refunded` with
the day, `to-be-refunded` with what its credit still holds — every day the installation's. It is
`null` for an invoice cancelled, a cancellation invoice and an invoice of nothing. The record shows
it in a column of its own. The rule is `invoiceStandingsOf` in `@saasicat/core`, read from the
invoices, their settlements and the subscriber's credits.

- **`invoiceStandingOf`** names the replacement as well: its messages take `replacedBy` beside the
  three they took. `invoicePaymentOf` words the payment, with the page's own way of writing a day
  and an amount; both read the catalogue's `subscribers.payments`.
- **A test of your own that builds an `AdminSubscriberInvoice`** adds `replacedBy` and `payment`.

### An operator reads the register of every invoice

The administration gains a standard page `invoices` (`/admin/invoices`): every invoice issued in the
months picked, whichever tenant it was for, with its sums per month, currency, tax treatment and
rate, and the cancellation offered from its row as from the subscriber's record (`SC-ADM-042`). It
is served and announced where the invoices' documents are, under `invoices.read`, at
`GET admin/invoices` and `GET admin/invoice-totals` — which, like every operator page about
invoicing, needs `adminResources`; an application that keeps tenant, user, audit or subscription
routes of its own turns it on without its controller
([what the operator's side needs](wire-the-backend.md#what-the-operators-side-needs)). Beyond
that, nothing is to be wired for it, with three exceptions:

- **A `SubscriptionInvoiceRepository` of your own** implements `listIssued`, `listIssuedAmounts` and
  `findByNumber`; one that extends a shipped repository inherits them. The persistence contract
  holds all three.
- **`InvoiceCancellationService.invoiceIdNumbered(tenantId, number)`** is
  `invoiceNumbered(number)`, which answers the invoice's id with the tenant it was issued for: a
  number is unique across the installation. `<app> invoices cancel` takes `--invoice` alone;
  `--tenant` stays, and refuses an invoice issued for another tenant with `INVOICE_TENANT_MISMATCH`.
  A script that passes both keeps working.
- **An application that overrides texts** finds `subscribers.payments.cancelDialog.taxTreatment` at
  `subscribers.payments.taxTreatment`, where the register reads it too, and the register's own texts
  in the new namespace `invoices`. An admin shell that lists its pages by hand adds the page.

### An operator reads the open items

The administration gains a standard page `openItems` (`/admin/open-items`): every invoice that still
owes something and every credit the operator still owes, across every tenant, with their totals per
currency, a credit paid out from its row (`SC-ADM-044`). It is served and announced where the
subscribers' credits are, under `payments.read`, at `GET admin/open-items`, `GET admin/open-credits`
and `GET admin/open-item-totals`. Nothing is stored for it, so there is no migration. A repository of
your own adds the reads; one that extends a shipped repository inherits them, and the persistence
contract holds them:

- **`SubscriberPaymentRepository`**: `listOpenInvoices`, `listOpenCredits` and `openItemTotals`,
  each reading what is owed by the signed sums `owedByInvoice` and `openOfCredit` compute.
- **`SubscriptionInvoiceRepository`** and **`SubscriberRepository`**: `findByIds`.
- **`InvoiceCollectionRepository`**: `listByInvoices`.
- **`SubscriberPaymentMethodRepository`**: `findByIds`, a replaced payment method included. An
  invoice is shown as collected with the payment method its latest attempt charged, which is the
  subscriber's replacement where it gave one after the invoice was issued. The open items read it
  across tenants, so an implementation with a row-level policy of its own reads it the way it reads
  the gateway's callbacks.

An admin shell that lists its pages by hand adds the page. A persistence contract harness of your
own is held, after every scenario, to open items that agree with the rule.

### An operator reads the contract register

The administration gains a standard page `contracts` (`/admin/contracts`): every contract of the
installation, a former subscriber's and a deleted tenant's included, the latest start first,
narrowed to where the contracts stand on a day (`SC-ADM-045`, `SC-ADM-046`). It is served and
announced where a subscriber's contracts are, under `contracts.read`, at `GET admin/contracts`.
Nothing is stored for it, so there is no migration.

- **`SubscriptionContractRepository`**: `listRegister({ window, limit, after })`, the contracts a
  `ContractRegisterWindow` holds, the latest start first. A repository of your own adds it; one that
  extends a shipped repository inherits it, and so does `FakeSubscriptionContractRepository`.
  `contractInsideWindow` says what a window holds, for a store that keeps its contracts in memory.
- **A link into the record** opens a contract: `/admin/subscribers/:id?contract=<id>`.
  `useContractDossier` gains `open(contractId)`.
- **The subscriptions page** shows a subtitle of its own where you pass none: the current state per
  tenant, and where the register is served a pointer to it. A `subtitle` you pass still wins.

An admin shell that lists its pages by hand adds the page. A persistence contract harness of your
own is held, after every scenario, to a register that agrees with the rule.

### An operator exports the invoice register for a tax advisor

The invoices page gains an "Export" button, and the platform `GET admin/invoice-export`: the
invoices of the months picked as of a moment, with their lines and the settlements against them, as
one ZIP whose bytes repeat for the same months, moment and language (`SC-ADM-043`, `SC-ADM-047`).
It is served where the register is, and nothing is stored for it, so there is no migration.

- **`SubscriptionInvoiceRepository`**: `listCancellations(invoiceIds)` and
  `findDocuments(invoiceIds)`. **`SubscriberPaymentRepository`**: `listSettlements(invoiceIds)`,
  each settlement with the payment it settles from and the reversal it records. A repository of your
  own adds them; one that extends a shipped repository inherits them, and the persistence contract
  holds them. The export reads them across tenants, inside `RlsBypassPort`.
- **The command line**: `<app> invoices export` is new. A CLI module registers
  `InvoiceExportCliFlow` and `InvoicesExportCommand` beside the cancellation's providers, and
  `<app> invoices` alone now names both sub-commands.
- **The audit log** gains `SUBSCRIPTION_INVOICES_EXPORTED`, labelled in the manifest. An export is
  handed over only once it is recorded, so an `InvoiceDocumentModule` wired by hand needs
  `AdminAuditService` in scope — the `AdminModule` `SaaSiCatModule` composes provides it.
- **`LOCAL_MOMENT_PATTERN`, `isLocalMoment`, `localMomentInZone` and `firstMomentInZone`** are new in
  `@saasicat/core`, and `@saasicat/spec` exports `invoiceExportSchema`.

### Every day the administration shows is a day of the installation

The administration showed a moment as the UTC day its ISO text begins with on some pages and as the
browser's day on others, so an attempt sent at 00:30 in Berlin read as the day before, and two
operators in two zones read two days (`SC-ADM-048`). It now reads every day in the installation's
zone, which the manifest names as `timeZone` from `config/saas.yaml`; nothing is stored or migrated.
The pages read it through `manifestGuard.getManifest`: an app that passes none shows UTC days.

- **What a page shows changes** where a moment falls near midnight, and where an end is shown: a
  period, a trial or a minimum term that ends at midnight is shown with its last day, 30 November
  rather than 1 December.
- **`formatDay` writes a calendar day only.** Called with an ISO moment it read the UTC day off it;
  now it answers `Invalid Date`. Say which day is meant: `formatMomentDay`, `formatLastDayBefore` or
  `formatStoredDay`, or `useInstallationDays()` in a component. `formatShortDay` writes a day in the
  short form the lists use.
- **`AdminManifest` gains `timeZone`**, optional; the manifest's hash changes with it, so a pinned
  `manifest hash` moves once.
- **Your pilot routes hand `pilotEndsAt` back as the picked day's UTC midnight**, which is what
  `new Date(endsAt)` makes of the `YYYY-MM-DD` the dialogs send. The pilots list showed that
  moment as the browser's day, the day before west of Greenwich; it now shows the day it begins
  with. An end stored at your own zone's midnight shows as the day before east of Greenwich.
- **`promoCodes.timeZone` stays**: it names the zone a promo day is stored in (`SC-PROMO-031`).
- **A refusal names its days as the interface writes days.** A refusal says which of its values are
  days (`dayParams`), and `adminErrorMessage(err, messages, intlLocale)` writes those with
  `formatDay`; its third argument is new and required. `useAdminErrorText()` gives a page or a
  composable the function with the catalogue and the locale bound — what the shipped pages use. A
  plan's end that lies in the past is named as the day the operator picked rather than a timestamp
  (`PLAN_TERMINATE_DATE_NOT_FUTURE`), and a case closed already as the day it was closed on in the
  installation's zone (`SUBSCRIBER_RECONCILIATION_CASE_CLOSED`).

### Every day a tenant is shown is a day of the installation

The tenant's pages wrote a moment as the browser's day, so a booking made at 00:30 in Berlin read as
the day before in New York, and an end at midnight read as the day after the last one it covers
(`SC-UI-028`). The server now hands out, beside each moment a tenant is shown as a day, its days in
the installation's zone — `until`, the last day of what the moment ends, and `from`, the first of
what it begins — and the pages write those. This covers the add-on bookings (every answer of
`billing/subscription-bundles` that carries one), an add-on's preview, the version offers of a plan
and of an add-on together with what taking one answers, the plan itself: `billing/usage`, a plan
change's preview and what scheduling one answers, and a cancellation declared — and the withdrawn
features: the marks in `billing/feature-registry`, the withdrawals in `billing/feature-withdrawals`
and ending at once. A refusal that names a day names it in the installation's zone as well.

- **What a page shows changes** where a moment falls near midnight, and where an end is shown: an
  add-on's minimum term, a trial, a cancellation and a preview's first period name the last day they
  cover, 30 November rather than 1 December.
- **The answers gain fields; nothing is removed.** A booking carries `startedDays`,
  `minimumTermEndsDays`, `canceledDays`, `canceledEffectiveDays`, `currentPeriodEndDays` and
  `pendingVersionEffectiveDays`, its retirement notice `effectiveDays`; a booking's preview
  `firstPeriodEndDays`, `minimumTermEndsDays` and `endsWithPlanDays`, a cancellation's
  `effectiveDays`; an offer and what taking it answers `takesEffectDays`. `billing/usage` carries
  `trialEndsDays`, `startedDays`, `currentPeriodStartDays`, `currentPeriodEndDays`,
  `pendingEffectiveDays`, `canceledDays`, `canceledEffectiveDays` and `packageSnapshotCapturedDays`,
  `pilotEndsDay` — the day that was picked, the same in every zone — the days of `cancellation`
  (`effectiveDays`, `termEndsDays`, `noticeDeadlineDays`) and `effectiveDays` on a retirement on its
  way; a plan change's preview `effectiveDays` and `projectedTrialEndsDays`, a change scheduled
  `pendingEffectiveDays`, and a cancellation declared the days of its four moments. Each mark in
  `withdrawn` of `billing/feature-registry` carries `effectiveFromDays` and `liftedFromDays`, a
  withdrawal in `billing/feature-withdrawals` the same and `fromChangeDays` on each line, and what
  ending at once previews and answers `endsDays`. A screen of your own reads `from` where it says
  "since" or "from", and `until` where it says "until" or "ends".
- **The plan-change wizard's sentences take both sides.** Where a sentence says what stays unchanged
  until the change, it takes `{lastDay}`, the last day before it; `{date}` stays the first day it
  applies. A catalogue override that still writes `{date}` there goes on getting the first day.
- **English names an ending day as the last one that runs.** "Cancel at the end of …", "takes
  effect only at the end of …", "Cancellation takes effect at the end of" and "Canceled, runs
  until" replace the "as of" and "effective" wordings, and an ended subscription "has been over
  since" the first day it no longer ran. An override of these keys is unaffected.
- **Four components take a day instead of a moment.** `TenantPlanCardHeader` takes `billsAgain` in
  place of `nextBillingDate`, `VersionRetiredCard` `nextPeriodStartDay` in place of
  `nextPeriodStart`, `PlanChangeWizard` `trialEndsDays` in place of `trialEndsAt`, and
  `PackageSnapshotPanel` an optional `capturedDays`. `TenantPlanSection` passes them; only a page
  that mounts one of them on its own changes.
- **`provideWithdrawnFeatures` keeps its signature**, and the `formatDate` you hand it is handed a day
  like every other tenant formatter (below). A test of your own that builds a mark for
  `WithdrawnFeatureMark` gives it `effectiveFromDays` and `liftedFromDays`; without them the mark
  writes a dash, as it does for a server that names no days yet.
- **A refusal says which of its values are days** (`dayParams` beside `params`, on a refusal and on
  each blocker of a plan change or add-on preview), and the tenant pages write exactly those with
  your `formatDate`. An application that words refusals itself writes the named values the same way
  — `writeDayParams` from `@saasicat/core` does it — rather than guessing from a value's shape.
  `refusalMessage` and `issueSentence` from `@saasicat/ui-vue-tenant/refusal-of.js` take your
  `formatDate` as their third argument.
- **A store's refusal names the installation's day as well.** A store knows no zone, so
  `noActivePlanVersion` names its day in UTC and carries the moment behind it (`dayMoments`, the
  fifth argument of `PersistenceRefusal`); the platform answers it with the installation's day
  (`refusalBodyIn`). A `TenantSubscriptionWritePort` of your own that builds the refusal with
  `noActivePlanVersion` gets this as it is; one that constructs a `PersistenceRefusal` naming a day
  by hand passes the moment.
- **Where a refusal's sentence means two days, it names both.** `{until}` in
  `BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE`, `BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN` and
  `RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW` stays the first day without the add-on, and `{date}` in
  `FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED` the day the cancellation lands; `{lastDay}`, the last day
  it still runs, is added, and the shipped sentences name the day they mean. An override keeps reading
  the day it read before; add `{lastDay}` where it says how long something still runs.
- **A retirement's last day to cancel without notice is the installation's day** (`SC-SUB-046`,
  `SC-BUN-066`): the last whole day before the date in the installation's zone, not in UTC. East of
  UTC, a term ending at local midnight now names one day later — the day a subscriber there reads as
  the day before; west of UTC it can name one day earlier — a term ending at UTC midnight on 1 July,
  20:00 on 30 June in New York, named 30 June and now names 29 June. Either way a cancellation
  without notice is accepted until the retirement takes effect, and a notice already sent keeps the
  day it named. If you call `retirementReach` or `bundleRetirementReach` from `@saasicat/nest`
  yourself, pass the installation's zone: `retirementReach(sub, toldAt, timeZone)`,
  `bundleRetirementReach(booking, sub, toldAt, timeZone, ahead)`. `sub` carries the
  `billingTimeZone` its row records, which its terms are counted in
  ([A billing window is counted in the installation's calendar](#a-billing-window-is-counted-in-the-installations-calendar)).
- **Your `formatDate` is handed noon of the named day in the viewer's zone**, so a formatter that
  reads an instant in the viewer's zone — `toLocaleDateString` without a `timeZone` — writes the
  named day wherever the viewer is. A formatter that names a zone of its own can write the day
  beside it; drop the zone.
- **The zone is `config/saas.yaml#timeZone`**, UTC where the file names none, as for the
  administration's days.

### A returning customer's subscriber is joined into the one it had

A customer whose tenant you deleted and who signs up again got a second subscriber, with a second
customer number and none of its history, and nothing could bring the two together (`SC-ADM-027`).
The operator now joins them, in the new subscriber's record or with `<app> subscribers join`:
everything the new one holds moves to the earlier one in one transaction (`SC-ADM-049`,
`SC-ADM-050`). Nothing changes until you turn it on with `subscriberJoins: true`. See
[Joining a returning customer's subscriber](wire-the-backend.md#joining-a-returning-customers-subscriber).

To offer it:

- **Adopt `SubscriberJoin`**: the model from `prisma-fragments/27-subscriber-join.prisma` and the two
  relation fields it adds to `Subscriber`. `saasicat schema check` names the model as not adopted
  until you do.
- **Run `sql/1.0-a-subscriber-is-joined.postgres.sql` after `db push`.**
- **Turn it on** with `subscriberJoins: true`. The start is then refused where a table a join moves
  is missing from the client or the database — name it in `notAdopted` — or lacks its trigger.
- **A CLI of your own** registers `SubscriberJoinCliFlow`, `SubscribersCommands` and
  `SubscribersJoinCommand` ([Extend your CLI](extend-your-cli.md)).
- **A persistence harness of your own** passes `subscriberJoinRepository` and applies the
  migration, or declares `subscriberJoins` among its gaps; with neither, the join scenarios fail as
  a part left out without being declared.
- **A row for a joined subscriber is refused by the database.** A job of yours that writes one —
  a charge, a payment method, a check of a VAT number — for a subscriber it read before a join
  fails once and writes at the earlier subscriber when it runs again.
- **A joined subscriber takes no change**: `SubscriberService.changeContact`, `correctIdentity`,
  `changeBusinessStatus` and `checkVatIdOf` refuse it with `SUBSCRIBER_JOINED` where joins are kept.
- **`FakeSubscriberJoinRepository`** in `@saasicat/nest/testing` joins over a
  `FakeSubscriberRepository` for tests without a database.

### The plan catalogue is read when it is asked for

`PLAN_CATALOG_TOKEN` is gone. It carried the whole catalogue, read once when the application
started, so a plan the operator published afterwards was unknown to everything that read it until
the next restart: a promo code for it was refused with `PLAN_MISMATCH`, a plan change to it with
`PLAN_NOT_IN_CATALOG`, and a contract frozen after a price change named the new version with the old
one's price. The catalogue is two tokens now, because its two halves move differently:

- **`PLAN_CATALOG_SETTINGS_TOKEN`** is a `PlanCatalogSettings`: the blocks of `config/saas.yaml` —
  app, currency, VAT rate, tenant billing, issuer, payments and the rest. They are fixed while the
  process runs. A class that reads only settings injects this one, and nothing else changes for it.
- **`PLAN_CATALOG_SOURCE_TOKEN`** is a `PlanCatalogSource`. `await source.current()` answers the
  settings with the plans and features as the database holds them at that moment. Read it once per
  operation and hand the value on, so every check of that operation sees the same plans. `findPlan`,
  `getPlanPriceNet`, `getPlanPriceGross` and `getMarketedPlans` take the value as before.

```ts
// before
constructor(@Inject(PLAN_CATALOG_TOKEN) private readonly catalog: PlanCatalog) {}
priceOf(planId: string) {
    return getPlanPriceGross(this.catalog, planId, 'MONTHLY');
}

// after
constructor(@Inject(PLAN_CATALOG_SOURCE_TOKEN) private readonly catalogs: PlanCatalogSource) {}
async priceOf(planId: string) {
    return getPlanPriceGross(await this.catalogs.current(), planId, 'MONTHLY');
}
```

The old import fails to compile rather than carrying on with the plans from the start, and that is
the point: a token that kept its name and lost its plans would compile, and hand every
`catalog.plans ?? []` an empty list. An application that resolves the old registry key by hand fails
at start.

Four more things moved with it:

- **`AdminManifestConfig` has no `planCatalogSnapshot` any more.** `AdminManifestService` fills it
  on every request from the source — plans, features, currency, VAT rate and a hash over them, with
  `source` saying `database` or `given`. A config factory of your own drops the block, and whatever
  it computed the hash with.
- **`AdminManifestService.getManifest()` and `rebuild()` return a `Promise`**, and so does
  `ManifestAccessPort.getManifest()`. A manifest controller of your own awaits it before it reads
  `build.manifestHash` for the ETag. `ManifestCliFlow` awaits the port, so a `manifestAccessPort`
  that delegates to the service needs no change. The service reads `PLAN_CATALOG_SOURCE_TOKEN`, so
  an `AdminManifestModule` wired by hand needs a `PlanCatalogModule` in scope, which
  `SaaSiCatModule.forRoot` provides globally.
- **`PlanCatalogModule.forRootWithCatalog(catalog)`** provides both tokens from the catalogue it is
  given. A test that builds a service by hand passes `givenPlanCatalogSource(catalog)` where it
  passed the catalogue.
- **A contract records the plan version its subscription is bound to.** It priced the plan line from
  the version on sale, so a tenant on v1 who booked an add-on after v2 was published got a contract
  at v2's price with v1's entitlements. `ContractFreezeSourcePort.findLivePlanVersionId(planId)` is
  replaced by `findBoundPlanVersion(tenantId)`, which returns the row the subscription's
  `planVersionId` points at — price, features and quotas from one row:

    ```ts
    // before
    findLivePlanVersionId(planId: string) {
        return this.prisma.planVersion
            .findFirst({ where: { planId, publishedAt: { not: null }, supersededAt: null } })
            .then((row) => row?.id ?? null);
    }

    // after
    async findBoundPlanVersion(tenantId: string) {
        const sub = await this.prisma.subscription.findUnique({
            where: { tenantId },
            include: { planVersion: true },
        });
        return sub ? toPlanVersionRow(sub.planVersion, sub.plan) : null;
    }
    ```

    The freeze therefore relies on the write binding `planVersionId` on a plan change, and refuses a
    plan the subscription is not bound to. Both shipped adapters bind by default, and each says so
    on `TenantSubscriptionWritePort.bindsPlanVersion`; a contract freeze beside a write that says
    `false` stops the start and names the option. `@saasicat/adapter-prisma` used to bind only with
    `tenantSubscription.synchronizePlanVersion: true` — it is the default now, and `false` opts out.
    The default needs a schema that carries it: a `planVersionId` column on the subscription model,
    the plan-version model, and a published, live version for every plan a tenant can change to.
    The adapter resolves the plan-version model when it is constructed, so a schema without one
    stops the start; a missing column is named by the first plan change that tries to write it.
    A write port of your own either sets `bindsPlanVersion` or is taken on trust: if it does not
    bind, every change onto another plan is refused and logged with both versions, and the tenant
    stays on the plan and under the contract they had.

What it costs: a read of the three catalogue tables for each operation that needs plans — a price, a
promo code, a plan change, a contract, the public plan list, an entitlement the cache does not
answer, the manifest. `enforceLimit` reads before it opens its transaction, so the lock it takes on
the subscription row does not wait for a second connection.

**Check your row-level security before you upgrade.** The catalogue used to be read once, before any
request; now it is read inside tenant requests, through whatever client your read sink resolves
there. The shipped schema has no policy on `plans`, `plan_versions` or `feature_catalog_entries`. If
you added one, a tenant request sees a smaller catalogue, and that shows up as
`PLAN_NOT_IN_CATALOG`, `PLAN_MISMATCH` or a plan priced at `0.00` — never as a policy.

### A contract's lines add up to its totals

A contract's total was converted to gross once, from its net total, and each line on its own, so the
lines could miss the total by a cent — 10.02 + 10.02 net at 19 % came to 11.92 + 11.92 = 23.84 under
a total of 23.85. The tax is now computed once on the net of the charges billed together, every line
of one rhythm, and each line carries its share of it. What a customer pays does not change for a
contract of one rhythm; a yearly plan with monthly add-ons now states what one yearly charge and
twelve monthly ones come to.

**`SubscriptionContractService.create` refuses a contract whose lines do not add up** to
`subtotalNet`, `discountNet`, `totalNet` and `totalGross`, each line counted as often as it falls due
in one period, with `SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP` and the total it names in
`params.field`. A negative discount, or a promotion or promo code snapshot resolved below zero, is
refused with `SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE`. Both platform paths always pass. If you build
contract lines yourself, record them all at once and take the totals from them:

```ts
import { contractTotalsOf, recordContractLinesMoney } from '@saasicat/nest/subscription-contract';

// before: each line converted on its own, the total once
const lineItems = [plan, ...bundles, discount].map((line) =>
    recordLineItemMoney(line, currency, vatRate),
);
const totalGross = round(totalNet * (1 + vatRate / 100));

// after: lines priced in net, the gross shared out, the totals read off the lines
const lineItems = recordContractLinesMoney([plan, ...bundles, discount], {
    currency,
    taxRate: vatRate,
});
const priceSnapshot = {
    currency,
    billingCycle,
    vatRate,
    ...contractTotalsOf(lineItems, billingCycle),
};
```

`recordLineItemMoney` is gone, and `PricedContractLineItem` carries no `priceGross`: a line is priced
in net and the platform records the rest. The order you pass the lines in is the order the shares
are taken in, so put the discount last, as the platform does. A line's `priceNet` is what the line
costs over its billing period with its `quantity` already in it, not a unit price: the totals take
the lines as they stand, so three seats at 10.00 are one line of 30.00 with `quantity: 3`.

**`loadBookedBundles(tenantId, cycle)` on `ContractFreezeSourcePort` takes no `vatRate`**, and the
lines it returns carry no `priceGross`. An adapter that still declares the third parameter stops compiling;
remove it, and the gross the adapter computed with it:

```ts
// before
async loadBookedBundles(tenantId: string, cycle: 'monthly' | 'yearly', vatRate: number) {
    …
    return { …, priceNet, priceGross: round2(priceNet * (1 + vatRate / 100)) };
}

// after
async loadBookedBundles(tenantId: string, cycle: 'monthly' | 'yearly') {
    …
    return { …, priceNet };
}
```

**A catalogue promotion is saved only with a value its type can take**, on creation and on change:
a percentage above 0 and at most 100, an amount above 0, an intro price of at least 0 for a whole
number of months, a whole number of free months. Anything else is refused with
`PROMOTION_VALUE_INVALID`. A stored percentage above 100 keeps taking the whole price, but it cannot
be saved again until its value is corrected; any other stored value outside those bounds
[applies to nothing](#a-promotions-value-can-be-damaged-and-says-so). `applyPromo` from
`@saasicat/core` answers `null` where a promotion takes nothing off the price it is given — an intro
price above it, a percentage of 0 — and the public catalogue shows no badge for a promotion that
lowers neither rhythm's price.

**A plan's own price for a bundle version is held to two fraction digits**, like the version's own
prices: `pricingOverrides` refuses `"9.995"` with `pricingOverrides.monthlyNet must be a decimal with
at most 2 fraction digits`. Such a price could not be concluded anyway — its contract's lines would
never add up to its total. One stored before the upgrade stays in the row, keeps every offer on that
plan and add-on from being concluded, and is refused when the admin copies it forward into a new
draft. Find and correct them before you upgrade:

```sql
SELECT id, "bundleId", version, "pricingOverrides"
FROM bundle_versions
WHERE EXISTS (
    SELECT 1 FROM jsonb_array_elements("pricingOverrides") AS o
    WHERE o->>'monthlyNet' LIKE '%.___%' OR o->>'yearlyNet' LIKE '%.___%'
);
```

### A sign-up holds its promo code from step 4 to the payment

A sign-up concluded its offer when the gateway confirmed the payment method, and redeemed the
offer's promo code there. When the code's last redemption went to somebody else in between, the
redemption refused, the conclusion was undone, and the customer had entered a payment method for
nothing. Now a slot of the code is held from the start of the checkout until the checkout
concludes, or until a confirmation of its payment form can no longer arrive.

**Every schema that adopts `PromoCode` carries `heldCount`**, whether or not the installation keeps
holds: the column belongs to the model, and `saasicat schema check` reports it missing otherwise.
What else to run depends on the holds.

**An installation that keeps holds** — the shipped adapters, or a `PromoCodeHoldRepository` of your
own — runs `sql/1.0-a-promo-slot-is-held-through-checkout.postgres.sql` once, before `db push` where
you use one:

```bash
psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-promo-slot-is-held-through-checkout.postgres.sql
```

It adds `heldCount` to `promo_codes` and creates `promo_code_holds`, and does nothing on a second
run or on an installation without promo codes. `examples/notesapp/prisma/schema.prisma` shows the
two models as they are now.

**An installation that keeps no holds** — a `PromoCodeRepository` of your own and no hold
repository — adds the column alone and leaves `PromoCodeHold` out of its schema, which
`schema check` lists as not adopted; with the persistence bundle it passes
`notAdopted: ['PromoCodeHold']`. It cannot run `RegistrationModule` beside checkout offers, since a
sign-up holds its offer's code from step 4 on. The whole file would create a table the schema does
not declare, and Prisma would then want to drop it again:

```sql
ALTER TABLE "promo_codes" ADD COLUMN IF NOT EXISTS "heldCount" INTEGER NOT NULL DEFAULT 0;
```

- **Name the offer at step 4.** `startCheckout` — and `StartRegistrationCheckoutDto` — take
  `checkoutOfferId`, the offer the sign-up concludes on activation. With it, the offer's code is
  held before the gateway's form opens; a code that cannot be held refuses the step with
  `PROMO_CODE_NOT_REDEEMABLE` and its `reason`, and no form is opened. A
  check of your own before `startCheckout` that previews the code can go: the hold asks everything
  the preview asks. Without `checkoutOfferId` nothing is held, as before.
- **Nothing changes in your activation.** Conclude the offer and redeem its code in `within`, on
  `tx`, as the previous section shows: the conclusion hands the held slot to that redemption, which
  redeems the code on it — also when the code was paused or ran past its validity in the meantime,
  because the customer was promised it when the checkout started. A slot the redemption does not
  take is given back when the conclusion commits.
- **What the operator sees.** `PromoCodeRecord.heldCount`, and `heldCount` in the admin list beside
  the redemptions: a code whose remaining slots are all held refuses new checkouts with `EXHAUSTED`
  while its status stays `ACTIVE`, and gets the slots back as the checkouts conclude or their
  holds run out. A sign-up's slot is held until a confirmation of the form it opened can no longer
  arrive — at Stripe the form's 24 hours plus the three days Stripe goes on retrying a webhook, so
  at most four days — so a form abandoned at the gateway gives its slot back once nobody can pay on
  it and nothing is left to arrive; a gateway that reports no end holds it for the checkout's
  `PENDING_CHECKOUT_TTL_DAYS`. Size `maxRedemptions` for a campaign with that in mind: a slot an
  abandoned form holds comes back after those four days, not at once. A code a checkout holds a
  slot of is not deleted, with `PROMO_CODE_HAS_REDEMPTIONS` and `held` in its `params`.
- **An offer changed at step 4** keeps its slot while its code stays on it, and gives it back when
  the code is changed or removed.
- **A `PromoCodeRepository` of your own** reports `heldCount` on every record — 0 when it keeps no
  holds — and the TypeScript types say where. Holds are a port of their own,
  `PromoCodeHoldRepository`, which both shipped adapters provide as `promo.holdRepository` in their
  persistence bundle; wired by hand, pass it to `PromoCodesModule.forRoot` as `holdRepository`. An
  installation without one holds nothing, so `RegistrationModule` does not start beside checkout
  offers and promo codes without it, and says what to wire. If you provide holds, your `claimSlot`
  counts `heldCount`, and your persistence contract harness wires `promoCodeHoldRepository`; a
  harness without it declares `gaps: ['promoCodeHolds']`.
- **A `PaymentGateway` of your own** states `confirmableUntil` on the `PaymentMethodSetupSession`
  it returns: the end of its form plus the time it goes on retrying a confirmation it could not
  deliver, or `null` where it states neither, which holds the slot for the checkout's
  `PENDING_CHECKOUT_TTL_DAYS`. The TypeScript types say where; `StripePaymentGateway` states it for
  you.

### A promo code takes off no more than the price

`PromoCodesService.update` holds a change to the rules `create` holds, for the fields the change
names: a percentage between 0 and 100, an amount above 0, an amount below the lowest price it can
apply to unless `allowZeroInvoice` is set, a one-off discount without a duration, a validity that
ends after it begins, and no plan that is not discountable. A change that only pauses a code is not
asked about its value, so an operator can stop any code.

Redeeming refuses where the preview refuses — `PROMO_CODE_NOT_REDEEMABLE` with the reason
`WOULD_PRODUCE_ZERO_INVOICE` for a code that would leave an invoice of zero it does not allow — and
the redemption records at most the price it is redeemed against: a percentage above 100 is recorded
as 100, an amount above the plan's gross price as that price.

- **A code changed before this release** can carry a value these rules refuse — 150 %, or an amount
  above every price. It still redeems, at the price, where it allows an invoice of zero, and is
  refused where it does not. Find such codes with the admin list and correct them.
- **An admin page of your own** that switches a code to a one-off discount sends
  `durationValue: null` with it; the shipped dialog does.

### A promo code redeemed at onboarding is in the contract

A code redeemed through the onboarding route was stored as a redemption, and the contract written
after it named only the plan and the add-ons, at the list price. The first contract written after a
redemption now records the code (`SC-PROMO-033`): a generated discount line, with the values it was
redeemed at and the amount resolved against the plan the way an offer resolves it, and the code in
`promoCodeSnapshots`. That is the contract onboarding writes, or the one written at activation where
onboarding went into a trial. The contracts after it name the code while it runs, and a contract
concluded from an offer that carried the code already records it. The subscriber's account takes the
discount off from there: it reads each discount from the earliest contract that records it, not only
from a contract concluded from an offer.

- **Nothing to change** where `contractFreeze` writes your contracts and `PromoCodesModule` is
  visible to `TenantBillingModule` — the same condition under which onboarding redeems a code.
- **Activation after a trial is yours to call.** The platform converts no trial by itself; your
  application calls `TrialConversionService.convert`
  ([A trial is converted in one call](#a-trial-is-converted-in-one-call)), and the contract that
  writes records the code. Without it, the code goes into whichever contract is written first after
  the redemption, however much later that is.
- **With `@saasicat/adapter-drizzle`**, the moments the database used to fill — `createdAt`,
  `redeemedAt` and the others — are written on the application's clock. Left to the database, a
  session outside UTC stored them hours off, because the canonical columns carry no time zone. A
  plan version's end is compared with the application's clock too, rather than with the database's
  `NOW()`.
- **With `@saasicat/adapter-drizzle` and a database session outside UTC, convert the old
  redemptions between the two versions.** The contract freeze compares a redemption's
  `redeemedAt` with a contract's `createdAt`. Written before this version, `redeemedAt` is hours
  off, and east of UTC an old code would be recorded, and its discount start, again. Check the
  zone with `SHOW TimeZone` through the application's own connection, then run this once in a
  session with that zone:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/adapter-drizzle/sql/1.0-a-redemption-is-redeemed-in-utc.postgres.sql
    ```

    Run it after the last instance of the old version has stopped and before the first instance
    of the new one starts. The old version writes wall time, which the step no longer converts
    once it has marked the column; the new version writes UTC, which the step would move. In a
    rolling deployment there is no such moment, so pause onboarding for the step. It locks the
    table while it runs, marks the column, and does nothing on a second run, whether after the
    first or at the same time. In a session that is in UTC it converts nothing and marks nothing,
    so a run there by mistake does not stand in the way of the right one. A redemption written in
    the hour a zone repeats when its clocks go back can stay an hour off: that hour happened twice.
    An installation whose application sessions are in UTC has nothing to convert and does not run
    it at all; nor does one on `@saasicat/adapter-prisma`, since there both columns come from the
    same clock, or one whose older rows were written by it. Run it by hand, once: in a hook that
    runs on every deploy it stays armed wherever it never had anything to convert, and a later run
    in another zone would move rows the new version wrote in UTC.

- **Contracts you write yourself** record what you give them; the freeze does not touch them. The
  subscriber's account now reads their discount lines too: a line without the snapshot a
  generated one carries is taken off once, in the first period after the earliest contract that
  records it.

### A bundle booking's rhythm is `MONTHLY` or `YEARLY`

The platform writes a booking's `billingCycle` only as `MONTHLY` or `YEARLY`, and prices the booking
by asking whether it is `YEARLY`. `SubscriptionBundleRecord` typed the field as any string, so a
repository that handed back `'yearly'` had the booking priced monthly. The field is now
`BillingCycle | null` on `SubscriptionBundleRecord` and `CreateSubscriptionBundleData`, and both
shipped adapters refuse a stored value other than the two when they read it, with an error naming
the row. Null still means a booking made before the column existed, billed in the plan's rhythm.

- **A `SubscriptionBundleRepository` of your own** returns `BillingCycle | null`; the TypeScript
  types say where. Map each row with `toSubscriptionBundleRecord` from `@saasicat/core`, which is
  what the shipped adapters do, rather than casting the column.
- **Code of your own** that calls `resolveBundlePriceNet` or `listForSubscription` on
  `SubscriptionBundlesService`, or builds a `SubscriptionBundlePreviewContext`, passes a
  `BillingCycle` where it passed a string.
- **Rows already stored — check before deploying.** The column is text. This lists the rows that
  would now be refused, and on an installation the platform alone has written it lists none:

    ```sql
    SELECT "id", "billingCycle" FROM "subscription_bundles"
    WHERE "billingCycle" IS NOT NULL AND "billingCycle" NOT IN ('MONTHLY', 'YEARLY');
    ```

    Set each row it returns to the rhythm the booking is actually billed in, before the release
    runs. Every read of a booking goes through the check, the entitlement service's included, so a
    row left as it is stops that tenant's feature and quota checks as well as its add-on prices, with
    an error naming the row.

- **Your persistence contract harness** gains a seed writer, `setBookingCycle`, which takes a
  booking's id and a value and overwrites the booking's `billingCycle` with it — the shipped
  harnesses do it with one update. A harness without it declares
  `gaps: ['foreignBookingCycleSeed']`.

### An operator can lock the application for a deploy

New and optional: a maintenance window an operator announces to the tenants, and a lock that
refuses every tenant request while a migration runs. To adopt it:

1. Add `MaintenanceWindow` from `prisma-fragments/16-maintenance-window.prisma` to your schema.
2. Run the migration once, before `db push` where you use one, and apply `constraints.postgres.sql`
   after the push — the partial unique index that allows one open window is one `db push` does
   not know:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-maintenance-windows-are-kept.postgres.sql
    ```

3. Set `maintenance: true` in `SaaSiCatModule.forRoot`. Both shipped adapters provide
   `persistence.core.maintenanceWindows`; without a place to keep windows the start is refused
   (`maintenance.requires-windows-port`).
4. Mark your health and readiness probes with `@AllowDuringMaintenance()`, have your scheduled jobs
   ask `MaintenanceService.isLocked()`, wrap the tenant's application in `MaintenanceGate`, and
   register the `maintenance` commands in your CLI. The guide says how:
   [Take the application offline for a deploy](take-the-application-offline-for-a-deploy.md).
5. Deploy it once, normally, before the first deploy you lock.

With it on, SaaSiCat registers a global guard ahead of its feature guard, every platform
controller under `admin` stays reachable while the lock holds, and the administration offers a
**Maintenance** page and shows a strip on every page while tenants are locked out.

- **A persistence contract harness** gains the `maintenanceWindows` member; a harness without it
  declares `gaps: ['maintenanceWindows']`.
- **`PLATFORM_DOCTOR_CHECK_PROVIDERS`** gains `MaintenanceDoctorCheck`, which reports a lock and an
  announcement that lapsed. Where maintenance is off it says so and passes.
- **`TenantPlanSectionI18n`** gains seven `maintenance*` strings. A catalogue you build whole adds
  them; one that overrides single strings needs nothing.

### An operator can carry a changed feature vocabulary into running contracts

New: `<app> doctor` names the contracts in force whose frozen features hold a key the application no
longer knows, or lack one the versions they cover grant today, and `<app> contracts refresh` writes
a successor for each — features only by default, or `--full`, which re-freezes the contract and
refuses where the money would change. It previews first and writes only with `--apply`. Register
`ContractRefreshCliFlow`, `ContractsCommands` and `ContractsRefreshCommand` in your CLI where tenant
billing freezes contracts; the guide says when to use it and when a `replaces` declaration is the
better answer: [Change the feature vocabulary](change-the-feature-vocabulary.md).

- **A `SubscriptionContractRepository` of your own** gains `supersede`. It ends the contract as
  `superseded` only while its status is `active` or `scheduled` and its `effectiveUntil` is still
  the one the caller read, in one conditional statement, on the caller's transaction where it
  passes one, and returns `null` otherwise. `create` takes `partiesMigrated` and writes it. Both
  shipped adapters have them, and the persistence contract holds yours to them, two concurrent
  writers included.
- **A plan change and the refresh write a successor on one transaction** with the end of the contract
  it replaces, and only while that contract is as it was read. Where it moved on twice in between,
  or where none is in force at its moment but a contract of the tenant begins after it, the change
  is refused with `SUBSCRIPTION_CONTRACT_CHANGED` and nothing is written.
  `SaaSiCatModule.forRoot` passes its transaction runner. An application wiring `TenantBillingModule`
  or `SubscriptionContractModule` itself passes `transactionRunner`: without one the two writes are
  separate, and two writers at the same moment can still leave two contracts in force.
- **`EntitlementService.computeContractLimits`** no longer reads the contract in force: it answers
  what a contract frozen now records, measured without the one it would replace.
- **`PLATFORM_DOCTOR_CHECK_PROVIDERS`** gains `ContractFeaturesDoctorCheck`. Where contracts are not
  frozen it says so and passes.

### A promo code redemption is reversed once

`PromoCodeRedemptionRepository.setReversed` answers `PromoCodeRedemptionRecord | null`. A repository
of your own reverses the redemption only while it is not reversed yet, in one conditional statement,
and answers `null` where it already was — the reversal that gets `null` gives no slot back. The
persistence contract runs two reversals of one redemption at once against it. `reverse` now rolls
back an expired redemption as well as an active one.

### A plan change binds the version the customer agreed to

A scheduled change to another plan binds the version its preview showed when it was scheduled, not
whichever version is in effect the day it comes due (`SC-CHG-022`), and a change that only moves the
rhythm keeps the version the subscription is bound to (`SC-SUB-024`). A version published in
between reaches the customer as an offer, never through a change they confirmed at another price.

1. Add `pendingChangeVersionId` to `Subscription`, with its relation, and the back-relation to
   `PlanVersion`, from `prisma-fragments/01-subscription.prisma` and `03-plan-versions.prisma`;
   `saasicat schema check` names what is missing.
2. Run the migration once, before `db push` where you use one. A change already scheduled to another
   plan is given the version on sale when the file runs, chosen as the platform chooses it — begun,
   its last day not past, not ended, superseded only while a last day it was given runs, the latest
   begun first — with every date read as UTC:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-scheduled-change-keeps-its-quoted-version.postgres.sql
    ```

    The file chooses only in the run that adds the column, so a database that ran a copy from
    `1.0.0-rc.26` or earlier keeps what that run chose.

- **A `PendingPlanQueryPort` of your own** returns `pendingChangeVersionId` on each
  `DuePendingPlanChange`. It is required, so your build stops until it does: a query that left it
  out would bind the version in effect, the price the customer did not confirm.
- **A `TenantSubscriptionWritePort` of your own** stores `pendingChangeVersionId` in
  `schedulePlanChange`, clears it with the other pending fields, and in `changePlanImmediate` reads
  two fields of `ImmediatePlanChangeInput`: `keepsBoundVersion` keeps the version bound where the
  plan does not change, and `quotedPlanVersionId`, where it is set and nothing is kept, is the
  version to bind instead of the one in effect. The persistence contract holds yours to both.
- **Code that builds `ImmediatePlanChangeInput` itself** — a test that calls `changePlanImmediate`
  on a port — passes both; they are required. `keepsBoundVersion: false` and
  `quotedPlanVersionId: null` sell at the version in effect, as a change of plan did before.
- **`PlanChangePreviewDto.target`** carries `planVersionId`, the version the target is priced at.

### Money is rounded from the decimals it was written as

Every amount the platform derives — a percentage discount, gross from net and back, the tax a gross
amount holds, a prorated charge — is computed from the decimals the amounts and rates were written
as and rounded once, to the cent, half away from zero (`SC-PRIC-061`). A result that ends on half a
cent can come out a cent higher than before: 5 % of 20.10 is 1.01, not 1.00.

- **`round2` from `@saasicat/nest`** is gone; use `roundToCents` from `@saasicat/core`. It rounds the
  amount as written, where `round2` rounded its binary form.
- **`grossFromNet`, `netFromGross` and `computeIncludedVat`** keep their names and now round as
  above; `@saasicat/core` exports them too, with `percentOf`, `prorate` and `toCents`.
- **Arithmetic of your own** that rounds money with `Math.round(n * 100) / 100` has the same flaw on
  the half cent. Where it should agree with the platform's figures — an invoice total beside a
  contract's — compute it with these.
- **An offer priced before the upgrade** keeps the amounts it was written with. Where one of them
  lands on a half cent — its gross, or the discount a percentage promotion took off, 5 % of 20.10 —
  concluding it is refused with `CHECKOUT_OFFER_PRICE_NOT_CURRENT`, the answer to an offer whose
  amounts are not what the pricing makes of them: the customer asks for a new offer, priced by this
  rule, and a contract never states other totals than its offer.
- **A contract written before the upgrade** keeps its money too. Refreshed with `--full`, one whose
  gross or line tax lands on a half cent re-freezes a cent apart — 11.50 net at 19 % was 13.68 and
  is now 13.69 — and the preview reports that as a money change and refuses with
  `MONEY_WOULD_CHANGE`, although the catalogue did not change. The default refresh, features only,
  carries the money over as written, and sums a contract with a discount line anew ([a discount
  comes off what it is on](#a-discount-comes-off-what-it-is-on-on-a-line-of-its-own)): that one may
  state the cent this rule gives.

### `audit tail --actor` finds a person by their e-mail

`<app> audit tail --actor <email>` asks the audit port for `*:<email>:*`, which covers the tags the
platform writes for that person from the web and from the command line (`SC-AUD-018`).
`AuditQuery.actorTag` states the grammar: a tag, matched exactly, or a pattern with a star at its
start, its end or both, matched without regard to case.

- **An `AuditQueryPort` of your own** reads that grammar, or `--actor` answers with an empty list
  and no error. An adapter that searched the address as a substring, or knew only a trailing star,
  finds nothing for `*:<email>:*`. The persistence contract holds yours to it.
- **The Prisma adapter matches `%` and `_` literally** in a searched value — a promo code, a tenant,
  a user, an audit tag. Before, an underscore stood for any one character.

### The SuperAdmin's second factor is stored sealed

`MfaService` seals a SuperAdmin's TOTP secret before `MfaPort.setSecret` sees it and opens it after
`getSecret` (`SC-SEC-016`), and `SaaSiCatModule.forRoot` refuses to start without a sealer
(`core.secret-sealer-bound`). Why, and the three ways to bind one:
[The SuperAdmin's second factor is sealed](wire-the-backend.md#the-superadmins-second-factor-is-sealed).

- **Bind a sealer:** `adapters: { secretSealer: aesGcmSecretSealer(process.env.SECRET_SEALER_KEY) }`
  with 32 random bytes, base64, in the environment — or `storeSecretsInPlainText()` where plain
  text is what you mean.
- **A secret stored before the upgrade** is plain text, and `aesGcmSecretSealer` does not open it:
  the code is turned away, the log names the user, and each SuperAdmin enrols once more with
  `<app> admin mfa-setup --force`.
- **An `MfaPort` of your own that encrypts the secret** moves that encryption into a
  `SecretSealer` and stores what it is given. The secrets it has written stay readable, because the
  sealer opens what the port used to decrypt, and nobody enrols again. Keeping the encryption in the
  port as well would seal every secret twice.
- **`AdminModule.forRoot`** takes `secretSealer` beside `mfaPort`. A CLI that wires it itself binds
  the application's sealer under the same key: `admin mfa-setup` seals there, and the application
  opens.
- **`MfaService`** takes the sealer as its second constructor argument; a module that constructs it
  by hand passes one.
- **`createSaaSiCatTestModule`** binds `storeSecretsInPlainText()` unless `overrides.secretSealer`
  names another.

### A contract is superseded or ended only by its own tenant

`SupersedeSubscriptionContractData` and `TerminateSubscriptionContractData` carry `tenantId`, and
the write matches it, so a wrong contract id cannot reach another tenant's contract even where no
row policy stands in the way (`SC-SEC-001`). The field is required, so your build names every call
that leaves it out.

- **A `SubscriptionContractRepository` of your own** matches `tenantId` in the statement. `supersede`
  answers `null` for another tenant's contract, and `terminate` refuses it with
  `subscriptionContractGone` from `@saasicat/core` (`SUBSCRIPTION_CONTRACT_NOT_FOUND`). The
  persistence contract supersedes and terminates under another tenant's id and expects nothing to
  change.
- **`SubscriptionContractService.terminate`** takes the tenant the caller acts for in `data`. A
  contract of another tenant answers as one that does not exist, closed or not.

### Negotiated limits have one shape

A subscription's `customLimits` is read as `{ quotas?: { <quotaKey>: number }, features?: string[] }`
(`SC-ENTL-024`). The subscription fragment documented a flat map — `maxUsers`, `maxVehicles`,
`maxStorageGb` — which the entitlement never read, and `@saasicat/core` declared both.

- **What a stored value holds beyond that shape** — a key of the flat map, a quota value nothing
  can count — is left out and named in a warning, once per subscription, and the tenant stays on
  its plan's limits there; the parts in the shape above apply. Rows written in the flat shape
  never took effect:
  rewriting one into the shape above, under the quota keys your plans count by, makes it take
  effect, so decide row by row rather than in one statement.
- **`CustomLimitsShape`** is gone from `@saasicat/nest/entitlement`; use `CustomLimits` from
  `@saasicat/core`. `Subscription.customLimits` has that type now.
- **A `SubscriptionRepository` of your own** reads the column through `readCustomLimits` from
  `@saasicat/core`, and your persistence contract harness writes `customLimits` in its
  `createSubscription` seed: the contract reads negotiated limits back in the platform's shape and
  in one it does not read.
- **A subscription `PATCH` route of your own** that follows the normative admin API takes and
  stores `customLimits` in this shape; the schema's `CustomLimits` replaces the flat map of integers.

### A promo code keeps its name and the amounts entered

A deleted code keeps its name, since contracts, offers and redemptions name a code by its text: a
create under it answers `400 PROMO_CODE_ALREADY_EXISTS` with `params.deleted` (`SC-PROMO-028`). A
discount and a minimum amount are stored as the operator wrote them, and the admin API refuses
more than two decimal places, or more than the column holds, with `400` (`SC-PROMO-026`). A
change saves every field it names (`SC-PROMO-027`).

- **A `PromoCodeRepository` of your own** returns deleted codes from `findByCode`, refuses a taken
  name in `create` with `promoCodeTaken` from `@saasicat/core` — also when two creates race past
  the platform's check — leaves deleted codes out of `expireDueCodes`, stores amounts with
  `toDecimalString` rather than `toFixed(2)`, which rounds the binary number, and writes every
  field `update` is given. The persistence contract checks each of these.
- **A promo code admin route of your own**, which does not use the platform's request types, checks
  the amounts the same way. Otherwise a third decimal place is rounded by the database and an
  amount beyond the column answers `500`.
- **Code of your own that redeems a code it looked up** checks `deletedAt`, as the platform's
  callers do: `findByCode` no longer hides a deleted one.

### A deleted promo code is changed and deleted no further

Changing a promo code the operator deleted, or deleting it again, answers `404 PROMO_CODE_NOT_FOUND`,
as reading it already did, and so does a code that never existed (`SC-PROMO-032`) — also where the
code is deleted between the platform's read and its write, which two operators can bring about.

- **A `PromoCodeRepository` of your own** changes and marks a code only while it is not deleted, in
  the write itself: `update` answers `null` where no code under the id is live, and `softDelete`
  answers whether it marked one. A `softDelete` that answers nothing no longer compiles. Both shipped
  adapters do this, and the persistence contract checks it.

### A store refuses by code where a request loses a race

The platform checks before it writes, and where two requests pass that check together — two
operators publishing one draft, a double click asking for a second draft, a cancellation arriving
after another — the store decides. The request that loses now reads the status, code and
parameters the check gives, not a `500` (`SC-OPS-016`, `SC-PLAN-019`) — scheduling a plan change,
taking a version offer for the end of the term and the early switch after a retirement included.

- **`PersistenceRefusal`** in `@saasicat/core` is what a store throws there, and `@saasicat/core`
  exports a function that builds each case — `planKeyTaken`, `catalogDraftExists`,
  `catalogVersionAlreadyPublished`, `noActivePlanVersion` and the rest. The shipped adapters throw
  it for the cases below, where they threw a plain `Error` or let the database's error through, so a
  test that matched the wording of one — `No active PlanVersion` — reads the code instead.
- **A plan or bundle repository, a booking repository or a `TenantSubscriptionWritePort` of your
  own** throws it for a draft published twice or discarded after it was published, a version that
  is gone, a key that is taken, a second draft, a booking that is gone or already cancelled, a plan
  change for a tenant without a subscription or to a plan with no version in effect, and an
  acceptance where no version is pending. The persistence contract checks these by code; a plan
  repository that cannot yet declares the gaps `planDraftPublish` and `planDraftDiscard`.
- **`FakePlanRepository`, `FakeBundleRepository`, `FakeMarketingProjectionRepository` and
  `FakeSubscriptionBundleRepository`** from `@saasicat/nest/testing` refuse the same way: a test
  that published one draft twice through them now sees the refusal.
- **The Prisma adapters create with `createManyAndReturn`**, which Prisma has had since 5.14, so a
  refused create leaves the caller's transaction usable.

### The platform's work across tenants runs inside the RLS bypass

Every route the platform mounts behind its operator guard chain — the one holding
`SuperAdminGuard` — runs inside your `RlsBypassPort` (`SC-SEC-015`), and so do the counts an
operator's screens rest on, the materialisation of scheduled plan changes and the nightly promo
sweep (`SC-SEC-003`). Under a forced row policy they read nothing before, which looks exactly like
nothing: an empty tenant list, a version booked by nobody and therefore still editable, a sweep
that expired nothing and reported success.

- **The port is called.** An installation without row policies binds one that runs the work,
  `{ runWithBypass: (work) => work() }`, not an empty object.
- **A port that keeps more than the flag in its frame** — the user, the tenant — carries that over,
  since the bypass is now the innermost frame of an operator's request:
  `run({ ...getStore(), bypassRls: true }, fn)`.
- **A guard chain you set** for a module the platform mounts — `adminResources.guards`,
  `promoCodes.adminGuards`, `adminStats.guards` — keeps `SuperAdminGuard` in it, or its routes run
  in the tenant's frame.
- **`rlsIntegration: true` with a middleware of your own**: remove the middleware and give your
  policies the `app.bypass_rls` clause. The Prisma bundle now lifts the policy itself for every
  statement the platform runs inside the bypass; the recipe it replaces used `$use`, which Prisma 7
  no longer has, and `row_security = off`, which makes a filtered query fail rather than see more.
  The policy and the conditions are in [the adapter's README](../../packages/adapter-prisma/README.md#rls-bypass).
- **A bypass of your own**, over your own tenant context, is bound as `RlsBypassPort` in `adapters`,
  with `rlsIntegration` left out. The Drizzle bundle lifts no policy: with row policies, bind one of
  your own there.
- **A policy you lifted yourself for these routes** — around a repository, say — can go, and should:
  a repository that reads across tenants on every call does so for a tenant's request as well.
- **The plan behind `@RequireFeature` and `@EnforceQuota`** is read through the port too
  (`SC-SEC-022`), by the tenant id the guard or the interceptor is given, since both can run before
  your interceptor opens the tenant's frame: the subscription `SubscriptionPlanResolver` reads, and
  what `EntitlementService.computeLimits` reads for `FeatureGuard`. A `tenantContextRunner` you set
  on `FeatureGuard` for that purpose is no longer needed where the port is in scope.
  `QuotaProvider.count` and an `adapters.planResolver` of your own stay yours, in whatever frame the
  platform calls them in: count and read by the `tenantId` passed, or run your frame interceptor
  first, as
  [integrating into an existing app](integrate-into-an-existing-app.md#step-6--global-guards-run-before-controller-local-ones)
  describes. A `SubscriptionPlanResolver` you build yourself takes the port as its fourth argument.
- **A `CatalogModule`, `AdminStatsModule`, `EntitlementModule` or `TenantAccessModule` wired by
  hand** needs an `RlsBypassPort` in scope under row-level security. `SaaSiCatModule` provides it.

### Transactions can wait for a connection

New and optional: a bound on how many of the platform's transactions hold a pooled connection at
once (`SC-COMP-018`). The platform's transactions take row locks and then read further, so under a
burst every connection could end up held by a transaction waiting for a read that needed one.

- **`prismaPersistence({ transactions })`** takes `maxConcurrent`, `timeout` and `maxWait`, and
  **`drizzlePersistence({ transactions })`** takes `maxConcurrent`. Transactions beyond the bound
  wait in arrival order. Unset, nothing changes; how to size it is in
  [the adapter's README](../../packages/adapter-prisma/README.md#transactions-under-load).
- **Wired by hand**, the runners read the same options from `PRISMA_TRANSACTION_OPTIONS_TOKEN` and
  `DRIZZLE_TRANSACTION_OPTIONS_TOKEN`.

### The plan card shows what the subscriber pays

The plan card showed the catalogue's price, which is what a new customer pays. It now shows the
price of the version the subscription is bound to (`SC-SUB-019`).

- **`GET billing/usage`** answers with `planPriceNet`, priced by the rules the contract freeze bills
  by. It is `null` where the plan has no list price in the rhythm and where the version bound cannot
  be read. Where the plan repository has no `findVersionById`, or the subscription is bound to no
  version, the catalogue's price stands in.
- **`UsageSnapshotShape`** in `@saasicat/ui-vue` requires `planPriceNet`: a fixture or a usage
  response of your own typed as that shape adds it.
- **The plan-change preview** refuses a subscription whose version bound cannot be read with
  `422 BOUND_PLAN_VERSION_UNREADABLE`, rather than quoting it from the catalogue.

### A subscriber is offered a newer version of their plan

A subscription keeps the version it is bound to. A newer version of the plan on sale is now an
offer the tenant takes or leaves (`SC-SUB-040`, `SC-SUB-021`): `GET billing/version-offer` reads
it, `POST billing/version-offer/accept` takes it, and `TenantPlanSection` shows it beside the plan
card. A version that takes something away — a feature missing, a quota lower — asks first and is
scheduled for the end of the term, whatever it costs. Otherwise one that costs more in a rhythm,
or is no longer sold in one — more for more — asks first and switches at once, and an improvement
switches at once with one click. Taking an offer needs the tenant's administrator and writes an
audit entry.

Nothing to wire where the routes come with `tenantBilling`, and the offer appears as soon as the
release runs, a version published before the upgrade included. A subscription is offered the
version a booking made now would bind, where that version is newer than the one bound, sold in the
subscription's rhythm and different from it; it is offered nothing once its cancellation has
landed, while a change of plan or rhythm is outstanding, or where its plan is
in `selfServiceBlockedPlans`. A plan repository without `findVersionById` yields no offer.

- **A `TenantSubscriptionWritePort` of your own** honours three optional fields.
  `expectedPlanVersionId`, on both writes, claims the row only while it is bound to that version;
  `expectedPendingPlan`, on `schedulePlanChange`, only while that change — `null` for none — is
  what is scheduled; `quotedVersionOnly`, on `changePlanImmediate`, binds `quotedPlanVersionId` or
  nothing. A write that finds one of them moved answers `claimed: false`. Where a change names a
  version of the plan it keeps and that version no longer takes bookings, the write keeps the
  version bound. The persistence contract asks for all of it; a port that ignores the fields lets a
  switch overwrite a plan change made at the same moment.
- **A `PendingPlanQueryPort` of your own** already returns `pendingChangeVersionId`, as
  [a scheduled change needs](#a-plan-change-binds-the-version-the-customer-agreed-to); a switch
  scheduled for the end of the term lands through it.
- **`TenantPlanSectionI18n`** gains the `versionOffer*` strings and `pendingVersionSwitch`. A
  catalogue you build whole adds them; one that overrides single strings needs nothing.
- **An inventory of your own routes and their guards** gains the two routes.

### A subscriber can be told once of a newer version

New and optional: the tenant's administrators hear of a newer version of their plan once, when the
offer appears beside the plan, in your words (`SC-SUB-022`), and the platform keeps a record of each
notice (`SC-SUB-023`). The notice goes through the notice port every installation that serves
tenants binds
([A tenant is reminded before its data is deleted](#a-tenant-is-reminded-before-its-data-is-deleted));
how to turn it on:
[Telling Subscribers of a Newer Version](wire-the-backend.md#telling-subscribers-of-a-newer-version).
To adopt it:

1. Add `SubscriptionNotice` from `prisma-fragments/17-subscription-notice.prisma` to your schema.
   Without it `saasicat schema check` names the model among those needed wherever `tenantBilling`
   is on ([below](#the-schema-check-names-what-serving-tenants-needs)); where `tenantBilling` is
   off, pass `notAdopted: ['SubscriptionNotice']` to `prismaPersistence()` or
   `drizzlePersistence()` and the bundle builds no record.
2. Run the migration once, before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-subscriber-is-told-once.postgres.sql
    ```

3. Set `tenantBilling.versionNotices: {}` and register `ScheduleModule`, or pass
   `includeCron: false` and call `VersionNoticeService.sendDue` yourself.

The first run tells every subscription the offer it has, including a version published before the
upgrade. An application that told its subscribers of pending versions itself — the notice job this
replaces — stops that job before it turns this on, or they hear twice.

- **A `SubscriptionUsagePort` of your own** gains the optional `listBoundToEarlierVersions`, which
  version notices need; both shipped adapters have it.
- **A persistence contract harness** gains the `subscriptionNotices` member; a harness without it
  declares `gaps: ['subscriptionNotices']`.

### A newer version is only offered

A subscription keeps its plan version across every renewal until the subscriber takes another
(`SC-SUB-024`); a newer version is an offer beside the plan (`SC-SUB-040`). The pending version —
set by a notice job, accepted by the tenant, rolled forward at the end of the term — is gone with
everything that carried it:

- **`POST billing/subscription/accept-pending-version`** is gone, and so are
  `TenantSubscriptionWritePort.acceptPendingPlanVersion`, `useTenantBilling().acceptPendingPlanVersion`,
  `PendingVersionBanner` and the error code `NO_PENDING_PLAN_VERSION` with its refusal
  `noPendingPlanVersion`. A switch is taken through `POST billing/version-offer/accept`.
- **`decideRenewal`** and `clearPendingPlanVersionFields` are gone from `@saasicat/nest/billing`; a
  renewal keeps the version, and `computeNextPeriod` stays the decision behind it. A renewal job of
  your own that rolled a pending version forward drops that step.
- **`GET billing/usage`** and `SubscriptionUsageRecord` carry no `pendingPlanVersion*` fields, and
  `Subscription` none of the seven columns. A `SubscriptionUsagePort` of your own stops returning
  them.
- **`TenantPlanSectionI18n`** loses the seven `pendingVersion*` strings of the banner; a catalogue you
  build whole drops them. `pendingVersionSwitch`, which names a switch scheduled to a newer version,
  stays.
- **`countByPlanVersionId`** counts the version a scheduled change will bind
  (`pendingChangeVersionId`) beside the version bound, so a version somebody's switch is waiting for
  is not edited underneath them. A `SubscriptionRepository` of your own counts the same.
- **A persistence contract harness** seeds a scheduled change's version as `pendingChangeVersionId`
  in `createSubscription`; `pendingPlanVersionId` is gone.

Drop the columns once nothing reads them any more — no running version of the application, and no
job of your own such as a notice or renewal job that set or rolled forward a pending version. The
file discards every pending version still recorded, accepted ones included; a newer version then
reaches those subscriptions as an offer:

```bash
psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-newer-version-is-only-offered.postgres.sql
```

Remove the seven columns, their relation and the back-relation `subscriptionsPending` from your
schema as `prisma-fragments/01-subscription.prisma` and `03-plan-versions.prisma` show.
`saasicat schema check` does not remind you: it reports the fields a schema lacks against the
fragments, not the fields it carries beyond them, so it stays green while the columns remain.

### A version is on sale by its dates, everywhere

Which version of a plan is on sale is decided once, by its dates — published, begun, not past its
last day, not ended — and the tenant's plan list, the plan-change preview, the public catalogue,
checkout, every booking, the offer to existing subscribers and the entitlement fallback all ask
that question (`SC-PLAN-030`). Switches used to decide whether the dates were kept
at all. They were off by default, so a version published with a later start was sold at once; with
them on, the plan list and the preview showed the newest version while a booking bound its
predecessor. The dates now always apply, and the switches are gone:

- **`@saasicat/adapter-prisma`**: delete `schema.planVersionFields` (with its `catalog` and
  `entitlement` overrides), `tenantSubscription.activeVersionSelection` and
  `tenantSubscription.withEndsAt`; the types `PrismaPlanVersionFieldOptions` and
  `PrismaPlanVersionFieldCapabilities` are gone. Every plan-version model carries `validFrom`,
  `validUntil` and `endsAt`, as `prisma-fragments/03-plan-versions.prisma` does.
- **`@saasicat/adapter-drizzle`**: delete `plan: { validityWindows }` from `drizzlePersistence()` and
  the second argument of `new DrizzlePlanRepository(db, …)`; `DrizzlePlanRepositoryOptions` is
  gone.
- **A `PlanRepository` of your own** that reads versions implements `findActivePlanVersion`, built
  with `buildActivePlanVersionWhere(asOf, { withEndsAt: true })`; the plan editor and checkout
  refuse to start without it. `findLatestLivePlanVersion` stays — it is the version a publish chains
  to, not the one on sale.
- **A `PlanVersionRepository` of your own** drops `findLatestLive` and implements `findActive`,
  which is now required.
- **A `PlanCatalogReadSink` of your own** receives the moment in `loadSnapshot(asOf)` and answers
  `versionsOnSale` — the version on sale per plan — instead of `livePlanVersions`.
- **`toPlanVersionRow(row, planKey)`** takes no third argument, `PlanVersionMappingFields` is gone,
  and `PlanVersionRow.endsAt` is always there (`null` for a version that does not end).
- **A persistence contract harness** gains the part `planCatalogRead`: wire `planCatalogReadSink`
  beside the plan repository, or name it in `gaps`.

Nothing to migrate. A version without dates — one published while they were dropped — counts as on
sale since it was published, and the next version published with a start date closes it on the day
before. A version that has been superseded without a last day — every predecessor from that time,
and every one a catalogue import replaces — is not on sale, so ending its successor leaves nothing on
sale rather than the old price.

### An add-on is on sale by its dates, too

Add-on versions follow the rule plans follow (`SC-BUN-035`): which one is on sale is decided by its
dates, and the public catalogue, the upsell, the add-on preview, checkout and a tenant's booking all
read it the same way. The public catalogue and the upsell showed the newest published version, and
a booking refused every superseded one — so an add-on whose successor starts next month could not
be sold at all until then, while a version whose start was still to come could be booked at once.
The switches that decided whether the dates were kept go:

- **`@saasicat/adapter-prisma`**: delete `bundle` from `prismaPersistence()` and the second argument
  of `new PrismaBundleRepository(prisma, …)`; `PrismaBundleRepositoryOptions` and
  `PRISMA_BUNDLE_REPOSITORY_OPTIONS` are gone. The bundle-version model carries `validFrom` and
  `validUntil`, as `prisma-fragments/05-bundle.prisma` does — a schema that left them out while the
  switch was off adds them now, and `saasicat schema check` names them if it has not.
- **`@saasicat/adapter-drizzle`**: delete `bundle: { validityWindows }` from `drizzlePersistence()`
  and the second argument of `new DrizzleBundleRepository(db, …)`.
- **A `BundleRepository` of your own** implements `findActiveBundleVersion`, which is now required,
  with `buildActiveVersionWhere(asOf)`. `findLatestLive` stays — it is the version a publish chains
  to, not the one on sale.
- **A booking** of a version whose start is still to come is refused with
  `BUNDLE_VERSION_NOT_YET_ON_SALE`, carrying `validFrom`; a version whose successor has taken over
  is refused with `BUNDLE_VERSION_SUPERSEDED`, as before. A superseded version is booked until its
  successor starts.
- **A start or an end with a time of day** is refused, for plan versions as for add-on versions, with
  `…_VALID_FROM_INVALID` or `…_VALID_UNTIL_INVALID`. A version is sold from the first moment of its
  start day to the end of its last day, so a start at 09:00 would leave the morning with nothing on
  sale. The admin sends days; a caller of the API that sends a timestamp sends midnight UTC.
- **A persistence contract harness** no longer has a `bundleValidity` gap to declare for either
  shipped adapter.

No data to migrate, for the reason given for plans above: an add-on version published while the
dates were not kept is on sale since it was published, the next one published closes it on the day
before, and a predecessor superseded without a last day is not on sale.

### A plan change names the version its preview showed

A plan change binds the version its preview showed, or nothing (`SC-CHG-023`). The preview is read
again when the change is submitted, and a version that went on sale in between — a
successor whose start passed while the page was open — is no longer bound at a price nobody saw:

- **`POST billing/plan`** takes `planVersionId`, the preview's `target.planVersionId`. A change that
  names none, where the preview names one, is refused with 400
  `PLAN_CHANGE_VERSION_NOT_NAMED`; one naming a version that is no longer on sale is refused with 409
  `PLAN_CHANGE_QUOTE_CHANGED`, carrying `preview` as it now stands. A change scheduled for the end of
  the term is held to the same. A change that keeps the plan on a subscription bound to a version
  keeps that version and names none, as does one where nothing reads versions; on a subscription
  bound to none, a change of rhythm names the version on sale. The write claims the version the
  change was decided from, so a change made by somebody else in between is refused with 409
  `SUBSCRIPTION_CHANGED` instead of being undone.
- **`useTenantBilling().changePlan(plan, billingCycle, planVersionId)`** takes the version as its
  third argument, `PlanChangePreviewShape.target` carries `planVersionId`, and the `changePlan` prop
  of `PlanChangeWizard` receives it as its third argument. `TenantPlanSection` passes it on; a
  consumer who mounts the wizard directly passes it to `changePlan`.
- **A frontend of your own** sends the `target.planVersionId` of the preview it showed. On 409 it
  shows the `preview` that came with the refusal and asks again, rather than retrying the request.

### The admin says whether a version is on sale

Every admin screen that shows where a plan or add-on version stands now asks the rule the platform
sells by (`SC-PLAN-028`) and says it the same way: a draft, on sale from a day, on sale (until its
last day where one is known), or off sale since a day. "Live" reads "on sale" throughout, and
"superseded" is no longer a state — a predecessor whose successor starts next month is on sale
until then. Nothing changes for an application that mounts the shipped pages and overrides no
catalogue key. Otherwise:

- **`@saasicat/ui-vue/client`** adds `versionSale`, `versionOnSale`, `versionOnSaleOrNext`,
  `describeVersionSale`, `formatDay` and `availableBundle`. `resolvePlans` takes `now` (a `Date`)
  instead of `today` and resolves `onSale` instead of `currentLive`; `countPlans` answers `onSale`
  instead of `live`. `isCurrentlyValid`, `isFutureScheduled`, `isExpired` and `todayIsoDate` are
  removed — ask `versionSale` instead.
- **Catalogue overrides** follow the renamed keys: the state labels live in `common.versionSale`;
  `plans.list.statLive` is `statOnSale`, `plans.list.chipNoLive` and `plans.matrix.chipNoLive` are
  `chipNothingOnSale`, `plans.matrix.chipLiveVersion` and `chipDraftVersion` are one `chipVersion`,
  `plans.publishDialog.supersededNoteLead`/`supersededNoteTail` are one `predecessorNote`, and
  `marketing.admin.noLiveVersion` is `noVersion`. `bundles.status` keeps tooltips under `draft`,
  `scheduled`, `onSale` and `offSale` and a label only for `retired`; `bundles.filter.live` and
  `superseded` are `onSale` and `offSale`; `bundles.kpis.totalSub` takes `{onSale}`. Keys that
  were removed are named in the changeset.

### An operator can retire a version for running subscriptions

New: an operator can retire a plan version no longer on sale for the subscriptions still on it,
naming a replacement on sale; each subscription is told, keeps its version until the end of a term
at least three calendar months after its notice reached an administrator, may cancel without notice
until then, and continues on the
replacement at that date — or switches earlier, paying no more than before until then. How it works
and how to wire it: [Retiring a Version for Running Subscriptions](wire-the-backend.md#retiring-a-version-for-running-subscriptions).
What every installation has to do, whether or not it uses it:

1. **Add the setting to `config/saas.yaml`.** `tenantBilling.orderlyRetirement.termsConfirmed` is
   required, like the notice periods beside it; the file stops loading without it, naming the
   field. Write `false`. Set it to `true` once your terms carry a clause that allows moving a
   customer to another version.

    ```yaml
    tenantBilling:
        orderlyRetirement:
            termsConfirmed: false
    ```

2. **Adopt the announcement table** where version notices are on: `VersionRetirement` from
   `prisma-fragments/18-version-retirement.prisma`, and the migration once, before `db push` where
   you use one. Without the model, `saasicat schema check` lists it as not adopted; with
   `prismaPersistence()` or `drizzlePersistence()`, pass `notAdopted: ['VersionRetirement']` and
   retiring stays off — unless `termsConfirmed` is `true`, which then refuses the start.

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-retirement-is-announced.postgres.sql
    ```

3. **Handle the other kinds of notice.** `SubscriptionNotice` is now `version-offered`,
   `version-retired` or `version-retirement-reminder`; a `SubscriptionNoticePort` narrows on
   `notice.kind` before it reads `notice.offer`. A port that treats every notice that is not an
   offer as a retirement sends the reminder 14 days before the date as a second announcement. A
   retirement notice your port answers with no recipients is not told: the run asks again every
   quarter of an hour until it names somebody, and the retirement's date counts from then.

- **A `SubscriptionUsagePort` of your own** gains the optional `listBoundToVersion`, which retiring
  needs; both shipped adapters have it. Return each subscription's `pendingChangeVersionId` with
  it, or a subscriber who took a newer version's offer is reached as if they stayed — and told of a
  cancellation right that ends when they move.
- **A `SubscriptionNoticeRepository` of your own** implements `record`, `listOfKindSince` and
  `listUndelivered`.
- **A `TenantSubscriptionWritePort` of your own** honours `keepsPendingChange` on
  `changePlanImmediate`, which the move at the date passes: the scheduled-change columns become what
  `scheduledChangeAfterWrite` from `@saasicat/core` says. Otherwise a change the subscriber scheduled
  is lost with the move, or — a change of rhythm alone, recorded on the plan they left — takes them
  back to that plan when it comes due.
- **An `AuditPort` of your own** accepts the platform job's actor: `AuditActor` is `AdminActor` or
  `PlatformJobActor`, whose `userId` is `null` and whose tag reads `job:platform:<job>`. The
  canonical `audit_logs.userId` is nullable for exactly this; a filter of your own on `actorTag`
  sees the `job:` prefix beside `web:` and `cli:`.
- **A persistence contract harness** gains the `versionRetirements` and `subscriptionUsage` members;
  a harness without them declares
  `gaps: ['versionRetirements', 'subscriptionUsage', 'boundSubscriptions']`.
- **`@saasicat/ui-vue`** registers a `versionRetirements` resource, whose `list` answers each
  announcement with its `progress`, and the tenant usage (`UsageSnapshotShape`) carries
  `retirement`, null where none is pending, and `retirementSwitch`, null where the subscription
  cannot switch early; `useTenantBilling` gains `switchToReplacement`.

### A booked add-on and its plan always fit

A plan change, a retirement and an add-on booking ask one question the same way: can this add-on
run beside that plan — allowed there, priced there in the rhythm the booking is billed in, and in
no longer a rhythm than the plan's. A plan change asked only about the rhythm, so an add-on sold
for one plan went on running after a move to another; and a booking made after a change was
scheduled could land on the plan that change moves to.

- **New refusals.** A plan change and the plan chosen at onboarding:
  `BUNDLE_BOOKING_DOES_NOT_FIT_TARGET_PLAN` (`bundleName`, `planName`, `until`). The early switch to
  a retirement's replacement: `RETIREMENT_SWITCH_BUNDLE_CANNOT_FOLLOW` (the same three). A booking,
  its preview and a reinstatement: `BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN`, or
  `BUNDLE_CANNOT_RUN_ON_UPCOMING_CYCLE` where only the rhythm is in the way (both `planKey`,
  `billingCycle`, `from`). A retirement: `RETIREMENT_REPLACEMENT_CANNOT_CARRY_BUNDLES`
  (`count`, `planKey`, `version`). `BUNDLE_BOOKING_OUTLASTS_TARGET_CYCLE` gains `bundleName`, and
  its `until` is now the earliest day the booking could end. An application that words refusals
  itself adds the new codes and the new value; the shipped texts cover English and German until it
  does. The shipped sentences of `BUNDLE_INCOMPATIBLE_WITH_PLAN` and
  `BUNDLE_NOT_PRICED_FOR_THIS_PLAN` no longer show the version's id or the rhythm's raw value,
  since the tenant's add-on dialog now shows them.
- **`TenantBillingModule.forRoot` by hand** takes `bundleRepository` beside
  `subscriptionBundleRepository` and refuses to start with the one and without the other.
  `SaaSiCatModule` passes both, and refuses a persistence bundle that has the bookings without the
  add-on versions (`tenant-billing.requires-bundle-catalogue`).
- **The add-on route** needs `PLANS_AHEAD_TOKEN`, which `TenantBillingModule` exports. An app that
  mounts `SubscriptionBundleModule` by hand puts `TenantBillingModule` in its scope, or the route
  does not start.
- **Code of your own** that calls `SubscriptionBundlesService` or builds a
  `SubscriptionBundlePreviewContext`:
    - `addBundleToSubscription` and the preview context take `plansAhead`: what the provider behind
      `PLANS_AHEAD_TOKEN` answers for the subscription, or an empty list only where nothing is
      scheduled and no retirement was told;
    - `cancelBundleFromSubscription` takes `subscriptionId`, the subscription the booking has to
      belong to, and answers a booking of any other as not found;
    - `reactivateBundle` takes one input — `subscriptionId`, `subscriptionBundleId`,
      `currentPlanKey`, `planCycle`, `parentEndsAt` and `plansAhead` — and answers the same.
- **`BUNDLE_INCOMPATIBLE_WITH_PLAN` from a booking** carries `allowedPlanKeys` as one
  comma-separated string, as the preview's always did, rather than an array.

### An operator can retire an add-on version for the bookings on it

New: an operator can retire an add-on version no longer on sale for the bookings still on it; they
continue on the add-on's version on sale, each told, and may be cancelled without their minimum term
until then. At its date the platform moves each booking and writes the contract that charges it. How
it works and how to wire it: [Retiring an Add-on
Version](wire-the-backend.md#retiring-an-add-on-version). What every installation has to do, whether
or not it uses it:

1. **Adopt the add-on announcement table, or declare it not adopted.** `BundleVersionRetirement`
   from `prisma-fragments/19-bundle-version-retirement.prisma`, and the migration once, before
   `db push` where you use one. Without the model, `saasicat schema check` lists it as not adopted;
   with `prismaPersistence()` or `drizzlePersistence()`, pass
   `notAdopted: ['BundleVersionRetirement']` and retiring add-on versions stays off, while retiring
   plan versions works as before.

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-an-add-on-retirement-is-announced.postgres.sql
    ```

2. **Handle the new kind of notice.** `SubscriptionNotice` gains `bundle-version-retired`, one per
   booking an add-on retirement reaches. A port that narrows on `notice.kind` and treats whatever it
   did not name as a reminder sends an add-on's retirement as a plan version's reminder; a port that
   checks every kind is exhaustive no longer compiles until it names this one.

- **A `SubscriptionBundleRepository` of your own** gains the optional `listOfVersion` and
  `moveToVersion`, and **a `SubscriptionUsagePort` of your own** the optional `listByIds`; retiring
  an add-on version needs all three, both shipped adapters have them, and a start with confirmed
  terms is refused without them. `moveToVersion(id, from, to)` writes `to` only while the booking is
  still on `from`, and answers `null` where it is not, so a second run or a concurrent change is
  never written over.
- **A persistence contract harness** gains the `bundleVersionRetirements` member; a harness without
  it, or without the three methods above, declares
  `gaps: ['bundleVersionRetirements', 'bookingsOfVersion', 'bookingsMoved', 'subscriptionsById']` as
  far as it lacks them.
- **With `versionNotices.includeCron: false`**, your scheduler calls
  `BundleRetirementMoveService.moveDue(new Date())` every quarter of an hour, beside
  `BundleVersionRetirementService.sendUndelivered(new Date())`. Without it no booking moves, and its
  periods from the date wait for the move.
- **`ContractFreezeSourcePort.loadBookedBundles`** hands each running booking's line with its
  version as `sourceVersionId`, as the charge journal already asks. A move whose contract would hold
  no line for the replacement is refused, and the booking goes back onto the version retired.
- **Two audit actions**, `BUNDLE_VERSION_RETIREMENT_MOVE` and
  `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED`, on the entity `SubscriptionBundle` by the actor
  `job:platform:add-on-retirement-moves`. A move that cannot be made is recorded once per process,
  with its `reason`.
- **Deleting an add-on** is refused while bookings still move onto one of its versions:
  `BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING` (`count`, `bundleKey`). An application that words
  refusals itself adds it; the shipped texts cover English and German until it does.
- **A booking that ended before its move came** — the run having missed its date, and the booking or
  its subscription ending since — is not moved: its periods from the date are charged at the version
  it ran on, and the add-on's retirement list counts it as `ended` rather than `overdue` or
  `notTold`.
- **The retirement lists** answer `progress.notToldReasons` beside `notTold`, for plan and add-on
  versions alike, and the administration shows them.
- **The charge journal** reads a booking's end as every other reader does,
  `canceledEffectiveAt ?? canceledAt`: a booking on a row from before the two dates separated is no
  longer charged past its `canceledAt`.
- **A booking may switch early** to its retirement's replacement (`SC-BUN-054`):
  `POST /billing/subscription-bundles/:id/retirement/switch` with `{ bundleVersionId }`, the version
  the page showed, behind `TenantAdminGuard`. The tenant's booking list carries `retirementSwitch`
  beside `retirement` — `BundleRetirementSwitchTerms`, which names the rhythm its prices are for;
  `useTenantBilling().switchBundleToReplacement` and
  `useTenantSubscriptionBundles().switchToReplacement` take it, and `TenantBundleStore` emits
  `switch` and takes `switchingId` and `note`. One new refusal,
  `BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES` (`bundleName`, `date`), where the plan or its rhythm
  changes before the date; the plan's `RETIREMENT_SWITCH_NOT_PENDING`, `RETIREMENT_SWITCH_IN_TRIAL`
  and `RETIREMENT_SWITCH_CHANGED` answer for add-ons too. An application that words refusals itself
  adds the new code; the shipped texts cover English and German until it does.
- **A contract written by an early switch** to a dearer replacement carries a generated discount
  line for the add-on (`SC-BUN-055`): its `metadata.priceHold` names the booking that switched
  (`subscriptionBundleId`) and a `bundleVersionId` where a plan's names a `planVersionId`. Code of
  your own that reads contract lines tells the two apart by that field. The early switch of a plan
  writes such a line for each add-on that costs more beside the replacement as well, and it names
  `besidePlan` too ([An early switch of the plan holds the price of an
  add-on](#an-early-switch-of-the-plan-holds-the-price-of-an-add-on)).
- **The cancellation without the minimum term ends** once a booking has switched:
  `BundleVersionRetirementService.pendingForBooking` answers only while the booking is still on the
  version retired.
- **A booking is reminded once** before its add-on version's retirement takes effect, where staying
  put costs it something (`SC-BUN-056`): your `SubscriptionNoticePort` is handed a new kind,
  `bundle-version-retirement-reminder` (`BundleVersionRetirementReminder`, the notice with
  `switchTerms`). A port that switches on `kind` adds it, and a scheduler of your own calls
  `BundleRetirementReminderService.remindDue` after the moves and the switches.
- **Code of your own that cancels a booking** through `SubscriptionBundlesService` or previews it
  through `SubscriptionBundlePreviewService` passes `minimumTermLapses` where a retirement told for
  the booking is still to take effect; the shipped route decides it from the server's clock.
- **Three new refusals**, for a booking on a version being retired that the announcement did not
  reach, answered to its reinstatement: `BUNDLE_RETIREMENT_REINSTATE_REFUSED` (`bundleKey`,
  `version`, `replacementVersion`, `bookableFrom`); `BUNDLE_RETIREMENT_REINSTATE_SUBSCRIPTION_ENDS`
  (`bundleKey`, `version`, `replacementVersion`) where the subscription ends by then as well; or
  `BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_CANNOT_RUN` (the same three) where the replacement cannot
  run beside the plan the subscription is on when the booking ends, or one it is set to move to
  after it. An application that words refusals itself adds them; the shipped texts cover English and
  German until it does.
- **Twelve months between two retirements** now count from delivery, for plan versions as well: a
  notice still waiting holds no announcement back, and when it can go out it waits instead while the
  subscription was told of another within the twelve months.
- **A plan change asks the replacement** of an add-on retirement told for a booking, and is refused
  where that version could not run beside the target plan:
  `BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN` (`bundleName`, `version`, `from`, `planName`) in the
  preview, `RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW` (the same four) for the early
  switch. While that date is ahead and the booking is not cancelled yet, both name the version and
  its date rather than a day to wait for, since cancelling then ends the booking before it;
  otherwise the codes of a booking that cannot follow name the day it can end. An application that
  words refusals itself adds them.
- **`@saasicat/ui-vue`** registers a `bundleVersionRetirements` resource, and the tenant's bookings
  (`SubscriptionBundleShape`, `useTenantSubscriptionBundles`) carry `retirement`, null where none
  stands. The add-on page's label for a deleted add-on reads "Deleted" rather than "Retired"; its
  keys, `bundles.filter.retired` and `bundles.status.retired.label`, are unchanged, so an override
  of them keeps its words.

### A subscriber is offered a newer version of a booked add-on

A booking keeps its add-on version, and a newer one of the same add-on is offered beside it, judged
in the booking's rhythm; an improvement and more for more are taken at once, one that takes something
away is scheduled for the end of the booking's term and made by the quarter-hour run. How it works:
[Offering a Newer Add-on Version](wire-the-backend.md#offering-a-newer-add-on-version). What every
installation has to do:

1. **Run the migration, and adopt the fragments.** `subscription_bundles` gains
   `pendingBundleVersionId` and `pendingVersionEffectiveAt`, with a foreign key to `bundle_versions`
   and an index; fragments 05 and 11 name their two relations between `BundleVersion` and
   `SubscriptionBundle` now (`SubscriptionBundleVersion`, `SubscriptionBundlePendingVersion`), so a
   schema of your own takes both models over as they stand. Apply `constraints.postgres.sql` after
   it, as on every deployment: it holds the two columns to being set together.

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-an-add-on-switch-waits-for-its-term.postgres.sql
    ```

2. **Handle the new kind of notice.** With version notices on, `SubscriptionNotice` gains
   `bundle-version-offered` (`BundleVersionOfferedNotice`), one per booking and version offered. A
   port that switches on `kind` adds it.

3. **Expect a refusal at checkout.** `CheckoutOfferService.conclude` refuses an offer for a tenant
   with a contract in force when the offer's would take effect, or one beginning after it
   (`CHECKOUT_OFFER_CONTRACT_IN_FORCE`), where it used to write a second contract beside the first;
   and an offer naming another version of an add-on the tenant has booked
   (`CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION`). An application that words refusals itself
   adds both; the shipped texts cover English and German until it does.

- **A `SubscriptionBundleRepository` of your own** returns the two new fields on every record (null
  where nothing is scheduled) and gains the optional `scheduleVersion`, `unscheduleVersion` and
  `listScheduledVersionsDue`. Without them, or without version notices, a version that takes
  something away is not offered, and the start says so once. With version notices, the offer's
  notice needs `listOfVersion` on it and `listByIds` on a `SubscriptionUsagePort` of your own, or
  the start is refused.
- **A persistence contract harness** gains a scenario for a scheduled switch; a harness without the
  three methods declares `gaps: ['bookingsScheduled']`.
- **With `versionNotices.includeCron: false`**, your scheduler calls
  `BundleVersionNoticeService.sendDue(new Date())` beside the plan's notices and
  `BundleVersionSwitchRunService.switchDue(new Date())` after the moves. Without the second, no
  scheduled switch is made, and the booking's periods from its moment wait for it.
- **The tenant's booking list** carries `offer` (`BundleVersionOfferView`) and `pendingVersion`;
  `useTenantBilling().acceptBundleVersionOffer` and
  `useTenantSubscriptionBundles().acceptVersionOffer` take an offer, `TenantBundleStore` emits
  `takeOffer` and takes `offeringId`, and `VersionOfferCard` shows an add-on's offer given
  `bundleLabel`. The tenant texts gain `bundleOffer*`.
- **The early switch to a retirement's replacement is audited** as
  `SWITCH_ADD_ON_TO_RETIREMENT_REPLACEMENT`, and like the plan's switches it now needs the request
  to name its user (`userIdResolver` at the root of the options, by default `req.user.sub`, then
  `req.user.id`); one that names none is refused with `TENANT_CONTEXT_MISSING`.
- **A version named that is no longer offered** beside a booking is refused with
  `BUNDLE_VERSION_OFFER_CHANGED` (`bundleVersionId`) and the offer as it stands. An application
  that words refusals itself adds it; the shipped texts cover English and German until it does.
- **The charge journal** writes the difference an add-on switch adds with the origin
  `bundleChange`. Code of your own that reads the journal's origins adds it.
- **An add-on retirement does not reach** a booking whose scheduled switch lands by its date: the
  preview lists it as `changes-before`.
- **A plan change asks a scheduled add-on switch** as it asks a told replacement: where the version
  a booking switches to could not run beside the target plan, the preview refuses with
  `BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN`. A booking with both is asked about both, in the
  order it reaches them; a switch landing before the retirement's date leaves the replacement
  unasked (`SC-BUN-061`).
- **A version offer beside a told retirement** — of a plan version or of an add-on version — no
  longer offers the retirement's replacement, which the early switch reaches at the price it holds,
  nor a version that takes something away; a newer version that applies at once is still offered
  beside the notice (`SC-SUB-040`, which supersedes `SC-SUB-020`, and `SC-BUN-057`). A plan offer
  for the replacement taken through `POST /billing/version-offer/accept` is refused with
  `VERSION_OFFER_CHANGED` and no offer; the early switch takes the subscription there.

### An operator can withdraw a feature from everybody who holds it

When a reason outside the platform takes a feature away, the operator withdraws it from a date: it is
granted to nobody from then, everybody who holds it is told at once and pays less for the time
without it, and may end at once while it is missing. How it works:
[Withdrawing a Feature](wire-the-backend.md#withdrawing-a-feature). It comes with version notices:
where `tenantBilling.versionNotices` is not set, the platform keeps no withdrawal, serves none of
their routes and reads none in an entitlement check. Such an installation may leave the fragment
and the migration out; if it does, it declares `FeatureWithdrawal` in `notAdopted`, since turning
version notices on later would otherwise hand the platform a store over a table that is not there. A
schema that has the table keeps it out of `notAdopted`, or withdrawals stay off once version notices
are on. Every installation with version notices on has to do this:

1. **Run the migration, and adopt the fragment.** `feature_withdrawals` keeps one row per
   withdrawal, with a partial unique index that holds a feature to one withdrawal not lifted. Adopt
   `prisma-fragments/21-feature-withdrawal.prisma` — or declare the model in `notAdopted` — and
   apply `constraints.postgres.sql` after it, as on every deployment. Run it before the new version
   serves a request: once the persistence bundle can keep withdrawals, every entitlement check reads
   them, so without the table every check fails — not only the new routes.

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-feature-is-withdrawn.postgres.sql
    ```

2. **Handle the new kinds of notice.** With version notices on, `SubscriptionNotice` gains
   `feature-withdrawn` (`FeatureWithdrawnNotice`), `feature-withdrawal-lifted`
   (`FeatureWithdrawalLiftedNotice`) and `ended-at-once` (`EndedAtOnceNotice`). A port that switches
   on `kind` adds all three; one whose last branch catches every other kind would send them as
   whatever that branch sends.

3. **Expect the journal's new entries.** The charge journal writes a reduction for the days without
   a withdrawn feature, credits the rest of a period already charged and the unused rest of what
   ends at once with the origin `credit`, and takes a reduction back with the new origin
   `reductionTakenBack`. Code of your own that reads the journal's origins adds it; paying a credit
   out is yours, since SaaSiCat starts no refund (`SC-PRIC-076`, which supersedes `SC-PRIC-003`).

- **It is offered only where every subscription it reaches can be found.** A `SubscriptionUsagePort`
  of your own needs `listBoundToVersion` and `listByIds`, a `SubscriptionBundleRepository` of your
  own `listOfVersion`, and the plan repository `listVersions`; without them the administration does
  not offer the action and nothing else changes.
- **Ending at once what is already cancelled** for a later date needs the new optional `endNow` on
  a `TenantSubscriptionWritePort` and a `SubscriptionBundleRepository` of your own. Without it that
  end is refused with `FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED` and the cancellation stands; ending
  at once anything not cancelled works without it.
- **A persistence contract harness** gains scenarios for a withdrawal and for ending at once; a
  harness without them declares `gaps: ['featureWithdrawals', 'bookingsEndedNow',
'subscriptionsEndedNow']` as it lacks each.
- **The manifest** carries the capability `features.withdraw` where the routes are served, the
  standard page `featureWithdrawals` (`/admin/feature-withdrawals`), and the audit actions
  `FEATURE_WITHDRAW`, `FEATURE_WITHDRAWAL_LIFT`, `END_SUBSCRIPTION_AT_ONCE` and
  `END_ADD_ON_AT_ONCE`. An admin shell that lists its pages by hand adds the page.
- **`/billing/feature-registry`** marks a feature withdrawn now or from a date ahead with
  `withdrawn`: each withdrawal of it not over yet, the earliest first, with its reason,
  `effectiveFrom` and `liftedFrom`. `OnboardingConfigurator` and
  `MySubscriptionBundlesPage` take that registry as the optional `featureRegistry` to mark it beside
  the features they name; `TenantPlanSection` reads it on its own. Both `TenantPlanSection` and
  `MySubscriptionBundlesPage` show the withdrawals reaching the subscription, with the ends at once,
  and read `/billing/feature-withdrawals` for it — a route that answers 404 where withdrawals are
  off, which hides them. The tenant texts gain `featureWithdrawn*` and `endAtOnce*`, and the feature
  matrix's slot row gains `withdrawn`.
- **New refusals** — the `FEATURE_WITHDRAWAL_*` codes. An application that words refusals itself
  adds them; the shipped texts cover English and German until it does.
- **What reaches a running contract** is now two things rather than one: a feature without its
  code, and a withdrawn feature (`SC-ENTL-026`, which supersedes `SC-ENTL-021`). Add-ons and
  bookings follow: an add-on that grants a withdrawn feature can be ended at once on its own
  (`SC-BUN-062`), which `SC-BUN-063`, `SC-BUN-064` and `SC-BUN-065` say beside the rules they
  supersede (`SC-BUN-009`, `SC-BUN-015`, `SC-BUN-016`).

### A tenant is held to its state on every request

Required wherever `tenantBilling` is on. SaaSiCat keeps the reasons a tenant is held back — a
suspension, an invoice unpaid on its due date, a subscription that ended, a deletion under
way — and every tenant request is checked against the strictest of them (`SC-ADM-062`): read-only
refuses a write, a suspension refuses everything, and the operator acting as the tenant is held
back only by a deletion. Each reason is recorded by what brings it, as the sections below say. To
adopt it:

1. Add `TenantAccessHold` from `prisma-fragments/28-tenant-access-hold.prisma` to your schema.
2. Run the migration once, before `db push` where you use one, and apply `constraints.postgres.sql`
   after the push — the partial unique index that keeps one open reason per tenant, kind and
   reference, and the check on `kind`, are two things `db push` does not know:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-tenant-access-holds-are-kept.postgres.sql
    ```

3. Both shipped adapters provide `persistence.core.tenantAccessHolds`. A bundle without it is
   refused at start (`tenant-access.requires-holds-port`); an adapter of your own implements
   `TenantAccessHoldPort`.
4. Ask the check at the end of your own authentication guard, once the request's tenant is known —
   one place covers every route that guard covers:

    ```ts
    constructor(@Inject(TenantAccessService) private readonly access: TenantAccessService) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const user = await this.authenticate(context); // what your guard does today
        await this.access.enforce(context, user.tenantId, {
            actingAsOperator: user.impersonatedBy !== undefined,
        });
        return true;
    }
    ```

    At sign-in, where there is no route to read a method from, ask
    `access.assertAllowed(tenantId, { writes: false })`; a scheduled job that writes for a tenant
    asks `assertAllowed(tenantId, { writes: true })`, or reads `accessOf(tenantId)`.

5. Mark a route that writes nothing under a writing method with `@WritesNothing()` — a preview, a
   PDF rendered from data already there, an export's test run — and a `GET` that writes with
   `@Writes()`. Without a mark the method decides: `GET`, `HEAD` and `OPTIONS` read.

The platform's own tenant routes check the same state behind your guards, through
`ComposedTenantAuthGuard`; there is nothing to wire for them. A request your guard already checked
for the same tenant is not checked again, so the operator your guard lets through as acting as the
tenant passes there too; one your guard did not check is checked as a tenant user's.

- **A refusal** is a `403` with `TENANT_READ_ONLY`, `TENANT_SUSPENDED` or `TENANT_BEING_DELETED`
  and the open reasons in `params.reasons`, each with its `kind` and `since`. An operator's note on
  a suspension is not in it. The shipped texts cover English and German.
- **Under row-level security** the check reads a tenant's reasons, and what they name, through
  your `RlsBypassPort` (`SC-SEC-022`): it runs in your guard, before your interceptor opens the
  tenant's frame, where a policy on `tenant_access_holds` does not see the request's tenant. Read
  through the bypass, by the tenant your guard passes, the state is the same in a guard, a handler
  and a job. Nothing changes in your guard. A port that only calls through reads in the caller's
  frame, so with a policy on the platform's tables bind one that lifts it, or let the policy pass the
  platform's reads. A `TenantAccessModule` wired by hand, without `SaaSiCatModule`, reaches the port
  through `imports` — the module that provides it, such as your `AdminModule.forRoot(...)`.
- **A persistence contract harness** gains the `tenantAccessHolds` member; a harness without it
  declares `gaps: ['tenantAccessHolds']`.
- **Your own tests** that compose `SaaSiCatModule` with `tenantBilling` need the store in
  `persistence.core`: `FakeTenantAccessHoldRepository` from `@saasicat/nest/testing` keeps it in
  memory and starts empty.

### A suspension is the platform's own record

Suspending and reactivating a tenant in the administration now record and lift a `suspended`
reason in `tenant_access_holds` (`SC-ADM-062`), and the check of the previous section holds the
tenant to it. Nothing of the application's is written any more: `AdminResourcesPort.setTenantActive`
is gone, and with it the subscription status a suspension used to set — a suspension is not an
overdue invoice, and reactivating no longer sets every subscription of the tenant to `ACTIVE`, a
cancelled one included. To adopt it:

1. Remove `setTenantActive` from an `AdminResourcesPort` of your own, and let its `listTenants`
   honour the two filters `AdminTenantListFilter` gains, in its query and before it cuts the list to
   a page: `mayAct: true` asks for a tenant whose own flag is on and that is not among
   `heldBackTenantIds`, `mayAct: false` for one whose flag is off _or_ that is among them. The
   platform answers `ACTIVE` and `INACTIVE` with them, and a filter applied after the cut would lose
   every tenant past it. The shipped Prisma adapter does both.
2. At sign-in, ask `TenantAccessService.assertAllowed(tenantId, { writes: false })` rather than
   reading a suspension off your own tenant flag.
3. A tenant suspended before this release carries that suspension in your tables, not the
   platform's: `isActive: false` on the tenant, and `PAST_DUE` on every one of its subscriptions,
   both written by the old suspension. Nothing writes either back any more, so undo both first —
   set `isActive` to `true`, and give each subscription the status it had before, which only your
   own records still know (the old suspension overwrote it): `ACTIVE` for a paying one, `TRIAL` for
   a trial, `CANCELED` for a cancelled one. Then suspend the tenant again from the administration
   after the deploy, or insert its row into `tenant_access_holds` with `kind = 'suspended'`.
   Skipped, the tenant stays deactivated by your own flag after it is reactivated, and the
   administration offers no way back.

- **The administration's tenant rows** gain `access`, and `isActive` there says whether the tenant
  may act at all: false for a tenant your application deactivated, and for one the platform
  suspended or is deleting. A page that reads `isActive` keeps showing a suspension. The list's
  `status` filter values `ACTIVE`, `INACTIVE` and `SUSPENDED` are answered by the platform, through
  the filters above, and no longer reach the adapter as a status; any other value still does.
- **Two new refusals:** suspending a suspended tenant answers `409 TENANT_ALREADY_SUSPENDED`,
  reactivating one that is not suspended `409 TENANT_NOT_SUSPENDED`.
- **`adminResources` on its own** now composes the tenant access module, and the start needs
  `persistence.core.tenantAccessHolds` for it as well.
- **The administration** offers reactivating only for the platform's own suspension, read from
  `access`; `tenantActionVisible` from `@saasicat/ui-vue/vue` is the rule for a page of your own.

### An invoice unpaid on its due date makes the tenant read-only

Wherever `config/saas.yaml` names `invoicing`, an invoice still open on its due date makes its
subscriber's tenant read-only from that day until it is paid (`SC-PRIC-104`): the quarter-hourly
invoice run records an `overdue` reason for it, the payment that settles it lifts the reason at
once, and the next run lifts any whose invoice no longer owes. There is no grace period and nothing
to configure; a direct debit sent on the due date holds nobody back until the bank refuses it. To
adopt it:

1. A scheduler of your own (`chargeJournal.invoices.includeCron: false`) calls
   `OverdueInvoiceService.holdBackDue(now)` after `InvoiceCollectionService.collectDue(now)`.
2. Mark with `@WritesNothing()` every route of yours a read-only tenant still needs under a writing
   method, as the section on the check says: from this release on, an unpaid invoice makes the
   difference.
3. Deploy knowing that the first run after it holds back every tenant whose invoice is unpaid on or
   after its due date already.

- **Starting a payment** stays open under read-only while one of the subscriber's invoices is
  open, for a user holding the billing permission: paying now, the new
  `POST billing/account/pay`, and replacing the payment method, `POST billing/payment-method/setup`.
  Both carry the mark the check reads, so your guard's `enforce` lets them through as the platform
  does. Nothing to wire; a suspended tenant cannot.
- **`TenantAccessService.assertAllowed`** takes `startsPayment: true` beside
  `writes: true` for the same exception where there is no request to read the route from.
- **Paying now** collects every open invoice at once with the payment method in use, and a payment
  method the subscriber confirms collects them too, from the day each invoice named or at once where
  it has passed, an invoice issued while none was in use included.
  `TenantAccountCard` shows the button; a page of your own calls `useTenantAccount().payNow()` and
  reads `started` (`TenantPaymentStarted`). Texts of your own for the tenant section gain the
  `accountPay…` keys, of which `accountPayNowHint` names `{date}`, the day a direct debit announced
  now is collected on (`directDebitCollectedOn` on the account); the shipped English and German
  stand in where you leave them out.
- **`InvoiceCollectionRepository.listDue`** also answers an invoice issued without a payment method,
  once its subscriber has one in use and the invoice still owes something, so the quarter-hourly
  run collects what a confirmation did not reach. The shipped adapters do; an adapter of your own
  follows, and the persistence contract checks it.
- **Nothing is collected past the due date of the platform's own** (`SC-PRIC-101`, `SC-PRIC-129`):
  a second card charge only where it falls by the due date, a refused direct debit not announced
  again, and a payment method in use after a reversal only where it reaches the account by then.
  Past it the subscriber pays now or enters a payment method. What was planned before the upgrade is
  taken up as planned, past the due date included. Your `InvoiceMailPort.tell` words two
  more things: `next.action` `pay-now` on a failure and a reversal notice — the payment method in
  use can still pay it, in the billing area — and `readOnlyFrom`, the day the tenant is read-only
  from until it is paid, or `null`. Say both plainly; an exhaustive switch over `next.action` stops
  compiling until it handles `pay-now`.
- **`TenantPaymentMethodCard`** says before replacing the payment method that a new card is charged
  at once for what is due and a new direct debit not before `directDebitCollectedOn`, which
  `GET /billing/payment-method` now answers beside `paymentMethod` (`SC-PRIC-103`). Pass it
  `formatDate` where you mount it on its own — without it the day reads `YYYY-MM-DD`; texts of your
  own gain `paymentMethodReplaceWait` with `{date}`.
- **`TenantDetailPage`** lists under "Access" every reason a tenant is held back for, from
  `accessReasons` on the tenant's detail (`SC-ADM-053`). An `AdminResourcesPort` of your own changes
  nothing: the platform adds the reasons to what the port answers.
- **The tenant's users read why** (`SC-ADM-054`): mount `TenantAccessBanner` behind your sign-in.
  It reads `GET billing/access`, which tells a user holding the billing permission the invoice by
  its number and whether it can be paid there and refuses no user of the tenant, again every minute
  while the page is open; `useTenantAccessState` from `@saasicat/ui-vue` does the
  same for a banner of your own. Both routes carry the new mark `reads-its-state`, which lets them
  through in every state, suspended and being deleted included; your guard's `enforce` reads it as
  the platform does, so nothing to wire. Texts of your own for the tenant section gain the
  `accessReason…` keys and `accessAskBilling`; the state's own sentence is the refusal's
  (`TENANT_READ_ONLY`, `TENANT_SUSPENDED`, `TENANT_BEING_DELETED`).

### A subscription that ended is recorded with the day its data goes

Required wherever `tenantBilling` is on. Once a subscription's cancellation lands, the platform
records its end with a deletion day and holds the tenant read-only until then (`SC-CANC-027`,
`SC-ADM-062`): whichever path declared the cancellation, the tenant's own or your application's. To
adopt it:

1. Add `tenantBilling.endOfSubscription.readOnlyDays` to `config/saas.yaml`. It is required and has
   no default; the loader refuses a file without it. The deletion day is the first day after it.
   `reminderDaysBefore` beside it is required as well
   ([A tenant is reminded before its data is deleted](#a-tenant-is-reminded-before-its-data-is-deleted)).
2. Add `SubscriptionEnd` from `prisma-fragments/29-subscription-end.prisma` to your schema and run
   the migration once, before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-subscription-ends-are-kept.postgres.sql
    ```

3. Both shipped adapters provide `persistence.core.subscriptionEnds`; a bundle without it is refused
   at start (`subscription-ends.requires-store`). A `SubscriptionUsagePort` of your own adds
   `listCancelled()`, every subscription with either cancellation date set, landed or not; the start
   refuses a port without it.
4. Import `ScheduleModule` in your application: the end is recorded by a quarter-hourly run. Where
   you schedule your own runs, set `tenantBilling.subscriptionEnds.includeCron: false` and call
   `SubscriptionEndService.recordEnded(new Date())`, then
   `DeletionReminderService.remindDue(new Date())`, then
   `TenantDeletionService.deleteDue(new Date())`.
5. Deploy knowing that the first run after it records every subscription whose cancellation landed
   before: its tenant becomes read-only, and its deletion day is counted from the day of that run, so
   nobody is given less than the period's notice. The day is kept, and the tenant is deleted on it
   ([A tenant is deleted on its day through your erasers](#a-tenant-is-deleted-on-its-day-through-your-erasers)).

- **A trial that runs out unbought** ends when your application calls
  `TrialEndService.endRanOut(tenantId, actor)` from the run that decides it does not convert: a
  `PAST_DUE` status of your own holds nobody back since the platform keeps the tenant's state.
- **Your own tests** that compose `SaaSiCatModule` with `tenantBilling` need the store in
  `persistence.core`: `FakeSubscriptionEndRepository` from `@saasicat/nest/testing` keeps it in
  memory, and a catalogue built in code needs `tenantBilling.endOfSubscription` with both its
  members.

### A tenant is told its deletion day before it ends its subscription

Required wherever `tenantBilling` is on. Before a tenant confirms its cancellation, or ends its
subscription at once while a feature is withdrawn, it reads the last day it can still read its data
on and the day the data is deleted, and the day it confirmed is the one its end is recorded with
(`SC-CANC-021`, `SC-CANC-029`). A later change to `tenantBilling.endOfSubscription.readOnlyDays`
moves no day a tenant was told, and neither does an end that lands earlier than announced
(`SC-CANC-030`). The day is kept in a record of its own, apart from the end, because it is told
before the subscription has ended. To adopt it:

1. Add `SubscriptionEndAnnouncement` from `prisma-fragments/30-subscription-end-announcement.prisma`
   to your schema and run the migration of the previous section, before `db push` where you use one.
   It creates `subscription_end_announcements` beside `subscription_ends`, and where it ran before
   it creates only what is missing:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-subscription-ends-are-kept.postgres.sql
    ```

2. Both shipped adapters keep the announcements in `persistence.core.subscriptionEnds`. A
   `SubscriptionEndPort` of your own adds `announce`, which records one per subscription and answers
   `null` where the subscription has one already, and `listAnnouncedFor`; a persistence contract
   harness that wires `subscriptionEnds` checks both. `FakeSubscriptionEndRepository` from
   `@saasicat/nest/testing` keeps them in memory for your own tests.
3. The shipped tenant pages state the days by themselves: the cancellation dialog of
   `TenantPlanSection`, the plan card of a cancelled subscription, and the dialog that ends at once.
   Texts of your own for the tenant section gain `deletionAnnounced`, which names `{readOnlyUntil}`
   and `{deletesOn}`; the shipped English and German stand in where you leave it out.
4. A cancellation screen of your own reads `cancellation.deletion` from `GET billing/usage` —
   `readOnlyDays`, `readOnlyUntil` and `deletesOn`, days in the installation's zone — and sends the
   day it showed as `expectedDeletesOn` with `POST billing/cancel`, as
   `useTenantBilling().cancelSubscription(expectedEffectiveAt, expectedDeletesOn)` does. Where the
   server works out another day — the period changed, or a midnight passed on a cancellation that
   lands at once — it refuses with `409 CANCELLATION_TERMS_CHANGED` and the days that apply now as
   `deletion`, and writes nothing: show the new day and ask again (`SC-CANC-031`). A repeat of a
   cancellation already told a day is not refused, whatever day it sends: it changes nothing and
   answers the day on record. The answer's `deletion` is the day recorded. For a subscription
   already cancelled, `announcedDeletion` in `GET billing/usage` is the day it was told, or `null`.
   Once a cancellation is declared, `cancellation.deletion` is the day confirming it again leaves on
   record — the day it was told, or else the one counted from the date it lands on, which is the day
   a repeat is held to — and `null` once it has landed.
   Ending at once works the same way: the preview's `deletion`, `expectedDeletesOn` with
   `POST billing/feature-withdrawals/:id/end`, as
   `useTenantFeatureWithdrawals().end(withdrawalId, null, expectedDeletesOn)` sends it, and the same
   refusal. A booking that ends alone deletes nothing: its preview and its answer carry
   `deletion: null`, and it is sent no day.
5. Name both days in the message your `SubscriptionNoticePort` sends for an `ended-at-once` notice:
   where the subscription ended, `EndedAtOnceNotice` carries them as `deletion`. It is `null` for a
   booking, and absent from a notice recorded before this release.

- **Code that calls into the platform** changes in two places. `EndAtOnceService.end` takes who
  confirms as a fifth argument, `EndAtOnceConfirmation`: `by`, an actor tag as the audit log writes
  one, and the optional `expectedDeletesOn`. `TenantBillingController`'s constructor no longer takes
  the notice periods, the retirements or the contract store, and takes
  `SubscriptionCancellationService` last; only code that builds the controller by hand, such as a
  test, notices.
- **The audit entries** `CANCEL_SUBSCRIPTION` and `END_SUBSCRIPTION_AT_ONCE` name `deletesOn` and
  `readOnlyDays`, `null` where no day was recorded. Declaring a cancellation again writes
  `ANNOUNCE_DELETION_DAY` where it records the day, with `effectiveAt`, `deletesOn` and
  `readOnlyDays`; the manifest names it for the audit page.
- **A day is recorded under the subscription's `id`.** A `SubscriptionUsagePort` of your own that
  answers a subscription without it tells its tenant no day, and says so once in the log; the end is
  given its day when it is recorded.
- **Recording the day can fail** after the cancellation is written. The cancellation stands and the
  request answers the failure; declaring it again records the day, after the same check of what the
  page showed (`SC-CANC-032`). Ending at once has no repeat, and its request does not fail for it:
  where its day cannot be recorded, the end stands, the request answers it with `deletion: null`,
  its audit entry names no day, one error line is logged, and the end is given its day when the run
  records it. Its `ended-at-once` notice still names the days its page showed; the run counts the
  day from the day the subscription ended, so the day recorded is that one, or a later one where the
  run records the end after midnight.
- **A cancellation declared before this release** has been told no day. Its tenant is told one when
  it declares the cancellation again before it lands; otherwise its end is given its day when it is
  recorded, as before. Nothing is backfilled.
- **A cancellation your application moves later** than the end announced is recorded with a day
  counted from the period, as one told none (`SC-CANC-030`): the day announced could come before the
  end itself. `announcedDeletion` goes on answering the day announced; only the recorded end follows
  the move.

### A tenant that is read-only may still leave

Nothing to wire. A tenant that is read-only — an invoice unpaid on its due date, or a subscription
that ended — can still leave in every way it leaves on its own: its administrator declares the
cancellation of its subscription (`POST billing/cancel`), cancels an add-on
(`DELETE billing/subscription-bundles/:id`), and ends either at once while a feature is withdrawn
(`POST billing/feature-withdrawals/:id/end` and `…/bookings/:subscriptionBundleId/end`)
(`SC-ADM-062`, `SC-CANC-001`). Refusing it would bill a tenant that is behind with a payment for a
period it does not want. What it owes stays owed, and it stays read-only for as long as its reason
holds.

- **The four routes carry the mark `leaves`** (`@Leaves()`), which your guard's
  `TenantAccessService.enforce` reads as the platform's check does, so your own authentication guard
  lets them through without a change. Who may cancel is still `TenantAdminGuard`'s.
- **A suspended tenant, and one being deleted, still cannot leave**: lifting a suspension is the
  operator's.
- **Everything else a read-only tenant writes stays refused**: reinstating an add-on, booking one,
  changing the plan.
- **`TenantAccessService.assertAllowed`** takes `leaves: true` beside `writes: true` for the same
  exception where there is no request to read the route from.
- **A route of your own through which a tenant leaves** carries `@Leaves()` from
  `@saasicat/nest`, as the platform's do, and nothing that does more than leave: everything a marked
  route writes is let through under read-only.
- **An exhaustive switch over `TenantAccessMark`** of your own gains the member `'leaves'`.

### A tenant takes its own export before its data is deleted

Required wherever `tenantBilling` is on: **the application does not start without the new port,
or the declaration that it delivers the export itself.** Once the end of a tenant's subscription is
recorded
([A subscription that ended is recorded with the day its data goes](#a-subscription-that-ended-is-recorded-with-the-day-its-data-goes)),
the tenant's administrator takes everything your application keeps for the tenant as one file,
until its data is deleted (`SC-PRIV-020`). SaaSiCat cannot know what your application keeps for a
tenant, so your application produces the file. Either it hands the file over and the platform
serves it from `GET billing/export`, or — where the file cannot be held in memory, such as a ZIP of
every document — it delivers the file from a download of its own and reports each one that went
out in full ([Where your application delivers the export itself](#where-your-application-delivers-the-export-itself)).
Either way the platform records every download and shows the downloads to the operator. To adopt
the port:

1. Implement `TenantDataExportPort` from `@saasicat/core` and pass it as
   `tenantBilling.subscriptionEnds.export`. The option is required in `SaaSiCatModule`'s types,
   so the compiler points out that it is missing; a start without it, from code the compiler did
   not check, is refused (`subscription-ends.requires-export`):
   "`tenantBilling.subscriptionEnds.export` is missing: wherever the end of a subscription is kept,
   the application hands over the tenant's full export through a TenantDataExportPort, or declares
   `{ deliveredBy: 'application' }` and delivers it itself, because the read-only period before the
   deletion day exists for the tenant to take it (SC-PRIV-020)." A minimal port, around a collector
   your application already has or writes for it:

    ```ts
    import { Injectable } from '@nestjs/common';
    import type { TenantDataExport, TenantDataExportPort } from '@saasicat/core';

    @Injectable()
    export class MyTenantDataExport implements TenantDataExportPort {
        constructor(private readonly collector: MyExportCollector) {}

        async export(tenantId: string): Promise<TenantDataExport> {
            // Everything the application keeps for the tenant, every user's data included.
            const everything = await this.collector.collect(tenantId);
            return {
                content: new TextEncoder().encode(JSON.stringify(everything, null, 2)),
                mediaType: 'application/json',
                fileName: `export-${tenantId}.json`,
            };
        }
    }
    ```

    ```ts
    tenantBilling: {
        authGuards: [JwtAuthGuard, TenantGuard],
        subscriptionEnds: {
            export: {
                useFactory: (collector: MyExportCollector) => new MyTenantDataExport(collector),
                inject: [MyExportCollector],
            },
        },
    },
    ```

    The factory resolves from `tenantBilling.imports`, or the top-level `imports` where that is not
    set; an instance passed as it is works too. `examples/notesapp` wires `NotesDataExport`, the
    tenant, its users and its notes as one JSON file.

2. Add `TenantExportDownload` from `prisma-fragments/31-tenant-export-download.prisma` to your
   schema and run the migration of the sections above again, before `db push` where you use one. It
   now also creates `tenant_export_downloads`, and where it ran before it creates only what is
   missing, so running it twice leaves the same schema:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-subscription-ends-are-kept.postgres.sql
    ```

3. Both shipped adapters keep the downloads in `persistence.core.subscriptionEnds`. A
   `SubscriptionEndPort` of your own adds `recordExportDownload`, which records every download it is
   handed and never merges one with another, and `listExportDownloadsFor`, which answers the
   downloads of several subscriptions in one read, the oldest first; a persistence contract harness
   that wires `subscriptionEnds` checks both. `FakeSubscriptionEndRepository` from
   `@saasicat/nest/testing` keeps them in memory as `downloads`.
4. Your own tests that compose `SaaSiCatModule` with `tenantBilling` pass an export as well: any
   object with an `export(tenantId)` method that answers a file.

- **What the port answers.** `content` is the whole file as a `Uint8Array`, `mediaType` such as
  `application/json` or `application/zip` in printable ASCII, since it goes into the download's
  header as it is, and `fileName` what a person saving it would call it. The platform asks the port
  on every download, for the tenant of the session only — never one the request names — and keeps
  nothing of the answer. `content` holds at least one byte: an empty file is no export. A port that
  throws, or answers anything else, is refused with
  `503 TENANT_EXPORT_FAILED`: nothing is recorded, nothing is sent, and what it answered is in the
  server log. The file is held in memory once while it is served, because a download is recorded
  only for a file produced in full. So one export of a tenant is produced at a time: a second
  request for the same tenant while the first is produced and recorded is refused with
  `409 TENANT_EXPORT_IN_PROGRESS`, and your port is not asked for it. The rule holds within one
  process — each instance counts its own, other tenants are not held up, and a file already being
  sent is no longer counted. Your port must therefore settle in bounded time: give the reads behind
  it the timeouts your other requests have. The platform cannot cancel an export it asked for, so a
  call that never settles leaves every further download of that tenant refused as in progress
  until the process restarts.
- **Your existing export** is usually the collector. Where it is keyed by something other than the
  tenant id — a slug, say — the port looks that key up from the id first. The file is the full
  export, everything your application keeps for the tenant, and it goes to its administrator alone.
- **The file name is not trusted** for the header: every character other than ASCII letters,
  digits, `.`, `_` and `-` is replaced by `_` — path separators, quotes and line breaks included —
  and an empty name is offered as `export`.
- **When it is offered.** From the moment the end is recorded, while the tenant is held back for
  it, and still from the deletion day on, until the tenant's deletion begins. Before an end is
  recorded — an open tenant, or one read-only only for an unpaid
  invoice — the route refuses with `409 TENANT_EXPORT_NOT_OFFERED` and your port is not asked.
  A suspension and a deletion under way refuse it as they refuse every request of the tenant's users
  (`TENANT_SUSPENDED`, `TENANT_BEING_DELETED`). Of two ended subscriptions, the download is recorded
  for the latest end.
- **Who takes it.** The tenant's own administrator alone — a `platformRole`, or `role` where that
  is absent, of `TENANT_ADMIN` —, since the file holds every user's data; anyone else of the tenant
  is refused `403 TENANT_ADMIN_REQUIRED`. The operator is refused too, with
  `403 TENANT_EXPORT_NOT_FOR_OPERATOR`: a user holding `SUPER_ADMIN`, and one your guard's
  `TenantAccessService.enforce` let through with `actingAsOperator: true`, whatever role the session
  carries. Each download is recorded as the tenant's acknowledgement, which the operator cannot give
  in its name; the operator's own export of a tenant stays your administration's. The route sits
  behind
  `tenantBilling.authGuards` and carries no access mark: it is a `GET`, so your guard's
  `TenantAccessService.enforce` lets a read-only tenant through without a change — leaving, which
  writes, needs its mark
  ([A tenant that is read-only may still leave](#a-tenant-that-is-read-only-may-still-leave)); this
  route does not. A `HEAD` is answered `405` with `Allow: GET`, and asks your port nothing and
  records nothing: Express and Fastify would otherwise run the `GET` for it and drop the file.
- **Every download is recorded**, once your port has handed the file over and before it is sent: one
  row in `tenant_export_downloads` with the subscription, the moment, who took it — the user's id
  the session names, and the tag the audit log writes for them (`web:<email>:<context>`), which
  reads `unknown` without an email and whose context is whatever your resolver reads — and the size
  of the file in bytes. Two downloads are two rows. Where the row cannot be written, the request
  fails and no file is sent. Where the administration's audit log is wired, each download is also
  written to it as `TENANT_EXPORT_DOWNLOAD` on the tenant, with the subscription, the download's id,
  the media type and the size; an entry that cannot be written is logged and leaves the download
  standing. The row is the tenant's acknowledgement that `SC-PRIV-024` names: it shows that your
  application produced the file for that request, not that the browser saved it.
- **The tenant's banner** (`SC-CANC-037`). `TenantAccessBanner` names, beside an ended
  subscription's reason, the last day the tenant can read and the day its data is deleted, to every
  user of the tenant: while it is read-only in the words of `deletionAnnounced`, the sentence its
  cancellation was confirmed with
  ([A tenant is told its deletion day before it ends its subscription](#a-tenant-is-told-its-deletion-day-before-it-ends-its-subscription)),
  once the deletion day has come and the deletion has not begun — as on a database not marked as
  the installation's — as a deletion that is due, which the tenant can still read until it happens
  (`accessReasonEndedDeletionDue`), and while it is suspended or being deleted as the two days alone
  (`accessReasonEndedDays`). To the tenant's administrator it offers "Export the account's data",
  which downloads the file — or, where your application delivers the export itself, starts the
  download your `@take-export` listener begins. A download that fails says why beneath, in the
  refusal's own sentence
  where the platform words one and in `accessExportFailed` otherwise, and leaves the banner as
  it was. Texts of your own for the tenant section gain `accessReasonEndedDays`,
  `accessReasonEndedDeletionDue`, `accessExport` and `accessExportFailed`; the shipped English and
  German stand in where you leave them out.
- **A banner of your own** reads the same from `GET billing/access`: each reason's `readOnlyUntil`
  and `deletesOn`, days in the installation's zone that are `null` except for an ended subscription
  whose end is recorded, `deletionDue`, whether the installation's day has reached `deletesOn`,
  `null` where that is, and `mayExport`, `true` only for the tenant's own administrator — never the
  operator — while the tenant is read-only for an ended subscription whose end is recorded and the
  export is wired — never where the route would refuse —, and `exportDeliveredBy`, `'platform'` or
  `'application'` where `mayExport` is `true` and `null` otherwise. `useTenantExport` from
  `@saasicat/ui-vue` downloads the file the platform serves and saves it under the name the server
  offers; a refusal reaches the caller of `download()`.
- **The operator's page.** `TenantDetailPage` names under "Access", beside an ended subscription,
  the day the tenant's data is deleted, and every download of the export with its day and who took
  it, the oldest first, or that none has been taken yet. The tenant's detail carries them on each
  reason of `accessReasons` as `deletesOn` and `exportDownloads` (`{ at, by, userId, size }[]`):
  `null` for every other kind and while the end is not recorded yet, and an empty list for an ended
  subscription whose export nobody has taken. The page shows each download's `at` and `by`; `userId`
  and `size` are in the data. An `AdminResourcesPort` of your own, and screens of your own that read
  these routes, change nothing: the platform adds both as it adds the reasons.
- **Code that builds a view itself** follows the types. `TenantAccessService.viewOf` and
  `tenantAccessViewOf` take `isTenantAdministrator`, which is `false` for the operator, and `now`,
  the moment whose day in the installation's zone decides `deletionDue`;
  `TenantAccessService.actsAsOperator(request)` answers whether the check let a request through as
  the operator acting as the tenant; `TenantAccessReasonView` gains `readOnlyUntil`, `deletesOn`
  and `deletionDue`, `TenantAccessView` gains `mayExport` and `exportDeliveredBy`, and
  `AdminTenantAccessReason` gains `deletesOn` and `exportDownloads`, so a fixture of your own that
  builds one gains them too.
- **A route of your own at `GET billing/export`** collides with the platform's, which is mounted
  wherever `tenantBilling` is on and your application hands the file over; move yours.

#### Where your application delivers the export itself

An export as one byte array is held in memory while it is served. Where yours cannot be — AutohausPro
streams a ZIP of every document, up to the size of the document quota — declare instead that your
application delivers it, and report each download once it has gone out in full:

1. Declare it in place of the port. No `TenantDataExportPort` is wired then, the platform mounts no
   `GET billing/export`, and `TenantExportDeliveryService` from `@saasicat/nest/billing` is handed to
   your application. A declaration naming anybody but `'application'` is refused at start
   (`subscription-ends.export-delivered-by-the-application`), since an object with `deliveredBy`
   is never a port:

    ```ts
    tenantBilling: {
        authGuards: [JwtAuthGuard, TenantGuard],
        subscriptionEnds: { export: { deliveredBy: 'application' } },
    },
    ```

2. Deliver the file from a route of your own, behind your guard. Answer a `HEAD` before you open
   anything: Express and Fastify run the `GET` handler for one and drop the body, so the response
   takes the whole stream and finishes while no file reaches anybody. Once the whole response has
   gone out, call `recordDelivered(request, { size, mediaType })` with the request your guard
   checked, the bytes that went out, and their media type in printable ASCII — not when the
   download starts, and not for one that broke off:

    ```ts
    // First in the handler, which carries `@Header('Allow', 'GET')`, as the
    // platform's own route answers a `HEAD`.
    if (request.method === 'HEAD') throw new MethodNotAllowedException();

    // `close` comes whether the download finished or broke off; only a finished
    // response has gone out in full. On Fastify, `response` is `reply.raw`.
    response.on('close', () => {
        if (!response.writableFinished) return;
        this.deliveries
            .recordDelivered(request, { size: bytesSent, mediaType: 'application/zip' })
            .catch((error: unknown) =>
                this.logger.warn(`The download was not recorded: ${String(error)}`),
            );
    });
    ```

    `bytesSent` is what your stream counted as it passed; the backend guide shows a whole route
    ([A subscription that ended](wire-the-backend.md#a-subscription-that-ended)).

3. Bind the banner's button to the download your client starts, which saves the stream itself:

    ```vue
    <TenantAccessBanner
        :format-date="formatDate"
        :format-currency="formatCurrency"
        @take-export="startTenantExport"
    />
    ```

- **What is recorded** is what a download the platform serves records: one row in
  `tenant_export_downloads` beside the latest recorded end, with the moment of the call, the user's
  id and audit tag from the session, and the size you report, and `TENANT_EXPORT_DOWNLOAD` in the
  audit log. `recordDelivered` answers the row as recorded.
- **What it refuses**, recording nothing, so your own trace is all there is: a tenant without a
  recorded end, `409 TENANT_EXPORT_NOT_OFFERED` — your export may be open to the tenant before
  that —, the operator, `403 TENANT_EXPORT_NOT_FOR_OPERATOR`, as on the platform's route, since the
  operator cannot acknowledge for the tenant, a user who is not the tenant's administrator,
  `403 TENANT_ADMIN_REQUIRED`, a size that is not a whole number of at least one byte or a media
  type outside printable ASCII, `503 TENANT_EXPORT_FAILED` — an empty file is no export, as on the
  platform's route —, and a `HEAD`, `405`, whatever size your stream counted for it. A failure to
  write the row is thrown as it is.
- **Where it runs.** It reads the end and writes the row through `RlsBypassPort`, by the tenant the
  session names (`SC-SEC-022`): a response's last event comes after your handler returned, in no
  frame your interceptor can be relied on to have kept open.
- **What stays yours**: who may download from your route, one download of a tenant at a time, and
  how long one may take. The platform holds none of these on this path.
- **The banner.** The tenant's state says `exportDeliveredBy: 'application'` to the administrator
  it offers the export to, and `TenantAccessBanner` then calls your `@take-export` instead of loading
  a file; the button is busy until what it returns settles, and a rejection is told beneath it as a
  failed download is. Where nothing is bound, the banner says so in the browser's console as soon as
  it offers the export, and pressing the button says the export did not arrive.

### A tenant is reminded before its data is deleted

Required wherever `tenantBilling` is on: **the application does not start without
`tenantBilling.notices.port`, and `tenantBilling.versionNotices` takes no port any more.** Once a
tenant's subscription has ended its users stop signing in, so a message is the only way its
administrators learn the day its data is deleted. The platform now reminds them before that day, at
the lead times `config/saas.yaml` names (`SC-CANC-038`), through your application's notice port —
the one port every notice goes through, bound in one place
([Notices to a tenant's administrators](wire-the-backend.md#notices-to-a-tenants-administrators)).
To adopt it:

1. Pass your `SubscriptionNoticePort` as `tenantBilling.notices.port`. Where it was
   `tenantBilling.versionNotices.port`, it moves, and `versionNotices` stays to keep the version
   notices on:

    ```ts
    tenantBilling: {
        // was: versionNotices: { port: mailer },
        notices: { port: mailer },
        versionNotices: {},
    },
    ```

    Where you had no notice port, write one — the guide has a minimal one. The option is required
    in `SaaSiCatModule`'s types, so the compiler asks for it; a start without it, from code the
    compiler did not check, is refused (`subscription-notices.requires-port`):
    "`tenantBilling.notices.port` is missing: wherever tenants are served, the application sends the
    notices the platform decides are due through a SubscriptionNoticePort, and a tenant's
    administrators learn the day its data is deleted from them once nobody signs in any more
    (SC-CANC-038)." A port still passed under `versionNotices` refuses the start as well, whether or
    not `notices.port` is given beside it (`subscription-notices.no-moved-options`):
    "`tenantBilling.versionNotices.port` is not read any more: the one port every notice goes through
    is `tenantBilling.notices.port`. Move it there."

2. Name the record in one place, or nowhere. `tenantBilling.versionNotices.notices` is now
   `tenantBilling.notices.record`, and `tenantBilling.chargeJournal.invoices.notices` is gone: what
   collecting an invoice tells its subscriber is kept in the same record. A start that still names a
   record at either old place is refused, naming where it moved
   (`subscription-notices.no-moved-options`), rather than leaving the notices in a record the
   application did not name. Without either, the record is
   `persistence.tenantBilling.subscriptionNotices`, which both shipped bundles provide. It is now
   required wherever `tenantBilling` is on, not only with version notices: adopt
   `SubscriptionNotice` from `prisma-fragments/17-subscription-notice.prisma` and run its migration
   once, before `db push` where you use one, if you have not —

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-subscriber-is-told-once.postgres.sql
    ```

    — and take `SubscriptionNotice` out of `notAdopted`. A start with nowhere to keep the record is
    refused (`subscription-notices.requires-record`, which replaces
    `version-notices.requires-notice-record`).

3. Add `tenantBilling.endOfSubscription.reminderDaysBefore` to `config/saas.yaml`, beside
   `readOnlyDays`: the days before the deletion day on which the tenant's administrators are
   reminded, whole numbers of at least 1, none twice, at least one, in any order. It is required and
   has no default — when a former customer is warned is yours to decide and to state in your terms.
   The loader refuses a file without it
   (`tenantBilling.endOfSubscription.reminderDaysBefore: must have required property 'reminderDaysBefore'`),
   and a list that is empty, names a lead time twice or holds one below 1, naming the field. A
   catalogue built in code and passed as `planCatalog` is held to the same schema for
   `tenantBilling.cancellationNoticeDays`, `selfServiceBlockedPlans` and `endOfSubscription` where
   tenant billing reads them, and a start with a malformed one is refused, naming the field.

    ```yaml
    tenantBilling:
        endOfSubscription:
            readOnlyDays: 30
            reminderDaysBefore: [29, 10, 3]
    ```

4. Handle the new kind `deletion-reminder` in your port. It carries `tenantId`, `subscriptionId`,
   `subscriptionEndId`, `daysBefore` — the lead time it answers —, `readOnlyUntil`, the last day the
   tenant can still read and take its export on, `deletesOn`, both days in the installation's zone,
   and `keep`, the lines of what the tenant keeps itself
   ([A tenant is deleted on its day through your erasers](#a-tenant-is-deleted-on-its-day-through-your-erasers)).
   Write the two days rather than a count of days, list the lines, and point the administrator to
   the export, `GET billing/export`, which the tenant's own administrator downloads. A port that
   switches over `notice.kind` exhaustively fails to compile until it has a case for it; a port with
   a catch-all branch compiles and sends the reminder as whatever that branch sends — read yours.
5. A `SubscriptionEndPort` of your own adds `listDeletingAfter(day)`: every end whose deletion day
   is after that installation day, of every tenant, in one read, the soonest deletion first and by
   subscription where two share a day; an end deleted on `day` itself is not one of them. A
   persistence contract harness that wires `subscriptionEnds` checks it, and
   `FakeSubscriptionEndRepository` from `@saasicat/nest/testing` has it.
6. With `tenantBilling.subscriptionEnds.includeCron: false`, your scheduler calls
   `SubscriptionEndService.recordEnded(new Date())`, then
   `DeletionReminderService.remindDue(new Date())`, then `TenantDeletionService.deleteDue(new Date())`,
   from `@saasicat/nest/billing` — in that order; without the first nobody is reminded. Code that
   called the run's method directly calls `SubscriptionEndCron.recordAndRemind()`; `recordEnded()`
   on the cron is gone.
7. Your own tests that compose `SaaSiCatModule` with `tenantBilling` pass `notices: { port }` as
   well: any object with a `deliver(notice)` that answers `{ recipients, channel }`.

- **When the reminders go.** A lead time of N days is due from the installation's day N days before
  the deletion day. A run reminds each end of one lead time at most: the smallest that is due and
  that no reminder already told covers — a reminder told covers its own lead time and every larger
  one. So lead times that passed before the end was recorded, or while no run ran, go out as one
  reminder at once, the later ones on their own days, and none twice; from the deletion day on
  nothing is reminded. With `readOnlyDays: 30` and `[29, 10, 3]`, a subscription that ended on
  30 November is deleted on 30 December, and the reminders go on 1, 20 and 27 December; with
  `readOnlyDays: 10`, one reminder goes when the end is recorded and the next on 7 December. A
  change to the lead times applies once the application has restarted, to ends recorded before it
  too, and repeats no reminder already sent.
- **Deploy knowing** that the first run after it reminds every end already recorded whose deletion
  day is still to come and for which at least one lead time has come: one reminder each, at once,
  for the smallest lead time due.
- **Told to nobody, or not sent.** A reminder your port answers with no recipients is recorded as
  told to nobody and not tried again: a read-only tenant cannot add an administrator. The next lead
  time still goes on its day. One your port throws for is tried again by the next run. Each reminder
  is recorded under the end and the lead time, so of several instances one sends it. A suspended
  tenant is not reminded, and neither is a pilot, since the platform holds both deletions
  ([A pilot and a suspended tenant are not deleted on their day](#a-pilot-and-a-suspended-tenant-are-not-deleted-on-their-day-and-the-operator-deletes-by-hand)).
  A tenant whose deletion has begun, or whose `ended` reason was lifted, is not reminded.
- **`TenantBillingModule` wired by hand** takes `notices: { port, record }`, both required, and
  refuses `subscriptionEnds`, `versionNotices` or collected invoices without it.
- **Code that names the option types** follows them: `VersionNoticesOptions` lost `port` and
  `notices`, and `SubscriptionNoticesOptions` (`port`, `record`) is the type of
  `TenantBillingModuleOptions.notices`.

### The schema check names what serving tenants needs

`saasicat schema check` listed every canonical model a schema does not carry under "Not adopted",
as "not an error", and offered the optional ones in the `notAdopted` line for the persistence
bundle. That included models a start with `tenantBilling` on cannot do without: `TenantAccessHold`,
`SubscriptionEnd`, `SubscriptionEndAnnouncement`, `TenantExportDownload`, and `SubscriptionNotice`
in the `notAdopted` line, which refuses such a start
(`subscription-notices.requires-record`). The check now names those apart, each with the start
rule that refuses a start with nowhere to keep its records, the other options that need it, and
the option the rule accepts in its place where it accepts one:

```text
→ Needed wherever tenantBilling is on (4):
    TenantAccessHold             tenant-access.requires-holds-port
                                 also wherever adminResources is on
    SubscriptionEnd              subscription-ends.requires-store
                                 or your own through tenantBilling.subscriptionEnds.store
    SubscriptionEndAnnouncement  subscription-ends.requires-store
                                 or your own through tenantBilling.subscriptionEnds.store
    TenantExportDownload         subscription-ends.requires-store
                                 or your own through tenantBilling.subscriptionEnds.store
```

1. Where `tenantBilling` is on, add the models that section names — the fragments of the sections
   above — and gate on them: `saasicat schema check --serves-tenants` fails with exit 1 while one
   of them is missing. Without the switch the check names them and exits as before. The switch
   means `tenantBilling` is on; an application with only `adminResources` on reads
   `TenantAccessHold` in the section and adds it, without the switch. Where you keep a record
   through the option a line names instead, leave the switch out: the check reads only the schema
   and would fail on that model all the same.
2. Where you copied the `notAdopted` line from an earlier run, take it again. It offers only the
   models you may leave out; `SubscriptionNotice` is offered under the needed models, for where no
   option named for it is on, and nowhere else.

### A tenant's page asks its state once

`TenantAccessBanner`, through `useTenantAccessState`, asked `GET billing/account/access` once a
minute and then `GET billing/access` where the first answered 403, 404 or 501 — so every open page
wrote an error response a minute to your logs: a 404 where the installation issues no invoices, a
403 for every user without the billing permission. It now asks `GET billing/access` alone (`SC-ADM-056`).
Where invoices are mounted, that route tells a user holding the billing permission what
`GET billing/account/access` tells them — each overdue reason's `invoiceNumber`,
`holdsBillingPermission: true`, and `mayPay` where a gateway collects — and tells everybody else
neither, without refusing them. Who holds the permission is decided by your
`tenantBilling.billingPermissionGuards` — the tenant's administrator where you pass none —, exactly
as for the invoice routes; a guard of yours that
refuses by returning `false` or throwing a 401 or 403 means the user does not hold it, and any other
failure fails the read. Your guards are now asked from this route too, for every user, once a minute,
with its own controller and handler in the context: they must decide from the request alone, not
from handler metadata — a guard that allows where a handler names no requirement would let every
user read the invoice numbers — and a guard that audits each refusal writes one per user and minute.

1. Where you mount `TenantAccessBanner` or call `useTenantAccessState`, nothing to do.
2. Where a client of your own reads `GET billing/account/access` and falls back to
   `GET billing/access`, read `GET billing/access` alone. `GET billing/account/access` still answers
   a holder of the permission the same, and still refuses everybody else.

### A tenant is deleted only from a database marked as its installation's

Required wherever `tenantBilling.subscriptionEnds` is wired, which is wherever `tenantBilling` is
on. Before anything is deleted, the platform compares the identifier the process's environment
names with the identifier the database carries, and deletes only where both are the same
(`SC-PRIV-021`): a process pointed at another environment's database deletes nothing in it. To
adopt it:

1. Pass the identifier of each environment from that environment, with no fallback:

    ```ts
    subscriptionEnds: {
        export: myTenantDataExport,
        deletion: { installation: process.env.SAASICAT_INSTALLATION },
    },
    ```

    The option is required in `SaaSiCatModule`'s types, and a start without an identifier — or with
    a value that is none, such as a blank or one with a space around it — is refused
    (`subscription-ends.requires-installation`). Give every environment its own: `prod`, `staging`,
    `dev-taci`. `TenantBillingModule` wired by hand takes `installation` and `marks` in `deletion`,
    both required, beside what the deletion itself needs (next section).

2. Add `InstallationMark` from `prisma-fragments/32-installation-mark.prisma` to your schema and run
   the migration once, before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-the-installation-is-marked.postgres.sql
    ```

    Both shipped adapters provide `persistence.core.installationMark`; a start with no store of the
    mark is refused (`subscription-ends.requires-installation-marks`). A store of your own goes in
    `deletion.marks` as an `InstallationMarkPort`, held to the persistence contract.

3. Register `InstallationCliFlow`, `InstallationCommands`, `InstallationStatusCommand` and
   `InstallationMarkCommand` in your CLI module
   ([Extend your CLI](extend-your-cli.md)), and mark each environment's database once, with that
   environment's variables:

    ```bash
    <app> installation mark prod     # second factor; --yes against production
    ```

    Until a database is marked nothing is deleted in it, and `<app> doctor` warns
    (`platform.installation-mark`, also in `PLATFORM_DOCTOR_CHECK_PROVIDERS`). After restoring a
    backup into another environment, `installation status` names the mark it brought, and
    `installation mark <this environment> --replace` takes it over. The mark also says whether the
    installation is a test operation: a mark is live unless `--operation test` says otherwise, and
    an environment that tries invoicing out is marked so before its first document
    ([below](#a-test-installation-marks-every-document-it-issues)).

- **Your own tests** that compose `SaaSiCatModule` with `tenantBilling` need
  `subscriptionEnds.deletion.installation` and the store — and the erasers and the report the next
  section adds: `FakeInstallationMarkRepository` from
  `@saasicat/nest/testing` keeps the mark in memory. A persistence contract harness of yours wires
  `installationMark` or names it among its `gaps`, and seeds a mark written before marks said their
  operation with `markInstallationBeforeItsOperation` or names `installationMarkBeforeOperationSeed`
  among them.
- **A store of the mark of your own** keeps `InstallationMark.testOperation`, a column that is
  false unless written true, and replaces the mark only while both the identifier and the operation
  of `current` stand: `replace(current: Pick<InstallationMark, 'identifier' | 'testOperation'>,
mark)`.
- **The brake** stops a process meant for another environment, not an environment copied from
  production with its identifier included
  ([where the brake stops](wire-the-backend.md#mark-the-installation-before-the-first-deletion)).

### A tenant is deleted on its day through your erasers

Required wherever `tenantBilling` is on: **the application does not start without
`tenantBilling.subscriptionEnds.deletion.erasers` and `deletion.keep`.** On its deletion day, in a
database marked as the installation's, a tenant whose subscription ended is deleted (`SC-PRIV-022`):
your application erases its stores through erasers of its own, one per store, and the platform
decides when, holds the subscriber's commercial record against every store and keeps the record of
the deletion with the subscriber (`SC-PRIV-029`). What an eraser must do, and what happens on the
day, is in [Erase a tenant's stores](wire-the-backend.md#erase-a-tenants-stores). To adopt it:

1. Write a `TenantEraser` for each store your application keeps a tenant in — its files before the
   database whose rows find them — and a `TenantKeepReportPort`, which answers what a tenant has to
   keep for obligations of its own, or no lines. Pass both:

    ```ts
    subscriptionEnds: {
        export: myTenantDataExport,
        deletion: {
            installation: process.env.SAASICAT_INSTALLATION,
            erasers: {
                useFactory: (files: MyFileStore, prisma: PrismaService) => [
                    new MyTenantFilesEraser(files),
                    new MyTenantDataEraser(prisma),
                ],
                inject: [MyFileStore, PrismaService],
            },
            keep: myKeepReport,
        },
    },
    ```

    Both are required in `SaaSiCatModule`'s types, so the compiler asks for them. A start without
    them, from code the compiler did not check, is refused (`subscription-ends.requires-erasers`,
    `subscription-ends.requires-keep-report`): "`tenantBilling.subscriptionEnds.deletion.erasers` is
    missing: wherever the end of a subscription is kept, a tenant's data and files are deleted on its
    day through the application's erasers, one per store and called in the order listed, and the
    record keeps what each counted under its name (SC-PRIV-022), so list at least one TenantEraser,
    each named once." Where your application already deletes a tenant in a run of its own, its steps
    become the erasers and the run is retired: the platform decides the day.

2. Read your schema's foreign keys towards the tenant. The tenant's row may take the application's
   rows along, never the subscriber's commercial record — the subscriber, its contracts, charges,
   invoices, payments and credits. The platform counts that record after every store and halts the
   deletion at a store that took any of it (`commercial-record-lost`), but what the store took is
   gone. The canonical fragments give none of those a key towards the tenant.

3. Add `SubscriberTenantDeletion`, `SubscriberTenantDeletionStore` and
   `SubscriberTenantDeletionCount` from `prisma-fragments/33-subscriber-tenant-deletion.prisma` to
   your schema, with `tenantDeletions` on `Subscriber` from `13-subscriber.prisma`, and run the two
   migrations once, before `db push` where you use one — then the join's migration again:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-tenant-deletion-is-recorded.postgres.sql
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-the-ends-are-read-by-day-and-the-notices-by-tenant.postgres.sql
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-subscriber-is-joined.postgres.sql
    ```

    The first creates the record's three tables. The second adds an index on
    `subscription_ends."deletesOn"`, an index on `subscription_notices."tenantId"` and two columns
    there, `recipientCount` and `recipientsForgottenAt`, and gives every notice delivered before it
    the number of its recipients. The third gives `subscriber_tenant_deletions` the trigger that
    guards every table naming a subscriber against a join: it sorts before the first by name, so an
    entrypoint that applies the directory in order skips the new table on the run that creates it,
    and the join of a returning customer's subscriber is refused, naming the table, until the file
    runs again. Both shipped adapters provide `persistence.core.tenantDeletions`; a start with no
    store of the records is refused (`subscription-ends.requires-tenant-deletions`), and one with
    nowhere to find a tenant's subscriber too (`subscription-ends.requires-subscribers`).
    `saasicat schema check --serves-tenants` names the three models among those serving tenants
    needs.

4. Mark each environment's database once you trust your erasers
   ([the previous section](#a-tenant-is-deleted-only-from-a-database-marked-as-its-installations)).

- **Deploy knowing** that the first run on a marked database deletes every tenant whose deletion day
  has passed, at once, one after the other. Until the database is marked those tenants stay
  readable, the server log says how many are due — when it first finds them, when the number
  changes, and otherwise once a day — and each tenant's page names its deletion as halted by the
  mark, with what else would hold it.
- **A persistence adapter of your own** adds what the deletion reads and writes, and the persistence
  contract fails one without it:
    - `TenantAccessHoldPort`: `record` and `lift` take the caller's transaction as their last
      argument and write in it; `listAllOf(tenantId)`, every reason of a tenant, lifted ones
      included, oldest first; `lockOpen(id, tx)`, which locks an open reason for the transaction
      (`FOR UPDATE`) and answers null where it is lifted; `lockAllOf(tenantId, tx)`, which locks
      every reason of a tenant for the transaction and reads them as they stand once locked;
      `replaceActors` and `forgetNotes`.
    - `SubscriberRepository`: `unlinkTenant(tenantId, unlinkedAt, tx)`, which closes the tenant's
      live link, in the caller's transaction, and answers false where it has none. One that
      extends a shipped repository inherits it.
    - `SubscriptionEndPort`: `listEndsOfTenant`, `listAnnouncedOfTenant`,
      `listExportDownloadsOfTenant` and `replaceActors`.
    - `SubscriptionNoticeRepository`: `confirm` records `recipientCount`, and no recipients where
      they were forgotten already; `forgetRecipients(tenantId, at, tx)` empties them and keeps the
      count. `SubscriptionNoticeRecord` carries `recipientCount` and `recipientsForgottenAt`.
    - `TenantDeletionRecordPort`, where you keep the records yourself and name it in
      `deletion.records`.

    A contract harness of yours wires `tenantDeletions` or names it among its `gaps`, and the seed
    `markNoticeDeliveredBeforeItsCount`, or names `uncountedNoticeSeed`. The fakes in
    `@saasicat/nest/testing` have the new methods, and `FakeTenantDeletionRepository` keeps the
    records in memory.

- **`TenantBillingModule` wired by hand** takes `erasers`, `keep`, `records` and `subscribers` in
  `deletion`, and `transactionRunner`, the `TransactionRunner` of the database the records are kept
  in; it refuses a start without any of them, naming it. Without a `TenantAccessHoldPort` in scope,
  which `SaaSiCatModule` provides, no tenant is reminded or deleted, and the start warns.
- **Code that builds the services itself** follows their constructors: `DeletionReminderService`
  takes the `TenantKeepReportPort` after the catalogue settings, and `TenantDeletionService`, from
  `@saasicat/nest/billing`, is new; `SubscriptionEndCron` calls it third.
- **Your own tests** that compose `SaaSiCatModule` with `tenantBilling` pass `deletion.erasers` —
  any object with a `name` that is a stable key, `count` and `erase` — and `deletion.keep`, one whose
  `keep` answers `[]`; a bundle without the records takes `FakeTenantDeletionRepository` as
  `deletion.records`.
- **What changes for a tenant whose deletion has begun.** Nobody is let in, the operator acting as
  it included, even to read (`TENANT_BEING_DELETED`). The operator cannot suspend it, and no
  download of its export is recorded, not even one your port produced or your application streamed
  before the deletion began: both answer `409 TENANT_DELETION_BEGUN`, a new code a client of your
  own, or your call of `recordDelivered`, may meet; lifting a suspension that stands still works. No
  invoice records or lifts a reason on it, and no reminder goes to it (`SC-PRIV-025`). Its
  subscriber is joined to no other until the deletion closes, either way: the join answers
  `409 SUBSCRIBER_JOIN_DELETION_UNDER_WAY`, and `<app> subscribers join` exits with 6. When it
  closes, the rows the platform keeps of it name roles instead of persons, its reasons lose their
  notes, its notices their recipients, every reason still open but the deletion's own is lifted, and
  its subscriber's link to it is closed (`SC-PRIV-027`), so a returning customer's new subscriber
  can be joined into it. A deletion of your own that closed the link leaves that to the run.
- **A tenant under contract again is not deleted.** Where a contract of the tenant is in force at
  the end that made it due, or begins after it — one a checkout offer concluded since, say — the
  run does not begin its deletion, writes nothing, does not ask your `TenantKeepReportPort` what the
  tenant keeps, and says so in the server log (`SC-PRIV-026`).
  `TenantDeletionService` reads the contracts through `SubscriptionContractRepository`, which
  `SaaSiCatModule` hands it; `TenantBillingModule` wired by hand takes it from its
  `subscriptionContractRepository` or `contractFreeze`, and without either reads no contract. Code
  that builds the service itself passes the repository last.
- **The audit log** gains `TENANT_DELETION_BEGUN`, `TENANT_DELETION_CLOSED` and
  `TENANT_DELETION_HALTED`, written as the run `job:platform:tenant-deletions`, with the tenant.
  Your data eraser erases the first with the tenant's other entries
  ([An audit entry names the tenant it concerns](#an-audit-entry-names-the-tenant-it-concerns)).
- **No codemod step.** What an eraser erases and what a tenant keeps are your application's to
  write; the compiler names every place that lacks them.

### The operator sees where a tenant's deletion stands

New, and nothing to wire: wherever `adminResources` and `tenantBilling` are on, the operator sees on
the tenant's page and in its subscriber's record whether its deletion is scheduled, due, halted —
with every reason and the act that lets it go on —, under way, being retried or done, and in the
record what a begun deletion recorded, also once the application no longer has the tenant
(`SC-ADM-058`). The tenant's users read in the banner of the read-only period what the tenant keeps
for obligations of its own (`SC-PRIV-022`). What either shows:
[What the operator sees](wire-the-backend.md#what-the-operator-sees) and
[What a tenant keeps itself](wire-the-backend.md#what-a-tenant-keeps-itself).

1. Where you mount `TenantDetailPage`, `SubscriberRecordPage` and `TenantAccessBanner`, nothing to
   do: the manifest announces `deletions.read`, and the pages read
   `GET admin/tenants/:slug/deletion`, `GET admin/subscribers/:id/deletions` and
   `GET billing/access/keep`.
2. Where a tenant page or a record of your own replaces the platform's, read the two admin routes;
   the tenant's detail carries no deletion. `useTenantDeletion` and `useSubscriberDeletions` from
   `@saasicat/ui-vue` read them where the manifest announces them, and `tenantDeletionWording`
   words where a deletion stands.
3. Where a banner of your own replaces `TenantAccessBanner`, read `GET billing/access/keep` once
   per page through `useTenantKeep`, not with the state you read every minute: each read asks your
   `TenantKeepReportPort`.

- **Your `TenantKeepReportPort` is asked as a page loads**, by every user of a tenant in its
  read-only period, within ten seconds (`KEEP_REPORT_READ_TIMEOUT_MS`). One that fails, answers
  late or answers a line it may not shows no lines, and the server log names the problem by a code.
- **The server log says a held deletion less often.** A line about a tenant held before its deletion
  begins names every reason at once, and it and the line of a database not marked are said when they
  first hold, when what holds changes, and otherwise once each installation day, per instance. A
  check of yours that counts these lines per run counts them per day.
- **`TenantDeletionHalt`** gains `contract-runs-past-end`: an exhaustive `switch` of yours over it
  stops compiling until it handles the reason.
- **`TenantPlanSectionI18n`** gains `accessKeepHeading` and `accessKeepLine` (`{label}`,
  `{count}`). A catalogue you build whole adds them; one that overrides single strings needs
  nothing.
- **An inventory of your own routes and their guards** gains the three routes.
- **No codemod step**: nothing an application wrote changes.

### An audit entry names the tenant it concerns

`AuditPort.write` takes `tenantId`, the one tenant an entry concerns (`SC-AUD-021`): where somebody
acts in the tenant, or its running state — its subscription, its add-ons, its suspension — is what
changes. An operator's or a run's act on the subscriber's commercial record names none, nor does an
act on no tenant. Both shipped audit adapters write it to `audit_logs."tenantId"`, which they left
empty before, and a tenant's data eraser finds the tenant's entries by it — and the e-mail
addresses their actor tags carry. To adopt it:

1. An `AuditPort` of your own stores `tenantId`. The platform passes the key on every entry, with
   `undefined` where the entry names no tenant: a port that checks the keys it is given, or writes
   them out as they are, meets it.
2. A `UserManagementPort` of your own answers `tenantId` from `reassignTenantAdmin`, which
   `ReassignTenantAdminCliResult` now requires: the tenant whose administrator it replaced.
   `user reassign-admin` writes it into its audit entry. `user reset-password` and
   `user deactivate` act on a person by e-mail, who may belong to several tenants, and name none.

- **Entries written before** carry no tenant, and nothing fills it in: an eraser does not find them
  by it.
- **No codemod step**: the compiler names a `reassignTenantAdmin` that answers no `tenantId`; what an
  `AuditPort` of yours does with the field is yours to read.

### The schema check names a model of your own under a platform model's name

`saasicat schema check` compared a model of yours that carries a platform model's name — your own
`SubscriptionInvoice`, mapped to `invoices` — with the platform's, field by field, and reported a
diverging `@@map` and every platform column as missing. It now names such a model once, under
**Your own model under a platform model's name**, with both tables, and compares nothing else of it
(`SC-SCOPE-013`). The model is recognised by its table: one with another `@@map`, or none, is yours.
The check still fails on it, since one schema cannot hold your model and the platform's under one
name: rename yours, or, where it was meant to be the platform's, map it to the platform's table.

`checkSchema` from `@saasicat/cli` changes shape with it, which breaks code that reads its report:

| before                                                   | after                                                                   |
| -------------------------------------------------------- | ----------------------------------------------------------------------- |
| `missingBlockAttributes` entry with `kind: 'map'`        | an entry in `nameClashes`: `model`, `platformTable`, `applicationTable` |
| `BlockAttributeKind` is `'index' \| 'unique' \| 'map'`   | `'index' \| 'unique'`                                                   |
| `MissingBlockAttribute.actual`, the table mapped instead | gone; `NameClash.applicationTable`                                      |

1. Where you run `saasicat schema check`, nothing to do.
2. Where code of yours reads the report of `checkSchema`, read a diverging table from
   `nameClashes` instead of a `missingBlockAttributes` entry of kind `map`.

### The billing pages beside an administration of your own

An application that serves its own routes for tenants, users, the audit log and subscriptions could
not turn `adminResources` on: its generic controller declared `GET admin/tenants` and the rest a
second time, Fastify refused to start, and the operator's billing pages, which are mounted only
beside `adminResources`, stayed out of reach. `adminResources: { includeController: false }` now
mounts those pages without the generic routes (`SC-ADM-057`), and asks of the application an
`AdminTenantLookupPort` — `getTenantDetail(slug)` and `findTenantsByIds(ids)` — rather than the
eight methods of `AdminResourcesPort`, which now extends it. See
[what the operator's side needs](wire-the-backend.md#what-the-operators-side-needs).

`SaaSiCatAdminResourcesOptions` and `AdminResourcesModuleOptions` become unions on
`includeController`, which breaks code that names them:

| before                                                 | after                                                                                  |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `interface SaaSiCatAdminResourcesOptions`              | a `type`: an interface of yours cannot `extends` it, an intersection can               |
| `interface AdminResourcesModuleOptions`                | a `type`, the same way; `includeController: false` takes an `AdminTenantLookupPort`    |
| `AdminResourcesService` reads every method of the port | `listTenants`, `listUsers`, `listAudit`, `listSubscriptions` refuse a lookup-only port |

1. Where you pass `adminResources: true` or an object without `includeController`, nothing to do.
2. Where you serve those routes yourself and turned `adminResources` off for it, turn it on with
   `includeController: false` and give it the two lookups as `resources` — or leave it off, and
   the operator keeps having no billing pages.
3. Where code of yours names either options type in an `interface … extends`, write a `type` with
   `&` instead.

### `schema migrate` carries every constraint, and names one it leaves out

`saasicat schema migrate` appends `constraints.postgres.sql` to the migration it creates, a block at
a time, and leaves out a block that addresses a table your schema lacks. It took every word after
"on" or "alter table" for a table, in comments too, and so left out six blocks on a schema that has
every table: `marketing_settings_is_a_singleton`,
`subscriber_ledger_entries_correction_names_its_charge`,
`subscription_invoice_lines_correction_names_its_line`, `maintenance_windows_one_open`,
`tenant_access_holds_known_kind` and `payment_event_log_confirmation_per_session` — two money
checks and the one payment confirmation per gateway session among them. It now reads the table from
each statement, and prints a line for each block it leaves out, with its constraint and the missing
table (`SC-OPS-017`); no such line means every constraint went in.

1. **Where your database was set up or upgraded through `schema migrate` alone** — no step of your
   deployment applies `constraints.postgres.sql` — apply the file once:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/constraints.postgres.sql
    ```

    It can be applied again and again: an index is created only where it is missing, a constraint
    dropped and added anew. Where a statement is refused, rows already in the database break its
    rule; the error names the constraint and its table, and for a unique index the duplicated key.
    Correct those rows, then apply the file again.

2. **Where your deployment applies the file already**, nothing to do.
3. **Where code of yours calls `constraintsFor` from `@saasicat/cli`**, call `selectConstraints` and
   read its result:

| before                                                                | after                                                                                                                                                 |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `constraintsFor(sql, tables)` returns the SQL to append               | `selectConstraints(sql, tables)` returns `{ applicable, leftOut }`: the SQL to append, and each block left out with `constraints` and `missingTables` |
| `tablesAddressedBy(sql)` takes every word after `ON` or `ALTER TABLE` | takes the table from each statement, comments aside; `readStatements(sql)` gives each statement with its `shape`, `table` and `constraint`            |
| `reportConstraints(outcome, { sqlPath, migration })`                  | also takes `leftOut`, and the report carries one line for each block left out                                                                         |

- **No codemod step**: the result changes shape, so a renamed call would still be read wrongly. The
  compiler names each call.

### One request names one user, on every route

The second factor, the audit log, the publisher of a plan or add-on version, a promo code's author,
the promotion preview's rate limit and a tenant's own writes read the user behind a request in one
place (`SC-AUD-022`). They read your `userIdResolver`, or without one `request.user.sub`, then
`request.user.id`; the e-mail through `userEmailResolver` or `request.user.email`; and where the
request came from through `auditContextResolver` or the `x-session-id` header. The three resolvers
are options at the root of `SaaSiCatModule.forRoot`, where every module the platform composes reads
them. How to bind them: [Who is behind a request](wire-the-backend.md#who-is-behind-a-request).

| before                                                                                     | after                                                                |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `tenantBilling.userIdResolver`, `.userEmailResolver`, `.auditContextResolver`              | the same three at the root of the options                            |
| `PaymentsTenantRoutesOptions.userEmailResolver`                                            | gone; the payment-method routes read `userEmailResolver` at the root |
| `MfaGuard` reads `user.id`, then `user.userId`                                             | `user.sub`, then `user.id`, or `userIdResolver`                      |
| suspending and reactivating a tenant, a promo code's audit and author: `id`, then `userId` | the same rule as every route                                         |
| the promotion preview: `user.id`, then `user.sub`; its rate limit: `user.id`               | the same rule as every route                                         |
| an operator's audit e-mail where there is none: `<userId>@unknown`                         | `unknown`                                                            |
| an operator's audit context: `user.sessionId`, else `unknown`                              | `auditContextResolver` or the `x-session-id` header, else `admin`    |
| an empty string is a user, an e-mail or a context                                          | names nothing                                                        |
| an integer `id` or `sub` is passed through as a number                                     | names the user as its decimal text, `42` as `"42"`                   |

1. **Where `tenantBilling` names `userIdResolver`, `userEmailResolver` or `auditContextResolver`**,
   move each to the root of the options. Left there, the application does not start, and the
   message names each one to move.
2. **Where your authentication leaves the user as `request.user.userId`**, with neither `sub` nor
   `id`, bind `userIdResolver`. Without it the second factor refuses every operator action that
   needs it with `NOT_AUTHENTICATED`, and a tenant's write is refused with
   `TENANT_CONTEXT_MISSING`.
3. **Where `request.user.sub` and `request.user.id` both exist and differ**, the second factor is
   now checked for the user `sub` names. Where your users table keys the second factor by `id`,
   bind `userIdResolver` to return it.
4. **Where your guard copies `sub` into `id` so that `MfaGuard` finds the user**, the copy is no
   longer needed: every route reads `sub` first.
5. **Where you wire `TenantBillingModule` or `PaymentsModule` by hand**, their options no longer
   take a resolver. Provide `USER_ID_RESOLVER_TOKEN`, `USER_EMAIL_RESOLVER_TOKEN` and
   `AUDIT_CONTEXT_RESOLVER_TOKEN` from a global module of your own, so that every route reads them.

- **Audit entries written before** keep the e-mail and context they were written with.
- **`user.sessionId` is read by no route.** Where your guard sets it for the audit log, send it as
  the `x-session-id` header or return it from `auditContextResolver`.
- **No codemod step**: the options move from one object to another, which often lives in a file of
  its own, and whether an application needs a resolver (points 2 and 3) is a decision about its
  authentication. The start names each option left under `tenantBilling`, and the compiler a
  `userEmailResolver` under `tenantRoutes`.

### A plan change is refused where its contract cannot be written

A plan change and the contract it ends in are one (`SC-CHG-048`). The platform composes that
contract before it writes a change — at once through `POST billing/plan`, as the switch to a newer
version through `POST billing/version-offer/accept`, or as a scheduled change that comes due — and
refuses the change with the reason the contract would be refused with. Change and contract are
written on one transaction: where a store fails, nothing of either stands, and the tenant is refused
with `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`. A scheduled change stays due, is tried again by every
run and is audited as `SCHEDULED_PLAN_CHANGE_FAILED` (`SC-CHG-037`). An activation in onboarding is
asked the same before it is written, and stands where the store fails afterwards (`SC-CHG-027`). The
change stood before, and the failed contract was only logged, so the tenant was charged under the
contract of the plan it had left. The journal now charges no plan period while the contract in force
names another plan version than the one bound, or another rhythm, and writes the contract for what
the subscription is on itself (`SC-PRIC-145`). An add-on ended at once while a feature is withdrawn
ends with the contract written without it or not at all: where that contract is refused or the store
fails, the booking runs on as it did and the end is refused, with the contract's code or
`503 FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN` (`SC-BUN-117`). See [the subscriber's account](wire-the-backend.md#the-subscribers-account).

| before                                                                                                                            | after                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a change whose contract failed stands, and the failure is logged                                                                  | refused with the contract's code, or with `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`, nothing written                                                                             |
| a scheduled change whose contract failed is applied                                                                               | stays due, tried again by every run, audited as `SCHEDULED_PLAN_CHANGE_FAILED`                                                                                                |
| `ContractFreezePort`                                                                                                              | also `assertContractFor(tenantId, target, intended)`: refuses a change whose contract could not be written, with the code the freeze would refuse it with, and writes nothing |
| `billingCycle` of `POST billing/plan`, `billing/plan/preview` and `billing/onboarding/initial-subscription`: any word in capitals | `MONTHLY` or `YEARLY`; anything else is refused with 400                                                                                                                      |
| `PendingPlanMaterializationService`                                                                                               | also `AdminAuditService`, an optional last constructor argument, for the audit entry                                                                                          |

1. **Where your interface words refusals itself**, add `PLAN_CHANGE_CONTRACT_NOT_WRITTEN` and
   `FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN`. The German and English texts ship in
   `@saasicat/core`. The other refusals a change can now meet are the codes its contract's freeze
   already refused with.
2. **Where you implement `ContractFreezePort` yourself** — a stand-in in your tests included —
   implement `assertContractFor`: compose the contract `freezeOnPlanChange` would write once the
   subscription is bound to `target.planVersionId` (`null` for the version bound now), check it, and
   write nothing; with `intended` `null`, ask for the party alone, as `assertPartyFor` does. A
   stand-in that refuses nothing returns. `SubscriptionContractFreezeService` implements it. The two
   methods a change is written through are under
   [a plan change and its contract are written on one transaction](#a-plan-change-and-its-contract-are-written-on-one-transaction).
3. **Where a client of yours sends another rhythm** to those three routes, send `MONTHLY` or
   `YEARLY`. The preview priced any other as monthly.
4. **Where your application binds a plan version itself** — at the end of a trial, from a renewal
   job — freeze the contract through `ContractFreezePort.freezeOnPlanChange` as it does so.
   Otherwise the journal charges that subscription no plan period until it has written the contract
   itself, and a freeze your source refuses keeps it waiting.
5. **Where you construct `PendingPlanMaterializationService` by hand**, pass `AdminAuditService`
   as its last argument for the audit entry; without it, a change not made is logged only.

- **No codemod step**: what a port of yours checks is behaviour, not a name. The compiler names a
  `ContractFreezePort` without `assertContractFor`.

### The catalogue names an add-on's price beside each plan

The public catalogue named an add-on's own price, while the contract and the invoice take the price
the add-on carries for the plan chosen: a prospect choosing a plan with an override was shown one
price and charged another. `GET public/marketing-catalog` now gives each add-on `planPrices`, an
entry for each plan of the catalogue it can be booked with: `monthlyNet` and `yearlyNet` as a
contract for that plan takes them, `null` where it cannot be had in the rhythm, and
`discountedMonthlyNet` and `discountedYearlyNet` after its promotion (`SC-MKT-030`). `monthlyNet`
and `yearlyNet` on the add-on stay its own price, before any override. `OnboardingConfigurator`,
`PublicBundleGrid` and `useSubscriptionDraft` price an add-on beside the chosen plan from
`planPrices`; while no plan is chosen they show its own price, marked as depending on the plan, and
charge nothing for it. `GET billing/bundles` still serves each add-on's own price. See
[self-registration](self-registration.md).

| before                                                                                                 | after                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `PublicMarketingBundle`                                                                                | also `planPrices: PublicBundlePlanPrice[]`, required                                                                                                                           |
| `PublicBundleGrid` props                                                                               | also `planKey` (the chosen plan, `null` before one is) and `planKeys` (every plan on offer), required                                                                          |
| `i18n.priceOnRequest` of `PublicBundleGrid`, `i18n.bundles.priceOnRequest` of `OnboardingConfigurator` | gone: an add-on is offered beside a plan that prices it, or not at all                                                                                                         |
| —                                                                                                      | `i18n.dependsOnPlan` of `PublicBundleGrid`, `i18n.bundles.dependsOnPlan` of `OnboardingConfigurator`, required: the note beside the add-on's own price while no plan is chosen |
| "all plans" on an add-on card: no compatible plans named                                               | an entry in `planPrices` for every plan in `planKeys`                                                                                                                          |
| `useSubscriptionDraft` charges an add-on its own price in the rhythm                                   | the price beside the chosen plan, from `planPrices`; nothing before a plan is chosen; a change of plan drops a selected add-on the new plan has no entry for                   |

`@saasicat/ui-vue` adds `addOnPriceBeside(bundle, planKey, cycle)`, which answers `priced`,
`depends-on-plan`, `not-in-cycle` or `not-with-plan`, and `isOfferedWithEveryPlan(bundle, planKeys)`,
with their types `AddOnPriceBeside` and `AddOnPrices`; `@saasicat/core` adds
`PublicBundlePlanPrice`.

1. **Where a page of yours shows the catalogue's add-ons beside a chosen plan**, read the price from
   `planPrices`, or through `addOnPriceBeside`, rather than `monthlyNet` and `yearlyNet`.
2. **Where you mount `PublicBundleGrid`**, pass `planKey` and `planKeys`, and give its `i18n`
   `dependsOnPlan` in place of `priceOnRequest`.
3. **Where you mount `OnboardingConfigurator`**, give `i18n.bundles` `dependsOnPlan` in place of
   `priceOnRequest`; `i18n.plan.priceOnRequest` stays.
4. **Where code of yours builds a `PublicMarketingBundle`** — a fixture, a catalogue of your own —
   give it `planPrices`. Price each entry with `resolveBundlePriceNet(version, planKey, cycle)` from
   `@saasicat/nest/billing`, the rule the contract takes.
5. **Where your contract freeze source prices an add-on's line**, use that rule as well, and refuse
   where it answers `null` rather than write the line at 0.

- **No codemod step**: the plan a page has chosen and the sentence beside an unchosen price are
  yours to supply, and the compiler names each prop, key and field.

### An application decides which billing details its tenants change

A tenant changed all six contact details of its subscriber in the billing area, while an
application that keeps the address on a page of its own had a second place for it, and whichever
wrote last won. `tenantBilling.billingDetails.tenantEditable` now names the details the tenant
changes there (`SC-SUB-047`). Left out, it is every one, as before. `GET` and
`PATCH /billing/details` answer the list as `tenantEditable`, a change naming another detail is
refused with `422 SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE`, and `TenantBillingSection` shows the others
as text with a sentence saying where they are changed. The two routes are also served where
`payments` is not wired: an installation that invoices for a bank transfer has the billing details
too. See [which billing details a tenant changes](wire-the-backend.md#which-billing-details-a-tenant-changes).

| before                                                                 | after                                                                                                                 |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `GET`/`PATCH /billing/details` served only with `payments`             | served wherever `tenantBilling` is on and a subscriber repository is composed                                         |
| `TenantBillingDetailsView`, `TenantBillingDetailsShape`                | also `tenantEditable`, required; `useTenantBillingDetails` reports an answer without it as a failure to load          |
| `TenantBillingContactField` in `@saasicat/ui-vue`, a union of its own  | an alias of `SubscriberContactField`, with `SUBSCRIBER_CONTACT_FIELDS`, from `@saasicat/core`                         |
| `SubscriberService.changeContactOfTenant(tenantId, change, changedBy)` | also `options.changeable`, which the route passes; your own page calls it without, unlimited                          |
| —                                                                      | `billingDetailsChangedElsewhere` in the section's `i18n`, the `changed-elsewhere` slot of the section and of the card |

1. **Where your application keeps the address on a page of its own**, name what the tenant changes
   in the billing area — `billingDetails: { tenantEditable: ['invoiceEmail'] }` under
   `tenantBilling` — and give `TenantBillingSection` the `changed-elsewhere` slot with a link to
   that page, or `billingDetailsChangedElsewhere` in its `i18n`. Otherwise nothing to do.
2. **Where your application serves a route of its own at `billing/details`** and wires no
   `payments`, the platform now serves that path: remove yours, or the two collide at start.
3. **Where code of yours builds a `TenantBillingDetailsView` or `TenantBillingDetailsShape`** — a
   fixture, a stand-in server — give it `tenantEditable`, every detail the tenant may change.
4. **Where your interface words refusals itself**, add `SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE`. The
   German and English texts ship in `@saasicat/core`.

- **No codemod step**: which details have a page of their own is your application's decision, and
  the compiler names each type that lacks the new field.

### `CheckoutOfferPricing.price` refuses an unmet feature dependency

`CheckoutOfferModule` provided `CheckoutOfferPricing` without exporting it, so a checkout of your
own reached it through `ModuleRef.get(CheckoutOfferPricing, { strict: false })`. The module now
exports it beside `CheckoutOfferService`, and `SaaSiCatModule` hands it on: inject it with
`@Inject(CheckoutOfferPricing)` from `@saasicat/nest/checkout-offer`. Its `price(selection, asOf)`
gives the amounts an offer created from the same selection carries and refuses what creating that
offer refuses — now its feature dependencies too, which only creating it checked: a preview could
show a price for a selection the offer then refused (`SC-MKT-031`). It stores no offer and holds or
redeems no promo code; a code it checks is recorded in the promo code's validation log like every
check. See
[the price before the offer](wire-the-backend.md#offering-a-newer-add-on-version).

| before                                                                                              | after                                                                                                                      |
| --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `CheckoutOfferPricing` provided by `CheckoutOfferModule`, not exported                              | exported, and injected like any other service                                                                              |
| `price()` prices an add-on whose feature needs one neither the plan nor an add-on brings            | refused with `422 CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED` and `missingRequires`, as `create` and `update` refuse it |
| `CheckoutOfferService` takes `PlanRepository` and `CatalogEntryRepository` after `BundleRepository` | neither: the check moved into the pricing                                                                                  |
| `CheckoutOfferPricing`                                                                              | also `CatalogEntryRepository`, an optional last constructor argument                                                       |

1. **Where your application reaches `CheckoutOfferPricing` through `ModuleRef` with
   `strict: false`**, inject it instead, and drop `strict: false` from a test that resolves it.
2. **Where a screen of yours shows the preview**, show its refusal as it shows the refusal of
   creating the offer: a selection with an unmet dependency is now refused before the tenant
   confirms rather than after.
3. **Where you construct `CheckoutOfferService` by hand** — a test included — drop the plan and
   catalogue entry repositories from its arguments; where you construct `CheckoutOfferPricing`,
   pass the `CatalogEntryRepository` last for the check. Without it no dependency is checked, as
   before without the repository.

- **No codemod step**: an injection through `ModuleRef` is written in too many shapes to rewrite,
  and what a screen does with a refusal is yours. The compiler names each constructor call.

### Your pilot route receives the subscriber's address

Where `config/saas.yaml` names a tax adapter, a contract names its subscriber only with the full
address, so a pilot created without one failed at its first plan, version or add-on change with
`SUBSCRIBER_IDENTITY_INCOMPLETE`. The pilot dialog now asks for the address of the pilot's subscriber
and sends it as `subscriber`; where the manifest says `subscriberAddressRequired`, which the platform
sets from the adapter, it does not submit without the street, postal code, city and country
(`SC-SPEC-010`). `SubscriberService.assessNewSubscriber` refuses details without them first, where
an adapter decides (`SC-SUB-048`). Both pilot dialogs read the route's refusal as the platform's
error: a refusal reads as its sentence in the interface's language, where every one read "Creation
failed", and a wrong code asks again, where it closed the prompt. See
[the pilot routes are yours](build-the-admin-frontend.md#the-pilot-routes-are-yours).

| before                                                                                                                    | after                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `PilotCreatePayload`: `tenant`, `admin`, `pilot`                                                                          | also `subscriber?: PilotSubscriberAddress` — `addressLine1`, `addressLine2`, `postalCode`, `city`, `country` — absent where none was entered |
| `AdminManifest`                                                                                                           | also `subscriberAddressRequired`, set by the platform; a manifest built without it reads as `false`                                          |
| `assessNewSubscriber` under a tax adapter asks the adapter whatever the address                                           | refuses details without street, postal code, city or country with `422 SUBSCRIBER_IDENTITY_INCOMPLETE`, before the adapter is asked          |
| `useMfaPrompt().run` keeps the prompt open on every `401`                                                                 | closes it and rethrows a `401` saying `MFA_NOT_SET_UP` or `NOT_AUTHENTICATED`: no other code helps there                                     |
| `common.errorSaveFailed`, `common.createFailed`, `pilots.mfa.invalidOrNotSetUp` and `pilots.mfa.notSetUp` in the messages | gone                                                                                                                                         |

`@saasicat/ui-vue` adds `PilotSubscriberAddress`, and the framework-free `pilotAddressGaps`,
`pilotSubscriberOf`, `PILOT_SUBSCRIBER_ADDRESS_FIELDS` with the types `PilotSubscriberAddressField`
and `PilotSubscriberAddressForm`, for a pilot form of your own.

1. **Where your pilot route's DTO refuses unknown keys** (`forbidNonWhitelisted`), declare
   `subscriber` with its five optional fields. Otherwise a pilot created with an address is refused
   with `400`.
2. **Where your pilot route creates the subscriber**, give it the address:
   `{ legalName: tenant.name, vatId: tenant.vatId, ...subscriber }`, asked of
   `assessNewSubscriber` before the transaction and created with `createForTenant`. A check of the
   address of your own, before the assessment, is no longer needed under an adapter.
3. **Where your route words its own refusal**, send it as the body's `message`; the dialog shows it
   where the code is not the platform's.
4. **Where a page of yours calls `useMfaPrompt().run`**, show the error it rethrows for
   `MFA_NOT_SET_UP` and `NOT_AUTHENTICATED`, as for any other failure of the action.
5. **Where your `i18n.overrides` name one of the four messages that are gone**, delete the entry;
   the compiler names it.

- **No codemod step**: the DTO and the route are your server's, and what an override said is your
  wording. The compiler names a removed message key.

### A line of the address holds one bound, wherever it arrives

A line of a subscriber's address was bounded only by a route's decorators, and only where the
application installed a `ValidationPipe`: sign-up and the billing area held it to one bound, the
operator's correction of an invoice to `INVOICE_CORRECTION_MAX_LENGTH`, and a subscriber your code
created or changed to none. The platform now holds each line to one bound itself,
`SUBSCRIBER_ADDRESS_MAX_LENGTHS` from `@saasicat/core`, and refuses a longer one with
`422 SUBSCRIBER_DETAIL_INVALID`, `params.field` naming it (`SC-SUB-049`). `ChangeBillingDetailsDto`
no longer judges a value, so under a pipe a detail the billing area keeps elsewhere is refused by its
name, as `SC-SUB-047` says, and not with a `400` for its value. See
[which billing details a tenant changes](wire-the-backend.md#which-billing-details-a-tenant-changes).

| before                                                                                                                                                     | after                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createForTenant`, `assessNewSubscriber`, `changeContact`, `changeContactOfTenant` and an offer's `newSubscriber` take a line of the address of any length | at most its bound, or `422 SUBSCRIBER_DETAIL_INVALID`                                                                                                                                                                                   |
| `PATCH /billing/details` behind a pipe answers `400` for a value its decorators refuse, of a detail kept elsewhere too                                     | `422 SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE` for a detail kept elsewhere, whatever its value; `422 SUBSCRIBER_DETAIL_INVALID` for the value of a detail it takes                                                                           |
| the operator's correction of an invoice takes every detail up to `INVOICE_CORRECTION_MAX_LENGTH`                                                           | a line of the address up to its bound (`invoiceCorrectionMaxLengthOf`); the legal name, the tax identifiers and the country [as the next section says](#the-legal-name-the-tax-identifiers-and-the-country-hold-one-bound-and-one-form) |
| step 4 of sign-up and the operator's correction of an invoice behind a pipe answer `400` for a detail over its bound                                       | `422 SUBSCRIBER_DETAIL_INVALID` naming it: only the platform measures, once trimmed, in UTF-16 code units                                                                                                                               |
| —                                                                                                                                                          | `SUBSCRIBER_ADDRESS_MAX_LENGTHS`, `SubscriberAddressLineField`, `invoiceCorrectionMaxLengthOf`, `SUBSCRIBER_INVOICE_EMAIL_MAX_LENGTH` and `subscriberContactMaxLengthOf` in `@saasicat/core`                                            |

1. **Where a form of yours takes a line of the address** — a pilot route, a page of your own for
   the company's address, a sign-up of your own — bind its `maxlength` to
   `subscriberContactMaxLengthOf(field)`, the bounds of `SUBSCRIBER_ADDRESS_MAX_LENGTHS` with the
   country's two letters, so the person is stopped where they type rather than refused when they
   save; `maxlength` counts as the platform does. Leave the length out of a DTO of yours:
   `@MaxLength` counts untrimmed and by code points, and would answer a `400` where the platform
   answers its `422`.
2. **Where your interface words the `400` of `PATCH /billing/details`**, it is now a `422` naming
   the field: show it as every `SUBSCRIBER_DETAIL_INVALID` and `SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE`.
3. **Where data of yours holds a longer line**, shorten it before your code passes it to the
   platform again.

- **No codemod step**: which of your forms takes an address, and how long it lets a line be, is
  your application's.

### The legal name, the tax identifiers and the country hold one bound and one form

The legal name and the tax identifiers were bounded only at sign-up, by `@MaxLength(30)` for each
tax identifier behind a `ValidationPipe`, and by `INVOICE_CORRECTION_MAX_LENGTH` in the operator's
correction of an invoice; a subscriber your code created or corrected held them to none. Sign-up's
DTO refused a country in lower case with a `400`, while every other way in upper-cased it. The
platform now judges each itself, wherever it arrives and whether or not your application installs a
pipe (`SC-SUB-050`): the legal name at most `SUBSCRIBER_LEGAL_NAME_MAX_LENGTH` (300) characters,
each tax identifier at most `SUBSCRIBER_TAX_IDENTIFIER_MAX_LENGTH` (30), counted once trimmed in
UTF-16 code units, a VAT number as it was written, before its spaces, dots and hyphens are dropped;
the country upper-cased to its two letters. It refuses a value out of its bound or form with
`422 SUBSCRIBER_DETAIL_INVALID`, `params.field` naming it. A sign-up's tenant name, which becomes
the legal name, holds `REGISTRATION_TENANT_NAME_MIN_LENGTH` to `REGISTRATION_TENANT_NAME_MAX_LENGTH`
characters, judged where the sign-up starts. A cancellation's reason and the address it is
delivered to are judged by the cancellation alone (`SC-ADM-059`).

| before                                                                                                                                                          | after                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createForTenant`, `correctIdentity` and an offer's `newSubscriber` take a legal name and a tax identifier of any length                                        | the legal name at most 300 characters, a tax identifier at most 30, or `422 SUBSCRIBER_DETAIL_INVALID`                                                                                       |
| the operator's correction of an invoice takes a tax identifier of up to 300 characters                                                                          | up to 30                                                                                                                                                                                     |
| step 4 of sign-up behind a pipe answers `400` for a tax identifier over 30 characters and for a country such as `de`                                            | `422 SUBSCRIBER_DETAIL_INVALID` for a tax identifier over its bound and for a country that is no code; `de` is taken as `DE`                                                                 |
| `POST /auth/register/start` behind a pipe answers `400` for a tenant name under 2 or over 120 characters, counted untrimmed; without a pipe it takes any length | `422 SUBSCRIBER_DETAIL_INVALID` naming `tenantName`, counted once trimmed, with a pipe or without one                                                                                        |
| a cancellation behind a pipe answers `400` for a reason that is missing, blank or over its bound, and for an address that is no text or too long                | `422 SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID` and `422 SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID`, as without a pipe                                                            |
| `INVOICE_CORRECTION_MAX_LENGTH` in `@saasicat/core`                                                                                                             | gone: `SUBSCRIBER_LEGAL_NAME_MAX_LENGTH`, `SUBSCRIBER_TAX_IDENTIFIER_MAX_LENGTH` and `subscriberIdentityMaxLengthOf`; `invoiceCorrectionMaxLengthOf(detail)` answers each detail's own bound |
| —                                                                                                                                                               | `REGISTRATION_TENANT_NAME_MIN_LENGTH` and `REGISTRATION_TENANT_NAME_MAX_LENGTH` in `@saasicat/core`                                                                                          |

1. **Where a form or a DTO of yours takes a tax identifier or a legal name** — a pilot route, a
   page of your own for the company's data, a sign-up of your own — bind the input's `maxlength`
   to `subscriberIdentityMaxLengthOf(field)` and leave the length out of the DTO, or hold it to the
   same number. A DTO that lets a longer value through to code that passes it to the platform now
   meets the platform's `422`, and where your code saves its own record before it hands the value
   on, the record keeps a value the platform refused.
2. **Where your code reads `INVOICE_CORRECTION_MAX_LENGTH`**, read
   `SUBSCRIBER_LEGAL_NAME_MAX_LENGTH`, or `invoiceCorrectionMaxLengthOf(detail)` for the bound of
   one detail.
3. **Where your interface words the `400` of step 4, of `POST /auth/register/start` or of a
   cancellation**, it is now the `422` named above: show it as every refusal with a platform code.
4. **Where data of yours holds a longer legal name or tax identifier**, shorten it before your code
   passes it to the platform again.

- **No codemod step**: which of your forms and DTOs take these values, and how long they let them
  be, is your application's.

### A test installation marks every document it issues

New: an installation whose database is marked as a test operation —
`<app> installation mark <identifier> --operation test` — titles every invoice, cancellation
invoice, replacement and contract confirmation it issues as a test and states on every page, and
first in an invoice's XML, that it is no invoice for VAT purposes or confirms no contract
(`SC-AUD-024`). Each document records the operation it was issued in, and the first document fixes
the installation's operation (`SC-AUD-023`). Every list of invoices and confirmations marks a test
document "Test" (`SC-UI-029`). An installation that never tests marks nothing and configures
nothing; what an operator does for one that does:
[a test installation](wire-the-backend.md#a-test-installation-marks-every-document-it-issues).

| before                                                                                                                                      | after                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `subscription_invoices`, `contract_confirmations`                                                                                           | each with `testOperation`, false unless the document was made in a test operation                                                                                     |
| `SubscriptionInvoiceRecord`, `NewSubscriptionInvoice`, `InvoiceDraftInput`, `CanonicalSubscriptionInvoiceRow`, `SubscriptionInvoiceColumns` | also `testOperation: boolean`; a cancellation invoice and its replacement take the one of the invoice they correct                                                    |
| `SubscriptionInvoiceRepository`                                                                                                             | also `issuedOperations(tx?): Promise<DocumentOperations>`                                                                                                             |
| `ContractConfirmationRecord`, `NewContractConfirmationRendering`, `CanonicalContractConfirmationRow`                                        | also `testOperation: boolean`, recorded with the first rendering                                                                                                      |
| `ContractConfirmationRepository.replaceRendering(contractId, rendering, …)`                                                                 | `rendering` is a `ContractConfirmationReplacement`, without the operation, which stays as first recorded; also `recordedOperations(tx?): Promise<DocumentOperations>` |
| `ContractToConfirm`, `ContractConfirmationMail`                                                                                             | also `testOperation: boolean`                                                                                                                                         |
| `TenantInvoice`, `AdminInvoiceRegisterRow`, `AdminSubscriberInvoice`, `AdminOpenInvoice`, `AdminContractInvoice`                            | also `testOperation: boolean`                                                                                                                                         |
| `TenantContractConfirmation`, `AdminSubscriberContract.confirmation`                                                                        | also `testOperation: boolean \| null`, `null` until the confirmation is first rendered                                                                                |
| `invoices.csv` and `export.json` of the export: `…, kind, …`                                                                                | `…, kind, operation, …` — `test` or `live`; every column after `kind` moves one to the right, and `formatVersion` stays `1`                                           |
| invoices and confirmations start without the installation's mark                                                                            | refused without it (`subscriptionEnds.deletion.marks`), and where its operation is not the one the documents recorded                                                 |

`@saasicat/core` adds `TEST_OPERATION_TITLE`, `TEST_OPERATION_NOTICE` and `TestOperationText`, the
wording a document of a test operation carries, `DocumentOperations`, `documentOperationsOf` and the
refusals `INSTALLATION_OPERATION_FIXED` and `INSTALLATION_DOCUMENTS_NOT_READABLE`.
`@saasicat/ui-vue` adds `invoiceDownloadLabelOf`, `InvoiceDownloadMessages` and
`TEST_OPERATION_TONE`, and the messages `common.testOperation`,
`subscribers.payments.downloadTestInvoice` and `subscribers.contracts.downloadTestConfirmation`.
`TenantPlanSectionI18n` in `@saasicat/ui-vue-tenant` gains `invoiceTestOperation`,
`invoicesDownloadTestInvoice` and `confirmationDownloadTest`. `TenantBillingModule` takes
`subscriptionEnds.deletion.documents: { invoices, confirmations }`, the stores the mark's command
reads where invoicing is off. `@saasicat/nest` adds `OperatorCommandLineModule` and
`OPERATOR_COMMAND_LINE_TOKEN`, which `CliContextModule` imports: an operator's command line starts
where the documents disagree with the mark, so that `installation status`, the doctor and
`installation mark` can name and repair it, and refuses each document it would issue instead. A
command line built without `CliContextModule` imports `OperatorCommandLineModule` itself. It adds
`installationOperationProblem` and `InvoiceOperationCheck`, too, and `InstallationStatus` carries
`issued`, the operations the documents recorded.

1. **Where invoices are issued**, adopt the changed
   `prisma-fragments/20-subscription-invoice.prisma` and `26-contract-confirmation.prisma`, and run
   the migration once, before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-the-test-operation-is-recorded.postgres.sql
    ```

    Every invoice and confirmation already there was made live, and the column says so. The file is
    safe to run twice.

2. **Where `TenantBillingModule` is wired by hand** with `chargeJournal.invoices`, wire
   `subscriptionEnds.deletion.marks` too: without the mark the start refuses invoices and
   confirmations, since every one of them would be recorded live. `SaaSiCatModule` binds it from
   `persistence.core.installationMark`.
3. **Where an invoice renderer of your own renders**, read `invoice.testOperation` and, where it is
   `true`, print `TEST_OPERATION_TITLE.invoice` — `.cancellation` for a cancellation invoice — as
   the title on the first page, at the head of every page after it and as the PDF's title, and
   `TEST_OPERATION_NOTICE.invoice` under the title, at the foot of every page and as the first note
   of the XML (BT-22), before any other. `@saasicat/tax-de` holds a test invoice whose XML does not
   state the notice first, and a live one whose XML states it, under its number; it does not read
   the page.
4. **Where a confirmation renderer of your own renders**, read `ContractToConfirm.testOperation` and
   print `TEST_OPERATION_TITLE.confirmation` and `TEST_OPERATION_NOTICE.confirmation` the same way.
   Nothing checks its page.
5. **Where your `InvoiceMailPort` words the message**, say that the file is a test document where
   `mail.invoice.testOperation` or, for a confirmation, `mail.testOperation` is `true`.
6. **Where a store of your own keeps invoices or confirmations**, map the column, write it with each
   invoice and with a confirmation's first rendering, keep it when `replaceRendering` replaces the
   file, and answer `issuedOperations()` and `recordedOperations()` with
   `documentOperationsOf(flags)`. The persistence contract holds each of them.
7. **Where code of yours builds one of the records or DTOs above** — a fake, a fixture, a route of
   your own — give it `testOperation`; the compiler names each place.
8. **Where your code reads `invoices.csv` by column position**, read it by the header's names, or
   count `operation` after `kind`.

- **A catalogue you build whole** adds the three messages of each package; one that overrides single
  strings needs nothing.
- **No codemod step**: a store's columns, a renderer's page, a mail's wording and how a reader takes
  the export apart are your application's, and none of them is a rename.

### A tenant comes back before its deletion day

New, and required wherever `tenantBilling.subscriptionEnds` is on: until the deletion day of its
end, the administrator of a tenant whose subscription ended can take out a new subscription at the
catalogue's current terms, which lifts the end, its deletion day and the read-only state that end
put the tenant in (`SC-CANC-034`, which supersedes `SC-CANC-028`). Coming back is read-only's third
exception, beside paying and leaving (`SC-ADM-060`, which supersedes `SC-ADM-055`). What the
tenant is shown and what it is refused with:
[A tenant comes back](wire-the-backend.md#a-tenant-comes-back).

1. **Adopt the changed `prisma-fragments/29-subscription-end.prisma` and
   `30-subscription-end-announcement.prisma`**, and run the migration once, before `db push` where
   you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-subscription-ends-are-lifted-by-a-new-subscription.postgres.sql
    ```

    Both tables gain `liftedAt`, empty on every row there is, and the key of one row per
    subscription gives way to one row per subscription and `endsAt`, with at most one of a
    subscription not lifted — a partial unique index that `constraints.postgres.sql` declares too,
    so apply that file after a push as before. The file is safe to run twice.

2. **Where you mount `TenantAccessBanner`**, give it `formatCurrency`, as `TenantPlanSection` takes
   it: the dialog behind "Subscribe again" states the plans' prices, and the catalogue names no
   currency to guess one from. `vue-tsc` names every mount without it, and Vue warns of one at run
   time. `quotaLabel` and `formatQuotaValue` name the quotas of the plans offered, as on the plan
   section.

    ```vue
    <TenantAccessBanner
        :http="http"
        api-prefix="/billing"
        :format-date="formatDate"
        :format-currency="formatCurrency"
    />
    ```

3. **Where your application concludes a subscription itself**, without a checkout offer, call
   `SubscriptionReturnService.takeBackWithin(tenantId, at, by, tx)` in the transaction that writes
   the subscription and its contract, write the subscription with its cancellation dates emptied,
   mark the route `@Returns()`, and audit the conclusion as you audit it today. Without the call
   nothing is lost — the platform deletes no tenant under a contract running past its end
   (`SC-PRIV-026`) — but the tenant stays read-only while it pays. Dates left standing keep the
   subscription ended for the platform: the run that records the ends holds the tenant no second
   time, and logs an error naming the subscription. A conclusion through
   `CheckoutOfferService.conclude` takes the tenant back itself; its `within` starts the
   subscription again and empties its cancellation dates, `canceledAt` and `canceledEffectiveAt`,
   as `TenantSubscriptionWritePort.startAgain` does, or the conclusion is refused with an error and
   nothing is written.

- **A store of your own** implements what the shipped adapters do:
  `SubscriptionEndPort.lift(subscriptionId, liftedAt, tx?)` lifts the end of the subscription that
  is not lifted and the announcement beside it, in the caller's transaction where one is given and
  in one of its own otherwise, and answers `false`, changing nothing, where no end of the
  subscription stands. `SubscriptionEnd` and `SubscriptionEndAnnouncement` carry `liftedAt`:
  `listFor`, `listAnnouncedFor` and `listDeletingAfter` answer only the rows not lifted,
  `listEndsOfTenant` and `listAnnouncedOfTenant` every row with its `liftedAt`, and `record` and
  `announce` answer `null` where the subscription has a row not lifted, or one for the same
  `endsAt`.
  `TenantSubscriptionWritePort.startAgain(tenantId, input, tx?)` starts the subscription again
  where its cancellation landed at `input.expectedCanceledEffectiveAt` and is still the one stored:
  plan, rhythm, first period, the day it is billed on with the zone it is counted in
  (`input.timeZone`) and the version are written, the status
  becomes `ACTIVE`, both cancellation dates and any change scheduled are emptied, and a pilot,
  `customLimits` and `customMonthlyNet` end. With `quotedVersionOnly: true` it binds the version
  named only while it takes bookings on `periodStart`. It answers `claimed: false` where it wrote
  nothing, and the special terms it ended as `endedSpecialTerms`. The persistence contract holds
  both; a harness of yours without `startAgain` declares the gap `subscriptionsStartedAgain`, and
  its `createSubscription` seed takes `isPilot`, `pilotEndsAt` and `customMonthlyNet`.
- **A subscription's add-ons end with it.** Before the platform records an end, it ends every
  booking of the subscription that began before the end and runs past it, through the
  `SubscriptionBundleRepository` it is given. A booking cancelled for a later date is ended through
  `endNow`, so a repository of your own without `endNow` leaves such an end unrecorded, and the run
  names the booking until it has the method. The shipped adapters have it.
- **A `ContractFreezePort` of your own** adds `composeFor(tenantId, target, intended)`: the contract
  `assertContractFor` checks, handed back instead of written, or `null` where the version cannot be
  read as one of the plan's. A `ContractTarget` with `startsAgain` composes the contract for the
  subscription as `startAgain` will leave it, not as it is stored, since an ended subscription
  grants nothing.
- **A route of your own through which a tenant comes back** carries `@Returns()` from
  `@saasicat/nest`, which your guard's `TenantAccessService.enforce` reads as the platform's check
  does, and nothing that does more than come back. `TenantAccessService.assertAllowed` takes
  `returns: true` for the same exception where there is no request, and an exhaustive `switch` of
  yours over `TenantAccessMark` gains `'returns'`.
- **Replacing the payment method** (`starts-payment`) is let through for a read-only tenant also
  while it can come back, though no invoice is open: coming back takes a payment method first
  wherever `payments.newPaymentMethods` names an account.
- **The tenant's state** answers `mayReturn`, whether the reader may come back now: the tenant's
  administrator, never the operator, until the deletion day. `tenantAccessViewOf` in
  `@saasicat/core` takes `mayTakeOutSubscription` for it. A banner of your own offers coming back
  where it is `true`, through `useTenantReturn({ http, apiPrefix })` from `@saasicat/ui-vue`: its
  `preview` and `takeOut` ask the two routes, and every reader of the state reads it again once
  `takeOut` is answered, refused or not.
- **The audit log** gains `SUBSCRIPTION_RETURNED`: the end lifted (`endedAt`, `deletesOn`), and
  either the plan, the rhythm, the version and the special terms that ended, for a return through
  the route, or `via: 'checkout-offer'` with the offer and its contract, for one through an offer.
- **Refusals** gain `TENANT_RETURN_NOT_ENDED`, `TENANT_RETURN_DELETION_DAY_REACHED` and
  `TENANT_RETURN_DELETION_DAY_CHANGED` — both with the day in `params.deletesOn`, named in
  `dayParams` —, `TENANT_RETURN_PAYMENT_METHOD_REQUIRED` and `TENANT_RETURN_NOT_FOR_OPERATOR`.
- **`TenantPlanSectionI18n`** gains the `return*` messages of the dialog. A catalogue you build
  whole adds them; one that overrides single strings needs nothing. `TenantPlanCardHeader` takes
  `mayReturn` and emits `subscribeAgain`.
- **Requirement identifiers** you wrote down: `SC-CANC-028` is superseded by `SC-CANC-034`, and
  `SC-ADM-055` by `SC-ADM-060`.
- **No codemod step**: the currency your pages write in, your own conclusion and your stores are
  your application's, and none of them is a rename.
- **A pilot whose deletion the platform holds** comes back after its deletion day too, and while
  the platform holds a deletion, neither the preview nor a refusal names a day:
  [A pilot and a suspended tenant are not deleted on their day](#a-pilot-and-a-suspended-tenant-are-not-deleted-on-their-day-and-the-operator-deletes-by-hand).

### A trial, a pilot or a wait on sales is granted over the contract in force

A trial, a pilot and a wait on sales are grants while they hold, not part of what the tenant booked.
While one holds, the plan your installation names for it — the subscription's
`trialEntitlementPlan` or `defaultTrialEntitlementPlan`, `pilotEntitlementPlan`,
`pendingSalesEntitlementPlan` — is granted in place of the plan a contract in force records, where
it is another, beside the add-ons the contract records as they were agreed (`SC-ENTL-026`), and once
it ends the contract is (`SC-SPEC-013`). One that names the plan the contract records grants the
contract as agreed. A contract written meanwhile records the plan booked, not the arrangement's
(`SC-SPEC-011`, `SC-SPEC-012`). An add-on booked, cancelled or reinstated in a trial with no
contract in force writes none, as a plan change in a trial writes none: the platform freezes a
trial's contract when it converts (`SC-SPEC-005`).

| before                                                                                                    | after                                                                                                                              |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| a contract in force during a trial, a pilot or a wait on sales is granted over the plan named for it      | that plan, where it is another, in place of the contract's until the arrangement ends, the add-ons the contract records throughout |
| a contract written during one records that plan's quotas and features beside the price of the plan booked | records the quotas and features of the plan booked                                                                                 |
| an add-on changed in a trial with no contract in force writes the first contract                          | writes none, and asks for the party alone                                                                                          |
| `ContractFreezePort`                                                                                      | also `hasContractInForce(tenantId, at)`                                                                                            |

1. **Where your application concludes a contract during a trial**, at sign-up or from an offer, the
   tenant is granted the trial's plan in place of the contract's until your application ends the
   trial, beside the add-ons the contract records, and the whole contract from then. Where the trial
   is to grant what was booked, name no plan for it, or the plan booked.
2. **Where a contract was written during a trial, a pilot or a wait on sales**, it may record the
   arrangement's quotas. `<app> contracts refresh --all --full` shows each one, and writes its
   successor when asked a second time.
3. **Where you implement `ContractFreezePort` yourself** — a stand-in in your tests included —
   implement `hasContractInForce`: whether a contract of the tenant is in force at `at`.
   `SubscriptionContractFreezeService` implements it.

- **No codemod step**: what your installation names for an arrangement is your configuration, and a
  port of your own is your code; the compiler names the method it lacks.

### A billing window is counted in the installation's calendar

A subscription's periods were counted in UTC. One concluded at half past midnight on 31 January in
Berlin was billed on the 30th, and its periods began at half past midnight in winter and at half
past one in summer. A billing window is now opened in the installation's zone
(`config/saas.yaml#timeZone`, UTC where the file names none): it is billed on the day it opens
there, and every period begins on that day — or on the last day of a shorter month — at the time of
day it opened, summer and winter (`SC-SUB-051`). The row records the zone beside the billing day,
in the new column `subscriptions.billingTimeZone`, and the window is counted in that zone until a
new one is opened, whatever `timeZone` says by then (`SC-SUB-052`): the period ends a subscription
has stored are what its charges and invoices stand on, and counted on in another calendar they are
no longer met after the next change of clocks. Where the clocks skip the time of day on a billing
day, that period begins at the moment they jump to — three o'clock for half past two — and the
window runs on at three. The three months before a retirement takes effect, the twelve months
between two retirements a subscriber is told of, and the months of an add-on's minimum term are
months of the installation's calendar as well (`SC-SUB-053`): a minimum term of one month booked on
31 January ends on 28 February, where it ran to 3 March before.

| before                                                                               | after                                                                                  |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `initialPeriodWindow(startedAt, cycle)`                                              | `initialPeriodWindow(startedAt, cycle, timeZone)`                                      |
| `billingAnchorDay(windowStart)`, the UTC day                                         | `billingAnchorDay(windowStart, timeZone)`, the day in the zone                         |
| `columnsOfPeriodOpened(start, end)`                                                  | `columnsOfPeriodOpened(start, end, timeZone)`, which writes `billingTimeZone` too      |
| `advanceOneCycle(d, cycle, anchorDay?)`, `retreatOneCycle`                           | `advanceOneCycle(d, cycle, calendar)`, `retreatOneCycle` the same                      |
| `periodEndAfter(startedAt, cycle, after, anchorDay?)`                                | `periodEndAfter(startedAt, cycle, after, calendar)`                                    |
| `periodEndWithMinLead(startedAt, cycle, now, minLeadDays?, anchorDay?)`              | `periodEndWithMinLead(startedAt, cycle, now, calendar, minLeadDays?)`                  |
| `resolvePlanAnchorDay(source)`, `PlanAnchorSource`                                   | `resolvePlanCalendar(source)`, `PlanCalendarSource`                                    |
| `planAnchorDay` on `BundleFirstPeriodInput`, `AddBundleToSubscriptionInput`          | `planCalendar`                                                                         |
| `SubscriptionBundlePreviewContext.planAnchorDay`                                     | `planCalendar`, required                                                               |
| `bundleFirstPeriodStart`, `bundleNextPeriodEnd`: the anchor day third                | the plan's calendar third                                                              |
| `CancellationInput.billingAnchorDay`                                                 | `CancellationInput.calendar`                                                           |
| `CancellationInput`                                                                  | `+ windowAChangeOpens`, the window a scheduled change opens, or null                   |
| `decideCancellationFor(sub, now, noticePeriodDays)`                                  | `decideCancellationFor(sub, now, noticePeriodDays, timeZone)`, the installation's zone |
| `BundleFirstPeriodInput`, `AddBundleToSubscriptionInput`                             | `+ planPeriodStart`, when the plan's current period began, or null                     |
| `contractTaxPeriod(contract)`                                                        | `contractTaxPeriod(contract, timeZone)`                                                |
| `calendarMonthsAfter(from, months)`, `addMonths(date, months)` from `@saasicat/nest` | `calendarMonthsAfterInZone(at, months, timeZone)` from `@saasicat/core`                |

A `calendar` is a `BillingCalendar`, `{ timeZone, anchorDay }`, and `billingCalendarOf(row)` from
`@saasicat/nest` reads it off a subscription row: its `billingTimeZone`, UTC where that is empty,
and its `billingAnchorDay` where that can be a day of a month. `withAnchorFrom(calendar, opened)`
gives a calendar without a day the day `opened` shows in its zone, for code that steps more than
once. Every input read from a subscription row now requires `billingTimeZone` beside
`billingAnchorDay`: `SubscriptionUsageRecord`,
`PeriodRollInput` (`computeNextPeriod`), `BundlePlanContext` (`computeNextBundlePeriod`),
`CancellableSubscription` (`decideCancellationFor`), `TermEndInput` (`termEndOf`),
`RetiringSubscription` (`retirementReach`, `bundleRetirementReach`), `PlanCalendarSource` and
`PlanChangeContext`. Each is required rather than optional so that a call that forgets it stops
compiling instead of counting in UTC without a word.

A window still to be opened is counted in the installation's zone, not in the row's: the first paid
window at the end of a trial, and the window a scheduled change opens when it lands. The date a
retirement takes effect and the date a cancellation declared after its notice window lands count
the periods past that moment there, in the rhythm the change lands in (`SC-SUB-051`). A yearly
subscription moving to monthly, cancelled after its notice window, ends at a month end of the new
window rather than a year after its term end. `decideCancellationFor` takes the installation's zone
for that, and `CancellableSubscription` requires `pendingPlan`, `pendingBillingCycle` and
`pendingEffectiveAt`, the columns as stored. An add-on booked inside the plan's current period ends
its first period on the first of the plan's days after the booking, counted on from the start of
that period and never past its end, so `BundleFirstPeriodInput` and `AddBundleToSubscriptionInput`
require `planPeriodStart`, the subscription's `currentPeriodStart`. Counted back from the period's
end, a period end the clocks moved from half past two to three put a boundary into the middle of a
period that began at half past two.

1. **Adopt the changed `prisma-fragments/01-subscription.prisma`** — `billingTimeZone String?`
   beside `billingAnchorDay` — and run the migration once, before `db push` where you use one. It
   only adds the column, and is safe to run twice:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-billing-window-keeps-its-time-zone.postgres.sql
    ```

    **Do not fill in `billingTimeZone` on the rows you have.** A running window's stored period
    ends were counted in UTC, and it keeps meeting them only in UTC. Counted on in Berlin it misses
    them at the next change of clocks: its charges stop at the first period end it cannot find, a
    discount counted in periods loses its place, and an end in the night hour at a month's end skips
    a month. Left empty, the row is counted in UTC as before, and it records the installation's zone
    when a window is next opened for it — a plan change that starts a new period, an activation, a
    return.

2. **Where your application opens a window itself** — writes a subscription's
   `currentPeriodStart` and `currentPeriodEnd` on a path of its own — count it in the
   installation's zone and write the billing day and the zone together:

    ```ts
    import { columnsOfPeriodOpened, installationZoneOf } from '@saasicat/core';
    import { initialPeriodWindow } from '@saasicat/nest';

    // `settings` is what PLAN_CATALOG_SETTINGS_TOKEN provides.
    const timeZone = installationZoneOf(settings);
    const { start, end } = initialPeriodWindow(startedAt, cycle, timeZone);
    await tx.subscription.update({
        where: { id },
        // currentPeriodStart, currentPeriodEnd, billingAnchorDay and billingTimeZone
        data: { ...columnsOfPeriodOpened(start, end, timeZone) },
    });
    ```

    A path that writes `billingAnchorDay: billingAnchorDay(start)` alone leaves the zone empty, and
    the window is then counted in UTC from a day read in another zone.

3. **Where your application counts a window's periods itself** — a renewal job, a term end, a
   date of your own — select `billingTimeZone` with the row and hand the row's calendar on. The
   inputs above take the column as it is stored; a call of your own takes
   `billingCalendarOf(row)`:

    ```ts
    import { billingCalendarOf, computeNextPeriod, periodEndAfter } from '@saasicat/nest';

    const next = computeNextPeriod(sub, now); // sub carries billingAnchorDay and billingTimeZone
    const periodEnd = periodEndAfter(sub.startedAt, sub.billingCycle, now, billingCalendarOf(sub));
    ```

    Never pass the installation's zone for a window that is running: that is the zone the next
    window opens in, not the one this window counts in. The months of a commitment or a lead of
    your own are the installation's: `calendarMonthsAfterInZone(at, months, timeZone)`.

- **`timeZone` set or changed in `config/saas.yaml` later moves no running window.** Each keeps
  the zone its row records, or UTC where it records none; the next window opened for a subscription
  is opened in the zone named then. An installation that names no zone opens its windows in UTC and
  records `UTC`.
- **A `SubscriptionUsagePort` of your own** returns `billingTimeZone`, the column as stored and
  `null` where it is empty.
- **A `TenantSubscriptionWritePort` of your own** is handed `timeZone` on `changePlanImmediate`,
  `applyOnboardingSelection` and `startAgain`, the installation's zone at the write. Where the write
  opens a window it writes `columnsOfPeriodOpened(input.periodStart, input.periodEnd,
input.timeZone)`; where it opens none it leaves the billing day and the zone as they are.
- **A persistence contract harness of your own** seeds `billingTimeZone` through
  `createSubscription`; a harness without a `subscriptionUsage` member declares the gap
  `subscriptionUsage`.
- **`PendingPlanMaterializationService` and `RetirementMoveService`** take the settings as their
  last constructor argument. Nest injects them; only a test that builds either by hand passes them,
  and without them the window is opened in UTC.
- **Requirement identifiers** you wrote down: `SC-SUB-051`, `SC-SUB-052` and `SC-SUB-053` are new.
  `SC-SUB-006` stands.
- **No codemod step**: which zone your own paths read and which rows they write is your
  application's, and no part of it is a rename. The compiler names every call and every record
  that lacks the zone.

### An add-on the tenant already holds is refused

An add-on every feature of which the tenant already held — through its plan, through another add-on
running, or through the two together — was sold with a warning (`REDUNDANT_FEATURES`), and the
tenant paid for the same features twice while gaining nothing. It is now refused with
`BUNDLE_ALREADY_COVERED`, which carries the add-on's name (`bundleName`) and what covers it
(`coveredBy`: the plan's name in the catalogue, or its key where the catalogue names none, where the
plan holds any of the features, then the names of the add-ons holding the rest, joined by commas)
(`SC-BUN-068`). The platform refuses it on a booking, on undoing
the cancellation of one, in the booking's preview as a blocker, when a checkout offer is created,
changed or priced, when one is concluded or consumed, and when a contract would be written with an
add-on line the contract in force does not carry. The platform's onboarding route books the other
add-ons chosen and reports the covered one under `warnings`, as it reports every add-on it could not
book; of two chosen add-ons that cover each other it leaves out the one `selectChargeableBundles`
leaves out of the price. An add-on that a plan the subscription is already set to move to — by a
scheduled change, or by a retirement it has been told of — includes whole, alone or together with
the add-ons that stay, is refused with `BUNDLE_COVERED_ON_UPCOMING_PLAN` (`bundleName`, `coveredBy`,
`from`).

Covered is measured against the plan the subscription booked, in the version it is bound to
(`SC-SUB-024`) — not the version on sale, and not a plan a trial, a pilot or a wait on sales grants
over it for the time being: an add-on needed once the trial ends can be booked during the trial,
and one the plan booked includes is refused while a smaller plan is granted. The add-on preview
reads that version too, where it read the version on sale (`SC-PLAN-030`). Quotas count for
nothing, so an add-on of quotas alone is never covered. An add-on that overlaps only in part is sold
as before: the preview warns with `REDUNDANT_FEATURES` and names each feature held, and what holds
it, in `redundantFeatures`.

The tenant's store shows the same judgement before anything is booked. It greyed out every add-on
sharing a feature with the plan granted now as "Not compatible with the current plan", partial
overlaps included; it now shows what the server says of each add-on: covered (no button, and a
sentence naming what holds it), overlapping in part (bookable, naming the features that would be
paid for twice), or bookable. The judgement travels with the prices the store already asks for,
`POST billing/subscription-bundles/prices`, as `standing` on each entry.

| before                                                                                  | after                                                                                                                  |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| an add-on the plan or a running add-on holds whole is booked, with `REDUNDANT_FEATURES` | refused on every path above, `BUNDLE_ALREADY_COVERED` (422)                                                            |
| a checkout offer naming such an add-on is made and concluded                            | refused when it is made, changed or concluded, with `BUNDLE_ALREADY_COVERED`; one refused at its conclusion stays open |
| the add-on preview reads the plan's version on sale                                     | the version the subscription is bound to                                                                               |
| `SubscriptionUsageRecord.planVersion`                                                   | `+ features: readonly string[]`, required                                                                              |
| `PlanBeside` `{ planKey, billingCycle }` (`@saasicat/nest/billing`), and so `PlanAhead` | `+ features: readonly string[]`, required: the features of that plan's version                                         |
| `bundleRetirementReach(booking, sub, toldAt, timeZone, ahead = [])`                     | `ahead` required — `PlansAheadService.of(sub)` lists it; key and rhythm are all it reads                               |
| `SubscriptionBundlesService.addBundleToSubscription(input)`, `.reactivateBundle(input)` | `input.planFeatures`, required: the features of the plan version bound                                                 |
| `SubscriptionBundlesService.resolvePricesFor(planKey, bundleVersionIds)`                | `resolvePricesFor({ planKey, features }, subscriptionId, bundleVersionIds)`; each entry `+ standing`                   |
| `SubscriptionBundlePreviewService.previewAdd(ctx, …)`                                   | `ctx.planFeatures`, required                                                                                           |
| `new SubscriptionBundlePreviewService(bookings, bundles, plans, catalogEntries?, …)`    | without `plans`: `(bookings, bundles, catalogEntries?, blockedBundles?, config?, settings?)`                           |
| `CheckoutOfferPricing.assertPricedByCatalogue(offer)`                                   | `assertPricedByCatalogue(offer, running)`, the tenant's running add-on versions                                        |
| `new PlansAheadService(retirements?)`                                                   | `new PlansAheadService(retirements?, plans?, catalogs?)`                                                               |
| `PlansAhead` `{ of }` (`PLANS_AHEAD_TOKEN`)                                             | `+ inRhythmOf(sub)`: the plans ahead by key and rhythm, reading no plan version; `of` adds what each holds             |
| `ResolvedBundlePrice` `{ monthlyNet, yearlyNet }` (`@saasicat/ui-vue`)                  | `+ standing: BundleStanding`                                                                                           |
| `TenantBundleStore`                                                                     | `+ standings`, a required prop                                                                                         |
| `TenantPlanSectionI18n.bundleIncompatible`                                              | gone; `bundleCovered`, `bundleCoveredBy` (`{coveredBy}`), `bundleOverlapsWith` (`{coveredBy}`, `{features}`)           |

`BundleStanding` is `{ state: 'bookable' }`, `{ state: 'overlaps', coveredBy, features }` or
`{ state: 'covered', coveredBy }`, from `@saasicat/core`. `resolveBundleCoverage`,
`coveredBundlesInSelection` and the types they return (`BundleCoverage`, `HeldFeature`,
`FeatureHolder`, `CoveredBundleInSelection`) are new there.

1. **Where your application books add-ons or builds offers itself** — a sign-up of its own, an
   import, a seed — judge the choice by the rule the platform refuses by before you write it, and
   refuse or leave out what it names. Measure against the plan version the subscription binds, not
   the plan a trial grants:

    ```ts
    import { coveredBundlesInSelection, resolveBundleCoverage } from '@saasicat/core';

    // Add-ons chosen together: each `{ bundleVersionId, features, sortOrder? }`.
    const leftOut = coveredBundlesInSelection(planVersion.features, chosen);

    // One add-on beside those running: the running versions of other add-ons.
    const { covered } = resolveBundleCoverage(addOn, planVersion.features, runningOthers);
    ```

    Otherwise the offer you update for the tenant is refused, at its update or at its conclusion,
    and a booking you write past the platform makes the next contract fail.

2. **Look at the bookings you have.** A booking a contract in force carries goes on in every later
   contract, whatever covers it now — beside another booking, cancelled, moved to a newer version
   or composed again by `<app> contracts refresh --full` — and can be cancelled like any other,
   until a plan change made now ends it because the new plan includes it. A
   covered booking no contract carries — booked in a trial with no contract in force, written by
   your application, or from before this release — makes the next contract that would add it
   refuse with `BUNDLE_ALREADY_COVERED`: the first one when the trial converts, or a plan change's.
   Cancelling the add-on clears the way. A line whose cancellation is declared is never refused:
   it goes into the contract and is billed until the cancellation lands. Where a contract is in
   force beside such a booking, the contract the platform writes after a booking, a cancellation
   or a reinstatement is refused too; that change stands without it, the platform only logs an
   error beginning `Contract freeze after`, and the charge journal, which would write the missing
   contract itself, fails the same way on every run and charges nothing for that booking. Find
   such bookings with `resolveBundleCoverage` before you upgrade, and cancel them.

3. **A `SubscriptionUsagePort` of your own** returns `planVersion.features`: the `features` of the
   plan version the subscription is bound to, as a string array. The persistence contract fails a
   port that returns the version on sale, or none.

4. **Where your code builds a `PlanBeside` or a `PlanAhead`, or calls one of the methods in the
   table**, hand it the features of the plan version it stands for: the version bound, for the plan
   a subscription is on (`sub.planVersion.features`). A test that builds
   `SubscriptionBundlePreviewService` by hand drops its third argument; one that builds
   `PlansAheadService` by hand passes the plan repository and the plan catalogue last, or the
   version a scheduled change binds cannot be read and the call fails with an error naming what is
   missing. Nest injects both. An add-on retirement asks only whether the replacement runs beside a
   plan, never what the plan holds, so it reads no plan version: `bundleRetirementReach` takes and
   returns plans as `PlanInRhythm` `{ planKey, billingCycle }`. A `PlansAhead` of your own, bound to
   `PLANS_AHEAD_TOKEN`, implements `inRhythmOf` too: the offer of a newer add-on version, the early
   switch and the retirement reminder ask it, and it must not fail where a plan version cannot be
   read.

5. **Where you mount `TenantBundleStore` yourself**, pass `standings`: the `standing` of each entry
   `useTenantBilling().loadBundlePrices(ids)` returns, by bundle version. `TenantPlanSection` does
   this for you. Where your backend does not serve `POST billing/subscription-bundles/prices`, the
   store shows every add-on as bookable and the preview blocks a covered one. An `i18n` override
   of `bundleIncompatible` is no longer read; a catalogue of your own for another language adds the
   three new keys.

- **Not refused**: a plan change, a plan version's retirement or an early switch onto a plan that
  includes an add-on running, a booking that includes one running, and a newer version of a running
  add-on that includes another one running. A plan change made now, taking a newer plan version,
  the early switch and a booking end that add-on and credit its rest
  ([A plan change made now ends the add-ons its plan includes](#a-plan-change-made-now-ends-the-add-ons-its-plan-includes),
  [Taking a newer version, switching early or booking ends the add-ons it includes](#taking-a-newer-version-switching-early-or-booking-ends-the-add-ons-it-includes)),
  and a change scheduled for later and a retirement's move end it on their day
  ([A change on a date or a concluded offer ends the add-ons it includes](#a-change-on-a-date-or-a-concluded-offer-ends-the-add-ons-it-includes));
  beside a newer version of a running add-on it runs on, and is charged. A newer version of an add-on
  that the plan and the add-ons running already include is not offered at all
  ([An add-on version the plan and the add-ons already include is not offered](#an-add-on-version-the-plan-and-the-add-ons-already-include-is-not-offered)).
- **What the store still reads itself**: whether an add-on's own requirements (`requiresFeatures`)
  are met is read against what the tenant is granted now, not against the plan booked. An add-on
  that a plan the subscription moves to includes reads as bookable there; its preview refuses it.
- **Requirement identifiers** you wrote down: `SC-BUN-068` supersedes `SC-BUN-020`, which sold a
  covered add-on with a warning. `SC-PLAN-030` supersedes `SC-PLAN-027`, which named the add-on
  preview among those reading the version on sale.
- **No codemod step**: which add-ons your own paths book, and which version of a plan they measure
  against, are your application's decisions, and no part of the change is a rename. The compiler
  names every record, call and prop that lacks the features.

### A scheduled change takes effect when it was scheduled for, and notice counts in days

A change scheduled for a later moment — to another plan, another rhythm or a newer version, usually
at the end of a term — took effect when your job called
`PendingPlanMaterializationService.materializeDuePlanChanges`: the window it opened and the contract
it ended in began with that call. A change scheduled for ten to midnight on 31 January in Berlin and
made by a run at two the next morning was billed on the 1st, the hours between the old window's end
and the run belonged to no period, and a date the tenant had been shown in advance — when a
retirement takes effect, when an add-on's period ends, when a late cancellation lands — could fall
on another day. The change now takes effect at the moment it was scheduled for, however late the run
comes: the window begins there, in the installation's zone (`SC-CHG-040`). That change is billed on
the 31st, and its next period begins at ten to midnight on 28 February. Your job may run when it
likes, nightly, hourly or after an outage: what it writes depends on the moment agreed, not on your
schedule. The contract begins at that moment too, except where another contract began since — an
add-on booked, or a contract your application wrote, while the change was due and not yet made. It
then begins as the run makes the change, because a contract cannot begin before one already in
force, and says from when its price holds: what the change costs, and the dates shown in advance,
stay as they were ([A due change holds its date](#a-due-change-holds-its-date)).

A notice period was counted in hours, its deadline N × 24 hours before the term end, while a page
names that deadline as a day. The day did not hold: for a term ending at 14:00 on 1 November with
thirty days of notice, the page named 2 October, and from 15:00 that day — thirty times 24 hours
before 14:00 in winter time — a cancellation was late; for a term ending at midnight before 1
November, the clocks went back in between, so the deadline fell at one in the morning of 2 October,
the page named 2 October, and a cancellation at ten that morning landed a month later. A notice
period is now counted in calendar days in the installation's zone, and the last day to cancel counts
in full (`SC-CANC-035`): it is the term's last day — the day before the term end where the term ends
at midnight there, the day of the term end otherwise — less the days of notice, and a cancellation
declared on it is in time at any hour. The term ending at 14:00 can be cancelled through 2 October,
the one ending at midnight through 1 October. Declared later, a cancellation lands at the first
later period end whose own last day to cancel it still meets (`SC-CANC-010`). The day a page names
as the deadline is the day the decision applies. The reminder 14 days before a retirement takes
effect (`SC-SUB-034`, `SC-BUN-056`) counts in the same days: it is due from the start of the day 14
days before the day of the date, in the installation's zone.

| before                                                                                      | after                                                                                                   |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `DuePendingPlanChange`                                                                      | `+ pendingEffectiveAt: Date`, required: the moment the change was scheduled for                         |
| the window a due change opens, and its contract, begin at the run                           | at `pendingEffectiveAt`, in the installation's zone; the contract later where another began since       |
| `CancellationInput`                                                                         | `+ timeZone`, required: the installation's zone, which the days of notice are counted in                |
| `noticeDeadline`: the last moment in time, `termEndsAt` less N × 24 hours, in time up to it | the first moment too late: the start of the day after the last day to cancel, in time before it         |
| —                                                                                           | `lastDayToCancelFor(termEndsAt, noticeDays, timeZone)` and `noticeClosesAt(…)` from `@saasicat/core`    |
| `retirementReminderDueAt(notice)`, `retirementReminderIsDue(notice, now)`                   | `retirementReminderDueAt(notice, timeZone)`, `retirementReminderIsDue(notice, now, timeZone)`           |
| `RetirementReminderService`, `BundleRetirementReminderService`                              | the settings (`PLAN_CATALOG_SETTINGS_TOKEN`) as an optional last constructor argument, UTC without them |

`noticeDeadline` is the field of `CancellationDecision`, of `cancellation` in `GET billing/usage`,
of the answer to `POST billing/cancel` and of a `CANCELLATION_TERMS_CHANGED` refusal.

1. **Return `pendingEffectiveAt` from your `PendingPlanQueryPort`.** Every installation that makes
   scheduled changes implements the port, so yours stops compiling until it does. Select the
   column beside the ones you select already, and narrow it where you narrow `pendingPlan`: the
   column is nullable, and the query's `pendingEffectiveAt <= now` never returns an empty one. The
   filter matters more than it did: a change handed over before its moment used to be made at the
   run; it is now refused and left as it was, with a line in the log, so that a wrong comparison
   cannot switch a plan ahead of the moment the subscriber agreed to.

    ```ts
    select: {
        tenantId: true,
        pendingPlan: true,
        pendingBillingCycle: true,
        pendingChangeVersionId: true,
        pendingEffectiveAt: true,
        canceledAt: true,
        canceledEffectiveAt: true,
    },
    ```

    Hand it on as a `Date`. A change that arrives without one — from JavaScript, or past a cast —
    is not made: the run logs that the query did not say when it was scheduled for, writes
    nothing, and the change stays due.

2. **Where you call `decideCancellation` yourself**, pass `timeZone`: the installation's zone,
   `installationZoneOf(settings)` from `@saasicat/core`, not the zone a row records, because the
   days of notice are the days a tenant is shown (`SC-UI-028`). Without it, a notice period throws a
   `RangeError`. `decideCancellationFor` takes the zone already.

3. **Where you read `noticeDeadline`**, a cancellation is in time while `now < noticeDeadline`,
   no longer `<=`. Name the last day to cancel by `noticeDeadlineDays.until` in an answer, or by
   `daysAround(noticeDeadline, timeZone).until` beside `decideCancellation`, never by the day
   `noticeDeadline` falls on, which is now the first day too late. Code of your own that has only
   the term end asks `lastDayToCancelFor(termEndsAt, noticeDays, timeZone)`.

4. **Where you call `retirementReminderDueAt` or `retirementReminderIsDue`**, or build either
   reminder service by hand, pass the installation's zone or the settings. Nest injects the
   settings into the services; a service built without them counts in UTC.

- **Running subscriptions are not migrated**: every cancellation declared from this release on is
  judged by the days. Mostly a tenant gains time: a cancellation on the day the page names is in
  time, at any hour, where it was late from the hour of the term end before, and across the change
  to summer time. It is stricter in one hour only: for a term ending at midnight with the change to
  winter time between deadline and term end, the first hour of the day after the last day to cancel
  was in time before — midnight to one on 2 October in the example — and is late now, as is the
  stroke of midnight after the last day to cancel for any term ending at midnight. In that autumn
  case the page now names the day before the one it named.
- **A reminder of a retirement** goes on the same day as before, from its start rather than at the
  time of day of the date. Across the change to summer time, a date in the first hour of its day no
  longer has its reminder in the last hour of the day before.
- **A run that comes late is caught up.** A run that comes more than a period after the moment
  leaves the subscription in the period that runs by then, counted from the moment agreed. A
  cancellation that lands between the moment and the run no longer declines the change: the days
  from the moment to the end are charged at the new plan's price (`SC-CANC-043`).
- **No migration**: no column, no constraint and no setting changes.
- **Requirement identifiers** you wrote down: `SC-CHG-028` and `SC-CANC-035` are new. `SC-CHG-040`
  has superseded the first since ([A due change holds its date](#a-due-change-holds-its-date)).
  `SC-CANC-009`, `SC-CANC-010`, `SC-UI-028`, `SC-SUB-034` and `SC-BUN-056` stand, their days now
  calendar days in the installation's zone.
- **No codemod step**: a query of your own selects what it selects, and where your own code reads a
  deadline is a decision about each place, not a rename. The compiler names the query and every
  `CancellationInput` that lacks the field.

### A payment method needs its reversal period

New, and required wherever `payments` names an account: how long a payment can still be returned
or charged back is the installation's agreement with its bank and its gateway, and SaaSiCat reads
it from `config/saas.yaml` instead of guessing it (`SC-CFG-039`). The period decides how long a
subscriber without a tenant keeps its contact data
([What the subscriber keeps afterwards](wire-the-backend.md#what-the-subscriber-keeps-afterwards)).

1. **Name `payments.reversalDays`** for every payment method an account offers and every one an
   open collection still uses, in whole calendar days:

    ```yaml
    payments:
        reversalDays: { card: 120, sepa_debit: 397 }
    ```

    There is no default. A start without the period of a method in use is refused with a sentence
    naming the key. 397 days is how long a direct debit without a valid mandate can be returned; a
    card's period is your acquirer's.

2. **Adopt the changed `prisma-fragments/24-subscriber-payments.prisma`** — `reversibleUntil` on
   `SubscriberPayment` — and run the migration once, before `db push`:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-payment-knows-how-long-it-can-be-reversed.postgres.sql
    ```

    It adds the column, gives every payment recorded before it 399 days from the start of its day
    in UTC, and only then makes the column required. The file reads neither your configuration nor
    your zone, so it writes the longest period there is plus the two days no zone can exceed: an
    earlier payment keeps its subscriber's data somewhat longer than your setting would, never
    shorter. A second run changes nothing.

What it means for code of your own:

- **A `SubscriberPaymentRepository` of your own** takes `reversibleUntil` in `recordPayment` and
  adds `listBySubscriber`, `listRefundsByPayments`, `typesInUse` and `listSettlements`; a
  `SubscriberLedgerRepository` adds `listBySubscriber`. The compiler names each.
- **A payment keeps the period of the day it was recorded on.** Changing `reversalDays` later moves
  no earlier payment's end.
- **Requirement identifiers** you wrote down: `SC-CFG-039` is new.
- **No codemod step**: the days are your agreement with your bank, and no part of it is a rename.

### A subscriber is reduced once no claim is left

New, and required wherever `tenantBilling.subscriptionEnds` is on: a subscriber with no tenant left
and no claim open loses its invoice email, its address but the country, its payment methods and
the recipients of the notices it was sent, and its customer at the gateway is deleted first
(`SC-PRIV-028`, which supersedes `SC-PRIV-013`). What happens, what stops it and what the operator
sees: [What the subscriber keeps afterwards](wire-the-backend.md#what-the-subscriber-keeps-afterwards).

1. **Add `SubscriberShrink` from `prisma-fragments/34-subscriber-shrink.prisma`** to your schema,
   with `shrinks` on `Subscriber` from `13-subscriber.prisma`, and run the migration once, before
   `db push` where you use one — then the join's migration again:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-subscriber-keeps-only-what-its-documents-need.postgres.sql
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-subscriber-is-joined.postgres.sql
    ```

    The first creates `subscriber_shrinks` with its index that allows one open reduction for each
    subscriber. The second gives the new table the trigger that guards every table naming a
    subscriber against a join; until it has run again, a join is refused, naming the table. Both
    shipped adapters provide `persistence.core.subscriberShrinks`; a start with no place to record
    a reduction is refused by `subscription-ends.requires-subscriber-shrinks`.

2. **Mark the installation**, if you have not for the deletions: nothing is forgotten in a database
   that is not marked as this installation's
   ([Mark the installation before the first deletion](wire-the-backend.md#mark-the-installation-before-the-first-deletion)).
   Until then the subscriber's record says for each subscriber that it is held, and why.

What it means for code of your own:

- **A `PaymentGateway` of your own** implements `forgetCustomer({ customerRef, paymentMethodRefs })`:
  every payment method detached, then the customer deleted, and a customer or a method that is gone
  already counted as done. It throws where the gateway does not confirm; the platform keeps the
  failure by its code and asks again at the next run. `@saasicat/payment-stripe` reads whose a
  payment method is before it detaches it, so a method that moved to another customer is left
  alone.
- **A scheduler of your own**, where you do not run `SubscriptionEndCron`, calls
  `SubscriberShrinkService.shrinkDue(new Date())` after `TenantDeletionService.deleteDue`.
- **`TenantBillingModule` wired by hand** takes `subscriptionEnds.deletion.shrinks`, a
  `SubscriberShrinkRepository`, and a `TenantDeletionAdminModule` mounted by hand needs
  `SubscriberShrinkReadingService` in scope, which `TenantBillingModule` exports.
- **A join of two subscribers** empties the contact data of the subscriber joined into the other,
  and is refused with `SUBSCRIBER_JOIN_REDUCTION_UNDER_WAY` while that subscriber is being reduced.
  A subscriber joined before this release keeps the contact data it had.
- **The audit log** gains `SUBSCRIBER_SHRUNK` and `SUBSCRIBER_SHRINK_ABANDONED`, written by the run
  with what was forgotten, in numbers and with no person.
- **The administration** gains `GET admin/subscribers/:id/shrink` and the section "Personal data
  after the deletion" in `SubscriberRecordPage`, both under `deletions.read`. A record page of your
  own reads the route through `useSubscriberShrink` and words it with `subscriberShrinkWording`,
  both from `@saasicat/ui-vue`.
- **Requirement identifiers** you wrote down: `SC-PRIV-013` is superseded by `SC-PRIV-028`.
- **No codemod step**: your gateway, your scheduler and your schema are your application's, and
  none of them is a rename.

### A plan change made now ends the add-ons its plan includes

A tenant on Standard who paid for the DMS add-on and moved to Business, which includes DMS, went on
paying for DMS beside it until they cancelled it, and then to the end of its period. A plan change
made now — `POST billing/plan`, or the plan chosen at onboarding — now ends every add-on running
beside the plan, cancelled for later or not and whatever its minimum term, that the new plan holds
whole together with the add-ons that stay, and sets off what is left of the period paid for it
against what the change costs, on the invoice of the change (`SC-CHG-054`). Standard at 49 to
Business at 99 on day 15 of 30, with DMS at 15 a month, costs 25.00 less 7.50 for DMS; where the
rest is more than the change costs, the difference becomes a credit the operator pays out
(`SC-PRIC-083`). An add-on that brings a quota runs on. A change that keeps the plan or is refused
ends nothing, and one scheduled for later ends it on its day
([A change on a date or a concluded offer ends the add-ons it includes](#a-change-on-a-date-or-a-concluded-offer-ends-the-add-ons-it-includes)).
What the tenant, the operator and the account see, and the limits:
[An add-on a change or a booking comes to include](wire-the-backend.md#an-add-on-a-change-or-a-booking-comes-to-include).

An activation at onboarding binds the version of the plan on sale, and ends what that version
includes also where the tenant is on the plan already: Standard at 49 with DMS at 15, activated
again on 20 December while a version at 52 that includes DMS is on sale, costs 52 a month from then
on, not 67, and 5.81 is credited for DMS. It ends nothing only where the tenant is on the version on
sale already, no change to another version is scheduled, and nothing is left over that a store could
not end before. The answer of the route does not name what ended, so a page of your own that offers
an activation to a tenant with add-ons running says it before they confirm. A write port of your own
that binds plan versions has to bind, in `applyOnboardingSelection` and in `changePlanImmediate`
without `quotedPlanVersionId`, the version on sale at the start of the period: an activation it
binds to another one is refused with `409 SUBSCRIPTION_CHANGED`. A write port that binds none has to
say so with `bindsPlanVersion: false`: one that leaves it out is taken to bind, and where the row of
a tenant names another version than the one on sale, every activation of theirs is refused, however
often they try. `PlanChangePreviewService.versionOnSaleOf` is gone; `target.planVersionId` of the
preview with `appliedAt` names that version.

| before                                                                                     | after                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| an add-on the new plan includes runs on beside it, and is charged                          | ends at the moment of the change, its unused rest credited on the invoice of the change                                                                                                    |
| `PlanChangePreviewDto`                                                                     | `+ addOnsEnding`, `addOnsOverlapping`, `creditCurrency`, `dueNet`, `creditToAccountNet`, always present                                                                                    |
| `warnings[]` of the plan change preview                                                    | `+ ADD_ON_ENDS_WITH_CHANGE`, `ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT`, `ADD_ON_OVERLAPS_UNTIL` (`dayParams: ['lastDay']`), `ADD_ON_FEATURES_IN_PLAN`                                    |
| `POST billing/plan`: `409 SUBSCRIPTION_CHANGED` where the subscription moved               | also where an add-on that would end was cancelled or ended between the preview and the change; nothing is changed                                                                          |
| a contract written for a plan change                                                       | `+` a generated line for each add-on it ended, priced at 0: `kind: 'discount'`, `sourceKey` `covered-add-on:<booking>:<moment>`, `metadata.source: 'covered-add-on'`                       |
| `SubscriptionNoticeKind`                                                                   | `+ 'add-on-ended-by-change'`, recorded and never sent                                                                                                                                      |
| `SubscriberChargeService.creditOfEndingAtOnce(tenantId, subscriptionBundleId \| null, at)` | `creditOfEnding(tenantId, subscriptionBundleIds, at)`: an array of booking ids, `null` for the subscription; the sum of their credits                                                      |
| `ContractFreezePort.assertContractFor(tenantId, target, intended)`, `composeFor(…)`        | an optional fourth argument `EndsAddOnsContractTerms` `{ endsAddOns }`: the bookings the change ends, whose lines the contract leaves out                                                  |
| `PlanChangePreviewService.assertChangeAllowed(…)`                                          | gone: `preview(tenantId, plan, cycle, now, options)` and its `blockers`                                                                                                                    |
| `coveredBy` of `BUNDLE_ALREADY_COVERED` and of `BundleStanding`                            | the plan's name in the catalogue (`Business`), its key (`BUSINESS`) only where the catalogue names none                                                                                    |
| `new PlanChangePreviewService(…)`, `new TenantBillingController(…)`                        | an optional last argument: `SubscriberChargeService`, `CoveredAddOnEndService`                                                                                                             |
| `new SubscriptionBundlesService(…)`, `new SubscriptionBundlePreviewService(…)`             | an optional last argument: the plan catalogue source (`PLAN_CATALOG_SOURCE_TOKEN`); without it a refusal names the plan by its key                                                         |
| `SubscriptionContractFreezeService`                                                        | two optional injections, the notice store and the booking store; without them a contract names no add-on a change ended, and nothing is credited for it                                    |
| `PlanChangePreviewShape` (`@saasicat/ui-vue`)                                              | `+` the five fields, optional, as `AddOnsOfAChangeShape`; `+ AddOnEndingShape`, `AddOnOverlappingShape`                                                                                    |
| `TenantPlanSectionI18n`, `PlanChangeWizardI18n` (`@saasicat/ui-vue-tenant`)                | `+ addOnEnds`, `addOnEndsNothingToCredit`, `addOnOverlaps`, `addOnDueAfterCredit`, `addOnCreditedToAccount`, `wizardSubscriptionChanged` (`subscriptionChanged` in `PlanChangeWizardI18n`) |

`addOnsAChangeEnds`, `addOnsAChangeKeepsForTheirQuota` and `addOnsABookingEnds` with the types they
return are new in `@saasicat/core`; `CoveredAddOnEndService` is new in `@saasicat/nest/billing`,
registered by `TenantBillingModule`. `PlanChangeWizard` shows the add-ons that end and the sum, in
the preview and in the confirmation; on `409 SUBSCRIPTION_CHANGED` it says nothing was changed and
asks for the preview again.

1. **Where a page of your own shows the plan change preview**, show `dueNet` as what is due today
   rather than `proration.prorataDeltaNet`, name each add-on in `addOnsEnding` with its `creditNet`
   in `creditCurrency`, and say where `creditToAccountNet` goes to the account. A page that renders
   every hint shows the four new ones with no change; a catalogue of your own that copies
   `ERROR_MESSAGES_EN` or `ERROR_MESSAGES_DE` adds their sentences. `creditNet` in the hint's
   `params` is a plain decimal, so a page that writes money takes it from `addOnsEnding` instead.
2. **Where a client of yours calls `POST billing/plan`**, treat `409 SUBSCRIPTION_CHANGED` as a
   change made meanwhile: ask for the preview again and let the tenant confirm what it says now.
3. **Where you implement `SubscriptionBundleRepository` yourself**, `cancel` is enough to end an
   add-on that is not cancelled. For one another request cancelled or removed first it throws
   `subscriptionBundleAlreadyCancelled` or `subscriptionBundleGone` from `@saasicat/core`, as both
   shipped adapters do: the change then answers `409 SUBSCRIPTION_CHANGED`, while any other error
   rolls the change back and refuses it with `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`. To end one
   cancelled for later, implement the optional `endNow`; without it that add-on runs to its day,
   paid for twice until then, and the preview says so with `ADD_ON_OVERLAPS_UNTIL`. Both
   write on the transaction they are given: an end is written with the contract of its change or not
   at all.
4. **Where you implement `ContractFreezePort` yourself** — a stand-in in your tests included —
   accept the fourth argument of `assertContractFor` and `composeFor`, and leave the lines of the
   bookings in `endsAddOns` out of the contract it composes. Where you construct
   `SubscriptionContractFreezeService` by hand, pass the notice store and the booking store, or the
   contract of a change names no add-on it ended and the journal credits nothing for it.
5. **Where your application changes a plan or activates a subscription itself**, ask
   `addOnsAChangeEnds({ target, keepsVersion, running })` which running add-ons the plan it binds
   holds whole, end them at the moment of the change, and write the contract after they have ended.
   Otherwise they run on beside the plan, and are charged. Fill `cancelled` of each entry of
   `running` from the booking's `canceledAt !== null`: a booking cancelled for later holds nothing
   for another add-on, and one left unsaid counts as running on.
6. **Where your code calls `creditOfEndingAtOnce`**, call `creditOfEnding` with an array: the one
   booking id, or `null` for the subscription. **Where it calls `assertChangeAllowed`**, call
   `preview` and read its `blockers`. **Where it compares `coveredBy` with a plan key**, compare the
   subscription's plan instead: `coveredBy` is text for the tenant.
7. **Where you construct `PlanChangePreviewService`, `TenantBillingController`,
   `SubscriptionBundlesService` or `SubscriptionBundlePreviewService` by hand**, pass the new last
   argument or leave it out: without the account the preview credits 0; without the catalogue a
   refusal names the plan by its key.
8. **Where you write `TenantPlanSectionI18n` or `PlanChangeWizardI18n` whole**, add the six new
   keys; the compiler names them. `defaultTenantPlanSectionI18n` carries them in German and English.

- **What it does not reach**: taking a newer version of the plan, the early switch to a
  retirement's replacement and booking an add-on that includes one running end it as well, with the
  steps in the next section. A change scheduled for later, a retirement's move on its date and a
  concluded checkout offer end it too, with the steps in
  [A change on a date or a concluded offer ends the add-ons it includes](#a-change-on-a-date-or-a-concluded-offer-ends-the-add-ons-it-includes).
- **The other hints that name a plan** — `BUNDLE_CANNOT_RUN_ON_UPCOMING_PLAN`,
  `BUNDLE_INCOMPATIBLE_WITH_PLAN`,
  `BUNDLE_NOT_PRICED_FOR_THIS_PLAN` and the booking preview's `REDUNDANT_FEATURES` — still name it
  by its key.
- **Onboarding** names an add-on that should have ended but whose cancellation moved meanwhile in
  `warnings`; that add-on runs on. Each warning is a code with its values
  ([Onboarding answers its warnings as codes](#onboarding-answers-its-warnings-as-codes)).
- **Requirement identifiers** you wrote down: `SC-PRIC-076`, `SC-BUN-063`, `SC-BUN-065` and
  `SC-BUN-068` are superseded; each counted the end at once of a withdrawal as the only end that
  credits a rest, or kept a running add-on in its contract whatever came to hold it. Their
  successors in this release are `SC-PRIC-109`, `SC-BUN-073`, `SC-BUN-074` and `SC-BUN-075`, by
  way of `SC-PRIC-108` and `SC-BUN-069` to `SC-BUN-071`, which the next section supersedes in turn.
  `SC-CHG-029` is new.
- **No codemod step**: which add-ons your own paths end, how your store ends a booking and what
  your page shows are behaviour, not names. The compiler names a `creditOfEndingAtOnce` or
  `assertChangeAllowed` call and a catalogue missing a key; it does not name a `ContractFreezePort`
  of your own that ignores `endsAddOns`, since the argument is optional.

### Taking a newer version, switching early or booking ends the add-ons it includes

A tenant who paid for the DMS add-on and took a newer version of their plan that includes DMS, or
switched early to a retired version's replacement that includes it, or booked a Premium add-on that
includes it, went on paying for DMS beside it. Each of these now ends every add-on running beside it
that the result holds whole, and sets off what is left of the period paid for it on the invoice of
the step, as a plan change made now does: taking a newer version at once and the early switch
(`SC-CHG-049`), a booking, the undoing of an add-on's cancellation and an add-on chosen at
onboarding (`SC-BUN-072`). Version 1 at 49 to version 2 at 55 with DMS, taken on day 15 of 30 with
7.50 left of DMS, costs 3.00 and leaves 4.50 for the account; Premium at 25 booked on that day costs
12.50 less 7.50. A booking ends only an add-on nothing held whole without it, and an offer that
takes something away still waits for the end of the term. What the tenant, the operator and the
account see, and the limits:
[An add-on a change or a booking comes to include](wire-the-backend.md#an-add-on-a-change-or-a-booking-comes-to-include).

| before                                                                                                                                                         | after                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| an add-on the version taken or the add-on booked includes runs on beside it, and is charged                                                                    | ends at the moment of the step, its unused rest credited on the invoice of the step (the notice's `by.kind` is `version-switch`, `retirement-switch`, `booking` or `reactivation`)                                                                 |
| a booking began a few milliseconds before or after its contract; at onboarding, when the service ran                                                           | begins at the moment its contract takes effect; at onboarding, at the moment of the activation                                                                                                                                                     |
| `VersionOfferWithDays` (`@saasicat/core`), the answer of `GET billing/version-offer`                                                                           | `+ addOnsEnding`, `addOnsOverlapping`, `addOnsKeptForTheirQuota`, `creditCurrency`, `dueNet`, `creditToAccountNet`, required                                                                                                                       |
| `retirementSwitch` of `GET billing/usage`                                                                                                                      | the same six fields, as `PlanRetirementSwitchTerms`                                                                                                                                                                                                |
| the answer of `POST billing/subscription-bundles/preview`                                                                                                      | the same six fields, `addOnsKeptForTheirQuota` always empty; `warnings[]` `+ ADD_ON_ENDS_WITH_BOOKING`, `ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT`, `ADD_ON_OVERLAPS_UNTIL`; `REDUNDANT_FEATURES` leaves out the features of an add-on that ends |
| a row of `GET billing/subscription-bundles`                                                                                                                    | `+ reactivation`: the six fields for undoing its cancellation, or `null`                                                                                                                                                                           |
| `POST billing/version-offer/accept`, `POST billing/retirement/switch`, `POST billing/subscription-bundles`, `POST billing/subscription-bundles/:id/reactivate` | an optional `addOnsEnding: string[]` in the body; where the step ends others by now, nothing is written and it answers `409 VERSION_OFFER_CHANGED` (with `offer`), `409 RETIREMENT_SWITCH_CHANGED` or `409 SUBSCRIPTION_CHANGED`                   |
| the same four routes                                                                                                                                           | also `409 SUBSCRIPTION_CHANGED` where an add-on that would end moved meanwhile, and the store's error where it fails while the add-ons end; nothing is changed                                                                                     |
| `409 RETIREMENT_SWITCH_CHANGED` carries `retirement`                                                                                                           | `+ terms`: the switch as it stands, `null` where the replacement is no longer the one shown                                                                                                                                                        |
| `new VersionOfferService(…)`                                                                                                                                   | two last arguments, `AddOnsBesideAChangeService`, which Nest now requires, and the contract store; `+ termsFor(tenantId, subscription, now)`                                                                                                       |
| `new VersionSwitchService(…)`, `take(…)`                                                                                                                       | an optional last argument, `CoveredAddOnEndService`; `take` an optional fifth argument, the ids the page showed ending                                                                                                                             |
| `new RetirementSwitchService(…)`, `switchNow(…)`                                                                                                               | two last arguments, `AddOnsBesideAChangeService` and `CoveredAddOnEndService`; `switchNow` an optional fourth argument, the ids shown; `+ termsFor(tenantId, subscription, now)`                                                                   |
| `new SubscriptionBundlePreviewService(…)`                                                                                                                      | an optional last argument, `AddOnsBesideAChangeService`, after the plan catalogue source; `SubscriptionBundlePreviewContext` `+ tenantId?`                                                                                                         |
| the class `buildTenantSubscriptionBundlesController()` returns                                                                                                 | an argument after `settings`, `AddOnsBesideAChangeService`, which Nest now requires                                                                                                                                                                |
| `UseTenantBillingResult` (`@saasicat/ui-vue`)                                                                                                                  | `acceptVersionOffer` and `switchToReplacement` an optional second argument `addOnsEnding`; `addBundle` takes `BundleBookingConfirmation` (`addOnsEnding?` beside the booking options); `reactivateBundle(id, addOnsEnding?)`                       |
| `AddOnsOfAChangeShape`, `BundleAddPreviewShape`, `SubscriptionBundleShape`, `UsageSnapshotShape.retirementSwitch` (`@saasicat/ui-vue`)                         | lists `readonly`, `+ addOnsKeptForTheirQuota?` and `AddOnKeptForItsQuotaShape`; the booking preview extends `AddOnsOfAChangeShape`; a booking row `+ reactivation?`; `retirementSwitch` is `RetirementSwitchTerms & AddOnsOfAChangeShape`          |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                                                                                            | `+ addOnEndsOnConfirming`, `addOnEndsOnConfirmingNothingToCredit`, `subscriptionChangedBeforeConfirming`                                                                                                                                           |

`AddOnEndingView`, `AddOnOverlappingView`, `AddOnKeptForItsQuotaView`, `AddOnsOfAChangeView`,
`VersionOfferTerms` and `PlanRetirementSwitchTerms` are new in `@saasicat/core`;
`AddOnsBesideAChangeService` is new in `@saasicat/nest/billing`, provided and exported by
`TenantBillingModule`. `TenantPlanSection` shows the add-ons that end on the offer card, in the
confirmation of the early switch, in the booking dialog and in the question before undoing a
cancellation, sends the ids it showed, and on a refusal shows the step as it now stands and asks
again.

1. **Where a page of your own shows a version offer, the early switch, a booking preview or the
   question before undoing a cancellation**, name each add-on in `addOnsEnding` with its
   `creditNet`, the last day of each in `addOnsOverlapping`, and say `dueNet` as what is due today
   and `creditToAccountNet` as what goes to the account. A catalogue of your own that copies
   `ERROR_MESSAGES_EN` or `ERROR_MESSAGES_DE` adds the sentences of the two new hints.
2. **Where a client of yours takes an offer, switches early, books or undoes a cancellation**, send
   the ids of `addOnsEnding` it showed, and treat the 409 answers above as a step that moved: read
   the offer, the usage, the preview or the list again and let the tenant confirm what it says now.
   Without the field the step is taken as the server reads it then.
3. **Where your code builds a `VersionOfferWithDays`, a `PlanRetirementSwitchTerms` or an
   `AddOnsOfAChangeView`** — a fixture or a stand-in included —, set the six fields: `[]`, `[]`,
   `[]`, `null`, `0`, `0` where nothing ends.
4. **Where you construct `VersionOfferService`, `VersionSwitchService`, `RetirementSwitchService`,
   `SubscriptionBundlePreviewService` or the add-on controller by hand**,
   pass `AddOnsBesideAChangeService` and, where the table names it, `CoveredAddOnEndService`.
   Without them nothing ends on that path and the offer names no add-on. Nest injects them;
   `SaaSiCatModule.forRoot` puts them in scope, and a `SubscriptionBundleModule` you compose with
   `TenantBillingModule` in scope has them as it has `PLANS_AHEAD_TOKEN`.
5. **Where you implement `SubscriptionBundleRepository` yourself**, accept a `cancel` whose
   cancellation takes effect the moment it is made — the platform ends an add-on at once that way —
   and leave such a booking out of `listActiveBySubscription`. Both shipped adapters do.
6. **Where your application books an add-on itself**, ask `addOnsABookingEnds` from
   `@saasicat/core` which running add-ons the plan and the add-on it books hold whole, and end them
   at the moment the booking starts, before the contract is written. Otherwise they run on, and are
   charged.
7. **Where you write `TenantPlanSectionI18n` whole**, add the three new keys; the compiler names
   them. `defaultTenantPlanSectionI18n` carries them in German and English. **Where you implement
   `UseTenantBillingResult` yourself**, accept the new optional arguments.

- **What it does not reach yet**: taking or moving onto a newer version of a running add-on ends no
  other add-on it comes to include. A change scheduled for later, a retirement's move on its date
  and a concluded checkout offer end it with the steps in the next section.
- **Requirement identifiers** you wrote down: `SC-PRIC-109` supersedes `SC-PRIC-108`, `SC-BUN-073`
  supersedes `SC-BUN-069`, `SC-BUN-074` supersedes `SC-BUN-070` and `SC-BUN-075` supersedes
  `SC-BUN-071`; each named a plan change made now as the only step that ends an add-on it comes to
  include. `SC-CHG-030` and `SC-BUN-072` are new.
- **No codemod step**: the new fields, arguments and keys are additions, and which add-ons your own
  paths end and what your pages show are behaviour, not names. The compiler names a fixture missing
  a field and a catalogue missing a key; it does not name a constructor call without the new
  arguments, since they are optional.

### A change on a date or a concluded offer ends the add-ons it includes

A tenant who paid for DMS and scheduled a change to a plan that includes it, or whose version was
retired onto a replacement that includes it, went on paying for DMS beside the new plan. A tenant
who booked an add-on in a trial and then concluded a checkout offer kept it running, but the
offer's contract did not name it, so nothing charged it. Now:

- **A change scheduled for later** — a plan change to the end of the term, or a newer version that
  takes something away — cancels nothing when it is scheduled. The run that makes it ends every
  add-on the target holds whole together with the add-ons that stay, with the moment the change
  takes effect, however late it runs, and a period of it already charged from then is credited on
  the invoice of the change (`SC-CHG-031`). Until then the add-on runs, and is charged; where it
  cannot be ended, the change stays due with every add-on running.
- **A retirement's move** ends the same add-ons on its date, and credits a period already charged
  from the date on the invoice of the move: version 2 at 55 with DMS at 15 charged for February
  before the move ran comes to 40.00 (`SC-SUB-061`). The operator's preview warns of them, and the
  notice names them to the subscriber.
- **A concluded checkout offer** names in its contract every add-on running beside it that the
  offer does not name, priced beside its plan in the booking's own rhythm, and counts it in its
  totals; one the offer includes whole gets no line and ends once the conclusion is committed,
  with nothing credited (`SC-MKT-032`).

What the tenant, the operator and the account see, and the limits:
[An add-on a change or a booking comes to include](wire-the-backend.md#an-add-on-a-change-or-a-booking-comes-to-include).

| before                                                                                                  | after                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| an add-on a change scheduled for later will include runs on beside the new plan, and is charged         | ends when the change takes effect, on its day however late the run; a period charged from then is credited on the invoice of the change (`by.kind` `plan-change` or `version-switch`)                                                 |
| an add-on the replacement of a retired version includes runs on after the move                          | ends on the date; a period charged from then is credited on the invoice of the move (`by.kind: 'retirement-move'`)                                                                                                                    |
| an add-on booked before a checkout offer is concluded runs on, named in no contract, charged by nothing | named in the offer's contract after its lines, and charged from it; one the offer includes whole ends once the conclusion is committed, and nothing is credited                                                                       |
| `conclude` again, for a conclusion that stands: `addOnsIncluded.addOns` empty                           | `addOnsIncluded` names what it includes and has not ended yet, weighed again; without `tx` it ends them, with `tx` it names them only                                                                                                 |
| `CheckoutOfferService.conclude(…)`: `Promise<ConcludedCheckoutOffer>`                                   | `Promise<CheckoutOfferConclusion>`: `+ addOnsIncluded`, `addOnsEnded` (`null` where it concluded on your `tx`)                                                                                                                        |
| `ConcludeCheckoutOfferOptions`                                                                          | `+ addOnsEnding?`: the ids shown; where the conclusion would end others, `409 CHECKOUT_OFFER_CHANGED`, nothing written                                                                                                                |
| an add-on booked, ended or moved to another version while an offer is concluded                         | refused with `409 CHECKOUT_OFFER_CHANGED` before the contract is written, nothing written; concluded again, the contract names what runs then                                                                                         |
| concluding beside a running add-on that cannot run beside the offer's plan                              | refused with the booking's code — `BUNDLE_INCOMPATIBLE_WITH_PLAN`, `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`, `BUNDLE_CYCLE_EXCEEDS_PLAN` (422) —, the offer stays open                                                                       |
| `priceSnapshot` of a contract an offer is concluded into                                                | the offer's totals with the lines beside it, each counted as often as it falls due in one period of the offer's rhythm                                                                                                                |
| `SubscriptionContractService.prepareFromOffer(…)`, `createDataFromOffer(…)`                             | an optional fourth argument `beside`: the lines of the add-ons running beside the offer, named after its own                                                                                                                          |
| `new CheckoutOfferService(…)`                                                                           | an optional last argument, `AddOnsBesideAChangeService`; `+ endTheAddOnsIncluded(included)`, `addOnsBesideFor(offerId, tenantId, { effectiveFrom? })`                                                                                 |
| `PlanChangePreviewDto` of a change scheduled for later                                                  | `addOnsEnding` names the add-ons that end, `endsAt` the day and `creditNet` 0, with `addOnsOverlapping`; `warnings[]` `+ ADD_ON_ENDS_AT_SCHEDULED_CHANGE` (`dayParams: ['date']`), `ADD_ON_OVERLAPS_UNTIL`, `ADD_ON_FEATURES_IN_PLAN` |
| `VersionOfferWithDays` of an offer that takes something away                                            | the six fields name the add-ons that end on `takesEffectAt`, where they were empty                                                                                                                                                    |
| `POST billing/plan`                                                                                     | an optional `addOnsEnding: string[]` in the body, for a change made now or later; where it ends others by now, `409 SUBSCRIPTION_CHANGED`, nothing written                                                                            |
| `BUNDLE_COVERED_ON_UPCOMING_PLAN` `{ planKey, from }`                                                   | `{ bundleName, coveredBy, from }`, and also where the plan ahead holds the add-on only together with the add-ons that stay                                                                                                            |
| `RetirementPreview` (`@saasicat/core`)                                                                  | `+ warnings: RetirementWarning[]`, required: `RETIREMENT_REPLACEMENT_ENDS_ADD_ONS` `{ count, planKey, version }`                                                                                                                      |
| `RetirementReachedRow`, `VersionRetiredNotice` (`@saasicat/core`)                                       | `+ addOnsEnding: AddOnEndingAtRetirement[]`, `addOnsOverlapping: AddOnOverlappingView[]`, required                                                                                                                                    |
| `SCHEDULED_PLAN_CHANGE_FAILED`                                                                          | `reason` `+ 'add-ons-not-ended'`, with `error`                                                                                                                                                                                        |
| `PLAN_VERSION_RETIREMENT_MOVE_FAILED`, `PLAN_VERSION_RETIREMENT_MOVE`                                   | `reason` `+ 'add-ons-not-ended'` and `'failed'`, with `error`; the move `+ addOnsEnded`. A move that throws for one subscription no longer stops the run                                                                              |
| `new PendingPlanMaterializationService(…)`, `new RetirementMoveService(…)`                              | two last arguments, `AddOnsBesideAChangeService` and `CoveredAddOnEndService`, which Nest requires                                                                                                                                    |
| `new VersionRetirementService(…)`                                                                       | a last argument, `AddOnsBesideAChangeService`, which Nest requires                                                                                                                                                                    |
| `new AddOnsBesideAChangeService(…)`                                                                     | an optional last argument, the plan repository (`PLAN_REPOSITORY_TOKEN`)                                                                                                                                                              |
| `UseTenantBillingResult.changePlan(plan, billingCycle, planVersionId)` (`@saasicat/ui-vue`)             | an optional fourth argument `addOnsEnding`, sent only where given; the prop `changePlan` of `PlanChangeWizard` likewise                                                                                                               |
| `RetirePreviewView`, `RetireDialogTexts` of `VersionRetireDialog` (`@saasicat/ui-vue`)                  | `+ warnings?`; the catalogue `+ planDetail.retireDialog.warnings.RETIREMENT_REPLACEMENT_ENDS_ADD_ONS`                                                                                                                                 |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                                     | `+ addOnEndsWhenChangeTakesEffect`, `addOnEndsAtRetirement`                                                                                                                                                                           |
| `PlanChangeWizardI18n`, `AddOnCreditsI18n` (`@saasicat/ui-vue-tenant`)                                  | `+ addOnEndsWhenChangeTakesEffect`                                                                                                                                                                                                    |

`addOnsAnOfferEnds`, `AddOnsAtRetirement`, `AddOnEndingAtRetirement`, `RetirementWarning` and the
hints `ADD_ON_ENDS_AT_SCHEDULED_CHANGE` and `RETIREMENT_REPLACEMENT_ENDS_ADD_ONS` are new in
`@saasicat/core`; `CheckoutOfferConclusion`, `AddOnsAConclusionIncludes`, `AddOnAnOfferIncludes`
and `AddOnsBesideAnOfferView` in `@saasicat/nest/checkout-offer`; `AddOnsToEndWithAConclusion` and
`AddOnsEndedWithAConclusion` in `@saasicat/nest/billing`. `PlanChangeWizard` and the offer card name
each add-on that ends with the day and no amount, and send the ids they showed; the retirement card
in `TenantPlanSection` names the add-ons the move ends with the date; the plan cockpit shows the
retirement's warning beside its blockers. `addOnCredits` and `AddOnCredits` take an optional
`endsOn`, `addOnCreditsAtRetirementI18n` and `addOnsAtRetirement` are new, and
`HINTS_THE_ADD_ON_LINES_SAY` holds `ADD_ON_ENDS_AT_SCHEDULED_CHANGE`.

1. **Where you conclude a checkout offer on a transaction of your own** (`tx`), call
   `checkoutOffers.endTheAddOnsIncluded(conclusion.addOnsIncluded)` once that transaction has
   committed, and never after it rolled back — the call then throws and ends nothing. Without it
   the add-ons the offer includes run on with no line in the contract, uncharged beside the plan
   that holds them. A sign-up's activation concludes for a tenant that has no add-ons yet: there
   `addOnsIncluded.addOns` is empty and the call does nothing, but a path of yours that concludes
   for a tenant with bookings needs it. Concluded without `tx`, the platform ends them itself.
   Where that call fails, or your process stops before it, call `conclude` again: the conclusion
   that stands names in `addOnsIncluded` what is still to end, and you end it as before.
2. **Where a page of yours shows a checkout offer to a tenant that may have add-ons running**, read
   `checkoutOffers.addOnsBesideFor(offerId, tenantId, { effectiveFrom })`, name the add-ons that end
   and the lines that run on, and pass the ids shown as `addOnsEnding` to `conclude`; treat
   `409 CHECKOUT_OFFER_CHANGED` as an offer that changed, and read it again. Where you compare the
   contract's price with what you showed, compare it with that read's `dueNet`: `priceSnapshot`
   counts the add-ons running beside the offer.
3. **Where you consume an offer and write its contract yourself** with `prepareFromOffer` or
   `createDataFromOffer`, pass the lines of the add-ons running beside it — `addOnsRunningOn` of
   `addOnsBesideFor` — as `beside`, and end the ones it includes; otherwise an add-on booked before
   runs uncharged.
4. **Where your code builds a `CheckoutOfferConclusion`, a `RetirementPreview`, a
   `RetirementReachedRow` or a `VersionRetiredNotice`** — a stand-in or a fixture included —, add
   `addOnsIncluded` and `addOnsEnded`, `warnings`, or `addOnsEnding` and `addOnsOverlapping`: `[]`
   where nothing ends. A `version-retired` notice recorded before this release carries neither list.
5. **Where a page of your own shows the preview of a change scheduled for later or an offer that
   takes something away**, name each add-on in `addOnsEnding` with its `endsAt` as the day it ends
   and no amount, and the last day of each in `addOnsOverlapping`; send the ids shown as
   `addOnsEnding` with `POST billing/plan` and `POST billing/version-offer/accept`, and treat
   `409 SUBSCRIPTION_CHANGED` or `409 VERSION_OFFER_CHANGED` as a change that moved. Where your
   `SubscriptionNoticePort` writes the `version-retired` mail itself, name the add-ons in
   `addOnsEnding` that end on the date and those in `addOnsOverlapping` with their last day.
6. **Where a catalogue of yours copies `ERROR_MESSAGES_EN` or `ERROR_MESSAGES_DE`**, add the
   sentences of `ADD_ON_ENDS_AT_SCHEDULED_CHANGE` and `RETIREMENT_REPLACEMENT_ENDS_ADD_ONS`, and in
   that of `BUNDLE_COVERED_ON_UPCOMING_PLAN` replace `{planKey}` by `{bundleName}` and `{coveredBy}`.
   **Where you read the audit log** of scheduled changes or retirement moves, expect the new
   reasons.
7. **Where you construct `PendingPlanMaterializationService`, `RetirementMoveService`,
   `VersionRetirementService`, `CheckoutOfferService` or `AddOnsBesideAChangeService` by hand**,
   pass the new last arguments from the table. Without them nothing ends on that path, and without
   the plan repository a scheduled change that names a version stays due while an add-on runs
   beside it. Nest injects them; `SaaSiCatModule.forRoot` puts them in scope, and a
   `CheckoutOfferModule` composed without `TenantBillingModule` ends nothing a conclusion includes.
8. **Where you write `TenantPlanSectionI18n`, `PlanChangeWizardI18n` or `AddOnCreditsI18n` whole**,
   add the new keys; the compiler names them. `defaultTenantPlanSectionI18n` carries them in German
   and English. **Where you implement `UseTenantBillingResult` yourself**, accept the optional
   fourth argument of `changePlan`.

- **A change already scheduled** before the upgrade ends its add-ons when it takes effect, like one
  scheduled after it: the run decides on the day.
- **What it does not reach yet**: taking or moving onto a newer version of a running add-on ends no
  other add-on it comes to include.
- **Requirement identifiers** you wrote down: `SC-CHG-031`, `SC-SUB-054` and `SC-MKT-032` are new.
- **No codemod step**: it is behaviour — when your own transaction commits, what your pages show,
  how your stand-ins answer. The compiler names a fixture missing a field and a catalogue missing a
  key; it does not name a conclusion on your `tx` that is never followed by `endTheAddOnsIncluded`.

### An add-on version the plan and the add-ons already include is not offered

A tenant on Business, which includes the document store, books the Archive add-on for the export its
version 1 brings beside a document store. Version 2 brings only the document store. It was offered
beside the booking and told to the tenant, and taking it charged the document store twice; an
operator could retire version 1 onto it, and the early switch and the move at the date did the same.
Now a version of an add-on every feature of which the plan, together with the other add-ons running,
already holds is weighed as a booking of it would be (`SC-BUN-076`):

- **It is not offered** beside the booking, no `bundle-version-offered` notice tells of it, and an
  offer shown before it came to be held is refused when taken. The plan asked is the one on the
  day the version would take effect, a change scheduled or a plan retirement landing by then
  included, and in a trial the plan booked; the add-ons asked are those running that no
  cancellation is declared for, the booking itself not among them. A version held only in part,
  and one that grants no feature, are offered as before.
- **A retirement onto it is not announced**: the preview counts such bookings in a blocker of their
  own, apart from those the replacement cannot run for. A notice not sent yet to a booking that
  comes to be held after the announcement waits, with the reason `covered`, until it no longer is
  (`SC-BUN-077`); the early switch to that replacement is refused, and undoing the cancellation of
  a booking the retirement did not reach says that the plan and the add-ons include the replacement
  already, rather than naming a day to book it from.
- **A change that ends the add-ons it includes** weighs a booking by the version it runs on when the
  change takes effect: the one its own scheduled switch, or the retirement of its version, moves it
  onto by then.

What the tenant and the operator see, and the limits:
[Retiring an Add-on Version](wire-the-backend.md#retiring-an-add-on-version) and
[Offering a Newer Add-on Version](wire-the-backend.md#offering-a-newer-add-on-version).

| before                                                                                         | after                                                                                                                                                               |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the booking list's `offer` for a version the plan and the add-ons hold whole                   | `null`                                                                                                                                                              |
| a `bundle-version-offered` notice for it                                                       | not sent while it is held; sent by the next run once it is not                                                                                                      |
| `POST billing/subscription-bundles/:id/version-offer/accept` for an offer that came to be held | `409 BUNDLE_VERSION_OFFER_CHANGED` with `offer: null`; nothing moves, nothing is written                                                                            |
| `POST billing/subscription-bundles/:id/retirement/switch` onto a replacement held whole        | `422 BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED` `{ bundleName, coveredBy, date }`, `dayParams: ['date']`; the booking list's `retirementSwitch` is `null` for it |
| `GET admin/catalog/bundle-versions/:id/retirement`, `POST` the same                            | `+` blocker `BUNDLE_RETIREMENT_REPLACEMENT_COVERED` `{ count, bundleKey, version }`; the announcement answers it with 422                                           |
| `POST billing/subscription-bundles/:id/reactivate` of a booking the retirement did not reach   | `422 BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED` `{ bundleKey, version, replacementVersion }`, no day, where the plan and the add-ons hold the replacement     |
| `NotToldReasons` (`@saasicat/core`)                                                            | `+ covered`, required; always 0 for a plan version's retirement                                                                                                     |
| `progress.notToldReasons` of an add-on retirement                                              | `+ covered`; a notice whose plan at the date cannot be read counts under `nobodyYet`                                                                                |
| `notToldReasonParts(progress)[].reason` (`@saasicat/ui-vue`)                                   | `keyof NotToldReasons`, `'covered'` among them                                                                                                                      |
| the `@saasicat/ui-vue` catalogue                                                               | `+ common.retirementProgress.notToldBecause.covered`, `bundles.retireDialog.blockers.BUNDLE_RETIREMENT_REPLACEMENT_COVERED`                                         |
| `BundleVersionOfferService.offerFor(sub, booking, now)`                                        | an optional fourth argument, a `Map` that gathers the subscriptions whose plan could not be read, by id with the reason; without it each is logged                  |
| `new BundleRetirementSwitchService(…)`                                                         | an optional last argument, the plan catalogue (`PLAN_CATALOG_SOURCE_TOKEN`); without it `coveredBy` names the plan by its key                                       |
| `new BundleVersionRetirementService(…)`                                                        | two optional last arguments, the plan repository (`PLAN_REPOSITORY_TOKEN`) and the plan catalogue (`PLAN_CATALOG_SOURCE_TOKEN`)                                     |
| `new AddOnsBesideAChangeService(…)`                                                            | an optional last argument, the add-ons ahead (`ADD_ONS_AHEAD_TOKEN`)                                                                                                |

1. **Where your code builds `NotToldReasons`** — a stand-in for the retirement lists, a fixture —,
   add `covered`: 0 for a plan version's retirement. **Where you add up or show the reasons
   yourself**, take `covered` in, or the parts fall short of `notTold`. `notToldReasonParts` does it
   for you, in the order the run asks: `noLongerReached`, `doesNotFit`, `covered`, `twelveMonths`,
   `nobodyYet`.
2. **Where a catalogue of yours copies `ERROR_MESSAGES_EN` or `ERROR_MESSAGES_DE`**, add the
   sentences of `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED`,
   `BUNDLE_RETIREMENT_REPLACEMENT_COVERED` and `BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED`. A
   page that words refusals through `resolveErrorMessage` with the shipped catalogues needs nothing.
   **Where you write a catalogue of `@saasicat/ui-vue` whole** rather than overriding parts of it,
   add the two keys from the table; the compiler names them.
3. **Where a page of your own takes a newer add-on version or switches early**, treat
   `409 BUNDLE_VERSION_OFFER_CHANGED` with `offer: null` as an offer that is gone — read the
   bookings again, the booking stays — and show the 422 above in the reader's words, with `date` as
   your application writes a day.
4. **Where your `SubscriptionNoticePort` writes the `bundle-version-offered` or
   `bundle-version-retired` mail itself**, nothing in their shape changes: fewer offers are told, and
   a retirement's notice to a booking whose plan and add-ons hold the replacement is sent only once
   they no longer do.
5. **Where you construct `BundleRetirementSwitchService`, `BundleVersionRetirementService` or
   `AddOnsBesideAChangeService` by hand**, pass the new last arguments from the table. Nest injects
   them, and `SaaSiCatModule.forRoot` puts them in scope wherever add-on versions are retired;
   `ADD_ONS_AHEAD_TOKEN` is bound only there, since without add-on retirements no booking moves by
   one. Without the plan repository, the retirement does not weigh a booking whose plan changes by
   its date, and that booking's notice waits.

- **On the date itself**: the run that makes a scheduled add-on version switch, and the run that
  moves a booking at its retirement's date, weigh the version again —
  [An add-on the plan already includes on its date ends instead of moving](#an-add-on-the-plan-already-includes-on-its-date-ends-instead-of-moving).
- **What it does not reach yet**: taking or moving onto a newer version of a running add-on ends no
  other add-on it comes to include.
- **Requirement identifiers** you wrote down: `SC-BUN-077` supersedes `SC-BUN-052`, which named
  four reasons a notice waits; `SC-BUN-076` is new.
- **No codemod step**: the one field to add, `covered`, is a value only your code knows how to fill,
  and the rest is behaviour — what your pages do with a refusal, how your stand-ins answer. The
  compiler names a `NotToldReasons` without `covered` and a whole catalogue missing a key; it does
  not name a sum of reasons of your own that leaves `covered` out.

### An add-on the plan already includes on its date ends instead of moving

A tenant books the Archive add-on, version 1, and takes version 2 for the end of the booking's term
on 1 February — version 2 brings only the document store. In January the tenant changes to Business,
which includes the document store. On 1 February the booking moved onto version 2 all the same, and
was charged beside Business for what Business holds. A retirement of version 1 onto version 2 did
the same at its date. Now both runs ask on the date whether the plan of that day and the other
add-ons running, each on the version it runs on that day, hold the version whole, as an offer is
asked, and where they do the booking ends on the date instead of moving (`SC-BUN-079`). The bookings
due to move that day are weighed together, as a change of plan weighs them (`SC-CHG-054`): of two
whose versions hold each other with the plan, the dearer ends and the other moves, the older ending
where they cost the same, whichever run comes first. The end is recorded, the contract the run
writes names it and no longer bills the booking, and nothing of it is charged from the date. The
tenant loses no feature, since the plan and the add-ons bring every one. A version that adds to a
quota moves as before, and so does one held only in part, and a booking cancelled for a later day
that the booking store cannot bring forward. Where it cannot be read whether the version is held,
the booking stays where it is and the step stays due. What the tenant and the operator see:
[Retiring an Add-on Version](wire-the-backend.md#retiring-an-add-on-version).

| before                                                                                         | after                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the move at a retirement's date onto a replacement the plan and the add-ons hold whole         | the booking ends on the date; an `add-on-ended-by-change` notice is recorded, the contract names the end; audit `BUNDLE_VERSION_RETIREMENT_ENDED_INCLUDED` `{ …, coveredBy, endedAt }`                        |
| the switch at the end of the term onto a version they hold whole                               | the booking ends at that moment and the switch is cleared, recorded and named the same way; audit `BUNDLE_VERSION_SWITCH_ENDED_INCLUDED` `{ …, coveredBy, endedAt }`                                          |
| `AddOnEndedBy` (`@saasicat/core`)                                                              | `+ { kind: 'add-on-version-switch' \| 'add-on-retirement-move'; toBundleVersionId }`                                                                                                                          |
| `addsToAQuota` (`@saasicat/core`)                                                              | exported: whether an add-on adds to any quota                                                                                                                                                                 |
| `addOnsADateEnds` (`@saasicat/core`)                                                           | new: which of the bookings due to move on one date end there, weighed as `addOnsAChangeEnds` weighs them; the bookings without a step that day hold, and never end                                            |
| `RunningAddOn` (`@saasicat/core`)                                                              | `+ keeps?: readonly string[]`: what the booking holds for another add-on; without it, `features`, as before                                                                                                   |
| `resolveBundleCoverage` (`@saasicat/core`)                                                     | `+` an optional last argument, `featuresHeldBy(other)`: which features another bundle holds; without it, all of its own                                                                                       |
| `featuresHeldForOthers` (`@saasicat/core`)                                                     | new: `keeps`, or `features` where there is none                                                                                                                                                               |
| the sentence of `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED`                                 | says that the tenant need not do anything, and that `date` asks again: the add-on ends then instead of moving where the plan and the other add-ons still hold it                                              |
| `POST billing/subscription-bundles/:id/retirement/switch` onto a held replacement with a quota | `422 BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA` `{ bundleName, coveredBy, date }`, `dayParams: ['date']`: it moves on that date all the same                                                    |
| `reason` of `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED` and `BUNDLE_VERSION_SWITCH_FAILED`         | `+ 'held-not-read'`, `'add-on-not-ended'`                                                                                                                                                                     |
| what a run answers (`{ moved, failed }`, `{ switched, failed }`)                               | unchanged; a booking ended at its date counts in neither number                                                                                                                                               |
| `new BundleRetirementMoveService(…)`                                                           | four optional last arguments: `CoveredAddOnEndService`, the add-on repository (`BUNDLE_REPOSITORY_TOKEN`), the plan repository (`PLAN_REPOSITORY_TOKEN`) and the plan catalogue (`PLAN_CATALOG_SOURCE_TOKEN`) |
| `new BundleVersionSwitchRunService(…)`                                                         | five: the same, with the notices (`SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN`) after the add-on repository                                                                                                         |

1. **Where your code switches over `AddOnEndedBy.kind`** — a port that writes the mail of an
   `add-on-ended-by-change` notice itself, a report —, take the two new kinds in. A switch that
   checks it handled every kind fails to compile until it does; one with a default branch does not.
2. **Where a catalogue of yours copies `ERROR_MESSAGES_EN` or `ERROR_MESSAGES_DE`**, take the new
   sentence of `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED` — the old one told the tenant to
   cancel, or the add-on would move and be paid for twice — and add
   `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA`. The compiler names the missing key of
   a catalogue typed `Record<PlatformErrorCode, string>`; it does not name the changed wording.
3. **Where a page of your own shows the early switch's refusal** in words of its own, show the new
   code as well.
4. **Where you construct `BundleRetirementMoveService` or `BundleVersionSwitchRunService` by
   hand**, pass the new arguments from the table. Nest injects them, and `TenantBillingModule` puts
   them in scope wherever it runs these steps; without `CoveredAddOnEndService` or the add-on
   repository — or, for the switch, the notices — the run moves every booking as before, and
   without the plan repository a booking whose plan changes by its date stays due, logged.
5. **Where you alert on the audit log**, the two actions and the two reasons are new. A
   `held-not-read` failure is a plan version the repository no longer has; the booking stays on its
   version, and the add-on page counts it overdue until a run decides it.

- **Requirement identifiers** you wrote down: `SC-BUN-080` supersedes `SC-BUN-049` and `SC-BUN-081`
  supersedes `SC-BUN-059`, each now saying where the booking ends instead; `SC-BUN-079` is new.
- **What stays**: an add-on retirement's announcement still refuses a replacement held at its date,
  and a notice to a booking that comes to be held still waits.
- **The other add-ons on the day asked about**: wherever it is asked whether the plan and the other
  add-ons hold a version — an offer, an announcement, a notice, undoing a cancellation — each other
  add-on is weighed on the version it runs on that day, a switch of its own or a retirement it was
  told of landing by then included, where before it was weighed on the version it was on when asked.
- **What an add-on keeps**: wherever another add-on is held whole by the add-ons that stay — a change
  of plan, taking a newer version, a booking, undoing a cancellation, a booking's move at its date,
  an offer, a notice, an announcement — each holds only the features it keeps on every version it is
  set to move onto afterwards. Premium, which brings the calendar today and switches on 1 March to a
  version without it, no longer ends Archive for its calendar before then. Code of your own that
  calls `addOnsAChangeEnds`, `addOnsABookingEnds`, `addOnsAnOfferEnds` or `addOnsADateEnds` passes
  `keeps` where it knows what a booking moves onto; without it, a booking holds every feature it has,
  as before.
- **No codemod step**: nothing here is mechanical — the branches of a switch of yours and the
  wording of your translations are yours to write, and the rest is behaviour on the date.

### A tenant confirming an amount is told the tax it is charged at

A tenant whose subscriber is a business in Austria with a validated VAT number confirmed a plan
change for 25.00 and was told nothing about tax; coming back, it read "including 0 % VAT", although
its invoice charges none under the reverse charge. And a tenant whose billing
address lacked the city confirmed, and only then met a `422`. Now every answer a tenant reads before
it confirms an amount names the tax of its own subscriber, over the period the invoice will cover
(`SC-PRIC-110`); the gross due now where it is exactly what one invoice will total (`SC-PRIC-122`);
and, where confirming writes a contract, what the contract would be refused with for that tax, as a
blocker (`SC-PRIC-112`). The fields, where each stands, and what a failing adapter does:
[What a Tenant Is Told Before It Confirms an Amount](wire-the-backend.md#what-a-tenant-is-told-before-it-confirms-an-amount).

| before                                                                                                                                               | after                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST billing/plan/preview`, `POST billing/subscription-bundles/preview`                                                                             | `+ tax?: QuotedTax`, `dueGross?: number \| null`; a refusal of the subscriber's tax among `blockers` where the change writes a contract                                              |
| `GET billing/version-offer`, `retirementSwitch` in `GET billing/usage`                                                                               | `+ tax?`, `dueGross?` (always `null` on the early switch), `blockers?`                                                                                                               |
| `offer`, `retirementSwitch` and `reactivation` of each row of `GET billing/subscription-bundles`                                                     | `+ tax?`, `dueGross: null`, `blockers?`                                                                                                                                              |
| `POST billing/subscription/return/preview` for a subscriber the adapter refuses or whose address has gaps                                            | no longer `422`: `200` with the refusal among `blockers` and `price: null`; `+ tax?` always                                                                                          |
| `POST billing/plan` and `POST billing/onboarding/initial-subscription` for such a subscriber                                                         | `400 PLAN_CHANGE_BLOCKED` with the refusal — `SUBSCRIBER_IDENTITY_INCOMPLETE` or `TAX_TREATMENT_NOT_SUPPORTED`, the same values — in `blockers`, instead of `422` with that code     |
| `params` of a preview's issue (`PlanChangePreviewIssue`, `SubscriptionBundlePreviewIssue`, `PlanChangePreviewIssueShape`, `BundlePreviewIssueShape`) | `Record<string, string \| number \| readonly string[]>`: `missing` is an array                                                                                                       |
| `@saasicat/core`                                                                                                                                     | `+ QuotedTax`, `QuotedTaxView`, `QuotedTaxBlockersView`, `QuotedTaxRefusal`; `VersionOfferTerms` and `PlanRetirementSwitchTerms` extend `QuotedTaxBlockersView`                      |
| `SubscriberService`                                                                                                                                  | `+ quotedTaxFor`, `quotedTaxesFor`, `grossOfOneInvoice`, `refusalOfQuoted`                                                                                                           |
| `@saasicat/nest/billing`                                                                                                                             | `+ AddOnListTaxService`, `AddOnListRow`, `AddOnListRowTaxed`; `SubscriptionBundlePreviewContext` `+ trialEndsAt?`, `writesAContract?`                                                |
| `new PlanChangePreviewService(…)`, `SubscriptionBundlePreviewService`, `VersionOfferService`, `RetirementSwitchService`, `SubscriptionReturnService` | an optional last argument, `SubscriberService`; without it no answer states the tax                                                                                                  |
| the controller `buildTenantSubscriptionBundlesController` builds                                                                                     | an optional argument before the `BookingLock`, `AddOnListTaxService`; without it the rows state no tax                                                                               |
| `@saasicat/ui-vue`                                                                                                                                   | `+ VersionOfferShape`, which `loadVersionOffer` answers; `PlanChangePreviewShape`, `BundleAddPreviewShape`, `SubscriptionReturnTermsShape` and the row shapes carry the fields above |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                                                                                  | `+ taxNoteByKind` (six kinds), `taxNoteNet`, `taxNoteDetailsMissing`, `taxNoteDueGross`, `billingAddressIncomplete`, `returnPriceWithTax`; `returnPriceGross` is gone                |
| `PlanChangeWizardI18n`                                                                                                                               | `+` the four `taxNote*` keys, `billingDetailsTitle`, `billingAddressIncomplete`, `billingDetailsTaxRefusal` and the six `billingDetails*` field names                                |
| `refusalMessage`, `issueSentence` (`refusal-of.js`), `returnRefused` (`tenant-access/return-terms.js`)                                               | take the catalogue (`IssueSentenceI18n`) as their second argument instead of `issueMessages`                                                                                         |
| `returnTermsLines` (`tenant-access/return-terms.js`)                                                                                                 | `ReturnFormats` without `intlLocale`; `ReturnTermsLines` `+ gross`, the contract's gross per period where `tax` adds a rate above 0; `price` is net alone                            |

1. **Where code of yours checks the code a plan change or an onboarding is refused with**, read
   `blockers` of the `400 PLAN_CHANGE_BLOCKED`: the refusal stands there with its code and values.
   The preview names it first, so a page that already stops at a preview's blockers never sends
   the request.
2. **Where a page of yours treats a `422` from the return preview as "cannot come back"**, read its
   `blockers` instead; a `price` of `null` with a blocker is a contract that cannot be concluded yet.
3. **Where a checkout page of yours writes "plus {rate} % VAT"** from a rate it reads, read `tax`
   and say the kind: a rate of `0` is a reverse charge, a small business, a supply not taxable or
   an exempt one, and each reads differently. `dueGross`, where it is a number, is what the invoice
   will total; do not compute a gross of `dueNet` where it is `null`.
4. **Where code of yours reads the values of an issue's `params`** as `string | number`, take an
   array in: `missing` lists the empty fields.
5. **Where you override the `@saasicat/ui-vue-tenant` catalogue**, drop `returnPriceGross` and,
   where you translate the return dialog's price, add `returnPriceWithTax`. An override of
   `taxNoteByKind` names all six kinds — it replaces the object rather than merging into it. Where
   you build `TenantPlanSectionI18n` or `PlanChangeWizardI18n` whole, the compiler names every new
   key.
6. **Where you call `refusalMessage`, `issueSentence` or `returnRefused` yourself**, pass the whole
   catalogue — `useTenantI18n().value` — instead of its `issueMessages`.
7. **Where you construct the services above by hand**, pass `SubscriberService`, and to the add-on
   list's controller `AddOnListTaxService`. Nest injects both; `SubscriberService` is in scope
   wherever contracts are frozen.

- **What it does not change**: what a confirmation writes, the rate a contract is concluded at, and
  the invoice. The tax named is the one decided when the tenant reads it; a rate that changes before
  the invoice is issued is the invoice's, decided on its own day (`SC-PRIC-056`).
- **A tenant without a subscriber** is told, where an adapter decides, that the tax is not decided
  yet, with no blocker; the change itself is refused with `SUBSCRIBER_REQUIRED`, as before.
- **Requirement identifiers** you wrote down: `SC-PRIC-110`, `SC-PRIC-112` and `SC-PRIC-122` are new;
  `SC-PRIC-122` supersedes `SC-PRIC-111`.
- **No codemod step**: nothing here is mechanical — which code your page checks, how it words a
  kind of tax and what your catalogue says are yours to decide, and the compiler names the
  signatures and the keys.

### An add-on booking and the conclusion of an offer take one lock

A tenant opened the Reports add-on in one tab and, in another, concluded a checkout offer for
Business, which includes reports. Where the booking landed while the conclusion was being written,
the conclusion did not see it: the tenant could pay for reports twice, or keep an add-on its new
contract does not name. Now an add-on booking, the withdrawal of a cancellation and the
conclusion of a checkout offer take the same lock on the tenant's subscription, and whichever comes
second reads what the first wrote: the conclusion is refused with `CHECKOUT_OFFER_CHANGED` as
before, and the booking is decided again against the plan just concluded (`SC-BUN-083`). The runs
that end an add-on on its date — a switch taken for the end of its term, a retired version's move —
end it only while it still stands on the version and the switch they read it on (`SC-BUN-084`). The
lock lets a write through that only refers to the subscription (`SC-COMP-022`). What each store has
to guarantee:
[Transactional invariants](../explanation/data-model.md#transactional-invariants-what-adapters-must-guarantee),
27 and 28.

| before                                                                                           | after                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST billing/subscription-bundles`, `POST billing/subscription-bundles/:id/reactivate`          | decided, then written under the lock; decided again where the subscription or the add-ons running moved meanwhile, and after `BOOKING_ATTEMPTS` decisions that each found it moved `409 SUBSCRIPTION_CHANGED`, nothing written |
| `findByTenantIdLocked` in the shipped adapters                                                   | `SELECT … FOR NO KEY UPDATE` instead of `FOR UPDATE`                                                                                                                                                                           |
| `SubscriptionBundleRepository.add(data)`, `reactivate(id)`, `findById(id)`                       | `+ tx?: TransactionContext`, written and read on it                                                                                                                                                                            |
| `CancelSubscriptionBundleData`, `EndNowInput`                                                    | `+ whileOn?: BookingVersionRead`, a condition of the write                                                                                                                                                                     |
| `SubscriptionBundleRepository.cancel` on a booking that stands elsewhere than `whileOn`          | throws `subscriptionBundleMovedMeanwhile` (`SUBSCRIPTION_BUNDLE_VERSION_MOVED`, `{ subscriptionBundleId }`)                                                                                                                    |
| `@saasicat/core`                                                                                 | `+ BookingVersionRead`, `bookingIsStillOn`, `subscriptionBundleMovedMeanwhile`, `SUBSCRIPTION_BUNDLE_VERSION_MOVED`                                                                                                            |
| `@saasicat/nest/billing`                                                                         | `+ BookingLock`, `BOOKING_ATTEMPTS`; `addBundleToSubscription` and `reactivateBundle` of `SubscriptionBundlesService` `+ tx?`                                                                                                  |
| the controller `buildTenantSubscriptionBundlesController` builds                                 | a last argument, the `BookingLock`, required; `TenantBillingModule` provides and exports it where it reads add-on bookings                                                                                                     |
| the start-up refusal `entitlement.requires-transactional-persistence` with `subscriptionBundles` | the same refusal, now saying that an add-on booking is written under the lock (`SC-COMP-023`)                                                                                                                                  |

With the shipped adapters there is nothing to do.

1. **Where you implement `SubscriptionBundleRepository` yourself**, write `add` and `reactivate`
   on `tx` where it is given, and read `findById` on it. The caller holds the subscription's row
   locked on that transaction; a write beside it stays written where the caller rolls back, and a
   store that confines a request inside its transaction to its tenant (row-level security) refuses
   it. A class that extends a shipped adapter and overrides `findById` passes `tx` on.
2. **In the same store, hold `cancel` and `endNow` to `whileOn`**: write the end only while the
   booking is still on `whileOn.bundleVersionId` with the same `pendingBundleVersionId` and
   `pendingVersionEffectiveAt`, the two compared as equal where both are null, in the one write
   that ends it. Where it stands elsewhere, `cancel` throws `subscriptionBundleMovedMeanwhile` —
   after `subscriptionBundleGone` and `subscriptionBundleAlreadyCancelled`, as the port says — and
   `endNow` answers null. A store that ignores `whileOn` ends a booking the tenant has just moved
   onto another version, and the tenant loses the version it chose.
3. **Where you implement `SubscriptionRepository.findByTenantIdLocked` yourself**, lock with
   `FOR NO KEY UPDATE`. With `FOR UPDATE` a booking or a promo code redemption on another
   connection waits for the lock: a conclusion that holds it and then locks its promo code
   deadlocks with a redemption of that code, and PostgreSQL rolls one of them back.
   **Where `SubscriptionRepository` is your own**, return the window the subscription is billed in
   on its record (`billingWindow`: the rhythm and the period). A booking is priced from that
   window before the lock and decided again where the record moved; without it, a booking priced
   from a period the renewal rolled meanwhile is written as decided.
4. **Where code of yours relied on `enforceLimit`'s lock by writing a row that refers to the
   subscription**, that write no longer waits for it; take the lock itself with
   `findByTenantIdLocked` on your transaction.
5. **Where you construct the add-on routes' controller by hand**, pass a `BookingLock` as its last
   argument — over the transaction runner, the subscription repository, the booking repository and
   the entitlement service. Nest injects it. **Where you register `SubscriptionBundleModule.forRoot`
   yourself with `controller`**, the routes take the lock `TenantBillingModule` provides and exports
   where it is given a `subscriptionBundleRepository`, so that module has to be in scope as it is
   for `PLANS_AHEAD_TOKEN`; the lock needs `TRANSACTION_RUNNER_TOKEN`,
   `SUBSCRIPTION_REPOSITORY_TOKEN` and `ENTITLEMENT_SERVICE_TOKEN` there, which `EntitlementModule`
   exports. `SubscriptionBundleModule` registers no lock of its own, with `controller` or without.
6. **Where a tenant page of your own books an add-on or undoes a cancellation**, read
   `409 SUBSCRIPTION_CHANGED` as the shipped pages do: the subscription changed while the request
   was being decided, and the page reads it again. A booking answered it before where the add-ons it
   would end were not those shown; a plan change answers it too.

- **The persistence contract** (`@saasicat/persistence-testing`) checks each of 1–3 against a store
  that declares `transactions` and `pessimisticLocking`, in "a booking written under the lock on its
  subscription" and "an end decided for where a booking was read".
- **What does not take the lock**: the cancellation of an add-on takes no lock; the run that ends
  add-ons with a change of plan on its date ends them without a version read. The add-ons a booking
  or a withdrawal holds whole, and the add-ons chosen at onboarding, are written under it — see the
  next section —, and so are a change of plan and the activation at onboarding — see [A change of
  plan and an add-on booking take one lock](#a-change-of-plan-and-an-add-on-booking-take-one-lock).
- **Requirement identifiers** you wrote down: `SC-BUN-083`, `SC-BUN-084`, `SC-COMP-022` and
  `SC-COMP-023` are new; none is superseded.
- **No codemod step**: nothing here is mechanical — what a store of your own writes, and on which
  transaction, is yours to write, and the persistence contract checks it.

### An add-on booking and the add-ons it ends are written together

A tenant booked Premium, which includes DMS. The booking was written under the lock on the
subscription and DMS was ended after it, so where DMS could not be ended — another request had
cancelled it, a run had just moved it onto a newer version, or the store failed — Premium was
already written; and a tab concluding a checkout offer in between could read Premium booked and DMS
still running, and name both in the contract. Now a booking, or the undoing of a cancellation, and
the ends it makes are written on the transaction that holds the lock on the subscription: where one
end cannot be written, nothing is — no booking, no end, no record of an end — and the tenant is
asked to look again (`SC-BUN-085`); whoever waits for the lock finds the add-ons ended
(`SC-BUN-086`). The add-ons chosen with the plan at onboarding are booked together under the same
lock: one whose ends cannot all be written is not booked, the others are, the activation's
`warnings` name it, and the plan stands. Every end that a change, a booking or a run makes because
something now holds the add-on whole is written on one transaction with the record the account
credits it from, so a contract line names the version the booking ended on (`SC-BUN-087`). A booking
or a cancellation of an add-on counts in the tenant's limits at once, in a trial too, where no
contract is re-frozen for it (`SC-ENTL-027`). What each store has to guarantee: [Transactional
invariants](../explanation/data-model.md#transactional-invariants-what-adapters-must-guarantee), 27
and 29.

| before                                                                      | after                                                                                                                                                                 |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a booking or an undoing whose add-ons could not all end                     | nothing is written: `409 SUBSCRIPTION_CHANGED` where one moved, the store's error where it failed; no cancelled row, no record                                        |
| an add-on chosen at onboarding whose add-ons to end could not all end       | is not booked and is named in `warnings`; the other add-ons chosen are booked, the plan stands                                                                        |
| onboarding where the store fails while it books the add-ons chosen          | none of them is booked, each named in `warnings`; those booked before the failure stayed                                                                              |
| an activation where the store fails while the add-ons its plan includes end | every one of them runs on; those ended before the failure stayed ended                                                                                                |
| a run, a change or an activation whose add-on moved as its end was written  | no end is recorded; the record stayed, crediting nothing                                                                                                              |
| `SubscriptionBundleRepository.cancel(id, data)`, `endNow(id, input)`        | `+ tx?: TransactionContext`, written, and read back, on it; a refusal leaves it usable                                                                                |
| `TenantBillingModule`                                                       | `CoveredAddOnEndService` takes `TRANSACTION_RUNNER_TOKEN`, required; given a `subscriptionBundleRepository`, `+ BookingLock`, exported, and `OnboardingAddOnsService` |
| `new TenantBillingController(…)`                                            | the 13th argument is `OnboardingAddOnsService`, where it was `SubscriptionBundlesService`                                                                             |
| `new BookingLock(…)`                                                        | a fourth argument, the entitlement service, required                                                                                                                  |
| `new SubscriptionBundlesService(…)`                                         | an optional last argument, the entitlement service                                                                                                                    |
| `SubscriptionBundlesService.cancelBundleFromSubscription(input)`            | `+ input.tenantId`, required: the tenant whose cached entitlements are dropped                                                                                        |
| `@saasicat/nest/billing`                                                    | `+ OnboardingAddOnsService`, `ActivationWritten`, `OnboardingAddOnsBooked`                                                                                            |
| the warning where onboarding cannot book the add-ons chosen                 | names `subscriptionBundleRepository` where tenant billing reads no add-on bookings                                                                                    |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, there is nothing to do.

1. **Where you implement `SubscriptionBundleRepository` yourself**, write `cancel` and `endNow` on
   `tx` where it is given, and read back what they answer from on it. A refusal answers from a read,
   not from a statement that failed, so the transaction stays usable for what the caller writes
   next. A store that writes beside `tx` ends an add-on for good even where the booking that ended
   it rolls back: the tenant loses an add-on nothing replaces. One that confines a request inside its
   transaction to its tenant (row-level security) refuses the write or the read beside it. A class
   that extends a shipped adapter and overrides `findById` needs nothing for this: `endNow` reads
   back on its own client.
2. **Where you register `TenantBillingModule` yourself**, it needs `TRANSACTION_RUNNER_TOKEN` in
   scope, and given a `subscriptionBundleRepository` also `SUBSCRIPTION_REPOSITORY_TOKEN` and
   `ENTITLEMENT_SERVICE_TOKEN` for the lock: `EntitlementModule.forRoot({ global: true })`, which it
   requires already, exports all three; a module of your own standing in for it exports them too.
   **Where you register `SubscriptionBundleModule.forRoot` with `controller`**, the routes take the
   lock from a `TenantBillingModule` given a `subscriptionBundleRepository`. Without either, Nest
   refuses to start and names what it misses.
3. **Where you construct `TenantBillingController`, `BookingLock` or `SubscriptionBundlesService` by
   hand, or call `cancelBundleFromSubscription`**, pass what the table names; Nest injects them.
   Without the entitlement service, a cancellation taking effect at once stays in a trial's cached
   limits for up to a minute.
4. **Where a page of your own reads onboarding's `warnings`**, an add-on chosen may now be named
   there as not booked, where it was booked before with the add-on it includes still running and
   charged; it can be booked again from the add-on page.

- **The persistence contract** (`@saasicat/persistence-testing`) checks 1 against a store that
  declares `transactions`, in "a write to a booking on the caller's transaction".
- **What does not take the lock**: the cancellation of an add-on; the add-ons a
  conclusion holds whole end after it lets the lock go. A change of plan and the activation at
  onboarding take it — see the next section.
- **Requirement identifiers** you wrote down: `SC-BUN-085` supersedes `SC-BUN-072` and `SC-BUN-086`
  supersedes `SC-BUN-083`; `SC-BUN-087` and `SC-ENTL-027` are new.
- **No codemod step**: the controller's argument and the cancellation's `tenantId` need a value only
  your code has, and the compiler names both; nothing renamed here was in a released version.

### A change of plan and an add-on booking take one lock

A tenant moved from Standard to Business, which includes DMS, in one tab while booking DMS in
another. Where the booking landed while the change was being written, the change did not see it:
the tenant could go on paying 15 a month for DMS beside a plan that includes it, or lose a version
of an add-on just taken as "included in Business". Now a change of plan or plan version the tenant
asks for — `POST billing/plan`, made now or scheduled, `POST billing/version-offer/accept` and
`POST billing/retirement/switch` — and the activation at onboarding,
`POST billing/onboarding/initial-subscription`, take the lock on the subscription that an add-on
booking and the conclusion of an offer take, and are written on its transaction together with the
add-ons they end, each end only on the version read under the lock (`SC-BUN-088`). They are decided
once, on what the page showed: where the subscription, the add-ons running or the tenant's contracts
running — in force, or beginning later — moved since, they answer `409 SUBSCRIPTION_CHANGED` and
nothing is written. A checkout offer concluded in another tab counts, even one that left the
subscription row as it was, and an add-on booking decided before it is decided again against its
contract. An activation is refused with
`409 SUBSCRIPTION_CONCLUDED_FROM_OFFER` while an agreement concluded from a checkout offer runs
(`SC-CHG-032`). What each store has to guarantee:
[Transactional invariants](../explanation/data-model.md#transactional-invariants-what-adapters-must-guarantee),
7 and 27.

| before                                                                                                                    | after                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST billing/plan`, `POST billing/version-offer/accept`, `POST billing/retirement/switch`                                | decided, then written under the lock with the add-ons they end; `409 SUBSCRIPTION_CHANGED` and nothing written where the subscription, the add-ons running or the contracts running moved since the decision, or an add-on moved before its end            |
| a change or a switch where the store fails while its add-ons end                                                          | nothing of it is written; it no longer stands with every add-on running where it could not be taken back. Either answers `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`, a change in a trial too                                                                   |
| `POST billing/onboarding/initial-subscription`                                                                            | decided, then written under the lock: `409 SUBSCRIPTION_CHANGED` and nothing written where the subscription, the add-ons running or the contracts running moved since the decision; an add-on that moves as it is ended runs on and is named in `warnings` |
| `POST billing/subscription-bundles`, `POST billing/subscription-bundles/:id/reactivate`, the add-ons chosen at onboarding | also decided again where the tenant's contracts running moved meanwhile                                                                                                                                                                                    |
| an activation where the store fails while the add-ons its plan includes end                                               | nothing of it is written — no plan, no end, no code redeemed — and the request fails with the store's error; the warning that not every add-on could be ended is gone                                                                                      |
| an activation while an agreement concluded from a checkout offer runs                                                     | `409 SUBSCRIPTION_CONCLUDED_FROM_OFFER` with `offerId` and `effectiveFrom`, nothing written                                                                                                                                                                |
| `TenantSubscriptionWritePort.changePlanImmediate`, `schedulePlanChange`, `applyOnboardingSelection`                       | `+ tx?: TransactionContext`, the last argument; every read and write on it, and `redeemPromo` called with it                                                                                                                                               |
| `SubscriptionContractRepository.list(filter)`                                                                             | `list(filter, tx?)`: read on `tx` where it is given                                                                                                                                                                                                        |
| `SubscriptionContractFilter`                                                                                              | `+ runningFrom?: Date`: only the contracts in force at that moment or beginning after it — a status of `ACTIVE_SUBSCRIPTION_CONTRACT_STATUSES`, and no end or one after it                                                                                 |
| the subscription row the shipped adapters lock while they write a plan                                                    | `FOR NO KEY UPDATE` wherever it was `FOR UPDATE`: Drizzle's `changePlanImmediate` and `startAgain`, Prisma's `startAgain`                                                                                                                                  |
| `TenantBillingModule`                                                                                                     | provides and exports `BookingLock` with or without a `subscriptionBundleRepository`                                                                                                                                                                        |
| `new TenantBillingController(…)`, `new VersionSwitchService(…)`, `new RetirementSwitchService(…)`                         | a `BookingLock`, required — the services' last argument; the controller's next to last, followed by the contract repository, optional                                                                                                                      |
| `BookingLock`                                                                                                             | `+ writeAsDecided(tenantId, at, decide, write)`: one decision, refused as changed rather than decided again                                                                                                                                                |
| `@saasicat/core`                                                                                                          | `+ SUBSCRIPTION_CONCLUDED_FROM_OFFER` in `BILLING_ERROR_CODES`, with its English and German texts                                                                                                                                                          |
| the start-up refusal `entitlement.requires-transactional-persistence` with `tenantBilling`                                | the same refusal, now saying that a change of plan and the activation are written under the lock (`SC-COMP-024`)                                                                                                                                           |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, there is nothing to do.

1. **Where you implement `TenantSubscriptionWritePort` yourself**, take `tx` as the last argument of
   `changePlanImmediate`, `schedulePlanChange` and `applyOnboardingSelection`, and where it is given
   run every read the answer is decided or answered from and every write on it, opening no
   transaction of your own; `applyOnboardingSelection` calls `redeemPromo` with that `tx`. A refusal
   (`claimed: false`) answers from a read, so `tx` stays usable. The caller holds the subscription's
   row locked on `tx`: a store that writes beside it waits for its own caller until the transaction
   times out, and one that confines a request inside its transaction to its tenant (row-level
   security) refuses the write. **Where you implement `SubscriptionContractRepository` yourself**,
   take `tx` as the last argument of `list` and read on it where it is given: the lock reads the
   tenant's contracts again on its transaction, so a list beside it misses a contract written there,
   or is refused under row-level security. The compiler does not name a store that leaves `tx`
   unused; the persistence contract does. Put `runningFrom` into the query too: the lock asks for
   the tenant's contracts running from the write's moment, and a store that ignores the field hands
   it the whole history — still correct, since the lock checks each contract again, but read while
   every other writer of the tenant waits, and longer with every contract the tenant leaves behind.
2. **Where that store locks the subscription row itself**, lock it `FOR NO KEY UPDATE`. Taken with
   `FOR UPDATE` under the platform's lock, the lock is raised and waits for every booking or promo
   code redemption that refers to the subscription (`SC-COMP-022`).
3. **Where you register `TenantBillingModule` yourself without a `subscriptionBundleRepository`**,
   the lock needs `TRANSACTION_RUNNER_TOKEN`, `SUBSCRIPTION_REPOSITORY_TOKEN` and
   `ENTITLEMENT_SERVICE_TOKEN` in scope, which `EntitlementModule.forRoot({ global: true })`
   exports; without them Nest refuses to start and names what it misses. **Where you construct
   `TenantBillingController`, `VersionSwitchService` or `RetirementSwitchService` by hand**, pass a
   `BookingLock` where the table says; Nest injects it.
4. **Where a page of your own changes the plan, takes a version offer or switches early**, read
   `409 SUBSCRIPTION_CHANGED` as the subscription having moved while the step was being decided:
   nothing was written, and the page reads the step again before asking. `PlanChangeWizard` and
   `TenantPlanSection` do. **Where your onboarding page submits the activation**,
   `OnboardingConfigurator` shows the message your `submit` hook throws: say the sentence of the
   code there, with `resolveErrorMessage` and the catalogue of `@saasicat/core`, for
   `SUBSCRIPTION_CHANGED` — the page asks again — and for `SUBSCRIPTION_CONCLUDED_FROM_OFFER`, where
   the plan is changed on the plan page.

- **The persistence contract** (`@saasicat/persistence-testing`) checks 1 and 2 against a store that
  declares `transactions` and `pessimisticLocking`, in "a change of the subscription written on the
  caller's transaction", and the contract list in "a tenant's contracts are listed on the
  transaction that wrote one, and not beside it".
- **What does not take the lock**: the cancellation of an add-on takes no lock.
  The charges of a change follow once the lock is let go, as before; its contract is written under
  it, with the change ([a plan change and its contract are written on one
  transaction](#a-plan-change-and-its-contract-are-written-on-one-transaction)). The runs that make
  a scheduled change or a retirement's move on its date take the lock as well: [The runs on a date
  take the lock, and a conclusion ends only what it
  weighed](#the-runs-on-a-date-take-the-lock-and-a-conclusion-ends-only-what-it-weighed).
- **Requirement identifiers** you wrote down: `SC-BUN-088` supersedes `SC-BUN-086`, `SC-COMP-024`
  supersedes `SC-COMP-023`, and `SC-CHG-032` is new.
- **No codemod step**: on which transaction a store of yours writes, and what your page says, are
  yours to write; the constructor arguments need a value only your wiring has.

### The runs on a date take the lock, and a conclusion ends only what it weighed

A tenant on Standard had scheduled Business, which includes DMS, for 1 November, and booked DMS in
another tab as the run made the change. The run did not see the booking: DMS could run on beside
Business at 15 a month, and a tenant who moved DMS onto another version as the run ended it lost
that version. A retirement's move did the same. Now the run that makes a scheduled change,
`PendingPlanMaterializationService`, and the run that makes a retirement's move,
`RetirementMoveService`, take the lock on the subscription that an add-on booking and a change the
tenant asks for take — one tenant at a time, each on a transaction of its own — and write the change
or the move on it together with the add-ons it ends, each end only on the version read under the
lock (`SC-BUN-089`, `SC-BUN-090`). A run was shown to nobody, so it refuses nobody: where the
subscription, the add-ons running or the tenant's contracts running moved between its decision and
the lock, it decides again, at the moment the change takes effect; where they move before each of
`BOOKING_ATTEMPTS` decisions, nothing is written, the change stays due with the audit reason
`subscription-moved`, and the next run makes it. A scheduled change the subscriber has scheduled
anew or withdrawn since the run found it is not made as found, and the next run makes the one
scheduled then. What the lock compares includes the whole change the subscription schedules, so a
change scheduled anew in its rhythm or plan version alone moves it too — for a change the tenant
asks for, `409 SUBSCRIPTION_CHANGED`. And the conclusion of a checkout offer ends an add-on it
includes only on the version and with the switch it weighed it on (`SC-MKT-033`): one moved since
runs on, uncharged, and is answered as not ended.

| before                                                                                                            | after                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the runs that make a scheduled change and a retirement's move                                                     | decided, then written under the lock, one tenant at a time, with the add-ons they end; decided again where what they stood on moved, and left due with the reason `subscription-moved` after `BOOKING_ATTEMPTS` decisions |
| a run where an add-on cannot be read or ended                                                                     | nothing of the change or the move is written, and it stays due with the reason `add-ons-not-ended`; it is no longer written and then taken back                                                                           |
| a scheduled change the subscriber schedules anew or withdraws after the run found it                              | not made as found, nothing recorded; the next run makes the change scheduled then                                                                                                                                         |
| `SCHEDULED_PLAN_CHANGE_FAILED`, `PLAN_VERSION_RETIREMENT_MOVE_FAILED`                                             | `reason` `+ 'subscription-moved'`                                                                                                                                                                                         |
| `SubscriptionRecord` (`@saasicat/core`)                                                                           | `+ pendingBillingCycle?`, `pendingChangeVersionId?`, each a string or `null`: the rhythm and the plan version of the change scheduled, read by `findByTenantId` and `findByTenantIdLocked`                                |
| a change or an activation the tenant asks for, while the change scheduled is moved in its rhythm or version alone | `409 SUBSCRIPTION_CHANGED`, nothing written; a booking is decided again                                                                                                                                                   |
| `new PendingPlanMaterializationService(…)`, `new RetirementMoveService(…)`                                        | a last argument, `BookingLock`, required                                                                                                                                                                                  |
| `AddOnsAConclusionIncludes.addOns` (`@saasicat/nest/checkout-offer`)                                              | `AddOnAConclusionEnds[]`: `+ readOn?: BookingVersionRead`, where the booking stood as the conclusion weighed it                                                                                                           |
| `AddOnsToEndWithAConclusion` (`@saasicat/nest/billing`)                                                           | `+ readOn?: ReadonlyMap<string, BookingVersionRead>`, by booking id                                                                                                                                                       |
| an add-on a conclusion includes, moved onto another version or switch after it was weighed                        | runs on, uncharged, and is answered in `notEnded`; it is no longer ended                                                                                                                                                  |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, there is nothing to do.

1. **Where you implement `SubscriptionRepository` yourself**, put `pendingBillingCycle` and
   `pendingChangeVersionId` on the record `findByTenantId` and `findByTenantIdLocked` answer, as
   your store keeps them with the change scheduled, and `null` where nothing is scheduled or the
   change names no version. Left off, a change the subscriber schedules anew in its rhythm or plan
   version alone, between a run's decision and its lock, is made as the run found it, and the change
   scheduled then is lost with it. The compiler does not name a store that leaves them off, since
   both are optional; the persistence contract does.
2. **Where you construct `PendingPlanMaterializationService` or `RetirementMoveService` by hand**,
   pass a `BookingLock` as the last argument. Nest injects it; `TenantBillingModule` provides it.
3. **Where you conclude a checkout offer on a transaction of your own** and call
   `endTheAddOnsIncluded`, hand it `addOnsIncluded` as `conclude` answered it. Each add-on in it
   carries `readOn`, and the end is written only on it; where your code builds that answer itself,
   or serializes it, keep `readOn` as it was, with `pendingVersionEffectiveAt` a `Date`. An add-on
   without `readOn` ends wherever it stands.
4. **Where you read the audit log** of scheduled changes or retirement moves, read
   `reason: 'subscription-moved'` as a tenant whose subscription, add-ons or contracts kept moving
   while the run decided: nothing was written, and the next run makes the change.

- **The persistence contract** (`@saasicat/persistence-testing`) checks 1 in "the record of a
  subscription carries the whole change it schedules, read locked or not".
- **A `SubscriptionUsagePort` of your own** that leaves `pendingChangeVersionId` off the record it
  answers keeps working: the run makes a due change on the version its query found (`SC-CHG-033`).
  Answer it, as both shipped adapters do, and a change the subscriber schedules anew onto another
  version alone, after the run found it, is not made on the version found either. The shipped Prisma
  usage adapter answers the version as the row carries it: on a schema without the column it now
  answers nothing, where it answered `null`. A change the run leaves because it is no longer
  scheduled as found is said in its log, so a query and a usage adapter that disagree run after run
  can be seen.
- **What does not take the lock**: the cancellation of an add-on, and its end at once under a
  withdrawn feature.
- **Requirement identifiers** you wrote down: `SC-BUN-089` supersedes `SC-BUN-088`, `SC-BUN-090`
  supersedes `SC-BUN-084`, and `SC-MKT-033` supersedes `SC-MKT-032`; `SC-CHG-033` is new.
  `SC-MKT-036` supersedes `SC-MKT-033` in turn: it says as well what becomes of an add-on set to
  switch to another version, and nothing about it behaves differently.
- **No codemod step**: what your store puts on a record, the lock your wiring hands over and how
  your code carries an answer are yours to write.

### A conclusion reads what belongs to the tenant on its own transaction

Concluding a checkout offer failed with a server error on an installation whose database connection
refuses a query beside an open transaction, for every tenant: the conclusion asked for the
subscription, the reasons a tenant is held for, the end of its subscription and the contracts
running on a second connection. Where the connection answers such a query instead, without the
tenant, the conclusion was told there is nothing. Now everything the platform reads and writes of a
tenant while it has a transaction open runs on that transaction (`SC-COMP-025`): on one of its own,
and on the one you hand `conclude` as `tx`, from the first check on. A tenant, a subscription or an
offer you created on it before the call is seen.

| before                                                                                                 | after                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SubscriptionUsagePort.findForTenant(tenantId)`                                                        | `findForTenant(tenantId, tx?)`                                                                                                                                   |
| `TenantAccessHoldPort.listOpen(tenantId)`                                                              | `listOpen(tenantId, tx?)`                                                                                                                                        |
| `SubscriptionEndPort.listFor(subscriptionIds)`                                                         | `listFor(subscriptionIds, tx?)`                                                                                                                                  |
| `CheckoutOfferRepository.findById(id)`                                                                 | `findById(id, tx?)`                                                                                                                                              |
| `SubscriptionContractService.runningFrom(tenantId, at)`, `CheckoutOfferService.getById(id)`            | a last argument `tx?`                                                                                                                                            |
| `conclude` with `tx`, for an offer with a promo code                                                   | the code is checked on `tx`; holds of it past their expiry give their slots back there, and the codes and redemptions whose time has passed are left as they are |
| joining two subscribers after the preview changed, where a query beside an open transaction is refused | `409 SUBSCRIBER_JOIN_PREVIEW_CHANGED` with the new preview; it was a server error                                                                                |

The last of these checks — whether the tenant has a contract running already — is now made under
the lock on its subscription (`SC-MKT-034`). Two different offers concluded for one tenant at the
same moment, in two tabs, used to become two contracts, each billed; the second now waits for the
first and is refused with `409 CHECKOUT_OFFER_CONTRACT_IN_FORCE`.

With the shipped adapters, the one store left to you is the `CheckoutOfferRepository`, which no
adapter brings.

1. **Where you implement one of the four ports yourself**, take `tx` and run every statement of the
   method on it when it is given. The compiler does not name a store that leaves it off, since a
   method with fewer parameters fits; the persistence contract does.
2. **Where you override or wrap `SubscriptionContractRepository.list`**, hand on the `tx` it has
   always been given. The platform now relies on it to ask, on the transaction that writes a
   contract, whether one runs already.
3. **Where you bring a `TransactionRunner` of your own**, run at `READ COMMITTED`, PostgreSQL's
   default and what both shipped runners leave a transaction at. At a higher level, a contract
   committed since the transaction began is not seen, and the last check before a first contract is
   written finds none.
4. **Where you implement `PromoCodeHoldRepository` yourself**, lock the code's row in `expireDue` no
   further than an update of `heldCount` does, not with `FOR UPDATE`: the attempt at the code is
   recorded beside the transaction, in a row that refers to the code, and would wait for it.

- **The persistence contract** (`@saasicat/persistence-testing`) checks 1 for each of the four
  ports, 2 in "a tenant's contracts are listed on the transaction that wrote one", and 3 in "a list
  on a transaction sees a contract another one committed since it began".
- **What is written beside a transaction of yours**, and stays where you roll back: the attempt at
  the offer's promo code, and the audit entry `SUBSCRIPTION_RETURNED` of a tenant the conclusion
  took back.
- **Requirement identifiers** you wrote down: `SC-MKT-034` supersedes `SC-MKT-028`; `SC-COMP-025`
  is new.
- **No codemod step**: on which transaction a store of yours reads is yours to write.

### A version switch leaves an add-on that ended as it is

A tenant who took a newer version of an add-on a moment after another tab had booked Premium, which
includes it, was shown a server error: the add-on had ended, but the switch moved it all the same,
and no contract could be written for it. In a trial, where a switch writes no contract, the add-on
stood ended and on the new version. Now a switch — taken at once, taken for the end of the term, the
early one to a retirement's replacement, and the run that makes one at the end of a term — moves the
booking only while its cancellation stands as it was read (`SC-BUN-091`). An add-on that ended stays
ended, its credit stands, and the tenant is told that the offer has changed.

And the contract of a booking, of the cancellation of an add-on or of an activation is composed after
the contract in force was read, and again where another writer replaced that one first
(`SC-CHG-056`). It used to be composed once, before: written at the second attempt, it could bring
back an add-on that had ended in between.

| before                                                                                                               | after                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SubscriptionBundleRepository.moveToVersion(id, from, to)`                                                           | a last argument `options?: { whileCancellation?: BookingCancellationRead }`, a condition of the write                                                               |
| `SubscriptionBundleRepository.scheduleVersion(id, { from, to, effectiveAt, agreement })`                             | `+ whileCancellation?: BookingCancellationRead`, a condition of the write                                                                                           |
| a newer version taken for an add-on that ended since the page was read                                               | `409 BUNDLE_VERSION_OFFER_CHANGED` with `offer: null`; it was a server error, and in a trial it went through                                                        |
| the same, for an add-on whose cancellation moved since, while the version is still offered                           | `409 SUBSCRIPTION_CHANGED`, and the version can be taken again                                                                                                      |
| the early switch to a retirement's replacement, for an add-on whose cancellation moved since it was read             | `409 SUBSCRIPTION_CHANGED`                                                                                                                                          |
| the run that makes a switch, for an add-on that ended while it ran                                                   | left to the next run, which clears it as `BUNDLE_VERSION_SWITCH_LAPSED`; no `BUNDLE_VERSION_SWITCH_FAILED`                                                          |
| a contract written after its step, whose predecessor another writer replaced first                                   | composed again from the plan bound and the add-ons running by then; where the subscription is on another plan by then, an error that names both and nothing written |
| `SubscriptionContractService.replaceActiveContract` where the contract in force moves between its read and its write | `409 SUBSCRIPTION_CONTRACT_CHANGED`, nothing written; it used to try once more with the same contract                                                               |
| `@saasicat/core`                                                                                                     | `+ BookingCancellationRead`, `cancellationStandsAsRead(booking, read)`                                                                                              |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, there is nothing to do.

1. **Where you implement `SubscriptionBundleRepository` yourself**, hold `moveToVersion` and
   `scheduleVersion` to `whileCancellation`: write only while the booking's `canceledAt` and
   `canceledEffectiveAt` are both the ones it names, `null` where it names `null`, in the same
   statement, and answer `null` otherwise. Without it, write whatever the cancellation is. The
   compiler does not name a store that leaves it off; the persistence contract does. A store that
   ignores it moves a booking that ended just as a run made the switch taken for the end of its
   term.
2. **Where you call `replaceActiveContract`**, answer `SUBSCRIPTION_CONTRACT_CHANGED` by deciding
   again: read the contract in force, compose yours beside it, and call it again.

- **The persistence contract** (`@saasicat/persistence-testing`) checks 1 in "a version switch
  written for the cancellation a booking was read with".
- **Requirement identifiers** you wrote down: `SC-BUN-091` and `SC-CHG-038` are new.
- **No codemod step**: the condition your store writes under is yours to write.

### A tenant's page follows what it did, and says why a request failed

After a tenant had taken its subscription out again, only the banner heard of it: the plan page went
on showing the ended one. Now everything on the page that shows what a change moves reads again by
itself (`SC-UI-030`). A request that failed showed what the failing side had sent, down to the page
of a proxy; it shows a sentence of the catalogue now. And a tenant whose old contract still runs is
told so before it confirms (`SC-CANC-036`).

| before                                                                                  | after                                                                                                                                                            |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                     | `+ requestFailed`, `shownMayBeOutdated`                                                                                                                          |
| `PlanChangeWizardI18n` (`@saasicat/ui-vue-tenant`)                                      | `+ requestFailed`                                                                                                                                                |
| `useTenantBilling()`: `addBundle`, `cancelBundle`, `reactivateBundle`                   | read the usage again too, not the add-ons alone                                                                                                                  |
| `useTenantBilling()`: a change went through and `GET billing/usage` then fails          | `usage` and the add-ons stay as they were read, with the reason in `error`; `usage` was `null`. `reload()` itself still clears it                                |
| what `useTenantBilling()` throws                                                        | an `AdminError` with `status`, `code` and `body`, for an answer that is not JSON too; its `message` names the request and is not for a tenant                    |
| `GET billing/access` for a tenant that cannot come back although its subscription ended | `+ returnRefusal`, the reason                                                                                                                                    |
| a return while a contract of the tenant still runs                                      | `409 TENANT_RETURN_CONTRACT_STILL_RUNNING` with `params.contractId`, from the preview too; `409 SUBSCRIPTION_CONTRACT_CHANGED` only for one written at that time |
| `SubscriptionReturnRefusal` (`@saasicat/core`)                                          | `+ 'contract-still-running'`                                                                                                                                     |
| `SubscriptionReturnSource` (`@saasicat/nest`)                                           | `+ contractStillRuns(tenantId, now)`                                                                                                                             |
| `@saasicat/ui-vue`                                                                      | `+ onTenantAccessChanged(listener)`, which answers how to stop it; `announceTenantAccessChanged` tells every part of the page                                    |

Mounted as shipped, the tenant's pages need nothing.

1. **Where you write `TenantPlanSectionI18n` or `PlanChangeWizardI18n` whole**, add the new keys; the
   compiler names them. `defaultTenantPlanSectionI18n` carries them in German and English.
2. **Where your application keeps a store of its own** of what the tenant may use, register once at
   its start: `onTenantAccessChanged(() => store.load())`. It is not called for what the platform's
   `useEntitlement` and `useTenantManifest` hold, which read again by themselves.
3. **Where you called `reload()`** after `addBundle`, `cancelBundle` or `reactivateBundle`, drop the
   call: the usage is read by then.
4. **Where you show `error` of `useTenantBilling` yourself**, show it beside a `usage` that still
   stands as "this may be out of date", not as a change that failed: the change went through.
5. **Where you show the message of an error it threw**, build the sentence from `code` with the
   catalogue, and one of your own where there is none.

- **`PlanChangeWizard` mounted by hand**: an `Error` your `previewPlanChange` or `changePlan` throws
  in words of its own is shown in them, as before; a request that failed is said by the catalogue.
  An error with an HTTP `status` counts as such a request, whatever its text: throw one without a
  status where the tenant should read your sentence, or the server's `code` in its `body`.
- **Requirement identifiers** you wrote down: `SC-UI-030`, `SC-UI-031` and `SC-CANC-036` are new.
- **No codemod step**: the texts and the store are yours to write.

### A pilot and a suspended tenant are not deleted on their day, and the operator deletes by hand

**This changes what happens to your tenants.** A tenant whose subscription was a pilot, and one the
operator had suspended, was deleted on its deletion day like any other. Now the platform holds both
deletions itself, on the day and after it for as long as the pilot or the suspension lasts, and the
deletion of a tenant of which it cannot tell whether its subscription is a pilot (`SC-PRIV-030`).
Your application writes nothing for it. While the platform holds a deletion, the tenant is reminded
of nothing and told no deletion day (`SC-CANC-037`, `SC-CANC-038`), and a held pilot can still come
back after the day (`SC-CANC-039`). Once the hold falls away after the day — the pilot's mark taken
off, the suspension lifted — the next run deletes the tenant without another reminder. A suspension
your application keeps itself, a flag of its own or a sign-in it blocks, holds nothing: only the
operator's suspension through the platform does.

New beside it: the operator deletes a tenant with their own hand — before its day for a legal
reason, or after it where only the platform holds it — from the tenant's page or the command line
(`SC-ADM-019`, `SC-ADM-061`); resumes on the command line a deletion halted over a lost commercial
record (`SC-PRIV-031`); and reads in the subscriber's record who moved a deletion off its day and why
(`SC-PRIV-029`, `SC-ADM-063`). How each works:
[What happens on the day](wire-the-backend.md#what-happens-on-the-day) and
[Deleting a tenant with the operator's own hand](wire-the-backend.md#deleting-a-tenant-with-the-operators-own-hand).

| before                                                                                                                                              | after                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the deletion day of a pilot, of a suspended tenant, of one whose subscription cannot be read                                                        | the run holds it, begins nothing, says so in the server log once a day, and keeps a pilot or a suspension it found with the end (`SubscriptionEnd.deletionHeld`); no reminder, no day told     |
| a held pilot from its deletion day on                                                                                                               | can come back; `409 TENANT_RETURN_DELETION_DAY_REACHED` is for everybody else                                                                                                                  |
| `GET billing/access`, a reason `ended`                                                                                                              | `+ deletionHeld`; `readOnlyUntil`, `deletesOn` and `deletionDue` are `null` while it is `true`                                                                                                 |
| the return's preview and its refusal                                                                                                                | `deletesOn` is `null`, and `params.deletesOn` left out, while the platform holds the deletion                                                                                                  |
| `expectedDeletesOn: null` on `POST billing/subscription/return`                                                                                     | "the page showed no day", compared; leaving the field out still compares nothing                                                                                                               |
| `TENANT_RETURN_DELETION_DAY_CHANGED`                                                                                                                | its sentence names no day                                                                                                                                                                      |
| a return after the day where the pilot cannot be read                                                                                               | `403 TENANT_READ_ONLY`                                                                                                                                                                         |
| a deletion halted over the commercial record                                                                                                        | goes on with `<app> tenants resume-deletion <tenant-id>`, where it stayed halted                                                                                                               |
| `SubscriptionEndPort`                                                                                                                               | `+ recordDeletionHeld(endId, held, tx?)`; `SubscriptionEnd` `+ deletionHeld`                                                                                                                   |
| `TenantDeletionRecordPort`                                                                                                                          | `+ resume(id, haltedAt, at, accepted, tx?)`; `claim` answers `null` for a halted record; `TenantDeletionRecord` `+ heldPastDay`, `byOperator`, `resumptions`                                   |
| `SubscriptionUsagePort.listByIds`                                                                                                                   | required at start wherever tenants are served                                                                                                                                                  |
| `DeletionHoldInputs` (`@saasicat/core`)                                                                                                             | `+ isPilot: boolean \| null`, `suspended: boolean`, both required                                                                                                                              |
| `TenantDeletionHalt`, and the `reason` of `TenantDeletionHaltReason` and `TenantDeletionHeldBeforeBeginning` (`@saasicat/core`)                     | `+ 'pilot'`, `'suspended'`, `'pilot-unknown'`; `TENANT_DELETION_HALTS` lists them all                                                                                                          |
| `TenantAccessReasonView` (`@saasicat/core`)                                                                                                         | `+ deletionHeld: boolean \| null`, required                                                                                                                                                    |
| `SubscriptionReturnInput` (`@saasicat/core`)                                                                                                        | `+ isPilot: boolean \| null`, required                                                                                                                                                         |
| `SubscriptionReturnRefusal` (`@saasicat/core`)                                                                                                      | `+ 'pilot-unknown'`                                                                                                                                                                            |
| `AdminTenantDeletionRecord` (`@saasicat/core`)                                                                                                      | `+ byOperator`, `heldPastDay` with `fromDays`, `resumptions`, all required                                                                                                                     |
| `TENANT_DELETION_ERROR_CODES` (`@saasicat/core`)                                                                                                    | twenty codes, from `TENANT_DELETION_NO_END` to `TENANT_DELETION_LOSS_REASON_REQUIRED`, with their sentences in German and English                                                              |
| the manifest                                                                                                                                        | `+ deletions.deleteNow` beside `deletions.read`                                                                                                                                                |
| the audit log                                                                                                                                       | `+ TENANT_DELETION_BROUGHT_FORWARD`, `TENANT_DELETION_RELEASED`, `TENANT_DELETION_RESUMED`                                                                                                     |
| `new TenantDeletionService(…)`, `DeletionReminderService`, `TenantDeletionReadingService`, `TenantDataExportService`, `TenantExportDeliveryService` | the `SubscriptionUsagePort` as one more argument, injected as `SUBSCRIPTION_USAGE_PORT_TOKEN`                                                                                                  |
| `TenantAccessModule.forRoot(…)`                                                                                                                     | `+ transactionRunner?`                                                                                                                                                                         |
| a platform command refused with a coded `503`                                                                                                       | exit code 4; it was thrown on                                                                                                                                                                  |
| `AdminConfirmDialog` (`@saasicat/ui-vue`)                                                                                                           | the name typed is compared as the server compares it (`typedNameMatches`); `confirm(typed)`; `confirm: null` disables confirming; resolving `null` keeps the dialog open and announces nothing |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                                                                                 | `- returnDeletionLiftedUndated`                                                                                                                                                                |
| `ReturnTermsLines.deletion` (`@saasicat/ui-vue-tenant`)                                                                                             | `string \| null`                                                                                                                                                                               |

1. **Adopt the changed `prisma-fragments/29-subscription-end.prisma` and
   `33-subscriber-tenant-deletion.prisma`** — two columns on the end, five on the record, and the
   model `SubscriberTenantDeletionResumption` with the record's `resumptions` — and run the
   migration once, after `1.0-subscription-ends-are-kept` and `1.0-a-tenant-deletion-is-recorded`
   and before `db push` where you use one:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-the-deletion-record-says-what-moved-its-day.postgres.sql
    ```

    It adds the columns, empty on every row there is, the table and their checks, in one
    transaction, and is safe to run twice. `saasicat schema check --serves-tenants` refuses a schema
    without the new model.

2. **Where you implement `SubscriptionEndPort` yourself**, answer `deletionHeld` on every end, `null`
   where nothing is kept, and add `recordDeletionHeld(endId, held, tx?)`: it keeps `held` only where
   nothing is kept yet and the end is not lifted, and answers whether it wrote. The first hold found
   is the one the record carries.
3. **Where you implement `TenantDeletionRecordPort` yourself**, keep `heldPastDay` and `byOperator`
   as `begin` hands them over and answer them, `null` where none was given, with `resumptions`, and
   add `resume(id, haltedAt, at, accepted, tx?)`: it takes the halt away, appends the resumption
   with the loss accepted where one is, and answers `false`, changing nothing, where the record is
   not halted, is closed or is not there, and where its `lastFailure.at` is not `haltedAt` to the
   millisecond: a run halted it again since the operator looked. `claim` answers `null` for a
   halted record, so no run that read it before the halt works on it;
   `recordFailure(id, failure, null)` leaves a halt kept as it is.
4. **Where you implement `SubscriptionUsagePort` yourself**, give it `listByIds`. The start refuses
   a port without it where tenants are served: "The SubscriptionUsagePort has no `listByIds`: the
   platform cannot tell whether a tenant due for deletion is a pilot, which it must not delete." It
   answers `isPilot` as stored, as `findForTenant` does, and keeps answering the subscription of an
   ended tenant until the tenant is deleted: one it no longer has holds the deletion as not known.
5. **Where your application ends a pilot**, take the mark off there, in `within` of a checkout offer
   that takes a pilot back too. A mark left standing keeps the pilot's entitlements and holds its
   next deletion. **Where it suspends a tenant in a way of its own**, record the suspension through
   the platform instead, or that tenant is deleted on its day.
6. **Where you wire `TenantDeletionAdminModule` by hand**, its `imports` bring
   `TenantOperatorDeletionService` into scope as well — the `TenantBillingModule` you built with
   `subscriptionEnds` provides it —, and the second factor has to be visible, as `SaaSiCatModule`
   provides it; otherwise it does not start. **Where you wire `TenantAccessModule` by hand** in an
   installation that deletes tenants, pass `transactionRunner`, the runner of the same database: a
   suspension and the beginning of a deletion then exclude each other.
7. **Where your CLI module lists the platform's commands**, register `TenantDeleteNowCliFlow`,
   `TenantResumeDeletionCliFlow`, `TenantsCommands`, `TenantsDeleteNowCommand` and
   `TenantsResumeDeletionCommand` from `@saasicat/cli`
   ([Extend your CLI](extend-your-cli.md)). A deletion halted over the commercial record goes on
   only through `tenants resume-deletion`. **Where a script branches on their exit codes**, read 4
   as a refusal with a code and a `503`: something the platform asked did not answer.
8. **Where you `switch` exhaustively** over `TenantDeletionHalt`, the `reason` of
   `TenantDeletionHaltReason` or `TenantDeletionHeldBeforeBeginning`, or `SubscriptionReturnRefusal`,
   add the new cases;
   **where you build** `DeletionHoldInputs`, `TenantAccessReasonView`, `SubscriptionReturnInput` or
   `AdminTenantDeletionRecord` yourself, fill the new fields. The compiler names each.
9. **Where you write the platform's error messages whole**, add the twenty codes, and drop
   `{deletesOn}` from your sentence for `TENANT_RETURN_DELETION_DAY_CHANGED`.
10. **Where a return page of your own** sends `expectedDeletesOn`, send the preview's `deletesOn` as
    it came, `null` included.
11. **Where you mount `AdminConfirmDialog`**, take the typed text as the argument of `confirm` where
    you need it, pass `confirm: null` while there is nothing to confirm, and resolve `null` where the
    operator stepped back from a further step. A name that matched trimmed and character for
    character still matches.
12. **Where you set `returnDeletionLiftedUndated`** in `TenantPlanSectionI18n`, delete the line: a
    held pilot that comes back reads nothing of a deletion it was never told of. Where you override
    `tenants.detail.deletion.reasons['commercial-record-lost']` or `commercialRecordLostNoStore` in
    the administration's messages, name the command and its `{tenantId}` as they do now.

- **Deploy knowing** that from the first run on every pilot and every suspended tenant whose
  deletion day has come stays, named in the server log once a day with the command that deletes it
  all the same. Decide for each whether it goes: take the pilot's mark off, lift the suspension, or
  delete it with your own hand.
- **The persistence contract** (`@saasicat/persistence-testing`) checks 2 in "what held a deletion
  past its day is kept with the end", and 3 in "a deletion halted for a lost commercial record".
- **A tenant page of your own** finds `deletions.deleteNow` in the manifest and may offer the
  operator's deletion through the two routes; one that offers none leaves the command line.
- **The published section [A tenant comes back before its deletion day](#a-tenant-comes-back-before-its-deletion-day)**
  holds with this one: a held pilot comes back after the day too.
- **Requirement identifiers** you wrote down: `SC-PRIV-029` supersedes `SC-PRIV-023`, `SC-CANC-037`
  supersedes `SC-CANC-033`, `SC-CANC-038` supersedes `SC-CANC-022`, `SC-CANC-039` supersedes
  `SC-CANC-034`, `SC-ADM-062` supersedes `SC-ADM-060`, and `SC-ADM-063` supersedes `SC-ADM-058`;
  `SC-PRIV-030`, `SC-PRIV-031` and `SC-ADM-061` are new; `SC-ADM-006` is withdrawn, since
  `SC-ADM-020` covers it.
- **No codemod step**: your stores, where your application ends a pilot and the commands it
  registers are yours to write.

### A contract ends where its subscription ends, whichever end is written last

A tenant cancelled for 31 October while the operator ended the same subscription at once on
15 October. Where the cancellation ended the contract after the end at once had, it put it back to
31 October: the subscription ended on the 15th, its contract on the 31st, and the file no longer
said when the agreement ended. Now the platform ends a contract where the subscription ends as it
stands when the contract is written (`SC-CANC-018`): it reads the end under the lock on the
subscription that a booking and a change of plan take, and ends the contract in force then on the
same transaction. A cancellation, an end at once and the end of a trial write the end into the
subscription row, which waits for that lock, so whichever end is written last is the one the
contract takes. The platform only ever brings a contract's end forward: a contract that already ends
on or before the end it reads is left as it is. An end your application moves later is written into
the contract with `terminate`, as a route that moves the subscription's end later does; a later call
of the platform reads that end and leaves the contract there.

| before                                                        | after                                                                                                                                 |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `ContractFreezePort.endOnCancellation(tenantId, effectiveAt)` | the platform ends the contract where the subscription ends under the lock; `effectiveAt` is that end unless another was written since |
| a subscription that records no end when the contract is ended | its contract runs on (before: it ended at `effectiveAt`)                                                                              |
| `SubscriptionContractRepository.terminate(contractId, data)`  | `terminate(contractId, data, tx?)`                                                                                                    |
| `SubscriptionContractService`                                 | `+ terminateAsRead(contract, data, tx?)`; `findActiveByTenantId(tenantId, asOf?, tx?)`                                                |
| `BookingLock`                                                 | `+ writeAsItStands(tenantId, write)`: writes from the subscription as read under the lock, decides nothing again                      |
| `new SubscriptionContractFreezeService(…)`                    | a last argument, `BookingLock`, required                                                                                              |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, there is nothing to do.

1. **Where you implement `SubscriptionContractRepository` yourself**, take `tx` in `terminate` and
   run the write, and the read of the lines it answers, on it when it is given. The compiler does
   not name a store that leaves it off, since a method with fewer parameters fits; the persistence
   contract does.
2. **Where you call `endOnCancellation` yourself**, write the end into the subscription first. Called
   before, it reads the end as it stood, and ends the contract there or not at all.
3. **Where you construct `SubscriptionContractFreezeService` by hand**, pass a `BookingLock` as the
   last argument. Nest injects it; `TenantBillingModule` provides it.

- **The persistence contract** (`@saasicat/persistence-testing`) checks 1 in "a contract ended on a
  transaction is undone with it, and seen ended on it".
- **What does not change**: `terminate` moves an end earlier or later, as before, and your own
  route that moves the end later — to the end of a quarter — keeps doing so.
- **No codemod step**: on which transaction a store of yours writes, and where your code ends a
  subscription, are yours to write.

### A cancelled invoice takes back what was credited or set off of its period

A customer paid 49 for April, ended at once on 20 April and was credited 17.97 for the days left.
The operator then cancelled the April invoice in full, because nothing of it had been owed: the 49
went back to the customer, and the 17.97 stayed with them as well. Now the cancellation takes back
what it leaves a rest too high by, in its own transaction, whether the rest was credited or set off
against the year an upgrade opened, and whether the invoice is cancelled in full, in part or again
(`SC-PRIC-119`). The operator sees each amount before confirming, and the next invoice run issues it.
How it works: [What else a cancellation moves](wire-the-backend.md#what-else-a-cancellation-moves).

| before                                                  | after                                                                                                                     |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `SubscriberLedgerRepository`                            | `+ holdAccount(subscriberId, tx): Promise<void>`, required                                                                |
| `SubscriberChargeOrigin`                                | `+ 'restTakenBack'`                                                                                                       |
| the preview and the answer of an invoice's cancellation | `+ accountMoves`, each with `title`, `origin`, `source`, `periodFrom`, `periodUntil`, `amountNet`; `+ accountEntries`     |
| the audit entry `SUBSCRIPTION_INVOICE_CANCELLED`        | `+ accountMoves`, each with `id`, `origin`, `source`, `amountNet`                                                         |
| a reduction too high after a cancellation               | taken back by the cancellation (before: by the next run of the account, which after an end need not come)                 |
| `SubscriberChargeService.recordDueCharges`              | writes in a transaction of its own, in which it locks the subscriber's row, wherever a transaction runner is bound        |
| `new SubscriberChargeService(…)`                        | a last argument, the transaction runner, optional; without it a run takes no turn with a cancellation                     |
| `new InvoiceCancellationService(…)`                     | a last argument, `SubscriberChargeService`, optional; without it a cancellation moves the rests and leaves the reductions |

With the shipped adapters, composed through `SaaSiCatModule.forRoot`, there is nothing to run: the
new origin is text in a column that holds text.

1. **Where you implement `SubscriberLedgerRepository` yourself**, add `holdAccount`: lock the
   subscriber's row on `tx` until it ends, as `SELECT id FROM subscribers WHERE id = … FOR NO KEY
UPDATE` does. A second caller waits; an entry, an invoice or a payment that refers to the
   subscriber does not; a subscriber that is not there is no error. A class that extends a shipped
   adapter has it.
2. **Where you call `recordDueCharges` inside a transaction of your own** that has written or locked
   the subscriber's row, call it after that transaction: it would wait for a row you hold, and you
   for it.
3. **Where code of yours reads the journal's origins**, add `restTakenBack`: an amount charged again
   because the rest it belongs to was credited or set off too high. Its `sourceRef` is the cancelled
   invoice and the entry it moves. A `credit` may now name the same two.
4. **Where an invoice renderer or an export of yours words a line by its origin**, word
   `restTakenBack` as well. The shipped renderer prints the line's title and days.

- **An older version does not read the new origin**: it refuses an account or an invoice that holds
  `restTakenBack`. When you may cancel again, and when there is no going back:
  [Switching every instance over](#switching-every-instance-over).
- **What is not corrected by itself**: a cancellation made before this version took nothing back, and
  a later one of the same period moves only what it changes itself. Where a credit of such a period
  is still to be paid out, pay what the period's invoices leave of it.
- **The persistence contract** (`@saasicat/persistence-testing`) checks 1, beginning with "the turn
  of one account is held until its transaction ends", against a store that declares `transactions`
  and `pessimisticLocking`.
- **Requirement identifiers** you wrote down: `SC-PRIC-119` is new; none is superseded.
- **No codemod step**: how a store of yours locks a row, and where your code calls the account, are
  yours to write.

### A returning tenant reads what its first invoice asks

A tenant had paid 49.00 for October, ended on the 14th and came back on the 15th on a plan at 59.00.
The page said 59.00, and the invoice asked 32.13: the unused rest of October, 26.87, had been set
off. Another came back on a plan at 19.00, and the 7.87 its rest was higher by was gone without a
word. Now the terms of coming back name the amount, the rest and its days (`SC-PRIC-152`), and a
lower plan or a shorter rhythm waits for the period already charged to end (`SC-PRIC-121`). A
checkout offer read and concluded for such a tenant follows the same rules, and the preview of a
plan change names what it moves on the contract it leaves (`SC-PRIC-124`). How it works:
[What the first invoice of a return asks](wire-the-backend.md#what-the-first-invoice-of-a-return-asks).

| before                                                                            | after                                                                                                                                                                                                   |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST billing/subscription/return/preview`                                        | `+ dueNet`, `proration`, `earlierContractNet`, `dueGross`                                                                                                                                               |
| `POST billing/subscription/return`                                                | `+ expectedDueNet?`; `409 TENANT_RETURN_DUE_CHANGED` with `preview` where it no longer applies                                                                                                          |
| a lower plan or a shorter rhythm inside a period charged, by a return or an offer | `409 TENANT_RETURN_CHARGED_PERIOD_RUNS` with `params.availableFrom` (before: concluded, and what the rest was higher by was lost)                                                                       |
| the first charge of a return                                                      | written in the return's transaction, which holds the subscriber's row; where it cannot be written, the return is not made either (before: charged afterwards, or by the next run)                       |
| a change between two plans that are not marketed                                  | the later one in the catalogue is the higher one, so a change to it starts at once (before: always a lower plan, at the end of the term)                                                                |
| `CheckoutOfferService.addOnsBesideFor` for such a tenant                          | `dueNet` less the rest; `+ proration`, `earlierContractNet`, and `tax` and `dueGross` while the period runs; refuses as `conclude` does                                                                 |
| `POST billing/plan/preview`                                                       | `+ earlierContractNet`                                                                                                                                                                                  |
| a discount code of a subscription that ended, after a return                      | gone with its agreement (before: where the new subscription began at the moment the old one ended it went on month by month, and a year took what was left of it)                                       |
| a code on a first invoice a rest is set off against                               | takes off at most what the rest leaves (before: the invoice could fall below nothing)                                                                                                                   |
| `SubscriptionBundleRepository.listBySubscription(subscriptionId)`                 | `listBySubscription(subscriptionId, tx?)`                                                                                                                                                               |
| `SubscriptionNoticeRepository.listForSubscription(subscriptionId)`                | `listForSubscription(subscriptionId, tx?)`                                                                                                                                                              |
| `FeatureWithdrawalRepository.list()`                                              | `list(tx?)`                                                                                                                                                                                             |
| `PlatformErrorCode`                                                               | `+ TENANT_RETURN_CHARGED_PERIOD_RUNS`, `TENANT_RETURN_DUE_CHANGED`                                                                                                                                      |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                               | `+ returnSetOff`, `returnSetOffCoversAll`, `returnSetOffExcessLapses`, `returnEarlierContractCharged`, `returnEarlierContractCredited`, `wizardEarlierContractCharged`, `wizardEarlierContractCredited` |
| `PlanChangeWizardI18n`                                                            | `+ earlierContractCharged`, `earlierContractCredited`                                                                                                                                                   |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters and pages, there is nothing to
do, unless your application concludes checkout offers for tenants that come back.

1. **Where you conclude checkout offers**, handle `409 TENANT_RETURN_CHARGED_PERIOD_RUNS`, which
   `conclude` may now answer for a tenant whose subscription ended inside a period already charged.
   The offer stays open; say the day in `params.availableFrom`. A sign-up has no such period.
2. **Where `within` opens the billing window itself**, open the one the offer was read with:
   `initialPeriodWindow(startedAt, cycle, timeZone)` from the moment the contract takes effect.
3. **Where a checkout page of yours shows an offer's price to a returning tenant**, show `dueNet`
   with `proration`, and `earlierContractNet` where it is not `null`.
4. **Where a return page of your own** sends the confirmation, send the preview's `dueNet` as
   `expectedDueNet` as it came, `null` included, and on `TENANT_RETURN_DUE_CHANGED` show `preview`
   and ask again. Left out, nothing is compared.
5. **Where you implement one of the three repositories above, or override one of these methods in a
   class that extends a shipped adapter**, take `tx` and read on it when it is given. The compiler
   does not name a method that leaves it off, since one with fewer parameters fits; the read then
   runs beside the transaction, sees an older account, and is refused in an application that
   confines a request to its transaction.
6. **Where you write one of the catalogues above whole**, add the new keys; the compiler names them.

- **The persistence contract** (`@saasicat/persistence-testing`) checks 5 for all three, against a
  store that declares `transactions`.
- **What does not change**: what is set off, and that a rest is neither refunded nor carried on. A
  discount of the new agreement applies from its first period, and a plan change keeps a running
  code. What was booked before stands; nothing is booked against it.
- **No codemod step**: how your pages say an amount and what your stores read on are yours to write.
- **Requirement identifiers** you wrote down: `SC-PRIC-120`, `SC-PRIC-121`, `SC-PRIC-123` and
  `SC-PRIC-124` are new, and `SC-PRIC-122` supersedes `SC-PRIC-111`.

### An invoice nobody will pay is written off

A tenant was deleted with an invoice of 59.00 unpaid. Its subscriber kept its invoice email, its
address and its card for as long as the invoice stood open, the invoice stood among the open items,
and the only way to close it was to cancel it, which says the invoice was wrong. Now the operator
writes off what such an invoice still owes, once the subscriber has no live tenant: an entry of its
own with the day, the amount and the reason, the invoice left as it was issued (`SC-PRIC-125`,
`SC-ADM-064`). What stands written off is no longer collected, offered for payment, counted among
the open items or held against the subscriber's data, and an invoice of which something stands
written off is not cancelled. Money that comes for the invoice after all takes back as much of the
write-off as it brings beyond what is still pursued. Where you join returning customers, the join
takes the write-offs of the earlier subscriber back, unless the operator keeps one with a reason
(`SC-ADM-065`), and the invoice is owed and collected again. The export for the tax advisor lists
every entry (`SC-ADM-068`). How it works:
[Writing off an invoice](wire-the-backend.md#writing-off-an-invoice).

| before                                                                                                      | after                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prisma-fragments/24-subscriber-payments.prisma`                                                            | `+ SubscriptionInvoiceWriteOff`, with its relations on `SubscriptionInvoice` (`20-subscription-invoice.prisma`) and `SubscriptionInvoiceSettlement`                                                                                                                                                                                                                                                                                                                                                   |
| `prisma-fragments/27-subscriber-join.prisma`                                                                | `SubscriberJoin` `+ keptWriteOffs`, a JSON column, `[]` by default                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `SubscriberPaymentRepository`                                                                               | `+ recordWriteOffEntry(entry, tx)`, `+ listWriteOffs(invoiceIds, tx?)`, both required; `listOpenInvoices` and `openItemTotals` read what is still pursued; `owedBy` and `owedByInvoices` still read what money can settle                                                                                                                                                                                                                                                                             |
| `SubscriberPaymentMethodRepository`                                                                         | `completeSetup` holds the subscriber `FOR UPDATE` before it writes the setup                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `recordPayout` of `SubscriberPaymentRepository`, `NewSubscriberPayout` (`@saasicat/core`)                   | `+ subscriberId`, required: the subscriber whose record the payout is recorded from; `+ { outcome: 'another-subscriber' }`, nothing written, where the credit is another's once held                                                                                                                                                                                                                                                                                                                  |
| `POST admin/subscribers/:id/credits/:creditId/payouts`                                                      | `409 SUBSCRIBER_JOINED` where the subscriber was joined into another, before its record was read or while the payout waited for the credit                                                                                                                                                                                                                                                                                                                                                            |
| `TenantBillingModule.forRoot`                                                                               | `+ subscriberJoinRepository`, optional; `SaaSiCatModule` passes it where `subscriberJoins` is on                                                                                                                                                                                                                                                                                                                                                                                                      |
| the exports of `SaaSiCatModule`                                                                             | `+ SubscriberJoinService`, where `subscriberJoins` is on: a command line that imports the module can register `subscribers join`                                                                                                                                                                                                                                                                                                                                                                      |
| `SubscriberJoinRepository`                                                                                  | `hold` takes its locks in the order step 2 names and answers `writtenOff` and `writtenOffMoving`, both required; `join` takes back `plan.takenBack` by an entry each, on `SubscriberJoinWrite.joinedOn`, and keeps `plan.keptWrittenOff`                                                                                                                                                                                                                                                              |
| `POST admin/subscribers/:id/join`                                                                           | `+ keepWrittenOff: { invoiceId, reason }[]`, judged by the join; `422 SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE`, `…_KEEP_INVOICE_TWICE`, `…_KEEP_REASON_INVALID`                                                                                                                                                                                                                                                                                                                                          |
| `409 SUBSCRIBER_JOIN_PREVIEW_CHANGED` of `POST admin/subscribers/:id/join`                                  | the preview as it stands now is `preview` beside `code`, as every refusal of a changed preview carries it (`AdminSubscriberJoinPreviewChanged` in `@saasicat/core`); it was `params.preview`                                                                                                                                                                                                                                                                                                          |
| `AdminSubscriberJoinPreview` (`@saasicat/core`), `POST admin/subscribers/:id/join/preview`                  | `+ writtenOff`, `+ writtenOffMoving`: `AdminSubscriberJoinWrittenOff[]`, required                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `<app> subscribers join` (`@saasicat/cli`)                                                                  | `+ --keep-written-off <number>="<reason>"`, repeated for several; the preview names each invoice written off and whether the join takes it back or keeps it                                                                                                                                                                                                                                                                                                                                           |
| `SubscriberJoinInput` (`@saasicat/ui-vue`), `subscribersResource.join`                                      | `+ keepWrittenOff: SubscriberJoinKeep[]`, required: `[]` keeps nothing written off                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `SubscriberJoin.join` (`useSubscriberJoin`, `@saasicat/ui-vue`)                                             | `+ shown?: (preview) => void`, handed the preview `SUBSCRIBER_JOIN_PREVIEW_CHANGED` carries; it rejects saying so                                                                                                                                                                                                                                                                                                                                                                                     |
| `SaMessages` (`@saasicat/ui-vue`)                                                                           | `+ subscribers.join.writtenOff`, `+ subscribers.join.previewChanged`, and in `subscribers.payments` `+ paymentWrittenOff`, `entryWrittenOff`, `entryTakenBack`, `writeOffEntries`, `occasion`, `writeOff`, `writeOffInvoice`, `mfaWriteOff`, `writtenOff`, `writeOffDialog`, all required                                                                                                                                                                                                             |
| `SubscriberJoinOutcome` (`@saasicat/nest`)                                                                  | `+ joinedOn`, the installation's day of the join                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `InvoiceCollectionRepository`                                                                               | `listDue`, `listCollectableAgain` and the amount `startAttempt` and `plan` read are what is still pursued                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST admin/invoices/:invoiceId/write-off`                                                                  | new, with the second factor; announced as `invoices.write-off`; `502 PAYMENT_GATEWAY_FAILED` where the gateway does not say what became of a page the invoice could be paid on                                                                                                                                                                                                                                                                                                                        |
| `GET admin/subscribers/:id/payments`                                                                        | `owed` is what is still pursued; `+ writeOffs` on every invoice                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `AdminSubscriberInvoice` (`@saasicat/core`)                                                                 | `+ writeOffs: AdminInvoiceWriteOff[]`, required                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `GET admin/invoices`, `AdminInvoiceRegisterRow` (`@saasicat/core`)                                          | `+ writeOffs: AdminInvoiceWriteOff[]`, required, as the record lists them                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `InvoicePaymentStanding` (`@saasicat/core`)                                                                 | `+ { kind: 'written-off'; on; amount }`, in the operator's record                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `TenantInvoice.payment` (`@saasicat/core`), `GET billing/invoices`                                          | `TenantInvoicePaymentStanding`: as above, but `{ kind: 'nothing-to-pay' }` where the record reads `written-off`                                                                                                                                                                                                                                                                                                                                                                                       |
| `InvoiceStandingSource` (`@saasicat/core`)                                                                  | `+ writeOffs`, required                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `GET admin/invoice-export`, `<app> invoices export`                                                         | the archive `+ write-offs.csv`, after `settlements.csv`: a row per entry written off or taken back, its header alone where there is none                                                                                                                                                                                                                                                                                                                                                              |
| `InvoiceExport` (`@saasicat/core`), `invoice-export.schema.json` (`@saasicat/spec`)                         | `+ writeOffs: InvoiceExportWriteOffRow[]`, required; `formatVersion` stays `1`                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `InvoiceExportManifest` (`@saasicat/core`), `manifest.json`                                                 | `counts` `+ writeOffs`, required                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `InvoiceExportSource` (`@saasicat/core`)                                                                    | `+ writeOffs: InvoiceWriteOffRecord[]`, required                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| a cancellation of an invoice something stands written off of                                                | `409 SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF` with the amount and the day                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| a cancellation whose invoice moved twice under it                                                           | `409 SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED`                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `PlatformErrorCode`                                                                                         | `+ SUBSCRIPTION_INVOICE_OWES_NOTHING`, `SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID`, `…_TENANT_LIVE`, `…_DELETION_UNDER_WAY`, `…_COLLECTION_UNDER_WAY`, `…_PAGE_PAYMENT_UNDER_WAY`, `…_LINK_USABLE`, `…_PAGE_OPEN`, `…_AMOUNT_MOVED`, `SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF`, `SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED`, `SUBSCRIBER_JOIN_KEEP_REASON_INVALID`, `SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE`, `SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE`, with their sentences in German and English |
| the audit log                                                                                               | `+ SUBSCRIPTION_INVOICE_WRITTEN_OFF`, `+ SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK` (occasion `PAID` or `JOINED`); `SUBSCRIBER_JOINED` `+ keptWrittenOff`; `SUBSCRIPTION_INVOICES_EXPORTED` `+ writeOffs`, the entries the export holds                                                                                                                                                                                                                                                               |
| `InvoicePaymentMessages` (`@saasicat/ui-vue`)                                                               | `+ paymentWrittenOff`, required                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                                         | `+ invoicePaymentNothingToPay`, required                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| a refusal that names an amount (`PlatformErrorBody`)                                                        | `+ moneyParams`, the names of its amounts, and `params.currency`; its `message` names each amount as `19.00 EUR`                                                                                                                                                                                                                                                                                                                                                                                      |
| `SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT`                                                                          | `params.open` is a number, `5`, instead of the text `'5.00'`                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `refusalMessage`, `hookFailureMessage` (`refusal-of.js`), `returnRefused` (`tenant-access/return-terms.js`) | `+ formatCurrency(amount, currency)`, required: the fourth argument, and a field beside `formatDate` for `returnRefused`                                                                                                                                                                                                                                                                                                                                                                              |

1. **Adopt the changed fragments** `prisma-fragments/20-subscription-invoice.prisma` and
   `24-subscriber-payments.prisma` — the model `SubscriptionInvoiceWriteOff` and its relations — and,
   where you join subscribers, `27-subscriber-join.prisma` — the column `keptWriteOffs`. Then run the
   two migrations in this order, before `db push` where you use one: the first after
   `1.0-a-payment-is-recorded`, the second after `1.0-a-subscriber-is-joined`.

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-an-invoice-is-written-off.postgres.sql
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-subscriber-join-keeps-what-is-written-off.postgres.sql
    ```

    The first adds the table, empty, with its keys and checks; the second adds the column, empty for
    every join made before. Each runs in one transaction and is safe to run twice; the first skips
    with a notice where invoices are not collected, the second where subscribers are not joined. Run
    both **before** this release goes onto any server: the release reads the table whenever it asks
    what an invoice still owes, and writes the column with every join. `saasicat schema check` names
    what your schema lacks: the model as not adopted, the column as a missing field. Where your
    invoice tables carry row-level policies, give the new table the policy
    `subscription_invoice_settlements` has: a row names neither a tenant nor a subscriber and is
    reached through its invoice, `invoiceId`.

2. **Where you implement `SubscriberPaymentRepository` or `InvoiceCollectionRepository`
   yourself**, add `recordWriteOffEntry` and `listWriteOffs` as their doc comments in
   `@saasicat/core` say, and let the reads above ask what is still pursued: the invoice's total less
   its settlements less what stands written off, a `TAKEN_BACK` entry counting against a
   `WRITE_OFF`. An invoice is due, listed and summed only where that is above nothing. `owedBy`
   stays what money can still settle. Where you implement `SubscriberPaymentMethodRepository`,
   let `completeSetup` hold the subscriber `FOR UPDATE` before it writes the setup, on `tx`: a join
   holds the subscriber first, and a setup written first deadlocks with it. `recordPayout` compares
   the credit's subscriber with `payout.subscriberId` once it holds the credit, and answers
   `another-subscriber`, writing nothing, where they differ. Where you implement
   `SubscriberJoinRepository`, let `hold` take its locks in this order, by id within each, since a
   payment, a refund or a change of contract that runs beside a join deadlocks with any other: both
   subscribers `FOR NO KEY UPDATE`; the chains of the invoices of the subscriber joined and of the
   earlier one's with something written off; the credits and the contracts of the subscriber joined;
   and both subscribers again, `FOR UPDATE`. Let it read what stands written off only then, and
   answer that of the earlier subscriber in `writtenOff` and what the subscriber joined brings in
   `writtenOffMoving`, both as `subscriberJoinWrittenOffOf` from `@saasicat/core` reads them out of
   the entries and the joins before; let `join` write a `TAKEN_BACK` entry for each invoice in
   `plan.takenBack` and keep `plan.keptWrittenOff` in `keptWriteOffs`, in the same transaction. A
   class that extends a shipped adapter has all of it.
3. **Where code of yours switches over `payment.kind`** of an invoice's standing, add the new kind;
   a `switch` the compiler checks for exhaustiveness names it. In the operator's record it is
   `written-off`: nothing of the invoice is pursued, and `amount` stood written off on `on`. In the
   tenant's list it is `nothing-to-pay`, with no amount, no day and no reason: the claim stands in
   law and the operator only stopped pursuing it, so the customer is told that nothing is to be
   paid, not that anything was waived — the answer holds nothing a page could say more with.
4. **Where code of yours builds an `AdminSubscriberInvoice`, an `AdminInvoiceRegisterRow` or an
   `InvoiceStandingSource`**, give it `writeOffs`, `[]` where there are none.
5. **Where you write one of the catalogues above whole**, add the new keys; the compiler names
   them.
6. **Where code of yours joins subscribers** outside the shipped routes and command, pass the
   operator's `keepWrittenOff` on to `SubscriberJoinService.join` and write the entries
   `subscriberJoinAuditsOf(outcome)` answers once the join resolved; where it builds or reads an
   `AdminSubscriberJoinPreview`, add `writtenOff` and `writtenOffMoving`, `[]` where there are none.
   Where it reads the new preview out of a `409 SUBSCRIBER_JOIN_PREVIEW_CHANGED`, read `preview` of
   the body, where it read `params.preview`.
   A dialog of yours offers to keep each invoice of `writtenOff` written off, preselected where
   `keptBefore` names an earlier join's reason; the shipped dialog does, and code of yours that
   calls `subscribersResource.join` gives `keepWrittenOff`, `[]` to keep nothing. A script that
   runs `<app> subscribers join --apply` takes every invoice written off back unless it adds
   `--keep-written-off <number>="<reason>"` for each one to keep.
7. **Where code of yours cancels invoices** outside the shipped administration, handle
   `409 SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF` — cancel a wrong invoice before writing it off — and
   `409 SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED`, which asks to try again.
8. **Where code of yours words a refusal itself**, write each value `moneyParams` names as you write
   money, in `params.currency` — `writeMoneyParams` from `@saasicat/core` does it — as you write the
   days `dayParams` names (`SC-UI-033`). The codes that name an amount are
   `SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF`, `SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED`,
   `SUBSCRIPTION_INVOICE_LINE_OWED_INVALID`, `SUBSCRIPTION_INVOICE_CORRECTION_LEAVES_A_CREDIT`,
   `SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT`, `FEATURE_WITHDRAWAL_REDUCTION_EXCEEDS_PRICE`,
   `SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP` and `SUBSCRIPTION_CONTRACT_DISCOUNT_NEGATIVE`. Where
   you read `params.open` of `SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT`, read a number. Where you call
   `refusalMessage`, `hookFailureMessage` or `returnRefused` yourself, hand them your
   `formatCurrency`; one that takes no currency writes the installation's, which is the one an
   installation sells in.
9. **Where code of yours reads the export for the tax advisor**, read `write-offs.csv` beside
   `settlements.csv` — a row per entry, `WRITE_OFF` with the operator's reason, `TAKEN_BACK` with
   its occasion, `PAID` and the settlement or `JOINED` and the join — and `counts.writeOffs` in the
   manifest; find a file by its name in `manifest.files`, not by its place in the archive. Validate
   `export.json` against the `invoiceExportSchema` of the release that wrote it: `formatVersion` stays
   `1`, because no column changed what it means, so a schema of an earlier release refuses the new
   key. Where you call `invoiceExportOf` yourself, give its source `writeOffs`, as
   `SubscriberPaymentRepository.listWriteOffs` reads them for the invoices of the months; it keeps
   those recorded by the moment the export is as of, as it keeps the settlements.

- **An older version does not read the table**: it collects an invoice written off, lists it as open
  and keeps its subscriber's data for it. When you may write off, and when there is no going back:
  [Switching every instance over](#switching-every-instance-over).
- **Where you do not join subscribers**, a customer who signs up again is a new subscriber, and what
  the earlier one had written off stays so; only money brought for the invoice takes it back.
- **An export goes by the months its invoices were issued in**: an invoice of 2026 written off in
  December 2027 is in an export of 2026 taken as of a moment after that, not in one of 2027. A tax
  advisor who already holds the year needs it anew.
- **The persistence contract** (`@saasicat/persistence-testing`) checks 2: each entry written, read
  back and refused as the table refuses it, the reads above leaving out what stands written off, a
  payout from the record of a subscriber the credit no longer belongs to, and what a join reads,
  takes back and keeps. The races of a write-off against what else holds its account or chain run
  against PostgreSQL in the shipped adapters' own suites, not in the contract.
- **Requirement identifiers** you wrote down: `SC-PRIC-125`, `SC-ADM-064`, `SC-ADM-065` and
  `SC-UI-033` are new; `SC-PRIC-126` supersedes `SC-PRIC-118`, `SC-ADM-066` supersedes `SC-ADM-044`,
  `SC-ADM-067` supersedes `SC-ADM-051`, `SC-ADM-068` supersedes `SC-ADM-047`, and `SC-PRIV-032`
  supersedes `SC-PRIV-028`.
- **No codemod step**: the migration, your stores and your own pages are yours to change.

### A former customer pays an invoice through a mailed link

A tenant was deleted with an invoice of 59.00 unpaid, and nobody was left who could pay it: the billing
area went with the tenant, and the card on file may be long out of use. Now the operator mails the
subscriber a link from its record. Whoever follows it pays the invoice on a page of your payment
gateway, without an account, through the 14th day after it was sent (`SC-ADM-069`). The payment is
recorded as a collected one is (`SC-PRIC-029`), nothing is collected beside an open page
(`SC-PRIC-127`), and the address works by its token alone, which is in no record and no log of the
platform's (`SC-SEC-021`). It is off until you name `payments.invoicePaymentLink`; the migrations and
the changed types are for everybody. How it works:
[A link a former customer pays by](wire-the-backend.md#a-link-a-former-customer-pays-by).

**What breaks:**

| before                                                                                           | after                                                                                                                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prisma-fragments/24-subscriber-payments.prisma`                                                 | `+ SubscriptionInvoicePaymentPage`, `+ SubscriptionInvoicePaymentLink`, with their relations on `SubscriptionInvoice` (`20-subscription-invoice.prisma`); `SubscriberPayment.collectionId` may be empty, `+ paymentPageId`                                                                            |
| `PaymentGateway` (`@saasicat/core`)                                                              | `+ openInvoicePaymentPage(input)`, `+ findInvoicePaymentPage(input)`, both required                                                                                                                                                                                                                   |
| `CollectionOutcome` (`@saasicat/core`), of `collect`, `findCollection` and `collection-reported` | `succeeded` and `pending` `+ paymentMethodType: PaymentMethodType \| null`, required                                                                                                                                                                                                                  |
| `NewSubscriberPayment`, `SubscriberPaymentRecord` (`@saasicat/core`)                             | a `type`, where they were an `interface`: `collectionId` or `paymentPageId`, exactly one of them; the record reads the other as `null`                                                                                                                                                                |
| `InvoiceNoticeMail.notice` (`@saasicat/core`), which `InvoiceMailPort.tell` is handed            | `InvoiceMailNotice`: `InvoiceCollectionNotice`, or `InvoicePaymentLinkNotice` of the new kind `invoice-payment-link`                                                                                                                                                                                  |
| `CollectionReversedNotice` (`@saasicat/core`)                                                    | `paymentMethodType: PaymentMethodType \| null`: `null` where a payment on a page was made in a way SaaSiCat does not know; sent for a payment on a page that is taken back as well, once, where the subscriber has a live tenant                                                                      |
| `SubscriptionNoticeKind`, the kinds of a recorded notice (`@saasicat/core`)                      | `+ invoice-payment-link`, recorded without the link's address                                                                                                                                                                                                                                         |
| `AdminSubscriberInvoice` (`@saasicat/core`), `GET admin/subscribers/:id/payments`                | `+ paymentLinks: AdminInvoicePaymentLink[]`, `+ paymentPages: AdminInvoicePaymentPage[]`, both required                                                                                                                                                                                               |
| `PlatformErrorCode`                                                                              | `+ SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY`, `…_TENANT_LIVE`, `…_PAYMENT_UNDER_WAY`, `…_NO_ADDRESS`, `…_CURRENCY`, and `PAYMENT_LINK_NOT_SENT`                                                                                                                                           |
| `TenantPaymentStarted` (`@saasicat/core`), `POST billing/account/pay`                            | `+ payableOnPage`, required: the invoices left to a page they can still be paid on                                                                                                                                                                                                                    |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                              | `+ accountPayPageOpen`, required                                                                                                                                                                                                                                                                      |
| `SaMessages` (`@saasicat/ui-vue`)                                                                | `+ subscribers.record.readAgainFailed`, and in `subscribers.payments` `+ paymentLink`, `paymentLinkInvoice`, `paymentLinkSent`, `paymentLinksOf`, `paymentPagesOf`, `paymentWays`, `paymentWaysAll`, `paymentWaysAllOf`, `paymentWaysTitle`, `paymentWaysSubtitle`, `paymentLinkDialog`, all required |
| the audit log                                                                                    | `SUBSCRIPTION_INVOICE_PAYMENT_RECORDED` and `SUBSCRIPTION_INVOICE_COLLECTION_FAILED` name `page` in place of `attempt` where the payment was made on a page                                                                                                                                           |
| `PersistenceContractHarness` (`@saasicat/persistence-testing`)                                   | `+ invoicePaymentLinkRepository`, or the gap `invoicePaymentLinks` declared                                                                                                                                                                                                                           |

**What is new, and asks for nothing until you use it:**

| where                                                                                     | what                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `config/saas.yaml`                                                                        | `payments.invoicePaymentLink: { url, returnUrl }` (`PlanCatalogInvoicePaymentLink`), checked at the start                                                                                                                                                                                                                                                                |
| the routes, with the block named                                                          | `POST admin/invoices/:invoiceId/payment-link`, announced as `invoices.payment-link`; `GET public/payment-links/:token` and the same address without a token, public, and reachable while the application is locked for maintenance                                                                                                                                       |
| `PaymentReturnState` (`@saasicat/core`)                                                   | the six states your return page is opened with                                                                                                                                                                                                                                                                                                                           |
| the audit log                                                                             | `SUBSCRIPTION_INVOICE_PAYMENT_LINK_SENT`                                                                                                                                                                                                                                                                                                                                 |
| `persistence.entitlement`, `tenantBilling.chargeJournal.invoices`                         | `+ invoicePaymentLinkRepository` and `+ paymentLinks`, both optional: the shipped adapters bind the first where the schema has both models, and `SaaSiCatModule` takes it for the second                                                                                                                                                                                 |
| the start, where a page is not settled and its account is no longer in `config/saas.yaml` | refused, naming the account, as for a collection                                                                                                                                                                                                                                                                                                                         |
| `reversalDaysOf` (`@saasicat/core`)                                                       | takes `null` for a method SaaSiCat does not know, and answers the longest period                                                                                                                                                                                                                                                                                         |
| `@saasicat/nest/billing`, for wiring by hand                                              | `InvoicePaymentLinkModule`, `InvoicePaymentLinkService`, `InvoicePaymentLinkUseService`, `InvoicePaymentPageInquiry`, `InvoiceWaysToPay`, `INVOICE_PAYMENT_LINK_REPOSITORY_TOKEN`; `InvoiceCollectionService`, `InvoicePaymentService`, `InvoiceWriteOffService` and `SubscriberReconciliationService` take what they read of links and pages as optional last arguments |
| `@saasicat/ui-vue`                                                                        | `useInvoicePaymentLink`, `subscribersResource.sendInvoicePaymentLink(invoiceId)`, `PAYMENT_WAY_TONE`; `AsyncData` `+ refresh`, which loads again and keeps what was loaded where that fails                                                                                                                                                                              |
| `DevPaymentGateway` (`@saasicat/nest/payments`)                                           | `payPage(pageRef, type?)`, which pays a page and answers the callback that reports it                                                                                                                                                                                                                                                                                    |

1. **Adopt the changed fragments** `prisma-fragments/20-subscription-invoice.prisma` and
   `24-subscriber-payments.prisma`, and run both migrations before `db push` where you use one, in this
   order and after `1.0-a-payment-is-recorded`:

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-an-invoice-is-paid-on-a-page.postgres.sql
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/1.0-a-payment-link-is-mailed.postgres.sql
    ```

    The first adds the table of the pages, empty, and the column, empty for every payment recorded so
    far, which keeps the attempt it names; the second adds the table of the links, empty. Both are
    safe to run twice, and skip with a notice where there is nothing to pay: the first where invoices
    are not collected, the second where none are issued. Run them **before** this release goes onto
    any server, whether or not you mean to send links: the release reads the column with every payment.
    What your schema lacks is named by `saasicat schema check`. Where your invoice tables carry
    row-level policies, give both new tables the policy `subscription_invoice_settlements` has: a row
    names neither a tenant nor a subscriber and is reached through its invoice, `invoiceId`.

2. **Where you implement `PaymentGateway` yourself**, add the two methods and name
   `paymentMethodType` in every `succeeded` and `pending` outcome, as
   [A gateway of your own](wire-the-backend.md#what-a-collection-brings-and-what-the-subscriber-is-owed)
   says; the compiler names each place. A payment on a page keeps the reversal period of what you
   name there, and the longest one for `null`. A collected payment keeps that of the payment method
   it was collected with, as before.
3. **Where code of yours reads `collectionId`** of a payment, handle `null`: the payment was made on
   the page `paymentPageId` names. An `interface` that extends `SubscriberPaymentRecord` or
   `NewSubscriberPayment` becomes a `type` that intersects it.
4. **Where you implement `SubscriberPaymentRepository` yourself**, write and read `paymentPageId`,
   and mark no attempt as reversed where `collectionId` is `null`. To send payment links, implement
   `InvoicePaymentLinkRepository` as its doc comments in `@saasicat/core` say and pass it as
   `chargeJournal.invoices.paymentLinks`; without it invoices are collected as before. Bind it to the
   persistence contract, or declare the gap `invoicePaymentLinks` in the harness.
5. **In your `InvoiceMailPort.tell`**, answer the kind `invoice-payment-link` with a mail of its own
   ([what it says](wire-the-backend.md#a-link-a-former-customer-pays-by)) before you name the block.
   A `switch` checked for exhaustiveness is named by the compiler; a template chosen by a fallback is
   not, and would mail the customer a text about a failed collection, without the link. Where `tell`
   writes the whole notice to a log, take `url` out: whoever reads it can use it. And read
   `paymentMethodType` of a `CollectionReversedNotice` as `PaymentMethodType | null`, leaving the
   method out of the sentence where it is `null`; a template that prints the value would write `null`.
6. **Where code of yours builds an `AdminSubscriberInvoice`**, give it `paymentLinks` and
   `paymentPages`, `[]` where there are none.
7. **Where you write the tenant section's texts or the administration's messages whole**, or build a
   `TenantPaymentStarted`, add the new keys; the compiler names each. A page of your own that says what
   paying now did tells the tenant, where `payableOnPage` is above nothing, that the invoice can still
   be paid on the page open for it, and here again once that page is over.
8. **To send links**, name the block, build the return page and keep the route out of your access logs,
   as [the guide](wire-the-backend.md#a-link-a-former-customer-pays-by) says.

- **Requirement identifiers** you wrote down: `SC-ADM-069` and `SC-SEC-021` are new; `SC-PRIC-127`
  supersedes `SC-PRIC-099`, `SC-PRIC-128` supersedes `SC-PRIC-100`, `SC-PRIC-129` supersedes
  `SC-PRIC-102`, `SC-SEC-022` supersedes `SC-SEC-020`, and `SC-OPS-018` supersedes `SC-OPS-013`.
- **No codemod step**: the migration, your gateway, your stores and your mail are yours to change.

#### Switching every instance over

**Until every instance runs this version, cancel no invoice, write none off and send no payment
link — name `payments.invoicePaymentLink` only then. Once an invoice was cancelled or written off,
or a payment link was sent, do not go back to an older version.** An older one refuses an account that
holds a rest a cancellation took back, and collects an invoice that was written off. After a link was
sent, whether or not anybody paid by it, an older one answers nothing at the link's address, records
no payment that a customer makes on a page still open at the gateway, stops at the notice of the link
wherever it reads the notices of that subscription, and cannot read a payment that names a page.
Everything else goes on while the instances are replaced one after another, with both migrations run
beforehand — unless the version you come from does not hold a deletion for a change of plan that is
due: then
[stop every older instance first](#a-tenant-is-not-deleted-while-a-change-of-its-plan-is-due-and-not-made).

### A cancellation lands in the period it finds

A tenant cancelled on 10 June, the last day of its period, in the second your job renewed the period
and charged 10 June to 10 July. The cancellation was still recorded for 10 June: the tenant had paid
for a month it did not have. Now a tenant's cancellation is decided, and then written under the lock
on the subscription that a booking and a change of plan take, while the subscription, its running
add-ons and its contracts are still as it was decided on (`SC-CANC-040`). Where one of them moved,
it is decided again: a page that showed 10 June is asked again with 10 July, and nothing is
recorded until the tenant confirms that.

| before                                                                             | after                                                                                                                                                                |
| ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST billing/cancel` while the period, the plan or the contract is moved          | decided again on what it is now: `409 CANCELLATION_TERMS_CHANGED` with the date that applies where the page showed another one, recorded for it where it showed none |
| the same, where the subscription moves before each of `BOOKING_ATTEMPTS` decisions | `409 SUBSCRIPTION_CHANGED`, nothing recorded                                                                                                                         |
| `TenantSubscriptionWritePort.cancelSubscription(tenantId, input)`                  | `cancelSubscription(tenantId, input, tx?)`: the write and the read it answers from on `tx`                                                                           |
| `SubscriptionRecord`                                                               | `+ trialEndsAt?`, `+ minimumTermUntil?`                                                                                                                              |
| `new SubscriptionCancellationService(…)`                                           | no `EntitlementService` any more, and a `BookingLock`, required, as its last argument                                                                                |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, there is nothing to do.

1. **Where you implement `TenantSubscriptionWritePort` yourself, or override `cancelSubscription` of
   a shipped adapter**, take `tx` as its last argument, and where it is given write and read on it,
   opening no transaction of your own. The caller holds the subscription's row locked on `tx`: a
   store that writes beside it waits for its own caller until the transaction times out, and no
   tenant can cancel. The compiler does not name a method that leaves `tx` off; the persistence
   contract does.
2. **Where you implement `SubscriptionRepository` yourself**, answer `trialEndsAt` and
   `minimumTermUntil` on the record of `findByTenantId` and `findByTenantIdLocked`, beside
   `billingWindow`: together they say where a cancellation lands. A store that leaves one out lets a
   cancellation land on an end that moved while it was decided.
3. **Where a page of your own cancels the subscription**, read `409 SUBSCRIPTION_CHANGED` as it does
   `409 CANCELLATION_TERMS_CHANGED`: nothing was recorded, and the page reads the account again
   before asking. `TenantPlanSection` does.
4. **Where you construct `SubscriptionCancellationService` by hand**, leave the entitlement service
   out and pass a `BookingLock` last; Nest injects it.

- **Your renewal job** changes nothing, as long as it moves the window in the subscription's own
  row: its `UPDATE` waits for a cancellation that holds the lock, and a cancellation that waited for
  it is decided again.
- **An end at once**, which a withdrawn feature opens to the tenant, takes no part in this: it ends
  the subscription at the moment it is made, whatever the period, and the rest of a period charged
  meanwhile is credited.
- **The persistence contract** (`@saasicat/persistence-testing`) checks 1 in "a change of the
  subscription written on the caller's transaction" and 2 in "the record of a subscription carries
  the end of its trial and of its commitment, read locked or not".
- **Requirement identifiers** you wrote down: `SC-CANC-040` is new.

### An end is written into the contract that runs

A tenant cancelled for 31 October while you carried a renamed feature into its contract
(`contracts refresh`), or while a withdrawn feature reduced one of its lines. Both write a successor
of the contract in force. Where it landed between the cancellation's read of the contract and its
write, the end went into the contract just replaced: the successor ran on without one, and after
31 October the tenant could not subscribe again (`409 TENANT_RETURN_CONTRACT_STILL_RUNNING`) nor be
deleted until you ended that contract by hand. No charge was wrong, since the account ends with the
subscription. Now an end is written only into a contract that runs, and the successor is the one
ended (`SC-CANC-047`).

| before                                                                                          | after                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SubscriptionContractRepository.terminate` on a contract that is `superseded` or `terminated`   | refused in the write with `subscriptionContractClosed`, code `SUBSCRIPTION_CONTRACT_ALREADY_CLOSED`, the contract as it was                                                                                                 |
| `SubscriptionContractService.terminate` on a contract replaced since the service read it        | `409 SUBSCRIPTION_CONTRACT_CHANGED` with `params.contractId` and `params.status`, nothing written; one closed before the read, or ended another way since, stays `409 SUBSCRIPTION_CONTRACT_ALREADY_CLOSED` with its status |
| `SubscriptionContractService.terminateAsRead(contract, data, tx?)`                              | `null`, nothing written, where the contract was closed since it was read                                                                                                                                                    |
| `SubscriptionContractService`                                                                   | `+ toEndAt(tenantId, endsAt, tx?)`: the contract that has to end with a subscription                                                                                                                                        |
| a successor that begins after its subscription had ended                                        | `+ endAsItBegins(contract, tenantId, tx?)`: ended at its start, `terminated`, never in force                                                                                                                                |
| `ContractFreezePort.freezeOnPlanChange` with an end later than the one of the contract in force | the successor ends where the subscription does when it is written                                                                                                                                                           |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, there is nothing to do.

1. **Where you implement `SubscriptionContractRepository` yourself**, put the status into the
   condition of `terminate`'s write: only an `active` or `scheduled` contract is ended. Where nothing
   was written, throw `subscriptionContractClosed(contractId, status)` from `@saasicat/core` if the
   tenant has the contract, and `subscriptionContractGone(contractId)` if it does not. A store that
   looks first and then writes by the id keeps the fault. The compiler does not name it; the
   persistence contract does.
2. **Where you call `terminateAsRead` yourself**, read again which contract runs when it answers
   `null`.
3. **Where you call `SubscriptionContractService.terminate`**, answer `SUBSCRIPTION_CONTRACT_CHANGED`
   by reading the tenant's contracts again and ending the one that runs: the contract you named was
   replaced after the service read it, and its successor runs on without the end.

- **What does not change**: an end of a contract that runs moves earlier or later with `terminate`,
  as before.
- **A contract left running by an earlier version** stays as it is: end it with
  `SubscriptionContractService.terminate`, effective when the subscription ended. The refused return
  names it.
- **The persistence contract** (`@saasicat/persistence-testing`) checks 1 in "an end is written into
  a contract that runs, earlier or later, and into none that is over".
- **Requirement identifiers** you wrote down: `SC-CANC-041` is new.

### A retirement leaves out who has no contract

An active subscription without a contract — older than the installation's contracts, or one whose
contract ended and was not followed — was told "your plan costs 52 from 1 January" when its version
was retired, and on that date the platform wrote a contract nobody had agreed to and charged it.
Such a subscription is now left out of the announcement, and a run writes no first contract on the
date (`SC-SUB-055`, `SC-BUN-092`).

| before                                                                                                          | after                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the preview and the announcement reach every running subscription on the version                                | one with no contract in force, none beginning later and no trial is in `skipped` with the reason `no-contract`, and is not told                                                                                                                                                       |
| `RetirementSkipReason`, `BundleRetirementSkipReason`                                                            | `+ 'no-contract'`                                                                                                                                                                                                                                                                     |
| `SubscriptionContractFilter`                                                                                    | `+ tenantIds`: the contracts of those tenants alone, none for an empty list; the preview and the announcement read the contracts of the tenants on the version with it                                                                                                                |
| a move on the date, and an add-on's switch taken for the end of its term, for a subscription without a contract | not made; `PLAN_VERSION_RETIREMENT_MOVE_FAILED`, `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED` or `BUNDLE_VERSION_SWITCH_FAILED` once, with the reason `no-contract`                                                                                                                        |
| `ContractChangeTerms`, `SuccessorOptions`                                                                       | `+ onlyAsSuccessor`: the contract succeeds the one in force or is not written, refused with `SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED`; the moves, the add-on runs and the journal pass it, so a contract that ends while a run writes its own leaves the step undone with `no-contract` |

1. **Where a page of your own words the skip reasons**, add a sentence for `no-contract`; a
   `Record<RetirementSkipReason, …>` no longer compiles without one. The shipped dialogs say
   "{count} without a contract in force or ahead — there is no price to change".
2. **Where you construct `VersionRetirementService`, `BundleVersionRetirementService` or one of the
   reminder services by hand**, pass a `ContractsUnderRetirementService` last; without it they reach
   every running subscription. Nest injects it.
3. **Look at what is left over.** Before you retire a version, the preview lists the subscriptions
   without a contract. Conclude one with each, or end them: until then they stay on the version
   retired, and where they were told already they count as overdue and hold the replacement's end
   back.
4. **Where you implement `SubscriptionContractRepository.list` yourself**, narrow by `tenantIds`
   (`tenant_id IN (…)`, nothing for an empty list). A store that ignores it answers correctly and
   reads every running contract of the installation for each preview and announcement.
5. **Where you implement `ContractFreezePort` yourself**, honour `onlyAsSuccessor` in the terms it
   receives: with no contract in force at the change's moment, write nothing and refuse with
   `SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED`. A port that ignores it lets a run write a first contract
   where the one in force ends while the run writes its own.

- **An installation whose platform writes no contracts** retires as before.
- **The persistence contract** (`@saasicat/persistence-testing`) checks 4 in "the contracts of the
  tenants named are listed, and of no other".
- **Requirement identifiers** you wrote down: `SC-SUB-055` and `SC-BUN-092` are new.
- **No codemod step**: on which transaction a store of yours writes is yours to write.

### An add-on booked before a contract begins is in it

A tenant concluded an offer in its trial — 49 a month from the day the trial ends — and booked an
add-on at 15 two days later. The add-on stood in no contract and ran for nothing, until something
else wrote the contract anew from the catalogue, which could lose the discount the offer was
concluded with. Now the booking is written into the contract that begins later: the tenant pays 64
from its first day, the discount runs as agreed, and nothing is charged before (`SC-BUN-094`).
Cancelling the add-on, taking the cancellation back and taking a newer version are written into it
too.

| before                                                                                                       | after                                                                                                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| an add-on booked, cancelled or switched while the tenant's contract begins later                             | that contract is replaced by one with the same start, end and lines and the add-on's; the one replaced is `superseded`, ends as it begins (`neverInForce`) and prices nothing                                                                     |
| `SupersedeSubscriptionContractData`                                                                          | `+ confirmationDue?: false`: the contract replaced before it began is due no confirmation any more                                                                                                                                                |
| `ContractConfirmationRepository.listAwaitingDelivery`                                                        | only contracts that are due a confirmation                                                                                                                                                                                                        |
| a confirmation state (`confirmationStateOf`, the subscriber's record) of a contract replaced before it began | `not-due`, whatever was rendered or archived for it, unless it was sent                                                                                                                                                                           |
| `SubscriberChargeService.recordDueCharges` where a booking and the contract do not name the same version     | writes the contract first, line for line from the one that stands; also in a trial, where it charges nothing                                                                                                                                      |
| `SubscriptionContractService`                                                                                | `+ replaceBeforeItBegins(contract, next, tx, options?)`; `list` takes the transaction as its second argument                                                                                                                                      |
| the preview of an add-on whose first period is over when the contract begins                                 | `proration` is `null`, since no contract charges that period                                                                                                                                                                                      |
| an offer concluded beside an add-on that is cancelled                                                        | one that ends by the contract's first day gets no line and is not in its price; one that ends later gets one, and the contract's `entitlementSnapshot` leaves it out and names it in `leftOutBundleVersionIds`, so nothing grants it past its end |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, there is nothing to do.

1. **Where you implement `SubscriptionContractRepository` yourself**, write `confirmationDue` false
   in `supersede` where the data carries `confirmationDue: false`, in the same statement as the end,
   and leave the column as it is otherwise. Without it, the subscriber is mailed a confirmation of a
   contract that never ran. Where you override `list`, hand its second argument, the transaction,
   on.
2. **Where you implement `ContractConfirmationRepository` yourself**, let `listAwaitingDelivery`
   list only contracts whose `confirmationDue` is set, as `listAwaitingConfirmation` does.
3. **Where you construct `SubscriberChargeService` or `BundleVersionSwitchService` by hand**, pass a
   `ContractAheadService` last. Without it neither writes the contract that begins later. Nest
   injects it.
4. **Check what your freeze source leaves out.** A booking that ran before the contract in force
   began, and that no line of that contract names, is now taken in at the catalogue's price and
   charged from the period it is in, on the next `recordDueCharges`. Where you left an add-on out on
   purpose, end its booking, or give its line at 0 with its `sourceVersionId`. A contract with an
   add-on line without `sourceVersionId` is left as it is, and a booking it does not name is not
   charged: name the version.
5. **Where you show a price beside the offer's own**, read the add-ons the contract will name from
   `addOnsBesideFor(...).addOnsRunningOn`, with the `effectiveFrom` you conclude with. A conclusion
   whose tenant cancels an add-on for that day in between is refused with `CHECKOUT_OFFER_CHANGED`.

- **Contracts you concluded before**: one concluded beside an add-on cancelled already is written
  again on the next `recordDueCharges`, line for line, and no longer grants the add-on past its end.
- **What does not change**: a booking beside a contract in force is written into its successor from
  that moment, and a trial with no contract concluded writes none.
- **The persistence contract** (`@saasicat/persistence-testing`) checks 1 and 2 in "a contract
  superseded before it begins is due no confirmation any more, nor its mail once archived, and one
  superseded after it ran stays due its own".
- **Requirement identifiers** you wrote down: `SC-BUN-094` is new, `SC-BUN-093` supersedes
  `SC-BUN-089`, and `SC-BUN-095` supersedes `SC-BUN-079`.
- **No codemod step**: what your stores write is yours to write.

### A trial is converted in one call

An application that turned a trial into a paid subscription did it in steps: write the subscription
active, open the billing window, have the contract written, give each add-on booked in the trial its
first period, and bring the account up to date. A step left out went unnoticed: an add-on without a
first period runs and is never charged. Now one call does all of it, whole or not at all
(`SC-SUB-056`): `TrialConversionService.convert(tenantId)` from `@saasicat/nest/billing`. It is
paid from the day the trial ended, however late the call comes (`SC-SUB-057`), on the plan the
subscription is on (`SC-SUB-058`).

| before                                                                                     | after                                                                                                                                                             |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| the application writes the subscription, its window, the contract and each add-on's period | `TrialConversionService.convert(tenantId, { from?, by? })`                                                                                                        |
| `TenantSubscriptionWritePort`                                                              | `+ convertTrial?(tenantId, input, tx?)`                                                                                                                           |
| `SubscriptionBundleRepository`                                                             | `+ openFirstPeriod?(subscriptionBundleId, input, tx?)`                                                                                                            |
| `ContractGap` of `@saasicat/persistence-testing`                                           | `+ 'trialsConverted'`, `+ 'bookingsFirstPeriodOpened'`                                                                                                            |
| `PlatformErrorCode`                                                                        | `+ TRIAL_STILL_RUNNING`, `TRIAL_CANCELLED`, `SUBSCRIPTION_IS_NO_TRIAL`, `TRIAL_CONVERSION_START_OUT_OF_RANGE`, `TRIAL_CONTRACT_NOT_BEGUN`, `TRIAL_CONTRACT_ENDED` |
| a contract written again beside a cheaper plan, or without an add-on that went             | repeats the discount and takes no more off than what it is on costs, so its total is not below zero, and an add-on's promotion goes with the add-on               |

Nothing converts a trial unless you call it: an application that keeps its own steps runs as before.

1. **Where your application converts a trial**, replace the steps by the call. Whether the tenant
   pays, such as whether it has a payment method, you ask before it.
   [Wire the backend](wire-the-backend.md#a-trial-becomes-a-paid-subscription) has the job, and what
   to do about each code it is refused with.
2. **Where you conclude an offer in a trial**, move the subscription to the offer's plan, version and
   rhythm in `within`
   ([with an example](wire-the-backend.md#an-offer-concluded-in-a-trial)). Otherwise the trial
   converts into the plan it was on, and the contract concluded is replaced.
3. **Where you implement `TenantSubscriptionWritePort` yourself**, add `convertTrial`: one
   conditional statement on the transaction given, which takes the row only while it is still the
   trial read. Without it, `convert` ends in an error that names it, and writes nothing.
4. **Where you implement `SubscriptionBundleRepository` yourself**, add `openFirstPeriod`, a
   conditional statement of the same kind. Without it, a trial with an add-on is not converted.
5. **Where you run the persistence contract** (`@saasicat/persistence-testing`) over adapters of your
   own, it checks 3 and 4. A harness without one of them fails until it declares the gap:
   `gaps: ['trialsConverted', 'bookingsFirstPeriodOpened']`.

- **Subscriptions you converted before** stay as they are: a call for one writes nothing and answers
  what stands. An add-on that was given no first period then is not given one by it.
- **Requirement identifiers** you wrote down: `SC-SUB-056`, `SC-SUB-057` and `SC-SUB-058` are new.
- **No codemod step**: when a trial is paid for is your application's rule.

### The manifest check accepts a hyphen in a capability

`manifest check` refused `invoices.write-off` and `invoices.payment-link`, two capabilities the
platform names itself, and so did the manifest's JSON Schema. Both now take a hyphen inside a word,
in a capability and in a tenant action's key, and the check reads the form from the schema
(`SC-ADM-070`).

1. **Where you made an exception for these keys**, in a script around `manifest check` or in a test
   of your own, remove it.
2. **Where you copied the pattern**, read it from `adminManifestSchema.$defs.CapabilityKey.pattern`
   of `@saasicat/spec`.

- **Keys that passed before** pass now.
- **No codemod step**: there is nothing to rewrite.

### Revoking a pilot or lifting a suspension says what becomes of the deletion

A pilot and a suspension hold the deletion of a tenant whose subscription has ended (`SC-PRIV-030`).
The dialogs that revoke the one and lift the other did not say that the next run then deletes the
tenant for good, and the one on `PilotsPage` said that the subscription remains. They now read where
the deletion stands, and say with the day what becomes of it (`SC-ADM-071`): on `PilotsPage`, for
`pilots.revoke` and `tenants.reactivate` on `TenantsPage`, and for the latter on `TenantDetailPage`.

1. **Where you compose the manifest yourself** and tenants are deleted, announce `deletions.read`,
   as the platform's own manifest does: without it the dialogs say what they said before.
2. **Where you revoke pilots or lift suspensions in a dialog of your own**, show what
   `useDeletionHoldRelease` from `@saasicat/ui-vue` answers, or word the deletion you read yourself
   with `deletionHoldReleaseText`.
3. **Where a test of yours mounts `PilotsPage` over resources of its own**, give it `tenants` too.

- **No codemod step**: there is nothing to rewrite.

### The operator sees which subscriptions run without a contract

An active subscription without a contract is used and charged nothing, and nothing said so. Where the
platform writes your contracts (`contractFreeze`), the tenant list and the subscriptions page now
mark each of them, and the subscriptions page says how many there are and can show just those
(`SC-ADM-073`). So is a trial that ran out two days ago or longer and that your application neither
converted nor ended. A pilot, any other trial, a subscription in `PENDING_SALES` and one that ended
are not marked. After the upgrade, look at the subscriptions page once: a trial your application
converted by hand, or a tenant it took over, may have no contract.
[Wire the backend](wire-the-backend.md#a-subscription-that-runs-without-a-contract) says what to do
about one.

| before                                                                         | after                                                                                                     |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------- |
| `SubscriptionUsagePort`                                                        | `+ listForTenants?(tenantIds)`                                                                            |
| `ContractGap` of `@saasicat/persistence-testing`                               | `+ 'subscriptionsByTenant'`                                                                               |
| the manifest's capabilities                                                    | `+ 'subscriptions.withoutContract'`                                                                       |
| the tenants resource of `@saasicat/ui-vue`                                     | `+ withoutContract(tenantIds)`                                                                            |
| `PrismaAdminResourcesAdapter.listSubscriptions` lists at most `listLimit` rows | lists every subscription; `listLimit` still bounds the tenants, users and audit log                       |
| the subscriptions page shows an empty list where reading it fails              | says so, and offers to try again                                                                          |
| `subscriberAttention(tenantIds)` asks for 200 tenants at a time                | asks for 100 at a time, one part after the other, so a proxy that takes 8 KB for a request line passes it |

1. **Where you implement `SubscriptionUsagePort` yourself**, add `listForTenants`: the subscription
   of each of the tenants named, in one read. Without it everything runs as before, and the question
   is not offered.
2. **Where you compose the manifest yourself** (`autoManifest: false`), announce
   `subscriptions.withoutContract`: the platform serves the route where `adminResources` and
   `contractFreeze` are on.
3. **Where you implement `AdminResourcesPort` yourself**, let `listSubscriptions` answer every
   subscription: the page counts those without a contract among the rows it is given.
4. **Where you run the persistence contract** (`@saasicat/persistence-testing`) over adapters of your
   own, it checks 1. A harness without the method fails until it declares the gap:
   `gaps: ['subscriptionsByTenant']`.
5. **Where a test of yours mounts `TenantsPage` or `SubscriptionsPage`** with a manifest that
   announces the capability, give its `tenants` resource `withoutContract`.

- **Requirement identifiers** you wrote down: `SC-ADM-073` is new.
- **No codemod step**: whether a subscription should have a contract is your decision.

### A discount comes off what it is on, on a line of its own

A tenant with the plan at 49 and the add-on DMS at 15, free for three months, was charged 64 less 15
off the plan. While both ran, the sum was right. Where one of them moved, it was not. Upgraded in
the middle of the month to a plan that includes DMS, the tenant was credited 7.50 for an add-on it
had paid nothing for; moved to a yearly plan on that day, it had the rest of 34 set off instead of
the rest of 49. The promotion now comes off DMS, so the add-on costs nothing and the plan its 49
(`SC-PRIC-138`), and the offer, the contract and the invoice say so: "DMS: 3 Monate gratis" is a
line of its own (`SC-PRIC-140`).

| before                                                                                                               | after                                                                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| a promotion on an add-on is an entry against the plan's period, `sourceRef` the key of the contract line             | an entry against the period of the booking, `sourceRef` `<line key>@<booking id>`, in the share of its price the add-on is charged                                                   |
| a held add-on price comes off a short period whole                                                                   | in the share of the price that period is charged, after a promotion on the add-on, both together no more than the period costs                                                       |
| the plan turns yearly: what is left of a promotion on an add-on comes off the plan's year                            | it stays with the add-on: off each of its months, or off its own first year                                                                                                          |
| an invoice cancelled whose discount stands on another invoice: the discount stays                                    | taken back in the share its charge falls, as an entry of the origin `reductionTakenBack` and the source `discount`, on the next invoice                                              |
| one generated discount line on an offer and its contract, for everything taken off                                   | one for the plan, with the promotion and the code on it, and one for each add-on with a promotion: `sourceKey` `<promotion id>:<bundleKey>`, the title begins with the add-on's name |
| `promotionSnapshots`, `promoCodeSnapshot` and `discountNet` in that line's `metadata` name every discount            | they name what comes off the thing the line is on; the code stands on the plan's line, and in the contract's `promoCodeSnapshots`                                                    |
| a contract counts a discount as often as its rhythm falls due: 20 a month for two months takes 240 off a year at 490 | as often as the account takes it off: 40, and the total is 450; the line says so in `metadata.takenOffInContractPeriod`                                                              |
| a contract written again while the subscription runs repeats a discount that ran out, and counts it                  | names it no longer                                                                                                                                                                   |

1. **Where you show or add up a contract's or an offer's discounts**, read every line of
   `kind: 'discount'`. Code that takes the first one, or looks for it by its title, shows part of
   what the customer saves.
2. **Where you write titles of your own over the discount lines**, write one for each: the same
   title on all of them leaves the customer with lines nobody can tell apart.
3. **Where you find a line by its promotion's id**, compare `metadata.promotionSnapshots`: the
   `sourceKey` of an add-on's line carries the add-on as well.
4. **Where you add up the lines of a contract the platform wrote**, take
   `metadata.takenOffInContractPeriod` where a discount line has it: `atOnceNet` once, and each
   amount of `monthlyNet`. `contractTotalsOf` from `@saasicat/nest/subscription-contract` does.
5. **Where you write a discount line by the month into a contract by the year**, through
   `SubscriptionContractService`, its total still counts the line twelve times, while the account
   takes it off once. Write it by the year, at what it takes off the year. A line you take over from
   a contract the platform wrote counts the same way in your totals: its `takenOffInContractPeriod`
   is about that contract's period, so whatever you write through the service goes without it. The
   account takes such a line off for as long as the promotion or the code on it runs, so write it at
   what it still takes off, and leave it out once it is over. Take the totals with
   `contractTotalsOf` from the lines `recordContractLinesMoney` returns, which drops the record too.
   The totals of the platform's contract, or of its lines as they stand, are refused with
   `SUBSCRIPTION_CONTRACT_LINES_DO_NOT_ADD_UP`.
6. **Where you read the charge journal**, match an add-on's promotion by the part of `sourceRef`
   before the last `@`, and expect `reductionTakenBack` on a `discount` whose `sourceRef` names the
   cancelled invoice and the entry.

- **Contracts you concluded before** keep their one line and are read by what it is made of: from
  the next period on, each part comes off what it is on. An invoice under one lists the parts as two
  lines with that one title.
- **Offers still open** stay valid at their amounts. The contract such an offer is concluded with
  names the lines separately.
- **Periods charged before** stay as they are, and a second run writes nothing to them. A discount
  that was taken off the plan for an add-on counts with the plan until that period ends: where the
  plan is replaced or ends before then, its rest is still the smaller one. The add-on is not given
  those months again, and a rest taken off a plan's year is not taken off the add-on as well. Where
  you cancel only the add-on's charge of such a period, the discount stays on the plan, so say that
  the add-on is still owed at what its promotion takes off, not at nothing, and leave the charge of
  one that was free as it stands.
- **What does not change**: where no add-on has a promotion or a held price, the account books what
  it did, except for a discount on a cancelled period whose invoice is another.
- **There is no migration**, and nothing to change where the platform writes your contracts and no
  page of yours reads a discount line.
- **The persistence contract** (`@saasicat/persistence-testing`) checks that two discounts of one
  period and what a cancellation takes back of one are each written once.
- **Requirement identifiers** you wrote down: `SC-PRIC-134` and `SC-PRIC-135` are new. `SC-PRIC-131`
  supersedes `SC-PRIC-130`, `SC-PRIC-132` supersedes `SC-PRIC-060`, `SC-PRIC-133` supersedes
  `SC-PRIC-126`, `SC-PRIC-136` supersedes `SC-PRIC-119`, `SC-BUN-096` supersedes `SC-BUN-055`, and
  `SC-ENTL-028` supersedes `SC-ENTL-023`.
- **No codemod step**: which of your lines you mean when you read "the" discount is yours to say.

### A contract counts its discounts as the account does, and a return is not reduced for what went before

Three things changed in what an account books or a contract states (`SC-PRIC-141`, `SC-PRIC-138`),
and one in what a tenant that comes back is told and may do (`SC-CAT-018`).

A promotion of 10 a month on the plan, concluded beside a promo code and named again by a later
contract without it, came off twice: 25 in February instead of 15. It is one discount now, whatever
stands beside it. An offer that named a running code again beside a new promotion took only the code
off: 5 instead of 25. Both come off now.

A feature was withdrawn, the subscription ended, and the tenant came back on 20 October at a plan of
59 a month. The return shows the price offered, but the account went on taking the earlier
reduction of 5 off every month. A return is an agreement of its own, so it costs its 59, and a year
its 590 (`SC-PRIC-123`, `SC-PRIC-142`). A feature withdrawn after the return reduces as before, and
so does one where an end was taken back before its day.

A contract counted a reduction for a withdrawn feature for the whole period, also where the feature
is missing for half of it. It counts the days now, as the account always did.

After its return, that tenant was still told it pays less for the feature, and could end the new
subscription at once because of it. It concluded at the price offered while the feature was missing,
so it has neither. Instead the dialog it subscribes again through says beside the price which
features of the plan are withdrawn, from when, until when and why.

| before                                                                                     | after                                                                                                                                                  |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| a promotion named once beside a promo code and once without it comes off twice a period    | once a period, from where it began                                                                                                                     |
| a running promo code named again beside a new promotion: the promotion does not come off   | both come off, each as an entry of its own                                                                                                             |
| after a return, the account takes off the reductions of withdrawals announced before it    | none of them; what was credited or taken back for the time before stays                                                                                |
| an offer concluded after the end is reduced for a withdrawal announced before it           | not reduced; one concluded before the announcement is, also where it begins after the end                                                              |
| a contract counts a reduction for a withdrawn feature for its whole period                 | for the days of the period without the feature, as far as they are known when it is written                                                            |
| a contract repeats a held price past a change of the plan's version, or on another booking | counts it only on the version, or for the booking, it is held for                                                                                      |
| after a return, `GET /billing/feature-withdrawals` lists withdrawals announced before it   | only those announced since                                                                                                                             |
| after a return, a withdrawal announced before it still opens the end at once               | refused with `FEATURE_WITHDRAWAL_DOES_NOT_REACH`                                                                                                       |
| `ContractAheadService`                                                                     | `DiscountsAsCharged` is required, before the optional `notices`                                                                                        |
| `ContractRefreshService`                                                                   | `DiscountsAsCharged` is required, before the optional `discovery`                                                                                      |
| `FeatureWithdrawalContractService`                                                         | `DiscountsAsCharged` is required, before the optional `bookings`; `+ ends` as the last argument, the `SubscriptionEndPort`, of which it reads the ends |
| `EndAtOnceService`                                                                         | `+ contracts, ends` as the last arguments, the `SubscriptionContractService` and the `SubscriptionEndPort`, both optional                              |
| `FeatureWithdrawalContractService.linesFor(tenantId, lines)`                               | `linesFor(tenantId, lines, from)`, `from` being when the contract begins                                                                               |

1. **Where you construct one of these services by hand**, a test included, pass a
   `DiscountsAsCharged` from `@saasicat/nest/billing`. It takes the `SubscriptionContractService`
   and the `SubscriptionUsagePort`, and, each optional, the subscriber ledger, the bookings, the
   feature withdrawals and the entitlements. Without the ledger, a contract written again counts a
   discount from where it was agreed, one plan period after another. Nest injects all of it.
2. **Where you construct `FeatureWithdrawalContractService` by hand**, pass the
   `SubscriptionEndPort` last. Without it, a return after a trial that wrote no contract is still
   reduced for a withdrawal announced before it.
3. **Where you construct `EndAtOnceService` by hand**, pass the `SubscriptionContractService` and the
   `SubscriptionEndPort` last. Without them, a tenant that came back is still offered to end at once
   for a withdrawal announced before its return.
4. **Where you read the charge journal**, do not match a discount to its contract line by `sourceRef`;
   the entry names the line in `contractLineItemId`. Where an earlier line of the same agreement is
   booked under the line's `sourceKey`, `sourceRef` is the id of the first new discount on the line.
5. **Where a tenant accepts a checkout offer on a page of your own**, show there which features of
   the offer are withdrawn: [Withdrawing a Feature](wire-the-backend.md#withdrawing-a-feature) says
   from where. The dialog of `@saasicat/ui-vue-tenant` needs nothing from you.

What the first run after the update does, on accounts this version takes over:

- **It books nothing for these changes.** No entry written before is changed or written a second
  time.
- **A return whose contract names no reduction** keeps the reduction booked for the period it is in,
  also where the feature comes back within it. From its next period on it pays the price its
  contract states: 59 instead of 54.
- **A return whose contract names the reduction itself** — the withdrawal had been written into no
  contract before the end — keeps it, as its contract says, until the feature is back. What was
  taken off for the days after that is taken back, as before. Its tenant is no longer told of that
  withdrawal, and can no longer end at once because of it.
- **A promotion that came off twice** comes off once from the next period on. The second one is not
  booked back.
- **A promotion that did not come off** beside a running code comes off from the next period on, until
  the month it was agreed to. What it did not take before is not booked back.

- **Contracts written before** keep the total they state. A contract written from now on states the
  one the account asks.
- **There is no migration.**
- **Requirement identifiers** you wrote down: `SC-PRIC-137` supersedes `SC-PRIC-134`,
  `SC-PRIC-138` supersedes `SC-PRIC-131`, and `SC-CAT-018` supersedes `SC-CAT-017`.
- **No codemod step**: only code that constructs these services changes, and what it passes is
  yours.

### A contract written later names the discounts that run on, and a line says what it takes off

A tenant pays 49 for the plan, 20 off for three months, and books an add-on at 15 in the second
month. The contract written for the booking named the plan and the add-on and said 64, while the
account went on asking 44. The contract names the discount now and says 44 (`SC-PRIC-141`). One
written in the third month names it no longer and says 64, as the account then asks.

An invoice called a discount what its whole contract line was called. Beside a promotion for three
months, a promo code for one was named on all three invoices, although it took nothing off the
second and the third. Each names now what came off in its period (`SC-PRIC-140`).

What the account charges is what it was, with one exception: a held price on a line of your own that
also has a promo code.

| before                                                                                                     | after                                                                                                                                             |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| a contract written for a booking, a change of plan, version or rhythm, or a move names no running discount | names each the account takes off from the first period it prices, as it was agreed, in `lineItems`, `promotionSnapshots` and `promoCodeSnapshots` |
| the conversion of a trial with a contract in force writes one without its discounts                        | names those that run on                                                                                                                           |
| a contract copied line for line — a refresh, a withdrawal announced — keeps a discount that ran out, at 0  | leaves it out, and names one that runs on and was missing                                                                                         |
| a contract written after a period began and before it was charged counts that period once more             | counts it as gone                                                                                                                                 |
| an invoice, the account and the preview of a cancellation title a discount as its contract line            | as what of it came off in that period; the same title where all of it did                                                                         |
| an offer names a promo code that a promotion leaves nothing for                                            | does not name it                                                                                                                                  |
| a line of your own with a promo code and the price held of an add-on: the held price comes off once        | in every period it is held for; its `sourceRef` is `retirement-hold:<retirement id>`                                                              |
| `SubscriptionContractFreezeService`                                                                        | `DiscountsAsCharged` is required, as the fifth argument, before the optional ones                                                                 |
| `SubscriptionInvoiceService`                                                                               | the subscriber ledger is required, as the third argument, after the contracts                                                                     |

There is nothing to do where Nest builds the platform's services and no code of yours reckons with a
contract's discounts. Otherwise:

1. **Where you construct `SubscriptionContractFreezeService` by hand**, a test included, pass a
   `DiscountsAsCharged` from `@saasicat/nest/billing` after the freeze source. Every optional
   argument moves back by one.
2. **Where you construct `SubscriptionInvoiceService` by hand**, pass the store your
   `chargeJournal` writes to after the contracts. `SubscriberAccountService` takes the plan catalog
   settings last, optional: they say in which time zone its periods are counted.
3. **Where you reckon until when a discount runs** from a contract's lines, count from the earliest
   contract of the agreement that names the promotion or the code. A later one repeats it with the
   whole duration it was agreed for, so counting from there gives the customer more months than the
   account does.
4. **Where you compare a contract with the one before it**, expect discount lines on both, and one
   that is over on the first alone.
5. **Where a test of yours pins the total or the lines of a contract written after the first**, or
   the title of an invoice line, correct what it expects.

What stays as it was, and where the contract still says something else than the account:

- **Contracts and invoices written before** keep their lines, totals and titles. A contract in force
  that names no running discount is put right when the next one is written. `contracts refresh`
  writes it with the discount where a feature changes too; `--full` refuses it with
  `MONEY_WOULD_CHANGE`, because the total it states would change.
- **A cancellation and its replacement** repeat the titles of the invoice they correct.
- **A title you wrote yourself** over a discount line stays whole on every contract and invoice, and
  so does the title of a line that also holds a price.
- **A contract in force** may name a code that a later invoice under it does not: the contract says
  what was agreed as it was written, the invoice what came off.
- **An offer accepted while a discount runs** is concluded at the total it showed. The account takes
  the running discount off as well.
- **A trial that ran out and is not converted yet**: a contract written in between counts its
  discounts from its own beginning. The conversion writes the contract that counts.
- **Without `chargeJournal`** nothing says what was charged: a discount counts from where it was
  agreed, or from the end of the trial it was agreed in. Where the trial was converted to begin later
  than it ended, a contract leaves a discount out up to a period before it is over. Where a trial
  without a contract was ended at once and the tenant came back before the day it would have ended,
  a contract names a discount up to a period longer.
- **There is no migration**, and the first run after the update books nothing for the time before. On
  a line of your own with a promo code and the price held of an add-on, what came off before stays
  booked under the code. An end or a cancellation counts it with the plan.
- **Requirement identifiers** you wrote down: `SC-PRIC-141` supersedes `SC-PRIC-137`, `SC-PRIC-140`
  supersedes `SC-PRIC-135`, `SC-PROMO-033` supersedes `SC-PROMO-025`, `SC-LANG-015` supersedes
  `SC-LANG-014`, `SC-ENTL-029` supersedes `SC-ENTL-028`, and `SC-ADM-074` supersedes `SC-ADM-037`.
- **No codemod step**: what your code passes to these services, and what it reads from a contract,
  is yours.

### An add-on pays each day once where its plan's day moves, and no day is reduced below its price

A tenant pays 15 a month for an add-on, paid to 1 December, and on 16 November moves its plan to
yearly billing, which bills it on the 16th from then on. The add-on's next period ran to 16 January:
46 days for the price of a month. It ends on 16 December now, at 7.50 for 15 of its 30 days, and
whole months follow from there (`SC-BUN-097`).

A period already paid for was read by the subscription of today. An add-on billed with its plan had
6 a month taken off while a feature was withdrawn. Once the plan moved into the year, the account
measured each of those months by a year and took back almost all of the 6. A month is read now as it
was charged, in its rhythm and on its day.

A reduction for a withdrawn feature was spread over the whole period, also over days that cost
nothing. A tenant pays nothing for its plan, moves up on the 16th to one at 50 a month and pays 25
for that month. A feature is missing from the 5th, with 10 a month named for it. The month was
reduced by 8.67. It is reduced by 5.00 now, for the 15 days that cost something, and asks 20.00
(`SC-PRIC-142`). A month that costs the same every day is reduced as before.

Three cases around a month that ended before its last day asked for a wrong amount:

- April costs 49, and a feature is missing from the 20th, 49 a month off. The April invoice is
  cancelled on the 5th, with 15 still owed. On the 10th the tenant moves up to a year at 490, or its
  subscription ends at once. Nine days of April are 4.50, and the feature is missing on none of
  them. The tenant was asked for 9.50, and is asked for 4.50 now, as the preview says.
- A tenant whose month was ended at once on the 15th comes back on the 16th at 49, and on the 21st
  moves up to a plan at 99. The preview said 41.67 for the 25 days left to the 16th of May. The
  account charged 16.67, for the days to the end of April. It charges the 41.67 now.
- A subscription that ended at once, came back and ended at once again in one month was credited a
  second time for an add-on that had ended with it the first time. The add-on is credited once now.

| before                                                                                                                           | after                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| the period of an add-on after its plan's day moved runs to that day of the month after, at the price of one month                | to the plan's next day, at its share of the price; whole cycles follow                                                                                                         |
| an add-on billed with a plan that moves into the year is paid past the end of the plan's year, at 150                            | runs to the day the plan's year ends, at its share: 143.84 for 350 of 365 days                                                                                                 |
| a month nobody charged before the plan moved into the year is charged as a share of a year: 1.23 of 15                           | at its own price                                                                                                                                                               |
| after a change of the plan's rhythm or day, the next run moves the reductions of periods already charged                         | they stay as they were                                                                                                                                                         |
| a reduction takes its share of what the whole period costs                                                                       | its share off each day without the feature, and no more than that day costs                                                                                                    |
| two reductions of one line over the same days: together no more than the period                                                  | together no more than each day costs                                                                                                                                           |
| `nextPeriodSavingsNet` of a cancellation's preview: the price of a whole period                                                  | what the first period no longer paid for would have cost: a short one its share. `TenantPlanSection` says "Savings in the first period once effective"                         |
| the day an add-on retirement is told for, and the period a tax is stated for, count whole cycles from the end of the period paid | to the plan's next day, as the booking is rolled on                                                                                                                            |
| `currentPeriodStart` and `currentPeriodEnd` of `BundlePlanContext`, the plan `computeNextBundlePeriod` takes, are optional       | required, `null` while the plan has no paid period                                                                                                                             |
| an add-on billed with its plan, whose month ends hours before the plan moves into the year that day, pays 15 for that year       | 150                                                                                                                                                                            |
| `bundleNextPeriodEnd(currentPeriodEnd, cycle, calendar)`                                                                         | `bundleNextPeriodEnd(boundary, cycle, plan)`, `plan` being `PlanCycles`: the plan's calendar and the end of its window, which `planCyclesOf(subscription)` reads from your row |

There is nothing to do where your job passes the plan's window to `computeNextBundlePeriod` and
writes what it answers. Otherwise:

1. **Where your job calls `computeNextBundlePeriod` without the plan's window**, pass
   `currentPeriodStart` and `currentPeriodEnd` of the subscription, `null` where it has none.
   TypeScript names the call. Left out, a yearly add-on is billed past the end of its plan's year.
2. **Where you call `bundleNextPeriodEnd` yourself**, pass `planCyclesOf(subscription)` third. Both
   come from `@saasicat/nest/billing`.
3. **Where you work out the window of a booking yourself**, end it on the plan's next day. The account
   charges a window longer than a month once, at the price of a month.
4. **Where a page of your own shows `nextPeriodSavingsNet`**, call it the savings of the first period,
   not of every one.
5. **Where a test of yours pins an add-on's periods after a plan change**, or a reduction in a period
   the plan became dearer in, correct what it expects.

What the first run after the update does, on accounts this version takes over. **An installation that
never withdrew a feature sees none of it**: no other account moves for a period already charged.

- **Reductions of periods already charged are put right**, however long ago, by entries of their own
  on the next invoice. An invoice already issued stays as it is, and a second run writes nothing.
- **In the tenant's favour**, where an add-on billed with its plan moved with it into the year: what
  was wrongly taken back is taken off again, for each month before the change. Of 6 a month that is
  up to 5.54. Where the plan's day moved away from the end of the month, it is cents.
- **At the tenant's cost**, in three cases:
    - A plan became dearer inside a period with a reduction. The part that was taken off days that
      did not cost it is asked again.
    - Several features withdrawn from one plan or add-on took more together than the days without
      them cost. Two of 49 a month each, both missing from the 16th, had made a month at 49 free;
      the 24.50 of its first half are asked again.
    - An add-on was paid by the year with its plan, and the plan moved to months afterwards. At 150
      a year with 60 taken off, the account had credited the other 90 as well, so the year was
      free. Those 90 are asked again.
- **Look at these tenants before you update, and tell them.** Only an account that was reduced for a
  withdrawn feature can move. This lists those accounts; run the update on a copy of your database
  first, and compare what each is charged:

    ```sql
    SELECT DISTINCT entry."tenantId", entry."subscriptionId"
      FROM "subscriber_ledger_entries" AS entry
      JOIN "contract_line_items" AS line ON line."id" = entry."contractLineItemId"
     WHERE line."metadata" ->> 'source' = 'feature-withdrawal';
    ```

- **An add-on whose long period is charged already** keeps it. From its end on it follows the plan's
  day.
- **What the three cases above charged or credited already** stays as it is. In the first the tenant
  paid too much, and no line of its invoice can be lowered for it: a cancellation lowers what a plan
  or an add-on costs, not a reduction taken back. Settle the difference with that tenant yourself.
  In the other two the tenant paid too little, and the platform does not ask for it afterwards.

Where it stops:

- **A contract counts every period of an add-on as a whole one**, also a short one, and what comes
  off it the same way (`SC-PRIC-012`, `SC-BUN-097`): in the example it states 7.50 more than the
  account asks that year. An add-on that is free all year is stated at nothing.
- **A renewal job that was out while the plan's day moved** cuts other periods than a punctual one:
  up to the day the plan moved to, at their share. No day is charged twice, and none is left out.
- **A short period may cost less than your payment provider collects.** An add-on at 12 a month costs
  0.40 for one day, and Stripe collects nothing below 0.50 EUR.
- **There is no migration.** `SC-PRIC-142` supersedes `SC-PRIC-073`, `SC-PRIC-143` supersedes
  `SC-PRIC-133`, and `SC-BUN-097` is new.
- **No codemod step**: what your code holds of the plan where it calls `bundleNextPeriodEnd` is yours.

### Onboarding answers its warnings as codes

A German customer whose add-on could not be booked with the plan read `Bundle 'bv-dms' could not be
booked: …`: an English sentence with an internal identifier. Each entry of `warnings` in the answer
of `POST billing/onboarding/initial-subscription` is a code with its values now, and names the
add-on by its name (`SC-REG-024`). What a store said when it failed was in that sentence too, and in
the refusal of an activation that could not be written; it is in the server's log alone.

| before                                                                                       | after                                                                                                                                                   |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OnboardingSelectionResponse.warnings` (`@saasicat/core`): `string[]`                        | `OnboardingWarning[]`: `{ code, message, params, dayParams? }`                                                                                          |
| `OnboardingAddOnsBooked.warnings` (`@saasicat/nest/billing`): `readonly string[]`            | `readonly OnboardingWarning[]`                                                                                                                          |
| a promo code and no promo module, or no subscription id: one or two sentences                | `ONBOARDING_PROMO_NOT_AVAILABLE` `{ promoCode }`, once                                                                                                  |
| a promo code refused, or redeeming it failed: the exception's text                           | `PROMO_CODE_NOT_REDEEMABLE` or `PROMO_CODE_NOT_FOUND` with its values; `ONBOARDING_PROMO_NOT_REDEEMED` `{ promoCode }`                                  |
| a store that writes plan and code at once and answers no redemption: nothing said            | `ONBOARDING_PROMO_NOT_REDEEMED` `{ promoCode }`                                                                                                         |
| `Booking '…' changed while onboarding was applied, and keeps running.`                       | `ONBOARDING_ADD_ON_RUNS_ON` `{ subscriptionBundleId, bundleName }`                                                                                      |
| `Bundle '…' could not be booked: …`                                                          | the refusal's own code and values, `ONBOARDING_ADD_ON_MOVED_MEANWHILE` or `ONBOARDING_ADD_ON_NOT_WRITTEN`, each with `bundleVersionId` and `bundleName` |
| add-ons chosen where bookings are not set up: a sentence for the integrator                  | `ONBOARDING_ADD_ONS_NOT_AVAILABLE`, the reason in the log                                                                                               |
| add-ons chosen and no subscription id: nothing said                                          | `ONBOARDING_ADD_ONS_NOT_AVAILABLE`                                                                                                                      |
| `400 ONBOARDING_CREATE_FAILED`: the store's text in `message` and `params.reason`            | `params: {}`, the text in the log                                                                                                                       |
| a promo code refused while plan and code are written at once: `400 ONBOARDING_CREATE_FAILED` | `400` with `PROMO_CODE_NOT_REDEEMABLE` or `PROMO_CODE_NOT_FOUND`                                                                                        |
| the audit entry `COMPLETE_ONBOARDING_SUBSCRIPTION`: written before the add-ons are booked    | written after, its `warnings` the codes, the add-ons' included                                                                                          |

1. **Where a page of your own shows `warnings`**, look each up by its code. `message` is the English
   text; [what onboarding answers beside the plan](wire-the-backend.md#what-onboarding-answers-beside-the-plan)
   lists the codes and has a function that writes the sentence. TypeScript names the places that
   read a warning as a string; a page in JavaScript shows `[object Object]`.
2. **Where you keep a catalogue of your own**, add the six `ONBOARDING_…` codes above that start with
   `ONBOARDING_PROMO_` or `ONBOARDING_ADD_ON`. A code it lacks falls back to the shipped text.
3. **Where your code reads `ONBOARDING_CREATE_FAILED`** for a promo code that was refused, read the
   refusal's code; where it shows `params.reason`, drop it.
4. **Where you read the audit log**, a warning recorded before the update is a sentence, and one
   recorded after it an object.

- **Seven refusals of a booking** named the add-on by an identifier or a key in the shipped
  sentences, on the booking and its preview too: `BUNDLE_VERSION_NOT_FOUND`,
  `BUNDLE_VERSION_NOT_PUBLISHED`, `BUNDLE_VERSION_SUPERSEDED`, `BUNDLE_VERSION_NOT_YET_ON_SALE`,
  `BUNDLE_DELETED`, `BUNDLE_NOT_SELF_SERVICE` and `BUNDLE_ALREADY_SUBSCRIBED` say "this add-on" or
  "this version of the add-on" now. Their codes and `params` are unchanged, so a
  sentence of your own keeps its values.
- **No codemod step**: how your page shows a warning is yours. There is no migration, and
  `OnboardingConfigurator` needs nothing: it hands the answer on, as before. Where a store that
  writes the plan and the code at once refuses the order for the code, it shows your text for the
  reason from `i18n.promoReason`.

### A plan change and its contract are written on one transaction

A tenant changed from STANDARD at 49 to BUSINESS at 99, and the store failed as the contract was
written: the change had been committed by then, was taken back in a second write, and stood without
its contract where that failed too. Now the change, the add-ons it ends and its contract are written
on one transaction, so a failure leaves nothing to take back, also when it is the commit that fails
(`SC-CHG-048`, `SC-CHG-037`). It holds for a change made at once, for the switch to a newer plan
version and for a scheduled change on its date.

And a plan moved to another rhythm without its contract is charged nothing until that contract is
written (`SC-PRIC-145`). A tenant moved from 49 a month to 490 a year by a flow of the
application's own was charged nothing for that year, and nothing said so: the account found no price
for it in a contract by the month.

| before                                                                                                                                                  | after                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `500 PLAN_CHANGE_STANDS_WITHOUT_CONTRACT`                                                                                                               | gone; `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` always means nothing was changed                                                                                           |
| a contract, a tax rate or a promo code that moved while a change was made                                                                               | `409 SUBSCRIPTION_CHANGED`, nothing written; a scheduled change is decided again                                                                                        |
| a plan change scheduled, or made in a trial, where the store fails                                                                                      | `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` in place of the store's error, nothing written                                                                                   |
| audit entries `CHANGE_PLAN` and `SWITCH_PLAN_VERSION`                                                                                                   | without `contractWritten: false`                                                                                                                                        |
| audit entry `SCHEDULED_PLAN_CHANGE_FAILED`                                                                                                              | without `putBack`; `reason` also `failed`, and `error` beside `contract-not-written`, `add-ons-not-ended` and `failed`                                                  |
| `ContractFreezePort`                                                                                                                                    | also `composeForAChange(tenantId, change, intended)` and `writeOfAChange(contract, tx, agreed?)`; types `ChangeOfAContract`, `ContractOfAChange` and `RedemptionAsRead` |
| `SubscriptionPutBack`, `PlanChangeColumns`, `PlanChangeWrite`, `subscriptionAsChanged`, `columnsPutBack`, `columnsClaimedByPutBack` in `@saasicat/core` | gone, with `ImmediatePlanChangeInput.putsBack`                                                                                                                          |
| `VersionSwitchService.take(tenantId, planVersionId, now, recordsWhatStands, addOnsShown?)`                                                              | `take(tenantId, planVersionId, now?, addOnsShown?)`                                                                                                                     |
| `SubscriptionContractService.writeSuccessor(…)`                                                                                                         | takes the caller's transaction last, and opens none of its own then                                                                                                     |
| `PromoCodesService`                                                                                                                                     | also `redeemedAt(subscriptionId, tx?)`                                                                                                                                  |
| `EntitlementService.computeContractLimits(tenantId, now, catalog)`                                                                                      | takes `{ version, startsAgain }` last                                                                                                                                   |
| `SubscriptionContractFreezeService`                                                                                                                     | takes the `BundleRepository` and the `SubscriptionRepository` as its last constructor arguments                                                                         |
| `TenantBillingModuleOptions`                                                                                                                            | also `planRepository`; `contractFreeze` without a repository that reads plan versions stops the start                                                                   |
| the persistence contract                                                                                                                                | without "a plan change taken back"                                                                                                                                      |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, points 1 and 2 are what is left.

1. **Renew every subscription whose period is over**, one whose scheduled change is due and not made
   yet included. Whether your renewal or `materializeDuePlanChanges` comes first does not matter
   ([A due change holds its date](#a-due-change-holds-its-date)).
2. **Look through the scheduled changes that are due.** The run leaves one due where an add-on that
   runs on cannot be carried by the plan ahead: `BUNDLE_INCOMPATIBLE_WITH_PLAN`,
   `BUNDLE_CYCLE_EXCEEDS_PLAN` or `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`, in the audit entry's `code`. The
   preview blocks such a change; one your own code scheduled went through, in the last case with the
   add-on charged at 0. From its date on, the tenant cannot choose another plan until the change is
   made: put right in your application the terms of the add-on's version or the change it scheduled
   ([A due change holds its date](#a-due-change-holds-its-date)).
3. **Where your interface words refusals itself**, drop `PLAN_CHANGE_STANDS_WITHOUT_CONTRACT`. Where
   it handles `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`, let the tenant try again.
4. **Where you read the audit log**, read `error` for what a store said. Entries written before the
   update keep `putBack` and `contractWritten`.
5. **Where you implement `ContractFreezePort` yourself** — a stand-in in your tests included —
   implement both methods. `composeForAChange` composes the contract for the subscription as `change`
   leaves it, refuses what the freeze would refuse and writes nothing. `writeOfAChange` writes it on
   `tx` and on nothing else, and answers `false`, with nothing written, where the contract it
   replaces, the tax decided or the code redeemed is another by then. The compiler names the port.
6. **Where you implement `TenantSubscriptionWritePort` yourself**, delete what handles `putsBack`,
   and check that `changePlanImmediate` binds the version it is given: `quotedPlanVersionId`, or the
   one bound where `keepsBoundVersion` is set, on `tx`. A change that leaves the subscription on
   another version than its contract names is rolled back with
   `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`, and the log names both versions.
7. **Where you implement `SubscriptionContractRepository` yourself**, `list`, `supersede` and
   `create` run on the transaction they are given. One that opens its own leaves the old contract
   ended when the change rolls back.
8. **Where your `ContractFreezeSourcePort` prices add-ons by a rule of its own**, put those prices
   into the add-on version's `pricingOverrides`. The contract of a change takes the add-on's price
   beside the new plan from its version, as the preview shows it, and not from `loadBookedBundles`.
   `findBoundPlanVersion` is not asked for it either. `loadBookedBundles` is still asked for the
   contract of an add-on booked or cancelled, or whose cancellation is taken back, of an activation
   written with it, and of a full refresh by the operator, and for every contract where you wire no
   `subscriptionBundleRepository`. Every other contract takes the prices from the versions, as the
   later sections say one by one. So have your source name the price the version does: where it names
   another, the price of an add-on changes with whichever contract is written next.
9. **Where you build `SubscriptionContractFreezeService` by hand**, pass the
   `SubscriptionRepository` as its last argument, and where you give it bookings, the
   `BundleRepository` before it; without that no contract of a change can name an add-on.
10. **Where `contractFreeze` is configured without a plan repository that reads versions**, the start
    is refused. `SaaSiCatModule` takes `persistence.catalog.planRepository`, with or without the
    `catalog` option. A bundle of your own without it, and a `TenantBillingModule` wired by hand
    without `CatalogModule` in scope, name it as `planRepository`, with `findVersionById` and
    `findActivePlanVersion`.
11. **Where your `findVersionById` does not find every version a scheduled change names**, that
    change stays due and is recorded as `contract-not-written`. It is not made at the version on
    sale instead: 52 where the tenant was quoted 49. Bring the version back. Before the date of the
    change, the tenant can also choose again; from that date on, they cannot choose another plan
    until it is made.

Where it stops:

- **A promo code redeemed between the last look at it and the commit** is not in the contract of the
  change. A later contract names it.
- **A commit whose confirmation is lost** — the connection breaks after the database has committed —
  is answered with `503`, though the change stands with its contract. The page reads the plan again.
- **An activation and the booking or end of an add-on** still write their contract after their step
  has committed.
- **A period a renewal charged before this update**, for a change due at its start, stays charged as
  it is, and the period the change opens at that moment is not charged beside it. Settle the
  difference with that tenant yourself.
- **There is no migration.** `SC-CHG-036` supersedes `SC-CHG-025`, `SC-CHG-037` supersedes
  `SC-CHG-026`, `SC-CHG-038` supersedes `SC-CHG-034`, `SC-CHG-039` supersedes `SC-CHG-029`,
  `SC-PRIC-145` supersedes `SC-PRIC-105`, `SC-PRIC-146` supersedes `SC-PRIC-113`, and `SC-BUN-098`
  supersedes `SC-BUN-093`.
- **No codemod step**: the compiler names every removed export, and the rest is behaviour.

### A due change holds its date

A tenant on 99 a month chose 49 from 1 December. Their change was made on 5 January, and by then the
renewal had charged December at 99. A scheduled change now costs what was shown from its date,
whichever of your jobs comes first and however late it is made (`SC-PRIC-155`): made on 5 January,
it charges December and January at 49 each. Until it is made the account waits, and the log says so.

A tenant who acts while their change is due now acts on the plan it changes to (`SC-CHG-051`).
Somebody who moved from the month to the year on 1 December and cancels on 10 December leaves at the
end of that year, as after a run that came on time, and no longer at the end of a month. Somebody who
moved from the year to the month leaves on 1 January instead of a year later. The account shows that
day at once, whether the change is made by then or not. Everything else a tenant asks for makes the
due change first, and the page is asked again where that moved what it showed.

Another plan, or a return after the end, is refused where that change was tried and cannot be made.
A tenant on a year at 490 chose the month at 49 from 1 December, and the store failed as they chose
99 on 10 December: the choice waited for a second year, and the two years cost 980. Now nothing is
written, they try again, and that first year and December to March cost 871.48, 84.48 of it for
December.

| before                                                                                                                                   | after                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ImmediatePlanChangeInput`                                                                                                               | `+ periodsCountFrom: Date \| null` and `+ minimumTermUntil: Date \| null`, both required                                                                                                                                                                                                                                                                                                                                                                                               |
| `columnsOfPeriodOpened(periodStart, periodEnd, timeZone)`                                                                                | takes the moment the periods count from last, optional: `periodStart` without it                                                                                                                                                                                                                                                                                                                                                                                                       |
| `AdminContractLine`                                                                                                                      | `+ pricedFrom: string \| null`, required; `planPricedFrom(contract)` from `@saasicat/core` reads it from a contract                                                                                                                                                                                                                                                                                                                                                                    |
| `SubscriberChargeService`                                                                                                                | also `recordChargesBefore(tenantId, movesAt)`; `recordDueCharges` waits for a change that is due                                                                                                                                                                                                                                                                                                                                                                                       |
| the constructor of `SubscriberChargeService`                                                                                             | the `PendingPlanQueryPort` and the settings (`PLAN_CATALOG_SETTINGS_TOKEN`) as its last arguments, both optional: without the port the account waits for nothing, without the settings it counts in UTC                                                                                                                                                                                                                                                                                |
| the constructors of `SubscriptionCancellationService`, `EndAtOnceService` and `SubscriptionReturnService`                                | the `PendingPlanMaterializationService` as an optional last argument; without it no due change is made first. The contract store handed to the first is also asked for its `list`                                                                                                                                                                                                                                                                                                      |
| the constructors of `VersionSwitchService` and `BundleVersionSwitchService`                                                              | the `RetirementMoveService` or `BundleRetirementMoveService` as an optional last argument; without it no due move is made first                                                                                                                                                                                                                                                                                                                                                        |
| the constructor of `TenantBillingController`                                                                                             | both the `PendingPlanMaterializationService` and the `RetirementMoveService` as optional last arguments                                                                                                                                                                                                                                                                                                                                                                                |
| `PendingPlanMaterializationService`, `RetirementMoveService`, `BundleRetirementMoveService`                                              | also `makeDueChangeOf(…)` or `makeDueMoveOf(…)`, which make what is due for one tenant; both of the moves answer `'none-due'`, `'made'` or `'not-made'`, that of a plan also `'unread'`, where a store failed as it was asked, and `{ refusal }`, where it was tried and its cause can be removed; and the change `'made'`, `'stands'` or `{ refusal, isMoved }`, where it was tried and could not be made (`refusal: null`: a store failed; `isMoved`: a move due before it was made) |
| `SubscriptionReturnService`                                                                                                              | also `makeWhatWasDueBeforeTheEnd(tenantId, now)`, `recordWhatWaited(tenantId, now)` and `reportWhatIsLeftUncharged(tenantId, now, tx)`; a stand-in for `CheckoutOfferService` needs them                                                                                                                                                                                                                                                                                               |
| `resolveEntitlementPlan(input, config, now, options?)`                                                                                   | `options.timeZone`; `input` also reads `pendingBillingCycle`, `billingWindow`, `canceledAt` and `canceledEffectiveAt`, all optional: without them a change settled by a cancellation is granted                                                                                                                                                                                                                                                                                        |
| a plan change, a cancellation, an end at once, a return, a version offer taken while a change or a retirement's move is due and not made | made first; then `409 SUBSCRIPTION_CHANGED`, `CANCELLATION_TERMS_CHANGED`, `TENANT_RETURN_DUE_CHANGED`, `VERSION_OFFER_CHANGED` or `BUNDLE_VERSION_OFFER_CHANGED` where that moved what the page showed                                                                                                                                                                                                                                                                                |
| a plan change, a return, or an offer concluded after the end, while a change is due and cannot be made                                   | refused with the reason of the change, with `scheduledChange: { planKey }` beside a contract's own code, or with `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`; also where the change waits for a retirement's move that was tried, for the move's reason, unless nobody removes that reason; not where nobody tried the change                                                                                                                                                               |
| `TenantPlanSectionI18n`, `PlanChangeWizardI18n`, `IssueSentenceI18n` (`@saasicat/ui-vue-tenant`)                                         | `+ scheduledChangeNotMade`, required, with `{plan}` and `{reason}`                                                                                                                                                                                                                                                                                                                                                                                                                     |
| a start without `tenantBilling.pendingPlanQueryPort`                                                                                     | one warning: nothing makes the changes tenants schedule                                                                                                                                                                                                                                                                                                                                                                                                                                |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, points 1 to 3 are what is left.

1. **Renew subscriptions that wait for their change like any other**, their add-ons included. A
   renewal that leaves out rows whose `pendingEffectiveAt` has come leaves their windows behind:
   where the subscription ends before the change is made, the add-ons' last month is never charged.
2. **Name a change in `findDuePendingPlanChanges` until it is made**, also after the subscription or
   its contract has ended. A query that drops ended subscriptions leaves their last period
   uncharged. Where yours asks for a contract, see which one in step 3 of
   [A tenant is not deleted while a change of its plan is due and not made](#a-tenant-is-not-deleted-while-a-change-of-its-plan-is-due-and-not-made).
   Hand over `pendingEffectiveAt` and `pendingChangeVersionId` with it.
3. **Look for open `SCHEDULED_PLAN_CHANGE_FAILED` entries** in the audit log. A tenant whose change
   stays due is charged nothing from its date on, add-ons included, until its cause is removed. The
   reason `query-disagrees` is new: your query describes the change otherwise than your
   `SubscriptionUsagePort`, and `error` names both readings (`SC-CHG-043`).
4. **Before a plan change or a billing window your own code writes**, call
   `recordChargesBefore(tenantId, movesAt)` with the moment the new window opens, where you called
   `recordDueCharges`. The latter charges nothing from the date of a due change on, and a period
   skipped as the window moves is not found again.
5. **Where you implement `TenantSubscriptionWritePort` yourself**, read both new fields in
   `changePlanImmediate`: the billing day and the version in effect from `periodsCountFrom`, and
   `minimumTermUntil` into its column where it is not `null`. The compiler does not report a field
   you leave unread; the persistence contract does.
6. **Where you build one of the services above by hand, or replace `SubscriberChargeService` by a
   stand-in**, pass the new arguments, and give the stand-in both methods.
7. **Where you conclude an offer for a tenant whose subscription ended**, call
   `CheckoutOfferService.conclude` without `tx` and write the subscription in `within`. Where you
   conclude yourself with `takeBackWithin`, call `makeWhatWasDueBeforeTheEnd` before your
   transaction ([A tenant comes back](wire-the-backend.md#a-tenant-comes-back)).
8. **Where your interface words refusals itself**, let the tenant confirm again after each of the
   codes above, with the data loaded anew. Where a refused plan change or return carries
   `scheduledChange`, say that the reason is about that change, and that nothing was changed.

- **The first run after the update** makes the changes earlier versions left due, and charges from
  their date on each period that nothing has charged yet.
- **An add-on the old plan includes** can be booked only once the due change is made.
- **A `ContractFreezePort` of your own** need not set `metadata.pricedFrom`: the platform adds it to
  the contract it writes.
- **There is no migration**: no column, no constraint and no setting changes.
- **Requirement identifiers** you wrote down: `SC-PRIC-147` supersedes `SC-PRIC-146`, `SC-CHG-040`
  supersedes `SC-CHG-028`, `SC-PRIC-148` supersedes `SC-PRIC-115`, `SC-PRIC-149` supersedes
  `SC-PRIC-054` and `SC-CANC-042` supersedes `SC-CANC-004`; `SC-CHG-042`, `SC-CHG-043` and
  `SC-CANC-043` are new.
- **No codemod step**: the compiler names the two required fields, and the rest is behaviour.

How the pieces fit together is in
[A scheduled plan change comes due](wire-the-backend.md#a-scheduled-plan-change-comes-due).

### What a tenant is shown is what a booking does

Three things a tenant was shown did not match what happened next. Nothing in your code has to change
for them; two are worth a look.

| what the tenant does                                                                                               | before                                         | now                                                                            |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------------ |
| moves from 49 to 99 a month on 21 December, before your renewal job has come for the month paid to 1 December      | was shown 0 and charged 17.74                  | is shown 17.74 and charged 17.74 (`SC-CHG-044`)                                |
| books Signing, which needs document management, while neither the plan nor another add-on brings it                | the preview refused it, the booking charged it | both refuse it with `422 BUNDLE_FEATURE_DEPENDENCY_UNSATISFIED` (`SC-BUN-101`) |
| has a change from 99 to 49 a month made just while you announce that a feature is withdrawn and prices are reduced | could be left out of the announcement          | is told, and the plan it moved to is reduced                                   |

1. **Look for features that name others in `requires`.** An add-on that brings one of them can no
   longer be booked beside a plan that lacks what it needs, and its cancellation can no longer be
   taken back once what brought the feature has ended. The code is the one your page already handles
   from the preview. A feature agreed for the tenant alone (`customLimits.features`) counts, one
   that was replaced counts as the ones that replaced it once each of them (or what replaced it in
   turn) has code and as itself until then, and one you have withdrawn still counts; a feature
   marked `plannedOnly` does not, and neither does a plan granted for a trial or a pilot over the
   one booked. Chosen at onboarding, such an add-on is left out and named among the warnings; two
   that need each other are booked together, in whatever order they were chosen. Add-ons that run
   already keep running.
2. **Code of your own that calls `SubscriptionBundlesService`** gets the same refusal. Read
   `featureNeedsOf(tenantId)` before you open a transaction and pass the answer as `featureNeeds`:
   it is read on no transaction, and without it a feature agreed for the tenant alone does not
   count. A selection booked on one transaction names all its versions in `bookedWith`, so that each
   may bring what another needs.

Until the renewal has come, the preview of an upgrade in the same rhythm names no gross amount beside
the net one: the difference is then invoiced together with the period the renewal opens
(`SC-PRIC-122`).

### The menu groups its pages, and a page is called what the menu calls it

The menu of the administration is ordered by what an operator works on: Overview, Tenants, Billing,
Plans & add-ons, Operations. Invoices, open items and unmatched payments stand under **Billing**,
which is new. One section is open at a time, the one of the page shown until somebody opens another,
and a section with a single entry is that entry, without a heading (`SC-UI-035`). The title of a page
is its name in the menu, in every language (`SC-LANG-016`). Addresses, routes, capabilities and the
form of the manifest stay as they are. An application that names no section, no page and no title of
the administration, neither in its code nor in its tests, moves no page with `standardPageRoutes` and
pins no manifest hash, has nothing to change.

These names changed. The German ones are quoted, and every other name stays:

| Key in `nav`               | English, before    | English, now       | German, before            | German, now                 |
| -------------------------- | ------------------ | ------------------ | ------------------------- | --------------------------- |
| `sections.customers`       | Customers          | Tenants            | "Kunden"                  | "Mandanten"                 |
| `sections.billing`         | none               | Billing            | none                      | "Abrechnung"                |
| `sections.catalog`         | Product catalog    | Plans & add-ons    | "Produktkatalog"          | "Pläne & Pakete"            |
| `sections.system`          | System             | Operations         | "System"                  | "Betrieb"                   |
| `pages.tenants`            | Tenants            | All tenants        | "Mandanten"               | "Alle Mandanten"            |
| `pages.reconciliation`     | Reconciliation     | Unmatched payments | "Abgleich"                | "Ungeklärte Zahlungen"      |
| `pages.plans`              | Plans & versions   | Plans              | "Pläne & Versionen"       | "Pläne"                     |
| `pages.bundles`            | Bundles            | Add-ons            | "Bundles"                 | "Zusatzpakete"              |
| `pages.marketingCatalog`   | Marketing catalog  | Pricing page       | "Marketing-Catalog"       | "Preisseite"                |
| `pages.discovery`          | Discovery          | Features           | "Discovery"               | "Funktionen"                |
| `pages.featureWithdrawals` | Withdrawn features | Withdrawn features | "Zurückgezogene Features" | "Zurückgezogene Funktionen" |
| `pages.platformEmail`      | Platform email     | Email sender       | "Plattform-E-Mail"        | "E-Mail-Absender"           |
| `pages.audit`              | Audit log          | Audit log          | "Audit-Log"               | "Protokoll"                 |

The texts of these pages say the same: an add-on where they said bundle and, in German, "Funktion"
where they said feature. The switch that offers a plan or an add-on to the public says "Offered
publicly" or "Offer publicly" where it said "public catalog". Four pages had a title that differed
from the menu and lost it: "All plans", "Audit trail", "Pilot tenants" and "Platform email history"
are now Plans, Audit log, Pilots and Email history.

| before                                                                                                  | after                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| a section named in `navSection`, `sectionOrder`, `standardPageNavSection` or `localItemsSection`        | by its word, `overview`, `customers`, `billing`, `catalog` or `system`, which holds in every language; a name works as before, for a section of your own and for a platform section in the language the name is in |
| `nav.sections.customers` with the invoices, open items and unmatched payments                           | they stand in `nav.sections.billing`                                                                                                                                                                               |
| `SaNavMessages`                                                                                         | `+ sections.billing`, `+ projectPages` and `+ projectSections`, all three required                                                                                                                                 |
| `SaMessages['shell']['drawer']`                                                                         | `+ menu`, the name a screen reader gives the menu                                                                                                                                                                  |
| `buildSidebar(routes, sectionOrder?)`                                                                   | a third argument, optional: the `nav` catalogue the routes were built with. Pass it where the order names sections by their words and the interface is not English                                                 |
| `useNav(manifest)` called pages and sections by the platform's words only                               | by the words of the interface, with your overrides and languages; `locale` and `nav` in its options still come first                                                                                               |
| `defaultSectionOrder(…)`                                                                                | five names, in the new order                                                                                                                                                                                       |
| `platform-email-history`, which the menu opened, mounted by no route of `standardAdminChildren()`       | mounted, beside `email-history`                                                                                                                                                                                    |
| a tile of the dashboard led to the page's default address                                               | to the address `standardPageRoutes` gives it                                                                                                                                                                       |
| the links from a list or another record to a tenant's or a subscriber's record kept the default address | they lead below the address `standardPageRoutes` gives the list                                                                                                                                                    |
| an entry of the menu was marked on its own page                                                         | also on the pages below its list; it carries `aria-current`                                                                                                                                                        |
| `.sa-admin-drawer__section`, a `<div>` above its entries                                                | a `<button>` that opens them, only where there are two or more; the entries of a closed section are in the document and not displayed                                                                              |
| `navigation.standardPages` in the manifest                                                              | also names `subscriptions` and `promoCodes`, switched off where nothing serves them, and lists the pages in the order of the menu                                                                                  |

The titles that pages read before are gone from the catalogue. Each is replaced by the page's name
in `nav.pages`:

| gone                                                                                                                                                                                                               | now                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| `audit.title`, `dashboard.title`, `discovery.title`, `featureWithdrawals.title`, `invoices.title`, `maintenance.title`, `openItems.title`, `pilots.title`, `reconciliation.title`, `settings.title`, `users.title` | `nav.pages.<the same namespace>` |
| `bundles.header.title`                                                                                                                                                                                             | `nav.pages.bundles`              |
| `contractRegister.title`                                                                                                                                                                                           | `nav.pages.contracts`            |
| `email.provider.title`                                                                                                                                                                                             | `nav.pages.platformEmail`        |
| `email.history.title`                                                                                                                                                                                              | `nav.pages.platformEmailHistory` |
| `marketing.header.title`                                                                                                                                                                                           | `nav.pages.marketingCatalog`     |
| `plans.list.title`                                                                                                                                                                                                 | `nav.pages.plans`                |
| `promos.title`                                                                                                                                                                                                     | `nav.pages.promoCodes`           |
| `subscribers.list.title`                                                                                                                                                                                           | `nav.pages.subscribers`          |
| `tenants.list.title`                                                                                                                                                                                               | `nav.pages.tenants`              |
| `tenants.subscriptions.title`                                                                                                                                                                                      | `nav.pages.subscriptions`        |
| `discovery.runDiscovery`                                                                                                                                                                                           | nothing; no page showed it       |

1. **Where you pass `sectionOrder`, add `'billing'`.** Until you do, Billing stands below the
   sections you name. The platform's own order is
   `['overview', 'customers', 'billing', 'catalog', 'system']`.
2. **Where you wrote the name of a platform section, write its word.** This holds for `sectionOrder`,
   `standardPageNavSection`, `localItemsSection` and the `navSection` of your project pages.
   `'Customers'`, `'Product catalog'` and `'System'` name no section of the platform any more: in an
   order they place nothing, and a page that names one stands in a section of its own at the end of
   the menu. The other way round, a section of your own that is called `'Tenants'`, `'Billing'` or
   `'Operations'`, or one of the five words, is now the platform's. The same holds in
   German, where "Kunden" and "Produktkatalog" name no section any more and "Mandanten",
   "Abrechnung" and "Betrieb" are the platform's, and for what a language of your own calls them.
3. **Where your `i18n.overrides` or `additionalLocales` word a title that is gone, move the text to
   `nav.pages`.** The compiler reports the old key; where nothing compiles it, it is ignored and the
   page shows the platform's name. An override of `nav.pages` that you have renames the title as well
   from now on. One of `nav.sections.customers`, `catalog` or `system` still applies: see whether you
   want your word or the new one.
4. **Where you hand `PlatformEmailPage`, `EmailHistoryPage` or `UsersPage` a title**, remove it unless
   it is meant to differ from the menu.
5. **Where you mount an `EmailHistoryPage` of your own at `email-history`, claim
   `platform-email-history` as well.** That is the address the menu opens, and
   `standardAdminChildren()` mounts the platform's page there unless you name it.
6. **Where `standardPageRoutes` moves `tenants` or `subscribers`, mount the page of a single record
   below that address too:** `<address>/:slug` with `TenantDetailPage`, `<address>/:id` with
   `SubscriberRecordPage`. The links to a record lead there now. An example is at the end of
   [The menu](build-the-admin-frontend.md#the-menu).
7. **Look through the tests and the documentation that call a page by its name.** A browser test that
   clicks an entry in a closed section opens the section first, or goes to the address.
8. **In a language of your own, add `nav.sections.billing` and `shell.drawer.menu`**, and translate
   the changed names again. What you leave out reads in the language it is based on. **Where you build
   the whole catalogue instead**, the three keys of `SaNavMessages` are required. Where no compiler
   says so, `buildRoutes` throws on a `nav` without them once the manifest holds a page or a section
   of your own, and the menu is gone with it.
9. **Where your pipeline pins the manifest's hash, take the new one** from `<your-app> manifest hash`.
   The order of the pages is part of it.

- **Your own pages and sections can have a name in each language**, under `nav.projectPages` and
  `nav.projectSections`. Without one they are called what the manifest calls them. An added language
  does not read what you wrote for the language it is based on.
- **Refusals an operator reads** say add-on and unmatched payment as the pages do, and the German ones
  "Zusatzpaket" and "Funktion". The codes and their fields are unchanged.
- **The dashboard's tiles** for the platform's pages stand in the platform's order of the menu. Your
  own pages follow them, and an order you give the menu does not reach the tiles.
- **`localItems` in a section nothing else is in** stand where the order of the sections puts it.
  Until now such a section stood at the end of the menu.
- **A backend that is not updated yet** serves the pages in the old order. The sections are the same,
  and only the order inside them is the old one.
- **There is no migration**: no table, no route and no setting changes.
- **No codemod step**: whether a text names a section of the platform or one of your own is yours to
  say.

The sections, their words and how to name your own are in
[The menu](build-the-admin-frontend.md#the-menu).

### The add-ons page takes what is typed, and the pricing page stores a field when it is left

Publishing an add-on's draft used to publish what was stored last: a price typed and not saved was
not in it. It now stores the form first (`SC-UI-036`), and asks for a change note, which the
administration no longer lets a version go out without. A field of the pricing page is stored when it
is left (`SC-UI-037`). An application that words no text of these pages in its `i18n` and tests none
of them has nothing to change.

| before, in `SaMessages` (`@saasicat/ui-vue`)                          | after                                                                                                                          |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `bundles.validation`, with four sentences about dates and prices      | `versionDraft.problems`, a sentence for each entry that cannot be saved or published                                           |
| `bundles.page.strictWarnings`, `bundles.publishDialog.strictWarnings` | `versionDraft.hintsTitle` and `versionDraft.hints`, a sentence for each code of the check                                      |
| `bundles.page.loadError`                                              | gone: the page says the server's reason                                                                                        |
| `bundles.publishDialog.loadingDiff`, `regressionBodySuffix`           | gone                                                                                                                           |
| `bundles.compatPicker.summaryOne`, `summaryMany`                      | `bundles.editor.overlapOne`, `overlapMany`                                                                                     |
| `bundles.create.planCompatHint`, `bundles.editor.validityHint`        | gone: the hint of the plans and the one under the last day say it                                                              |
| `bundles.compatPicker.overlapQuotas`                                  | gone: a quota of the add-on adds to the plan's, so nothing is paid twice                                                       |
| `bundles.kpis.draftsSub` with `{count}`                               | the same key without a value: an add-on has at most one draft, so the tile counts both                                         |
| —                                                                     | `bundles.page.publishedMeanwhile`, `publishedMeanwhileAndStored`, `discardedMeanwhile`, `bundles.editor.everyPlan`             |
| —                                                                     | `bundles.publishDialog.bookableWith`, `everyPlan`, `untilNow`, `noContent`                                                     |
| —                                                                     | `bundles.create.errorLabelMissing`, `firstChangeNote`, `bundles.versionStrip.noFirstDay`                                       |
| —                                                                     | `bundles.publishDialog.offer`, `offeredPublicly`, `offeredPrivately`, `noPrice`, `planPrice`, `planPriceValue`, `previousEnds` |
| —                                                                     | `marketing.admin.trialDaysProblem`, `notStored`                                                                                |

1. **Where your `i18n.overrides` name a message that is gone**, move the text to the one in the
   second column, or delete the entry. The compiler names the key; where nothing compiles it, it is
   ignored. Most other texts of `bundles` are worded anew under the same key: look whether yours
   still says what the page does.
2. **In a language of your own**, translate the new messages. What you leave out reads in the
   language it is based on; a catalogue you build whole needs all of them.
3. **Where a browser test publishes an add-on**, let it fill in the change note first. A test that
   types a field of the pricing page leaves the field before it reads what was stored.

There is no codemod step: whether your words still fit is yours to say. The refusals of an add-on's
version that an operator reads are worded anew too, under the codes they had.

The refusals of a version's days, a plan's as well as an add-on's, carry those days in `params` as
`YYYY-MM-DD` and name them in `dayParams`; until now they stood there as timestamps. A client that
reads `params.validFrom`, `validUntil`, `previousValidFrom`, `previousValidUntil` or
`requiredValidFrom` gets a day. The fields beside `params` in the body are unchanged, and so is what
an entry that is no date answers.

### The plans page takes what is typed, and says every refusal itself

The texts of the plans page are worded anew, most of them under the same key. An application that
words no text of `plans`, `planDetail`, `planEditor` or `planVersions` in its `i18n`, tests none of
them and does not call `useBulkPublish` has nothing to change.

| gone from `SaMessages` (`@saasicat/ui-vue`)                                                                                                                                                                                       | instead                                                                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| every `plans.page.error…` but `errorPlanAlreadyRemoved` and `errorDraftAlreadyRemoved`; `planDetail.terminateDialog.errorDateNotFuture`, `errorVersionNotLive`, `errorNotImplemented`, `errorFailed`                              | `errors`, and `errors.codes` for each code                                        |
| `plans.regressionFields`                                                                                                                                                                                                          | `planVersions.diffFields`                                                         |
| `plans.list.actionOpenInCockpit`                                                                                                                                                                                                  | `plans.list.actionOpenPlan`                                                       |
| `planEditor.header.supersedeNoteBefore`, `supersedeNoteAfter`                                                                                                                                                                     | `planEditor.header.supersedeNote` with `{day}`                                    |
| `planEditor.basket.until`                                                                                                                                                                                                         | `planEditor.basket.validUntil`                                                    |
| `planEditor.editor.validUntilHintFallback`, `checklistTenantImpact`, `planEditor.catalogPreview.footerChangeNote`                                                                                                                 | nothing: a tenant is offered the version, and the note is not on the pricing page |
| `planDetail.impact`; `planDetail.header.backToList`, `viewInCatalog`, `draftAlreadyOpen`; `planDetail.versions.colPricing`, `colEffect`, `colImpact`, `colChangeNoteShort`, `tenants`, `empty`, `publish`, `viewDiff`, `updated…` | nothing: no page shows them                                                       |
| `planDetail.diff.title`, `noComparison`, `noChangesDetected`, `sectionLabel…`, `priceYearMonthLabel`, `pricePair`                                                                                                                 | nothing: no page shows them                                                       |
| `planVersions.compareEnd`, `status`, `timeline`, `diff`, `format`                                                                                                                                                                 | nothing: no page shows them                                                       |

1. **Where your `i18n.overrides` name a message that is gone**, delete the entry. The compiler names
   the key. `planVersions.bulkPublish.changeNoteRequired` carries `{version}` now;
   `plans.createDialog.errorKeyExists` has lost its `{key}`, and `planDetail.diff.emptyText` its
   `{selected}`. If yours words `shell.mfa.invalidCode`, look at `shell.mfa.codeOrSession` as well:
   it is said where a `401` does not name what it refused, a code or a session that has ended.
2. **Where you call `useBulkPublish`**, pass `draftEndpoints` beside `endpoints`:
   `{ plan: (id) => '/api/v1/admin/catalog/plan-versions/' + id }`, with the prefix of your
   application. The change note is stored there before each draft is published; the publish route
   reads none, so without it the note is lost. A failed item's `error` is the sentence of the refusal
   and no longer begins with `HTTP 409:`. A second `run` sends only what is not published yet.
3. **Where a client of your own reads a refusal of a plan or of an add-on**, read its `code` and
   `params`. The codes are the ones they were; the English `message` is worded anew, a number that
   stood in it is in `params` as well, and `params.operation` is gone from
   `PLAN_HAS_PUBLISHED_VERSIONS`, the refusal to delete a plan.
4. **Where a client of your own moves the days of a plan version** that is published and not on sale
   yet, expect a `422` from `PATCH …/plan-versions/:id`. Its first day is the day after the last one
   of the version before (`PLAN_VERSION_VALID_FROM_NOT_GAPLESS`) and a day to come
   (`PLAN_VERSION_VALID_FROM_NOT_FUTURE`, a new code). Whatever else publishing refuses about the
   two days is refused there as well, with its `PLAN_VERSION_VALID_…` code. The route stored any day
   before. Days sent as they stand are not judged.

There is no codemod step: whether your words still fit is yours to say.

### The sign-in page says "Administration" under the name

What stands under the name of the application was "SuperAdmin" where the application named nothing.
It is a word of the catalogue now, `shell.header.brandTag`: "Administration", in German
"Verwaltung". An application that names its own keeps it, in this order:

1. `app.label` of `saas.yaml`, which the page reads from the boot response,
2. `brand.tag` of `createSuperAdminApp`,
3. the word of the catalogue, in the language of the page.

**Where your `saas.yaml` says `label: SuperAdmin`, delete the line.** The value was the example in
the schema, and it stands before the word of the catalogue in every language. A label of your own,
such as "MyApp Cockpit", stays. The line under the name is empty until the boot request answers or
fails. A caller of `resolveLoginBranding` of its own passes the word as `tag`; without one, `tag`
is empty.

**Where a page of yours reads `useSuperAdminBrand().tag`**, it is `undefined` now unless you set
`brand.tag`; it was "SuperAdmin". Take `useSaMessages('shell')` and its `header.brandTag` in its
place. No compiler finds this, since `tag` was optional before.

**The administration behind it follows the same word.** Under the name in the menu, beside the
version, stood "SuperAdmin" as well, and so did it after the name in the title of a page the menu
does not name, such as one tenant's. Both read the word of the catalogue in the operator's language
now and change with it. A name of your own stays, in this order:

1. the prop `brandTag` of `AdminLayout`,
2. `brand.tag` of `createSuperAdminApp`,
3. the word of the catalogue.

`app.label` of `saas.yaml` stands on the sign-in page only: to read your own name in both places, set
`brand.tag` too. An empty `brandTag` or `brand.tag` counts as none, so the word of the catalogue
stands there. A `brand.tag` you set already now also stands in that title: "NotesApp Cockpit" where
it said "NotesApp SuperAdmin".

There is no codemod step: whether the label is yours is yours to say.

### A tenant is not deleted while a change of its plan is due and not made

**This changes what happens to your tenants.** A subscriber on STANDARD chose STARTER from
1 December, and the change could not be made. From that date on their account charged nothing, since
the price of the new plan holds from its date (`SC-PRIC-155`). Their subscription ended on
1 January, and on the deletion day their tenant was deleted. December was never charged, and could
not be any more. Now the run waits: it holds the deletion from its day on until the change is made,
says so in the server log once a day, and keeps `plan-change-due` with the end (`SC-PRIV-035`). The
operator reads the reason on the tenant's page and with `tenants delete-now`, and can delete the
tenant all the same, giving up what is not charged (`SC-ADM-075`). The day the tenant was told and
its reminders stay as they are.

**The run also charges first what a tenant still owes.** Before it begins the deletion of a tenant
nothing holds, it calls `SubscriberChargeService.recordChargesBeforeErasing` for it, and begins
nothing where that fails. So a charge that could not be written when the change was made is written
here, and the periods your renewal never opened as well. Expect such charges, and the invoice for
them, for a tenant whose account was left behind. Where the account cannot be read at all, the
deletion is held as `account-unreadable`: the page says so, and the operator may delete the tenant
all the same.

**While a change is due, `recordDueCharges` charges everything before its date**, also a period your
renewal has not opened. Until now it passed over such a period, and once the change was made, one of
an add-on that ended with it, or in the rhythm the change left, could not be charged any more.

**A change the end settles keeps no month from being charged.** A change into the year that falls
before the end of the subscription, whose first year would run past that end, is never made
(`SC-CANC-043`), but it stays on the row. `computeNextPeriod` and `computeNextBundlePeriod` took it
for one a run still makes, so a renewal that came after the end left the last months unopened, and
nobody charged them. Both now open them, where you pass `pendingBillingCycle` (step 9).

| before                                                          | after                                                                                                                        |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| the deletion day of a tenant whose change of plan is due        | the run holds it, where you pass `tenantBilling.pendingPlanQueryPort`; without it nobody makes the change, and it is deleted |
| a tenant whose account cannot be brought up to date on that day | its deletion does not begin, and the next run tries again; where the account cannot be read, it is held                      |
| `PlatformDeletionHold`, `PLATFORM_DELETION_HOLDS`               | `+ 'plan-change-due'`, as the last one                                                                                       |
| `TenantDeletionHalt` and the `reason` of a halt                 | `+ 'plan-change-due'`, `+ 'account-unreadable'`                                                                              |
| `PlatformDeletionHoldReason`                                    | the same two; `PLATFORM_DELETION_UNKNOWNS` lists `'pilot-unknown'` and `'account-unreadable'`                                |
| `DeletionHoldInputs` (`@saasicat/core`)                         | `+ planChangeDue: boolean`, `+ accountUnreadable: boolean`, both required                                                    |
| `deletionHoldReleaseEffect`, `deletionHoldReleaseText`          | take a hold the operator can take away: a pilot or a suspension                                                              |
| the two checks on what held a deletion                          | allow `plan-change-due`                                                                                                      |

1. **Apply `constraints.postgres.sql` before the new version starts:**

    ```bash
    psql "$DATABASE_URL" -f node_modules/@saasicat/spec/sql/constraints.postgres.sql
    ```

    It is safe to run twice, and the version you run now works on with it until the first hold is
    kept (below the steps). **Where you copied its checks into migrations of your own**, write one
    that drops
    `subscription_ends_deletion_held_by_the_platform` and
    `subscriber_tenant_deletions_held_by_the_platform` and adds them again as they stand in that file.
    Without it no such tenant is deleted, but the run counts it as `failed` every quarter of an hour,
    and the operator's own deletion of it fails on the check.

2. **Look for changes that wait already.** An audit entry `SCHEDULED_PLAN_CHANGE_FAILED` of a tenant
   whose subscription has ended, and whose change was not made since, names one that is held from its
   deletion day on. Put its cause right
   ([A scheduled plan change comes due](wire-the-backend.md#a-scheduled-plan-change-comes-due)), or
   delete the tenant with your own hand. The wait does not end by itself.
3. **Where you name the changes that are due yourself**, in `findDuePendingPlanChanges`, name a
   change until it is made, also after the subscription ended. A change you leave out is never made,
   and holds the deletion of a tenant that has or had a contract for good; the audit log then has no
   entry of it. **The simplest is to name every change whose date has come**, except in a trial: what
   a cancellation settled, the platform declines itself.

    Where the platform writes your contracts (`contractFreeze`), a change you name of a tenant
    **without a contract** writes its first one, a pilot's as well, and from then on the tenant is
    charged. The contract begins on the date of the change. The account begins with the period that
    runs as the change is made, or with the last one where the subscription has ended: periods between
    the date and that one are not charged. If you do not want such a contract, leave the change out:
    the platform does not hold the deletion of a tenant that never had a contract for it, and the
    administration does not show it (`SC-ADM-078`). Which changes to name then goes by the
    subscription:

    | the subscription | name the change where                                   | because                                                             |
    | ---------------- | ------------------------------------------------------- | ------------------------------------------------------------------- |
    | runs             | the tenant has a contract in force today                | the change takes that contract's place                              |
    | has ended        | the tenant has or had any contract, whatever its status | the contract ended with the subscription, so none is in force today |

    What such a query easily gets wrong:

    - **A subscription has ended** once `canceledEffectiveAt`, or `canceledAt` where that is empty,
      is at or before `now`, or where it reads `CANCELED` with neither date set. `subscriptionHasEnded`
      from `@saasicat/nest/entitlement` answers it. Do not go by `status` alone: an ordinary
      cancellation leaves it as it was, so a subscription that is over may still read `ACTIVE`. Taken
      for one that runs, it has no contract in force, its change is left out, and the deletion waits
      without end.
    - **Do not ask for a contract in force at the date of the change.** An add-on booked after that
      date has replaced it, so it reads `superseded`, and the filter finds none.
    - **A tenant whose contract has ended, or has not begun yet, while its subscription runs** is left
      out by the first row, but it is not one that never had a contract: its page shows the change,
      and once the subscription has ended, the second row names it. The run then writes it a
      contract from the date of the change and charges that time. If you do not want that, conclude
      a contract with it, or take the change off its subscription, before the end.

4. **Where you implement `SubscriptionUsagePort` yourself**, answer `listByIds` with the whole
   record, as `findForTenant` does: `status`, `billingCycle`, the cancellation dates and the
   scheduled change (`pendingPlan`, `pendingBillingCycle`, `pendingEffectiveAt`) beside `isPilot`. A
   change left out reads as none: the tenant is deleted on its day, and what it owes is lost. The
   persistence contract (`@saasicat/persistence-testing`) checks it with "carry the change each has
   scheduled and its cancellation".
5. **Where you `switch` exhaustively** over the reasons a deletion is held for, or build
   `DeletionHoldInputs` yourself, add the cases and the fields. The compiler names each.
6. **Where you word the administration in a language of your own**, add `plan-change-due` and
   `account-unreadable` to `reasons` and `onceGone` of `tenants.detail.deletion`, and
   `plan-change-due` to its `byOperator.heldBy`. `byOperator.uncharged` is new there too.
7. **Where you build `TenantDeletionService`, `TenantDeletionReadingService` or
   `TenantOperatorDeletionService` by hand**, pass your `PendingPlanQueryPort` as one more argument,
   and your `SubscriberChargeService` after it. Without them nothing is waited for and nothing is
   charged first.
8. **Where you build an `AdminTenantDeletionPreviewAllowed` yourself**, such as in a test, add
   `uncharged`; and where you call `tenantDeletionPreviewWording` of `@saasicat/ui-vue` yourself, hand
   it `money(amount, currency)` beside your writers of days. The compiler names both.
9. **Where your renewal job calls `computeNextPeriod` and `computeNextBundlePeriod`**, pass
   `pendingBillingCycle` beside `pendingEffectiveAt`: to the first with the subscription, to the
   second in the plan's context. Without it both answer as before, and the last months before such an
   end are charged only by the run that deletes the tenant. The first run that passes it may charge
   the last months of subscriptions that ended long ago: look at the ended rows with such a change
   before you deploy.

- **An older version does not read `plan-change-due`.** Once an end carries it, the deletion run of
  an older version fails for every tenant — its log says that a row of `subscription_ends` holds
  `'plan-change-due'`, "which is none of pilot, suspended" — and so does every page that reads that
  end. So here the instances are not replaced one after another, as in
  [Switching every instance over](#switching-every-instance-over): stop every older one before the
  first new one starts.
- **Going back**, once an end carries it: an older version deletes such a tenant on its next run, and
  what is owed is lost. So first suspend each of them, which holds the deletion in an older version
  too, and only then take the finding off its end, where that version keeps its own:

    ```sql
    SELECT "tenantId" FROM subscription_ends WHERE 'plan-change-due' = ANY ("deletionHeldBy");
    -- once each of these tenants is suspended:
    UPDATE subscription_ends SET "deletionHeldFrom" = NULL, "deletionHeldBy" = '{}'
    WHERE 'plan-change-due' = ANY ("deletionHeldBy");
    ```

    The record of a deletion that has begun is evidence and stays as it is: once one names
    `plan-change-due` in `heldBy` of `subscriber_tenant_deletions`, an older version cannot show the
    deletions of that subscriber, and there is no going back.

- **The preview of a deletion by hand names what is not charged yet**, per currency and net
  (`uncharged`, `SC-ADM-080`), in the dialog and with `tenants delete-now`. Nothing charges it first:
  start your charging job before you delete the tenant, if you want it. Where your renewal has
  periods to catch up on, their amount is named apart: that job has to run first.
- **Requirement identifiers** you wrote down: `SC-PRIV-035` and `SC-ADM-080` are new, and
  `SC-ADM-075` supersedes `SC-ADM-061`.
- **Added:** in `@saasicat/core` `deletionDayIsWithheld`, whether a tenant is told no deletion day,
  and the types `TenantUncharged` and `TenantUnchargedAmount`; in `@saasicat/ui-vue` the type `ReleasedDeletionHold`.
- **No codemod step**: the migration, the cause of a change that waits and your own code are yours.

### A change of plan that was not made shows on the tenant's page

`TenantDetailPage` says above everything else when a scheduled change of plan, or the move off a
retired plan version, was due and was not made: since when, what is not charged meanwhile, and why,
with what the operator can do (`SC-ADM-078`). Until now the reason stood in the audit log alone. Where
the platform writes your contracts (`contractFreeze`) and makes the scheduled changes, that of a
tenant that never had a contract is shown only once a run tried it: you may leave it out of
`findDuePendingPlanChanges` until the tenant concludes a contract, and nothing is wrong then. How
it reads and when it waits for the run:
[A scheduled plan change comes due](wire-the-backend.md#a-scheduled-plan-change-comes-due).

**With `SaaSiCatModule`, its own manifest and a shipped persistence bundle there is nothing to do.**
Otherwise:

1. **Where you build the manifest yourself**, announce `subscriptions.changesNotMade`
   (`CHANGES_NOT_MADE_CAPABILITY`) wherever you announce `deletions.read`. Without it the page shows
   no notice; the section "Deletion" then still names the audit log as the place of the reason.
2. **Where your persistence is your own**, provide an `AuditQueryPort` as `core.auditQuery`, or pass
   it as `adapters.auditQuery`. The platform asks it for one tenant and one action at a time, so a port
   that refuses anything else is enough. Without one the notice comes two days after the date and says
   that the page cannot read the audit log. For a scheduled change of a tenant that never had a
   contract it then does not come at all where the platform writes your contracts, even where an
   attempt failed.
3. **Where you have a tenant page of your own**, read `GET admin/tenants/:slug/changes-not-made`, or
   use `useChangesNotMade` and `changeNotMadeWording` from `@saasicat/ui-vue`.
4. **Where you mount `TenantDeletionAdminModule` by hand**, its `imports` bring
   `ChangesNotMadeService` into scope as well, or it does not start: Nest cannot resolve it. The
   `TenantBillingModule` you built exports it, and takes the port of step 2 as `auditQueryPort`.
5. **Where you word the administration in a language of your own**, add
   `tenants.detail.changesNotMade`, and read the reason `plan-change-due` in
   `tenants.detail.deletion` again: it now names the notice beside the audit log.

What reads differently without anything done:

| before                                                                                                          | after                                                                               |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `BUNDLE_INCOMPATIBLE_WITH_PLAN`, `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`, `BUNDLE_CYCLE_EXCEEDS_PLAN`: their `params` | `+ bundleName`, the add-on the refusal is about                                     |
| the sentences of these three codes                                                                              | say "add-on" where they said "bundle", in German "Zusatzpaket" and "Paket"          |
| `SCHEDULED_PLAN_CHANGE_FAILED` for a second add-on that does not fit the plan, once the first is put right      | an entry of its own; before, only the first was recorded until the server restarted |

- **Added:** in `@saasicat/core` `CHANGES_NOT_MADE_CAPABILITY`, `RECORDED_CHANGE_FAILURES` and the
  types `AdminChangeNotMade`, `AdminChangeNotMadeReason` and `AdminChangesNotMade`; in
  `@saasicat/nest` `ChangesNotMadeService` and `ADMIN_AUDIT_QUERY_PORT_TOKEN`, which is not the
  token of the same port in `@saasicat/cli`; in `@saasicat/ui-vue` `changesNotMade` of
  `tenantsResource`, `useChangesNotMade`, `changeNotMadeWording` and `refusalSentence`.
- **No codemod step**: a capability, a port and the words of your own language are yours.

### An add-on's description and translations are on the pricing page

**Before you update, read what stands in the field "Description" of every add-on, and in its
translations. It becomes public.** `GET public/marketing-catalog` answered the description of an
add-on only where a marketing entry gave one, and the administration offers no such entry for an
add-on: the pricing page showed none, and a note written there stayed inside. Now it is answered to
anybody who asks, for every add-on that has a version on sale with "Offer publicly" chosen
(`SC-MKT-038`). The administration says so below the field. A past or coming day (`?asOf=`) does not
get around that: for an add-on today's catalogue does not show, it answers no description and no
translation written at the add-on.

This lists what you wrote, for every add-on with a published version offered publicly, whether it is
on sale today, only later or no longer:

```sql
SELECT b."bundleKey", b."label", b."description", b."i18n"
FROM bundles b
WHERE b."deletedAt" IS NULL
  AND EXISTS (
      SELECT 1 FROM bundle_versions v
      WHERE v."bundleId" = b."id" AND v."marketed" AND v."publishedAt" IS NOT NULL
  )
ORDER BY b."bundleKey";
```

The column `i18n` may hold a language that `marketing.availableLocales` no longer names. The
administration does not show such a translation, and `?lang=` answers it all the same: remove it in
the database.

| `bundles[]` of `GET public/marketing-catalog`, where no marketing entry is written | before           | after                                                            |
| ---------------------------------------------------------------------------------- | ---------------- | ---------------------------------------------------------------- |
| `description`                                                                      | `''`             | the add-on's translation in the language asked for, else its own |
| `label` in a language other than the default                                       | the add-on's own | its translation in that language, else its own                   |

Where your application writes marketing entries for add-ons (`targetType: 'BUNDLE'`), an entry in the
language asked for still comes first. An entry in the default language alone now stands behind the
add-on's translation: a text in the reader's language comes before one in another.

1. **Where a description is a note of your own**, move it out of the field before you update, or clear
   the field.
2. **Where a page of yours shows add-ons from this catalogue**, look at it once: a place that stood
   empty has a text now. `OnboardingConfigurator` and `PublicBundleGrid` show it below the name.

An offer, a contract and an invoice name the add-on as before, in the default language.

`GET billing/bundles` answers as before too: `description` is `null` there, whatever is written at
the add-on, and a marketing entry in the language asked for comes along under `marketing`, with its
own description, one marked hidden included.

- **Requirement identifiers** you wrote down: `SC-MKT-037` supersedes `SC-MKT-003`, which said that
  an add-on without a marketing entry is not shown; it always was, by the mark of its version.
  `SC-MKT-038` is new.
- **Added:** `translatedText` in `@saasicat/core`, what a catalogue entry says in a language.
- **No codemod step**: which of your texts are meant for the public is yours to say.

### The texts of the administration are worded anew

**Check steps 1 and 2 in every application.** Promotions written in several languages are what your
prospects see, and every application has a login adapter. Each of the other steps begins with whom it
is for.

**What looks different without anything done:**

- **Every day** is written as the operator's language writes days, and whoever did something is
  named: by their address, as "Platform", or with "(command line)" behind the address. The details of
  an entry in the audit log still show the whole tag, such as `web:owner@example.com:app`.
- **Words stand where raw values stood**: the state and the kind of a promo code, the state of a
  subscription, a role. The page of a promo code lists its settings and its statistics.
- **A list that did not load says so**, with the reason and a button to try again.
- **A password the server generated opens in a dialog** and stays until the operator confirms having
  it, for a new pilot and for a reset. The page cannot be left before that.
- **The strips "Live operation" and "locked out" stand in the header**, where they can be seen. The
  header is taller while one is shown. They stood hidden behind it.
- **Every price of a plan, an add-on, a promotion or a promo code** is written in the currency of your
  settings, on the pages and at the fields. "€" was fixed there. An installation that sells in euro
  sees no difference.
- **The pricing page** shows in its preview a promotion's texts as the public catalogue answers them,
  and a promotion is deleted in a dialog.
- **The invoice register** writes a month out, "July 2026". The value sent stays `2026-07`.

**What you may have to do:**

1. **If your promotions are written in several languages**, read them once. Each missing text is now
   taken from the German by itself: the badge and the fine print in the public catalogue, the badge
   in a checkout offer, which carries no fine print. A promotion with an English badge and no
   English fine print shows the German fine print to English prospects. The German texts used to
   stand in only where nothing was entered for the language.
2. **If your login adapter words its own refusals**, look at the codes. For `BAD_CREDENTIALS` and
   `NOT_SUPER_ADMIN` the page says its own sentence, whatever `message` holds. Where the adapter
   throws what the server answered, the page says the platform's sentence for the server's code, not
   its English message. The text of the error itself is not shown: to say a sentence of yours, return
   it as `message`, with a code of your own or none
   ([What the sign-in page says](build-the-admin-frontend.md#what-the-sign-in-page-says)).
3. **If you pass `notify`**, your port no longer receives a generated password; it came as the
   `caption` of a notification. If a mail is sent again and fails, what the mail server answered is
   the `caption`, and `message` is the sentence of the page.
4. **If your pilot route sends an email with the password**, override
   `pilots.createDialog.sectionAdminSub`: the form says that none is sent
   ([The pilot routes are yours](build-the-admin-frontend.md#the-pilot-routes-are-yours)).
5. **If you mount `PromoCodeDetailPage` yourself**, pass `editPlans` in its `options`: without it the
   plans of a code stand there by their keys. `redemptionsColumns` take the place of the platform's
   columns, so leave them out, or write the state of a redemption with `nameOfValue` and
   `promos.redemptionStatus`.
6. **If your promo codes carry fields of your own**, `PromoCodeDetailPage` no longer prints them as
   JSON. Fill its slots, `config` with `{ promo }` and `stats` with `{ stats }`.
7. **If you read `userEmail` of the audit entries** and your application writes actors in a form of
   its own, such as `import:nightly`, it is `null` for those. It held a piece of that text. Read
   `actorTag`, which is as you wrote it.
8. **If you call `promoMomentOf`**, pass the language as a third argument: `intlLocale` of
   `useSuperAdminI18n()`. It writes the moment as that language does, not as `YYYY-MM-DD HH:mm:ss`.
9. **If you build a `SuperAdminI18n` yourself**, add `messagesFor(locale)`, or take
   `createSuperAdminI18n()`, which has it.
10. **If your `i18n.overrides` or `additionalLocales` name a message that is gone**, move the text or
    delete the entry. The compiler names the key; where nothing compiles it, it is ignored.
11. **If you call `formatCurrency`** of `@saasicat/ui-vue`, pass the language and the currency; both
    were optional and stood for English and euro. For a price of your catalogue take `money` of
    `useInstallationCurrency()`, for an amount of an invoice or a contract the currency beside it. The
    compiler names each call.
12. **If you build the whole catalogue**, add the new messages. An added language needs none: what you
    leave out reads in the language it is based on.

| gone from `SaMessages` (`@saasicat/ui-vue`)                                                                      | instead                                                            |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `common.apply`, `notes`, `copied`, `hide`, `archived`, `published`, `required`, `optional`, `perYear`            | nothing: no page shows them                                        |
| `users.errorAction`, `email.errorAction`, `promos.list.actionFailed`, `pilots.list.actionFailed`                 | nothing: the page says the reason                                  |
| `audit.filterButton`, `tenants.draft`, `maintenance.form.lockTitle`, `lockSubtitle`, `maintenance.open.lockedAt` | nothing: no page shows them                                        |
| `users.resetPassword.otpMessage`, `otpAcknowledge`                                                               | `common.issuedPassword.handOver`, `acknowledge`, without the value |
| `pilots.list.createdPasswordCaption`                                                                             | `pilots.list.createdPasswordTitle`, without the value              |
| `pilots.createDialog.invitationHint`                                                                             | nothing: no email is sent                                          |
| `marketing.promotionsTab.badgePlaceholder`, `fineprintPlaceholder`                                               | `badgeLabel`, `fineprintLabel` there                               |
| `marketing.promotionsTab.deleteConfirm`                                                                          | `deleteTitle`, `deleteMessage` there                               |

| new in `SaMessages`, required in a catalogue you build whole                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------- |
| `errors.values`                                                                                                                       |
| `common.copiedPassword`, `common.actor`, `common.issuedPassword`                                                                      |
| `shell.header.brandTag`, `shell.projectPageMissing`                                                                                   |
| `tenants.subscriptions.statuses`, `subscribers.contracts.noticeDaysOne`, `users.roles`                                                |
| `promos.status`, `valueTypes`, `redemptionStatus`, `form.billingCycleAny`, `detail.unlimited`, `detail.allPlans`, `detail.statistics` |
| `pilots.list.createdPasswordTitle`, `email.provider.testSucceeded`                                                                    |
| `bundles.fields.descriptionHint`, `bundles.create.descriptionHint`, `bundles.create.summaryPlanCompatOne`                             |
| `discovery.capabilityKinds`, `saveFailed`, `scanFailed`, `quota.enforcementModes`                                                     |
| `marketing.toolbar.version`, `language`, `currency`, `marketing.cta.trialOne`, `marketing.preview.trialNoteOne`                       |
| `marketing.promotionsTab.badgeLabel`, `fineprintLabel`, `emptyTextHint`, `deleteTitle`, `deleteMessage`                               |

`tenants.detail.changesNotMade` and the two new reasons of `tenants.detail.deletion` are required as
well; the sections about them are above.

Some messages kept their key and say something else. Look at yours, if you override one of them:

| the same key                                                                                                                 | what is different                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `shell.header.productionWarning`                                                                                             | the whole text of the strip; "PRODUCTION" no longer stands in front of it           |
| `marketing.promotionsTab.amountUnit`, `introPriceUnit`                                                                       | carry `{currency}`; "€" was fixed                                                   |
| `promos.form.valueTypeAbsolute`, `valueTypeAbsoluteSub`, `valueAbsoluteLabel`, `minAmountLabel`                              | carry `{currency}` as well                                                          |
| `planEditor.basket.perMonthUnit`, `perYearUnit`, the same two in `bundles.fields`, `bundles.editor.changeNotePlaceholder`    | carry `{currency}` as well                                                          |
| `promos.form.allowZeroInvoice`                                                                                               | carries `{amount}`, zero in the currency of your settings                           |
| `marketing.promotionsTab.chipIntro`                                                                                          | `{price}` comes with its currency; a "€" of yours behind it stands there twice      |
| `marketing.preview.promoBadgeFallback`                                                                                       | only the badge a new promotion begins with, no longer shown for one without a badge |
| `marketing.cta.trial`, `marketing.preview.trialNote`, `bundles.create.summaryPlanCompat`, `subscribers.contracts.noticeDays` | said for several only; one has the key with `One` behind it                         |
| `pilots.createDialog.sectionAdminSub`                                                                                        | says that no email is sent                                                          |

Most other texts are worded anew under the key they had: see whether yours still says what the page
does.

**Added** in `@saasicat/ui-vue`:

- `useActorName` and `actorName` name whoever did something, with the type `ActorNameWords`.
- `nameOfValue` writes a value of the platform by its name, and `asSent` one that has none.
- `promoDiscountText`, `promoCountText` and `amountOf` write what a promo code takes off and how often
  it was used, with the type `DiscountWriting`; `promotionTypeNames` names the kinds of promotion.
- `useInstallationCurrency` writes a price in the currency your settings name, with the type
  `InstallationCurrency`.
- `formatMonth`, `currencySign`, `DEFAULT_CURRENCY` and `languageOf`, and `copySecret` of
  `useCopyText()`.
- `useAdminErrorText` takes a sentence for a `401` without a code, for a page where that does not mean
  a session that ran out. `promoStatusTone` takes any text.

**Added** in `@saasicat/core`:

- `readActorTag` and `actorSourceOf` take an actor tag apart, with the types `ActorTagParts` and
  `ActorSource`. `UNKNOWN_ACTOR` is the `email` of a request that named nobody.
- `isDeletionActorRole` tells the role that a deletion leaves in place of a person.
- `promotionTextsFor` and `PROMOTION_FALLBACK_LOCALE` are the rule of step 1.

There is no codemod step: a message that is gone has no successor a program could name, and whether
your words still fit is yours to say.

### The tenant's pages call a plan and an add-on by their names

The plan section, the add-ons page and the plan as it was concluded show the names of plans, add-ons,
features and quotas where a key, the id of a version or raw data stood. A subscription that is over
says "Ended". `TenantPlanSection`, `TenantBillingSection` and `TenantAccessBanner` need nothing from
you, unless you word them yourself.

1. **If you mount `MySubscriptionBundlesPage`, pass `availableBundles`.** Without it the page asked
   the tenant to type the id of a version. It books nothing now and says that there is nothing to
   book. Pass the name of the plan and your formatter for money too: without a formatter the prices
   in the list have no currency.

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

    `catalogue` is what `GET public/marketing-catalog` answers. `bundleLabels` still names an add-on
    your way; its `bundleKey` is optional and never shown.

2. **If you mount `PackageSnapshotPanel` yourself**, take `checkoutOfferId` out. Pass two functions
   for what the record itself does not name: `planName`, which answers a plan's key with its name,
   and `bundleName`, which answers the id of an add-on's version with its name or `null`. An add-on
   without a name is only counted.
3. **If you show the prices of `useSubscriptionDraft` yourself**, take `featureCount` of a
   `PriceLineItem` and word it. `sublabel` is gone; it was a German text in every language.
4. **If you style `.msb-card-key`**, the class is `.msb-card-name`. The classes of the raw data,
   `.sp-package-snapshot__raw`, `__raw-body` and `__caret`, are gone.
5. **If you word these pages yourself**, go through the two tables. In the `i18n` prop you name only
   what you want to change. Where you build the whole `TenantPlanSectionI18n`, the new messages are
   required.

| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`) |                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| gone                                                | `sectionTitle`, `sectionSubtitle`, `featuresActive`, `myBundlesBundleVersionIdLabel`, `myBundlesBundleVersionIdPlaceholder`, `packageSnapshotShowRaw`, `packageSnapshotHideRaw`, `packageSnapshotOfferRef`, `packageSnapshotPlanLabel`, `packageSnapshotPlanVersionLabel`; none has a successor |
| new                                                 | `statusEnded`, `packageSnapshotName`, `packageSnapshotBundlesUnknown` with `{count}`, `priceSummaryFeatures` with `{count}`, `priceSummaryOneFeature`, `bundlePreviewMinimumTermMonthsOne`, `returnNoticeOne` with `{days}`                                                                     |
| new and optional                                    | `issueValues`, `issueNames`                                                                                                                                                                                                                                                                     |

| the same key                                                                   | what is different                                                                        |
| ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `myBundlesHiddenIncompatible`                                                  | a whole sentence with `{count}` and `{plan}`; the number no longer stands in front of it |
| `bundlePreviewRedundantCoveredByPlan`, `bundlePreviewRedundantCoveredByBundle` | carry `{name}`; one without it no longer says which plan or add-on                       |
| `myBundlesPricePerMonthShort`                                                  | stands behind a formatted amount, so without "€"                                         |
| `bundlePreviewBlockersTitle`                                                   | stands above what blocks a cancellation as well                                          |
| `statusCanceled`                                                               | no longer said of a subscription that is over; that is `statusEnded`                     |
| `activePlan`                                                                   | no longer stands in the plan as it was concluded; that is `packageSnapshotName`          |
| `myBundlesAddBundleLabel`                                                      | also the name of an add-on nobody named                                                  |
| `bundlePreviewMinimumTermMonths`, `returnNotice`                               | said for several only; one has the key with `One` behind it                              |

`BundlePreviewDialog` takes `planLabel` and `bundleLabel`, functions that answer a key with its name.
`TenantPlanCardHeader` takes `pendingPlanName`, a text. All three are optional, and the key stands
there without them. The bookings of
`useTenantSubscriptionBundles` carry `label` and `bundleKey`.

There is no codemod step: what a page of yours hands over is yours to say.

### A refusal is worded by the catalogue, its values too

**The codes, the statuses and the values of every refusal are the same. Many English messages are
not.** The server wrote many refusals in words of its own beside the catalogue's, and the two had
drifted apart. It takes `message` from the catalogue now, and many of the catalogue's sentences are
worded anew, in German too.

1. **If a client, a log rule or a test compares a `message`**, compare the `code` (`SC-LANG-008`).
2. **If you word the refusals yourself**, look at yours for three codes.
   `CHECKOUT_OFFER_EXPIRED` and `CHECKOUT_OFFER_ALREADY_CONSUMED` no longer name `{action}`, and
   `PROMOTION_NOT_FOUND` no longer names `{promotionId}`. The values are still sent, so a sentence of
   yours that names them goes on working.
3. **If you call `resolveErrorMessage`**, write the values by their names first. Without that your
   sentence says `MONTHLY`, `PLAN_MISMATCH` or the key of a plan:

    ```ts
    import {
        ERROR_MESSAGES_EN,
        REFUSAL_VALUE_NAMES_EN,
        resolveErrorMessage,
        writeValueParams,
        type RefusalValueNames,
        type ResolvableErrorBody,
    } from '@saasicat/core';

    const names: RefusalValueNames = {
        ...REFUSAL_VALUE_NAMES_EN,
        plan: (key) => planNames[key] ?? key, // yours; `quota` and `feature` work the same way
    };

    export function sentenceFor(body: ResolvableErrorBody): string {
        const params = body.params && writeValueParams(body.code, body.params, names);
        const written = writeValueParams(body.code, body, names);
        return resolveErrorMessage({ ...written, params }, {}, ERROR_MESSAGES_EN);
    }
    ```

    Both calls are needed: some refusals carry their values beside `params`, as
    `FEATURE_NOT_LICENSED` does its `featureKeys` and `LIMIT_EXCEEDED` its `dimension`. The German
    names are `REFUSAL_VALUE_NAMES_DE`. A kind you leave out stays as it is sent.

4. **If you call `adminErrorMessage`**, hand it `errorWordingOf(messages)` where you handed it
   `messages.errors`. The old call compiles, and leaves the states of a review and the types of a
   promotion as the code spells them. In a component, `useAdminErrorText()` does all of it:

    ```ts
    import { adminErrorMessage, errorWordingOf, useSuperAdminI18n } from '@saasicat/ui-vue';

    const { messages, intlLocale } = useSuperAdminI18n();
    const textOf = (err: unknown): string =>
        adminErrorMessage(err, errorWordingOf(messages.value), intlLocale.value);
    ```

5. **If you name the codes of a validity window yourself** (`ValidityWindowCodes` and
   `ScheduledWindowCodes` of `@saasicat/nest`), they are codes of the platform now, not any text.
6. **If a script answers the command line**, wait for "One-time code from your authenticator app: ".
   It asked "TOTP-Code: ".

**Added** in `@saasicat/core`: `writeValueParams`, `REFUSAL_VALUE_NAMES_DE`, `REFUSAL_VALUE_NAMES_EN`
and the types `RefusalValueKind`, `RefusalValueNames`, `CheckoutOfferAddOnRefusal` and
`CheckoutOfferPromoCodeRefusal`; in `@saasicat/ui-vue`: `errorWordingOf`, `ErrorWording` and
`isUnauthorizedWithoutCode`. `promoReason` of the texts you hand `OnboardingConfigurator` may name
some reasons only; the catalogue says the others.

There is no codemod step: whether you compare a text or word one is yours to find.

### A start without HTTP withdraws nothing from the catalogue

A command line, a seed or a job often loads only part of the application. Such a start used to mark
the features it did not find `obsolete`, to send approved ones back for review and to overwrite
`var/discovery-snapshot.json`. A start without HTTP now adds what the catalogue does not know yet
and leaves everything else, the file included, as it is.

1. **If a script of yours starts your `AppModule` with `createApplicationContext`** to write the
   snapshot or to withdraw features, call `runHeadlessDiscoveryScan` instead:

    ```ts
    import { runHeadlessDiscoveryScan } from '@saasicat/nest';

    import { AppModule } from './app.module';

    void runHeadlessDiscoveryScan(AppModule);
    ```

    If it calls that already, there is nothing to change.

2. **If a command line withdrew features before**, they stay withdrawn: on the administration's
   **Features** page press **Reactivate**, then **Approve**. One it only sent back for review needs
   **Approve again**.
3. **If a test of yours expects a withdrawal** from a testing module it starts with `init()`, start
   it with `createNestApplication()`. A testing module without an HTTP adapter only adds entries
   too.
4. **If your command line sets `discoverySnapshotPath: null` or `autoSyncDiscoveryAtBoot: false`**
   only to keep the catalogue and the file from it, you can take both out. A process that
   serves HTTP and loads only part of your modules needs both: it counts as the whole application.
5. **Where you implement `CatalogEntryRepository` yourself**, add `addCapability`, `addFeature` and
   `addQuota`. Each writes a new entry in one statement (`INSERT … ON CONFLICT DO NOTHING`), leaves
   one whose key is taken as it is, and returns whether it wrote. Without them, a start without HTTP
   adds nothing and logs that the sync failed. `@saasicat/adapter-prisma` has them.

There is no codemod step: whether a script needs the full comparison is yours to say.

### The public catalogue names a feature by its new key

This concerns you only if a feature of yours declares `replaces` or is marked `plannedOnly`. Where a
plan or an add-on on sale still holds the old key, `/billing/plans`, `/billing/bundles` and the
marketing catalogue name the feature that replaced it, and a checkout offer judges the selection by
it. A `plannedOnly` feature supplies nothing to an offer.

1. **If a page of yours words features by key**, give it the text for the new key.
2. **If a plan on sale holds an old key**, check that the plan holds what the new feature `requires`.
   Where it does not, an offer of the plan is refused with
   `CHECKOUT_OFFER_FEATURE_DEPENDENCY_UNSATISFIED`, as the same plan under the new key is already.
   Publish a version that holds it.
3. **If you build `CatalogBundleUpsellResolver` or `PublicMarketingCatalogService` by hand**, pass
   the discovery snapshot (`DISCOVERY_SNAPSHOT_TOKEN`) and the plan catalogue source
   (`PLAN_CATALOG_SOURCE_TOKEN`) as the last two arguments. Without the first, an add-on on sale
   under the old key is not offered for the new one. The second says which features are
   `plannedOnly`, as an offer and your grants read it; without it the marks of the catalogue entries
   count, and a page can show as available what the offer refuses. Where Nest builds them, there is
   nothing to change.
4. **If a route behind the default feature guard requires a `plannedOnly` feature**, take the mark off
   once the feature is built. The guard and the tenant manifest no longer grant it to a plan that
   names it, as `EntitlementService` does not either. They grant the new key to a plan that holds the
   old one.
5. **If a plan on sale holds an old key and an add-on the new one, or the other way round**, the
   add-on is not sold beside that plan any more, since the customer has the feature already
   (`SC-BUN-102`). An open checkout offer that names the two is refused with
   `BUNDLE_ALREADY_COVERED` when it is concluded; the customer needs a new one without the add-on.
6. **If your server calls the rules of `@saasicat/core` itself** (`resolveBundleCoverage`,
   `coveredBundlesInSelection`, `selectChargeableBundles`, `addOnsAChangeEnds` and their
   neighbours), they compare the keys you hand them. Features read from the public catalogue go by
   today's names already; pass those from a source of your own, such as a stored plan version,
   through `EntitlementService.standingNames()` first. A page that prices with the catalogue needs
   no change.
7. **If a version you have on sale only renames a feature**, customers on the version before are no
   longer offered it. If it also brings something more and costs more, they can take it at once and
   are charged the difference for the rest of the period, where they waited for the end of the term
   before. From 49 to 52 a month, taken on 16 November, that is 1.50 for November. There is nothing
   to change; check that you want to sell it that way.
8. **If your notice port words features by key** — from `changes`, `retired.features`,
   `replacement.features` or the two versions of an offer — give it the text for the new key. An
   offer, the notice of a retirement and its reminder name the feature by it, and the preview of a
   plan change does too, also where the retirement was announced before the rename.
9. **If a page of yours takes an offer**, send the `class` of the offer it showed, beside the version:
   `POST billing/version-offer/accept` and
   `POST billing/subscription-bundles/:id/version-offer/accept` take it as an optional field. A switch
   whose kind changed since is then refused with the offer as it stands, instead of applying and
   charging at another time than your page said. The shipped pages send it; `acceptVersionOffer` and
   `acceptBundleVersionOffer` of `useTenantBilling`, and `acceptVersionOffer` of
   `useTenantSubscriptionBundles`, take it as their last argument.

Publishing a version compares the same way (`SC-PLAN-032`): one that only renames a feature is
published without `forceRegressive`. `changes` of a refusal and `publishedChanges` of a version name
the rename in an entry of its own, `field: 'features.renamed'` with the direction `NEUTRAL`; if a page
of yours words these fields, give it a text for this one. Features that replace each other in a circle
are refused with the new code `FEATURE_REPLACES_CYCLE`.

[Change the feature vocabulary](change-the-feature-vocabulary.md) says what is sold until a version
with the new key is published. There is no codemod step: which text a page needs is yours to say.

### A promotion's value can be damaged, and says so

A stored value counts where a promotion can be worked out from it: a percentage or an amount above 0,
an introductory price of at least 0 for a whole number of months, a whole number of free months. A
percentage above 100 still takes the whole price. `PromotionRow.value` is `null` for any other. Such
a promotion applies to nothing, the price page and every offer go on without it, and the
administration names it.

**A promotion that lowered a price until now can stop doing so, and nothing reports it at the
start.** Values are checked on saving since `1.0.0-rc.21`. One saved before, or written to the
database directly, can hold an introductory price as text (`{"price": "9", "months": "3"}`), one
below 0, or a number of months that is not whole. Each of these was applied and no longer is. Find
them before you update:

```sql
SELECT "id", "internalLabel", "type", "value"
FROM "promotions"
WHERE NOT COALESCE(
    CASE
        WHEN "type" = 'intro'
            AND jsonb_typeof("value" -> 'price') = 'number'
            AND jsonb_typeof("value" -> 'months') = 'number'
            THEN ("value" ->> 'price')::numeric >= 0
                AND ("value" ->> 'months')::numeric >= 1
                AND ("value" ->> 'months')::numeric % 1 = 0
        WHEN "type" IN ('percent', 'amount') AND jsonb_typeof("value") = 'number'
            THEN ("value" #>> '{}')::numeric > 0
        WHEN "type" = 'freeMonths' AND jsonb_typeof("value") = 'number'
            THEN ("value" #>> '{}')::numeric >= 1 AND ("value" #>> '{}')::numeric % 1 = 0
    END,
    FALSE
);
```

Set the value of each row it lists anew, in the administration before or after the update.

An application that reads `value` itself says what it does with `null`; the compiler names the
places. A `PromotionRepository` of its own answers `promotionValueOf(type, stored)` from
`@saasicat/core`.

### A late renewal no longer moves the day a tenant leaves or changes plan

A period can be over while your renewal job has still to come: it stood still, or it runs in the
morning and the tenant acts just after midnight. What the tenant asks for in between is now measured
against the period that runs, as it is once the job has come (`SC-CHG-045`, `SC-CANC-044`).

| a month paid to 1 December, no renewal yet, no notice owed | before                                     | now                                                   |
| ---------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------- |
| moves from 99 to 49 a month on 10 December                 | from 1 December: 99 for November, 49 since | from 1 January: 99 for November and December, then 49 |
| cancels a plan at 49 a month on 10 December                | ends that moment, nothing for December     | ends on 1 January, 49 for December                    |
| cancels an add-on at 5 a month on 10 December              | ends that moment, nothing for December     | ends on 1 January, 5 for December                     |

The last day still counts in full and costs nothing further, as before. Where no notice is owed, a
month that ended at 14:00 on 1 December and is cancelled at 15:00, before your nightly job came, used
to end at 15:00 and now ends at 14:00; December is charged in neither case. So it does at any hour of
that day, for a plan paid by the year and for an add-on as well (`SC-CANC-045`, `SC-BUN-103`). A
subscription whose tenant booked an add-on since 14:00 still ends at 15:00, because that add-on is
charged from its booking on. From 2 December on the next month is the one that runs. Where your job
has opened the next period on that very day already, that one counts, as before.

The notice counts from the end of that period too. With 14 days of notice, a cancellation on
20 December ends the subscription on 1 February. The page shows the day before the tenant confirms,
and a page that showed another one is asked again, as before.

An end made at once, by you under a withdrawn feature for example, a trial and a subscription without
a billing window are not affected.

1. **Look at your renewal job.** It asks for the rows whose `currentPeriodEnd` is over, the ended ones
   included, and passes `canceledAt` and `canceledEffectiveAt`
   ([The Subscriber's Account](wire-the-backend.md#the-subscribers-account)). `computeNextPeriod`
   and `computeNextBundlePeriod` now open the last period of a cancellation declared after the row's
   window was over, too, and the account charges it. A job that does not visit such a row again
   leaves that month uncharged.
2. **If your server calls `SubscriptionBundlesService.cancelBundleFromSubscription` itself**, pass the
   subscription's row as `plan` in place of `currentPeriodEnd`. It is required. `now`, optional, is
   the moment by your server's clock where `canceledAt` is a date the caller chose.
   `SubscriptionBundlePreviewService.previewCancel` requires the same `plan`.
3. **If your code calls `decideCancellationFor`**, hand it `canceledAt` and `canceledEffectiveAt` as
   well where a cancellation may stand on the row already; without them it takes the subscription for
   one that runs on. `currentPeriodEnd` in `decideCancellation` is the end of the period that runs,
   and `endedUnrenewedAt`, optional, where the one before it ended while no renewal has come;
   `decideCancellationFor` fills in both.
4. **If you import the type `PlanChangeContext`**, remove the import. Nothing took it.
5. **If you implement `SubscriptionBundleRepository` yourself**, hold `cancel` to `whilePeriod`: where
   it is given, write only while the `currentPeriodEnd` of the booking is still the one it names,
   `null` included, and throw `subscriptionBundleMovedMeanwhile` otherwise. The compiler does not name
   a method that leaves it out; the persistence contract (`@saasicat/persistence-testing`) does.
   Without it, a tenant who cancels an add-on at the moment a plan change charges its next month loses
   the add-on at the end of the month before.
6. **If a page of yours cancels an add-on**, send the `effectiveAt` its preview showed as
   `expectedEffectiveAt` with `DELETE billing/subscription-bundles/:id`; `cancelBundle` of
   `useTenantBilling` takes it as its second argument, `cancel` of `useTenantSubscriptionBundles` in
   its options. Without it the add-on ends with the period it is in by then, which a renewal may have
   opened while your dialog stood open. Handle `409 SUBSCRIPTION_CHANGED` either way: nothing was
   written, so ask the preview for the day again and let the tenant confirm it. The shipped plan page
   (`TenantPlanSection`) does both. `MySubscriptionBundlesPage` names no day before it cancels: it
   says that the subscription changed and reads the add-ons again.

There is no codemod step and no migration: the compiler names the calls of step 2 and 4, and a
cancellation or a change recorded before the update keeps its day.

**Requirement identifiers** you wrote down: `SC-CHG-045` and `SC-CANC-044` are new, `SC-CANC-045`
supersedes `SC-CANC-042`, `SC-BUN-103` supersedes `SC-BUN-073`, and `SC-BUN-105` is new. A month
skipped before a cancellation that was declared late is charged as well (`SC-PRIC-153`).

### A change of rhythm before a late renewal charges the time in between

A change into a longer rhythm opens a billing period of its own. What nobody has charged yet for the
time before is charged first, invoiced separately (`SC-PRIC-148`). Two things about it are new: that
holds for the periods your renewal job has not opened yet as well, and the tenant reads the amount
before they confirm (`SC-CHG-053`, `SC-CHG-047`, `SC-PRIC-153`).

| on STANDARD at 49 a month, to a plan at 990 a year | before                                    | now                                                           |
| -------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------- |
| paid to 1 December, no renewal yet, on 10 December | shows 990.00; charges 990.00, no December | shows 955.23 and 49.00 for December; charges 49.00 and 955.23 |
| December opened and not charged, on 16 December    | shows 964.71; charges 49.00 and 964.71    | shows 964.71 and 49.00 for December; charges 49.00 and 964.71 |
| December charged, on 16 December                   | shows and charges 964.71                  | the same, and nothing is named for the time before            |

In the first row the tenant pays less for the year, since the rest of December, 22 of its 31 days, is
set off, and pays the December they had for nothing before: 1,004.23 instead of 990.00. The account
now holds the same whether your job or the change comes first. An activation, a scheduled change, a
return and a checkout offer concluded for a tenant whose subscription ended charge the time before
in the same way. A downgrade asked for in the same gap waits for the end of the period that runs, as
[above](#a-late-renewal-no-longer-moves-the-day-a-tenant-leaves-or-changes-plan): moved from 99 to
49 on 10 December, December costs 99.

A change in the same rhythm opens no period, so your renewal job still charges the plan and the
add-ons that run on. An add-on the change ends is not renewed any more, so the change charges it
first, and credits its rest. The same holds for a newer version of the plan taken at once.

| STANDARD at 49 with DMS at 15, both paid to 1 December, no renewal yet, on 21 December | before                                        | now                                                       |
| -------------------------------------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------- |
| to BUSINESS at 99, which includes DMS                                                  | shows 0.00; charges 17.74, no December of DMS | shows 12.42 and 15.00 for DMS; charges 15.00 and 12.42    |
| to a version of STANDARD at 52, which includes DMS                                     | shows 0.00; charges 1.06, no December of DMS  | shows 0.00 and 15.00 for DMS; charges 15.00, credits 4.26 |

The 5.32 for DMS from 21 to 31 December, 11 of 31 days, are taken off in both rows.

The preview of a plan change (`POST billing/plan/preview`) and the offer of a newer version
(`GET billing/version-offer`) carry it as `openPeriods`: the amount in `net`, `from` and `until`
with their days beside them, and `addOns`, the names of the add-ons where the amount is theirs alone,
`null` where it is the whole subscription's. A change in the same rhythm and a newer version charge
and name the periods of the add-ons they end that no renewal has opened. One your renewal opened and
nobody has charged yet is charged by the next `recordDueCharges`, like the plan's, and is not named.
`openPeriods` itself is `null` where the change charges nothing first.

A tenant whose subscription ended reads the same before they come back (`SC-PRIC-152`). With October
charged, November opened by no renewal and the end on 1 December, a return on 5 December at 59.00 a
month charged 49.00 for November as well and showed 59.00 alone; now it shows both. The preview of a
return (`POST billing/subscription/return/preview`) and
`CheckoutOfferService.addOnsBesideFor` carry `openPeriods` for it. `expectedDueNet` still compares
the first invoice, and a return that sends it is now refused as well where a plan change due before
the end, made first, alters `openPeriods`: with `409 TENANT_RETURN_PLAN_CHANGE_MADE`, a code of its
own, and `preview` beside it. A page that reads `preview` from the refusal needs no change.

1. **If a page of yours shows a plan change, the offer of a newer version, a return or a checkout
   offer to a tenant who comes back**, show `openPeriods` beside `dueNet` where it is not `null`; it
   is in none of the other amounts. The last day it covers is `untilDays.until`. The shipped pages
   show it. It can be a part of what those days cost, beside charges the tenant has been invoiced
   for already, and can take more than one invoice.
2. **If a page of yours keeps what `loadVersionOffer` answers**, type it `VersionOfferShape`
   (`@saasicat/ui-vue`): `openPeriods` is optional there, for a server that does not state it, so the
   answer no longer fits `VersionOfferWithDays`.
3. **If your code builds a `VersionOfferTerms`, a `VersionOfferWithDays`, a `PlanChangePreviewDto`,
   a `SubscriptionReturnTerms` or an `AddOnsBesideAnOfferView`**, a fixture or a stand-in included,
   set `openPeriods`: `null` where nothing is still charged.
4. **If you write `TenantPlanSectionI18n` or the texts of `PlanChangeWizard` in full**, add
   `openPeriodsCharged` with `{from}`, `{lastDay}` and `{amount}`, and `openPeriodsOfAddOnsCharged`
   with `{addOns}` beside them. `TenantPlanSectionI18n` also takes `returnOpenPeriodsCharged`, the
   first of the two in the words of a return. The compiler names them.
5. **If you put a service of your own in the place of `SubscriberChargeService`**, give it
   `accountBeforeAPeriodOpenedAt(tenantId, at, endingAddOns?)` in place of `restSetOffAt`. It answers
   the rest as `restNet` and what is still charged as `openPeriods`, or `null` where nothing can be
   charged. `endingAddOns` are the ids of the bookings that end with the opening: a period of one that
   waited for its own move is charged right after it, so `openPeriods` counts it. `chargesOfOpening`
   answers `openPeriods` as well: what is still charged for the time before the opening, `null` where
   nothing is. The preview of a return names it from there alone. `recordChargesBefore` charges the
   periods no renewal has opened too, and `creditOfEnding` takes `{ chargesBefore }` as its last
   argument: whether the caller charges them first. Four methods are new:
   `recordChargesBeforeOn(tenantId, movesAt, tx)` does the same on a transaction the caller has open.
   `recordChargesOfAddOnsBefore(tenantId, subscriptionBundleIds, endsAt, onMoved?)` charges the
   add-ons named alone, and `accountBeforeAddOnsEndAt(tenantId, ending, at)` answers what that and the
   periods that waited for their own move will come to as `openPeriods`, and what each end credits as
   `credits`. `holdsAPeriodFrom(tenantId, at)` says whether a period from `at` on is charged, of the
   plan or of an add-on that ran by then. Where one of them moves an add-on on, tell its `onMoved`,
   or the change it runs in is refused once as changed.
6. **If a way of your own concludes a subscription**, call `recordWhatWaited` wherever
   `makeWhatWasDueBeforeTheEnd` answers `true`, as before. It answers so now for every tenant with a
   subscription, where you keep an account, not only where a plan change was due before an end: a
   subscription can run on after the contract it was sold under has run out, and what it owes until
   the next contract is charged before that one is concluded.
   `reportWhatIsLeftUncharged` is gone: on a transaction of your own, call
   `recordWhatWaitedOn(tenantId, now, tx)`, which charges there what the subscription owes.
   `CheckoutOfferService.conclude` does so with your `tx`. It holds the tenant's account until you
   commit: call `recordDueCharges` for that tenant after the commit, not inside the transaction.
7. **If you implement `SubscriptionBundleRepository` yourself**, add
   `openNextPeriod(subscriptionBundleId, input, tx?)`: one conditional statement that moves a booking
   to the period in `input`, only while its period ends at `input.expectedPeriodEnd` and its
   cancellation stands as read, and answers `null` otherwise. It is called by a change that opens a
   billing window, and by a change in the same rhythm or a newer version for the add-ons it ends. The
   compiler names a repository without it, and the persistence contract
   (`@saasicat/persistence-testing`) checks it.

There is no codemod step and no migration. What was charged before the update stays as it is.

**Requirement identifiers** you wrote down: `SC-CHG-046` is new, `SC-CHG-047` supersedes
`SC-CHG-044`, `SC-BUN-104` supersedes `SC-BUN-097`, `SC-PRIC-152` supersedes `SC-PRIC-120`, and
`SC-PRIC-151` supersedes `SC-PRIC-149` by way of `SC-PRIC-150`.

### A retirement's move and its early switch are written with their contract

A tenant paid 49 a month for a plan version that was being retired for one at 99, and 15 for an
add-on the replacement includes. They took the switch to the replacement early, and in the moment
before its contract was written they booked an add-on at 12 in another tab. The switch was refused
and the tenant kept their version, but the next month cost 126 instead of 76. Booked beside the move
on its date, the same add-on made the first month on the replacement cost 161 instead of 111, which
is 99 and 12. Now the switch or the move, the add-ons it ends and its contract are written on one
transaction (`SC-CHG-048`, `SC-SUB-060`): all of it stands or none of it does, and the booking waits
until then.

And a move that comes only after the subscription ended is made as well. A tenant at 49 whose
version is replaced by one at 52 on 1 December, and who cancelled to 1 January, was charged nothing
for December where the run came on 5 January. Now it is 52, and the page of that tenant in the
administration says that December is charged once the move is made. Only of a subscription ended at
once does it say that the move will not be made any more (`SC-CHG-051`, `SC-ADM-078`).

A tenant who ends the subscription at once under a withdrawal, or comes back after its end, before
any run came has the move made first. At 49, replaced by 52 on 1 January and back after an end on 1
February, they were charged nothing for January, and are now charged 52. A cancellation that has
landed as it is declared makes it first too: at 49, replaced by 52 on 1 December, and cancelled an
hour after a month that ended at 14:00 on 1 January, December cost nothing and is now 52. The
contract of such a subscription is no longer marked `terminated`, but keeps its status and its end,
as after every other cancellation; `terminated` marks one that ended the moment it was cancelled or
ended under a withdrawal.

**The first run after the update also moves subscriptions that ended before it**: those that ended
after the retirement's date, and it charges their time since that date. Those that ended the moment
they were cancelled are not moved, but charged for it too
([The time since a retirement's date is charged where its move never comes](#the-time-since-a-retirements-date-is-charged-where-its-move-never-comes)).
The page of their tenant said that this would never be charged, so you
may have billed it yourself. Before the update, list the tenants with an audit entry
`PLAN_VERSION_RETIREMENT_MOVE_FAILED` of the reason `no-contract` and note whom you have billed;
after the run, `PLAN_VERSION_RETIREMENT_MOVE` names whom it moved. Where both apply,
[cancel the platform's invoice](wire-the-backend.md#cancelling-an-invoice) for that time with
nothing still owed on its line, or leave the charge out where you write the invoices. An add-on the
replacement includes ends on the date and is credited from it on the same invoice: a tenant with
DMS at 15 whose replacement at 52 includes it gets 52.00 less 15.00 for December. There, leave as
much owed on the line as the invoice credits, 15.00 of the 52.00, since with less the cancellation is
refused; the section linked above says what the tenant then keeps. Any other add-on is not affected:
one whose subscription ended before its move or switch was charged at the version it ran on before
the update too.

An add-on booked between the date and a late run counts from its booking (`SC-SUB-061`), and of an
add-on that ends no more is credited than is left of what it cost (`SC-PRIC-109`). The same holds
for a scheduled change made late. With STANDARD at 49 and DMS at 15, moved onto a version at 52 on
1 December by a run that came on the 16th:

| what the tenant did on 15 December                     | the version at 52 | December before | December now |
| ------------------------------------------------------ | ----------------- | --------------- | ------------ |
| booked Plus at 25, which includes DMS                  | includes DMS      | 57.48           | 65.71        |
| booked Plus at 25, which includes DMS                  | without DMS       | 57.48           | 72.48        |
| ended DMS at once, while a feature of it was withdrawn | includes DMS      | 43.77           | 52.00        |

Now each is what it costs where the run comes on the day. A change the tenant scheduled cost 65.71 in
the first two rows before, and costs what they say now. Credits written before the update stay as
they are.

The contract of a scheduled change made late has a line for an add-on that ran on past the date and
ended with that booking, since its days until then are charged under it, and the totals count the
line. In the second row, for a change the tenant scheduled, they state 92 — 52, DMS at 15 and Plus
at 25 — where they stated 77. What is charged from January on is 77: read what a month costs from
the account, not from the totals of such a contract. The contract of a retirement's move has no such
line.

Cancelling an invoice on which an add-on was credited at two ends takes back what the add-on's
charge fell by, once (`SC-PRIC-136`): DMS at 15 for April, credited 7.50 as it ended at once on the
16th and 7.50 more as a late move ended it from the 1st, gives back 5.00 where 10 of the 15 are
still owed.

A scheduled change waits for such a move. A tenant at 99 whose version is replaced by one at 94 on
1 December, and who chose a plan at 29 from 2 December, was charged 215 for November to March where
the job of the scheduled changes came before that of the retirements: 99, and 29 four times. The
change took them off the version, and nobody charged the 94 for the month from 1 December. Now it is
280, whichever job comes first: 99, 94, and 29 three times (`SC-CHG-052`).

The other way round, the move waits for the change. A tenant on a year at 490 who chose the month at
49 from 1 December, and whose version is replaced by one at 52 from 1 January, was charged 52 for
December where the change was made only after the move. Now it is 49, and 52 from January.

An early switch that ends an add-on before your renewal has come charges the add-on for the time
before first, as a plan change and a newer version of the plan do (`SC-CHG-053`, `SC-PRIC-153`).
With STANDARD at 49 and DMS at 15, both paid to 1 December, and a switch on 21 December to a version
that includes DMS, nobody charged DMS for December: 0.00. Now the switch charges 15.00 and credits
the 5.32 for its last 11 of 31 days, so DMS costs the 9.68 it costs where your renewal comes first.
The tenant reads the amount in the dialog before they confirm.

| before                                                                                    | after                                                                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST billing/retirement/switch` where its contract could not be written                  | nothing is written and nothing is put back. A store that fails answers `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` in place of its own error                                                                                                                                                     |
| the same where a contract, a tax rate or a promo code moved while it was made             | `409 SUBSCRIPTION_CHANGED`, nothing written, in place of `SUBSCRIPTION_CONTRACT_CHANGED` or a contract composed again                                                                                                                                                                       |
| a retirement's move whose contract could not be written                                   | nothing is written and nothing is put back; it stays due. Where a contract, an add-on, a tax rate or a promo code moved while it was made, the run decides it again                                                                                                                         |
| an add-on without a price beside the replacement, as the move is made                     | the move stays due with the reason `contract-refused`, in place of a contract at the price your `ContractFreezeSourcePort` answered                                                                                                                                                         |
| audit entry `PLAN_VERSION_RETIREMENT_MOVE_FAILED`                                         | `reason` also `contract-refused`, with the refusal's `code` and `params`; `error` beside `contract-not-written`; without `putBack`                                                                                                                                                          |
| a scheduled change, where a retirement's move that was due before it is not made          | the run of the changes makes the move first. Where it cannot be made, the change stays due, audited as `SCHEDULED_PLAN_CHANGE_FAILED` with the new reason `retirement-move-not-made`; one due at the very moment of the change holds it up in nothing, and is made later from the same date |
| a retirement's move, where a change of the rhythm that was due before it is not made      | the run of the moves leaves it until the change is made, while your `pendingPlanQueryPort` names that change; the move counts neither as moved nor as failed                                                                                                                                |
| the constructor of `RetirementMoveService`                                                | takes the `PendingPlanQueryPort`, optional                                                                                                                                                                                                                                                  |
| the constructors of `SubscriptionReturnService` and `EndAtOnceService`                    | take the `RetirementMoveService`, optional                                                                                                                                                                                                                                                  |
| the constructor of `SubscriptionCancellationService`                                      | takes the `RetirementMoveService`, optional                                                                                                                                                                                                                                                 |
| the constructor of `PendingPlanMaterializationService`                                    | takes the `RetirementMoveService`, optional                                                                                                                                                                                                                                                 |
| the contract of the switch and of the move                                                | composed with `ContractFreezePort.composeForAChange`, whose `change.terms` name the retirement and the price held, and written with `writeOfAChange`; no longer with `freezeOnPlanChange`                                                                                                   |
| the constructors of `RetirementSwitchService` and `RetirementMoveService`                 | without the `EntitlementService`, which was their fourth argument                                                                                                                                                                                                                           |
| `retirementSwitch` of `GET billing/usage`, and `terms` of `409 RETIREMENT_SWITCH_CHANGED` | `+ openPeriods`: what the switch charges first for the add-ons it ends, `null` where nothing                                                                                                                                                                                                |
| `ContractFreezePort`                                                                      | also `contractInForceSince(tenantId, at)`                                                                                                                                                                                                                                                   |
| `ImmediatePlanChangeInput.restoresQuotedVersion`                                          | gone                                                                                                                                                                                                                                                                                        |
| `SubscriptionBundleRepository.moveToVersion`, `scheduleVersion`, `unscheduleVersion`      | take the caller's transaction last, optional, and write and read back on it where one is given                                                                                                                                                                                              |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, points 1 to 4 are what can be
left.

1. **Where your `ContractFreezeSourcePort` prices add-ons by a rule of its own**, put those prices
   into the add-on version's `pricingOverrides`, as for a plan change
   ([A plan change and its contract are written on one transaction](#a-plan-change-and-its-contract-are-written-on-one-transaction)).
   The contract of the switch and of the move takes the add-on's price beside the replacement from
   its version, and not from `loadBookedBundles`.
2. **Where your interface words refusals itself**, let the tenant try the switch again on
   `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`, and show it anew on `409 SUBSCRIPTION_CHANGED`.
3. **Where a page of yours shows the early switch**, show `openPeriods` of `retirementSwitch`
   (`GET billing/usage`) beside the credit where it is not `null`: `net`, for the add-ons in `addOns`,
   from `fromDays.from` to `untilDays.until`. It is in none of the other amounts. The shipped page
   shows it.
4. **Look at the audit log for moves that stay due** with the reason `contract-refused`. The plan is
   charged nothing from the date until the move is made. Where it names an add-on in
   `params.bundleName`, that add-on cannot run beside the replacement: from the date on neither the
   catalogue nor ending the booking helps, and the tenant chooses their plan again, or you put the
   data right in your application.
5. **Where you build `RetirementSwitchService` or `RetirementMoveService` by hand**, drop the fourth
   argument. Where you build `PendingPlanMaterializationService` by hand and retire plan versions,
   pass the `RetirementMoveService`; without it no move is made before a change. Pass your
   `PendingPlanQueryPort` to `RetirementMoveService`; without it no move waits for a change. Pass
   the `RetirementMoveService` to `SubscriptionReturnService`, `EndAtOnceService` and
   `SubscriptionCancellationService` too; without it no move is made before a return, an end at once
   or a cancellation that lands at once. The arguments that follow them are in [What is due on the
   plan and on an add-on is made in the order of its
   dates](#what-is-due-on-the-plan-and-on-an-add-on-is-made-in-the-order-of-its-dates).
6. **Where you implement `TenantSubscriptionWritePort` yourself**, delete what handles
   `restoresQuotedVersion`. A version that takes no bookings any more is refused as for every other
   change.
7. **Where you implement `ContractFreezePort` yourself** — a stand-in in your tests included —
   implement `contractInForceSince`: when the contract of the tenant in force at `at` began, or null
   where none is. `SubscriptionContractFreezeService` implements it. `composeForAChange` is asked for
   these changes as well: mark the lines as `change.terms` says, end each of `change.addOnsEnding` at
   its `endsAt`, or at `change.addOnsEndAt` where it names none, leave out those of
   `change.addOnsLeftOut` ([an add-on ended at
   once](#an-end-at-once-is-one-and-its-contract-ends-with-it)), and with `change.onlyAsSuccessor`
   refuse with `SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED` where no contract is in force.
   `writeOfAChange` is given `'kept'` as what was agreed where nobody was asked: record what the
   contract before it does.
8. **Where your code builds a `PlanRetirementSwitchTerms`**, a fixture included, set `openPeriods`:
   `null` where nothing is still charged.

**There is no migration, and no codemod step.** `SC-CHG-052` is new. `SC-CHG-048` supersedes
`SC-CHG-036`, `SC-CHG-049` supersedes `SC-CHG-030`, `SC-CHG-050` supersedes `SC-CHG-038`,
`SC-CHG-051` supersedes `SC-CHG-042`, `SC-SUB-059` supersedes `SC-SUB-032`, `SC-SUB-060` supersedes
`SC-SUB-031`, `SC-SUB-061` supersedes `SC-SUB-054`, `SC-ADM-078` supersedes `SC-ADM-076`,
`SC-CHG-053` supersedes `SC-CHG-046`, `SC-CHG-054` supersedes `SC-CHG-039`, and `SC-PRIC-153`
supersedes `SC-PRIC-151`.

### An add-on's switch to another version is written with its contract

A tenant paid 49 a month for STANDARD and 15 for DMS. On 16 November they took the newer version of
DMS at 20, and in the moment before its contract was written they booked an add-on at 12 in another
tab. The switch was refused, but DMS was charged nothing from then on: 61 a month instead of 76.
Taken again, it cost 81 as it should, but November came to 70 instead of 72.50. The early switch to
the replacement of a retired version, in the same moment, charged 81 where 76 is right. Now the
booking's move and its contract are written on one transaction (`SC-BUN-107`, `SC-BUN-106`): both
stand or neither does. An add-on booked while that transaction runs waits for it. One booked just
before refuses the switch, which costs what it should when it is asked for again.

And neither is made any more while something that was due first is still to be made. A tenant with
DMS at 15 was set to change to BUSINESS at 99, which includes DMS, on 1 December. No run came, and
on 15 December they took the early switch to the replacement of DMS at 20: their months from
December came to 114, 114 and 119, where they are 99 each for a tenant whose change was made on the
day. Now the early switch is refused with `BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES` until a run has
made the change, or a retirement's move of the plan, whichever version it leads to, and with
`RETIREMENT_SWITCH_NOT_PENDING` while a switch of the booking itself is due. A newer version of an
add-on is not offered while the plan is due to move to one that, together with the add-ons that
stay, holds every feature of the add-on (`SC-BUN-106`, `SC-BUN-107`, `SC-CHG-051`). The booking list
shows no switch and no offer then.

A step that is due and that no run ever makes holds back neither the early switch nor a newer
version: a change in an application without a `pendingPlanQueryPort`, or one the tenant's
cancellation settles. Both are priced beside the plan the tenant keeps then. An add-on costs 5
beside that plan and 3 beside BUSINESS, and its replacement 8 and 4. Beside a change to BUSINESS
that nobody makes, the page showed 4 with 1 held back, and January cost the tenant 7 for it; now it
shows 8 with 3 held back, and January costs the 5 it did before. At 49 with DMS at 15, a newer
version of DMS at 12 was not offered beside that change, and is now: taken on 15 December, their
months come to 61 from January on, not 64.

| before                                                                                                    | after                                                                                                                                                                                                  |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST billing/subscription-bundles/:id/version-offer/accept` where its contract could not be written      | nothing is written and nothing is put back. A store that fails answers the new `503 BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN` in place of its own error, also in a trial and for a switch at the term's end  |
| `POST billing/subscription-bundles/:id/retirement/switch` where its contract could not be written         | the same                                                                                                                                                                                               |
| either, where the subscription, an add-on, a contract, a tax rate or a promo code moved while it was made | nothing written. A newer version answers `409 BUNDLE_VERSION_OFFER_CHANGED` with the offer as it stands where that is no longer the one shown, and either answers `409 SUBSCRIPTION_CHANGED` otherwise |
| either, beside an add-on without a price beside the plan                                                  | refused with `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`, in place of a contract at the price your `ContractFreezeSourcePort` answered                                                                           |
| the contract of either                                                                                    | composed with `ContractFreezePort.composeForAChange`, whose `change.addOnMoved` names the booking and its new version, and written with `writeOfAChange`; no longer with `freezeOnPlanChange`          |
| the constructor of `BundleVersionSwitchService`                                                           | without the `EntitlementService`, which was its fourth argument; takes the `BookingLock`, required                                                                                                     |
| the constructor of `BundleRetirementSwitchService`                                                        | takes the `BookingLock` and after it the new `PlanStepsWaitedForService`, both required                                                                                                                |
| the constructor of `BundleVersionOfferService`                                                            | takes the `PlanStepsWaitedForService` as its last argument, required                                                                                                                                   |
| `BundleVersionOfferService.offerFor(sub, booking, now, unread?)`                                          | `offerFor(tenantId, sub, booking, now, unread?)`                                                                                                                                                       |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, points 1 and 2 are what can be
left.

1. **Where your `ContractFreezeSourcePort` prices add-ons by a rule of its own**, put those prices
   into the add-on version's `pricingOverrides`, as for a plan change
   ([A plan change and its contract are written on one transaction](#a-plan-change-and-its-contract-are-written-on-one-transaction)).
   The contract of either switch takes the price of every add-on beside the plan from its version,
   and not from `loadBookedBundles`.
2. **Where your interface words refusals itself**, word `BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN` and let
   the tenant try again. `@saasicat/core` has it in English and in German.
3. **Where you build one of these services by hand**, change its arguments as the table says. The
   `BookingLock` is exported by `TenantBillingModule`, as is the `PlanStepsWaitedForService`. Built
   by hand, that one takes the settings, and then, each `null` where your application has none, the
   `PendingPlanQueryPort`, the `VersionRetirementService`, the notices, the `ContractFreezePort` and
   the `RlsBypassPort`. **Where you call `offerFor`**, put the tenant's id first.
4. **Where you implement `ContractFreezePort` yourself**, read a booking named in
   `change.addOnMoved` on the version it names there: the contract is composed before it moves.
5. **Where you implement `SubscriptionBundleRepository` yourself**, write `moveToVersion` and
   `scheduleVersion` on the transaction they are given, or the booking moves for good where its
   contract cannot be written.

**There is no migration, and no codemod step.** `SC-BUN-106` supersedes `SC-BUN-054`, `SC-BUN-107`
supersedes `SC-BUN-058`, and `SC-BUN-108` supersedes `SC-BUN-094`.

### An add-on retirement's move is written with its contract

A tenant pays 49 a month for STANDARD and 15 for DMS, whose version is replaced by one at 12 on 1
December. The run moved DMS first and wrote the contract after. Where the tenant booked an add-on at
12 in between, the contract was refused, the move was put back, and only the next run made it. Now
the move and its contract are written on one transaction under the lock on the subscription
(`SC-BUN-109`), and the same run decides the move again: 73 a month from December, with no failure
recorded. The end that takes the move's place, where the plan and the other add-ons include the
replacement whole, is written the same way.

Two more things change with it. An add-on that would have included the replacement and was cancelled
as the run came no longer ends the booking: it moves. With a replacement at 14 and that add-on at 12,
cancelled for January, December costs 75 and January 63, in place of 61 and 49. And the contract that
names such an end keeps the notice period the tenant agreed to. It recorded the one of your
configuration: with 30 days agreed and none configured, a cancellation on 10 December landed on 1
January, and now lands on 1 February.

| before                                                                                                     | after                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| a move, or the end in its place, whose contract could not be written                                       | nothing is written and nothing is put back; it stays due                                                                                                                                                           |
| the same where the subscription, an add-on, a contract, a tax rate or a promo code moved while it was made | decided again in the same run, and left due with the reason `subscription-moved` after `BOOKING_ATTEMPTS` decisions                                                                                                |
| an add-on without a price beside the plan, as the move is made                                             | the move stays due with the reason `contract-refused`, in place of a contract at the price your `ContractFreezeSourcePort` answered                                                                                |
| the contract of the move, and of the end in its place                                                      | composed with `ContractFreezePort.composeForAChange` and written with `writeOfAChange`; no longer with `freezeOnPlanChange`                                                                                        |
| audit entry `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED`                                                        | `reason` also `contract-refused`, with the refusal's `code` and `params`, `subscription-moved` and `failed`; `error` beside `contract-not-written`, `add-on-not-ended` and `failed`; without `putBack` and `ended` |
| a store that failed as the run moved a booking                                                             | fails that one move, in place of the whole run                                                                                                                                                                     |
| the constructor of `BundleRetirementMoveService`                                                           | takes the `BookingLock`, required                                                                                                                                                                                  |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, points 1 and 2 are what can be
left.

1. **Where your `ContractFreezeSourcePort` prices add-ons by a rule of its own**, put those prices
   into the add-on version's `pricingOverrides`, as for the switch above.
2. **Look at the audit log for moves that stay due** with the reason `contract-refused`. The add-on
   is charged nothing from the date until the move is made.
3. **Where you build `BundleRetirementMoveService` by hand**, pass the `BookingLock` last.
   `TenantBillingModule` exports it.
4. **Where you implement `SubscriptionBundleRepository` or `SubscriptionNoticeRepository`
   yourself**, write `moveToVersion`, `cancel`, `endNow` and `record` on the transaction they are
   given, or the booking moves or ends for good where its contract cannot be written.

**There is no migration, and no codemod step.** `SC-BUN-109` supersedes `SC-BUN-050`.

### An add-on's switch at the end of its term is written with its contract

A tenant pays 49 a month for STANDARD and 15 for DMS, and took its next version for the end of the
term, 1 December. The run moved DMS first and wrote the contract after. Where two add-ons of the
tenant were due on one day, or an add-on was booked as the run came, the contract was refused, the
switch was put back, and only the next run made it. Now the switch, what clears it and the contract
are written on one transaction under the lock on the subscription (`SC-BUN-110`), and the same run
decides the switch again. The end that takes its place, where the plan and the other add-ons include
the version taken whole, is written the same way (`SC-BUN-113`).

Three amounts change with it:

- An add-on that would have included the version taken, and was cancelled for January as the run
  came, no longer ends the booking. With STANDARD at 49, the version taken at 14 and that add-on at
  12, December costs 75 and January 63, in place of 61 and 49.
- A retirement's move that was due before the switch is made first by the same run. Switched without
  it, DMS cost nothing between the two dates: December cost 49 in place of 69, where it was replaced
  by a version at 20 from 1 December and switched on 1 January.
- The contract of the end in the switch's place records the notice period the tenant agreed to as
  they took the version, as that of the switch did; a switch stored without one keeps that of the
  contract before it. It recorded the one of your configuration: with 30 days agreed and none
  configured, a cancellation on 10 December landed on 1 January, and now lands on 1 February.

| before                                                                                                     | after                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a switch, or the end in its place, whose contract could not be written                                     | nothing is written and nothing is put back; it stays due                                                                                                                                                                                       |
| the same where the subscription, an add-on, a contract, a tax rate or a promo code moved while it was made | decided again in the same run, and left due with the reason `subscription-moved` after `BOOKING_ATTEMPTS` decisions                                                                                                                            |
| a switch whose booking a retirement's move is due for by the same day                                      | the move is made first; where it cannot be made, the switch stays due with the reason `retirement-move-not-made`                                                                                                                               |
| a booking switched for a day before a retirement's                                                         | switched first, however late both runs come                                                                                                                                                                                                    |
| an add-on without a price beside the plan, as the switch is made                                           | the switch stays due with the reason `contract-refused`, in place of a contract at the price your `ContractFreezeSourcePort` answered                                                                                                          |
| the contract of the switch, and of the end in its place                                                    | composed with `ContractFreezePort.composeForAChange` and written with `writeOfAChange`; no longer with `freezeOnPlanChange`                                                                                                                    |
| `terms` of `ContractFreezePort.freezeOnPlanChange` with an `addOnSwitch`                                   | without `agreed`, which `writeOfAChange` is given                                                                                                                                                                                              |
| audit entry `BUNDLE_VERSION_SWITCH_FAILED`                                                                 | `reason` also `contract-refused`, with the refusal's `code` and `params`, `subscription-moved`, `retirement-move-not-made` and `failed`; `error` beside `contract-not-written`, `add-on-not-ended` and `failed`; without `putBack` and `ended` |
| a store that failed as the run switched a booking                                                          | fails that one switch, in place of the whole run                                                                                                                                                                                               |
| the constructor of `BundleVersionSwitchRunService`                                                         | takes the `BundleRetirementMoveService`, optional, without which no due move is made first, and the `BookingLock`, required; the notices, its tenth, are required too                                                                          |
| `CoveredAddOnEndService`                                                                                   | without `endAllOrNone` and `putBack`, and without the transaction runner, which was its constructor's first argument                                                                                                                           |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, points 1 and 2 are what can be
left.

1. **Where your `ContractFreezeSourcePort` prices add-ons by a rule of its own**, put those prices
   into the add-on version's `pricingOverrides`, as for the switch above.
2. **Look at the audit log for switches that stay due** with the reason `contract-refused` or
   `retirement-move-not-made`. The add-on is charged nothing from the day of the switch until it is
   made.
3. **Where you build `BundleVersionSwitchRunService` by hand**, pass the notices, the
   `BundleRetirementMoveService` and the `BookingLock` from the table. `TenantBillingModule` exports
   the lock.
4. **Where your code calls `CoveredAddOnEndService.endAllOrNone`**, call `endUnderTheLock` on the
   transaction of a `BookingLock` instead: an add-on that cannot be ended throws, and the ends roll
   back with what that transaction wrote.
5. **Where you implement `SubscriptionBundleRepository` yourself**, write `unscheduleVersion` on the
   transaction it is given, as `moveToVersion`, or a switch that is not made is no longer scheduled.

**There is no migration, and no codemod step.** `SC-BUN-110` supersedes `SC-BUN-081`, `SC-BUN-111`
supersedes `SC-BUN-087`, `SC-BUN-112` supersedes `SC-BUN-091`, `SC-BUN-113` supersedes `SC-BUN-095`,
`SC-BUN-114` supersedes `SC-BUN-098`, and `SC-BUN-115` supersedes `SC-BUN-090`.

### An add-on costs its price beside the replacement from a retirement's date

An add-on can be priced by the plan it runs beside. A tenant pays 49 a month for a plan version and
5 for Warehouse, and the version is replaced on 1 December by one at 99, beside which Warehouse is
priced at 3 a month. December cost 104 even where the move came on time, and where it came on 10
January, January cost 104 as well: the account charged the add-on before the move had written its
contract. Now December and January cost 102 each, whenever the move is made (`SC-PRIC-154`). A
dearer add-on is charged from the date as well: Scan at 12, and at 20 beside the replacement, makes
December cost 119 in place of 111.

| Warehouse at 5, then 3; the plan at 49, then 99 from 1 December | November, December, January, February before | now               |
| --------------------------------------------------------------- | -------------------------------------------- | ----------------- |
| the move is made on its date                                    | 54, 104, 102, 102                            | 54, 102, 102, 102 |
| on 10 January                                                   | 54, 104, 104, 102                            | 54, 102, 102, 102 |
| on 5 February                                                   | 54, 104, 104, 104                            | 54, 102, 102, 102 |

For that, the account waits for the move as it does for a scheduled change: while a move is due and
not made, `recordDueCharges` charges this tenant nothing from the date on, the add-ons included,
where it charged the add-ons before. The run that makes the move charges what waited. An add-on the
replacement includes is therefore no longer charged from the date and credited on the invoice of the
move; it is not charged at all. The deletion of a tenant under a contract waits for no move, and
charges what waited at the lower of the two prices
([The time since a retirement's date is charged where its move never comes](#the-time-since-a-retirements-date-is-charged-where-its-move-never-comes)).

**Time without a contract stays uncharged** (`SC-SUB-055`). A contract can run out on 20 November
while the subscription runs on, and the next be written on 5 January, as the tenant books an add-on.
The move is then made after that, and its contract prices from 5 January, not from 1 December, and
says so on the confirmation: December costs nothing. Neither does a month that lies wholly between
two contracts after the date. Where the contract runs out only after the date, on 10 December,
December costs 102 with Warehouse, charged once the move is made under a later contract. Until then,
and so for good if none follows, neither the plan nor any add-on is charged from 1 December on. An
add-on's own move made late charges from the new contract on as well: where Warehouse is replaced at
8 on 1 December and moved only in February, January costs those 8 for it, which it left out before
(`SC-BUN-109`).

A change of plan the tenant scheduled themselves counts from its date, also where they were under no
contract then. Where their contract runs out after the date and the change is made later, it costs
what it does made on time (`SC-CHG-040`): with a contract until 10 December and the next from 5
February, December costs 102 and January nothing, which cost 102 before. Made while no contract
follows, the change writes one that ends on 10 December too, where it wrote one that ran on.

A discount keeps to its agreement in both cases (`SC-PRIC-123`). A code for 10 a month that ended
with the contract of 10 December takes 10 off December and nothing off February, whenever the move
or the change is made, and a code of the contract from 5 February takes nothing off December. Nor
does a code redeemed on 12 December: it counts from 5 February, whenever the change is made.

A period charged before the update stays as it was charged.

**The subscriber is told before the date** (`SC-SUB-062`): the notice, the reminder and the card
beside the plan name each add-on that will cost another amount, with both prices and the first day at
the new one, and the booking dialog says it of an add-on booked meanwhile. The reminder also goes out
where only an add-on gets dearer.

**A `version-retired` notice recorded before the update names no such add-on.** It stays as it was
sent, without `addOnsRepriced`. `GET billing/usage` answers its `retirement` without the field, so
the card beside the plan does not name the new price, while the reminder does: it reads the add-ons
as they stand when it is sent. The booking dialog names it as well.

| before                                                                                                                            | after                                                                                                                                                                                                                                       |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VersionRetiredNotice`, `VersionRetirementReminder`, `RetirementReachedRow` (`@saasicat/core`)                                    | `+ addOnsRepriced: AddOnPriceAtRetirement[]`: the add-ons that cost another amount from the date, `[]` where none does                                                                                                                      |
| `POST billing/subscription-bundles/preview` of a booking                                                                          | `+ priceAtRetirement`: `planDay`, `planKey`, `planVersion`, `fromDay` and `priceNet`, or `null` where a retirement changes nothing for the add-on                                                                                           |
| the add-ons in a `version-retirement-reminder`                                                                                    | as they stand when it is sent, in place of what the notice said                                                                                                                                                                             |
| `ChangeNotMadeCharging` (`@saasicat/core`), `charging` of `GET admin/tenants/:slug/changes-not-made`                              | without `'not-the-plan'`: a move that is due and not made answers `'nothing'`, as a change does                                                                                                                                             |
| `tenants.detail.changesNotMade` of a language of your own for the administration                                                  | without the two texts named `'not-the-plan'`                                                                                                                                                                                                |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                                                               | `+ versionRetiredAddOnPrice`, with `{bundleName}`, `{held}`, `{date}` and `{price}`, and `bundlePreviewPriceAtRetirement`, with `{from}`, `{plan}`, `{version}`, `{bundleName}`, `{date}` and `{price}`; required where you write all of it |
| ending an add-on at once under a withdrawal while a move is due                                                                   | the move is made first; where that moved what the page showed, `409 CANCELLATION_TERMS_CHANGED`                                                                                                                                             |
| `TrialConversionService.convert`, where the plan's version is replaced from the day the trial ended and the move is still to come | `charges` is empty; the move writes the first charges                                                                                                                                                                                       |
| `ContractFreezePort`                                                                                                              | `+ underContractFrom(tenantId, from, until)`, point 5 below                                                                                                                                                                                 |
| the constructor of `SubscriberChargeService`                                                                                      | takes the `VersionRetirementRepository` before the `AnnouncedMoveService`, optional; without it nothing waits for a move                                                                                                                    |
| the constructor of `ChangesNotMadeService`                                                                                        | takes the `SubscriptionBundleRepository` as its last argument, optional                                                                                                                                                                     |
| the constructor of `RetirementReminderService`                                                                                    | takes the `VersionRetirementService` as its last argument, optional; without it a reminder names the add-ons as the notice did                                                                                                              |
| the constructor of `BundleRetirementReminderService`                                                                              | takes the `PlanStepsWaitedForService` as its last argument, required                                                                                                                                                                        |

1. **Where your `SubscriptionNoticePort` writes the message of a retirement**, say `addOnsRepriced`
   in `version-retired` and in `version-retirement-reminder`, a sentence for each add-on
   ([Retiring a Version for Running Subscriptions](wire-the-backend.md#retiring-a-version-for-running-subscriptions)
   has one, and the shipped messages have it in German). Without it the subscriber learns the price
   only from the plan section.
2. **Where a page of yours shows the retirement or the booking dialog**, show `addOnsRepriced` of
   `retirement` (`GET billing/usage`) and `priceAtRetirement` of the preview. The shipped pages do.
   Read `addOnsRepriced` as optional there, although the type requires it: a retirement announced
   before the update is answered without it.
3. **Where your code or a test reads `'not-the-plan'`**, take it out; the compiler names the places.
   A tenant page of your own says for a move what it says for a change: nothing is charged from the
   date on.
4. **Where you build one of the services above by hand**, or one of the notices in a fixture, pass
   what the table names.
5. **Where you implement `ContractFreezePort` yourself**, a stand-in in your tests included,
   implement `underContractFrom`: the first moment from `from` on, before `until`, at which the
   tenant was under a contract, or `null`. A contract whose plan line names an earlier
   `pricedFrom`, for a change the subscriber asked for, counts from there.
   `SubscriptionContractFreezeService` implements it.

**There is no migration, and no codemod step.** `SC-PRIC-154` and `SC-SUB-062` are new.

### An early switch of the plan holds the price of an add-on

An add-on can cost more beside the plan a retirement leads to. A tenant pays 49 a month and 12 for
Scan, and their version is replaced on 1 February by a plan at 99, beside which Scan costs 20. They
took the early switch on 16 November, and the contract held the 49 until the date, but not the 12:
December and January cost 69 where they had been 61, and cost 61 without the switch. Now the
contract holds both, and the confirmation says what Scan keeps costing, up to which day, and what it
costs from then (`SC-BUN-116`).

| the plan at 49, then 99; the early switch on 16 November for 1 February                                           | November to March before | now                  |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------ | -------------------- |
| Scan at 12, and 20 beside the replacement                                                                         | 61, 69, 69, 119, 119     | 61, 61, 61, 119, 119 |
| Scan at 12 and 20, and its own version replaced on 1 January at 14, and 24 beside the replacement                 | 61, 69, 73, 123, 123     | 61, 61, 63, 123, 123 |
| Scan at 12 and 20, and the tenant changes to a plan at 29 on 5 December for 1 January, beside which Scan costs 12 | 61, 69, 41, 41, 41       | 61, 61, 41, 41, 41   |
| Warehouse at 5, and 3 beside the replacement                                                                      | 54, 52, 52, 102, 102     | 54, 52, 52, 102, 102 |

An add-on billed by the year keeps its price for the whole year that starts before the date. A
tenant who changes the rhythm of an add-on after the switch pays the price they are shown. A newer
version of the add-on that costs no more, which is offered as costing nothing, keeps the price held;
a dearer one costs what it is offered at.

**Two early switches do not hold one price.** While the switch of the plan holds the price of an
add-on, the early switch of that add-on's own retired version is refused with
`BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES` until the date, and while an add-on has a price held by its
own early switch, that of the plan to another plan is refused with `RETIREMENT_SWITCH_NOT_OPEN`. The
pages show no switch then.

A contract an early switch wrote before the update stays as it was concluded, and holds no price of
an add-on.

| before                                                                                                                                | after                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PlanRetirementSwitchTerms` (`@saasicat/core`): `retirementSwitch` of `GET billing/usage`, `terms` of `409 RETIREMENT_SWITCH_CHANGED` | `+ addOnsHeld: AddOnPriceHeld[]`, required: for each add-on whose price is held `subscriptionBundleId`, `bundleName`, `billingCycle`, `held` (`priceNet`, `lastDay`), `priceNet` and `from`; two entries for one that moves to another version before the date, `[]` where none is held |
| `RetirementSwitchShape` (`@saasicat/ui-vue`)                                                                                          | `+ addOnsHeld?`                                                                                                                                                                                                                                                                         |
| `RetirementContractTerms` (`@saasicat/nest`), which `ContractFreezePort` is given                                                     | `+ addOnPriceHolds?: AddOnPriceHold[]`: the difference to hold for each booking                                                                                                                                                                                                         |
| the generated discount lines of a contract                                                                                            | one more for each add-on held, `sourceKey` `retirement-hold:<retirement>:<booking>:<version>`, with `besidePlan` and `heldAsBeside` in `metadata.priceHold`; the account's entry has that key as its `sourceRef`                                                                        |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                                                                   | `+ versionRetiredSwitchAddOnHeld`, with `{bundleName}`, `{held}`, `{day}`, `{date}` and `{price}`; required where you write all of it                                                                                                                                                   |
| the constructors of `RetirementSwitchService` and `BundleRetirementSwitchService`                                                     | take the `SubscriptionContractRepository`, optional, after the `BookingLock` and after the `PlanStepsWaitedForService`; without it neither switch is closed by a price the other holds                                                                                                  |

1. **Where a page of yours shows the early switch of the plan**, say `addOnsHeld` of
   `retirementSwitch` (`GET billing/usage`), a sentence for each entry: until `held.lastDay` the
   add-on costs `held.priceNet`, and from `from` it costs `priceNet`, both for one period of its
   `billingCycle`. The shipped confirmation does.
2. **Where your code builds a `PlanRetirementSwitchTerms`**, a fixture or a stand-in included, set
   `addOnsHeld`, `[]` where none is held.
3. **Where you implement `ContractFreezePort` yourself**, write a discount line for each of
   `addOnPriceHolds`, taken off the periods of that booking that start before `until`, and only
   while the subscription is on the plan the switch led to. Where a run then moves the add-on to
   another version, by its own retirement or by a switch the tenant scheduled, work the difference
   out anew for that version from its prices beside the two plans, `heldAsBeside` naming the one
   left; set `holdMovesAlong` in `metadata.addOnSwitch` of the add-on's line where a switch moved
   it, and the rest of a period it falls in costs the difference between the prices held. Hold on
   what the add-on cost where the tenant takes a newer version that costs no more.
   `SubscriptionContractFreezeService` does all of it. An implementation that ignores the field
   charges the add-on at its price beside the replacement at once, while the confirmation says that
   it is held.
4. **Where your code reads the hold lines of a contract**, tell the line of the plan from those of
   the add-ons by `subscriptionBundleId` in `metadata.priceHold`, and take one with `besidePlan`
   into account only beside that plan.

**There is no migration, and no codemod step.** `SC-BUN-116` is new.

### What is due on the plan and on an add-on is made in the order of its dates

A tenant pays 49 a month for STANDARD and 15 for DMS. They took a version of DMS at 10 for the end
of its term, 1 December, and chose BUSINESS at 99, which includes DMS, for 1 January. Where the
platform's jobs came on 5 January and made the change of plan first, it ended DMS on the version at
15, and December cost 64 instead of the 59 it costs where every job came on its day. Now each step
that is due — a change or a switch the tenant scheduled, the move of a retired version of a plan or
of an add-on — is made in the order of the dates, whichever job comes first, and on one date the
plan's before the add-on's (`SC-CHG-055`).

| the steps, both made late                                                   | November to February before, by the order of the jobs | now               |
| --------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------- |
| DMS from 15 to 10 on 1 December, BUSINESS at 99 on 1 January                | 64, 64, 99, 99 or 64, 59, 99, 99                      | 64, 59, 99, 99    |
| DMS retired for one at 20 on 1 December, a plan at 52 with it a month later | 64, 64, 52, 52 or 64, 69, 52, 52                      | 64, 69, 52, 52    |
| BUSINESS on 1 December, Store from 3 to 4 beside it on 1 January            | 54, 104, 103, 103 or 54, 102, 103, 103                | 54, 102, 103, 103 |

A tenant who acts while a step is due has it made first too, and is asked again once for all of it.
Who changes to BUSINESS on 15 December while DMS was due at 10 since the 1st pays 80.94 for
December, not 83.19. An activation at onboarding makes a retirement's move first as well: the days from
its date to the activation were charged by nobody.

| before                                                                                                                                                          | after                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| a change or a move of the plan, where a step of an add-on was due before it                                                                                     | the add-on's is made first. Where it cannot be made, the plan's stays due, audited as `SCHEDULED_PLAN_CHANGE_FAILED` or `PLAN_VERSION_RETIREMENT_MOVE_FAILED` with the new reason `add-on-step-not-made` |
| a move or a switch of an add-on, where a step of the plan was due by its date                                                                                   | left due until the plan's is made, which is no failure and is not audited. A change of plan holds it up only while your `pendingPlanQueryPort` names it                                                  |
| `POST billing/subscription-bundles`, while anything is due on the plan or an add-on                                                                             | it is made first; where that moved the subscription, `409 SUBSCRIPTION_CHANGED` once, nothing booked. Before, only where the booking ended another add-on                                                |
| `POST billing/retirement/switch` and `POST billing/onboarding/initial-subscription`                                                                             | the same                                                                                                                                                                                                 |
| `POST billing/subscription-bundles/:id/version-offer/accept`, while anything is due on the plan or a switch on an add-on                                        | it is made first; then `409 BUNDLE_VERSION_OFFER_CHANGED` with the offer as it stands, or `409 SUBSCRIPTION_CHANGED` where that is the one shown                                                         |
| `POST billing/plan`, `POST billing/version-offer/accept`, and ending the subscription or an add-on at once                                                      | what is due on the add-ons is made first as well                                                                                                                                                         |
| booking an add-on that a plan nobody changes to includes                                                                                                        | booked, in place of `422 BUNDLE_COVERED_ON_UPCOMING_PLAN`: a change your query leaves out, or no run makes, closes nothing                                                                               |
| the quarter-hour run of the version notices                                                                                                                     | sends the reminders last, after the moves and the switches                                                                                                                                               |
| `RECORDED_CHANGE_FAILURES`, `RecordedChangeFailure` and `ChangeNotMadeReason` (`@saasicat/core`), and the reasons of `GET admin/tenants/:slug/changes-not-made` | also `'add-on-step-not-made'`                                                                                                                                                                            |
| `tenants.detail.changesNotMade.reasons` of a language of your own for the administration                                                                        | `+ 'add-on-step-not-made'`                                                                                                                                                                               |
| `BundleRetirementMoveService.makeDueMoveOf`                                                                                                                     | takes what the move is made with as its fifth argument, required, and also answers `'left-due'`: a step of the plan comes first and is still to be made                                                  |
| the constructors of `BundleRetirementMoveService` and `BundleVersionSwitchRunService`                                                                           | take the `PlanStepsWaitedForService` as their last argument, required                                                                                                                                    |
| the constructor of `PlanStepsWaitedForService`                                                                                                                  | takes the `VersionRetirementService` in place of the `RetirementMoveService`, and the `RlsBypassPort` as its last argument, optional                                                                     |
| the constructors of `RetirementMoveService`, `PendingPlanMaterializationService`, `SubscriptionCancellationService` and `EndAtOnceService`                      | take the `BundleVersionSwitchRunService` as their last argument, optional                                                                                                                                |
| the constructor of `VersionSwitchService`                                                                                                                       | takes the `PendingPlanMaterializationService` and the `BundleVersionSwitchRunService` as its last arguments, optional                                                                                    |
| the constructor of `RetirementSwitchService`                                                                                                                    | takes the `PendingPlanMaterializationService`, the `RetirementMoveService` and the `BundleVersionSwitchRunService` as its last arguments, optional                                                       |
| the constructor of `BundleVersionSwitchService`                                                                                                                 | takes the `BundleVersionSwitchRunService` in place of the `BundleRetirementMoveService`, and the `PendingPlanMaterializationService` and the `RetirementMoveService` as its last arguments, optional     |

Composed through `SaaSiCatModule.forRoot` with the shipped adapters, points 1 to 3 are what can be
left.

1. **Where your interface books an add-on, takes an offer or activates a plan itself**, load the page
   again on `409 SUBSCRIPTION_CHANGED` or `409 BUNDLE_VERSION_OFFER_CHANGED` and let the tenant
   confirm what it shows then. In the shipped pages the refusal is worded and the next click stands.
2. **Where a scheduler of your own calls the steps** (`versionNotices.includeCron: false`), call
   `RetirementMoveService.moveDue`, `BundleRetirementMoveService.moveDue` and
   `BundleVersionSwitchRunService.switchDue` before `RetirementReminderService.remindDue` and
   `BundleRetirementReminderService.remindDue`. A reminder names
   what the tenant can still do on the plan and the add-ons they have then.
3. **Look at the audit log for a change or a move of the plan that stays due** with the reason
   `add-on-step-not-made`. The add-on's own entry, `BUNDLE_VERSION_SWITCH_FAILED` or
   `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED`, says why; until that is put right, the plan's step waits
   and nothing is charged from its date on.
4. **Where you build one of these services by hand**, pass what the table names. Without an optional
   one, what it makes is not made first.

**There is no migration, and no codemod step.** `SC-CHG-055` is new, and `SC-PRIC-155` supersedes
`SC-PRIC-147`.

### The time since a retirement's date is charged where its move never comes

A tenant pays 49 a month for a version that is replaced on 1 December by one at 52, and the move
fails: the replacement is not on sale any more, or a store is down. On the 10th they choose the plan
at 99 a month. The move had held the account since the 1st, and once they were off the retired
version no run made it any more: December was never charged, while the preview showed them 35.48.
Now the change charges the time since the date first, at the lower of the price they paid and the
one announced, and says so before they confirm (`SC-PRIC-156`): 49.00 for December, and 35.48 for
the change.

| the move due on 1 December fails; what the tenant does                                         | November, December, January before | now            |
| ---------------------------------------------------------------------------------------------- | ---------------------------------- | -------------- |
| takes a plan at 99 on 10 December                                                              | 49, 0, 99                          | 49, 84.48, 99  |
| the same, where the replacement costs 47                                                       | 49, 0, 99                          | 49, 83.90, 99  |
| the same, beside DMS at 15, which the new plan includes                                        | 64, 4.35, 99                       | 64, 88.83, 99  |
| takes a year of that plan at 990 on 10 December                                                | 49, 990, 0                         | 49, 1004.23, 0 |
| takes the newer version offered at 52 on 10 December, the replacement at 47                    | 49, 0, 52                          | 49, 50.55, 52  |
| ends the subscription at once on 10 December, beside DMS at 15, which the replacement includes | 64, 4.35, 0                        | 64, 14.23, 0   |
| comes back after an end on 1 February                                                          | 49, 0, 0                           | 49, 49, 49     |

An add-on the replacement includes ends on the date, whether the new plan includes it or not, and
nothing is charged for it from then. What was paid beyond is credited: on the invoice of the plan's
period where that begins on the same day, and on one of its own otherwise. With DMS at 15, paid for
all of December, and a move due on the 16th that includes it, taking the newer version on the 20th
credits 7.74 on an invoice of its own. The preview says since when the add-on is over and that it can
be booked again, and counts its features among those the change takes away. A tenant who does nothing
is charged nothing until the move is made, as before, and then at the replacement's price. Time
without a contract stays uncharged.

**The page of another plan, or of a return, names why their scheduled change is held up**
(`SC-CHG-051`), where it is due and its contract is refused: "Your scheduled change to Standard could
not be made yet, so nothing was changed. Reason: …". Until now only the click said it.

| before                                                                                                                            | after                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `openPeriods` of a plan change's preview, of a version offer and of a return                                                      | also names the periods that waited for a move that never came, in the same rhythm as well                                                                                |
| `GET` and `POST billing/feature-withdrawals/:id/end`, and those of a booking: `EndAtOncePreview`                                  | `+ openPeriods`: what the end still charges for the time before; `+ stepStillDue`: since when a step of the plan is due; both required, `null` where nothing is          |
| `blockers` of `POST billing/plan/preview` and of the preview of a return                                                          | a reason may carry `scheduledChange: { planKey }`: it is about the change scheduled before                                                                               |
| an account whose subscription was deleted while a move was due                                                                    | is charged the time since the date before the deletion begins; the preview of a deletion by hand names it                                                                |
| `ChangeNotMadeCharging` (`@saasicat/core`), `charging` of `GET admin/tenants/:slug/changes-not-made`                              | without `'never'`: a move nobody makes any more is not listed                                                                                                            |
| `tenants.detail.changesNotMade` of a language of your own for the administration                                                  | without the text named `never`                                                                                                                                           |
| `TenantPlanSectionI18n` (`@saasicat/ui-vue-tenant`)                                                                               | `+ endAtOnceOpenPeriods` (`{from}`, `{lastDay}`, `{amount}`) and `endAtOnceStepStillDue` (`{from}`); required where you write all of it                                  |
| `SubscriberChargeService`                                                                                                         | `+ recordWaitedOn(tenantId, at, tx)` and `accountOfAnEndAtOnce(tenantId, addOn, at)`                                                                                     |
| `SubscriptionReturnService`                                                                                                       | `+ recordWhatAMoveHeld(tenantId, now, tx)`                                                                                                                               |
| `SubscriptionReturnService.openPeriodsBeforeAConclusion(tenantId, now)`                                                           | `accountBeforeAConclusion(tenantId, now)`: `{ openPeriods, creditedNet }`                                                                                                |
| `earlierContractNet` of a return, of an offer's conclusion and of a plan change's preview                                         | also names, below zero, what is credited of the time before, where that time comes to a credit                                                                           |
| `addOnsEnding[]` of a plan change's preview and of a version offer: `AddOnEndingView`, `AddOnEndingShape`                         | `+ endedOn`, optional: the day before the change an add-on ended on; `endsAt` is that moment then                                                                        |
| `warnings[]` of the plan change preview                                                                                           | `+ ADD_ON_ENDED_AT_RETIREMENT`, `ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT` (`dayParams: ['date']`)                                                                   |
| `TenantPlanSectionI18n`, `PlanChangeWizardI18n`, `AddOnCreditsI18n` (`@saasicat/ui-vue-tenant`)                                   | `+ addOnEndedAtRetirement`, with `{bundleName}`, `{coveredBy}`, `{date}` and `{amount}`, and `addOnEndedAtRetirementNothingToCredit`; required where you write all of it |
| the constructors of `SubscriberChargeService`, `AddOnsBesideAChangeService`, `PlanChangePreviewService` and `VersionOfferService` | take the `AnnouncedMoveService`, new in `@saasicat/nest/billing`, as their last argument, optional                                                                       |

1. **Where a page of yours ends something at once under a withdrawal**, show `openPeriods` above the
   credit where it is not `null`: the end charges it, on an invoice of its own. It does not count
   the days that wait for a step a run still makes, because that run charges them, also after the
   end (`SC-CHG-051`): those from a scheduled change that is due, unless the end settles it
   (`SC-CANC-043`), of a booking also those from the date of a retirement whose move is to come, and
   those since an activation whose contract is still to be written (`SC-CHG-057`). `stepStillDue`
   says since when such a step is due: where it is not `null`, say that the time from then until the
   end is charged at the new price once the step is made, and leave out that there is nothing to
   credit where `creditNet` is 0.
2. **Where a page of yours lists `blockers`**, word one that carries `scheduledChange` as you word the
   refusal with that field: it is about the change scheduled before, not about the plan chosen.
3. **Where your code reads `'never'`** of `ChangeNotMadeCharging`, take it out; the compiler names the
   places.
4. **Where a way of your own takes a subscription off its version**, call
   `SubscriberChargeService.recordWaitedOn(tenantId, at, tx)` on that transaction, before the write.
   Where it concludes a new subscription, call
   `SubscriptionReturnService.recordWhatAMoveHeld(tenantId, now, tx)` there instead, after
   `recordWhatWaited` ([where in your route](wire-the-backend.md#a-tenant-comes-back)). Either
   charges nothing where no move was due. Write both where you replace these services.
5. **Where you build one of the services above by hand**, pass the `AnnouncedMoveService`. Without it
   an add-on the replacement includes runs on, and the preview counts from the price of the retired
   version.
6. **Where a page of yours lists the add-ons a change ends**, say the day of one that carries
   `endedOn` instead of "ends with this change".

**The first run after the update also charges and credits tenants who had left the version before
it.** That is the next `recordDueCharges` for them, from your renewal job or a change of theirs, or
the deletion of a tenant whose subscription has ended. The version replaced on 1 December costs 49 a
month or 490 a year, and the page before the update showed them nothing of this time:

| what the tenant did before the update                                                        | what the first run after it books                                                          |
| -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| took the plan at 99 a month on 10 December, updated in December                              | 49.00, and the 35.48 they were shown for the change                                        |
| the same, updated once January is charged                                                    | nothing                                                                                    |
| on a year from 1 December, took the plan at 990 a year on the 10th, updated within that year | 490.00, and 487.67 for the change                                                          |
| took the newer version at 52 on 10 December, the replacement at 47, updated in December      | 47.00 and 3.55                                                                             |
| ended the subscription at once on 10 December, updated whenever                              | 49.00 less 34.77 for the days after the end                                                |
| went from the month into a year, activated a plan, or came back after an end                 | nothing for the plan: that opened a period of its own                                      |
| had DMS at 15, which the replacement includes and which ended with the change or at that end | 4.35 credited beside the row above for the days from the 1st to the 10th, however long ago |

It books each of them once; a second run finds nothing left. A period of the plan is found until the
account holds a later one, so it stays uncharged for good once the next month or year is charged.
The credit for an add-on has no such limit. It goes back to the date, or to the day the add-on was
booked where that is later; an add-on that still runs beside what the tenant took is not credited.

Call `recordDueCharges` for every tenant right after the update. Until then a change of theirs in the
same rhythm charges this time as well, and its preview does not name it.

Before the update, list the tenants who were told of a retirement whose date has come and that wrote
none of their contracts. Where these tables are under row-level security, run the query as a role
that bypasses it; another role gets an empty list, or one that names too many:

```sql
SELECT DISTINCT n."tenantId", n."content" ->> 'effectiveAt' AS "date"
  FROM "subscription_notices" n
 WHERE n."kind" = 'version-retired'
   AND n."deliveredAt" IS NOT NULL
   AND jsonb_array_length(n."recipients") > 0
   AND (n."content" ->> 'effectiveAt')::timestamptz <= now()
   AND NOT EXISTS (
     SELECT 1
       FROM "subscription_contracts" c
       JOIN "contract_line_items" l ON l."contractId" = c."id" AND l."kind" = 'plan'
      WHERE c."tenantId" = n."tenantId"
        AND (c."effectiveUntil" IS NULL OR c."effectiveUntil" > c."effectiveFrom")
        AND l."metadata" ->> 'retirementId' = n."content" ->> 'retirementId'
   );
```

Those who left the version on that date or later, or whose subscription ended then, are the ones the
run can reach. One still on the version waits for the move, and one who left before the date is
charged nothing. The audit log does not name them all: where no run came between, or a change of the
tenant's own was due by then and failed, it holds no `PLAN_VERSION_RETIREMENT_MOVE_FAILED`.

Note whom you have billed for that time yourself. For them,
[cancel the platform's invoice](wire-the-backend.md#cancelling-an-invoice) for it with nothing still
owed on its line, which also takes back what was credited of it for unused days, or leave the charge
out where you write the invoices. Where that invoice credits an add-on as well, leave as much owed on
the plan's line as it credits, 4.35 of the 49.00: with less the cancellation is refused, since the
replacement would ask for less than nothing. The replacement then asks for nothing, and what the
tenant should still have for the add-on is yours to settle. After an end at once they keep a part of
it already, since the cancellation takes back the credit for the unused days only in the same share:
31.69 of the 34.77, so 3.08 of the 4.35 are theirs and 1.27 are left to settle. The preview of the
cancellation names what is taken back.

An invoice that comes to a credit cannot be cancelled. The credits of an add-on stand on the invoice
of the first period from the date, so where the date is several months back, they can come to more
than the plan's price: December's 49.00 less three times 15.00 and 4.35 is 0.35 below zero for a
change on 10 March. Settle with the tenant there what you had billed or credited of it yourself, the
plan's month included.

**There is no migration, and no codemod step.** `SC-PRIC-156` supersedes `SC-PRIC-062`,
`SC-PRIV-034` `SC-PRIV-033` and `SC-ADM-079` `SC-ADM-077`; `SC-PRIV-034` and `SC-ADM-079` are
themselves superseded by `SC-PRIV-035` and `SC-ADM-080`.

### An end at once is one, and its contract ends with it

A tenant paid 49 a month for STANDARD and 15 for DMS. DMS was withdrawn, and on 16 November they
ended it at once. Where the contract without it could not be written, the platform put the booking
back afterwards; where that failed too, or the store could not do it, DMS stayed ended under a
contract that still named it. In the moments between, the tenant's own entitlements, a billing run
or a second tab read a half-made end: a tenant who booked an add-on at 12 in another tab was told to
look again although DMS had ended and 7.50 was credited, and each attempt that failed left a record
of an end that had not happened. In a trial without a contract, the end wrote one.

Now the record the credit is reckoned from, the end of the booking and the contract without it are
decided before the lock on the subscription and written under it, on one transaction (`SC-BUN-117`).
Where any of them fails, nothing of it stands, nobody is told of an end, and a repeat credits once.
The preview asks the same and is refused as the end would be.

The end of a whole subscription at once is written the same way: the record its credit is reckoned
from and the end stand together or not at all (`SC-BUN-118`). A tenant on 49 a month who booked an
add-on at 12 in another tab as the end was written was answered 24.50 and credited 30.50. Now the
end is refused as changed, and the page shows 30.50 before the tenant decides.

What stayed behind was the contract. Where a subscription ended and your store failed to end its
contract, the run recorded the end and never looked at the contract again: the tenant could neither
come back nor be deleted. Now that run charges what was due by the end, ends the contract on the day
the subscription ended, and only then records the end (`SC-CANC-046`).

| before                                                                                    | after                                                                              |
| ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `SubscriptionBundleRepository.restoreCancellation` and `RestoreCancellationInput`         | gone, from both shipped adapters too                                               |
| the gap `bookingsEndPutBack` of `@saasicat/persistence-testing`                           | gone                                                                               |
| `ChangeOfAContract`                                                                       | also `addOnsLeftOut: readonly string[]`, always asked for                          |
| `EndAtOnceService`                                                                        | takes `ContractAheadService`, or null, and `BookingLock` as its last two arguments |
| an add-on ended at once whose record or end the store cannot write: the store's own error | `503 FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN`, nothing written                 |
| the subscriber of a scheduled change, or of any in a trial, whom the store cannot read    | the way's own `503`, such as `PLAN_CHANGE_CONTRACT_NOT_WRITTEN`                    |
| another add-on booked, or another contract written, while an add-on is ended at once      | `409 CANCELLATION_TERMS_CHANGED`, nothing written                                  |
| the preview of an end whose contract would be refused for more than its party             | refused with the same code                                                         |
| in a trial without a contract, an add-on ended at once writes one                         | writes none; the subscriber alone is asked                                         |
| `TenantSubscriptionWritePort.endNow(tenantId, input)`                                     | `+ tx?: TransactionContext`, written, and read back, on it                         |
| a subscription ended at once while its bookings, its contracts or itself changed          | `409 CANCELLATION_TERMS_CHANGED`, nothing written                                  |
| `SubscriptionEndService`                                                                  | takes the `ContractFreezePort` and `SubscriberChargeService` last, both optional   |
| `SubscriptionEndService.recordEnded` with an end that cannot be recorded: the run stops   | the other ends are recorded, each failure is logged, then the first is thrown      |
| `TrialEndService.endRanOut` where the store cannot end the trial's contract: the end      | throws; the trial has ended, and the next call or the run records it               |
| in a trial whose contract has not begun, `SUBSCRIPTION_CONTRACT_CHANGED`                  | the contract is written again without the add-on, from its own first day           |
| taking the lock on a subscription inside a write under that lock: waits for a timeout     | throws at once, and the outer write rolls back                                     |

1. **Where you implement `SubscriptionBundleRepository` yourself**, delete `restoreCancellation`;
   nothing calls it. `cancel` and `endNow` write on the transaction they are given: a store that
   ignores it leaves the add-on ended where the end was refused.
2. **Where you implement `SubscriptionNoticeRepository` yourself**, `record` writes on the
   transaction it is given, for the same reason.
3. **Where you implement `ContractFreezePort` yourself** — a stand-in in your tests included —
   `composeForAChange` leaves the bookings of `change.addOnsLeftOut` out of the contract, ended at
   `change.addOnsEndAt`: no line for them, and no price asked for them, so that an add-on your
   source can no longer price can still end. **Where your code builds a `ChangeOfAContract`**, name
   the list, empty where nothing ends so.
4. **Where your harness runs the persistence contract**, take `bookingsEndPutBack` out of `gaps`.
5. **Where you construct `EndAtOnceService` by hand**, pass the `ContractAheadService`, or null where
   you freeze no contracts, and the `BookingLock` after the arguments you pass today.
6. **Where you implement `TenantSubscriptionWritePort` yourself**, `cancelSubscription` and `endNow`
   write, and read what they answer from, on the transaction they are given: a store that ignores it
   leaves the subscription ended without the record its credit is reckoned from.
7. **Where you construct `SubscriptionEndService` by hand**, pass the `ContractFreezePort` and the
   `SubscriberChargeService` after the arguments you pass today. Without the first, a contract left
   open stays open; without the second, what was due by the end is not charged before it closes.
8. **Where your run ends trials with `TrialEndService.endRanOut`**, catch what it throws for each
   tenant, log it and go on with the next one: a store that fails to end one trial's contract would
   otherwise keep the trials after it from ending. Do not take back what you did for that tenant;
   the trial has ended.
9. **Where your `ContractFreezeSourcePort` prices add-ons by a rule of its own**, put those prices
   into the add-on version's `pricingOverrides`, as for a plan change
   ([A plan change and its contract are written on one transaction](#a-plan-change-and-its-contract-are-written-on-one-transaction)).
   The contract without the add-on that ended at once takes the price of every add-on that runs on
   from its version, and not from `loadBookedBundles`: one your source prices at 8 and its version at
   10 costs 10 under that contract.
10. **Where a transaction of yours holds the row of a subscription**, call neither
    `SubscriberChargeService.recordDueCharges` nor `ContractFreezePort.freezeOnPlanChange` inside it.
    Both write on transactions of their own, which wait for that row and so for yours, and the
    database reports no deadlock. Commit first. Inside a write under `BookingLock` the platform now
    refuses to take the lock again, with an error that says so; a transaction you opened yourself it
    does not see.

**There is no migration, and no codemod step**: the compiler names a `ChangeOfAContract` without
`addOnsLeftOut`, and what a store of yours does with its transaction is behaviour. `SC-BUN-117`
supersedes `SC-BUN-067`, `SC-BUN-118` supersedes `SC-BUN-114`, `SC-CHG-056` supersedes `SC-CHG-050`,
and `SC-CANC-046` is new.

### A subscription that has ended gets no first contract

A tenant without a contract yet booked an add-on and ended the subscription at once in the same
moment. The booking was committed, the end followed, and only then was the contract of the booking
written: as its caller had read the subscription, without an end. The same happened where the end
came as the contract in force was being replaced. Nothing was charged after the end, but the
contract ran on, so the tenant could not subscribe again
(`409 TENANT_RETURN_CONTRACT_STILL_RUNNING`) nor be deleted until you ended it by hand.

Now a first contract is written under the lock on the subscription, for the subscription as it
stands there (`SC-SUB-063`): none where that is over as the contract would begin, and otherwise one
that ends where the subscription ends. And a tenant that comes back looks once more for a contract
of its own as its return is written, so that two never run beside each other.

The contract the account writes where the one in force misses what runs is written under that lock
too, and only where it is still missing there (`SC-PRIC-157`). A tenant took a newer version of the
plan while your job charged the account: the run logged an error, or wrote a second contract over
the one of the change, without the price it held until a date, and a second confirmation went out.

An activation whose contract the store failed to write was charged nothing until something else wrote
a contract, and that one then stood alone: activated at 49 on 1 November and changed to 99 on the
16th, November cost 99 instead of 74, and without the change nothing at all. The activation now
records with itself that its contract is due, and whatever charges, changes or ends the subscription
next writes it first, from the day of the activation (`SC-CHG-057`). So it does for a tenant who was
under a contract before: changed or ended before the next run, they paid the plan they had left for
the days since the activation. Where that contract ends with the subscription first, the one due
still takes its place from the day of the activation: on 49 a month, 99 activated on 16 November and
ended at once on the 19th, November cost 51.45 and now costs 56.45. Where you end that contract alone
after the activation and the subscription runs on, the one due ends on the same day and nothing is
charged after it. An end it had before the activation is not taken over.

| before                                                                                                                   | after                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ContractFreezePort.freezeOnPlanChange` for a tenant with no contract in force, the subscription over by `effectiveFrom` | `409 SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED`, nothing written; it was an open contract                                                                    |
| the same, the subscription cancelled for a later day than `endsAt` says, or `endsAt` left out                            | the contract ends where the subscription does; `endsAt` stands where the subscription records no end                                                     |
| the same, called inside a write under `BookingLock`                                                                      | throws at once, as every call that takes that lock again does                                                                                            |
| the last argument of `SubscriptionContractFreezeService`                                                                 | also reads `findByTenantId`, which `SubscriptionRepository` has                                                                                          |
| the text of `SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED`                                                                      | also says that the subscription may have ended                                                                                                           |
| the contract the account misses, asked of `ContractFreezePort`                                                           | `composeForAChange` and `writeOfAChange`, with `onlyAsSuccessor`; it was `freezeOnPlanChange`                                                            |
| `new SubscriberChargeService(…)`                                                                                         | a last argument, the `BookingLock`, optional; without it a contract that is missing is not written                                                       |
| `ContractFreezePort`                                                                                                     | `+ writeContractDue(tenantId): Promise<boolean>`, required                                                                                               |
| `SubscriptionContractRepository.supersede`                                                                               | `data.readStatus`, `'terminated'` where the caller read the contract as ended: superseded only while it has that status and that end                     |
| `SubscriptionNoticeKind`                                                                                                 | `+ 'activation-contract-due'`, recorded and never sent; an earlier version refuses to read it                                                            |
| `recordDueCharges`, the contract of an activation still not writable                                                     | throws, and charges nothing; it charged nothing and answered                                                                                             |
| a booking, a change of plan or an end at once before that contract is written                                            | written first, and refused once as changed (`409`); another plan or a return with `503` where it cannot be written                                       |
| the last argument of `TenantBillingController`                                                                           | `SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN`, optional; without it an activation records nothing                                                               |
| the last argument of `SubscriptionCancellationService`                                                                   | the same token, optional; without it the notice period of an activation still due its contract is the file's                                             |
| `charges` of `TenantDeletionService`                                                                                     | also `writeTheContractDue(tenantId): Promise<void>`, which `SubscriberChargeService` has; without it no deletion begins, and each is counted as `failed` |
| a second activation, or a change, while the first is redeeming its code beside it                                        | `409 SUBSCRIPTION_CONTRACT_CHANGED`, for five minutes at most; it was written, and the code was lost                                                     |
| a contract of the tenant written while its return is, after the return looked for one                                    | `409 SUBSCRIPTION_CONTRACT_CHANGED`, and nothing of the return is written; two contracts ran from its first day on                                       |

1. **Where a job or a seed of yours calls `freezeOnPlanChange`** for a tenant without a contract,
   answer `SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED` by leaving the tenant alone: its subscription is
   over, and nothing is owed from there on. A subscription your code starts again has to carry no
   landed cancellation, and no status `CANCELED`, before its contract is asked for.
2. **Where you construct `SubscriptionContractFreezeService` by hand**, a stand-in for the
   subscriptions answers `findByTenantId` as well, and the `BookingLock` you pass is used by
   `freezeOnPlanChange` too.
3. **Where you implement `ContractFreezePort` yourself** — a stand-in in your tests included —,
   answer `composeForAChange` with the contract and write it in `writeOfAChange` on the transaction
   it is given. One that answers only `freezeOnPlanChange` leaves the periods uncharged that a
   contract is missing for, and the log names the tenant. `writeContractDue` answers whether it
   wrote the contract an activation of the tenant still owed, and throws where it could not; a
   stand-in that keeps none answers `false`.
4. **Where you construct `SubscriberChargeService` by hand**, pass the `BookingLock` last, and call
   `recordDueCharges` outside a transaction of yours that holds the row of the subscription. A
   stand-in for it that you hand to `TenantDeletionService` answers `writeTheContractDue` as well.
5. **Where your job calls `recordDueCharges`**, let the error end that tenant's turn before its window
   is moved, and go on with the next tenant. The next run tries again.
6. **Stop the old version before the new one starts.** An activation the new one writes leaves a
   notice of a kind the old one does not know, and the old one refuses to read that subscription's
   notices, and with them its account.
7. **A contract left open by an earlier version** stays as it is: end it with
   `SubscriptionContractService.terminate`, effective when the subscription ended.
8. **Where you implement `SubscriptionContractRepository` yourself**, `supersede` matches
   `data.readStatus` in the statement where it is given, in place of `active` and `scheduled`. One
   that ignores it answers `null` for a contract that ended with its subscription; the contract an
   activation still owes is then never written, and `recordDueCharges` throws for that tenant until
   it is. The persistence contract checks it.
9. **Where your `ContractFreezeSourcePort` prices add-ons by a rule of its own**, put those prices
   into the add-on version's `pricingOverrides`, as for a plan change
   ([A plan change and its contract are written on one transaction](#a-plan-change-and-its-contract-are-written-on-one-transaction)).
   The contract the account finds missing, and the one an activation still owes, written later, take
   the price of every add-on from its version, and not from `loadBookedBundles`, which is asked for
   the contract of an activation written with it. An add-on your source prices at 8 and its version
   at 10 costs 10 where the contract was written later.

**Added** in `@saasicat/nest`: `SubscriberChargeService.writeTheContractDue`,
`SubscriptionContractService.replaceFromItsStart` and `alsoOfOneEnded` of the `SuccessorOptions` that
`SubscriptionContractService.writeSuccessor` takes.

**There is no migration, and no codemod step.** **Requirement identifiers** you wrote down:
`SC-SUB-063`, `SC-PRIC-157` and `SC-CHG-057` are new, `SC-CANC-047` supersedes `SC-CANC-041`,
`SC-CANC-048` `SC-CANC-026`, `SC-PRIV-035` `SC-PRIV-034` and `SC-ADM-080` `SC-ADM-079`.

## What the codemod leaves to you

1. **`FEATURE_UI_REGISTRY_TOKEN` imported from `@saasicat/nest`** — pick the entry you mean.
2. **A `components/*` import with no public successor** — copy the component.
3. **Your own `tests-e2e/` directory** — yours to keep or rename; only the platform helper's
   import path changed.
4. **A `file:` override that points into this repository** — the package directories are their
   npm names now (`packages/nest`, not `packages/saas-platform-nest`). The codemod does not scan
   `package.json`; update the path by hand.
5. **An object literal with a `projectKey` the codemod could not place** — see above; it prints
   the file and line. Delete the ones that addressed the platform catalogue, keep your own.
6. **A feature guard of your own.** With `globalFeatureGuard: false`, 1.0 refuses to boot when a
   `@RequireFeature` route has no feature guard in front of it — and it recognises a guard only by
   `FEATURE_GUARD_MARKER`, which `StaticFeatureGuard` and `FeatureGuard` carry. A guard you wrote
   yourself enforces the annotation just as well and is still reported, route by route. Mark it:

    ```ts
    import { FEATURE_GUARD_MARKER } from '@saasicat/nest';

    @Injectable()
    export class FeatureGuard implements CanActivate {
        static readonly [FEATURE_GUARD_MARKER] = true;
        // …
    }
    ```

    Only a guard that really enforces `@RequireFeature` may carry the marker: it is the claim the
    check trusts. A guard bound globally as an `APP_GUARD` is the other shape the check cannot see;
    there, `enforcementChainCheck: false` turns the check off and nothing else.

7. **`SUBSCRIBER_IDENTITY_FIELDS` and `SubscriberIdentityField`** — now `LEGAL_IDENTITY_FIELDS` and
   `LegalIdentityField`. Not in the codemod on purpose: its stems match anywhere in an identifier,
   so a `SubscriberIdentity → LegalIdentity` rule would also rewrite `SubscriberIdentityValues`,
   `SubscriberIdentityDelta` and `SubscriberIdentityCorrection`, which keep their names. Two
   identifiers, by hand.

8. **`listRunningIssuers` on a `SubscriptionContractRepository` of your own** — the contracts
   concluded and not yet over, oldest first, with the legal name on each one's issuer copy. Both
   shipped adapters have it; the persistence contract fails an implementation without it. See the
   section above for what "not yet over" means, and why status alone is not it.

9. **`PLAN_CATALOG_TOKEN`** — two tokens now, and which one a class needs depends on whether it reads
   plans: a class that reads only settings takes `PLAN_CATALOG_SETTINGS_TOKEN`, one that reads plans
   or features takes `PLAN_CATALOG_SOURCE_TOKEN` and awaits `current()`. That is a decision about
   each class, not a rename, so the compiler lists the places and the section above says how.

10. **The name of a menu section written out** — `'Customers'`, `'Product catalog'` or `'System'`, in
    German "Kunden" or "Produktkatalog", or what a language of your own called them, in
    `sectionOrder`, `standardPageNavSection`, `localItemsSection` or a page's `navSection`. The
    words `'customers'`, `'catalog'` and `'system'` hold in every language; add `'billing'` to an
    order of your own. A section of your own that is called "Mandanten", "Abrechnung" or "Betrieb" is
    the platform's in German now.

## Order for a workspace with several apps

Run the codemod from the repository root once; it walks every package. Bump every `@saasicat/*`
dependency to the same version — the packages are released in lockstep, and a mixed set will
fail at the registry keys. Then boot the app and read the log: a `SaaSiCatConfigurationError`
lists every configuration problem at once.

**Write the version, not `@rc`.** A dist-tag moves when the next candidate is published, so a
manifest that names one stops saying which version this commit was built against — the lock file
records what was installed, the manifest records what was meant, and only the second survives being
read a year later. Pinning every package exactly also means a jump touches every one of them, which
is the point: a mixed set is the failure this paragraph opens with.
