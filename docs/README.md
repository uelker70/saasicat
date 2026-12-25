# SaaSiCat documentation

Four kinds of page, because four different questions bring you here. Read the
one that matches the question you have — they are written to be entered
directly, not in order.

| You want to…                           | Go to          |
| -------------------------------------- | -------------- |
| get something running, following along | `tutorial/`    |
| solve one task in your own app         | `guides/`      |
| look up a name, an option, a code      | `reference/`   |
| understand why it is built this way    | `explanation/` |

In a hurry: the [quickstart](quickstart.md) is the shortest path from an
existing NestJS backend to a discovered, packaged and enforced feature — six
actions, no explanation.

Beside those four, and answering a different question again:
[what the product does](requirements.md). Numbered requirements written from the
side of the people it does it to — a tenant, an operator, a developer
integrating it. Not a page to read through; a page to look a decision up in when
the question is "is it supposed to work like that, and why". Each requirement
carries a stable id, and where its reason is not obvious the reason is in it.
Each also says what state it is in, what breaking it would cost, and which test
cases cover it — `pnpm run requirements:gaps` lists the ones nothing covers yet.

## Tutorial

Four parts, each about twenty minutes, each ending in something you can check.
Start here if you have not used SaaSiCat before.

| Part                                                   | You end with                                                             |
| ------------------------------------------------------ | ------------------------------------------------------------------------ |
| [1 — Your first plan](tutorial/01-first-plan.md)       | An endpoint that refuses the 26th note with a 402.                       |
| [2 — The admin panel](tutorial/02-admin-ui.md)         | A SuperAdmin panel showing your capability and the tenants on your plan. |
| [3 — A page of your own](tutorial/03-your-own-page.md) | A page in the sidebar that a capability switch removes.                  |
| [4 — Going live](tutorial/04-going-live.md)            | A container that boots, reports health and cannot be re-bootstrapped.    |

## Guides

| Guide                                                                                            | When                                                                       |
| ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| [Wire the backend](guides/wire-the-backend.md)                                                   | Adding the platform modules to your NestJS app.                            |
| [Build the admin frontend](guides/build-the-admin-frontend.md)                                   | Adding the SuperAdmin UI, or understanding what the scaffolder wrote.      |
| [Integrate into an existing app](guides/integrate-into-an-existing-app.md)                       | Your app already wired the fine-grained modules by hand.                   |
| [Extend your CLI](guides/extend-your-cli.md)                                                     | Adding platform commands to your own CLI.                                  |
| [Mount behind Express](guides/mount-behind-express.md)                                           | Your HTTP stack is Express, with or without Nest.                          |
| [Self-registration](guides/self-registration.md)                                                 | Letting customers sign themselves up.                                      |
| [Take the application offline for a deploy](guides/take-the-application-offline-for-a-deploy.md) | A migration must not race with requests, and tenants should be told.       |
| [Change the feature vocabulary](guides/change-the-feature-vocabulary.md)                         | A feature key is renamed, split, added or dropped under running contracts. |
| [Verify your integration](guides/verify-your-integration.md)                                     | You think you are done.                                                    |
| [Troubleshooting](guides/troubleshooting.md)                                                     | Something is wrong and the message is not obvious.                         |
| [Upgrade to 1.0](guides/upgrade-to-1.0.md)                                                       | Coming from a 0.x release.                                                 |
| [Maintain releases](guides/maintain-releases.md)                                                 | You publish SaaSiCat: a new package, a dist-tag, leaving pre mode.         |

## Reference

Every page here is generated from the sources it describes — a reference page
that is maintained by hand describes what somebody remembered.

| Page                                        | Contents                                                           |
| ------------------------------------------- | ------------------------------------------------------------------ |
| [Module options](reference/options.md)      | Every `defineSaaSiCat` option, from the rules the code enforces.   |
| [Ports](reference/ports.md)                 | Every seam you can implement, with each member's own description.  |
| [Error codes](reference/error-codes.md)     | Every code a platform error carries, and its shipped English text. |
| [Design tokens](reference/design-tokens.md) | Every `--sa-*`, by layer, with its value in both themes.           |
| [UI primitives](reference/ui-primitives.md) | The `Admin*` roster and the props each component takes.            |

The OpenAPI contract for the SuperAdmin API is
`packages/spec/admin-api.openapi.yaml`; the JSON Schemas that govern wire
formats are next to it in `packages/spec/schemas/`. Both are normative: where
code and spec disagree, the spec is the contract and the code is the current
implementation status.

## Explanation

| Page                                                                   | Question it answers                                                                                    |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [The vocabulary](explanation/concepts.md)                              | What is a capability, a feature, a quota?                                                              |
| [From capability to contract](explanation/capability-to-contract.md)   | How does a decorator become something a customer buys?                                                 |
| [Architecture](explanation/architecture.md)                            | Which package does what, and in which order?                                                           |
| [Data model](explanation/data-model.md)                                | Which tables and constraints, and who owns them?                                                       |
| [The invoicing procedure](explanation/invoicing-procedure.md)          | How is an invoice produced, numbered, corrected, archived, accessed and kept, and what of it is yours? |
| [Design guide](explanation/design-guide.md)                            | Why do the admin pages look alike?                                                                     |
| [Test coverage](explanation/test-coverage.md)                          | What is tested, and what is not?                                                                       |
| [The requirements catalogue](explanation/requirements-as-sources.md)   | Where does this page come from, and how is one changed?                                                |
| [Decisions (ADRs)](explanation/adr/0001-source-available-licensing.md) | Why was it built this way, and what breaks if you undo it?                                             |

## What `status: normative` means

Most pages here are prose: they explain, and the code decides. A page whose
front matter says `status: normative` is the other way round — it is the
contract, and an implementation that disagrees with it is wrong.
[The data model](explanation/data-model.md) is one, and the spec package is the
other.
