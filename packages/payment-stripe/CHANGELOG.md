# @saasicat/payment-stripe

## 1.0.0-rc.39

### Patch Changes

- Updated dependencies [2b8214d]
    - @saasicat/core@1.0.0-rc.39

## 1.0.0-rc.38

### Patch Changes

- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [ac4984f]
- Updated dependencies [df331e6]
- Updated dependencies [823e2f1]
- Updated dependencies [29101d3]
- Updated dependencies [ac4984f]
- Updated dependencies [3454da5]
- Updated dependencies [b1751c0]
- Updated dependencies [df331e6]
- Updated dependencies [ac4984f]
- Updated dependencies [6ef72db]
- Updated dependencies [203a3b3]
- Updated dependencies [57b2958]
- Updated dependencies [ed61a08]
- Updated dependencies [df331e6]
- Updated dependencies [203a3b3]
- Updated dependencies [203a3b3]
- Updated dependencies [25aa149]
- Updated dependencies [25aa149]
- Updated dependencies [df331e6]
- Updated dependencies [4401c2c]
- Updated dependencies [9d294bb]
- Updated dependencies [df331e6]
- Updated dependencies [c9b0572]
- Updated dependencies [637a405]
- Updated dependencies [9d294bb]
- Updated dependencies [df331e6]
- Updated dependencies [203a3b3]
- Updated dependencies [203a3b3]
    - @saasicat/core@1.0.0-rc.38

## 1.0.0-rc.37

### Minor Changes

- 4933672: A former customer pays an invoice left open through a mailed link

    A tenant deleted with an invoice of 59.00 unpaid left nobody who could pay it:
    the billing area was gone with the tenant, and the card on file could be long
    out of use. Now the operator mails the subscriber a link, and whoever follows it
    pays the invoice on a page of the payment gateway, without an account
    (`SC-ADM-069`).

    What you get, once `config/saas.yaml` names `payments.invoicePaymentLink`:

    - **The operator** finds "Send payment link" in the subscriber's record, at each
      invoice that still owes something once no tenant of the subscriber lives. The
      link can be used through the 14th day after it was sent. The record lists each
      link and whether its mail was handed on, and each page with what became of it.
    - **The customer** pays what is still open, by the methods your account offers.
      A link that cannot be paid by right now leads to a page of your application
      instead, told in `state` why there is nothing to do: the invoice is paid, a
      payment is on its way, the link does not pay, or to try again later.
    - **The payment** is recorded once, as a collected one is, with the credit, the
      write-off taken back and the reversal it can bring. While a page can be paid
      on, nothing collects the invoice beside it, and a tenant paying now is told
      so.
    - **Writing off** waits for the customer's way to pay: an invoice is not written
      off while a link that was mailed can be used, a page can be paid on or a
      payment made on one is on its way. Each refusal says until when, where that is
      known.

    What it asks of you: the block with the address of the platform's route and of
    your return page, a mail for the notice kind `invoice-payment-link`, the return
    page, and keeping the route out of your access logs. The guide "Wire the
    backend" says each under "A link a former customer pays by", and the notes app
    has all of them. Leave the block out, and no link is offered or served.

    Migrations, before this release goes onto any server, in this order and whether
    or not you send links; both are safe to run twice:

    1. `1.0-an-invoice-is-paid-on-a-page.postgres.sql`, with the changed fragments
       20 and 24 — the model `SubscriptionInvoicePaymentPage` and the column
       `SubscriberPayment.paymentPageId`;
    2. `1.0-a-payment-link-is-mailed.postgres.sql` — the model
       `SubscriptionInvoicePaymentLink`.

    Until every instance runs this release, cancel no invoice, write none off and
    send no payment link, and do not go back to an older one once an invoice was
    cancelled or written off or a payment link was sent. After a link was sent, an
    older release answers nothing at its address, records no payment made on a page
    still open at the gateway, and cannot read the notice recorded for the link.

    New, and nothing to do for it: the routes
    `POST admin/invoices/:invoiceId/payment-link`, announced as
    `invoices.payment-link`, and `GET public/payment-links/:token`; the audit action
    `SUBSCRIPTION_INVOICE_PAYMENT_LINK_SENT`; `PaymentReturnState`;
    `useInvoicePaymentLink`; `refresh` on what `useAsyncData` returns, which loads
    again and keeps what was loaded where that fails; `InvoicePaymentLinkModule` for
    an application that wires tenant billing by hand; and
    `DevPaymentGateway.payPage`, which pays a page in development.
    `@saasicat/payment-stripe` opens the pages as Stripe Checkout sessions and needs
    no further permission or event than collecting does. Once a page was opened,
    keep its gateway account in `config/saas.yaml` until the page is settled: the
    start is refused without it, as for a collection.

    Breaking; the numbers are the steps of "A former customer pays an invoice
    through a mailed link" in the upgrade guide:

    - A gateway of your own (2): `PaymentGateway` gains `openInvoicePaymentPage` and
      `findInvoicePaymentPage`, and a `CollectionOutcome` that succeeded or is
      pending names `paymentMethodType`.
    - Code that reads payments (3, 4): `collectionId` is `null` for a payment made
      on a page, which `paymentPageId` names; `SubscriberPaymentRecord` and
      `NewSubscriberPayment` are types and no longer interfaces.
    - Your `InvoiceMailPort.tell` (5): `notice` is `InvoiceMailNotice`, with the new
      kind, and `paymentMethodType` of a `CollectionReversedNotice` may be `null`.
    - Code that builds these types (6, 7): `paymentLinks` and `paymentPages` on
      `AdminSubscriberInvoice` and `payableOnPage` on `TenantPaymentStarted` are
      required.
    - A catalogue you write whole (7): new keys under `subscribers.payments` in
      `SaMessages`, and `accountPayPageOpen` in `TenantPlanSectionI18n`.
    - A persistence harness of your own (4): `invoicePaymentLinkRepository`, or the
      gap `invoicePaymentLinks` declared.

    `SC-PRIC-127` supersedes `SC-PRIC-099`, `SC-PRIC-128` supersedes `SC-PRIC-100`,
    `SC-PRIC-129` supersedes `SC-PRIC-102`, `SC-SEC-022` supersedes `SC-SEC-020`,
    and `SC-OPS-018` supersedes `SC-OPS-013`.

