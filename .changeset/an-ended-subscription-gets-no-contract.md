---
'@saasicat/core': minor
'@saasicat/nest': minor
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
