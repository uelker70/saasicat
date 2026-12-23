---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/ui-vue': minor
---

An add-on booked before a contract begins is in that contract

A tenant that concluded an offer in its trial has a contract that begins when
the trial ends. An add-on it booked before then stood in no contract and ran
uncharged. It is now written into that contract: with an offer at 49 and an
add-on at 15 the tenant pays 64 from the first day, nothing before, and the
offer's discount runs as it was agreed (`SC-BUN-094`). The booking and the
contract are written together or not at all, and a booking the contract could
not take in is refused, as its preview says. Cancelling the add-on, taking that
back and taking a newer version are written into the contract too. The contract
replaced ends as it begins: nothing is charged under it, and no confirmation of
it is mailed.

Where an add-on moved and its contract was not written — a retirement moved it
in the trial, or the contract of a cancellation failed —, the account brings the
contract in line the next time it is brought up to date, before or after the
contract begins, and keeps what was agreed.

An offer concluded beside an add-on that is cancelled already no longer grants
it for good. One that ends by the contract's first day is not in the contract
nor in its price; one that ends later is named and charged until then, and its
booking alone grants it. Contracts concluded that way before are put right the
next time the account is brought up to date. An add-on the offer names itself
stays agreed, whatever became of an earlier booking of it.

An add-on that ends another one before a later contract begins has that one's
unused rest credited at once, and its preview quotes no charge for a first
period no contract covers.

For integrators:

- Breaking for a `SubscriptionContractRepository` of your own: `supersede`
  writes `confirmationDue` false with the end where its data says so. For a
  `ContractConfirmationRepository` of your own: `listAwaitingDelivery` lists
  only contracts due a confirmation. The persistence contract checks both.
- A booking made before the contract in force began that no line of it names is
  taken in and charged from the period it is in, also where your freeze source
  left it out. A contract with an add-on line without `sourceVersionId` is left
  as it is.
- The contract of an offer concluded beside a cancelled add-on carries an
  `entitlementSnapshot` with `leftOutBundleVersionIds`, also where you passed
  none; what that add-on brings is taken out of one you passed.
- `SubscriptionContractService` has `replaceBeforeItBegins`, and its `list`
  takes a transaction. `ContractAheadService`, new in `@saasicat/nest/billing`,
  is the last argument of `SubscriberChargeService` and of
  `BundleVersionSwitchService` where you construct them by hand; Nest injects
  it.
- `SC-BUN-093` supersedes `SC-BUN-089`, and `SC-BUN-095` supersedes
  `SC-BUN-079`. The upgrade guide lists the steps under "An add-on booked before
  a contract begins is in it".
