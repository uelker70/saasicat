---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

An add-on the tenant already holds is refused

An add-on every feature of which the tenant already holds — through the plan
it booked, through another add-on running, or through the two together — is
refused with `BUNDLE_ALREADY_COVERED`, which names what covers it
(`SC-BUN-068`). It was sold with a warning, and the tenant paid twice for
features they had. The platform refuses it on a booking, on undoing a
cancellation, in the booking's preview, when a checkout offer is made, changed,
priced or concluded, and when a contract would be written with an add-on line
the contract in force does not carry; its onboarding route books the other
add-ons chosen and reports the covered one as a warning. An add-on that a plan
the subscription is set to move to includes whole is refused with
`BUNDLE_COVERED_ON_UPCOMING_PLAN`. Covered is measured against the version of
the plan the subscription is bound to, not against a plan a trial, a pilot or a
wait on sales grants over it: an add-on needed once a trial ends can be booked
during the trial. Quotas do not count. An add-on that overlaps only in part is
sold as before, and the preview names the features it would charge twice.

The tenant's store shows the server's judgement of each add-on: covered, with
what covers it and no button; overlapping in part, bookable, with the features
named; or bookable. It no longer greys out every add-on that shares a feature
with the plan granted now. The judgement arrives with the prices the store
already asks for, as `standing` on each entry of
`POST billing/subscription-bundles/prices`.

- An application that books add-ons or builds offers itself judges the choice
  first, with `coveredBundlesInSelection` or `resolveBundleCoverage` from
  `@saasicat/core`, against the plan version the subscription binds. Otherwise
  the offer it updates is refused, and a booking it writes past the platform
  makes the next contract fail.
- Bookings you have: one a contract in force carries goes on in every later
  contract and can be cancelled as before. A covered booking no contract
  carries makes the next contract that would add it fail; cancelling the
  add-on clears the way, and it is billed until the cancellation lands. Where
  a contract is in force beside such a booking, the contract written after a
  booking, a cancellation or a reinstatement fails with only a log line, and
  the charge journal charges nothing for that booking. Look for such bookings
  before upgrading.
- Breaking for code of your own: `SubscriptionUsageRecord.planVersion` and
  `PlanBeside` require `features`; a `SubscriptionUsagePort` of your own
  returns the bound version's features. `bundleRetirementReach` requires
  `ahead`; `SubscriptionBundlesService.addBundleToSubscription`,
  `reactivateBundle` and `SubscriptionBundlePreviewService.previewAdd` require
  the plan's features; `resolvePricesFor` takes the plan and the subscription;
  `SubscriptionBundlePreviewService` takes no plan repository;
  `CheckoutOfferPricing.assertPricedByCatalogue` takes the running add-ons.
  A `PlansAhead` of your own adds `inRhythmOf`, the plans ahead without what
  they hold.
  `ResolvedBundlePrice` carries `standing`, `TenantBundleStore` requires
  `standings`, and the text `bundleIncompatible` is replaced by
  `bundleCovered`, `bundleCoveredBy` and `bundleOverlapsWith`.

Not refused yet: a plan change or a retirement onto a plan that includes an
add-on running, and a booking that includes one running.

The upgrade guide lists every changed signature, in "An add-on the tenant
already holds is refused".
