---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/spec': minor
'@saasicat/ui-vue': minor
'@saasicat/ui-vue-tenant': minor
'@saasicat/cli': minor
---

An invoice nobody will pay is written off

A tenant deleted with an invoice of 59.00 unpaid left its subscriber's invoice
email, address and card kept for that invoice, and the invoice among the open
items; the only way to close it was to cancel it, which says it was wrong. Now
the operator writes off what such an invoice still owes (`SC-PRIC-125`).

What the operator gets:

- **Writing off**, from the subscriber's record, once the subscriber has no live
  tenant: with the second factor, a reason of one line and the amount the record
  showed (`SC-ADM-064`). The invoice stays as it was issued; the write-off is an
  entry of its own with the day, the amount and the reason. What stands written
  off is no longer collected, offered for payment, counted among the open items
  or held against the subscriber's data, and such an invoice is not cancelled.
- **Money that comes after all** — a late payment, a reversal the gateway gives
  back — settles the invoice as far as it owes, and what goes beyond what is
  still pursued takes that much of the write-off back.
- **A customer who returns**: the join's preview names each invoice written off
  with its amount, its day, what is owed beside it and the reason an earlier
  join kept it so. The join takes each back unless the operator keeps it written
  off with a reason (`SC-ADM-065`), in the dialog or with
  `<app> subscribers join … --keep-written-off <number>="<reason>"`. An invoice
  taken back is collected with the payment method the customer brought, and the
  tenant is read-only until it is paid.
- **What the customer reads**: an invoice written off for all it owes is one for
  which there is nothing to pay. No amount, day or reason is named, since the
  claim stands in law and no waiver is explained.
- **The export for the tax advisor** holds one file more, `write-offs.csv`, and
  `export.json` the same rows as `writeOffs`: every entry written off or taken
  back, recorded by the moment the export is as of (`SC-ADM-068`).

Migrations, before this release goes onto any server, in this order; both are
safe to run twice:

1. `1.0-an-invoice-is-written-off.postgres.sql`, with the changed fragments 20
   and 24 — the model `SubscriptionInvoiceWriteOff`;
2. `1.0-a-subscriber-join-keeps-what-is-written-off.postgres.sql`, where you
   join subscribers, with the changed fragment 27 — the column
   `SubscriberJoin.keptWriteOffs`.

Write nothing off until every instance runs this release, and do not go back to
an older one once anything is written off: it would collect the invoice again.

New, and nothing to do for it: the route
`POST admin/invoices/:invoiceId/write-off`, announced as `invoices.write-off`,
which answers `502 PAYMENT_GATEWAY_FAILED` where the gateway does not say what
became of a page the invoice could be paid on;
`keepWrittenOff` on `POST admin/subscribers/:id/join`; the audit actions
`SUBSCRIPTION_INVOICE_WRITTEN_OFF` and
`SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK`; and the codes that refuse a
write-off, a cancellation of an invoice written off and a list of invoices to
keep that a join cannot follow, with their sentences in German and English.

Breaking; the numbers are the steps of "An invoice nobody will pay is written
off" in the upgrade guide:

- A store of your own (2): `SubscriberPaymentRepository` gains
  `recordWriteOffEntry` and `listWriteOffs`; its reads of the open items, and
  those of `InvoiceCollectionRepository` of what is due or collectable, leave
  out what stands written off; `recordPayout` takes
  `NewSubscriberPayout.subscriberId` and may answer `another-subscriber`.
  `SubscriberJoinRepository.hold` takes its locks in the order the guide names
  and answers `writtenOff` and `writtenOffMoving`, and `join` writes what the
  join takes back and keeps.
  `SubscriberPaymentMethodRepository.completeSetup` holds the subscriber first.
  The persistence contract checks the entries, the reads, the payout and the
  join.
- Code that reads an invoice's `payment` (3): the new kind `written-off` in the
  operator's record and `nothing-to-pay` in the tenant's list
  (`TenantInvoicePaymentStanding`). `owed` in the subscriber's record is what is
  still pursued.
- Code that builds these types (4, 6): `writeOffs` is required on
  `AdminSubscriberInvoice`, `AdminInvoiceRegisterRow` and
  `InvoiceStandingSource`, `writtenOff` and `writtenOffMoving` on
  `AdminSubscriberJoinPreview`, `joinedOn` on `SubscriberJoinOutcome`, and
  `keepWrittenOff` on `SubscriberJoinInput` in `@saasicat/ui-vue`.
- A catalogue you write whole (5): new keys under `subscribers.payments` and
  `subscribers.join`, `paymentWrittenOff` in `InvoicePaymentMessages`, and
  `invoicePaymentNothingToPay` in `TenantPlanSectionI18n`.
- Code that reads the new preview out of a refused join (6):
  `409 SUBSCRIBER_JOIN_PREVIEW_CHANGED` carries it as `preview` beside `code`, as
  every other refusal of a changed preview does, and no longer in `params`. The
  type of that body is `AdminSubscriberJoinPreviewChanged` in `@saasicat/core`.
- A script that joins with `--apply` (6) takes every invoice written off back
  unless it names the ones to keep.
- Code that cancels invoices (7): `409 SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF`, and
  `409 SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED` where joins moved the
  invoice twice while it was cancelled.
- Code that reads the export (9): `writeOffs` in `InvoiceExport`,
  `InvoiceExportSource`, `InvoiceExportManifest.counts` and
  `invoice-export.schema.json`. `formatVersion` stays `1`, but a schema of an
  earlier release refuses the new key, so validate an export against the schema
  of the release that wrote it.

Fixed:

- `SaaSiCatModule` exports `SubscriberJoinService` where `subscriberJoins` is
  on, so a command line that imports the module can register `subscribers join`;
  it could not before.
- A payment, a reversal, a refund, a change of contract or a confirmed payment
  method running beside a join of the same subscriber could end in a deadlock,
  one of the two aborted with an unexplained database error. One now waits for
  the other.
- A payout recorded from the record of a subscriber joined into another is
  refused with `409 SUBSCRIBER_JOINED` and writes nothing. It was recorded
  against the other subscriber's credit where the join came in between, and
  refused as one of a credit that does not exist where the join came first.
  `TenantBillingModule.forRoot` takes the optional `subscriberJoinRepository`
  for it, which `SaaSiCatModule` passes.
- A direct debit was held back for good, with
  `SUBSCRIPTION_INVOICE_FAILURE_NOT_TOLD`, behind an earlier failure of the
  invoice that nobody was told of because a late payment had settled it by then,
  once that payment was reversed. It is now announced and collected.

`SC-PRIC-126` supersedes `SC-PRIC-118`, `SC-ADM-066` supersedes `SC-ADM-044`,
`SC-ADM-067` supersedes `SC-ADM-051`, `SC-ADM-068` supersedes `SC-ADM-047`, and
`SC-PRIV-032` supersedes `SC-PRIV-028`.