### Patch Changes

- Updated dependencies [75b0cbb]
- Updated dependencies [5a989d5]
- Updated dependencies [5b8cdf3]
- Updated dependencies [b763467]
- Updated dependencies [4933672]
- Updated dependencies [fd66f77]
- Updated dependencies [24116ef]
- Updated dependencies [997d2c4]
- Updated dependencies [75b0cbb]
- Updated dependencies [bf9d5cb]
- Updated dependencies [75b0cbb]
- Updated dependencies [997d2c4]
    - @saasicat/core@1.0.0-rc.37

## 1.0.0-rc.36

### Patch Changes

- Updated dependencies [ed2f80e]
- Updated dependencies [0f9d14b]
    - @saasicat/core@1.0.0-rc.36

## 1.0.0-rc.35

### Patch Changes

- df7afab: A conclusion reads what belongs to the tenant on its own transaction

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

- Updated dependencies [df7afab]
- Updated dependencies [08866e5]
    - @saasicat/core@1.0.0-rc.35

## 1.0.0-rc.34

### Minor Changes

- 55ef111: A subscriber without a tenant keeps only what its documents need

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

### Patch Changes

- Updated dependencies [bcb77dc]
- Updated dependencies [bbc19b5]
- Updated dependencies [dc389bc]
- Updated dependencies [a16c1d7]
- Updated dependencies [b62a51e]
- Updated dependencies [3be841c]
- Updated dependencies [464bead]
- Updated dependencies [1b5fd30]
- Updated dependencies [55ef111]
- Updated dependencies [15cd505]
- Updated dependencies [6f3e23c]
- Updated dependencies [a98cf8a]
- Updated dependencies [f7f76b2]
- Updated dependencies [004d8d5]
- Updated dependencies [d89e6f1]
- Updated dependencies [7e30d55]
- Updated dependencies [eacd16e]
    - @saasicat/core@1.0.0-rc.34

