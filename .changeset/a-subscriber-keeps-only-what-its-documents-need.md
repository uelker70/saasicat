---
'@saasicat/spec': minor
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/payment-stripe': minor
'@saasicat/cli': minor
'@saasicat/ui-vue': minor
---

A subscriber without a tenant keeps only what its documents need

Once a subscriber's last tenant is deleted and nothing is left between the
subscriber and the operator, the platform forgets its invoice email, its
address but the country, its payment methods and the recipients of the notices
it was sent, and deletes its customer at the payment gateway first
(`SC-PRIV-028`, which supersedes `SC-PRIV-013`). A claim keeps everything
until then: a charge not yet on an invoice, an invoice that is open or still
to be refunded, a credit still to be paid out, a refund the gateway has not
settled yet, and every payment until the end of its own reversal period. The
quarter-hourly run does it after the deletions, in a database marked as the
installation's only, records each reduction with the subscriber in numbers,
and goes on where a run stopped. The subscriber's record shows what is still
kept, which claim keeps it — by the invoice, the amount and the day — and what
was forgotten when.

Breaking, each step in the upgrade guide under "A payment method needs its
reversal period" and "A subscriber is reduced once no claim is left":

- `config/saas.yaml#payments.reversalDays` is required for every payment
  method an account offers or an open collection uses; a start without it is
  refused, naming the key (`SC-CFG-039`).
- Two migrations: `subscriber_payments."reversibleUntil"`, filled for earlier
  payments with the longest period there is, and the table
  `subscriber_shrinks`; the join's migration runs again after the second.
- `PaymentGateway` gains `forgetCustomer`, which a gateway of your own
  implements; `@saasicat/payment-stripe` detaches each payment method that is
  still the customer's and deletes the customer.
- `SubscriberPaymentRepository.recordPayment` takes `reversibleUntil`, and the
  payment and ledger repositories gain the reads the claims are decided from.
- Wherever tenants are served, the start asks for a place to record the
  reductions: `persistence.core.subscriberShrinks`, which both shipped
  adapters provide, or `subscriptionEnds.deletion.shrinks`.
- A scheduler of your own calls `SubscriberShrinkService.shrinkDue` after the
  deletions.
- A join of two subscribers empties the contact data of the one joined into
  the other, and is refused with `SUBSCRIBER_JOIN_REDUCTION_UNDER_WAY` while
  that one is being reduced.

New for the administration: `GET admin/subscribers/:id/shrink` and the section
"Personal data after the deletion" of the subscriber's record, under
`deletions.read`; the audit actions `SUBSCRIBER_SHRUNK` and
`SUBSCRIBER_SHRINK_ABANDONED`.

A subscriber joined into another before this release keeps the contact data
it had. A reversal that arrives after the period you named finds no contact
data and is yours to reconcile.
