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
the operator writes off what such an invoice still owes from the subscriber's
record, once the subscriber has no live tenant, with the second factor, a
written reason and the amount the record showed (`SC-PRIC-125`, `SC-ADM-064`).
The invoice stays as it was issued; the write-off is an entry of its own with
the day, the amount and the reason. What stands written off is no longer
collected, offered for payment, counted among the open items or held against the
subscriber's data, and such an invoice is not cancelled. Money the gateway
brings for it afterwards — a late payment, a reversal it gives back — settles it
as far as it owes, and what goes beyond what is still pursued takes the
write-off back by an entry naming that settlement, never more than stands
written off: nothing is pursued below nothing. The tenant's list reads it as one
for which there is nothing to pay, naming no amount, day or reason: the claim
stands in law, and no waiver is explained. The record lists each entry beside
its invoice, and the dialog names the amount, what holds afterwards and any
credit the subscriber still holds open. When the customer returns and is joined
to the subscriber it had, the join's preview names each such invoice with its
amount, its day, what is owed beside it and the reason an earlier join kept it
written off, and the join takes each back unless the operator keeps it written
off with a reason of one line, which the join's record and the audit log keep
(`SC-ADM-065`). `<app> subscribers join` names them alike and keeps one with
`--keep-written-off <number>="<reason>"`, repeated for several; without it every
one is taken back, and the preview says so. An invoice the join takes back is
collected with the payment method the customer brought, by card in the next run
and by direct debit after its announcement, even where that payment method was
entered before what last opened the invoice was decided, and the tenant is
read-only until it is paid; one kept written off asks nothing of the tenant.

The export for the tax advisor holds one file more, `write-offs.csv`, after
`settlements.csv`, and `export.json` the same rows as `writeOffs`: every entry
written off of an invoice of the months or taken back, recorded by the moment
the export is as of, after the months ended too, with its amount in the
invoice's currency, its day, the moment it was recorded, the operator's reason
for a write-off, and for a taking back its occasion, `PAID` with the settlement
whose money took it back or `JOINED` with the join. Who wrote an entry is not in
it; the audit log keeps that. The manifest counts the entries in
`counts.writeOffs`, the audit log's `SUBSCRIPTION_INVOICES_EXPORTED` records the
count beside the others, and `<app> invoices export` prints it. An export as of
a moment before an entry does not hold it and repeats, byte for byte, the
archive taken then.

For integrators:

- Run `1.0-an-invoice-is-written-off.postgres.sql` before this release goes
  onto any server, and adopt the changed fragments 20 and 24: the model
  `SubscriptionInvoiceWriteOff`. Do not go back to an older version once
  anything is written off: it would collect the invoice again.
- Run `1.0-a-subscriber-join-keeps-what-is-written-off.postgres.sql` after
  `1.0-a-subscriber-is-joined`, and adopt the changed fragment 27: the column
  `SubscriberJoin.keptWriteOffs`, which records each invoice a join keeps
  written off with its reason. It is safe to run twice and skips with a notice
  where subscribers are not joined.
- New route `POST admin/invoices/:invoiceId/write-off`, announced as the
  capability `invoices.write-off`; the audit log records
  `SUBSCRIPTION_INVOICE_WRITTEN_OFF`, and
  `SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK` where money takes a write-off
  back.
- New codes, with their sentences in German and English:
  `SUBSCRIPTION_INVOICE_OWES_NOTHING`, the five
  `SUBSCRIPTION_INVOICE_WRITE_OFF_…` refusals,
  `SUBSCRIPTION_INVOICE_IS_WRITTEN_OFF` for a cancellation of an invoice written
  off, `SUBSCRIPTION_INVOICE_CANCELLATION_SUBSCRIBER_MOVED`, and for a join
  that keeps an invoice written off `SUBSCRIBER_JOIN_KEEP_REASON_INVALID`,
  `SUBSCRIBER_JOIN_KEEP_UNKNOWN_INVOICE` and
  `SUBSCRIBER_JOIN_KEEP_INVOICE_TWICE`.
