---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A change on a date or a concluded offer ends the add-ons it includes

What a plan change made now does to an add-on the new plan includes, three more
paths do on their day: a change scheduled for later (`SC-CHG-031`), a
retirement's move onto the replacement (`SC-SUB-054`) and a concluded checkout
offer (`SC-MKT-032`). Each ends every add-on running beside it that the result
holds whole together with the add-ons that stay:

- A yearly Standard changed to a monthly Business for the end of its term on 1
  November, with DMS at 15 a month: scheduling it cancels nothing, DMS runs and
  is charged until 1 November and ends on that day when the change is made.
  Where the run comes days late and DMS's November was charged meanwhile, its
  15.00 are credited on the invoice of the change.
- A version retired onto version 2 at 55, which includes DMS, on 1 February: DMS
  ends on the date. Its February, charged before the move ran, is credited
  beside the plan's: 55.00 less 15.00, so 40.00, on one invoice.
- An offer of Standard with Premium, which includes DMS, concluded in a trial
  with DMS and a Calendar add-on at 10 a month running: DMS ends once the
  conclusion is committed, with nothing credited, and the contract names
  Calendar at 10.00 beside the offer's lines and charges it from then on.

Fixed: an add-on that ran when an offer was concluded and that the offer did
not name stood in no contract, so nothing charged it.

Until a change scheduled for later is made, the add-on runs, and where it
cannot be ended, or the contract cannot be written, the change stays due with
every add-on running and its audit entry says `add-ons-not-ended`. A change of
rhythm alone ends nothing. The preview and the offer of a version that takes
something away name each add-on that will end, with the day and no amount;
`PlanChangeWizard` and the offer card say it once, and send the add-ons they
showed. Until the change is made, an add-on the plan ahead holds whole together
with the add-ons that stay is not booked, and its cancellation is not undone. A
retirement's preview warns the operator of the subscriptions whose add-on ends,
without holding the announcement back, and its notice and the tenant's
retirement card name those add-ons with the date. A move whose add-ons cannot
end stays due; a move that fails for one subscription no longer stops the run
for the others.

- Breaking for code of your own: `CheckoutOfferService.conclude` answers
  `CheckoutOfferConclusion`, with `addOnsIncluded` and `addOnsEnded`; concluded
  on your `tx`, it ends nothing, and you call `endTheAddOnsIncluded` once your
  transaction has committed. A conclusion beside an add-on that cannot run on
  the offer's plan is refused with 422, and the contract's `priceSnapshot`
  counts the add-ons running beside the offer. `BUNDLE_COVERED_ON_UPCOMING_PLAN`
  carries `bundleName`, `coveredBy` and `from` instead of `planKey`.
  `RetirementPreview` requires `warnings`, and `RetirementReachedRow` and
  `VersionRetiredNotice` require `addOnsEnding` and `addOnsOverlapping`.
  `CoveredAddOnEndService.putBack` takes no `at`. `TenantPlanSectionI18n`
  requires `addOnEndsWhenChangeTakesEffect` and `addOnEndsAtRetirement`,
  `PlanChangeWizardI18n` and `AddOnCreditsI18n` the first.
- `PendingPlanMaterializationService`, `RetirementMoveService` and
  `VersionRetirementService` take `AddOnsBesideAChangeService`, the first two
  also `CoveredAddOnEndService`, as Nest-required injections;
  `CheckoutOfferService` and `AddOnsBesideAChangeService` take an optional last
  argument. Constructed by hand without them, nothing ends on that path.
- New: `addOnsEnding` in the body of `POST billing/plan`; `addOnsEnding` on
  `ConcludeCheckoutOfferOptions`, refused with `CHECKOUT_OFFER_CHANGED` where
  the conclusion would end others; `CheckoutOfferService.addOnsBesideFor`; an
  optional `beside` on `prepareFromOffer` and `createDataFromOffer`; the hints
  `ADD_ON_ENDS_AT_SCHEDULED_CHANGE` and `RETIREMENT_REPLACEMENT_ENDS_ADD_ONS`;
  the audit reasons `add-ons-not-ended` and `failed`; `addOnsAnOfferEnds`.

Not yet: taking or moving onto a newer version of a running add-on ends no
other add-on it comes to include. The upgrade guide lists every changed
signature, in "A change on a date or a concluded offer ends the add-ons it
includes".
