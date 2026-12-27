---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A plan change names what it still charges for the time before it

A change into a longer rhythm first charges what nobody has charged yet for the
time before it, invoiced separately (`SC-PRIC-148`). The preview now names that
amount and the days it covers in `openPeriods`, beside `dueNet`, and the plan
change dialog shows it before the tenant confirms: "We have not yet charged you
49.00 net for 1 December to 31 December. We do so with the change and invoice it
separately." The amounts charged are the same as before.

- The offer of a newer version carries the field too, and its card shows it. It
  is `null` where nothing is still charged for the time before.
- A page of your own shows `openPeriods`, where it is not `null`, beside
  `dueNet`.
- Breaking for code of your own: `VersionOfferTerms`, `VersionOfferWithDays` and
  `PlanChangePreviewDto` require `openPeriods`, `null` where nothing is still
  charged. `loadVersionOffer` answers `VersionOfferShape`, where the field is
  optional, so its answer no longer fits a variable typed `VersionOfferWithDays`.
- Breaking for a catalogue written whole: `TenantPlanSectionI18n` and
  `PlanChangeWizardI18n` add `openPeriodsCharged` and
  `openPeriodsOfAddOnsCharged`.
- Breaking for a replacement of `SubscriberChargeService`: `restSetOffAt` is
  replaced by `accountBeforeAPeriodOpenedAt`, which answers the rest and what is
  still charged from one read.
- New in `@saasicat/core`: `OpenPeriodsView` and `OpenPeriodsWithDays`.
