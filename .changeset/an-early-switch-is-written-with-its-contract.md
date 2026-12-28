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
only of a subscription ended at once (`SC-CHG-051`, `SC-ADM-078`). A tenant who
ends it so themselves, or comes back after its end, before any run came has the
move made first: January at 52 was never charged then, and now is.

A scheduled change waits for a retirement's move that is due before it
(`SC-CHG-052`). A tenant at 99 a month, replaced by 94 on 1 December, who chose
a plan at 29 from 2 December, was charged 215 for November to March where the
scheduled changes were made first, and nobody charged December. Now the run
makes the move first, and it is 280. And a move waits for a change that was due
before it: on a year at 490, changed to 49 a month from 1 December and replaced
by 52 from 1 January, December cost 52 where the change was made after the move,
and now costs 49.

An add-on's switch to another version is written with its contract as well
(`SC-BUN-107`, `SC-BUN-106`). A tenant at 49 with an add-on at 15 took its newer
version at 20 while booking another at 12 in a second tab: the switch was
refused, and the add-on was charged nothing from then on: 61 a month where 76 is
right. The early switch to a retired add-on version's replacement charged 81
there. Now the booking's move and its contract are written on one transaction. A
store that fails answers the new `503 BUNDLE_SWITCH_CONTRACT_NOT_WRITTEN`, also for a
switch taken for the end of the term, and nothing was changed.

So is an add-on retirement's move on its date (`SC-BUN-109`), or the end that
takes its place where the plan and the other add-ons include the replacement. A
booking made as the run moves the add-on no longer fails the move until the next
run: the same run decides it again, and the add-on moves instead of ending where
what would have included it was cancelled meanwhile. Two add-ons of a tenant due
in one run both move in it. And a contract that names such an end keeps the
notice period agreed: with 14 days agreed and none in the configuration, it
recorded none, and with 30 agreed a cancellation on 10 December landed on 1
January instead of 1 February.

And so is a switch taken for the end of an add-on's term, or the end that takes
its place (`SC-BUN-110`, `SC-BUN-113`): what the tenant scheduled is cleared
with it, and where any of it fails, it all stays scheduled for the next run. Two
add-ons of a tenant due on one day both switch in one run. The contract of such
an end records the notice period agreed to as the version was taken, as that of
a switch did. A retirement's move that was due before it is made first, by the
same run: at 49 with an add-on replaced by a version at 20 from 1 December and
switched to one at 10 on 1 January, a run that missed December charged 49 for
it, and for January, and now 69 and 59. The same amounts are charged now where
both runs come only on 10 January, where the switch failed before in every run.
Where the move cannot be made, the switch stays due.

An early switch that ends an add-on before a late renewal charges the time before
first, as a plan change and a newer version do (`SC-CHG-053`, `SC-PRIC-153`). With
an add-on at 15 paid to 1 December and a switch on 21 December to a version that
includes it, nobody charged its December. Now the switch charges 15.00 and credits
5.32, as where the renewal comes first, and the dialog names the 15.00 before the
tenant confirms.

- **Breaking:** `BundleVersionSwitchService` no longer takes the
  `EntitlementService`, which was its fourth argument, and takes the
  `BookingLock` last; so does `BundleRetirementSwitchService`.
- The contract of either switch takes every add-on's price from its version, not
  from `ContractFreezeSourcePort.loadBookedBundles`. One without a price beside
  the plan refuses the switch with `BUNDLE_NOT_PRICED_FOR_THIS_PLAN`.
- **Breaking:** the constructors of `RetirementSwitchService` and
  `RetirementMoveService` no longer take the `EntitlementService`, which was
  their fourth argument.
- **Breaking:** `BundleRetirementMoveService` takes the `BookingLock` last,
  required, and its `makeDueMoveOf` answers `'none-due'`, `'made'` or `'not-made'`
  in place of a boolean. The contract it writes takes every add-on's price from its
  version as well.
- `BUNDLE_VERSION_RETIREMENT_MOVE_FAILED` also carries the reasons
  `contract-refused`, with the refusal's `code` and `params`,
  `subscription-moved` and `failed`, and the store's `error`. Its `putBack` and
  `ended` are gone: nothing is written that would have to be put back.
- **Breaking:** `BundleVersionSwitchRunService` takes the
  `BundleRetirementMoveService`, optional, and the `BookingLock` last, and needs
  the notices. The contract it writes takes every add-on's price from its version
  as well.
- `BUNDLE_VERSION_SWITCH_FAILED` also carries the reasons `contract-refused`,
  with the refusal's `code` and `params`, `subscription-moved`,
  `retirement-move-not-made` and `failed`, and the store's `error`, and no
  `putBack` and `ended` either.
- **Breaking:** `CoveredAddOnEndService` loses `endAllOrNone` and `putBack`, and
  its first constructor argument, the transaction runner. `endUnderTheLock` ends
  add-ons on the transaction it is given. `AddOnSwitchContractTerms` loses
  `agreed`, which `ContractFreezePort.writeOfAChange` is given.
- **Breaking:** `ImmediatePlanChangeInput.restoresQuotedVersion` is gone.
- The contract of the switch and of the move takes an add-on's price from its
  version, not from `ContractFreezeSourcePort.loadBookedBundles`. One without a
  price beside the replacement leaves the move due, and the plan uncharged until
  the tenant chooses again or the application puts it right.
- `PLAN_VERSION_RETIREMENT_MOVE_FAILED` also carries the reason
  `contract-refused`, with the refusal's `code` and `params`, and the store's
  `error` beside `contract-not-written`.
- `SCHEDULED_PLAN_CHANGE_FAILED` also carries the reason
  `retirement-move-not-made`, where the move due before a change cannot be made.
  The change then stays due, and the next run tries both.
- `PendingPlanMaterializationService` takes the `RetirementMoveService` as its
  last, optional argument, as do `SubscriptionReturnService` and
  `EndAtOnceService`, and `RetirementMoveService` takes the
  `PendingPlanQueryPort`.
- **Breaking:** `ContractFreezePort` gains `contractInForceSince(tenantId, at)`,
  which says when the contract in force began. A port of your own implements it.
- `SubscriptionBundleRepository.moveToVersion`, `scheduleVersion` and
  `unscheduleVersion` take the caller's transaction last, and write and read
  back on it where one is given.

- `retirementSwitch` of `GET billing/usage` and the `terms` of
  `409 RETIREMENT_SWITCH_CHANGED` state what the switch charges first in
  `openPeriods`, `null` where nothing. A page of your own shows it beside the credit.
- **Breaking:** `PlanRetirementSwitchTerms` requires `openPeriods`. New in
  `@saasicat/ui-vue`: `RetirementSwitchShape`, where it is optional.

See "A retirement's move and its early switch are written with their contract",
"An add-on's switch to another version is written with its contract", "An add-on
retirement's move is written with its contract" and "An add-on's switch at the
end of its term is written with its contract" in `docs/guides/upgrade-to-1.0.md`.
