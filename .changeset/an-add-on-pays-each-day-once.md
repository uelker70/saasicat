---
'@saasicat/core': minor
'@saasicat/nest': minor
'@saasicat/ui-vue': patch
'@saasicat/ui-vue-tenant': patch
---

An add-on pays each day once where its plan's day moves, and no day is reduced
below its price

A tenant pays 15 a month for an add-on, paid to 1 December, and on 16 November
moves its plan to yearly billing. The add-on's next period ran to 16 January:
46 days for the price of a month. It ends on 16 December now, at 7.50, and
whole months follow (`SC-BUN-097`). The end a cancellation lands on, the day of
a retirement and the period a tax is stated for follow the same day, and the
preview of a cancellation names what the first period no longer paid for would
have cost. A contract goes on counting every period of an add-on as a whole
one, and what comes off it the same way, so it states 7.50 more here.

A period already charged is read in the rhythm and on the day it was charged
on. After a change of the plan's rhythm the account took back what it had taken
off for a withdrawn feature, almost whole.

A reduction for a withdrawn feature takes its share off each day without the
feature, and no more than that day costs (`SC-PRIC-142`, which supersedes
`SC-PRIC-073`). A plan that is free until an upgrade on the 16th is no longer
reduced for the days before it. A cancellation follows the same rule
(`SC-PRIC-143`, which supersedes `SC-PRIC-133`).

Three amounts around a month that ended before its last day are right now. A
reduction for days the month no longer reaches is taken back whole. An upgrade
after a return in the same month costs what its preview said, not the days of
the old month alone. A subscription that ends at once twice in a month is
credited once for an add-on that ended the first time.

The first run after the update puts reductions of earlier periods right, in
either direction, by entries on the next invoice. It asks a tenant for more in
three cases: its plan became dearer inside a reduced period; several withdrawn
features took more together than the days without them cost; or an add-on paid by
the year with its plan was credited too much as the plan moved to months, 90 of
a year at 150 with 60 taken off. The upgrade guide has the query that lists the
accounts to look at first. An installation that never withdrew a feature sees
none of it. There is no migration.

`bundleNextPeriodEnd` takes the cycles of the plan third, from
`planCyclesOf(subscription)`, instead of its calendar. The plan's
`currentPeriodStart` and `currentPeriodEnd` are required where a renewal job
calls `computeNextBundlePeriod`: pass both from the subscription, `null` where
it has none. `@saasicat/core` adds `sumOfShares`. The upgrade guide has the steps
under "An add-on pays each day once where its plan's day moves, and no day is
reduced below its price".
