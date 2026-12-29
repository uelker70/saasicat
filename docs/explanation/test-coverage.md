# Test coverage, and what it does not cover

A percentage is not a risk assessment. This page says which parts of SaaSiCat
are exercised by which suite, what is left, and why that is acceptable — so that
someone deciding whether to depend on this can judge it, and someone changing it
knows where the net has holes.

The numbers are in
[`coverage-baseline.json`](../../coverage-baseline.json), and this page does not
repeat them: a copy would be wrong after the next change. `pnpm run coverage`
fails when they drop, and `pnpm run coverage:update` records them. It builds only what
changed since the last build — each package's `dist/` carries a stamp of the
inputs it was built from (`scripts/build-stamp.mjs`) — and in CI it is the one
run of the unit suites, not a second one. There the packages are divided over
jobs with `--only` and `--except`, and
`tests/every-suite-runs-in-one-part-of-ci.test.js` holds that every package is
measured by one of them.

The longest suite, the one of `@saasicat/nest`, runs there in two shards on a
machine each (`--shard=1/2`). Their numbers cannot be added up, because both run
many of the same lines. So a shard keeps the raw data V8 wrote, and one more job
hands the data of both to one run of Node, which counts them as if the suite had
run whole (`--join=nest`). It refuses shards that together did not run every
test file of the suite exactly once, or that measured two different builds: each
machine builds the package itself, and the build comes out the same every time
(`packages/nest/tsup.config.ts` says what that takes).

## What the numbers say

| Package                         | In the baseline                      | Also covered by                           |
| ------------------------------- | ------------------------------------ | ----------------------------------------- |
| `@saasicat/ui-vue`              | yes                                  | component suite, Playwright               |
| `@saasicat/spec`                | yes                                  | —                                         |
| `@saasicat/nest`                | yes                                  | —                                         |
| `create-saasicat-admin`         | yes                                  | —                                         |
| `@saasicat/cli`                 | yes                                  | end-to-end command runs                   |
| `@saasicat/core`                | yes                                  | codegen drift test                        |
| `@saasicat/adapter-prisma`      | twice, without and with the contract | persistence contract, real PostgreSQL     |
| `@saasicat/adapter-drizzle`     | twice, without and with the contract | persistence contract, real PostgreSQL     |
| `@saasicat/persistence-testing` | yes                                  | it _is_ the contract                      |
| `@saasicat/payment-stripe`      | yes                                  | a local server standing in for Stripe     |
| `@saasicat/tax-de`              | yes                                  | a local server standing in for VIES       |
| `@saasicat/invoice-zugferd`     | yes                                  | veraPDF and the EN 16931 schematron in CI |
| `@saasicat/ui-vue-tenant`       | no                                   | component suite, shipped-source check     |
| `saasicat`                      | no                                   | —                                         |

Some of these need reading twice.

**Two packages carry no percentage, and that is not the same as untested.**
`@saasicat/ui-vue-tenant` ships nothing but source — a consumer's build
compiles it, so there is no `dist/` for the ratchet to instrument. What holds
it is the component suite (`test:component`) and the language-floor check
(`test:shipped-source`), both of which run in CI on every change.
`saasicat` is a pointer package with no code at all; `every-published-package-is-in-the-fixed-group.test.js`
keeps it in the release, and there is nothing else to measure.

**The adapters have two numbers.** Their repository layer — the reason they
exist — is exercised by the persistence contract, which needs a real database.
The first number is the service-free suites alone; the second includes the
contract. Both are recorded and both are checked in the `persistence-contract`
job, which has a part and a PostgreSQL for each adapter.

**`@saasicat/nest` measures its ESM output only.** The package also ships a
CommonJS bundle built from the same sources, which is nearly half of the built
lines and would otherwise be counted as a second, untested copy of code that is
tested. What the CommonJS build can break that ESM cannot — an export resolving
to two identities, a bundle missing a dependency — is checked by
`cjs-entry-identity.test.js` and `dist-is-self-contained.test.js` rather than by
line counts.

## What is not covered, by name

### The adapters no contract reaches

The persistence contract and the integration suites beside it run against a real
PostgreSQL. These adapters appear in none of them:

| Adapter                                                                             | What it does                                                  | Risk if it is broken                                                                                                                            |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `PrismaPromotionRepository`                                                         | reads and writes promotions                                   | **The one to act on.** A checkout offer is priced from what it returns, and it has no test of its own.                                          |
| `PrismaMarketingSettingsRepository`                                                 | reads and writes the languages the public catalogue offers    | The catalogue offers a language too many or too few. No test of its own.                                                                        |
| `PrismaPlanCatalogImportSink`, `DrizzlePlanCatalogImportSink`                       | write an imported plan catalogue                              | An import stops half way or writes wrong rows. Operator-triggered and visible at once; a second import skips what is there and writes the rest. |
| `PrismaSuperAdminBootstrapAdapter`, `DrizzleSuperAdminBootstrapAdapter`             | create the first operator                                     | Setup fails at the one moment somebody is watching it.                                                                                          |
| `PrismaAuditStatsAdapter`, `DrizzleAuditStatsAdapter`                               | aggregate audit rows for the dashboard                        | A KPI card is wrong. No enforcement decision reads it.                                                                                          |
| `PrismaPromoCodeValidationLogRepository`, `DrizzlePromoCodeValidationLogRepository` | record every check of a promo code                            | The number of checks in the admin UI is wrong. A write that fails refuses the check itself, because the service waits for it.                   |
| `PrismaAdminResourcesAdapter`                                                       | lists what the admin UI shows and writes what is edited there | An admin page shows or changes the wrong row. Its unit suite runs it against a stand-in client.                                                 |

`tests/the-coverage-page-names-the-adapters-no-contract-reaches.test.js` holds
the table against the sources: an adapter that is new and in no integration
suite has to be named here, and one that has found its way into one leaves.

Drizzle has no counterpart for five of the Prisma adapters: the admin resources,
the catalogue entries, the marketing projection, the marketing settings and the
promotions. Apart from the table, what it does have is held to the same
contract, and a harness that leaves a part out has to declare that.

### `@saasicat/persistence-testing`

This package _is_ the contract. Its uncovered lines are the assertions that only
run when an adapter fails a case — the error paths of a test harness. Two are
the exception, because the package promises them. Whether a missing part fails:
`tests/fixtures/contract-with-gaps.js` runs the contract against in-memory
harnesses with a part left out, declared, misnamed or not callable. And whether
a race is judged by its order rather than by the clock:
`tests/fixtures/contract-on-a-slow-store.js` runs it against stores that are
slow, that lack locks, and that lock their rows.

## Where the net is thinnest

Ranked by what a failure would cost, not by percentage:

1. **`PrismaPromotionRepository`** — its answer goes into the price of an offer
   without anybody looking at it first. An import writes prices too, but an
   operator starts it and sees what it wrote.
2. **The branches of `@saasicat/nest`**, the lowest of its three figures.
   Branches are conditions, and the conditions in a platform module are mostly
   "is this feature configured" — the shapes nobody runs are configurations
   nobody has yet.
3. **`create-saasicat-admin`** generates a project. Its failure mode is a file
   that does not compile, which the person running it sees at once.

## How to read a change to these numbers

The ratchet only fails on a drop. A rise needs no explanation, a drop needs one
of two: tests for what changed, or a recorded reason with
`pnpm run coverage:update`. There is no threshold to reach and none to argue
about — the only rule is that the number does not get worse without somebody
saying why.
