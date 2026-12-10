---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

An add-on booking and the add-ons it ends are written together

A tenant who books Premium, which includes DMS, gets Premium with DMS ended and
its rest credited, or nothing at all: the booking, or the undoing of a
cancellation, and the ends it makes are written on the transaction that holds
the lock on the subscription. Where an add-on to end was cancelled or moved
meanwhile, the route answers `409 SUBSCRIPTION_CHANGED`; where the store fails,
it answers the store's error. Either way no booking, no end and no record of an
end is written (`SC-BUN-085`), and a checkout offer concluded in another tab
waits for the lock and finds the add-ons ended (`SC-BUN-086`).

The add-ons chosen with the plan at onboarding are booked together under the
same lock. One whose add-ons to end cannot all be ended is not booked and is
named in the activation's `warnings`; the others are booked, and the plan
stands. Where the store fails, none of them is booked; where the subscription
changed after the activation, none is booked, and the warnings say so.

Every end that a booking, an activation, a change of plan or version, or a run
on a date makes because something now holds the add-on whole is written on one
transaction with the record the account credits it from: an end not written
leaves no record, and the contract line names the version the booking ended on
(`SC-BUN-087`). An add-on booked, or cancelled to take effect at once, counts in
the tenant's limits at once, in a trial too (`SC-ENTL-027`).

- Breaking for a store of your own: `SubscriptionBundleRepository.cancel` and
  `endNow` take an optional `tx`, write and read back on it, and refuse without
  breaking it. The persistence contract checks each.
- Breaking for hand wiring: `TenantBillingModule` provides and exports
  `BookingLock` where it is given a `subscriptionBundleRepository`, and the
  add-on routes take it from there; `SubscriptionBundleModule` registers none.
  The end of the add-ons a change includes needs `TRANSACTION_RUNNER_TOKEN`, the
  lock also `ENTITLEMENT_SERVICE_TOKEN`; `EntitlementModule` exports both.
- Breaking for code that constructs or calls by hand: the 13th argument of
  `TenantBillingController` is `OnboardingAddOnsService`, `BookingLock` takes
  the entitlement service, and `cancelBundleFromSubscription` requires
  `tenantId`.
- New: `OnboardingAddOnsService`, `ActivationWritten` and
  `OnboardingAddOnsBooked` in `@saasicat/nest`.

`SC-BUN-085` and `SC-BUN-086` supersede `SC-BUN-072` and `SC-BUN-083`. Composed
through `SaaSiCatModule` with the shipped adapters, there is nothing to do. The
upgrade guide says what a store of your own and a hand wiring do, in "An add-on
booking and the add-ons it ends are written together".
