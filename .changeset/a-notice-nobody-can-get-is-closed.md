---
'@saasicat/nest': patch
---

A payment taken back from a former customer no longer fails every run

A bank takes back a payment after the customer's tenant is deleted and its
invoice email forgotten. The invoice opened again, but the notice of it had
nobody to go to: every quarter-hourly run tried it anew and logged an error. The
notice is now recorded once as told to nobody, with one line in the log that
names the invoice, and so is that of a failed collection (`SC-PRIC-144`). The
invoice stays open for the operator to follow up.

A customer whose tenant still runs is told once an invoice email is entered, as
before. One the operator joined into another subscriber before it was told is
told at that one's address. A direct debit nobody was told of is still never
collected.
