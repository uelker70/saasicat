---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A plan change made now ends the add-ons its plan includes

A tenant who moves to a plan that includes an add-on they pay for no longer
pays for it twice, and need not cancel it first. A plan change made now — the
tenant's change or the plan chosen at onboarding — ends every add-on running
beside the plan, cancelled for later or not and whatever its minimum term, that
the new plan holds whole together with the add-ons that stay (`SC-CHG-029`).
What is left of the period paid for it is set off against what the change
costs, as a line of its own on the invoice of the change: Standard at 49 to
Business at 99 on day 15 of 30, with DMS at 15 a month, costs 25.00 less 7.50
for DMS, so 17.50. A rest greater than the change becomes a credit the operator
pays out. An add-on that brings a quota runs on, and a change that keeps the
plan or is refused ends nothing.

The preview names each add-on that ends with what it credits, what is left to
pay and what goes to the account, and the plan change wizard says so in the
preview and in the confirmation. The contract of the change names each add-on it
ended in a line priced at 0, and the account credits it under that line. Where
an add-on that would end was cancelled or ended between the preview and the
change, nothing is changed and the route answers 409; the wizard asks for the
preview again. Where the contract cannot be written, the plan goes back, and the
add-ons with it where the booking store can put them back. Where a store fails
while the add-ons end, the plan and the add-ons already ended go back, and the
request fails with that error; an activation stands, the add-ons not ended run
on, and its `warnings` say so. A refusal that an
add-on is already covered names the plan by its name in the catalogue rather
than its key.

- Breaking for code of your own:
  `SubscriberChargeService.creditOfEndingAtOnce` is now `creditOfEnding` and
  takes an array; `PlanChangePreviewService.assertChangeAllowed` is gone, use
  `preview` and its `blockers`; `coveredBy` of `BUNDLE_ALREADY_COVERED` and of
  `BundleStanding` is the plan's name, not its key; `TenantPlanSectionI18n`
  and `PlanChangeWizardI18n` require six new texts.
- A booking store of your own ends an add-on cancelled for later only with
  `endNow`; without it the add-on runs to its day and the preview names that
  day. Its `cancel` throws `subscriptionBundleAlreadyCancelled` or
  `subscriptionBundleGone` for a booking another request cancelled or removed
  first, as both shipped adapters do, for the change to answer 409; an add-on
  ended at once after a feature withdrawal is then refused with
  `CANCELLATION_TERMS_CHANGED` too, where it failed before. A
  `ContractFreezePort` of your own leaves out the lines of the bookings in the
  new optional `endsAddOns`.
- A path of your own that changes a plan asks `addOnsAChangeEnds` from
  `@saasicat/core` which add-ons end, and says of each running booking whether
  it is `cancelled`: one cancelled for later holds nothing for another.
- New: the preview fields `addOnsEnding`, `addOnsOverlapping`,
  `creditCurrency`, `dueNet` and `creditToAccountNet`, four hints, the notice
  kind `add-on-ended-by-change`, `CoveredAddOnEndService`.

A change scheduled for later ends the add-on on its day, as a retirement's move
does; see "A change on a date or a concluded offer ends the add-ons it
includes". `SC-PRIC-076`, `SC-BUN-063`, `SC-BUN-065` and `SC-BUN-068` are
superseded; see "Taking a newer version, switching early or booking ends the
add-ons it includes" for their successors. The upgrade guide lists every changed
signature, in "A plan change made now ends the add-ons its plan includes".
