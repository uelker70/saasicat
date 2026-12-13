---
'@saasicat/core': patch
'@saasicat/nest': patch
'@saasicat/adapter-prisma': patch
'@saasicat/adapter-drizzle': patch
'@saasicat/persistence-testing': patch
'@saasicat/payment-stripe': patch
---

A conclusion reads what belongs to the tenant on its own transaction

Concluding a checkout offer no longer fails with a server error on an
installation whose database connection refuses a query beside an open
transaction. While the platform has a transaction open, what it reads and
writes of a tenant runs on it (`SC-COMP-025`): the subscription, the reasons a
tenant is held for, the end of its subscription and the contracts running, in a
conclusion, in the return of a tenant whose subscription ended, and where a
first contract is written. Handed a transaction of your own as `tx`, `conclude`
reads everything of the tenant on it, from its first check on, so what you
created there before the call is seen.

Two different checkout offers concluded for one tenant at the same moment, in
two tabs, no longer become two contracts, each billed: whether a contract runs
already is asked again under the lock on the subscription, and the second is
refused with `409 CHECKOUT_OFFER_CONTRACT_IN_FORCE` (`SC-MKT-034`, superseding
`SC-MKT-028`).

Joining two subscribers after the preview changed answers
`409 SUBSCRIBER_JOIN_PREVIEW_CHANGED` with the new preview on such an
installation, where it was a server error: the preview is read once the
transaction is over.

- For a store of your own: `SubscriptionUsagePort.findForTenant`,
  `TenantAccessHoldPort.listOpen`, `SubscriptionEndPort.listFor` and
  `CheckoutOfferRepository.findById` are given an optional `tx` as their last
  argument. Run every statement of the method on it. Both shipped adapters do;
  the persistence contract checks each.
- For an override of `SubscriptionContractRepository.list`: hand on the `tx` it
  is given. The platform now relies on it to ask, on the transaction that writes
  a contract, whether one runs already.
- For a `TransactionRunner` of your own: run at `READ COMMITTED`, PostgreSQL's
  default, as both shipped runners do. The persistence contract now refuses a
  higher level.
- For a `PromoCodeHoldRepository` of your own: `expireDue` is also called on the
  transaction you hand to `conclude`, and must not lock the code's row
  `FOR UPDATE`.

The README of `@saasicat/payment-stripe` names payment methods (write) among the
permissions of a restricted key, and what happens without it: a customer is not
deleted once its subscriber is reduced.

Composed through `SaaSiCatModule` with the shipped adapters, the one store left
to you is the `CheckoutOfferRepository`. The upgrade guide says what each of
these does, in "A conclusion reads what belongs to the tenant on its own
transaction".
