---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

The early switch to a retired version's replacement is written with its contract

The switch was committed first and its contract written after. A tenant at 49 a
month, with an add-on at 15, whose version is replaced by one at 99 that
includes it, took the switch early while booking an add-on at 12 in another tab:
the switch was refused, they kept their version, and the next month cost 126
instead of 76. The switch, the add-ons it ends and its contract are now written
on one transaction (`SC-CHG-048`, `SC-SUB-059`). Nothing of it is put back any
more: a store that fails answers `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` and
nothing was changed, and what moved meanwhile answers
`409 SUBSCRIPTION_CHANGED`.

- **Breaking:** the constructor of `RetirementSwitchService` no longer takes the
  `EntitlementService`, which was its fourth argument.
- The contract of the switch takes an add-on's price from its version, not from
  `ContractFreezeSourcePort.loadBookedBundles`.
- `SubscriptionBundleRepository.moveToVersion`, `scheduleVersion` and
  `unscheduleVersion` take the caller's transaction last, and write and read
  back on it where one is given.

See "The early switch to a retired version's replacement is written with its
contract" in `docs/guides/upgrade-to-1.0.md`.
