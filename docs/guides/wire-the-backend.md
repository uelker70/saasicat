# Wire the backend

The long form of the backend half of the [quickstart](../quickstart.md): what
the platform needs from your NestJS application, and what each option in
`defineSaaSiCat` decides. Work through it once; afterwards
[the options reference](../reference/options.md) is the faster lookup.

- **Node.js 24+**, **pnpm 10+**.
- **NestJS 11+** with Fastify or Express adapter.
- **PostgreSQL** (the platform is PostgreSQL-first: transactions, row locks
  and optional RLS are part of the persistence contract — see
  [data model](../explanation/data-model.md)). The ready-made adapter package is
  `@saasicat/adapter-prisma` (Prisma 6) or `@saasicat/adapter-drizzle`
  (drizzle-orm, driver-independent); other ORMs/schemas plug in through
  the same ports and are held to the same semantics by
  `@saasicat/persistence-testing`.
- **Authentication**: JWT-based is recommended; a `JwtAuthGuard` equivalent
  must exist (passed into `controller.guards` of the platform modules). It
  establishes who is calling; the platform adds `SuperAdminGuard` to every
  operator route itself.
- **Vue 3 + Quasar 2** for the admin frontend; Vite as the build tool.

## Installing Packages

```bash
# Backend
pnpm add @saasicat/spec @saasicat/core @saasicat/nest \
         @saasicat/adapter-prisma @saasicat/cli

# Admin frontend
pnpm add @saasicat/core @saasicat/ui-vue
```

For local development against a checkout of this repo, use
`pnpm.overrides` with `link:` paths (not `file:` — see the note below).

> **Important:** `file:` dependencies are **copied** by pnpm into `node_modules/.pnpm/...`,
> not symlinked. After a platform build you have to run `pnpm install` in the consumer
> so the new state is picked up. In the container setup, a
> helper script (e.g. `scripts/ensure-container-deps.cjs`) or a manual
> `pnpm install` in the container helps; afterwards **you must clear the Vite dev cache
> (`.vite/deps`) and restart the admin container**, otherwise Vite serves the
> old bundled version.

## The canonical schema

The data model has one normative source: the
[logical data model](../explanation/data-model.md) plus the SQL artifacts in
[`@saasicat/spec/sql/`](../../packages/spec/sql/)
(`reference-schema.postgres.sql` — full DDL, generated from the fragments;
`constraints.postgres.sql` — the invariants Prisma cannot express: partial
unique draft indexes, the subscription CHECK). The
[Prisma fragments](../../packages/spec/prisma-fragments/) are the
derived Prisma-DSL rendering of that model; `saasicat schema apply`
splices them into your `schema.prisma` (see the [quickstart](../quickstart.md)).
The JSON Schemas in `@saasicat/spec/schemas/` govern **wire formats**, not
tables.

`saasicat schema migrate` runs `apply`, then `prisma migrate dev --create-only`,
appends `constraints.postgres.sql` to the migration that produced, and applies
it — so the invariants Prisma cannot express arrive with the tables rather than
as a step to remember. `--create-only` is what makes that work: an applied
migration cannot take an edit, and Prisma would see its checksum change. It is
idempotent: a migration that already carries them is left alone. A block of the
file whose table your schema lacks — a run scoped with `--fragments` leaves out
tables — is left out of the migration, and the command prints a line for each
one, with its constraint and the missing table. No such line means every
constraint went in.

`schema apply` only ever adds: it brings each fragment's enums and models, and
never touches a block you already have. So a field added to an existing model
in a later release does not arrive on its own, and after a package upgrade your
schema falls behind silently. `saasicat schema check` reports that gap:

```bash
pnpm exec saasicat schema check          # exit 1 on drift — gate CI on it
pnpm exec saasicat schema check --fragments=01,03
```

It fails on fields and enum values missing from declarations you **do** carry,
and on type/optionality changes, because platform code reads those with the
spec's type. A model or enum you do not carry at all is reported as
information, not as a failure — not adopting a fragment is a decision. Fields
you added on top of a platform model are never reported: extending them is
supported.

A platform model is recognised by its table. Where a model of yours carries a
platform model's name and maps another table — `model SubscriptionInvoice`
with `@@map("invoices")` for the invoices your application sends its own
customers, or with no `@@map` at all — it is your own model, and the check says
so under **Your own model under a platform model's name**, with both tables.
Its fields are not compared, since the platform's columns are not what it is
missing. It fails the check all the same: one schema cannot hold two models of
one name, so rename yours before you adopt the platform's. If the model was
meant to be the platform's, map it to the platform's table instead.

Some models are no such decision. Wherever `tenantBilling` is on, a start
needs a place for the records they hold — a tenant's holds, the end of its
subscription, the notices sent to it — and refuses to start without one; the
shipped bundles keep those records in these models, so where a table is
missing, what reads it fails instead. The check names those models apart,
under **Needed wherever tenantBilling is on**, each with the start rule that
refuses such a start. Under a model, the check names the other options that
need it as well — `TenantAccessHold` also wherever `adminResources` is on —
and the option the rule accepts in its place where there is one, such as
`tenantBilling.notices.record` for `SubscriptionNotice`. Which models they are
is `TENANT_SERVING_MEMBERS` in `@saasicat/core`. The schema cannot say which
options your application turns on, so say it where `tenantBilling` is:

```bash
pnpm exec saasicat schema check --serves-tenants   # one of those models missing is drift too
```

`--serves-tenants` means `tenantBilling` is on, and fails on every model the
section names, since each is needed there. It does not cover an application
with only `adminResources` on: that one reads `TenantAccessHold` in the
section, and the check does not fail on it. Nor can it see a record you keep
through the option a line names — the check reads only the schema, so with the
switch it fails on that model all the same. Leave the switch out where you do.

The `notAdopted` line the check prints for the persistence bundle names only
the models you may leave out. A model the bundle can leave out only where none
of the options named for it is on, such as `SubscriptionNotice`, is offered
under the needed models with that condition, and not in that line.

Ownership stays with the app: the platform ships the canonical tables and
constraints, while FK relations to your `Tenant`/`User` models and all RLS
policies remain app-specific (the fragments carry them as commented-out
examples). Canonical `@@map` table names (`subscriptions`, `plan_versions`,
`audit_logs`, `super_admin_users`, …) must not be renamed — the shipped
adapters and CLI commands rely on them.

Whether a schema/adapter combination actually delivers the required
semantics (row locks, atomic promo claims, rollback, tenant isolation) is
verified by the executable contract in `@saasicat/persistence-testing` —
CI runs it for `@saasicat/adapter-prisma` against a real PostgreSQL.

## App-Identity YAML

Create `config/saas.yaml` (schema:
`@saasicat/spec/schemas/plan-catalog.schema.json`). The file carries **only**
the app identity (branding + version) and the app-global marketing config —
source-of-truth separation:

- **App identity** (name, branding, version) → this file.
- **Features / quotas / capabilities** → code (`@ImplementsCapability`,
  `@DefinesQuota`), published via discovery.
- **Plans / bundles** → DB tables `plan` + `catalogPlanVersion` + `bundles`.
  The single source of truth is the SuperAdmin UI alone.

```yaml
schemaVersion: 1
app:
    name: MyApp
    label: MyApp Cockpit
currency: EUR
vatRate: 19.0
tenantBilling:
    cancellationNoticeDays:
        monthly: 0
        yearly: 0
    selfServiceBlockedPlans:
        asTarget: []
        asSource: []
    orderlyRetirement:
        termsConfirmed: false
marketing:
    availableLocales: [de, en]
```

`tenantBilling:` is required, member by member — the notice period per rhythm, the
plans self-service may not reach or leave, and whether your terms allow you to retire
a version for the subscriptions already on it. Each has a money or a legal
consequence, so the file states them rather than defaulting them. Where contracts are kept, each
records the notice period of its rhythm when the subscriber concludes or changes it — a change they
schedule records it when they schedule it, and a successor the operator or the platform writes keeps
it —, and a cancellation of it is judged by that rather than by what the file names later
(`SC-CANC-048`). See
[the settings section of the upgrade guide](upgrade-to-1.0.md#the-settings-that-cost-money-live-in-configsaasyaml)
and [Retiring a Version for Running Subscriptions](#retiring-a-version-for-running-subscriptions).

`timeZone` names the installation's calendar, an IANA name such as `Europe/Berlin`, UTC where the
file names none. The days of an invoice and the days the administration and a tenant are shown are
read in it, and a subscription's billing window is opened in it: the window is billed on the day it
opens there, every period begins on that day at the time of day it opened, and its row records the
zone in `billingTimeZone` beside the billing day (`SC-SUB-051`). The window keeps that zone for its
life, so setting `timeZone` later, or changing it, moves no running window; the next window opened
for a subscription is opened in the zone named then (`SC-SUB-052`). The months of a retirement's
lead and of an add-on's minimum term are counted in it too (`SC-SUB-053`), and so are the days of
notice before a term end: the last day to cancel is the term's last day there less those days, and
it counts in full (`SC-CANC-035`). Where your application opens a window on a path of its own, it
writes the day and the zone together with `columnsOfPeriodOpened(start, end, timeZone)` from
`@saasicat/core`; the column arrives with
`sql/1.0-a-billing-window-keeps-its-time-zone.postgres.sql`
([upgrade guide](upgrade-to-1.0.md#a-billing-window-is-counted-in-the-installations-calendar)).

> `features:` and `plans:` are still allowed as optional blocks in the schema —
> only for static setups without an admin UI (tests, smoke environments).
> In production they are deliberately NOT maintained in the YAML.

### The terms a contract is concluded under

Name your terms by a version and the PDF that holds them. Every contract records the version named
when the subscriber concludes or changes it — a change they schedule records it when they schedule
it, unless they agree to newer terms before it takes effect, and a successor the operator or the
platform writes keeps the one before —, and the start archives each version once, byte for byte, so
the terms a subscriber agreed to can be handed out as they were (`SC-CFG-038`):

```yaml
terms:
    version: '2026-10' # letters, digits, `.`, `-` and `_`, at most 32 characters
    file: agb-2026-10.pdf # beside config/saas.yaml, or an absolute path
```

Adopt `prisma-fragments/25-terms.prisma` and run `sql/1.0-the-terms-are-a-version-and-a-file.postgres.sql`
once before `db push`: it adds the triggers that refuse every update, delete and truncate of an
archived version, which `db push` cannot create. The start refuses terms it cannot keep as they were
agreed — a file it cannot read or that is no PDF, terms without an archive, an archive whose
triggers are missing or disabled — and another file under a version it has archived: a changed file
is a new version. To publish new terms, put the new PDF beside the old one and name its version; the
old one stays archived for the contracts that recorded it. Settings handed in as code name the file
by an absolute path, since there is no `config/saas.yaml` for a relative one to start from.
Invoicing requires the block.

### A value may name an environment variable

One file, wired differently per environment: a value may be written as
`${NAME}`, and the platform resolves it from the environment when it reads the
file.

```yaml
app:
    name: ${APP_NAME}
    version: ${BUILD_NUMBER}
vatRate: ${VAT_RATE:-19.0}
tenantBilling:
    cancellationNoticeDays:
        monthly: ${NOTICE_DAYS_MONTHLY}
        yearly: ${NOTICE_DAYS_YEARLY}
```

What holds, in the order the platform applies it:

- **The reference is resolved before the schema looks.** A variable standing in
  for `monthly` is held to `integer, minimum: 0` like a number typed into the
  file. The resolved text is read as the type the field declares — `14` is the
  integer 14 where the field takes an integer, and `1234` stays the string
  `"1234"` where `version` takes a string.
- **A variable nobody set stops the boot**, naming the variable and the field,
  unless the file declares a default as `${NAME:-value}`. The default also
  applies when the variable is set to nothing.
- **A value that does not fit the field is refused**, never read as `0` or
  `NaN`: `NOTICE_DAYS_MONTHLY=abc` names the variable, the text and the type
  the field takes. The reading is strict — `1.5`, `1e3` and a leading space are
  not integers.
- **A variable named as a credential is refused** — `SECRET`, `TOKEN`,
  `PASSWORD`, a `PRIVATE_KEY`, an `API_KEY` — whether or not it is set. A value
  the file resolves is shown on the login page, quoted in errors and recorded
  as the applied configuration; a secret stays in the environment and is read
  where it is used, which is what options such as `setupTokenEnvVar` carry:
  the name of a variable, not its value.
- **A variable stands in for one value.** Where a field takes a list, write the
  list in the file and refer to a variable per entry.

Two things are YAML's rather than the platform's: inside a flow collection
(`{ … }` or `[ … ]`) a bare `${X}` opens a nested mapping, so quote it there —
`asTarget: ['${ENTERPRISE_PLAN}']` — and a `$` that does not open a
well-formed reference is ordinary text, so `Price $5` needs no escape. There
is no escape the other way: a literal `${NAME}` cannot be written into a value,
and a text that carried one before this existed is now a reference to a
variable of that name.

References are resolved for the installation's own file only. The catalogue
import (`POST /admin/billing/plan-catalog/import`) refuses a document that
carries one: resolving `${DATABASE_URL}` for whoever can post a YAML body would
hand them the server's environment.

## Loading the Plan Catalog at Boot

```ts
// app.module.ts
import { loadPlanCatalogFromFile } from '@saasicat/nest/billing';

const SAAS_CONFIG_PATH = process.env.MYAPP_SAAS_CONFIG_PATH ?? 'config/saas.yaml';
const SAAS_CONFIG = loadPlanCatalogFromFile({ path: SAAS_CONFIG_PATH });
```

`loadPlanCatalogFromFile` resolves the `${NAME}` references against
`process.env` (pass `env` to resolve against something else) and validates the
result against the schema from `@saasicat/spec` — errors throw early at boot,
every one of them at once.

### What the platform records about it

The file says what should be true. At every start the platform records what
_is_ true: the settings it applied — everything in the file but the plans and
the features, with the environment references resolved — a fingerprint over
them, the moment they took effect and the file they came from. A start that
finds the fingerprint unchanged leaves the record alone; one that finds it
moved replaces the record and writes down what changed, leaf by leaf.
`GET /admin/settings` shows all of it, so somebody who edited the file an hour
ago can see whether it has landed.

The record is a mirror, never a source: nothing reads a setting out of it. It
lives in `applied_settings` and `settings_changes`, which `prismaPersistence()`
and `drizzlePersistence()` both serve; a persistence adapter without the
`core.appliedSettings` port still starts, and the boot log says once that
nothing is being recorded.

### Who is told

The people who want to know that a setting moved are not necessarily the ones
who sign in, so the file names them:

```yaml
notifications:
    settingsChanged: [ops@example.com]
```

Each address is mailed what moved — every leaf with both values, the file, and
when the start noticed it — through the email port you bind:

```ts
SaaSiCatModule.forRoot({
    // …
    adapters: { email: MySmtpEmailPort }, // implements EmailPort from @saasicat/core
});
```

`EmailPort` is one method, `send({ to, subject, text })`, and the platform
composes the text. The record in the application is written either way; mail is
the addition, never the substitute. Name addresses and bind no port, and the
boot log says once that they reach nobody. Name nobody, and nothing is said:
in-app only is what an installation of one operator asked for.

The list is itself a setting. When it moves, the mail goes to the old list and
the new one, so an address taken off is told that once instead of going quiet.

A recorded change survives in the administration until somebody acknowledges
it — `POST /admin/settings/changes/{id}/acknowledge`, audited as the operator's
action, keeping its first author when repeated.

## Your Own Side of Every Contract

`issuer:` names the legal entity a contract is concluded with, on your side. A
contract copies it the day it is concluded and keeps that copy for ever, so the
record of what was agreed still names the right party years later:

```yaml
issuer:
    legalName: Example Software GmbH
    addressLine1: Werkstraße 5
    postalCode: '80331'
    city: München
    country: DE
    vatId: DE123456789
    taxNumber: 12/345/67890
```

Everything here is optional except `legalName`. The block itself is required as
soon as your application concludes contracts — `tenantBilling.contractFreeze`, a
checkout offer's `conclusion` or `SubscriptionContractModule` — and a start
without it is refused, because no contract is concluded with nobody on your side.
An application that concludes none may leave it out. Once a start has recorded an
identity, taking the block away again is refused, for the same reason changing it
is. The next section says what to do about both.

### Moving, and being renamed

The two halves of that block behave differently, and the difference is what a
contract names.

**The address and the country are details.** Change them, restart, and the new
ones are what an invoice quotes from that day on — for contracts already running
too. Nothing is declared for them.

**The legal name and the tax identifiers are the party itself.** A contract
names them, and SaaSiCat cannot tell your renamed company from its successor:
both read as a different name in the same file. So a start that finds them
different from the ones it recorded last time refuses, unless the file says the
change is a correction of that same entity:

```yaml
issuer:
    legalName: Example Software AG
    vatId: DE123456789
    correctionOf:
        legalName: Example Software GmbH
        reason: Change of legal form, registered 2026-07-01
```

`correctionOf` names, for every identity field that moves, the value the
installation recorded before it — `null` where it recorded none, which is how a
tax number assigned later is declared:

```yaml
issuer:
    legalName: Example Software GmbH
    taxNumber: 12/345/67890
    correctionOf:
        taxNumber: null
        reason: Assigned by the tax office on 2026-07-01
```

It is needed only for the start that carries the change; once that start has
recorded it, the record holds the corrected identity and a later deploy may drop
the block. Leaving it in changes nothing — and it does not cover the next change
either, because it names an identity the record no longer holds.

"Once that start has recorded it" is the whole condition, and it can fail: the
record is written best-effort, so a start that applied the correction but could
not write its record logs that and carries on. Drop the declaration after such a
start and the next one is refused, because the record still holds the identity
before it. `GET /admin/settings` shows what was recorded; drop the block once it
shows the corrected identity.

What it carries is a reason and not a date: the settings record dates the start
that applied it, and a date typed here would be a second answer to that
question. Where the legal change has a date of its own, put it in the reason, as
above.

A start that cannot square the two says so and stops, naming the contracts still
running and what each of them was concluded under:

```text
The issuer in /app/config/saas.yaml is not the legal entity this installation recorded.
  recorded: 'Example Software GmbH' (VAT id 'DE123456789', tax number none)
  in the file: 'Other Software AG' (VAT id 'DE999999999', tax number none)
`issuer.correctionOf` declares nothing, so nothing says this is the same entity.
3 contract(s) are still running:
  6c1f… (tenant t-17, from 2026-01-01, concluded under 'Example Software GmbH')
  …
Moving a contract to another legal entity is a transfer, not an edit of a setting. …
```

Removing the block once an identity is recorded is refused the same way, and it
is the one shape a declaration cannot rescue: `correctionOf` lives inside the
block, and there is no entity left in the file for it to be about. That refusal
prints the issuer as the installation recorded it, address included, to write
back — replacing the block where one is still there, because a file with two
`issuer:` keys is one YAML refuses to read.

Moving a contract to another legal entity is a transfer, and there is no edit of
a setting that does it. That refusal applies whichever way the identity moves,
so during a rolling deploy an old replica restarting on the previous file is
refused too — which is the point: two replicas concluding contracts under two
different legal entities is what this prevents.

Two things follow from where the comparison happens. It needs the
`core.appliedSettings` port, which both shipped persistence bundles provide;
without it the boot log says once that the issuer is compared with nothing, and
the identity is not guarded. And an installation that has never named an issuer
is naming it for the first time, so it declares nothing.

`<app> doctor` reports the same comparison as `platform.issuer-identity`, and
says while nothing has moved what changing the identity would cost:

```text
✓  Issuer identity against the recorded one: 'Example Software GmbH' is what the
   installation recorded. 142 contract(s) are running, and their issuer copies do
   not follow a change. Changing the legal name or a tax identifier needs
   `issuer.correctionOf` beside the values it replaces; the address and the
   contact details do not.
```

What it does not do is turn a refusal into a report. Your CLI boots the same
application, so a configuration the start refuses refuses the CLI too — with the
refusal shown further up, before any command runs. That is still ahead of the deploy, which
is the point of running it there; it arrives as a failed start rather than as a
✗ line. `IssuerIdentityInspector.inspect()` is the same answer without the hook,
for a health endpoint or a diagnostic of your own.

**Run it on the configuration the installation runs.** Every start records what
it applied, and a CLI process is a start: booting your application against the
production database with a _newer_ `config/saas.yaml` applies that file to the
record, a declared correction included. The running replicas are then on a file
that names the identity before it, and the next one to restart is refused —
before your deploy goes out. This was always how the record worked; what is new
is that the issuer identity has a refusal attached to it. So run `<app> doctor`
and one-off commands with the file the installation is running, and let the
deploy be what carries a changed one.

## Standard Persistence Bundle (Prisma)

On the canonical schema, do not write one forwarding provider per repository.
`prismaPersistence()` already supplies the standard slices:

- core admin persistence, audit, MFA, RLS bypass and transactions;
- subscriptions, plan versions, contracts and booked bundles;
- plan, bundle, discovery-review, marketing and promotion repositories;
- tenant subscription read/write adapters;
- promo-code repositories and plan-catalog import/read sinks;
- the standard Tenant/User/Audit/Subscription resource adapter.

```ts
const persistence = prismaPersistence({
    client: PrismaService,
    passwordHasher: Argon2Hasher,
    adminResources: { tenantMetrics: ['users', 'storageItems'] },
});
```

The application still owns authentication and product logic. In particular,
each quota needs one `QuotaProvider` because only the application knows how to
count users, notes, storage or API calls. That same provider is reused for
runtime enforcement and the tenant usage response.

A custom schema or database can implement `SaaSiCatPersistenceAdapter` with
the same named slices. The fine-grained ports and individual modules remain
public; the bundle does not remove the extension points.

## Wiring the Standard AppModule

```ts
import { aesGcmSecretSealer, defineSaaSiCat, SaaSiCatModule } from '@saasicat/nest/platform';

@Module({
    imports: [
        PrismaModule,
        AuthModule,

        SaaSiCatModule.forRoot(
            defineSaaSiCat({
                planCatalog: SAAS_CONFIG,
                controller: { guards: [JwtAuthGuard] },
                imports: [PrismaModule, AuthModule, UsersModule, MailModule],
                persistence,
                adapters: { secretSealer: aesGcmSecretSealer(process.env.SECRET_SEALER_KEY) },
                entitlement: {
                    resolutionConfig: { defaultTrialEntitlementPlan: 'STARTER' },
                },
                catalog: {
                    featureUiRegistry: MYAPP_FEATURE_UI_REGISTRY,
                    strictModeCheckMode: 'blocking',
                },
                tenantBilling: {
                    authGuards: [JwtAuthGuard, TenantGuard],
                    // Your application's notice port, which tells a tenant's
                    // administrators what the platform decides is due; required.
                    notices: {
                        port: {
                            useFactory: (mailer: SubscriptionNoticeMailer) => mailer,
                            inject: [SubscriptionNoticeMailer],
                        },
                    },
                    // Your application's export of a tenant's data, the
                    // identifier of this environment, the erasers of its
                    // stores and what a tenant keeps itself; all required.
                    subscriptionEnds: {
                        export: {
                            useFactory: (prisma: PrismaService) => new MyTenantDataExport(prisma),
                            inject: [PrismaService],
                        },
                        deletion: {
                            installation: process.env.SAASICAT_INSTALLATION,
                            erasers: {
                                useFactory: (files: MyFileStore, prisma: PrismaService) => [
                                    new MyTenantFilesEraser(files),
                                    new MyTenantDataEraser(prisma),
                                ],
                                inject: [MyFileStore, PrismaService],
                            },
                            keep: {
                                useFactory: (prisma: PrismaService) => new MyKeepReport(prisma),
                                inject: [PrismaService],
                            },
                        },
                    },
                    extraProviders: [SubscriptionNoticeMailer],
                },
                subscriptionBundles: true,
                setup: true,
                subscriptionContract: true,
                adminResources: true,
                promoCodes: true,
                quotaProviders: [UsersQuotaProvider, StorageGbQuotaProvider],
                tenantManifest: { guards: [JwtAuthGuard, TenantGuard] },
            }),
        ),

        MyAppDomainModule,
        MyAppAdminContributionModule,
    ],
})
export class AppModule {}
```

Keep this object in an app-owned `saasicat.config.ts` once it grows beyond a
small quickstart. `AppModule` then contains only
`SaaSiCatModule.forRoot(MY_APP_SAASICAT_CONFIG)`. The library owns module
composition; the client file contains only auth, branding and adapter choices
that are inherently application-specific.

### Who is behind a request

Every platform route that checks or records who acted — the second factor, the
audit log, the publisher of a version, a promo code's author, the promotion
preview's rate limit, a tenant's own writes — reads the user behind a request in
one place, so one request names one user everywhere (`SC-AUD-022`). By default
it reads what your authentication guard left on the request:

- the user: `request.user.sub`, then `request.user.id`;
- their e-mail: `request.user.email`;
- where the request came from: the `x-session-id` header.

`request.user.userId` is not read by default. Where your guard leaves the user
in another shape, or your identity provider's subject is not the id your users
table keys the second factor by, name them once, at the root of the options —
each resolver takes the request and returns a string, or `null`:

```ts
SaaSiCatModule.forRoot(
    defineSaaSiCat({
        // …
        // `userOf` is your own narrowing of the request to what your guard sets.
        userIdResolver: (req) => userOf(req)?.userId ?? null,
        userEmailResolver: (req) => userOf(req)?.mail ?? null,
        auditContextResolver: (req) => userOf(req)?.sessionId ?? null,
    }),
);
```

An empty string names nobody; an integer `id` or `sub` names the user as its
decimal text. A request that names no user is refused wherever
a route checks who acted — the second factor with `NOT_AUTHENTICATED`, a
tenant's write with `TENANT_CONTEXT_MISSING` — and recorded as nobody where a
route only records it: `unknown` in the audit log. Without an e-mail the audit
log says `unknown`; without a context it says `admin` for an operator and
`tenant-self-service` for a tenant.

### The SuperAdmin's second factor is sealed

The TOTP secret behind a SuperAdmin's second factor guards the accounts that can
change every tenant's plan, codes and contracts. Stored as it is, whoever holds a
dump, a backup or a replica of the database holds it too, and the second factor
adds nothing against them. So the platform seals it before `MfaPort` stores it
and opens it after it is read (`SC-SEC-016`), under a key your installation keeps
outside that database. The boot stops while no sealer is bound
(`core.secret-sealer-bound`).

- **`aesGcmSecretSealer(key)`** seals with AES-256-GCM. The key is 32 random
  bytes, base64 —
  `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`.
  Pass `process.env.…` as it is: a key that is unset, or of any other length,
  stops the boot with a message saying which.
- **`storeSecretsInPlainText()`** stores the secret as it is, for an
  installation that decides so on purpose — a development database, or a store
  that encrypts the column itself.
- **A sealer of your own** implements `SecretSealer` from `@saasicat/core`:
  `seal(plain)` and `open(sealed)`, where `open` throws for anything it did not
  seal. A key management service fits here, or the field encryption your
  application already has.

The persistence bundle does not supply one: the bundle is the database, and the
key is the one thing that must not come from there. A CLI that wires
`AdminModule.forRoot` itself binds the same sealer under the same key, since
`admin mfa-setup` seals there and the application opens. A changed or lost key leaves
every stored secret unreadable. The platform then turns the code away rather than
accepting it, logs which user it could not check, and that administrator enrols
again with `<app> admin mfa-setup --force`.

`resolutionConfig` answers which plan's entitlements apply when the
subscription's own plan is not the whole story: during a trial, during a pilot,
while an enterprise deal waits on sales — and after a cancellation has taken
effect. While one of the first three holds, a plan named for it that is another
than a contract in force records is granted in place of that plan — the add-ons
the contract records stay as agreed — and a contract written meanwhile records
the plan booked. The last grants nothing
by default, which is what ending a contract means. Name a plan to keep a floor
instead:

```ts
entitlement: {
    resolutionConfig: {
        defaultTrialEntitlementPlan: 'STARTER',
        // A read-only tier a former customer can still export from. Omit the
        // key and a subscription grants nothing once its cancellation lands.
        canceledEntitlementPlan: 'FREE',
    },
},
```

This configuration removes the usual app-owned plan resolver, catalog module,
billing module, subscription display mapper and duplicate usage snapshot.
SaaSiCat resolves active plans through the subscription repository and builds
usage from the registered quota providers.

`adminResources: true` mounts the standard tenant list/detail/actions, user,
audit and subscription endpoints. `promoCodes: true` mounts the full
SuperAdmin promo-code CRUD. Both add functionality to the standard API; they
do not remove pages from the Admin UI. Apps with a different schema replace
the single `AdminResourcesPort` while keeping the controllers and pages.

For a database-managed runtime catalog, replace `planCatalog` with the path of
the same file:

```ts
SaaSiCatModule.forRoot({
    // … the rest of your wiring …
    dbCatalog: { path: 'config/saas.yaml' },
});
```

The platform reads the settings — `app`, `currency`, `vatRate`,
`tenantBilling`, `marketing`, `notifications` — from that file itself, and the
plans and features from the read sink. A `plans:` block still in the file is
not read on this path. `PlanCatalogImporterModule` (`@saasicat/nest/billing`),
given the persistence's import sink and your guards, brings it into the
database: `POST /admin/billing/plan-catalog/import` takes the file's text and
creates what is not there yet: the features, and each plan with its first
version, published. A plan without both a monthly and a yearly price gets no
version, and the answer says so. A document with a `${NAME}` reference is
refused. There is nothing in the option to type a setting into, which is the
point: the file defines them by construction, not by everybody agreeing to
forward them.

A relative path is resolved against the directory the process was started in,
not against the file the option is written in — so a service started from its
own subdirectory needs the path it sees from there, or an absolute one. A file
that does not load is reported as `catalog.db-catalog-file-loads`, beside
whatever else the boot found wrong, and the message carries both the path as
written and the reason the read failed.

Use the low-level `CatalogModule`, `EntitlementModule`,
`TenantBillingModule`, `SubscriptionBundleModule` and adapter options only
when the standard behavior does not fit.

### Notices to a tenant's administrators

Wherever `tenantBilling` is on, the platform has things to tell a tenant's administrators that they
cannot be expected to find by signing in. Above all: once a tenant's subscription has ended, its
data is deleted on a fixed day, and by then nobody signs in any more — a message is the only way its
administrators learn that day (`SC-CANC-038`). So an application that serves tenants binds a notice
port, and does not start without one.

The platform decides when a notice is due and keeps a record of each: what it said, when it went
out, to whom and how (`SC-SUB-023`) — once the tenant is deleted, to how many rather than to whom
(`SC-PRIV-029`). Your application decides who the administrators are, what the
message says and how it travels. Adopt `prisma-fragments/17-subscription-notice.prisma`, run
`sql/1.0-a-subscriber-is-told-once.postgres.sql` once, before `db push` where you use one, and bind
a `SubscriptionNoticePort` as `tenantBilling.notices.port`, as the example above does:

```ts
import { Injectable } from '@nestjs/common';
import type {
    SubscriptionNotice,
    SubscriptionNoticeDelivery,
    SubscriptionNoticePort,
} from '@saasicat/core';

@Injectable()
export class SubscriptionNoticeMailer implements SubscriptionNoticePort {
    constructor(
        private readonly users: UsersService,
        private readonly mail: MailService,
    ) {}

    async deliver(notice: SubscriptionNotice): Promise<SubscriptionNoticeDelivery> {
        const { template, data } = messageOf(notice);
        const admins = await this.users.activeAdministratorsOf(notice.tenantId);
        for (const admin of admins) {
            await this.mail.send(admin.email, template, data);
        }
        return { recipients: admins.map((admin) => admin.email), channel: 'email' };
    }
}

/** The template a notice is written with, and what it fills in. */
function messageOf(notice: SubscriptionNotice): { template: string; data: object } {
    switch (notice.kind) {
        case 'deletion-reminder':
            // Both days, not a count of days, where to take the export first, and what to keep.
            return {
                template: 'data-deletion-reminder',
                data: {
                    readOnlyUntil: notice.readOnlyUntil,
                    deletesOn: notice.deletesOn,
                    keep: notice.keep,
                },
            };
        case 'version-offered':
        case 'bundle-version-offered':
            // Both versions side by side, the kind of offer, when a switch takes effect.
            return { template: 'version-offered', data: { offer: notice.offer } };
        case 'version-retired':
        case 'bundle-version-retired':
            return { template: 'version-retired', data: { retirement: notice } };
        case 'version-retirement-reminder':
        case 'bundle-version-retirement-reminder':
            return { template: 'version-retirement-reminder', data: { reminder: notice } };
        case 'feature-withdrawn':
        case 'feature-withdrawal-lifted':
        case 'ended-at-once':
            return { template: notice.kind, data: { notice } };
        default: {
            // A kind a later release adds fails to compile here, rather than going out as
            // another kind's message; thrown, the notice waits for the next run.
            const unhandled: never = notice;
            throw new Error(`No message for the notice ${JSON.stringify(unhandled)}`);
        }
    }
}
```

`SubscriptionNotice` is a union on `kind`, and the platform adds a kind in a release that brings
something new to tell. A `switch` that names every kind and ends in a `never` check, as above, turns
that into a compile error in your build; a catch-all branch would send the new kind as whatever that
branch sends. The kinds and where each is described:

- `deletion-reminder` — the tenant's data is deleted soon, at each lead time
  `config/saas.yaml` names ([A subscription that ended](#a-subscription-that-ended)). Always on.
- `version-offered` and `bundle-version-offered` — a newer version of the plan or of a booked add-on
  ([Telling Subscribers of a Newer Version](#telling-subscribers-of-a-newer-version),
  [Offering a Newer Add-on Version](#offering-a-newer-add-on-version)).
- `version-retired`, `version-retirement-reminder`, `bundle-version-retired` and
  `bundle-version-retirement-reminder` — a version retired for running subscriptions, and its one
  reminder
  ([Retiring a Version for Running Subscriptions](#retiring-a-version-for-running-subscriptions),
  [Retiring an Add-on Version](#retiring-an-add-on-version)).
- `feature-withdrawn`, `feature-withdrawal-lifted` and `ended-at-once` — a feature withdrawn,
  granted again, and what ended at once under it ([Withdrawing a Feature](#withdrawing-a-feature)).

The kinds after the first come with version notices, which `tenantBilling.versionNotices` turns on.
What collecting an invoice tells its subscriber — a failure, a direct debit announced again, a
payment reversed — goes to the subscriber's invoice email through `InvoiceMailPort`, not through
this port, and is recorded in the same record ([Collecting an invoice](#collecting-an-invoice)).

**The record** comes from `persistence.tenantBilling.subscriptionNotices`, which both shipped
bundles provide from the `SubscriptionNotice` model, unless `tenantBilling.notices.record` names
another. The option is required in `SaaSiCatModule`'s types, so the compiler asks for the port; a
start without it, from code the compiler did not check, is refused
(`subscription-notices.requires-port`), and so is one with nowhere to keep the record
(`subscription-notices.requires-record`). `TenantBillingModule` wired by hand takes
`notices: { port, record }` and refuses `subscriptionEnds`, `versionNotices` or invoices that are
collected without it.

- **Resolve with to whom and how.** The platform keeps it as the record. An empty list records that
  nobody could be told, and the notice is not tried again — except a retirement's notice
  (`version-retired`, `bundle-version-retired`), which counts as not sent and is tried again by
  every run until somebody is told. A `deletion-reminder` told to nobody is not tried again either:
  a read-only tenant cannot add an administrator, so a retry would reach nobody again.
- **Throw where it could not be sent.** The next run tries again.
- **Answer within a minute.** An answer that takes longer is still awaited: the notice stays held,
  so no other run sends it meanwhile, and the answer is recorded when it comes — or, where it is a
  failure, the notice is let go for the next run.
- **Two cases send a notice twice:** your process stops after the message went out and before the
  platform recorded it, or your port takes longer than a quarter of an hour to answer, after which
  another run may take the notice on.
- **Across tenants.** A run reads every tenant's subscriptions and writes the record inside
  `RlsBypassPort`, and your port is called inside it too, so it can read the administrators of any
  tenant.
- **Where the runs come from.** The reminders before a deletion are sent by the quarter-hourly run
  that records the ends of subscriptions; the version notices, and every other notice that could not
  be sent at once, by the version notices' quarter-hourly run. Both need `ScheduleModule` in your
  application and pause while the application is locked for maintenance; the sections linked above
  name what an application with a scheduler of its own calls instead.

## Payment Methods Through a Gateway

A payment method is entered in the payment gateway's own form, and SaaSiCat keeps the gateway's
reference to it for the subscriber, with the details that tell one payment method from another —
the card network, the last four digits, the expiry, a direct debit's mandate reference — and never a
card number or an IBAN. Self-registration takes its payment method this way, and the tenant's plan
page shows the one in use and opens the form for a new one.

**One gateway account belongs to one installation.** Two installations sharing an account is the
arrangement to avoid. Stripe delivers an event to every endpoint registered on the account that
subscribes to that type, with no way to route by application, and recommends an account per
application for exactly that reason (quoted in
[the adapter's README](../../packages/payment-stripe/README.md)); assume the next provider behaves
the same way until its own documentation says otherwise. So each of your installations gets its own
account at the provider, and the accounts in `config/saas.yaml` are that installation's.

A sibling's callback cannot move what matters: a confirmation names its account, its session and its
subject together, so one from the installation next door matches no open setup here — no payment
method changes hands, and no sign-up is activated. What it does instead depends on what each
installation has wired, so these are three separate cases and not a list that stacks.

**Every installation: your log and your tables fill with other people's work.** A sibling's
confirmation for a subscriber is written at error level — with one account per installation that can
only mean a callback naming a subscriber it has no business naming — so four installations on one
account turn three of every four into an error line reading "nothing recorded", in each of them, in
the same words a real defect produces. On the sign-up path the same mismatch is a warning. And an
event this installation can handle is claimed in `payment_event_log` before anything asks whose
subject it is, so a sibling's confirmations become rows of yours.

**An installation that runs sign-ups: an audit trail with strangers in it.** With
`RegistrationModule` wired, a sibling's abandoned sign-up checkout writes a `PAYMENT_FAILED` entry
belonging to no sign-up of yours.

**An installation that does not run sign-ups: it can be taken down by a neighbour's event.** A
callback is answered with an error when nothing here handles what it is about — deliberately, so a
confirmation is retried rather than lost while a module is still being wired. Beside an installation
that does run sign-ups, that fires for events that were never yours: every sibling sign-up event
answered with `500`, a confirmation and an abandoned checkout alike, since what is missing is decided
before the two are told apart, and the message advises wiring `RegistrationModule` — neither your
problem nor your fix. A gateway retries such an event for a long time and then disables an endpoint
that keeps failing; the endpoint it disables is the one carrying your own confirmations. This is the
case that makes the heading a rule rather than a preference.

Name the gateway accounts in `config/saas.yaml`. An account's name is the last segment of its
webhook route, and the account `newPaymentMethods` names is where new payment methods are taken,
with the `methods` its form offers. `returnUrlOrigins` names where the form may send a person back
to — the **browser's** origin, not your API's, because that is where the person lands. A success or
cancel URL at any other origin is refused with `PAYMENT_RETURN_URL_NOT_ALLOWED`, which is what a
front end on a different port than `APP_URL` runs into first. `reversalDays` names, for each payment
method, how many calendar days a payment by it can still be returned or charged back, counted from
the day it was recorded; there is no default, and a start where a method the form offers, or one a
subscriber still pays by, has none is refused with a sentence naming the key:

```yaml
payments:
    newPaymentMethods: main
    returnUrlOrigins: [https://app.example.com]
    reversalDays: { card: 120, sepa_debit: 397 }
    accounts:
        main:
            provider: dev
            methods: [card, sepa_debit]
```

One block more, `invoicePaymentLink`, lets a former customer pay an invoice left open through a link
the operator mails; what it asks for is under
[A link a former customer pays by](#a-link-a-former-customer-pays-by).

A website that offers the plans needs this before anybody reaches a form, so the public catalogue
carries it: `GET /public/marketing-catalog` answers `newPaymentMethods` with whether one is taken
here at all and the methods that form offers, derived from the block above rather than written a
second time on the website. The account and its provider stay inside. `SaaSiCatModule` wires the
catalogue to read it whenever `payments` is configured. A `CatalogModule` you mount yourself is
asked: `publicMarketingCatalog.newPaymentMethodsFrom` takes `PaymentGatewayRegistry`, or `null`
where nothing takes payment methods — required rather than optional, because leaving it out would
publish "none is taken", which is a claim and not silence. Pointed at a registry it cannot reach, it
refuses to start rather than publishing that claim. Where your own sign-up route wants the same
answer, `PaymentGatewayRegistry.forNewPaymentMethods()` from `@saasicat/nest/payments` is where the
catalogue reads it.

**An account's name and its provider are two different things**, and both have to line up with
something. The name — `main` above — is yours to choose, and it is the last segment of that
account's webhook route, so it is what you register at the gateway. The `provider` is the adapter's
own name, and a start refuses an account whose bound adapter calls itself something else. Keep that
in mind if you ever write a down-migration: a backfill that sets `gatewayAccount = provider` is
right for the first run, where every row came from the one account, and wrong for every run after
it — it turns `main` into `dev`.

**One name stands for one account at the gateway**, for good. Another account there — the live one
after the test one — gets a name of its own, and the old one stays listed until what was sent to it
has settled. Keys of another account under the same name start without a complaint, and that account
knows none of the payments, payment methods and pages kept under the name: what became of a payment
on its way there can no longer be found out.

Bind one gateway adapter per account, built with that account's keys from the environment. The
file refuses a variable named like a credential, which is why the keys are bound here and not
written there. `DevPaymentGateway` from `@saasicat/nest/payments` confirms every payment method on
the spot without a provider behind it, for development and tests, and **its constructor throws
under `NODE_ENV=production`** — the process does not start, rather than the payment function being
switched off:

```ts
defineSaaSiCat({
    // … the rest of your wiring …
    persistence, // supplies `payments` and `entitlement.subscriberRepository`
    tenantBilling: {
        authGuards: [JwtAuthGuard, TenantGuard],
        // Who holds the billing permission, which the whole billing area needs: the
        // invoices, the contract confirmations, the payment method and the billing
        // details. Without it, the tenant's administrator does.
        // billingPermissionGuards: { useFactory: (role) => [role], inject: [AccountingRoleGuard] },
    },
    payments: {
        // A factory around the whole map, not around one account, and
        // `gatewayForMain` is the one below.
        gateways: { useFactory: () => ({ main: gatewayForMain() }) },
        // The modules the factory and the guards here resolve from. Set this
        // where `tenantBilling.imports` is what you have: `payments` falls back
        // to the TOP-LEVEL `imports`, never to another feature's.
        imports: [AuthModule],
    },
});
```

**Who of a tenant's users may do what** (`SC-ADM-026`). Every signed-in user of a tenant reads its
plan and its usage, and sees what a change would cost: the preview of a plan change
(`POST /billing/plan/preview`), of an add-on's booking (`POST /billing/subscription-bundles/preview`)
and of an end at once (`GET /billing/feature-withdrawals/:id/end` and
`…/bookings/:subscriptionBundleId/end`). Making the change — a plan change, a booking, a
cancellation, an end at once — is the tenant's administrator's, whose `platformRole`, or `role` where
that is absent, is `TENANT_ADMIN` or `SUPER_ADMIN`; anyone else is refused `403` with
`TENANT_ADMIN_REQUIRED`. The previews answer by the same rule whether their reader may make the
change, `mayChange` on a plan change's and an add-on's and `mayEnd` on an end at once's, and the
tenant's screens stop at the preview where it is `false`. `GET /billing/usage` answers `mayChange`
too, for the changes that have no preview; the screens leave those out for whoever may not make
them. Taking the tenant's full export once its subscription has ended (`GET /billing/export`) is
the tenant's own administrator's alone, since the file holds every user's data and each download is
the tenant's acknowledgement (`SC-PRIV-020`): the operator, `SUPER_ADMIN` or acting as the tenant,
is refused it. The billing
area — the invoices, the contract confirmations, the payment method and the billing details — is
whoever's who holds the billing permission, reading and changing alike.

### A value is built at import time; a factory is built when it is resolved

`gateways` takes either, and the difference decides when a bad configuration is found.
`gateways: { main: new DevPaymentGateway() }` reads well and builds the adapter the moment the
module is loaded — before your own checks run, and whatever `provider:` says in the file. Switching
providers then means editing two places. A factory builds at resolution, so one `provider` in the
file can decide.

The factory wraps the **whole map**, not one account: `gateways` is one provider. Written the other
way round, `{ main: { useFactory: … } }` is an object whose `main` is not a gateway, and TypeScript
says so — `'useFactory' does not exist in type 'PaymentGateway'`. Where nothing type-checks the
option it is bound as a value instead, and the start is refused with the bound gateway named
`'undefined'`, which points at the account rather than at the shape. The compile error is the better
half; keep the option typed.

```ts
const gatewayForMain = () =>
    process.env.MYAPP_PAYMENT_PROVIDER === 'stripe'
        ? new StripePaymentGateway({ secretKey, webhookSecret, currency: 'EUR' })
        : new DevPaymentGateway();

// payments.gateways:
{ useFactory: () => ({ main: gatewayForMain() }) }
// and with something to inject:
{ useFactory: (config: ConfigService) => ({ main: gatewayFor(config) }), inject: [ConfigService] }
```

One consequence worth knowing before you switch: with a value, a plain `require` of your compiled
`app.module.js` is enough to find out whether the application can be built at all, because that is
when the adapter is constructed — cheap enough to run **before** your migration step, with no
database and no Nest context. With a factory the throw moves into dependency injection, and such a
check has to build the context and therefore needs the database. Both shapes are fine; the factory
is the one that keeps the provider in one place, and the preflight is the one that keeps a failed
start from landing after a migration.

`payments.imports` is its own list, and its fallback is the top-level `imports` — not another
feature's. An application that puts its modules in `tenantBilling.imports` and nothing at the top
level therefore gives `payments` an empty list, and a guard resolving from a module of yours fails
with `Symbol(saasicat/nest/TenantAuthGuards)` and an unresolvable `TenantGuard`, which does not read
as a missing import.

A gateway adapter implements `PaymentGateway` from `@saasicat/core`: it opens the form for a payment
method, and it reads a callback, verifying it with the account's secret before a single field is
trusted. The session it opens states `confirmableUntil`, the last moment a confirmation of its form
can still arrive — the form's end plus the time the gateway goes on retrying a delivery — or `null`
where the gateway states neither: a sign-up's promo code slot is held until then. When the provider
fails, opening the form or reading a callback back, throw its error as it came: the request is
answered with `PAYMENT_GATEWAY_FAILED` and 502, and the error's kind, `code`, `statusCode` and
`requestId` go to the server log — its message and stack only when it carries no `statusCode`, so a
failure of the adapter's own can be traced. A callback whose signature does not verify throws
`PaymentCallbackRejectedError` instead. `config/saas.yaml` names the provider each account is at,
and a start refuses an adapter that names another.

For a real one, `@saasicat/payment-stripe` is shipped:

```ts
import { StripePaymentGateway } from '@saasicat/payment-stripe';

payments: {
    gateways: {
        main: new StripePaymentGateway({
            secretKey: process.env.STRIPE_SECRET_KEY,
            webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
            currency: 'EUR',
        }),
    },
},
```

The account is `provider: stripe` in the file, its webhook endpoint at Stripe points at the route
below and is subscribed to `checkout.session.completed` and `checkout.session.expired`, and the
keys stay in the environment. `stripe` is a peer dependency of that package, so install it beside.

Two things there that nothing on this side can check for you. Every method the account lists in
`methods` has to be live at **that Stripe account**: the list travels to Stripe as one, so a method
the account has not been cleared for takes the whole session down with it, and the first sign is a
customer who cannot enter a payment method at all. And `STRIPE_SECRET_KEY` is read off the dashboard
by a person, because no API creates an API key — Stripe advises a restricted key over a secret one.
(The webhook secret is not in that boat: creating the endpoint through the API returns it.)
[Its README](../../packages/payment-stripe/README.md) has both, and the rest.

What `payments` mounts and asks of the application:

- **`POST ${globalPrefix}/webhooks/payment/<account>`** — where each account's callbacks arrive.
  Register that URL at the gateway. The route is public, because a gateway has no session, and it
  verifies against the exact bytes that arrived, so create the application with `rawBody: true`,
  and let a global authentication guard return early for `isSaaSiCatPublicRoute(reflector,
context)`. A callback that does not verify is refused with `PAYMENT_CALLBACK_REJECTED`, and one
  for an account the file does not name with `PAYMENT_GATEWAY_ACCOUNT_UNKNOWN`.
- **`GET ${globalPrefix}/public/payment-links/<token>`** — where a mailed payment link leads, with
  `payments.invoicePaymentLink` named. It is public as the webhook is, for a former customer has no
  sign-in, and answers every link with a redirect
  ([A link a former customer pays by](#a-link-a-former-customer-pays-by)). The address without a
  token is served as well, and answers as a link that does not pay.
- **One transaction per callback.** The event is claimed in `PaymentEventLog`, unique per account,
  and what it changes is written on the same transaction. A failure rolls both back, and the
  gateway's retry is handled; a delivery that arrives again after a commit is a duplicate and
  changes nothing. A gateway that reports one session through more than one event is a duplicate
  too: a session is confirmed once, which the log holds whether the two arrive after one another or
  together. A confirmation that changed nothing — a setup nobody opened, a sign-up that is not
  waiting — gives the session back on that same transaction, so the event that does belong to it is
  still handled.
- **`GET /billing/payment-method`** and **`POST /billing/payment-method/setup`** — the tenant's
  payment method, with `tenantBilling` enabled. Both sit behind `tenantBilling.authGuards` and the
  billing permission, reading included; a user without the permission is refused with
  `BILLING_PERMISSION_REQUIRED`. The read answers `paymentMethod` and `directDebitCollectedOn`, the
  day a direct debit entered now is collected on at the earliest, which `TenantPaymentMethodCard`
  says before the button: a new card is charged at once for what is due, a new direct debit not
  before that day (`SC-PRIC-103`). The setup takes `successUrl` and `cancelUrl` and answers the form's
  `redirectUrl`; nothing changes until the gateway confirms, and the confirmed payment method
  replaces the one in use, which stays as history. Opening the form records the setup, and a
  confirmation is recorded only for the account, session and subscriber of an open setup — a
  callback that names another subscriber changes nobody's payment method. Such a callback is logged
  at error level and leaves its setup open, which is where it is found afterwards: the tenant keeps
  the payment method it had, so a gateway adapter that reports a session under a name of its own
  shows up as changes that never arrive.
- **`GET /billing/details`** and **`PATCH /billing/details`** — whom the tenant's subscription is
  billed to, behind the same guards and permission. With `tenantBilling` they are served whether or
  not `payments` is wired: an installation that invoices for a bank transfer bills its tenants to an
  address too. The tenant changes the address and the invoice email, or the ones of them your
  application leaves to it ([below](#which-billing-details-a-tenant-changes)); the street, postal
  code, city, country and invoice email can be replaced but not cleared (`SUBSCRIBER_DETAIL_INVALID`
  names the field), and a legal name or tax identifier in the body is refused with
  `SUBSCRIBER_IDENTITY_NOT_A_CONTACT` — the operator corrects those. The request DTO declares those
  three fields so that a `ValidationPipe` with `whitelist` passes them through to the refusal instead
  of stripping them into a silent success. Both answer `business` as the operator keeps it and, where
  a tax adapter decides, `readiness`: what holds the next contract back
  ([the tax adapter](#the-tax-adapter)). `TenantBillingSection` in `@saasicat/ui-vue-tenant` is the
  page for both routes and the payment method.
- **Row-level security and the callback.** A callback arrives with no session and no tenant. If your
  `subscriber_payment_methods` and `subscriber_payment_method_setups` carry a policy, the callback
  sees no row, `completeSetup` matches nothing, and the gateway is answered with an error for a
  callback that was correct. Put the bypass on the controller class,
  `PaymentWebhookController`, rather than on a path — the route moves with the account name, the
  class does not. What stops a stranger's callback is not the tenant scope but the open setup,
  which names the account, the session and the subscriber together.
- **At start**, the application refuses to boot when the bound gateways and the accounts in the file
  disagree, when a payment method in use belongs to an account the file no longer names, when a
  sign-up is still waiting for its payment method at such an account, and — where invoices are
  collected — when a collection not settled was sent to it, each named in the message. An account
  stays listed until nothing in use belongs to it and its collections have settled. Those checks
  read platform-wide, before anything is served: the platform wraps them in `RlsBypassPort`, and an
  implementation of that port which needs a request context, or answers with the caller's tenant
  scope, turns the check that exists to refuse into one that passes.

### Which billing details a tenant changes

A tenant changes all six contact details in its billing area unless your application says
otherwise. Where it keeps the address on a page of its own, name the details the tenant changes in
the billing area, so the address has one place:

```ts
SaaSiCatModule.forRoot({
    // …
    tenantBilling: {
        // …
        billingDetails: { tenantEditable: ['invoiceEmail'] },
    },
});
```

`GET` and `PATCH /billing/details` then answer `tenantEditable`, the details named, in the order of
`SUBSCRIBER_CONTACT_FIELDS` from `@saasicat/core`. A change that names any other detail is refused
with `422 SUBSCRIBER_DETAIL_CHANGED_ELSEWHERE`, `params.field` naming it, and nothing of that change
is written — by the name, so an unchanged value, `null` and a value out of its form are refused
too. The details it takes are then judged: a line of the address at most the bound
`SUBSCRIBER_ADDRESS_MAX_LENGTHS` names for it, counted once trimmed in UTF-16 code units as an
input's `maxlength` counts them (an emoji counts as two), the country as its code, the invoice email
as an address, each refused otherwise with `422 SUBSCRIBER_DETAIL_INVALID` naming it (`SC-SUB-049`).
The platform judges them itself: this route's DTO judges nothing, and neither it nor the DTOs of
sign-up and of the operator's correction of an invoice measure a detail or judge its form. So a detail
is answered the same behind your `ValidationPipe` and without one; a field that is no detail at all
is still refused by a pipe that forbids unknown ones. `[]` leaves every detail to your
application. A name that is not a contact detail, or the legal name or a tax identifier, stops the
start. Your own page writes through
`SubscriberService.changeContactOfTenant(tenantId, change, changedBy)`, which the option does not
limit (`SC-SUB-047`); the bounds of the address hold there as on every way in.

`TenantBillingSection` from `@saasicat/ui-vue-tenant` shows the other details as text, followed by a
sentence saying where they are changed: `billingDetailsChangedElsewhere` in its `i18n`, or the
`changed-elsewhere` slot in its place, for a link to your page:

```vue
<TenantBillingSection :http="http" :format-currency="formatCurrency" :format-date="formatDate">
    <template #changed-elsewhere>
        <RouterLink to="/settings/company">Change the address under Company.</RouterLink>
    </template>
</TenantBillingSection>
```

What holds the next contract back is still named above the details, those your page keeps included:
the tenant reads what is missing there, and your sentence says where to add it.

## The Tax Adapter

Where `config/saas.yaml` names a tax adapter, the application binds its factory the way it binds a
payment gateway, and every rate comes from the adapter
([ADR 0013](../explanation/adr/0013-tax-law-is-an-adapter.md)):

```ts
import { germanTaxAdapterFactory } from '@saasicat/tax-de';

SaaSiCatModule.forRoot({
    // …
    tax: { adapter: germanTaxAdapterFactory() },
});
```

```yaml
timeZone: Europe/Berlin
tax:
    adapter: '@saasicat/tax-de'
    options:
        smallBusiness: false
```

What the operator declares — `smallBusiness` — lives in the file; what only code can give — the
`fetch` that reaches VIES, its timeout — goes to the factory. The start refuses a name the file and
the factory do not share, `vatRate` beside `tax`, and an unknown time zone. The adapter decides the
rate a contract is concluded at from its subscriber's origin, and the rate the pricing page and the
configurator show for a subscriber in the issuer's country; `TAX_TREATMENTS_TOKEN` from
`@saasicat/nest/billing` answers the same for code of your own. What the German adapter decides is
in its [README](../../packages/tax-de/README.md); the steps for an existing installation are in the
[upgrade guide](upgrade-to-1.0.md#a-tax-adapter-decides-the-rate-of-every-contract).

A sign-up asks the adapter in step 4 ([self-registration](self-registration.md)). Where your
application creates a subscriber itself — an onboarding of its own, an operator's screen — ask first,
before the transaction that creates it:

```ts
import { installationZoneOf } from '@saasicat/core';
import { contractTaxPeriod } from '@saasicat/nest/billing';

// The first period of the contract the subscriber will have, counted in the
// installation's zone (`settings` is what PLAN_CATALOG_SETTINGS_TOKEN provides).
const period = contractTaxPeriod(
    { effectiveFrom: new Date(), billingCycle: 'MONTHLY' },
    installationZoneOf(settings),
);
const assessed = await subscribers.assessNewSubscriber(details, period);
await subscribers.createForTenant(tenantId, assessed, tx);
```

It answers the details with the check of the VAT number attached where the treatment depends on
one, which `createForTenant` records with the subscriber on the transaction you pass; assessed
details are refused without one, whether or not a check was needed. Under an adapter it refuses
details without the street, postal code, city or country first, with
`422 SUBSCRIBER_IDENTITY_INCOMPLETE` naming the empty fields, since no contract could name such a
subscriber. It refuses a case the adapter cannot treat with `422 TAX_TREATMENT_NOT_SUPPORTED`, and
a number it could not check just now with `503 TAX_VAT_ID_CHECK_NOT_COMPLETED`. It reaches an
outside service, so never call it inside a transaction.

Every way a subscriber's details arrive — sign-up, `createForTenant`, an offer's `newSubscriber`,
`correctIdentity`, the operator's correction of an invoice — holds them to the same bounds and
forms, judged by the platform whether or not your application installs a `ValidationPipe`: the
legal name at most `SUBSCRIBER_LEGAL_NAME_MAX_LENGTH` characters, the VAT number and the tax number
at most `SUBSCRIBER_TAX_IDENTIFIER_MAX_LENGTH` each, counted once trimmed in UTF-16 code units — a
VAT number as it was written, before its spaces, dots and hyphens are dropped —, the country
upper-cased to its two letters, and each line of the address its bound (`SC-SUB-049`,
`SC-SUB-050`). A value out of its bound or form is refused with `422 SUBSCRIBER_DETAIL_INVALID`,
`params.field` naming it. A form of yours that takes them binds `maxlength` to
`subscriberIdentityMaxLengthOf(field)` and `subscriberContactMaxLengthOf(field)` from
`@saasicat/core`; a DTO of yours leaves the length out, or holds it to the same number, since a
longer value it lets through meets the platform's refusal after your own record was written.

With an adapter, a contract names its subscriber only with the whole address an invoice names —
street and number, postal code, city and country. Every way a contract comes about refuses a
subscriber without it, naming the empty fields: `422 SUBSCRIBER_IDENTITY_INCOMPLETE`, `params.missing`
— a plan change and an onboarding as `400 PLAN_CHANGE_BLOCKED` with that refusal among its
`blockers` ([below](#what-a-tenant-is-told-before-it-confirms-an-amount)). A sign-up always has it;
a subscriber your application created another way — a backfill, a migration of existing tenants —
gets it through `SubscriberService.changeContactOfTenant`.
`SubscriberService.readinessFor({ tenantId })` answers what holds a subscriber's next contract back,
computed from the record and the adapter as they are then — the empty fields, and the adapter's
sentence where it supports no treatment — and `null` without an adapter.

With `adminResources` on and a subscriber repository composed, the operator sees the same beside the
tenant: `GET admin/tenants/:slug/subscriber` answers the subscriber's address and tax details with
its standing, and `GET admin/subscribers/attention?tenantId=…` — up to 200 tenants, the parameter
repeated — which of them are held back and why. Both run behind the guards of the other tenant
routes of the administration and inside `RlsBypassPort`, and the manifest announces them as
`subscribers.read`; it adds `subscribers.attention` only where an adapter decides, and the tenant
list and the subscription list of `@saasicat/ui-vue` ask only then. Your own `SubscriberRepository`
implements `listForTenants`, which reads them in one go, and your own `AdminResourcesPort` gives each
row of `listSubscriptions` its `tenant.id`.

The same routes serve the operator's way to a subscriber that does not go through its tenant, so a
subscriber whose tenant is gone stays reachable (`SC-ADM-036`): `GET admin/subscribers?q=…` lists
them a page at a time, the latest customer number first — every one, those a customer number, legal
name or VAT number matches, or with `withoutLiveTenant=true` those whose every tenant link is closed
—, and `GET admin/subscribers/:id` answers the head of a subscriber's record: its master data, its
standing, and every tenant it was linked to, each named as your application answers for it now and
`known: false` where it no longer has the tenant. A link ends only when it is closed, and **the
platform's deletion of a tenant closes its subscriber's link** (`subscriber_tenants.unlinkedAt`,
`SC-PRIV-027`) in the transaction that closes the deletion; the record does not read a tenant your
application no longer has as one the subscriber left. Your own `SubscriberRepository` implements
`search`, `listTenantLinks` and `unlinkTenant`, reading the search terms
`subscriberSearchTermsOf` makes of what the operator typed; your own `AdminResourcesPort` implements
`findTenantsByIds`, which names a page's tenants in one question — the shipped
`PrismaAdminResourcesAdapter` does. A persistence harness of your own either closes a link with the
`closeTenantLink` seed or names `closedTenantLinkSeed` among its gaps.

In the record the operator corrects the subscriber, announced as `subscribers.correct`:
`POST admin/subscribers/:id/identity` corrects the legal name, the VAT number and the tax
number of the same legal entity, and `…/business-status` whether it acts as a business — each with a
written reason and behind the second factor, recorded with what it replaced and who made it.
`…/vat-id-check` checks the number held again without it, and `GET …/history` lists the
corrections, the changes of country and business status, and the checks, the latest first. A VAT
number a correction gives is checked with the adapter's service right after it is written, and the
check is kept whether the service found it valid, invalid or did not answer. Your own code does the
same in three steps — `SubscriberService.correctIdentity`, which writes only, then whatever records
the correction, then `checkCorrectedVatId(correction)` outside any transaction — and checks the
number held with `checkVatIdOf`. `SubscriberRecordPage` offers all of it; `TenantDetailPage` names
the tenant's subscriber and leads into its record.

### What a tenant is told before it confirms an amount

Every amount a tenant confirms is net, and what comes on top depends on its subscriber: 19 % for a
consumer in Germany, nothing but a sentence for a business elsewhere in the Union under the reverse
charge, nothing at all under the small business scheme. So each answer the tenant reads before it
confirms states the tax of its own subscriber (`SC-PRIC-110`), as a `tax` field (`QuotedTax` from
`@saasicat/core`):

- `{ basis: 'decided', kind, rate }` — the treatment the adapter decides over the period the invoice
  for the amount will cover, with its rate in per cent, `0` for every kind that charges none;
- `{ basis: 'file', rate }` — no adapter is bound, and the rate is `vatRate` from the file;
- `{ basis: 'undecided', missing, refusal }` — the adapter decides nothing yet: the empty fields of
  the address, or the adapter's sentence; both empty for a tenant with no subscriber.

| the tenant confirms                    | where it reads `tax`                                                  | `dueGross` | `blockers`     |
| -------------------------------------- | --------------------------------------------------------------------- | ---------- | -------------- |
| a plan change                          | `POST billing/plan/preview`                                           | yes        | beside its own |
| a booking                              | `POST billing/subscription-bundles/preview`                           | yes        | beside its own |
| a newer version of the plan            | `GET billing/version-offer`                                           | yes        | yes            |
| the early switch off a retired version | `GET billing/usage`, in `retirementSwitch`                            | `null`     | yes            |
| an add-on's offer, its early switch    | `GET billing/subscription-bundles`, in `offer` and `retirementSwitch` | `null`     | yes            |
| undoing an add-on's cancellation       | `GET billing/subscription-bundles`, in `reactivation`                 | `null`     | yes            |
| coming back                            | `POST billing/subscription/return/preview`                            | yes        | beside its own |

`dueGross` is the gross of `dueNet` where confirming charges it at once as one invoice of its own —
nothing it is reduced by on another invoice, a treatment the adapter decided, a rate above 0 — and
then the invoice totals the same to the cent; everywhere else it is `null`, since a credit beside it
is an invoice of its own and a later charge is taxed on its own day (`SC-PRIC-122`). Where
confirming writes a contract and the adapter decides, `blockers` names what that contract would be
refused with — `SUBSCRIBER_IDENTITY_INCOMPLETE` with `params.missing`, an array, or
`TAX_TREATMENT_NOT_SUPPORTED` with `adapter` and `reason` — before the tenant confirms
(`SC-PRIC-112`). A plan change and an onboarding are then refused as `400 PLAN_CHANGE_BLOCKED`
naming that blocker; the other routes meet the same code themselves, `422`, when they write their
contract. The return preview answers it beside its other blockers, with `price: null`.

An adapter that fails, rather than refuses, fails the previews, `GET billing/version-offer` and the
return preview with it — they never say "net" instead. `GET billing/usage` and
`GET billing/subscription-bundles` stay readable: the part whose tax could not be decided goes
without `tax`, `dueGross` and `blockers`, and the failure is logged. Without contracts
(`tenantBilling.contractFreeze` off) there is no subscriber to ask, and no answer carries the fields.

`TenantPlanSection`, `PlanChangeWizard` and the return dialog of `@saasicat/ui-vue-tenant` say it
once beneath the amounts, one sentence per treatment from their catalogue (`taxNoteByKind`,
`taxNoteNet`, `taxNoteDetailsMissing`, `taxNoteDueGross`), keep the confirmation shut while a blocker
stands, and word the two refusals as the billing details card does. **A checkout page of your own**
reads `tax.basis` and `tax.kind`, not the rate alone: a "plus {rate} % VAT" built from `rate` says
"plus 0 % VAT" for a reverse charge or a small business, where the invoice says something else.

### Joining a returning customer's subscriber

Self-registration creates a subscriber of its own, and nothing matches a sign-up to an earlier
customer by itself. When a customer whose tenant you deleted signs up again, the operator joins the
new subscriber — the one with the live tenant — into the one it had (`SC-ADM-027`): everything the
new one holds moves to the earlier one in one transaction, its record stays as an empty one that
names where everything went, and a join is not undone (`SC-ADM-049`, `SC-ADM-050`). It is off
until `SaaSiCatModule.forRoot({ subscriberJoins: true })` turns it on, and that needs two things
from your schema:

- **`SubscriberJoin`** from `prisma-fragments/27-subscriber-join.prisma`, with the two relation fields
  it adds to `Subscriber` (`joinedInto`, `joinedFrom`). A schema that leaves it out passes
  `notAdopted: ['SubscriberJoin']` and offers no join.
- **`sql/1.0-a-subscriber-is-joined.postgres.sql`, after `db push`.** It adds a trigger to every
  table that names a subscriber: a charge run, an invoice run or a payment that read a subscriber
  before a join and writes while it runs waits for it, is refused, and writes at the earlier
  subscriber on its next attempt. A trigger on `subscribers` refuses a change of the subscriber
  joined in the same way: a tenant's change of its own details that waited for the join is written
  at the earlier subscriber, and an operator's is answered with `SUBSCRIBER_JOINED`. Where such a
  write holds a row the join moves, the database aborts one of the two; a join it aborts is tried
  once more, and reads everything anew.

With joins on, the start is refused where the bundle has no `subscriberJoinRepository`, where the
schema lacks a table a join moves — a model the client was generated without, or a table the
database does not have; name it in `notAdopted` — and where a table lacks its trigger.

The operator joins in the subscriber's record, announced as `subscribers.join`:
`POST admin/subscribers/:id/join/preview` with `intoSubscriberId` shows both side by side, what
moves and what the earlier record takes, and `POST admin/subscribers/:id/join` with
`kind: 'same-entity'`, a `reason` and the preview's `previewDigest` joins them, behind the second
factor — refused with `SUBSCRIBER_JOIN_PREVIEW_CHANGED` and the new `preview` where anything changed
since. The preview names each invoice of the earlier subscriber with something written off in
`writtenOff` — its number, the amount, the day, what is owed beside it, and the reason an earlier
join kept it so — and each one the subscriber joined brings kept written off in `writtenOffMoving`,
which moves as it is. The join takes every one in `writtenOff` back, owed again, unless
`keepWrittenOff` names it with a reason of one line (`SC-ADM-065`, `SC-PRIC-125`). One taken back is
collected with the payment method the customer brought, by card in the next run and by direct debit
after its announcement, even one entered before what last opened the invoice was decided, and holds
the tenant back until it is paid. Of one kept, what stands written off is not asked of the tenant,
whose list shows an invoice written off for all it owes as one with nothing to pay; what is owed
beside it, `stillOwed` in the preview, is owed, collected and holds the tenant back either way. The
audit log records `SUBSCRIBER_JOINED`, with each invoice kept and its reason, and
`SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK` for each one taken back. Each other refusal has its code
in the [error codes](../reference/error-codes.md): no reason, another legal entity declared, the
same subscriber, either joined already, either with a tenant whose deletion has begun and not
closed, a subscriber without a live tenant to join, an earlier one that still has one, an invoice
kept written off without such a reason, named twice or of which nothing stands written off. The
deletion of a tenant closes its subscriber's link, as above — an earlier subscriber whose link is
still open cannot be joined into. From the command line,
`<app> subscribers join --from <customer number> --into <customer number> --reason "…"` does the
same, `--keep-written-off <number>="<reason>"` keeping an invoice written off, repeated for several
([Extend your CLI](extend-your-cli.md)); it runs where your persistence keeps joins, also without
`adminResources`.

The join moves the rows of the canonical tables, inside `RlsBypassPort`; a row-level policy that
hides a row from the platform there makes the join refuse rather than move fewer. A table of your
own that names a subscriber is not one of them, and is not moved. A persistence harness of your own
passes `subscriberJoinRepository` and applies the migration, or the join scenarios report
`subscriberJoins` missing.

## The Subscriber's Account

The journal of what each subscriber owes: one charge per contract line and period — the plan, each
add-on booking, a discount — derived from the contract in force, the billing windows and the
bookings, and written once. A charge is net, with its currency and its period, and names the
contract line it came from; its tax is decided when it is invoiced. Nothing here updates or deletes
a charge.

It needs frozen contracts, because a charge points at a contract line: configure it beside
`contractFreeze`, adopt `prisma-fragments/15-subscriber-ledger.prisma` and run
`sql/1.0-a-subscriber-account-records-its-charges.postgres.sql` once.

```ts
tenantBilling: {
    authGuards: [JwtAuthGuard, TenantGuard],
    contractFreeze: {
        sourcePort: MyContractFreezeSource,
        subscriptionContractRepository: persistence.entitlement!.subscriptionContractRepository!,
        subscriberRepository: persistence.entitlement!.subscriberRepository!,
    },
    chargeJournal: {
        ledgerRepository: persistence.entitlement!.subscriberLedgerRepository!,
    },
},
```

`contractFreeze` needs a plan repository that reads plan versions, because the contract of a plan
change is composed before the change is written, from the version it is about to bind.
`SaaSiCatModule` takes it from `persistence.catalog.planRepository`, which both shipped adapters
bring, with or without the `catalog` option; name another as `tenantBilling.planRepository`. Where
none is in scope, or the one found lacks `findVersionById` or `findActivePlanVersion`, the start is
refused and says which.

The platform brings an account up to date where it writes a change itself: after onboarding, a plan
change — made at once, or on its date by `materializeDuePlanChanges` (`SC-PRIC-155`) —, a switch or
a move to another version, an add-on booking, a return and the
[conversion of a trial](#a-trial-becomes-a-paid-subscription). Your application calls it where it
writes one, and from the job that renews billing periods:

```ts
import { SubscriberChargeService } from '@saasicat/nest/billing';

@Injectable()
export class RenewalJob {
    constructor(private readonly charges: SubscriberChargeService) {}

    async renew(tenantId: string): Promise<void> {
        // What the ending window owes, before it moves — a throw stops the renewal here.
        await this.charges.recordDueCharges(tenantId);
        // … roll the subscription's and the bookings' windows forward, then:
        await this.charges.recordDueCharges(tenantId);
    }
}
```

Renew a subscription whose scheduled plan change is due and not made yet like any other, its add-ons
included. `recordDueCharges` charges nothing from the date of such a change on until the change is
made, and everything before that date, also a period you have not renewed yet. So it does not matter
which of your two jobs comes first: see
[A scheduled plan change comes due](#a-scheduled-plan-change-comes-due).

A tenant can act while your renewal is behind. What opens a billing window of its own then — a plan
change into another rhythm, an activation, a return — charges the periods you skipped before it
does, so your job finds nothing left of them and charges none twice. An upgrade in the same rhythm,
a newer version of the plan or the early switch to a retired version's replacement does so for an
add-on it ends, and leaves the rest to your job. Where a retirement's move was due and never came,
each of them, the early switch aside, also charges what waited for it (`SC-PRIC-156`). Each moves
the bookings it charges on to the last period charged, through `openNextPeriod` of the
`SubscriptionBundleRepository`; read each tenant's rows as you renew them, or a row read earlier
writes over that. What stays uncharged is named in `SC-PRIC-153`: a period cut short by an end made
at once under a feature withdrawal, for example.

The windows to write are what `computeNextPeriod` answers for the subscription and
`computeNextBundlePeriod` for each booking, both from `@saasicat/nest/billing`: the one period that
holds the moment your job runs, also where the job did not run for months. A subscription's is one
cycle long. A booking's ends on the plan's next day, so it is one cycle too, except once after a
change moved that day: then it is short, for its share of the price (`SC-BUN-104`). The account
charges the periods it skipped from where it left off, each at its own price. A window you work out
yourself must be one such period too: the account charges a window once, however long it is.

Ask for every row whose `currentPeriodEnd` is over, the ended subscriptions and bookings included.
Where an end took effect while your job did not run, the two functions answer once with the last
period before it, which lets the account charge the months up to the end, and with `null` from then
on. Pass the subscription's `canceledAt`, `canceledEffectiveAt`, `pendingEffectiveAt` and
`pendingBillingCycle` to the first, and `canceledAt`, `pendingEffectiveAt`, `pendingBillingCycle`
and `endsAt` in the plan's context to the second, beside the plan's window, `currentPeriodStart` and
`currentPeriodEnd`, which every call needs. A row stays where it is, and the months are not charged,
where one of the dates is missing and where the end was made at once, on the moment it was declared.
A cancellation declared after the row's window was over, before your job came, is no such end: it
takes effect at the end of the period that runs by then, and that period is charged (`SC-CANC-044`).
Declared later on the day a period ended, where no notice is owed, it takes effect at that end, or
at once where an add-on was booked since; no further period is opened (`SC-CANC-045`). Where a plan
change charged the next period and was then refused, it takes effect at the end of that one. A row stays
as well where a plan change was due before the end and is not made yet: the run that makes it writes
the last period and charges the months itself (`SC-PRIC-153`). A change into the year that the end
settles (`SC-CANC-043`) is never made, so the row moves on past it; `pendingBillingCycle` is what
tells the two apart, and without it the row stays there too.

**Hand both functions the moment your job runs as `now`, not the start of the day.** An end that took
effect between the two has not come yet at the start of the day. The subscription is then given a
whole new period and minimum term, past its end.

Roll the window in the subscription's own row, in a statement or a short transaction of its own. A
tenant that cancels in the same second then cancels what it is charged for: its cancellation is
written under the lock on that row, and decided again where the window moved — the page that showed
the old end is asked again with the new one, `409 CANCELLATION_TERMS_CHANGED`, and a cancellation
that showed none lands at the end of the period just opened (`SC-CANC-040`). Where the cancellation
comes first, your update waits for it, and the second call charges nothing from the day it lands.

`recordDueCharges` is safe to call as often as you like, from as many places at once as you like: a
charge is written once for its contract line, period and origin. It writes in a transaction of its
own, in which it takes turns with the [cancellation of an invoice](#cancelling-an-invoice) over the
subscriber's row (`SC-PRIC-136`), and a contract that is missing in one that holds the
subscription's row (`SC-PRIC-157`), so call it outside a transaction of yours that has written or
locked either: the two would wait for each other for good. A period your job skipped is
charged on the next call, one cycle at a time from where the account left off, at the price of the
contract in force when it started. Nothing is charged during a trial, without a contract, before a
period starts, or from the date a cancellation takes effect.

**It throws while the contract of an activation cannot be written** (`SC-CHG-057`). Where the store
failed as a tenant activated its plan, that contract is written first, from the day of the
activation, also where the subscription has ended since; passed over, the days since would be charged
by nobody, or at the plan the tenant left. It throws as well for a tenant whose activation is about
to redeem its code at that moment, where your store cannot redeem one on the write of the plan: the
next run finds both. Let the error end the tenant's turn in your job, before its window is moved, and
go on with the next tenant: the next run tries again.

A promo code's or a promotion's discount is charged for the periods it was agreed for, at the amount
resolved then, counted from the account's first plan period that ends after it was agreed: where an
offer was concluded, or where a code redeemed at onboarding was recorded in the first contract after
it. Each discount counts from the earliest contract that records it, so one your application copies
into contracts it writes itself does not start again. A window an earlier contract prices — one
written during a trial before the code was redeemed — is that contract's, and the discount starts
with the next period. A code redeemed at onboarding during a trial is recorded by the contract the
conversion of that trial writes.

Each discount comes off what it is on (`SC-PRIC-138`). What a promo code and a promotion on the plan
take is an entry against the plan's period. A promotion on an add-on is an entry against that
booking's period, in the share of its price the add-on is charged there, so an add-on given for free
costs nothing, ends without a credit and leaves the plan its full price. The `sourceRef` of such an
entry is the `sourceKey` of the contract's discount line, followed by `@` and the id of the booking.
A promotion that one contract names beside a promo code and a later one without it is one discount
and comes off once a period. Where a later contract names a running code again beside something new,
what is new is an entry of its own, and its `sourceRef` is the key of the first new discount in place
of the `sourceKey`, which the code's entry has. `contractLineItemId` always names the line.

A contract names its discounts the same way (`SC-PRIC-140`): one line for the plan, with the
promotion and the code on it, and one for each add-on with a promotion, titled with the add-on's
name and keyed `<promotion id>:<bundleKey>`. Code of yours that reads what a customer saves adds up
every line of `kind: 'discount'`; there is no single one. `priceNet` is what the line takes off a
period of its own rhythm. Where one period of the contract takes off another amount — 20 a month for
two months off a year's plan —, the line says it in `metadata.takenOffInContractPeriod`: `atOnceNet`
off what the contract charges in its own rhythm, `monthlyNet` off each month charged beside a year.
The totals are summed from that (`SC-PRIC-141`), so a page that lists the lines beside the totals
shows it too.

Every contract the platform writes later under the same agreement names the discounts the account
still takes off: after an add-on booked or ended, a change of plan, version or rhythm, a move to a
replacement, a withdrawal, a refresh and the conversion of a trial. With the plan at 49, 20 off for
three months and an add-on at 15 booked in the second month, the new contract says 44, and the
account asks 44. One written in the third month names the discount no longer and says 64. A return
after an end names none of them, and the contract an offer is concluded with states what the
customer accepted. Each line keeps what was agreed, the full duration included, so code of yours that
reckons until when a discount runs counts from the earliest contract of the agreement that names
the promotion or the code, not from the contract it reads.

A line is called what it takes off in its period (`SC-PRIC-140`). Beside a promotion for three
months, a code for one is named on the first invoice and not on the second, and so it is in the
account and in the contracts written after it. A title you wrote over the line stays as you wrote it.

A discount line you write into a contract of your own counts in its totals as often as its rhythm
falls due: one by the month counts twelve times in a contract by the year. The account takes it off
once, in the first period, since a line without a promotion or a code states no duration. Write such
a line in the rhythm of the contract, at what it takes off one period.

A line you take over from a contract the platform wrote counts the same way in your totals:
`takenOffInContractPeriod` is about the period of that contract, so whatever you write through
`SubscriptionContractService` goes without it. The account, though, takes such a line off for as
long as the promotion or the code on it runs. Write it at what it still takes off one period of your
contract, and leave it out once it is over. Take your totals with `contractTotalsOf` from the lines
`recordContractLinesMoney` returns, which drops the record too.

An account with no charge yet begins with the window its subscription is in. Where the paid periods
began is recorded nowhere a charge could be derived from — a contract may be concluded during a
trial — so nothing before that window is guessed. That is why the job above charges before it moves
a window: a window that moved on before anything charged it is not charged afterwards. An add-on is
charged from its booking, but not from before the account begins; your freeze source names each
booking's bundle version as `sourceVersionId` on its line, which is how the journal finds it. Where
writing the contract failed after a booking, the next call writes it again, so that the booking has
a contract line to be charged under.

The call also brings the contract in line where the add-ons moved without it (`SC-BUN-108`): a run
moved a booking onto another version while the tenant was in its trial, or the contract of a
cancellation could not be written. A contract that has not begun is written again from its own
start, one that has begun from now, line for line — the prices and terms agreed stay, the discounts
as far as they still run, and so does the day they were agreed on. That holds for an add-on your
freeze source left out of a contract too: booked before the contract began and running, it is taken
in at the catalogue's price and charged from the period it is in. A contract with an add-on line
that names no `sourceVersionId` is left as it is, since the line may be that very booking.

Your freeze source prices each booking with `resolveBundlePriceNet(version, planKey, cycle)` from
`@saasicat/nest/billing`: the add-on's price for the plan where it carries one, its own otherwise.
It is the rule the public catalogue quotes each plan's price by (`planPrices`, `SC-MKT-030`), and
the booking preview and a checkout offer price by, so the contract takes what the prospect was
shown. Where it answers `null`, the add-on has no price beside that plan in that rhythm: refuse the
freeze with an error rather than write a line at 0, which would record a price nobody agreed to. The
contract of a plan change, of the early switch to a retired version's replacement, or of a
retirement's move on its date, does not ask your source for the add-ons: it is composed before the
change is written, so the platform reads the bookings that run on itself and prices them by this
rule beside the new plan. Nor does the contract of an add-on version a tenant switches to at once,
beside the plan they are on, nor the one a trial converts into, nor the one without an add-on that
ended at once, nor one the platform writes later: the contract the charge journal finds missing
(`SC-PRIC-157`), and the one an activation still owes (`SC-CHG-057`). A price your source works out
by a rule of its own is not in those contracts; put it into the add-on version's `pricingOverrides`,
and have your source name the same one.

A plan change and the contract it ends in are one (`SC-CHG-048`). The platform composes the contract
before it writes a change — at once through `POST billing/plan`, as the switch to a newer version
through `POST billing/version-offer/accept`, as the early switch to a retired version's replacement
through `POST billing/retirement/switch`, a scheduled one that comes due, or a retirement's move on
its date — and writes both on one transaction, with the ends of the add-ons the plan includes. What
becomes of a change that cannot be written that way depends on why:

| why                                                                                                                                          | made at once                                                                                                                                                            | scheduled                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| the contract is refused: the subscriber, the tax decided for them, a plan not sold in the rhythm, an add-on that is not sold beside the plan | refused with the contract's code                                                                                                                                        | stays due, `reason: 'contract-refused'` with the code                                                                           |
| what it was composed from moved: the subscription, its add-ons or contracts, the tax rate, a promo code redeemed                             | `409 SUBSCRIPTION_CHANGED`; the page asks again                                                                                                                         | decided again; after `BOOKING_ATTEMPTS`, `'subscription-moved'`                                                                 |
| a store failed, also as the transaction was committed                                                                                        | `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`; the tenant tries again                                                                                                          | stays due, `'contract-not-written'`, `'add-ons-not-ended'` or `'failed'`, each with `error`                                     |
| your query describes the change otherwise than the subscription schedules it                                                                 | does not arise                                                                                                                                                          | stays due, `'query-disagrees'` with both readings in `error` (`SC-CHG-043`)                                                     |
| the move of a retirement that was due before it cannot be made                                                                               | made all the same, unless a scheduled change waits for the move (`SC-CHG-051`)                                                                                          | stays due, `'retirement-move-not-made'`, where the move was due on an earlier day; the move's own entry says why (`SC-CHG-052`) |
| a switch or a move of an add-on that was due before it cannot be made                                                                        | made all the same; the add-on is charged at the version it ran on, and not at all from the date of the step where the tenant takes a newer version of it (`SC-CHG-055`) | stays due, `'add-on-step-not-made'`; the entry of the add-on's own step says why                                                |

Two causes end in the row of a store that failed, though none is down and trying again does not help.
The error in the log, and in the audit entry of a scheduled change, names them:

- **The version the change names cannot be read.** Your plan repository's `findVersionById` answers
  `null` for it. The change is refused rather than made at the version on sale, which may cost
  something else. Bring the version back into the store. Before the date of a scheduled change, the
  tenant can also choose again.
- **The subscription is on another version than the contract names.** Your own
  `TenantSubscriptionWritePort.changePlanImmediate` has to write `quotedPlanVersionId` to the
  subscription, or keep the version bound where `keepsBoundVersion` is set, on the `tx` it is given.

Nothing of the change stands in any of them, so nothing is put back. A scheduled change that stays
due is tried again by every later call of `PendingPlanMaterializationService.materializeDuePlanChanges`
(`SC-CHG-037`). The platform audits it once per change and reason as `SCHEDULED_PLAN_CHANGE_FAILED`,
by the actor `job:platform:scheduled-plan-changes`, with the `reason` above; refused for one add-on
and then for another, it is audited for each. A retirement's move stays due for the same reasons as
a scheduled change, except the last two, and has its own entry
([Retiring a Version for Running Subscriptions](#retiring-a-version-for-running-subscriptions)). An
add-on either ends that could not be read or ended is described under
[An add-on a change or a booking comes to include](#an-add-on-a-change-or-a-booking-comes-to-include).

Three of a scheduled change's refusals need somebody to act, because an add-on that runs on does not
fit the plan ahead: `BUNDLE_INCOMPATIBLE_WITH_PLAN`, `BUNDLE_CYCLE_EXCEEDS_PLAN` and
`BUNDLE_NOT_PRICED_FOR_THIS_PLAN`. The preview blocks such a change; one your own code scheduled, or
an add-on version whose terms changed since, reaches the run. The entry names the add-on in
`params.bundleName`, and so does the tenant's page. What helps depends on when you act:

- **Before the date of the change**, end the add-on's booking by that date, or have the tenant
  choose again.
- **From that date on**, ending the booking does not help, since the add-on ran on the date. Nor can
  the administration give the version another price: one that is published and booked is not edited
  (`BUNDLE_VERSION_NOT_EDITABLE`). Nor can the tenant choose another plan, the one they are on
  included, or come back after an end: each is refused with the same code until the change is made
  (`SC-CHG-051`). They can still cancel. Put right in your application what it wrote — the terms of
  the version, or the change it scheduled —, and the next run makes the change, or the tenant's next
  click does. Where you take the scheduled change back altogether, the time since its date is
  charged at the plan they are on. Once the subscription has ended, that is what is left, or the
  operator's own deletion.

Until then the tenant stays on the plan it has, and is charged nothing from the date of the change
on ([A scheduled plan change comes due](#a-scheduled-plan-change-comes-due)). Where its subscription
ends meanwhile, its data is not deleted on its day either (`SC-PRIV-035`); where the change can
never be made, the operator deletes the tenant with their own hand and gives up what is not charged
([Deleting a tenant with the operator's own hand](#deleting-a-tenant-with-the-operators-own-hand)).

A scheduled change is not withdrawn on its own: what the tenant chooses next takes its place, the plan
and rhythm they are on included, unless it was due by then and cannot be made (`SC-CHG-051`).

A promo code redeemed in the moment between the change's last look and its commit is not in the
contract; redeem codes before a change, or refuse one while a change is being made.

An activation in onboarding is asked the same before it is written, and stands where only writing
its contract fails afterwards (`SC-CHG-027`). Then its contract is still due, also beside one the
tenant was under before: the next call of `recordDueCharges`, or a booking, a change of plan or an
end at once that comes before it, writes it first, from the day of the activation, and what the
tenant asked for is refused once as changed (`SC-CHG-057`). An activation is refused with
`409 SUBSCRIPTION_CONCLUDED_FROM_OFFER`, `params.offerId` and `params.effectiveFrom` naming the offer
and the contract the agreement runs on, while an agreement concluded from a checkout offer runs —
the offer's contract, or one that replaced it successor by successor: it would replace what the
offer sold at the catalogue's prices, and the plan route changes such a plan (`SC-CHG-032`).

With a charge journal, whatever of the platform opens a billing window charges around it as the
renewal job above does: first what the subscription owes for the periods before it, at the price it
had and also where your renewal had not opened them yet (`SC-PRIC-148`, `SC-PRIC-153`), then the new
period. That holds for a scheduled change made by
`materializeDuePlanChanges`, whose invoice so follows then and not with the next renewal
(`SC-PRIC-155`), for a plan change made at once into a longer rhythm, for an activation and for a
return. Where the first charge cannot be written, the scheduled change stays due and the next call
tries again — the log says so, the audit log does not —, and the plan change, the activation and the
return fail with nothing written; a first activation, before which nothing is owed, does not ask for
it. Where only the second fails, the change stands, and the next call of `recordDueCharges` writes
it.

Where the contract in force names another plan version than the one the subscription is bound to, or
another rhythm than the one it is billed in — such an activation, or a flow of your own that writes
either without freezing its contract — the journal charges no plan period. It writes the contract
for what the subscription is on itself the next time it brings the account up to date, and charges
from then on (`SC-PRIC-145`). It writes that contract, and the one that names a running add-on none
names yet, under the lock on the subscription, and only where it is still missing there: a change of
plan made while your job runs keeps the contract it wrote, and the account is charged by that one
(`SC-PRIC-157`). A flow of yours that binds a version or changes the rhythm freezes its
contract through `ContractFreezePort.freezeOnPlanChange` as it does so;
otherwise its plan periods wait until the journal has written one. Every method of the port that
takes a rhythm takes it as `BILLING_CYCLES` from `@saasicat/core` spells it, `MONTHLY` or `YEARLY`:
any other value, such as `yearly` from a column of your own, is refused with a `RangeError` before
anything is read or priced (`SC-PRIC-106`).

An immediate upgrade is charged as its preview quoted it (`SC-PRIC-117`). In the same rhythm that is
the difference for the rest of the period, beside the period's own charge. Into a longer rhythm it
is the new period less the unused rest of the one it replaces, which is the period that runs at that
moment, whether or not your renewal has opened it (`SC-CHG-047`), at what it still costs: net of its
discounts, of what the cancellation of its invoice took back and of what an end at once already
credited of it. A return while a paid period still runs sets off its rest the same way, and either
sets it off once: the periods after the new one are charged in full (`SC-PRIC-116`). The preview
asks the journal for that rest, so it quotes what the account then records. A discount stays with
the rhythm it was agreed in; at the first change of rhythm after it was agreed, what is left of one
on the plan comes off the new period, once, and one on an add-on stays with the add-on, which goes
on paying its own months less the promotion or, where its rhythm changes too, takes what is left off
its own first charge (`SC-PRIC-132`). It ends with the agreement it was made in: a subscription
started again after its end takes nothing of it (`SC-PRIC-123`). What a change into a longer rhythm
moves on the contract it leaves — that discount, or a reduction owed again — is on that contract's
own invoice, and the preview names it in `earlierContractNet`, positive where the tenant owes it
(`SC-PRIC-124`).

With `adminResources` on as well, the operator reads an account in the subscriber's record. The
platform serves `GET admin/subscribers/:id/charges` behind the same guards as the other routes of
the administration and announces it in the manifest as `charges.read`; `SubscriberRecordPage` then
shows the charges newest first, whichever subscription and tenant each arose under — each with the
title of its contract line, or of the part of a discount that came off, its period, what made it
arise, when it became due and its net amount — and whose account it is, by customer number and legal
name (`SC-ADM-074`). There is no total: a sum of charges would be read as what is owed. Without the
journal, neither the route nor the section exists.

An operator's request is scoped to no tenant, so the platform reads the account inside
`RlsBypassPort`. If `subscriber_ledger_entries`, your subscriptions, contracts or subscribers carry
a row-level policy, your implementation of that port has to lift it there, as it does for the
other reads the administration makes.

The journal itself collects nothing, and a tenant does not read its charges: what is charged is
collected once it is [invoiced](#invoices) ([collecting an invoice](#collecting-an-invoice)), and a
tenant reads what its invoices still owe at `GET /billing/account`
([the tenant reads its account](#its-document-the-archive-and-the-mail)).

### A scheduled plan change comes due

A tenant who moves to a cheaper plan or a shorter rhythm does so at the end of the term, so
`POST billing/plan` only records the change. Two pieces of your application make it on its date:

- **A `PendingPlanQueryPort`**, passed as `tenantBilling.pendingPlanQueryPort`, names the changes
  that are due. The notes app reads them from its subscriptions, in
  [`notes-due-plan-changes.ts`](../../examples/notesapp/src/saas/notes-due-plan-changes.ts).
- **A job** calls `PendingPlanMaterializationService.materializeDuePlanChanges()`, as
  [`notes-plan-change.job.ts`](../../examples/notesapp/src/saas/notes-plan-change.job.ts) does every
  hour.

Without the port nothing makes a scheduled change: the tenant stays on the plan they wanted to leave
and is charged for it. The start says so once in the log, as a warning that begins with "Tenants can
schedule a change of plan here, and nothing makes it on its date".

**The price holds from the date, however late the job runs** (`SC-PRIC-155`). A tenant who moves
from 99 to 49 a month on 1 December, and whose change is made on 5 January, is charged 49 for
December and 49 for January. While the change is due and not made, the account charges nothing from
its date on, add-ons included, and each call of `recordDueCharges` says in the log which tenant
waits and since when. The run that makes the change charges what waited. So it does not matter
whether you renew first or make the changes first, and an open `SCHEDULED_PLAN_CHANGE_FAILED` in the
audit log means that this tenant gets no invoice from the date on until somebody removes its cause.
Nor is it deleted before that, once its subscription has ended
([What happens on the day](#what-happens-on-the-day)).

**The tenant's page says so too** (`SC-ADM-078`): `TenantDetailPage` shows a change that is due and
not made above everything else, with its day, what that means for what is charged, and the reason
the audit log holds. The move of a retirement
([Retiring a Version for Running Subscriptions](#retiring-a-version-for-running-subscriptions)) that
was not made is shown the same way, and the account waits for that one as well, the add-ons included
(`SC-PRIC-154`). That holds after the subscription has ended as well, since the next run still makes
the move; one ended at once is not shown any more, since no run makes its move and the end charged
that time (`SC-PRIC-156`). A failed attempt is shown at once. Without one, the page waits two days
for the run, then says that no attempt is on record: your job does not run, or
`findDuePendingPlanChanges` does not name this tenant. The reason is read through the persistence
bundle's `AuditQueryPort`, or yours as `adapters.auditQuery`; without either the page shows the
change after those two days and says that it cannot read the audit log. Where the platform writes
your contracts (`contractFreeze`), a scheduled change without an attempt it can read is not shown
for a tenant that never had a contract, since your application may leave that change out until the
tenant concludes one. Without `tenantBilling.pendingPlanQueryPort` the page says after two days that
the platform makes no scheduled changes in this installation, and, while a contract is in force,
that the previous plan is still being charged — unless the plan waits for the move of a retirement
as well.

**A retirement's move that was due before the change is made first** (`SC-CHG-052`), whichever of the
two jobs comes first. A tenant at 99 whose version is replaced by one at 94 on 1 December, and who
chose a plan at 29 from the 2nd, is charged 94 for the month from 1 December. Made first, the change
would take them off the version retired, no run would move them any more, and nobody would charge the
days in between. Where the move cannot be made, the change stays due as `retirement-move-not-made`,
and as `failed` where a store failed as it was asked whether one is due.
Put right what the entry `PLAN_VERSION_RETIREMENT_MOVE_FAILED` names, and the next run makes both. A
move due at the very moment of the change holds it up in nothing: no day lies between the two, so
the change is made without it, and the move, made later, prices from the same date. A
move that waits because no contract is in force does not hold the change up, and neither does one due
only after the change's date. Your query is asked again after the move, since a change of rhythm
alone is then one on the replacement's plan; a query that throws there leaves the change due.

**A move due after the change waits for it**, by the same rule: a tenant on a year at 490 who chose
the month at 49 from 1 December, and whose version is replaced by one at 52 from 1 January, pays 49
for December even where the change fails until 5 January. `RetirementMoveService.moveDue` leaves the
move until then and counts it neither as moved nor as failed, and the tenant's page shows the change
alone. It waits only while your query names the change, so that a change you leave out does not hold
the move up; it asks the query at most once a run. A query that throws fails the move, which is then
audited as `failed`.

**What is due on an add-on is made by the same rule** (`SC-CHG-055`): the switch a tenant took for
the end of a term, or the move of a retired add-on version, before a change or a move of the plan of
a later date, and after one of the same date or an earlier one. With DMS at 15 switching to 10 on 1
December and a plan that includes it from 1 January, December costs 59 beside 49 even where every
job comes on 5 January. Where the add-on's step cannot be made, the plan's stays due as
`add-on-step-not-made`. An add-on's step that waits for the plan's is not audited, and it waits for
a scheduled change only while your query names it: one you leave out holds up nothing.

Two add-ons keep the order of their dates where a step of the plan comes after both, or where the
tenant does something. The jobs of the add-ons on their own do not: `BundleRetirementMoveService.moveDue`
makes the moves of one retired version after those of another, and
`BundleVersionSwitchRunService.switchDue` the switches after them. Where one add-on includes another
only from a later date on, and neither job came between the two dates, the other may end from its
own date already.

**The rest counts from the date as well** (`SC-CHG-040`): the periods, the billing day and the ends
of the add-ons the new plan includes. The subscription is left in the period that runs as the change
is made. Its contract begins on the date too, unless another contract began since, such as by an
add-on booked in between. It then begins as the change is made, and names the date in
`metadata.pricedFrom` of its plan line; the operator reads it on the contract as "Price holds from",
the subscriber in the confirmation as "Plan price from".

What your code does for it:

- **Hand over the moment the change was scheduled for** as `pendingEffectiveAt`, and the version it
  was quoted at as `pendingChangeVersionId`. Hand on these, the plan, the rhythm and the cancellation
  as the subscription holds them. A change your query describes so differently from your
  `SubscriptionUsagePort` that it cannot be made is audited as `query-disagrees`, with both readings
  (`SC-CHG-043`).
- **Name a change until it is made**, also after the subscription or its contract has ended: its
  account waits for it, and the run that makes it charges the last month. The simplest is to name
  every change whose date has come, except in a trial: what a cancellation settled, the platform
  declines itself.
- **Decide about a tenant without a contract.** Where the platform writes your contracts
  (`contractFreeze`), its change, once named, writes its first one, a pilot's as well. That contract
  begins on the date of the change, and the account with the period that runs as the change is made,
  or with the last one where the subscription has ended: periods before that are not charged. Where
  you do not want such a contract, leave the change out, and name the others this way:
    - For a subscription that runs, ask whether a contract is in force today. One whose contract has
      ended or has not begun yet is left out as well, but the tenant's page shows its change, and
      once the subscription has ended, the next point names it, and the time from its date is charged.
    - For a subscription that has ended, ask whether the tenant ever had a contract, whatever its
      status. It has ended once `canceledEffectiveAt`, or `canceledAt` where that is empty, is at or
      before `now`, or where it reads `CANCELED` with neither date set (`subscriptionHasEnded` from
      `@saasicat/nest/entitlement`). Its `status` alone does not say so: an ordinary cancellation
      leaves it `ACTIVE`.
    - Do not ask for a contract in force at the date of the change: an add-on booked since has
      replaced it, and it reads `superseded`.
- **Renew a subscription that waits**, its add-ons included. Left out of your renewal, their windows
  stay behind: where the subscription ends before the change is made, the add-ons' last month is
  never charged.
- **Before a plan change or a billing window your own code writes**, call
  `SubscriberChargeService.recordChargesBefore(tenantId, movesAt)` with the moment the new window
  opens and before you write it. It charges what the tenant owes on the plan they leave, the periods
  your renewal has not opened yet included, and, unlike `recordDueCharges`, waits for no scheduled
  change. Once the window has moved, nothing finds those periods any more.
- **In a `TenantSubscriptionWritePort` of your own**, `changePlanImmediate` reads the billing day and
  the version in effect from `periodsCountFrom`, not from `periodStart`, and writes
  `minimumTermUntil` where it is not `null`. No compiler finds a field it leaves unread; the
  persistence contract of `@saasicat/persistence-testing` does.

**A tenant who acts while their change is due acts on the plan it changes to** (`SC-CHG-051`).
Before a plan change, a cancellation, an end at once under a withdrawal and a return, the platform
makes the due change itself. Where that moved what the page showed, nothing of the request is done,
and the answer is `409 SUBSCRIPTION_CHANGED`, for a cancellation and an end at once
`409 CANCELLATION_TERMS_CHANGED`, and for a return `409 TENANT_RETURN_PLAN_CHANGE_MADE` or
`409 TENANT_RETURN_DUE_CHANGED`: load the page's data again and let the tenant confirm what now
holds. A tenant on a retired plan or add-on version whose date has come is moved to its replacement
first in the same way, before a plan change and before they take a version offered, but after a
change that was due before that date: `409 SUBSCRIPTION_CHANGED`, `409 VERSION_OFFER_CHANGED` or
`409 BUNDLE_VERSION_OFFER_CHANGED`. On a retired plan version, a tenant who ends the subscription at
once is moved first as well (`409 CANCELLATION_TERMS_CHANGED`), and so is one who comes back after
its end, on their own or through a checkout offer. So is one whose cancellation has landed as they
declare it, as on the afternoon of the day their period ended: the day it lands on stays, and they
are not asked again. Where the move fails then, a run makes it later, as after any other
cancellation; only a subscription that ended the moment it was cancelled leaves a run no contract
for it. This needs no `pendingPlanQueryPort`. A tenant who books an add-on, takes the early switch
to a replacement or activates a plan at onboarding has what is due on the plan made first too, and
is asked again with `409 SUBSCRIPTION_CHANGED`: until then the account charges nothing from the date
on, and the page would show no credit for an add-on that ends. What is due on their add-ons is made
with it (`SC-CHG-055`), in the order of the dates, so that they are asked again once for all of it.
A move that cannot be made holds the tenant up in none of these, unless a change they scheduled
waits for it. A plan change, a newer version, an activation, an end at once or a return then leaves
the retired version without the move, and charges the time since its date at the lower of the two
prices (`SC-PRIC-156`).

**A change that was tried and cannot be made refuses another plan, and a return**, on their own or
through a checkout offer. A tenant on a year at 490 chose the month at 49 from 1 December, and the
store fails as they choose a plan at 99 on the 10th: decided beside the year, the new plan would
wait for a second one. So nothing is written or charged, and they try again. Where the store failed,
or your query did, also as it was only asked what is due, the answer is
`503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`. Where the contract of the change was refused — the address,
the tax, an add-on —, it is that refusal's own status, code and `params`, with
`scheduledChange: { planKey }` beside them: the plan the change leads to, since the reason is about
that one and not about the plan just chosen. `@saasicat/ui-vue-tenant` says both.
`POST billing/plan/preview` and the preview of a return name that refusal before the tenant
confirms, first among their `blockers` and with the same `scheduledChange`, and write nothing for
it; that a store will fail they cannot foresee. The refusal lasts as long as its cause. A
cancellation, an end at once and an add-on booked or ended go through meanwhile, and so does another
plan where nobody tried the change: your query does not name it or describes it otherwise. A move
that was due before the change and is made on the way stands, with what it charges.

**A change that waits for a move that failed refuses them in the same way**, with what the move
failed for: a store that failed, or the refusal of its contract, `scheduledChange` naming the plan
of the change that waits. The entry `PLAN_VERSION_RETIREMENT_MOVE_FAILED` names the cause, and once
it is removed both are made at the next request or run:

| `reason` of the move                                                                                                                                | another plan, or a return | who removes the cause                                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ----------------------------------------------------------------------------------- |
| `identity-incomplete`                                                                                                                               | refused                   | the tenant completes the address                                                    |
| `no-party`, `tax-not-supported`, `contract-refused` with any other code than those below                                                            | refused                   | you, in the application or its settings                                             |
| `contract-not-written`, `add-ons-not-ended`, `subscription-moved`, `failed`                                                                         | refused                   | the next try, or you: bring back a replacement `findVersionById` answers `null` for |
| `replacement-not-bookable`: the replacement has ended                                                                                               | goes through              | nobody                                                                              |
| `contract-refused` with `BUNDLE_INCOMPATIBLE_WITH_PLAN`, `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`, `BUNDLE_CYCLE_EXCEEDS_PLAN` or `PLAN_NOT_SOLD_IN_CYCLE` | goes through              | nobody in the administration: published versions keep their terms                   |

Where it goes through, the choice is decided beside the plan that stands, and takes the place of the
change that waited. With no contract in force the change does not wait at all.

**A cancellation lands where it would after a change made on time**, and the account shows that day
from the date on, made or not. Moved from the month to the year on 1 December and cancelled on the
10th, the subscription ends a year after the 1st; moved from the year to the month, on 1 January.

**A subscription that ends before the change would begin anything settles it** (`SC-CANC-043`): a
change whose date is the end or later, and one into the year where the subscription ends before that
first year is over: cancelled before the date to an end after it, ended at once, or ended by a write
of yours. The tenant then pays the month, not the year.

Where it stops:

- An add-on the old plan includes can be booked only once the change is made. The booking makes it
  first, and is asked again.
- Where the billing day is the 31st, the last window of an add-on can end a day after the
  subscription.
- `SC-PRIC-155` lists what a change made late charges differently: an add-on booked, or moved to a
  newer version by the tenant, between the date and the run, a billing day that moves, a version
  retired meanwhile, and a promo code redeemed by the month before a move into the year.

### What onboarding answers beside the plan

`POST billing/onboarding/initial-subscription` activates the plan, and what of the choice could not
be done with it is in the answer's `warnings` and in the audit entry
`COMPLETE_ONBOARDING_SUBSCRIPTION` (`SC-REG-017`, `SC-REG-024`). Where a change or a move of the
plan, or a step of an add-on, is due and not made, it is made first, and the activation is refused
once with `409 SUBSCRIPTION_CHANGED` and nothing written (`SC-CHG-055`). Each warning is a code with
its values, like a refusal: `code`, `message` in English, `params`, and `dayParams` where one of
them is a day.

| `code`                                                    | what happened                                                            | `params`                                           |
| --------------------------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------- |
| `ONBOARDING_PROMO_NOT_AVAILABLE`                          | the promo module or the subscription's id is missing; the log says which | `promoCode`                                        |
| `ONBOARDING_PROMO_NOT_REDEEMED`                           | redeeming failed, and not for the code itself; the log has why           | `promoCode`                                        |
| `PROMO_CODE_NOT_REDEEMABLE`, `PROMO_CODE_NOT_FOUND`       | the code was refused                                                     | the refusal's own                                  |
| `ONBOARDING_ADD_ON_RUNS_ON`                               | an add-on the plan includes moved as it was ended, and runs on beside it | `subscriptionBundleId`, `bundleName`               |
| `ONBOARDING_ADD_ONS_NOT_AVAILABLE`                        | add-ons were chosen where none can be booked; the log says why           | none                                               |
| `ONBOARDING_ADD_ON_MOVED_MEANWHILE`                       | an add-on the chosen one includes moved, so the chosen one is not booked | `bundleVersionId`, `bundleName`                    |
| `ONBOARDING_ADD_ON_NOT_WRITTEN`                           | the store failed, so the chosen add-on is not booked; the log has why    | `bundleVersionId`, `bundleName`                    |
| a booking's own refusal, such as `BUNDLE_ALREADY_COVERED` | the chosen add-on is refused as a booking of it would be                 | the refusal's own, `bundleVersionId`, `bundleName` |

An add-on that ended because the version activated includes it is in none of these
([below](#an-add-on-a-change-or-a-booking-comes-to-include)): the contract names it, and the invoice
credits its rest. `OnboardingConfigurator` does not show it before the tenant confirms either; where
your page offers an activation to a tenant with add-ons running, say it there.

`OnboardingConfigurator` hands the answer on in `submitted` and shows none of it; your page does. Not
every refusal's sentence names the add-on; put `bundleName` before one that does not:

```ts
import {
    ERROR_MESSAGES_DE,
    REFUSAL_VALUE_NAMES_DE,
    resolveErrorMessage,
    writeDayParams,
    writeValueParams,
} from '@saasicat/core';
import type { CalendarDay, OnboardingWarning } from '@saasicat/core';

function sentenceOf(warning: OnboardingWarning, writeDay: (day: CalendarDay) => string): string {
    const named = writeValueParams(warning.code, warning.params, REFUSAL_VALUE_NAMES_DE);
    const params = writeDayParams(named, warning.dayParams, writeDay);
    const said = resolveErrorMessage({ ...warning, params }, {}, ERROR_MESSAGES_DE);
    const { bundleName } = params;
    const names = typeof bundleName !== 'string' || said.includes(bundleName);
    return names ? said : `${bundleName}: ${said}`;
}
```

`PROMO_CODE_NOT_REDEEMABLE` says why in `params.reason`, a value such as `EXPIRED`, and the shipped
sentence repeats that value unless `writeValueParams` writes it in words first, as above. A page that
renders `OnboardingConfigurator` may have a text of its own for a reason in `i18n.promoReason`; say
that one to the tenant. The configurator says it itself beside the code, and where a store that
writes the plan and the code at once refuses the order for the code, so there is no answer with
warnings to show. A reason without a text there reads as the shipped sentence words it.

### An add-on a change or a booking comes to include

A tenant on Standard who pays for the DMS add-on and moves to Business, which includes DMS, does
not pay for DMS twice and does not have to cancel it first. The same holds wherever something the
tenant takes, or a change that comes on its date, comes to include an add-on they pay for. Each of
these ends every add-on running beside it that the result holds whole, and sets off what is left of
a period already paid for it on the invoice of the step:

- a plan change made now — `POST billing/plan` —, or a plan activated at onboarding, also the one the
  tenant is on, at the version on sale (`SC-CHG-054`);
- taking a newer version of the plan at once — `POST billing/version-offer/accept` —, or switching
  to a retired version's replacement before its date — `POST billing/retirement/switch`
  (`SC-CHG-049`);
- booking an add-on — `POST billing/subscription-bundles`, or an add-on chosen at onboarding —, and
  undoing an add-on's cancellation — `POST billing/subscription-bundles/:id/reactivate`
  (`SC-BUN-085`);
- a change scheduled for later — a plan change to the end of the term, or a newer version that takes
  something away — on the day it takes effect, once the run makes it (`SC-CHG-031`);
- a retirement's move onto the replacement on its date (`SC-SUB-061`);
- a checkout offer concluded for a tenant that has add-ons running, which also names in its contract
  every add-on running beside it that it does not include (`SC-MKT-036`).

What holds an add-on whole is the plan and the add-ons that stay, and each of them holds for another
only what it keeps: the features of the version it runs on at that moment that every version it is
set to move onto afterwards — a switch of its own, or a retirement it was told of — still brings. A
feature it is about to give up holds nothing, as an add-on cancelled for later holds nothing: what
ended because of it would be gone once it has moved. A tenant on Business, which includes DMS, has
Archive with DMS and the calendar, and Premium, which brings the calendar too and switches on
1 March to a version without it: no step before then ends Archive for Premium's calendar, so the
calendar is still there after 1 March; had Premium's next version kept the calendar, Archive would
end. A version ahead that cannot be read keeps nothing. Whether an add-on is itself held whole is
asked of every feature it brings at that moment, and an offer, a notice or a retirement's
announcement asks whether a version is held whole the same way (`SC-BUN-076`).

Every example runs on day 15 of a 30-day month, with DMS at 15 a month running, so 7.50 of what was
paid for DMS is left:

- **Standard at 49 a month to Business at 99.** The change costs 25.00 for the rest of the period
  (`SC-CHG-020`). DMS ends at that moment and is credited 7.50, so 17.50 is left to pay; the
  invoice of the change carries Business at 25.00 and the unused rest of DMS at −7.50.
- **Standard at 49 to Standard Plus at 50, which includes DMS.** The change costs 0.50 and DMS is
  credited 7.50, so the tenant pays nothing and 7.00 goes to their account: the invoice of the
  change totals −7.00, which becomes a credit the operator pays out and is never offset against a
  later invoice (`SC-PRIC-083`).
- **Standard version 1 at 49 to version 2 at 55, which includes DMS, taken from the offer.** The
  switch costs the difference between what the contract in force bills for the plan and the price
  of the version taken, for the rest of the period: 3.00. Less 7.50 for DMS, nothing is left to pay
  and 4.50 goes to the account.
- **The same version 2 as the replacement of a retired version 1, switched to early.** The
  replacement costs nothing more until the retirement's date (`SC-PRIC-156`), so the invoice of the
  switch carries only −7.50, all of it for the account.
- **Premium at 25 a month, which includes DMS, booked beside it.** The booking's first charge is
  12.50 for the rest of the period; less 7.50 for DMS, 5.00 is left to pay, on one invoice. The
  booking starts, DMS ends and the contract takes effect at one moment.
- **Premium cancelled for later, its cancellation undone.** Nothing is charged again, so the 7.50
  for DMS go to the account.

A change on a date ends the add-on at the boundary of a period, so it leaves a rest only where a
period from that day was charged before the change was made:

- **A yearly Standard to a monthly Business, scheduled on 16 November 2026 for the end of the term on
  1 November 2027.** Scheduling it cancels nothing: DMS runs, and is charged, until 1 November 2027,
  and ends on that day when the change is made. Where the run comes two days late and the account
  has charged DMS's November meanwhile, its 15.00 are credited on the invoice of the change.
- **Version 1 retired onto version 2 at 55, which includes DMS, on 1 February.** DMS ends on the
  date. The account charges nothing from the date until the move is made, the add-ons included
  (`SC-PRIC-154`), so no February of DMS is charged, however late the move comes: February costs
  55.00.
- **The same change or move made late, after the tenant booked another add-on.** The one booked
  counts from its booking. Standard at 49 with DMS at 15, moved on 1 December onto a version at 52
  without DMS; on 15 December the tenant books Plus at 25, which includes DMS, and the run comes on
  the 16th. DMS ends on the 15th, as it would have had the run come on time, and costs 6.77 for its
  first 14 of 31 days: December costs 72.48. The contract of a scheduled change made so late keeps a
  line for DMS, which its first 14 days are charged under, and its totals count it: 92, though a
  month costs 77 from January on.
- **A move made late beside a change of plan that cannot be made.** Standard at 49 is moved on
  1 December onto a version at 52 with DMS, and a change to ECO at 29, without DMS, is due on the
  2nd. The tenant runs Office at 15, which grants DMS and the calendar, and on 15 December books
  Planner at 10, which grants the calendar too. Office runs on beside 52, since the change to ECO may
  still come. On 20 December they choose to stay on Standard: Office ends then, December costs 66.67,
  and a month 62 from January on. Had they chosen ECO again on the 20th, for 1 January, and Standard
  on the 21st, Office would end on the 21st, and December cost 67.16.
- **An offer of Standard with Premium, which includes DMS, concluded in a trial with DMS and a
  Calendar add-on at 10 a month running.** The contract names the offer's lines and Calendar at
  10.00 beside them, and its totals count Calendar, so Calendar is charged from the contract on.
  DMS gets no line and ends once the conclusion is committed; nothing is credited, since nothing
  charged it without a contract.

**What the tenant sees, before it is taken.** Each step states the same six fields: `addOnsEnding` —
each add-on that ends, with `bundleName`, `coveredBy` (the plan's name in the catalogue, then any
add-on that holds the rest), `endsAt` and `creditNet` —, `addOnsOverlapping`,
`addOnsKeptForTheirQuota`, the credit's currency in `creditCurrency`, what is left to pay in
`dueNet` and what goes to the account in `creditToAccountNet`. A page of your own shows `dueNet` as
what is due today, and beside a plan change `earlierContractNet`, where it is not `null`, as what is
invoiced with it. A plan change, a newer version and the early switch also state `openPeriods`:
where it is not `null`, the tenant still owes something nobody has charged yet for the time before
the change, such as the periods that waited for a retirement's move, and the change does so first,
on invoices separate from its own (`SC-CHG-053`). Other charges for the same days can be invoiced
already, so call it what is still to come rather than all those days cost. It is in none of the
other amounts, so show its `net` beside `dueNet`, with the days it is for, `fromDays.from` to
`untilDays.until`, and the names in `addOns`, where it stands for those add-ons alone. They stand
on:

| step                   | where the tenant reads it                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| a plan change made now | `POST billing/plan/preview`, beside the charge in `proration`                                |
| a newer version        | `GET billing/version-offer`, beside the offer                                                |
| the early switch       | `GET billing/usage`, in `retirementSwitch`                                                   |
| a booking              | `POST billing/subscription-bundles/preview`; `addOnsKeptForTheirQuota` is always empty there |
| undoing a cancellation | `GET billing/subscription-bundles`, in `reactivation` of the cancelled row                   |

An activation at onboarding has no preview of its own, and `POST billing/plan/preview` does not stand
in for one: for the plan the tenant is on, it answers with the version they are bound to, which a plan
change keeps and an activation does not.

`reactivation` is filled where the cancellation has not landed and the subscription runs, and is
`null` otherwise. The previews also say it as hints: `ADD_ON_ENDS_WITH_CHANGE`,
`ADD_ON_ENDED_AT_RETIREMENT` and `ADD_ON_ENDS_WITH_BOOKING`, each with a `…_NOTHING_TO_CREDIT` form,
and `ADD_ON_OVERLAPS_UNTIL`;
`REDUNDANT_FEATURES` of a booking no longer counts the features of an add-on the booking ends.
`PlanChangeWizard`, the offer card and the confirmation of the early switch in `TenantPlanSection`,
its booking dialog and its question before undoing a cancellation say one sentence for each add-on
and the sum.

**An add-on can end on a day before the change.** Where the tenant's plan version was to be replaced
by one that includes the add-on, and nobody made that move, the change ends it as of that date
(`SC-PRIC-156`), whether or not the plan chosen includes it. `endsAt` is then that moment, `endedOn`
names its day (`yyyy-MM-dd`, in the installation's zone; the field is absent otherwise), `coveredBy`
is the replacement, and the rest is credited: on the invoice of the plan's period where that begins
on the same day, and on one of its own otherwise. Say that day, and that the add-on can be booked
again; `featuresLost` counts what goes with it.

**What the page sends back.** Taking an offer, switching early, booking and undoing a cancellation
take the ids of the add-ons the page showed ending, as `addOnsEnding` in the body. Where the step
ends others by now, nothing is written and it is refused: `409 VERSION_OFFER_CHANGED` with the
`offer` as it stands, `409 RETIREMENT_SWITCH_CHANGED` with the `retirement` and its `terms` as they
stand — `null` where the replacement is no longer the one shown —, or `409 SUBSCRIPTION_CHANGED`
for a booking and an undoing, after which the page reads the preview or the list again. Without the
field nothing is compared. A plan change reads its preview again as it is written. The shipped
pages send the field and, on a refusal, show the step as it now stands and ask again.

Taking an offer also takes the kind of offer the page showed, as `class` in the body (`SC-BUN-102`):
the `class` of the offer. The kind says when the switch applies and what is charged at once, and a
release that declares a replaced feature can change it while the page is open. Where the offer is of
another kind by now, the answer is `409 VERSION_OFFER_CHANGED` with the offer as it stands, and
nothing is written. Without the field the kind is not compared. The shipped pages send it.

**What the operator sees.** The contract the step writes has no line for an add-on that ended, and a
line of its own, priced at 0, that says why, in German and in English (`SC-LANG-015`): "DMS ist
jetzt in Business enthalten: … / DMS is now included in Business: …" (`kind: 'discount'`,
`metadata.source: 'covered-add-on'`, the booking and the moment it ended). The account records the
credit under that line with the origin `credit`, for the days from the end to the end of the
add-on's period and booked at the moment of the end, so it lands on the same invoice as the charge
for the step, as a deduction line with the same title. Where that period was charged in another
currency than the contract of the step, it is credited under the contract that charged it, on an
invoice of its own. The end itself is recorded once as a subscription notice of the kind
`add-on-ended-by-change`, which nothing sends; its `by.kind` names the step — `plan-change`,
`onboarding`, `version-switch`, `retirement-switch`, `booking` or `reactivation` —, and the contract
and the journal read it. The other kind nothing sends is `activation-contract-due`: an activation
records with itself what its contract has to say, for
[whoever writes it where the store failed](#the-subscribers-account).

**Which add-ons end.** Every add-on running beside the plan, cancelled for later or not and whatever
its minimum term, that the result holds whole together with the add-ons that stay — the new plan or
version, and for a booking the plan with the add-on booked. A plan change and a version switch end
one the old plan already held twice as well; a booking ends only one that nothing held whole
without it, and leaves one held twice before as it was. Of two add-ons held whole only each with the
other, the dearer per month ends and the other stays, the older ending where they cost the same. An
add-on cancelled for later is not one that stays: it is gone on its day, so nothing ends because it
holds a feature — Suite with a document store and a calendar runs on beside a plan that brings only
the document store, though a Calendar add-on cancelled to the end of the month holds the rest until
then. These run on:

- an add-on that brings a feature the result lacks, with no hint;
- an add-on that brings a quota, which the tenant keeps; where the result holds its features, the
  plan change preview says so with `ADD_ON_FEATURES_IN_PLAN`, and the offer and the switch name it
  in `addOnsKeptForTheirQuota`;
- everything, where the change keeps the version — a change of rhythm, or an activation at onboarding
  where the subscription is on the version on sale already and no change to another version is
  scheduled — or is refused, such as for an add-on that cannot run on the new plan (`SC-CHG-024`),
  which is asked first;
- everything, where a booking is refused: an add-on held whole itself is refused with
  `BUNDLE_ALREADY_COVERED` (`SC-BUN-075`) before anything ends;
- everything, until a change scheduled for later is made: scheduling it cancels nothing (below);
- everything, where a checkout offer is refused, such as for an add-on that cannot run beside the
  offer's plan.

**An add-on version the plan already includes.** The other way round, a newer version of an add-on
that the plan and the other add-ons running already hold whole would bring the tenant nothing but a
second charge: it is not offered, no notice tells of it, a retirement onto it is not announced, and
the early switch to it is refused (`SC-BUN-076`;
[Offering a Newer Add-on Version](#offering-a-newer-add-on-version),
[Retiring an Add-on Version](#retiring-an-add-on-version)). Taking a newer version of an add-on, at
once or at the end of its term, and a retirement's move onto the replacement end no other add-on,
even one the version comes to include.

**A change on a date.** A plan change scheduled for the end of the term — `POST billing/plan` with a
later effect — and a newer version that takes something away — `POST billing/version-offer/accept` —
cancel nothing when they are scheduled. `PendingPlanMaterializationService`, which makes the change,
ends the add-ons with the moment the change takes effect (`SC-CHG-040`), also where it runs days
late, and never before a booking began; which add-ons end it reads from those running on that day,
not from what the preview said when the change was scheduled. Each is weighed by the version it runs
on then: the one a switch of its own, or the retirement of its version, moves it onto by that day
(`SC-BUN-076`) — an add-on whose own retirement moves it, before the change, onto a version that
brings a feature the new plan lacks runs on. `RetirementMoveService` does the same with a
retirement's date. A change of rhythm alone ends nothing.

Before the change is scheduled, the preview and the version offer name each add-on that will end in
`addOnsEnding`, with `endsAt` the day it takes effect and `creditNet` 0, and say it with the hint
`ADD_ON_ENDS_AT_SCHEDULED_CHANGE` (`dayParams: ['date']`); `creditCurrency` is `null` and `dueNet`
0, as nothing is charged now. One cancelled for later that your store cannot bring forward is in
`addOnsOverlapping`, and one that brings a quota in `addOnsKeptForTheirQuota`. `PlanChangeWizard`
and the offer card say one sentence for each, with the day and without an amount — "DMS is included
in Business, so your add-on ends on 2027-11-01, when the change takes effect." —, and send the ids
they showed: `POST billing/plan` takes `addOnsEnding` too, for a change made now or later, and a
change that would end others by now is refused with `409 SUBSCRIPTION_CHANGED`. Until the change is
made, an add-on the plan ahead will hold whole together with the add-ons that stay is not booked,
and its cancellation is not undone: `BUNDLE_COVERED_ON_UPCOMING_PLAN`, with `bundleName`,
`coveredBy` and `from`.

For a retirement the operator reads it before the announcement: the preview
(`GET /admin/catalog/plan-versions/:id/retirement`) counts the subscriptions that hold such an add-on
in `warnings`, as `RETIREMENT_REPLACEMENT_ENDS_ADD_ONS` with `count`, `planKey` and `version`, which
the plan cockpit shows as a warning beside the blockers; it does not hold the announcement back.
Each row of `reached` names the add-ons in `addOnsEnding` and `addOnsOverlapping`, read at that
subscription's date, and in `addOnsRepriced` those that run on and cost another amount beside the
replacement. The `version-retired` notice carries the same three lists, as they stand when it is
sent, and the tenant's retirement card says them with the date. What ends is read again on the date.

**A concluded offer.** A tenant who booked an add-on in a trial, before any contract, keeps it when
it concludes a checkout offer. The contract names each add-on running beside the offer that the
offer does not name itself, after the offer's own lines, priced beside the offer's plan in the
booking's own rhythm, and its `priceSnapshot` counts them — a monthly add-on beside a yearly offer
twelve times. One that is cancelled and ends by the day the contract takes effect gets no line; one
that ends later gets one, and the contract's `entitlementSnapshot` leaves its features and quotas
out and names it in `leftOutBundleVersionIds`, since its booking grants it until that day and
nothing does after (`SC-BUN-108`). Where you pass an `entitlementSnapshot`, what the add-on's line
brings is taken out of yours. One the offer's plan and add-ons hold whole, together with the add-ons
that stay, gets no line, and ends once the conclusion is committed: at once, or cancelled for the
moment the contract takes effect where that is later. One cancelled for later is brought forward
where your store can. It ends only while it still stands on the version and with the switch the
conclusion weighed it on, under the lock: one moved onto another version or switch since runs on,
uncharged, and is answered as `notEnded` (`SC-MKT-036`). Nothing is recorded or credited. An add-on
that cannot run beside the offer's plan refuses the conclusion with the code a booking gets —
`BUNDLE_INCOMPATIBLE_WITH_PLAN`, `BUNDLE_NOT_PRICED_FOR_THIS_PLAN` or `BUNDLE_CYCLE_EXCEEDS_PLAN`,
422 — before anything is written.

**The add-ons the offer names are yours to book.** The contract names and grants them from the
conclusion on, whatever became of an earlier booking of theirs; the account charges a booking, so
one nobody books is granted and never charged. Where a booking of such an add-on still runs and is
cancelled for a later day, take that cancellation back instead of booking the add-on a second time:
two bookings of one add-on are both charged while both run.

`CheckoutOfferService.conclude` answers a `CheckoutOfferConclusion`: the offer and the contract as
before, `addOnsIncluded` — the bookings it includes, each with what includes it — and `addOnsEnded`,
what ending them did, in `ended` and `notEnded`. On a transaction of its own it ends them itself. **On
a transaction of yours** (`tx`) it cannot see your commit, so it ends nothing and `addOnsEnded` is
`null`; once you have committed, end them:

```ts
const conclusion = await checkoutOffers.conclude(offerId, { tenantId, effectiveFrom, tx }, within);
// … your transaction commits …
await checkoutOffers.endTheAddOnsIncluded(conclusion.addOnsIncluded);
```

Hand `addOnsIncluded` back as `conclude` answered it: each add-on in it carries `readOn`, where its
booking stood as the conclusion weighed it, and that is what the end is written on. Rebuilt or
serialized by your code, keep `readOn` as it was, its moment a `Date`; an add-on without one ends
wherever it stands. A second call writes nothing and answers the same; a call for a conclusion that
was not committed throws and ends nothing. Left out, the add-ons run on with no line in the
contract, and nothing charges them. A tenant that signs up has no add-ons running, so its
`addOnsIncluded.addOns` is empty.

With `tx`, `conclude` reads and writes what belongs to the tenant on it, from its first check on: a
tenant, a subscription or an offer you created there before the call is seen, and a connection that
refuses a query beside an open transaction refuses none of it (`SC-COMP-025`). Two records are
written beside it and stay where you roll back: the attempt at the offer's promo code, and the audit
entry `SUBSCRIPTION_RETURNED` where the conclusion took a tenant back whose subscription had ended.

**An offer concluded in a trial** moves the subscription to the offer's plan in `within`, or the
trial converts into the plan it was on:
[An offer concluded in a trial](#an-offer-concluded-in-a-trial).

**An add-on booked after the conclusion.** An offer concluded for the day the trial ends is a
contract that has not begun, and an add-on booked, cancelled or switched before that day is written
into it (`SC-BUN-108`). A tenant with STANDARD at 29 for its first six months and DMS at 15 booked
on the third day of the trial pays 44 from the day the contract begins, and nothing before. The
platform replaces the contract by one with the same start and end and the same lines, and the
add-on's beside them; the one replaced ends as it begins (`neverInForce`), prices nothing and is due
no confirmation, so the subscriber is confirmed the one that stands. The booking and its contract
are written on one transaction, under the lock on the subscription. A booking the contract could not
take in is refused with the code a conclusion gets, or with the refusal of the subscriber or of the
tax, and the preview names the same.

**Concluding again** for the same tenant answers the conclusion that stands, and its
`addOnsIncluded` names what it includes and has not ended yet, weighed again as the add-ons run
now: where the first call's store failed (`addOnsEnded.notEnded`), its process stopped after the
commit, or your `endTheAddOnsIncluded` failed, the retry names them once more. Without `tx` it ends
them itself; with `tx`, `addOnsEnded` is `null` again and you call `endTheAddOnsIncluded` as before.
An add-on booked after the conclusion is not one it includes, and a retry leaves it alone; where
nothing is left to end, `addOnsIncluded.addOns` is empty. That is also the answer once the offer's
contract no longer stands — a later contract took its place, it was terminated, or it ran out: that
later contract may name and charge the add-on, so neither a retry nor a late
`endTheAddOnsIncluded` ends it, and the latter answers it as `notEnded`.

The platform has no checkout page. Yours reads beforehand what the conclusion will do with
`checkoutOffers.addOnsBesideFor(offerId, tenantId, { effectiveFrom })`: `addOnsEnding` and
`addOnsOverlapping` as above, `addOnsRunningOn` — the lines the contract will name them with — and
`dueNet`, the offer with those lines. For a tenant that comes back inside a period already charged,
`dueNet` is less by the unused rest of it, which `proration` names, and `earlierContractNet`, `tax`
and `dueGross` stand beside it. For every tenant that comes back, `openPeriods` names what the
conclusion charges first of the time before, on an invoice of its own
([what the first invoice of a return asks](#what-the-first-invoice-of-a-return-asks)), and
`earlierContractNet` what it credits, where that time comes to a credit. It refuses an
offer that is concluded or expired, or that such a tenant has to wait for, as concluding would. Pass
the ids you showed as `addOnsEnding` to `conclude`: where it would end others by now, it is refused
with `409 CHECKOUT_OFFER_CHANGED`, and nothing is written.

The conclusion reads the add-ons running once more on its transaction, just before it writes the
contract. Where one was booked, ended or moved to another version since its checks — in a second
tab, say —, it is refused with `409 CHECKOUT_OFFER_CHANGED` and nothing is written; concluded again,
its contract names what runs then. It also asks once more whether a contract runs already, so the
second of two offers concluded at the same moment is refused with
`409 CHECKOUT_OFFER_CONTRACT_IN_FORCE`. It reads both under the lock on the tenant's subscription,
which an add-on booking, the withdrawal of a cancellation, the add-ons chosen at onboarding, a
change of plan or plan version the tenant asks for, its switch of an add-on to another version, its
end at once of an add-on or of the subscription while a feature is withdrawn, its cancellation of
the subscription, the activation at onboarding, and the runs that make a scheduled change or switch,
or a retirement's move, on its date, or write the contract the account misses, are written under
too, each with the ends it makes of add-ons
held whole: one that holds the lock is committed, with those ends, before the conclusion reads, and
one that asks for it waits for the conclusion's commit, reads what it wrote, and is decided again —
refused where the plan concluded holds the add-on, or written and the new contract re-frozen with
it. What a write was decided on is read again under the lock: the subscription, with the whole
change it has scheduled — plan, rhythm, plan version and moment —, the add-ons running and the
tenant's contracts running, in force or beginning later — a conclusion for a subscription that
already exists may leave its row as it was and write only the contract. A booking whose
subscription, running add-ons or running contracts move before each of `BOOKING_ATTEMPTS` decisions
is refused with `409 SUBSCRIPTION_CHANGED`, and nothing is written; the add-ons chosen at onboarding
where the subscription is no longer what the activation wrote are not booked, and the answer's
`warnings` say so. A change of plan or plan version, an add-on's switch and an activation are not
decided again, since the page priced them: where any of the three moved since their decision, they
are refused with `409 SUBSCRIPTION_CHANGED`, and nothing is written; an end at once, for the same
reason, with `409 CANCELLATION_TERMS_CHANGED`. A run was shown to nobody: it decides the change or
the move again, at the moment it takes effect, and where the three moved before each of
`BOOKING_ATTEMPTS` decisions, it writes nothing, leaves it due with the audit reason
`subscription-moved`, and the next run decides it. A scheduled change the subscriber has scheduled
anew or withdrawn since the run found it is not made as found; the next run makes the one scheduled
then (`SC-BUN-118`). Each tenant is a transaction of its own, so a run holds one tenant's row for
the moment it writes that tenant's change, and no other tenant waits.

**Where something goes wrong.** Where an add-on's cancellation or version moved between what the
page showed and the step, nothing changes and the route answers `409 SUBSCRIPTION_CHANGED`; the
shipped pages ask again. Each end is written on one transaction with the record the account credits
it from, so an end that is not written leaves no record (`SC-BUN-111`); where a store fails while
the add-ons end, none of them ends and the request fails with that error. What becomes of the step
depends on it:

- **A plan change, a version switch or the early switch to a retired version's replacement** is
  written on the transaction that holds the lock, with the ends it makes and its contract: where an
  add-on moved or a store failed — reading the bookings, recording the ends, ending one or writing
  the contract —, nothing of it is written, so the plan, the version and the add-ons are as they
  were (`SC-CHG-048`, `SC-BUN-118`).
- **A newer version of an add-on, or the early switch to a retired one's replacement,** is written
  the same way (`SC-BUN-107`, `SC-BUN-106`): where the subscription, its add-ons or its contracts
  moved, or a store failed, the booking stays on its version, no switch is scheduled and nothing is
  charged. A newer version taken is refused with the offer as it stands by then
  (`409 BUNDLE_VERSION_OFFER_CHANGED`) where that is no longer the one the page showed.
- **A booking, or undoing a cancellation,** is written on the transaction that holds the lock, with
  the ends it makes: where one of them moved or a store failed, nothing is written — no booking, no
  end, no record, and a cancellation stays as it was — so nothing is charged and the add-on can be
  booked again (`SC-BUN-085`). The contract is re-frozen and the charges recorded once that
  transaction has committed.
- **An activation** is written on the transaction that holds the lock, with the ends it makes, and
  stands where an add-on moved as it is ended: that one runs on, the others end, and the answer's
  `warnings` name it. Where a store fails, nothing of the activation is written — no plan, no end,
  no code redeemed — and the request fails with that error. The same holds where the store bound
  another version than the one on sale when the activation was decided: then it answers
  `409 SUBSCRIPTION_CHANGED`, and made again it is weighed beside the version on sale by then.
- **The add-ons chosen at onboarding** are written together under the lock, each with its ends: one
  whose ends cannot all be written is not booked, the others are, and the answer's `warnings` name
  it; where a store fails, none of them is booked. The plan stands either way. Each warning is a code
  with its values, for your page to say in its reader's language
  ([what onboarding answers beside the plan](#what-onboarding-answers-beside-the-plan)).
- **A change or an add-on's switch scheduled for later, or a retirement's move, of a plan version or
  of an add-on's,** is written on the transaction that holds the lock, with the ends it makes, and
  stays due for the next run where an add-on cannot be read or ended, or its contract cannot be
  written: then nothing of it is written. The tenant keeps the add-on and every feature it grants
  until a later run makes the step with its add-ons and its contract together (`SC-CHG-037`,
  `SC-SUB-060`, `SC-BUN-109`, `SC-BUN-110`, `SC-BUN-118`). The audit entry of a plan's step —
  `SCHEDULED_PLAN_CHANGE_FAILED` or `PLAN_VERSION_RETIREMENT_MOVE_FAILED` — says
  `reason: 'add-ons-not-ended'` with the `error` where that was why, and
  `reason: 'subscription-moved'` where what it stood on moved before every decision. Where another
  request moved a booking it ends meanwhile, the run decides a move again, and leaves a scheduled
  change to the next run with nothing recorded. A move that fails for one subscription leaves the
  run to move the others.
- **A concluded offer** stands: an add-on that cannot be ended — one moved since the conclusion
  weighed it, or a store that fails — runs on with no line in the contract, uncharged, and
  `addOnsEnded.notEnded` names it; the server log names a store that failed.

**What your booking store needs.** `cancel` ends an add-on that is not cancelled; for one another
request cancelled or removed first, it throws `subscriptionBundleAlreadyCancelled` or
`subscriptionBundleGone` from `@saasicat/core`: every path that ends a booking early reads those as
a booking that moved, and reads any other error as a store that failed. Two conditions come with a
`cancel` where its end depends on what was read: `whileOn`, the version and the switch, and
`whilePeriod`, the end of the period, `null` for a booking without one. Put each into the `WHERE` of
the write, and where the booking stands elsewhere by then, write nothing and throw
`subscriptionBundleMovedMeanwhile`, after the two refusals above. A tenant who cancels an add-on
while a plan change charges its next month is then refused with `409 SUBSCRIPTION_CHANGED` and asked
again for the day it now ends on, instead of losing a month they paid. For a dialog that stood open
while the period moved on, the request carries the day it showed, `expectedEffectiveAt`, and is
refused with the same code where the add-on ends on another one (`SC-BUN-105`). `cancel` ends an
add-on at once with a cancellation that takes effect the moment it was made, and a booking cancelled
so no longer counts in `listActiveBySubscription`. `cancel` and `endNow` write, and read what they
answer from, on the transaction they are given, and refuse without breaking it: the end stands or
falls with the booking or the record written beside it. One cancelled for a later date needs
`endNow` to end sooner; without it, the add-on runs to its day, nothing is credited for the days in
between, and the preview names its last day in `addOnsOverlapping`, with the hint
`ADD_ON_OVERLAPS_UNTIL`. Both shipped adapters implement `cancel` and `endNow`.

**Where nothing is credited.** In a trial the add-on ends, nothing is recorded and nothing is
credited, because nothing was charged; the previews say so with
`ADD_ON_ENDS_WITH_CHANGE_NOTHING_TO_CREDIT` or `ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT`. Without
`chargeJournal` the add-on ends with a credit of 0, since there is no account to credit. A
`SubscriptionContractFreezeService` you construct by hand without the notice store and the booking
store writes no line for an end, and the journal then credits nothing for it; `TenantBillingModule`
provides both. The previews reckon the credit with the same rule the journal writes it by, so the
two can differ only by a day's share at a rounding edge.

**Wiring.** `TenantBillingModule` provides and exports `CoveredAddOnEndService` and
`AddOnsBesideAChangeService`; the add-on routes, onboarding, the version offer, the early switch,
`PendingPlanMaterializationService`, `RetirementMoveService` and `VersionRetirementService` inject
them, and `SaaSiCatModule.forRoot` puts them in scope. `CheckoutOfferService` takes
`AddOnsBesideAChangeService` where it is in scope: a `CheckoutOfferModule` composed without
`TenantBillingModule` ends nothing a conclusion includes. `AddOnsBesideAChangeService` reads the
version a scheduled change names from the plan repository (`PLAN_REPOSITORY_TOKEN`); without one, a
change that names a version stays due while an add-on runs beside it. It reads where a retirement
moves a booking through `ADD_ONS_AHEAD_TOKEN`, which `TenantBillingModule` binds only where add-on
versions are retired ([Retiring an Add-on Version](#retiring-an-add-on-version)); without add-on
retirements no booking moves by one, and there is nothing to read.

A path of your own that changes the plan asks `addOnsAChangeEnds` from `@saasicat/core` which
running add-ons the plan it binds holds whole, and one that books an add-on asks
`addOnsABookingEnds`; either ends them the same way. It says of each booking it hands over whether
it is `cancelled` — `canceledAt !== null` — because one cancelled for later holds nothing for
another add-on.

## Invoices

The charges of the journal, issued as invoices: one invoice for the charges booked together under a
contract — the charges a billing period opens with, or one that arises later in the period — numbered
without gaps in one range per year (`SC-PRIC-072`). Invoicing ships switched off. An issued invoice
is never edited: a wrong one is corrected by [cancelling it](#cancelling-an-invoice) (`SC-PRIC-143`).
Each invoice is issued, rendered into the file its tax law requires — by
`@saasicat/invoice-zugferd`, or a renderer of your own — archived and mailed.

It needs the charge journal above, a tax adapter, the issuer, the
[terms](#the-terms-a-contract-is-concluded-under) and a payment gateway (`payments`) in
`config/saas.yaml` — an invoice is paid through the gateway, and the start refuses invoicing without
one —, and the record of the applied settings (`prisma-fragments/12-applied-settings.prisma`): only
against the record does a start refuse another legal entity named as the issuer, which would
otherwise number on in the range of the one before, and the record keeps the corrections of the
issuer an invoice follows. Adopt `prisma-fragments/20-subscription-invoice.prisma` and
`22-subscription-invoice-archive.prisma` — and `26-contract-confirmation.prisma` for the
[confirmation of each contract](#the-confirmation-of-each-contract) —, run
`sql/1.0-an-invoice-is-issued.postgres.sql`, `sql/1.0-an-invoice-says-how-it-is-paid.postgres.sql`
and `sql/1.0-an-invoice-is-cancelled.postgres.sql` once before `db push`, in that order — where
invoices are collected, the last of them after `sql/1.0-a-payment-is-recorded.postgres.sql`
([below](#what-a-collection-brings-and-what-the-subscriber-is-owed)) — and
`sql/1.0-an-invoice-document-is-archived.postgres.sql` and
`sql/1.0-a-contract-confirmation-is-archived.postgres.sql` after it. Where the tables are there
from an earlier release, run `sql/1.0-the-test-operation-is-recorded.postgres.sql` before `db push`
as well: it adds the column each invoice and each confirmation records its operation in
([a test installation](#a-test-installation-marks-every-document-it-issues)), and on a database
without them it does nothing. Name the range and the payment term, and wire the repository, the
renderer, the archive, the mail and the confirmations' renderer beside the journal. An issued
invoice is corrected by cancelling it (`InvoiceCancellationService`), on the transaction
`contractFreeze.transactionRunner` names, which `SaaSiCatModule` passes and the start requires:

```yaml
# config/saas.yaml
invoicing:
    numberPrefix: AHP # AHP-2026-000123
    paymentTermDays: 14 # due 14 days after the issue date
    directDebitLeadDays: 2 # optional, 14 unless set: as the SEPA mandate provides
    footer: # optional: what a business letter of yours states, on every page
        - 'Amtsgericht München HRB 123456 · Geschäftsführerin: Erika Muster'
        - 'IBAN DE02 1203 0000 0000 2020 51 · BIC BYLADEM1001'
```

```ts
import { contractConfirmationRenderer, zugferdInvoiceRenderer } from '@saasicat/invoice-zugferd';

tenantBilling: {
    // … contractFreeze as above
    chargeJournal: {
        ledgerRepository: persistence.entitlement!.subscriberLedgerRepository!,
        invoices: {
            invoiceRepository: persistence.entitlement!.subscriptionInvoiceRepository!,
            renderer: zugferdInvoiceRenderer(),
            archive: persistence.entitlement!.subscriptionInvoiceArchive!,
            mail: new YourInvoiceMail(), // InvoiceMailPort
            // Every contract is confirmed; the record and the archive come from the bundle.
            confirmations: { renderer: contractConfirmationRenderer() },
            // Where config/saas.yaml names payments: the invoices are collected.
            collections: persistence.entitlement!.invoiceCollectionRepository!,
        },
    },
},
```

The start refuses the wiring without the `invoicing` block, the block without the wiring where tenant
billing is configured, either without a tax adapter, an issuer or the record of the applied
settings, the wiring without a renderer, an archive or a mail, without the confirmations' renderer,
record or archive, an archive of either that would let a file it keeps be changed, either without
the installation's mark (`subscriptionEnds.deletion.marks`, which `SaaSiCatModule` binds from
`persistence.core.installationMark`), a mark whose operation is not the one the documents already
issued recorded (`SC-AUD-023`), and a `numberPrefix` other than the one the invoices already issued
carry (`SC-PRIC-024`). The prefix is letters and digits; the number puts the year and the sequence
behind it, each after a hyphen.

`SaaSiCatModule` composes all of that. An application that wires `TenantBillingModule` itself
registers `SettingsModule` from `@saasicat/nest` with `global: true`, so that the invoice run reaches
the record, and adds `IssuerIdentityInspector` and `IssuerIdentityCheck` from
`@saasicat/nest/platform` beside it: the record keeps the issuer, and only that check refuses a start
whose file names another legal entity, which would otherwise number on in this range.

`SubscriptionInvoiceService.issueDue(now)` issues what is owed, `InvoiceDocumentService.archiveDue(now)`
renders and archives the documents of the invoices issued, and `InvoiceDocumentService.deliverDue()`
mails the ones archived; `ContractConfirmationService.archiveDue(now)` and `deliverDue()` do the same
for the contracts' confirmations. The platform runs them in that order every quarter of an hour,
which needs `ScheduleModule` in your application. With `invoices.includeCron: false` the platform
leaves them to your own scheduler, which calls all of them: an invoice is mailed only once its
document is archived, and a confirmation once it is archived. Each invoice is put together from what
holds on its issue date:

- **the subscriber** as its record stands, with its customer number;
- **the issuer** of the contract its charges belong to — the file's, address and all, while the file
  names the entity the contract was concluded with or a correction of it the operator declared
  (`SC-PRIC-092`); the contract's own copy otherwise;
- **the footer** `invoicing.footer` names, copied as it stands — where the invoice names the file's
  issuer; an invoice naming the contract's copy of another entity carries none (`SC-PRIC-093`);
- **the treatment** the tax adapter decides for the subscriber now (`SC-PRIC-043`) and for the issuer
  the invoice names, recorded with the adapter's name and version, and **the tax** by the adapter's
  rule, once per rate (`SC-PRIC-041`);
- **its days** in the installation's `timeZone`: the issue date, each line's period, and the due
  date, the issue date plus `paymentTermDays` (`SC-PRIC-045`, `SC-PRIC-046`);
- **how it is paid**: the subscriber's payment method in use, where `config/saas.yaml` names
  `payments`. An invoice collected by SEPA direct debit announces the amount, the day it is
  collected from — the issue date plus `directDebitLeadDays`, fourteen unless set — and the mandate
  reference, and falls due on that day rather than after the payment term (`SC-PRIC-028`). Set the
  lead time to what the mandate your subscribers accepted provides for; the one Stripe shows provides
  for two days. An invoice that asks for nothing and one of a subscriber without a payment method
  are not collected; one of a direct debit whose gateway never named its mandate reference waits, as
  `SUBSCRIPTION_INVOICE_MANDATE_MISSING`, until the payment method is replaced;
- **its lines** in the order of the contract's lines, each naming its charge and its contract line
  (`SC-AUD-013`) and titled as the contract line is, or, where a part of a discount is over, as what
  still came off (`SC-PRIC-140`).

A billing period whose charges are all zero issues no invoice; a charge of zero beside one that is
not stays on its invoice (`SC-PRIC-048`). The adapter checks the content before the number is drawn
(`SC-PRIC-027`), and the store draws it in the transaction that writes the invoice, so an invoice
that is refused or fails leaves no gap.

An invoice that cannot be issued yet waits, and its charges with it: a subscriber whose invoice
address has gaps (`SC-PRIC-032`), one the adapter supports no treatment for, a contract whose
parties a migration copied or that names no issuer, or content the adapter finds missing. Each run
logs it, and the audit log records it once per process as `SUBSCRIPTION_INVOICE_HELD` by the actor
`job:platform:subscription-invoices`, with the refusal's code and what it names. Once what held it
is put right, the next run issues it under the next number. A contract without confirmed parties is
the exception: nothing recorded later puts it right, so its charges stay held, and the log names it
once per process as well.

**The first run invoices every charge the journal holds.** Nothing limits it to the charges recorded
after invoicing was switched on: every charge that stands on no invoice is invoiced, grouped as
above, each group under the next number and with the day of the run as its issue date, however long
ago its period was — except where it is held, as above. An installation that wants a clean start
switches invoicing on in the same release as the charge journal, before the journal records a
charge. Where the journal already holds charges that are not to be invoiced, the platform has no way
to mark them as settled: only where they are test data, empty `subscriber_ledger_entries` before the
first run. The next run then charges the period each subscription is in and nothing before it
([the subscriber's account](#the-subscribers-account)), and the first invoices carry that.

### What the operator's side needs

Every operator route and page about invoicing is mounted only where `adminResources` is on, beside
what each needs of tenant billing, and the manifest announces it only there:

- **an invoice's document and its cancellation, the register of every invoice and its export**
  (`invoices.read`, `invoices.cancel`), where `chargeJournal.invoices` is wired; **a subscriber's
  contracts and the contract register** (`contracts.read`), where its `confirmations` are wired too;
- **a subscriber's account** (`charges.read`), where the charge journal is kept;
- **which subscriptions run without a contract** (`subscriptions.withoutContract`), where
  `contractFreeze` is wired ([what to do about one](#a-subscription-that-runs-without-a-contract));
- **its credits and their payout, the open items and the cases to reconcile** (`credits.read`,
  `payments.read`, `reconciliation.read`), where invoices are collected and their payments recorded,
  and **the write-off of what an invoice still owes** (`invoices.write-off`) where invoices are
  issued there too;
- **the subscribers page and each subscriber's record** (`subscribers.read`), where subscribers are
  kept.

Without `adminResources` the tenant's routes and the runs that issue, archive, mail and collect work
as described here, and the operator has none of these pages. `adminResources` also mounts the
administration's generic controller: `GET admin/tenants`, `GET admin/tenants/:slug` with its suspend
and reactivate, `GET admin/users`, `GET admin/audit` and `GET admin/subscriptions`. An application
that keeps tenant, user, audit or subscription routes of its own at those paths turns the option on
without it — `adminResources: { includeController: false }` — and keeps every route of its own
(`SC-ADM-057`). The pages above are mounted all the same, and `GET admin/tenants/:slug/subscriber`
with them. Of the application they need no more than an `AdminTenantLookupPort` as
`adminResources.resources`: `getTenantDetail(slug)`, which the subscriber of a tenant is found
through, and `findTenantsByIds(ids)`, which the contract register, the subscribers page and each
subscriber's record name their tenants by. Without either that port or `persistence.adminResources`
the start is refused, naming both methods. See
[route collisions abort the boot](integrate-into-an-existing-app.md#step-4--route-collisions-abort-the-boot).

### Its document, the archive and the mail

Once issued, an invoice goes through five steps. One that cannot go on yet waits, and every run
after tries it again:

1. **Rendered** by the `InvoiceRenderer` you pass from what the invoice records and nothing else: the
   same invoice renders the same bytes every time, and whatever a renderer would take from the clock,
   such as a PDF's creation date, it takes from `issuedAt`. `zugferdInvoiceRenderer()` from
   `@saasicat/invoice-zugferd` writes ZUGFeRD in the EN 16931 profile, labelled in German with
   English beside it, and CI checks its output with the format's own validators (`SC-PRIC-078`); it
   takes a font of yours as `fonts: { regular, bold }`. An invoice issued in a test operation
   records it (`SubscriptionInvoiceRecord.testOperation`), and the shipped renderer marks it on
   every page (`SC-AUD-024`,
   [a test installation](#a-test-installation-marks-every-document-it-issues)). **A renderer of
   your own** reads the same field and prints the same: the title `TEST_OPERATION_TITLE.invoice`
   from `@saasicat/core`, or `.cancellation` for a cancellation invoice, on the first page and at
   the head of every page after it and as the PDF's title, and `TEST_OPERATION_NOTICE.invoice`
   under the title, at the foot of every page and as the first note of the XML (BT-22), before any
   other and without a subject code. An invoice issued live prints none of it.
2. **Checked** by the tax adapter against the format its law requires (`SC-PRIC-042`) — for
   `@saasicat/tax-de`, ZUGFeRD in the EN 16931 profile, whose XML states what the invoice records,
   the notice of a test operation as its first note included, and an invoice issued live states it
   in no note. The adapter reads the XML, not the page: what the page of a renderer of your own
   says is yours to check. A file it refuses is not archived: the invoice keeps its number and
   waits, and the audit log records `SUBSCRIPTION_INVOICE_DOCUMENT_HELD` with
   `SUBSCRIPTION_INVOICE_DOCUMENT_REFUSED` and what the adapter found missing.
3. **Recorded**: the file's SHA-256 is written with the invoice before the file is archived
   (`SC-AUD-019`).
4. **Archived** by the `InvoiceArchivePort`. Until the archive confirms, the invoice is neither mailed
   nor offered for download, and the next run repeats the attempt under the same number
   (`SC-PRIC-033`). A file the archive already holds for the invoice is the one it was issued as,
   and the record follows it. Where the archive holds none, nothing has been handed out, so a
   rendering that differs from the recorded one — your renderer was updated in between — takes its
   place, and the audit log records `SUBSCRIPTION_INVOICE_DOCUMENT_RERENDERED` with both checksums
   before it does.
5. **Mailed** by your `InvoiceMailPort` to the invoice email on the subscriber's record — or, for a
   cancellation invoice and its replacement, to the address given with the cancellation, where one
   was —, with the archived file attached (`SC-PRIC-094`). Your application words the message — in
   the subscriber's language, with a link to the tenant's sign-in rather than to the file, and,
   where `mail.invoice.testOperation` is `true`, saying that the file is a test invoice — and sends
   it. A run claims an invoice before it hands it over, so of several instances one sends it. A
   subscriber without an invoice email waits, recorded as `SUBSCRIPTION_INVOICE_DELIVERY_HELD` with
   `SUBSCRIPTION_INVOICE_NO_INVOICE_EMAIL`; a message your port rejects is recorded as
   `SUBSCRIPTION_INVOICE_DELIVERY_FAILED` with its reason, and the next run tries again. The invoice
   stays issued either way.

Each of these is logged on every run and recorded in the audit log once per process, by the actor
`job:platform:subscription-invoices`. A renderer that has not answered within a minute counts as
failed; a mail that has not keeps its invoice claimed until the answer comes, and records it then.
Neither holds up the other invoices.

**The archive** the persistence bundle binds is the database:
`persistence.entitlement.subscriptionInvoiceArchive` keeps each file in
`subscription_invoice_archive`, whose triggers refuse every update, delete and truncate
(`SC-AUD-014`). `db push` cannot create triggers, which is why the migration runs after it; the start
refuses invoices beside an archive whose triggers are missing or disabled, and names them. An archive
of your own — object storage with a retention lock, say — implements `InvoiceArchivePort`, whose
`protectionProblem()` says what would let it change a document it keeps.

**Keeping the documents is the operator's duty.** In Germany an invoice is kept for 8 years from the
end of the calendar year it was issued in (§ 14b UStG, § 147 AO), unaltered and readable throughout,
in Germany or, electronically, in another member state of the European Union, and the operator
documents how in its procedure documentation (GoBD) —
[The invoicing procedure](../explanation/invoicing-procedure.md) describes what SaaSiCat does in each
step and what is the installation's own. The database archive keeps what it is given for
as long as the database does: include `subscription_invoice_archive` in every backup, and restore it
whole.

**The operator downloads** an invoice's archived file at `GET admin/invoices/:id/document`, behind
the administration's guards, and the manifest announces it as `invoices.read`. The route answers the
archived file, checked against the recorded checksum, never a new rendering. A file that no longer
matches is not handed out: it is answered `409` with `SUBSCRIPTION_INVOICE_DOCUMENT_MISMATCH` and
recorded in the audit log under that action; an invoice still waiting for its document is answered
`409` with `SUBSCRIPTION_INVOICE_DOCUMENT_NOT_ARCHIVED`. An application that wires
`TenantBillingModule` itself mounts the route with
`InvoiceDocumentModule.forRoot({ guards, imports })` from `@saasicat/nest/billing`, importing the
tenant billing module it built.

**The tenant reads its invoices** at `GET /billing/invoices`, fifty a page and the newest first,
`?after=` the last of the page before — every invoice of the subscriber its tenant belongs to, an
earlier tenant's joined into it included (`SC-PRIC-097`), each with its number, issue date, service
period, due date, total, issuer, the invoices it is linked to by a cancellation and where its
payment stands (`SC-ADM-067`'s rule), whether it was issued in a test operation (`testOperation`),
and whether its document is archived; an invoice is listed before its document is, and its download
is offered once it is. It downloads one at `GET /billing/invoices/:id/document`, the archived file
as the operator's route hands it out. Its contract confirmations are at `GET /billing/contracts`,
and one at `GET /billing/contracts/:id/confirmation`. All four sit behind `tenantBilling.authGuards`
and the billing permission (`tenantBilling.billingPermissionGuards`), and are mounted where invoices
are issued. The same guards are asked once more from `GET /billing/access` (`SC-ADM-056`), for every
user of an open page, once a minute, to decide whether the answer names the invoices: they must
decide from the request alone, not from metadata on the handler, since that route requires none;
refusing is returning `false` or throwing a 401 or 403, which there means the user does not hold the
permission and is not refused, and any other throw fails that read. A guard that writes every
refusal to an audit writes one per user and minute there. The subscriber is the session's tenant's:
an invoice or a contract of another subscriber is answered `404` like one that does not exist. An
earlier tenant's invoices keep that tenant's id after a join, so the reads run inside
`RlsBypassPort`, by the subscriber's id alone — the one read of a tenant's that reaches another
tenant's rows (`SC-SEC-022`).

**The tenant reads its account** at `GET /billing/account`, beside the invoices and behind the same
guards: per currency, what the subscriber's invoices still owe and of that what is overdue, and
beside it the credit to be refunded, never set off against each other (`SC-PRIC-049`). It is added
up from the standings the invoice list shows, so the two agree; a charge on no invoice yet is not
in it. Beside the balances it answers `directDebitCollectedOn`: the day a direct debit announced
today is collected on, the lead time `invoicing.directDebitLeadDays` sets after today in the
installation's zone, which is what paying now by direct debit waits for.

**The tenant pays what is open now** at `POST /billing/account/pay`, behind the same guards
(`SC-PRIC-128`): every invoice that still owes something and was handed to the subscriber is
collected at once with the payment method in use — a card charged now, a direct debit announced and
collected the lead time after. An invoice whose collection is on its way is left to it, one that can
still be paid on a page opened for it at the gateway is left to that page, a direct debit already
announced with the payment method in use keeps the day the subscriber was told, and a payment method
a payment was taken back on collects nothing again (`SC-PRIC-129`). The answer,
`TenantPaymentStarted`, counts what was set going and what was left alone — `payableOnPage`, the
invoices with a page open —, so a page can say what follows. A payment method
the subscriber confirms in the gateway's form collects what is open too, but as each invoice says:
from the day it named, or at once where that day has passed (`SC-PRIC-127`).
`InvoiceCollectionService` registers with `SubscriberPaymentMethodService` at the start, and is
told of each confirmation once it is recorded; what that does not reach — a collection that failed,
an invoice handed to the mail only later — the quarter-hourly run takes up, since it reads an
invoice issued without a payment method as due once one is in use and the invoice still owes
something. The shipped `TenantAccountCard` offers the button
where something is open; a page of your own calls `useTenantAccount().payNow()`.

### The confirmation of each contract

Every contract written since confirmations exist gives its subscriber a confirmation to keep
(`SC-AUD-016`): the parties, the plan and the add-ons with their prices, rhythm and minimum term,
what the contract costs per billing period with its tax and the treatment's note, its start, the
notice period and the version of the terms it was concluded under. It states the whole contract in
force — a changed contract is confirmed whole again, by the confirmation of the contract written for
the change —, has no number of its own and names the contract and the day it was written. A contract
written before is due none: the repositories write `confirmationDue` on every contract they create,
and the column `db push` adds is false on the contracts already there. A contract replaced before it
began is due none either (`SC-BUN-108`): the repositories set `confirmationDue` to false with its
end, and one already archived is not mailed any more.

It goes the way of an invoice's document — rendered, its checksum recorded, archived write-once,
mailed once under a claim — in the same quarter-hourly run, by the actor
`job:platform:contract-confirmations`:

1. **Rendered** by the `ContractConfirmationRenderer` you pass as
   `invoices.confirmations.renderer` from what the contract records, the footer lines of
   `invoicing.footer` where the contract names the file's issuer, and the installation's
   `timeZone`, the same bytes every time. `contractConfirmationRenderer()` from
   `@saasicat/invoice-zugferd` writes a PDF on the letter the invoices are printed on, labelled in
   German with English beside it. `ContractToConfirm.testOperation` says whether the confirmation is
   made in a test operation: as the installation's mark says when it is first rendered, which its
   record keeps from then on, so every later rendering and its mail say the same — a contract
   written before the installation was marked is confirmed as the mark says on the day its
   confirmation is first made. The shipped renderer then titles it
   `TEST_OPERATION_TITLE.confirmation` and prints `TEST_OPERATION_NOTICE.confirmation` under the
   title and at the foot of every page. **A renderer of your own** prints the same; nothing checks
   its page, since a confirmation is a plain PDF with no XML. A contract whose parties a migration
   copied or that names no issuer is never confirmed, recorded as `CONTRACT_CONFIRMATION_HELD` with
   `CONTRACT_CONFIRMATION_PARTIES_UNCONFIRMED` and logged once per process. One whose terms the
   archive does not hold waits until it does, with `CONTRACT_CONFIRMATION_TERMS_NOT_ARCHIVED`.
2. **Archived**: `persistence.entitlement.contractConfirmationArchive` keeps each file in
   `contract_confirmation_archive`, whose triggers refuse every update, delete and truncate; the
   start refuses invoicing beside an archive whose triggers are missing or disabled. A renderer
   updated before the file was archived replaces the recorded rendering, recorded as
   `CONTRACT_CONFIRMATION_RERENDERED`.
3. **Mailed** through
   `InvoiceMailPort.deliverConfirmation({ contract, to, testOperation, documents })` to the invoice
   email on the subscriber's record, with the archived confirmation and the terms of the version the
   contract records as `documents`; `testOperation` is the one its record keeps, for the message to
   say so. A subscriber without an invoice email waits
   (`CONTRACT_CONFIRMATION_DELIVERY_HELD`); a message your port rejects is recorded as
   `CONTRACT_CONFIRMATION_DELIVERY_FAILED`, and the next run tries again.

**The operator downloads** a contract's archived confirmation at
`GET admin/contracts/:id/confirmation`, behind the administration's guards, checked against the
recorded checksum: a file that no longer matches is answered `409` with
`CONTRACT_CONFIRMATION_MISMATCH` and recorded under that action, and a contract with none archived
`409` with `CONTRACT_CONFIRMATION_NOT_ARCHIVED`. **The operator reads** a subscriber's contracts at
`GET admin/subscribers/:id/contracts` — in force, superseded and ended, whichever tenant each was
for, the newest first — each with
its start, its rhythm and price, the version of the terms and the notice period it records, and where
its confirmation stands: `not-due` for a contract written before confirmations, `being-made` while
it is not archived — a held one among them, which the audit log says why —, `awaiting-mail` once
archived, `sent` once the mail took it. Each also names what it changed against the contract in
force before it for the same tenant, read from the two as they were frozen. **One contract**, at
`GET admin/subscribers/:id/contracts/:contractId`, is answered as it was frozen — its lines with
where each one's plan or add-on stands in today's catalogue, the invoices issued under it, and
whether its archived confirmation still matches its checksum, checked by reading the file. A
contract that is another subscriber's is answered `404` with `SUBSCRIPTION_CONTRACT_NOT_FOUND`
(`SC-ADM-041`). Where a line came from is asked of the catalogue's own plan and bundle
repositories, by the key the line froze; there is nothing to wire for it. The manifest announces
all three routes as `contracts.read`. Keep `contract_confirmation_archive` in every backup, for as
long as the contracts it confirms are kept.

### The register of every invoice

Wherever invoices are issued and `adminResources` is on
([what the operator's side needs](#what-the-operators-side-needs)), the administration's standard
page `invoices` lists every invoice of
the months the operator picks — the current month in the installation's time zone where none is, at
most twelve at a time — by issue date and then number, whichever subscriber and tenant each was for,
each with what it corrects, what cancelled it, the subscriber it names and whether its document is
archived (`SC-ADM-042`). One issued in a test operation is marked "Test", there and on
every other list of invoices and confirmations the operator and the tenant read
(`SC-UI-029`). Beside the list stand the sums per month, currency, tax treatment and rate,
and over the whole span, a cancellation invoice counting with its own sign in the month it was
issued: the figures a tax advisor asks for, without opening one record after another.

- **The page**, `GET admin/invoices?from=YYYY-MM&until=YYYY-MM`, answers fifty invoices and `next`,
  the invoice the following page continues after (`after=`). Each invoice carries its `writeOffs`
  as the subscriber's record lists them, so the page offers no cancellation of one of which
  something stands written off ([Writing off an invoice](#writing-off-an-invoice)).
- **The sums**, `GET admin/invoice-totals?from=YYYY-MM&until=YYYY-MM`, answer each month and the
  span, per currency, treatment and rate. Months reversed or more than twelve are refused with
  `422` and `SUBSCRIPTION_INVOICE_REGISTER_RANGE_REVERSED` or
  `SUBSCRIPTION_INVOICE_REGISTER_RANGE_TOO_LONG`.

Both are served and announced as the invoices' documents are, under `invoices.read`, and read past
the tenants' row-level policy like every operator route. They read the invoice repository's
`listIssued` and `listIssuedAmounts`, which the shipped adapters implement and the persistence
contract holds, and the page `listWriteOffs` of the payment repository where payments are recorded.

### The export for a tax advisor

The same months are handed to a tax advisor as one ZIP, as of a moment (`SC-ADM-043`,
`SC-ADM-068`): the invoices issued by then, their lines with tax treatment and rate, and the
settlements and the entries of what was written off or taken back (`SC-PRIC-125`) recorded against
each by then, after the months ended too, each with the moment it was recorded. A later moment shows
what was recorded since beside it — a payment confirmed, an invoice written off or cancelled after
the months ended —, and the same moment shows the same rows every time.

- **From the invoices page**, the "Export" button asks for the moment, a day and time on the
  installation's clock, and the language of the tables, and downloads the archive.
- **Over HTTP**, `GET admin/invoice-export?from=YYYY-MM&until=YYYY-MM&asOf=…&locale=de|en`.
- **From the command line**, `<app> invoices export --from 2026-01 --until 2026-12 --as-of
2027-01-15T10:00 --locale de --out ./handover` (see
  [Extend your CLI](extend-your-cli.md)).

The moment is at most five minutes before the request, and that where none is given: a store stamps
what it records when its transaction began, so a moment any later could still gain a row from a
transaction under way, and the export would not repeat. A later one is refused with `422` and
`SUBSCRIPTION_INVOICE_EXPORT_AS_OF_TOO_LATE`, naming the latest one it may be; the months are
refused as the register refuses them. A time the clock shows twice, the night it goes back, is its
first showing — the moment asked for and the latest one alike, so the moment the manifest names, asked
for again, is the same instant; a time the clock skips is the moment it jumps to.

The archive holds `invoices.csv`, `lines.csv`, `settlements.csv` and `write-offs.csv`, `export.json`
with the same rows, and last `manifest.json`, which names the months, the moment, the time zone, the
language, how many rows each table holds and the size and SHA-256 of every file before it.
`export.json` and the manifest follow `invoice-export.schema.json` in `@saasicat/spec`; each invoice
names the operation it was issued in, `test` or `live`, in the column after its kind, so that a tax
advisor can tell a test invoice, which is no invoice for VAT purposes, from a real one. The CSV is
UTF-8 with a byte order mark and CRLF line endings; `de` separates by `;` with a decimal comma, `en`
by `,` with a decimal point, and a text cell a spreadsheet would read as a formula is prefixed with
`'`. The files are stored, not compressed, and dated the moment the export is as of, so the same
months as of the same moment in the same language are the same bytes: two hand-overs are compared by
the archive's SHA-256. The audit log records each export under the operator with the months, the
moment and that SHA-256 (`SUBSCRIPTION_INVOICES_EXPORTED`) before the archive is handed over, and
where the log cannot record it the route answers with that failure instead of the archive. It is a
read, so it asks for no second factor.

`write-offs.csv` holds its header and a row per entry, and only its header where nothing was written
off: `entryId`; the invoice, by `invoiceId` and `invoiceNumber`; `kind`, where `WRITE_OFF` stops
pursuing `amount` of the invoice and `TAKEN_BACK` pursues it again; `amount` in the invoice's
`currency`; the installation's `day` it was written on and `recordedAt`; the operator's `reason` for
a write-off; and for a taking back its `occasion`, `PAID` with the `settlementId` of the money that
went beyond what the invoice still owed, as `settlements.csv` names it, or `JOINED` with the
`joinId` of the join that gave the subscriber a live tenant again. Who wrote an entry is the audit
log's, not the export's. The invoice itself stays as it was issued: whether and when its tax is
corrected is the bookkeeping's to decide, and the occasion tells it whether money came in (`PAID`)
or the customer only returned (`JOINED`).

It is served and announced as the register is, and reads past the tenants' row-level policy. It
reads the invoice repository's `listIssued`, `listCancellations` and `findDocuments` and the payment
repository's `listSettlements` and `listWriteOffs`, a read each per page of invoices, which the
shipped adapters implement and the persistence contract holds.

### The open items

Wherever the payments of collected invoices are recorded and `adminResources` is on, the
administration's standard page
`openItems` lists what subscribers still owe and what they are still owed, across every tenant,
deleted ones included (`SC-ADM-066`): the invoices whose gross less what is settled against them and
less what stands written off of them is above zero, the oldest due date first, each with the days it
is overdue, how it is paid and how its latest collection attempt ended; the credits the operator
still owes, each paid out from its row with the second factor, as from the subscriber's record; and
per currency what is owed, of it what is overdue, and what the credits hold.

- **The invoices**, `GET admin/open-items?overdue=true&after=…`, answer fifty and `next`;
  `overdue=true` keeps those due before today, in the installation's time zone.
- **The credits**, `GET admin/open-credits?after=…`, answer fifty and `next`; a payout is recorded at
  `POST admin/subscribers/:id/credits/:creditId/payouts`, as from the record.
- **The totals**, `GET admin/open-item-totals`.

All three are served and announced where the credits and the cases to reconcile are, under
`payments.read`. What an invoice owes and what a credit holds are read in SQL by the rule
`owedByInvoice` and `openOfCredit` compute — the signs passed as parameters from `@saasicat/core` —,
so nothing is stored beside the settlements and the credit entries; the persistence contract holds
both adapters to the rule after every scenario it runs.

### The contract register

Wherever a subscriber's contracts are served beside the invoices, the administration's standard
page `contracts` lists every contract of the installation, a former subscriber's and a deleted
tenant's included (`SC-ADM-045`, `SC-ADM-046`): the latest start first, narrowed to where the
contracts stand on a day in the installation's time zone, each leading into its subscriber's record
with that contract open.

- **The page**, `GET admin/contracts?state=…&day=…&after=…`, answers fifty and `next`. `state` is
  `in-force` (the default), `ended`, `scheduled`, `never-in-force` or `all`; `day` is the day every
  standing is read on, today where none is given.
- **The record** opens the contract a link names: `/admin/subscribers/:id?contract=<id>`.

Served and announced where a subscriber's contracts are, under `contracts.read`. What a standing
means is `contractStandingOn` in `@saasicat/core`, and a store answers the moments
`contractRegisterWindowOf` gives it; the persistence contract checks after every scenario it runs
that each standing lists exactly the contracts their days put there.

### Cancelling an invoice

An issued invoice is never edited (`SC-PRIC-143`): the operator cancels it, and the platform writes
a cancellation invoice that reverses it and asks for nothing, and a replacement for its charges under
a new number, with what was paid for it moved onto the replacement or, where the replacement does
not take it, credited for the operator to refund. The next run archives and mails both like any
invoice.

- **The invoice's lines**, `GET admin/invoices/:invoiceId`, answer the invoice with
  each line as its document states it, what its charge stands at — an earlier cancellation's
  correction included — and whether a cancellation may name it as not owed, or owed in part
  (`correctable`). A cancellation accepts exactly the lines this offers (`SC-ADM-035`).
- **The preview**, `POST admin/invoices/:invoiceId/cancellation/preview`, answers what
  the cancellation would write and writes nothing; show it in the confirmation (`SC-UI-017`), and
  send its `digest` back with the cancellation as `previewDigest`. A payment that arrives in
  between, or a correction of the subscriber's legal identity, then refuses the cancellation with
  `SUBSCRIPTION_INVOICE_CANCELLATION_PREVIEW_CHANGED` and the new preview, rather than writing what
  nobody confirmed. Its `accountMoves` name what else of the account the cancellation moves — see
  [below](#what-else-a-cancellation-moves).
- **The cancellation**, `POST admin/invoices/:invoiceId/cancellation`, asks for the
  second factor (`x-mfa-code`). Both take `reason` — one line of at most
  `INVOICE_CANCELLATION_REASON_MAX_LENGTH` characters, which both invoices name —, `lines`, each
  `{ position, owed }` of a line not owed in full with what is still owed of it, net,
  `corrections` of the subscriber's details the replacement names, and `deliverTo`, required
  where the subscriber's record holds no invoice email. The cancellation judges the reason and
  the address itself, behind a pipe as without one, and refuses them with
  `422 SUBSCRIPTION_INVOICE_CANCELLATION_REASON_INVALID` and
  `422 SUBSCRIPTION_INVOICE_DELIVERY_ADDRESS_INVALID` (`SC-ADM-059`). Each line named is
  lowered by a counter-entry with the reason, each discount that reduced it follows in the share it
  fell — a feature withdrawal's reduction keeps its amount as far as what is left covers it
  (`SC-PRIC-143`) —, and the preview's `lines` say what each charge line stands at and becomes, in
  the invoice's currency. Both invoices and the
  replacement's collection notices go there, one address for all of it; nothing is written back
  onto the record (`SC-PRIC-094`). The manifest announces both routes as `invoices.cancel`, and
  the audit log records `SUBSCRIPTION_INVOICE_CANCELLED` with the reason, which lines moved from
  what to what, what else moved in the account, which details were corrected and whether an address
  was given. `CancelInvoiceDto`
  carries a decorator on every field, `lines` included, so a `ValidationPipe` with `whitelist` keeps
  them.
- **In the subscriber's record** of the shipped administration, each invoice says what it corrects and
  which cancellation invoice cancelled it, and one that stands offers the cancellation in two steps
  — what the operator gives, each line owed, not owed or owed in part among it, then the preview
  with the lines that move, the replacement's lines and what else of the account moves, confirmed
  with the second factor (`SC-ADM-040`, `SC-ADM-035`). Nothing to wire beyond the routes.
- **From the command line**, `<app> invoices cancel --invoice <number> --reason "…"` shows the same
  and writes nothing — the number names one invoice across the installation, so an invoice of a
  tenant deleted since is cancelled the same way, and `--tenant <slug>` beside it refuses an invoice
  issued for another tenant; `--line 2=not-owed` or `--line 2=24.50` names a line by its
  position on the document; `--apply` cancels, with the second factor and, against
  production, a confirmation, and says what it took over as paid and credited and what else it moved
  in the account — it sends no `previewDigest`, so that is what was written
  ([Extend your CLI](extend-your-cli.md)).

The replacement names the legal entity and the subscriber of the invoice it replaces, with the
corrections given. It is a letter of its own issue date: while `config/saas.yaml` names that entity,
it carries the address, the contact details and the footer the file names on that day
(`SC-PRIC-092`, `SC-PRIC-093`). Its tax is decided again for the parties it names, and its payment
term runs from its own issue date. A cancellation is refused for an invoice whose document is not
archived yet, one cancelled already, a cancellation invoice and one that states a credit; each
refusal is in the [error codes](../reference/error-codes.md). An application that wires
`TenantBillingModule` itself mounts the routes with
`InvoiceCancellationModule.forRoot({ guards, imports })` from `@saasicat/nest/billing`, importing
its admin resources module and the tenant billing module it built.

#### What else a cancellation moves

The rest of a period may stand on another invoice than the period itself: credited when the
subscription or an add-on ended at once, or set off against the year an upgrade opened. A
cancellation that lowers what the period costs lowers that rest with it, in its own transaction, and
needs no later run — after an end none may come (`SC-PRIC-136`). A month at 49 ended on 20 April is
credited 17.97 for its eleven unused days:

| what the operator then says of the April invoice | taken back | credit that stays |
| ------------------------------------------------ | ---------- | ----------------- |
| nothing of it is owed                            | 17.97      | 0.00              |
| 29 of the 49 are owed                            | 7.33       | 10.64             |

Where a year at 990 replaced that month on 16 April, it was charged 965.50, the month's 24.50 set
off; with the month cancelled in full, the year asks for the 24.50 as well. The reductions of a
[withdrawn feature](#withdrawing-a-feature) move in the same step.

A discount may stand on another invoice as well. It stands with the contract it was agreed in: a
tenant with 20 off for three months that moves in the first from the plan at 49 to one at 99 has the
later months of the plan on the new contract's invoice and the 20 on the old one's. Cancel such a
month in full, and the 20 is taken back with it; say that 49.50 of the 99 is owed, and 10 of the 20
is (`SC-PRIC-143`).

Each move is an entry of its own in the journal, under the contract line of what it moves. A rest
moves with the origin `restTakenBack` where the subscriber was given too much and `credit` where too
little, its `sourceRef` naming the cancelled invoice and the entry it moves; a discount on another
invoice moves with the origin `reductionTakenBack` and a `sourceRef` of the same form; a reduction
moves as a run of the account moves it. The next invoice run issues them, everything under one
contract on one invoice, and collects that invoice like any other. An invoice that takes a rest back
is cancelled like any other too, line by line: say there that the amount is not owed, and it stays
waived. The credit itself stays the operator's to pay out and is never set off against that invoice
(`SC-PRIC-083`).

### Writing off an invoice

A cancellation says an invoice was wrong; an invoice its subscriber will not pay is right and cannot
be collected. Once the subscriber has no live tenant, the operator writes off what such an invoice
still owes (`SC-PRIC-125`, `SC-ADM-064`). The invoice stays as it was issued — the claim stands in
law, the operator only stops pursuing it —, and the write-off is an entry of its own in
`subscription_invoice_write_offs`, with the installation's day, the amount and the reason. An entry
is never changed or removed; what takes a write-off back is an entry too.

An invoice R-2026-00412 over 59.00, of which 20.00 was paid by direct debit:

| what happens                                     | owed after settlements | written off | still pursued |
| ------------------------------------------------ | ---------------------- | ----------- | ------------- |
| the operator writes it off                       | 39.00                  | 39.00       | 0.00          |
| the bank takes the 20.00 back                    | 59.00                  | 39.00       | 20.00         |
| the operator writes off what the reversal opened | 59.00                  | 59.00       | 0.00          |
| the gateway gives the 20.00 back                 | 39.00                  | 39.00       | 0.00          |
| the customer returns and is joined               | 39.00                  | 0.00        | 39.00         |

What is still pursued is what every list reads that asks what an invoice owes: it is not collected,
not offered for payment, not among the open items (`SC-ADM-066`), not overdue, and keeps no claim
on the subscriber's data (`SC-PRIV-032`), so the next quarter-hourly run may reduce the subscriber
([What the subscriber keeps afterwards](#what-the-subscriber-keeps-afterwards)). A reversal of a
payment made before the write-off opens again what it took back, and that is owed, collected and,
where it is not paid either, written off by an entry of its own.

Two things take a write-off back, each by an entry `TAKEN_BACK` with its day and its `occasion`:

- **Money the gateway brings for the invoice** (`PAID`): a late payment, a reversal it gives back.
  It settles the invoice as far as the invoice owes, and what it brings beyond what is still pursued
  takes that much of the write-off back, never more than stands written off; only what goes beyond
  what the invoice owes becomes a credit. The audit log records
  `SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK` with the settlement.
- **The customer's return** (`JOINED`): the join of its new subscriber into the one it had takes back
  all that stands written off, unless the operator keeps it so
  ([Joining a returning customer's subscriber](#joining-a-returning-customers-subscriber)). Where
  joins are off, the returning customer is a new subscriber and nothing is taken back.

No route takes a write-off back by hand.

- **The record**, `GET admin/subscribers/:id/payments`, answers each invoice's `owed` as what is
  still pursued — the amount a write-off is confirmed against — and its `writeOffs`, each entry
  with `kind`, `amount`, `day`, `reason` and `occasion`, the earliest first. Its `payment` reads
  `{ kind: 'written-off', on, amount }` where nothing else of it is still owed.
- **The tenant's list**, `GET billing/invoices`, reads the same invoice as
  `{ kind: 'nothing-to-pay' }`, with no amount, no day and no reason, and nowhere the words
  "written off": the claim stands in law, and an operator who stops pursuing it explains no waiver
  to the customer. The shipped list says "There is nothing to pay for this invoice"; a page of your
  own built from the answer cannot say more, because the answer holds no more.
- **The write-off**, `POST admin/invoices/:invoiceId/write-off`, asks for the second factor
  (`x-mfa-code`) and takes `reason` — one line of at most `INVOICE_WRITE_OFF_REASON_MAX_LENGTH`
  characters, judged as a cancellation's is — and `shownOwed`, what the record
  showed the invoice owes. It judges both itself, behind a pipe as without one; `WriteOffInvoiceDto`
  declares both fields, so a `ValidationPipe` with `whitelist` keeps them. It takes the turn of the
  subscriber's account and of the invoice's chain, as a cancellation does, and withdraws a
  collection of the chain that was only planned. The answer names the invoice, the entry and how
  many planned collections were withdrawn; the audit log records `SUBSCRIPTION_INVOICE_WRITTEN_OFF`
  with the number, the amount, the day, the reason and that count. The manifest announces the route
  as `invoices.write-off`, where invoices are issued and their payments recorded.
- **What refuses it**, each with a sentence in the [error codes](../reference/error-codes.md):
  `422 SUBSCRIPTION_INVOICE_WRITE_OFF_REASON_INVALID`; and with `409`, in this order,
  `SUBSCRIPTION_INVOICE_OWES_NOTHING` for an invoice paid, cancelled, a cancellation invoice, one
  that states a credit or one written off for all it owes,
  `SUBSCRIPTION_INVOICE_WRITE_OFF_DELETION_UNDER_WAY` while the deletion of one of the subscriber's
  tenants has begun or is held, `SUBSCRIPTION_INVOICE_WRITE_OFF_TENANT_LIVE` while a tenant of the
  subscriber lives, `SUBSCRIPTION_INVOICE_WRITE_OFF_COLLECTION_UNDER_WAY` while a collection of the
  invoice, or of one it replaced, is on its way at the gateway,
  `SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_PAYMENT_UNDER_WAY` while a payment made on a page of one of
  these invoices is on its way, `SUBSCRIPTION_INVOICE_WRITE_OFF_LINK_USABLE` while a payment link of
  the invoice whose mail was handed on can be used, `params.through` naming its last day,
  `SUBSCRIPTION_INVOICE_WRITE_OFF_PAGE_OPEN` while a page of one of these invoices can be paid on,
  `params.until` naming the moment to try again, and
  `SUBSCRIPTION_INVOICE_WRITE_OFF_AMOUNT_MOVED` with `params.owed`, an amount of `params.currency`
  (`moneyParams`, `SC-UI-033`), where a payment, a reversal or a cancellation moved what it owes
  since it was shown. Nothing is written off then. Where the time of a page is over, the gateway is
  first asked what became of it; one that does not say refuses the write-off with
  `502 PAYMENT_GATEWAY_FAILED`, until the page has been over for seven days and counts as ended. The
  three codes about links and pages apply wherever `chargeJournal.invoices.paymentLinks` is wired: take
  the block `payments.invoicePaymentLink` out of the file, and a link already mailed leads nowhere any
  more, but keeps its invoice from being written off through its last day.
- **A cancellation** of an invoice of which something stands written off is refused with
  `409 SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF`, naming the amount and the day: whether its tax was
  corrected is the bookkeeping's, and a cancellation would correct it a second time. Cancel a wrong
  invoice before writing it off.
- **In the subscriber's record** of the shipped administration, each invoice lists its entries
  beside its payment, and one that still owes something offers the write-off while no tenant of
  the subscriber lives. The dialog names the amount, what holds afterwards and any credit the
  subscriber still holds open — a write-off does not offset it, and paying it out stays the
  operator's —, and asks for the reason and then the second factor. Where the amount moved, it
  shows what the invoice owes now and is confirmed against that. Nothing to wire beyond the route.
  There is no command for it: a write-off follows a deletion, one invoice at a time, from the
  record.

An application that wires `TenantBillingModule` itself mounts the route with
`InvoiceWriteOffModule.forRoot({ guards, imports })` from `@saasicat/nest/billing`, as it mounts the
cancellation's; `InvoiceWriteOffService` needs the transaction runner the contracts are written on
and refuses to start without it.

### Collecting an invoice

Where `config/saas.yaml` names `payments`, an invoice that announced how it is paid is collected
through the gateway account its payment method is held at, as the fourth step of the quarter-hourly
run — after it was mailed (`SC-PRIC-127`): by card at once, by direct debit from the collection date
it announced. Adopt `prisma-fragments/23-subscription-invoice-collection.prisma` with the
`collections` back-relation it names on `SubscriptionInvoice`, run
`sql/1.0-an-invoice-is-collected.postgres.sql` once before `db push`, and pass
`chargeJournal.invoices.collections`. What the subscriber is told about collecting is recorded with
the other notices, in `tenantBilling.notices.record`
([Notices to a tenant's administrators](#notices-to-a-tenants-administrators)). The start refuses
invoices that announce collections nothing makes, and collections without the payments that make
them. An application with a scheduler of its
own calls `InvoiceCollectionService.collectDue(now)` after `deliverDue()`: `now` names the day whose
invoices are due, while whether another run may take an attempt on is judged by the clock, which
stamps every hold.

- **One attempt open per invoice.** The first attempt is started in the invoice's turn and written
  as submitted, with everything its request carries, before the request leaves; every later one is
  planned first. The database holds an invoice to one attempt open — planned, or sent and not
  settled — and none after one succeeded, so of several instances one collects it (`SC-PRIC-034`,
  `SC-PRIC-036`).
- **A request whose answer was lost** stays submitted. Fifteen minutes later a run asks the gateway
  what became of it, under the key the request carried — `saasicat:collect:<invoice>:<attempt>` —
  and records that; only where the gateway holds nothing under the key is the same request sent
  again, which cannot charge twice. A direct debit on its way is asked about once an hour until the
  bank settles it.
- **As announced, or announced again.** Where the subscriber's payment method in use is another than
  the invoice named, the invoice is collected with that one: a card at once, a direct debit from the
  day a new announcement names. A direct debit whose invoice reached the subscriber less than
  `directDebitLeadDays` before its date is announced again too. The new announcement names the
  amount, the day and the mandate reference, and its day is fixed when it goes out:
  `directDebitLeadDays` after it, never earlier than planned. It leaves the invoice as issued
  (`SC-PRIC-028`). The audit log records each plan (`SUBSCRIPTION_INVOICE_COLLECTION_PLANNED`), each
  announcement (`…_ANNOUNCED`) and each plan withdrawn because its payment method was replaced
  before its day (`…_WITHDRAWN`). An invoice without a payment method in use, or whose direct debit
  names no mandate reference, waits (`…_WAITING` with `SUBSCRIPTION_INVOICE_NO_PAYMENT_METHOD` or
  `SUBSCRIPTION_INVOICE_MANDATE_MISSING`, once per process), and so does a direct debit announced
  again while the subscriber has not been told of the failure before it
  (`SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD`).
- **A failure** is recorded with its reason and the gateway's code, and the audit log records
  `SUBSCRIPTION_INVOICE_COLLECTION_FAILED` once (`SC-PRIC-101`). The subscriber is told, at their
  invoice email, with what follows. The platform tries again of its own only where that reaches the
  account by the invoice's due date: where the reason can pass — funds short, a refusal without a
  cause — the same card seven days after the failure, and a payment method the subscriber entered
  before the failure was learned, at once. A refused direct debit, learned after the day it was
  collected, is not announced again. Otherwise the subscriber starts it — paying now, or entering a
  payment method, which collects at once (`SC-PRIC-127`) —, and the notice says which helps and,
  where unpaid invoices hold tenants back, from which day the tenant is read-only until it is paid.

**What the subscriber is told** goes through `InvoiceMailPort.tell({ notice, to })`, beside
`deliver`: a `CollectionFailedNotice` — the invoice, the amount, the reason, and what follows, as
`next.action` `charged-again` with the day, `announced-again`, `pay-now` or `replace-payment-method`
—, a `CollectionAnnouncedNotice` with the amount, `collectOn`, the mandate reference and the
account's last four digits, or a `CollectionReversedNotice` — the invoice open again after a
reversal, what it owes, and `next.action` `collected-with-payment-method-in-use`, `pay-now` or
`replace-payment-method`. Its `paymentMethodType` is `null` where the payment was made on a page at
the gateway in a way SaaSiCat does not know: leave it out of the sentence then. `pay-now` means the
payment method in use can still pay it, which the subscriber starts in the billing area;
`replace-payment-method`, that it cannot. A failure and a reversal notice carry `readOnlyFrom`, the
day the tenant is read-only from until the invoice is paid, or `null` where what follows collects it
by its due date. Word them as you word the invoice — say the read-only day plainly; each is sent
once, and one the port rejects is tried again by the next run. A subscriber with a tenant and no
invoice email is told once it has one, and one
[joined into another](#joining-a-returning-customers-subscriber) before it was told is told at that
one's address. A failure or a reversal of one with neither — a payment taken back after
[the subscriber was reduced](#what-the-subscriber-keeps-afterwards) — is not handed to the port: it
is recorded once as told to nobody, and the log says so once, with the invoice's number
(`SC-PRIC-144`). The invoice is open again and yours to follow up, and so is telling the subscriber:
an email entered later does not send the notice. A direct debit nobody was told of
is never collected. Where payment links are sent, the port is handed one kind more,
`invoice-payment-link`
([its message](#a-link-a-former-customer-pays-by)).

### What a collection brings, and what the subscriber is owed

What a collection brought is recorded with its outcome, on one transaction and in the invoice's
turn: the payment, once, by its gateway account and the gateway's reference, however it is reported
first — the run asking, or the gateway's callback — and however often (`SC-PRIC-029`,
`SC-PRIC-036`). Adopt `prisma-fragments/24-subscriber-payments.prisma` with the back-relations it
names on `Subscriber`, `SubscriptionInvoice` and `SubscriptionInvoiceCollection`, run
`sql/1.0-a-payment-is-recorded.postgres.sql` once before `db push` — and
`sql/1.0-an-invoice-is-cancelled.postgres.sql` after that file, also before `db push`, which gives
the payments the moves a cancellation makes —, and `SaaSiCatModule` takes
`persistence.entitlement.subscriberPaymentRepository` for `chargeJournal.invoices.payments` unless
you name another. The start refuses collections without it. The same fragment keeps the pages at the
gateway an invoice is paid on, and the payment links that lead to them:
`sql/1.0-an-invoice-is-paid-on-a-page.postgres.sql`, run after the two, and
`sql/1.0-a-payment-link-is-mailed.postgres.sql` add them to a database that has the payments;
`SaaSiCatModule` takes
`persistence.entitlement.invoicePaymentLinkRepository` for `chargeJournal.invoices.paymentLinks`.

- **A payment settles what its invoice owes**, and what it brought beyond that is a credit on the
  subscriber's account. So is an invoice whose total is negative, such as one carrying the unused
  rest a withdrawal credits; the quarter-hourly run records that credit right after the invoice is
  issued. An application with a scheduler of its own calls `InvoicePaymentService.creditDue()` after
  `issueDue(now)`.
- **An invoice that owes nothing is collected no further**: a retry planned for it is withdrawn, and
  a failure of an attempt beside the payment is followed up without telling the subscriber of a
  failure on a paid invoice.
- **A credit is never offset** against a later invoice (`SC-PRIC-083`): every invoice is collected
  for the amount it states. The operator pays the credit out. A refund made in the gateway is
  recorded against it when the gateway reports it — the credit the refunded payment left first,
  then the oldest — and given back when the refund fails or is canceled; the part a credit does not
  take is a case for the operator to reconcile (`SUBSCRIBER_REFUND_UNMATCHED`). Where the gateway
  can no longer refund — a direct debit past the gateway's refund period, or an account at the
  provider that refunds no more — the operator records a transfer with its reference on the tenant's
  page (`credits.payout`, behind the second factor). SaaSiCat initiates neither. An account whose
  payments left a credit not paid out stays in `config/saas.yaml`: the start refuses without it
  (`SC-PRIC-030`).
- **A reversal takes back what its payment brought** (`SC-PRIC-084`): a direct debit the bank
  returned, or a chargeback. The credit the payment left goes first — its open part shrinks it, a
  part already paid out is a case to reconcile —, then an open credit another payment for the
  same invoice left (`SC-PRIC-087`), then what the payment settled of its invoice opens again —
  two reversals of one invoice's payments end alike in either order (`SC-PRIC-090`). The
  attempt that collected it is then `REVERSED`, also one that failed before its payment arrived
  late: once no other attempt of the invoice is on its way the next run tells the subscriber, and
  the invoice is collected again only with a payment method none of its payments was reversed on —
  of its own only by the due date, and otherwise once the subscriber pays now or enters one
  (`SC-PRIC-129`); an attempt of it that succeeded is marked `REVERSED` as well, since it would
  keep every other attempt from being made, and its payment method then collects that invoice no
  more either, even where its own payment was not reversed (`SC-PRIC-090`). A dispute
  won takes the reversal back part for part, and what the invoice no longer owes — the subscriber
  paid it meanwhile — becomes a credit (`SC-PRIC-086`).
- **A payment made on a page** at the gateway is recorded as a collected one is, against the page
  instead of an attempt: once, however late it is reported and whatever became of the page since,
  with the credit it leaves and the write-off it takes back. Its reversal period is that of what the
  payer paid with there; for a method SaaSiCat does not know it is the longest one
  `payments.reversalDays` names, and the log says so. A refund and a reversal of it are recorded
  alike. Where the payment comes to nothing, the platform tells nobody: nothing was collected from the
  subscriber. Where it is taken back, a subscriber with a live tenant is told once, by the next run,
  with the `CollectionReversedNotice` a reversed collection has; its `next.action` is `pay-now` or
  `replace-payment-method`, since the platform collects nothing of its own with a payment method
  that was in use before, and withdraws a collection it had planned. One whose tenant is deleted is
  told nothing: there is no billing area to send them to (`SC-PRIC-129`). The audit entries name the
  page by its number, `page`, where a collection's name its `attempt`.
- **While an invoice can be paid on a page**, or a payment there is on its way, neither the run nor
  paying now collects it, nor an invoice that replaced it, and what would follow a failure or a
  reversal of it waits: collected beside the page, it would be paid twice. The run asks the gateway
  about each page whose time is over and each payment on its way, once an hour, and takes the invoice
  up again in the same run where the page ended unpaid — a direct debit announced for a day in
  between is then collected later than announced. A gateway that does not answer keeps the invoice
  waiting, is named in the log, and is asked again. A page nobody could find out about for seven days
  past its time counts as ended, with a warning in the log. Money that arrives by it later is
  recorded all the same; a direct debit only then reported as on its way does not hold the invoice
  back again, and becomes a credit where the invoice was collected meanwhile. A payment on its way
  stays so until the gateway says what became of it. The start refuses an account that holds such a
  page and is no longer in `config/saas.yaml`.
- **What matched nothing** stands on the administration's page **Unmatched payments**
  (`/admin/reconciliation`) and on the tenant's page beside its invoices with what each still owes;
  the operator closes each case with a note, behind the second factor (`reconciliation.read`,
  `reconciliation.close`, `payments.read`, `SC-ADM-039`). A refund that fails and a reversal given
  back close the cases they opened.
- **The audit log** records each payment (`SUBSCRIPTION_INVOICE_PAYMENT_RECORDED`), each credit
  (`SUBSCRIBER_CREDIT_RECORDED`), each refund (`SUBSCRIBER_REFUND_RECORDED`, and
  `SUBSCRIBER_REFUND_GIVEN_BACK` when it fails), each payout (`SUBSCRIBER_CREDIT_PAID_OUT`), each
  reversal (`SUBSCRIBER_REVERSAL_RECORDED`, `SUBSCRIBER_REVERSAL_UNMATCHED`,
  `SUBSCRIBER_REVERSAL_GIVEN_BACK`) and each case closed (`SUBSCRIBER_RECONCILIATION_CASE_CLOSED`).
- **The gateway's callbacks** carry the collections' outcomes, the refunds and the reversals:
  subscribe the account's webhook to the events its adapter names — for Stripe, the payment intent,
  refund and dispute events in [its README](../../packages/payment-stripe/README.md). A refund or a
  reversal of a payment not recorded yet is answered with an error, so the gateway delivers it again
  once the payment is.

**A gateway of your own** implements `collect(input)`, `findCollection(input)`,
`openInvoicePaymentPage(input)` and `findInvoicePaymentPage(input)` of `PaymentGateway`: a refusal
is a `failed` outcome with a reason of `CollectionFailureReason` and your provider's code, and only
an answer that says nothing about a charge is thrown. A success names what the provider received, as
`amountCents` of `currency`. The `attemptKey` is your provider's idempotency key, and kept with the
payment so that `findCollection` finds it again — after the provider forgets the key, too. A success
and a charge on its way name what was paid with as `paymentMethodType`, `null` where it is neither a
card nor a direct debit. Its `readCallback` reports a collection's outcome as `collection-reported`
with the attempt's or the page's key, a refund as `refund-reported`, and a reversal as
`reversal-reported` with what it withdrew and what was given back, in total so far, each read as it
stands when it is translated.

`openInvoicePaymentPage(input)` opens a page on which whoever is sent there pays one invoice:
without a customer, since a link can be forwarded, and the same page again for a repeated
`attemptKey`, which the provider keeps with the payment as it does a collection's.
`findInvoicePaymentPage(input)` answers what became of the page — `open` while somebody can still
pay on it, whatever was refused there before, `ended` where it ran out unpaid, or the payment's
outcome — and throws where the provider cannot be asked. A card refused on a page that stays open is
no outcome: `failed` for a page's key says that nobody can pay on it any more, and a page reported
so too early lets the invoice be collected beside it. `DevPaymentGateway` collects at once,
leaves its page to be paid with `payPage`, and keeps what it made in memory.

The runs read and write across tenants inside `RlsBypassPort`. If the invoice tables, the journal,
your contracts or subscribers carry a row-level policy, your implementation of that port has to lift
it there.

One installation is the range of exactly one issuer, and an issuer keeps one range: a second
application issuing for the same issuer is not supported.

### A link a former customer pays by

A tenant was deleted with an invoice of 59.00 unpaid. Its billing area went with it, and the card on
file has expired: the customer would pay, and has nowhere to. The operator opens the subscriber's
record, chooses "Send payment link" at the invoice, and the customer gets a mail with a link that
leads to a page of your payment gateway, where they pay without an account (`SC-ADM-069`). You enter
one block, word one mail and build one page. Without the block nobody is offered to send a link, and
the route it would lead to is not there.

```yaml
payments:
    newPaymentMethods: main
    returnUrlOrigins: [https://app.example.com]
    invoicePaymentLink:
        # Where the platform's route is reached from outside. The token is added to its end.
        url: https://app.example.com/api/v1/public/payment-links
        # A page of yours, at one of the origins above.
        returnUrl: https://app.example.com/payment-return
    # … reversalDays and accounts as before
```

**What the start asks for.** It is refused, with a sentence naming the key, unless:

- `url` is an `https:` address — `http:` only on `localhost` and `127.0.0.1` — that ends with
  `/public/payment-links` behind your global prefix, with no slash after it and no query, fragment
  or credentials;
- `returnUrl` is at an origin `returnUrlOrigins` names; a query and a fragment of its own are
  kept, and `state` goes into the query, before the fragment: behind a hash router, read it from
  `location.search`;
- `newPaymentMethods` names an account: the pages open there, and offer the `methods` it lists;
- `adminResources` and `chargeJournal.invoices` are wired, the latter with `mail`, `collections`, the
  payments and the payment links. The last two come from the persistence bundle, where your schema has
  the models of `prisma-fragments/24-subscriber-payments.prisma`
  ([What a collection brings](#what-a-collection-brings-and-what-the-subscriber-is-owed) names the
  migrations).

Two things no start can check. `url` has to reach this application through your proxy: open
`<url>/test` in a browser, and you land on your return page with `state=not-payable`. And the
gateway's webhook has to be subscribed to the events of a payment, as for a collection.

**What the operator does.** The subscriber's record offers the link at each invoice that still owes
something, once no tenant of the subscriber lives. It can be used through the 14th day after it was
sent, in the installation's zone, and as often as needed until the invoice is paid; a second link
leaves the first one working. The record lists each link with its last day and whether its mail was
handed on, and each page opened with what became of it. The manifest announces the route,
`POST admin/invoices/:invoiceId/payment-link`, as `invoices.payment-link`, and the audit log records
`SUBSCRIPTION_INVOICE_PAYMENT_LINK_SENT` with the invoice's number, the link's id, its last day and
whether it was delivered. No second factor is asked: a link moves no money and binds nobody.

- **What refuses it**, with `409` and nothing written: `SUBSCRIPTION_INVOICE_OWES_NOTHING`,
  `SUBSCRIPTION_INVOICE_PAYMENT_LINK_DELETION_UNDER_WAY`, `…_TENANT_LIVE` — that customer pays in its
  billing area —, `…_PAYMENT_UNDER_WAY`, `…_NO_ADDRESS` where neither the cancellation that issued
  the invoice nor the subscriber's record names an address, and `…_CURRENCY` for an invoice in
  another currency than the installation's.
- **A mail that was not handed on** — your port rejected it, or took longer than 30 seconds — answers
  `502 PAYMENT_LINK_NOT_SENT`. No run sends it again, since the platform keeps only a digest of
  the link: the operator sends a new one. After the 30 seconds only the waiting ends. The mail may
  still arrive; then both links work until their last day, and lead to the same page.

**The mail you word.** `InvoiceMailPort.tell({ notice, to })` is handed an `InvoicePaymentLinkNotice`:

| field                     | what it says                                                                            |
| ------------------------- | --------------------------------------------------------------------------------------- |
| `kind`                    | `invoice-payment-link`                                                                  |
| `invoiceNumber`, `amount` | the invoice and its total, in `currency`                                                |
| `owed`                    | what is still open; ask for this, which is less than `amount` where part of it was paid |
| `usableThrough`           | the last day the link can be used                                                       |
| `url`                     | the link, whole                                                                         |
| `linkId`                  | the link's number in the audit log and the record: the one to write to a log            |

Whoever holds `url` can use it, so it goes into the message and nowhere else: not into a log, an error
report or an outbox table of yours. Say so to the reader, name the last day, and link to no page behind
a sign-in, since they have none any more. Switch off your mail provider's click tracking for this
message, which would send the link through the provider's servers. `to` is the invoice email of the
subscriber, or the address given when a cancellation issued this invoice.

**The page you build.** The customer ends on `returnUrl` with `state` in its query, one of the six of
`PaymentReturnState` in `@saasicat/core`. Whoever arrives has no sign-in, so the page needs none:

| `state`       | when                                                              | what the page can say                                                                         |
| ------------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `completed`   | they came back from the gateway's page after paying               | Thank you. We record your payment once it is confirmed; a direct debit can take several days. |
| `cancelled`   | they left the gateway's page                                      | You left the payment page. The link in our mail leads back to it.                             |
| `paid`        | the invoice owes nothing any more                                 | This invoice is paid. There is nothing left to do.                                            |
| `pending`     | a payment or a collection of it is on its way                     | A payment is on its way. Please do not pay again.                                             |
| `not-payable` | the link leads to nothing that can be paid                        | Nothing can be paid with this link. Write to us if you think an invoice is still open.        |
| `unavailable` | not now: the gateway did not answer, or the application is locked | The payment page cannot be opened right now. Please try the link again later.                 |

- **`completed` does not mean paid.** It says that somebody came back from the gateway's page. Anyone
  can type the address with any `state`, and the invoice is settled by the gateway's callback alone:
  show a text, and change nothing on it.
- **`not-payable` has no reason to show.** A link that ran out, one that never existed, an invoice
  cancelled or written off and a customer whose tenant is back are answered alike, so that trying
  addresses tells nobody anything.
- **`unavailable` does not say that nothing was paid**, so do not write that.
- **Keep the page outside of `MaintenanceGate`**, and let it ask your backend for nothing: a link is
  answered while the application is locked, and the page is then what the customer sees.

The notes app has the page and its texts, for the six states and for whoever opens it without one:
[`PaymentReturnPage.vue`](../../examples/notesapp/web/src/pages/PaymentReturnPage.vue) and
[`payment-return.ts`](../../examples/notesapp/web/src/payment-return.ts).

**Keep the token out of your access logs.** SaaSiCat stores a digest of the token and writes the token
to no log, but it is the last part of the path, and a proxy, a load balancer, a tracing agent or a
request logger of your application writes paths down. Whoever reads one there can use the link until
its last day: see the invoice's number and what it asks for on the gateway's page, and pay it. Leave
the route out of each of them; with nginx, out of the error log too, which names the path of a request
the application did not answer:

```nginx
location ^~ /api/v1/public/payment-links/ {
    access_log off;
    error_log /dev/null;
    proxy_pass http://backend:3000;
}
```

**What else to know.**

- **How often a link may be followed** is not limited per sender: a rate limit is your proxy's, which
  knows whom a request comes from. The platform opens one page per invoice at a time, asks the gateway
  at most once a minute about one, and looks no link up for an address that holds no token.
- **A program that checks the links of a mail** follows this one as a person does, and a page is then
  open at the gateway before anybody read the mail. It costs nothing and is paid by whoever comes next.
- **An answer can take up to 50 seconds** where the gateway is slow. Give the route a proxy timeout
  above that, or the customer reads the proxy's error page.
- **A very small amount** is refused by some gateways: Stripe opens no page below its minimum for the
  currency. The customer is told `unavailable`, the record shows the page as "Could not be opened",
  and only your log names the gateway's reason. Such a rest is one to write off.
- **While a link can be used**, its invoice is not written off
  ([Writing off an invoice](#writing-off-an-invoice)); while a page can be paid on, it is not collected
  ([What a collection brings](#what-a-collection-brings-and-what-the-subscriber-is-owed)).
- **A customer who comes back** pays in the billing area again: a link leads to `not-payable` then,
  unless a page for the invoice is still open, which it goes on leading to.
- **In development** `DevPaymentGateway` has no page to show and leads to your return page with
  `state=cancelled&dev_page=…`. Its `payPage(ref)` pays it, on the instance you bound, and answers the
  callback to send to the webhook route. The notes app puts a button on it
  ([Be paid by a former customer](../../examples/notesapp/README.md#be-paid-by-a-former-customer)).
  It keeps its pages in memory: one opened before a restart can no longer be paid, and the link
  leads to it until its 24 hours are over, and to a new one after that.

An application that wires `TenantBillingModule` itself mounts both routes with
`InvoicePaymentLinkModule.forRoot({ guards, imports })` from `@saasicat/nest/billing`; `guards` stand
before the operator's route only.

### An invoice unpaid on its due date

An invoice still open on its due date makes the tenant its subscriber is live for read-only from
that day until it is paid (`SC-PRIC-104`, `SC-ADM-062`); there is no grace period, and before its due
date an invoice holds nobody back. A subscription paid on its date sets `invoicing.paymentTermDays`
to `0`: the invoice is then due the day it is issued, and a card declined in the run that issues it
makes the tenant read-only in that run.

- **What holds back**: a card declined, a direct debit refused or returned, a chargeback, a
  collection planned for a later day, and no payment method to collect it. A direct debit sent on
  the due date holds nobody back while the bank has not answered; its refusal days later holds the
  tenant back once it is there. A payment started after the due date — again after a refusal or a
  chargeback, or for the first time — keeps the tenant read-only while it waits for the bank: the
  tenant is let go when the payment is there. A refusal of an invoice that had come due and still
  owed when it was cancelled holds the tenant back until the invoice that replaced it is paid,
  whatever day that one states: a correction is not a payment. A refusal a later payment made good
  before a correction counts no more, however many corrections follow, and a payment taken back
  after it counts against the replacement until the gateway gives it back.
- **Recorded by the run**, as its last step, after the collection: one `overdue` reason per invoice,
  referencing it, recorded by `job:platform:overdue-invoices`, so a tenant with two unpaid invoices
  stays read-only until both are paid. An application with a scheduler of its own calls
  `OverdueInvoiceService.holdBackDue(now)` after `collectDue(now)`.
- **Lifted by the payment that settles it**, at once, as the actor the payment is audited as, and
  otherwise by the next run, which lifts every reason whose invoice no longer owes — cancelled, or
  settled again by a reversal given back — or whose subscriber is no longer live for that tenant.
  Lifting an `overdue` reason lifts no other: a suspended tenant stays suspended.
- **Starting a payment is left**: a user of a read-only tenant holding the billing permission can
  pay now (`POST billing/account/pay`) and replace the payment method
  (`POST billing/payment-method/setup`) while one of the subscriber's invoices is open, and either
  collects it — a card at once. Replacing the payment method is left too while the tenant can come
  back after its subscription ended, though no invoice is open, since coming back takes one where a
  gateway is wired ([A tenant comes back](#a-tenant-comes-back)). Your own authentication guard,
  which calls `TenantAccessService.enforce`, lets both routes through as the platform does, since
  they carry the mark the check reads (`starts-payment`). A suspended tenant, and one being deleted,
  cannot.
- **Leaving is left too** (`SC-ADM-062`, `SC-CANC-001`): the tenant's administrator declares the
  cancellation of its subscription, cancels an add-on, and ends either at once while a feature is
  withdrawn, whatever it owes, since a tenant is never told it may not leave. The four routes carry
  the mark `leaves`, which your guard's `enforce` reads as the platform does; a route of your own
  through which a tenant leaves carries `@Leaves()` too. A suspended tenant, and one being deleted,
  cannot; reinstating an add-on, booking one and changing the plan stay refused.
- **The tenant's users read why** (`SC-ADM-054`): `GET billing/access` answers every user of the
  tenant its state and each reason with the day it began in the installation. Where invoices are
  mounted and the reader holds the billing permission — decided by `billingPermissionGuards`, as for
  the invoice routes — the same answer adds the invoice by its number and whether it can be paid
  there (`mayPay`, where a gateway collects); a reader without it is told neither and is not
  refused, so a page asks this one route (`SC-ADM-056`). `GET billing/account/access`, behind the
  permission, answers a holder the same. Under an ended subscription both name the last day the
  tenant can read and the day its data is deleted on, `readOnlyUntil` and `deletesOn`
  (`SC-CANC-037`), and whether that day has come, `deletionDue` — until the deletion runs the data
  is still there —, and whether the platform holds the deletion, `deletionHeld`: the subscription is
  a pilot or may be one, or the tenant is suspended (`SC-PRIV-030`). While it holds,
  `readOnlyUntil`, `deletesOn` and `deletionDue` are `null`: a day named would be one that does not
  come. Both answer `mayExport`, whether this reader can take the tenant's export
  now, and `exportDeliveredBy`, `'platform'` or `'application'` where they can and `null` where not,
  and `mayReturn`, whether this reader can take out a new subscription now, with `returnRefusal`
  naming why not, for a reader who could take one out were nothing in the way
  ([A tenant comes back](#a-tenant-comes-back)).
  Both are let through in every state, suspended and being deleted included, since they carry the
  mark `reads-its-state`, which your guard's `enforce` reads as the platform does. Mount
  `TenantAccessBanner` from `@saasicat/ui-vue-tenant` behind your sign-in to show it.
- **Under row-level security** the check reads through `RlsBypassPort` (`SC-SEC-022`). Your guard
  asks it before your interceptor opens the tenant's frame, so a policy on `tenant_access_holds` does
  not see the request's tenant there. The platform therefore reads the tenant's reasons — and what
  they name: an invoice's number, whether an invoice is open, an ended subscription's deletion day —
  inside the bypass, by the tenant your guard passes, and the state is the same in a guard, a
  handler, a job and an operator's route. Your implementation of the port has to lift the policy
  there, as it does for the administration's reads. A port that only calls through, as an
  installation without row policies binds, reads in the caller's frame: with a policy on the
  platform's tables, bind one that lifts it — the Prisma bundle's `rlsIntegration: true` — or the
  policy has to let the platform's reads through.

### A trial becomes a paid subscription

A trial that reached its end is paid for, or it ends. SaaSiCat does neither by itself: which of the
two is your application's rule, such as "whoever entered a payment method goes on". Your application
asks once the trial has run out, and calls one of two services from `@saasicat/nest/billing`:
`TrialConversionService.convert(tenantId)`, or `TrialEndService.endRanOut(tenantId)`, described
under [A subscription that ended](#a-subscription-that-ended). The notes app does both in one hourly
job,
[`examples/notesapp/src/saas/notes-trial-end.job.ts`](../../examples/notesapp/src/saas/notes-trial-end.job.ts):

```ts
@Injectable()
export class TrialEndJob {
    constructor(
        private readonly paymentMethods: SubscriberPaymentMethodService, // @saasicat/nest/payments
        private readonly conversions: TrialConversionService, // @saasicat/nest/billing
        private readonly ends: TrialEndService,
    ) {}

    /** For each tenant whose subscription is an uncancelled `TRIAL` with `trialEndsAt` over. */
    async decide(tenantId: string): Promise<void> {
        if (await this.paymentMethods.current(tenantId)) {
            await this.conversions.convert(tenantId);
        } else {
            await this.ends.endRanOut(tenantId);
        }
    }
}
```

**Every trial needs a `trialEndsAt`.** One without it never runs out: `convert` refuses it with
`409 SUBSCRIPTION_IS_NO_TRIAL`, `endRanOut` with `409 TRIAL_NOT_RUN_OUT`, and it is not among those
the operator sees with ["No contract"](#a-subscription-that-runs-without-a-contract).

**What only your application knows, it checks before it calls.** `convert` does not ask whether the
tenant has a payment method: one that pays by bank transfer has none, and is converted all the same.

**What a conversion writes** belongs together, so it is written whole or not at all (`SC-SUB-056`):
the subscription, active on its plan with its first period; the contract; the first period of each
add-on; and the first charges. A tenant whose trial ended on 16 November, on STANDARD at 49 with
Calendar at 10 booked in the trial, is charged 49 and 10 for 16 November to 16 December, on one
invoice. You write none of these yourself, and you do not call `recordDueCharges` after it.

- **On which plan** (`SC-SUB-058`): the one the subscription's row names, or the one a change
  scheduled for the trial's end names. A contract that names that plan stays as it was agreed. One
  that names another is followed by one for the plan paid for, which is why
  [an offer concluded in a trial](#an-offer-concluded-in-a-trial) moves the row with it.
- **From when** (`SC-SUB-057`): the moment the trial ended, however late the call comes. To give days
  away, name a later start, up to now: `convert(tenantId, { from })`.
- **Who did it**: `by` is the actor in the audit entry `CONVERT_TRIAL`, `job:platform:trials-converted`
  where you name nobody. Pass `web:<email>:<context>` where a person converts the trial.
- **Add-ons**: one the plan includes whole ends as paid time begins and is not charged. One cancelled
  in the trial for a later day is charged until that day.
- **Beside a retirement**: where the plan's version is replaced from the very day the trial ended and
  that move is not made yet, `charges` is empty. The run that makes the move writes the first charges,
  at the replacement's price and at what the add-ons cost beside it (`SC-PRIC-154`).

The answer says what was done: `converted`, the `period`, the `contract` with its `outcome` (`kept`,
`replaced`, `first` or `none`), the `charges` and the add-ons in `addOnsEnded`. Call it as often as
you like: a trial converted before answers `converted: false` with what stands, and writes nothing.

**A refusal writes nothing**, and the trial stays as it was. What to do about each code:

| code                                  | status | what it says                                                                    | what to do                                                                                                                               |
| ------------------------------------- | ------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `TRIAL_STILL_RUNNING`                 | 409    | the trial ends at `trialEndsAt`                                                 | call again once it has ended                                                                                                             |
| `TRIAL_CANCELLED`                     | 409    | the tenant cancelled it                                                         | nothing: the platform records its end                                                                                                    |
| `SUBSCRIPTION_IS_NO_TRIAL`            | 409    | the subscription never was a trial                                              | nothing: ask for trials only                                                                                                             |
| `SUBSCRIPTION_ENDED`                  | 409    | the subscription has ended                                                      | nothing: its administrator can [subscribe again](#a-tenant-comes-back)                                                                   |
| `SUBSCRIPTION_NOT_FOUND`              | 404    | the tenant has no subscription                                                  | nothing to convert; look at how the tenant was created                                                                                   |
| `TRIAL_CONVERSION_START_OUT_OF_RANGE` | 409    | `from` lies before the trial's end or in the future                             | name a moment from `earliest` to `latest`, or leave `from` out                                                                           |
| `TRIAL_CONTRACT_NOT_BEGUN`            | 409    | the contract concluded begins later, at `effectiveFrom`                         | call again from that day on; it is paid from then                                                                                        |
| `TRIAL_CONTRACT_ENDED`                | 409    | the contract ended at `effectiveUntil`, after the trial did, and none runs now  | nobody agreed to a price after it: where the tenant goes on, call `convert(tenantId, { from })` with that moment                         |
| `SUBSCRIPTION_CHANGED`                | 409    | the subscription or an add-on moved while the conversion was decided or written | call again; the next run of a job does                                                                                                   |
| `SUBSCRIBER_REQUIRED`                 | 409    | the tenant has no subscriber to conclude a contract with                        | create the subscriber, then call again                                                                                                   |
| `PLAN_NOT_SOLD_IN_CYCLE`              | 422    | the plan has no price in the subscription's rhythm                              | move the subscription to a rhythm the plan is sold in, then call again                                                                   |
| `BUNDLE_INCOMPATIBLE_WITH_PLAN`       | 422    | an add-on does not run beside the plan                                          | end its booking or change the plan, then call again; the same goes for `BUNDLE_NOT_PRICED_FOR_THIS_PLAN` and `BUNDLE_CYCLE_EXCEEDS_PLAN` |

A refusal of the [tax adapter](#the-tax-adapter) comes through with its own code: complete what it
names, then call again. A job that runs over many tenants catches a refusal for each of them, so one
that waits holds up no other.

A `TenantSubscriptionWritePort` of your own adds `convertTrial`, and a `SubscriptionBundleRepository`
of your own adds `openFirstPeriod`; both shipped adapters have them. Without the first, a call ends
in an error that names it, and without the second a call for a tenant with an add-on does. Neither
writes anything.

#### An offer concluded in a trial

An offer agrees to a plan, and the subscription's row says which plan the tenant is on. Write the
offer's plan, its version and its rhythm into the row in `within`, and empty a change the row
schedules: what the trial converts into is read from there. Take a trial on BASIC at 19 and an offer
for STANDARD at 49. With the row moved, the trial converts into STANDARD under the contract
concluded. With the row left on BASIC, the tenant is charged 19 for BASIC, and a contract for BASIC
takes the place of the one it concluded (`SC-PRIC-145`):

```ts
import { NO_SCHEDULED_CHANGE } from '@saasicat/core';

// Concluded while the trial runs, for the moment it ends.
await checkoutOffers.conclude(
    offerId,
    { tenantId, effectiveFrom: trialEndsAt },
    async (tx, { offer }) => {
        if (!offer.planVersionId) throw new Error(`Offer ${offer.id} names no plan version.`);
        // SAFETY: with the Prisma bundle, the conclusion's transaction is a Prisma client.
        const client = tx as Prisma.TransactionClient;
        // The status and the trial's end stay: the trial runs on until it is converted.
        await client.subscription.update({
            where: { tenantId },
            data: {
                plan: offer.planKey,
                planVersionId: offer.planVersionId,
                billingCycle: offer.billingCycle === 'yearly' ? 'YEARLY' : 'MONTHLY',
                ...NO_SCHEDULED_CHANGE,
            },
        });
    },
);
```

A plan the tenant changes to afterwards, still in its trial, is again the one the row names, and the
one it is charged for.

### A subscription that runs without a contract

What a subscription costs stands in its contract. One that is active without a contract is used, and
nothing is charged for it (`SC-ADM-073`). It comes about where your application writes the
subscription itself, such as when it sets a status by hand or takes over existing tenants, and
leaves the contract out. And a trial that ran out goes on granting what it did until your
application converts or ends it: where its run did not come, or a conversion was refused, the tenant
uses the package for nothing.

Where the platform writes your contracts (`contractFreeze`) and the administration is on, the
operator sees it. The tenant list and the subscriptions page mark such a tenant with "No contract",
and the subscriptions page says how many there are and can show just those. A trial is among them
from the second day after it ran out, which leaves a daily run of yours the time to decide. A pilot,
a trial before that, a subscription in `PENDING_SALES` and one that ended are not among them, nor is
one whose contract begins later. The pages ask
`GET admin/subscriptions/without-contract?tenantId=…`, up to 200 tenants, the parameter repeated;
the manifest announces it as `subscriptions.withoutContract`.

**What to do about one** depends on what was agreed:

- **It is meant to cost nothing**: mark it as a pilot. It is charged nothing then either, and is no
  longer named here.
- **It should be paid for, and the subscriber has yet to agree**: let its administrator confirm a
  plan change or book an add-on on its billing page, or conclude an offer. Each of them writes the
  contract with what was agreed.
- **The subscriber agreed, and only the contract is missing**: have your application write it, as
  [`examples/notesapp/src/seed-activation.ts`](../../examples/notesapp/src/seed-activation.ts) does:

    ```ts
    // From the start of the period the subscription is in, so that period is charged too.
    await contractFreeze.freezeOnPlanChange(tenantId, plan, billingCycle, periodStart, endsAt);
    await charges.recordDueCharges(tenantId);
    ```

    `contractFreeze` is `CONTRACT_FREEZE_PORT_TOKEN` and `charges` the `SubscriberChargeService`, both
    from `@saasicat/nest/billing`; `endsAt` is the date a cancellation takes effect, otherwise
    `null`. The contract is written for the subscription as it stands at that moment: it ends on the
    date recorded there, whatever `endsAt` says, and for a subscription that is over by `periodStart`
    none is written, refused with `409 SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED` (`SC-SUB-063`). A
    tenant without a subscriber is refused with `SUBSCRIBER_REQUIRED`:
    `SubscriberService.createForTenant` creates it first. An add-on booked in the trial that you
    turned into a paid subscription by hand has no billing period of its own, and stays uncharged
    until `openFirstPeriod` of the `SubscriptionBundleRepository` gives it one.

- **It is a trial that ran out**: convert it with
  [`TrialConversionService.convert`](#a-trial-becomes-a-paid-subscription), which writes the contract
  with it and says with a code why it refuses, or end it with `TrialEndService.endRanOut`. Where the
  tenant is to have more days, move `trialEndsAt`. Called for one whose status you had already set to
  `ACTIVE`, `convert` writes nothing.
- **Nobody uses it any more**: cancel it.

`<app> contracts refresh` does not write a first contract: it looks at contracts in force.

A `SubscriptionUsagePort` of your own adds `listForTenants(tenantIds)`: the subscription of each of
those tenants, in one read; both shipped adapters have it. Without it the platform does not announce
the question, and the pages mark nobody.

### A subscription that ended

A subscription ends when its cancellation lands — the tenant's own, or one your application
declares for a trial that ran out unbought or through the operator's path in your administration.
From that moment the tenant is read-only until the day its data is deleted (`SC-CANC-027`,
`SC-ADM-062`). Its add-ons end with it: before the platform records the end, every booking of the
subscription that began before the end and runs past it is ended there, so none comes back with a
later subscription on the same row. A booking cancelled for a later date is ended through the
`SubscriptionBundleRepository`'s `endNow`; a repository of your own without it leaves the end
unrecorded, and the run names the booking.

- **The period** is `tenantBilling.endOfSubscription.readOnlyDays` in `config/saas.yaml`. It is
  required and has no default: how long a former customer's data is kept is yours to decide and to
  state in your terms. The deletion day is the first day after it, in the installation's zone. Where
  a tenant confirmed its cancellation, or ended its subscription at once, it was told that day,
  counted from the day the subscription was to end or the day it confirmed, whichever is later, and
  its end is recorded with it, provided the end landed no later than announced (`SC-CANC-021`,
  `SC-CANC-030`). Otherwise — a cancellation your application declared, one told no day, one whose
  day could not be recorded, or one that landed later than announced — it is counted from the day
  the subscription ended, or from the day the platform records the end, where that is later. A
  change to the period moves no day already told or recorded.
- **The reminders before the deletion day** (`SC-CANC-038`) are
  `tenantBilling.endOfSubscription.reminderDaysBefore`: lead times in days before the deletion day,
  whole numbers of at least 1, none twice, at least one, in any order. They are required and have no
  default either — when a former customer is warned is yours to decide and to state in your terms.
  The loader refuses a file without them, or with a list that is empty, names a lead time twice or
  holds one below 1, naming the field.

    ```yaml
    tenantBilling:
        endOfSubscription:
            readOnlyDays: 30
            reminderDaysBefore: [29, 10, 3]
    ```

    A lead time of N days is due from the installation's day N days before the deletion day. A run
    reminds each end of one lead time at most: the smallest that is due and that no reminder already
    told covers — a reminder told covers its own lead time and every larger one. So the lead times
    that passed before the end was recorded, or while no run ran, go out as one reminder at once,
    the later ones on their own days, none twice, and from the deletion day on nothing is reminded.
    With the file above, a subscription that ended on 30 November is deleted on 30 December, and its
    administrators hear on 1, 20 and 27 December. With `readOnlyDays: 10` it is deleted on
    10 December: by the time its end is recorded the 29- and 10-day lead times have come, so one
    reminder goes out then, for 10 days, and the 3-day one on 7 December. The file is read when the
    application starts, so a change to the lead times applies once it has restarted — to ends
    recorded before it too — and repeats no reminder already sent: one told for a lead time the file
    no longer names still covers the larger ones.

- **What your notice port is handed** is one `deletion-reminder` per end and lead time, through the
  port every notice goes through
  ([Notices to a tenant's administrators](#notices-to-a-tenants-administrators)): `tenantId`,
  `subscriptionId`, `subscriptionEndId`, `daysBefore` — the lead time it answers —, `readOnlyUntil`,
  the last day the tenant can still read and take its export on, `deletesOn`, both days in the
  installation's zone, and `keep`: what the tenant has to keep for obligations of its own, as your
  `subscriptionEnds.deletion.keep` report answers when the reminder is put together. Write the two
  days rather than a count of days: a reminder that covers lead times passed while no run ran goes
  out later than `daysBefore` days before the deletion. Tell the administrator to take the export
  first — from `GET /billing/export`, or from your own download where your application delivers it
  (below); your application knows the address it serves it at. List the `keep` lines, each with its
  count and in the administrator's words (`labels` by locale, `en` where theirs is not named), as
  records to take along before the deletion day: the deletion does not wait for them. A report that
  throws, answers lines it may not, or does not answer within a minute fails that reminder, and the
  next run tries again. No reminder goes to a tenant whose deletion has begun, nor for an end whose
  reason was lifted: neither tenant is deleted on that day. Each reminder is recorded under the end
  and the lead time, `<end id>:<days>`, so of several instances one sends it. One your port tells
  nobody is recorded as told to nobody and not tried again — a read-only tenant cannot add an
  administrator — and the next lead time still goes on its day; one your port throws for, or that
  cannot be put together, is tried again by the next run. While one of an end's reminders is held by
  a run — claimed and not answered yet, for up to a quarter of an hour — no other reminder of that
  end goes out beside it, and a reminder of a larger lead time that was never delivered is not sent
  once a smaller one is due: the smaller one says the same, nearer the day. Of two instances that
  decide on different lead times for one end at once — one restarted with other lead times and one
  not, or clocks on either side of the installation's midnight — at most one sends: each reads the
  end's reminders again after claiming its own, and lets go where another is held or one was told
  since it decided; where each sees the other, neither sends, and the next run decides again. Two
  instances that keep running with different lead times — a canary, or a second slot kept warm —
  reach an end at the same moment every run, so they can keep letting go of the lead times they
  disagree on until one both name is due. No reminder goes to a tenant whose deletion is held
  either, since it would name a day that does not come (`SC-CANC-038`): one with a contract running
  past the end (`SC-PRIV-026`), one whose subscription is a pilot, or may be one because your
  `SubscriptionUsagePort` does not answer for it, and one the operator has suspended
  (`SC-PRIV-030`). Nothing is recorded for it, so where the hold is lifted before the deletion day,
  the next run sends the reminder due then, as for a lead time that passed while no run ran; where
  it is lifted on the day or after it, none goes, and the next run deletes the tenant.
- **Told before it is confirmed.** `GET billing/usage` answers what cancelling now would tell as
  `cancellation.deletion` — `readOnlyDays`, `readOnlyUntil` and `deletesOn` — and what was told as
  `announcedDeletion`. Once a cancellation is declared, `cancellation.deletion` is the day
  confirming it again leaves on record and checks the page against — the day it was told, or else
  the one counted from the date it lands on — and `null` once it has landed.
  `POST billing/cancel` takes the day shown as `expectedDeletesOn` and refuses
  with `CANCELLATION_TERMS_CHANGED` and the days that apply now where the server works out another,
  before anything is written (`SC-CANC-031`) — a repeat of a cancellation already told a day answers
  that day instead, whatever the page sent; ending at once does the same through its preview and
  `POST billing/feature-withdrawals/:id/end` (`SC-CANC-029`). The day told is kept in
  `subscription_end_announcements`, through the same store, once, by the request that confirmed it
  or by a repeat that finds none. Where that write fails the cancellation stands, and declaring it
  again records the day; an end at once stands too, is answered and audited without a day, and is
  given its day when the run records its end (`SC-CANC-032`). `TenantPlanSection` states the days in
  both dialogs and on the plan card of a cancelled subscription. A pilot is told the day as well
  when it cancels, since its mark may be gone by then and nothing else would have named it one
  (`SC-PRIV-030`). That errs towards a day the pilot reads once: while the platform holds its
  deletion, neither its state nor a reminder names the day again, and only the operator's page
  does.
- **Recorded by a run.** Nothing marks the moment a cancellation lands, so every quarter of an hour
  `SubscriptionEndCron` reads the subscriptions a cancellation was declared for, across tenants, and
  for each one that has landed and has no end yet records the `ended` reason and one row in
  `subscription_ends`. Before that it charges what was due by the end and ends a contract that is
  still open, so one your store failed to end at the time does not keep the tenant from coming back
  or from being deleted (`SC-CANC-046`). An end that cannot be recorded, or whose contract cannot be
  ended, is logged with its tenant and tried again a quarter of an hour later; the others are
  recorded. Then the same run sends the reminders due, so an end it records is reminded
  in it where a lead time has already come. A run whose recording fails still reminds the ends
  recorded before. Then it sets off the deletion of every tenant whose day has come
  ([Erase a tenant's stores](#erase-a-tenants-stores)) and does not wait for it: a store may take
  hours, and the next quarter of an hour records and reminds all the same. One deletion step runs at
  a time in a process; one still going when the next is due lets it pass. It needs `ScheduleModule`
  in your application. With `tenantBilling.subscriptionEnds.includeCron: false` your own scheduler
  calls `SubscriptionEndService.recordEnded(new Date())`, then
  `DeletionReminderService.remindDue(new Date())`, then `TenantDeletionService.deleteDue(new Date())`
  instead, all three from `@saasicat/nest/billing` and in that order — without the first a tenant
  whose subscription ended is never warned, and without the third it is never deleted.
- **The store** is `persistence.core.subscriptionEnds`, which both shipped adapters provide from the
  `SubscriptionEnd` model of `@saasicat/spec`; a start without one is refused
  (`subscription-ends.requires-store`). It keeps every download of the tenant's export too, in
  `tenant_export_downloads`. A `SubscriptionEndPort` of your own adds `listDeletingAfter(day)`:
  every end whose deletion day is after that installation day, of every tenant, in one read, the
  soonest deletion first. A `SubscriptionUsagePort` of your own adds
  `listCancelled()`: every subscription with either cancellation date set, landed or not, with its
  tenant. The platform decides which have landed; the start refuses a port without it. It adds
  `listByIds(subscriptionIds)` too, the subscriptions of those ids in whichever tenant: the deletion
  run reads `isPilot` from it, since a pilot is not deleted on its day (`SC-PRIV-030`), and the change
  of plan that is due and not made, which holds the deletion too (`SC-PRIV-035`), from `status`,
  `billingCycle`, the two cancellation dates, `pendingPlan`, `pendingBillingCycle` and
  `pendingEffectiveAt`. Answer each as `findForTenant` does: a scheduled change left out reads as
  none, and the tenant is deleted with what it owes uncharged. The run also holds a
  tenant whose subscription it cannot read — a row your application deleted before the deletion
  day included, which the server log then names on `error`, once a day. Keep the row of an ended
  subscription until its tenant is deleted. The start refuses a port without `listByIds` as well.
- **A trial that ran out unbought** is yours to end: whether one
  [converts](#a-trial-becomes-a-paid-subscription) is your application's rule, and SaaSiCat does not
  end a trial by itself. Once your run has decided that one ends, call
  `TrialEndService.endRanOut(tenantId, actor)`. It lands the trial's cancellation at the moment the
  trial ran out, records the end at once — the tenant is read-only from then, and its deletion day
  is fixed — and answers that end. It refuses with `TRIAL_NOT_RUN_OUT` where there is no trial that
  ran out unbought to end — one still running, one that converted, a subscription that never was a
  trial, and one that ended another way, such as a trial its tenant cancelled after it had run out
  (nothing stored tells that cancellation from a paid term's end). It cuts nothing short: a trial
  still running is ended by a later call once it has run out. For the others there is nothing to
  retry, since an end that landed is recorded by the quarter-hourly run on its own. Called again
  after an end, it answers the same end. Where your store fails to end the trial's contract, it
  throws: the trial has ended by then, and the next call, or the quarter-hourly run, ends the
  contract and records the end (`SC-CANC-046`). So catch it for each tenant, or one failure keeps
  the trials after it from ending. The write is one conditional statement,
  `TenantSubscriptionWritePort.endTrial`: a trial that converted, moved its end or was cancelled
  since it was read is left as it is, and what is stored then decides. Both shipped adapters have
  it; a write port of your own adds it.
- **The tenant takes its export in that time** (`SC-PRIV-020`). The read-only period exists so that
  the tenant can take its data with it, and only your application knows what it keeps for a
  tenant, so it produces the file. `tenantBilling.subscriptionEnds.export` says how the file reaches
  the tenant, in one of two ways, and a start with neither is refused
  (`subscription-ends.requires-export`): a `TenantDataExportPort` of yours, whose file the platform
  serves, or `{ deliveredBy: 'application' }`, where your application delivers it from a download
  of its own (further below). The port's `export(tenantId)` answers the tenant's full export,
  every user's data included, as `{ content, mediaType, fileName }` — the whole file as a
  `Uint8Array`, a media type in printable ASCII, and a name the platform cleans for the header.
  Where your application already has an export, wrap it; where that one is keyed by something
  other than the tenant id, look the key up from the id first.

    ```ts
    @Injectable()
    export class MyTenantDataExport implements TenantDataExportPort {
        constructor(private readonly prisma: PrismaService) {}

        async export(tenantId: string): Promise<TenantDataExport> {
            const notes = await this.prisma.note.findMany({ where: { tenantId } });
            return {
                content: new TextEncoder().encode(JSON.stringify({ notes }, null, 2)),
                mediaType: 'application/json',
                fileName: `export-${tenantId}.json`,
            };
        }
    }
    ```

    The tenant's administrator downloads it from `GET /billing/export`, from the moment the end is
    recorded and still after the deletion day while the data is there; `TenantAccessBanner` offers
    it. Before an end is recorded the route refuses with `409 TENANT_EXPORT_NOT_OFFERED`, a port
    that throws or answers anything but a file with `503 TENANT_EXPORT_FAILED`, a user without the
    role with `403 TENANT_ADMIN_REQUIRED`, the operator — a user holding `SUPER_ADMIN`, or one your
    guard let through with `actingAsOperator: true` — with `403 TENANT_EXPORT_NOT_FOR_OPERATOR`, a
    `HEAD` with `405` and `Allow: GET`, and a second request for the same tenant while its export is
    produced with `409 TENANT_EXPORT_IN_PROGRESS`, since each is held in memory as a whole; a
    suspension and a deletion under way refuse it as they refuse every request, and a deletion that
    begins while your port produces the file refuses it with `409 TENANT_DELETION_BEGUN`, recording
    and sending nothing. Your port is asked on every download, for the session's tenant only. Once
    it has handed the file over, the download is recorded in `tenant_export_downloads` — the moment,
    who took it by the user's id and as the audit log tags them, and the file's size — and only then
    sent, and it is audited as `TENANT_EXPORT_DOWNLOAD` where the audit log is wired; the operator
    reads every download under "Access" on the tenant's page. That record is the tenant's
    acknowledgement (`SC-PRIV-024`): it shows that the file was produced for that request, not that
    it was saved.

    Where the export cannot be held in memory as one file — a ZIP of every document, say — your
    application delivers it itself, and the platform records each download once it has gone out in
    full. Declare it, deliver the file from a route of your own, and once the whole response has
    gone out hand the request and what went out to `TenantExportDeliveryService.recordDelivered`,
    from `@saasicat/nest/billing`:

    ```ts
    tenantBilling: {
        authGuards: [JwtAuthGuard, TenantGuard],
        subscriptionEnds: {
            export: { deliveredBy: 'application' },
            deletion: {
                installation: process.env.SAASICAT_INSTALLATION,
                erasers: myTenantErasers,
                keep: myKeepReport,
            },
        },
    },
    ```

    ```ts
    import { Transform } from 'node:stream';

    @Controller('tenant-export')
    @UseGuards(JwtAuthGuard, TenantGuard)
    export class TenantExportController {
        private readonly logger = new Logger(TenantExportController.name);

        constructor(
            private readonly archives: MyExportArchive,
            private readonly deliveries: TenantExportDeliveryService,
        ) {}

        @Get()
        @Header('Allow', 'GET')
        @Roles('TENANT_ADMIN')
        async download(
            @Req() request: Request,
            @Res({ passthrough: true }) response: Response,
        ): Promise<StreamableFile> {
            // Express and Fastify run this handler for a `HEAD` and drop the
            // body: answer it before opening anything.
            if (request.method === 'HEAD') throw new MethodNotAllowedException();
            const archive = await this.archives.open(request.user.tenantId);
            // Counted as it passes, so the size is what went out.
            let size = 0;
            const counted = new Transform({
                transform(chunk: Buffer, _encoding, done) {
                    size += chunk.length;
                    done(null, chunk);
                },
            });
            // `close` comes whether the download finished or broke off; only a
            // finished response has gone out in full.
            response.on('close', () => {
                if (!response.writableFinished) return;
                this.deliveries
                    .recordDelivered(request, { size, mediaType: 'application/zip' })
                    .catch((error: unknown) =>
                        this.logger.warn(`The download was not recorded: ${String(error)}`),
                    );
            });
            response.setHeader('Content-Disposition', 'attachment; filename="export.zip"');
            return new StreamableFile(archive.pipe(counted), { type: 'application/zip' });
        }
    }
    ```

    On Fastify the response is `reply.raw`. Pass the request your guard checked: the platform reads
    the tenant and who took the export from its session, by the rules of its own route, and records
    the download beside the end and audits it as `TENANT_EXPORT_DOWNLOAD` exactly as one it served.
    It refuses where those rules do not hold, records nothing, and your own trace is all there is:
    `409 TENANT_EXPORT_NOT_OFFERED` where no end of the tenant's subscription is recorded — your
    export may well be open to the tenant before that —, `409 TENANT_DELETION_BEGUN` once the
    tenant's deletion has begun, however long before your download started,
    `403 TENANT_EXPORT_NOT_FOR_OPERATOR` for the operator, `403 TENANT_ADMIN_REQUIRED` for a user
    who is not the tenant's administrator, `503 TENANT_EXPORT_FAILED` for a size that is not a whole
    number of at least one byte, or a media type outside printable ASCII, and `405` for a `HEAD`:
    the handler runs for one, the response takes the whole stream and finishes, and no file reaches
    anybody — so the route above answers a `HEAD` before it opens the archive, as the platform's own
    route does. It reads the end and writes the download past the tenants' row policy, by the tenant
    the session names (`SC-SEC-022`), since a response's last event runs after your handler
    returned, in no frame your interceptor can be relied on to have kept open. One download of a
    tenant at a time, and how long one may take, are yours to bound on this path. The platform
    mounts no `GET /billing/export` then. The tenant's state says
    `exportDeliveredBy: 'application'` to the administrator it offers the export to, and
    `TenantAccessBanner` starts your download instead of loading a file: bind it to `@take-export`.
    Where nothing is bound, the banner says so in the browser's console as soon as it offers the
    export, and pressing the button says the export did not arrive. A declaration naming anybody but
    `'application'` is refused at start (`subscription-ends.export-delivered-by-the-application`):
    an object with `deliveredBy` is never a port.

    ```vue
    <TenantAccessBanner
        :format-date="formatDate"
        :format-currency="formatCurrency"
        @take-export="startTenantExport"
    />
    ```

On that day the tenant is deleted, through your application's erasers and only in a database
marked as this installation's:
[Mark the installation before the first deletion](#mark-the-installation-before-the-first-deletion)
and [Erase a tenant's stores](#erase-a-tenants-stores). A pilot and a suspended tenant are not
deleted on that day: the platform holds them ([What happens on the day](#what-happens-on-the-day)).
Until the day it can come back, and a pilot whose deletion the platform holds after it too.

#### A tenant comes back

Until the deletion day of its end, and while its deletion has not begun, the administrator of a
tenant whose subscription ended can take out a new subscription at the catalogue's current terms
(`SC-CANC-039`). A pilot, whose deletion the platform holds, can from that day on as well, until its
deletion begins; nothing else that holds a deletion opens that way, and a suspended tenant cannot
come back before the day or after it. It lifts the end, its deletion day and the read-only state
that end put the tenant in, in the moment it is concluded: no reminder follows, the export is no
longer offered, and a later end of the new subscription gets a deletion day of its own.
`TenantAccessBanner` offers it — "Subscribe again", in a dialog that states the price, each feature
of the plan chosen that is [withdrawn](#withdrawing-a-feature) now or from a day ahead, the first
period, the notice and the deletion it lifts — to whoever the server says may (`mayReturn` in
`GET billing/access`), and `TenantPlanSection` offers the same dialog on the plan card of the ended
subscription, so where either is mounted there is nothing to wire. Everything of `@saasicat/ui-vue`
on the page that shows what a return changes reads again by itself (`SC-UI-030`), `useEntitlement`
and `useTenantManifest` included. The same holds for every change made through `useTenantBilling`
and `useTenantSubscriptionBundles`: the plan, its version, its cancellation, an add-on. A store of
your own that holds the tenant's entitlements hears all of them through `onTenantAccessChanged`, and
a page of your own that changes the subscription says so with `announceTenantAccessChanged`:

```ts
import { onTenantAccessChanged } from '@saasicat/ui-vue';

// Once, where your application creates the store.
onTenantAccessChanged(() => entitlements.reload());
```

`useEntitlement` and `useTenantManifest` read again only while the Vue effect scope they were
created in lives: created in a component, they stop hearing once it unmounts. One your application
creates on first use and keeps for every page belongs to no component, so create it at module
level, as the notes app's `examples/notesapp/web/src/services/entitlement.ts` does, or in a
detached scope, `effectScope(true).run(() => useEntitlement({ endpoint }))`.

- **The preview**, `POST billing/subscription/return/preview` with `plan` and `billingCycle`,
  answers what the tenant would come back on: the version on sale, `planVersionId`, its `price`, its
  first period from now, `periodStart` and `periodEnd` with their days, the days of notice
  (`cancellationNoticeDays`), the deletion day it lifts (`deletesOn`; `null` while the platform
  holds the deletion, which names no day then), what stands in the way of the plan (`blockers`, as a
  plan change's preview lists them) and whether a payment method has to be entered first
  (`paymentMethodRequired`). It states the tax of the new contract, `tax`, and where the adapter
  would refuse that contract, the refusal among the `blockers`, with `price: null`
  ([what a tenant is told](#what-a-tenant-is-told-before-it-confirms-an-amount)). The dialog shows
  the contract's gross per period only where `tax` adds a rate above 0. Beside the price it names
  what the first invoice asks ([below](#what-the-first-invoice-of-a-return-asks)). Where the tenant
  cannot come back it answers why, `refusal`, and the deletion day, again none while the platform
  holds the deletion. It writes nothing, and every user of the tenant may ask it.
- **Coming back**, `POST billing/subscription/return`, takes the same two fields, the
  `planVersionId` the preview showed — as the plan route takes it, and required wherever your
  installation binds versions — and the `deletesOn` it showed, as `expectedDeletesOn`: `null` where
  it showed none, which is compared as the day is, while a request that leaves the field out is not
  compared at all. The same holds for `expectedDueNet`, the `dueNet` it showed. It starts the
  subscription again on that version from the moment it is confirmed, without a trial, an add-on or
  a code, writes its contract, and lifts the end and its reason, in one transaction; the next
  invoice run charges the first period. It is audited as `SUBSCRIPTION_RETURNED`. A pilot, limits or
  a price the operator granted, and the add-ons booked, end with the old subscription: the new one
  is the catalogue's, and the operator grants special terms again where he wants to. An invoice
  still unpaid keeps the tenant read-only until it is paid, and "Pay now" stays where it was.
- **Who may**: the tenant's administrator alone, behind `TenantAdminGuard`
  (`403 TENANT_ADMIN_REQUIRED`). The operator acting as the tenant is refused with
  `403 TENANT_RETURN_NOT_FOR_OPERATOR`: the subscription is the subscriber's to take out.
- **What it is refused with**, writing nothing: `409 TENANT_RETURN_NOT_ENDED` where no end stands;
  `409 TENANT_RETURN_DELETION_DAY_REACHED`, naming the day, from midnight of the deletion day in the
  installation's zone — even where something other than the platform holds the deletion that day,
  and never for a pilot whose deletion the platform holds; the way back is then a new tenant
  [joined to the old subscriber](#joining-a-returning-customers-subscriber) —;
  `409 TENANT_RETURN_DELETION_DAY_CHANGED`, with the day that applies in `params.deletesOn`, or
  without one where none applies, where the page showed another day or none; `403 TENANT_SUSPENDED`
  and `403 TENANT_BEING_DELETED`, as the check answers them everywhere; and from the deletion day
  on, where your `SubscriptionUsagePort` cannot say whether the subscription that ended is a pilot,
  `403 TENANT_READ_ONLY`, as a tenant held back is answered, without saying that the day has come. A
  read that fails is named in the server log on `error`, the operator's page names the deletion as
  held because it is not known whether the tenant is a pilot, and the tenant can come back once the
  port answers for it. The plan is refused as a plan change to it would be:
  `400 PLAN_CHANGE_BLOCKED` with the `blockers` — a rhythm it is not sold in, a use over its limits
  —, `403 PLAN_NOT_SELF_SERVICE`, `404 PLAN_NOT_IN_CATALOG`, `400 PLAN_CHANGE_VERSION_NOT_NAMED`,
  and `409 PLAN_CHANGE_QUOTE_CHANGED` with the preview as it stands where the version shown is no
  longer on sale. A lower plan or a shorter rhythm inside a period already charged is refused with
  `409 TENANT_RETURN_CHARGED_PERIOD_RUNS`, and an amount that moved since the page showed it with
  `409 TENANT_RETURN_DUE_CHANGED`, or with `409 TENANT_RETURN_PLAN_CHANGE_MADE` where a change, or a
  retirement's move, due before the end was made first and alters it, the preview as it stands beside
  the code in `preview` ([below](#what-the-first-invoice-of-a-return-asks)). Where
  `payments.newPaymentMethods` names an account and the subscriber has no payment method in use,
  `409 TENANT_RETURN_PAYMENT_METHOD_REQUIRED`; a read-only tenant may enter one while it can come
  back, though no invoice is open
  ([Starting a payment is left](#an-invoice-unpaid-on-its-due-date)). Where a contract of the tenant
  is concluded while it confirms, `409 SUBSCRIPTION_CONTRACT_CHANGED`, nothing of the return
  written: looking again is enough.
- **Where the old contract still runs**, the tenant cannot come back (`SC-CANC-036`):
  `409 TENANT_RETURN_CONTRACT_STILL_RUNNING`. It happens where the subscription ended and the
  contract it was sold under was given no end, or one after the subscription's. The platform writes
  an end only into the contract that runs, and ends a successor written beside it (`SC-CANC-047`); a
  first contract that is still on its way as the subscription ends is written with that end, or not
  at all (`SC-SUB-063`). Such a contract comes from a path of your application's own, from an
  earlier version, or from a store of your own whose `terminate` does not carry its condition in the
  write (the [upgrade guide](upgrade-to-1.0.md#an-end-is-written-into-the-contract-that-runs) says
  how). The tenant cannot change that, so it is told before it confirms: `mayReturn` is `false` with
  the `returnRefusal` `contract-still-running`, the banner and the plan card say in place of
  "Subscribe again" that a contract still runs and its provider can end it, and the preview answers
  the same `refusal`. For you, the refusal's `message` names the contract, as `params.contractId`
  does. End it with `SubscriptionContractService.terminate`, effective when the subscription ended;
  the tenant can come back from then on.
- **A checkout offer** concluded for such a tenant through `CheckoutOfferService.conclude` takes it
  back by itself, in the conclusion's transaction, and is refused as the route is, the offer left
  open. It is audited as `SUBSCRIPTION_RETURNED` too, naming the offer and no person. Its `within`
  starts the subscription again and empties its cancellation dates, `canceledAt` and
  `canceledEffectiveAt`, as `TenantSubscriptionWritePort.startAgain` does for the route: read again
  on the transaction once `within` ran, a subscription whose cancellation has still landed is
  refused with an error for you, and nothing is written. Where the tenant taken back was a pilot,
  `within` sets `isPilot` to `false` there too, as `startAgain` does; nothing checks that, since the
  operator may make an offer that keeps the tenant a pilot. A mark left standing keeps the pilot's
  entitlements, and the tenant's next deletion is held as a pilot's (`SC-PRIV-030`). The billing
  window `within` opens is the one the offer was read with:
  `initialPeriodWindow(startedAt, cycle, timeZone)` from the moment the contract takes effect
  ([below](#what-the-first-invoice-of-a-return-asks)).
  Conclude for such a tenant without `tx`, and write the subscription in `within`. A plan change
  that was due before the end is then made first, and the last periods are charged at its price
  (`SC-CHG-051`). Where that change was tried and cannot be made, the conclusion is refused with the
  reason, nothing is charged and the offer stays open. On a transaction of your own the change is
  not made, since that transaction may hold the subscription it writes: what the subscription owes
  up to the date of that change is charged on your transaction, what it owes from then on is never
  charged, and the log says so as an error naming the tenant. Where no change was due, everything it
  owes is charged on your transaction, save the time under a contract its activation still owes
  (`SC-CHG-057`), which is not written there: nobody charges it. All of it holds for a subscription
  that runs on as well, once the contract it was sold under has run out. With a charge journal the
  account of the tenant is held from then until you commit, so call `recordDueCharges` for it after
  the commit: awaited inside your transaction, it waits for that commit and neither ends.
- **A way of your own to conclude** a subscription — a route that writes the subscription and its
  contract itself, without an offer — calls
  `SubscriptionReturnService.takeBackWithin(tenantId, at, by, tx)` from `@saasicat/nest/billing`
  inside the transaction that writes them, before it writes them. It lifts the end and its reason in
  `tx` and answers the end it lifted, or `null` where none stands — a tenant in its trial concludes
  as it did before —, and refuses as the route does where an end stands that the tenant cannot come
  back from. `assertMayBeTakenBack(tenantId, at)` asks the same before your transaction opens. After
  it, and before your transaction too, call `makeWhatWasDueBeforeTheEnd(tenantId, now)`: it makes a
  plan change that was due before the end, and throws the refusal where that cannot be made. Where
  it answers `true`, the tenant has a subscription whose last periods may be uncharged, because the
  account waited for that change, your renewal had not opened them, or the contract of a
  subscription that runs on had run out. So call `recordWhatWaited(tenantId, now)` once nothing
  refuses the conclusion any more; the new contract or window would otherwise leave them uncharged
  (`SC-CHG-051`, `SC-PRIC-153`). Then, where it answered `true`, call
  `recordWhatAMoveHeld(tenantId, now, tx)` inside your transaction, once you hold the row of the
  subscription and before you write to it or its contract. It charges what waited for the move of a
  retirement that nobody makes once your conclusion stands, at the lower of the price paid and the
  one announced, and credits an add-on that ended on its date (`SC-PRIC-156`). Without the call no
  run charges the plan for that time. It writes nothing where no such move was due.
  `by` is the actor as your audit log tags it,
  `web:<email>:<context>` for a person; the lifted reason keeps it, and reads as the tenant's
  administrator once the tenant is deleted. Write the subscription as running again, its
  cancellation dates emptied and a pilot's mark taken off, as
  `TenantSubscriptionWritePort.startAgain` does for the route: a subscription whose cancellation has
  landed stays ended for the platform, which grants and charges nothing of it. The run that records
  the ends finds such an end lifted, records none and holds the tenant no second time, and logs an
  error naming the subscription on every run until its dates are emptied. Mark the route
  `@Returns()` from `@saasicat/nest`, which your guard's `enforce` reads as the platform does, so a
  read-only tenant gets through; nothing that does more than come back, since everything a marked
  route writes is let through. The platform audits nothing on this path: whoever writes the contract
  audits the conclusion, as it audits the returns it concludes itself. What it keeps on every path
  is the end, lifted (`liftedAt`), and its reason.
- **Where your way does not call it**, nothing is lost: the platform deletes no tenant under a
  contract running past its end (`SC-PRIV-026`), and the operator reads that on the tenant's page.
  But the tenant stays read-only while it pays.

##### What the first invoice of a return asks

A tenant paid 49.00 for October, ended its subscription at once on the 14th and comes back on the
15th on a plan at 59.00. The unused rest of October is set off against the new period
(`SC-PRIC-116`), so its first invoice asks 32.13. The preview says that before it confirms
(`SC-PRIC-152`):

| field                                                                 | what it holds                                                                                                                                                                                            | here               |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| `price`                                                               | the new plan's price for one period, net                                                                                                                                                                 | 59.00              |
| `proration.remainderNet`                                              | the unused rest of the period charged before; `proration` is `null` where nothing is set off                                                                                                             | 26.87              |
| `proration.periodEndDays`, `daysRemainingInPeriod` and `daysInPeriod` | the last day of **that** period, and how many of its days are left                                                                                                                                       | 31 October, 17, 31 |
| `dueNet`                                                              | what the first invoice asks, net; `null` where the installation keeps no account or a blocker stands                                                                                                     | 32.13              |
| `dueGross`                                                            | what that invoice totals; `null` as [everywhere](#what-a-tenant-is-told-before-it-confirms-an-amount), and where nothing is due                                                                          | 38.23              |
| `earlierContractNet`                                                  | what the return books on the contract that ended, net, on an invoice of its own; positive where the tenant owes it, below zero where it is credited, `null` where nothing is booked. No part of `dueNet` | `null`             |
| `openPeriods`                                                         | what nobody charged yet of the time before the end: `net`, and its first and last day in `fromDays.from` and `untilDays.until`. Invoiced on its own, no part of `dueNet`                                 | `null`             |

`openPeriods` is not `null` where your renewal job stood still before the end. With October charged,
November opened by nobody and the end on 1 December, a tenant back on 5 December at 59.00 a month
reads `dueNet` 59.00 and `openPeriods.net` 49.00 for 1 to 30 November: the return charges both.

Show them all: where `dueNet` is 0 beside a `proration`, the first period costs nothing today,
and where `proration.isFree` holds, the rest is higher than the price and `-proration.rawDeltaNet`
of it lapses. Nothing is refunded or credited. The shipped dialog says each in a sentence of its
own, and shows nothing more than the price where the answer names no amount.

Send the `dueNet` you showed as `expectedDueNet`. Where the first invoice would ask anything else by
then — midnight passed, or the old period's invoice was cancelled —, the return is refused with
`409 TENANT_RETURN_DUE_CHANGED`, nothing is written, and `preview` beside the code is what applies
now: show it and let the tenant confirm again. Where a plan change or a retirement's move that was
due before the end is made first and alters `openPeriods`, the answer is
`409 TENANT_RETURN_PLAN_CHANGE_MADE`, with `preview` as well: until then that time is named at the
price before the change, or, for a move, at the lower of the two prices, which is what the return
charges where the move cannot be made (`SC-PRIC-156`). The change stays made, with what it charged,
so say so and show `preview`. Where that change cannot be made, the return is refused with the
reason instead, nothing of it is written, and there is no `preview`
([A scheduled plan change comes due](#a-scheduled-plan-change-comes-due)). The return charges what
it compared in its own transaction, holding the subscriber's row: a cancellation of the old period's
invoice waits for it, and where the charge cannot be written the tenant has not come back, and may
confirm again.

**A lower plan or a shorter rhythm waits** for the period already charged to end, as a plan change
to it would (`SC-PRIC-121`). Until then the same plan or a higher one, in the same rhythm or a longer
one, can be taken. The preview names the refusal first among its `blockers`, the return answers
`409 TENANT_RETURN_CHARGED_PERIOD_RUNS`, and both carry the first day on which every plan is open
again in `params.availableFrom`, a calendar day listed in `dayParams`. No plan waits where nothing
is left of that period to sit out, nor where the tenant cannot take its old plan again in its rhythm
because it is no longer sold: what the rest leaves over a lower price then lapses.

**A checkout offer** is read for such a tenant with the same figures: `addOnsBesideFor` answers
`dueNet` less the rest, with `proration`, `earlierContractNet` and `openPeriods`, and while a period
charged before runs `tax` and `dueGross` too. While a plan change due before the end is not made,
`openPeriods` names the time from its date on at the price before it; `conclude` makes the change
and charges its price. Both it and `conclude` refuse a lower plan or a
shorter rhythm with `TENANT_RETURN_CHARGED_PERIOD_RUNS`, so handle that code where your checkout
page handles `CHECKOUT_OFFER_CHANGED`. `conclude` takes no amount to compare. The figures count the
first period with `initialPeriodWindow(startedAt, cycle, timeZone)` from the moment the contract
takes effect; have `within` write that same window, as
[the upgrade guide shows](upgrade-to-1.0.md#a-billing-window-is-counted-in-the-installations-calendar).
An application that opens another window is charged for that one, and the page showed another
amount.

### Mark the installation before the first deletion

A tenant's deletion erases what nobody can bring back, and the process that runs it finds its
database through a connection string. A staging process whose `DATABASE_URL` still names
production's database, or a developer's process pointed at a shared one, would delete another
installation's tenants on their deletion day. So the database carries the identifier of the
installation it belongs to, every process names the identifier of the environment it runs in, and
a deletion runs only where both name the same (`SC-PRIV-021`).

- **The identifier of this environment** is `tenantBilling.subscriptionEnds.deletion.installation`,
  passed from the environment as it is, the way the secret sealer's key is:

    ```ts
    subscriptionEnds: {
        export: myTenantDataExport,
        deletion: {
            installation: process.env.SAASICAT_INSTALLATION,
            erasers: myTenantErasers,
            keep: myKeepReport,
        },
    },
    ```

    It is required wherever `subscriptionEnds` is wired. Give it no fallback: a default in the code
    names every environment the same, and then the brake holds nothing. An identifier is letters,
    digits, `.`, `_` and `-`, begins with a letter or a digit, and is at most 64 characters; a
    start without one, or with a value that is none — a blank, a stray space — is refused
    (`subscription-ends.requires-installation`), and the refusal never repeats the value. The
    comparison is exact: `PROD` is not `prod`.

- **The mark** is kept in `installation_marks`, one row, which both shipped adapters keep through
  `persistence.core.installationMark` from the `InstallationMark` model of `@saasicat/spec`.
  `deletion.marks` takes an `InstallationMarkPort` of your own instead; a start with neither is
  refused (`subscription-ends.requires-installation-marks`). `TenantBillingModule` wired by hand
  takes both in `deletion`, beside what the deletion itself needs
  ([Erase a tenant's stores](#erase-a-tenants-stores)), and refuses a start without either. The table
  comes with `1.0-the-installation-is-marked.postgres.sql` from `@saasicat/spec/sql/`.
- **Nothing writes the mark on its own.** No start writes it: otherwise the first process to start
  against a database after the migration — a developer's, against a shared one — would claim it.
  The operator marks each database once, from the command line, as the installation of the
  environment the command runs in:

    ```bash
    <app> installation status        # whose database this is; -o json for a script
    <app> installation mark prod     # second factor; --yes against production
    ```

    `installation mark` asks for the operator's second factor and, against production, the
    confirmation, before it writes, and records `INSTALLATION_MARKED` in the audit log with the
    identifier and the operation, `live` unless `--operation test` makes the installation a
    [test operation](#a-test-installation-marks-every-document-it-issues). It refuses
    an identifier that is not the one this environment names
    (`INSTALLATION_IDENTIFIER_NOT_THIS_ENVIRONMENTS`, exit 1): a mark naming another environment
    would hold every deletion here from then on. Run again with the same identifier, it writes
    nothing and says since when the database is marked. Register the commands in your CLI module
    ([Extend your CLI](extend-your-cli.md)).

- **Until the database is marked, nothing is deleted in it.** That is the state to start from: the
  installation records ends and tells deletion days, and deletes nothing until the operator says
  this database is this environment's. `<app> doctor` reports it as a warning
  (`platform.installation-mark`), a mark that matches as fine, and a mark naming another
  installation as an error, with both identifiers. Both it and `installation status` name the
  operation the mark says, and a database nobody marked is live.
- **After restoring a backup into another environment** the database carries the mark of the one
  it came from, and `installation status` says so. Nothing is deleted there until you mark it
  again, on purpose:

    ```bash
    <app> installation mark staging --replace
    ```

    Without `--replace` the command refuses where another mark stands and names it
    (`INSTALLATION_MARKED_OTHERWISE`, exit 6). With it, the same second factor and confirmation are
    asked for, and `INSTALLATION_MARK_REPLACED` records the old and the new identifier. The
    operation the mark carried stays unless `--operation` names another. Where the mark changed
    between reading and replacing it, the command writes nothing (`INSTALLATION_MARK_MOVED`,
    exit 6); read it again.

### A test installation marks every document it issues

An installation that runs beside production to try invoicing out — an integration environment pilot
subscribers sign up in, say — issues invoices and contract confirmations that look like real ones.
Its recipient, their tax advisor or a tax auditor could take one for a real invoice, and the
operator might then owe the VAT it states. So the operator marks such an installation's database as
a test operation, and every document it issues says on every page that it is a test
(`SC-AUD-024`):

```bash
<app> installation mark int --operation test   # second factor; marks or changes the operation
<app> installation status                       # … It is marked as a test operation.
```

- **What a document says.** An invoice, a cancellation invoice and a replacement are titled as a
  test on the first page, at the head of every page after it and in the PDF's metadata, and state
  under the title and at the foot of every page that they are not invoices for VAT purposes; the
  XML states the same as its first note (BT-22). A contract confirmation is titled as a test and
  states that it confirms no contract. The wording, in German and in English, is
  `TEST_OPERATION_TITLE` and `TEST_OPERATION_NOTICE` in `@saasicat/core`, which the renderers of
  `@saasicat/invoice-zugferd` print and a renderer of your own prints too
  ([its document](#its-document-the-archive-and-the-mail),
  [the confirmation](#the-confirmation-of-each-contract)). Amounts, tax and due date are those of
  any document, so a test invoice falls due, is collected and makes its tenant read-only when unpaid
  as a live one does: run the payment gateway in its test mode there, and tell the pilots that its
  test payment details are enough.
- **Each document records its operation.** An invoice records the operation the mark says when it
  is issued, and a cancellation invoice and its replacement the one of the invoice they correct; a
  confirmation records it when it is first rendered. Every later rendering and every mail read the
  document's record, never the mark as it stands later (`SC-AUD-019`). Every list of invoices and
  confirmations marks a test document "Test" (`SC-UI-029`), and the
  [export](#the-export-for-a-tax-advisor) names its operation.
- **Live unless the operator says otherwise.** Without `--operation` a new mark is live and a mark
  that stands keeps its operation, with `--replace` too. `--operation test` or `--operation live` on
  the identifier that stands changes the operation, with the same second factor and confirmation,
  and records `INSTALLATION_OPERATION_CHANGED` with `from` and `to`; any other value is refused
  before anybody is asked (`INSTALLATION_OPERATION_INVALID`, exit 1). An installation that never
  tests does nothing at all.
- **The operation is fixed with the first document** (`SC-AUD-023`). Once an invoice has been issued
  or a confirmation rendered, the command refuses the other operation, with `--replace` too
  (`INSTALLATION_OPERATION_FIXED`, exit 6), and where the documents cannot be read it refuses any
  change of the operation (`INSTALLATION_DOCUMENTS_NOT_READABLE`, exit 6), since then nothing shows
  that none exists; marking with the operation that stands goes ahead. A start that issues invoices
  refuses where the documents recorded another operation than the mark says, or both, and names
  them. Leaving a test operation is a new installation, with a database of its own.
- **Where the documents are read.** From the stores invoicing issues through, and where invoicing is
  off, from `persistence.entitlement.subscriptionInvoiceRepository` and
  `contractConfirmationRepository`. `TenantBillingModule` wired by hand names them in
  `subscriptionEnds.deletion.documents: { invoices, confirmations }`. The reads run inside
  `RlsBypassPort` where one is bound; under a row-level policy without it they find nothing, and a
  change goes ahead, as the start's check of the invoice prefix does.
- **Where it stops.** The command reads the documents before it writes the mark, so a first
  document issued between the two is not seen by it, and the next start refuses; the command line
  names it and repairs it ([below](#when-the-application-refuses-to-start-on-its-documents)). The
  German tax adapter checks the XML of every invoice for the notice, not the page; nothing checks
  the page of a renderer of your own, or a confirmation of your own.

**Mark a test installation before its first document.** The operation is fixed with the first
invoice or confirmation: an integration environment marked as a test only after it issued one stays
live, and so do the documents it issued. So mark it first, with the identifier of its own
environment — `<app> installation mark int --operation test`, or `--replace` where its database was
copied from production —, and only then switch invoicing on there. Give it an invoice prefix of its
own as well (`invoicing.numberPrefix`, `AHPT` beside production's `AHP`): each database numbers its
invoices from 1 every year, so a test installation and production with the same prefix would each
issue `AHP-2026-000001` for the same issuer. Before the first test document goes out, have a tax
advisor confirm three things: whether the notice is enough to keep the VAT a test invoice states
from being owed as VAT shown on a document that is no invoice; whether a test document should carry
the XML at all, since accounting software reads the XML and may book it whatever its note says; and
the exact text. The wording is two constants in `@saasicat/core`, and until an advisor confirms it,
it is a working draft.

#### When the application refuses to start on its documents

The application refuses to start where the documents recorded another operation than the mark says,
or both. The command line starts all the same, so that the operator can see and repair it:
`CliContextModule` declares the process an operator's command line by importing
`OperatorCommandLineModule` from `@saasicat/nest` (a command line built without `CliContextModule`
imports it itself), and there the check moves from the start to each invoice or first confirmation
the command line would issue, which it refuses while the two disagree. `<app> installation status`
and `<app> doctor` (`platform.installation-mark`, an error) name the disagreement in the words the
start refused with. Where the documents recorded one operation, mark the installation as they say,
and the application starts:

```bash
<app> installation status                       # names the operation the documents recorded
<app> installation mark int --operation test    # that operation; second factor as before
```

Where they recorded both, no command repairs it: `installation mark` refuses either operation, and
no mark would help, since the start refuses documents of both operations whatever the mark says. An
issued document is not rewritten; each says on its pages which operation it was issued in. So the
installation issues no further document, and its work goes on in a new installation with a database
of its own. Its command line still exports what it issued
([the export](#the-export-for-a-tax-advisor)), and a live invoice issued by mistake is corrected as
any live one is, by a cancellation invoice (`<app> invoices cancel`), which takes the operation of
the invoice it corrects.

### Erase a tenant's stores

On its deletion day, in the installation's zone, a tenant whose subscription ended is deleted
(`SC-PRIV-022`). Only your application knows where it keeps a tenant — its database, its files, a
search index — so it erases them, one eraser per store. The platform decides when, holds the
subscriber's commercial record against every store, and keeps the record of the deletion with the
subscriber (`SC-PRIV-029`). There is no schedule and no switch to set: an installation that serves
tenants deletes, once its database is marked as the installation's own (previous section). Why
the work is split this way:
[ADR 0015](../explanation/adr/0015-the-application-erases-a-tenant.md).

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
        keep: {
            useFactory: (prisma: PrismaService) => new MyKeepReport(prisma),
            inject: [PrismaService],
        },
    },
},
```

- **`deletion.erasers`** is required: a list of `TenantEraser`, at least one, erased in the order
  listed. Each has a `name` the record keeps its counts under — a stable key of lower-case letters,
  digits and dashes, beginning with a letter, at most 64 characters, once in the list — so do not
  rename one. A start without the list, with an empty one, or with a name twice or that is no key,
  is refused (`subscription-ends.requires-erasers`); a list a factory builds is held to the same
  once it is built, before anything runs. A deletion keeps the stores it began with: while one is
  under way, a store added, removed or renamed fails it on every run with `stores-changed`, until
  the list is the one it began with again.
- **`deletion.keep`** is required: your `TenantKeepReportPort`
  ([What a tenant keeps itself](#what-a-tenant-keeps-itself)); a start without it is refused
  (`subscription-ends.requires-keep-report`).
- **`deletion.records`**, where each deletion is recorded, is `persistence.core.tenantDeletions`
  unless you name a `TenantDeletionRecordPort` of your own; both shipped adapters provide it from
  the `SubscriberTenantDeletion` models of `@saasicat/spec`. **`deletion.subscribers`**, where the
  subscriber it is recorded with is found, is the `subscriberRepository` given to
  `subscriptionContract`, or else `persistence.entitlement.subscriberRepository`. A start with
  either nowhere is refused (`subscription-ends.requires-tenant-deletions`,
  `subscription-ends.requires-subscribers`).
- **`TenantBillingModule` wired by hand** takes all of them in `deletion` — `installation`, `marks`,
  `erasers`, `keep`, `records`, `subscribers` — and `transactionRunner`, the `TransactionRunner` of
  the database the records are kept in, since a deletion begins with its record and the reason
  holding the tenant back in one transaction. It refuses a start without any of them, naming it.
  Without a `TenantAccessHoldPort` in scope, which `SaaSiCatModule` provides, no end holds its
  tenant, so no tenant is reminded or deleted, and the start says so in a warning.

#### Writing an eraser

```ts
import { assertOneTenant, type TenantCount, type TenantEraser } from '@saasicat/core';

export class MyTenantFilesEraser implements TenantEraser {
    readonly name = 'files';

    constructor(private readonly files: MyFileStore) {}

    async count(tenantId: string): Promise<readonly TenantCount[]> {
        assertOneTenant(tenantId);
        return [{ category: 'documents', count: await this.files.countUnder(`${tenantId}/`) }];
    }

    async erase(tenantId: string): Promise<void> {
        assertOneTenant(tenantId);
        // Deletes what is under the prefix, batch by batch; whatever is left
        // when a call runs out of time is deleted by the next call.
        await this.files.deleteUnder(`${tenantId}/`);
    }
}

export class MyTenantDataEraser implements TenantEraser {
    readonly name = 'data';

    constructor(private readonly prisma: PrismaService) {}

    async count(tenantId: string): Promise<readonly TenantCount[]> {
        assertOneTenant(tenantId);
        const [users, auditEntries] = await Promise.all([
            this.prisma.user.count({ where: { tenantId } }),
            this.prisma.auditLog.count({ where: { tenantId } }),
        ]);
        return [
            { category: 'users', count: users },
            { category: 'audit-entries', count: auditEntries },
        ];
    }

    async erase(tenantId: string): Promise<void> {
        assertOneTenant(tenantId);
        await this.prisma.$transaction(async (tx) => {
            await tx.auditLog.deleteMany({ where: { tenantId } });
            await tx.tenant.deleteMany({ where: { id: tenantId } });
        });
    }
}
```

The notes app's `NotesDataEraser` (`examples/notesapp/src/saas/notes-data-eraser.ts`) is the second
one, whole; the notes app keeps no files.

- **Begin both methods with `assertOneTenant(tenantId)`** from `@saasicat/core` (`SC-PRIV-016`).
  The platform calls an eraser only with one tenant's identifier — text, not blank, without a space
  around it, at most 200 characters — but it cannot hold your code to the same: called from
  elsewhere, with an identifier that is `undefined`, `where: { tenantId }` matches every tenant's
  rows. `assertOneTenant` throws `TenantIdRefused`, naming the problem and never the value. That the
  first line asks is a rule of this page, which nothing in the platform can check in your code; the
  notes app's test of its eraser holds its own to it.
- **What is already gone is done** (`SC-PRIV-018`). `erase` is called again for a store that erased
  already: a call whose answer was lost, a run that stopped and was repeated. Resolve then —
  `deleteMany`, not `delete`, which throws for a row that is gone. Where a store has transactions,
  erase in one, so a call that fails leaves the tenant as it found it.
- **`count` is asked once, before any store erases** — every store's, in the order listed — and its
  counts stand: a store counted again after it erased would count nothing. Each category is a stable
  key like a store's name, once in the list, with a whole count of 0 or more; a store that answers
  anything else fails the deletion at that store (`invalid-counts`), and nothing erases.
- **Files before the rows that find them.** A store whose files are found through rows — a key or a
  path kept in a table — is listed before the store that holds the rows. Erased the other way round,
  the files are left with nothing that names them.
- **The audit entries before the tenant's row.** The platform's audit entries name the tenant they
  concern (`SC-AUD-021`), and your data eraser finds them by `tenantId`. In the canonical schema
  nothing ties `audit_logs` to the tenant, so the tenant's row takes none of them along; where your
  schema ties them by a foreign key, that key refuses the row's deletion while they remain. They
  include the deletion's own `TENANT_DELETION_BEGUN`; `TENANT_DELETION_CLOSED` and
  `TENANT_DELETION_HALTED` are written after the stores and name no person. An `AuditPort` of your
  own stores the `tenantId` it is given, or your eraser finds nothing by it.
- **What the tenant's row takes along, and what it must leave.** In the notes app the tenant's row
  takes its users, notes, subscription, add-on bookings and promo code redemptions along by their
  foreign keys. It must not take the subscriber's commercial record — the subscriber, its contracts,
  charges, invoices, payments and credits (`SC-PRIV-011`). In the canonical schema those name the
  tenant by value and hang off the subscriber, so no foreign key reaches them from the tenant's
  row; nor does one reach the rows the platform keeps of the tenant beyond its deletion — its
  reasons, its end and the day it was told, the downloads of its export, its notices and the record
  of its deletion. Read your schema's foreign keys towards the tenant before you mark the
  installation: one that cascades into a contract or an invoice takes it along with the first
  deletion.
- **The guard** (`SC-PRIV-011`). Before the first store erases, the platform counts the subscriber's
  commercial record — the subscriber, its contracts, charges, invoices, payments and credits — and
  again after every store. Where a count is lower afterwards, the deletion halts at that store with
  `commercial-record-lost`: the record keeps the store and both counts, the server log names the
  store and what it took on `error`, `TENANT_DELETION_HALTED` is audited, and no further store is
  called. The guard finds a loss; it does not undo one. Restore what the store took from a backup
  and repair the eraser, then resume the deletion on the command line, by the tenant's id, which the
  log line names (`SC-PRIV-031`): `<app> tenants resume-deletion <tenant-id>` shows each part as it
  was before the first store erased and as it is now, and `--apply` with the digest it shows resumes
  it, with the second factor. Where a part cannot be put back, `--accept-loss --reason "…"` accepts
  the loss as shown; the record keeps the reason beside the counts before, accepted and after, and
  from then on counts against what was accepted, so a further loss halts the deletion again. No run
  takes a halted deletion up again by itself, and the tenant stays held back meanwhile. A count that
  grew lost nothing — an invoice may be issued while a deletion runs, and a charge not yet invoiced
  is invoiced after the tenant is gone.
- **Inside the bypass.** The erasers are called inside `RlsBypassPort`, as the platform's other work
  across tenants is. Under row-level security that honours the bypass, an eraser's statements reach
  every tenant's rows, and the `tenantId` in its `where` is all that bounds them.
- **Time.** One call of `count` or `erase` may take up to five hours (`DELETION_STEP_TIMEOUT_MS`).
  The run holds the deletion under a claim of six (`DELETION_CLAIM_LEASE_MS`), renewed before each
  store, so of several instances one works on it. A call that runs past its time is recorded as
  `timeout` and keeps the claim until it goes stale, so no second run erases beside a call that may
  still be erasing; the next run after that calls the store again. A store too large to erase in
  one call's time — a bucket of documents, say — makes progress on each call, in batches for
  instance, and is called again until it resolves: the platform does not ask an eraser how far it
  got.

#### What a tenant keeps itself

A tenant may have records to keep for obligations of its own — receipts under a retention period,
contracts with its own customers — and the deletion takes them too. Your `TenantKeepReportPort`
answers what they are, one line per category: a stable key, a count, and the category in your words
by locale, `en` required and shown where the reader's locale is not named.

```ts
import { Injectable } from '@nestjs/common';
import type { TenantKeepLine, TenantKeepReportPort } from '@saasicat/core';

@Injectable()
export class MyKeepReport implements TenantKeepReportPort {
    constructor(private readonly prisma: PrismaService) {}

    async keep(tenantId: string): Promise<readonly TenantKeepLine[]> {
        const receipts = await this.prisma.receipt.count({ where: { tenantId } });
        if (receipts === 0) return [];
        return [
            { category: 'receipts', count: receipts, labels: { en: 'Receipts', de: 'Belege' } },
        ];
    }
}
```

The lines do not stop the deletion: keeping those records is the tenant's obligation, not the
operator's, and the read-only period and its export are the time and the means to take them along.
Every reminder carries them as `keep`, for your notice port to list
([A subscription that ended](#a-subscription-that-ended)), and the record of the deletion keeps them
as they stood when it began. A tenant with nothing to keep is answered with no lines; the notes
app's `NotesKeepReport` answers none for every tenant. A report that throws, answers a line it may
not or does not answer in time fails that reminder, or the beginning of that deletion, and the next
run asks again.

The operator's own deletion of a tenant
([What the operator sees](#what-the-operator-sees)) asks your report too, in its preview and again
as it is confirmed, and waits ten seconds for it (`KEEP_REPORT_READ_TIMEOUT_MS`), since an operator
is waiting. A report that fails or answers later refuses the deletion with
`503 TENANT_DELETION_KEEP_NOT_ANSWERED`, and the server log says why by a code: the record carries
the lines, so no deletion by hand begins without them. Answer within that time for your largest
tenant, or the operator cannot delete it by hand; the run waits up to five hours for it
(`DELETION_STEP_TIMEOUT_MS`).

The tenant's users read the lines too, in the banner of the read-only period (`SC-PRIV-022`):
`TenantAccessBanner` lists them under "Keep for your own records", each as its words and its count,
for every user of the tenant, since whoever needs the receipts is often not its administrator. The
export it offers the administrator is the way to take them along. The words are the line's label in
the locale the banner speaks; where the report names none for it, the label of its language without
the region (`de` for `de-AT`), and otherwise `en`.

- **The route** is `GET billing/access/keep`, behind the tenant's sign-in, mounted wherever
  `subscriptionEnds` is wired. It answers the session's tenant, never one the request names:
  `{ keep: [...] }` while an `ended` reason holds the tenant to reading, `{ keep: [] }` otherwise. It
  carries no mark: a suspended tenant and one being deleted are refused it as every other read
  (`TENANT_SUSPENDED`, `TENANT_BEING_DELETED`), and the banner shows no lines then.
- **Your report is asked on each read.** The banner reads the route once as the page loads, the first
  time the tenant's state says an end holds it to reading, and not again with the state it reads
  every minute: thirty users with the application open ask your report thirty times, not once a
  minute each. Answer from counts.
- **What fails shows nothing.** A report that throws, answers a line it may not, or takes longer than
  ten seconds (`KEEP_REPORT_READ_TIMEOUT_MS`) is answered `{ keep: null }`, with a `200`: the banner
  shows no lines and stays as it was, and the server log says why on `warn` by a code alone —
  `timeout`, the problem with the lines, or `failed` — never what your report threw or answered,
  which may name the tenant's data. The lines are a service to the tenant; neither the banner nor the
  deletion waits for them.
- **A banner of your own** reads the same route through `useTenantKeep` from `@saasicat/ui-vue`, given
  the state `useTenantAccessState` reads, and words a line with `keepLineLabel(labels, locale)`.

#### What happens on the day

- **Due.** A tenant is due from the first moment of its deletion day in the installation's zone,
  while the `ended` reason its end recorded is still open. Where that reason was lifted the tenant is
  not deleted, whatever the end says, and is not reminded either. Nor does its deletion begin while
  a contract of the tenant is in force at that end or begins after it — one a checkout offer
  concluded since, say (`SC-PRIV-026`): the run holds it, writes nothing, does not ask your report
  what the tenant keeps, and asks again on its next run. It reads the contracts once more just before
  the deletion begins, so one concluded while your report answered holds it too. A contract that
  ended before the end, or with it, holds nothing.
- **What the platform holds itself** (`SC-PRIV-030`). A tenant whose subscription is a pilot, or
  that the operator has suspended through the platform, is not deleted on its day, nor after it
  while that holds, and your application writes nothing for it. The run reads `isPilot` through your
  `SubscriptionUsagePort`'s `listByIds`, again just before the transaction that would begin the
  deletion, and the suspension from the tenant's reasons, again in that transaction. Where it cannot
  tell whether the subscription is a pilot — your port fails, or no longer has the subscription —,
  that holds the deletion too, since a deletion cannot be taken back. A suspension that only your
  application keeps — a flag of your own, a blocked sign-in — holds nothing. The run begins nothing
  and does not ask your report what the tenant keeps. The first time a run finds the platform
  holding a deletion on its day or after it, it keeps that moment and the holds it found with the
  end (`deletionHeldFrom`, `deletionHeldBy`), once; a subscription that may be a pilot is no hold it
  found, and nothing is kept of it. While the platform holds the deletion, the tenant's users are
  told no deletion day and no reminder goes out ([A subscription that
  ended](#a-subscription-that-ended)), but a pilot that cancels is still told its day. The
  operator's page names the deletion as due and held, and by what.
- **Once that hold falls away.** Where your application takes the pilot mark off, or the operator
  lifts the suspension, before the deletion day, the reminder then due goes out with the next run
  and the tenant is deleted on its day. Where it falls away on the day or after it, the next run
  deletes the tenant without another reminder, unless something else holds it. A hold counts only
  before the deletion begins: the operator's suspension and the beginning of a deletion lock the
  same reason, so of the two the one that comes second gives way — a suspension confirmed to the
  operator holds the deletion, and one that comes after the beginning is refused
  (`409 TENANT_DELETION_BEGUN`).
- **A change of plan that is due and not made** (`SC-PRIV-035`) holds the deletion too, where you
  pass `pendingPlanQueryPort`: nothing is charged from the date of the change on, and once the
  tenant is deleted nothing can be. The run reads it from the same subscription as `isPilot`, says
  so in the server log as an error once a day, and keeps it with the end as `plan-change-due`. Its
  cause is in the audit log under `SCHEDULED_PLAN_CHANGE_FAILED`
  ([A scheduled plan change comes due](#a-scheduled-plan-change-comes-due)); where no entry is
  there, no run ever tried the change, because your `findDuePendingPlanChanges` does not name it. A
  tenant that never had a contract is not held: it was charged nothing, and an application may leave
  its change lying until it concludes one. Unlike the two holds before it, a run takes this one
  away, not a person: the tenant is told its day and reminded of it as announced, and is deleted by
  the next run after the change was made. A change the end of the subscription settles, one of a
  trial, and a retirement's move that is due hold nothing; the run charges what waited for such a
  move at the lower of the two prices (`SC-PRIC-156`). The wait has no end of its own.
- **What is still owed is charged first.** Before the run begins the deletion of a tenant nothing
  holds, it brings the tenant's account up to date with
  `SubscriberChargeService.recordChargesBeforeErasing`, since the charges are derived from the
  subscription your erasers remove. That writes what `recordDueCharges` writes, and the periods your
  renewal never opened as well. What a contract still misses is not written after the end: an add-on
  in no contract is not charged. The contract an activation still owes is written all the same
  (`SC-CHG-057`), and the run looks once more at what holds the deletion, since a tenant without
  that contract can read as one that never had any. Where any of that fails, the deletion does not
  begin, the server log says why, and the next run tries again. Where the account cannot even be
  read — a row of it holds a value this version does not know, or a store does not answer —, the
  platform holds the deletion for it (`account-unreadable`, counted as held): the tenant's page says
  so, and the operator may delete the tenant all the same and gives up what is owed. Where it can be
  read and only writing the charge fails, the run counts the tenant as `failed`, and the page still
  says that the next run deletes it. It writes nothing for a tenant without a contract whose
  activation owes none, and no period your renewal would not open any more either, such as those
  before an end made at once after the row's window was over. A deletion the operator begins with
  their own hand charges nothing first; its preview [names what is
  lost](#deleting-a-tenant-with-the-operators-own-hand).
- **The brake first.** The run asks the installation's mark once
  ([Mark the installation before the first deletion](#mark-the-installation-before-the-first-deletion)).
  Where the database is not marked, or is marked as another installation, nothing begins — no
  reason, no record, no store called — and the server log says so in one line for the run, with how
  many tenants are due and the command that marks it. The mark is asked again before each store, so
  a mark changed while a deletion is under way stops it before the next store.
- **It begins in one transaction**: the record, with the subscriber, and a `deleting` reason on the
  tenant. From then on nobody is let into the tenant, the operator acting as it included and only
  reading included (`TENANT_BEING_DELETED`); the operator cannot suspend it
  (`409 TENANT_DELETION_BEGUN`), though lifting a suspension that stands is still the operator's; no
  download of its export is recorded or handed out, not even one produced or streamed before the
  deletion began (`409 TENANT_DELETION_BEGUN`); no invoice records or lifts a reason on it, the
  quarter-hourly run's nor a settling payment's (`SC-PRIV-025`, `SC-PRIC-104`); no reminder goes to
  it; and its subscriber is joined to no other until the deletion closes
  (`409 SUBSCRIBER_JOIN_DELETION_UNDER_WAY`), since the deletion keeps its record with that
  subscriber and counts its commercial record after every store. `TENANT_DELETION_BEGUN` is audited.
- **Begun by the operator.** A deletion the operator confirms
  ([What the operator sees](#what-the-operator-sees)) begins in the same transaction, with the
  record naming the operator's role, the kind of reason, the reason as written and when it was
  confirmed, and erases nothing yet: the next run goes on with it as with one it began itself. It
  is audited as `TENANT_DELETION_BROUGHT_FORWARD` before the deletion day and as
  `TENANT_DELETION_RELEASED`, with what held it, after it. While the application is locked for
  maintenance the quarter-hourly run rests, so a deletion confirmed during the lock holds the tenant
  back at once and its stores are erased once the lock ends.
- **Every store counts, then each erases in turn**, the guard after each. A step that fails is
  recorded with the step, the store and a code — the error's own `code`, or its name, and never its
  message, which may name anybody; the stack goes to the server log alone. The next run goes on
  after the last store that confirmed.
- **It closes in one transaction once every store has confirmed.** The record is closed, and the
  rows the platform keeps of the tenant name the role somebody acted in — `tenant-admin`, `operator`
  or `run` — rather than who it was; its reasons lose their notes, and its notices keep how many
  they went to rather than to whom (`SC-PRIV-029`). Every reason still open but the `deleting` one —
  an unpaid invoice, a suspension, the end of its subscription — is lifted by the run, while what
  its subscriber owes stays in the ledger (`SC-PRIV-025`). The `deleting` reason stays open: nobody
  acts in a deleted tenant again. The subscriber's link to the tenant is closed, so the subscriber
  has no live tenant from then on and a returning customer's new subscriber can be joined into it
  (`SC-PRIV-027`). `TENANT_DELETION_CLOSED` is audited.
- **Held instead of begun.** A tenant whose end names no single tenant (`tenant-id-invalid`) or
  which has no subscriber to keep the record with (`no-subscriber`) is not begun either. The server
  log names every reason that holds a tenant in one line — on `error` where it has no subscriber,
  its end names no single tenant, it cannot be told whether its subscription is a pilot, a change of
  its plan is due and not made or its account cannot be read, on `warn` otherwise. Where only the
  platform holds it and the day has come, the line ends with the command that deletes it all the
  same, `<app> tenants delete-now <slug>`
  ([What the operator sees](#what-the-operator-sees)).
- **Said once a day.** The run comes every quarter of an hour, and on a database not yet marked
  every due tenant would be said 96 times a day while everything is as it should be. So a line about
  a held deletion — the brake's for the run, and each tenant's — is said when it first holds, again
  at once when what holds changes (another reason, another number of tenants due), and otherwise
  once each installation day. Each instance keeps this in its own memory, so each says it once, and
  a restart says it again. A failure of a deletion under way is said every time: each is a new
  attempt.

Each run that found anything logs `Tenant deletions: <n> deleted, <n> held, <n> to go on with.` The
record of every deletion is in `subscriber_tenant_deletions` and its two tables of parts
([the data model](../explanation/data-model.md#tenant-deletions)); the operator sees the `deleting`
reason among the tenant's reasons on its page, and where the deletion stands beside them
([What the operator sees](#what-the-operator-sees)).

**Where the brake stops.** It protects against a process meant for another environment. It cannot
tell an environment that was copied from production with its identifier included: a staging
environment whose variables were cloned from production's names `prod`, and so does production's
database restored into it — both agree, and the brake lets the deletion through. Give each
environment its own identifier, and keep it out of what you copy between them.

#### What the operator sees

The operator sees where a tenant's deletion stands on the tenant's page and in its subscriber's
record, and the record of a begun deletion in the subscriber's record — also once the application no
longer has the tenant, when there is no tenant's page left (`SC-ADM-063`, `SC-ADM-021`). The
platform serves both, wherever `adminResources` and `tenantBilling` are on, behind the guards of the
other routes of the administration, read inside `RlsBypassPort`, and announces them in the manifest
as `deletions.read` (`TENANT_DELETION_CAPABILITY`):

- `GET admin/tenants/:slug/deletion` answers `{ deletion }` — the tenant's deletion, or `null`
  where none has begun and no end decides one; a tenant the application does not have is refused
  with `404 TENANT_NOT_FOUND`. `TenantDetailPage` shows it as the section "Deletion", after
  "Access".
- `GET admin/tenants/:slug/changes-not-made` answers `{ changesNotMade }`: which changes of the
  tenant's plan are due and were not made, each with its reasons, empty where none is
  ([A scheduled plan change comes due](#a-scheduled-plan-change-comes-due)). It is announced beside
  the deletion as `subscriptions.changesNotMade` (`CHANGES_NOT_MADE_CAPABILITY`), and
  `TenantDetailPage` shows it above the master data.
- `GET admin/subscribers/:id/deletions` answers `{ deletions }`: those still to begin first, then the
  begun ones, the most recently begun first; an unknown subscriber is refused with
  `404 SUBSCRIBER_NOT_FOUND`. `SubscriberRecordPage` shows them as the section "Deletions", after
  the subscriber's tenants. A tenant without a subscriber has no record and is seen on its page
  alone.
- `POST admin/tenants/:slug/deletion/preview` and `POST admin/tenants/:slug/deletion` are the
  operator's own deletion of the tenant
  ([Deleting a tenant with the operator's own hand](#deleting-a-tenant-with-the-operators-own-hand)),
  announced beside the two as `deletions.deleteNow` (`TENANT_DELETE_NOW_CAPABILITY`).

With `adminResources: { includeController: false }` all of them are mounted all the same, and find
the tenant through your `getTenantDetail(slug)`: a tenant page of your own reads the first two routes
and deletes through the last two, and a record of your own reads the third.

Where a deletion stands is one of six states, decided by the functions the run decides by
(`tenantDeletionStatusOf` in `@saasicat/core`), so the page cannot say otherwise than the run does:

| State         | When                                                                                                                        | What the page says                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Scheduled     | An `ended` reason holds the tenant, its day has not come                                                                    | The day, and what would hold the deletion were the day today                                                   |
| Due           | The day has come, nothing holds it, it has not begun                                                                        | That the next run begins it                                                                                    |
| Halted        | A reason holds it before it begins; once begun, the installation's mark, or a store that took part of the commercial record | Every reason, in the order the run asks them, each with what it names and the act that lets the deletion go on |
| Under way     | It has begun, and a run holds it or none has failed at it                                                                   | Since when, and how many of the stores have erased; a call the run stopped waiting for, where one did          |
| Being retried | A run failed at it and holds it no longer                                                                                   | Since when, how many runs failed, and the last failure by its store, its step and its code                     |
| Deleted       | Every store confirmed                                                                                                       | When                                                                                                           |

A claim counts as held while it is no older than `DELETION_CLAIM_LEASE_MS`. The reasons, and what the
operator does about each; the page offers the operator's own deletion where it can begin, and says
what is in the way where it cannot:

- **Not marked, or marked as another installation** (`installation-unmarked`,
  `installation-differs`): both identifiers and the command — `installation mark prod`, or with
  `--replace` — on the application's command line
  ([Mark the installation before the first deletion](#mark-the-installation-before-the-first-deletion)).
  Before a database is marked, this is the preview: each due tenant's page says that it would be
  deleted and what else would hold it, and before its day what would hold it were the day today,
  so the operator learns before marking which tenants stay all the same.
- **No subscriber** (`no-subscriber`): the tenant has none to keep the record with.
- **A contract runs past the end** (`contract-runs-past-end`, `SC-PRIV-026`): marking the database
  does not delete this tenant.
- **A pilot** (`pilot`, `SC-PRIV-030`): your application takes the mark off where the pilot is to
  end, or the operator deletes the tenant with their own hand.
- **Not known whether it is a pilot** (`pilot-unknown`): your `SubscriptionUsagePort` failed or no
  longer has the subscription, and the server log says which. Once it answers, the run decides
  again; the operator can delete the tenant with their own hand either way.
- **Suspended** (`suspended`): the operator lifts the suspension, or deletes the tenant with their
  own hand.
- **A change of plan is due and not made** (`plan-change-due`, `SC-PRIV-035`): the audit
  log says why under `SCHEDULED_PLAN_CHANGE_FAILED`, and so does the notice on the tenant's page
  where the manifest announces it (`SC-ADM-078`); where no attempt is on record, your
  `findDuePendingPlanChanges` does not name the change. Put its cause right, and a run makes the
  change, charges what waited and deletes the tenant; or the operator deletes the tenant with their
  own hand and gives up what is not charged.
- **Its account cannot be read** (`account-unreadable`, `SC-PRIV-035`): what the subscriber still
  owes cannot be worked out, and the server log says why. Once it can be, the next run charges what
  is outstanding and deletes the tenant; or the operator deletes it with their own hand, and what is
  owed is lost without anybody knowing how much.
- **A store took part of the commercial record** (`commercial-record-lost`): the store and each part
  that fell, before → after. No further store erases; restore what it took, repair the eraser, and
  resume the deletion with `tenants resume-deletion <tenant-id>` on the application's command line
  (the guard in [Erase a tenant's stores](#erase-a-tenants-stores)).

From the deletion day on, each hold of the platform says beside it that the next run deletes the
tenant without another reminder once it falls away, unless something else holds the deletion: taking
a pilot's mark off then, or lifting a suspension, is the go-ahead to delete. The platform's dialogs
for the two say so before they are confirmed (`SC-ADM-071`).

A failure is shown by its code. The platform's own are explained — `timeout`, `invalid-counts`,
`stores-changed`, `tenant-id-invalid`, `unknown` (`TENANT_DELETION_PLATFORM_FAILURE_CODES`) — and
the two that do not pass by themselves say so: `invalid-counts` asks for the eraser to be fixed,
`stores-changed` for the list of erasers to name the stores the deletion began with again. A code
your store threw is shown as the record keeps it.

The record shows when the export was first offered and whether a suspension kept it from being taken
(`SC-PRIV-024`), the day the tenant was told its deletion day, what the tenant was told to keep, each
store with what it counted per category, when it counted and when it confirmed, the commercial record
before and after with a part that fell marked, the reminders with their lead time, when each was
recorded and delivered, its channel and how many it reached (`SC-CANC-038`), and each download of the
export with its day, its size and the role of whoever took it. It also says who moved the deletion
off its day and why: `heldPastDay`, from when a run first found the platform holding it on its day
or after it, and by what — or from when the operator confirmed it, where no run had found it held —;
`byOperator`, the kind of reason, the reason as written and when the operator confirmed it, where
the operator deleted the tenant with their own hand; and `resumptions`, each time the operator
resumed it after a halt, with the reason and the counts of a loss they accepted. It names no person,
also while the deletion is under way and the rows it is read from still do (`SC-PRIV-029`).

#### Deleting a tenant with the operator's own hand

The operator can delete a tenant whose subscription ended in two cases, with the second factor, its
name typed, and the kind and text of a reason (`SC-ADM-019`, `SC-ADM-075`):

- **Before its deletion day**, for a legal reason — abuse, an order from an authority, the tenant's
  own request, another legal reason —, once its end is recorded and the export was offered with it.
- **On the day or after it, where only the platform holds the deletion** — a pilot, a suspension,
  not knowing whether it is a pilot, a change of plan that is due and not made, or an account that
  cannot be read. That the deletion was due is then a kind of reason of its own, `due`, which is
  refused before the day. With a change of plan that is not made, what is not charged since its date
  is lost, and with an account that cannot be read whatever is owed; the page and the command say so.

Everything else refuses it, nothing written: a tenant whose end is not recorded
(`409 TENANT_DELETION_NO_END`), whose deletion has begun (`409 TENANT_DELETION_BEGUN`), or that
nothing holds on or after its day, since the next run deletes it
(`409 TENANT_DELETION_LEFT_TO_THE_RUN`); and whatever holds the run as well, since its cause is the
operator's to put right first — the installation's mark (`409 TENANT_DELETION_INSTALLATION_UNMARKED`,
`409 TENANT_DELETION_INSTALLATION_DIFFERS`), no subscriber (`409 TENANT_DELETION_NO_SUBSCRIBER`), a
contract running past the end (`409 TENANT_DELETION_CONTRACT_STILL_RUNNING`).

- **The preview**, `POST admin/tenants/:slug/deletion/preview`, writes nothing. It answers the
  tenant and its name, the announced day and whether it has come, what holds the deletion or would
  on its day, what a run first found holding it past the day (`heldPastDay`), when the export was
  offered and each download of it, what the tenant keeps, what is not charged yet (`uncharged`), the
  kinds of reason that can be given now and a `digest` of all of it; or, where the operator cannot
  delete the tenant, the `refusal` the confirmation would be refused with.
- **What is not charged yet is said with its amount** (`SC-ADM-080`), since a deletion by hand charges
  nothing first. `uncharged` holds two lists of one net amount per currency,
  `{ currency, amountNet }`, both empty where nothing is open or no charge journal is kept; it is
  `null` where the account cannot be read, for then no amount is known.
    - `due` is what `SubscriberChargeService.recordDueCharges` would charge for this tenant now,
      under the contracts as they stand. Below zero it is a credit the tenant would still get. A
      run of your charging job that succeeds before the deletion still charges it.
    - `awaitingRenewal` is what comes on top once your renewal has caught up. `recordDueCharges`
      charges no period past the window of a row, so where your renewal stopped, `due` leaves out the
      periods it has not opened. A deletion by hand loses them, unless you renew the tenant's rows
      first ([The subscriber's account](#the-subscribers-account)). The automatic deletion charges
      them before it begins.
    - `upToPlanChange` is `true` while a change of plan is due and not made. `due` is then what is
      open up to its date, the periods your renewal has not opened included, and `awaitingRenewal`
      is empty. The time after that date is lost as well, and the page says both.
    - Where a retirement's move is due and not made, both lists also hold what waits for it, at the
      price the automatic deletion charges (`SC-PRIC-156`). Your charging job does not charge that,
      since the move can still come.
    - **What a contract misses can move both amounts.** While the subscription runs or a change of
      its plan is due, `recordDueCharges` first writes what a contract lacks and then charges by it;
      the preview writes nothing. So a run can charge more than the preview names, where the contract
      of an add-on could not be written, or less, where the reduction for a withdrawn feature could
      not. After the end only the contract an activation still owes is written (`SC-CHG-057`), and
      the preview does not name what it would charge. Nothing else is: an add-on in no contract is
      charged by no run, and the preview does not name it either.

    A run that charges one of them between the preview and the confirmation changes the preview, and
    the confirmation is refused.

- **The confirmation**, `POST admin/tenants/:slug/deletion` with
  `{ previewDigest, typedName, category, reason }` and the one-time code in `X-Mfa-Code`, begins the
  deletion ([Begun by the operator](#what-happens-on-the-day)) and answers `tenantId`, `deletesOn`
  and `startedAt`. It weighs everything again: where anything the preview showed has changed since —
  the day, what holds it, what the tenant keeps, what is not charged yet, the export, the name — it
  is refused with `409 TENANT_DELETION_PREVIEW_CHANGED` and the preview as it stands under `preview`.
  A preview holds until something it shows changes, not for a set time. Then, each with `422`: the
  name typed is not the tenant's (`TENANT_DELETION_NAME_NOT_MATCHING`) — compared after trimming,
  with runs of white space as one space and in Unicode NFC, capitals counted —; the kind of reason is
  unknown (`TENANT_DELETION_CATEGORY_NOT_KNOWN`) or `due` before the day
  (`TENANT_DELETION_CATEGORY_NOT_DUE_YET`); the reason is missing, longer than
  `OPERATOR_DELETION_REASON_MAX_LENGTH` characters or holds a NUL character
  (`TENANT_DELETION_REASON_REQUIRED`, `…_TOO_LONG`, `…_INVALID_CHARACTER`).
- **Write the reason without names.** The record keeps it with the subscriber after the tenant is
  gone (`SC-PRIV-029`), and it is the one text there the platform cannot check for a person: the
  file number of an order, not who signed it.
- **Your report of what the tenant keeps** answers within ten seconds, or the deletion is refused
  with `503 TENANT_DELETION_KEEP_NOT_ANSWERED`
  ([What a tenant keeps itself](#what-a-tenant-keeps-itself)).
- **A maintenance lock** stops neither route; it stops the run, so the stores are erased once the
  lock ends.

`TenantDetailPage` offers it in the section "Deletion" where `deletions.deleteNow` is announced and
the deletion can begin — "Delete early …" before the day, "Delete now …" after it — and says what is
in the way where it cannot. Its dialog shows the preview, asks for the kind of reason, the reason
and the name, and then for the one-time code. On the command line, `<app> tenants delete-now <slug>`
shows the preview and the call that deletes; the call, with `--apply` and the digest, asks for the
second factor and, against production, `--yes` ([Extend your CLI](extend-your-cli.md)). A deletion
halted over the commercial record is resumed on the command line alone,
`<app> tenants resume-deletion <tenant-id>` (the guard in
[Erase a tenant's stores](#erase-a-tenants-stores)).

#### What the subscriber keeps afterwards

The deletion of a tenant leaves its subscriber's commercial record whole, and with it the
subscriber's invoice email, its address and its payment methods — for as long as something is still
left between the subscriber and you, and no longer (`SC-PRIV-032`). A claim is left while a charge
is not yet on an invoice, while an invoice still owes something that is not
[written off](#writing-off-an-invoice) or is still to be refunded, while a credit is still
to be paid out or a refund of it is not yet settled at the gateway, and while a payment can still be
reversed: each payment holds until the end of its own period, counted from the day it was recorded
by `payments.reversalDays` as the setting stood that day, so an older direct debit holds after a
newer card payment has ended.

Once no claim is left and no tenant is linked, the quarter-hourly run reduces the subscriber, after
the deletions (`SubscriberShrinkService.shrinkDue`):

1. It writes down the subscriber's customers at the gateways, one for each account a payment method
   or a setup of one names, in `subscriber_shrinks`.
2. It asks each gateway to forget its customer (`PaymentGateway.forgetCustomer`): every payment
   method detached, then the customer deleted. One that is gone already counts as done.
3. In one transaction it decides anew, and then empties the invoice email and the address but the
   country, deletes the payment methods and setups at the customers the gateway confirmed gone,
   forgets the recipients of the notices the subscriber's former tenants were sent, and closes the
   record with what it forgot, in numbers.

The subscriber keeps its customer number, its legal name, its tax identifiers, the checks of its VAT
id and its tax origin; every contract and invoice keeps its own copy of the details it was made
with, the address it was delivered to included.

What stops a reduction, and what you do about it:

- **The installation's mark.** Nothing is forgotten in a database that is not marked as this
  installation's, as nothing is deleted there
  ([Mark the installation before the first deletion](#mark-the-installation-before-the-first-deletion));
  the mark is asked again before every call to a gateway, so a database copied while a run is under
  way deletes no customer of the original.
- **A gateway that does not confirm.** The failure is kept by its code, the platform's side stays
  as it is, and the next run asks only for the customers still left.
- **An account `config/saas.yaml` no longer names.** Its customer cannot be deleted, so the
  subscriber is kept whole until the account is named again.
- **A tenant linked or a claim arisen meanwhile.** The reduction is closed as abandoned, with the
  customers already gone forgotten and everything else kept.

Wherever tenants are served, the start asks for a place to record the reductions
(`subscription-ends.requires-subscriber-shrinks`): `persistence.core.subscriberShrinks` of a shipped
bundle, from the `SubscriberShrink` model, or `tenantBilling.subscriptionEnds.deletion.shrinks`
where you wire it by hand. A `PaymentGateway` of your own implements `forgetCustomer`, and an
application that runs its own scheduler instead of `SubscriptionEndCron` calls
`shrinkDue(new Date())` after `deleteDue`.

The operator reads all of it in the subscriber's record, served beside the deletions and announced
by the same `deletions.read`: `GET admin/subscribers/:id/shrink` answers `{ status, records }`, and
`SubscriberRecordPage` shows it as the section "Personal data after the deletion". The status is
decided by the functions the run decides by (`subscriberClaimsOf`, `subscriberShrinkStatusOf` in
`@saasicat/core`):

| State        | When                                             | What the page says                                                    |
| ------------ | ------------------------------------------------ | --------------------------------------------------------------------- |
| Kept         | A claim is left                                  | Every claim: the invoice and what it owes, a period's last day        |
| Due          | No claim is left, nothing holds it               | That the next run forgets the data                                    |
| Held         | The mark, or an account no longer named          | Which of the two                                                      |
| Under way    | A reduction has begun and not closed             | Since when, how many customers are left, the last failure by its code |
| Forgotten    | The last reduction closed and nothing is held    | When, and what was forgotten, in numbers                              |
| Nothing kept | Nothing is on record and none was ever forgotten | That there is nothing to forget                                       |

A subscriber with a live tenant has no such section, unless a reduction was recorded before the
tenant came. A claim is named by what the subscriber's documents name — an invoice's number, an
amount, a day — and no answer carries an identifier of a gateway, so it can be read out to the
person it is about.

Three limits, so that nobody finds them by surprise:

- **A reversal after the period.** A direct debit returned after the days you named finds no
  contact data; the reconciliation case is yours to settle from the invoice (`SC-ADM-039`). Name
  the period your bank and your gateway actually give.
- **A changed time zone.** The last day of a period is read from the stored moment in the
  installation's zone of today; after a change of `timeZone` it can differ by a day from what was
  shown before.
- **A subscriber joined into another before this release** keeps the contact data it had: a join
  now empties them, and no run looks at a subscriber that was joined.

## Telling Subscribers of a Newer Version

A subscription keeps the plan version it was sold, and a newer one sits beside the plan as an offer
(`SC-SUB-040`). With version notices on, the tenant's administrators also hear of it once, in your
words (`SC-SUB-022`): when the offer appears — not when the version is published — so a version
whose window opens later is told when it opens, and a subscription with a change still to land is
told once it has landed. Each newer version is told once per subscription. There is no reminder,
because doing nothing costs the subscriber nothing.

The notices go through your notice port and are kept in its record
([Notices to a tenant's administrators](#notices-to-a-tenants-administrators)); your port is handed
a `version-offered` notice with the offer as `GET billing/version-offer` answers it: both versions
side by side, the kind of offer, when a switch takes effect. Turn them on:

```ts
tenantBilling: {
    authGuards: [JwtAuthGuard, TenantGuard],
    // notices, subscriptionEnds — as in "Wiring the Standard AppModule"
    versionNotices: {},
},
```

A `SubscriptionUsagePort` of your own needs `listBoundToEarlierVersions`, and the plan repository
`findVersionById`, or the start is refused — without them the platform cannot find whom to tell.

- **Where the run comes from.** The platform runs every quarter of an hour, which needs
  `ScheduleModule` in your application, and pauses while the application is locked for
  maintenance. Set `versionNotices.includeCron: false` to call `VersionNoticeService.sendDue` from a
  scheduler of your own instead.

## Retiring a Version for Running Subscriptions

A subscription keeps its version (`SC-SUB-024`). Sometimes an operator cannot keep a version
running — it costs more to serve than it brings in, or a whole plan is being phased out. Retiring a
version is the orderly way out: the subscriptions on it are told that they continue on a
replacement the operator names, each at the end of one of its terms at least three calendar months
after its notice reached an administrator (`SC-SUB-046`), and may leave without notice until then
(`SC-CANC-023`). A price increase is a
retirement whose replacement costs more: publish the new version first, let it start, then retire
the old one.

**It rests on your terms.** A customer agreed to a version; moving them to another needs a clause in
the terms they accepted. Confirm that your terms carry one, and only then:

```yaml
tenantBilling:
    orderlyRetirement:
        termsConfirmed: true
```

Without it the administration does not offer the action, and the server refuses it with
`RETIREMENT_TERMS_NOT_CONFIRMED`. The setting is a business setting like the notice periods: the
settings page shows it, and a change to it is recorded and reported (`SC-CFG-009`).

**Wiring.** It needs version notices (the section above) and a place to keep each announcement.
Adopt `prisma-fragments/18-version-retirement.prisma` and run
`sql/1.0-a-retirement-is-announced.postgres.sql` once; both shipped bundles then provide
`persistence.tenantBilling.versionRetirements`, and the platform writes on its own transaction
runner. Confirmed terms with nowhere to keep an announcement refuse the start, naming the setting.
A `SubscriptionUsagePort` of your own needs `listBoundToVersion` — both shipped adapters have it —
and has to return each subscription's `pendingChangeVersionId` with it: without it, a subscriber
who took a newer version's offer is reached as if they stayed. A `TenantSubscriptionWritePort` of
your own honours `keepsPendingChange`, which the move passes so that a change the subscriber
scheduled survives it — `scheduledChangeAfterWrite` in `@saasicat/core` says what the columns
become. An `AuditPort` of your own accepts the platform job's actor, whose `userId` is `null`.

**What the operator does.** In the plan cockpit, a version no longer on sale offers "Retire…". The
operator picks the plan the subscriptions continue on — its version on sale is the replacement, of
the same plan or another — and reads the preview before anything is sent: the replacement's prices
beside the retired version's, how many subscriptions move on which date, and the ones it does not
reach and why (`SC-SUB-026`). The announcement asks for the second factor, and it is refused where
the version is still on sale, the replacement is not or has no price in the rhythm a subscription is
billed in, nobody would be reached, or a subscription was reached by another retirement within
twelve months (`SC-SUB-025`, `SC-SUB-028`). A subscription that runs without a contract — none in
force, none that begins later, and not in its trial — is not reached: it agreed to no price, so
there is none to change (`SC-SUB-055`). The preview lists it with the reason `no-contract`. Conclude
a contract with it, through a checkout offer say, and announce again to reach it. Subscriptions that
hold an add-on the replacement includes
whole are counted in the preview's `warnings`, which hold nothing back: the move ends that add-on on
the date (`SC-SUB-061`). The routes are
`GET` and `POST /admin/catalog/plan-versions/:id/retirement` and `GET /admin/catalog/version-retirements`.

**What your port is handed.** One `version-retired` notice per subscription, recorded with the
announcement in one transaction and then sent through the same `SubscriptionNoticePort` as an offer
(`SC-SUB-029`). It carries both versions side by side with their prices, quotas and features
(`retired`, `replacement`, `changes`), the `billingCycle` it is billed in when the retirement takes
effect, the `effectiveAt` instant and `lastDayToCancel` — the last whole calendar day before that
instant in the installation's zone (`config/saas.yaml#timeZone`, UTC where the file names none), on
which it may cancel without notice, and `addOnsEnding` and `addOnsOverlapping`: the add-ons the move
ends on the date and those that run to a day of their own, as they stand when it is sent. A notice
your port could not send is sent by the next quarter-hourly run. A subscription hears of a version's
retirement once: a second announcement of the same version skips the ones the first one told. The
tenant's plan section shows the same notice beside the plan (`SC-SUB-030`).

**An add-on can cost another amount from the date** (`SC-PRIC-154`), where it is priced by the plan
it runs beside and the replacement is a version of another plan. Your message has to say so, since
the subscriber decides by it whether to stay (`SC-SUB-062`). `addOnsRepriced` holds each such
add-on, dearer or cheaper: `bundleName`, `heldNet` and `priceNet` in its own `billingCycle`, and
`fromDay`, the first day of its first period at the new price — not always the day of `effectiveAt`,
as the add-on's period may end later. One sentence each will do, as the shipped card says it: “Your
add-on Warehouse keeps costing €5.00 net/month until then, and €3.00 net/month from 1 December.” The
German one is `versionRetiredAddOnPrice` in the messages of `@saasicat/ui-vue-tenant`. Whoever books
an add-on once the retirement has been told reads its price from the date before they confirm: the
preview of the booking carries it as `priceAtRetirement`, and the shipped dialog says it.

**Nothing happens before the notice arrives.** A retirement counts from its notice reaching at least
one administrator (`SC-SUB-038`). Until then it moves nothing, reminds nobody, offers no switch,
shows nothing beside the plan and changes no charge. For a retirement notice, an answer from your
port with no recipients counts as not sent: the run tries again every quarter of an hour and says so
in the log once a day, so a tenant without an administrator is told once one exists. A notice that
goes out late names the date counted from then — the first end of a term at least three calendar
months after its sending (`SC-SUB-046`) — and its last day to cancel with it. A subscription that
left the version before its notice could go out is not sent one. A subscription is told of one
retirement in twelve months, of a plan version or of an add-on version, counted from delivery
(`SC-BUN-041`): a notice still waiting holds no announcement back, and when it can go out at last it
waits instead while another was told within the twelve months, until those are over. A notice that
waited is sent only while the replacement's plan can carry the add-ons the subscription holds at the
date (`SC-SUB-037`), counting the versions they were told they continue on; it waits while it
cannot. The plan cockpit counts the subscriptions not told yet beside the retired version, and the
replacement cannot be terminated while any of them waits:
`PLAN_TERMINATE_WHILE_NOTICES_UNDELIVERED`.

**The one reminder.** Where staying put costs a subscription something — the replacement is dearer
in the rhythm it is billed in at the date, or takes a feature away or lowers a quota, or an add-on
costs more from the date (`SC-SUB-062`) — the same run reminds it once, 14 days before the date
(`SC-SUB-034`). Your port is handed a `version-retirement-reminder` notice: what the retirement
notice said — its `billingCycle` the rhythm billed at the date and the three lists of add-ons read
again as they stand when it is reminded — and `switchTerms`, what a switch taken now would cost, or
`null` where the subscription cannot switch now. A price that rises only in another rhythm is no
reason to remind. A run that did not happen on the day is caught up until the date. Nobody is
reminded who has cancelled, switched, or leaves the version by the date through a change of their
own. The plan cockpit counts the reminded subscriptions beside the retired version.

**What happens at the date.** The quarter-hourly run that sends version notices also moves every
subscription whose date has come and that is still on the retired version onto the replacement,
keeping its period and its term (`SC-SUB-060`). A run that did not happen is caught up by the next.
A subscription that has ended by its date is left alone, and so is one whose own scheduled change
takes it off the version by then; a change scheduled for later survives the move, and its run makes
the move first where that is still to come (`SC-CHG-052`); one due before the date that changes the
rhythm alone is made before the move
([A scheduled plan change comes due](#a-scheduled-plan-change-comes-due)). The move ends every
add-on the replacement holds whole together with the add-ons that stay, on the date
([An add-on a change or a booking comes to include](#an-add-on-a-change-or-a-booking-comes-to-include)).
The move writes a successor contract, and the charge journal charges every period from the date at
the replacement's price once that contract exists, and every period of an add-on at its price beside
the replacement, however late the move comes (`SC-PRIC-156`, `SC-PRIC-154`). Until then it charges
this tenant nothing from the date on: with a plan at 49 replaced by one at 99 on 1 December, and an
add-on at 5 beside the first and 3 beside the second, November costs 54, and December and January
102 each, whether the move is made on its date or on 10 January. Where no move can come any more,
because the tenant takes another plan, comes back after an end or is deleted, each of those periods
costs the lower of the two prices, line by line, and an add-on the replacement includes ends on the
date: at 49, replaced by 52 from 1 December, whose move fails, and changed to a plan at 99 on the
10th, December costs 49.00 and 35.48 for the rest of the month. The contract keeps the notice period
and the terms the subscriber agreed to. A run that comes only after the subscription has ended still
makes the move: a version at 49 replaced by one at 52 from 1 February, on a subscription that ends
on 1 March and is moved after it, charges 49 for January and 52 for February. Its contract begins in
place of the one in force at the end, on the date or, where that one began later, just after it did,
and ends with the subscription. One ended at once has no contract left to succeed and is not moved,
and the end charges its time from the date the same way; a tenant who ends it so under a feature
withdrawal, or by a cancellation that has landed as they declare it, has a due move made first
(`SC-CHG-051`). Each move is audited as `PLAN_VERSION_RETIREMENT_MOVE`, naming the add-ons it ended
in `addOnsEnded`, by the actor `job:platform:retirement-moves`. The move, the add-ons it ends and
its contract are written on one transaction: where one of them cannot be written, none is, and the
subscription and its add-ons stay as they were. A move that cannot be made is audited as
`PLAN_VERSION_RETIREMENT_MOVE_FAILED`, once per reason, tried again by every run, and shown as
overdue beside the retired version in the plan cockpit, with the ones moved, waiting and ended
(`SC-SUB-033`). One of them carries the reason `no-contract`: the subscription's contract ended
after the announcement and none is in force, so the move would write one nobody concluded; it is
made by the first run after one is (`SC-SUB-055`). `contract-refused` names the refusal in `code`
and its values in `params`, such as the add-on that has no price beside the replacement, and is
audited anew for the next code or add-on; `contract-not-written` carries the store's `error`. Of the
ones not told yet it says why each notice waits — the retirement no longer reaches them, the
replacement's plan could not carry their add-ons at the date, the twelve-month limit, or nobody has
been reached yet, each counted by the first that holds it back (`SC-SUB-039`). With
`versionNotices.includeCron: false`, call `VersionRetirementService.sendUndelivered(new Date())`,
`RetirementMoveService.moveDue(new Date())` and, after everything that is made on its date,
`RetirementReminderService.remindDue(new Date())` from your own scheduler, as you call
`VersionNoticeService.sendDue`. The first sends the notices an announcement could not send at once;
a scheduler without it leaves those retirements waiting for their notice.

**Switching early.** Until the date, the plan section offers the switch to the replacement
(`SC-SUB-059`, `POST /billing/retirement/switch`, for the tenant's administrators). It takes effect
at once and keeps the term. Where the replacement costs more, the subscriber goes on paying what
they paid until the date: the contract the switch writes records the difference as a discount line
"Preis gehalten bis … / Price held until …" (`SC-PRIC-063`). An add-on that runs on and costs more
beside the replacement keeps its price until then too, by a discount line of its own for that
booking (`SC-BUN-116`): with the plan at 49, then 99, and Scan at 12, then 20, a switch on 16
November for 1 February leaves December and January at 61 and makes February 119. `addOnsHeld` in
`retirementSwitch` names each such add-on with the price held, its last day, and the price and the
first day after it; an add-on that moves to another version before the date has two entries, one for
each price. The dialog says a sentence for each, and a page of your own does too. The switch, the
add-ons it ends and that contract are written on one transaction, and it is refused as a plan change
made at once is ([The Subscriber's Account](#the-subscribers-account)). Where such an add-on is paid
to a day your renewal has not moved on from yet, the switch charges its period first and credits the
rest: with DMS at 15 paid to 1 December, a switch on 21 December charges 15.00 and credits 5.32, as
when your renewal came first. The dialog names the 15.00 before the tenant confirms, from
`openPeriods` in `retirementSwitch` (`SC-CHG-053`). The switch opens after a trial and not while a
change is scheduled, nor, onto another plan, while an add-on has a price held by its own early
switch, and it ends the right to cancel without notice, which rests on the version being retired. It
is the one way to the replacement while the retirement reaches the subscription: the version offer
leaves the replacement to it, and offers nothing that takes something away until the move has been
made; a newer version that applies at once is offered beside the notice (`SC-SUB-040`). In a trial
the replacement waits for the trial to end, as the switch does.

**Ending the replacement.** A version subscriptions still move onto cannot be terminated before the
day after the last of their dates; the catalogue refuses with
`PLAN_TERMINATE_BEFORE_RETIREMENT_MOVES` and names the first day it may end (`SC-PLAN-029`). While a
move onto it is past its date and not made, it cannot be terminated at all:
`PLAN_TERMINATE_WHILE_MOVES_OVERDUE`, with how many are waiting.

## Retiring an Add-on Version

An add-on version can be retired the way a plan version is, and for the same reasons. The bookings
on it continue on the add-on's version on sale — a version of the same add-on, so each stays the
same booking with the same term (`SC-BUN-038`).

**Wiring.** It needs the wiring of the section above, the same confirmed terms, and a place to keep
each announcement: adopt `prisma-fragments/19-bundle-version-retirement.prisma` and run
`sql/1.0-an-add-on-retirement-is-announced.postgres.sql` once. Both shipped bundles then provide
`persistence.tenantBilling.bundleVersionRetirements`, and the bookings come from
`persistence.entitlement.subscriptionBundleRepository`. Without either, the administration does not
offer retiring an add-on version and its routes do not exist; retiring plan versions is unaffected.
A `SubscriptionBundleRepository` of your own needs `listOfVersion` and `moveToVersion`, and a
`SubscriptionUsagePort` of your own `listByIds` — both shipped adapters have them — or a start with
confirmed terms is refused, naming the method. With `versionNotices.includeCron: false`, call
`BundleVersionRetirementService.sendUndelivered(new Date())` and
`BundleRetirementMoveService.moveDue(new Date())` from your scheduler as well. It passes over a
booking whose own switch is due on an earlier day than its move: `switchDue`, called after it
([Offering a Newer Add-on Version](#offering-a-newer-add-on-version)), makes that one.

**What the operator does.** On the add-ons page, the status of a version no longer on sale offers
"Retire…". There is nothing to choose: the replacement is the add-on's version on sale. The preview
shows both versions' list prices — each booking is told the price for its own plan, overrides
included — how many bookings move on which date, and the ones it does not reach and why
(`SC-BUN-039`), those of a subscription without a contract among them (`SC-SUB-055`). The
announcement asks for the second factor, and it is refused where the version is
still on sale, the replacement is not or is a version of another add-on, nobody would be reached, a
booking runs at its date, or after it, beside a plan the replacement cannot run beside in its rhythm
— the plan at the date counts a scheduled change and a retirement of the plan version told to take
effect by then, and every plan the subscription is set to move to after it counts too (`SC-BUN-044`)
— a booking runs at its date beside a plan that, together with the other add-ons running beside it,
already holds every feature of the replacement (`SC-BUN-076`, below), or a subscription was told of
a retirement — of its plan version or of an add-on version — within twelve months (`SC-BUN-041`).
After the announcement, every plan change asks the replacement too: the tenant's own change, a plan
version's retirement onto another plan and its early switch are refused where the version a booking
continues on could not run beside the plan the subscription moves to (`SC-BUN-044`): while that date
is ahead and the booking is not cancelled yet, `BUNDLE_REPLACEMENT_DOES_NOT_FIT_TARGET_PLAN`, or
`RETIREMENT_SWITCH_BUNDLE_REPLACEMENT_CANNOT_FOLLOW` for the switch, names that version and its
date, since cancelling it then ends it before the date and the change goes through; otherwise the
refusal names the day the booking can end. A booking that ends by that date, or whose subscription
does, is not asked about it. The add-on's prices follow the plan, as they do for every booking. The
routes are `GET` and `POST /admin/catalog/bundle-versions/:id/retirement` and
`GET /admin/catalog/bundle-version-retirements`. The add-on page shows beside the retired version
how far its retirement has come (`SC-BUN-053`), and of the bookings not told yet why each notice
waits (`SC-BUN-077`): the retirement no longer reaches it, the replacement would not fit at its
date, the plan and the other add-ons already include it (`covered`), another retirement was told
within twelve months, or nobody has been reached yet. The add-on cannot be deleted while bookings
still move onto one of its versions: `BUNDLE_DELETE_WHILE_RETIREMENT_MOVES_PENDING` says how many
(`SC-BUN-051`).

**When it takes effect.** At the first end of the booking's own period — in the rhythm the booking
is billed in — at least three calendar months after its notice reached an administrator; a booking
without a period of its own counts the plan's (`SC-BUN-066`). Until that day the booking may be
cancelled without its minimum term, and the cancellation lands at the end of the period running
(`SC-BUN-045`). A booking cancelled to end by its date is not reached, and it is not reactivated on
the retired version: `BUNDLE_RETIREMENT_REINSTATE_REFUSED` names the version to book and the day it
can be booked from: the one the cancelled booking ends on, or the next where it ends during one
(`SC-BUN-078`). Where the subscription ends by then as well,
`BUNDLE_RETIREMENT_REINSTATE_SUBSCRIPTION_ENDS` says so instead, and where that version cannot run
beside the plan the subscription is on then, or one it is set to move to after it,
`BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_CANNOT_RUN` does; where the plan and the add-ons that stay
already hold every feature of that version on the day it could be booked,
`BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED` says so, with `bundleKey`, `version` and
`replacementVersion` and no day. A booking whose cancellation has landed is answered by the booking
route, as any other. A booking a retirement reached and then cancelled to end by its date — or whose
subscription was — no longer shows the retirement. At its date, the quarter-hour run moves the
booking onto the replacement, keeping its period, its terms and its rhythm, and binds the
replacement whatever its sale by then (`SC-BUN-080`, `SC-BUN-051`) — unless the plan and the other
add-ons include the replacement whole on that date, where the booking ends instead (below). The move
writes the contract with the booking's line on the replacement, marked with the retirement, and the
charge journal charges the booking's periods from the date from that line only, however late the
move came. The two are written on one transaction under the lock on the subscription, or neither is
(`SC-BUN-109`): where the contract cannot be written, the next run tries again, and where the
subscription, an add-on or a contract moved meanwhile, the same run decides the move again. A
booking that has ended by the time a run comes, or whose subscription has, is not moved, even past
its date: it ran on the retired version until it ended, its periods from the date are charged at
that version, and the run asks the journal for them once. Each move is audited as
`BUNDLE_VERSION_RETIREMENT_MOVE` by the actor `job:platform:add-on-retirement-moves`, and one that
cannot be made once as `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED` — with the reason `no-contract` where
the subscription has no contract in force on the date: the contract the move writes names the plan
as well, and nobody agreed to its price (`SC-BUN-092`). The other reasons are `contract-refused`,
with the refusal's `code` and `params`; `contract-not-written`, `add-on-not-ended` and `failed`,
with the store's `error`; `held-not-read` (below); and `subscription-moved`, where what the move
stood on moved before each of `BOOKING_ATTEMPTS` decisions. The contract takes the price of every
add-on for the plan from its version, `pricingOverrides` included, and not from your
`ContractFreezeSourcePort.loadBookedBundles`; one without a price beside the plan leaves the move
due as `contract-refused` with `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`.

**Switching early.** Until its date, the add-on's notice — in the plan section and on
`MySubscriptionBundlesPage` — offers the switch to the replacement (`SC-BUN-106`,
`POST /billing/subscription-bundles/:id/retirement/switch`, for the tenant's administrators, naming
the version the page showed). It takes effect at once and keeps the booking, its period, its terms
and its rhythm; its contract marks the add-on's line as the move's does, so the run at the date
finds nothing left to do. Where the replacement costs more for the plan the add-on runs beside, in
the booking's rhythm, the subscription goes on paying what it paid until the date: the contract
records the difference as a discount line "Preis von … gehalten bis … / Price of … held until …",
taken off each of the booking's periods before the date (`SC-BUN-096`). The switch and that contract
are written on one transaction: a store that fails answers `503 BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN`,
and a subscription, an add-on or a contract that moved meanwhile `409 SUBSCRIPTION_CHANGED`, with
nothing written either way. The difference is priced from the catalogue for the plan the
subscription is on, so the switch opens only while neither that plan nor its rhythm changes before
the date — by a scheduled change, or by a told retirement onto another plan — and refuses otherwise
with `BUNDLE_RETIREMENT_SWITCH_PLAN_CHANGES`. It refuses the same way while such a step is due and
not made yet, whichever version of the plan it leads to: the plan may include the add-on from that
day, and the replacement would be paid for beside it. And it refuses so while the early switch of
the plan holds the price of this add-on (`SC-BUN-116`), until the date the subscriber was told.
While a switch of the booking itself is due and not made, it refuses with
`RETIREMENT_SWITCH_NOT_PENDING`. It opens again, where there is still something to switch, once a
run has made the step; one that no run ever makes — your application passes no
`pendingPlanQueryPort`, or the tenant's cancellation settles it — closes nothing, and the switch is
priced beside the plan and in the rhythm the subscription keeps. A change your
`pendingPlanQueryPort` does not name keeps the switch closed until it does: with the port in place,
a change that is due is one a run is about to make. Where contracts are kept and the tenant has none
in force, a change of the plan that is due closes the switch all the same, since its run makes it
without one; a retirement's move and a switch of the booking wait for a contract, and close nothing.
Once agreed, the difference stays: a change of plan after the switch prices the add-on anew and
takes the same difference off. It opens after a trial, for a booking that runs past the date, and it
ends the cancellation without the minimum term, which rests on the booking being on the version
retired. Where the plan the subscription is bound to, together with the other add-ons running that
no cancellation is declared for, holds every feature of the replacement already — the tenant booked
one that brings the rest after the notice, say —, the switch is refused with
`BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED` (422), whose `bundleName`, `coveredBy` — the plan by
its name in the catalogue first, then each add-on — and `date`, a day, say what holds it, and that
the booking is weighed again on that day and ends then instead of moving where the plan and the
other add-ons still hold it (`SC-BUN-076`, `SC-BUN-113`); for a replacement that adds to a quota,
`BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED_ADDS_QUOTA`, with the same values, says that it moves
on that day all the same. The booking list's `retirementSwitch` is null then. The booking list
carries `retirementSwitch` — what switching now costs, in the rhythm the booking is billed in now —
beside `retirement`, null where the booking may not switch.

**A replacement the tenant already has.** A tenant on Business, which includes the document store,
books the Archive add-on for the export its version 1 brings beside a document store. Version 2
brings only the document store: moved onto it, the booking would pay twice for what Business holds.
So the replacement is weighed against the plan the booking runs beside at its date — the one a
change scheduled by then, or a retirement of its plan version told to take effect by then, moves the
subscription onto; in a trial, the plan booked — together with the other add-ons running that no
cancellation is declared for; the booking itself is not one of them (`SC-BUN-076`). A version held
only in part, and one that grants no feature, are not held. The preview counts the bookings held
whole as the blocker `BUNDLE_RETIREMENT_REPLACEMENT_COVERED` with `count`, `bundleKey` and
`version`, beside and apart from `BUNDLE_RETIREMENT_REPLACEMENT_CANNOT_RUN`: a booking the
replacement cannot run for counts there, held or not. The announcement is refused while either has a
count. A booking whose notice has reached nobody yet and that comes to be held after the
announcement waits, its reason `covered`, and its notice goes out once the plan and the add-ons no
longer hold the replacement — an add-on that brought the rest is cancelled, say; a booking waiting
so still keeps the add-on from being deleted. Where the plan at the date cannot be read — a
scheduled change names a plan version the repository no longer has —, nothing fails for the other
bookings: the preview leaves that booking out of its count, the run holds its notice back, the list
counts it under `nobodyYet`, and the log names the subscriptions once per preview, run or list.
`BundleVersionRetirementService` reads what a scheduled change binds through `PLAN_REPOSITORY_TOKEN`
and `PLAN_CATALOG_SOURCE_TOKEN`, as the plan change preview does, both optional and both in scope
wherever `TenantBillingModule` retires add-on versions; without the repository, a booking whose plan
changes by its date is not weighed, and its notice waits.

**What your port is handed.** One `bundle-version-retired` notice per booking, recorded with the
announcement in one transaction and sent through the same `SubscriptionNoticePort` (`SC-BUN-042`).
It carries the booking (`subscriptionBundleId`), the plan the add-on runs beside at the date
(`planKey`), both versions with their prices for that plan (`retired`, `replacement`, `changes`),
the rhythm the booking is billed in (`billingCycle`), `effectiveAt` and `lastDayToCancel`. A port
that tells the kinds apart has to know this one. As for a plan version, an answer with no recipients
counts as not sent: the retirement waits for its notice, and its date counts from the notice
reaching somebody (`SC-BUN-043`). A notice that waited is sent only while the replacement can run
beside every plan the booking would meet from its date (`SC-BUN-044`). The tenant's plan section and
`MySubscriptionBundlesPage` show the same notice beside the add-on, which the booking list carries
as `retirement` (`SC-BUN-046`).

**The reminder.** 14 days before a booking's date, the quarter-hour run reminds it once where
staying put costs it something (`SC-BUN-056`): the replacement takes a feature away or lowers a
quota, or is dearer for the plan the add-on runs beside at the date, in the rhythm the booking is
billed in then — or not sold in it. Your port is handed a `bundle-version-retirement-reminder`: the
notice again, with both versions priced as the catalogue holds them for that plan when it is sent,
and `switchTerms`, what switching now costs (null where the booking may not switch). A port that
tells the kinds apart has to know this one too. A booking that switched, that has declared a
cancellation, whose subscription ends by the date, or whose notice reached nobody is not reminded —
one whose subscription ends after the date can still cancel or switch, and is; an answer with no
recipients counts as sent, and the reminder is not tried again. The add-on page counts the bookings
reminded beside each retired version. An application that runs the steps from a scheduler of its own
calls `BundleRetirementReminderService.remindDue` last, after the moves and the switches: it names
what the tenant can still do on the plan and the add-ons they have then.

**At the date, a version the tenant already has.** Both runs that move a booking onto another
version of its add-on at a date — the move at a retirement's date, and the switch taken for the end
of the term (below) — ask on that date whether the plan and the other add-ons hold that version
whole, as an offer is asked (`SC-BUN-113`). The plan asked is the one of that day: a change
scheduled for it, or a plan retirement told for it, counts whether the run that makes it came first
or not. The add-ons asked are those running that no cancellation is declared for, each on the
version it runs on that day: a switch of its own, or a retirement it was told of
(`ADD_ONS_AHEAD_TOKEN`, bound where add-on versions are retired), that lands by then moves it; each
holds only what it keeps past that day
([An add-on a change or a booking comes to include](#an-add-on-a-change-or-a-booking-comes-to-include)),
and one whose version that day cannot be read holds nothing. The bookings due to move by that day are
weighed together, as a change of plan weighs the add-ons it includes (`SC-CHG-054`): of two whose
versions that day hold each other with the plan, the dearer per month ends and the other moves, the
older ending where they cost the same, whichever run asks first. A booking with no step of its own
by then never ends here and holds for those due — unless a change of plan scheduled for that very
moment is still to be made: that change weighs every booking, and the booking is weighed as it
will be.
They are read afresh for each booking, so one ended at the date by an earlier run holds nothing,
and the runs of one day end the same bookings in either order.
Where they hold it whole, the booking ends on the date instead of moving: its tenant would pay from
then for what the plan already gives them, and loses no feature by the end. The end is recorded as
an `add-on-ended-by-change` notice whose `by` is
`{ kind: 'add-on-retirement-move' | 'add-on-version-switch', toBundleVersionId }`, the contract the
run writes names the end and has no line for the booking, a switch scheduled is cleared, and nothing
of the booking is charged from the date. The run audits `BUNDLE_VERSION_RETIREMENT_ENDED_INCLUDED`
or `BUNDLE_VERSION_SWITCH_ENDED_INCLUDED` with `coveredBy` and `endedAt`, and its answer counts the
booking neither as moved nor as failed. In a trial the booking ends with nothing recorded and no
contract. The booking moves as before where the version adds to a quota — ending it would take away
a quota the tenant pays for —, where the plan and the add-ons hold only part of it, and where it is
cancelled for a later day that your `SubscriptionBundleRepository` cannot bring forward, having no
`endNow`: it runs to that day on the new version.

Where it cannot be read whether the version is held — a scheduled change names a plan version the
repository no longer has, say —, the booking stays on the version it is on and the step stays due:
the run counts it as failed, logs those bookings once per run, audits `…_FAILED` with the reason
`held-not-read` once per booking until the server restarts, and the next run decides again. A
booking the tenant moves onto another version, or gives another switch, between the run's read and
its end is not ended: `cancel` and `endNow` write the end only while the booking stands on the
version and the switch the run read (`whileOn`). Nothing is credited, no contract is written, the
run neither counts it as failed nor audits it, no end is recorded (`SC-BUN-115`), and it is decided
afresh, by the same run or the next. Where the booking cannot be ended (`add-on-not-ended`), it is
not, nothing is recorded, and the step stays due. The end and its contract are written on one
transaction, so where the contract cannot be written, the booking runs on. That contract keeps the
notice period and the terms the tenant agreed to (`SC-BUN-113`). The add-on page counts a booking
ended at its date as ended, and it no longer keeps the add-on from being deleted; one left on the
retired version because it could not be read counts as overdue, and does (`SC-BUN-053`,
`SC-BUN-051`). Both runs end a booking through `CoveredAddOnEndService` and read the version through
`BUNDLE_REPOSITORY_TOKEN`, the switch run the plan retirements told through
`SUBSCRIPTION_NOTICE_REPOSITORY_TOKEN` too; `TenantBillingModule` provides them wherever it runs
these steps. The plan version a change binds is read through `PLAN_REPOSITORY_TOKEN` and
`PLAN_CATALOG_SOURCE_TOKEN`, both optional; without the repository, a booking whose plan changes by
its date stays due, logged. A run built by hand without the first two moves every booking as before.

A retirement's announcement still refuses a replacement held at its date, and a notice to a booking
that comes to be held still waits, though the end at the date would keep that booking from paying
twice: told, the tenant would read that the add-on moves, and a replacement that adds to a quota
does move.

## Offering a Newer Add-on Version

A booking keeps the add-on version it was made on, and a newer one of the same add-on sits beside
the booking as an offer (`SC-BUN-057`), in the plan section and on `MySubscriptionBundlesPage`: both
versions side by side, priced for the plan the subscription is on, the kind of offer, and when a
switch taken now would take effect. The kind follows the plan's rule, judged with the price in the
rhythm the booking is billed in and no other. Nothing is configured for it: tenant billing offers it
wherever it reads the bookings (`persistence.entitlement.subscriptionBundleRepository`), and the
booking list carries it as `offer`, null where there is none the booking could take — while the plan
or its rhythm is set to change, unless that change is due and nobody makes it, while a switch is
scheduled, for an add-on in `selfServiceBlockedBundles`, where the version cannot run beside the
plan in the booking's rhythm, or where the plan and the other add-ons already hold every feature of
it (`SC-BUN-076`). That plan is the one the subscription is on when the switch would take effect —
the one a change scheduled by then, or a retirement of its plan version, moves it onto, and in a
trial the plan booked —, and the add-ons are those running beside the booking that no cancellation
is declared for; a version held only in part, or one that grants no feature, is offered as before.
Where that plan cannot be read, the booking is offered nothing and the log names the subscription —
once per run for the notices. Beside a retirement told for the version booked, the replacement is
left to the early switch, which holds the price, and nothing that takes something away is offered
until the move has been made; a newer version that applies at once stands beside the notice. While a
change or a move of the plan is due that a run is still to make, and the plan it leads to, together
with the add-ons that stay, holds every feature of the add-on, nothing is offered beside it, since
the add-on ends with that step (`SC-BUN-107`); one that adds to a quota runs on, and its offer
stands. A booking that ends by the retirement's date is not reached by it and is offered as any
other; in a trial, the replacement waits for the trial to end, as the early switch does.

**Taking it.** `POST /billing/subscription-bundles/:id/version-offer/accept` with the version the
page showed and the kind of offer it was (`{ bundleVersionId, class }`), for the tenant's
administrators, audited as `SWITCH_ADD_ON_VERSION` or `SCHEDULE_ADD_ON_VERSION_SWITCH`
(`SC-BUN-107`). `class` may be left out; then the kind is not compared. An improvement and more for
more apply at once and keep the booking's period, terms, rhythm and minimum term; the contract the
switch writes marks the booking's new line (`metadata.addOnSwitch`), and where the new version is
dearer in the booking's rhythm the journal charges the prorated difference for the rest of the
booking's period, as an entry of origin `bundleChange`, and nothing where it is not. The switch and
that contract are written on one transaction: where a store fails, the switch is refused with
`503 BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN`, and the booking stays on its version with nothing charged.
Where the subscription, an add-on or a contract moved while it was made, it is refused with the
offer as it then stands, or with `409 SUBSCRIPTION_CHANGED` where that is still the one shown. In a
trial the booking moves and nothing is charged; a contract concluded to begin later names the new
version from its first day (`SC-BUN-108`). A version that takes something away is scheduled for the
end of the booking's running term — the later of its period end and its minimum term, never after
the subscription ends — and the booking carries it as `pendingBundleVersionId`,
`pendingVersionEffectiveAt` and, in the list, `pendingVersion`. A version named that is no longer
the one offered, or a `class` that is no longer its kind, is refused with
`BUNDLE_VERSION_OFFER_CHANGED` (409) and the offer as it stands — `offer: null` where none is left,
such as for a version the plan and the add-ons came to hold whole since the page was shown; nothing
moves and nothing is written.

**A booking that ends meanwhile.** A switch, at once or for the end of the term, is written only
while the booking's cancellation stands as the request read it (`SC-BUN-112`): the platform hands it
to `moveToVersion` and `scheduleVersion` as `whileCancellation`. A booking that another tab or a run
ended in between stays ended on its version, its credit stands, and the request is answered with
`BUNDLE_VERSION_OFFER_CHANGED` and `offer: null`. Where its cancellation moved in another way and
the version is still offered, the answer is `409 SUBSCRIPTION_CHANGED`, and it can be taken again;
the early switch to a retirement's replacement answers so in either case. The run below leaves such
a booking to its next pass. A `SubscriptionBundleRepository` of your own has to make the
cancellation a condition of the same write, both moments of it, as the shipped ones do; one that
ignores it moves a booking that has ended.

**The switch at the end of the term.** The quarter-hour run makes every scheduled switch whose
moment has come (`SC-BUN-110`): it moves the booking, clears the schedule and writes the contract on
one transaction under the lock on the subscription, or none of it, and audits
`BUNDLE_VERSION_SWITCH` by the actor `job:platform:add-on-version-switches` — unless the plan and
the other add-ons include the version taken whole at that moment, where the booking ends instead, as
at a retirement's date ([At the date, a version the tenant already
has](#retiring-an-add-on-version)). Until then the journal charges no period of the booking from
that moment; a switch that cannot be made stays scheduled and is recorded once as
`BUNDLE_VERSION_SWITCH_FAILED`, with the reasons and values of a retirement's move, and the next run
tries again. The contract records what the tenant agreed to as they took the version. Where a
retirement's move of the booking is due by the same day, the run makes it first; where that cannot
be made, the switch waits with the reason `retirement-move-not-made`, since the add-on would cost
nothing in between. A switch due before the move is made before it. A tenant who takes a newer
version while that switch is due and not made has it made first and is asked again with the version
then offered (`SC-CHG-055`). One due for a subscription without a contract in force is recorded the
same way with the reason `no-contract` and made once one is, since the contract it writes names the
plan as well (`SC-BUN-092`). One whose booking or subscription has ended by the time a run comes is
cleared as `BUNDLE_VERSION_SWITCH_LAPSED` — after the run has asked the journal for the periods the
booking ran on past the moment, at the version it ran on; where the journal cannot record them, the
switch stays for the next run to ask again. It needs the migration
`sql/1.0-an-add-on-switch-waits-for-its-term.postgres.sql`, fragments 05 and 11 as they stand,
`constraints.postgres.sql` applied after it, and version notices on, whose run makes the switch:
without version notices — or with a `SubscriptionBundleRepository` of your own that lacks
`scheduleVersion`, `unscheduleVersion` and `listScheduledVersionsDue` — a version that takes
something away is not offered, which the start says once in its log. With
`versionNotices.includeCron: false`, call `BundleVersionSwitchRunService.switchDue(new Date())` from
your scheduler after the moves.

**What your port is handed.** With version notices on, one `bundle-version-offered` notice per
booking and version, when the offer appears beside the booking (`SC-BUN-060`): the offer as the
booking list shows it. A version the plan and the add-ons hold whole is not told; it is told once
they no longer do. An application that runs the steps from a scheduler of its own calls
`BundleVersionNoticeService.sendDue(new Date())` beside `VersionNoticeService.sendDue`. A
`SubscriptionBundleRepository` of your own needs `listOfVersion` and a `SubscriptionUsagePort` of
your own `listByIds` for it, or a start with version notices is refused.

**Checkout.** An offer concludes a first contract: `CheckoutOfferService.conclude` refuses a tenant
with a contract in force when the offer's would take effect, or one beginning after it, with
`CHECKOUT_OFFER_CONTRACT_IN_FORCE` (`SC-MKT-034`) — also the second of two offers it concludes at
the same moment, in two tabs —, and an offer naming another version of an add-on
the tenant has booked with `CHECKOUT_OFFER_ADD_ON_BOOKED_IN_ANOTHER_VERSION` (`SC-MKT-029`).

**The price before the offer.** A checkout of your own shows the amounts before the tenant confirms.
Take them from `CheckoutOfferPricing`, which the checkout offer module exports beside the service:
inject it with `@Inject(CheckoutOfferPricing)` from `@saasicat/nest/checkout-offer`, never through
`ModuleRef`. `price(selection)` gives the amounts an offer created from the same selection carries,
and refuses what creating it refuses, an unmet feature dependency included. It stores no offer and
holds or redeems no promo code; a code it checks is recorded in the promo code's validation log like
every check (`SC-MKT-031`).

## Withdrawing a Feature

A subscription keeps what it was sold — until a reason outside the platform takes a feature away: a
service it depends on stops, or a law ends or changes it. Withdrawing the feature is the way through.
From the date the operator names, the platform grants it to nobody, whichever plan version, add-on,
frozen contract or special terms grant it (`SC-ENTL-025`); everybody who holds it is told at once,
pays less for the time without it, and may end at once for as long as it is missing.

**Wiring.** It needs version notices (above) and a place to keep each withdrawal: adopt
`prisma-fragments/21-feature-withdrawal.prisma` and run `sql/1.0-a-feature-is-withdrawn.postgres.sql`
once; both shipped bundles then provide `persistence.tenantBilling.featureWithdrawals`, and the
platform writes on its own transaction runner. The administration offers it only where every
subscription it reaches can be found (`SC-SUB-042`): a `SubscriptionUsagePort` of your own needs
`listBoundToVersion` and `listByIds`, a `SubscriptionBundleRepository` of your own `listOfVersion`,
and the plan repository `listVersions`. Without them the action is simply not offered — the
manifest carries no `features.withdraw` capability and the routes answer
`FEATURE_WITHDRAWAL_UNAVAILABLE`. Ending at once a subscription or a booking already cancelled for a
later date needs `endNow` on your `TenantSubscriptionWritePort` and `SubscriptionBundleRepository`;
without it that end is refused with `FEATURE_WITHDRAWAL_END_NOW_UNSUPPORTED` and the cancellation
stands, and everything else works. A booking another request cancelled or removed first is
refused with `409 CANCELLATION_TERMS_CHANGED`, provided your repository's `cancel` throws
`subscriptionBundleAlreadyCancelled` or `subscriptionBundleGone` from `@saasicat/core` for it, as
both shipped adapters do. A booking ends at once on one transaction with the notice its credit is
reckoned from and the contract without it (`SC-BUN-117`): `cancel` and `endNow` of your
`SubscriptionBundleRepository` and `record` of your `SubscriptionNoticeRepository` write on the
transaction they are given, or what they wrote stands where the end is refused. Where a store fails,
nothing of it stands and the end is refused with
`503 FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN`; where the contract is refused, with its reason;
and where the subscription, its add-ons or its contracts moved meanwhile, with
`409 CANCELLATION_TERMS_CHANGED`. The subscription ends at once with the same notice on one
transaction (`SC-BUN-118`): `cancelSubscription` and `endNow` of your `TenantSubscriptionWritePort`
write on it too. Its contract is ended after that; where your store fails there, the end stands, and
the run that records ended subscriptions ends the contract ([a subscription that
ended](#a-subscription-that-ended)).

**What the operator does.** The administration's page "Withdrawn features" lists every withdrawal
with how many subscriptions it reached, how many were told and how many ended at once. "Withdraw a
feature" asks for the feature, the date — now or later, never before the announcement — and the
reason the subscribers read, and shows the preview before anything is sent: every subscription it
reaches with the lines that grant the feature, the ones holding it only through special terms, and
the ones not reached because they end before the date. For each plan and each add-on in each rhythm
it reaches, the operator names a net reduction per whole period, at most the lowest price it
reduces; a line left without one is not reduced. The announcement asks for the second factor, is
refused where the subscriptions it reaches changed since the preview (`FEATURE_WITHDRAWAL_PREVIEW_CHANGED`,
with the preview as it stands), and is audited as `FEATURE_WITHDRAW`. A feature has one withdrawal
not lifted at a time. "Lift" names the date from which the feature is granted again — audited as
`FEATURE_WITHDRAWAL_LIFT` — and ends the reduction and the right to end at once. The routes are
`GET /admin/feature-withdrawals/preview`, `POST` and `GET /admin/feature-withdrawals`, and
`POST /admin/feature-withdrawals/:id/lift`.

**What your port is handed.** One `feature-withdrawn` notice per subscription, recorded once the
withdrawal is and then sent through the same `SubscriptionNoticePort` — read after the withdrawal is
recorded, so a change concluded while it was being announced is reached: the feature, the reason,
`effectiveFrom`, each line it reached with its `reductionNet` (`null` where none was named), and
`specialTerms` where the subscription holds the feature only through them — then no reduction
applies by itself, which is yours to agree in the special contract. Lifting sends one
`feature-withdrawal-lifted` to every subscription still running, and ending at once one
`ended-at-once`, the confirmation of what ended — where the subscription ended, with the last day
its data can be read and the day it is deleted as `deletion` (`SC-CANC-029`). A notice that cannot
be sent at once is sent by the next quarter-hourly run; with `versionNotices.includeCron: false`,
call `FeatureWithdrawalService.sendUndelivered(new Date())` from your scheduler. Nobody is reminded:
doing nothing costs the subscriber nothing.

**What it costs.** The reductions are written into each subscription's contract as generated
discount lines, at the announcement or into the next contract written for another reason
(`SC-PRIC-142`). The journal charges each period less by the reduction for its days without the
feature, off none of them more than that day costs: a plan that is free until an upgrade on the 16th
is reduced from the 16th on. The contract counts it for the same days, as far as they are known when
it is written (`SC-PRIC-141`); where the date falls inside a period already charged, the rest of
that period is credited.
A reduction stays with the line it reached — across a move to another version of the same plan or
add-on that still grants the feature, not past a change of plan or rhythm the subscriber makes, and
not past the end of the subscription: a tenant that comes back, or concludes an offer, pays the price
offered, and only a feature withdrawn after that reduces it (`SC-PRIC-123`).
Where the days without it turn out fewer, the journal takes the difference back under the origin
`reductionTakenBack` (`SC-PRIC-074`); where a cancellation leaves the period costing less than the
reduction holds, it takes back the rest in the same step (`SC-PRIC-143`, `SC-PRIC-136`). A
reduction that moves more than once from the same day writes each further move under its key
followed by `#` and a number (`<key>#1` and on), so a reader of the journal's `sourceRef` matches
that prefix. Ending at once credits the unused rest of what was charged (`SC-PRIC-075`), and a second
credit from the same moment is numbered the same way; the credit is written to the subscriber's
account, and paying it out is yours — SaaSiCat starts no refund.

**What the tenant sees.** `TenantPlanSection` shows each withdrawal beside the plan: why, from when,
what each line is reduced by, and — for the tenant's administrators — "End subscription now" and,
where an add-on grants the feature, "End … now" for that booking, each with what ends, what is still
charged for the time before (`openPeriods`, `SC-CHG-053`) and what is credited read before the click
— and, where the subscription ends, the last day its data can be read and the day it is deleted
(`SC-CANC-024`, `SC-BUN-062`, `SC-CANC-029`). What is still charged does not count the days that
wait for a step a run still makes, because that run charges them, also after the end (`SC-CHG-051`):
those from a scheduled change that is due, unless the end settles it (`SC-CANC-043`), of a booking
also those from the date of a retirement whose move is to come, and those since an activation whose
contract is still to be written (`SC-CHG-057`), of which it credits nothing either. The question
says since when such a step is due and that the time from then until the end is charged once it is
made (`stepStillDue`). `MySubscriptionBundlesPage` shows the same notices above the add-ons. The
routes are `GET /billing/feature-withdrawals` and
`GET`/`POST /billing/feature-withdrawals/:id/end` and `…/:id/bookings/:subscriptionBundleId/end`,
audited as `END_SUBSCRIPTION_AT_ONCE` and `END_ADD_ON_AT_ONCE`. Wherever the section names a feature
as part of a plan or an add-on, a withdrawn one is marked with its reason and date rather than shown
as included or not (`SC-CAT-018`). `OnboardingConfigurator` and `MySubscriptionBundlesPage` mark it
once you hand them the registry from `/billing/feature-registry` as `featureRegistry`; a marketing
page of your own reads the same field there, `withdrawn` — a list, because a feature can be
withdrawn again from the day it returns, each entry with `effectiveFromDays` and `liftedFromDays`,
the days of its dates in the installation's zone (`SC-UI-028`).

**Who concludes while a feature is withdrawn** does so at the price offered, without a reduction and
without the right to end at once, whether it is new or comes back after its subscription ended. So
it is told before it agrees. The dialog a tenant [comes back](#a-tenant-comes-back) through marks
each such feature of the plan chosen beside the price, and there is nothing to wire. A checkout
offer is accepted on a page of your own: read `withdrawn` for each feature of the offer's plan and
add-ons from `/billing/feature-registry`, and show it beside the price. After the conclusion,
`GET /billing/feature-withdrawals` lists only what was announced since, and an end at once because
of an earlier withdrawal is refused with `422 FEATURE_WITHDRAWAL_DOES_NOT_REACH`. An end taken back
before its day concludes nothing anew: the reduction and the right stay.

## Admin Module

`SaaSiCatModule` owns `AdminModule`, `AdminManifestModule` and the
optional `AdminStatsModule`. Configure them in `saasicat.config.ts`:

```ts
export const MY_APP_SAASICAT_CONFIG = defineSaaSiCat({
    // ...core options...
    includeManifestController: false, // the app owns the guarded route
    adminManifestExtraProviders: [AdminManifestConfigFactory],
    adminManifestConfig: {
        useFactory: (factory: AdminManifestConfigFactory) => factory.build(),
        inject: [AdminManifestConfigFactory],
    },
    adminStats: {
        extraProviders: [
            PrismaSubscriptionStatsPort,
            PrismaPromoCodeStatsPort,
            PrismaAuditStatsPort,
        ],
        subscriptionStatsPort: { useExisting: PrismaSubscriptionStatsPort },
        promoCodeStatsPort: { useExisting: PrismaPromoCodeStatsPort },
        auditStatsPort: { useExisting: PrismaAuditStatsPort },
    },
});
```

The app-owned `AdminModule` now contains only project controllers, services
and manifest contributions:

```ts
// admin/admin.module.ts
@Global()
@Module({
    controllers: [AdminController, AdminManifestController],
    providers: [AdminService],
    exports: [AdminService],
})
export class AdminModule implements OnModuleInit {
    constructor(private readonly manifest: AdminManifestService) {}

    onModuleInit(): void {
        this.manifest.register(MYAPP_CORE_MANIFEST_CONTRIBUTION);
        this.manifest.register(PROMO_CODES_MANIFEST_CONTRIBUTION);
        // … more contributions
    }
}
```

## Manifest Contributions

A contribution describes _what your app contributes to the SuperAdmin UI_ — which
capabilities it has, which standard pages are on/off, which KPI cards, which
tenant actions, which project pages (your own pages under `/admin/...`).

```ts
// admin/manifest-contributions/myapp-core.manifest.ts
import type { ManifestContribution } from '@saasicat/core';

export const MYAPP_CORE_MANIFEST_CONTRIBUTION: ManifestContribution = {
    capabilities: {
        'dashboard.read': true,
        'tenants.read': true,
        'plans.read': true,
        'plans.write': true,
        'discovery.read': true,
        'reports.read': true,
        'myapp.tenants.export': true,
    },

    navigation: {
        standardPages: {
            subscriptions: { enabled: false, requiredCapability: 'subscriptions.read' },
        },
        projectPages: [
            {
                id: 'myapp.report',
                route: '/admin/report',
                label: 'Reports',
                icon: 'analytics',
                navSection: 'billing', // a section of the menu; leave it out for none
                requiredCapability: 'reports.read',
                componentKey: 'myapp.report', // the key in your admin's `extensions` map
            },
        ],
    },

    dashboard: {
        kpiCards: [
            {
                id: 'platform.tenants.active',
                label: 'Active tenants',
                endpoint: '/api/v1/admin/stats/dashboard',
                displayHint: { type: 'value+delta', icon: 'business' },
                slotPriority: 90,
                requiredCapability: 'dashboard.read',
            },
        ],
    },

    tenants: {
        actions: [
            {
                id: 'myapp.tenants.export',
                label: 'Export data',
                actionKey: 'myapp.tenants.export', // the key in your admin's `actions` map
                requiresMfa: true,
                requiredCapability: 'myapp.tenants.export',
            },
        ],
    },
};
```

## Custom `AdminManifestController` with Caching + MFA

Disable the standard controller (`includeManifestController: false`) and write your
own that hooks in your app guards and does ETag caching:

```ts
@Controller('admin')
@UseGuards(JwtAuthGuard, SuperAdminGuard, MfaGuard)
@UseInterceptors(AdminBypassRlsInterceptor)
export class AdminManifestController {
    constructor(private readonly manifest: AdminManifestService) {}

    @Get('manifest')
    @Header('Cache-Control', 'private, max-age=60, must-revalidate')
    async getManifest(@Headers('if-none-match') ifNoneMatch?: string) {
        const m = await this.manifest.getManifest();
        const etag = `"${m.build.manifestHash}"`;
        if (ifNoneMatch === etag) throw new HttpException('', HttpStatus.NOT_MODIFIED);
        return m;
    }

    @Post('manifest/reload')
    @RequireMfa()
    reload() {
        return this.manifest.rebuild();
    }
}
```

## Declaring Capabilities / Features / Quotas in Code

On your app's controllers:

```ts
// dms/dms.controller.ts
import { ImplementsCapability, EnforceQuota } from '@saasicat/nest/discovery';
import { RequireFeature } from '@saasicat/nest/billing';

@Controller('dms')
@UseGuards(JwtAuthGuard)
export class DmsController {
    @Post('upload')
    @ImplementsCapability('dms.upload', {
        label: 'Upload a document to the DMS',
        feature: 'DMS',
        kind: 'endpoint',
        owner: 'dms',
    })
    @RequireFeature('DMS')
    @EnforceQuota('storageGb')
    async upload(@CurrentUser() user: AuthenticatedUser, @Req() req: FastifyRequest) {
        return this.dmsService.upload(user, req);
    }
}
```

On the quota providers:

```ts
// modules/platform-adapters/quota-providers.ts
@Injectable()
@DefinesQuota({
    key: 'storageGb',
    label: 'Belegter Speicher (GB)',
    unit: 'gigabyte',
    policy: 'hard',
    feature: 'DMS',
})
export class StorageGbQuotaProvider implements QuotaProvider {
    constructor(private readonly prisma: PrismaService) {}
    async count(tenantId: string): Promise<number> {
        const r = await this.prisma.dmsFile.aggregate({
            where: { tenantId },
            _sum: { sizeBytes: true },
        });
        return Number(r._sum.sizeBytes ?? 0) / 1024 / 1024 / 1024;
    }
}
```

Under row-level security the limit and the count are read in different places. The platform reads
the tenant's plan, and with it the limit, through `RlsBypassPort`, by the tenant id it passes
(`SC-SEC-022`). `count` is yours and runs in whatever frame the quota interceptor runs in — before
your own interceptor has opened the tenant's frame, unless yours runs first. Count by the `tenantId`
you are handed, in a frame of your own for that tenant, or register your frame interceptor so that
it runs before the platform's; the order Nest runs them in is in
[integrating into an existing app](integrate-into-an-existing-app.md#step-6--global-guards-run-before-controller-local-ones).

> After adding/changing any decorator, the app must restart so the
> discovery snapshot is rewritten. Only then do the entries appear on the
> administration's **Features** page (`/admin/discovery`).

## `AdminManifestConfigFactory`

Builds the static configuration for the manifest from the settings in `config/saas.yaml`, the
environment and `package.json`. The plans and features are not part of it: `AdminManifestService`
reads them from `PLAN_CATALOG_SOURCE_TOKEN` on every request, so a plan the operator publishes
reaches the plan editor without a restart.

```ts
@Injectable()
export class AdminManifestConfigFactory {
    constructor(
        @Inject(PLAN_CATALOG_SETTINGS_TOKEN) private readonly settings: PlanCatalogSettings,
    ) {}

    build(): AdminManifestConfig {
        return {
            project: {
                key: this.settings.app.name,
                displayName: this.settings.app.name,
                label: this.settings.app.label,
                icon: this.settings.app.icon,
                logoUrl: this.settings.app.logoUrl,
                environment: this.resolveEnvironment(),
                availableLocales: this.settings.marketing?.availableLocales,
                defaultLocale: this.settings.marketing?.availableLocales?.[0],
            },
            build: {
                platformPackageVersion: readPackageVersion(
                    require.resolve('@saasicat/core/package.json'),
                ),
                appVersion: process.env.MYAPP_VERSION ?? '0.0.0',
            },
        };
    }
    // …
}
```

---

## First-Run Setup (SuperAdmin Bootstrap via the Admin UI)

On the very first start there is no SUPER_ADMIN yet — so there's also nobody who could log in or
create an admin via CLI (chicken-and-egg). The `SetupModule` solves this with a **public,
self-locking** bootstrap endpoint that the shared login page automatically shows as a wizard.

**Security model (two barriers, both must be satisfied):**

1. **Self-disable** — setup runs only while `provisioningPort.countSuperAdmins() === 0`. After the
   first SUPER_ADMIN is created, the endpoint permanently responds with `409 SETUP_ALREADY_DONE`.
2. **Setup token** — a secret set by the operator (env var, default `SETUP_TOKEN`). Without the var
   set, setup is completely disabled (`403 SETUP_DISABLED`); the comparison is timing-safe.

This way, even with a publicly reachable app, nobody can "guess/grab" the first admin.

**You need exactly one app adapter** — the `SuperAdminProvisioningPort` (2 methods). A full
`UserManagementPort` adapter (CLI) satisfies it too, so it can be shared:

```ts
import { Injectable } from '@nestjs/common';
import {
    PlatformUserExistsError,
    type CreateSuperAdminCliInput,
    type PlatformUserDto,
    type SuperAdminProvisioningPort,
} from '@saasicat/core';

@Injectable()
export class PrismaSuperAdminProvisioningAdapter implements SuperAdminProvisioningPort {
    constructor(private readonly prisma: PrismaService) {}

    countSuperAdmins(): Promise<number> {
        return this.prisma.user.count({ where: { role: 'SUPER_ADMIN', deletedAt: null } });
    }

    async createSuperAdmin(input: CreateSuperAdminCliInput): Promise<PlatformUserDto> {
        const email = input.email.toLowerCase();
        const existing = await this.prisma.user.findUnique({ where: { email } });
        // IMPORTANT: throw the shared error — the SetupService maps it to
        // 409 EMAIL_EXISTS (otherwise 500). The guard is `code`-based (realm-safe).
        if (existing) throw new PlatformUserExistsError(email, existing.role);
        const user = await this.prisma.user.create({
            data: { email, passwordHash: await hash(input.password), role: 'SUPER_ADMIN' /* … */ },
        });
        return toPlatformUserDto(user); // password hashing stays app-specific (argon2/bcrypt)
    }
}
```

**Wiring (`AppModule`)** — `SetupModule` MUST come **after** `AdminModule.forRoot` (it injects its
global `MfaService` for MFA enrollment):

```ts
SetupModule.forRoot({
  global: true,
  provisioningPort: {
    useFactory: (prisma: PrismaService) => new PrismaSuperAdminProvisioningAdapter(prisma),
    inject: [PrismaService],
  },
  setupTokenEnvVar: 'SETUP_TOKEN',   // Default; the operator sets the env var
  mfaIssuer: 'MeineApp',             // shown in the authenticator
}),
```

This mounts three public routes under `${apiBase}` (e.g. `/api/v1/admin`):

| Route                      | Purpose                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET …/setup/status`       | `{ needsSetup }` — the login page queries this on mount                                              |
| `POST …/setup`             | creates the first SUPER_ADMIN + MFA enrollment → `{ userId, qrDataUrl, secret, generatedPassword? }` |
| `POST …/setup/confirm-mfa` | verifies the one-time code (token-protected)                                                         |

When authentication is registered as a global `APP_GUARD`, it must return
early for `isSaaSiCatPublicRoute(reflector, context)`. SaaSiCat marks these
setup endpoints itself; the setup token and automatic self-disable remain the
protection for first-run provisioning.

The **QR code is generated server-side** as a data URL (`qrDataUrl`) — the frontend only renders
`<img>`, no QR dependency needed.

**Frontend:** Nothing to do if the app uses the shared `SuperAdminLoginPage` (see
[app bootstrap](build-the-admin-frontend.md#app-bootstrap)). On mount it calls `setup/status` and,
when `needsSetup`, renders the `SuperAdminSetupWizard` instead of the login form. Apps **without**
`SetupModule` get `404` → the wizard stays off, normal login.

> **Prerequisite & order:** `AdminModule.forRoot` imported globally; global `ValidationPipe` active
> (for the setup DTOs); `apiBase` in the admin UI = mount prefix of the `SetupController`.
