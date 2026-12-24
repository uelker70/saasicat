---
'@saasicat/core': minor
'@saasicat/nest': minor
---

A contract written later names the discounts that run on

A tenant with the plan at 49 and 20 off for three months books an add-on at 15
in the second month. The contract written for the booking said 64, while the
account went on asking 44. It names the discount now and says 44, and one
written after the discount ran out no longer names it (`SC-PRIC-141`). That
holds for a booking, a change of plan, version or rhythm, a move to a
replacement, a withdrawn feature, `contracts refresh` and the conversion of a
trial. A code redeemed at onboarding is named the same way (`SC-PROMO-033`).

A discount is called what it takes off in its period (`SC-PRIC-140`). Beside a
promotion for three months, a promo code for one was named on all three
invoices. It is on the first alone now, and the account shows the same.

What an account charges does not change, except where a line an application
wrote itself has a promo code and the price held of an add-on: the held price
comes off in every period, not in the first alone. Contracts and invoices
written before stay as they are, and there is no migration.
`contracts refresh --full` refuses a contract from before that names no running
discount, because its total would change; without `--full` it is written with
the discount where a feature changes.

An application that constructs `SubscriptionContractFreezeService` or
`SubscriptionInvoiceService` itself passes the first a `DiscountsAsCharged` and
the second the store of the charge journal. `draftSubscriptionInvoice` in
`@saasicat/core` takes an optional `titleOf`. The upgrade guide has the steps
under "A contract written later names the discounts that run on, and a line says
what it takes off".
