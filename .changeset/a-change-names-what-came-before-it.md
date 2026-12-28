---
'@saasicat/adapter-drizzle': minor
'@saasicat/adapter-prisma': minor
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/persistence-testing': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A change of rhythm before a late renewal charges the time in between

Where a month was over and your renewal job had not come yet, a change into a
yearly plan charged the year in full and the days since then not at all: 49 and
990 for a month paid to 1 December and a change on the 10th. December is now
charged and its unused rest set off, 49, 49 and 955.23, as when the job comes
first (`SC-PRIC-151`, `SC-CHG-047`). The same holds for an activation, a
scheduled change, a return and a checkout offer concluded after an end. An
add-on that runs on is charged for the time before as well and ends, cancelled
afterwards, on the day it is paid to. Where such a change is refused once it
charged a period, a tenant who cancels on that very day leaves at the end of that
period. A tenant who comes back is charged nothing for the time they were gone.

An upgrade in the same rhythm, or a newer version of the plan, that ends an
add-on in such a gap charges the add-on for the time before too, which nobody
did. With DMS at 15, from 49 to 99 on 21 December: 15.00 for December and 12.42
for the upgrade, its unused rest taken off, where it charged 17.74 and nothing
for DMS. The plan's own month waits for your renewal job as before.

The preview names what is still charged for the time before in `openPeriods`,
beside `dueNet`, and the plan change dialog shows it before the tenant confirms
(`SC-CHG-046`): "We have not yet charged you 49.00 net for 1 December to
31 December. We do so with the change and invoice it separately."

A tenant who comes back after an end reads it as well (`SC-PRIC-152`): with
November charged by nobody, a return on 5 December at 59.00 showed 59.00 and
charged 49.00 for November beside it. The dialog now names both before the tenant
confirms, and so do the preview of a return and
`CheckoutOfferService.addOnsBesideFor`, in `openPeriods`. A return that makes a plan
change due before the end first, and charges another amount for that time than the
page named, is refused with `409 TENANT_RETURN_PLAN_CHANGE_MADE`, new, and what
holds now.

- The offer of a newer version carries the field too, and its card shows it. It
  is `null` where nothing is still charged for the time before.
- Where only add-ons the change ends are charged, `addOns` names them, and the
  shipped pages say so.
- A page of your own shows `openPeriods`, where it is not `null`, beside
  `dueNet`.
- Breaking for code of your own: `VersionOfferTerms`, `VersionOfferWithDays`,
  `PlanChangePreviewDto`, `SubscriptionReturnTerms` and `AddOnsBesideAnOfferView`
  require `openPeriods`, `null` where nothing is still charged.
  `loadVersionOffer` answers `VersionOfferShape`, where the field is optional, so
  its answer no longer fits a variable typed `VersionOfferWithDays`.
- Breaking for a catalogue written whole: `TenantPlanSectionI18n` and
  `PlanChangeWizardI18n` add `openPeriodsCharged` and
  `openPeriodsOfAddOnsCharged`, and the first `returnOpenPeriodsCharged` as well.
- Breaking for a replacement of `SubscriberChargeService`: `restSetOffAt` is
  replaced by `accountBeforeAPeriodOpenedAt`, which answers the rest and what is
  still charged from one read. `chargesOfOpening` answers `openPeriods` as well,
  what is still charged for the time before the opening, `null` where nothing is.
  `creditOfEnding` takes an optional
  `chargesBefore`, `recordChargesBefore` an optional `onMoved`, and
  `recordChargesBeforeOn`, `recordChargesOfAddOnsBefore`,
  `accountBeforeAddOnsEndAt` and `holdsAPeriodFrom` are new.
- `SubscriptionReturnService.makeWhatWasDueBeforeTheEnd` answers `true` wherever
  the tenant has a subscription and an account is kept, not only where a change
  was due. An offer concluded after a contract ran out, for a subscription that
  runs on, charges what is owed until then first.
- An offer concluded on a transaction of your own (`tx`) charges what the
  subscription still owes on it: `reportWhatIsLeftUncharged` of
  `SubscriptionReturnService` is replaced by `recordWhatWaitedOn`. The tenant's
  account is held until you commit, so call `recordDueCharges` after it.
- New in `@saasicat/nest/billing`: `StandingMoved`, which a decision throws to
  have `BookingLock` decide again.
- Breaking for a `SubscriptionBundleRepository` of your own: `openNextPeriod`,
  which moves an add-on on to the period charged for it. Both shipped adapters
  have it, and the persistence contract checks it.
- New in `@saasicat/core`: `OpenPeriodsView` and `OpenPeriodsWithDays`.