## 1.0.0-rc.33

### Patch Changes

- Updated dependencies [31290c0]
- Updated dependencies [35cd0bf]
- Updated dependencies [31290c0]
- Updated dependencies [6b43bf2]
- Updated dependencies [98e0497]
- Updated dependencies [6b43bf2]
- Updated dependencies [51b735a]
- Updated dependencies [35cd0bf]
- Updated dependencies [3aa07f6]
- Updated dependencies [a32ce34]
    - @saasicat/core@1.0.0-rc.33

## 1.0.0-rc.32

### Patch Changes

- Updated dependencies [19e3b1a]
- Updated dependencies [4649257]
- Updated dependencies [c91b7a1]
    - @saasicat/core@1.0.0-rc.32

## 1.0.0-rc.31

### Patch Changes

- Updated dependencies [9d4be08]
- Updated dependencies [4520e0c]
- Updated dependencies [a7801fb]
- Updated dependencies [a66fa81]
- Updated dependencies [75a39ff]
- Updated dependencies [5ba9bd0]
- Updated dependencies [637e832]
- Updated dependencies [d6d3551]
- Updated dependencies [68f5331]
- Updated dependencies [73c29da]
- Updated dependencies [c7a6941]
- Updated dependencies [0a6ac3f]
- Updated dependencies [ce81f60]
- Updated dependencies [155bdda]
    - @saasicat/core@1.0.0-rc.31

## 1.0.0-rc.30

### Patch Changes

- Updated dependencies [5908d34]
- Updated dependencies [f23a7b6]
- Updated dependencies [18a5ee7]
- Updated dependencies [10ded47]
- Updated dependencies [03eff6a]
- Updated dependencies [e788d90]
- Updated dependencies [119d101]
- Updated dependencies [89a3bde]
- Updated dependencies [15cb07a]
- Updated dependencies [0d81914]
- Updated dependencies [ade14fa]
    - @saasicat/core@1.0.0-rc.30

## 1.0.0-rc.29

### Patch Changes

- Updated dependencies [42bcd7e]
- Updated dependencies [22a1ee7]
- Updated dependencies [c5e92a8]
- Updated dependencies [307168c]
- Updated dependencies [3cec45b]
- Updated dependencies [ae442f2]
- Updated dependencies [3853724]
- Updated dependencies [7ee72d2]
    - @saasicat/core@1.0.0-rc.29

## 1.0.0-rc.28

### Patch Changes

- Updated dependencies [bea18a3]
- Updated dependencies [c9f2d68]
- Updated dependencies [4c9616d]
- Updated dependencies [64d7503]
- Updated dependencies [a2578d7]
- Updated dependencies [f8a9e97]
- Updated dependencies [254e643]
- Updated dependencies [5c1b1ff]
- Updated dependencies [b239fdd]
- Updated dependencies [17ceb59]
- Updated dependencies [d5fdbe8]
- Updated dependencies [d0892a6]
- Updated dependencies [9a5f892]
- Updated dependencies [f38362e]
- Updated dependencies [ba9ad8f]
    - @saasicat/core@1.0.0-rc.28

## 1.0.0-rc.27

### Minor Changes

