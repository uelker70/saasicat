---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
---

An add-on version the plan and the add-ons already include is not offered

A tenant on Business, which includes the document store, who books the Archive
add-on for the export its version 1 brings, is no longer offered version 2 where
it brings only the document store: taking it would charge for what Business
holds a second time. A newer version of an add-on every feature of which the
plan, together with the other add-ons running, already holds is not offered
beside the booking, and no notice tells of it; an offer shown before is refused
when taken, with no offer left (`SC-BUN-076`). The plan asked is the one on the
day the version would take effect — a change scheduled or a plan retirement
landing by then included, and in a trial the plan booked —, and the add-ons
asked are those running that no cancellation is declared for. A version held
only in part, and one that grants no feature, are offered as before.

An operator retiring an add-on version onto one held whole by a booking's plan
and add-ons sees those bookings counted in a blocker of their own, apart from
those the replacement cannot run for, and cannot announce the retirement. A
notice not sent yet to a booking that comes to be held waits, and the add-on
page says why: `covered`, beside the reasons it named before (`SC-BUN-077`).
The early switch to such a replacement is refused, naming the plan and the
add-ons that hold it, and undoing the cancellation of a booking the retirement
did not reach says that the plan and the add-ons include the replacement
already. Where a plan version cannot be read, nothing fails for the other
bookings and the log names the subscriptions once per run. A change that ends
the add-ons it includes weighs a booking by the version its own scheduled switch
or its version's retirement moves it onto by then.

- Breaking for code of your own: `NotToldReasons` requires `covered`, always 0
  for a plan version's retirement; a sum or list of the reasons of your own
  leaves it out until you add it. `notToldReasonParts(…)[].reason` is
  `keyof NotToldReasons`. A catalogue that copies `ERROR_MESSAGES_EN` or
  `ERROR_MESSAGES_DE` adds three sentences, and one that writes the
  `@saasicat/ui-vue` catalogue whole adds two keys.
- New: `BUNDLE_RETIREMENT_SWITCH_REPLACEMENT_COVERED` (`bundleName`,
  `coveredBy`, `date`), `BUNDLE_RETIREMENT_REPLACEMENT_COVERED` (`count`,
  `bundleKey`, `version`) and `BUNDLE_RETIREMENT_REINSTATE_REPLACEMENT_COVERED`
  (`bundleKey`, `version`, `replacementVersion`); an optional fourth argument of
  `BundleVersionOfferService.offerFor`; optional last arguments of
  `BundleRetirementSwitchService`, `BundleVersionRetirementService` and
  `AddOnsBesideAChangeService`, which Nest injects.

Not yet: the run that makes a scheduled add-on version switch, and the run that
moves a booking at its retirement's date, do not ask again on that day, so a
switch taken for the end of the term and followed by a plan change that
includes that version still lands the booking on it. `SC-BUN-077` supersedes
`SC-BUN-052`. The upgrade guide lists every changed signature, in "An add-on
version the plan and the add-ons already include is not offered".
