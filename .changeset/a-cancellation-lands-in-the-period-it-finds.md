---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

A cancellation lands in the period it finds

A tenant that cancelled on 10 June, the last day of its period, in the second
the period was renewed was charged 10 June to 10 July and lost its access on
10 June all the same. A tenant's cancellation is now written under the lock on
its subscription, while the subscription, its running add-ons and its contracts
are still as it was decided on. Where a renewal, a checkout offer or a change of
plan came in between, it is decided again: a page that showed 10 June asks the
tenant again with 10 July, and nothing is recorded until it confirms that
(`SC-CANC-040`). Where the cancellation comes first, the renewal waits for it
and nothing from the day it lands on is charged.

For integrators:

- Breaking for a store of your own, and for an override of a shipped one:
  `TenantSubscriptionWritePort.cancelSubscription` takes `tx?` as its last
  argument and writes and reads on it. One that writes beside it waits for its
  caller's own lock, and no tenant can cancel. The compiler does not name a
  method that leaves it off; the persistence contract does.
- A `SubscriptionRepository` of your own answers `trialEndsAt` and
  `minimumTermUntil` on its records, so that a trial or a commitment moved while
  a cancellation is decided is seen.
- Breaking where you construct `SubscriptionCancellationService` by hand: it
  takes no `EntitlementService` any more, and a `BookingLock` as its last
  argument.
- `POST billing/cancel` may answer `409 SUBSCRIPTION_CHANGED` where the
  subscription does not hold still.
