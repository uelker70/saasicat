# @saasicat/adapter-drizzle

## What this is

The Drizzle + PostgreSQL persistence adapter for SaaSiCat. Same ports, same
canonical schema and the same executable contract as
`@saasicat/adapter-prisma` — `@saasicat/persistence-testing` runs the
identical suite against both adapters in CI, which is what makes "swap the
ORM, keep the guarantees" a verified claim.

## What this is not

Not a drop-in equal of `@saasicat/adapter-prisma`. It implements the core
persistence slices — plans, plan versions, subscriptions, audit, MFA, promo
codes and their redemptions — and the contract suite marks what is missing as
skipped rather than passing. Check the shipped-adapter table below before
choosing it for a deployment that needs the whole surface.

Not a schema owner either: the tables come from `@saasicat/spec`, and your
Drizzle schema declares them. It does not create or migrate anything.

## Quickstart — the bundle

```ts
import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { drizzlePersistence } from '@saasicat/adapter-drizzle';
import { aesGcmSecretSealer } from '@saasicat/nest/platform';

const db = drizzle(new Pool({ connectionString: process.env.DATABASE_URL }));

SaaSiCatModule.forRoot({
    planCatalog: loadPlanCatalogFromFile({ path: 'config/saas.yaml' }),
    controller: { guards: [JwtAuthGuard] },
    imports: [AuthModule],
    persistence: drizzlePersistence({ db }),
    // Not the bundle's to supply: the key that seals the SuperAdmin's second factor.
    adapters: { secretSealer: aesGcmSecretSealer(process.env.SECRET_SEALER_KEY) },
    entitlement: {},
});
```

`drizzlePersistence({ db })` accepts a ready Drizzle database (any pg
driver — node-postgres, postgres.js) or an injection token, and returns the
same `SaaSiCatPersistenceAdapter` bundle shape as `prismaPersistence()`.
Options: `passwordHasher` (enables `core.superAdminProvisioning`),
`rlsIntegration` (declares the `rowLevelSecurity` capability — this bundle
does not lift a row policy itself, unlike the Prisma one; with row policies,
bind an `RlsBypassPort` of your own in `adapters` that sets the setting your
policies read inside one transaction), `notAdopted` (the canonical models your schema
leaves out, as `saasicat schema check` prints them; the bundle leaves out what
needs them) and `transactions`.

`transactions: { maxConcurrent }` bounds how many of the platform's
transactions are open at once; the rest wait in arrival order before they
open. Set it below your pool's `max` — the pool size minus five is a sound
start — so that the reads a transaction waits on can still get a
connection. Why, and what is counted, is the same as for
[`@saasicat/adapter-prisma`](../adapter-prisma/README.md#transactions-under-load).
How long a transaction or a connection wait may take is the pool's own
setting (`connectionTimeoutMillis`, `statement_timeout`); the wait for a place
has none. Every runner on one database handle shares the bound; wired by hand,
provide the options as `DRIZZLE_TRANSACTION_OPTIONS_TOKEN`.

## Schema

The adapter queries the canonical tables from
`@saasicat/spec/sql/reference-schema.postgres.sql` (+
`constraints.postgres.sql`) — apply that DDL in your migrations. The
exported `saasicatSchema` table map is **query-side only** (not for
drizzle-kit migrations); mix it freely with your own app tables:

```ts
import { saasicatSchema } from '@saasicat/adapter-drizzle';

const active = await db
    .select()
    .from(saasicatSchema.subscriptions)
    .where(eq(saasicatSchema.subscriptions.tenantId, tenantId));
```

Conventions the adapter upholds for Prisma parity on the shared schema:

- `id`/`updatedAt` have no DB defaults — the adapter generates
  `crypto.randomUUID()` and timestamps app-side, like the Prisma client.
- Enum columns are declared as `text`; Postgres coerces parameterized
  values to the enum types (covered by interop tests).
- Row counts for the atomic promo mutations come from `RETURNING`, which
  behaves identically across Drizzle pg drivers.

## Shipped adapters

Identical port coverage to `@saasicat/adapter-prisma` (see its README for
the table): transaction runner, subscription/plan-version repositories
(row-locked `findByTenantIdLocked`), the three promo repositories with
atomic `claimSlot`/`releaseSlot`/`markExhaustedIfFull` and the slots held for
checkouts, audit
write/query/stats, MFA, RLS bypass, SuperAdmin bootstrap
(`PASSWORD_HASHER_TOKEN`), plan-catalog read/import sinks, the record of the
applied settings, the maintenance windows, the mark of the installation, the
record of each tenant's deletion, the record of what each subscriber was told,
the retirements of plan and add-on versions, and the
`ZeroPromoRevenueDeductionAggregator` default.
Not shipped: registration persistence and `FirstTimeCustomerCheck` — same as the
Prisma adapter.

Manual wiring binds the db via `DRIZZLE_DB_TOKEN`.

## Tests

```bash
pnpm --filter @saasicat/adapter-drizzle test              # wiring/schema sanity
SAASICAT_TEST_DATABASE_URL=postgresql://postgres:test@localhost:5432/postgres \
pnpm --filter @saasicat/adapter-drizzle test:integration  # contract vs. real PG
```

The integration run applies the normative reference SQL and executes the
`@saasicat/persistence-testing` contract plus drizzle-specific interop
tests. **The database is disposable: the harness drops and recreates its
`public` schema.** The files run side by side, each on a database of its own
beside the one you name: `<name>_1`, `<name>_2` and so on.

## Next

- [Ports and adapters](../../docs/explanation/adr/0007-ports-and-adapters.md) — why the seam is here
- [Data model](../../docs/explanation/data-model.md) — the tables and their constraints
- [`@saasicat/persistence-testing`](../persistence-testing/README.md) — the contract this passes