- 3cca4f4: A payment is recorded once, and a credit is paid out by the operator

    What a collection brought is recorded with its outcome, on one transaction and
    in the invoice's turn: the payment, once, by its gateway account and the
    gateway's reference, whether the run asking or the gateway's callback reports
    it first, and however often (`SC-PRIC-029`). It settles what its invoice still
    owes; what it brought beyond that is a credit on the subscriber's account, and
    so is an invoice whose total is negative, which the quarter-hourly run credits
    right after issuing it. A credit is never offset against a later invoice: the
    operator pays it out, by a refund in the gateway — recorded against the credit
    its payment left first, then the oldest, and given back when it fails — or,
    where the gateway can no longer refund, by a transfer recorded on the tenant's
    page (`SC-PRIC-083`). SaaSiCat initiates neither.

    `subscriber_payments`, `subscription_invoice_settlements`, `subscriber_credits`,
    `subscriber_credit_entries` and `subscriber_refunds` come with fragment 24 and
    `1.0-a-payment-is-recorded.postgres.sql`, behind the new
    `SubscriberPaymentRepository`, which `SaaSiCatModule` takes from
    `persistence.entitlement.subscriberPaymentRepository` for
    `chargeJournal.invoices.payments`; collecting now requires it.

    A success in `CollectionOutcome` names what the gateway received, as
    `amountCents` and `currency`. `PaymentGatewayEvent` gains
    `collection-reported` and `refund-reported`, and the Stripe adapter maps
    `payment_intent.succeeded`, `.processing`, `.payment_failed`, `.canceled` and
    `refund.created`, `.updated`, `.failed` to them, each read again from Stripe;
    a restricted key needs refunds (read). A success reported for an attempt
    recorded as failed is recorded too: the attempt succeeds and what was planned
    after it is withdrawn. An invoice that owes nothing is collected no further:
    no attempt is started, planned or sent for it, and a failure beside the payment
    is followed up without a notice. A request that never reached the gateway is
    settled rather than sent again where its invoice was paid meanwhile, audited as
    `SUBSCRIPTION_INVOICE_COLLECTION_ABANDONED`, and is not sent where a report
    settled it meanwhile: `abandonPaid` answers `'abandoned'`, `'resend'` or
    `'settled'`. `InvoiceCollectionRepository` gains `findByKey` and `abandonPaid`,
    and a refund in another currency than its payment is refused.

    The operator reads a subscriber's credits on the tenant's page
    (`GET admin/tenants/:slug/credits`, `credits.read`) and records a payout
    against one with the second factor
    (`POST admin/tenants/:slug/credits/:creditId/payouts`, `credits.payout`),
    refused beyond what the credit owes (`SUBSCRIBER_PAYOUT_EXCEEDS_CREDIT`), on a
    day still to come (`SUBSCRIBER_PAYOUT_NOT_MADE_YET`) and for another
    subscriber's credit (`SUBSCRIBER_CREDIT_NOT_FOUND`).

- 20c3991: A reversal takes a payment back, and what matched nothing is reconciled

    A direct debit the bank returned and a chargeback are recorded as reversals of
    the payment they take back, once however often and in whatever order they are
    reported (`SC-PRIC-084`, superseding `SC-PRIC-031`): the credit the payment left
    goes first — its open part shrinks it, a part already paid out is a case to
    reconcile —, then an open credit another payment collected for the same invoice
    left (`SC-PRIC-087`), and only what remains opens the invoice again; reversals
    of two payments of one invoice end alike in either order (`SC-PRIC-088`). The
    attempt that collected the payment is then `REVERSED`, also one that had failed
    before its payment arrived late: once no other attempt of the invoice is on its
    way, the next run tells the subscriber at the invoice email, as a
    `CollectionReversedNotice` through `InvoiceMailPort.tell`, and the invoice is
    collected again only with a payment method none of its payments was reversed on
    (`SC-PRIC-085`); an attempt of it that succeeded is marked `REVERSED` as well,
    so it keeps no other from being made, and its payment method then collects that
    invoice no more either, even where its own payment was not reversed
    (`SC-PRIC-088`). A dispute won takes its reversal back part for part — the cases
    it opened first, then the credit, then the invoice —, and what the invoice no
    longer owes because it was paid meanwhile becomes a credit (`SC-PRIC-086`).

    What the gateway reports and no credit matches — the part of a refund no credit
    takes, the part of a reversal that meets a credit already paid out — is a case
    to reconcile: on the administration's new reconciliation page and on the
    tenant's page beside its invoices with what each still owes, closed by the
    operator with a note behind the second factor (`SC-ADM-033`). A refund that
    fails and a reversal given back close the cases they opened.

    Fragment 24 gains `SubscriberReversal` and `SubscriberReconciliationCase`, and
    the columns that name a reversal on the settlements, the credit entries and the
    credits; `1.0-a-payment-is-recorded.postgres.sql` creates and adds them where
    its earlier version ran. `SubscriberPaymentRepository` gains `recordReversal`,
    `listCases`, `closeCase`, `owedByInvoices`, `findReversalById` and
    `accountsHoldingCredits`; `InvoiceCollectionRepository` gains `markReversed`.
    `PaymentGatewayEvent` gains `reversal-reported`, which the Stripe adapter maps
    from `charge.dispute.*`; a restricted key needs disputes (read). The routes
    `GET admin/reconciliation`, `POST admin/reconciliation/:caseId/close` and
    `GET admin/tenants/:slug/payments` come with the capabilities
    `reconciliation.read`, `reconciliation.close` and `payments.read`; the codes
    `SUBSCRIBER_RECONCILIATION_CASE_NOT_FOUND` and
    `SUBSCRIBER_RECONCILIATION_CASE_CLOSED` are new. The start refuses while a
    credit not paid out is held at an account `config/saas.yaml` no longer names
    (`SC-PRIC-030`).