- Breaking for a store of your own: `SubscriberPaymentRepository` gains
  `recordWriteOffEntry` and `listWriteOffs`, and its reads of the open items
  and those of `InvoiceCollectionRepository` of what is due or collectable leave
  out what stands written off. `SubscriberJoinRepository.hold` also locks the
  chains of the earlier subscriber's invoices with something written off and
  answers `writtenOff` and `writtenOffMoving`, both required; its `join` takes
  back what the plan names by an entry of each invoice, on the new
  `SubscriberJoinWrite.joinedOn`, and keeps the rest in `keptWriteOffs`. The
  persistence contract checks all of it.
  `SubscriberPaymentMethodRepository.completeSetup` holds the subscriber before
  it writes the setup, so a payment method confirmed beside a join waits for it
  instead of ending in a deadlock; the shipped adapters' own suites race the two
  against PostgreSQL. `SubscriberPaymentRepository.recordPayout` takes the
  subscriber whose record the payout is recorded from,
  `NewSubscriberPayout.subscriberId`, required, and answers
  `another-subscriber`, writing nothing, where the credit belongs to another
  once it is held.
- A payout recorded from the record of a subscriber joined into another — while
  the payout waited for the credit, or before the record was read — is refused
  with `409 SUBSCRIBER_JOINED` and writes nothing; it was recorded against the
  other subscriber's credit in the first case, and refused as one of a credit
  that does not exist in the second. `TenantBillingModule.forRoot` takes the
  new optional `subscriberJoinRepository` for it, which `SaaSiCatModule`
  passes where `subscriberJoins` is on.
- `POST admin/subscribers/:id/join` takes `keepWrittenOff`, a list of
  `{ invoiceId, reason }` the join judges itself, also without a
  `ValidationPipe`. Breaking for code of your own: `AdminSubscriberJoinPreview`
  — the preview, also the one `SUBSCRIBER_JOIN_PREVIEW_CHANGED` carries — has
  `writtenOff` and `writtenOffMoving`, both required
  (`AdminSubscriberJoinWrittenOff`), and `SubscriberJoinOutcome` has `joinedOn`.
  The audit log's `SUBSCRIBER_JOINED` names `keptWrittenOff`, each with the
  invoice's number and the reason, and a join records
  `SUBSCRIPTION_INVOICE_WRITE_OFF_TAKEN_BACK` with the occasion `JOINED`, the
  day and the join for each invoice it takes back; `subscriberJoinAuditsOf` from
  `@saasicat/nest` builds those entries for a join made outside the shipped
  routes and command. `<app> subscribers join` takes
  `--keep-written-off <number>="<reason>"`, repeated for several: a script that
  joins with `--apply` takes every invoice written off back unless it names the
  ones to keep. The join's dialog in `@saasicat/ui-vue` offers each invoice owed
  again or kept written off with a reason, one kept at an earlier join kept
  again with the reason given then, and shows a preview that changed before the
  join anew; breaking for code of your own: `SubscriberJoinInput` has
  `keepWrittenOff`, required, `SubscriberJoin.join` takes the optional `shown`,
  and a catalogue you write whole gains `subscribers.join.writtenOff` and
  `subscribers.join.previewChanged`. `SaaSiCatModule` exports
  `SubscriberJoinService` where `subscriberJoins` is on, so a command line that
  imports it can register `subscribers join`; it could not before.
- Breaking for code of your own: `AdminSubscriberInvoice.writeOffs`,
  `AdminInvoiceRegisterRow.writeOffs` — which the register's page now answers
  too, so it offers no cancellation of an invoice written off — and
  `InvoiceStandingSource.writeOffs` are required, an invoice's `payment` has
  the new kind `written-off` in the operator's record and `nothing-to-pay` in
  the tenant's list (`TenantInvoicePaymentStanding`), which names no amount, no
  day and no reason, and `owed` in the subscriber's record is what is still
  pursued.
- Breaking for a catalogue you write whole: `InvoicePaymentMessages` in
  `@saasicat/ui-vue` gains `paymentWrittenOff`, and `TenantPlanSectionI18n` in
  `@saasicat/ui-vue-tenant` gains `invoicePaymentNothingToPay`.
- Breaking for code of your own that reads the export: `InvoiceExport` and
  `invoice-export.schema.json` have `writeOffs` (`InvoiceExportWriteOffRow`),
  `InvoiceExportManifest.counts` has `writeOffs`, and `InvoiceExportSource`,
  which `invoiceExportOf` reads, has `writeOffs`, all required. The
  `formatVersion` stays `1`: no column changed what it means, but a schema of an
  earlier release refuses the new key, so validate an export against the schema
  of the release that wrote it, and find a file by its name in the manifest.
- `SC-PRIV-032` supersedes `SC-PRIV-028`, `SC-ADM-066` supersedes `SC-ADM-044`,
  `SC-ADM-067` supersedes `SC-ADM-051`, and `SC-PRIC-126` supersedes
  `SC-PRIC-118`.

The steps: "An invoice nobody will pay is written off" in the upgrade guide.
