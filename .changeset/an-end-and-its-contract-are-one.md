---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

An end and its contract are one

An add-on ended at once while its feature is withdrawn was ended first and its
contract written afterwards; where that failed, the booking was put back. A
billing run or a second tab could read it in between, a failed attempt left a
record of an end that had not happened, and where putting it back failed as
well, the add-on stayed ended under a contract that still named it. The record
its credit is reckoned from, the end and the contract without it are now
written on one transaction under the lock on the subscription, or not at all
(`SC-BUN-117`). The end of a whole subscription at once is written with that
record in the same way (`SC-BUN-118`).

Where a subscription ended and the store failed to end its contract, the
contract stayed open for good, and the tenant could neither come back nor be
deleted. The run that records ended subscriptions ends it now (`SC-CANC-046`).
See "An end at once is one, and its contract ends with it" in
`docs/guides/upgrade-to-1.0.md`.

- **Breaking:** `SubscriptionBundleRepository.restoreCancellation`,
  `RestoreCancellationInput` and the gap `bookingsEndPutBack` of the
  persistence contract are gone. `cancel` and `endNow` of a booking store of
  your own, and `record` of a notice store, have to write on the transaction
  they are given.
- **Breaking:** `TenantSubscriptionWritePort.endNow` is given a transaction as
  its last argument, and a store of your own has to write on it, as
  `cancelSubscription` does.
- **Breaking:** `ChangeOfAContract` asks for `addOnsLeftOut`, the bookings a
  contract neither names nor prices because they end at once.
- **Breaking:** `EndAtOnceService` takes `ContractAheadService`, or null, and
  `BookingLock` as its last two constructor arguments. `SubscriptionEndService`
  takes the `ContractFreezePort` and `SubscriberChargeService` last, both
  optional: built by hand without them, it ends no contract left open.
- **Breaking:** the contract without an add-on that ended at once takes the price
  of every add-on that runs on from its version, and not from
  `ContractFreezeSourcePort.loadBookedBundles`. Put a price of a rule of your own
  into the version's `pricingOverrides`.
- The end of an add-on and its preview are refused with the same code: the
  contract's own reason, `503 FEATURE_WITHDRAWAL_END_CONTRACT_NOT_WRITTEN` where
  a store failed, or `409 CANCELLATION_TERMS_CHANGED` where the subscription, its
  add-ons or its contracts moved meanwhile. The end of the subscription is
  refused with that last code for the same reason.
- `SubscriptionEndService.recordEnded` records the ends of the other tenants
  where one cannot be recorded, logs each failure with its tenant, and then
  throws the first.
- `TrialEndService.endRanOut` throws where the store cannot end the trial's
  contract, instead of answering an end that left it open. The trial has ended
  by then, and the next call or the run ends the contract and records the end.
- Where a store fails while the subscriber or a contract that begins later is
  asked for, that end, a plan change and a switch to a newer version are refused
  with the `503` code of a contract that was not written, in a trial and for a
  scheduled change too, where the store's own error came out. The audit entry of
  a step a run makes in a trial says `contract-not-written` there, not `failed`.
- In a trial without a contract the end of an add-on no longer writes one; where
  a contract is concluded and has not begun, it is written again without the
  add-on.
- Taking the lock on a subscription inside a write under that lock throws at
  once instead of waiting for a timeout.
