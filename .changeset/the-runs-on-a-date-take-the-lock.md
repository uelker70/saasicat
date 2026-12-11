---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

The runs on a date take the lock, and a conclusion ends only what it weighed

A tenant who books an add-on, or moves one onto another version, while the run
makes the change of plan they scheduled no longer goes on paying for an add-on
the new plan includes, nor loses the version just taken; the same holds for a
retirement's move onto its replacement. The run that makes a scheduled change
and the run that makes a retirement's move take the lock on the subscription
that a booking and a change the tenant asks for take — one tenant at a time,
each on a transaction of its own — and write the change or the move together
with the add-ons it ends, each end only on the version read under the lock
(`SC-BUN-089`, `SC-BUN-090`). Where the subscription, the add-ons running or the
tenant's contracts running moved between the run's decision and the lock, the
run decides again, at the moment the change takes effect; where they moved
before each of `BOOKING_ATTEMPTS` decisions, nothing is written, the change
stays due, its audit entry says `subscription-moved`, and the next run makes it.
Where an add-on cannot be ended, nothing of the change or the move is written,
where it used to be written and taken back. A scheduled change the subscriber
scheduled anew or withdrew after the run found it is not made as found: the next
run makes the one scheduled then.

The subscription's record carries the rhythm and the plan version of the change
it schedules, so the lock sees a change scheduled anew in only those too: a
change of plan or an activation the tenant asks for meanwhile is refused with
`409 SUBSCRIPTION_CHANGED`, and a booking is decided again.

The conclusion of a checkout offer ends an add-on it includes only on the
version and with the switch it weighed it on (`SC-MKT-033`): one the tenant
moved since runs on, uncharged, and is answered in `notEnded`.

- For a store of your own: `SubscriptionRecord` gains `pendingBillingCycle` and
  `pendingChangeVersionId`, optional, which `findByTenantId` and
  `findByTenantIdLocked` answer. Left off, a change scheduled anew in its rhythm
  or version alone, between a run's decision and its lock, is made as the run
  found it. The persistence contract checks both reads.
- For a `SubscriptionUsagePort` of your own that leaves `pendingChangeVersionId`
  off its record: the run makes a due change on the version its query found
  (`SC-CHG-033`); answer it, and a change scheduled anew onto another version
  alone, after the run found it, is not made on the version found. The shipped
  Prisma usage adapter answers the version as the row carries it — on a schema
  without the column, nothing, where it answered `null`. A change left because
  it is no longer scheduled as found is said in the run's log.
- Breaking for hand wiring: `PendingPlanMaterializationService` and
  `RetirementMoveService` take a `BookingLock`, required, as their last
  argument; `TenantBillingModule` provides it.
- For a conclusion on a transaction of your own: hand `addOnsIncluded` to
  `endTheAddOnsIncluded` as `conclude` answered it. Its add-ons carry `readOn`,
  the type `AddOnAConclusionEnds` new in `@saasicat/nest/checkout-offer`; one
  without it ends wherever it stands. `AddOnsToEndWithAConclusion` gains
  `readOn`.
- New: the audit reason `subscription-moved` of `SCHEDULED_PLAN_CHANGE_FAILED`
  and `PLAN_VERSION_RETIREMENT_MOVE_FAILED`.
- The persistence contract's cases of a booking written beside a change under
  the lock compare the order of what happened, not the clock, so a busy machine
  no longer fails them.

`SC-BUN-089` supersedes `SC-BUN-088`, `SC-BUN-090` supersedes `SC-BUN-084`, and
`SC-MKT-033` supersedes `SC-MKT-032`; `SC-CHG-033` is new. Composed through
`SaaSiCatModule` with the shipped adapters, there is nothing to do. The upgrade
guide says what a store, a wiring and a conclusion of your own do, in "The runs
on a date take the lock, and a conclusion ends only what it weighed".
