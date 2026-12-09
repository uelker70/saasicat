---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

Taking a newer version, switching early or booking ends the add-ons it includes

What a plan change made now does to an add-on the new plan includes, four more
steps do: taking a newer version of the plan at once, switching early to a
retired version's replacement (`SC-CHG-030`), booking an add-on and undoing an
add-on's cancellation, also an add-on chosen at onboarding (`SC-BUN-072`). Each
ends every add-on running beside it that the result holds whole, and sets off
the unused rest on the invoice of the step:

- Version 1 at 49 to version 2 at 55, which includes DMS, taken on day 15 of
  30 with DMS at 15 a month: the switch costs 3.00, DMS is credited 7.50,
  nothing is left to pay and 4.50 goes to the account.
- The same version 2 as a retirement's replacement, switched to early: the
  plan costs nothing more until the date, so all 7.50 go to the account.
- Premium at 25 a month, which includes DMS, booked on that day: 12.50 less
  7.50, so 5.00. Undoing Premium's cancellation charges nothing again, so the
  7.50 go to the account.

A booking ends only an add-on nothing held whole without it; an offer that takes
something away waits for the end of the term, and ends what it includes then.
The offer card, the early switch's confirmation, the booking dialog and the
question before undoing a cancellation name each add-on that ends with what it
credits, what is left to pay and what goes to the account. They send the add-ons
they showed; a step that ends others by now is refused with 409, nothing is
written, and the page shows the step as it now stands. Where an add-on cannot
end, the step goes back; a booking is taken back by ending it the moment it
began — never charged, in no contract, bookable again, and listed as a cancelled
row.

- Breaking for code of your own: `VersionOfferWithDays` and the new
  `AddOnsOfAChangeView` require `addOnsEnding`, `addOnsOverlapping`,
  `addOnsKeptForTheirQuota`, `creditCurrency`, `dueNet` and
  `creditToAccountNet`; `TenantPlanSectionI18n` requires
  `addOnEndsOnConfirming`, `addOnEndsOnConfirmingNothingToCredit` and
  `subscriptionChangedBeforeConfirming`; `409 RETIREMENT_SWITCH_CHANGED`
  carries `terms` beside `retirement`. `VersionOfferService`,
  `RetirementSwitchService`, `TenantBillingController` and the add-on
  controller take `AddOnsBesideAChangeService` as Nest-required injections;
  constructed by hand without it, nothing ends.
- A booking store of your own accepts a `cancel` that takes effect the moment
  it is made and leaves such a booking out of `listActiveBySubscription`, as
  both shipped adapters do.
- New: `addOnsEnding` in the bodies of `POST billing/version-offer/accept`,
  `POST billing/retirement/switch`, `POST billing/subscription-bundles` and
  `POST billing/subscription-bundles/:id/reactivate`; the six fields on the
  version offer, on `retirementSwitch`, on the booking preview and as
  `reactivation` on a booking row; the hints `ADD_ON_ENDS_WITH_BOOKING` and
  `ADD_ON_ENDS_WITH_BOOKING_NOTHING_TO_CREDIT`; `AddOnsBesideAChangeService`.

A change scheduled for later and a retirement's move end the add-ons on their
day; see "A change on a date or a concluded offer ends the add-ons it includes".
Not yet: taking or moving onto a newer version of a running add-on ends no
other add-on it comes to include. A newer version the plan and the add-ons
already include is not offered; see "An add-on version the plan and the add-ons
already include is not offered".
`SC-PRIC-109`, `SC-BUN-073`, `SC-BUN-074` and `SC-BUN-075` supersede
`SC-PRIC-108`, `SC-BUN-069`, `SC-BUN-070` and `SC-BUN-071`. The upgrade guide
lists every changed signature, in "Taking a newer version, switching early or
booking ends the add-ons it includes".