- f453f75: An invoice is collected through its payment gateway

    Where `config/saas.yaml` names `payments`, an invoice that announced how it is
    paid is collected through the gateway account its payment method is held at, as
    the fourth step of the quarter-hourly run, once it was mailed: by card at once,
    by direct debit from the collection date it announced (`SC-PRIC-082`).

    A collection never charges twice (`SC-PRIC-034`). Each attempt is started in
    the invoice's turn and written as submitted, with everything its request
    carries, before the request leaves; an invoice has one attempt not settled at a
    time and none after one succeeded. Every request carries the key
    `saasicat:collect:<invoice>:<attempt>`. A request whose answer was lost is asked
    about at the gateway fifteen minutes later, and sent again as the same request
    only where the gateway holds nothing under its key; a direct debit on its way is
    asked about once an hour. A failure is recorded with its reason and the
    gateway's code, and what follows it is `SC-PRIC-080`'s.

    `PaymentGateway` gains `collect` and `findCollection`, which
    `@saasicat/payment-stripe` implements with payment intents confirmed off
    session under the attempt key, and `DevPaymentGateway` in memory. A restricted
    Stripe key needs payment intents (write) and charges (read) beside what it had.
    The Stripe gateway now refuses a currency Stripe does not take to the cent,
    such as `JPY` or `ISK`, and answers an invoice in another currency than its
    account's as failed with the code `saasicat_other_currency`, without sending
    anything.

    Adopt `23-subscription-invoice-collection.prisma`, run
    `1.0-an-invoice-is-collected.postgres.sql` once before `db push`, and pass
    `persistence.entitlement.invoiceCollectionRepository` as
    `tenantBilling.chargeJournal.invoices.collections`; the start refuses invoices
    without it where the file names `payments`, and refuses to start while a
    collection not settled was sent to an account the file no longer names
    (`SC-PRIC-030`). A persistence contract harness gains
    `invoiceCollectionRepository`, or declares `gaps: ['invoiceCollections']`.

### Patch Changes

- Updated dependencies [5396ab6]
- Updated dependencies [3ab58af]
- Updated dependencies [3cca4f4]
- Updated dependencies [20c3991]
- Updated dependencies [f453f75]
- Updated dependencies [9c9f624]
- Updated dependencies [e183f06]
    - @saasicat/core@1.0.0-rc.27

## 1.0.0-rc.26

### Patch Changes

- Updated dependencies [c4ad49a]
- Updated dependencies [5f9d90b]
- Updated dependencies [dd102b5]
- Updated dependencies [917b4dc]
    - @saasicat/core@1.0.0-rc.26

## 1.0.0-rc.25

### Patch Changes

