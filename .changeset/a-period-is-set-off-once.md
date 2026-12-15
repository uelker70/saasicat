---
'@saasicat/nest': patch
---

The unused rest of a period is set off once, at what the period still costs

A plan period of its own that opens inside one already charged — an upgrade
into a longer rhythm, or a return while the period already charged still
runs — is charged its price less the unused rest of that period
(`SC-PRIC-116`). Three things went wrong with that rest, and are fixed:

- It was set off more than once. Where a month at 59 opened on 15 November
  inside a year charged at 490, the year's rest was set off against every
  month after the first as well, until it ran out: eleven months cost 96.52
  instead of 649. The period a change replaces now ends where the change opens
  its own, and every period after the first is charged in full.
- It was taken at the list price. A month at 49 that a code took 9.80 off,
  charged at 39.20, set off 24.50 for its last 15 of 30 days rather than
  19.60. Upgrades into a longer rhythm from a discounted period now cost the
  new period less the rest of what that period was charged: 990 − 19.60 =
  970.40, where it was 965.50. The preview of the change asks the journal for
  the rest, so it quotes the same figure (`SC-PRIC-117`). Its
  `proration.remainderNet` is that rest, so it is no longer `currentPriceNet`
  prorated over `daysRemainingInPeriod`. A reduction for a withdrawn feature
  ends where the new period opens and gives back what it took off the days
  after, so those days are set off at what they cost without it: a month at
  49 reduced in full and upgraded on its 16th day into a year at 490 sets off
  24.50 and costs 465.50, 490 with the month.
- It was set off even where nothing of it was owed: a month whose invoice was
  cancelled, in whole or in part, or whose rest an end at once while a feature
  was withdrawn had credited already. A cancellation now reduces the rest, and
  a rest credited once is not set off again. The credit of an end at once
  takes its rest the same way, so it no longer credits what a cancelled
  invoice took back. Where the cancelled invoice carried a discount, its
  correction is counted once: a return to a month at 49 with 9.80 off,
  cancelled in full, set off 9.80 of it and now sets off nothing.

A reduction while a feature is withdrawn no longer grows after a cancellation
(`SC-PRIC-073`). Where the invoice of a period it reduced was cancelled with
another discount on it, the next run credited the reduction again by what the
cancellation took back of that discount, and took the period below nothing.

Charges already written stay as they are; the journal is append-only, and the
periods after them are charged by the rule above. `computeNewPeriodCharge`
takes an optional `remainderNet`, the rest as the account sets it off.
