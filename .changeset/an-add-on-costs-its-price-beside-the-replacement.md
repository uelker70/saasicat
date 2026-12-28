---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

From a retirement's date an add-on costs what it costs beside the replacement

An add-on can cost another amount beside another plan. Where a retired version is
replaced by one of such a plan, the first month from the date was charged at the
old amount even where the move came on time, and every month until it came where it
was late. With a plan at 49 replaced by one at 99 on 1 December, and an add-on at
5 beside the first and 3 beside the second, December and January cost 104 each
where the move was made on 10 January. Now they cost 102 each, whenever it is made;
a dearer add-on is charged from the date in the same way (`SC-PRIC-154`).

While such a move is due and not made, the account charges the tenant nothing
from its date on, the add-ons included, as it does for a scheduled change, and
the move charges what waited. An add-on the replacement includes is no longer
charged from the date and credited afterwards. Periods already charged stay as
they are. A trial converted on the very date, before the move, is charged with
the move, so `TrialConversionService.convert` answers no `charges` there.

Time in which the tenant was under no contract stays uncharged, also where the
move is made late (`SC-SUB-055`): its contract prices from the first contract
after the date, and its confirmation names that day. Where the contract runs out
after the date, the account waits for the move under a later one, the add-ons
included, and charges neither until it is made, nor ever where none follows. A
change the tenant scheduled themselves, made after their contract ran out, no
longer charges the months without one either, and writes no contract that runs
on past that end (`SC-CHG-040`). The late move of an add-on alone charges every
month since the new contract at the replacement's price (`SC-BUN-109`); it left
out those before the move.

A move or a scheduled change made late leaves each discount in the agreement it
was made in (`SC-PRIC-123`): one that ended with a contract that ran out comes
off no period after it, and one agreed later comes off none before it.

An add-on booked that ends another it includes now has the move, or a scheduled
change that is due, made first, and is refused once with `409
SUBSCRIPTION_CHANGED` (`SC-CHG-051`): the page then shows the credit that is
booked.

The subscriber reads the new price before the date (`SC-SUB-062`): in the notice,
in the reminder, which now also goes out where only an add-on gets dearer, on the
card beside the plan, and in the dialog of an add-on booked meanwhile.

**What you do:** the message is yours. Say `addOnsRepriced` of the
`version-retired` and `version-retirement-reminder` notices in it: for each add-on
its name, both prices with their rhythm, and the day the new one begins.

- **Breaking:** `ChangeNotMadeCharging` loses `'not-the-plan'`, and a language of
  your own for the administration the two texts of that name. A move that is due
  and not made is answered with `'nothing'`.
- **Breaking:** `VersionRetiredNotice`, `VersionRetirementReminder` and
  `RetirementReachedRow` require `addOnsRepriced`, and `TenantPlanSectionI18n`
  written in full `versionRetiredAddOnPrice` and `bundlePreviewPriceAtRetirement`.
  The preview of a booking carries `priceAtRetirement`.
- **Breaking**, for a service built by hand: `BundleRetirementReminderService`
  takes the `PlanStepsWaitedForService` last, required. `SubscriberChargeService`,
  `ChangesNotMadeService` and `RetirementReminderService` take one more argument
  last, optional.
- **Breaking:** `ContractFreezePort` gains `underContractFrom(tenantId, from, until)`.
- A reminder names the add-ons as they stand when it is sent, not as the notice
  did. A `version-retired` notice recorded before this version has no
  `addOnsRepriced`, and the card that repeats it does not name the new price.

The steps are in the upgrade guide's section "An add-on costs its price beside the
replacement from a retirement's date".