- Updated dependencies [5f7a41b]
- Updated dependencies [5a4e6ca]
- Updated dependencies [d34e3e5]
- Updated dependencies [b4a961d]
- Updated dependencies [3258251]
- Updated dependencies [5776198]
- Updated dependencies [8fe675c]
- Updated dependencies [8683c32]
- Updated dependencies [cf12963]
- Updated dependencies [808cd9f]
- Updated dependencies [3496864]
    - @saasicat/core@1.0.0-rc.25

## 1.0.0-rc.24

### Patch Changes

- Updated dependencies [05b9e78]
- Updated dependencies [f7839c2]
- Updated dependencies [ce7241e]
- Updated dependencies [49e93ab]
- Updated dependencies [109fcce]
- Updated dependencies [f78c15d]
- Updated dependencies [b17333a]
- Updated dependencies [fe07088]
- Updated dependencies [f905b7f]
- Updated dependencies [21ba667]
- Updated dependencies [c69e2af]
- Updated dependencies [381c516]
- Updated dependencies [60e875d]
- Updated dependencies [d556622]
- Updated dependencies [c3b87c8]
- Updated dependencies [4470181]
- Updated dependencies [edb496b]
- Updated dependencies [8a3ee1d]
- Updated dependencies [2cafe45]
- Updated dependencies [b152580]
- Updated dependencies [7063891]
- Updated dependencies [a576414]
- Updated dependencies [e444a9b]
- Updated dependencies [7cd9d27]
- Updated dependencies [e99d6c0]
- Updated dependencies [71937ba]
- Updated dependencies [42b21ab]
- Updated dependencies [c25f062]
- Updated dependencies [5a6b34a]
- Updated dependencies [536982d]
    - @saasicat/core@1.0.0-rc.24

## 1.0.0-rc.23

### Patch Changes

- Updated dependencies [a748f74]
- Updated dependencies [da4b3b3]
    - @saasicat/core@1.0.0-rc.23

## 1.0.0-rc.22

### Patch Changes

- Updated dependencies [82c5ab6]
- Updated dependencies [3663719]
- Updated dependencies [37899b2]
- Updated dependencies [123ea4d]
    - @saasicat/core@1.0.0-rc.22

## 1.0.0-rc.21

### Minor Changes

- 4264bfd: Hold a promo code for a checkout until the payment is confirmed

    A sign-up concluded its checkout offer when the gateway confirmed the payment
    method, and redeemed the offer's promo code there. When the code's last
    redemption went to somebody else in between, the redemption refused, the
    conclusion was undone, and the customer had entered a payment method for
    nothing.

    - `startCheckout` takes `checkoutOfferId`, the offer the sign-up concludes.
      The offer's promo code is held from that step, before the gateway's form
      opens, until a confirmation of that form can no longer arrive — at Stripe
      the form's 24 hours plus the three days Stripe retries a webhook — so an
      abandoned form gives its slot back once nobody can pay on it. A code that
      cannot be held refuses the step with `PROMO_CODE_NOT_REDEEMABLE` and its
      `reason`, and no form is opened. A start that fails gives back at once the
      slot it took; a slot a form opened before holds stays with that form, and
      starting step 4 again never shortens it.
      `CheckoutOfferService.holdPromoCode` takes a hold directly.
    - Breaking: `PaymentMethodSetupSession` carries `confirmableUntil`, the last
      moment a confirmation of the session can arrive, or `null` for a gateway
      that states none, which holds the slot for the checkout's lifetime.
      `StripePaymentGateway` reports the session's `expires_at` plus Stripe's
      three days of webhook retries; a gateway adapter of your own has to state
      it.
    - The conclusion redeems the code on the held slot, as the application's
      `redeemInTransaction` in `within` runs today — also when the code was paused
      or ran past its validity since the checkout started. A slot the conclusion
      does not redeem is given back before it commits, and a conclusion that fails
      keeps the slot for its retry.
    - A held slot counts against `maxRedemptions` beside the redemptions. A code
      whose remaining slots are held refuses new checkouts with `EXHAUSTED` and
      stays `ACTIVE`, and gets its slots back as checkouts conclude, change their
      code or their holds run out. The admin list shows the held slots beside the
      redemptions, the statistics carry `held`, and a code a checkout holds a slot
      of is not deleted.
    - Breaking: `PromoCodeRecord` carries `heldCount`; a `PromoCodeRepository` of
      your own reports 0 when it keeps no holds. Holds are the new
      `PromoCodeHoldRepository`, which both shipped adapters provide as
      `promo.holdRepository`, and which the persistence contract holds against
      PostgreSQL — declare `gaps: ['promoCodeHolds']` in a harness without it.
    - Run `sql/1.0-a-promo-slot-is-held-through-checkout.postgres.sql` before
      `db push`: it adds `promo_codes.heldCount` and the `promo_code_holds` table,
      and does nothing on a second run.

    Changing a promo code is held to the rules creating one is: a percentage
    between 0 and 100, an amount above 0 and below the lowest price it can apply to
    unless an invoice of zero is allowed. Redeeming refuses where the preview
    refuses, with `WOULD_PRODUCE_ZERO_INVOICE`, and records at most the price it is
    redeemed against. A change that only pauses a code is always accepted.

