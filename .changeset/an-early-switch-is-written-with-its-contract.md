---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/spec': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A retirement's move, an early switch and an add-on's switch are written with their contract

What moves a subscription or an add-on to another version was committed first,
and its contract written after. Whatever the tenant booked in between made the
contract fail. A tenant at 49 a month with an add-on at 15 took the early switch
to a version at 99 that includes it while booking an add-on at 12 in another tab:
the switch was refused, they kept their version, and the next month cost 126
instead of 76. Now the change, the add-ons it ends and its contract are written
on one transaction, or none of them is: for a retirement's move and its early
switch, of a plan or an add-on, and for a newer version of an add-on, taken at
once or for the end of its term (`SC-CHG-048`, `SC-SUB-060`, `SC-BUN-106`,
`SC-BUN-107`, `SC-BUN-109`, `SC-BUN-110`). What a run cannot write stays due, and
where something moved meanwhile, the same run decides it again.

What was charged by nobody before is charged now:

- the time from a retirement's date to the end of a subscription that ended before
  the move came: at 49, replaced by 52 for the last of two months, 49 before and
  101 now, also where they cancelled on its last day, and for subscriptions that
  ended before the update (`SC-CHG-051`, `SC-ADM-078`). The contract of a
  cancelled subscription is marked `terminated` only where it ended the moment it
  was cancelled, or ended under a withdrawal, and no longer by the clock at which
  its end was written;
- the time between a retirement's move and a change scheduled for later, whichever
  run comes first: from 99, replaced by 94 on 1 December, to 29 from 2 December,
  215 before and 280 now for November to March (`SC-CHG-052`). The same holds for
  an add-on;
- the days before a late renewal of an add-on an early switch ends: at 15, paid to
  1 December, a switch on 21 December charges the 15.00 and credits 5.32. The
  dialog names the 15.00 (`SC-CHG-053`).

An add-on's early switch waits for what is due on the plan or the booking and
still to be made by a run, and a newer version of an add-on is not offered while
the plan is due to move to one that, together with the add-ons that stay, holds
every feature of it. A tenant with an add-on at 15, set to change on 1 December
to a plan at 99 that includes it, took the switch to its replacement at 20
before the run had come: 114 from December, and 99 now (`SC-BUN-106`,
`SC-BUN-107`, `SC-CHG-051`). A change that is due and that no run ever makes holds
back neither: both are open and priced beside the plan the tenant keeps, not beside
the one the change names.

A change a tenant scheduled that is due, was tried and cannot be made refuses another
plan and a return after the end, on their own or through a checkout offer, with
nothing written (`SC-CHG-051`). At 490 a year, with the month at 49 chosen from
1 December and the store failing as they chose 99 on the 10th, they were held to a
second year: 980 for the two before, and 871.48 now for the first year and December
to March, 84.48 of it for December. The contract's own code says what to put right,
with `scheduledChange` beside it, and `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` that
something failed, be it only the reading of what is due. A change that waits for a
retirement's move that was due before it and could not be made refuses them too, with
the reason of the move. With STANDARD replaced by 52 a month and 520 a year from 30
November, that tenant paid 1,010 for the first year and up to March, and pays 872.35
now, as after moves on time. Where nobody removes the reason, as where the
replacement has ended, the choice goes through. A retirement's move that
cannot be made on the very day of a change holds that change up no more
(`SC-CHG-052`).

A contract that names the end of an add-on in place of its move keeps the notice
period agreed, not the one configured.

- **Breaking**, for a service built by hand: `BundleVersionSwitchService`,
  `RetirementSwitchService` and `RetirementMoveService` no longer take the
  `EntitlementService`, their fourth argument. `BundleVersionSwitchService`,
  `BundleRetirementSwitchService`, `BundleRetirementMoveService` and
  `BundleVersionSwitchRunService` take the `BookingLock`, required, last but in
  `BundleRetirementSwitchService`, which keeps its `EntitlementService` and takes
  the new `PlanStepsWaitedForService` after the lock. `BundleVersionOfferService`
  takes it last, required, and its `offerFor` the tenant's id first.
  `BundleVersionSwitchRunService` also needs the notices, and takes the
  `BundleRetirementMoveService` before the lock, optional. `CoveredAddOnEndService`
  no longer takes the transaction runner, its first argument.
- `PendingPlanMaterializationService`, `SubscriptionReturnService`,
  `EndAtOnceService` and `SubscriptionCancellationService` take the
  `RetirementMoveService` last, optional, and `RetirementMoveService` takes the
  `PendingPlanQueryPort` so.
- **Breaking:** `CoveredAddOnEndService` loses `endAllOrNone` and `putBack`. Its
  `endUnderTheLock` ends add-ons on the transaction it is given.
- **Breaking:** `ContractFreezePort` gains `contractInForceSince(tenantId, at)`,
  and `AddOnSwitchContractTerms` loses `agreed`: `writeOfAChange` is given what was
  agreed, or `'kept'` where nobody was asked.
- **Breaking:** `ImmediatePlanChangeInput.restoresQuotedVersion` is gone.
- **Breaking:** `PlanRetirementSwitchTerms` requires `openPeriods`, what the early
  switch charges first or `null`, as `retirementSwitch` of `GET billing/usage` and
  the `terms` of `409 RETIREMENT_SWITCH_CHANGED` state it. New in
  `@saasicat/ui-vue`: `RetirementSwitchShape`, where it is optional.
- `SubscriptionBundleRepository.moveToVersion`, `scheduleVersion` and
  `unscheduleVersion` take the caller's transaction last, and write and read back
  on it where one is given.
- `PendingPlanMaterializationService.makeDueChangeOf` answers `'made'`, `'stands'`
  or `{ refusal, isMoved }`, a change tried in vain; `RetirementMoveService.makeDueMoveOf`
  answers `'unread'` where a store failed as it was asked what is due, and
  `{ refusal }` where the move was tried and its cause can be removed.
- New in `@saasicat/core`: `REFUSED_FOR_PUBLISHED_TERMS`, the codes a contract is
  refused with for terms of a published version.
- `TenantPlanSectionI18n` and `PlanChangeWizardI18n` require
  `scheduledChangeNotMade`, and `PlatformErrorBody` has the optional
  `scheduledChange`.
- These contracts take an add-on's price from its version, not from
  `ContractFreezeSourcePort.loadBookedBundles`. One without a price beside the plan
  refuses a switch and leaves a move due.
- A store that fails answers a switch of the plan with
  `503 PLAN_CHANGE_CONTRACT_NOT_WRITTEN` and one of an add-on with the new
  `503 BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN`.
- The audit entries `PLAN_VERSION_RETIREMENT_MOVE_FAILED`,
  `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED` and `BUNDLE_VERSION_SWITCH_FAILED` carry
  new reasons, among them `contract-refused`, and no `putBack` and `ended` any
  more. `SCHEDULED_PLAN_CHANGE_FAILED` also carries `retirement-move-not-made`.

Which reason stands where, every amount and each manual step are in
`docs/guides/upgrade-to-1.0.md`, from "A retirement's move and its early switch are
written with their contract" on.
