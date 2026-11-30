---
'@saasicat/core': patch
'@saasicat/nest': patch
'@saasicat/adapter-prisma': patch
'@saasicat/adapter-drizzle': patch
'@saasicat/persistence-testing': patch
---

The overdue-invoice run works under row-level security, and an invoice can be
cancelled where queries beside a transaction are refused

- The run that holds a tenant to reading once an invoice is overdue, and the
  lift once it is paid, now read and write the tenant's access reasons through
  the platform's RLS bypass. On an installation with row-level security whose
  database role has no `BYPASSRLS`, they read nothing before: no reason was
  recorded, none lifted, and nothing said so (`SC-PRIC-104`).
- Cancelling a subscription invoice, and its preview, make every read on the
  cancellation's own transaction. An installation whose row-level-security
  layer refuses a query beside an open transaction could not cancel an invoice
  at all before (`SC-PRIC-095`).
- `SubscriptionContractRepository.findById` and
  `SubscriberRepository.listCorrections` take an optional `tx`; a repository
  of your own reads on it where it is given. The persistence contract holds
  both.
- `SubscriptionInvoiceService.issuerFor` is removed. `issuerNaming()` returns
  the function that names an issue's issuer, read once before a transaction
  opens; code of your own that called `issuerFor` calls it instead.
