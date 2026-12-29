---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

The time since a retirement's date is charged where its move never comes

A tenant pays 49 a month for a version that is replaced on 1 December by one at 52,
and the move fails. Once they took another plan on the 10th, no run made that move
any more, and December was never charged: 49, then nothing, then 99. Now the change
charges the time since the date first, at the lower of the price paid and the one
announced: 49.00 for December and 35.48 for the rest of it on the plan at 99
(`SC-PRIC-156`). So do a newer version of the plan, an activation, an end at once, a
return after the end and an offer concluded then, and the run that deletes a tenant.
An add-on the replacement includes ends on the date and is charged nothing from it;
what was paid beyond is credited, and the page says since when it is over and that
it can be booked again. A tenant who does nothing is charged nothing until the move
is made, as before. The first run after the update also charges or credits this time
for tenants who left the version before it, where no later period is charged yet, and
an add-on however long ago: if you billed it yourself, read the upgrade guide first.

What is shown before the click is what is booked. The preview of a plan change,
the offer of a newer version and the return name those periods in `openPeriods`,
in the same rhythm as well, and the question before an end at once names them
above the credit: "We have not yet charged you 49.00 net for 1 December to 31
December. We do so as it ends and invoice it separately." An end at once beside a
scheduled change that is due and could not be made names no credit any more for a
period not charged yet: at 99 and 3 a month, the page and the answer said 72.39, and
the account booked nothing (`SC-PRIC-075`). Both say in `stepStillDue` since when that
change is due, and the question says that the time from then until the end is
charged once it is made (`SC-CHG-051`). Where trying the change first moves
what was shown, nothing ends, and the question is asked again.

Where a scheduled change is due and its contract is refused, the page of another
plan or of a return says so before the tenant confirms, with the reason, as the
click does (`SC-CHG-051`).

- **Breaking:** `EndAtOncePreview` requires `openPeriods`, `null` where nothing is
  still charged for the time before, and `stepStillDue`, `null` where no step of the
  plan is left due. `TenantPlanSectionI18n` written in full needs
  `endAtOnceOpenPeriods` and `endAtOnceStepStillDue`.
- **Breaking:** `TenantPlanSectionI18n` and `PlanChangeWizardI18n` written in full
  need `addOnEndedAtRetirement` and `addOnEndedAtRetirementNothingToCredit`.
- **Breaking:** `SubscriptionReturnService.openPeriodsBeforeAConclusion` is
  `accountBeforeAConclusion`, which answers `{ openPeriods, creditedNet }`.
- An entry of `addOnsEnding` may carry `endedOn`, the day before the change on which
  the add-on ended; the hints are `ADD_ON_ENDED_AT_RETIREMENT` and
  `ADD_ON_ENDED_AT_RETIREMENT_NOTHING_TO_CREDIT`. `earlierContractNet` of a return
  or a conclusion also names what is credited of the time before.
- **Breaking:** `ChangeNotMadeCharging` loses `'never'`, and a language of your own
  for the administration the text of that name. A move nobody makes any more is
  charged with the end and not listed.
- A reason in `blockers` may carry `scheduledChange: { planKey }`: it is about the
  change scheduled before.
- New in `@saasicat/nest/billing`: `AnnouncedMoveService`, which
  `SubscriberChargeService`, `AddOnsBesideAChangeService`,
  `PlanChangePreviewService` and `VersionOfferService` take, optional.
  `SubscriberChargeService` gains `recordWaitedOn` and `accountOfAnEndAtOnce`,
  `SubscriptionReturnService` gains `recordWhatAMoveHeld`.
- `SC-PRIC-156` supersedes `SC-PRIC-062`, `SC-PRIV-034` `SC-PRIV-033` and `SC-ADM-079`
  `SC-ADM-077`; `SC-PRIV-034` and `SC-ADM-079` are themselves superseded by
  `SC-PRIV-035` and `SC-ADM-080`.

The steps are in the upgrade guide's section "The time since a retirement's date is
charged where its move never comes".
