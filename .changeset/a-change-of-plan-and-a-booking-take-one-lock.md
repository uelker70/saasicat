---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

A change of plan and an add-on booking take one lock

A tenant who changes the plan in one tab while booking an add-on in another no
longer goes on paying for an add-on the new plan includes, nor loses the version
of an add-on just taken. A change of plan or plan version the tenant asks for —
made now or scheduled, a version offer taken, the early switch to a
retirement's replacement — and the activation at onboarding take the lock on
the subscription that an add-on booking and the conclusion of an offer take,
and are written on its transaction together with the add-ons they end, each end
only on the version read under the lock. They are decided once: where the
subscription, the add-ons running or the tenant's contracts running moved since,
the route answers `409 SUBSCRIPTION_CHANGED`, and nothing is written — no plan,
no end, no record, no code redeemed. A checkout offer concluded in another tab
counts, even one that left the subscription row as it was; an add-on booking
decided before it is decided again against its contract. Where a store fails
while they are written, nothing is written either, and the request fails: a
change no longer stands with its add-ons running where it could not be taken
back, and an activation no longer stands without the ends it could not write.
An activation still stands where an add-on moves as it is ended: that one runs
on, and `warnings` name it (`SC-BUN-088`).

Onboarding no longer sets the plan of a subscription concluded through a
checkout offer while that agreement runs, through every contract that replaced
the offer's: it answers `409 SUBSCRIPTION_CONCLUDED_FROM_OFFER` with the
`offerId` and the `effectiveFrom` of the contract the agreement runs on, and
writes nothing. The plan route changes such a plan (`SC-CHG-032`).

The contract of a change, its charges and the take-back where the contract
cannot be written follow once the lock is let go, as before. The runs that make
a scheduled change or a retirement's move on its date take no lock yet.

- Breaking for a store of your own: `TenantSubscriptionWritePort`'s
  `changePlanImmediate`, `schedulePlanChange` and `applyOnboardingSelection`
  take an optional last `tx`, run every read and write on it and call
  `redeemPromo` with it; a store that writes beside it waits for its own
  caller's lock until the transaction times out, or is refused under row-level
  security. The shipped adapters lock the subscription row `FOR NO KEY UPDATE`
  where they took `FOR UPDATE`. The persistence contract checks each.
- Breaking for a store of your own: `SubscriptionContractRepository.list` takes
  an optional last `tx` and reads on it: the lock reads the tenant's contracts
  again on its transaction. A store that reads beside it misses a contract
  written there, or is refused under row-level security. The persistence
  contract checks it.
- New: `SubscriptionContractFilter.runningFrom`, the contracts in force at a
  moment or beginning after it, which the lock reads. A store of your own
  should put it into its query: one that ignores it hands the lock the whole
  history, which stays correct but grows slower under the lock with every
  contract the tenant leaves behind.
- Breaking for hand wiring: `TenantBillingModule` provides and exports
  `BookingLock` with or without a `subscriptionBundleRepository`, so it needs
  `TRANSACTION_RUNNER_TOKEN`, `SUBSCRIPTION_REPOSITORY_TOKEN` and
  `ENTITLEMENT_SERVICE_TOKEN`, which `EntitlementModule` exports; and
  `TenantBillingController`, `VersionSwitchService` and
  `RetirementSwitchService` take a `BookingLock`, required. A persistence
  bundle that cannot lock a row was refused at start-up with tenant billing
  already; the refusal now says why (`SC-COMP-024`).
- A page of your own that changes the plan, takes a version offer or switches
  early reads `409 SUBSCRIPTION_CHANGED` as a step to read again, as
  `PlanChangeWizard` and `TenantPlanSection` do. `OnboardingConfigurator` shows
  the message your `submit` hook throws.
- New: `SUBSCRIPTION_CONCLUDED_FROM_OFFER`, with English and German texts, and
  `BookingLock.writeAsDecided`.

`SC-BUN-088` supersedes `SC-BUN-086`, `SC-COMP-024` supersedes `SC-COMP-023`,
and `SC-CHG-032` is new. Composed through `SaaSiCatModule` with the shipped
adapters, there is nothing to do. The upgrade guide says what a store, a wiring
and a page of your own do, in "A change of plan and an add-on booking take one
lock".
