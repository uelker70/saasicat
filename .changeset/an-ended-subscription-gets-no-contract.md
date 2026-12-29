---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
---

A subscription that has ended gets no first contract

A tenant without a contract yet booked an add-on and ended the subscription at
once in the same moment. The contract of the booking was written after the end,
without one: the tenant could not subscribe again nor be deleted until an
operator ended that contract. A first contract is now written under the lock on
the subscription, for the subscription as it stands there (`SC-SUB-063`): none
where that is over as the contract would begin, and otherwise one that ends
where the subscription does. See "A subscription that has ended gets no first
contract" in `docs/guides/upgrade-to-1.0.md`.

- **Breaking:** `ContractFreezePort.freezeOnPlanChange` refuses the first
  contract of a subscription that is over by its start with
  `409 SUBSCRIPTION_CONTRACT_NONE_TO_SUCCEED`, nothing written. For one
  cancelled for a later day, the contract ends on the day the subscription
  records, whatever `endsAt` says.
- **Breaking:** the subscriptions handed to `SubscriptionContractFreezeService`
  have to answer `findByTenantId` as well; `SubscriptionRepository` does.
- A return that finds a contract of the tenant written meanwhile is refused with
  `409 SUBSCRIPTION_CONTRACT_CHANGED` and writes nothing. Before, two contracts
  could run beside each other from its first day.
- The account writes the contract that is missing under the same lock, and only
  where it is still missing there (`SC-PRIC-157`). A run beside a change of plan
  logged an error, or wrote a second contract without the price held until a
  date, and the subscriber was sent a second confirmation.
- **Breaking:** an own `ContractFreezePort` is asked for the contract that is
  missing with `composeForAChange` and `writeOfAChange`, no longer with
  `freezeOnPlanChange`; and a `SubscriberChargeService` built by hand takes the
  `BookingLock` as its last argument, without which it writes none.
- An activation whose contract the store failed to write is charged from its
  first day (`SC-CHG-057`): it records with itself that its contract is due, and
  whatever charges, changes or ends the subscription next writes it first, with
  what was agreed then. Before, the days until the next contract were charged by
  nobody, or at the plan the tenant had left. A tenant whose change comes before
  that contract is asked again once. While it cannot be written, an end at once
  names no credit and no amount for the days since, but since when they are open
  (`stepStillDue`). `SC-PRIV-035` supersedes `SC-PRIV-034`, `SC-CANC-048`
  `SC-CANC-026` and `SC-ADM-080` `SC-ADM-079`.
- Where the contract the tenant left ends before that, the one due takes its place
  from the day of the activation all the same, and ends where the subscription
  does, or on the same day where somebody ended that contract alone after the
  activation.
  **Breaking:** `SubscriptionContractRepository.supersede` is given
  `readStatus: 'terminated'` for it, and a store of your own has to match it; the
  persistence contract checks that.
- **Breaking:** the contract the account finds missing, and the one an activation
  still owes, written later, take the price of every add-on from its version, and
  not from `ContractFreezeSourcePort.loadBookedBundles`. Put a price of a rule of
  your own into the version's `pricingOverrides`.
- A code sent with an activation whose store redeems it afterwards is in the
  contract also where another click or a run comes in between.
- **Breaking:** `ContractFreezePort.writeContractDue` is required, and
  `recordDueCharges` throws while the contract of an activation cannot be
  written: end that tenant's turn before moving its window.
- **Breaking:** the `charges` of `TenantDeletionService` answer
  `writeTheContractDue` as well, new on `SubscriberChargeService`. A stand-in
  without it begins no deletion.
- **Breaking:** `SubscriptionNoticeKind` gains `activation-contract-due`,
  recorded and never sent. An earlier version refuses to read it, so stop the
  old version before the new one starts.
- `persistenceAdapterContract` asks an adapter to read that notice back as it was
  recorded, once.
