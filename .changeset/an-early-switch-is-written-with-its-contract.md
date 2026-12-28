---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/spec': minor
---

A retirement's move and its early switch are written with their contract

Moving a subscription onto a retired version's replacement was committed first
and its contract written after. A tenant at 49 a month, with an add-on at 15,
whose version is replaced by one at 99 that includes it, took the switch early
while booking an add-on at 12 in another tab: the switch was refused, they kept
their version, and the next month cost 126 instead of 76. With that booking
beside the move on its date, the first month on the replacement cost 161 instead
of 111. The switch or the move, the add-ons it ends and its contract are now
written on one transaction (`SC-CHG-048`, `SC-SUB-059`, `SC-SUB-060`,
`SC-SUB-061`). Nothing of it is put back any more: a store that fails answers
the switch with `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN`, and leaves the move due,
and nothing was changed; what moved meanwhile answers the switch with
`409 SUBSCRIPTION_CHANGED`, and the run decides the move again.

A move that comes only after the subscription ended is made as well, and its
last period charged: at 49 a month, replaced by 52 for the last of two months,
the tenant was charged 49 for both together and now 49 and 52. The tenant's page
in the administration says so, and says that a move will not be made any more
only of a subscription ended at once (`SC-CHG-051`, `SC-ADM-078`).

- **Breaking:** the constructors of `RetirementSwitchService` and
  `RetirementMoveService` no longer take the `EntitlementService`, which was
  their fourth argument.
- **Breaking:** `ImmediatePlanChangeInput.restoresQuotedVersion` is gone.
- The contract of the switch and of the move takes an add-on's price from its
  version, not from `ContractFreezeSourcePort.loadBookedBundles`. One without a
  price beside the replacement leaves the move due, and the plan uncharged until
  the tenant chooses again or the application puts it right.
- `PLAN_VERSION_RETIREMENT_MOVE_FAILED` also carries the reason
  `contract-refused`, with the refusal's `code` and `params`, and the store's
  `error` beside `contract-not-written`.
- `SubscriptionBundleRepository.moveToVersion`, `scheduleVersion` and
  `unscheduleVersion` take the caller's transaction last, and write and read
  back on it where one is given.

See "A retirement's move and its early switch are written with their contract"
in `docs/guides/upgrade-to-1.0.md`.
