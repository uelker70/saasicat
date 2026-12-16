---
'@saasicat/core': patch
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

A reduction while a feature is withdrawn is the amount named for the days
without the feature (`SC-PRIC-073`), and a cancellation now leaves it at that
amount (`SC-PRIC-118`, which supersedes `SC-PRIC-095`). A month at 49 reduced
by 10 and cancelled to 29 shrank the reduction with the 49 to 5.92 and asked
23.08 on the replacement; it now keeps the 10 and asks 19. The reduction falls
only as far as the period, after its other discounts, no longer covers it:
reduced by 49 and cancelled to 29 it falls to 29, cancelled in full to
nothing. `DiscountReduces` in `@saasicat/core` takes `keepsItsAmount` for such
a reduction, and the platform's cancellation sets it from the contract line.

Every path that reads the reduction afterwards reads it as the cancellation
left it, and holds it to what the period still costs:

- An upgrade into a year at 990 from a November reduced in full and cancelled
  in full gave the reduction back again: 1,014.50 in all, now 990. Its preview
  quotes the same.
- An end at once on 16 April after the same cancellation asked 24.50 for a
  month owed nothing, and now asks nothing.
- A withdrawal lifted on 16 April from a month reduced in full and cancelled
  to 29 asked 24.50 and now asks the 14.50 its last fifteen days cost at 29.
- A month cancelled in full before the withdrawal took effect was credited 10
  for its days without the feature; it is now credited nothing.
- A reduction credited on an invoice of its own is not on the invoice the
  cancellation corrects, so it stayed standing: April at 49, reduced by 10 from
  the 16th and credited 5, then cancelled in full, kept a credit of 5. The next
  run now takes it back, and does so each time the period comes to cost less:
  the same April cancelled to 8 and its replacement cancelled to nothing gave
  back 1 of the 5 and kept a credit of 4; it now gives back the 4 as well.
- The same holds where the feature's return was already announced: April at
  49, reduced in full from the 10th with the return set for the 25th, credited
  24.50 and then cancelled in full, kept the credit until the 25th and took it
  back then as though the feature had returned. The next run now takes it back
  at once. Credited 34.30 for all 21 days before the return was announced, it
  keeps the days from the 25th until that day, as far as the period still
  covers them: cancelled to 29, it gives back 14 at once and 5.80 on the 25th.
- A reduction no longer grows after a cancellation that took back another
  discount on the same invoice, and no period is taken below nothing. It grows
  again each time the period comes to cost more: a reduction of 60 on April at
  49, upgraded on the 11th to 59 and on the 21st to 69, grew with the first
  upgrade only and asked 3.33; it now asks nothing.

A reduction that moves more than once from the same day writes each further
move under its key followed by `#` and a number, `<key>#1` and on, so that each
move is an entry of its own. Code of your own that reads the journal's discount
entries by `sourceRef` reads these with the reduction.

A return after an end at once no longer gives the reduction back the days whose
rest the end credited: October at 49 reduced in full, ended at once on 12
October and back on the 15th at 59, cost 54.26 in all, a credit of 4.74 too
much; it now costs 59.

Charges already written stay as they are; the journal is append-only, and the
periods after them are charged by the rule above. `computeNewPeriodCharge`
takes an optional `remainderNet`, the rest as the account sets it off.
