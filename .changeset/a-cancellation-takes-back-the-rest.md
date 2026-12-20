---
'@saasicat/core': minor
'@saasicat/spec': minor
'@saasicat/nest': minor
'@saasicat/adapter-prisma': minor
'@saasicat/adapter-drizzle': minor
'@saasicat/persistence-testing': minor
'@saasicat/ui-vue': minor
'@saasicat/cli': minor
---

A cancelled invoice takes back what was credited or set off of its period

The unused rest of a period may stand on another invoice than the period
itself: credited where the subscription or an add-on ended at once, or set off
against the year an upgrade opened. Cancelling the period's invoice left that
rest as it was, so the customer got the period back and kept the credit of it.
The cancellation now takes back what it leaves the rest too high by
(`SC-PRIC-119`), in its own transaction and without waiting for a later run:

- April at 49, ended at once on 20 April, was credited 17.97. Cancelled in
  full, the April cost the customer −17.97; it now costs nothing. Cancelled to
  29, it takes back 7.33, and 10.64 of the credit stays.
- April at 49, replaced on 16 April by a year at 990, set off 24.50 and charged
  965.50. With the April invoice cancelled in full, the year now asks for the
  24.50 as well: 990 for the year, where it was 965.50.
- A return inside a paid period and an add-on that ended at once follow the
  same rule, and a replacement cancelled again takes back its own part.
- The reductions of a withdrawn feature move in the same step. They used to
  wait for the account's next run, which after an end need not come.

The cancellation's preview names each amount as `accountMoves`, the dialog
shows them before the second factor and `<app> invoices cancel` prints them;
the audit log records them. The next invoice run issues them, everything under
one contract on one invoice. Such an invoice is cancelled like any other:
what the operator says there is not owed stays waived.

A run of the account and a cancellation of one subscriber take turns, so a
rest credited while the invoice is being cancelled is credited at what the
period still costs, or taken back.

- Breaking for a `SubscriberLedgerRepository` of your own: it implements
  `holdAccount(subscriberId, tx)`, which locks the subscriber's row until the
  transaction ends. The shipped adapters do, and the persistence contract
  checks it.
- `SubscriberChargeService.recordDueCharges` takes that lock in a transaction
  of its own: call it outside a transaction of yours that holds the
  subscriber's row.
- New: the charge origin `restTakenBack`, `accountMoves` and `accountEntries`
  in the preview and the answer of a cancellation, `AdminAccountMove` and
  `movedChargeIdOf` in `@saasicat/core`.

A cancellation made before this version is not corrected afterwards. The
upgrade guide says what a store of your own does, in "A cancelled invoice takes
back what was credited or set off of its period".
