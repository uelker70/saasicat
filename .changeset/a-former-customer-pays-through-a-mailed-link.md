---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/payment-stripe': minor
'@saasicat/spec': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
---

A former customer pays an invoice left open through a mailed link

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
