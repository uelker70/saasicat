---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

An add-on booking and the conclusion of an offer take one lock

A tenant who books the Reports add-on in one tab while concluding a checkout
offer for Business, which includes reports, in another could pay for reports
twice, or keep an add-on the new contract does not name. An add-on booking, the
withdrawal of a cancellation and the conclusion of a checkout offer now take the
same lock on the tenant's subscription, and whichever comes second reads what
the first wrote: the conclusion is refused with `CHECKOUT_OFFER_CHANGED` as
before, and the booking is decided again against the plan just concluded —
refused where that plan holds the add-on, or written, and a contract in force
re-frozen with it. A booking whose subscription keeps moving is refused after
`BOOKING_ATTEMPTS` decisions with `409 SUBSCRIPTION_CHANGED`, the answer a plan
change gives, and nothing is written. Two tenants never wait for each other
(`SC-BUN-083`). The add-ons a booking holds whole end after the lock is let go,
the add-ons chosen at onboarding and a change of plan take no lock, and a
booking written after the conclusion of a contract that begins later is not
added to that contract.

The runs that end an add-on on its date — a switch taken for the end of its
term, a retired version's move — end it only while it still stands on the
version and the switch they read it on: a tenant who takes another version as
the run writes keeps it, nothing is credited, and the next run decides afresh
(`SC-BUN-084`).

The shipped stores lock the subscription `FOR NO KEY UPDATE` instead of
`FOR UPDATE`: two holders still exclude each other and a write of the row
waits, while a booking or a promo code redemption on another connection does
not, so the conclusion's lock does not deadlock with a redemption of its own
code (`SC-COMP-022`). An installation that books add-ons on a store that cannot
lock is refused at start-up as before, and the refusal now names the booking
(`SC-COMP-023`).

- Breaking for a store of your own: `SubscriptionBundleRepository.add`,
  `reactivate` and `findById` take an optional `tx` and write and read on it;
  `cancel` and `endNow` take an optional `whileOn` into the condition of their
  write, `cancel` refusing with `subscriptionBundleMovedMeanwhile`;
  `SubscriptionRepository.findByTenantIdLocked` locks `FOR NO KEY UPDATE`, and
  the record it answers carries the window the subscription is billed in
  (`billingWindow`), which a booking is decided again for. The persistence
  contract checks each.
- Breaking for code that builds the add-on routes' controller by hand: its last
  argument, the `BookingLock`, is required. A row of your own that refers to
  the subscription no longer waits for `enforceLimit`'s lock.
- New: `SUBSCRIPTION_BUNDLE_VERSION_MOVED`, `BookingVersionRead`,
  `bookingIsStillOn` and `subscriptionBundleMovedMeanwhile` in
  `@saasicat/core`; `BookingLock` and `BOOKING_ATTEMPTS` in `@saasicat/nest`;
  an optional `tx` of `addBundleToSubscription` and `reactivateBundle`.

With the shipped adapters there is nothing to do. The upgrade guide says what a
store of your own does, in "An add-on booking and the conclusion of an offer
take one lock".
