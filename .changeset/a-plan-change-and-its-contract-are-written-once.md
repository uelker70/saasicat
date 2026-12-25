---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

A plan change and its contract are written on one transaction

Where a store failed as the contract of a plan change was written, the change
had been committed already and was taken back in a second write; where that
failed too, it stood without its contract. The change, the add-ons it ends and
its contract are now written on one transaction, made at once, as a switch to a
newer version or on its date (`SC-CHG-036`, `SC-CHG-037`). Nothing is left to
take back: a failure answers `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` and
nothing was changed, and what moved meanwhile answers
`409 SUBSCRIPTION_CHANGED`.

A plan moved to another rhythm without its contract is charged nothing until
that contract is written (`SC-PRIC-145`). A tenant moved from 49 a month to 490
a year by a flow of the application's own was charged nothing for that year,
because its contract by the month named no price for it.

- **Do this:** call `materializeDuePlanChanges` before the job that renews
  periods. A renewal that opens and charges a period first charges it at the
  price of the plan the tenant leaves.
- **Breaking:** `ContractFreezePort` gains `composeForAChange` and
  `writeOfAChange`; a port of your own, or a stand-in typed as one, implements
  both.
- **Breaking:** `contractFreeze` without a plan repository that has
  `findVersionById` and `findActivePlanVersion` stops the start.
  `SaaSiCatModule` takes `persistence.catalog.planRepository`; name another as
  `tenantBilling.planRepository`.
- **Breaking:** `@saasicat/core` loses the code
  `PLAN_CHANGE_STANDS_WITHOUT_CONTRACT`, `ImmediatePlanChangeInput.putsBack`,
  `SubscriptionPutBack`, `PlanChangeColumns`, `PlanChangeWrite`,
  `subscriptionAsChanged`, `columnsPutBack` and `columnsClaimedByPutBack`.
- **Breaking:** `VersionSwitchService.take` no longer takes a record of what
  stands without its contract; `addOnsShown` is its fourth parameter.
- The run leaves a scheduled change due where an add-on that runs on cannot be
  carried by the plan ahead: not sold beside it, billed in a longer rhythm, or
  without a price for it.
- The contract of a change takes an add-on's price from its version, as the
  preview shows it, not from `ContractFreezeSourcePort.loadBookedBundles`.
- A change whose quoted version cannot be read is refused instead of being made
  at the version on sale, which could cost more.
- A change is rolled back where a `TenantSubscriptionWritePort` of your own
  leaves the subscription on another plan version than its contract names.
- The audit entry `SCHEDULED_PLAN_CHANGE_FAILED` names the store's error and
  the reason `failed`, and no longer says `putBack`.

See "A plan change and its contract are written on one transaction" in
`docs/guides/upgrade-to-1.0.md`.
