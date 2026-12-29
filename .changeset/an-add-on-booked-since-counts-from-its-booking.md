---
'@saasicat/nest': patch
---

A plan change made late credits no more of an add-on than is left

A run that makes a retirement's move or a scheduled change late weighed the add-ons
booked since as if they had run from its date, and credited an add-on again for days
that were credited already. A tenant at 49 a month with DMS at 15 was moved onto a
version at 52 on 1 December by a run that came on the 16th. The day before they had
booked Plus at 25, which includes DMS: December cost 57.48, and now costs 65.71 where
that version includes DMS and 72.48 where it does not. Had they ended DMS at once
instead, under a withdrawal, December cost 43.77 beside a version that includes it,
and now costs 52.00. That is what each costs where the run comes on the day.

An add-on booked after the date counts from its booking: what it includes ends then, not
on the date (`SC-SUB-061`), and an end credits only what is left of a period after what
was credited of it before (`SC-PRIC-109`). Credits already written stay as they are.
Where a change of plan is due after a retirement's move and both are made late, an
add-on booked from the day of the change on counts beside the plan it changes to, or to
another plan the tenant schedules in its place. Once they choose the plan they are on
instead, activate it, or cancel so that the change is never made, it counts beside that
plan from then on, and what the plan includes with it ends then. An add-on that was
cancelled or ended since the date holds nothing for another when the run weighs them.
Cancelling the invoice of a period credited at two ends takes back what the period's
price fell by once, not once for each credit (`SC-PRIC-136`).

The contract of a scheduled change made late has a line for an add-on that ran on past the
date and ended with a later booking, and its totals count that line: 92 instead of 77 with
DMS at 15 and Plus at 25 beside a version at 52 without DMS. A month still costs 77 once
DMS has ended.

`CoveredAddOn`, which `ChangeOfAContract.addOnsEnding` lists, gains an optional
`endsAt`: when that add-on ends, where it is not `addOnsEndAt`. A `ContractFreezePort`
of your own ends the add-on then.