### Patch Changes

- Updated dependencies [07c30c6]
- Updated dependencies [877faa4]
- Updated dependencies [4264bfd]
- Updated dependencies [6a83734]
- Updated dependencies [d64bf82]
    - @saasicat/core@1.0.0-rc.21

## 1.0.0-rc.20

### Patch Changes

- @saasicat/core@1.0.0-rc.20

## 1.0.0-rc.19

### Patch Changes

- Updated dependencies [99cbb89]
    - @saasicat/core@1.0.0-rc.19

## 1.0.0-rc.18

### Minor Changes

- f7411ad: Take a payment method at Stripe

    `@saasicat/payment-stripe` is the Stripe side of a gateway account: one class
    behind the `PaymentGateway` port, so a sign-up or a tenant enters a card or an
    IBAN in Stripe's own form and SaaSiCat keeps Stripe's reference to it with the
    masked details.

    - Stripe Checkout in `setup` mode for the payment methods the account offers,
      `card` and `sepa_debit`. Nothing is charged.
    - A party without a customer at the account gets one, under an idempotency key
      made of its identifier and what is being asked for it, so a request whose
      answer was lost repeats into the same customer; a party that has one keeps
      it.
    - The callback is verified with the account's webhook signing secret before a
      field of it is read, and anything that does not verify raises
      `PaymentCallbackRejectedError`.
    - `checkout.session.completed` in setup mode becomes a confirmed payment method
      — the card's network, last four digits and expiry, or the direct debit's last
      four digits, bank code and mandate reference. `checkout.session.expired`, and
      a setup that produced no payment method — an intent back at
      `requires_payment_method` with the decline recorded against it, or `canceled`
      — become a setup that failed. One asking for a payment method with nothing
      recorded against it is one nobody confirmed yet, and is asked about again.
    - Answered as needing nothing: a session the application opened for its own
      business at the same account, an event of another type, a payment method whose
      shape SaaSiCat has nowhere to put, and a delivery older than twelve hours
      about a setup that has settled on none of those states. Asking again would
      read the same answer, and Stripe turns off an endpoint that keeps failing,
      which would take every other sign-up at the account with it; what is dropped
      that way names the setup it was. Raised so Stripe asks again: a delivery
      inside those twelve hours about a setup still on its way, and an error from
      Stripe itself. Raised as defects: a completed setup session without a setup
      intent, a succeeded intent without a payment method, and a completed setup
      neither the session nor the intent names a customer on.

    Bind it in `SaaSiCatModule.forRoot({ payments: { gateways } })` under the
    account name `config/saas.yaml#payments.accounts` gives it, point that
    account's webhook endpoint at `POST /webhooks/payment/<account>`, and keep the
    keys in the environment. `stripe` is a peer dependency, so the application
    installs it and there is one copy of it.

### Patch Changes

- @saasicat/core@1.0.0-rc.18
